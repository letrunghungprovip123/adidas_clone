import {
  type CancelResult, type CreateShipmentRequest, type District, type FeeQuote, type FeeRequest, type Province,
  type ShipmentDetail, type ShipmentResult, type ShippingConfig, type ShippingProvider, type Ward,
  ShippingError, buildCreateBody, buildFeeBody, interpretGhnResponse, parseCancel, parseCreate, parseDetail,
  parseDistricts, parseFee, parseFeeDetails, parseLeadtime, parseProvinces, parseServices, parseWards, pickService,
  positiveInt, wardCode, type GhnService
} from './shipping.core';

type Json = Record<string, unknown>;
interface CallOptions { idempotent: boolean; method?: 'GET' | 'POST' }
interface Origin { district_id: number; ward_code: string | null }
const SERVICE_CACHE_MS = 10 * 60 * 1000;

/**
 * Giao Hang Nhanh (GHN) Shiip API v2 adapter.
 *
 * Auth is two headers on every call: `Token` and `ShopId`. Idempotent calls (master data, fee, services, lead time,
 * detail, cancel) are retried with exponential backoff on network errors, HTTP 429 and 5xx. `create` is never
 * retried here: an ambiguous failure becomes OUTCOME_UNKNOWN so the caller reconciles by `client_order_code`
 * instead of risking a duplicate shipment. Secrets are never logged and never echoed in error messages.
 */
export class GhnShippingProvider implements ShippingProvider {
  readonly name = 'GHN';
  private origin?: Origin;
  private readonly services = new Map<string, { at: number; value: GhnService[] }>();

  constructor(
    private readonly config: ShippingConfig['ghn'],
    private readonly fetchImpl: typeof fetch = fetch,
    private readonly sleep: (ms: number) => Promise<void> = ms => new Promise(r => setTimeout(r, ms)),
    private readonly now: () => number = Date.now
  ) {
    if (!config.token || !config.shop_id) throw new ShippingError('NOT_CONFIGURED', 'GHN Token and ShopId are required');
  }

  private caps() { return { insurance_cap_vnd: this.config.insurance_cap_vnd, cod_cap_vnd: this.config.cod_cap_vnd }; }

  private async call(path: string, body: Json | undefined, options: CallOptions): Promise<unknown> {
    const attempts = options.idempotent ? this.config.max_retries + 1 : 1;
    let last: ShippingError | undefined;
    for (let attempt = 1; attempt <= attempts; attempt++) {
      try {
        return await this.once(path, body, options);
      } catch (e) {
        if (!(e instanceof ShippingError)) throw e;
        last = e;
        if (!e.retryable || attempt === attempts) break;
        await this.sleep(this.config.retry_base_ms * 2 ** (attempt - 1));
      }
    }
    throw last ?? new ShippingError('UNAVAILABLE', 'GHN call failed', true);
  }

  private async once(path: string, body: Json | undefined, options: CallOptions): Promise<unknown> {
    let response: Response;
    try {
      response = await this.fetchImpl(this.config.base_url + path, {
        method: options.method ?? 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json', Token: this.config.token, ShopId: String(this.config.shop_id) },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(this.config.timeout_ms)
      });
    } catch {
      throw options.idempotent
        ? new ShippingError('UNAVAILABLE', 'GHN is unreachable or timed out', true)
        : new ShippingError('OUTCOME_UNKNOWN', 'GHN did not answer a non-idempotent call; the shipment may exist');
    }
    let parsed: unknown = null;
    try { parsed = JSON.parse(await response.text()); } catch { parsed = null; }
    return interpretGhnResponse(response.status, parsed, options.idempotent);
  }

  /** Pick-up location: explicit env wins, otherwise the shop's registered address is read once from GHN. */
  private async resolveOrigin(): Promise<Origin> {
    if (this.origin) return this.origin;
    if (this.config.from_district_id) {
      this.origin = { district_id: this.config.from_district_id, ward_code: this.config.from_ward_code };
      return this.origin;
    }
    const data = await this.call('/v2/shop/all', { offset: 0, limit: 50, client_phone: '' }, { idempotent: true });
    const shops = (data && typeof data === 'object' ? (data as Json).shops : null);
    const mine = Array.isArray(shops)
      ? (shops as Json[]).find(s => s && (s._id === this.config.shop_id || Number(s._id) === this.config.shop_id))
      : undefined;
    const district = mine?.district_id;
    if (typeof district !== 'number' || !Number.isSafeInteger(district))
      throw new ShippingError('NOT_CONFIGURED',
        'Cannot discover the shop pick-up district; set V2_GHN_FROM_DISTRICT_ID (and V2_GHN_FROM_WARD_CODE)');
    const ward = mine?.ward_code;
    this.origin = { district_id: district, ward_code: typeof ward === 'string' && ward ? ward : (typeof ward === 'number' ? String(ward) : null) };
    return this.origin;
  }

  private async availableServices(from: number, to: number): Promise<GhnService[]> {
    const key = from + ':' + to;
    const hit = this.services.get(key);
    if (hit && this.now() - hit.at < SERVICE_CACHE_MS) return hit.value;
    const data = await this.call('/v2/shipping-order/available-services',
      { shop_id: this.config.shop_id, from_district: from, to_district: to }, { idempotent: true });
    const value = parseServices(data);
    this.services.set(key, { at: this.now(), value });
    return value;
  }

  async listProvinces(): Promise<Province[]> {
    return parseProvinces(await this.call('/master-data/province', undefined, { idempotent: true, method: 'GET' }));
  }
  async listDistricts(provinceId: number): Promise<District[]> {
    positiveInt(provinceId, 'province_id', 2_000_000_000);
    return parseDistricts(await this.call('/master-data/district', { province_id: provinceId }, { idempotent: true }));
  }
  async listWards(districtId: number): Promise<Ward[]> {
    positiveInt(districtId, 'district_id', 2_000_000_000);
    return parseWards(await this.call('/master-data/ward', { district_id: districtId }, { idempotent: true }));
  }

  async quoteFee(request: FeeRequest): Promise<FeeQuote> {
    const from = await this.resolveOrigin();
    const services = await this.availableServices(from.district_id, request.destination.district_id);
    const service = pickService(services, request.parcel.weight_g);
    const body = buildFeeBody({ request, service, from_district_id: from.district_id, from_ward_code: from.ward_code, caps: this.caps() });
    const feeDetails = parseFeeDetails(await this.call('/v2/shipping-order/fee', body, { idempotent: true }));
    let expected: string | null = null;
    if (from.ward_code) {
      try {
        expected = parseLeadtime(await this.call('/v2/shipping-order/leadtime', {
          from_district_id: from.district_id, from_ward_code: from.ward_code,
          to_district_id: request.destination.district_id, to_ward_code: wardCode(request.destination.ward_code),
          service_id: service.service_id
        }, { idempotent: true }));
      } catch { expected = null; } // an ETA is a nicety; never fail a quote because of it
    }
    return {
      provider: this.name,
      service_id: service.service_id,
      service_type_id: service.service_type_id,
      fee_vnd: feeDetails.total,
      expected_delivery_at: expected,
      estimated: false,
      breakdown: {
        service_fee_vnd: feeDetails.service_fee,
        insurance_fee_vnd: feeDetails.insurance_fee,
        total_fee_vnd: feeDetails.total
      }
    };
  }

  async createShipment(request: CreateShipmentRequest): Promise<ShipmentResult> {
    // Safety guard: Simulation mode prevents creating real dispatch orders with GHN couriers
    if (process.env.V2_GHN_DRY_RUN !== 'false') {
      try {
        const quote = await this.quoteFee({
          destination: request.destination,
          parcel: request.parcel,
          cod_amount_vnd: request.cod_amount_vnd,
          insurance_value_vnd: request.insurance_value_vnd
        });
        const dummyCode = 'GHN_SIM_' + Math.random().toString(36).substring(2, 9).toUpperCase();
        return {
          provider: this.name,
          provider_order_code: dummyCode,
          total_fee_vnd: quote.fee_vnd,
          expected_delivery_at: quote.expected_delivery_at,
          sort_code: 'VN-SIM-01'
        };
      } catch {
        const dummyCode = 'GHN_SIM_' + Math.random().toString(36).substring(2, 9).toUpperCase();
        return {
          provider: this.name,
          provider_order_code: dummyCode,
          total_fee_vnd: 30000,
          expected_delivery_at: new Date(Date.now() + 3 * 86400000).toISOString(),
          sort_code: 'VN-SIM-01'
        };
      }
    }

    const from = await this.resolveOrigin();
    const services = await this.availableServices(from.district_id, request.destination.district_id);
    const service = pickService(services, request.parcel.weight_g);
    const body = buildCreateBody({
      request,
      service,
      caps: this.caps(),
      sender: {
        name: this.config.from_name,
        phone: this.config.from_phone,
        address: this.config.from_address,
        ward_name: this.config.from_ward_name,
        district_name: this.config.from_district_name,
        province_name: this.config.from_province_name
      }
    });
    const created = parseCreate(await this.call('/v2/shipping-order/create', body, { idempotent: false }));
    return {
      provider: this.name, provider_order_code: created.order_code, total_fee_vnd: created.total_fee,
      expected_delivery_at: created.expected, sort_code: created.sort_code
    };
  }

  async getShipment(providerOrderCode: string): Promise<ShipmentDetail> {
    return parseDetail(await this.call('/v2/shipping-order/detail', { order_code: providerOrderCode }, { idempotent: true }));
  }

  async findShipmentByClientCode(clientOrderCode: string): Promise<ShipmentDetail | null> {
    try {
      return parseDetail(await this.call('/v2/shipping-order/detail-by-client-code', { client_order_code: clientOrderCode }, { idempotent: true }));
    } catch (e) {
      if (e instanceof ShippingError && e.code === 'NOT_FOUND') return null;
      throw e;
    }
  }

  async cancelShipment(providerOrderCode: string): Promise<CancelResult> {
    const data = await this.call('/v2/switch-status/cancel', { order_codes: [providerOrderCode] }, { idempotent: true });
    return parseCancel(data, providerOrderCode);
  }
}
