import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { Pool, type PoolClient, type QueryResultRow } from 'pg';

@Injectable()
export class PaymentDatabase implements OnModuleDestroy {
  readonly pool: Pool;

  constructor() {
    if (!process.env.V2_PAYMENT_DB_HOST || !process.env.V2_PAYMENT_DB_PASSWORD) {
      throw new Error('Payment DB credentials missing');
    }
    if (process.env.V2_PAYMENT_DB_NAME !== 'payment_db') {
      throw new Error('Payment service requires isolated payment_db');
    }
    this.pool = new Pool({
      host: process.env.V2_PAYMENT_DB_HOST,
      port: Number(process.env.V2_PAYMENT_DB_PORT || 5432),
      user: process.env.V2_PAYMENT_DB_USER || 'v2_local',
      password: process.env.V2_PAYMENT_DB_PASSWORD,
      database: 'payment_db',
      max: 10,
      connectionTimeoutMillis: 3000,
      idleTimeoutMillis: 30000,
      statement_timeout: 7500,
      query_timeout: 8000,
      application_name: 'adidas-v2-payment'
    });
    this.pool.on('error', e => console.error('payment database pool unavailable', e.message));
  }

  query<T extends QueryResultRow>(sql: string, args?: unknown[]) {
    return this.pool.query<T>(sql, args);
  }

  async transaction<T>(fn: (c: PoolClient) => Promise<T>): Promise<T> {
    const c = await this.pool.connect();
    try {
      await c.query('BEGIN');
      const r = await fn(c);
      await c.query('COMMIT');
      return r;
    } catch (e) {
      try {
        await c.query('ROLLBACK');
      } catch {
        // preserve original error
      }
      throw e;
    } finally {
      c.release();
    }
  }

  async ready() {
    await this.query('SELECT id FROM payment_intents LIMIT 1');
  }

  async onModuleDestroy() {
    await this.pool.end();
  }
}
