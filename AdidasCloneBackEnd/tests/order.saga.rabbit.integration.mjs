import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import pg from 'pg';
import { signStripeWebhookPayload } from '../dist/apps/payment-service/src/payment/payment.core.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const amqp = require('amqplib');
const { ClientProxyFactory, Transport } = require('@nestjs/microservices');
const { lastValueFrom, timeout } = require('rxjs');
const { COMMANDS, EVENTS } = require('../dist/libs/contracts/src/index.js');

const host = process.env.V2_ORDER_RMQ_HOST || '127.0.0.1';
const port = process.env.V2_ORDER_RMQ_PORT || process.env.V2_RABBITMQ_HOST_PORT || '5672';
const rmqUser = process.env.V2_ORDER_RMQ_USER || process.env.V2_RABBITMQ_USER || 'v2_local_user';
const rmqPass =
  process.env.V2_ORDER_RMQ_PASSWORD || process.env.V2_RABBITMQ_PASSWORD || 'ci-inventory-rabbit-password';
const url = `amqp://${encodeURIComponent(rmqUser)}:${encodeURIComponent(rmqPass)}@${host}:${port}`;

const dbHost = process.env.V2_ORDER_DB_HOST || '127.0.0.1';
const dbPort = process.env.V2_ORDER_DB_PORT || '5432';
const dbUser = process.env.V2_ORDER_DB_USER || 'v2_local';
const dbPass =
  process.env.V2_ORDER_DB_PASSWORD || process.env.V2_POSTGRES_PASSWORD || 'ci-inventory-only-password';

const customerToken =
  process.env.V2_CUSTOMER_INTERNAL_TOKEN || 'ci-local-trusted-customer-internal-token-123456789';
const promotionToken =
  process.env.V2_PROMOTION_INTERNAL_TOKEN || 'ci-local-trusted-promotion-internal-token-123456789';
const paymentToken =
  process.env.V2_PAYMENT_INTERNAL_TOKEN || 'ci-local-trusted-payment-internal-token-123456789';
const orderToken = process.env.V2_ORDER_INTERNAL_TOKEN || 'ci-local-trusted-order-internal-token-123456789';
const webhookSecret = 'whsec_saga_e2e_test_webhook_secret_0123456789';
const ghnWebhookSecret = 'ghn_saga_e2e_webhook_secret_0123456789';

function startService(name, scriptPath, httpPort, extraEnv) {
  const child = spawn(process.execPath, [scriptPath], {
    env: {
      ...process.env,
      PORT: String(httpPort),
      ...extraEnv
    },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  let logs = '';
  for (const s of [child.stdout, child.stderr]) {
    s.on('data', v => {
      logs += String(v);
      if (logs.length > 5000) logs = logs.slice(-5000);
    });
  }
  return { name, child, httpPort, getLogs: () => logs };
}

async function waitReady(proc) {
  for (let i = 0; i < 80; i++) {
    try {
      const r = await fetch(`http://127.0.0.1:${proc.httpPort}/health/ready`, {
        signal: AbortSignal.timeout(650)
      });
      if (r.ok) return;
    } catch {}
    if (proc.child.exitCode !== null) break;
    await sleep(250);
  }
  throw new Error(`${proc.name} failed to become ready on port ${proc.httpPort}: ${proc.getLogs()}`);
}

function makeClient(queue, dlxPrefix) {
  return ClientProxyFactory.create({
    transport: Transport.RMQ,
    options: {
      urls: [url],
      queue,
      queueOptions: {
        durable: true,
        arguments: {
          'x-dead-letter-exchange': `${dlxPrefix}.dlx`,
          'x-dead-letter-routing-key': `${dlxPrefix}.failed`
        }
      }
    }
  });
}

test('Order + Payment + Promotion + Customer + Inventory + Catalog E2E Saga over real PostgreSQL & RabbitMQ', async () => {
  // Ensure schemas and variant readiness in PostgreSQL before booting services
  const execSql = async (database, sql) => {
    const pool = new pg.Pool({
      host: dbHost,
      port: Number(dbPort),
      user: dbUser,
      password: dbPass,
      database
    });
    try {
      await pool.query(sql);
    } finally {
      await pool.end();
    }
  };
  await execSql('payment_db', readFileSync(resolve(root, 'apps/payment-service/migrations/001_payment.sql'), 'utf8'));
  await execSql('order_db', readFileSync(resolve(root, 'apps/order-service/migrations/001_order.sql'), 'utf8'));
  await execSql(
    'catalog_db',
    "UPDATE catalog_variants SET inventory_sync_status='SYNCED', status='ACTIVE' WHERE id=1; UPDATE catalog_products SET status='PUBLISHED' WHERE id=1;"
  );
  await execSql(
    'inventory_db',
    "UPDATE inventory_stock SET status='ACTIVE', on_hand_qty=GREATEST(on_hand_qty, reserved_qty + 50) WHERE variant_id=1;"
  );

  const conn = await amqp.connect(url);
  const ch = await conn.createChannel();
  await ch.assertExchange('commerce.events', 'topic', { durable: true });
  const { queue: evtQueue } = await ch.assertQueue('', { exclusive: true, autoDelete: true });
  await ch.bindQueue(evtQueue, 'commerce.events', EVENTS.orderConfirmed);
  await ch.bindQueue(evtQueue, 'commerce.events', EVENTS.orderDelivered);
  await ch.bindQueue(evtQueue, 'commerce.events', EVENTS.orderCancelled);

  const procs = [
    startService('catalog', 'dist/apps/catalog-service/src/main.js', 4103, {
      V2_CATALOG_ENABLED: 'true',
      V2_CATALOG_RMQ_ENABLED: 'true',
      V2_CATALOG_DB_HOST: dbHost,
      V2_CATALOG_DB_PORT: dbPort,
      V2_CATALOG_DB_USER: dbUser,
      V2_CATALOG_DB_PASSWORD: dbPass,
      V2_CATALOG_DB_NAME: 'catalog_db',
      V2_CATALOG_RMQ_HOST: host,
      V2_CATALOG_RMQ_PORT: port,
      V2_CATALOG_RMQ_USER: rmqUser,
      V2_CATALOG_RMQ_PASSWORD: rmqPass
    }),
    startService('inventory', 'dist/apps/inventory-service/src/main.js', 4104, {
      V2_INVENTORY_ENABLED: 'true',
      V2_INVENTORY_RMQ_ENABLED: 'true',
      V2_INVENTORY_DB_HOST: dbHost,
      V2_INVENTORY_DB_PORT: dbPort,
      V2_INVENTORY_DB_USER: dbUser,
      V2_INVENTORY_DB_PASSWORD: dbPass,
      V2_INVENTORY_DB_NAME: 'inventory_db',
      V2_INVENTORY_RMQ_HOST: host,
      V2_INVENTORY_RMQ_PORT: port,
      V2_INVENTORY_RMQ_USER: rmqUser,
      V2_INVENTORY_RMQ_PASSWORD: rmqPass
    }),
    startService('customer', 'dist/apps/customer-service/src/main.js', 4102, {
      V2_CUSTOMER_ENABLED: 'true',
      V2_CUSTOMER_RMQ_ENABLED: 'true',
      V2_CUSTOMER_REWARDS_ENABLED: 'true',
      V2_CUSTOMER_DB_HOST: dbHost,
      V2_CUSTOMER_DB_PORT: dbPort,
      V2_CUSTOMER_DB_USER: dbUser,
      V2_CUSTOMER_DB_PASSWORD: dbPass,
      V2_CUSTOMER_DB_NAME: 'customer_db',
      V2_CUSTOMER_RMQ_HOST: host,
      V2_CUSTOMER_RMQ_PORT: port,
      V2_CUSTOMER_RMQ_USER: rmqUser,
      V2_CUSTOMER_RMQ_PASSWORD: rmqPass,
      V2_CUSTOMER_INTERNAL_TOKEN: customerToken
    }),
    startService('promotion', 'dist/apps/promotion-service/src/main.js', 4107, {
      V2_PROMOTION_ENABLED: 'true',
      V2_PROMOTION_RMQ_ENABLED: 'true',
      V2_PROMOTION_DB_HOST: dbHost,
      V2_PROMOTION_DB_PORT: dbPort,
      V2_PROMOTION_DB_USER: dbUser,
      V2_PROMOTION_DB_PASSWORD: dbPass,
      V2_PROMOTION_DB_NAME: 'promotion_db',
      V2_PROMOTION_RMQ_HOST: host,
      V2_PROMOTION_RMQ_PORT: port,
      V2_PROMOTION_RMQ_USER: rmqUser,
      V2_PROMOTION_RMQ_PASSWORD: rmqPass,
      V2_PROMOTION_INTERNAL_TOKEN: promotionToken
    }),
    startService('payment', 'dist/apps/payment-service/src/main.js', 4106, {
      V2_PAYMENT_ENABLED: 'true',
      V2_PAYMENT_RMQ_ENABLED: 'true',
      V2_PAYMENT_DB_HOST: dbHost,
      V2_PAYMENT_DB_PORT: dbPort,
      V2_PAYMENT_DB_USER: dbUser,
      V2_PAYMENT_DB_PASSWORD: dbPass,
      V2_PAYMENT_DB_NAME: 'payment_db',
      V2_PAYMENT_RMQ_HOST: host,
      V2_PAYMENT_RMQ_PORT: port,
      V2_PAYMENT_RMQ_USER: rmqUser,
      V2_PAYMENT_RMQ_PASSWORD: rmqPass,
      V2_PAYMENT_INTERNAL_TOKEN: paymentToken,
      V2_STRIPE_WEBHOOK_SECRET: webhookSecret
    }),
    startService('order', 'dist/apps/order-service/src/main.js', 4105, {
      V2_ORDER_ENABLED: 'true',
      V2_ORDER_RMQ_ENABLED: 'true',
      V2_ORDER_DB_HOST: dbHost,
      V2_ORDER_DB_PORT: dbPort,
      V2_ORDER_DB_USER: dbUser,
      V2_ORDER_DB_PASSWORD: dbPass,
      V2_ORDER_DB_NAME: 'order_db',
      V2_ORDER_RMQ_HOST: host,
      V2_ORDER_RMQ_PORT: port,
      V2_ORDER_RMQ_USER: rmqUser,
      V2_ORDER_RMQ_PASSWORD: rmqPass,
      V2_ORDER_INTERNAL_TOKEN: orderToken,
      V2_CUSTOMER_INTERNAL_TOKEN: customerToken,
      V2_PROMOTION_INTERNAL_TOKEN: promotionToken,
      V2_PAYMENT_INTERNAL_TOKEN: paymentToken,
      V2_GHN_WEBHOOK_SECRET: ghnWebhookSecret
    })
  ];

  let orderProxy;
  let promoProxy;
  let paymentProxy;
  let customerProxy;

  try {
    await Promise.all(procs.map(waitReady));

    orderProxy = makeClient('order.commands.q', 'order');
    promoProxy = makeClient('promotion.commands.q', 'promotion');
    paymentProxy = makeClient('payment.commands.q', 'payment');
    customerProxy = makeClient('customer.commands.q', 'customer');
    await Promise.all([
      orderProxy.connect(),
      promoProxy.connect(),
      paymentProxy.connect(),
      customerProxy.connect()
    ]);

    const send = (proxy, cmd, payload, secret, actor = { kind: 'system' }) =>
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
          .pipe(timeout(10000))
      );

    // 1. Create a fresh active coupon in promotion-service
    const couponCode = 'SAGA' + randomUUID().replace(/-/g, '').slice(0, 8).toUpperCase();
    const createdCoupon = await send(
      promoProxy,
      COMMANDS.promotionCouponCreate,
      {
        data: {
          code: couponCode,
          discount_type: 'FIXED',
          fixed_amount_minor: 50000,
          min_order_minor: 500000,
          usage_limit: 10,
          per_customer_limit: 2
        },
        idempotency_key: randomUUID()
      },
      promotionToken,
      { kind: 'admin', subject_id: '3' }
    );
    assert.equal(createdCoupon.ok, true);

    // 2. Provision a dedicated E2E customer with 5,000 loyalty points and a saved shipping address
    const sagaCustomerId = 1500000000 + Math.floor(Math.random() * 10000000);
    const ensured = await send(
      customerProxy,
      COMMANDS.customerProfileEnsure,
      { customer_id: sagaCustomerId, idempotency_key: randomUUID() },
      customerToken
    );
    assert.equal(ensured.ok, true, JSON.stringify(ensured));

    const credited = await send(
      customerProxy,
      COMMANDS.customerLoyaltyAdjust,
      {
        customer_id: sagaCustomerId,
        delta_points: 5000,
        source_type: 'ORDER',
        source_ref: 'saga-seed:' + sagaCustomerId,
        idempotency_key: randomUUID(),
        reason: 'E2E Saga test opening balance'
      },
      customerToken
    );
    assert.equal(credited.ok, true, JSON.stringify(credited));

    const createdAddr = await send(
      customerProxy,
      COMMANDS.customerAddressCreate,
      {
        customer_id: sagaCustomerId,
        data: {
          receiver_name: 'Đặng Thị K',
          phone: '0967123456',
          address_line: '56 Võ Văn Kiệt',
          city: 'TP.HCM',
          district: 'Quận 5',
          is_default: true
        },
        idempotency_key: randomUUID()
      },
      customerToken,
      { kind: 'customer', subject_id: String(sagaCustomerId) }
    );
    assert.equal(createdAddr.ok, true, JSON.stringify(createdAddr));
    const sagaAddressId = Number(createdAddr.data.id);

    const beforeBal = await send(
      customerProxy,
      COMMANDS.customerLoyaltyBalanceGet,
      { customer_id: sagaCustomerId },
      customerToken,
      { kind: 'customer', subject_id: String(sagaCustomerId) }
    );
    assert.equal(beforeBal.ok, true);
    const startPoints = Number(beforeBal.data.available_points);
    assert.equal(startPoints, 5000);

    // 3. Create CARD checkout via Order RMQ command (Customer, Variant 1, Coupon, 1000 Loyalty Points)
    const checkoutKey = 'e2e-saga-' + randomUUID();
    const createdOrder = await send(
      orderProxy,
      COMMANDS.orderCheckoutCreate,
      {
        idempotency_key: checkoutKey,
        customer_id: sagaCustomerId,
        contact_email: 'dangthik@example.com',
        items: [{ variant_id: 1, quantity: 1 }],
        coupon_code: couponCode,
        points_to_use: 1000,
        payment_method: 'CARD',
        shipping_address_id: sagaAddressId,
        shipping_address: {
          receiver_name: 'Đặng Thị K',
          phone: '0967123456',
          address_line: '56 Võ Văn Kiệt',
          city: 'TP.HCM',
          district: 'Quận 5',
          to_district_id: 1442,
          to_ward_code: '20101'
        }
      },
      orderToken,
      { kind: 'customer', subject_id: String(sagaCustomerId) }
    );
    assert.equal(createdOrder.ok, true, JSON.stringify(createdOrder));
    const order = createdOrder.data;
    assert.equal(order.status, 'PENDING_PAYMENT');
    // Product 1 (Adidas UltraBoost 22) is 3,500,000 VND. Discount 50,000, Loyalty 1,000, Free-ship 0 => Payable 3,449,000
    assert.equal(order.subtotal_minor, 3500000);
    assert.equal(order.discount_minor, 50000);
    assert.equal(order.loyalty_discount_minor, 1000);
    assert.equal(order.shipping_fee_minor, 0);
    assert.equal(order.payable_minor, 3449000);
    assert.ok(order.provider_intent_id);

    // 4. Deliver signed Stripe webhook to payment-service -> payment.succeeded.v1 -> Order auto-confirms!
    const nowSec = Math.floor(Date.now() / 1000);
    const rawWebhook = JSON.stringify({
      id: 'evt_saga_' + randomUUID(),
      type: 'payment_intent.succeeded',
      data: {
        object: {
          id: order.provider_intent_id,
          amount: 3449000
        }
      }
    });
    const sig = signStripeWebhookPayload(rawWebhook, webhookSecret, nowSec);
    const whRes = await send(paymentProxy, COMMANDS.paymentWebhookAccept, {
      raw_body: rawWebhook,
      signature: sig
    }, paymentToken);
    assert.equal(whRes.ok, true);

    // Poll until Order transitions to CONFIRMED via RabbitMQ event
    let confirmedOrder = null;
    for (let i = 0; i < 40; i++) {
      const g = await send(orderProxy, COMMANDS.orderGet, { order_id: order.id }, orderToken);
      if (g.ok && g.data.status === 'CONFIRMED') {
        confirmedOrder = g.data;
        break;
      }
      await sleep(250);
    }
    assert.ok(confirmedOrder, 'Order should transition to CONFIRMED after payment.succeeded.v1');
    assert.equal(confirmedOrder.inventory_hold_status, 'COMMITTED');
    assert.equal(confirmedOrder.promotion_hold_status, 'COMMITTED');
    assert.equal(confirmedOrder.loyalty_hold_status, 'COMMITTED');
    assert.ok(confirmedOrder.tracking_number, 'GHN tracking number assigned upon confirmation');

    // 5. Deliver GHN webhook (`delivered`) -> Order transitions to DELIVERED and awards Loyalty Earn points in customer_db!
    for (const st of ['picked', 'transporting', 'delivered']) {
      const shipWh = await send(
        orderProxy,
        COMMANDS.orderShippingWebhookAccept,
        {
          secret: ghnWebhookSecret,
          body: {
            OrderCode: confirmedOrder.tracking_number,
            ClientOrderCode: confirmedOrder.checkout_ref,
            Status: st,
            Time: new Date().toISOString()
          }
        },
        orderToken
      );
      assert.equal(shipWh.ok, true);
    }

    const deliveredOrder = await send(orderProxy, COMMANDS.orderGet, { order_id: order.id }, orderToken);
    assert.equal(deliveredOrder.ok, true);
    assert.equal(deliveredOrder.data.status, 'DELIVERED');
    assert.equal(deliveredOrder.data.loyalty_earn_status, 'AWARDED');
    // Net merchandise: 3,500,000 - 50,000 - 1,000 = 3,449,000 -> 1% earn = 34,490 points
    assert.equal(deliveredOrder.data.loyalty_points_earned, 34490);

    const afterBal = await send(
      customerProxy,
      COMMANDS.customerLoyaltyBalanceGet,
      { customer_id: sagaCustomerId },
      customerToken,
      { kind: 'customer', subject_id: String(sagaCustomerId) }
    );
    assert.equal(afterBal.ok, true);
    assert.equal(Number(afterBal.data.available_points), startPoints - 1000 + 34490);
  } finally {
    for (const p of [orderProxy, promoProxy, paymentProxy, customerProxy]) {
      if (p) await p.close().catch(() => {});
    }
    for (const proc of procs) {
      proc.child.kill('SIGTERM');
    }
    await sleep(750);
    for (const proc of procs) {
      if (proc.child.exitCode === null) proc.child.kill('SIGKILL');
    }
    await ch.close();
    await conn.close();
  }
});
