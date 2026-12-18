import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { join } from 'node:path';

const require = createRequire(import.meta.url);
const protoLoader = require('@grpc/proto-loader');
const grpc = require('@grpc/grpc-js');

const { InventoryGrpcController } = require('../dist/apps/inventory-service/src/inventory/inventory.grpc.controller.js');
const { PromotionGrpcController } = require('../dist/apps/promotion-service/src/promotion/promotion.grpc.controller.js');
const { PaymentGrpcController } = require('../dist/apps/payment-service/src/payment/payment.grpc.controller.js');
const { OrderGrpcController } = require('../dist/apps/order-service/src/order/order.grpc.controller.js');
const { OrderGrpcClient } = require('../dist/libs/service-clients/src/order-grpc.client.js');
const { PromotionGrpcClient } = require('../dist/libs/service-clients/src/promotion-grpc.client.js');
const { COMMANDS } = require('../dist/libs/contracts/src/index.js');

test('gRPC Milestone 3: Order Saga & Peers Proto schemas & Controllers validation', async t => {
  await t.test('All proto schemas load cleanly without syntax or package errors', () => {
    const protoFiles = [
      { path: 'libs/contracts/proto/inventory.proto', pkg: 'inventory' },
      { path: 'libs/contracts/proto/promotion.proto', pkg: 'promotion' },
      { path: 'libs/contracts/proto/payment.proto', pkg: 'payment' },
      { path: 'libs/contracts/proto/order.proto', pkg: 'order' }
    ];

    for (const { path, pkg } of protoFiles) {
      const fullPath = join(process.cwd(), path);
      const packageDefinition = protoLoader.loadSync(fullPath, {
        keepCase: true,
        longs: String,
        enums: String,
        defaults: true,
        oneofs: true
      });
      const loaded = grpc.loadPackageDefinition(packageDefinition);
      assert.ok(loaded.adidas, `Package adidas missing in ${path}`);
      assert.ok(loaded.adidas[pkg], `Subpackage ${pkg} missing in ${path}`);
      assert.ok(loaded.adidas[pkg].v1, `Version v1 missing in ${path}`);
    }
  });

  await t.test('InventoryGrpcController handles reserve, commit and release', async () => {
    const mockInventory = {
      reserve: async (req) => ({
        id: 'res-inv-001',
        status: 'RESERVED',
        checkout_ref: req.checkout_ref,
        items: req.items
      }),
      changeReservation: async (id, status) => ({
        id,
        status
      }),
      getAvailability: async (variantId) => ({
        variant_id: variantId,
        available: 15,
        reserved: 2
      })
    };

    const ctrl = new InventoryGrpcController(mockInventory);

    // 1. Reserve inventory
    const reserveRes = await ctrl.reserve({
      checkout_ref: 'chk-1001',
      idempotency_key: 'idem-inv-1',
      items: [{ variant_id: 50, quantity: 2 }],
      ttl_seconds: 900
    });
    assert.equal(reserveRes.ok, true);
    const reserveData = JSON.parse(reserveRes.data_json);
    assert.equal(reserveData.id, 'res-inv-001');
    assert.equal(reserveData.status, 'RESERVED');

    // 2. Commit inventory
    const commitRes = await ctrl.commit({ reservation_id: 'res-inv-001' });
    assert.equal(commitRes.ok, true);
    const commitData = JSON.parse(commitRes.data_json);
    assert.equal(commitData.status, 'COMMITTED');

    // 3. Release inventory
    const releaseRes = await ctrl.release({ reservation_id: 'res-inv-001' });
    assert.equal(releaseRes.ok, true);
    const releaseData = JSON.parse(releaseRes.data_json);
    assert.equal(releaseData.status, 'RELEASED');
  });

  await t.test('PromotionGrpcController handles quote and hold operations with auth verification', async () => {
    const token = 'test-promotion-token-at-least-32-chars-long';
    process.env.V2_PROMOTION_INTERNAL_TOKEN = token;

    const mockPromotion = {
      quote: async (customerId, code, subtotal) => ({
        coupon_id: 1,
        code,
        discount_minor: 50000,
        currency: 'VND'
      }),
      hold: async (customerId, code, subtotal, currency, checkoutRef, idempotencyKey) => ({
        id: 'hold-promo-001',
        coupon_id: 1,
        code,
        discount_minor: 50000,
        status: 'HELD'
      }),
      commit: async (holdId) => ({
        id: holdId,
        status: 'COMMITTED'
      }),
      release: async (holdId) => ({
        id: holdId,
        status: 'RELEASED'
      })
    };

    const ctrl = new PromotionGrpcController(mockPromotion);

    // 1. Valid quote
    const quoteRes = await ctrl.quote({
      customer_id: 10,
      code: 'SALE50',
      subtotal_minor: 500000,
      currency: 'VND',
      actor: { kind: 'customer', subject_id: '10' },
      internal_token: token
    });
    assert.equal(quoteRes.ok, true);
    const quoteData = JSON.parse(quoteRes.data_json);
    assert.equal(quoteData.discount_minor, 50000);

    // 2. Invalid internal token rejected
    const badTokenRes = await ctrl.quote({
      customer_id: 10,
      code: 'SALE50',
      subtotal_minor: 500000,
      currency: 'VND',
      actor: { kind: 'customer' },
      internal_token: 'invalid-token'
    });
    assert.equal(badTokenRes.ok, false);
    assert.equal(badTokenRes.error_code, 'UNAUTHORIZED');

    // 3. System actor creates hold
    const holdRes = await ctrl.createHold({
      customer_id: 10,
      code: 'SALE50',
      subtotal_minor: 500000,
      currency: 'VND',
      checkout_ref: 'chk-promo-1',
      idempotency_key: 'idem-hold-1',
      actor: { kind: 'system' },
      internal_token: token
    });
    assert.equal(holdRes.ok, true);
    const holdData = JSON.parse(holdRes.data_json);
    assert.equal(holdData.status, 'HELD');
  });

  await t.test('PaymentGrpcController enforces internal security and handles intent creation', async () => {
    const token = 'test-payment-token-with-at-least-32-chars-long';
    process.env.V2_PAYMENT_INTERNAL_TOKEN = token;

    const mockPayment = {
      createIntent: async (input) => ({
        id: 'pi-grpc-1234',
        provider_intent_id: 'mock_pi_1234',
        client_secret: 'mock_secret_1234',
        status: 'PENDING'
      }),
      cancelOrStatus: async (input) => ({
        status: 'CANCELED'
      }),
      createRefund: async (input) => ({
        id: 'ref-grpc-1',
        provider_refund_id: 'mock_ref_1',
        amount_minor: input.amount_minor ?? 100000,
        status: 'SUCCEEDED'
      })
    };

    const ctrl = new PaymentGrpcController(mockPayment);

    // 1. System actor creates payment intent
    const intentRes = await ctrl.createIntent({
      order_id: 101,
      checkout_ref: 'chk-pay-1',
      customer_id: 10,
      amount_minor: 450000,
      currency: 'VND',
      payment_method: 'CARD',
      idempotency_key: 'idem-pay-1',
      actor: { kind: 'system' },
      internal_token: token
    });
    assert.equal(intentRes.ok, true);
    const intentData = JSON.parse(intentRes.data_json);
    assert.equal(intentData.id, 'pi-grpc-1234');

    // 2. Customer cannot directly invoke mutation (only system or admin allowed)
    const customerMutationRes = await ctrl.createIntent({
      order_id: 101,
      checkout_ref: 'chk-pay-1',
      customer_id: 10,
      amount_minor: 450000,
      currency: 'VND',
      payment_method: 'CARD',
      idempotency_key: 'idem-pay-1',
      actor: { kind: 'customer', subject_id: '10' },
      internal_token: token
    });
    assert.equal(customerMutationRes.ok, false);
    assert.equal(customerMutationRes.error_code, 'FORBIDDEN');
  });

  await t.test('OrderGrpcController handles checkout, quotes and shipping lookups', async () => {
    const token = 'test-order-token-with-at-least-32-chars-long';
    process.env.V2_ORDER_INTERNAL_TOKEN = token;

    const mockOrderService = {
      quote: async (payload) => ({
        subtotal_minor: 500000,
        discount_minor: 50000,
        shipping_fee_minor: 30000,
        grand_total_minor: 480000
      }),
      createCheckout: async (payload) => ({
        order_id: 2001,
        order_code: 'VN-ORD-2001',
        status: 'PENDING',
        total_minor: 480000
      }),
      getOrder: async ({ order_id }, actor) => ({
        id: order_id,
        order_code: `VN-ORD-${order_id}`,
        status: 'PAID'
      }),
      getShippingProvinces: async () => [
        { province_id: 201, province_name: 'Hồ Chí Minh' },
        { province_id: 202, province_name: 'Hà Nội' }
      ]
    };

    const ctrl = new OrderGrpcController(mockOrderService);

    // 1. Order quote
    const quoteRes = await ctrl.quote({
      payload_json: JSON.stringify({ items: [{ variant_id: 1, quantity: 2 }] }),
      actor: { kind: 'system' },
      internal_token: token
    });
    assert.equal(quoteRes.ok, true);
    const quoteData = JSON.parse(quoteRes.data_json);
    assert.equal(quoteData.grand_total_minor, 480000);

    // 2. Order checkout
    const checkoutRes = await ctrl.checkout({
      payload_json: JSON.stringify({ items: [{ variant_id: 1, quantity: 2 }] }),
      actor: { kind: 'customer', subject_id: '10' },
      internal_token: token
    });
    assert.equal(checkoutRes.ok, true);
    const checkoutData = JSON.parse(checkoutRes.data_json);
    assert.equal(checkoutData.order_id, 2001);

    // 3. Shipping provinces
    const provincesRes = await ctrl.shippingProvinces();
    assert.equal(provincesRes.ok, true);
    const provinces = JSON.parse(provincesRes.data_json);
    assert.equal(provinces.length, 2);
    assert.equal(provinces[0].province_name, 'Hồ Chí Minh');
  });

  await t.test('OrderGrpcClient and PromotionGrpcClient identify supported commands', () => {
    const orderClient = new OrderGrpcClient();
    orderClient.service = {}; // mock service initialized
    process.env.V2_ORDER_GRPC_ENABLED = 'true';

    assert.equal(orderClient.canHandle(COMMANDS.orderQuoteGet), true);
    assert.equal(orderClient.canHandle(COMMANDS.orderCheckoutCreate), true);
    assert.equal(orderClient.canHandle(COMMANDS.orderGet), true);
    assert.equal(orderClient.canHandle(COMMANDS.orderList), true);
    assert.equal(orderClient.canHandle(COMMANDS.orderCancel), true);
    assert.equal(orderClient.canHandle(COMMANDS.orderShippingProvincesGet), true);
    assert.equal(orderClient.canHandle(COMMANDS.customerCartGet), false);

    const promotionClient = new PromotionGrpcClient();
    promotionClient.service = {};
    process.env.V2_PROMOTION_GRPC_ENABLED = 'true';

    assert.equal(promotionClient.canHandle(COMMANDS.promotionCouponQuote), true);
    assert.equal(promotionClient.canHandle(COMMANDS.promotionCouponList), true);
    assert.equal(promotionClient.canHandle(COMMANDS.promotionCouponCreate), true);
    assert.equal(promotionClient.canHandle(COMMANDS.promotionHoldCreate), true);
    assert.equal(promotionClient.canHandle(COMMANDS.orderGet), false);
  });
});
