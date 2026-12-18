import { createHash, randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import type { PoolClient } from 'pg';
import { EVENTS } from '../../../../libs/contracts/src';
import { PaymentDatabase } from './database';
import {
  PaymentError,
  amountMinor,
  cleanText,
  currencyCode,
  parsePaymentConfig,
  parseStripeWebhookEvent,
  paymentMethod,
  positiveId,
  verifyStripeWebhookSignature,
  type PaymentGatewayProvider,
  type PaymentIntentStatus,
  type PaymentMethod,
  type PaymentProviderKind
} from './payment.core';
import { PAYMENT_GATEWAY_PROVIDER } from './stripe.provider';

type IntentRow = {
  id: string;
  order_id: string;
  checkout_ref: string;
  customer_id: string | null;
  provider: PaymentProviderKind;
  payment_method: PaymentMethod;
  provider_intent_id: string;
  client_secret: string | null;
  amount_minor: string;
  refunded_minor: string;
  currency: string;
  status: PaymentIntentStatus;
  idempotency_key: string;
  request_hash: string;
  last_error_code: string | null;
  last_error_message: string | null;
  version: string;
  created_at: Date;
  updated_at: Date;
  succeeded_at: Date | null;
  canceled_at: Date | null;
  refunded_at: Date | null;
};

type RefundRow = {
  id: string;
  payment_intent_id: string;
  order_id: string;
  provider_refund_id: string;
  amount_minor: string;
  currency: string;
  reason: string;
  status: string;
  idempotency_key: string;
  created_at: Date;
};

const hash = (v: unknown) => createHash('sha256').update(JSON.stringify(v)).digest('hex');
const iso = (d: Date | null) => (d ? new Date(d).toISOString() : null);

@Injectable()
export class PaymentDomainService {
  constructor(
    private readonly db: PaymentDatabase,
    @Inject(PAYMENT_GATEWAY_PROVIDER) private readonly gateway: PaymentGatewayProvider
  ) {}

  private presentIntent(r: IntentRow) {
    return {
      id: r.id,
      order_id: Number(r.order_id),
      checkout_ref: r.checkout_ref,
      customer_id: r.customer_id === null ? null : Number(r.customer_id),
      provider: r.provider,
      payment_method: r.payment_method,
      provider_intent_id: r.provider_intent_id,
      client_secret: r.client_secret,
      amount_minor: Number(r.amount_minor),
      refunded_minor: Number(r.refunded_minor),
      currency: r.currency.trim(),
      status: r.status,
      last_error_code: r.last_error_code,
      last_error_message: r.last_error_message,
      version: Number(r.version),
      created_at: iso(r.created_at),
      updated_at: iso(r.updated_at),
      succeeded_at: iso(r.succeeded_at),
      canceled_at: iso(r.canceled_at),
      refunded_at: iso(r.refunded_at)
    };
  }

  private presentRefund(r: RefundRow) {
    return {
      id: r.id,
      payment_intent_id: r.payment_intent_id,
      order_id: Number(r.order_id),
      provider_refund_id: r.provider_refund_id,
      amount_minor: Number(r.amount_minor),
      currency: r.currency.trim(),
      reason: r.reason,
      status: r.status,
      created_at: iso(r.created_at)
    };
  }

  private async emit(c: PoolClient, topic: string, payload: Record<string, unknown>) {
    const messageId = randomUUID();
    await c.query('INSERT INTO payment_outbox(id,topic,envelope) VALUES($1,$2,$3)', [
      messageId,
      topic,
      JSON.stringify({
        contract_version: 1,
        message_id: messageId,
        correlation_id: String(payload.checkout_ref ?? payload.order_id ?? messageId),
        occurred_at: new Date().toISOString(),
        actor: { kind: 'system' },
        payload
      })
    ]);
  }

  private async op<T>(key: string, fingerprintPayload: unknown, cb: (c: PoolClient) => Promise<T>): Promise<T> {
    cleanText(key, 'idempotency_key', 180);
    const fingerprint = hash(fingerprintPayload);
    return this.db.transaction(async c => {
      const ins = await c.query(
        `INSERT INTO payment_operations(operation_key,request_hash,result)
         VALUES($1,$2,'{}'::jsonb) ON CONFLICT DO NOTHING RETURNING operation_key`,
        [key, fingerprint]
      );
      if (!ins.rowCount) {
        const prev = await c.query<{ request_hash: string; result: T }>(
          'SELECT request_hash,result FROM payment_operations WHERE operation_key=$1 FOR UPDATE',
          [key]
        );
        if (!prev.rowCount || prev.rows[0].request_hash !== fingerprint) {
          throw new PaymentError('IDEMPOTENCY_CONFLICT', 'Idempotency key conflicts with a different payment request');
        }
        return prev.rows[0].result;
      }
      const result = await cb(c);
      await c.query('UPDATE payment_operations SET result=$2 WHERE operation_key=$1', [
        key,
        JSON.stringify(result)
      ]);
      return result;
    });
  }

  /**
   * Create or return an existing PaymentIntent for an authoritative Order quote.
   * - If `payment_method === 'COD'` or `amount_minor === 0`: immediately marks `SUCCEEDED` and emits `payment.succeeded.v1`.
   * - Otherwise calls `PaymentGatewayProvider.createIntent` (`STRIPE` when key is configured, `MOCK` in local dev/CI).
   */
  async createIntent(raw: Record<string, unknown>) {
    const orderId = positiveId(raw.order_id, 'order_id');
    const checkoutRef = cleanText(raw.checkout_ref, 'checkout_ref', 120);
    const customerId =
      raw.customer_id === undefined || raw.customer_id === null || Number(raw.customer_id) === 0
        ? null
        : positiveId(raw.customer_id, 'customer_id');
    const amount = amountMinor(raw.amount_minor, 'amount_minor', 0);
    const currency = currencyCode(raw.currency ?? 'VND');
    const method = paymentMethod(raw.payment_method);
    const key = cleanText(raw.idempotency_key, 'idempotency_key', 180);

    const requestPayload = { orderId, checkoutRef, customerId, amount, currency, method };
    const reqHash = hash(requestPayload);

    // Check if an intent already exists for this order_id / checkout_ref / idempotency_key
    const existing = await this.db.query<IntentRow>(
      'SELECT * FROM payment_intents WHERE order_id=$1 OR checkout_ref=$2 OR idempotency_key=$3 LIMIT 1',
      [orderId, checkoutRef, key]
    );
    if (existing.rowCount) {
      const row = existing.rows[0];
      if (
        Number(row.order_id) !== orderId ||
        row.checkout_ref !== checkoutRef ||
        row.idempotency_key !== key ||
        row.request_hash !== reqHash
      ) {
        throw new PaymentError('IDEMPOTENCY_CONFLICT', 'Order or idempotency key already bound to another payment');
      }
      return this.presentIntent(row);
    }

    const isInstantSuccess = method === 'COD' || amount === 0;
    const providerResult = isInstantSuccess
      ? {
          provider: 'COD' as const,
          provider_intent_id: `pi_cod_${orderId}_${checkoutRef}`,
          client_secret: null,
          status: 'SUCCEEDED' as const
        }
      : await this.gateway.createIntent({
          order_id: orderId,
          checkout_ref: checkoutRef,
          amount_minor: amount,
          currency,
          idempotency_key: key
        });

    return this.op(`intent:create:${key}`, requestPayload, async c => {
      const prior = await c.query<IntentRow>(
        'SELECT * FROM payment_intents WHERE order_id=$1 OR checkout_ref=$2 FOR UPDATE',
        [orderId, checkoutRef]
      );
      if (prior.rowCount) {
        const row = prior.rows[0];
        if (row.request_hash !== reqHash) {
          throw new PaymentError('IDEMPOTENCY_CONFLICT', 'Order already has a conflicting payment intent');
        }
        return this.presentIntent(row);
      }

      const isSuccess = providerResult.status === 'SUCCEEDED';
      const inserted = await c.query<IntentRow>(
        `INSERT INTO payment_intents
          (order_id,checkout_ref,customer_id,provider,payment_method,provider_intent_id,client_secret,
           amount_minor,currency,status,idempotency_key,request_hash,succeeded_at)
         VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
         RETURNING *`,
        [
          orderId,
          checkoutRef,
          customerId,
          providerResult.provider,
          method,
          providerResult.provider_intent_id,
          providerResult.client_secret,
          amount,
          currency,
          providerResult.status,
          key,
          reqHash,
          isSuccess ? new Date() : null
        ]
      );
      const row = inserted.rows[0];
      if (row.status === 'SUCCEEDED') {
        await c.query(
          `INSERT INTO payment_attempts(payment_intent_id,provider_event_id,attempt_status,amount_minor)
           VALUES($1,$2,'SUCCEEDED',$3) ON CONFLICT DO NOTHING`,
          [row.id, `evt_instant_${row.id}`, amount]
        );
        await this.emit(c, EVENTS.paymentSucceeded, {
          payment_intent_id: row.id,
          provider_intent_id: row.provider_intent_id,
          order_id: orderId,
          checkout_ref: checkoutRef,
          amount_minor: amount,
          currency,
          payment_method: method
        });
      }
      return this.presentIntent(row);
    });
  }

  async getIntent(raw: Record<string, unknown>) {
    let r;
    if (raw.payment_intent_id !== undefined) {
      const id = cleanText(raw.payment_intent_id, 'payment_intent_id', 64);
      r = await this.db.query<IntentRow>('SELECT * FROM payment_intents WHERE id=$1', [id]);
    } else if (raw.order_id !== undefined) {
      const orderId = positiveId(raw.order_id, 'order_id');
      r = await this.db.query<IntentRow>('SELECT * FROM payment_intents WHERE order_id=$1', [orderId]);
    } else if (raw.checkout_ref !== undefined) {
      const ref = cleanText(raw.checkout_ref, 'checkout_ref', 120);
      r = await this.db.query<IntentRow>('SELECT * FROM payment_intents WHERE checkout_ref=$1', [ref]);
    } else {
      throw new PaymentError('VALIDATION_FAILED', 'payment_intent_id, order_id, or checkout_ref is required');
    }
    if (!r.rowCount) throw new PaymentError('NOT_FOUND', 'PaymentIntent not found');
    return this.presentIntent(r.rows[0]);
  }

  /**
   * Server-side Stripe PaymentIntent verification (`GET /v1/payment_intents/:id`).
   * Complements signed Stripe webhooks so local/sandbox environments without external webhook
   * forwarding still reconcile `SUCCEEDED` payments through the exact same transactional Outbox
   * (`payment.succeeded.v1` -> RabbitMQ -> `order_inbox` -> `CONFIRMED`), fully idempotently.
   */
  async syncStripeIntent(raw: Record<string, unknown>) {
    const current = await this.getIntent(raw);
    if (
      current.status === 'SUCCEEDED' ||
      current.status === 'PARTIALLY_REFUNDED' ||
      current.status === 'REFUNDED'
    ) {
      return current;
    }
    if (current.provider !== 'STRIPE' || current.status !== 'REQUIRES_ACTION' || !this.gateway.retrieveIntent) {
      return current;
    }

    const remote = await this.gateway.retrieveIntent(current.provider_intent_id);
    if (remote.status !== 'succeeded') {
      return current;
    }
    if (remote.amount_minor !== null && remote.amount_minor !== current.amount_minor) {
      throw new PaymentError('CONFLICT', 'Stripe PaymentIntent amount does not match authoritative Order quote');
    }

    return this.db.transaction(async c => {
      const locked = await c.query<IntentRow>('SELECT * FROM payment_intents WHERE id=$1 FOR UPDATE', [current.id]);
      if (!locked.rowCount) throw new PaymentError('NOT_FOUND', 'PaymentIntent not found');
      const intent = locked.rows[0];
      if (
        intent.status === 'SUCCEEDED' ||
        intent.status === 'PARTIALLY_REFUNDED' ||
        intent.status === 'REFUNDED'
      ) {
        return this.presentIntent(intent);
      }
      if (intent.status === 'CANCELED') {
        throw new PaymentError('CONFLICT', 'Cannot succeed a canceled PaymentIntent');
      }

      const intentAmount = Number(intent.amount_minor);
      await c.query(
        `INSERT INTO payment_attempts(payment_intent_id,provider_event_id,attempt_status,amount_minor)
         VALUES($1,$2,'SUCCEEDED',$3) ON CONFLICT DO NOTHING`,
        [intent.id, `sync:${intent.provider_intent_id}`, intentAmount]
      );
      const updated = await c.query<IntentRow>(
        `UPDATE payment_intents
         SET status='SUCCEEDED', succeeded_at=clock_timestamp(), last_error_code=NULL, last_error_message=NULL,
             version=version+1, updated_at=clock_timestamp()
         WHERE id=$1 RETURNING *`,
        [intent.id]
      );
      await this.emit(c, EVENTS.paymentSucceeded, {
        payment_intent_id: intent.id,
        provider_intent_id: intent.provider_intent_id,
        order_id: Number(intent.order_id),
        checkout_ref: intent.checkout_ref,
        amount_minor: intentAmount,
        currency: intent.currency.trim(),
        payment_method: intent.payment_method
      });
      return this.presentIntent(updated.rows[0]);
    });
  }

  /**
   * Cancel a pending PaymentIntent or query its current status.
   * Idempotent: canceling an already `CANCELED` intent returns it without error;
   * attempting to cancel a `SUCCEEDED` intent throws `CONFLICT` (caller must use `createRefund`).
   */
  async cancelOrStatus(raw: Record<string, unknown>) {
    if (raw.action === 'SYNC') {
      return this.syncStripeIntent(raw);
    }
    const action = raw.action === 'CANCEL' ? 'CANCEL' : 'STATUS';
    if (action === 'STATUS') {
      return this.getIntent(raw);
    }
    const key = cleanText(raw.idempotency_key, 'idempotency_key', 180);
    const current = await this.getIntent(raw);
    if (current.status === 'CANCELED') return current;
    if (current.status !== 'REQUIRES_ACTION' && current.status !== 'FAILED') {
      throw new PaymentError('CONFLICT', `Cannot cancel payment in status ${current.status}; use refund instead`);
    }

    if (current.provider === 'STRIPE' || current.provider === 'MOCK') {
      await this.gateway.cancelIntent(current.provider_intent_id, key);
    }

    return this.op(`intent:cancel:${key}`, { id: current.id }, async c => {
      const locked = await c.query<IntentRow>('SELECT * FROM payment_intents WHERE id=$1 FOR UPDATE', [current.id]);
      const row = locked.rows[0];
      if (row.status === 'CANCELED') return this.presentIntent(row);
      if (row.status !== 'REQUIRES_ACTION' && row.status !== 'FAILED') {
        throw new PaymentError('CONFLICT', `Payment already transitioned to ${row.status}`);
      }
      const updated = await c.query<IntentRow>(
        `UPDATE payment_intents
         SET status='CANCELED', canceled_at=clock_timestamp(), version=version+1, updated_at=clock_timestamp()
         WHERE id=$1 RETURNING *`,
        [row.id]
      );
      await this.emit(c, EVENTS.paymentCanceled, {
        payment_intent_id: row.id,
        provider_intent_id: row.provider_intent_id,
        order_id: Number(row.order_id),
        checkout_ref: row.checkout_ref
      });
      return this.presentIntent(updated.rows[0]);
    });
  }

  /**
   * Create a full or partial refund for a `SUCCEEDED` or `PARTIALLY_REFUNDED` payment.
   * Enforces `refunded_minor + amount_minor <= intent.amount_minor` under a row lock.
   */
  async createRefund(raw: Record<string, unknown>) {
    const orderId = positiveId(raw.order_id, 'order_id');
    const key = cleanText(raw.idempotency_key, 'idempotency_key', 180);
    const reason = cleanText(raw.reason ?? 'Order cancelled before shipment', 'reason', 250);

    const existingIntent = await this.db.query<IntentRow>('SELECT * FROM payment_intents WHERE order_id=$1', [orderId]);
    if (!existingIntent.rowCount) {
      throw new PaymentError('NOT_FOUND', 'PaymentIntent not found for order');
    }
    const baseIntent = existingIntent.rows[0];
    const totalAmount = Number(baseIntent.amount_minor);
    const requestedAmount =
      raw.amount_minor === undefined || raw.amount_minor === null
        ? totalAmount - Number(baseIntent.refunded_minor)
        : amountMinor(raw.amount_minor, 'amount_minor', 1);

    if (requestedAmount <= 0) {
      throw new PaymentError('VALIDATION_FAILED', 'Refund amount_minor must be positive');
    }

    const opPayload = { orderId, requestedAmount, reason };
    const reqHash = hash(opPayload);

    // Replay check before calling external provider
    const priorRefund = await this.db.query<RefundRow>(
      'SELECT * FROM payment_refunds WHERE idempotency_key=$1',
      [key]
    );
    if (priorRefund.rowCount) {
      const priorOp = await this.db.query<{ request_hash: string }>(
        'SELECT request_hash FROM payment_operations WHERE operation_key=$1',
        [`refund:${key}`]
      );
      if (priorOp.rowCount && priorOp.rows[0].request_hash !== reqHash) {
        throw new PaymentError('IDEMPOTENCY_CONFLICT', 'Refund idempotency key conflicts with another payload');
      }
      return this.presentRefund(priorRefund.rows[0]);
    }

    if (baseIntent.status !== 'SUCCEEDED' && baseIntent.status !== 'PARTIALLY_REFUNDED') {
      throw new PaymentError('CONFLICT', `Cannot refund payment in status ${baseIntent.status}`);
    }
    if (Number(baseIntent.refunded_minor) + requestedAmount > totalAmount) {
      throw new PaymentError('CONFLICT', 'Refund amount exceeds remaining refundable balance');
    }

    const providerOut =
      baseIntent.provider === 'COD'
        ? {
            provider_refund_id: `re_cod_${orderId}_${createHash('sha256').update(key).digest('hex').slice(0, 16)}`,
            amount_minor: requestedAmount,
            status: 'SUCCEEDED' as const
          }
        : await this.gateway.createRefund({
            provider_intent_id: baseIntent.provider_intent_id,
            amount_minor: requestedAmount,
            reason,
            idempotency_key: key
          });

    return this.op(`refund:${key}`, opPayload, async c => {
      const locked = await c.query<IntentRow>('SELECT * FROM payment_intents WHERE id=$1 FOR UPDATE', [baseIntent.id]);
      const intent = locked.rows[0];
      if (intent.status !== 'SUCCEEDED' && intent.status !== 'PARTIALLY_REFUNDED') {
        throw new PaymentError('CONFLICT', `Payment cannot be refunded from status ${intent.status}`);
      }
      const newRefunded = Number(intent.refunded_minor) + requestedAmount;
      if (newRefunded > Number(intent.amount_minor)) {
        throw new PaymentError('CONFLICT', 'Refund amount exceeds remaining refundable balance');
      }
      const nextStatus: PaymentIntentStatus =
        newRefunded === Number(intent.amount_minor) ? 'REFUNDED' : 'PARTIALLY_REFUNDED';

      const ins = await c.query<RefundRow>(
        `INSERT INTO payment_refunds
          (payment_intent_id,order_id,provider_refund_id,amount_minor,currency,reason,status,idempotency_key,request_hash)
         VALUES($1,$2,$3,$4,$5,$6,'SUCCEEDED',$7,$8)
         RETURNING *`,
        [
          intent.id,
          orderId,
          providerOut.provider_refund_id,
          requestedAmount,
          intent.currency.trim(),
          reason,
          key,
          reqHash
        ]
      );
      const isFullRefund = nextStatus === 'REFUNDED';
      await c.query(
        `UPDATE payment_intents
         SET refunded_minor=$2, status=$3,
             refunded_at=CASE WHEN $4::boolean THEN clock_timestamp() ELSE refunded_at END,
             version=version+1, updated_at=clock_timestamp()
         WHERE id=$1`,
        [intent.id, newRefunded, nextStatus, isFullRefund]
      );
      await this.emit(c, EVENTS.paymentRefunded, {
        refund_id: ins.rows[0].id,
        provider_refund_id: providerOut.provider_refund_id,
        payment_intent_id: intent.id,
        order_id: orderId,
        checkout_ref: intent.checkout_ref,
        amount_minor: requestedAmount,
        total_refunded_minor: newRefunded,
        currency: intent.currency.trim(),
        status: nextStatus
      });
      return this.presentRefund(ins.rows[0]);
    });
  }

  /**
   * Verify Stripe webhook signature (`Stripe-Signature` header) and apply the event idempotently.
   * Duplicate `event_id` deliveries return `{ duplicate: true }` and never emit a second business event.
   */
  async handleWebhook(rawBody: string, signatureHeader: unknown, nowMs = Date.now()) {
    const cfg = parsePaymentConfig(process.env);
    verifyStripeWebhookSignature(rawBody, signatureHeader, cfg.webhookSecret, nowMs, cfg.webhookToleranceSeconds);
    const evt = parseStripeWebhookEvent(rawBody);

    return this.db.transaction(async c => {
      const claim = await c.query(
        `INSERT INTO payment_webhook_events(event_id,provider,event_type,provider_intent_id,payload_hash,outcome)
         VALUES($1,'STRIPE',$2,$3,$4,'PROCESSING')
         ON CONFLICT (event_id) DO NOTHING RETURNING event_id`,
        [evt.event_id, evt.event_type, evt.provider_intent_id, evt.payload_hash]
      );
      if (!claim.rowCount) {
        const existing = await c.query<{ payload_hash: string; outcome: string }>(
          'SELECT payload_hash,outcome FROM payment_webhook_events WHERE event_id=$1',
          [evt.event_id]
        );
        if (existing.rowCount && existing.rows[0].payload_hash !== evt.payload_hash) {
          throw new PaymentError('IDEMPOTENCY_CONFLICT', 'Webhook event_id reused with different payload');
        }
        return {
          event_id: evt.event_id,
          duplicate: true,
          outcome: existing.rows[0]?.outcome ?? 'DUPLICATE'
        };
      }

      if (evt.event_type === 'ignored' || !evt.provider_intent_id) {
        await c.query("UPDATE payment_webhook_events SET outcome='IGNORED_EVENT_TYPE' WHERE event_id=$1", [
          evt.event_id
        ]);
        return { event_id: evt.event_id, duplicate: false, outcome: 'IGNORED_EVENT_TYPE' };
      }

      const found = await c.query<IntentRow>(
        'SELECT * FROM payment_intents WHERE provider_intent_id=$1 FOR UPDATE',
        [evt.provider_intent_id]
      );
      if (!found.rowCount) {
        throw new PaymentError('NOT_FOUND', `Unknown PaymentIntent ${evt.provider_intent_id}`);
      }
      const intent = found.rows[0];
      const intentAmount = Number(intent.amount_minor);

      if (evt.amount_minor !== null && evt.amount_minor !== intentAmount) {
        throw new PaymentError('CONFLICT', 'Webhook amount does not match authoritative Order quote');
      }

      if (evt.event_type === 'payment_intent.succeeded') {
        await c.query(
          `INSERT INTO payment_attempts(payment_intent_id,provider_event_id,attempt_status,amount_minor)
           VALUES($1,$2,'SUCCEEDED',$3) ON CONFLICT DO NOTHING`,
          [intent.id, evt.event_id, intentAmount]
        );
        if (
          intent.status === 'SUCCEEDED' ||
          intent.status === 'PARTIALLY_REFUNDED' ||
          intent.status === 'REFUNDED'
        ) {
          await c.query("UPDATE payment_webhook_events SET outcome='ALREADY_SUCCEEDED' WHERE event_id=$1", [
            evt.event_id
          ]);
          return { event_id: evt.event_id, duplicate: false, outcome: 'ALREADY_SUCCEEDED' };
        }
        if (intent.status === 'CANCELED') {
          throw new PaymentError('CONFLICT', 'Cannot succeed a canceled PaymentIntent');
        }
        await c.query(
          `UPDATE payment_intents
           SET status='SUCCEEDED', succeeded_at=clock_timestamp(), last_error_code=NULL, last_error_message=NULL,
               version=version+1, updated_at=clock_timestamp()
           WHERE id=$1`,
          [intent.id]
        );
        await this.emit(c, EVENTS.paymentSucceeded, {
          payment_intent_id: intent.id,
          provider_intent_id: intent.provider_intent_id,
          order_id: Number(intent.order_id),
          checkout_ref: intent.checkout_ref,
          amount_minor: intentAmount,
          currency: intent.currency.trim(),
          payment_method: intent.payment_method
        });
        await c.query("UPDATE payment_webhook_events SET outcome='APPLIED_SUCCEEDED' WHERE event_id=$1", [
          evt.event_id
        ]);
        return { event_id: evt.event_id, duplicate: false, outcome: 'APPLIED_SUCCEEDED' };
      }

      if (evt.event_type === 'payment_intent.payment_failed') {
        await c.query(
          `INSERT INTO payment_attempts
            (payment_intent_id,provider_event_id,attempt_status,amount_minor,failure_code,failure_message)
           VALUES($1,$2,'FAILED',$3,$4,$5) ON CONFLICT DO NOTHING`,
          [intent.id, evt.event_id, intentAmount, evt.failure_code, evt.failure_message]
        );
        if (intent.status === 'REQUIRES_ACTION' || intent.status === 'FAILED') {
          await c.query(
            `UPDATE payment_intents
             SET status='FAILED', last_error_code=$2, last_error_message=$3,
                 version=version+1, updated_at=clock_timestamp()
             WHERE id=$1`,
            [intent.id, evt.failure_code, evt.failure_message]
          );
          await this.emit(c, EVENTS.paymentAttemptFailed, {
            payment_intent_id: intent.id,
            provider_intent_id: intent.provider_intent_id,
            order_id: Number(intent.order_id),
            checkout_ref: intent.checkout_ref,
            failure_code: evt.failure_code,
            failure_message: evt.failure_message
          });
          await c.query("UPDATE payment_webhook_events SET outcome='APPLIED_FAILED' WHERE event_id=$1", [
            evt.event_id
          ]);
          return { event_id: evt.event_id, duplicate: false, outcome: 'APPLIED_FAILED' };
        }
        await c.query("UPDATE payment_webhook_events SET outcome='IGNORED_TERMINAL' WHERE event_id=$1", [
          evt.event_id
        ]);
        return { event_id: evt.event_id, duplicate: false, outcome: 'IGNORED_TERMINAL' };
      }

      // payment_intent.canceled
      await c.query(
        `INSERT INTO payment_attempts(payment_intent_id,provider_event_id,attempt_status,amount_minor)
         VALUES($1,$2,'CANCELED',$3) ON CONFLICT DO NOTHING`,
        [intent.id, evt.event_id, intentAmount]
      );
      if (intent.status === 'REQUIRES_ACTION' || intent.status === 'FAILED') {
        await c.query(
          `UPDATE payment_intents
           SET status='CANCELED', canceled_at=clock_timestamp(), version=version+1, updated_at=clock_timestamp()
           WHERE id=$1`,
          [intent.id]
        );
        await this.emit(c, EVENTS.paymentCanceled, {
          payment_intent_id: intent.id,
          provider_intent_id: intent.provider_intent_id,
          order_id: Number(intent.order_id),
          checkout_ref: intent.checkout_ref
        });
        await c.query("UPDATE payment_webhook_events SET outcome='APPLIED_CANCELED' WHERE event_id=$1", [
          evt.event_id
        ]);
        return { event_id: evt.event_id, duplicate: false, outcome: 'APPLIED_CANCELED' };
      }
      await c.query("UPDATE payment_webhook_events SET outcome='IGNORED_TERMINAL' WHERE event_id=$1", [
        evt.event_id
      ]);
      return { event_id: evt.event_id, duplicate: false, outcome: 'IGNORED_TERMINAL' };
    });
  }
}
