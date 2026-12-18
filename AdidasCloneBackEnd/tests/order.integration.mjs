import test, { describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { OrderDatabase } from '../dist/apps/order-service/src/order/database.js';
import { OrderDomainService } from '../dist/apps/order-service/src/order/order.domain.service.js';
import { OrderError } from '../dist/apps/order-service/src/order/order.core.js';
import { ShippingService } from '../dist/apps/order-service/src/shipping/shipping.service.js';
import { MockShippingProvider } from '../dist/apps/order-service/src/shipping/mock.provider.js';
import { parseShippingConfig } from '../dist/apps/order-service/src/shipping/shipping.core.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
process.env.V2_ORDER_DB_NAME = 'order_db';
process.env.V2_ORDER_DB_HOST = process.env.V2_ORDER_DB_HOST || '127.0.0.1';
process.env.V2_ORDER_DB_PORT = process.env.V2_ORDER_DB_PORT || '5432';
process.env.V2_ORDER_DB_USER = process.env.V2_ORDER_DB_USER || 'v2_local';
process.env.V2_ORDER_DB_PASSWORD =
  process.env.V2_ORDER_DB_PASSWORD || process.env.V2_POSTGRES_PASSWORD || 'ci-inventory-only-password';
process.env.V2_GHN_WEBHOOK_SECRET = 'ghn_order_integration_secret_0123456789';

function createFakePeers() {
  const state = {
    inventoryReserved: new Map(),
    inventoryCommitted: new Set(),
    inventoryReleased: new Set(),
    promoHolds: new Map(),
     promoCommitted: new Set(),
    promoReleased: new Set(),
    loyaltyHolds: new Map(),
    loyaltyCommitted: new Set(),
    loyaltyReleased: new Set(),
    loyaltyAdjustments: [],
    payments: new Map(),
    refunds: [],
    failOnStep: null,
    failCommitOnce: false
  };

  return {
    state,
    async catalogQuote(items) {
      return {
        items: items.map(i => ({
          product_id: 50,
          variant_id: i.variant_id,
          sku: `SKU-${i.variant_id}`,
          name: `Adidas Ultraboost Variant ${i.variant_id}`,
          size: '42',
          color: 'Core Black',
          quantity: i.quantity,
          unit_price_vnd: i.variant_id === 450 ? '3250006.49' : '600000.00'
        }))
      };
    },
    async customerShippingAddress(customerId, addressId) {
      return {
        address_id: addressId,
        receiver_name: `Customer #${customerId}`,
        phone: '0987654321',
        address_line: '78 Hai Bà Trưng',
        city: 'TP.HCM',
        district: 'Quận 1',
        to_district_id: 1442,
        to_ward_code: '20101'
      };
    },
    async promotionQuote({ code, subtotal_minor }) {
      if (code === 'SAVE50K' && subtotal_minor >= 500000) {
        return { coupon_id: 2, code: 'SAVE50K', discount_minor: 50000 };
      }
      throw new OrderError('CONFLICT', 'Coupon not eligible');
    },
    async promotionHoldCreate(input) {
      if (state.failOnStep === 'promotion') {
        throw new OrderError('CONFLICT', 'Coupon usage limit reached');
      }
      const id = '00000000-0000-4000-8000-' + String(state.promoHolds.size + 1).padStart(12, '0');
      state.promoHolds.set(id, input);
      return { id, coupon_id: 2, code: input.code, discount_minor: 50000, status: 'ACTIVE' };
    },
    async promotionHoldCommit(holdId) {
      if (state.failCommitOnce) {
        state.failCommitOnce = false;
        throw new OrderError('DEPENDENCY_UNAVAILABLE', 'Transient promotion commit timeout', true);
      }
      state.promoCommitted.add(holdId);
      return { id: holdId, status: 'COMMITTED' };
    },
    async promotionHoldRelease(holdId) {
      state.promoReleased.add(holdId);
      return { id: holdId, status: 'RELEASED' };
    },
    async loyaltyHoldCreate(input) {
      if (state.failOnStep === 'loyalty') {
        throw new OrderError('CONFLICT', 'Insufficient loyalty points');
      }
      const id = '11111111-1111-4000-8000-' + String(state.loyaltyHolds.size + 1).padStart(12, '0');
      state.loyaltyHolds.set(id, input);
      return { id, points: input.points, status: 'ACTIVE' };
    },
    async loyaltyHoldCommit(holdId) {
      state.loyaltyCommitted.add(holdId);
      return { id: holdId, status: 'COMMITTED' };
    },
    async loyaltyHoldRelease(holdId) {
      state.loyaltyReleased.add(holdId);
      return { id: holdId, status: 'RELEASED' };
    },
    async loyaltyAdjust(input) {
      state.loyaltyAdjustments.push(input);
      return { customer_id: input.customer_id, posted_points: 100000 };
    },
    async inventoryReserve(input) {
      if (state.failOnStep === 'inventory') {
        throw new OrderError('CONFLICT', 'Insufficient stock');
      }
      const id = '22222222-2222-4000-8000-' + String(state.inventoryReserved.size + 1).padStart(12, '0');
      state.inventoryReserved.set(id, input);
      return { id, status: 'ACTIVE' };
    },
    async inventoryCommit(reservationId) {
      state.inventoryCommitted.add(reservationId);
      return { id: reservationId, status: 'COMMITTED' };
    },
    async inventoryRelease(reservationId) {
      state.inventoryReleased.add(reservationId);
      return { id: reservationId, status: 'RELEASED' };
    },
    async paymentIntentCreate(input) {
      if (state.failOnStep === 'payment') {
        throw new OrderError('DEPENDENCY_UNAVAILABLE', 'Stripe gateway unreachable');
      }
      const id = '33333333-3333-4000-8000-' + String(state.payments.size + 1).padStart(12, '0');
      const status = input.payment_method === 'COD' || input.amount_minor === 0 ? 'SUCCEEDED' : 'REQUIRES_ACTION';
      const pi = {
        id,
        provider_intent_id: `pi_fake_${input.order_id}`,
        client_secret: status === 'SUCCEEDED' ? null : `pi_fake_${input.order_id}_secret`,
        status
      };
      state.payments.set(input.order_id, pi);
      return pi;
    },
    async paymentIntentCancel(orderId) {
      const pi = state.payments.get(orderId);
      if (pi) pi.status = 'CANCELED';
      return { status: 'CANCELED' };
    },
    async paymentRefundCreate(input) {
      state.refunds.push(input);
      return {
        id: '44444444-4444-4000-8000-000000000001',
        provider_refund_id: `re_fake_${input.order_id}`,
        amount_minor: input.amount_minor ?? 0,
        status: 'SUCCEEDED'
      };
    }
  };
}

describe('Order P9: legacy seed reconciliation, checkout Saga, compensation,FINALIZING resume, GHN shipping, cancel+refund, and Loyalty Earn on real PostgreSQL', () => {
  let db;
  let peers;
  let shipping;
  let svc;

  before(async () => {
    db = new OrderDatabase();
    const sql = readFileSync(resolve(root, 'apps/order-service/migrations/001_order.sql'), 'utf8');
    await db.query(sql);
    await db.query(
      'TRUNCATE order_status_history, order_items, order_operations, order_inbox, order_outbox, orders RESTART IDENTITY CASCADE'
    );
    peers = createFakePeers();
    const shipCfg = parseShippingConfig({
      NODE_ENV: 'development',
      V2_SHIPPING_PROVIDER: 'mock',
      V2_GHN_WEBHOOK_SECRET: process.env.V2_GHN_WEBHOOK_SECRET,
      V2_SHIPPING_FREE_THRESHOLD_VND: '1000000',
      V2_SHIPPING_FALLBACK_FEE_VND: '30000'
    });
    shipping = new ShippingService(new MockShippingProvider(), shipCfg);
    svc = new OrderDomainService(db, peers, shipping);
  });

  after(async () => {
    if (db) await db.onModuleDestroy();
  });

  test('V1 legacy orders and order_items are imported idempotently in integer minor units', async () => {
    const parsed = spawnSync(process.execPath, [resolve(root, 'scripts/db/seed-order.mjs')], {
      cwd: root,
      encoding: 'utf8'
    });
    assert.equal(parsed.status, 0, parsed.stderr);
    await db.query(parsed.stdout);
    // Run a second time to verify idempotency
    await db.query(parsed.stdout);

    const check = await db.query(
      'SELECT count(*)::integer AS orders, (SELECT count(*)::integer FROM order_items) AS items FROM orders WHERE is_legacy_seed = true'
    );
    assert.equal(check.rows[0].orders, 9);
    assert.equal(check.rows[0].items, 13);

    const fractionalOrder = await svc.getOrder({ order_id: 21 }, { kind: 'admin' });
    assert.equal(fractionalOrder.items[0].unit_price_minor, 3250006);
  });

  test('Authoritative quote and Member checkout persist Order BEFORE Payment, then finalize on payment.succeeded.v1 with GHN tracking', async () => {
    const quote = await svc.quote({
      customer_id: 14,
      items: [{ variant_id: 450, quantity: 1 }],
      coupon_code: 'SAVE50K',
      points_to_use: 10000,
      shipping_address_id: 26,
      shipping_address: {
        receiver_name: 'Hưng Lê',
        phone: '0945653477',
        address_line: '161 Hùng Vương',
        city: 'TP.HCM',
        district: 'Quận 10',
        to_district_id: 1442,
        to_ward_code: '20101'
      }
    });
    assert.equal(quote.subtotal_minor, 3250006);
    assert.equal(quote.discount_minor, 50000);
    assert.equal(quote.loyalty_discount_minor, 10000);
    assert.equal(quote.shipping_fee_minor, 0); // Free-ship >= 1,000,000 VND
    assert.equal(quote.free_shipping_applied, true);
    assert.equal(quote.payable_minor, 3190006);

    const created = await svc.createCheckout({
      idempotency_key: 'idem-checkout-member-1',
      checkout_ref: 'chk-member-1',
      customer_id: 14,
      contact_email: 'hle01678z@gmail.com',
      items: [{ variant_id: 450, quantity: 1 }],
      coupon_code: 'SAVE50K',
      points_to_use: 10000,
      payment_method: 'CARD',
      shipping_address_id: 26,
      shipping_address: {
        receiver_name: 'Hưng Lê',
        phone: '0945653477',
        address_line: '161 Hùng Vương',
        city: 'TP.HCM',
        district: 'Quận 10',
        to_district_id: 1442,
        to_ward_code: '20101'
      }
    });

    assert.equal(created.status, 'PENDING_PAYMENT');
    assert.equal(created.saga_status, 'AWAITING_PAYMENT');
    assert.equal(created.payable_minor, 3190006);
    assert.ok(created.inventory_reservation_id);
    assert.ok(created.promotion_hold_id);
    assert.ok(created.loyalty_hold_id);
    assert.ok(created.payment_client_secret);

    // Simulate transient failure during FINALIZING commit, then resume cleanly
    peers.state.failCommitOnce = true;
    await assert.rejects(
      () =>
        svc.handlePaymentEvent('payment.succeeded.v1', 'msg_pay_succ_1', {
          order_id: created.id,
          checkout_ref: created.checkout_ref
        }),
      /Transient promotion commit timeout/
    );

    const midOrder = await svc.getOrder({ order_id: created.id }, { kind: 'admin' });
    assert.equal(midOrder.status, 'FINALIZING');
    assert.equal(midOrder.inventory_hold_status, 'COMMITTED');
    assert.equal(midOrder.promotion_hold_status, 'ACTIVE');

    // Retry with same idempotency_key resumes from FINALIZING and completes -> CONFIRMED + GHN tracking
    const resumed = await svc.createCheckout({
      idempotency_key: 'idem-checkout-member-1',
      checkout_ref: 'chk-member-1',
      customer_id: 14,
      contact_email: 'hle01678z@gmail.com',
      items: [{ variant_id: 450, quantity: 1 }],
      coupon_code: 'SAVE50K',
      points_to_use: 10000,
      payment_method: 'CARD',
      shipping_address_id: 26,
      shipping_address: {
        receiver_name: 'Hưng Lê',
        phone: '0945653477',
        address_line: '161 Hùng Vương',
        city: 'TP.HCM',
        district: 'Quận 10',
        to_district_id: 1442,
        to_ward_code: '20101'
      }
    });

    assert.equal(resumed.status, 'CONFIRMED');
    assert.equal(resumed.saga_status, 'COMPLETED');
    assert.equal(resumed.inventory_hold_status, 'COMMITTED');
    assert.equal(resumed.promotion_hold_status, 'COMMITTED');
    assert.equal(resumed.loyalty_hold_status, 'COMMITTED');
    assert.ok(resumed.tracking_number, 'GHN tracking number created');
  });

  test('GHN webhook advances CONFIRMED -> PACKED -> SHIPPED -> DELIVERED and awards Loyalty Earn points once', async () => {
    const list = await svc.listOrders({ customer_id: 14 }, { kind: 'customer', subject_id: '14' });
    const confirmedOrder = list.data.find(o => o.checkout_ref === 'chk-member-1');
    assert.ok(confirmedOrder);

    await svc.acceptShippingWebhook({
      secret: process.env.V2_GHN_WEBHOOK_SECRET,
      body: {
        OrderCode: confirmedOrder.tracking_number,
        ClientOrderCode: confirmedOrder.checkout_ref,
        Status: 'picked',
        Time: '2026-10-27T10:00:00Z'
      }
    });
    const packed = await svc.getOrder({ order_id: confirmedOrder.id }, { kind: 'admin' });
    assert.equal(packed.status, 'PACKED');

    await svc.acceptShippingWebhook({
      secret: process.env.V2_GHN_WEBHOOK_SECRET,
      body: {
        OrderCode: confirmedOrder.tracking_number,
        ClientOrderCode: confirmedOrder.checkout_ref,
        Status: 'transporting',
        Time: '2026-10-27T11:00:00Z'
      }
    });
    const shipped = await svc.getOrder({ order_id: confirmedOrder.id }, { kind: 'admin' });
    assert.equal(shipped.status, 'SHIPPED');

    // Cannot cancel once SHIPPED
    await assert.rejects(
      () =>
        svc.cancelOrder(
          { order_id: confirmedOrder.id, idempotency_key: 'cancel-too-late', reason: 'Changed mind' },
          { kind: 'customer', subject_id: '14' }
        ),
      /cannot be cancelled/
    );

    await svc.acceptShippingWebhook({
      secret: process.env.V2_GHN_WEBHOOK_SECRET,
      body: {
        OrderCode: confirmedOrder.tracking_number,
        ClientOrderCode: confirmedOrder.checkout_ref,
        Status: 'delivered',
        Time: '2026-10-27T14:00:00Z'
      }
    });
    const delivered = await svc.getOrder({ order_id: confirmedOrder.id }, { kind: 'admin' });
    assert.equal(delivered.status, 'DELIVERED');
    assert.equal(delivered.loyalty_earn_status, 'AWARDED');
    // (3,250,006 - 50,000 - 10,000) * 1% = 31,900 points
    assert.equal(delivered.loyalty_points_earned, 31900);
  });

  test('Saga compensation: failure during loyalty hold releases inventory and promotion holds automatically', async () => {
    peers.state.failOnStep = 'loyalty';
    const prevInvReleased = peers.state.inventoryReleased.size;
    const prevPromoReleased = peers.state.promoReleased.size;

    await assert.rejects(
      () =>
        svc.createCheckout({
          idempotency_key: 'idem-comp-1',
          checkout_ref: 'chk-comp-1',
          customer_id: 14,
          contact_email: 'hle01678z@gmail.com',
          items: [{ variant_id: 1, quantity: 1 }],
          coupon_code: 'SAVE50K',
          points_to_use: 50000,
          payment_method: 'CARD',
          shipping_address: {
            receiver_name: 'Hưng Lê',
            phone: '0945653477',
            address_line: '161 Hùng Vương',
            city: 'TP.HCM',
            district: 'Quận 10',
            to_district_id: 1442,
            to_ward_code: '20101'
          }
        }),
      /Insufficient loyalty points/
    );
    peers.state.failOnStep = null;

    assert.equal(peers.state.inventoryReleased.size, prevInvReleased + 1);
    assert.equal(peers.state.promoReleased.size, prevPromoReleased + 1);
  });

  test('Guest COD checkout stores full shipping address snapshot and cancelling before SHIPPED triggers Refund', async () => {
    const guestOrder = await svc.createCheckout({
      idempotency_key: 'idem-guest-cod-1',
      checkout_ref: 'chk-guest-cod-1',
      customer_id: null,
      guest_email: 'guest.buyer@example.com',
      items: [{ variant_id: 1, quantity: 1 }],
      payment_method: 'COD',
      shipping_address: {
        receiver_name: 'Khách Vãng Lai',
        phone: '0912345678',
        address_line: '123 Lê Lợi',
        city: 'TP.HCM',
        district: 'Quận 1',
        to_district_id: 1442,
        to_ward_code: '20101'
      }
    });

    assert.equal(guestOrder.customer_id, null);
    assert.equal(guestOrder.contact_email, 'guest.buyer@example.com');
    assert.equal(guestOrder.status, 'CONFIRMED');
    // Subtotal 600,000 < 1,000,000 threshold -> shipping fee charged (23,000 VND in MockShippingProvider for 800g HCMC: 15,000 + 2 * 4,000)
    assert.equal(guestOrder.subtotal_minor, 600000);
    assert.equal(guestOrder.shipping_fee_minor, 23000);
    assert.equal(guestOrder.payable_minor, 623000);
    assert.equal(guestOrder.shipping_address.receiver_name, 'Khách Vãng Lai');

    // Cancel confirmed order before shipping -> triggers Refund + cancels GHN shipment
    const cancelled = await svc.cancelOrder(
      {
        order_id: guestOrder.id,
        idempotency_key: 'idem-cancel-guest-1',
        reason: 'Customer requested cancellation before packing'
      },
      { kind: 'admin' }
    );
    assert.equal(cancelled.status, 'CANCELLED');
    assert.equal(cancelled.saga_status, 'REFUNDED');
    assert.equal(cancelled.payment_status, 'REFUNDED');
    assert.equal(peers.state.refunds.length, 1);
    assert.equal(peers.state.refunds[0].amount_minor, 623000);
  });
});
