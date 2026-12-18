import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { Inject, Injectable, Logger } from '@nestjs/common';
import type { PoolClient } from 'pg';
import { EVENTS } from '../../../../libs/contracts/src';
import { ShippingService } from '../shipping/shipping.service';
import { applyFreeShip, buildParcel, canApplyShipmentStatus, type ShipmentStatus, type ShippingDestination } from '../shipping/shipping.core';
import { OrderDatabase } from './database';
import {
  OrderError,
  canCancelOrder,
  canTransitionOrderStatus,
  cleanText,
  computeAuthoritativeQuote,
  computeLoyaltyPointsEarned,
  emailAddress,
  mapShipmentToOrderStatus,
  nonNegativeInt,
  positiveInt,
  validateShippingAddressInput,
  type OrderStatus,
  type SagaStatus,
  type ShippingAddressSnapshot
} from './order.core';
import { ORDER_SAGA_PEERS, type OrderSagaPeers } from './peers.client';

type OrderRow = {
  id: string;
  checkout_ref: string;
  idempotency_key: string;
  request_hash: string;
  customer_id: string | null;
  contact_email: string;
  currency: string;
  subtotal_minor: string;
  discount_minor: string;
  loyalty_points_used: number;
  loyalty_discount_minor: string;
  shipping_fee_minor: string;
  carrier_fee_minor: string;
  free_shipping_applied: boolean;
  payable_minor: string;
  coupon_code: string | null;
  coupon_id: string | null;
  payment_method: 'CARD' | 'COD';
  status: OrderStatus;
  saga_status: SagaStatus;
  inventory_reservation_id: string | null;
  inventory_hold_status: string;
  promotion_hold_id: string | null;
  promotion_hold_status: string;
  loyalty_hold_id: string | null;
  loyalty_hold_status: string;
  payment_intent_id: string | null;
  provider_intent_id: string | null;
  payment_client_secret: string | null;
  payment_status: string;
  shipping_address_id: string | null;
  shipping_address_snapshot: ShippingAddressSnapshot;
  carrier: string;
  tracking_number: string | null;
  shipment_status: string;
  expected_delivery_at: Date | null;
  loyalty_points_earned: number;
  loyalty_earn_status: string;
  return_status?: string;
  is_legacy_seed: boolean;
  cancel_reason: string | null;
  expires_at: Date;
  confirmed_at: Date | null;
  shipped_at: Date | null;
  delivered_at: Date | null;
  cancelled_at: Date | null;
  version: string;
  created_at: Date;
  updated_at: Date;
};

type OrderItemRow = {
  id: string;
  order_id: string;
  product_id: string;
  variant_id: string;
  sku: string;
  product_name: string;
  size: string | null;
  color: string | null;
  quantity: number;
  unit_price_minor: string;
  line_total_minor: string;
  weight_grams: number;
};

type OrderStatusHistoryRow = {
  id: string;
  order_id: string;
  from_status: string | null;
  to_status: string;
  actor_kind: string;
  reason: string | null;
  created_at: Date;
};

const hash = (v: unknown) => createHash('sha256').update(JSON.stringify(v)).digest('hex');
const iso = (d: Date | null) => (d ? new Date(d).toISOString() : null);

@Injectable()
export class OrderDomainService {
  private readonly log = new Logger(OrderDomainService.name);

  constructor(
    private readonly db: OrderDatabase,
    @Inject(ORDER_SAGA_PEERS) private readonly peers: OrderSagaPeers,
    private readonly shipping: ShippingService
  ) {}

  private presentOrder(row: OrderRow, items: OrderItemRow[], history: OrderStatusHistoryRow[] = []) {
    return {
      id: Number(row.id),
      order_code: `AD-${row.id}`,
      checkout_ref: row.checkout_ref,
      customer_id: row.customer_id === null ? null : Number(row.customer_id),
      is_guest_order: row.customer_id === null,
      contact_email: row.contact_email,
      currency: row.currency.trim(),
      subtotal_minor: Number(row.subtotal_minor),
      discount_minor: Number(row.discount_minor),
      loyalty_points_used: row.loyalty_points_used,
      loyalty_discount_minor: Number(row.loyalty_discount_minor),
      shipping_fee_minor: Number(row.shipping_fee_minor),
      carrier_fee_minor: Number(row.carrier_fee_minor),
      free_shipping_applied: row.free_shipping_applied,
      payable_minor: Number(row.payable_minor),
      coupon_code: row.coupon_code,
      coupon_id: row.coupon_id === null ? null : Number(row.coupon_id),
      payment_method: row.payment_method,
      status: row.status,
      saga_status: row.saga_status,
      inventory_reservation_id: row.inventory_reservation_id,
      inventory_hold_status: row.inventory_hold_status,
      promotion_hold_id: row.promotion_hold_id,
      promotion_hold_status: row.promotion_hold_status,
      loyalty_hold_id: row.loyalty_hold_id,
      loyalty_hold_status: row.loyalty_hold_status,
      payment_intent_id: row.payment_intent_id,
      provider_intent_id: row.provider_intent_id,
      payment_client_secret: row.payment_client_secret,
      payment_status: row.payment_status,
      shipping_address_id: row.shipping_address_id === null ? null : Number(row.shipping_address_id),
      shipping_address: row.shipping_address_snapshot,
      carrier: row.carrier,
      tracking_number: row.tracking_number,
      shipment_status: row.shipment_status,
      expected_delivery_at: iso(row.expected_delivery_at),
      loyalty_points_earned: row.loyalty_points_earned,
      loyalty_earn_status: row.loyalty_earn_status,
      return_status: row.return_status || 'NONE',
      cancel_reason: row.cancel_reason,
      expires_at: iso(row.expires_at),
      confirmed_at: iso(row.confirmed_at),
      shipped_at: iso(row.shipped_at),
      delivered_at: iso(row.delivered_at),
      cancelled_at: iso(row.cancelled_at),
      version: Number(row.version),
      created_at: iso(row.created_at),
      updated_at: iso(row.updated_at),
      items: items.map(i => ({
        id: Number(i.id),
        product_id: Number(i.product_id),
        variant_id: Number(i.variant_id),
        sku: i.sku,
        product_name: i.product_name,
        size: i.size,
        color: i.color,
        quantity: i.quantity,
        unit_price_minor: Number(i.unit_price_minor),
        line_total_minor: Number(i.line_total_minor),
        weight_grams: i.weight_grams
      })),
      status_history: history.map(h => ({
        id: Number(h.id),
        from_status: h.from_status,
        to_status: h.to_status,
        actor_kind: h.actor_kind,
        reason: h.reason,
        created_at: iso(h.created_at)
      }))
    };
  }

  private async emit(c: PoolClient, topic: string, payload: Record<string, unknown>) {
    const messageId = randomUUID();
    await c.query('INSERT INTO order_outbox(id,topic,envelope) VALUES($1,$2,$3)', [
      messageId,
      topic,
      JSON.stringify({
        contract_version: 1,
        message_id: messageId,
        correlation_id: String(payload.checkout_ref ?? payload.order_id ?? messageId),
        occurred_at: new Date().toISOString(),
        actor: { kind: 'system' },
        payload
      })
    ]);
  }

  private async nextOrderId(c: PoolClient): Promise<number> {
    await c.query("SELECT pg_advisory_xact_lock(hashtext('orders_id_alloc'))");
    const r = await c.query<{ id: string }>('SELECT GREATEST(COALESCE(MAX(id), 25) + 1, 26)::bigint AS id FROM orders');
    return Number(r.rows[0].id);
  }

  private parseItemsInput(rawItems: unknown): Array<{ variant_id: number; quantity: number }> {
    if (!Array.isArray(rawItems) || rawItems.length === 0 || rawItems.length > 50) {
      throw new OrderError('VALIDATION_FAILED', 'items must contain 1..50 lines');
    }
    const map = new Map<number, number>();
    for (const entry of rawItems) {
      if (!entry || typeof entry !== 'object') throw new OrderError('VALIDATION_FAILED', 'Invalid item');
      const r = entry as Record<string, unknown>;
      const vid = positiveInt(r.variant_id ?? r.product_variant_id, 'variant_id');
      const qty = positiveInt(r.quantity, 'quantity', 10000);
      const next = (map.get(vid) || 0) + qty;
      if (next > 10000) throw new OrderError('VALIDATION_FAILED', 'Quantity exceeds 10000');
      map.set(vid, next);
    }
    return [...map.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([variant_id, quantity]) => ({ variant_id, quantity }));
  }

  private async resolveAddress(
    customerId: number | null,
    rawAddressId: unknown,
    rawAddressObj: unknown
  ): Promise<ShippingAddressSnapshot> {
    let snap: ShippingAddressSnapshot | null = null;
    if (rawAddressObj !== undefined && rawAddressObj !== null) {
      snap = validateShippingAddressInput(rawAddressObj);
    }
    if (rawAddressId !== undefined && rawAddressId !== null) {
      if (customerId === null) {
        throw new OrderError('VALIDATION_FAILED', 'Guest checkout must provide shipping_address object directly');
      }
      const aid = positiveInt(rawAddressId, 'shipping_address_id');
      const fromCustomer = await this.peers.customerShippingAddress(customerId, aid);
      snap = {
        address_id: aid,
        receiver_name: fromCustomer.receiver_name,
        phone: fromCustomer.phone,
        address_line: fromCustomer.address_line,
        city: fromCustomer.city,
        district: fromCustomer.district,
        to_district_id: snap?.to_district_id ?? fromCustomer.to_district_id ?? null,
        to_ward_code: snap?.to_ward_code ?? fromCustomer.to_ward_code ?? null
      };
    }
    if (!snap) {
      throw new OrderError('VALIDATION_FAILED', 'Either shipping_address or shipping_address_id is required');
    }
    return snap;
  }

  private async computeShippingQuote(
    items: Array<{ quantity: number }>,
    address: ShippingAddressSnapshot,
    subtotalMinor: number
  ) {
    const freeThreshold = Number(process.env.V2_SHIPPING_FREE_THRESHOLD_VND || '1000000');
    const fallbackFee = Number(process.env.V2_SHIPPING_FALLBACK_FEE_VND || '30000');

    if (address.to_district_id && address.to_ward_code) {
      const q = await this.shipping.quote({
        items,
        destination: {
          district_id: address.to_district_id,
          ward_code: address.to_ward_code
        },
        subtotal_vnd: subtotalMinor
      });
      return {
        carrier: q.provider,
        carrier_fee_minor: q.carrier_fee_vnd,
        shipping_fee_minor: q.charged_vnd,
        free_shipping_applied: q.waived_vnd > 0,
        expected_delivery_at: q.expected_delivery_at
      };
    }

    // Legacy V1 address without GHN district_id/ward_code uses the configured flat rule + free-ship threshold
    const policy = applyFreeShip(fallbackFee, subtotalMinor, freeThreshold);
    return {
      carrier: this.shipping.providerName,
      carrier_fee_minor: fallbackFee,
      shipping_fee_minor: policy.charged_vnd,
      free_shipping_applied: policy.waived_vnd > 0,
      expected_delivery_at: null
    };
  }

  /**
   * Read-only authoritative checkout quote (`order.quote.get.v1`).
   * Computes exact VND integer minor units from Catalog, Promotion, Loyalty, and GHN Shipping without mutating state.
   */
  async quote(raw: Record<string, unknown>) {
    const customerId =
      raw.customer_id === undefined || raw.customer_id === null
        ? null
        : positiveInt(raw.customer_id, 'customer_id');
    const items = this.parseItemsInput(raw.items);
    const pointsToUse = nonNegativeInt(raw.points_to_use ?? 0, 'points_to_use', 1_000_000_000);
    if (pointsToUse > 0 && customerId === null) {
      throw new OrderError('VALIDATION_FAILED', 'Guest checkout cannot redeem loyalty points');
    }
    const couponCode =
      raw.coupon_code === undefined || raw.coupon_code === null || String(raw.coupon_code).trim() === ''
        ? null
        : cleanText(raw.coupon_code, 'coupon_code', 50).toUpperCase();

    const address = await this.resolveAddress(customerId, raw.shipping_address_id, raw.shipping_address);
    const catalog = await this.peers.catalogQuote(items);
    const preliminary = computeAuthoritativeQuote({
      catalogLines: catalog.items,
      shippingFeeMinor: 0
    });

    let discountMinor = 0;
    let couponId: number | null = null;
    if (couponCode) {
      if (customerId === null) {
        throw new OrderError('VALIDATION_FAILED', 'Coupon codes require a customer_id');
      }
      const promo = await this.peers.promotionQuote({
        customer_id: customerId,
        code: couponCode,
        subtotal_minor: preliminary.subtotal_minor,
        currency: 'VND'
      });
      discountMinor = promo.discount_minor;
      couponId = promo.coupon_id;
    }

    const ship = await this.computeShippingQuote(items, address, preliminary.subtotal_minor);
    const vndPerPoint = Number(process.env.V2_ORDER_LOYALTY_VND_PER_POINT || '1');
    const finalQuote = computeAuthoritativeQuote({
      catalogLines: catalog.items,
      discountMinor,
      loyaltyPointsToUse: pointsToUse,
      vndPerPoint,
      shippingFeeMinor: ship.shipping_fee_minor,
      carrierFeeMinor: ship.carrier_fee_minor,
      freeShippingApplied: ship.free_shipping_applied
    });

    return {
      ...finalQuote,
      coupon_code: couponCode,
      coupon_id: couponId,
      carrier: ship.carrier,
      expected_delivery_at: ship.expected_delivery_at,
      shipping_address: address
    };
  }

  /**
   * Release any acquired holds in reverse order when a checkout Saga step fails or an order is cancelled/expired.
   */
  private async compensateHolds(holds: {
    inventoryReservationId?: string | null;
    promotionHoldId?: string | null;
    loyaltyHoldId?: string | null;
  }) {
    if (holds.loyaltyHoldId) {
      await this.peers.loyaltyHoldRelease(holds.loyaltyHoldId).catch(e => {
        this.log.warn(`Loyalty hold release retry needed for ${holds.loyaltyHoldId}: ${(e as Error).message}`);
      });
    }
    if (holds.promotionHoldId) {
      await this.peers.promotionHoldRelease(holds.promotionHoldId).catch(e => {
        this.log.warn(`Promotion hold release retry needed for ${holds.promotionHoldId}: ${(e as Error).message}`);
      });
    }
    if (holds.inventoryReservationId) {
      await this.peers.inventoryRelease(holds.inventoryReservationId).catch(e => {
        this.log.warn(`Inventory release retry needed for ${holds.inventoryReservationId}: ${(e as Error).message}`);
      });
    }
  }

  private async loadOrderWithItems(orderId: number) {
    const o = await this.db.query<OrderRow>('SELECT * FROM orders WHERE id=$1', [orderId]);
    if (!o.rowCount) throw new OrderError('NOT_FOUND', 'Order not found');
    const items = await this.db.query<OrderItemRow>(
      'SELECT * FROM order_items WHERE order_id=$1 ORDER BY id',
      [orderId]
    );
    const history = await this.db
      .query<OrderStatusHistoryRow>(
        'SELECT id, order_id, from_status, to_status, actor_kind, reason, created_at FROM order_status_history WHERE order_id=$1 ORDER BY id ASC',
        [orderId]
      )
      .catch(() => ({ rows: [] as OrderStatusHistoryRow[] }));

    const presented = this.presentOrder(o.rows[0], items.rows, history.rows);
    let latestReturn: Record<string, unknown> | null = null;
    if (o.rows[0].return_status && o.rows[0].return_status !== 'NONE') {
      try {
        const rmaRes = await this.db.query<Record<string, any>>(
          'SELECT * FROM order_returns WHERE order_id=$1 ORDER BY id DESC LIMIT 1',
          [orderId]
        );
        if (rmaRes?.rowCount && rmaRes.rows[0]?.id) {
          const rmaItemsRes = await this.db
            .query<Record<string, any>>(
              'SELECT * FROM order_return_items WHERE return_id=$1 ORDER BY id ASC',
              [Number(rmaRes.rows[0].id)]
            )
            .catch(() => ({ rows: [] as Array<Record<string, any>> }));
          latestReturn = this.presentReturn(rmaRes.rows[0], rmaItemsRes?.rows || []);
        }
      } catch {
        latestReturn = null;
      }
    }

    return {
      ...presented,
      latest_return: latestReturn
    };
  }

  private generateSecureCheckoutRef(): string {
    const hex = randomBytes(6).toString('hex').toUpperCase();
    return `NK-${hex.slice(0, 4)}-${hex.slice(4, 8)}-${hex.slice(8, 12)}`;
  }

  private safeRefEquals(providedRaw: unknown, expectedRaw: unknown): boolean {
    const provided = String(providedRaw ?? '').trim().toLowerCase();
    const expected = String(expectedRaw ?? '').trim().toLowerCase();
    if (!provided || !expected) return false;
    const a = Buffer.from(provided, 'utf8');
    const b = Buffer.from(expected, 'utf8');
    if (a.length !== b.length) return false;
    return timingSafeEqual(a, b);
  }

  private verifyGuestAccessRef(order: OrderRow, raw: Record<string, unknown>): boolean {
    const candidates = [
      raw.checkout_ref,
      raw.access_code,
      raw.guest_access_code,
      raw.order_code,
      raw.query
    ];
    for (const candidate of candidates) {
      if (this.safeRefEquals(candidate, order.checkout_ref)) {
        return true;
      }
    }
    return false;
  }

  private maskEmail(email: string | null | undefined): string {
    const clean = String(email ?? '').trim();
    const at = clean.indexOf('@');
    if (at <= 0) return '***';
    const local = clean.slice(0, at);
    const domain = clean.slice(at + 1);
    const visible = local.length <= 2 ? local.slice(0, 1) : local.slice(0, 2);
    return `${visible}***@${domain}`;
  }

  private maskPhone(phone: string | null | undefined): string {
    const digits = this.normalizePhone(String(phone ?? ''));
    if (digits.length < 6) return '***';
    return `${digits.slice(0, 3)}****${digits.slice(-3)}`;
  }

  private maskReceiverName(name: string | null | undefined): string {
    const parts = String(name ?? '').trim().split(/\s+/).filter(Boolean);
    if (parts.length === 0) return '***';
    if (parts.length === 1) return `${parts[0].slice(0, 1)}***`;
    return `${parts[0]} *** ${parts[parts.length - 1]}`;
  }

  private normalizePhone(phone: string): string {
    const digits = String(phone || '').replace(/\D/g, '');
    if (digits.startsWith('84') && digits.length >= 10) {
      return '0' + digits.slice(2);
    }
    return digits;
  }

  private verifyOrderContactMatch(order: OrderRow, emailOrPhoneRaw: unknown): boolean {
    const input = String(emailOrPhoneRaw ?? '').trim();
    if (!input) {
      throw new OrderError('VALIDATION_FAILED', 'Vui lòng nhập Email hoặc Số điện thoại đặt hàng');
    }
    const orderEmail = String(order.contact_email ?? '').trim().toLowerCase();
    if (orderEmail && orderEmail === input.toLowerCase()) {
      return true;
    }
    const inputPhone = this.normalizePhone(input);
    const orderPhone = this.normalizePhone(String(order.shipping_address_snapshot?.phone ?? ''));
    if (inputPhone.length >= 8 && orderPhone && inputPhone === orderPhone) {
      return true;
    }
    return false;
  }

  private async resolveOrderByCodeOrId(rawCode: unknown): Promise<OrderRow> {
    const cleaned = String(rawCode ?? '').trim();
    if (!cleaned) {
      throw new OrderError('VALIDATION_FAILED', 'Vui lòng nhập Mã đơn hàng');
    }

    // 1. Check standard order code patterns: "25", "#25", "AD-25", "#AD-25", "ORD-25"
    const codeMatch = cleaned.match(/^#?(?:AD-|ORD-|ORDER-)?(\d+)$/i);
    if (codeMatch) {
      const numericId = Number(codeMatch[1]);
      if (Number.isSafeInteger(numericId) && numericId > 0) {
        const byId = await this.db.query<OrderRow>('SELECT * FROM orders WHERE id=$1 LIMIT 1', [numericId]);
        if (byId.rowCount) return byId.rows[0];
      }
    }

    // 2. Check by tracking_number or checkout_ref (including NK-XXXX-XXXX-XXXX & chk_...)
    const byRef = await this.db.query<OrderRow>(
      'SELECT * FROM orders WHERE UPPER(tracking_number)=UPPER($1) OR LOWER(checkout_ref)=LOWER($1) LIMIT 1',
      [cleaned]
    );
    if (byRef.rowCount) return byRef.rows[0];

    // 3. Check fallback GHN tracking code format: "GHN000025" or "GHN000025VN"
    const ghnMatch = cleaned.match(/^GHN0*(\d+)(?:VN)?$/i);
    if (ghnMatch) {
      const numericId = Number(ghnMatch[1]);
      if (Number.isSafeInteger(numericId) && numericId > 0) {
        const byGhnId = await this.db.query<OrderRow>('SELECT * FROM orders WHERE id=$1 LIMIT 1', [numericId]);
        if (byGhnId.rowCount) return byGhnId.rows[0];
      }
    }

    throw new OrderError(
      'NOT_FOUND',
      'Không tìm thấy đơn hàng khớp với thông tin đã nhập. Vui lòng kiểm tra lại Mã đơn hàng và Email / Số điện thoại.'
    );
  }

  /**
   * Public Unified Order Lookup (`order.lookup.v1`) for both Guest and Member orders.
   * - Returns identical generic 404 on unknown order OR mismatched contact (anti-enumeration).
   * - Masks PII & omits `checkout_ref` unless caller proves possession of the unguessable `checkout_ref`
   *   on a Guest order (`customer_id === null`). Member orders never expose `checkout_ref` publicly.
   */
  async lookupOrder(raw: Record<string, unknown>) {
    const genericLookupError =
      'Không tìm thấy đơn hàng khớp với thông tin đã nhập. Vui lòng kiểm tra lại Mã đơn hàng và Email / Số điện thoại.';
    let order: OrderRow;
    try {
      order = await this.resolveOrderByCodeOrId(
        raw.order_code ?? raw.checkout_ref ?? raw.access_code ?? raw.order_id ?? raw.id
      );
    } catch (err) {
      if (err instanceof OrderError && err.code === 'NOT_FOUND') {
        throw new OrderError('NOT_FOUND', genericLookupError);
      }
      throw err;
    }

    const matched = this.verifyOrderContactMatch(
      order,
      raw.email_or_phone ?? raw.email ?? raw.phone
    );
    if (!matched) {
      throw new OrderError('NOT_FOUND', genericLookupError);
    }

    const fullOrder = await this.loadOrderWithItems(Number(order.id));
    const isGuestOrder = order.customer_id === null;
    const hasGuestSecret = isGuestOrder && this.verifyGuestAccessRef(order, raw);

    if (hasGuestSecret) {
      return {
        ...fullOrder,
        payment_client_secret: null,
        can_guest_manage: true,
        requires_member_login: false,
        pii_masked: false
      };
    }

    const addr = fullOrder.shipping_address;
    return {
      ...fullOrder,
      checkout_ref: null,
      payment_client_secret: null,
      contact_email: this.maskEmail(fullOrder.contact_email),
      shipping_address: addr
        ? {
            ...addr,
            receiver_name: this.maskReceiverName(addr.receiver_name),
            phone: this.maskPhone(addr.phone),
            address_line: '*** (ẩn để bảo mật — nhập Mã bảo mật đơn hàng để xem đầy đủ)'
          }
        : addr,
      can_guest_manage: false,
      requires_member_login: !isGuestOrder,
      pii_masked: true
    };
  }

  /**
   * Public Guest Order Cancellation (`order.guest-cancel.v1`).
   * Strictly enforces:
   * 1. Order MUST be a Guest order (`customer_id === null`). Member orders require JWT login.
   * 2. Caller MUST prove possession of BOTH the unguessable `checkout_ref` AND matching `email_or_phone`.
   */
  async guestCancelOrder(raw: Record<string, unknown>) {
    const genericAuthError =
      'Mã bảo mật đơn hàng hoặc Email/Số điện thoại xác thực không chính xác.';
    let order: OrderRow;
    try {
      order = await this.resolveOrderByCodeOrId(
        raw.order_id ?? raw.id ?? raw.order_code ?? raw.checkout_ref
      );
    } catch (err) {
      if (err instanceof OrderError && err.code === 'NOT_FOUND') {
        throw new OrderError('FORBIDDEN', genericAuthError);
      }
      throw err;
    }

    if (order.customer_id !== null) {
      throw new OrderError(
        'FORBIDDEN',
        'Đơn hàng này thuộc tài khoản thành viên. Vui lòng đăng nhập để hủy đơn hàng.'
      );
    }

    const hasValidRef = this.verifyGuestAccessRef(order, raw);
    const hasValidContact = this.verifyOrderContactMatch(
      order,
      raw.email_or_phone ?? raw.email ?? raw.phone
    );
    if (!hasValidRef || !hasValidContact) {
      throw new OrderError('FORBIDDEN', genericAuthError);
    }

    return this.cancelOrder(
      {
        ...raw,
        order_id: Number(order.id)
      },
      { kind: 'guest' }
    );
  }

  /**
   * Authoritative Checkout Saga (`order.checkout.create.v1`).
   *
   * Sequence:
   * 1. Idempotency check (if existing order is in `FINALIZING`, resumes finalization).
   * 2. Catalog quote + GHN shipping quote.
   * 3. Reserve Inventory -> Hold Promotion coupon (if any) -> Hold Customer loyalty points (if any).
   * 4. Persist Order (`PENDING_PAYMENT`) and snapshot items/address in `order_db` BEFORE calling Payment.
   * 5. Create PaymentIntent (`CARD` or `COD`). On failure, compensate all holds and mark `CANCELLED`.
   * 6. If payment immediately succeeded (`COD` or `payable_minor === 0`), run `finalizeOrder()` to commit holds & create GHN shipment.
   */
  async createCheckout(raw: Record<string, unknown>) {
    const idempotencyKey = cleanText(raw.idempotency_key, 'idempotency_key', 180);
    const explicitCheckoutRef =
      raw.checkout_ref !== undefined && raw.checkout_ref !== null && String(raw.checkout_ref).trim() !== ''
        ? cleanText(raw.checkout_ref, 'checkout_ref', 120)
        : null;
    const customerId =
      raw.customer_id === undefined || raw.customer_id === null
        ? null
        : positiveInt(raw.customer_id, 'customer_id');
    const contactEmail = emailAddress(raw.contact_email ?? raw.guest_email, 'contact_email');
    const items = this.parseItemsInput(raw.items);
    const pointsToUse = nonNegativeInt(raw.points_to_use ?? 0, 'points_to_use', 1_000_000_000);
    if (pointsToUse > 0 && customerId === null) {
      throw new OrderError('VALIDATION_FAILED', 'Guest checkout cannot redeem loyalty points');
    }
    const couponCode =
      raw.coupon_code === undefined || raw.coupon_code === null || String(raw.coupon_code).trim() === ''
        ? null
        : cleanText(raw.coupon_code, 'coupon_code', 50).toUpperCase();
    const method: 'CARD' | 'COD' = raw.payment_method === 'COD' ? 'COD' : 'CARD';
    const ttlSeconds =
      raw.ttl_seconds === undefined || raw.ttl_seconds === null
        ? 900
        : positiveInt(raw.ttl_seconds, 'ttl_seconds', 1800);
    if (ttlSeconds < 60) throw new OrderError('VALIDATION_FAILED', 'ttl_seconds must be >= 60');

    const fingerprintInput = {
      customerId,
      contactEmail,
      items,
      pointsToUse,
      couponCode,
      method,
      shipping_address_id: raw.shipping_address_id ?? null,
      shipping_address: raw.shipping_address ?? null
    };
    const reqHash = hash(fingerprintInput);

    // 1. Check existing order by idempotency_key first (preserves cryptographically random checkout_ref on retries)
    const existingByKey = await this.db.query<OrderRow>(
      'SELECT * FROM orders WHERE idempotency_key=$1 LIMIT 1',
      [idempotencyKey]
    );
    if (existingByKey.rowCount) {
      const row = existingByKey.rows[0];
      if (
        row.request_hash !== reqHash ||
        (explicitCheckoutRef !== null && row.checkout_ref !== explicitCheckoutRef)
      ) {
        throw new OrderError('IDEMPOTENCY_CONFLICT', 'Checkout key or reference conflicts with another order');
      }
      if (row.status === 'FINALIZING' || (row.status === 'PENDING_PAYMENT' && row.payment_status === 'SUCCEEDED')) {
        return this.finalizeOrder(Number(row.id));
      }
      return this.loadOrderWithItems(Number(row.id));
    }

    const checkoutRef = explicitCheckoutRef ?? this.generateSecureCheckoutRef();
    const existingByRef = await this.db.query<OrderRow>(
      'SELECT * FROM orders WHERE checkout_ref=$1 LIMIT 1',
      [checkoutRef]
    );
    if (existingByRef.rowCount) {
      throw new OrderError('IDEMPOTENCY_CONFLICT', 'Checkout key or reference conflicts with another order');
    }

    // 2. Resolve address, Catalog quote, and Shipping quote
    const address = await this.resolveAddress(customerId, raw.shipping_address_id, raw.shipping_address);
    const catalog = await this.peers.catalogQuote(items);
    const baseQuote = computeAuthoritativeQuote({
      catalogLines: catalog.items,
      shippingFeeMinor: 0
    });
    const ship = await this.computeShippingQuote(items, address, baseQuote.subtotal_minor);

    // 3. Acquire distributed holds with automatic compensation on failure
    let inventoryReservationId: string | null = null;
    let promotionHoldId: string | null = null;
    let loyaltyHoldId: string | null = null;
    let discountMinor = 0;
    let couponId: number | null = null;

    try {
      const inv = await this.peers.inventoryReserve({
        checkout_ref: checkoutRef,
        idempotency_key: `inv:${idempotencyKey}`,
        items,
        ttl_seconds: ttlSeconds
      });
      inventoryReservationId = inv.id;

      if (couponCode) {
        if (customerId === null) {
          throw new OrderError('VALIDATION_FAILED', 'Coupon codes require a customer_id');
        }
        const promo = await this.peers.promotionHoldCreate({
          customer_id: customerId,
          code: couponCode,
          subtotal_minor: baseQuote.subtotal_minor,
          currency: 'VND',
          checkout_ref: checkoutRef,
          idempotency_key: `promo:${idempotencyKey}`,
          ttl_seconds: ttlSeconds
        });
        promotionHoldId = promo.id;
        discountMinor = promo.discount_minor;
        couponId = promo.coupon_id;
      }

      if (pointsToUse > 0 && customerId !== null) {
        const loy = await this.peers.loyaltyHoldCreate({
          customer_id: customerId,
          points: pointsToUse,
          checkout_ref: checkoutRef,
          idempotency_key: `loy:${idempotencyKey}`,
          ttl_seconds: ttlSeconds
        });
        loyaltyHoldId = loy.id;
      }
    } catch (e) {
      await this.compensateHolds({ inventoryReservationId, promotionHoldId, loyaltyHoldId });
      throw e;
    }

    const vndPerPoint = Number(process.env.V2_ORDER_LOYALTY_VND_PER_POINT || '1');
    let computed;
    try {
      computed = computeAuthoritativeQuote({
        catalogLines: catalog.items,
        discountMinor,
        loyaltyPointsToUse: pointsToUse,
        vndPerPoint,
        shippingFeeMinor: ship.shipping_fee_minor,
        carrierFeeMinor: ship.carrier_fee_minor,
        freeShippingApplied: ship.free_shipping_applied
      });
    } catch (e) {
      await this.compensateHolds({ inventoryReservationId, promotionHoldId, loyaltyHoldId });
      throw e;
    }

    // 4. Persist provisional Order BEFORE initiating Payment ("Order before payment" invariant)
    let orderId: number;
    try {
      orderId = await this.db.transaction(async c => {
        const allocId = await this.nextOrderId(c);
        await c.query(
          `INSERT INTO orders(
             id, checkout_ref, idempotency_key, request_hash, customer_id, contact_email, currency,
             subtotal_minor, discount_minor, loyalty_points_used, loyalty_discount_minor,
             shipping_fee_minor, carrier_fee_minor, free_shipping_applied, payable_minor,
             coupon_code, coupon_id, payment_method, status, saga_status,
             inventory_reservation_id, inventory_hold_status,
             promotion_hold_id, promotion_hold_status,
             loyalty_hold_id, loyalty_hold_status,
             shipping_address_id, shipping_address_snapshot, carrier, expected_delivery_at,
             expires_at
           ) VALUES(
             $1,$2,$3,$4,$5,$6,'VND',
             $7,$8,$9,$10,
             $11,$12,$13,$14,
             $15,$16,$17,'PENDING_PAYMENT','AWAITING_PAYMENT',
             $18,'ACTIVE',
             $19,$20,
             $21,$22,
             $23,$24,$25,$26,
             clock_timestamp() + ($27::integer * interval '1 second')
           )`,
          [
            allocId,
            checkoutRef,
            idempotencyKey,
            reqHash,
            customerId,
            contactEmail,
            computed.subtotal_minor,
            computed.discount_minor,
            computed.loyalty_points_used,
            computed.loyalty_discount_minor,
            computed.shipping_fee_minor,
            computed.carrier_fee_minor,
            computed.free_shipping_applied,
            computed.payable_minor,
            couponCode,
            couponId,
            method,
            inventoryReservationId,
            promotionHoldId,
            promotionHoldId ? 'ACTIVE' : 'NONE',
            loyaltyHoldId,
            loyaltyHoldId ? 'ACTIVE' : 'NONE',
            address.address_id ?? null,
            JSON.stringify(address),
            ship.carrier,
            ship.expected_delivery_at,
            ttlSeconds
          ]
        );

        for (const line of computed.items) {
          await c.query(
            `INSERT INTO order_items(
               order_id, product_id, variant_id, sku, product_name, size, color,
               quantity, unit_price_minor, line_total_minor, weight_grams
             ) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
            [
              allocId,
              line.product_id,
              line.variant_id,
              line.sku,
              line.product_name,
              line.size,
              line.color,
              line.quantity,
              line.unit_price_minor,
              line.line_total_minor,
              line.weight_grams
            ]
          );
        }

        await c.query(
          `INSERT INTO order_status_history(order_id, from_status, to_status, actor_kind, reason)
           VALUES($1, NULL, 'PENDING_PAYMENT', 'system', 'Checkout created with active resource holds')`,
          [allocId]
        );
        return allocId;
      });
    } catch (e) {
      await this.compensateHolds({ inventoryReservationId, promotionHoldId, loyaltyHoldId });
      throw e;
    }

    // 5. Create PaymentIntent in payment-service
    try {
      const pi = await this.peers.paymentIntentCreate({
        order_id: orderId,
        checkout_ref: checkoutRef,
        customer_id: customerId,
        amount_minor: computed.payable_minor,
        currency: 'VND',
        payment_method: method,
        idempotency_key: `pi:${idempotencyKey}`
      });

      const isPiSucceeded = pi.status === 'SUCCEEDED';
      await this.db.query(
        `UPDATE orders
         SET payment_intent_id=$2, provider_intent_id=$3, payment_client_secret=$4, payment_status=$5,
             status=CASE WHEN $6::boolean THEN 'FINALIZING' ELSE status END,
             saga_status=CASE WHEN $6::boolean THEN 'FINALIZING' ELSE saga_status END,
             version=version+1, updated_at=clock_timestamp()
         WHERE id=$1`,
        [orderId, pi.id, pi.provider_intent_id, pi.client_secret, pi.status, isPiSucceeded]
      );

      if (pi.status === 'SUCCEEDED') {
        return await this.finalizeOrder(orderId);
      }
      return await this.loadOrderWithItems(orderId);
    } catch (e) {
      await this.compensateHolds({ inventoryReservationId, promotionHoldId, loyaltyHoldId });
      await this.db.transaction(async c => {
        await c.query(
          `UPDATE orders
           SET status='CANCELLED', saga_status='COMPENSATED',
               inventory_hold_status='RELEASED',
               promotion_hold_status=CASE WHEN promotion_hold_id IS NOT NULL THEN 'RELEASED' ELSE 'NONE' END,
               loyalty_hold_status=CASE WHEN loyalty_hold_id IS NOT NULL THEN 'RELEASED' ELSE 'NONE' END,
               cancel_reason='Payment intent creation failed',
               cancelled_at=clock_timestamp(), version=version+1, updated_at=clock_timestamp()
           WHERE id=$1`,
          [orderId]
        );
        await this.emit(c, EVENTS.orderCancelled, {
          order_id: orderId,
          checkout_ref: checkoutRef,
          reason: 'Payment intent creation failed'
        });
      });
      throw e;
    }
  }

  /**
   * Resumable Saga Finalization (`FINALIZING` -> `CONFIRMED`).
   * Commits Inventory, Promotion, and Loyalty holds step-by-step, creates/reuses the GHN shipment,
   * and emits `order.confirmed.v1` for `notification-service`.
   * Safe to retry if interrupted mid-flight after payment succeeded.
   */
  async finalizeOrder(orderId: number) {
    positiveInt(orderId, 'order_id');
    const cur = await this.db.query<OrderRow>('SELECT * FROM orders WHERE id=$1', [orderId]);
    if (!cur.rowCount) throw new OrderError('NOT_FOUND', 'Order not found');
    let row = cur.rows[0];

    if (row.status === 'CONFIRMED' || row.status === 'PACKED' || row.status === 'SHIPPED' || row.status === 'DELIVERED') {
      return this.loadOrderWithItems(orderId);
    }
    if (row.status === 'CANCELLED' || row.status === 'EXPIRED') {
      throw new OrderError('CONFLICT', `Cannot finalize order in terminal status ${row.status}`);
    }

    // Mark order as FINALIZING before committing holds
    if (row.status === 'PENDING_PAYMENT') {
      const u = await this.db.query<OrderRow>(
        `UPDATE orders
         SET status='FINALIZING', saga_status='FINALIZING', payment_status='SUCCEEDED',
             version=version+1, updated_at=clock_timestamp()
         WHERE id=$1 RETURNING *`,
        [orderId]
      );
      row = u.rows[0];
    }

    // Step 1: Commit Inventory reservation
    if (row.inventory_reservation_id && row.inventory_hold_status !== 'COMMITTED') {
      await this.peers.inventoryCommit(row.inventory_reservation_id);
      const u = await this.db.query<OrderRow>(
        `UPDATE orders SET inventory_hold_status='COMMITTED', updated_at=clock_timestamp() WHERE id=$1 RETURNING *`,
        [orderId]
      );
      row = u.rows[0];
    }

    // Step 2: Commit Promotion hold (if present)
    if (row.promotion_hold_id && row.promotion_hold_status !== 'COMMITTED') {
      await this.peers.promotionHoldCommit(row.promotion_hold_id);
      const u = await this.db.query<OrderRow>(
        `UPDATE orders SET promotion_hold_status='COMMITTED', updated_at=clock_timestamp() WHERE id=$1 RETURNING *`,
        [orderId]
      );
      row = u.rows[0];
    }

    // Step 3: Commit Customer Loyalty hold (if present)
    if (row.loyalty_hold_id && row.loyalty_hold_status !== 'COMMITTED') {
      await this.peers.loyaltyHoldCommit(row.loyalty_hold_id);
      const u = await this.db.query<OrderRow>(
        `UPDATE orders SET loyalty_hold_status='COMMITTED', updated_at=clock_timestamp() WHERE id=$1 RETURNING *`,
        [orderId]
      );
      row = u.rows[0];
    }

    // Step 4: Create or reuse GHN Shipment when destination has GHN district/ward
    const itemRows = await this.db.query<OrderItemRow>(
      'SELECT * FROM order_items WHERE order_id=$1 ORDER BY id',
      [orderId]
    );
    const addr = row.shipping_address_snapshot;
    let trackingNumber = row.tracking_number;
    let shipmentStatus = row.shipment_status;
    let expectedDeliveryAt = row.expected_delivery_at ? new Date(row.expected_delivery_at).toISOString() : null;

    if (!trackingNumber && addr && addr.to_district_id && addr.to_ward_code) {
      try {
        const parcel = buildParcel(itemRows.rows.map(i => i.quantity), {
          item_weight_g: 700,
          length_cm: 32,
          width_cm: 22,
          height_per_item_cm: 12
        });
        const ensured = await this.shipping.ensureShipment({
          client_order_code: row.checkout_ref,
          receiver_name: addr.receiver_name,
          receiver_phone: addr.phone,
          receiver_address: `${addr.address_line}, ${addr.district}, ${addr.city}`,
          destination: {
            district_id: addr.to_district_id,
            ward_code: addr.to_ward_code
          },
          parcel,
          insurance_value_vnd: Number(row.subtotal_minor),
          cod_amount_vnd: row.payment_method === 'COD' ? Number(row.payable_minor) : 0,
          items: itemRows.rows.map(i => ({
            name: i.product_name,
            sku: i.sku,
            quantity: i.quantity,
            unit_price_vnd: Number(i.unit_price_minor),
            unit_weight_g: i.weight_grams
          })),
          note: `Order #${orderId}`,
          required_note: 'CHOXEMHANGKHONGTHU'
        });
        trackingNumber = ensured.provider_order_code;
        shipmentStatus = 'READY_TO_PICK';
        if (ensured.expected_delivery_at) expectedDeliveryAt = ensured.expected_delivery_at;
      } catch (e) {
        this.log.warn(`GHN shipment creation deferred for order ${orderId}: ${(e as Error).message}`);
      }
    }

    // Step 5: Transition to CONFIRMED and emit order.confirmed.v1 transactionally
    await this.db.transaction(async c => {
      const locked = await c.query<OrderRow>('SELECT * FROM orders WHERE id=$1 FOR UPDATE', [orderId]);
      if (['CONFIRMED', 'PACKED', 'SHIPPED', 'DELIVERED'].includes(locked.rows[0].status)) return;
      const finalShipStatus = shipmentStatus !== 'NONE' ? shipmentStatus : row.shipment_status;
      await c.query(
        `UPDATE orders
         SET status='CONFIRMED', saga_status='COMPLETED',
             tracking_number=COALESCE($2, tracking_number),
             shipment_status=$3,
             expected_delivery_at=COALESCE($4::timestamptz, expected_delivery_at),
             confirmed_at=clock_timestamp(), version=version+1, updated_at=clock_timestamp()
         WHERE id=$1`,
        [orderId, trackingNumber, finalShipStatus, expectedDeliveryAt]
      );
      await c.query(
        `INSERT INTO order_status_history(order_id, from_status, to_status, actor_kind, reason)
         VALUES($1, 'FINALIZING', 'CONFIRMED', 'system', 'All holds committed and order confirmed')`,
        [orderId]
      );
      await this.emit(c, EVENTS.orderConfirmed, {
        order_id: orderId,
        checkout_ref: row.checkout_ref,
        customer_id: row.customer_id === null ? null : Number(row.customer_id),
        contact_email: row.contact_email,
        currency: 'VND',
        total_minor: Number(row.payable_minor),
        tracking_number: trackingNumber,
        items: itemRows.rows.map(i => ({
          product_name: i.product_name,
          quantity: i.quantity,
          line_total_minor: Number(i.line_total_minor)
        }))
      });
    });

    return this.loadOrderWithItems(orderId);
  }

  /**
   * Authoritative payment quote lookup (`order.payment-quote.get.v1`).
   */
  async getPaymentQuote(raw: Record<string, unknown>) {
    let r;
    if (raw.order_id !== undefined) {
      r = await this.db.query<OrderRow>('SELECT * FROM orders WHERE id=$1', [positiveInt(raw.order_id, 'order_id')]);
    } else if (raw.checkout_ref !== undefined) {
      r = await this.db.query<OrderRow>('SELECT * FROM orders WHERE checkout_ref=$1', [
        cleanText(raw.checkout_ref, 'checkout_ref', 120)
      ]);
    } else {
      throw new OrderError('VALIDATION_FAILED', 'order_id or checkout_ref is required');
    }
    if (!r.rowCount) throw new OrderError('NOT_FOUND', 'Order not found');
    const row = r.rows[0];
    return {
      order_id: Number(row.id),
      checkout_ref: row.checkout_ref,
      customer_id: row.customer_id === null ? null : Number(row.customer_id),
      currency: row.currency.trim(),
      subtotal_minor: Number(row.subtotal_minor),
      discount_minor: Number(row.discount_minor),
      loyalty_discount_minor: Number(row.loyalty_discount_minor),
      shipping_fee_minor: Number(row.shipping_fee_minor),
      payable_minor: Number(row.payable_minor),
      status: row.status
    };
  }

  async getOrder(raw: Record<string, unknown>, actor: { kind: string; subject_id?: string }) {
    const orderId = positiveInt(raw.order_id ?? raw.id, 'order_id');
    const order = await this.loadOrderWithItems(orderId);
    if (actor.kind === 'customer') {
      if (order.customer_id === null || String(order.customer_id) !== String(actor.subject_id)) {
        throw new OrderError('FORBIDDEN', 'Customer cannot access another account order');
      }
    }
    return order;
  }

  async listOrders(raw: Record<string, unknown>, actor: { kind: string; subject_id?: string }) {
    const page = raw.page === undefined ? 1 : positiveInt(raw.page, 'page', 100000);
    const limit = raw.limit === undefined ? 20 : positiveInt(raw.limit, 'limit', 100);
    let customerId: number | null =
      raw.customer_id === undefined || raw.customer_id === null
        ? null
        : positiveInt(raw.customer_id, 'customer_id');

    if (actor.kind === 'customer') {
      if (!actor.subject_id) throw new OrderError('FORBIDDEN', 'Customer subject_id required');
      const actorCid = positiveInt(Number(actor.subject_id), 'customer_id');
      if (customerId !== null && customerId !== actorCid) {
        throw new OrderError('FORBIDDEN', 'Customer cannot list another account orders');
      }
      customerId = actorCid;
    }

    const statusFilter =
      raw.status === undefined || raw.status === null ? null : cleanText(raw.status, 'status', 32);

    const rows = await this.db.query<OrderRow>(
      `SELECT * FROM orders
       WHERE ($1::bigint IS NULL OR customer_id=$1)
         AND ($2::text IS NULL OR status=$2)
       ORDER BY created_at DESC, id DESC
       LIMIT $3 OFFSET $4`,
      [customerId, statusFilter, limit, (page - 1) * limit]
    );
    const count = await this.db.query<{ total: number }>(
      `SELECT count(*)::integer AS total FROM orders
       WHERE ($1::bigint IS NULL OR customer_id=$1)
         AND ($2::text IS NULL OR status=$2)`,
      [customerId, statusFilter]
    );

    const orderIds = rows.rows.map(r => r.id);
    const itemsByOrder = new Map<string, OrderItemRow[]>();
    if (orderIds.length > 0) {
      const allItems = await this.db.query<OrderItemRow>(
        'SELECT * FROM order_items WHERE order_id = ANY($1::bigint[]) ORDER BY order_id, id',
        [orderIds]
      );
      for (const item of allItems.rows) {
        const key = String(item.order_id);
        const list = itemsByOrder.get(key);
        if (list) list.push(item);
        else itemsByOrder.set(key, [item]);
      }
    }

    const results = rows.rows.map(r => this.presentOrder(r, itemsByOrder.get(String(r.id)) || []));
    return {
      data: results,
      page,
      limit,
      total: count.rows[0].total
    };
  }

  /**
   * Cancel an order before it reaches `SHIPPED` (`order.cancel.v1`).
   * - If `PENDING_PAYMENT`: cancels PaymentIntent and releases all active holds.
   * - If `CONFIRMED` or `PACKED`: triggers full Payment Refund (`payment.refund.create.v1`), cancels GHN shipment,
   *   and refunds redeemed loyalty points (`customer.loyalty.adjust.v1` with `source_type='REFUND'`).
   */
  async cancelOrder(raw: Record<string, unknown>, actor: { kind: string; subject_id?: string }) {
    const orderId = positiveInt(raw.order_id ?? raw.id, 'order_id');
    const key = cleanText(raw.idempotency_key, 'idempotency_key', 180);
    const reason = cleanText(raw.reason ?? 'Customer requested cancellation', 'reason', 250);

    const found = await this.db.query<OrderRow>('SELECT * FROM orders WHERE id=$1', [orderId]);
    if (!found.rowCount) throw new OrderError('NOT_FOUND', 'Order not found');
    const order = found.rows[0];

    if (actor.kind === 'customer') {
      if (order.customer_id === null || String(order.customer_id) !== String(actor.subject_id)) {
        throw new OrderError('FORBIDDEN', 'Customer cannot cancel another account order');
      }
    }

    if (order.status === 'CANCELLED') {
      return this.loadOrderWithItems(orderId);
    }
    if (!canCancelOrder(order.status)) {
      throw new OrderError('CONFLICT', `Order in status ${order.status} cannot be cancelled`);
    }

    if (order.status === 'PENDING_PAYMENT') {
      if (order.payment_intent_id) {
        await this.peers.paymentIntentCancel(orderId, `cancel-pi:${key}`).catch(() => undefined);
      }
      await this.compensateHolds({
        inventoryReservationId: order.inventory_reservation_id,
        promotionHoldId: order.promotion_hold_id,
        loyaltyHoldId: order.loyalty_hold_id
      });
    } else {
      // Order was already CONFIRMED or PACKED -> trigger Refund, cancel GHN shipment, and return redeemed points
      if (order.payment_intent_id && Number(order.payable_minor) > 0) {
        await this.peers.paymentRefundCreate({
          order_id: orderId,
          amount_minor: Number(order.payable_minor),
          reason,
          idempotency_key: `refund:${orderId}:${key}`
        });
      }
      if (order.tracking_number) {
        await this.shipping.cancelShipment(order.tracking_number).catch(e => {
          this.log.warn(`GHN cancel warning for ${order.tracking_number}: ${(e as Error).message}`);
        });
      }
      if (order.customer_id !== null && order.loyalty_points_used > 0 && order.loyalty_hold_status === 'COMMITTED') {
        await this.peers
          .loyaltyAdjust({
            customer_id: Number(order.customer_id),
            delta_points: order.loyalty_points_used,
            source_type: 'REFUND',
            source_ref: `order-cancel:${orderId}`,
            idempotency_key: `loyalty-refund:${orderId}`,
            reason: `Refund redeemed points for cancelled order #${orderId}`
          })
          .catch(e => {
            this.log.warn(`Loyalty point refund warning for order ${orderId}: ${(e as Error).message}`);
          });
      }
    }

    await this.db.transaction(async c => {
      const locked = await c.query<OrderRow>('SELECT * FROM orders WHERE id=$1 FOR UPDATE', [orderId]);
      const cur = locked.rows[0];
      if (cur.status === 'CANCELLED') return;
      const wasConfirmed = cur.status === 'CONFIRMED' || cur.status === 'PACKED';
      const cancelPaymentStatus = wasConfirmed ? 'REFUNDED' : 'CANCELED';
      const cancelSagaStatus = wasConfirmed ? 'REFUNDED' : 'COMPENSATED';
      await c.query(
        `UPDATE orders
         SET status='CANCELLED',
             saga_status=$2,
             payment_status=$3,
             inventory_hold_status=CASE WHEN inventory_hold_status='ACTIVE' THEN 'RELEASED' ELSE inventory_hold_status END,
             promotion_hold_status=CASE WHEN promotion_hold_status='ACTIVE' THEN 'RELEASED' ELSE promotion_hold_status END,
             loyalty_hold_status=CASE WHEN loyalty_hold_status='ACTIVE' THEN 'RELEASED' ELSE loyalty_hold_status END,
             shipment_status=CASE WHEN tracking_number IS NOT NULL THEN 'CANCELLED' ELSE shipment_status END,
             cancel_reason=$4,
             cancelled_at=clock_timestamp(), version=version+1, updated_at=clock_timestamp()
         WHERE id=$1`,
        [orderId, cancelSagaStatus, cancelPaymentStatus, reason]
      );
      await c.query(
        `INSERT INTO order_status_history(order_id, from_status, to_status, actor_kind, reason)
         VALUES($1, $2, 'CANCELLED', $3, $4)`,
        [orderId, cur.status, actor.kind, reason]
      );
      await this.emit(c, EVENTS.orderCancelled, {
        order_id: orderId,
        checkout_ref: cur.checkout_ref,
        customer_id: cur.customer_id === null ? null : Number(cur.customer_id),
        refunded: wasConfirmed,
        reason
      });
    });

    return this.loadOrderWithItems(orderId);
  }

  /**
   * Award loyalty points (`EARN`) when an order transitions to `DELIVERED`.
   * Idempotent per `order_id` (`source_type='ORDER'`, `source_ref=String(orderId)`).
   */
  private async awardLoyaltyOnDelivered(order: OrderRow) {
    if (order.customer_id === null || order.loyalty_earn_status === 'AWARDED') return;
    const earnRateBps = Number(process.env.V2_ORDER_EARN_RATE_BPS || '100');
    const earned = computeLoyaltyPointsEarned(
      Number(order.subtotal_minor),
      Number(order.discount_minor),
      Number(order.loyalty_discount_minor),
      earnRateBps
    );
    if (earned <= 0) {
      await this.db.query("UPDATE orders SET loyalty_earn_status='SKIPPED' WHERE id=$1", [order.id]);
      return;
    }
    try {
      await this.peers.loyaltyAdjust({
        customer_id: Number(order.customer_id),
        delta_points: earned,
        source_type: 'ORDER',
        source_ref: String(order.id),
        idempotency_key: `order-earn:${order.id}`,
        reason: `Points earned for delivered order #${order.id}`
      });
      await this.db.query(
        "UPDATE orders SET loyalty_points_earned=$2, loyalty_earn_status='AWARDED', updated_at=clock_timestamp() WHERE id=$1",
        [order.id, earned]
      );
    } catch (e) {
      this.log.warn(`Loyalty earn adjustment deferred for order ${order.id}: ${(e as Error).message}`);
    }
  }

  /**
   * Admin or carrier status transition (`CONFIRMED -> PACKED -> SHIPPED -> DELIVERED`).
   */
  async adminUpdateStatus(raw: Record<string, unknown>, actorKind = 'admin') {
    const orderId = positiveInt(raw.order_id ?? raw.id, 'order_id');
    const nextStatus = cleanText(raw.status, 'status', 32) as OrderStatus;
    if (!['PACKED', 'SHIPPED', 'DELIVERED'].includes(nextStatus)) {
      throw new OrderError('VALIDATION_FAILED', 'status must be PACKED, SHIPPED, or DELIVERED');
    }
    const trackingNumber =
      raw.tracking_number === undefined || raw.tracking_number === null
        ? null
        : cleanText(raw.tracking_number, 'tracking_number', 80);
    const carrier =
      raw.carrier === undefined || raw.carrier === null ? null : cleanText(raw.carrier, 'carrier', 40);

    const updatedRow = await this.db.transaction(async c => {
      const locked = await c.query<OrderRow>('SELECT * FROM orders WHERE id=$1 FOR UPDATE', [orderId]);
      if (!locked.rowCount) throw new OrderError('NOT_FOUND', 'Order not found');
      const cur = locked.rows[0];
      if (cur.status === nextStatus) return cur;
      if (!canTransitionOrderStatus(cur.status, nextStatus)) {
        throw new OrderError('CONFLICT', `Cannot transition order from ${cur.status} to ${nextStatus}`);
      }
      const mappedShipStatus =
        nextStatus === 'PACKED'
          ? 'PICKED'
          : nextStatus === 'SHIPPED'
            ? 'IN_TRANSIT'
            : nextStatus === 'DELIVERED'
              ? 'DELIVERED'
              : null;
      const shippedAt = nextStatus === 'SHIPPED' ? (cur.shipped_at ?? new Date()) : cur.shipped_at;
      const deliveredAt = nextStatus === 'DELIVERED' ? (cur.delivered_at ?? new Date()) : cur.delivered_at;

      const u = await c.query<OrderRow>(
        `UPDATE orders
         SET status=$2,
             carrier=COALESCE($3, carrier),
             tracking_number=COALESCE($4, tracking_number),
             shipment_status=COALESCE($5, shipment_status),
             shipped_at=$6,
             delivered_at=$7,
             version=version+1, updated_at=clock_timestamp()
         WHERE id=$1 RETURNING *`,
        [orderId, nextStatus, carrier, trackingNumber, mappedShipStatus, shippedAt, deliveredAt]
      );
      await c.query(
        `INSERT INTO order_status_history(order_id, from_status, to_status, actor_kind, reason)
         VALUES($1, $2, $3, $4, $5)`,
        [orderId, cur.status, nextStatus, actorKind, `Order transitioned to ${nextStatus}`]
      );
      if (nextStatus === 'SHIPPED') {
        await this.emit(c, EVENTS.orderShipped, {
          order_id: orderId,
          checkout_ref: cur.checkout_ref,
          customer_id: cur.customer_id === null ? null : Number(cur.customer_id),
          carrier: u.rows[0].carrier,
          tracking_number: u.rows[0].tracking_number
        });
      }
      if (nextStatus === 'DELIVERED') {
        await this.emit(c, EVENTS.orderDelivered, {
          order_id: orderId,
          checkout_ref: cur.checkout_ref,
          customer_id: cur.customer_id === null ? null : Number(cur.customer_id),
          total_minor: Number(cur.payable_minor)
        });
      }
      return u.rows[0];
    });

    if (nextStatus === 'DELIVERED') {
      await this.awardLoyaltyOnDelivered(updatedRow);
    }
    return this.loadOrderWithItems(orderId);
  }

  /**
   * Accept a GHN carrier webhook (`order.shipping.webhook.accept.v1`), enforce forward-only shipment status transitions,
   * and advance the Order lifecycle (`PACKED`, `SHIPPED`, `DELIVERED` + Loyalty Earn).
   */
  async acceptShippingWebhook(raw: Record<string, unknown>) {
    const evt = this.shipping.acceptWebhook(raw.secret, raw.body);
    if (!evt.status) {
      return { event_key: evt.event_key, applied: false, reason: 'UNKNOWN_GHN_STATUS' };
    }

    const found = await this.db.query<OrderRow>(
      'SELECT * FROM orders WHERE tracking_number=$1 OR checkout_ref=$2 LIMIT 1',
      [evt.provider_order_code, evt.client_order_code ?? '']
    );
    if (!found.rowCount) {
      throw new OrderError('NOT_FOUND', `Order not found for shipment ${evt.provider_order_code}`);
    }
    const order = found.rows[0];
    const currentShipStatus =
      order.shipment_status === 'NONE' ? null : (order.shipment_status as ShipmentStatus);

    if (!canApplyShipmentStatus(currentShipStatus, evt.status)) {
      return { event_key: evt.event_key, applied: false, reason: 'IGNORED_OUT_OF_ORDER_STATUS' };
    }

    const mappedOrderStatus = mapShipmentToOrderStatus(evt.status, order.status);
    if (mappedOrderStatus && mappedOrderStatus !== order.status) {
      await this.adminUpdateStatus(
        {
          order_id: Number(order.id),
          status: mappedOrderStatus,
          tracking_number: evt.provider_order_code
        },
        'system'
      );
    }

    await this.db.query(
      'UPDATE orders SET shipment_status=$2, tracking_number=COALESCE(tracking_number, $3), updated_at=clock_timestamp() WHERE id=$1',
      [order.id, evt.status, evt.provider_order_code]
    );

    return {
      event_key: evt.event_key,
      applied: true,
      order_id: Number(order.id),
      shipment_status: evt.status,
      order_status: mappedOrderStatus ?? order.status
    };
  }

  /**
   * Consume a payment domain event (`payment.succeeded.v1` or `payment.canceled.v1`) idempotently via `order_inbox`.
   */
  async handlePaymentEvent(topic: string, messageId: string, payload: Record<string, unknown>) {
    cleanText(messageId, 'message_id', 180);
    const orderId = positiveInt(payload.order_id, 'order_id');

    const alreadyProcessed = await this.db.query(
      'SELECT 1 FROM order_inbox WHERE message_id=$1',
      [messageId]
    );
    if (alreadyProcessed.rowCount) {
      return { duplicate: true, order_id: orderId };
    }

    if (topic === EVENTS.paymentSucceeded) {
      await this.finalizeOrder(orderId);
      await this.db.query(
        `INSERT INTO order_inbox(message_id, topic, order_id)
         VALUES($1, $2, $3) ON CONFLICT (message_id) DO NOTHING`,
        [messageId, topic, orderId]
      );
      return { duplicate: false, order_id: orderId, status: 'CONFIRMED' };
    }

    if (topic === EVENTS.paymentCanceled) {
      const found = await this.db.query<OrderRow>('SELECT * FROM orders WHERE id=$1', [orderId]);
      if (found.rowCount && found.rows[0].status === 'PENDING_PAYMENT') {
        await this.cancelOrder(
          {
            order_id: orderId,
            idempotency_key: `pay-canceled:${messageId}`,
            reason: 'Payment intent was canceled'
          },
          { kind: 'system' }
        );
      }
      await this.db.query(
        `INSERT INTO order_inbox(message_id, topic, order_id)
         VALUES($1, $2, $3) ON CONFLICT (message_id) DO NOTHING`,
        [messageId, topic, orderId]
      );
      return { duplicate: false, order_id: orderId, status: 'CANCELLED' };
    }

    await this.db.query(
      `INSERT INTO order_inbox(message_id, topic, order_id)
       VALUES($1, $2, $3) ON CONFLICT (message_id) DO NOTHING`,
      [messageId, topic, orderId]
    );
    return { duplicate: false, order_id: orderId };
  }

  /**
   * Background expiry sweep for `PENDING_PAYMENT` orders past `expires_at` (`order.expired.v1`).
   */
  async expirePendingOrders(limit = 20): Promise<number> {
    positiveInt(limit, 'limit', 100);
    const candidates = await this.db.query<OrderRow>(
      `SELECT * FROM orders
       WHERE status='PENDING_PAYMENT' AND expires_at <= clock_timestamp()
       ORDER BY expires_at, id LIMIT $1`,
      [limit]
    );
    let count = 0;
    for (const row of candidates.rows) {
      const orderId = Number(row.id);
      if (row.payment_intent_id) {
        await this.peers.paymentIntentCancel(orderId, `expire-pi:${orderId}`).catch(() => undefined);
      }
      await this.compensateHolds({
        inventoryReservationId: row.inventory_reservation_id,
        promotionHoldId: row.promotion_hold_id,
        loyaltyHoldId: row.loyalty_hold_id
      });
      const expired = await this.db.transaction(async c => {
        const locked = await c.query<OrderRow>(
          "SELECT * FROM orders WHERE id=$1 AND status='PENDING_PAYMENT' AND expires_at <= clock_timestamp() FOR UPDATE",
          [orderId]
        );
        if (!locked.rowCount) return false;
        await c.query(
          `UPDATE orders
           SET status='EXPIRED', saga_status='COMPENSATED',
               inventory_hold_status=CASE WHEN inventory_hold_status='ACTIVE' THEN 'RELEASED' ELSE inventory_hold_status END,
               promotion_hold_status=CASE WHEN promotion_hold_status='ACTIVE' THEN 'RELEASED' ELSE promotion_hold_status END,
               loyalty_hold_status=CASE WHEN loyalty_hold_status='ACTIVE' THEN 'RELEASED' ELSE loyalty_hold_status END,
               cancel_reason='Checkout TTL expired',
               cancelled_at=clock_timestamp(), version=version+1, updated_at=clock_timestamp()
           WHERE id=$1`,
          [orderId]
        );
        await c.query(
          `INSERT INTO order_status_history(order_id, from_status, to_status, actor_kind, reason)
           VALUES($1, 'PENDING_PAYMENT', 'EXPIRED', 'system', 'Checkout TTL expired')`,
          [orderId]
        );
        await this.emit(c, EVENTS.orderExpired, {
          order_id: orderId,
          checkout_ref: row.checkout_ref,
          customer_id: row.customer_id === null ? null : Number(row.customer_id)
        });
        return true;
      });
      if (expired) count++;
    }
    return count;
  }

  getShippingProvinces() {
    return this.shipping.provinces();
  }

  getShippingDistricts(provinceId: unknown) {
    return this.shipping.districts(provinceId);
  }

  getShippingWards(districtId: unknown) {
    return this.shipping.wards(districtId);
  }

  getShippingFeeQuote(input: Record<string, unknown>) {
    console.log('[order-service getShippingFeeQuote input]:', JSON.stringify(input));
    try {
      const rawItems = Array.isArray(input?.items) && input.items.length > 0 ? input.items : [{ quantity: 1 }];
      const sanitizedItems = rawItems.map((it: any) => ({
        quantity: Math.max(1, parseInt(String(it?.quantity || 1), 10) || 1)
      }));

      const dest = input?.destination as any;
      const districtId = parseInt(String(dest?.district_id), 10) || 1442;
      const ward = String(dest?.ward_code || '').trim() || '20101';

      return this.shipping.quote({
        items: sanitizedItems,
        destination: { district_id: districtId, ward_code: ward },
        subtotal_vnd: Math.round(Number(String(input?.subtotal_vnd ?? input?.subtotal_minor ?? 0).replace(/[^0-9.]/g, '')) || 0),
        cod_amount_vnd: input?.cod_amount_vnd !== undefined ? Math.round(Number(input.cod_amount_vnd)) : undefined
      });
    } catch (err) {
      console.error('[order-service getShippingFeeQuote error]:', err);
      throw err;
    }
  }

  /**
   * Authoritative SQL Analytics Engine (`order.analytics.summary.get.v1`).
   * Executes 5 parallel PostgreSQL aggregations over `orders` and `order_items`
   * with Period-over-Period comparison and continuous time-series buckets.
   */
  async getAnalyticsSummary(raw: Record<string, unknown> = {}) {
    const rawRange = String(raw.range || '30d').toLowerCase().trim();
    const range: '7d' | '30d' | '90d' | 'all' =
      rawRange === '7d' || rawRange === '30d' || rawRange === '90d' || rawRange === 'all'
        ? rawRange
        : '30d';

    const daysMap: Record<'7d' | '30d' | '90d', number> = { '7d': 7, '30d': 30, '90d': 90 };
    const windowDays = range === 'all' ? null : daysMap[range];

    // 1. KPI & Period-over-Period SQL Aggregation
    const kpiPromise =
      windowDays !== null
        ? this.db.query<{
            net_revenue_minor: string;
            gross_revenue_minor: string;
            discount_total_minor: string;
            loyalty_discount_minor: string;
            loyalty_points_used: string;
            loyalty_points_earned: string;
            shipping_total_minor: string;
            total_orders: number;
            valid_orders: number;
            delivered_orders: number;
            in_transit_orders: number;
            processing_orders: number;
            pending_payment_orders: number;
            cancelled_orders: number;
            expired_orders: number;
            prev_net_revenue_minor: string;
            prev_total_orders: number;
            prev_valid_orders: number;
          }>(
            `WITH bounds AS (
               SELECT
                 clock_timestamp() - ($1::int * interval '1 day') AS curr_start,
                 clock_timestamp() - (($1::int * 2) * interval '1 day') AS prev_start
             )
             SELECT
               COALESCE(SUM(o.payable_minor) FILTER (
                 WHERE o.created_at >= b.curr_start
                   AND o.status IN ('CONFIRMED','PACKED','SHIPPED','DELIVERED')
               ), 0)::bigint AS net_revenue_minor,
               COALESCE(SUM(o.subtotal_minor) FILTER (
                 WHERE o.created_at >= b.curr_start
                   AND o.status IN ('CONFIRMED','PACKED','SHIPPED','DELIVERED')
               ), 0)::bigint AS gross_revenue_minor,
               COALESCE(SUM(o.discount_minor) FILTER (
                 WHERE o.created_at >= b.curr_start
                   AND o.status IN ('CONFIRMED','PACKED','SHIPPED','DELIVERED')
               ), 0)::bigint AS discount_total_minor,
               COALESCE(SUM(o.loyalty_discount_minor) FILTER (
                 WHERE o.created_at >= b.curr_start
                   AND o.status IN ('CONFIRMED','PACKED','SHIPPED','DELIVERED')
               ), 0)::bigint AS loyalty_discount_minor,
               COALESCE(SUM(o.loyalty_points_used) FILTER (
                 WHERE o.created_at >= b.curr_start
                   AND o.status IN ('CONFIRMED','PACKED','SHIPPED','DELIVERED')
               ), 0)::bigint AS loyalty_points_used,
               COALESCE(SUM(o.loyalty_points_earned) FILTER (
                 WHERE o.created_at >= b.curr_start
                   AND o.status IN ('CONFIRMED','PACKED','SHIPPED','DELIVERED')
               ), 0)::bigint AS loyalty_points_earned,
               COALESCE(SUM(o.shipping_fee_minor) FILTER (
                 WHERE o.created_at >= b.curr_start
                   AND o.status IN ('CONFIRMED','PACKED','SHIPPED','DELIVERED')
               ), 0)::bigint AS shipping_total_minor,
               COUNT(*) FILTER (WHERE o.created_at >= b.curr_start)::int AS total_orders,
               COUNT(*) FILTER (
                 WHERE o.created_at >= b.curr_start
                   AND o.status IN ('CONFIRMED','PACKED','SHIPPED','DELIVERED')
               )::int AS valid_orders,
               COUNT(*) FILTER (
                 WHERE o.created_at >= b.curr_start AND o.status = 'DELIVERED'
               )::int AS delivered_orders,
               COUNT(*) FILTER (
                 WHERE o.created_at >= b.curr_start AND o.status = 'SHIPPED'
               )::int AS in_transit_orders,
               COUNT(*) FILTER (
                 WHERE o.created_at >= b.curr_start AND o.status IN ('CONFIRMED','PACKED')
               )::int AS processing_orders,
               COUNT(*) FILTER (
                 WHERE o.created_at >= b.curr_start AND o.status IN ('PENDING_PAYMENT','FINALIZING')
               )::int AS pending_payment_orders,
               COUNT(*) FILTER (
                 WHERE o.created_at >= b.curr_start AND o.status = 'CANCELLED'
               )::int AS cancelled_orders,
               COUNT(*) FILTER (
                 WHERE o.created_at >= b.curr_start AND o.status = 'EXPIRED'
               )::int AS expired_orders,
               COALESCE(SUM(o.payable_minor) FILTER (
                 WHERE o.created_at >= b.prev_start AND o.created_at < b.curr_start
                   AND o.status IN ('CONFIRMED','PACKED','SHIPPED','DELIVERED')
               ), 0)::bigint AS prev_net_revenue_minor,
               COUNT(*) FILTER (
                 WHERE o.created_at >= b.prev_start AND o.created_at < b.curr_start
               )::int AS prev_total_orders,
               COUNT(*) FILTER (
                 WHERE o.created_at >= b.prev_start AND o.created_at < b.curr_start
                   AND o.status IN ('CONFIRMED','PACKED','SHIPPED','DELIVERED')
               )::int AS prev_valid_orders
             FROM bounds b
             LEFT JOIN orders o ON o.created_at >= b.prev_start`,
            [windowDays]
          )
        : this.db.query<{
            net_revenue_minor: string;
            gross_revenue_minor: string;
            discount_total_minor: string;
            loyalty_discount_minor: string;
            loyalty_points_used: string;
            loyalty_points_earned: string;
            shipping_total_minor: string;
            total_orders: number;
            valid_orders: number;
            delivered_orders: number;
            in_transit_orders: number;
            processing_orders: number;
            pending_payment_orders: number;
            cancelled_orders: number;
            expired_orders: number;
            prev_net_revenue_minor: string | null;
            prev_total_orders: number | null;
            prev_valid_orders: number | null;
          }>(
            `SELECT
               COALESCE(SUM(payable_minor) FILTER (
                 WHERE status IN ('CONFIRMED','PACKED','SHIPPED','DELIVERED')
               ), 0)::bigint AS net_revenue_minor,
               COALESCE(SUM(subtotal_minor) FILTER (
                 WHERE status IN ('CONFIRMED','PACKED','SHIPPED','DELIVERED')
               ), 0)::bigint AS gross_revenue_minor,
               COALESCE(SUM(discount_minor) FILTER (
                 WHERE status IN ('CONFIRMED','PACKED','SHIPPED','DELIVERED')
               ), 0)::bigint AS discount_total_minor,
               COALESCE(SUM(loyalty_discount_minor) FILTER (
                 WHERE status IN ('CONFIRMED','PACKED','SHIPPED','DELIVERED')
               ), 0)::bigint AS loyalty_discount_minor,
               COALESCE(SUM(loyalty_points_used) FILTER (
                 WHERE status IN ('CONFIRMED','PACKED','SHIPPED','DELIVERED')
               ), 0)::bigint AS loyalty_points_used,
               COALESCE(SUM(loyalty_points_earned) FILTER (
                 WHERE status IN ('CONFIRMED','PACKED','SHIPPED','DELIVERED')
               ), 0)::bigint AS loyalty_points_earned,
               COALESCE(SUM(shipping_fee_minor) FILTER (
                 WHERE status IN ('CONFIRMED','PACKED','SHIPPED','DELIVERED')
               ), 0)::bigint AS shipping_total_minor,
               COUNT(*)::int AS total_orders,
               COUNT(*) FILTER (WHERE status IN ('CONFIRMED','PACKED','SHIPPED','DELIVERED'))::int AS valid_orders,
               COUNT(*) FILTER (WHERE status = 'DELIVERED')::int AS delivered_orders,
               COUNT(*) FILTER (WHERE status = 'SHIPPED')::int AS in_transit_orders,
               COUNT(*) FILTER (WHERE status IN ('CONFIRMED','PACKED'))::int AS processing_orders,
               COUNT(*) FILTER (WHERE status IN ('PENDING_PAYMENT','FINALIZING'))::int AS pending_payment_orders,
               COUNT(*) FILTER (WHERE status = 'CANCELLED')::int AS cancelled_orders,
               COUNT(*) FILTER (WHERE status = 'EXPIRED')::int AS expired_orders,
               NULL::bigint AS prev_net_revenue_minor,
               NULL::int AS prev_total_orders,
               NULL::int AS prev_valid_orders
             FROM orders`
          );

    // 2. Time-Series SQL Aggregation with zero-filled buckets via generate_series
    const timeSeriesPromise =
      range === '7d' || range === '30d'
        ? this.db.query<{
            bucket_key: string;
            label: string;
            net_revenue_minor: string;
            gross_revenue_minor: string;
            orders_count: number;
            valid_orders_count: number;
            delivered_count: number;
          }>(
            `WITH series AS (
               SELECT generate_series(
                 DATE_TRUNC('day', clock_timestamp() AT TIME ZONE 'Asia/Ho_Chi_Minh') - (($1::int - 1) * interval '1 day'),
                 DATE_TRUNC('day', clock_timestamp() AT TIME ZONE 'Asia/Ho_Chi_Minh'),
                 interval '1 day'
               ) AS bucket_day
             )
             SELECT
               TO_CHAR(s.bucket_day, 'YYYY-MM-DD') AS bucket_key,
               TO_CHAR(s.bucket_day, 'DD/MM') AS label,
               COALESCE(SUM(o.payable_minor) FILTER (
                 WHERE o.status IN ('CONFIRMED','PACKED','SHIPPED','DELIVERED')
               ), 0)::bigint AS net_revenue_minor,
               COALESCE(SUM(o.subtotal_minor) FILTER (
                 WHERE o.status IN ('CONFIRMED','PACKED','SHIPPED','DELIVERED')
               ), 0)::bigint AS gross_revenue_minor,
               COUNT(o.id)::int AS orders_count,
               COUNT(o.id) FILTER (
                 WHERE o.status IN ('CONFIRMED','PACKED','SHIPPED','DELIVERED')
               )::int AS valid_orders_count,
               COUNT(o.id) FILTER (WHERE o.status = 'DELIVERED')::int AS delivered_count
             FROM series s
             LEFT JOIN orders o
               ON DATE_TRUNC('day', o.created_at AT TIME ZONE 'Asia/Ho_Chi_Minh') = s.bucket_day
             GROUP BY s.bucket_day
             ORDER BY s.bucket_day ASC`,
            [windowDays]
          )
        : range === '90d'
          ? this.db.query<{
              bucket_key: string;
              label: string;
              net_revenue_minor: string;
              gross_revenue_minor: string;
              orders_count: number;
              valid_orders_count: number;
              delivered_count: number;
            }>(
              `WITH series AS (
                 SELECT generate_series(
                   DATE_TRUNC('week', (clock_timestamp() - interval '84 days') AT TIME ZONE 'Asia/Ho_Chi_Minh'),
                   DATE_TRUNC('week', clock_timestamp() AT TIME ZONE 'Asia/Ho_Chi_Minh'),
                   interval '1 week'
                 ) AS bucket_week
               )
               SELECT
                 TO_CHAR(s.bucket_week, 'YYYY-MM-DD') AS bucket_key,
                 TO_CHAR(s.bucket_week, 'DD/MM') AS label,
                 COALESCE(SUM(o.payable_minor) FILTER (
                   WHERE o.status IN ('CONFIRMED','PACKED','SHIPPED','DELIVERED')
                 ), 0)::bigint AS net_revenue_minor,
                 COALESCE(SUM(o.subtotal_minor) FILTER (
                   WHERE o.status IN ('CONFIRMED','PACKED','SHIPPED','DELIVERED')
                 ), 0)::bigint AS gross_revenue_minor,
                 COUNT(o.id)::int AS orders_count,
                 COUNT(o.id) FILTER (
                   WHERE o.status IN ('CONFIRMED','PACKED','SHIPPED','DELIVERED')
                 )::int AS valid_orders_count,
                 COUNT(o.id) FILTER (WHERE o.status = 'DELIVERED')::int AS delivered_count
               FROM series s
               LEFT JOIN orders o
                 ON DATE_TRUNC('week', o.created_at AT TIME ZONE 'Asia/Ho_Chi_Minh') = s.bucket_week
               GROUP BY s.bucket_week
               ORDER BY s.bucket_week ASC`
            )
          : this.db.query<{
              bucket_key: string;
              label: string;
              net_revenue_minor: string;
              gross_revenue_minor: string;
              orders_count: number;
              valid_orders_count: number;
              delivered_count: number;
            }>(
              `WITH series AS (
                 SELECT generate_series(
                   DATE_TRUNC('month', (clock_timestamp() - interval '5 months') AT TIME ZONE 'Asia/Ho_Chi_Minh'),
                   DATE_TRUNC('month', clock_timestamp() AT TIME ZONE 'Asia/Ho_Chi_Minh'),
                   interval '1 month'
                 ) AS bucket_month
               )
               SELECT
                 TO_CHAR(s.bucket_month, 'YYYY-MM') AS bucket_key,
                 'T' || TO_CHAR(s.bucket_month, 'MM/YYYY') AS label,
                 COALESCE(SUM(o.payable_minor) FILTER (
                   WHERE o.status IN ('CONFIRMED','PACKED','SHIPPED','DELIVERED')
                 ), 0)::bigint AS net_revenue_minor,
                 COALESCE(SUM(o.subtotal_minor) FILTER (
                   WHERE o.status IN ('CONFIRMED','PACKED','SHIPPED','DELIVERED')
                 ), 0)::bigint AS gross_revenue_minor,
                 COUNT(o.id)::int AS orders_count,
                 COUNT(o.id) FILTER (
                   WHERE o.status IN ('CONFIRMED','PACKED','SHIPPED','DELIVERED')
                 )::int AS valid_orders_count,
                 COUNT(o.id) FILTER (WHERE o.status = 'DELIVERED')::int AS delivered_count
               FROM series s
               LEFT JOIN orders o
                 ON DATE_TRUNC('month', o.created_at AT TIME ZONE 'Asia/Ho_Chi_Minh') = s.bucket_month
               GROUP BY s.bucket_month
               ORDER BY s.bucket_month ASC`
            );

    const whereFilter = windowDays !== null ? 'WHERE o.created_at >= clock_timestamp() - ($1::int * interval \'1 day\')' : '';
    const filterArgs = windowDays !== null ? [windowDays] : [];

    // 3. Status Breakdown SQL Aggregation
    const statusBreakdownPromise = this.db.query<{
      status: string;
      count: number;
      amount_minor: string;
    }>(
      `SELECT
         o.status,
         COUNT(*)::int AS count,
         COALESCE(SUM(o.payable_minor), 0)::bigint AS amount_minor
       FROM orders o
       ${whereFilter}
       GROUP BY o.status
       ORDER BY count DESC, o.status ASC`,
      filterArgs
    );

    // 4. Payment Method Split SQL Aggregation
    const paymentSplitPromise = this.db.query<{
      payment_method: string;
      orders_count: number;
      valid_orders_count: number;
      net_revenue_minor: string;
    }>(
      `SELECT
         o.payment_method,
         COUNT(*)::int AS orders_count,
         COUNT(*) FILTER (WHERE o.status IN ('CONFIRMED','PACKED','SHIPPED','DELIVERED'))::int AS valid_orders_count,
         COALESCE(SUM(o.payable_minor) FILTER (
           WHERE o.status IN ('CONFIRMED','PACKED','SHIPPED','DELIVERED')
         ), 0)::bigint AS net_revenue_minor
       FROM orders o
       ${whereFilter}
       GROUP BY o.payment_method
       ORDER BY o.payment_method ASC`,
      filterArgs
    );

    // 5. Top 5 Best-Selling Products SQL Aggregation
    const topProductsWhere =
      windowDays !== null
        ? "WHERE o.status IN ('CONFIRMED','PACKED','SHIPPED','DELIVERED') AND o.created_at >= clock_timestamp() - ($1::int * interval '1 day')"
        : "WHERE o.status IN ('CONFIRMED','PACKED','SHIPPED','DELIVERED')";
    const topProductsPromise = this.db.query<{
      product_id: string;
      product_name: string;
      sku: string;
      units_sold: number;
      revenue_minor: string;
      order_count: number;
    }>(
      `SELECT
         oi.product_id,
         MAX(oi.product_name) AS product_name,
         MAX(oi.sku) AS sku,
         COALESCE(SUM(oi.quantity), 0)::int AS units_sold,
         COALESCE(SUM(oi.line_total_minor), 0)::bigint AS revenue_minor,
         COUNT(DISTINCT oi.order_id)::int AS order_count
       FROM order_items oi
       JOIN orders o ON o.id = oi.order_id
       ${topProductsWhere}
       GROUP BY oi.product_id
       ORDER BY units_sold DESC, revenue_minor DESC, oi.product_id ASC
       LIMIT 5`,
      filterArgs
    );

    const [kpiRes, tsRes, statusRes, payRes, topRes] = await Promise.all([
      kpiPromise,
      timeSeriesPromise,
      statusBreakdownPromise,
      paymentSplitPromise,
      topProductsPromise
    ]);

    const kRow = kpiRes.rows[0] || {
      net_revenue_minor: '0',
      gross_revenue_minor: '0',
      discount_total_minor: '0',
      loyalty_discount_minor: '0',
      loyalty_points_used: '0',
      loyalty_points_earned: '0',
      shipping_total_minor: '0',
      total_orders: 0,
      valid_orders: 0,
      delivered_orders: 0,
      in_transit_orders: 0,
      processing_orders: 0,
      pending_payment_orders: 0,
      cancelled_orders: 0,
      expired_orders: 0,
      prev_net_revenue_minor: null,
      prev_total_orders: null,
      prev_valid_orders: null
    };

    const netRevenueMinor = Number(kRow.net_revenue_minor || 0);
    const grossRevenueMinor = Number(kRow.gross_revenue_minor || 0);
    const validOrders = Number(kRow.valid_orders || 0);
    const totalOrders = Number(kRow.total_orders || 0);
    const deliveredOrders = Number(kRow.delivered_orders || 0);
    const cancelledOrders = Number(kRow.cancelled_orders || 0);
    const aovMinor = validOrders > 0 ? Math.round(netRevenueMinor / validOrders) : 0;
    const finalizedForSla = deliveredOrders + cancelledOrders;
    const fulfillmentRate =
      finalizedForSla > 0 ? Math.round((deliveredOrders / finalizedForSla) * 1000) / 10 : 0;

    const prevNetRevenueMinor =
      kRow.prev_net_revenue_minor !== null && kRow.prev_net_revenue_minor !== undefined
        ? Number(kRow.prev_net_revenue_minor)
        : null;
    const prevTotalOrders =
      kRow.prev_total_orders !== null && kRow.prev_total_orders !== undefined
        ? Number(kRow.prev_total_orders)
        : null;

    const revenueGrowthPct =
      prevNetRevenueMinor !== null && prevNetRevenueMinor > 0
        ? Math.round(((netRevenueMinor - prevNetRevenueMinor) / prevNetRevenueMinor) * 1000) / 10
        : null;
    const ordersGrowthPct =
      prevTotalOrders !== null && prevTotalOrders > 0
        ? Math.round(((totalOrders - prevTotalOrders) / prevTotalOrders) * 1000) / 10
        : null;

    const payMap = new Map<
      string,
      { orders_count: number; valid_orders_count: number; net_revenue_minor: number }
    >();
    payMap.set('CARD', { orders_count: 0, valid_orders_count: 0, net_revenue_minor: 0 });
    payMap.set('COD', { orders_count: 0, valid_orders_count: 0, net_revenue_minor: 0 });

    for (const row of payRes.rows) {
      const m = String(row.payment_method || 'COD').toUpperCase();
      payMap.set(m, {
        orders_count: Number(row.orders_count || 0),
        valid_orders_count: Number(row.valid_orders_count || 0),
        net_revenue_minor: Number(row.net_revenue_minor || 0)
      });
    }

    const paymentMethodSplit = Array.from(payMap.entries()).map(([method, val]) => ({
      payment_method: method,
      orders_count: val.orders_count,
      valid_orders_count: val.valid_orders_count,
      net_revenue_minor: val.net_revenue_minor,
      share_pct:
        netRevenueMinor > 0 ? Math.round((val.net_revenue_minor / netRevenueMinor) * 1000) / 10 : 0
    }));

    const topProducts = topRes.rows.map((p, idx) => {
      const rev = Number(p.revenue_minor || 0);
      return {
        rank: idx + 1,
        product_id: Number(p.product_id),
        product_name: p.product_name,
        sku: p.sku,
        units_sold: Number(p.units_sold || 0),
        revenue_minor: rev,
        order_count: Number(p.order_count || 0),
        revenue_share_pct:
          grossRevenueMinor > 0 ? Math.round((rev / grossRevenueMinor) * 1000) / 10 : 0
      };
    });

    return {
      range,
      generated_at: new Date().toISOString(),
      kpis: {
        net_revenue_minor: netRevenueMinor,
        gross_revenue_minor: grossRevenueMinor,
        discount_total_minor: Number(kRow.discount_total_minor || 0),
        loyalty_discount_minor: Number(kRow.loyalty_discount_minor || 0),
        loyalty_points_used: Number(kRow.loyalty_points_used || 0),
        loyalty_points_earned: Number(kRow.loyalty_points_earned || 0),
        shipping_total_minor: Number(kRow.shipping_total_minor || 0),
        aov_minor: aovMinor,
        total_orders: totalOrders,
        valid_orders: validOrders,
        delivered_orders: deliveredOrders,
        in_transit_orders: Number(kRow.in_transit_orders || 0),
        processing_orders: Number(kRow.processing_orders || 0),
        pending_payment_orders: Number(kRow.pending_payment_orders || 0),
        cancelled_orders: cancelledOrders,
        expired_orders: Number(kRow.expired_orders || 0),
        fulfillment_rate: fulfillmentRate,
        prev_net_revenue_minor: prevNetRevenueMinor,
        prev_total_orders: prevTotalOrders,
        revenue_growth_pct: revenueGrowthPct,
        orders_growth_pct: ordersGrowthPct
      },
      time_series: tsRes.rows.map(r => ({
        bucket_key: r.bucket_key,
        label: r.label,
        net_revenue_minor: Number(r.net_revenue_minor || 0),
        gross_revenue_minor: Number(r.gross_revenue_minor || 0),
        orders_count: Number(r.orders_count || 0),
        valid_orders_count: Number(r.valid_orders_count || 0),
        delivered_count: Number(r.delivered_count || 0)
      })),
      status_breakdown: statusRes.rows.map(r => ({
        status: r.status,
        count: Number(r.count || 0),
        amount_minor: Number(r.amount_minor || 0)
      })),
      payment_method_split: paymentMethodSplit,
      top_products: topProducts
    };
  }

  // ============================================================================
  // ITEM #2: POST-DELIVERY RETURN / RMA & 4-SERVICE DISTRIBUTED SETTLEMENT SAGA
  // ============================================================================

  private presentReturn(row: Record<string, any>, items: Array<Record<string, any>> = []) {
    return {
      id: Number(row.id),
      rma_code: String(row.rma_code),
      order_id: Number(row.order_id),
      order_code: `AD-${row.order_id}`,
      customer_id:
        row.customer_id === null || row.customer_id === undefined
          ? null
          : Number(row.customer_id),
      is_guest_order: row.customer_id === null || row.customer_id === undefined,
      status: String(row.status),
      reason_code: String(row.reason_code),
      reason_detail: String(row.reason_detail),
      evidence_urls: Array.isArray(row.evidence_urls) ? row.evidence_urls : [],
      return_ratio: Number(row.return_ratio ?? 1),
      returned_subtotal_minor: Number(row.returned_subtotal_minor ?? 0),
      refund_minor: Number(row.refund_minor ?? 0),
      refund_method: String(row.refund_method),
      bank_info: row.bank_info ?? null,
      payment_refund_id: row.payment_refund_id ?? null,
      inventory_restocked: Boolean(row.inventory_restocked),
      loyalty_reversed: Boolean(row.loyalty_reversed),
      loyalty_points_clawed_back: Number(row.loyalty_points_clawed_back ?? 0),
      loyalty_points_refunded: Number(row.loyalty_points_refunded ?? 0),
      loyalty_credit_points_granted: Number(row.loyalty_credit_points_granted ?? 0),
      admin_note: row.admin_note ?? null,
      reviewed_by: row.reviewed_by ?? null,
      created_at: iso(row.created_at),
      approved_at: iso(row.approved_at),
      received_at: iso(row.received_at),
      refunded_at: iso(row.refunded_at),
      rejected_at: iso(row.rejected_at),
      updated_at: iso(row.updated_at),
      items: items.map(it => ({
        id: Number(it.id),
        return_id: Number(it.return_id),
        order_item_id: Number(it.order_item_id),
        product_id: Number(it.product_id),
        variant_id: Number(it.variant_id),
        sku: String(it.sku),
        product_name: String(it.product_name),
        size: it.size ?? null,
        color: it.color ?? null,
        ordered_qty: Number(it.ordered_qty),
        return_qty: Number(it.return_qty),
        unit_price_minor: Number(it.unit_price_minor),
        line_refund_minor: Number(it.line_refund_minor)
      }))
    };
  }

  private async loadReturnWithItems(returnId: number) {
    const r = await this.db.query<Record<string, any>>(
      'SELECT * FROM order_returns WHERE id=$1',
      [returnId]
    );
    if (!r.rowCount) throw new OrderError('NOT_FOUND', 'RMA return request not found');
    const items = await this.db.query<Record<string, any>>(
      'SELECT * FROM order_return_items WHERE return_id=$1 ORDER BY id ASC',
      [returnId]
    );
    return this.presentReturn(r.rows[0], items.rows);
  }

  /**
   * Public Guest Return / RMA creation strictly verified by BOTH `checkout_ref` (unguessable secret)
   * and `email_or_phone`, and restricted to Guest orders (`customer_id === null`).
   */
  async guestCreateReturnRequest(raw: Record<string, unknown>) {
    const genericAuthError =
      'Mã bảo mật đơn hàng hoặc Email/Số điện thoại xác thực không chính xác.';
    let order: OrderRow;
    try {
      order = await this.resolveOrderByCodeOrId(
        raw.order_id ?? raw.id ?? raw.order_code ?? raw.checkout_ref
      );
    } catch (err) {
      if (err instanceof OrderError && err.code === 'NOT_FOUND') {
        throw new OrderError('FORBIDDEN', genericAuthError);
      }
      throw err;
    }

    if (order.customer_id !== null) {
      throw new OrderError(
        'FORBIDDEN',
        'Đơn hàng này thuộc tài khoản thành viên. Vui lòng đăng nhập để gửi yêu cầu đổi trả.'
      );
    }

    const hasValidRef = this.verifyGuestAccessRef(order, raw);
    const hasValidContact = this.verifyOrderContactMatch(
      order,
      raw.email_or_phone ?? raw.email ?? raw.phone
    );
    if (!hasValidRef || !hasValidContact) {
      throw new OrderError('FORBIDDEN', genericAuthError);
    }

    return this.createReturnRequest(
      {
        ...raw,
        order_id: Number(order.id),
        _contact_verified: true
      },
      { kind: 'guest' }
    );
  }

  /**
   * Customer or Verified Guest creates a Post-Delivery Return / RMA request (`order.return.create.v1`).
   */
  async createReturnRequest(
    raw: Record<string, unknown>,
    actor: { kind: string; subject_id?: string }
  ) {
    const orderId = positiveInt(raw.order_id ?? raw.id, 'order_id');
    const key = cleanText(raw.idempotency_key ?? randomUUID(), 'idempotency_key', 180);
    const reasonCodeRaw = String(raw.reason_code || 'SIZE_MISMATCH').toUpperCase().trim();
    const validReasons = ['SIZE_MISMATCH', 'DEFECTIVE', 'WRONG_ITEM', 'CHANGED_MIND', 'OTHER'] as const;
    if (!validReasons.includes(reasonCodeRaw as any)) {
      throw new OrderError('VALIDATION_FAILED', 'Invalid return reason_code');
    }
    const reasonCode = reasonCodeRaw as (typeof validReasons)[number];
    const reasonDetail = cleanText(raw.reason_detail, 'reason_detail', 500);
    if (reasonDetail.length < 5) {
      throw new OrderError('VALIDATION_FAILED', 'Mô tả lý do đổi trả tối thiểu 5 ký tự');
    }

    const rawEvidence = Array.isArray(raw.evidence_urls) ? raw.evidence_urls : [];
    const evidenceUrls = rawEvidence
      .filter((u): u is string => typeof u === 'string' && u.trim().length > 0)
      .map(u => u.trim().slice(0, 600))
      .slice(0, 6);

    // Check idempotency first
    const existingByKey = await this.db.query<Record<string, any>>(
      'SELECT id FROM order_returns WHERE idempotency_key=$1',
      [key]
    );
    if (existingByKey.rowCount) {
      return this.loadReturnWithItems(Number(existingByKey.rows[0].id));
    }

    const found = await this.db.query<OrderRow>('SELECT * FROM orders WHERE id=$1', [orderId]);
    if (!found.rowCount) throw new OrderError('NOT_FOUND', 'Order not found');
    const order = found.rows[0];

    if (actor.kind === 'customer') {
      if (order.customer_id === null || String(order.customer_id) !== String(actor.subject_id)) {
        throw new OrderError('FORBIDDEN', 'Customer cannot create return request for another account order');
      }
    } else if (actor.kind === 'guest') {
      if (raw._contact_verified !== true) {
        const matched = this.verifyOrderContactMatch(
          order,
          raw.email_or_phone ?? raw.email ?? raw.phone
        );
        if (!matched) {
          throw new OrderError(
            'FORBIDDEN',
            'Email hoặc Số điện thoại xác thực không khớp với đơn hàng này.'
          );
        }
      }
    }

    if (order.status !== 'DELIVERED') {
      throw new OrderError(
        'CONFLICT',
        `Chỉ đơn hàng đã giao thành công (DELIVERED) mới có thể yêu cầu đổi/trả (hiện tại: ${order.status})`
      );
    }

    // Return Window validation (default 14 days from delivered_at or updated_at)
    const windowDays = Math.max(1, Number(process.env.V2_ORDER_RETURN_WINDOW_DAYS || '14'));
    const deliveredRef = order.delivered_at ? new Date(order.delivered_at) : new Date(order.updated_at);
    const ageMs = Date.now() - deliveredRef.getTime();
    if (ageMs > windowDays * 86400 * 1000) {
      throw new OrderError(
        'CONFLICT',
        `Đơn hàng đã quá thời hạn đổi trả ${windowDays} ngày kể từ ngày giao hàng`
      );
    }

    // Prevent duplicate active or refunded RMA on the same order
    const activeRma = await this.db.query<Record<string, any>>(
      `SELECT id, rma_code, status FROM order_returns
       WHERE order_id=$1 AND status IN ('REQUESTED','APPROVED','RECEIVED','REFUNDED')
       LIMIT 1`,
      [orderId]
    );
    if (activeRma.rowCount) {
      throw new OrderError(
        'CONFLICT',
        `Đơn hàng này đã có hồ sơ đổi trả ${activeRma.rows[0].rma_code} ở trạng thái ${activeRma.rows[0].status}`
      );
    }

    const orderItemsRes = await this.db.query<OrderItemRow>(
      'SELECT * FROM order_items WHERE order_id=$1 ORDER BY id ASC',
      [orderId]
    );
    if (!orderItemsRes.rowCount) {
      throw new OrderError('CONFLICT', 'Order has no items to return');
    }

    // Parse requested items (or default to returning all items in the order if omitted)
    const rawItems = Array.isArray(raw.items) && raw.items.length > 0
      ? raw.items
      : orderItemsRes.rows.map(oi => ({
          order_item_id: Number(oi.id),
          variant_id: Number(oi.variant_id),
          quantity: oi.quantity
        }));

    const selectedLines: Array<{
      orderItem: OrderItemRow;
      returnQty: number;
    }> = [];
    const seenOrderItemIds = new Set<number>();

    for (const entry of rawItems) {
      if (!entry || typeof entry !== 'object') continue;
      const e = entry as Record<string, unknown>;
      const targetOrderItemId = e.order_item_id !== undefined ? Number(e.order_item_id) : null;
      const targetVariantId = e.variant_id !== undefined ? Number(e.variant_id) : null;
      const qty = positiveInt(e.quantity ?? e.return_qty, 'return_qty', 10000);

      const matched = orderItemsRes.rows.find(oi =>
        (targetOrderItemId !== null && Number(oi.id) === targetOrderItemId) ||
        (targetVariantId !== null && Number(oi.variant_id) === targetVariantId)
      );
      if (!matched) {
        throw new OrderError('VALIDATION_FAILED', 'Sản phẩm yêu cầu trả không thuộc đơn hàng này');
      }
      const oiId = Number(matched.id);
      if (seenOrderItemIds.has(oiId)) {
        throw new OrderError('VALIDATION_FAILED', 'Trùng dòng sản phẩm trong yêu cầu đổi trả');
      }
      if (qty > matched.quantity) {
        throw new OrderError(
          'VALIDATION_FAILED',
          `Số lượng trả (${qty}) vượt quá số lượng đã mua (${matched.quantity}) của sản phẩm ${matched.product_name}`
        );
      }
      seenOrderItemIds.add(oiId);
      selectedLines.push({ orderItem: matched, returnQty: qty });
    }

    if (selectedLines.length === 0) {
      throw new OrderError('VALIDATION_FAILED', 'Vui lòng chọn ít nhất 1 sản phẩm để đổi/trả');
    }

    // Determine refund method based on payment_method and Guest vs Member status
    let refundMethod: 'STRIPE_REFUND' | 'BANK_TRANSFER' | 'LOYALTY_CREDIT';
    let bankInfo: Record<string, string> | null = null;
    if (order.payment_method === 'CARD') {
      refundMethod = 'STRIPE_REFUND';
    } else if (order.customer_id === null) {
      // Pure Guest COD orders do not have a Nike Member Loyalty Wallet -> enforce BANK_TRANSFER
      const requestedMethod = String(raw.refund_method || 'BANK_TRANSFER').toUpperCase().trim();
      if (requestedMethod === 'LOYALTY_CREDIT') {
        throw new OrderError(
          'VALIDATION_FAILED',
          'Đơn hàng khách vãng lai (Guest) không có Ví Điểm Nike Member — vui lòng chọn hoàn tiền qua Chuyển khoản ngân hàng (BANK_TRANSFER)'
        );
      }
      refundMethod = 'BANK_TRANSFER';
      const rawBank = (raw.bank_info && typeof raw.bank_info === 'object' ? raw.bank_info : {}) as Record<string, unknown>;
      const bankName = cleanText(rawBank.bank_name, 'bank_name', 100);
      const accountNumber = cleanText(rawBank.account_number, 'account_number', 50);
      const accountHolder = cleanText(rawBank.account_holder, 'account_holder', 100);
      bankInfo = {
        bank_name: bankName,
        account_number: accountNumber,
        account_holder: accountHolder
      };
    } else {
      const requestedMethod = String(raw.refund_method || 'LOYALTY_CREDIT').toUpperCase().trim();
      refundMethod = requestedMethod === 'BANK_TRANSFER' ? 'BANK_TRANSFER' : 'LOYALTY_CREDIT';
      if (refundMethod === 'BANK_TRANSFER') {
        const rawBank = (raw.bank_info && typeof raw.bank_info === 'object' ? raw.bank_info : {}) as Record<string, unknown>;
        const bankName = cleanText(rawBank.bank_name, 'bank_name', 100);
        const accountNumber = cleanText(rawBank.account_number, 'account_number', 50);
        const accountHolder = cleanText(rawBank.account_holder, 'account_holder', 100);
        bankInfo = {
          bank_name: bankName,
          account_number: accountNumber,
          account_holder: accountHolder
        };
      }
    }

    const quote = computeProRataReturnQuote({
      orderSubtotalMinor: Number(order.subtotal_minor),
      orderPayableMinor: Number(order.payable_minor),
      orderShippingFeeMinor: Number(order.shipping_fee_minor),
      orderLoyaltyPointsEarned: Number(order.loyalty_points_earned || 0),
      orderLoyaltyEarnStatus: String(order.loyalty_earn_status || 'NONE'),
      orderLoyaltyPointsUsed: Number(order.loyalty_points_used || 0),
      orderLoyaltyHoldStatus: String(order.loyalty_hold_status || 'NONE'),
      reasonCode,
      refundMethod,
      lines: selectedLines.map(l => ({
        orderItemId: Number(l.orderItem.id),
        unitPriceMinor: Number(l.orderItem.unit_price_minor),
        orderedQty: l.orderItem.quantity,
        returnQty: l.returnQty
      }))
    });

    const createdId = await this.db.transaction(async c => {
      await c.query("SELECT pg_advisory_xact_lock(hashtext('order_returns_code_alloc'))");
      const seqRes = await c.query<{ next_id: string }>(
        'SELECT (COALESCE(MAX(id), 0) + 1)::bigint AS next_id FROM order_returns'
      );
      const nextId = Number(seqRes.rows[0].next_id);
      const ymd = new Date().toISOString().slice(0, 10).replace(/-/g, '');
      const rmaCode = `RMA-${ymd}-${String(nextId).padStart(4, '0')}`;

      const ins = await c.query<{ id: string }>(
        `INSERT INTO order_returns(
           id, rma_code, order_id, customer_id, status,
           reason_code, reason_detail, evidence_urls,
           return_ratio, returned_subtotal_minor, refund_minor,
           refund_method, bank_info,
           loyalty_points_clawed_back, loyalty_points_refunded, loyalty_credit_points_granted,
           idempotency_key
         ) VALUES (
           $1, $2, $3, $4, 'REQUESTED',
           $5, $6, $7::jsonb,
           $8, $9, $10,
           $11, $12::jsonb,
           $13, $14, $15,
           $16
         ) RETURNING id`,
        [
          nextId,
          rmaCode,
          orderId,
          order.customer_id === null ? null : Number(order.customer_id),
          reasonCode,
          reasonDetail,
          JSON.stringify(evidenceUrls),
          quote.return_ratio,
          quote.returned_subtotal_minor,
          quote.refund_minor,
          refundMethod,
          bankInfo ? JSON.stringify(bankInfo) : null,
          quote.target_clawback_points,
          quote.refunded_redeemed_points,
          quote.cod_loyalty_credit_points,
          key
        ]
      );
      const returnId = Number(ins.rows[0].id);

      for (const l of selectedLines) {
        const lineQuote = quote.line_refunds.find(x => x.order_item_id === Number(l.orderItem.id));
        await c.query(
          `INSERT INTO order_return_items(
             return_id, order_item_id, product_id, variant_id, sku, product_name,
             size, color, ordered_qty, return_qty, unit_price_minor, line_refund_minor
           ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
          [
            returnId,
            Number(l.orderItem.id),
            Number(l.orderItem.product_id),
            Number(l.orderItem.variant_id),
            l.orderItem.sku,
            l.orderItem.product_name,
            l.orderItem.size,
            l.orderItem.color,
            l.orderItem.quantity,
            l.returnQty,
            Number(l.orderItem.unit_price_minor),
            lineQuote?.line_refund_minor ?? Number(l.orderItem.unit_price_minor) * l.returnQty
          ]
        );
      }

      await c.query(
        `UPDATE orders SET return_status='REQUESTED', version=version+1, updated_at=clock_timestamp()
         WHERE id=$1`,
        [orderId]
      );
      await c.query(
        `INSERT INTO order_status_history(order_id, from_status, to_status, actor_kind, reason)
         VALUES($1, 'DELIVERED', 'DELIVERED', $2, $3)`,
        [orderId, actor.kind, `Khách tạo yêu cầu đổi trả ${rmaCode} (${reasonCode})`]
      );
      await this.emit(c, EVENTS.orderReturnRequested, {
        return_id: returnId,
        rma_code: rmaCode,
        order_id: orderId,
        customer_id: order.customer_id === null ? null : Number(order.customer_id),
        contact_email: order.contact_email,
        reason_code: reasonCode,
        refund_minor: quote.refund_minor,
        refund_method: refundMethod
      });

      return returnId;
    });

    return this.loadReturnWithItems(createdId);
  }

  /**
   * List all RMA return records for a specific order (`order.return.list-by-order.v1`).
   */
  async listOrderReturns(
    raw: Record<string, unknown>,
    actor: { kind: string; subject_id?: string }
  ) {
    const orderId = positiveInt(raw.order_id ?? raw.id, 'order_id');
    const found = await this.db.query<OrderRow>('SELECT id, customer_id FROM orders WHERE id=$1', [orderId]);
    if (!found.rowCount) throw new OrderError('NOT_FOUND', 'Order not found');
    const order = found.rows[0];

    if (actor.kind === 'customer') {
      if (order.customer_id === null || String(order.customer_id) !== String(actor.subject_id)) {
        throw new OrderError('FORBIDDEN', 'Customer cannot view return records of another account');
      }
    }

    const rmas = await this.db.query<Record<string, any>>(
      'SELECT * FROM order_returns WHERE order_id=$1 ORDER BY id DESC',
      [orderId]
    );
    if (!rmas.rowCount) return [];

    const returnIds = rmas.rows.map(r => Number(r.id));
    const itemsRes = await this.db.query<Record<string, any>>(
      'SELECT * FROM order_return_items WHERE return_id = ANY($1::bigint[]) ORDER BY id ASC',
      [returnIds]
    );
    const itemsByReturn = new Map<number, Array<Record<string, any>>>();
    for (const it of itemsRes.rows) {
      const rid = Number(it.return_id);
      const list = itemsByReturn.get(rid) || [];
      list.push(it);
      itemsByReturn.set(rid, list);
    }

    return rmas.rows.map(r => this.presentReturn(r, itemsByReturn.get(Number(r.id)) || []));
  }

  /**
   * Admin list all RMA requests with KPIs, status filter, and search (`order.return.admin.list.v1`).
   */
  async adminListReturns(raw: Record<string, unknown> = {}) {
    const page = raw.page === undefined ? 1 : positiveInt(raw.page, 'page', 100000);
    const limit = raw.limit === undefined ? 50 : positiveInt(raw.limit, 'limit', 100);
    const statusFilter = typeof raw.status === 'string' && raw.status.trim() !== '' && raw.status.toUpperCase() !== 'ALL'
      ? raw.status.toUpperCase().trim()
      : null;
    const q = typeof raw.q === 'string' && raw.q.trim() !== '' ? raw.q.trim() : null;

    const clauses: string[] = [];
    const params: unknown[] = [];

    if (statusFilter) {
      params.push(statusFilter);
      clauses.push(`r.status = $${params.length}`);
    }
    if (q) {
      params.push(`%${q}%`);
      const pIdx = params.length;
      clauses.push(
        `(r.rma_code ILIKE $${pIdx} OR CAST(r.order_id AS TEXT) ILIKE $${pIdx} OR r.reason_detail ILIKE $${pIdx} OR o.contact_email ILIKE $${pIdx})`
      );
    }

    const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';

    const [kpiRes, listRes, countRes] = await Promise.all([
      this.db.query<{
        total_count: number;
        requested_count: number;
        approved_count: number;
        received_count: number;
        refunded_count: number;
        rejected_count: number;
        total_refunded_minor: string;
      }>(
        `SELECT
           COUNT(*)::int AS total_count,
           COUNT(*) FILTER (WHERE status = 'REQUESTED')::int AS requested_count,
           COUNT(*) FILTER (WHERE status = 'APPROVED')::int AS approved_count,
           COUNT(*) FILTER (WHERE status = 'RECEIVED')::int AS received_count,
           COUNT(*) FILTER (WHERE status = 'REFUNDED')::int AS refunded_count,
           COUNT(*) FILTER (WHERE status = 'REJECTED')::int AS rejected_count,
           COALESCE(SUM(refund_minor) FILTER (WHERE status = 'REFUNDED'), 0)::bigint AS total_refunded_minor
         FROM order_returns`
      ),
      this.db.query<Record<string, any>>(
        `SELECT r.*, o.contact_email, o.payment_method AS order_payment_method,
                o.payable_minor AS order_payable_minor, o.shipping_address_snapshot
         FROM order_returns r
         JOIN orders o ON o.id = r.order_id
         ${whereSql}
         ORDER BY r.created_at DESC, r.id DESC
         LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
        [...params, limit, (page - 1) * limit]
      ),
      this.db.query<{ total: number }>(
        `SELECT COUNT(*)::int AS total
         FROM order_returns r
         JOIN orders o ON o.id = r.order_id
         ${whereSql}`,
        params
      )
    ]);

    const returnIds = listRes.rows.map(r => Number(r.id));
    const itemsByReturn = new Map<number, Array<Record<string, any>>>();
    if (returnIds.length > 0) {
      const itemsRes = await this.db.query<Record<string, any>>(
        'SELECT * FROM order_return_items WHERE return_id = ANY($1::bigint[]) ORDER BY id ASC',
        [returnIds]
      );
      for (const it of itemsRes.rows) {
        const rid = Number(it.return_id);
        const arr = itemsByReturn.get(rid) || [];
        arr.push(it);
        itemsByReturn.set(rid, arr);
      }
    }

    const kRow = kpiRes.rows[0] || {
      total_count: 0,
      requested_count: 0,
      approved_count: 0,
      received_count: 0,
      refunded_count: 0,
      rejected_count: 0,
      total_refunded_minor: '0'
    };

    const data = listRes.rows.map(r => ({
      ...this.presentReturn(r, itemsByReturn.get(Number(r.id)) || []),
      contact_email: r.contact_email,
      customer_name: r.shipping_address_snapshot?.receiver_name || r.contact_email?.split('@')[0] || `Customer #${r.customer_id}`,
      customer_phone: r.shipping_address_snapshot?.phone || '',
      order_payment_method: r.order_payment_method,
      order_payable_minor: Number(r.order_payable_minor ?? 0)
    }));

    return {
      data,
      total: countRes.rows[0]?.total ?? data.length,
      page,
      limit,
      kpis: {
        total_count: Number(kRow.total_count || 0),
        requested_count: Number(kRow.requested_count || 0),
        approved_count: Number(kRow.approved_count || 0),
        received_count: Number(kRow.received_count || 0),
        refunded_count: Number(kRow.refunded_count || 0),
        rejected_count: Number(kRow.rejected_count || 0),
        total_refunded_minor: Number(kRow.total_refunded_minor || 0)
      }
    };
  }

  /**
   * Admin inspect full RMA record with original order context (`order.return.admin.get.v1`).
   */
  async adminGetReturn(raw: Record<string, unknown>) {
    const returnId = positiveInt(raw.return_id ?? raw.id, 'return_id');
    const rma = await this.loadReturnWithItems(returnId);
    const order = await this.loadOrderWithItems(rma.order_id);
    return {
      ...rma,
      contact_email: order.contact_email,
      customer_name: order.shipping_address?.receiver_name || order.contact_email?.split('@')[0] || `Customer #${rma.customer_id}`,
      customer_phone: order.shipping_address?.phone || '',
      order_payment_method: order.payment_method,
      order_payable_minor: order.payable_minor,
      order
    };
  }

  /**
   * Admin approve (`APPROVED`) or reject (`REJECTED`) an RMA request (`order.return.admin.review.v1`).
   */
  async adminReviewReturn(
    raw: Record<string, unknown>,
    actor: { kind: string; subject_id?: string }
  ) {
    const returnId = positiveInt(raw.return_id ?? raw.id, 'return_id');
    const action = String(raw.action ?? raw.status ?? '').toUpperCase().trim();
    if (action !== 'APPROVED' && action !== 'REJECTED') {
      throw new OrderError('VALIDATION_FAILED', 'action must be APPROVED or REJECTED');
    }
    const adminNote = typeof raw.admin_note === 'string' && raw.admin_note.trim()
      ? cleanText(raw.admin_note, 'admin_note', 500)
      : null;

    if (action === 'REJECTED' && (!adminNote || adminNote.length < 5)) {
      throw new OrderError('VALIDATION_FAILED', 'Vui lòng nhập lý do từ chối tối thiểu 5 ký tự');
    }

    await this.db.transaction(async c => {
      const locked = await c.query<Record<string, any>>(
        'SELECT * FROM order_returns WHERE id=$1 FOR UPDATE',
        [returnId]
      );
      if (!locked.rowCount) throw new OrderError('NOT_FOUND', 'RMA return request not found');
      const cur = locked.rows[0];

      if (cur.status === action) return;
      if (action === 'APPROVED' && cur.status !== 'REQUESTED') {
        throw new OrderError('CONFLICT', `Cannot approve RMA in status ${cur.status}`);
      }
      if (action === 'REJECTED' && !['REQUESTED', 'APPROVED'].includes(cur.status)) {
        throw new OrderError('CONFLICT', `Cannot reject RMA in status ${cur.status}`);
      }

      const reviewer = actor.subject_id ? `admin:${actor.subject_id}` : 'admin';
      await c.query(
        `UPDATE order_returns
         SET status=$2::text,
             admin_note=COALESCE($3, admin_note),
             reviewed_by=$4,
             approved_at=CASE WHEN $2::text='APPROVED' THEN clock_timestamp() ELSE approved_at END,
             rejected_at=CASE WHEN $2::text='REJECTED' THEN clock_timestamp() ELSE rejected_at END,
             updated_at=clock_timestamp()
         WHERE id=$1`,
        [returnId, action, adminNote, reviewer]
      );

      await c.query(
        `UPDATE orders SET return_status=$2, version=version+1, updated_at=clock_timestamp()
         WHERE id=$1`,
        [Number(cur.order_id), action]
      );

      const orderRes = await c.query<{ contact_email: string }>(
        'SELECT contact_email FROM orders WHERE id=$1',
        [Number(cur.order_id)]
      );

      await this.emit(c, EVENTS.orderReturnReviewed, {
        return_id: returnId,
        rma_code: cur.rma_code,
        order_id: Number(cur.order_id),
        customer_id: Number(cur.customer_id),
        contact_email: orderRes.rows[0]?.contact_email || '',
        status: action,
        admin_note: adminNote,
        refund_minor: Number(cur.refund_minor)
      });
    });

    return this.adminGetReturn({ return_id: returnId });
  }

  /**
   * Admin confirms warehouse has received and inspected returned goods (`order.return.admin.receive.v1`).
   */
  async adminReceiveReturn(
    raw: Record<string, unknown>,
    actor: { kind: string; subject_id?: string }
  ) {
    const returnId = positiveInt(raw.return_id ?? raw.id, 'return_id');
    const adminNote = typeof raw.admin_note === 'string' && raw.admin_note.trim()
      ? cleanText(raw.admin_note, 'admin_note', 500)
      : null;

    await this.db.transaction(async c => {
      const locked = await c.query<Record<string, any>>(
        'SELECT * FROM order_returns WHERE id=$1 FOR UPDATE',
        [returnId]
      );
      if (!locked.rowCount) throw new OrderError('NOT_FOUND', 'RMA return request not found');
      const cur = locked.rows[0];

      if (cur.status === 'RECEIVED') return;
      if (cur.status !== 'APPROVED') {
        throw new OrderError(
          'CONFLICT',
          `Chỉ hồ sơ đã duyệt (APPROVED) mới có thể xác nhận nhận hàng hoàn (hiện tại: ${cur.status})`
        );
      }

      const reviewer = actor.subject_id ? `admin:${actor.subject_id}` : 'admin';
      await c.query(
        `UPDATE order_returns
         SET status='RECEIVED',
             admin_note=COALESCE($2, admin_note),
             reviewed_by=$3,
             received_at=clock_timestamp(),
             updated_at=clock_timestamp()
         WHERE id=$1`,
        [returnId, adminNote, reviewer]
      );

      await c.query(
        `UPDATE orders SET return_status='RECEIVED', version=version+1, updated_at=clock_timestamp()
         WHERE id=$1`,
        [Number(cur.order_id)]
      );
    });

    return this.adminGetReturn({ return_id: returnId });
  }

  /**
   * 4-Service Distributed RMA Settlement Saga (`order.return.admin.settle.v1`).
   * Executes with step-wise idempotent checkpointing:
   *  1. Payment Refund (`payment-service` Stripe refund or COD settlement ref)
   *  2. Inventory Restock (`inventory-service` +return_qty per variant)
   *  3. Loyalty Reversal & Credit (`customer-service` safe clamped clawback + redeemed refund + COD credit)
   *  4. Outbox Notification (`notification-service` email confirmation)
   */
  async adminSettleReturn(
    raw: Record<string, unknown>,
    actor: { kind: string; subject_id?: string }
  ) {
    const returnId = positiveInt(raw.return_id ?? raw.id, 'return_id');
    const adminNote = typeof raw.admin_note === 'string' && raw.admin_note.trim()
      ? cleanText(raw.admin_note, 'admin_note', 500)
      : null;

    const rmaRes = await this.db.query<Record<string, any>>(
      'SELECT * FROM order_returns WHERE id=$1',
      [returnId]
    );
    if (!rmaRes.rowCount) throw new OrderError('NOT_FOUND', 'RMA return request not found');
    const rma = rmaRes.rows[0];

    // Idempotent fast-return if already settled
    if (rma.status === 'REFUNDED') {
      return this.adminGetReturn({ return_id: returnId });
    }
    if (rma.status !== 'RECEIVED') {
      throw new OrderError(
        'CONFLICT',
        `Hồ sơ RMA phải ở trạng thái đã nhận hàng hoàn (RECEIVED) trước khi chốt hoàn tiền (hiện tại: ${rma.status})`
      );
    }

    const orderRes = await this.db.query<OrderRow>(
      'SELECT * FROM orders WHERE id=$1',
      [Number(rma.order_id)]
    );
    if (!orderRes.rowCount) throw new OrderError('NOT_FOUND', 'Original order missing');
    const order = orderRes.rows[0];

    const rmaItemsRes = await this.db.query<Record<string, any>>(
      'SELECT * FROM order_return_items WHERE return_id=$1 ORDER BY id ASC',
      [returnId]
    );
    const rmaItems = rmaItemsRes.rows;

    // -------------------------------------------------------------------------
    // STEP 1: PAYMENT REFUND CHECKPOINT
    // -------------------------------------------------------------------------
    let paymentRefundId: string | null = rma.payment_refund_id || null;
    if (!paymentRefundId) {
      const refundMinor = Number(rma.refund_minor || 0);
      if (rma.refund_method === 'STRIPE_REFUND') {
        if (order.payment_intent_id && refundMinor > 0) {
          const payRes = await this.peers.paymentRefundCreate({
            order_id: Number(order.id),
            amount_minor: refundMinor,
            reason: `RMA refund ${rma.rma_code}`,
            idempotency_key: `rma-pay:${returnId}`
          });
          paymentRefundId = payRes.provider_refund_id || payRes.id || `STRIPE-RMA-${returnId}`;
        } else {
          paymentRefundId = `STRIPE-SETTLED-${rma.rma_code}`;
        }
      } else if (rma.refund_method === 'BANK_TRANSFER') {
        paymentRefundId = `BANK-SETTLED-${rma.rma_code}`;
      } else {
        paymentRefundId = `LOYALTY-CREDIT-${rma.rma_code}`;
      }

      await this.db.query(
        'UPDATE order_returns SET payment_refund_id=$2, updated_at=clock_timestamp() WHERE id=$1',
        [returnId, paymentRefundId]
      );
    }

    // -------------------------------------------------------------------------
    // STEP 2: INVENTORY RMA QUARANTINE CHECKPOINT
    // -------------------------------------------------------------------------
    let inventoryRestocked = Boolean(rma.inventory_restocked);
    if (!inventoryRestocked) {
      if (typeof this.peers.inventoryRmaQuarantine === 'function') {
        for (const item of rmaItems) {
          await this.peers.inventoryRmaQuarantine({
            variant_id: Number(item.variant_id),
            quantity: Number(item.return_qty),
            rma_code: String(rma.rma_code),
            order_id: Number(order.id),
            reason_code: String(rma.reason_code || ''),
            note: rma.customer_note ? String(rma.customer_note) : undefined,
            operation_key: `rma-inv:${returnId}:v:${item.variant_id}`
          });
        }
      } else if (typeof this.peers.inventoryStockAdjust === 'function') {
        for (const item of rmaItems) {
          await this.peers.inventoryStockAdjust({
            variant_id: Number(item.variant_id),
            delta: Number(item.return_qty),
            reason: `RMA restock ${rma.rma_code}`,
            operation_key: `rma-inv:${returnId}:v:${item.variant_id}`
          });
        }
      }
      inventoryRestocked = true;
      await this.db.query(
        'UPDATE order_returns SET inventory_restocked=TRUE, updated_at=clock_timestamp() WHERE id=$1',
        [returnId]
      );
    }

    // -------------------------------------------------------------------------
    // STEP 3: LOYALTY REVERSAL & CREDIT CHECKPOINT (WITH SAFE CLAMPING)
    // -------------------------------------------------------------------------
    let loyaltyReversed = Boolean(rma.loyalty_reversed);
    let actualClawback = Number(rma.loyalty_points_clawed_back || 0);
    const refundedRedeemed = Number(rma.loyalty_points_refunded || 0);
    const codCreditPoints = Number(rma.loyalty_credit_points_granted || 0);

    if (!loyaltyReversed && order.customer_id !== null) {
      const customerId = Number(order.customer_id);
      const targetClawback = Number(rma.loyalty_points_clawed_back || 0);

      // Query current available_points to safely clamp clawback so wallet never goes negative
      let availablePoints = targetClawback;
      if (targetClawback > 0 && typeof this.peers.loyaltyBalanceGet === 'function') {
        try {
          const bal = await this.peers.loyaltyBalanceGet(customerId);
          availablePoints = Math.max(0, Number(bal?.available_points ?? 0));
        } catch {
          // If wallet query fails, clamp to 0 if net delta would be negative to avoid saga block
          availablePoints = 0;
        }
      }
      actualClawback = Math.min(targetClawback, availablePoints);

      const netDelta = refundedRedeemed + codCreditPoints - actualClawback;
      if (netDelta !== 0) {
        await this.peers.loyaltyAdjust({
          customer_id: customerId,
          delta_points: netDelta,
          source_type: 'REFUND',
          source_ref: String(rma.rma_code),
          idempotency_key: `rma-loy:${returnId}`,
          reason: `RMA ${rma.rma_code} đối soát điểm (Hoàn: +${refundedRedeemed + codCreditPoints}, Thu hồi: -${actualClawback})`
        });
      }

      loyaltyReversed = true;
      await this.db.query(
        `UPDATE order_returns
         SET loyalty_reversed=TRUE,
             loyalty_points_clawed_back=$2,
             updated_at=clock_timestamp()
         WHERE id=$1`,
        [returnId, actualClawback]
      );
    } else if (!loyaltyReversed && order.customer_id === null) {
      // Guest order has no loyalty wallet -> auto-checkpoint Step 3 as complete (No-op)
      loyaltyReversed = true;
      actualClawback = 0;
      await this.db.query(
        `UPDATE order_returns
         SET loyalty_reversed=TRUE,
             loyalty_points_clawed_back=0,
             loyalty_points_refunded=0,
             loyalty_credit_points_granted=0,
             updated_at=clock_timestamp()
         WHERE id=$1`,
        [returnId]
      );
    }

    // -------------------------------------------------------------------------
    // STEP 4: FINALIZE RMA & EMIT OUTBOX NOTIFICATION EVENT
    // -------------------------------------------------------------------------
    await this.db.transaction(async c => {
      const reviewer = actor.subject_id ? `admin:${actor.subject_id}` : 'admin';
      await c.query(
        `UPDATE order_returns
         SET status='REFUNDED',
             admin_note=COALESCE($2, admin_note),
             reviewed_by=$3,
             refunded_at=clock_timestamp(),
             updated_at=clock_timestamp()
         WHERE id=$1`,
        [returnId, adminNote, reviewer]
      );

      await c.query(
        `UPDATE orders
         SET return_status='REFUNDED',
             payment_status=CASE WHEN payment_method='CARD' THEN 'REFUNDED' ELSE payment_status END,
             version=version+1,
             updated_at=clock_timestamp()
         WHERE id=$1`,
        [Number(order.id)]
      );

      await c.query(
        `INSERT INTO order_status_history(order_id, from_status, to_status, actor_kind, reason)
         VALUES($1, 'DELIVERED', 'DELIVERED', $2, $3)`,
        [
          Number(order.id),
          actor.kind,
          `Hoàn tất RMA Saga ${rma.rma_code}: Hoàn ${Number(rma.refund_minor).toLocaleString('vi-VN')}₫ (${paymentRefundId})`
        ]
      );

      await this.emit(c, EVENTS.orderReturnRefunded, {
        return_id: returnId,
        rma_code: rma.rma_code,
        order_id: Number(order.id),
        customer_id: Number(rma.customer_id),
        contact_email: order.contact_email,
        refund_minor: Number(rma.refund_minor),
        refund_method: rma.refund_method,
        payment_refund_id: paymentRefundId,
        loyalty_points_clawed_back: actualClawback,
        loyalty_points_refunded: refundedRedeemed,
        loyalty_credit_points_granted: codCreditPoints
      });
    });

    return this.adminGetReturn({ return_id: returnId });
  }
}

export function computeProRataReturnQuote(input: {
  orderSubtotalMinor: number;
  orderPayableMinor: number;
  orderShippingFeeMinor: number;
  orderLoyaltyPointsEarned: number;
  orderLoyaltyEarnStatus: string;
  orderLoyaltyPointsUsed: number;
  orderLoyaltyHoldStatus: string;
  reasonCode: 'SIZE_MISMATCH' | 'DEFECTIVE' | 'WRONG_ITEM' | 'CHANGED_MIND' | 'OTHER';
  refundMethod: 'STRIPE_REFUND' | 'BANK_TRANSFER' | 'LOYALTY_CREDIT';
  lines: Array<{
    orderItemId: number;
    unitPriceMinor: number;
    orderedQty: number;
    returnQty: number;
  }>;
}) {
  const subtotal = Math.max(1, Number(input.orderSubtotalMinor || 0));
  const payable = Math.max(0, Number(input.orderPayableMinor || 0));
  const shippingFee = Math.max(0, Number(input.orderShippingFeeMinor || 0));

  const returnedSubtotalMinor = input.lines.reduce(
    (sum, l) => sum + Math.max(0, Number(l.unitPriceMinor)) * Math.max(0, Number(l.returnQty)),
    0
  );

  const rawRatio = Math.min(1, Math.max(0, returnedSubtotalMinor / subtotal));
  const returnRatio = Math.round(rawRatio * 10000) / 10000;
  const isFullOrderReturn =
    returnedSubtotalMinor >= subtotal &&
    input.lines.every(l => l.returnQty >= l.orderedQty);

  const netGoodsPaidMinor = Math.max(0, payable - shippingFee);
  const goodsRefundMinor = isFullOrderReturn
    ? netGoodsPaidMinor
    : Math.round(netGoodsPaidMinor * rawRatio);

  const isMerchantFault =
    input.reasonCode === 'DEFECTIVE' || input.reasonCode === 'WRONG_ITEM';
  const shippingRefundMinor = isMerchantFault && isFullOrderReturn ? shippingFee : 0;

  const refundMinor = Math.min(payable, Math.max(0, goodsRefundMinor + shippingRefundMinor));

  const lineRefunds = input.lines.map(l => {
    const lineGross = l.unitPriceMinor * l.returnQty;
    const lineShare = returnedSubtotalMinor > 0 ? lineGross / returnedSubtotalMinor : 0;
    return {
      order_item_id: l.orderItemId,
      line_refund_minor: Math.round(goodsRefundMinor * lineShare)
    };
  });

  const targetClawbackPoints =
    input.orderLoyaltyEarnStatus === 'AWARDED' && input.orderLoyaltyPointsEarned > 0
      ? Math.floor(input.orderLoyaltyPointsEarned * rawRatio)
      : 0;

  const refundedRedeemedPoints =
    input.orderLoyaltyHoldStatus === 'COMMITTED' && input.orderLoyaltyPointsUsed > 0
      ? Math.floor(input.orderLoyaltyPointsUsed * rawRatio)
      : 0;

  const codLoyaltyCreditPoints =
    input.refundMethod === 'LOYALTY_CREDIT' ? Math.floor(refundMinor / 1000) : 0;

  return {
    returned_subtotal_minor: returnedSubtotalMinor,
    return_ratio: returnRatio,
    is_full_order_return: isFullOrderReturn,
    goods_refund_minor: goodsRefundMinor,
    shipping_refund_minor: shippingRefundMinor,
    refund_minor: refundMinor,
    line_refunds: lineRefunds,
    target_clawback_points: targetClawbackPoints,
    refunded_redeemed_points: refundedRedeemedPoints,
    cod_loyalty_credit_points: codLoyaltyCreditPoints
  };
}
