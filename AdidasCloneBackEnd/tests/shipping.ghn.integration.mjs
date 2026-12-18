import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const core = require('../dist/apps/order-service/src/shipping/shipping.core.js');
const { GhnShippingProvider } = require('../dist/apps/order-service/src/shipping/ghn.client.js');
const { MockShippingProvider } = require('../dist/apps/order-service/src/shipping/mock.provider.js');
const { ShippingService } = require('../dist/apps/order-service/src/shipping/shipping.service.js');
const { createShippingProvider } = require('../dist/apps/order-service/src/shipping/shipping.module.js');

const TOKEN = 'test-token-0123456789';
const SHOP = 196560;
const code = (c) => (e) => e instanceof core.ShippingError && e.code === c;

/**
 * Local stand-in for GHN Shiip API v2 that enforces the documented contract: Token/ShopId headers, JSON bodies, the
 * `{code,message,data}` envelope and the required fields of each endpoint. A request that would be rejected by the
 * real API is rejected here, so these tests prove our adapter sends what the documentation demands.
 */
function fakeGhn() {
  const state = {
    hits: {}, failNext: {}, delayNext: {}, shipments: new Map(), byClient: new Map(), lastBody: {},
    dropReplyAfterCreate: false
  };
  const send = (res, status, body) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(body)); };
  const ok = (res, data) => send(res, 200, { code: 200, message: 'Success', data });
  const bad = (res, message) => send(res, 400, { code: 400, message: 'Lỗi gọi API', code_message_value: message });
  const server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => {
      const path = req.url.replace('/shiip/public-api', '');
      state.hits[path] = (state.hits[path] || 0) + 1;
      const respond = () => {
        if (req.headers.token !== TOKEN) return send(res, 401, { code: 401, message: 'Token is invalid' });
        if (path.startsWith('/v2') && req.headers.shopid !== String(SHOP)) return send(res, 401, { code: 401, message: 'ShopId is invalid' });
        const fail = state.failNext[path];
        if (fail && fail.count > 0) { fail.count--; return send(res, fail.status, { code: fail.status, message: 'upstream failure' }); }
        let body = {};
        if (req.method === 'POST') { try { body = raw ? JSON.parse(raw) : {}; } catch { return bad(res, 'invalid json'); } }
        state.lastBody[path] = body;
        switch (path) {
          case '/master-data/province':
            if (req.method !== 'GET') return send(res, 405, {});
            return ok(res, [{ ProvinceID: 202, ProvinceName: 'Hồ Chí Minh', Code: '79' }, { ProvinceID: 201, ProvinceName: 'Hà Nội' }]);
          case '/master-data/district':
            if (!Number.isInteger(body.province_id)) return bad(res, 'province_id is required');
            return ok(res, [{ DistrictID: 1444, ProvinceID: body.province_id, DistrictName: 'Quận 3' }]);
          case '/master-data/ward':
            if (!Number.isInteger(body.district_id)) return bad(res, 'district_id is required');
            return ok(res, [{ WardCode: '20308', DistrictID: body.district_id, WardName: 'Phường 1' }]);
          case '/v2/shop/all':
            return ok(res, { last_offset: 0, shops: [{ _id: 1, district_id: 9999, ward_code: '1' }, { _id: SHOP, district_id: 3695, ward_code: '90737' }] });
          case '/v2/shipping-order/available-services':
            if (body.shop_id !== SHOP || !Number.isInteger(body.from_district) || !Number.isInteger(body.to_district)) return bad(res, 'shop_id, from_district and to_district are required');
            if (body.to_district === 5) return ok(res, []);
            return ok(res, [{ service_id: 100039, short_name: 'Hàng nặng', service_type_id: 5 }, { service_id: 53320, short_name: 'Hàng nhẹ', service_type_id: 2 }]);
          case '/v2/shipping-order/fee': {
            if (!Number.isInteger(body.to_district_id) || typeof body.to_ward_code !== 'string') return bad(res, 'to_district_id and to_ward_code are required');
            if (!(body.weight > 0)) return bad(res, 'weight is required');
            if (!Number.isInteger(body.service_id) && !Number.isInteger(body.service_type_id)) return bad(res, 'service_id or service_type_id is required');
            return ok(res, { total: 22000 + Math.ceil(body.weight / 1000) * 1000, service_fee: 22000 });
          }
          case '/v2/shipping-order/leadtime':
            if (!Number.isInteger(body.service_id) || typeof body.from_ward_code !== 'string') return bad(res, 'service_id and from_ward_code are required');
            return ok(res, { leadtime: 1893456000, order_date: 1893000000 });
          case '/v2/shipping-order/create': {
            for (const k of ['payment_type_id', 'required_note', 'to_name', 'to_phone', 'to_address', 'to_ward_code', 'to_district_id', 'weight', 'service_type_id', 'client_order_code'])
              if (body[k] === undefined || body[k] === '') return bad(res, k + ' is required');
            if (!/^0\d{9,10}$/.test(body.to_phone)) return bad(res, 'to_phone is invalid');
            if (!Array.isArray(body.items) || !body.items.length) return bad(res, 'items is required');
            if (state.byClient.has(body.client_order_code)) return bad(res, 'client_order_code already exists');
            const order_code = 'GHN' + String(state.shipments.size + 1).padStart(5, '0');
            state.shipments.set(order_code, { order_code, client_order_code: body.client_order_code, status: 'ready_to_pick' });
            state.byClient.set(body.client_order_code, order_code);
            if (state.dropReplyAfterCreate) { state.dropReplyAfterCreate = false; return send(res, 502, { code: 502, message: 'bad gateway' }); }
            return ok(res, { order_code, sort_code: '12-34-56', total_fee: 22000, expected_delivery_time: '2030-01-01T23:59:59+07:00' });
          }
          case '/v2/shipping-order/detail': {
            const s = state.shipments.get(body.order_code);
            return s ? ok(res, s) : send(res, 400, { code: 400, message: 'Order not found' });
          }
          case '/v2/shipping-order/detail-by-client-code': {
            const s = state.shipments.get(state.byClient.get(body.client_order_code));
            return s ? ok(res, s) : send(res, 400, { code: 400, message: 'Order not found' });
          }
          case '/v2/switch-status/cancel': {
            if (!Array.isArray(body.order_codes)) return bad(res, 'order_codes is required');
            return ok(res, body.order_codes.map((c) => {
              const s = state.shipments.get(c);
              if (!s) return { order_code: c, result: false, message: 'Order not found' };
              if (s.status === 'cancel') return { order_code: c, result: false, message: 'Đơn hàng đã hủy' };
              if (s.status !== 'ready_to_pick') return { order_code: c, result: false, message: 'Trạng thái đơn hàng không hợp lệ' };
              s.status = 'cancel';
              return { order_code: c, result: true, message: 'OK' };
            }));
          }
          default: return send(res, 404, { code: 404, message: 'unknown endpoint' });
        }
      };
      const delay = state.delayNext[path];
      if (delay && delay.count > 0) { delay.count--; setTimeout(respond, delay.ms); } else respond();
    });
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => {
    resolve({ state, server, url: 'http://127.0.0.1:' + server.address().port + '/shiip/public-api' });
  }));
}

const config = (url, over = {}) => core.parseShippingConfig({
  V2_GHN_TOKEN: TOKEN, V2_GHN_SHOP_ID: String(SHOP), V2_GHN_BASE_URL: url,
  V2_GHN_RETRY_BASE_MS: '0', V2_GHN_TIMEOUT_MS: '1000', ...over
});
const dest = { district_id: 1444, ward_code: '20308' };
const shipmentRequest = (clientCode, over = {}) => ({
  destination: dest, parcel: { weight_g: 2000, length_cm: 35, width_cm: 25, height_cm: 24 },
  insurance_value_vnd: 7_000_000, cod_amount_vnd: 0, client_order_code: clientCode,
  receiver_name: 'Nguyễn Văn A', receiver_phone: '0901 234 567', receiver_address: '12 Lê Lợi, Quận 3',
  items: [{ name: 'Air Max 90', sku: 'AM90-42', quantity: 2, unit_price_vnd: 3_500_000, unit_weight_g: 1000 }],
  note: '', required_note: 'CHOXEMHANGKHONGTHU', ...over
});

test('GHN adapter against a contract-enforcing fake: master data, quote, create, detail, cancel', async (t) => {
  const fake = await fakeGhn();
  t.after(() => fake.server.close());
  const provider = new GhnShippingProvider(config(fake.url).ghn);

  const provinces = await provider.listProvinces();
  assert.deepEqual(provinces[0], { id: 202, name: 'Hồ Chí Minh' });
  assert.equal((await provider.listDistricts(202))[0].id, 1444);
  assert.equal((await provider.listWards(1444))[0].code, '20308');

  const quote = await provider.quoteFee({ destination: dest, parcel: shipmentRequest('x').parcel, insurance_value_vnd: 7_000_000, cod_amount_vnd: 0 });
  assert.equal(quote.fee_vnd, 24000);
  assert.equal(quote.service_id, 53320, 'light-goods service is chosen for a 2 kg parcel');
  assert.equal(quote.expected_delivery_at, new Date(1893456000 * 1000).toISOString());
  assert.equal(fake.state.lastBody['/v2/shipping-order/fee'].from_district_id, 3695, 'pick-up district discovered from /v2/shop/all');
  assert.equal(fake.state.lastBody['/v2/shipping-order/fee'].insurance_value, 5_000_000);
  await provider.quoteFee({ destination: dest, parcel: shipmentRequest('x').parcel, insurance_value_vnd: 1, cod_amount_vnd: 0 });
  assert.equal(fake.state.hits['/v2/shop/all'], 1, 'origin is discovered once');
  assert.equal(fake.state.hits['/v2/shipping-order/available-services'], 1, 'services are cached per route');

  const created = await provider.createShipment(shipmentRequest('ORD-1001'));
  assert.match(created.provider_order_code, /^GHN\d{5}$/);
  assert.equal(created.total_fee_vnd, 22000);
  assert.equal(fake.state.lastBody['/v2/shipping-order/create'].to_phone, '0901234567');
  assert.equal(fake.state.lastBody['/v2/shipping-order/create'].payment_type_id, 1);
  await assert.rejects(provider.createShipment(shipmentRequest('ORD-1001')), code('REJECTED'), 'duplicate client code is refused by the carrier');

  assert.equal((await provider.getShipment(created.provider_order_code)).status, 'READY_TO_PICK');
  assert.equal((await provider.findShipmentByClientCode('ORD-1001')).provider_order_code, created.provider_order_code);
  assert.equal(await provider.findShipmentByClientCode('ORD-NEVER'), null);
  await assert.rejects(provider.getShipment('NOPE0001'), code('NOT_FOUND'));

  assert.equal((await provider.cancelShipment(created.provider_order_code)).cancelled, true);
  assert.equal((await provider.cancelShipment(created.provider_order_code)).cancelled, true, 'cancelling twice is harmless');
  const picked = await provider.createShipment(shipmentRequest('ORD-1002'));
  fake.state.shipments.get(picked.provider_order_code).status = 'picked';
  assert.equal((await provider.cancelShipment(picked.provider_order_code)).cancelled, false, 'a picked-up parcel cannot be cancelled');

  await assert.rejects(provider.quoteFee({ destination: { district_id: 5, ward_code: '1' }, parcel: shipmentRequest('x').parcel, insurance_value_vnd: 0, cod_amount_vnd: 0 }),
    code('REJECTED'), 'unserved route');
  await assert.rejects(provider.createShipment(shipmentRequest('ORD-BAD', { receiver_phone: '123' })), code('VALIDATION_FAILED'));
});

test('credentials are sent on every call, wrong credentials fail fast without retry', async (t) => {
  const fake = await fakeGhn();
  t.after(() => fake.server.close());
  const wrong = new GhnShippingProvider({ ...config(fake.url).ghn, token: 'wrong-token-000000' });
  await assert.rejects(wrong.listProvinces(), code('AUTH_FAILED'));
  assert.equal(fake.state.hits['/master-data/province'], 1, 'bad credentials must not be retried');
  assert.throws(() => new GhnShippingProvider({ ...config(fake.url).ghn, token: '' }), code('NOT_CONFIGURED'));
});

test('idempotent calls retry through 5xx and 429; create is never retried', async (t) => {
  const fake = await fakeGhn();
  t.after(() => fake.server.close());
  const provider = new GhnShippingProvider(config(fake.url).ghn);
  fake.state.failNext['/master-data/province'] = { status: 503, count: 2 };
  assert.equal((await provider.listProvinces()).length, 2);
  assert.equal(fake.state.hits['/master-data/province'], 3, 'two failures then success = three attempts');

  fake.state.failNext['/master-data/district'] = { status: 429, count: 1 };
  assert.equal((await provider.listDistricts(202)).length, 1);

  fake.state.failNext['/master-data/ward'] = { status: 500, count: 99 };
  await assert.rejects(provider.listWards(1444), (e) => e.code === 'UNAVAILABLE' && e.retryable === true);
  assert.equal(fake.state.hits['/master-data/ward'], 3, 'bounded: 1 try + 2 retries');

  await provider.quoteFee({ destination: dest, parcel: shipmentRequest('x').parcel, insurance_value_vnd: 0, cod_amount_vnd: 0 });
  fake.state.failNext['/v2/shipping-order/create'] = { status: 500, count: 5 };
  await assert.rejects(provider.createShipment(shipmentRequest('ORD-2001')), code('OUTCOME_UNKNOWN'));
  assert.equal(fake.state.hits['/v2/shipping-order/create'], 1, 'a create that failed ambiguously is not repeated');
});

test('timeouts: an idempotent call is UNAVAILABLE, a create is OUTCOME_UNKNOWN', async (t) => {
  const fake = await fakeGhn();
  t.after(() => fake.server.close());
  const provider = new GhnShippingProvider({ ...config(fake.url).ghn, max_retries: 0, timeout_ms: 1000 });
  fake.state.delayNext['/master-data/province'] = { ms: 1600, count: 1 };
  await assert.rejects(provider.listProvinces(), code('UNAVAILABLE'));
  await provider.quoteFee({ destination: dest, parcel: shipmentRequest('x').parcel, insurance_value_vnd: 0, cod_amount_vnd: 0 });
  fake.state.delayNext['/v2/shipping-order/create'] = { ms: 1600, count: 1 };
  await assert.rejects(provider.createShipment(shipmentRequest('ORD-3001')), code('OUTCOME_UNKNOWN'));
});

test('ShippingService: free-ship, fallback only for outages, and create-or-reuse never duplicates a shipment', async (t) => {
  const fake = await fakeGhn();
  t.after(() => fake.server.close());
  const cfg = config(fake.url, { V2_SHIPPING_FALLBACK_FEE_VND: '30000' });
  const svc = new ShippingService(new GhnShippingProvider(cfg.ghn), cfg);

  const small = await svc.quote({ items: [{ quantity: 1 }], destination: dest, subtotal_vnd: 500_000 });
  assert.equal(small.carrier_fee_vnd, 23000);
  assert.equal(small.charged_vnd, 23000);
  assert.equal(small.estimated, false);
  const big = await svc.quote({ items: [{ quantity: 2 }], destination: dest, subtotal_vnd: 1_500_000 });
  assert.equal(big.charged_vnd, 0);
  assert.equal(big.waived_vnd, big.carrier_fee_vnd, 'shop absorbs the carrier fee above the threshold');
  await assert.rejects(svc.quote({ items: [{ quantity: 51 }], destination: dest, subtotal_vnd: 1 }), code('VALIDATION_FAILED'));

  fake.state.failNext['/v2/shipping-order/fee'] = { status: 503, count: 99 };
  const fallback = await svc.quote({ items: [{ quantity: 1 }], destination: dest, subtotal_vnd: 500_000 });
  assert.equal(fallback.estimated, true);
  assert.equal(fallback.provider, 'FALLBACK');
  assert.equal(fallback.charged_vnd, 30000);
  fake.state.failNext['/v2/shipping-order/fee'] = { status: 0, count: 0 };
  await assert.rejects(svc.quote({ items: [{ quantity: 1 }], destination: { district_id: 5, ward_code: '1' }, subtotal_vnd: 1 }),
    code('REJECTED'), 'a non-transient refusal is never papered over by the fallback price');

  // create whose reply is lost after the carrier already stored it: the service must reconcile, not duplicate
  fake.state.dropReplyAfterCreate = true;
  const first = await svc.ensureShipment(shipmentRequest('ORD-4001'));
  assert.equal(first.reused, true);
  const again = await svc.ensureShipment(shipmentRequest('ORD-4001'));
  assert.equal(again.provider_order_code, first.provider_order_code);
  assert.equal(again.reused, true);
  assert.equal(fake.state.shipments.size, 1, 'exactly one shipment exists for the order');

  // a cancelled shipment may be recreated under the same order (carrier would refuse the code, so callers use a new suffix)
  const fresh = await svc.ensureShipment(shipmentRequest('ORD-4002'));
  assert.equal(fresh.reused, false);
  assert.equal(fresh.total_fee_vnd, 22000);
});

test('master data is cached for a day and the cache expires', async (t) => {
  const fake = await fakeGhn();
  t.after(() => fake.server.close());
  const cfg = config(fake.url);
  const svc = new ShippingService(new GhnShippingProvider(cfg.ghn), cfg);
  let clock = 1_000_000;
  svc.now = () => clock;
  await svc.provinces(); await svc.provinces();
  assert.equal(fake.state.hits['/master-data/province'], 1);
  clock += 25 * 3600 * 1000;
  await svc.provinces();
  assert.equal(fake.state.hits['/master-data/province'], 2);
  await assert.rejects(svc.districts(0), code('VALIDATION_FAILED'));
  await assert.rejects(svc.wards('1444'), code('VALIDATION_FAILED'));
});

test('webhook entry: the URL secret gates the endpoint and events are normalised', () => {
  const secret = 'webhook_secret_0123456789_abcdef';
  const cfg = core.parseShippingConfig({ V2_GHN_WEBHOOK_SECRET: secret });
  const svc = new ShippingService(new MockShippingProvider(), cfg);
  const body = { OrderCode: 'GHN00001', ClientOrderCode: 'ORD-1', Status: 'delivered', Time: '2026-10-26T10:30:00Z' };
  assert.equal(svc.acceptWebhook(secret, body).status, 'DELIVERED');
  assert.throws(() => svc.acceptWebhook('wrong', body), code('AUTH_FAILED'));
  assert.throws(() => svc.acceptWebhook(secret, { Status: 'delivered' }), code('VALIDATION_FAILED'));
  const closed = new ShippingService(new MockShippingProvider(), core.parseShippingConfig({}));
  assert.throws(() => closed.acceptWebhook(secret, body), code('AUTH_FAILED'), 'no configured secret = closed endpoint');
});

test('mock provider gives the same checkout flow offline and picks the provider from configuration alone', async () => {
  assert.equal(createShippingProvider(core.parseShippingConfig({})).name, 'MOCK');
  assert.equal(createShippingProvider(core.parseShippingConfig({ V2_GHN_TOKEN: 'abc123', V2_GHN_SHOP_ID: '5' })).name, 'GHN');

  const cfg = core.parseShippingConfig({});
  const mock = new MockShippingProvider();
  const svc = new ShippingService(mock, cfg);
  assert.equal((await svc.provinces()).length, 3);
  const dst = { district_id: 1444, ward_code: '20308' };
  const q1 = await svc.quote({ items: [{ quantity: 1 }], destination: dst, subtotal_vnd: 300_000 });
  const q2 = await svc.quote({ items: [{ quantity: 1 }], destination: dst, subtotal_vnd: 300_000 });
  assert.equal(q1.carrier_fee_vnd, q2.carrier_fee_vnd, 'deterministic');
  const hanoi = await svc.quote({ items: [{ quantity: 1 }], destination: { district_id: 1482, ward_code: '1A0101' }, subtotal_vnd: 300_000 });
  assert.ok(hanoi.carrier_fee_vnd > q1.carrier_fee_vnd, 'cross-province costs more');
  await assert.rejects(svc.quote({ items: [{ quantity: 1 }], destination: { district_id: 1444, ward_code: 'ZZZ' }, subtotal_vnd: 1 }), code('REJECTED'));

  const one = await svc.ensureShipment(shipmentRequest('ORD-M1'));
  assert.equal((await svc.ensureShipment(shipmentRequest('ORD-M1'))).provider_order_code, one.provider_order_code);
  mock.advance(one.provider_order_code, 'PICKED');
  assert.equal((await svc.cancelShipment(one.provider_order_code)).cancelled, false);
  const two = await svc.ensureShipment(shipmentRequest('ORD-M2'));
  assert.equal((await svc.cancelShipment(two.provider_order_code)).cancelled, true);
  assert.equal((await svc.getShipment(two.provider_order_code)).status, 'CANCELLED');
});
