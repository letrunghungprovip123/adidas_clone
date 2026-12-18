import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import amqp from 'amqplib';
import type { ChannelModel, ConfirmChannel, ConsumeMessage } from 'amqplib';
import { CONSUMER_QUEUES, EVENTS } from '../../../../libs/contracts/src';
import { OrderDatabase } from './database';
import { OrderDomainService } from './order.domain.service';

@Injectable()
export class OrderExpiryWorker implements OnModuleInit, OnModuleDestroy {
  private timer?: NodeJS.Timeout;
  private busy = false;
  private readonly log = new Logger(OrderExpiryWorker.name);

  constructor(private readonly svc: OrderDomainService) {}

  onModuleInit() {
    if (process.env.V2_ORDER_ENABLED !== 'true') return;
    this.timer = setInterval(() => {
      void this.tick();
    }, 5000);
    this.timer.unref();
  }

  private async tick() {
    if (this.busy) return;
    this.busy = true;
    try {
      await this.svc.expirePendingOrders(20);
    } catch {
      this.log.warn('Order expiry sweep will retry');
    } finally {
      this.busy = false;
    }
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }
}

/**
 * Transactional Outbox publisher + Payment event consumer (`order.payment-events.q`).
 * - Publishes `order.confirmed.v1`, `order.shipped.v1`, `order.delivered.v1`, `order.cancelled.v1`, `order.expired.v1`
 *   to `commerce.events` with publisher confirms.
 * - Consumes `payment.succeeded.v1` and `payment.canceled.v1` with manual ACK and `order_inbox` idempotency.
 */
export class OrderBrokerWorkers {
  private timer?: NodeJS.Timeout;
  private busy = false;
  private readonly log = new Logger(OrderBrokerWorkers.name);

  private constructor(
    private readonly db: OrderDatabase,
    private readonly svc: OrderDomainService,
    private readonly conn: ChannelModel,
    private readonly ch: ConfirmChannel
  ) {}

  static async start(db: OrderDatabase, svc: OrderDomainService, uri: string) {
    const conn = await amqp.connect(uri);
    conn.on('error', err => { console.warn('[OrderBrokerWorkers] conn error:', err?.message || err); });
    const ch = await conn.createConfirmChannel();
    ch.on('error', err => { console.warn('[OrderBrokerWorkers] ch error:', err?.message || err); });
    await ch.assertExchange('commerce.events', 'topic', { durable: true });
    await ch.assertExchange('order.dlx', 'direct', { durable: true });
    await ch.assertQueue('order.commands.dlq', { durable: true });
    await ch.bindQueue('order.commands.dlq', 'order.dlx', 'order.failed');

    await ch.assertQueue('order.payment-events.dlq', { durable: true });
    await ch.bindQueue('order.payment-events.dlq', 'order.dlx', 'order.payment-event.failed');

    await ch.assertQueue(CONSUMER_QUEUES.orderPayment, {
      durable: true,
      arguments: {
        'x-dead-letter-exchange': 'order.dlx',
        'x-dead-letter-routing-key': 'order.payment-event.failed'
      }
    });
    await ch.bindQueue(CONSUMER_QUEUES.orderPayment, 'commerce.events', EVENTS.paymentSucceeded);
    await ch.bindQueue(CONSUMER_QUEUES.orderPayment, 'commerce.events', EVENTS.paymentCanceled);
    await ch.prefetch(10);

    const w = new OrderBrokerWorkers(db, svc, conn, ch);
    await ch.consume(
      CONSUMER_QUEUES.orderPayment,
      (msg: ConsumeMessage | null) => {
        if (msg) void w.onPaymentEvent(msg);
      },
      { noAck: false }
    );

    w.timer = setInterval(() => {
      void w.tickOutbox();
    }, 250);
    w.timer.unref();
    return w;
  }

  private async onPaymentEvent(msg: ConsumeMessage) {
    try {
      const env = JSON.parse(msg.content.toString()) as {
        message_id?: string;
        payload?: Record<string, unknown>;
      };
      const topic = msg.fields.routingKey;
      const messageId = env.message_id || msg.properties.messageId || '';
      if (!messageId || !env.payload) {
        this.ch.nack(msg, false, false);
        return;
      }
      await this.svc.handlePaymentEvent(topic, messageId, env.payload);
      this.ch.ack(msg);
      // Immediately flush outbox so order.confirmed.v1 is published without delay
      await this.tickOutbox();
    } catch (e) {
      this.log.error(`Failed processing payment event on ${msg.fields.routingKey}: ${(e as Error).message}`);
      this.ch.nack(msg, false, false);
    }
  }

  async tickOutbox() {
    if (this.busy) return;
    this.busy = true;
    try {
      while (true) {
        const count = await this.db.transaction(async c => {
          const r = await c.query<{ id: string; topic: string; envelope: unknown }>(
            `SELECT id, topic, envelope
             FROM order_outbox
             WHERE published_at IS NULL
             ORDER BY created_at, id
             LIMIT 100
             FOR UPDATE SKIP LOCKED`
          );
          if (!r.rowCount) return 0;
          for (const row of r.rows) {
            this.ch.publish('commerce.events', row.topic, Buffer.from(JSON.stringify(row.envelope)), {
              persistent: true,
              contentType: 'application/json',
              messageId: row.id
            });
          }
          await this.ch.waitForConfirms();
          for (const row of r.rows) {
            await c.query('UPDATE order_outbox SET published_at=clock_timestamp() WHERE id=$1', [row.id]);
          }
          return r.rowCount;
        });
        if (count === 0) break;
      }
    } catch {
      this.log.warn('Order outbox publisher will retry');
    } finally {
      this.busy = false;
    }
  }

  async close() {
    if (this.timer) clearInterval(this.timer);
    await this.ch.close();
    await this.conn.close();
  }
}
