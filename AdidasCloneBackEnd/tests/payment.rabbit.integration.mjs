import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { signStripeWebhookPayload } from '../dist/apps/payment-service/src/payment/payment.core.js';

const require = createRequire(import.meta.url);
const amqp = require('amqplib');
const { ClientProxyFactory, Transport } = require('@nestjs/microservices');
const { lastValueFrom, timeout } = require('rxjs');
const { COMMANDS, EVENTS } = require('../dist/libs/contracts/src/index.js');

const host = process.env.V2_PAYMENT_RMQ_HOST || '127.0.0.1';
const port = process.env.V2_PAYMENT_RMQ_PORT || process.env.V2_RABBITMQ_HOST_PORT || '5672';
const url =
  'amqp://' +
  encodeURIComponent(process.env.V2_PAYMENT_RMQ_USER || process.env.V2_RABBITMQ_USER || 'v2_local_user') +
  ':' +
  encodeURIComponent(
    process.env.V2_PAYMENT_RMQ_PASSWORD || process.env.V2_RABBITMQ_PASSWORD || 'ci-inventory-rabbit-password'
  ) +
  '@' +
  host +
  ':' +
  port;
const token = process.env.V2_PAYMENT_INTERNAL_TOKEN || 'ci-local-trusted-payment-internal-token-123456789';
const webhookSecret = 'whsec_rmq_integration_test_secret_0123456789';

test('Payment RabbitMQ: auth, PaymentIntent create, signed webhook, Refund & Outbox events', async () => {
  const conn = await amqp.connect(url);
  const ch = await conn.createChannel();
  await ch.assertExchange('commerce.events', 'topic', { durable: true });
  const { queue } = await ch.assertQueue('', { exclusive: true, autoDelete: true });
  await ch.bindQueue(queue, 'commerce.events', EVENTS.paymentSucceeded);
  await ch.bindQueue(queue, 'commerce.events', EVENTS.paymentRefunded);

  const child = spawn(process.execPath, ['dist/apps/payment-service/src/main.js'], {
    env: {
      ...process.env,
      V2_PAYMENT_ENABLED: 'true',
      V2_PAYMENT_RMQ_ENABLED: 'true',
      V2_PAYMENT_DB_HOST: process.env.V2_PAYMENT_DB_HOST || '127.0.0.1',
      V2_PAYMENT_DB_PORT: process.env.V2_PAYMENT_DB_PORT || '5432',
      V2_PAYMENT_DB_USER: process.env.V2_PAYMENT_DB_USER || 'v2_local',
      V2_PAYMENT_DB_PASSWORD:
        process.env.V2_PAYMENT_DB_PASSWORD || process.env.V2_POSTGRES_PASSWORD || 'ci-inventory-only-password',
      V2_PAYMENT_DB_NAME: 'payment_db',
      V2_PAYMENT_RMQ_HOST: host,
      V2_PAYMENT_RMQ_PORT: port,
      V2_PAYMENT_INTERNAL_TOKEN: token,
      V2_STRIPE_WEBHOOK_SECRET: webhookSecret,
      PORT: '4106'
    },
    stdio: ['ignore', 'pipe', 'pipe']
  });

  let logs = '';
  for (const stream of [child.stdout, child.stderr]) {
    stream.on('data', v => {
      logs += String(v);
      if (logs.length > 6000) logs = logs.slice(-6000);
    });
  }

  let proxy;
  try {
    let started = false;
    for (let i = 0; i < 80; i++) {
      try {
        const r = await fetch('http://127.0.0.1:4106/health/ready', { signal: AbortSignal.timeout(650) });
        if (r.ok) {
          started = true;
          break;
        }
      } catch {}
      if (child.exitCode !== null) break;
      await sleep(250);
    }
    assert.ok(started, 'Payment service should boot on real PostgreSQL/RabbitMQ: ' + logs);

    proxy = ClientProxyFactory.create({
      transport: Transport.RMQ,
      options: {
        urls: [url],
        queue: 'payment.commands.q',
        queueOptions: {
          durable: true,
          arguments: {
            'x-dead-letter-exchange': 'payment.dlx',
            'x-dead-letter-routing-key': 'payment.failed'
          }
        }
      }
    });
    await proxy.connect();

    const send = (cmd, payload, actor = { kind: 'system' }, secret = token) =>
      lastValueFrom(
        proxy
          .send(
            { cmd },
            {
              contract_version: 1,
              message_id: randomUUID(),
              correlation_id: randomUUID(),
              occurred_at: new Date().toISOString(),
              actor,
              internal_token: secret,
              payload
            }
          )
          .pipe(timeout(9000))
      );

    const orderId = 800000 + Math.floor(Math.random() * 100000);
    const checkoutRef = 'rmq-pay-' + randomUUID();

    // 1. Unauthorized token rejected
    const unauth = await send(
      COMMANDS.paymentIntentCreate,
      {
        order_id: orderId,
        checkout_ref: checkoutRef,
        amount_minor: 2500000,
        currency: 'VND',
        payment_method: 'CARD',
        idempotency_key: randomUUID()
      },
      { kind: 'system' },
      'wrong-short-token'
    );
    assert.equal(unauth.error.code, 'UNAUTHORIZED');

    // 2. Customer forbidden from directly creating payment intents
    const forbidden = await send(
      COMMANDS.paymentIntentCreate,
      {
        order_id: orderId,
        checkout_ref: checkoutRef,
        amount_minor: 2500000,
        currency: 'VND',
        payment_method: 'CARD',
        idempotency_key: randomUUID()
      },
      { kind: 'customer', subject_id: '14' }
    );
    assert.equal(forbidden.error.code, 'FORBIDDEN');

    // 3. System creates PaymentIntent
    const created = await send(COMMANDS.paymentIntentCreate, {
      order_id: orderId,
      checkout_ref: checkoutRef,
      customer_id: 14,
      amount_minor: 2500000,
      currency: 'VND',
      payment_method: 'CARD',
      idempotency_key: 'create:' + checkoutRef
    });
    assert.equal(created.ok, true);
    assert.equal(created.data.status, 'REQUIRES_ACTION');

    // 4. Signed Stripe webhook via RabbitMQ command
    const nowSec = Math.floor(Date.now() / 1000);
    const rawBody = JSON.stringify({
      id: 'evt_rmq_' + randomUUID(),
      type: 'payment_intent.succeeded',
      data: {
        object: {
          id: created.data.provider_intent_id,
          amount: 2500000
        }
      }
    });
    const sig = signStripeWebhookPayload(rawBody, webhookSecret, nowSec);
    const wh = await send(COMMANDS.paymentWebhookAccept, { raw_body: rawBody, signature: sig });
    assert.equal(wh.ok, true);
    assert.equal(wh.data.outcome, 'APPLIED_SUCCEEDED');

    // 5. System triggers Refund
    const refunded = await send(COMMANDS.paymentRefundCreate, {
      order_id: orderId,
      reason: 'Cancelled before shipping in RMQ test',
      idempotency_key: 'refund:' + checkoutRef
    });
    assert.equal(refunded.ok, true);
    assert.equal(refunded.data.amount_minor, 2500000);

    // 6. Verify Outbox published both payment.succeeded.v1 and payment.refunded.v1
    let gotSucceeded = false;
    let gotRefunded = false;
    for (let i = 0; i < 40; i++) {
      while (true) {
        const msg = await ch.get(queue, { noAck: false });
        if (!msg) break;
        const env = JSON.parse(msg.content.toString());
        ch.ack(msg);
        if (env.payload?.order_id === orderId) {
          if (msg.fields.routingKey === EVENTS.paymentSucceeded) gotSucceeded = true;
          if (msg.fields.routingKey === EVENTS.paymentRefunded) gotRefunded = true;
        }
      }
      if (gotSucceeded && gotRefunded) break;
      await sleep(250);
    }
    assert.ok(gotSucceeded, 'Payment outbox should emit payment.succeeded.v1');
    assert.ok(gotRefunded, 'Payment outbox should emit payment.refunded.v1');
  } finally {
    if (proxy) await proxy.close().catch(() => {});
    child.kill('SIGTERM');
    await sleep(750);
    if (child.exitCode === null) child.kill('SIGKILL');
    await ch.close();
    await conn.close();
  }
});
