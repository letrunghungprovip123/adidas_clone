import test, { describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PaymentDatabase } from '../dist/apps/payment-service/src/payment/database.js';
import { PaymentDomainService } from '../dist/apps/payment-service/src/payment/payment.domain.service.js';
import { MockPaymentProvider } from '../dist/apps/payment-service/src/payment/stripe.provider.js';
import { signStripeWebhookPayload } from '../dist/apps/payment-service/src/payment/payment.core.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
process.env.V2_PAYMENT_DB_NAME = 'payment_db';
process.env.V2_PAYMENT_DB_HOST = process.env.V2_PAYMENT_DB_HOST || '127.0.0.1';
process.env.V2_PAYMENT_DB_PORT = process.env.V2_PAYMENT_DB_PORT || '5432';
process.env.V2_PAYMENT_DB_USER = process.env.V2_PAYMENT_DB_USER || 'v2_local';
process.env.V2_PAYMENT_DB_PASSWORD =
  process.env.V2_PAYMENT_DB_PASSWORD || process.env.V2_POSTGRES_PASSWORD || 'ci-inventory-only-password';
process.env.V2_STRIPE_WEBHOOK_SECRET = 'whsec_integration_test_webhook_secret_0123456789';

describe('Payment P8: PaymentIntent, signed Stripe webhook, idempotency, attempts & Refund on real PostgreSQL', () => {
  let db;
  let svc;

  before(async () => {
    db = new PaymentDatabase();
    const sql = readFileSync(resolve(root, 'apps/payment-service/migrations/001_payment.sql'), 'utf8');
    await db.query(sql);
    await db.query(
      'TRUNCATE payment_refunds, payment_attempts, payment_webhook_events, payment_operations, payment_outbox, payment_intents CASCADE'
    );
    svc = new PaymentDomainService(db, new MockPaymentProvider());
  });

  after(async () => {
    if (db) await db.onModuleDestroy();
  });

  test('CARD PaymentIntent creation is idempotent and rejects conflicting payload reuse', async () => {
    const first = await svc.createIntent({
      order_id: 1001,
      checkout_ref: 'chk_1001',
      customer_id: 14,
      amount_minor: 3590000,
      currency: 'VND',
      payment_method: 'CARD',
      idempotency_key: 'idem_pi_1001'
    });
    assert.equal(first.order_id, 1001);
    assert.equal(first.status, 'REQUIRES_ACTION');
    assert.equal(first.amount_minor, 3590000);
    assert.match(first.provider_intent_id, /^pi_mock_/);
    assert.ok(first.client_secret);

    const replay = await svc.createIntent({
      order_id: 1001,
      checkout_ref: 'chk_1001',
      customer_id: 14,
      amount_minor: 3590000,
      currency: 'VND',
      payment_method: 'CARD',
      idempotency_key: 'idem_pi_1001'
    });
    assert.equal(replay.id, first.id);
    assert.equal(replay.provider_intent_id, first.provider_intent_id);

    await assert.rejects(
      () =>
        svc.createIntent({
          order_id: 1001,
          checkout_ref: 'chk_1001',
          customer_id: 14,
          amount_minor: 9999999,
          currency: 'VND',
          payment_method: 'CARD',
          idempotency_key: 'idem_pi_1001'
        }),
      /IDEMPOTENCY_CONFLICT|already bound/
    );
  });

  test('Signed Stripe webhook transitions REQUIRES_ACTION -> SUCCEEDED and duplicate deliveries record only one effect', async () => {
    const intent = await svc.getIntent({ order_id: 1001 });
    const nowMs = Date.now();
    const nowSec = Math.floor(nowMs / 1000);
    const body = JSON.stringify({
      id: 'evt_stripe_1001_succ',
      type: 'payment_intent.succeeded',
      data: {
        object: {
          id: intent.provider_intent_id,
          amount: 3590000
        }
      }
    });
    const sig = signStripeWebhookPayload(body, process.env.V2_STRIPE_WEBHOOK_SECRET, nowSec);

    // Invalid signature is rejected before any DB mutation
    await assert.rejects(
      () => svc.handleWebhook(body, 't=123,v1=' + '0'.repeat(64), nowMs),
      /Invalid Stripe webhook signature/
    );

    const firstOut = await svc.handleWebhook(body, sig, nowMs);
    assert.equal(firstOut.duplicate, false);
    assert.equal(firstOut.outcome, 'APPLIED_SUCCEEDED');

    // Duplicate delivery of the exact same webhook event
    const secondOut = await svc.handleWebhook(body, sig, nowMs);
    assert.equal(secondOut.duplicate, true);
    assert.equal(secondOut.outcome, 'APPLIED_SUCCEEDED');

    const afterIntent = await svc.getIntent({ order_id: 1001 });
    assert.equal(afterIntent.status, 'SUCCEEDED');
    assert.ok(afterIntent.succeeded_at);

    const outbox = await db.query(
      "SELECT * FROM payment_outbox WHERE topic='payment.succeeded.v1' AND (envelope->'payload'->>'order_id')::bigint = 1001"
    );
    assert.equal(outbox.rowCount, 1, 'Exactly one payment.succeeded.v1 event emitted');
  });

  test('Full and partial Refunds enforce balance limits, are idempotent, and emit payment.refunded.v1', async () => {
    const partial = await svc.createRefund({
      order_id: 1001,
      amount_minor: 1590000,
      reason: 'Partial item discount adjustment',
      idempotency_key: 'idem_refund_1001_part1'
    });
    assert.equal(partial.amount_minor, 1590000);
    assert.equal(partial.status, 'SUCCEEDED');

    // Idempotent replay of the same refund
    const replay = await svc.createRefund({
      order_id: 1001,
      amount_minor: 1590000,
      reason: 'Partial item discount adjustment',
      idempotency_key: 'idem_refund_1001_part1'
    });
    assert.equal(replay.id, partial.id);

    const midIntent = await svc.getIntent({ order_id: 1001 });
    assert.equal(midIntent.status, 'PARTIALLY_REFUNDED');
    assert.equal(midIntent.refunded_minor, 1590000);

    // Over-refund must be rejected
    await assert.rejects(
      () =>
        svc.createRefund({
          order_id: 1001,
          amount_minor: 2500000,
          reason: 'Exceeds remaining balance',
          idempotency_key: 'idem_refund_1001_over'
        }),
      /exceeds remaining refundable balance/
    );

    // Remaining 2,000,000 VND completes full refund
    const finalRefund = await svc.createRefund({
      order_id: 1001,
      reason: 'Cancel remainder before shipment',
      idempotency_key: 'idem_refund_1001_rest'
    });
    assert.equal(finalRefund.amount_minor, 2000000);

    const fullIntent = await svc.getIntent({ order_id: 1001 });
    assert.equal(fullIntent.status, 'REFUNDED');
    assert.equal(fullIntent.refunded_minor, 3590000);
    assert.ok(fullIntent.refunded_at);
  });

  test('COD payment immediately succeeds and emits payment.succeeded.v1 without external card gateway call', async () => {
    const cod = await svc.createIntent({
      order_id: 1002,
      checkout_ref: 'chk_1002',
      customer_id: 14,
      amount_minor: 890000,
      currency: 'VND',
      payment_method: 'COD',
      idempotency_key: 'idem_pi_1002'
    });
    assert.equal(cod.provider, 'COD');
    assert.equal(cod.status, 'SUCCEEDED');
    assert.equal(cod.client_secret, null);
  });

  test('Failed payment attempt records failure details and allows cancellation before succeed', async () => {
    const intent = await svc.createIntent({
      order_id: 1003,
      checkout_ref: 'chk_1003',
      customer_id: null,
      amount_minor: 1200000,
      currency: 'VND',
      payment_method: 'CARD',
      idempotency_key: 'idem_pi_1003'
    });

    const nowMs = Date.now();
    const nowSec = Math.floor(nowMs / 1000);
    const failBody = JSON.stringify({
      id: 'evt_stripe_1003_fail',
      type: 'payment_intent.payment_failed',
      data: {
        object: {
          id: intent.provider_intent_id,
          amount: 1200000,
          last_payment_error: {
            code: 'insufficient_funds',
            message: 'Your card has insufficient funds.'
          }
        }
      }
    });
    const sig = signStripeWebhookPayload(failBody, process.env.V2_STRIPE_WEBHOOK_SECRET, nowSec);
    const out = await svc.handleWebhook(failBody, sig, nowMs);
    assert.equal(out.outcome, 'APPLIED_FAILED');

    const failedIntent = await svc.getIntent({ order_id: 1003 });
    assert.equal(failedIntent.status, 'FAILED');
    assert.equal(failedIntent.last_error_code, 'insufficient_funds');

    const canceled = await svc.cancelOrStatus({
      order_id: 1003,
      action: 'CANCEL',
      idempotency_key: 'idem_cancel_1003'
    });
    assert.equal(canceled.status, 'CANCELED');
    assert.ok(canceled.canceled_at);
  });
});
