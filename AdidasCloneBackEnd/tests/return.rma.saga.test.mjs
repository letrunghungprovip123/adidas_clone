import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const {
  OrderDomainService,
  computeProRataReturnQuote
} = require('../dist/apps/order-service/src/order/order.domain.service.js');

test('Item #2: Post-Delivery Return / RMA & 4-Service Distributed Settlement Saga Suite', async t => {
  await t.test('[2.1] computeProRataReturnQuote calculates exact pro-rata refund with voucher, loyalty, and shipping rules', () => {
    // Order: 2 items x 2,000,000 = 4,000,000 subtotal
    // Voucher discount: 400,000, Loyalty discount: 200,000 (200 pts used), Shipping: 50,000
    // Payable = 4,000,000 - 400,000 - 200,000 + 50,000 = 3,450,000 (Net goods paid = 3,400,000)
    // Points earned on delivery = 340 pts (AWARDED)

    // Case A: Partial return (1 of 2 items = 50% ratio) due to SIZE_MISMATCH
    const partial = computeProRataReturnQuote({
      orderSubtotalMinor: 4000000,
      orderPayableMinor: 3450000,
      orderShippingFeeMinor: 50000,
      orderLoyaltyPointsEarned: 340,
      orderLoyaltyEarnStatus: 'AWARDED',
      orderLoyaltyPointsUsed: 200,
      orderLoyaltyHoldStatus: 'COMMITTED',
      reasonCode: 'SIZE_MISMATCH',
      refundMethod: 'STRIPE_REFUND',
      lines: [
        { orderItemId: 10, unitPriceMinor: 2000000, orderedQty: 2, returnQty: 1 }
      ]
    });

    assert.equal(partial.return_ratio, 0.5);
    assert.equal(partial.is_full_order_return, false);
    assert.equal(partial.goods_refund_minor, 1700000); // 50% of 3,400,000 net goods paid
    assert.equal(partial.shipping_refund_minor, 0); // no shipping refund on SIZE_MISMATCH
    assert.equal(partial.refund_minor, 1700000);
    assert.equal(partial.target_clawback_points, 170); // 50% of 340 earned pts
    assert.equal(partial.refunded_redeemed_points, 100); // 50% of 200 used pts
    assert.equal(partial.cod_loyalty_credit_points, 0);

    // Case B: Full order return due to DEFECTIVE (merchant fault) with COD -> LOYALTY_CREDIT
    const fullDefectiveCod = computeProRataReturnQuote({
      orderSubtotalMinor: 4000000,
      orderPayableMinor: 3450000,
      orderShippingFeeMinor: 50000,
      orderLoyaltyPointsEarned: 340,
      orderLoyaltyEarnStatus: 'AWARDED',
      orderLoyaltyPointsUsed: 200,
      orderLoyaltyHoldStatus: 'COMMITTED',
      reasonCode: 'DEFECTIVE',
      refundMethod: 'LOYALTY_CREDIT',
      lines: [
        { orderItemId: 10, unitPriceMinor: 2000000, orderedQty: 2, returnQty: 2 }
      ]
    });

    assert.equal(fullDefectiveCod.return_ratio, 1);
    assert.equal(fullDefectiveCod.is_full_order_return, true);
    assert.equal(fullDefectiveCod.shipping_refund_minor, 50000); // full shipping refunded on DEFECTIVE
    assert.equal(fullDefectiveCod.refund_minor, 3450000); // full payable refunded
    assert.equal(fullDefectiveCod.cod_loyalty_credit_points, 3450); // 3,450,000 / 1000 = 3,450 pts
  });

  await t.test('[2.2] createReturnRequest enforces ownership, DELIVERED status, and single active RMA invariant', async () => {
    let orderStatus = 'SHIPPED';
    let hasActiveRma = false;

    const mockDb = {
      query: async (sql) => {
        if (sql.includes('WHERE idempotency_key=$1')) return { rowCount: 0, rows: [] };
        if (sql.includes('SELECT * FROM orders WHERE id=$1')) {
          return {
            rowCount: 1,
            rows: [
              {
                id: '501',
                customer_id: '77',
                status: orderStatus,
                payment_method: 'CARD',
                subtotal_minor: '3000000',
                payable_minor: '3000000',
                shipping_fee_minor: '0',
                delivered_at: new Date(),
                updated_at: new Date()
              }
            ]
          };
        }
        if (sql.includes("status IN ('REQUESTED','APPROVED','RECEIVED','REFUNDED')")) {
          return hasActiveRma
            ? { rowCount: 1, rows: [{ id: 1, rma_code: 'RMA-20261121-0001', status: 'REQUESTED' }] }
            : { rowCount: 0, rows: [] };
        }
        return { rowCount: 0, rows: [] };
      }
    };

    const svc = new OrderDomainService(mockDb, {}, {});

    // 1. Foreign customer blocked (IDOR prevention)
    await assert.rejects(
      () =>
        svc.createReturnRequest(
          { order_id: 501, reason_code: 'SIZE_MISMATCH', reason_detail: 'Không vừa chân' },
          { kind: 'customer', subject_id: '999' }
        ),
      err => err.code === 'FORBIDDEN'
    );

    // 2. Non-DELIVERED order blocked
    await assert.rejects(
      () =>
        svc.createReturnRequest(
          { order_id: 501, reason_code: 'SIZE_MISMATCH', reason_detail: 'Không vừa chân' },
          { kind: 'customer', subject_id: '77' }
        ),
      err => err.code === 'CONFLICT'
    );

    // 3. Duplicate active RMA blocked
    orderStatus = 'DELIVERED';
    hasActiveRma = true;
    await assert.rejects(
      () =>
        svc.createReturnRequest(
          { order_id: 501, reason_code: 'SIZE_MISMATCH', reason_detail: 'Không vừa chân' },
          { kind: 'customer', subject_id: '77' }
        ),
      err => err.code === 'CONFLICT'
    );
  });

  await t.test('[2.3] 4-Service RMA Settlement Saga: Step-wise Idempotent Checkpointing & Safe Loyalty Clamping', async () => {
    const rmaRecord = {
      id: 88,
      rma_code: 'RMA-20261121-0088',
      order_id: 501,
      customer_id: 77,
      status: 'RECEIVED',
      reason_code: 'DEFECTIVE',
      reason_detail: 'Lỗi bung keo mũi giày',
      evidence_urls: ['https://example.com/shoe.jpg'],
      return_ratio: 1,
      returned_subtotal_minor: 3500000,
      refund_minor: 3500000,
      refund_method: 'STRIPE_REFUND',
      payment_refund_id: null,
      inventory_restocked: false,
      loyalty_reversed: false,
      loyalty_points_clawed_back: 150, // Earned 150 pts on delivery
      loyalty_points_refunded: 0,
      loyalty_credit_points_granted: 0,
      created_at: new Date(),
      updated_at: new Date()
    };

    const rmaItems = [
      {
        id: 1,
        return_id: 88,
        order_item_id: 10,
        product_id: 1,
        variant_id: 301,
        sku: 'NK-ALPHA-42',
        product_name: 'Nike Alphafly 3',
        size: '42',
        color: 'Volt',
        ordered_qty: 1,
        return_qty: 1,
        unit_price_minor: 3500000,
        line_refund_minor: 3500000
      }
    ];

    const orderRecord = {
      id: '501',
      checkout_ref: 'chk-501',
      customer_id: '77',
      contact_email: 'runner@nike.vn',
      currency: 'VND',
      subtotal_minor: '3500000',
      discount_minor: '0',
      loyalty_points_used: 0,
      loyalty_discount_minor: '0',
      shipping_fee_minor: '0',
      carrier_fee_minor: '0',
      free_shipping_applied: true,
      payable_minor: '3500000',
      payment_method: 'CARD',
      payment_intent_id: 'pi_stripe_501',
      status: 'DELIVERED',
      saga_status: 'COMPLETED',
      return_status: 'RECEIVED',
      shipping_address_snapshot: { receiver_name: 'Runner', phone: '0909123456' },
      loyalty_points_earned: 150,
      loyalty_earn_status: 'AWARDED',
      version: '3',
      created_at: new Date(),
      updated_at: new Date()
    };

    let paymentRefundCalls = 0;
    let inventoryAdjustCalls = 0;
    let loyaltyAdjustCalls = 0;
    let lastLoyaltyDelta = null;
    let failLoyaltyOnFirstAttempt = true;

    const mockPeers = {
      paymentRefundCreate: async () => {
        paymentRefundCalls += 1;
        return {
          id: 'ref-uuid-1',
          provider_refund_id: 're_stripe_live_88',
          amount_minor: 3500000,
          status: 'REFUNDED'
        };
      },
      inventoryStockAdjust: async () => {
        inventoryAdjustCalls += 1;
        return { variant_id: 301, on_hand_qty: 15, available_qty: 15 };
      },
      loyaltyBalanceGet: async () => {
        // Customer already spent 110 of their 150 points, so only 40 available_points remain!
        return {
          customer_id: 77,
          posted_points: 40,
          reserved_points: 0,
          available_points: 40
        };
      },
      loyaltyAdjust: async (input) => {
        loyaltyAdjustCalls += 1;
        if (failLoyaltyOnFirstAttempt) {
          failLoyaltyOnFirstAttempt = false;
          throw new Error('Simulated transient RabbitMQ timeout on Loyalty step');
        }
        lastLoyaltyDelta = input.delta_points;
        return { customer_id: 77, posted_points: 0 };
      }
    };

    const queryHandler = async (sql, params = []) => {
      if (sql.includes('SELECT * FROM order_returns WHERE id=$1')) {
        return { rowCount: 1, rows: [rmaRecord] };
      }
      if (sql.includes('SELECT * FROM order_return_items WHERE return_id=$1')) {
        return { rowCount: 1, rows: rmaItems };
      }
      if (sql.includes('SELECT * FROM orders WHERE id=$1')) {
        return { rowCount: 1, rows: [orderRecord] };
      }
      if (sql.includes('SELECT * FROM order_items WHERE order_id=$1')) {
        return { rowCount: 1, rows: rmaItems };
      }
      if (sql.includes('SELECT * FROM order_status_history WHERE order_id=$1')) {
        return { rowCount: 0, rows: [] };
      }
      if (sql.includes('SET payment_refund_id=$2')) {
        rmaRecord.payment_refund_id = params[1];
        return { rowCount: 1, rows: [] };
      }
      if (sql.includes('SET inventory_restocked=TRUE')) {
        rmaRecord.inventory_restocked = true;
        return { rowCount: 1, rows: [] };
      }
      if (sql.includes('SET loyalty_reversed=TRUE')) {
        rmaRecord.loyalty_reversed = true;
        rmaRecord.loyalty_points_clawed_back = params[1];
        return { rowCount: 1, rows: [] };
      }
      if (sql.includes("SET status='REFUNDED'")) {
        rmaRecord.status = 'REFUNDED';
        rmaRecord.refunded_at = new Date();
        return { rowCount: 1, rows: [] };
      }
      if (sql.includes("SET return_status='REFUNDED'")) {
        orderRecord.return_status = 'REFUNDED';
        return { rowCount: 1, rows: [] };
      }
      return { rowCount: 1, rows: [] };
    };

    const mockDb = {
      query: queryHandler,
      transaction: async fn => fn({ query: queryHandler })
    };

    const svc = new OrderDomainService(mockDb, mockPeers, {});

    // ATTEMPT 1: Payment & Inventory succeed and checkpoint, Loyalty fails transiently
    await assert.rejects(
      () => svc.adminSettleReturn({ return_id: 88 }, { kind: 'admin', subject_id: '1' }),
      /Simulated transient RabbitMQ timeout/
    );

    assert.equal(paymentRefundCalls, 1, 'Payment refund executed once on attempt 1');
    assert.equal(inventoryAdjustCalls, 1, 'Inventory restock executed once on attempt 1');
    assert.equal(rmaRecord.payment_refund_id, 're_stripe_live_88', 'Payment checkpoint persisted');
    assert.equal(rmaRecord.inventory_restocked, true, 'Inventory checkpoint persisted');
    assert.equal(rmaRecord.loyalty_reversed, false, 'Loyalty checkpoint still pending');

    // ATTEMPT 2 (Retry): Skips Payment & Inventory checkpoints, clamps Loyalty clawback from 150 -> 40, and completes!
    const settled = await svc.adminSettleReturn(
      { return_id: 88, admin_note: 'Hoàn tất bồi hoàn' },
      { kind: 'admin', subject_id: '1' }
    );

    assert.equal(paymentRefundCalls, 1, 'Payment refund MUST NOT be called again on retry');
    assert.equal(inventoryAdjustCalls, 1, 'Inventory restock MUST NOT be called again on retry');
    assert.equal(lastLoyaltyDelta, -40, 'Clawback safely clamped to available_points (40 instead of 150)');
    assert.equal(settled.status, 'REFUNDED');
    assert.equal(settled.payment_refund_id, 're_stripe_live_88');
    assert.equal(settled.inventory_restocked, true);
    assert.equal(settled.loyalty_reversed, true);
    assert.equal(settled.loyalty_points_clawed_back, 40);
  });

  await t.test('[2.4] Guest Self-Service Return: Proof-of-Purchase verification, COD BANK_TRANSFER enforcement, and Guest Saga settlement', async () => {
    const guestOrder = {
      id: '602',
      checkout_ref: 'chk-guest-602',
      customer_id: null,
      contact_email: 'guest.buyer@nike.vn',
      currency: 'VND',
      subtotal_minor: '2500000',
      discount_minor: '0',
      loyalty_points_used: 0,
      loyalty_discount_minor: '0',
      shipping_fee_minor: '30000',
      carrier_fee_minor: '30000',
      free_shipping_applied: false,
      payable_minor: '2530000',
      payment_method: 'COD',
      payment_intent_id: null,
      status: 'DELIVERED',
      saga_status: 'COMPLETED',
      return_status: 'NONE',
      shipping_address_snapshot: {
        receiver_name: 'Guest Buyer',
        phone: '0912345678'
      },
      loyalty_points_earned: 0,
      loyalty_earn_status: 'NONE',
      delivered_at: new Date(),
      updated_at: new Date(),
      created_at: new Date(),
      version: '2'
    };

    const guestOrderItems = [
      {
        id: '201',
        order_id: '602',
        product_id: '55',
        variant_id: '5501',
        sku: 'NK-PEGASUS-41',
        product_name: 'Nike Pegasus 41',
        size: '42',
        color: 'Black',
        quantity: 1,
        unit_price_minor: '2500000',
        line_total_minor: '2500000',
        weight_grams: 700
      }
    ];

    let savedRma = null;
    let savedRmaItems = [];
    let loyaltyAdjustCalled = false;
    let inventoryRestockCalled = false;

    const queryFn = async (sql, params = []) => {
      if (sql.includes('WHERE idempotency_key=$1')) return { rowCount: 0, rows: [] };
      if (sql.includes('SELECT * FROM orders WHERE id=$1')) {
        return { rowCount: 1, rows: [guestOrder] };
      }
      if (sql.includes("status IN ('REQUESTED','APPROVED','RECEIVED','REFUNDED')")) {
        return { rowCount: 0, rows: [] };
      }
      if (sql.includes('SELECT * FROM order_items WHERE order_id=$1')) {
        return { rowCount: 1, rows: guestOrderItems };
      }
      if (sql.includes('SELECT (COALESCE(MAX(id), 0) + 1)')) {
        return { rowCount: 1, rows: [{ next_id: '105' }] };
      }
      if (sql.includes('INSERT INTO order_returns(')) {
        savedRma = {
          id: params[0],
          rma_code: params[1],
          order_id: params[2],
          customer_id: params[3],
          status: 'REQUESTED',
          reason_code: params[4],
          reason_detail: params[5],
          evidence_urls: JSON.parse(params[6]),
          return_ratio: params[7],
          returned_subtotal_minor: params[8],
          refund_minor: params[9],
          refund_method: params[10],
          bank_info: params[11] ? JSON.parse(params[11]) : null,
          payment_refund_id: null,
          inventory_restocked: false,
          loyalty_reversed: false,
          loyalty_points_clawed_back: 0,
          loyalty_points_refunded: 0,
          loyalty_credit_points_granted: 0,
          created_at: new Date(),
          updated_at: new Date()
        };
        return { rowCount: 1, rows: [{ id: String(params[0]) }] };
      }
      if (sql.includes('INSERT INTO order_return_items(')) {
        savedRmaItems.push({
          id: 1,
          return_id: params[0],
          order_item_id: params[1],
          product_id: params[2],
          variant_id: params[3],
          sku: params[4],
          product_name: params[5],
          size: params[6],
          color: params[7],
          ordered_qty: params[8],
          return_qty: params[9],
          unit_price_minor: params[10],
          line_refund_minor: params[11]
        });
        return { rowCount: 1, rows: [] };
      }
      if (sql.includes('SELECT * FROM order_returns WHERE id=$1')) {
        return { rowCount: savedRma ? 1 : 0, rows: savedRma ? [savedRma] : [] };
      }
      if (sql.includes('SELECT * FROM order_return_items WHERE return_id=$1')) {
        return { rowCount: savedRmaItems.length, rows: savedRmaItems };
      }
      if (sql.includes('SET payment_refund_id=$2')) {
        savedRma.payment_refund_id = params[1];
        return { rowCount: 1, rows: [] };
      }
      if (sql.includes('SET inventory_restocked=TRUE')) {
        savedRma.inventory_restocked = true;
        return { rowCount: 1, rows: [] };
      }
      if (sql.includes('SET loyalty_reversed=TRUE')) {
        savedRma.loyalty_reversed = true;
        return { rowCount: 1, rows: [] };
      }
      if (sql.includes("SET status='REFUNDED'")) {
        savedRma.status = 'REFUNDED';
        savedRma.refunded_at = new Date();
        return { rowCount: 1, rows: [] };
      }
      return { rowCount: 1, rows: [] };
    };

    const mockDb = {
      query: queryFn,
      transaction: async fn => fn({ query: queryFn })
    };

    const mockPeers = {
      inventoryStockAdjust: async () => {
        inventoryRestockCalled = true;
        return { ok: true };
      },
      loyaltyAdjust: async () => {
        loyaltyAdjustCalled = true;
        return { ok: true };
      }
    };

    const svc = new OrderDomainService(mockDb, mockPeers, {});

    // 1. Wrong email/phone OR missing checkout_ref is blocked with FORBIDDEN
    await assert.rejects(
      () =>
        svc.guestCreateReturnRequest({
          order_id: 602,
          checkout_ref: 'chk-guest-602',
          email_or_phone: 'attacker@evil.com',
          reason_code: 'SIZE_MISMATCH',
          reason_detail: 'Giày hơi chật mũi'
        }),
      err => err.code === 'FORBIDDEN'
    );
    await assert.rejects(
      () =>
        svc.guestCreateReturnRequest({
          order_id: 602,
          email_or_phone: '0912345678',
          reason_code: 'SIZE_MISMATCH',
          reason_detail: 'Giày hơi chật mũi'
        }),
      err => err.code === 'FORBIDDEN'
    );

    // 2. Guest COD requesting LOYALTY_CREDIT is rejected with VALIDATION_FAILED
    await assert.rejects(
      () =>
        svc.guestCreateReturnRequest({
          order_id: 602,
          checkout_ref: 'chk-guest-602',
          email_or_phone: '0912345678',
          reason_code: 'SIZE_MISMATCH',
          reason_detail: 'Giày hơi chật mũi',
          refund_method: 'LOYALTY_CREDIT'
        }),
      err => err.code === 'VALIDATION_FAILED'
    );

    // 3. Guest COD with valid checkout_ref, phone & BANK_TRANSFER succeeds
    const createdGuestRma = await svc.guestCreateReturnRequest({
      order_id: 602,
      checkout_ref: 'chk-guest-602',
      email_or_phone: '+84 912 345 678', // normalized to 0912345678
      reason_code: 'SIZE_MISMATCH',
      reason_detail: 'Giày hơi chật mũi, còn nguyên hộp',
      refund_method: 'BANK_TRANSFER',
      bank_info: {
        bank_name: 'Vietcombank',
        account_number: '007100999888',
        account_holder: 'GUEST BUYER'
      }
    });

    assert.equal(createdGuestRma.customer_id, null);
    assert.equal(createdGuestRma.is_guest_order, true);
    assert.equal(createdGuestRma.refund_method, 'BANK_TRANSFER');
    assert.equal(createdGuestRma.refund_minor, 2500000); // goods paid without 30k shipping on SIZE_MISMATCH
    assert.equal(createdGuestRma.bank_info.bank_name, 'Vietcombank');

    // 4. Settling Guest RMA auto-passes Loyalty step without calling customer-service
    savedRma.status = 'RECEIVED';
    const settledGuestRma = await svc.adminSettleReturn(
      { return_id: savedRma.id },
      { kind: 'admin', subject_id: '1' }
    );

    assert.equal(settledGuestRma.status, 'REFUNDED');
    assert.equal(settledGuestRma.inventory_restocked, true);
    assert.equal(settledGuestRma.loyalty_reversed, true);
    assert.equal(inventoryRestockCalled, true);
    assert.equal(loyaltyAdjustCalled, false, 'Guest RMA must never call customer-service loyaltyAdjust');
  });
});
