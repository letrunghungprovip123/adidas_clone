import { Inject, Injectable, Logger } from '@nestjs/common';
import {
  type CancelResult, type CreateShipmentRequest, type District, type GhnWebhookEvent, type Parcel, type Province,
  type ShipmentDetail, type ShipmentResult, type ShippingConfig, type ShippingProvider, type Ward,
  ShippingError, applyFreeShip, buildParcel, destination, nonNegativeInt, parseGhnWebhook, positiveInt,
  verifyWebhookSecret, type ShippingDestination, type FeeBreakdown
} from './shipping.core';

export const SHIPPING_PROVIDER = Symbol('SHIPPING_PROVIDER');
export const SHIPPING_CONFIG = Symbol('SHIPPING_CONFIG');
const MASTER_DATA_TTL_MS = 24 * 60 * 60 * 1000;
const MASTER_DATA_MAX_ENTRIES = 2000;

export interface ShippingQuoteInput {
  items: Array<{ quantity: number }>;
  destination: ShippingDestination;
  subtotal_vnd: number;
  /** Amount the carrier collects on delivery (0 for prepaid orders). */
  cod_amount_vnd?: number;
}
export interface ShippingQuote {
  provider: string;
  service_id: number | null;
  service_type_id: number;
  /** What the carrier bills the shop. */
  carrier_fee_vnd: number;
  /** What the customer pays after the free-ship promotion. */
  charged_vnd: number;
  waived_vnd: number;
  free_ship_threshold_vnd?: number;
  estimated: boolean;
  expected_delivery_at: string | null;
  parcel: Parcel;
  breakdown?: FeeBreakdown;
}

/**
 * The only door the rest of Order uses to reach a carrier. Business rules (parcel, free-ship, fallback price,
 * create-or-reuse) live here; protocol details live in the provider. Nothing here touches a database, so a carrier
 * outage can never block a local transaction.
 */
@Injectable()
export class ShippingService {
  private readonly logger = new Logger(ShippingService.name);
  private readonly cache = new Map<string, { at: number; value: unknown }>();
  /** Overridable clock so cache expiry is testable; not a constructor argument because Nest would try to inject it. */
  now: () => number = Date.now;

  constructor(
    @Inject(SHIPPING_PROVIDER) private readonly provider: ShippingProvider,
    @Inject(SHIPPING_CONFIG) private readonly config: ShippingConfig
  ) {}

  get providerName(): string { return this.provider.name; }

  private async cached<T>(key: string, load: () => Promise<T>): Promise<T> {
    const hit = this.cache.get(key);
    if (hit && this.now() - hit.at < MASTER_DATA_TTL_MS) return hit.value as T;
    const value = await load();
    if (this.cache.size >= MASTER_DATA_MAX_ENTRIES) this.cache.delete(this.cache.keys().next().value as string);
    this.cache.set(key, { at: this.now(), value });
    return value;
  }
  async provinces(): Promise<Province[]> { return this.cached('p', () => this.provider.listProvinces()); }
  async districts(provinceId: unknown): Promise<District[]> {
    const id = positiveInt(provinceId, 'province_id', 2_000_000_000);
    return this.cached('d:' + id, () => this.provider.listDistricts(id));
  }
  async wards(districtId: unknown): Promise<Ward[]> {
    const id = positiveInt(districtId, 'district_id', 2_000_000_000);
    return this.cached('w:' + id, () => this.provider.listWards(id));
  }

  async quote(input: ShippingQuoteInput): Promise<ShippingQuote> {
    if (!input || !Array.isArray(input.items) || input.items.length < 1 || input.items.length > 50)
      throw new ShippingError('VALIDATION_FAILED', 'Between 1 and 50 items are required');
    const parcel = buildParcel(input.items.map(i => i.quantity), this.config.parcel);
    const dest = destination(input.destination);
    const subtotal = nonNegativeInt(input.subtotal_vnd, 'subtotal_vnd');
    const cod = input.cod_amount_vnd === undefined ? 0 : nonNegativeInt(input.cod_amount_vnd, 'cod_amount_vnd');
    try {
      const fee = await this.provider.quoteFee({ destination: dest, parcel, insurance_value_vnd: subtotal, cod_amount_vnd: cod });
      const policy = applyFreeShip(fee.fee_vnd, subtotal, this.config.free_ship_threshold_vnd);
      return {
        provider: fee.provider, service_id: fee.service_id, service_type_id: fee.service_type_id,
        carrier_fee_vnd: fee.fee_vnd, charged_vnd: policy.charged_vnd, waived_vnd: policy.waived_vnd,
        free_ship_threshold_vnd: this.config.free_ship_threshold_vnd,
        estimated: false, expected_delivery_at: fee.expected_delivery_at, parcel,
        breakdown: fee.breakdown ?? {
          service_fee_vnd: fee.fee_vnd,
          insurance_fee_vnd: 0,
          total_fee_vnd: fee.fee_vnd
        }
      };
    } catch (e) {
      // Only a transient outage may be replaced by the shop's flat price; configuration or address errors must surface.
      if (e instanceof ShippingError && e.retryable && this.config.fallback_fee_vnd !== null) {
        this.logger.warn('Carrier unavailable; using the configured flat estimate');
        const policy = applyFreeShip(this.config.fallback_fee_vnd, subtotal, this.config.free_ship_threshold_vnd);
        return {
          provider: 'FALLBACK', service_id: null, service_type_id: 2, carrier_fee_vnd: this.config.fallback_fee_vnd,
          charged_vnd: policy.charged_vnd, waived_vnd: policy.waived_vnd,
          free_ship_threshold_vnd: this.config.free_ship_threshold_vnd,
          estimated: true, expected_delivery_at: null, parcel
        };
      }
      throw e;
    }
  }

  /**
   * Create-or-reuse keyed by client_order_code. The carrier call is not idempotent, so: look first; and when the
   * answer to a create is lost, look again before giving up. A shipment is therefore never created twice for an order.
   */
  async ensureShipment(request: CreateShipmentRequest): Promise<ShipmentResult & { reused: boolean }> {
    const existing = await this.provider.findShipmentByClientCode(request.client_order_code);
    if (existing && existing.status !== 'CANCELLED')
      return { provider: this.provider.name, provider_order_code: existing.provider_order_code, total_fee_vnd: null, expected_delivery_at: null, sort_code: null, reused: true };
    try {
      return { ...(await this.provider.createShipment(request)), reused: false };
    } catch (e) {
      if (e instanceof ShippingError && e.code === 'OUTCOME_UNKNOWN') {
        const found = await this.provider.findShipmentByClientCode(request.client_order_code);
        if (found && found.status !== 'CANCELLED')
          return { provider: this.provider.name, provider_order_code: found.provider_order_code, total_fee_vnd: null, expected_delivery_at: null, sort_code: null, reused: true };
      }
      throw e;
    }
  }

  getShipment(providerOrderCode: string): Promise<ShipmentDetail> { return this.provider.getShipment(providerOrderCode); }
  cancelShipment(providerOrderCode: string): Promise<CancelResult> { return this.provider.cancelShipment(providerOrderCode); }

  /** Entry for the carrier callback: authenticates the URL/header secret (fail-closed), then returns a normalised, de-duplicable event. */
  acceptWebhook(secretFromUrl: unknown, body: unknown): GhnWebhookEvent {
    if (!verifyWebhookSecret(secretFromUrl, this.config.webhook_secret))
      throw new ShippingError('AUTH_FAILED', 'Webhook secret rejected or not configured');
    return parseGhnWebhook(body);
  }
}
