import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { Pool, type PoolClient, type QueryResultRow } from 'pg';

@Injectable()
export class OrderDatabase implements OnModuleDestroy {
  readonly pool: Pool;

  constructor() {
    if (!process.env.V2_ORDER_DB_HOST || !process.env.V2_ORDER_DB_PASSWORD) {
      throw new Error('Order DB credentials missing');
    }
    if (process.env.V2_ORDER_DB_NAME !== 'order_db') {
      throw new Error('Order service requires isolated order_db');
    }
    this.pool = new Pool({
      host: process.env.V2_ORDER_DB_HOST,
      port: Number(process.env.V2_ORDER_DB_PORT || 5432),
      user: process.env.V2_ORDER_DB_USER || 'v2_local',
      password: process.env.V2_ORDER_DB_PASSWORD,
      database: 'order_db',
      max: 15,
      connectionTimeoutMillis: 3000,
      idleTimeoutMillis: 30000,
      statement_timeout: 8000,
      query_timeout: 8500,
      application_name: 'adidas-v2-order'
    });
    this.pool.on('error', e => console.error('order database pool unavailable', e.message));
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
    await this.query('SELECT id FROM orders LIMIT 1');
  }

  async onModuleDestroy() {
    await this.pool.end();
  }
}
