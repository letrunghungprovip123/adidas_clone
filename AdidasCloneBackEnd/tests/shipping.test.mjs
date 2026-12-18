import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
// shipping.core.ts has no relative imports on purpose, so Node runs it directly without a prior build.
import * as core from '../apps/order-service/src/shipping/shipping.core.ts';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dir = resolve(root, 'apps/order-service/src/shipping');
const code = (c) => (e) => e instanceof core.ShippingError && e.code === c;
const PARCEL = { item_weight_g: 1000, length_cm: 35, width_cm: 25, height_per_item_cm: 12 };

test('Vietnamese phone numbers are normalised and anything else is refused before reaching GHN', () => {
  assert.equal(core.normalizeVnPhone('0901 234 567'), '0901234567');
  assert.equal(core.normalizeVnPhone('+84 901-234-567'), '0901234567');
  assert.equal(core.normalizeVnPhone('84901234567'), '0901234567');
  for (const bad of ['12345', '+1 415 555 0100', '09012345678901', 'abc', '', null, 901234567])
    assert.throws(() => core.normalizeVnPhone(bad), code('VALIDATION_FAILED'), String(bad));
});

test('parcel is one box: weight adds up, height stacks and is capped, over-limit orders are refused', () => {
  assert.deepEqual(core.buildParcel([1], PARCEL), { weight_g: 1000, length_cm: 35, width_cm: 25, height_cm: 12 });
  assert.deepEqual(core.buildParcel([2, 1], PARCEL), { weight_g: 3000, length_cm: 35, width_cm: 25, height_cm: 36 });
  assert.equal(core.buildParcel([30], PARCEL).height_cm, 200, 'height is capped at the carrier maximum');
  assert.equal(core.buildParcel([50], PARCEL).weight_g, 50_000, 'exactly the carrier limit is allowed');
  assert.throws(() => core.buildParcel([51], PARCEL), code('VALIDATION_FAILED'));
  for (const bad of [[], [0], [-1], [1.5], ['2']]) assert.throws(() => core.buildParcel(bad, PARCEL), code('VALIDATION_FAILED'));
});

test('free-ship waives the carrier fee at the threshold, never below it, and 0 disables the promotion', () => {
  assert.deepEqual(core.applyFreeShip(30_000, 999_999, 1_000_000), { charged_vnd: 30_000, waived_vnd: 0 });
  assert.deepEqual(core.applyFreeShip(30_000, 1_000_000, 1_000_000), { charged_vnd: 0, waived_vnd: 30_000 });
  assert.deepEqual(core.applyFreeShip(30_000, 9_000_000, 0), { charged_vnd: 30_000, waived_vnd: 0 });
  assert.throws(() => core.applyFreeShip(1.5, 10, 10), code('VALIDATION_FAILED'));
  assert.equal(core.clampDeclaredValue(9_000_000, 5_000_000), 5_000_000);
  assert.equal(core.clampDeclaredValue(120_000, 5_000_000), 120_000);
});

test('every documented GHN status maps to a lifecycle state and unknown ones are reported, not guessed', () => {
  const table = {
    ready_to_pick: 'READY_TO_PICK', picking: 'PICKING', money_collect_picking: 'PICKING', picked: 'PICKED',
    storing: 'IN_TRANSIT', transporting: 'IN_TRANSIT', sorting: 'IN_TRANSIT', delivering: 'DELIVERING',
    money_collect_delivering: 'DELIVERING', delivered: 'DELIVERED', delivery_fail: 'DELIVERY_FAILED',
    waiting_to_return: 'WAITING_RETURN', return: 'RETURNING', return_transporting: 'RETURNING',
    return_sorting: 'RETURNING', returning: 'RETURNING', return_fail: 'RETURNING', returned: 'RETURNED',
    cancel: 'CANCELLED', exception: 'EXCEPTION', damage: 'EXCEPTION', lost: 'EXCEPTION'
  };
  for (const [raw, expected] of Object.entries(table)) assert.equal(core.mapGhnStatus(raw), expected, raw);
  assert.equal(core.mapGhnStatus(' DELIVERED '), 'DELIVERED');
  for (const unknown of ['teleported', '', null, 7, undefined]) assert.equal(core.mapGhnStatus(unknown), null);
});

test('webhook ordering: only forward progress applies; duplicates, regressions and terminal states are ignored', () => {
  const can = core.canApplyShipmentStatus;
  assert.equal(can(null, 'READY_TO_PICK'), true);
  assert.equal(can('READY_TO_PICK', 'PICKING'), true);
  assert.equal(can('PICKING', 'PICKING'), false, 'duplicate delivery of the same status');
  assert.equal(can('DELIVERING', 'IN_TRANSIT'), false, 'late, out-of-order message');
  assert.equal(can('IN_TRANSIT', 'DELIVERED'), true, 'skipping intermediate statuses is fine');
  assert.equal(can('DELIVERY_FAILED', 'DELIVERING'), true, 'carrier retries a failed delivery');
  assert.equal(can('DELIVERING', 'DELIVERY_FAILED'), true);
  assert.equal(can('IN_TRANSIT', 'EXCEPTION'), true);
  assert.equal(can('EXCEPTION', 'DELIVERING'), true, 'exception does not block later progress');
  for (const done of ['DELIVERED', 'RETURNED', 'CANCELLED'])
    for (const next of ['READY_TO_PICK', 'DELIVERING', 'EXCEPTION', 'RETURNING'])
      assert.equal(can(done, next), false, done + ' -> ' + next);
  assert.equal(can('DELIVERING', 'RETURNING'), true);
});

test('webhook payload is parsed defensively, never throws on unknown statuses and has a stable de-dup key', () => {
  const body = {
    OrderCode: 'LADFYR', ClientOrderCode: 'ORD-2026-0001', Status: 'Delivered', Type: 'switch_status',
    Time: '2026-10-26T10:30:00Z', Reason: 'Giao thành công', CODAmount: 150000, TotalFee: 22000
  };
  const event = core.parseGhnWebhook(body);
  assert.equal(event.provider_order_code, 'LADFYR');
  assert.equal(event.client_order_code, 'ORD-2026-0001');
  assert.equal(event.status, 'DELIVERED');
  assert.equal(event.raw_status, 'delivered');
  assert.equal(event.occurred_at, '2026-10-26T10:30:00.000Z');
  assert.equal(event.cod_amount_vnd, 150000);
  assert.equal(event.total_fee_vnd, 22000);
  assert.equal(core.parseGhnWebhook({ ...body }).event_key, event.event_key, 'GHN retries must hit the same key');
  assert.notEqual(core.parseGhnWebhook({ ...body, Status: 'returned' }).event_key, event.event_key);
  assert.notEqual(core.parseGhnWebhook({ ...body, Time: '2026-10-26T10:31:00Z' }).event_key, event.event_key);

  const unknown = core.parseGhnWebhook({ OrderCode: 'LADFYR', Status: 'brand_new_status', Time: 'not a date' });
  assert.equal(unknown.status, null);
  assert.equal(unknown.occurred_at, null);
  assert.equal(unknown.client_order_code, null);
  for (const bad of [null, [], 'x', { Status: 'picked' }, { OrderCode: '../etc', Status: 'picked' }, { OrderCode: 12345, Status: 'picked' }])
    assert.throws(() => core.parseGhnWebhook(bad), code('VALIDATION_FAILED'));
});

test('webhook secret check is exact, constant-time and refuses weak or missing secrets', () => {
  const secret = 'a'.repeat(40);
  assert.equal(core.verifyWebhookSecret(secret, secret), true);
  assert.equal(core.verifyWebhookSecret(secret + 'x', secret), false);
  assert.equal(core.verifyWebhookSecret('', secret), false);
  assert.equal(core.verifyWebhookSecret(undefined, secret), false);
  assert.equal(core.verifyWebhookSecret(secret, null), false, 'no configured secret means the endpoint is closed');
  assert.equal(core.verifyWebhookSecret('short', 'short'), false, 'a short configured secret is never accepted');
});

test('GHN responses are classified so callers know whether a retry is safe', () => {
  const ok = { code: 200, message: 'Success', data: { total: 22000 } };
  assert.deepEqual(core.interpretGhnResponse(200, ok, true), { total: 22000 });
  const fail = (status, body, idem) => { try { core.interpretGhnResponse(status, body, idem); } catch (e) { return e; } return null; };
  assert.equal(fail(401, { message: 'Token invalid' }, true).code, 'AUTH_FAILED');
  assert.equal(fail(403, null, false).code, 'AUTH_FAILED');
  assert.equal(fail(401, null, true).retryable, false, 'bad credentials are never retried');
  assert.equal(fail(429, null, true).retryable, true);
  assert.equal(fail(503, null, true).code, 'UNAVAILABLE');
  assert.equal(fail(503, null, false).code, 'OUTCOME_UNKNOWN', 'a create that hit a 5xx may still have happened');
  assert.equal(fail(200, 'not json', false).code, 'OUTCOME_UNKNOWN');
  assert.equal(fail(200, null, true).code, 'UNAVAILABLE');
  const bad = fail(400, { code: 400, message: 'Lỗi gọi API', code_message_value: 'to_phone is required' }, false);
  assert.equal(bad.code, 'REJECTED');
  assert.match(bad.message, /to_phone is required/);
  assert.equal(fail(400, { code: 400, message: 'Order not found' }, true).code, 'NOT_FOUND');
  assert.equal(fail(200, { code: 500, message: 'internal' }, false).code, 'OUTCOME_UNKNOWN');
});

test('GHN response parsers fail loudly when the provider contract drifts', () => {
  assert.deepEqual(core.parseProvinces([{ ProvinceID: 202, ProvinceName: 'Hồ Chí Minh', Code: '79' }]), [{ id: 202, name: 'Hồ Chí Minh' }]);
  assert.deepEqual(core.parseDistricts([{ DistrictID: 1442, ProvinceID: 202, DistrictName: 'Quận 1' }]), [{ id: 1442, province_id: 202, name: 'Quận 1' }]);
  assert.deepEqual(core.parseWards([{ WardCode: '20101', DistrictID: 1442, WardName: 'Bến Nghé' }]), [{ code: '20101', district_id: 1442, name: 'Bến Nghé' }]);
  assert.deepEqual(core.parseWards([{ WardCode: 20101, DistrictID: 1442, WardName: 'Bến Nghé' }])[0].code, '20101', 'numeric ward codes become strings');
  assert.deepEqual(core.parseWards(null), [], 'GHN returns null data for districts without wards');
  assert.throws(() => core.parseProvinces([{ ProvinceName: 'x' }]), code('REJECTED'));
  assert.throws(() => core.parseProvinces({}), code('REJECTED'));
  assert.equal(core.parseFee({ total: 22000, service_fee: 22000 }), 22000);
  for (const bad of [null, {}, { total: '22000' }, { total: 1.5 }, { total: -1 }]) assert.throws(() => core.parseFee(bad), code('REJECTED'));
  assert.equal(core.parseLeadtime({ leadtime: 1790000000 }), new Date(1790000000 * 1000).toISOString());
  assert.equal(core.parseLeadtime({}), null);
  const created = core.parseCreate({ order_code: '5F9NL3RH', total_fee: 22000, expected_delivery_time: '2026-07-17T23:59:59+07:00', sort_code: '12-34' });
  assert.equal(created.order_code, '5F9NL3RH');
  assert.equal(created.expected, '2026-07-17T16:59:59.000Z');
  assert.throws(() => core.parseCreate({ total_fee: 1 }), code('OUTCOME_UNKNOWN'));
  assert.throws(() => core.parseCreate(null), code('OUTCOME_UNKNOWN'));
  const detail = core.parseDetail({ order_code: '5ENLKKHD', client_order_code: 'ORD-1', status: 'ready_to_pick' });
  assert.equal(detail.status, 'READY_TO_PICK');
  assert.equal(core.parseCancel([{ order_code: 'ABCD', result: true, message: 'OK' }], 'ABCD').cancelled, true);
  assert.equal(core.parseCancel([{ order_code: 'ABCD', result: false, message: 'Trạng thái đơn hàng không hợp lệ' }], 'ABCD').cancelled, false);
  assert.equal(core.parseCancel([{ order_code: 'ABCD', result: false, message: 'Đơn hàng đã hủy' }], 'ABCD').cancelled, true, 'cancel is idempotent');
});

test('service selection prefers e-commerce standard, switches to heavy at 20 kg and rejects unserved routes', () => {
  const services = [{ service_id: 100039, service_type_id: 5, short_name: 'Hàng nặng' }, { service_id: 53320, service_type_id: 2, short_name: 'Hàng nhẹ' }];
  assert.equal(core.pickService(services, 3000).service_id, 53320);
  assert.equal(core.pickService(services, 20_000).service_id, 100039);
  assert.equal(core.pickService([services[0]], 1000).service_id, 100039, 'falls back to what the route offers');
  assert.throws(() => core.pickService([], 1000), code('REJECTED'));
});

const caps = { insurance_cap_vnd: 5_000_000, cod_cap_vnd: 50_000_000 };
const service = { service_id: 53320, service_type_id: 2, short_name: 'Hàng nhẹ' };
const create = (over = {}) => ({
  destination: { district_id: 1444, ward_code: '20308' }, parcel: { weight_g: 2000, length_cm: 35, width_cm: 25, height_cm: 24 },
  insurance_value_vnd: 9_000_000, cod_amount_vnd: 80_000_000, client_order_code: 'ORD-2026-0001',
  receiver_name: '  Nguyễn\nVăn A ', receiver_phone: '+84 901 234 567', receiver_address: '12 Lê Lợi, Quận 3',
  items: [{ name: 'Air Max 90', sku: 'AM90-42', quantity: 2, unit_price_vnd: 3_500_000, unit_weight_g: 1000 }],
  note: 'Gọi trước khi giao', required_note: 'CHOXEMHANGKHONGTHU', ...over
});
test('create-order body carries every field GHN requires, with caps applied and input sanitised', () => {
  const body = core.buildCreateBody({ request: create(), service, caps });
  for (const key of ['payment_type_id', 'required_note', 'to_name', 'to_phone', 'to_address', 'to_ward_code', 'to_district_id',
    'weight', 'service_type_id', 'client_order_code', 'items', 'content'])
    assert.ok(body[key] !== undefined && body[key] !== null && body[key] !== '', key);
  assert.equal(body.payment_type_id, 1, 'shop pays GHN; the buyer pays the shop inside the order total');
  assert.equal(body.to_phone, '0901234567');
  assert.equal(body.to_name, 'Nguyễn Văn A', 'control characters and runs of spaces are removed');
  assert.equal(body.insurance_value, 5_000_000, 'declared value is clamped to the carrier cap');
  assert.equal(body.cod_amount, 50_000_000, 'COD is clamped to the carrier cap');
  assert.equal(typeof body.to_ward_code, 'string');
  assert.equal(body.items[0].weight, 1000);
  assert.deepEqual(core.buildCreateBody({ request: create({ cod_amount_vnd: 0 }), service, caps }).cod_amount, 0);
  for (const bad of [
    create({ receiver_phone: '123' }), create({ required_note: 'ANYTHING' }), create({ items: [] }),
    create({ client_order_code: '' }), create({ destination: { district_id: 0, ward_code: '20308' } }),
    create({ destination: { district_id: 1444, ward_code: '../' } }), create({ parcel: { weight_g: 0, length_cm: 1, width_cm: 1, height_cm: 1 } }),
    create({ parcel: { weight_g: 60_000, length_cm: 1, width_cm: 1, height_cm: 1 } })
  ]) assert.throws(() => core.buildCreateBody({ request: bad, service, caps }), code('VALIDATION_FAILED'));
});

test('fee body sends what GHN needs and the heavy service additionally lists items', () => {
  const request = { destination: { district_id: 1444, ward_code: '20308' }, parcel: create().parcel, insurance_value_vnd: 700_000, cod_amount_vnd: 0 };
  const body = core.buildFeeBody({ request, service, from_district_id: 3695, from_ward_code: '90737', caps });
  assert.equal(body.from_district_id, 3695);
  assert.equal(body.from_ward_code, '90737');
  assert.equal(body.to_district_id, 1444);
  assert.equal(body.weight, 2000);
  assert.equal(body.insurance_value, 700_000);
  assert.equal(body.items, undefined);
  assert.equal(core.buildFeeBody({ request, service, from_district_id: 3695, from_ward_code: null, caps }).from_ward_code, undefined);
});

test('configuration: GHN is chosen automatically once the key exists, and unsafe combinations refuse to start', () => {
  const cfg = (env) => core.parseShippingConfig(env);
  const dev = cfg({});
  assert.equal(dev.provider, 'mock');
  assert.equal(dev.environment, 'sandbox');
  assert.equal(dev.free_ship_threshold_vnd, 1_000_000);
  assert.equal(dev.parcel.item_weight_g, 1000);
  const ghn = cfg({ V2_GHN_TOKEN: 'tok-123', V2_GHN_SHOP_ID: '196560' });
  assert.equal(ghn.provider, 'ghn', 'only the key is needed');
  assert.equal(ghn.ghn.base_url, core.GHN_BASE_URLS.sandbox);
  assert.equal(ghn.ghn.shop_id, 196560);
  assert.equal(cfg({ V2_GHN_TOKEN: 't', V2_GHN_SHOP_ID: '1', V2_GHN_ENV: 'production', NODE_ENV: 'production' }).ghn.base_url, core.GHN_BASE_URLS.production);
  assert.equal(cfg({ V2_GHN_TOKEN: 't', V2_GHN_SHOP_ID: '1', V2_GHN_BASE_URL: 'http://127.0.0.1:9999/api/' }).ghn.base_url, 'http://127.0.0.1:9999/api');
  assert.equal(cfg({ V2_SHIPPING_FALLBACK_FEE_VND: '30000' }).fallback_fee_vnd, 30000);
  assert.equal(cfg({ V2_GHN_FROM_DISTRICT_ID: '3695', V2_GHN_FROM_WARD_CODE: '90737' }).ghn.from_district_id, 3695);
  const refuse = (env) => assert.throws(() => cfg(env), code('NOT_CONFIGURED'), JSON.stringify(env));
  refuse({ NODE_ENV: 'production' });                                                               // mock in production
  refuse({ NODE_ENV: 'production', V2_SHIPPING_PROVIDER: 'mock' });
  refuse({ NODE_ENV: 'production', V2_GHN_TOKEN: 't', V2_GHN_SHOP_ID: '1' });                      // sandbox in production
  refuse({ V2_SHIPPING_PROVIDER: 'ghn' });                                                          // ghn without a key
  refuse({ V2_SHIPPING_PROVIDER: 'ghn', V2_GHN_TOKEN: 't' });
  refuse({ V2_SHIPPING_PROVIDER: 'carrier-pigeon' });
  refuse({ V2_GHN_TOKEN: 'tok en', V2_GHN_SHOP_ID: '1' });
  refuse({ V2_GHN_TOKEN: 't', V2_GHN_SHOP_ID: 'abc' });
  refuse({ V2_GHN_TOKEN: 't', V2_GHN_SHOP_ID: '1', V2_GHN_ENV: 'staging' });
  refuse({ V2_GHN_TOKEN: 't', V2_GHN_SHOP_ID: '1', V2_GHN_BASE_URL: 'http://evil.example.com' });
  refuse({ V2_GHN_TOKEN: 't', V2_GHN_SHOP_ID: '1', V2_GHN_BASE_URL: 'not a url' });
  refuse({ V2_GHN_WEBHOOK_SECRET: 'too-short' });
  refuse({ V2_GHN_WEBHOOK_SECRET: 'has spaces and is long enough to pass the length' });
  refuse({ V2_GHN_TIMEOUT_MS: '5' });
  refuse({ V2_SHIPPING_ITEM_WEIGHT_G: '0' });
  assert.equal(cfg({ V2_GHN_WEBHOOK_SECRET: 'abcdefghijklmnopqrstuvwxyz012345' }).webhook_secret, 'abcdefghijklmnopqrstuvwxyz012345');
});

test('shipping code never logs or hard-codes credentials, never touches a database and keeps money integer', () => {
  const files = readdirSync(dir).filter((f) => f.endsWith('.ts'));
  assert.ok(files.length >= 5);
  for (const f of files) {
    const src = readFileSync(resolve(dir, f), 'utf8');
    assert.doesNotMatch(src, /console\.|process\.stdout/, f + ' must use the Nest Logger, never console');
    assert.doesNotMatch(src, /from 'pg'|require\('pg'\)|order_db|DATABASE_URL/, f + ' must not touch a database');
    assert.doesNotMatch(src, /parseFloat|toFixed|Math\.round|Math\.floor/, f + ' money maths must stay integer');
    assert.doesNotMatch(src, /Token:\s*['"`][A-Za-z0-9-]{16,}/, f + ' must not hard-code a token');
    assert.doesNotMatch(src, /logger?\.\w+\([^)]*(token|secret)/i, f + ' must not log credentials');
  }
  const client = readFileSync(resolve(dir, 'ghn.client.ts'), 'utf8');
  assert.match(client, /idempotent:\s*false/, 'create must be declared non-idempotent so it is never auto-retried');
  assert.match(client, /AbortSignal\.timeout/, 'every carrier call has a deadline');
  const appModule = readFileSync(resolve(root, 'apps/order-service/src/app.module.ts'), 'utf8');
  assert.match(appModule, /V2_ORDER_SHIPPING_ENABLED/);
});
