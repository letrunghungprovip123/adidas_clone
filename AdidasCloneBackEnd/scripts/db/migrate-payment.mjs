import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
if (
  process.env.V2_PAYMENT_DB_NAME !== 'payment_db' ||
  !process.env.V2_PAYMENT_DB_HOST ||
  !process.env.V2_PAYMENT_DB_PASSWORD
) {
  throw new Error('Only isolated V2 payment_db allowed');
}

const pool = new pg.Pool({
  host: process.env.V2_PAYMENT_DB_HOST,
  port: Number(process.env.V2_PAYMENT_DB_PORT || 5432),
  user: process.env.V2_PAYMENT_DB_USER || 'v2_local',
  password: process.env.V2_PAYMENT_DB_PASSWORD,
  database: 'payment_db',
  connectionTimeoutMillis: 3000
});

try {
  const sql = readFileSync(resolve(root, 'apps/payment-service/migrations/001_payment.sql'), 'utf8');
  await pool.query(sql);
  console.log('PASS Payment migration');
} catch (e) {
  console.error(e);
  process.exitCode = 1;
} finally {
  await pool.end();
}
