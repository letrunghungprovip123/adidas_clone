import { Logger } from '@nestjs/common';
import amqp from 'amqplib';
import type { ChannelModel, ConfirmChannel } from 'amqplib';
import { PaymentDatabase } from './database';

/**
 * At-least-once outbox publisher for `payment_outbox`.
 * Drains up to 100 pending events per batch in a loop using `FOR UPDATE SKIP LOCKED` and waits for RabbitMQ confirms.
 */
export class PaymentOutbox {
  private timer?: NodeJS.Timeout;
  private busy = false;
  private readonly log = new Logger(PaymentOutbox.name);

  private constructor(
    private readonly db: PaymentDatabase,
    private readonly conn: ChannelModel,
    private readonly ch: ConfirmChannel
  ) {}

  static async start(db: PaymentDatabase, uri: string) {
    const conn = await amqp.connect(uri);
    conn.on('error', err => {
      console.warn('[PaymentOutbox] amqp connection error:', err?.message || err);
    });
    const ch = await conn.createConfirmChannel();
    ch.on('error', err => {
      console.warn('[PaymentOutbox] amqp channel error:', err?.message || err);
    });
    await ch.assertExchange('commerce.events', 'topic', { durable: true });
    await ch.assertExchange('payment.dlx', 'direct', { durable: true });
    await ch.assertQueue('payment.commands.dlq', { durable: true });
    await ch.bindQueue('payment.commands.dlq', 'payment.dlx', 'payment.failed');
    const w = new PaymentOutbox(db, conn, ch);
    w.timer = setInterval(() => {
      void w.tick();
    }, 250);
    w.timer.unref();
    return w;
  }

  async tick() {
    if (this.busy) return;
    this.busy = true;
    try {
      while (true) {
        const count = await this.db.transaction(async c => {
          const r = await c.query<{ id: string; topic: string; envelope: unknown }>(
            `SELECT id, topic, envelope
             FROM payment_outbox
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
            await c.query('UPDATE payment_outbox SET published_at=clock_timestamp() WHERE id=$1', [row.id]);
          }
          return r.rowCount;
        });
        if (count === 0) break;
      }
    } catch {
      this.log.warn('Payment outbox publisher will retry');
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
