export type OrderErrorCode =
  | 'VALIDATION_FAILED'
  | 'UNAUTHORIZED'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'CONFLICT'
  | 'IDEMPOTENCY_CONFLICT'
  | 'DEPENDENCY_UNAVAILABLE';

export class OrderError extends Error {
  readonly code: OrderErrorCode;
  readonly retryable: boolean;

  constructor(code: OrderErrorCode, message: string, retryable = false) {
    super(message);
    this.code = code;
    this.retryable = retryable;
  }
}

export type OrderStatus =
  | 'PENDING_PAYMENT'
  | 'FINALIZING'
  | 'CONFIRMED'
  | 'PACKED'
  | 'SHIPPED'
  | 'DELIVERED'
  | 'CANCELLED'
  | 'EXPIRED';

export type SagaStatus =
  | 'HOLDING'
  | 'AWAITING_PAYMENT'
  | 'FINALIZING'
  | 'COMPLETED'
  | 'COMPENSATED'
  | 'REFUNDED';

export interface ShippingAddressSnapshot {
  address_id?: number | null;
  receiver_name: string;
  phone: string;
  address_line: string;
  city: string;
  district: string;
  to_district_id?: number | null;
  to_ward_code?: string | null;
}

export interface CatalogQuotedLine {
  product_id: number;
  variant_id: number;
  sku: string;
  name: string;
  size?: string | null;
  color?: string | null;
  quantity: number;
  unit_price_vnd: string | number;
  weight_grams?: number;
}

export interface ComputedOrderLine {
  product_id: number;
  variant_id: number;
  sku: string;
  product_name: string;
  size: string | null;
  color: string | null;
  quantity: number;
  unit_price_minor: number;
  line_total_minor: number;
  weight_grams: number;
}

export interface ComputedOrderQuote {
  currency: 'VND';
  items: ComputedOrderLine[];
  subtotal_minor: number;
  discount_minor: number;
  loyalty_points_used: number;
  loyalty_discount_minor: number;
  shipping_fee_minor: number;
  carrier_fee_minor: number;
  free_shipping_applied: boolean;
  payable_minor: number;
}

export function positiveInt(v: unknown, name: string, max = 2147483647): number {
  if (typeof v !== 'number' || !Number.isSafeInteger(v) || v < 1 || v > max) {
    throw new OrderError('VALIDATION_FAILED', `${name} must be an integer 1..${max}`);
  }
  return v;
}

export function nonNegativeInt(v: unknown, name: string, max = 50_000_000_000): number {
  if (typeof v !== 'number' || !Number.isSafeInteger(v) || v < 0 || v > max) {
    throw new OrderError('VALIDATION_FAILED', `${name} must be an integer 0..${max}`);
  }
  return v;
}

export function cleanText(v: unknown, name: string, max = 200): string {
  if (typeof v !== 'string') throw new OrderError('VALIDATION_FAILED', `${name} must be a string`);
  const s = v.trim();
  if (!s || s.length > max) {
    throw new OrderError('VALIDATION_FAILED', `${name} must be 1..${max} characters`);
  }
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c <= 0x1f || c === 0x7f) {
      throw new OrderError('VALIDATION_FAILED', `${name} contains control characters`);
    }
  }
  return s;
}

export function emailAddress(v: unknown, name = 'contact_email'): string {
  const s = cleanText(v, name, 200).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)) {
    throw new OrderError('VALIDATION_FAILED', `${name} must be a valid email address`);
  }
  return s;
}

/**
 * Deterministically convert a Catalog decimal VND string (e.g. `"3250006.49"` or `"3590000.00"`)
 * into an integer minor-unit VND amount using BigInt Half-Up rounding (`cents >= 50n ? dong + 1n : dong`).
 * Never uses floating-point arithmetic.
 */
export function decimalVndToMinor(raw: unknown, field = 'unit_price_vnd'): number {
  if (typeof raw === 'number') {
    if (!Number.isSafeInteger(raw) || raw < 0 || raw > 50_000_000_000) {
      throw new OrderError('VALIDATION_FAILED', `${field} number must be a non-negative integer`);
    }
    return raw;
  }
  if (typeof raw !== 'string') {
    throw new OrderError('VALIDATION_FAILED', `${field} must be a decimal string or integer`);
  }
  const s = raw.trim();
  const m = /^(\d+)(?:\.(\d{1,2}))?$/.exec(s);
  if (!m) {
    throw new OrderError('VALIDATION_FAILED', `${field} is not a valid non-negative VND decimal string`);
  }
  const whole = BigInt(m[1]);
  const fracStr = (m[2] || '').padEnd(2, '0');
  const cents = BigInt(fracStr);
  const rounded = cents >= 50n ? whole + 1n : whole;
  if (rounded > 50_000_000_000n) {
    throw new OrderError('VALIDATION_FAILED', `${field} exceeds maximum supported VND amount`);
  }
  return Number(rounded);
}

/**
 * Authoritative server-owned quote calculator.
 * Ignores any client-sent totals, unit prices, discounts, or shipping costs.
 */
export function computeAuthoritativeQuote(input: {
  catalogLines: CatalogQuotedLine[];
  discountMinor?: number;
  loyaltyPointsToUse?: number;
  vndPerPoint?: number;
  shippingFeeMinor: number;
  carrierFeeMinor?: number;
  freeShippingApplied?: boolean;
}): ComputedOrderQuote {
  if (!Array.isArray(input.catalogLines) || input.catalogLines.length === 0 || input.catalogLines.length > 50) {
    throw new OrderError('VALIDATION_FAILED', 'Order requires 1..50 catalog items');
  }
  let subtotalBig = 0n;
  const items: ComputedOrderLine[] = input.catalogLines.map(line => {
    const pid = positiveInt(line.product_id, 'product_id');
    const vid = positiveInt(line.variant_id, 'variant_id');
    const qty = positiveInt(line.quantity, 'quantity', 10000);
    const sku = cleanText(line.sku, 'sku', 120);
    const name = cleanText(line.name, 'product_name', 255);
    const unitMinor = decimalVndToMinor(line.unit_price_vnd, 'unit_price_vnd');
    const lineTotalBig = BigInt(unitMinor) * BigInt(qty);
    subtotalBig += lineTotalBig;
    return {
      product_id: pid,
      variant_id: vid,
      sku,
      product_name: name,
      size: line.size ? cleanText(line.size, 'size', 40) : null,
      color: line.color ? cleanText(line.color, 'color', 80) : null,
      quantity: qty,
      unit_price_minor: unitMinor,
      line_total_minor: Number(lineTotalBig),
      weight_grams: line.weight_grams && line.weight_grams > 0 ? line.weight_grams : 700
    };
  });

  const subtotalMinor = Number(subtotalBig);
  const rawDiscount = nonNegativeInt(input.discountMinor ?? 0, 'discount_minor');
  const discountMinor = Math.min(rawDiscount, subtotalMinor);
  const afterCoupon = subtotalMinor - discountMinor;

  const pointsUsed = nonNegativeInt(input.loyaltyPointsToUse ?? 0, 'loyalty_points_used', 1_000_000_000);
  const vndPerPoint = positiveInt(input.vndPerPoint ?? 1, 'vnd_per_point', 100000);
  const rawLoyaltyMinor = Number(BigInt(pointsUsed) * BigInt(vndPerPoint));
  if (rawLoyaltyMinor > afterCoupon) {
    throw new OrderError('VALIDATION_FAILED', 'Loyalty points discount cannot exceed remaining merchandise subtotal');
  }
  const loyaltyDiscountMinor = rawLoyaltyMinor;
  const shippingFeeMinor = nonNegativeInt(input.shippingFeeMinor, 'shipping_fee_minor');
  const carrierFeeMinor = nonNegativeInt(input.carrierFeeMinor ?? shippingFeeMinor, 'carrier_fee_minor');
  const payableMinor = afterCoupon - loyaltyDiscountMinor + shippingFeeMinor;

  return {
    currency: 'VND',
    items,
    subtotal_minor: subtotalMinor,
    discount_minor: discountMinor,
    loyalty_points_used: pointsUsed,
    loyalty_discount_minor: loyaltyDiscountMinor,
    shipping_fee_minor: shippingFeeMinor,
    carrier_fee_minor: carrierFeeMinor,
    free_shipping_applied: Boolean(input.freeShippingApplied),
    payable_minor: payableMinor
  };
}

/**
 * Compute loyalty points earned when an order reaches `DELIVERED`.
 * Default earn rate is `100 bps` (1%) of net merchandise paid (`subtotal_minor - discount_minor - loyalty_discount_minor`).
 */
export function computeLoyaltyPointsEarned(
  subtotalMinor: number,
  discountMinor: number,
  loyaltyDiscountMinor: number,
  earnRateBps = 100
): number {
  const netMerchandise = Math.max(0, subtotalMinor - discountMinor - loyaltyDiscountMinor);
  if (netMerchandise <= 0 || earnRateBps <= 0) return 0;
  return Number((BigInt(netMerchandise) * BigInt(earnRateBps)) / 10000n);
}

/**
 * State machine rules for Order lifecycle transitions and cancellation eligibility.
 */
const ALLOWED_NEXT_STATUS: Record<OrderStatus, readonly OrderStatus[]> = {
  PENDING_PAYMENT: ['FINALIZING', 'CONFIRMED', 'CANCELLED', 'EXPIRED'],
  FINALIZING: ['CONFIRMED', 'CANCELLED'],
  CONFIRMED: ['PACKED', 'SHIPPED', 'DELIVERED', 'CANCELLED'],
  PACKED: ['SHIPPED', 'DELIVERED', 'CANCELLED'],
  SHIPPED: ['DELIVERED'],
  DELIVERED: [],
  CANCELLED: [],
  EXPIRED: []
};

export function canTransitionOrderStatus(from: OrderStatus, to: OrderStatus): boolean {
  if (from === to) return true;
  return ALLOWED_NEXT_STATUS[from]?.includes(to) ?? false;
}

export function canCancelOrder(status: OrderStatus): boolean {
  return (
    status === 'PENDING_PAYMENT' ||
    status === 'FINALIZING' ||
    status === 'CONFIRMED' ||
    status === 'PACKED'
  );
}

export function mapShipmentToOrderStatus(shipmentStatus: string, currentOrderStatus: OrderStatus): OrderStatus | null {
  if (currentOrderStatus === 'CANCELLED' || currentOrderStatus === 'EXPIRED' || currentOrderStatus === 'DELIVERED') {
    return null;
  }
  if (shipmentStatus === 'PICKED') {
    return currentOrderStatus === 'CONFIRMED' ? 'PACKED' : null;
  }
  if (shipmentStatus === 'IN_TRANSIT' || shipmentStatus === 'DELIVERY_FAILED') {
    return currentOrderStatus === 'CONFIRMED' || currentOrderStatus === 'PACKED' ? 'SHIPPED' : null;
  }
  if (shipmentStatus === 'DELIVERED') {
    return currentOrderStatus === 'CONFIRMED' || currentOrderStatus === 'PACKED' || currentOrderStatus === 'SHIPPED'
      ? 'DELIVERED'
      : null;
  }
  return null;
}

export function validateShippingAddressInput(raw: unknown): ShippingAddressSnapshot {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new OrderError('VALIDATION_FAILED', 'shipping_address must be an object');
  }
  const v = raw as Record<string, unknown>;
  const toDistrictId =
    v.to_district_id === undefined || v.to_district_id === null
      ? null
      : positiveInt(v.to_district_id, 'shipping_address.to_district_id', 100000);
  const toWardCode =
    v.to_ward_code === undefined || v.to_ward_code === null
      ? null
      : cleanText(v.to_ward_code, 'shipping_address.to_ward_code', 20);

  return {
    address_id:
      v.address_id === undefined || v.address_id === null ? null : positiveInt(v.address_id, 'address_id'),
    receiver_name: cleanText(v.receiver_name, 'shipping_address.receiver_name', 100),
    phone: cleanText(v.phone, 'shipping_address.phone', 20),
    address_line: cleanText(v.address_line, 'shipping_address.address_line', 500),
    city: cleanText(v.city, 'shipping_address.city', 100),
    district: cleanText(v.district, 'shipping_address.district', 100),
    to_district_id: toDistrictId,
    to_ward_code: toWardCode
  };
}
