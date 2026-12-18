import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  amountMinor,
  buildStripePaymentIntentForm,
  buildStripeRefundForm,
  parsePaymentConfig,
  parseStripeWebhookEvent,
  signStripeWebhookPayload,
  verifyStripeWebhookSignature
} from '../apps/payment-service/src/payment/payment.core.ts';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = p => readFileSync(resolve(root, p), 'utf8');

test('Stripe webhook HMAC-SHA256 signature verification succeeds for valid header and rejects tampering or replay', () => {
  const secret = 'whsec_test_secret_key_for_unit_tests_0123456789';
  const nowMs = 1_760_000_000_000;
  const nowSec = Math.floor(nowMs / 1000);
  const rawBody = JSON.stringify({
    id: 'evt_test_1',
    type: 'payment_intent.succeeded',
    data: { object: { id: 'pi_123', amount: 2500000 } }
  });

  const validHeader = signStripeWebhookPayload(rawBody, secret, nowSec);
  const verified = verifyStripeWebhookSignature(rawBody, validHeader, secret, nowMs, 300);
  assert.equal(verified.timestamp, nowSec);

  // Tampered body must be rejected
  assert.throws(
    () => verifyStripeWebhookSignature(rawBody.replace('2500000', '100'), validHeader, secret, nowMs, 300),
    /Invalid Stripe webhook signature/
  );

  // Wrong secret must be rejected
  assert.throws(
    () => verifyStripeWebhookSignature(rawBody, validHeader, 'whsec_wrong_secret_key_01234567890123', nowMs, 300),
    /Invalid Stripe webhook signature/
  );

  // Stale timestamp outside tolerance window must be rejected
  const staleHeader = signStripeWebhookPayload(rawBody, secret, nowSec - 600);
  assert.throws(
    () => verifyStripeWebhookSignature(rawBody, staleHeader, secret, nowMs, 300),
    /outside tolerance window/
  );
});

test('Stripe webhook event parser normalises succeeded, failed, canceled, and ignores unrelated types', () => {
  const succeeded = parseStripeWebhookEvent(
    JSON.stringify({
      id: 'evt_succ_1',
      type: 'payment_intent.succeeded',
      data: { object: { id: 'pi_abc123', amount: 1500000 } }
    })
  );
  assert.equal(succeeded.event_id, 'evt_succ_1');
  assert.equal(succeeded.event_type, 'payment_intent.succeeded');
  assert.equal(succeeded.provider_intent_id, 'pi_abc123');
  assert.equal(succeeded.amount_minor, 1500000);

  const failed = parseStripeWebhookEvent(
    JSON.stringify({
      id: 'evt_fail_1',
      type: 'payment_intent.payment_failed',
      data: {
        object: {
          id: 'pi_abc123',
          amount: 1500000,
          last_payment_error: { code: 'card_declined', message: 'Your card was declined.' }
        }
      }
    })
  );
  assert.equal(failed.event_type, 'payment_intent.payment_failed');
  assert.equal(failed.failure_code, 'card_declined');
  assert.equal(failed.failure_message, 'Your card was declined.');

  const ignored = parseStripeWebhookEvent(
    JSON.stringify({
      id: 'evt_other_1',
      type: 'charge.updated',
      data: { object: { id: 'ch_123' } }
    })
  );
  assert.equal(ignored.event_type, 'ignored');
});

test('payment configuration auto-switches from mock to stripe when V2_STRIPE_SECRET_KEY is provided and fails closed in production', () => {
  const devMock = parsePaymentConfig({ NODE_ENV: 'development' });
  assert.equal(devMock.mode, 'mock');

  const devStripe = parsePaymentConfig({
    NODE_ENV: 'development',
    V2_STRIPE_SECRET_KEY: 'sk_test_51PxyzExample'
  });
  assert.equal(devStripe.mode, 'stripe');

  assert.throws(
    () => parsePaymentConfig({ NODE_ENV: 'production' }),
    /Production requires V2_STRIPE_SECRET_KEY/
  );
  assert.throws(
    () =>
      parsePaymentConfig({
        NODE_ENV: 'production',
        V2_STRIPE_SECRET_KEY: 'sk_test_not_allowed_in_prod',
        V2_STRIPE_WEBHOOK_SECRET: 'whsec_production_secret_key_0123456789'
      }),
    /cannot use a Stripe test secret key/
  );
});

test('Stripe form builders use zero-decimal integer VND amounts and include metadata', () => {
  assert.throws(() => amountMinor(123.45), /integer minor-unit/);
  assert.throws(() => amountMinor(-1), /integer minor-unit/);

  const piForm = buildStripePaymentIntentForm({
    order_id: 42,
    checkout_ref: 'chk_42',
    amount_minor: 3590000,
    currency: 'VND',
    idempotency_key: 'idem_42'
  });
  const piParams = new URLSearchParams(piForm);
  assert.equal(piParams.get('amount'), '3590000');
  assert.equal(piParams.get('currency'), 'vnd');
  assert.equal(piParams.get('automatic_payment_methods[enabled]'), 'true');
  assert.equal(piParams.get('metadata[order_id]'), '42');
  assert.equal(piParams.get('metadata[checkout_ref]'), 'chk_42');

  const refundForm = buildStripeRefundForm({
    provider_intent_id: 'pi_live_123',
    amount_minor: 3590000,
    reason: 'Customer cancelled before shipping',
    idempotency_key: 're_42'
  });
  const refundParams = new URLSearchParams(refundForm);
  assert.equal(refundParams.get('payment_intent'), 'pi_live_123');
  assert.equal(refundParams.get('amount'), '3590000');
  assert.equal(refundParams.get('reason'), 'requested_by_customer');
});

test('payment-service stays isolated inside payment_db and never hard-codes secrets', () => {
  const files = [
    'apps/payment-service/src/payment/payment.core.ts',
    'apps/payment-service/src/payment/stripe.provider.ts',
    'apps/payment-service/src/payment/database.ts',
    'apps/payment-service/src/payment/payment.domain.service.ts',
    'apps/payment-service/src/payment/transport.ts',
    'apps/payment-service/src/payment/workers.ts'
  ];
  const combined = files.map(read).join('\n');
  assert.match(combined, /database:\s*'payment_db'/);
  assert.doesNotMatch(combined, /order_db|inventory_db|catalog_db|customer_db|promotion_db|identity_db|mydb/);
  assert.doesNotMatch(combined, /sk_live_[0-9a-zA-Z]{10,}|rk_live_[0-9a-zA-Z]{10,}/);
});
