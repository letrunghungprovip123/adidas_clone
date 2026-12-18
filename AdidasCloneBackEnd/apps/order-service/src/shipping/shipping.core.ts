/**
 * Provider-agnostic shipping model plus every pure GHN (Giao Hang Nhanh) protocol rule.
 *
 * This file has NO relative imports and no I/O on purpose: Node runs it directly (type stripping) so unit tests
 * need no build, and every rule that can silently cost money (parcel size, free-ship, status ordering, request
 * bodies, error classification) is testable offline. Money is integer VND (exponent 0) everywhere.
 */
import { createHash, timingSafeEqual } from 'node:crypto';

// ---------------------------------------------------------------------------------------------------------------
// Errors
// ---------------------------------------------------------------------------------------------------------------
export type ShippingErrorCode =
  | 'VALIDATION_FAILED'   // caller sent something we refuse to forward
  | 'NOT_CONFIGURED'      // missing/invalid environment (token, shop id, URL)
  | 'AUTH_FAILED'         // provider rejected our credentials: never retry, page a human
  | 'REJECTED'            // provider understood and refused (bad address, route not served, ...)
  | 'NOT_FOUND'
  | 'UNAVAILABLE'         // transient: safe to retry the same idempotent call
  | 'OUTCOME_UNKNOWN';    // a non-idempotent call may or may not have happened: reconcile before retrying

export class ShippingError extends Error {
  code: ShippingErrorCode;
  retryable: boolean;
  constructor(code: ShippingErrorCode, message: string, retryable = false) {
    super(message);
    this.name = 'ShippingError';
    this.code = code;
    this.retryable = retryable;
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Provider-agnostic model
// ---------------------------------------------------------------------------------------------------------------
export type ShipmentStatus =
  | 'READY_TO_PICK' | 'PICKING' | 'PICKED' | 'IN_TRANSIT' | 'DELIVERING' | 'DELIVERY_FAILED'
  | 'DELIVERED' | 'WAITING_RETURN' | 'RETURNING' | 'RETURNED' | 'CANCELLED' | 'EXCEPTION';

export type RequiredNote = 'KHONGCHOXEMHANG' | 'CHOXEMHANGKHONGTHU' | 'CHOTHUHANG';

export interface Province { id: number; name: string }
export interface District { id: number; province_id: number; name: string }
export interface Ward { code: string; district_id: number; name: string }
export interface ShippingDestination { district_id: number; ward_code: string }
export interface Parcel { weight_g: number; length_cm: number; width_cm: number; height_cm: number }
export interface ParcelItem { name: string; sku: string; quantity: number; unit_price_vnd: number; unit_weight_g: number }

export interface FeeRequest {
  destination: ShippingDestination;
  parcel: Parcel;
  insurance_value_vnd: number;
  cod_amount_vnd: number;
}
export interface FeeBreakdown {
  service_fee_vnd: number;
  insurance_fee_vnd: number;
  total_fee_vnd: number;
}
export interface FeeQuote {
  provider: string;
  service_id: number | null;
  service_type_id: number;
  fee_vnd: number;
  expected_delivery_at: string | null;
  /** true only when a configured fallback price replaced an unavailable provider. */
  estimated: boolean;
  breakdown?: FeeBreakdown;
}
export interface CreateShipmentRequest extends FeeRequest {
  client_order_code: string;
  receiver_name: string;
  receiver_phone: string;
  receiver_address: string;
  items: ParcelItem[];
  note: string;
  required_note: RequiredNote;
}
export interface ShipmentResult {
  provider: string;
  provider_order_code: string;
  /** null when an existing shipment was reused and the carrier did not report a fee. */
  total_fee_vnd: number | null;
  expected_delivery_at: string | null;
  sort_code: string | null;
}
export interface ShipmentDetail {
  provider_order_code: string;
  client_order_code: string | null;
  status: ShipmentStatus | null;
  raw_status: string;
}
export interface CancelResult { provider_order_code: string; cancelled: boolean; message: string }

export interface ShippingProvider {
  readonly name: string;
  listProvinces(): Promise<Province[]>;
  listDistricts(provinceId: number): Promise<District[]>;
  listWards(districtId: number): Promise<Ward[]>;
  quoteFee(request: FeeRequest): Promise<FeeQuote>;
  /** NOT idempotent at the provider: callers must look the client code up before retrying after OUTCOME_UNKNOWN. */
  createShipment(request: CreateShipmentRequest): Promise<ShipmentResult>;
  getShipment(providerOrderCode: string): Promise<ShipmentDetail>;
  findShipmentByClientCode(clientOrderCode: string): Promise<ShipmentDetail | null>;
  cancelShipment(providerOrderCode: string): Promise<CancelResult>;
}

// ---------------------------------------------------------------------------------------------------------------
// Small guards (strict: nothing is coerced silently)
// ---------------------------------------------------------------------------------------------------------------
type Rec = Record<string, unknown>;
const rec = (v: unknown): Rec | null => (v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as Rec) : null);

export function positiveInt(v: unknown, field: string, max = Number.MAX_SAFE_INTEGER): number {
  if (typeof v !== 'number' || !Number.isSafeInteger(v) || v < 1 || v > max)
    throw new ShippingError('VALIDATION_FAILED', field + ' must be an integer between 1 and ' + max);
  return v;
}
export function nonNegativeInt(v: unknown, field: string, max = Number.MAX_SAFE_INTEGER): number {
  if (typeof v !== 'number' || !Number.isSafeInteger(v) || v < 0 || v > max)
    throw new ShippingError('VALIDATION_FAILED', field + ' must be an integer between 0 and ' + max);
  return v;
}
export function cleanText(v: unknown, field: string, max: number, required = true): string {
  if (typeof v !== 'string') {
    if (!required && (v === undefined || v === null)) return '';
    throw new ShippingError('VALIDATION_FAILED', field + ' must be text');
  }
  // eslint-disable-next-line no-control-regex
  const text = v.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (required && !text) throw new ShippingError('VALIDATION_FAILED', field + ' is required');
  if (text.length > max) throw new ShippingError('VALIDATION_FAILED', field + ' exceeds ' + max + ' characters');
  return text;
}
export function wardCode(v: unknown, field = 'ward_code'): string {
  const text = typeof v === 'number' && Number.isSafeInteger(v) ? String(v) : v;
  if (typeof text !== 'string' || !/^[0-9A-Za-z]{1,16}$/.test(text))
    throw new ShippingError('VALIDATION_FAILED', field + ' is invalid');
  return text;
}
export function destination(v: unknown): ShippingDestination {
  const row = rec(v);
  if (!row) throw new ShippingError('VALIDATION_FAILED', 'destination is required');
  return { district_id: positiveInt(row.district_id, 'district_id', 2_000_000_000), ward_code: wardCode(row.ward_code) };
}

/** Vietnamese numbers only: +84/84 prefixes are normalised to a leading 0; 10-11 digits. GHN rejects anything else. */
export function normalizeVnPhone(raw: unknown): string {
  if (typeof raw !== 'string') throw new ShippingError('VALIDATION_FAILED', 'receiver_phone must be text');
  let digits = raw.replace(/[\s().-]/g, '');
  if (digits.startsWith('+84')) digits = '0' + digits.slice(3);
  else if (digits.startsWith('84') && digits.length >= 11) digits = '0' + digits.slice(2);
  if (!/^0\d{9,10}$/.test(digits)) throw new ShippingError('VALIDATION_FAILED', 'receiver_phone is not a valid Vietnamese phone number');
  return digits;
}

// ---------------------------------------------------------------------------------------------------------------
// Parcel and fee policy (shop-owned business rules; provider-independent)
// ---------------------------------------------------------------------------------------------------------------
export interface ParcelConfig { item_weight_g: number; length_cm: number; width_cm: number; height_per_item_cm: number }
export const GHN_MAX_WEIGHT_G = 50_000;
export const GHN_MAX_DIMENSION_CM = 200;
export const GHN_HEAVY_THRESHOLD_G = 20_000;

/**
 * One box for the whole order (split shipments are out of scope). Weight is additive; height stacks per unit
 * and is capped. GHN bills max(actual, volumetric) so this is an estimate: the provider's quote is authoritative.
 */
export function buildParcel(quantities: number[], config: ParcelConfig): Parcel {
  if (!Array.isArray(quantities) || quantities.length === 0) throw new ShippingError('VALIDATION_FAILED', 'At least one item is required');
  let units = 0;
  for (const q of quantities) units += positiveInt(q, 'quantity', 10_000);
  const weight = units * config.item_weight_g;
  if (weight > GHN_MAX_WEIGHT_G)
    throw new ShippingError('VALIDATION_FAILED', 'Parcel exceeds the ' + GHN_MAX_WEIGHT_G + ' g carrier limit; split the order');
  return {
    weight_g: weight,
    length_cm: Math.min(config.length_cm, GHN_MAX_DIMENSION_CM),
    width_cm: Math.min(config.width_cm, GHN_MAX_DIMENSION_CM),
    height_cm: Math.min(units * config.height_per_item_cm, GHN_MAX_DIMENSION_CM)
  };
}
export function assertParcel(p: Parcel): Parcel {
  positiveInt(p.weight_g, 'weight_g', GHN_MAX_WEIGHT_G);
  for (const k of ['length_cm', 'width_cm', 'height_cm'] as const) positiveInt(p[k], k, GHN_MAX_DIMENSION_CM);
  return p;
}
/** Shop absorbs the carrier fee at or above the threshold (0 disables the promotion). Integer maths only. */
export function applyFreeShip(feeVnd: number, subtotalVnd: number, thresholdVnd: number): { charged_vnd: number; waived_vnd: number } {
  nonNegativeInt(feeVnd, 'fee_vnd');
  nonNegativeInt(subtotalVnd, 'subtotal_vnd');
  nonNegativeInt(thresholdVnd, 'threshold_vnd');
  if (thresholdVnd > 0 && subtotalVnd >= thresholdVnd) return { charged_vnd: 0, waived_vnd: feeVnd };
  return { charged_vnd: feeVnd, waived_vnd: 0 };
}
/** GHN caps declared value; declaring less than the real value only reduces compensation, never blocks the order. */
export function clampDeclaredValue(valueVnd: number, capVnd: number): number {
  return Math.min(nonNegativeInt(valueVnd, 'value_vnd'), nonNegativeInt(capVnd, 'cap_vnd'));
}

// ---------------------------------------------------------------------------------------------------------------
// Shipment lifecycle: GHN status mapping, ordering and de-duplication
// ---------------------------------------------------------------------------------------------------------------
const GHN_STATUS_MAP: Readonly<Record<string, ShipmentStatus>> = Object.freeze({
  ready_to_pick: 'READY_TO_PICK',
  picking: 'PICKING', money_collect_picking: 'PICKING',
  picked: 'PICKED',
  storing: 'IN_TRANSIT', transporting: 'IN_TRANSIT', sorting: 'IN_TRANSIT',
  delivering: 'DELIVERING', money_collect_delivering: 'DELIVERING',
  delivered: 'DELIVERED',
  delivery_fail: 'DELIVERY_FAILED',
  waiting_to_return: 'WAITING_RETURN',
  return: 'RETURNING', return_transporting: 'RETURNING', return_sorting: 'RETURNING',
  returning: 'RETURNING', return_fail: 'RETURNING',
  returned: 'RETURNED',
  cancel: 'CANCELLED',
  exception: 'EXCEPTION', damage: 'EXCEPTION', lost: 'EXCEPTION'
});
export function mapGhnStatus(raw: unknown): ShipmentStatus | null {
  return typeof raw === 'string' ? (GHN_STATUS_MAP[raw.trim().toLowerCase()] ?? null) : null;
}

const RANK: Readonly<Record<ShipmentStatus, number>> = Object.freeze({
  READY_TO_PICK: 10, PICKING: 20, PICKED: 30, IN_TRANSIT: 40, DELIVERING: 50, DELIVERY_FAILED: 55,
  WAITING_RETURN: 60, RETURNING: 70, DELIVERED: 100, RETURNED: 110, CANCELLED: 120, EXCEPTION: 0
});
export const TERMINAL_SHIPMENT_STATUSES: ReadonlySet<ShipmentStatus> = new Set<ShipmentStatus>(['DELIVERED', 'RETURNED', 'CANCELLED']);

/**
 * Webhooks are at-least-once and may arrive out of order. A new status is applied only when it moves the shipment
 * forward; terminal states never change; EXCEPTION is recordable at any non-terminal point without blocking later
 * progress; a failed delivery may be retried (DELIVERY_FAILED -> DELIVERING).
 */
export function canApplyShipmentStatus(current: ShipmentStatus | null, next: ShipmentStatus): boolean {
  if (current === null) return true;
  if (TERMINAL_SHIPMENT_STATUSES.has(current)) return false;
  if (current === next) return false;
  if (next === 'EXCEPTION' || current === 'EXCEPTION') return true;
  if (current === 'DELIVERY_FAILED' && next === 'DELIVERING') return true;
  return RANK[next] > RANK[current];
}

// ---------------------------------------------------------------------------------------------------------------
// GHN webhook
// ---------------------------------------------------------------------------------------------------------------
/** GHN does not sign webhooks, so the URL carries a long random secret. Digest compare avoids length leaks. */
export function verifyWebhookSecret(provided: unknown, expected: string | null): boolean {
  if (!expected || expected.length < 24 || typeof provided !== 'string') return false;
  const a = createHash('sha256').update(provided).digest();
  const b = createHash('sha256').update(expected).digest();
  return timingSafeEqual(a, b);
}

export interface GhnWebhookEvent {
  provider_order_code: string;
  client_order_code: string | null;
  raw_status: string;
  status: ShipmentStatus | null;   // null = a status this system does not model: acknowledge, never fail
  event_type: string;
  occurred_at: string | null;
  reason: string | null;
  cod_amount_vnd: number | null;
  total_fee_vnd: number | null;
  /** Stable across GHN retries: the persistence layer uses it as a unique key. */
  event_key: string;
}
export function parseGhnWebhook(body: unknown): GhnWebhookEvent {
  const row = rec(body);
  if (!row) throw new ShippingError('VALIDATION_FAILED', 'Webhook body must be a JSON object');
  const code = row.OrderCode;
  if (typeof code !== 'string' || !/^[0-9A-Za-z_-]{4,32}$/.test(code))
    throw new ShippingError('VALIDATION_FAILED', 'Webhook OrderCode is invalid');
  const raw = typeof row.Status === 'string' ? row.Status.trim().toLowerCase().slice(0, 64) : '';
  const client = typeof row.ClientOrderCode === 'string' && row.ClientOrderCode.trim() ? row.ClientOrderCode.trim().slice(0, 64) : null;
  const time = typeof row.Time === 'string' ? row.Time.trim().slice(0, 64) : '';
  const type = typeof row.Type === 'string' ? row.Type.trim().toLowerCase().slice(0, 32) : '';
  const parsedTime = time ? Date.parse(time) : Number.NaN;
  const money = (v: unknown) => (typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 ? v : null);
  const reason = typeof row.Reason === 'string' && row.Reason.trim() ? row.Reason.trim().slice(0, 300) : null;
  return {
    provider_order_code: code,
    client_order_code: client,
    raw_status: raw,
    status: mapGhnStatus(raw),
    event_type: type,
    occurred_at: Number.isNaN(parsedTime) ? null : new Date(parsedTime).toISOString(),
    reason,
    cod_amount_vnd: money(row.CODAmount ?? row.CodAmount),
    total_fee_vnd: money(row.TotalFee),
    event_key: createHash('sha256').update([code, raw, type, time].join('|')).digest('hex')
  };
}

// ---------------------------------------------------------------------------------------------------------------
// GHN HTTP envelope and error classification
// ---------------------------------------------------------------------------------------------------------------
const NOT_FOUND_RE = /not found|không tìm thấy|khong tim thay|không tồn tại|khong ton tai/i;
const ALREADY_CANCELLED_RE = /đã hủy|da huy|already cancel|cancelled|canceled|trạng thái đơn hàng không hợp lệ.*cancel/i;
const safeMessage = (v: unknown): string => (typeof v === 'string' && v.trim() ? v.trim().slice(0, 300) : 'no message');

/**
 * Turns (HTTP status, parsed body) into either `data` or a classified ShippingError.
 * `idempotent=false` upgrades ambiguous failures (5xx, malformed 200) to OUTCOME_UNKNOWN so a create is never
 * blindly repeated.
 */
export function interpretGhnResponse(httpStatus: number, body: unknown, idempotent: boolean): unknown {
  const envelope = rec(body);
  if (httpStatus === 401 || httpStatus === 403)
    throw new ShippingError('AUTH_FAILED', 'GHN rejected the Token/ShopId (HTTP ' + httpStatus + ')');
  if (httpStatus === 429)
    throw new ShippingError('UNAVAILABLE', 'GHN rate limit reached', true);
  if (httpStatus >= 500)
    throw idempotent ? new ShippingError('UNAVAILABLE', 'GHN server error (HTTP ' + httpStatus + ')', true)
      : new ShippingError('OUTCOME_UNKNOWN', 'GHN server error after a non-idempotent call (HTTP ' + httpStatus + ')');
  if (httpStatus === 200 && envelope && envelope.code === 200) return envelope.data ?? null;
  if (httpStatus === 200 && !envelope)
    throw idempotent ? new ShippingError('UNAVAILABLE', 'GHN returned an unreadable body', true)
      : new ShippingError('OUTCOME_UNKNOWN', 'GHN returned an unreadable body to a non-idempotent call');
  const message = safeMessage(envelope?.code_message_value ?? envelope?.message);
  if (NOT_FOUND_RE.test(message) || httpStatus === 404) throw new ShippingError('NOT_FOUND', message);
  if (envelope && typeof envelope.code === 'number' && envelope.code >= 500)
    throw idempotent ? new ShippingError('UNAVAILABLE', message, true) : new ShippingError('OUTCOME_UNKNOWN', message);
  throw new ShippingError('REJECTED', message);
}

// ---------------------------------------------------------------------------------------------------------------
// GHN response parsers (shape-checked: a changed provider contract fails loudly instead of corrupting data)
// ---------------------------------------------------------------------------------------------------------------
const list = (data: unknown): Rec[] => (data === null || data === undefined ? [] : Array.isArray(data) ? data.map(x => rec(x) ?? {}) : (() => { throw new ShippingError('REJECTED', 'GHN returned an unexpected list shape'); })());
const intField = (row: Rec, key: string): number => {
  const v = row[key];
  if (typeof v !== 'number' || !Number.isSafeInteger(v)) throw new ShippingError('REJECTED', 'GHN field ' + key + ' is missing or not an integer');
  return v;
};
const strField = (row: Rec, key: string): string => {
  const v = row[key];
  if (typeof v === 'number' && Number.isSafeInteger(v)) return String(v);
  if (typeof v !== 'string' || !v.trim()) throw new ShippingError('REJECTED', 'GHN field ' + key + ' is missing');
  return v.trim();
};
export function parseProvinces(data: unknown): Province[] {
  return list(data).map(r => ({ id: intField(r, 'ProvinceID'), name: strField(r, 'ProvinceName') }));
}
export function parseDistricts(data: unknown): District[] {
  return list(data).map(r => ({ id: intField(r, 'DistrictID'), province_id: intField(r, 'ProvinceID'), name: strField(r, 'DistrictName') }));
}
export function parseWards(data: unknown): Ward[] {
  return list(data).map(r => ({ code: strField(r, 'WardCode'), district_id: intField(r, 'DistrictID'), name: strField(r, 'WardName') }));
}
export interface GhnService { service_id: number; service_type_id: number; short_name: string }
export function parseServices(data: unknown): GhnService[] {
  return list(data).map(r => ({
    service_id: intField(r, 'service_id'), service_type_id: intField(r, 'service_type_id'),
    short_name: typeof r.short_name === 'string' ? r.short_name : ''
  }));
}
/** type 2 = e-commerce standard (< 20 kg); type 5 = heavy. Falls back to whatever the route offers. */
export function pickService(services: GhnService[], weightG: number): GhnService {
  if (!services.length) throw new ShippingError('REJECTED', 'GHN does not serve this route');
  const wanted = weightG >= GHN_HEAVY_THRESHOLD_G ? 5 : 2;
  return services.find(s => s.service_type_id === wanted) ?? services[0];
}
export function parseFee(data: unknown): number {
  const row = rec(data);
  if (!row) throw new ShippingError('REJECTED', 'GHN fee response is empty');
  const total = intField(row, 'total');
  if (total < 0) throw new ShippingError('REJECTED', 'GHN returned a negative fee');
  return total;
}
export function parseFeeDetails(data: unknown): { total: number; service_fee: number; insurance_fee: number } {
  const total = parseFee(data);
  const row = rec(data);
  const rawService = row?.service_fee;
  const rawInsurance = row?.insurance_fee;
  const service_fee = (typeof rawService === 'number' && Number.isSafeInteger(rawService) && rawService >= 0) ? rawService : total;
  const insurance_fee = (typeof rawInsurance === 'number' && Number.isSafeInteger(rawInsurance) && rawInsurance >= 0) ? rawInsurance : 0;
  return { total, service_fee, insurance_fee };
}
export function parseLeadtime(data: unknown): string | null {
  const row = rec(data);
  const seconds = row?.leadtime;
  if (typeof seconds !== 'number' || !Number.isSafeInteger(seconds) || seconds <= 0) return null;
  return new Date(seconds * 1000).toISOString();
}
export function parseCreate(data: unknown): { order_code: string; total_fee: number; expected: string | null; sort_code: string | null } {
  const row = rec(data);
  if (!row) throw new ShippingError('OUTCOME_UNKNOWN', 'GHN create response is empty');
  const code = row.order_code;
  if (typeof code !== 'string' || !/^[0-9A-Za-z]{4,32}$/.test(code))
    throw new ShippingError('OUTCOME_UNKNOWN', 'GHN create response has no valid order_code');
  const fee = typeof row.total_fee === 'number' && Number.isSafeInteger(row.total_fee) && row.total_fee >= 0 ? row.total_fee : 0;
  const when = typeof row.expected_delivery_time === 'string' ? Date.parse(row.expected_delivery_time) : Number.NaN;
  return {
    order_code: code, total_fee: fee,
    expected: Number.isNaN(when) ? null : new Date(when).toISOString(),
    sort_code: typeof row.sort_code === 'string' && row.sort_code ? row.sort_code : null
  };
}
export function parseDetail(data: unknown): ShipmentDetail {
  const row = rec(data);
  if (!row) throw new ShippingError('NOT_FOUND', 'GHN shipment not found');
  const raw = typeof row.status === 'string' ? row.status.trim().toLowerCase() : '';
  return {
    provider_order_code: strField(row, 'order_code'),
    client_order_code: typeof row.client_order_code === 'string' && row.client_order_code ? row.client_order_code : null,
    status: mapGhnStatus(raw), raw_status: raw
  };
}
export function parseCancel(data: unknown, requestedCode: string): CancelResult {
  const first = list(data).find(r => r.order_code === requestedCode) ?? list(data)[0];
  if (!first) throw new ShippingError('REJECTED', 'GHN cancel returned no result');
  const message = safeMessage(first.message);
  if (first.result === true) return { provider_order_code: requestedCode, cancelled: true, message };
  if (ALREADY_CANCELLED_RE.test(message)) return { provider_order_code: requestedCode, cancelled: true, message };
  return { provider_order_code: requestedCode, cancelled: false, message };
}

// ---------------------------------------------------------------------------------------------------------------
// GHN request builders
// ---------------------------------------------------------------------------------------------------------------
export interface GhnCaps { insurance_cap_vnd: number; cod_cap_vnd: number }
export function buildFeeBody(args: {
  request: FeeRequest; service: GhnService; from_district_id: number; from_ward_code: string | null; caps: GhnCaps; items?: ParcelItem[];
}): Rec {
  const { request, service, caps } = args;
  const dest = destination(request.destination);
  const parcel = assertParcel(request.parcel);
  const body: Rec = {
    service_id: service.service_id,
    service_type_id: service.service_type_id,
    from_district_id: args.from_district_id,
    to_district_id: dest.district_id,
    to_ward_code: dest.ward_code,
    weight: parcel.weight_g, length: parcel.length_cm, width: parcel.width_cm, height: parcel.height_cm,
    insurance_value: clampDeclaredValue(request.insurance_value_vnd, caps.insurance_cap_vnd),
    cod_value: Math.min(nonNegativeInt(request.cod_amount_vnd, 'cod_amount_vnd'), caps.cod_cap_vnd)
  };
  if (args.from_ward_code) body.from_ward_code = args.from_ward_code;
  if (service.service_type_id === 5 && args.items) body.items = ghnItems(args.items);
  return body;
}
function ghnItems(items: ParcelItem[]): Rec[] {
  if (!items.length || items.length > 50) throw new ShippingError('VALIDATION_FAILED', 'Between 1 and 50 shipment items are required');
  return items.map(i => ({
    name: cleanText(i.name, 'item.name', 200), code: cleanText(i.sku, 'item.sku', 50),
    quantity: positiveInt(i.quantity, 'item.quantity', 10_000),
    price: nonNegativeInt(i.unit_price_vnd, 'item.price'),
    weight: positiveInt(i.unit_weight_g, 'item.weight', GHN_MAX_WEIGHT_G),
    category: { level1: 'Giày dép' }
  }));
}
export interface GhnSenderOrigin {
  name?: string | null;
  phone?: string | null;
  address?: string | null;
  ward_name?: string | null;
  district_name?: string | null;
  province_name?: string | null;
}

export function buildCreateBody(args: {
  request: CreateShipmentRequest;
  service: GhnService;
  caps: GhnCaps;
  sender?: GhnSenderOrigin;
}): Rec {
  const { request, service, caps, sender } = args;
  const dest = destination(request.destination);
  const parcel = assertParcel(request.parcel);
  const units = request.items.reduce((n, i) => n + positiveInt(i.quantity, 'item.quantity', 10_000), 0);
  if (!['KHONGCHOXEMHANG', 'CHOXEMHANGKHONGTHU', 'CHOTHUHANG'].includes(request.required_note))
    throw new ShippingError('VALIDATION_FAILED', 'required_note is invalid');
  const body: Rec = {
    // The shop collects the fee from the buyer inside the order total, so the shop is the GHN payer.
    payment_type_id: 1,
    required_note: request.required_note,
    note: cleanText(request.note, 'note', 500, false),
    client_order_code: cleanText(request.client_order_code, 'client_order_code', 50),
    to_name: cleanText(request.receiver_name, 'receiver_name', 200),
    to_phone: normalizeVnPhone(request.receiver_phone),
    to_address: cleanText(request.receiver_address, 'receiver_address', 400),
    to_ward_code: dest.ward_code,
    to_district_id: dest.district_id,
    cod_amount: Math.min(nonNegativeInt(request.cod_amount_vnd, 'cod_amount_vnd'), caps.cod_cap_vnd),
    content: 'Giày dép - ' + units + ' sản phẩm',
    weight: parcel.weight_g, length: parcel.length_cm, width: parcel.width_cm, height: parcel.height_cm,
    insurance_value: clampDeclaredValue(request.insurance_value_vnd, caps.insurance_cap_vnd),
    service_id: service.service_id,
    service_type_id: service.service_type_id,
    items: ghnItems(request.items)
  };
  if (sender?.address && sender?.ward_name && sender?.district_name && sender?.province_name) {
    if (sender.name) body.from_name = cleanText(sender.name, 'from_name', 200);
    if (sender.phone) body.from_phone = normalizeVnPhone(sender.phone);
    body.from_address = cleanText(sender.address, 'from_address', 400);
    body.from_ward_name = cleanText(sender.ward_name, 'from_ward_name', 120);
    body.from_district_name = cleanText(sender.district_name, 'from_district_name', 120);
    body.from_province_name = cleanText(sender.province_name, 'from_province_name', 120);
  }
  return body;
}

// ---------------------------------------------------------------------------------------------------------------
// Configuration (pure: takes the environment as an argument)
// ---------------------------------------------------------------------------------------------------------------
export type ShippingEnv = Readonly<Record<string, string | undefined>>;
export interface ShippingConfig {
  provider: 'ghn' | 'mock';
  environment: 'sandbox' | 'production';
  ghn: {
    base_url: string; token: string; shop_id: number;
    from_district_id: number | null; from_ward_code: string | null;
    from_name?: string | null; from_phone?: string | null; from_address?: string | null;
    from_ward_name?: string | null; from_district_name?: string | null; from_province_name?: string | null;
    timeout_ms: number; max_retries: number; retry_base_ms: number;
    insurance_cap_vnd: number; cod_cap_vnd: number;
  };
  parcel: ParcelConfig;
  free_ship_threshold_vnd: number;
  fallback_fee_vnd: number | null;
  webhook_secret: string | null;
}
export const GHN_BASE_URLS = Object.freeze({
  sandbox: 'https://dev-online-gateway.ghn.vn/shiip/public-api',
  production: 'https://online-gateway.ghn.vn/shiip/public-api'
});

function envInt(env: ShippingEnv, name: string, fallback: number, min: number, max: number): number {
  const raw = env[name];
  if (raw === undefined || raw.trim() === '') return fallback;
  const n = Number(raw);
  if (!Number.isSafeInteger(n) || n < min || n > max)
    throw new ShippingError('NOT_CONFIGURED', name + ' must be an integer between ' + min + ' and ' + max);
  return n;
}
export function parseShippingConfig(env: ShippingEnv): ShippingConfig {
  const production = env.NODE_ENV === 'production';
  const token = (env.V2_GHN_TOKEN ?? '').trim();
  const shopRaw = (env.V2_GHN_SHOP_ID ?? '').trim();
  const requested = (env.V2_SHIPPING_PROVIDER ?? 'auto').trim().toLowerCase();
  if (!['auto', 'ghn', 'mock'].includes(requested))
    throw new ShippingError('NOT_CONFIGURED', 'V2_SHIPPING_PROVIDER must be auto, ghn or mock');
  const haveCredentials = token !== '' && shopRaw !== '';
  const provider: 'ghn' | 'mock' = requested === 'auto' ? (haveCredentials ? 'ghn' : 'mock') : (requested as 'ghn' | 'mock');
  if (provider === 'mock' && production)
    throw new ShippingError('NOT_CONFIGURED', 'Production requires V2_GHN_TOKEN and V2_GHN_SHOP_ID; the mock provider is development-only');
  if (provider === 'ghn' && !haveCredentials)
    throw new ShippingError('NOT_CONFIGURED', 'V2_GHN_TOKEN and V2_GHN_SHOP_ID are required when the provider is ghn');
  if (/\s/.test(token)) throw new ShippingError('NOT_CONFIGURED', 'V2_GHN_TOKEN must not contain whitespace');

  const envName = (env.V2_GHN_ENV ?? 'sandbox').trim().toLowerCase();
  if (envName !== 'sandbox' && envName !== 'production')
    throw new ShippingError('NOT_CONFIGURED', 'V2_GHN_ENV must be sandbox or production');
  if (production && provider === 'ghn' && envName !== 'production' && !env.V2_GHN_BASE_URL)
    throw new ShippingError('NOT_CONFIGURED', 'NODE_ENV=production must not point at the GHN sandbox; set V2_GHN_ENV=production');

  const override = (env.V2_GHN_BASE_URL ?? '').trim().replace(/\/+$/, '');
  if (override) {
    let url: URL;
    try { url = new URL(override); } catch { throw new ShippingError('NOT_CONFIGURED', 'V2_GHN_BASE_URL is not a valid URL'); }
    const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
    if (url.protocol !== 'https:' && !(url.protocol === 'http:' && local))
      throw new ShippingError('NOT_CONFIGURED', 'V2_GHN_BASE_URL must be https (http is only allowed for localhost)');
  }
  const secret = (env.V2_GHN_WEBHOOK_SECRET ?? '').trim();
  if (secret && !/^[A-Za-z0-9_-]{24,128}$/.test(secret))
    throw new ShippingError('NOT_CONFIGURED', 'V2_GHN_WEBHOOK_SECRET must be 24-128 URL-safe characters [A-Za-z0-9_-]');
  const wardRaw = (env.V2_GHN_FROM_WARD_CODE ?? '').trim();
  if (wardRaw && !/^[0-9A-Za-z]{1,16}$/.test(wardRaw)) throw new ShippingError('NOT_CONFIGURED', 'V2_GHN_FROM_WARD_CODE is invalid');
  const fromDistrict = envInt(env, 'V2_GHN_FROM_DISTRICT_ID', 0, 0, 2_000_000_000);
  const fallback = envInt(env, 'V2_SHIPPING_FALLBACK_FEE_VND', 0, 0, 10_000_000);

  return {
    provider, environment: envName,
    ghn: {
      base_url: override || GHN_BASE_URLS[envName], token,
      shop_id: haveCredentials ? envInt(env, 'V2_GHN_SHOP_ID', 0, 1, 2_000_000_000) : 0,
      from_district_id: fromDistrict || null, from_ward_code: wardRaw || null,
      from_name: (env.V2_GHN_FROM_NAME ?? '').trim() || null,
      from_phone: (env.V2_GHN_FROM_PHONE ?? '').trim() || null,
      from_address: (env.V2_GHN_FROM_ADDRESS ?? '').trim() || null,
      from_ward_name: (env.V2_GHN_FROM_WARD_NAME ?? '').trim() || null,
      from_district_name: (env.V2_GHN_FROM_DISTRICT_NAME ?? '').trim() || null,
      from_province_name: (env.V2_GHN_FROM_PROVINCE_NAME ?? '').trim() || null,
      timeout_ms: envInt(env, 'V2_GHN_TIMEOUT_MS', 8000, 1000, 30000),
      max_retries: envInt(env, 'V2_GHN_MAX_RETRIES', 2, 0, 4),
      retry_base_ms: envInt(env, 'V2_GHN_RETRY_BASE_MS', 250, 0, 5000),
      insurance_cap_vnd: envInt(env, 'V2_GHN_INSURANCE_CAP_VND', 5_000_000, 0, 1_000_000_000),
      cod_cap_vnd: envInt(env, 'V2_GHN_COD_CAP_VND', 50_000_000, 0, 1_000_000_000)
    },
    parcel: {
      item_weight_g: envInt(env, 'V2_SHIPPING_ITEM_WEIGHT_G', 1000, 50, GHN_MAX_WEIGHT_G),
      length_cm: envInt(env, 'V2_SHIPPING_BOX_LENGTH_CM', 35, 1, GHN_MAX_DIMENSION_CM),
      width_cm: envInt(env, 'V2_SHIPPING_BOX_WIDTH_CM', 25, 1, GHN_MAX_DIMENSION_CM),
      height_per_item_cm: envInt(env, 'V2_SHIPPING_BOX_HEIGHT_PER_ITEM_CM', 12, 1, GHN_MAX_DIMENSION_CM)
    },
    free_ship_threshold_vnd: envInt(env, 'V2_SHIPPING_FREE_THRESHOLD_VND', 1_000_000, 0, 1_000_000_000_000),
    fallback_fee_vnd: fallback > 0 ? fallback : null,
    webhook_secret: secret || null
  };
}
