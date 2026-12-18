import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
if (
  process.env.V2_ORDER_DB_NAME !== 'order_db' ||
  !process.env.V2_ORDER_DB_HOST ||
  !process.env.V2_ORDER_DB_PASSWORD
) {
  throw new Error('Only isolated V2 order_db allowed');
}

const pool = new pg.Pool({
  host: process.env.V2_ORDER_DB_HOST,
  port: Number(process.env.V2_ORDER_DB_PORT || 5432),
  user: process.env.V2_ORDER_DB_USER || 'v2_local',
  password: process.env.V2_ORDER_DB_PASSWORD,
  database: 'order_db',
  connectionTimeoutMillis: 3000
});

try {
  const sql = readFileSync(resolve(root, 'apps/order-service/migrations/001_order.sql'), 'utf8');
  await pool.query(sql);
  const sql2 = readFileSync(resolve(root, 'apps/order-service/migrations/002_order_analytics_idx.sql'), 'utf8');
  await pool.query(sql2);
  const sql3 = readFileSync(resolve(root, 'apps/order-service/migrations/003_order_returns.sql'), 'utf8');
  await pool.query(sql3);
  const sql4 = readFileSync(resolve(root, 'apps/order-service/migrations/004_order_guest_returns.sql'), 'utf8');
  await pool.query(sql4);
  console.log('PASS Order migration');
} catch (e) {
  console.error(e);
  process.exitCode = 1;
} finally {
  await pool.end();
}
