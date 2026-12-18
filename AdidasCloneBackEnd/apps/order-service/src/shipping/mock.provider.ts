import { createHash } from 'node:crypto';
import {
  type CancelResult, type CreateShipmentRequest, type District, type FeeQuote, type FeeRequest, type Province,
  type ShipmentDetail, type ShipmentResult, type ShipmentStatus, type ShippingProvider, type Ward,
  ShippingError, buildCreateBody, destination, assertParcel, positiveInt
} from './shipping.core';

const PROVINCES: Province[] = [
  { id: 202, name: 'Hồ Chí Minh' },
  { id: 201, name: 'Hà Nội' },
  { id: 203, name: 'Đà Nẵng' },
  { id: 204, name: 'Đồng Nai' },
  { id: 205, name: 'Bình Dương' },
  { id: 220, name: 'Cần Thơ' },
  { id: 224, name: 'Hải Phòng' },
  { id: 208, name: 'Khánh Hòa' }
];
const DISTRICTS: District[] = [
  { id: 1442, province_id: 202, name: 'Quận 1' },
  { id: 1444, province_id: 202, name: 'Quận 3' },
  { id: 1449, province_id: 202, name: 'Quận 7' },
  { id: 1452, province_id: 202, name: 'Quận 10' },
  { id: 1461, province_id: 202, name: 'Quận Bình Thạnh' },
  { id: 3695, province_id: 202, name: 'Thành phố Thủ Đức' },
  { id: 1482, province_id: 201, name: 'Quận Ba Đình' },
  { id: 1485, province_id: 201, name: 'Quận Hoàn Kiếm' },
  { id: 1488, province_id: 201, name: 'Quận Đống Đa' },
  { id: 1490, province_id: 201, name: 'Quận Cầu Giấy' },
  { id: 1526, province_id: 203, name: 'Quận Hải Châu' },
  { id: 1527, province_id: 203, name: 'Quận Sơn Trà' },
  { id: 1536, province_id: 204, name: 'Thành phố Biên Hòa' },
  { id: 1540, province_id: 205, name: 'Thành phố Thủ Dầu Một' },
  { id: 1542, province_id: 205, name: 'Thành phố Dĩ An' },
  { id: 1572, province_id: 220, name: 'Quận Ninh Kiều' },
  { id: 1582, province_id: 224, name: 'Quận Ngô Quyền' },
  { id: 1601, province_id: 208, name: 'Thành phố Nha Trang' }
];
const WARDS: Ward[] = [
  { code: '20101', district_id: 1442, name: 'Phường Bến Nghé' },
  { code: '20102', district_id: 1442, name: 'Phường Bến Thành' },
  { code: '20106', district_id: 1442, name: 'Phường Đa Kao' },
  { code: '20308', district_id: 1444, name: 'Phường Võ Thị Sáu' },
  { code: '20301', district_id: 1444, name: 'Phường 1' },
  { code: '20701', district_id: 1449, name: 'Phường Tân Phong' },
  { code: '20702', district_id: 1449, name: 'Phường Tân Phú' },
  { code: '21001', district_id: 1452, name: 'Phường 12' },
  { code: '21701', district_id: 1461, name: 'Phường 25' },
  { code: '90737', district_id: 3695, name: 'Phường Linh Trung' },
  { code: '90738', district_id: 3695, name: 'Phường Thảo Điền' },
  { code: '1A0101', district_id: 1482, name: 'Phường Phúc Xá' },
  { code: '1A0102', district_id: 1485, name: 'Phường Hàng Bạc' },
  { code: '1A0201', district_id: 1488, name: 'Phường Láng Hạ' },
  { code: '1A0301', district_id: 1490, name: 'Phường Dịch Vọng' },
  { code: '40101', district_id: 1526, name: 'Phường Thạch Thang' },
  { code: '40201', district_id: 1527, name: 'Phường Phước Mỹ' },
  { code: '50101', district_id: 1536, name: 'Phường Thống Nhất' },
  { code: '60101', district_id: 1540, name: 'Phường Phú Cường' },
  { code: '60201', district_id: 1542, name: 'Phường Dĩ An' },
  { code: '70101', district_id: 1572, name: 'Phường Tân An' },
  { code: '80101', district_id: 1582, name: 'Phường Máy Tơ' },
  { code: '90101', district_id: 1601, name: 'Phường Lộc Thọ' }
];
const CANCELLABLE: ReadonlySet<ShipmentStatus> = new Set<ShipmentStatus>(['READY_TO_PICK', 'PICKING']);
const MOCK_ORIGIN_DISTRICT = 3695;

/**
 * Deterministic offline provider for development and CI: same inputs always give the same fee and codes, creating
 * the same client_order_code twice is rejected like the real carrier would, and nothing leaves the process.
 * It exists so the whole checkout can be demonstrated without credentials; production refuses to start with it.
 */
export class MockShippingProvider implements ShippingProvider {
  readonly name = 'MOCK';
  private readonly shipments = new Map<string, { code: string; client: string; status: ShipmentStatus; fee: number }>();
  private readonly byClient = new Map<string, string>();

  async listProvinces(): Promise<Province[]> { return PROVINCES.map(p => ({ ...p })); }
  async listDistricts(provinceId: number): Promise<District[]> {
    positiveInt(provinceId, 'province_id', 2_000_000_000);
    return DISTRICTS.filter(d => d.province_id === provinceId).map(d => ({ ...d }));
  }
  async listWards(districtId: number): Promise<Ward[]> {
    positiveInt(districtId, 'district_id', 2_000_000_000);
    return WARDS.filter(w => w.district_id === districtId).map(w => ({ ...w }));
  }

  private fee(request: FeeRequest): number {
    const dest = destination(request.destination);
    const parcel = assertParcel(request.parcel);
    const target = DISTRICTS.find(d => d.id === dest.district_id);
    if (!target || !WARDS.some(w => w.code === dest.ward_code && w.district_id === dest.district_id))
      throw new ShippingError('REJECTED', 'Mock carrier does not serve this destination');
    const sameCity = target.province_id === 202; // mock warehouse sits in Ho Chi Minh City
    const steps = Math.ceil(parcel.weight_g / 500);
    return 15_000 + steps * 4_000 + (sameCity ? 0 : 12_000);
  }

  async quoteFee(request: FeeRequest): Promise<FeeQuote> {
    const fee = this.fee(request);
    const days = request.destination.district_id === MOCK_ORIGIN_DISTRICT ? 1 : 3;
    return {
      provider: this.name, service_id: 53320, service_type_id: 2, fee_vnd: fee, estimated: false,
      expected_delivery_at: new Date(Date.now() + days * 86_400_000).toISOString()
    };
  }

  async createShipment(request: CreateShipmentRequest): Promise<ShipmentResult> {
    buildCreateBody({ request, service: { service_id: 53320, service_type_id: 2, short_name: 'mock' }, caps: { insurance_cap_vnd: 5_000_000, cod_cap_vnd: 50_000_000 } });
    if (this.byClient.has(request.client_order_code))
      throw new ShippingError('REJECTED', 'client_order_code already used');
    const fee = this.fee(request);
    const code = 'MOCK' + createHash('sha256').update(request.client_order_code).digest('hex').slice(0, 8).toUpperCase();
    this.shipments.set(code, { code, client: request.client_order_code, status: 'READY_TO_PICK', fee });
    this.byClient.set(request.client_order_code, code);
    return {
      provider: this.name, provider_order_code: code, total_fee_vnd: fee, sort_code: 'MOCK-01',
      expected_delivery_at: new Date(Date.now() + 3 * 86_400_000).toISOString()
    };
  }

  private detail(code: string): ShipmentDetail {
    const s = this.shipments.get(code);
    if (!s) throw new ShippingError('NOT_FOUND', 'Shipment not found');
    return { provider_order_code: s.code, client_order_code: s.client, status: s.status, raw_status: s.status.toLowerCase() };
  }
  async getShipment(providerOrderCode: string): Promise<ShipmentDetail> { return this.detail(providerOrderCode); }
  async findShipmentByClientCode(clientOrderCode: string): Promise<ShipmentDetail | null> {
    const code = this.byClient.get(clientOrderCode);
    return code ? this.detail(code) : null;
  }
  async cancelShipment(providerOrderCode: string): Promise<CancelResult> {
    const s = this.shipments.get(providerOrderCode);
    if (!s) throw new ShippingError('NOT_FOUND', 'Shipment not found');
    if (s.status === 'CANCELLED') return { provider_order_code: s.code, cancelled: true, message: 'already cancelled' };
    if (!CANCELLABLE.has(s.status)) return { provider_order_code: s.code, cancelled: false, message: 'shipment already picked up' };
    s.status = 'CANCELLED';
    return { provider_order_code: s.code, cancelled: true, message: 'OK' };
  }

  /** Test/demo hook standing in for the carrier's webhook. */
  advance(providerOrderCode: string, status: ShipmentStatus): void {
    const s = this.shipments.get(providerOrderCode);
    if (!s) throw new ShippingError('NOT_FOUND', 'Shipment not found');
    s.status = status;
  }
}
