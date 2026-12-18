import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const envFiles = [
  resolve(root, '.env'),
  resolve(root, 'infra/docker/.env.local')
];

for (const envFile of envFiles) {
  if (!existsSync(envFile)) continue;
  const lines = readFileSync(envFile, 'utf8').split('\n');
  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const idx = line.indexOf('=');
    if (idx > 0) {
      const key = line.slice(0, idx).trim();
      const val = line.slice(idx + 1).trim();
      if (!process.env[key] && val !== '') process.env[key] = val;
    }
  }
}

const host = process.env.V2_CUSTOMER_DB_HOST || '127.0.0.1';
const port = Number(process.env.V2_CUSTOMER_DB_PORT || process.env.V2_POSTGRES_HOST_PORT || 5432);
const user = process.env.V2_CUSTOMER_DB_USER || 'v2_local';
const password = process.env.V2_CUSTOMER_DB_PASSWORD || process.env.V2_POSTGRES_PASSWORD;
const database = process.env.V2_CUSTOMER_DB_NAME || 'customer_db';

if (database !== 'customer_db' || !password) {
  throw new Error('Only isolated V2 customer_db allowed');
}

const pool = new pg.Pool({
  host,
  port,
  user,
  password,
  database,
  connectionTimeoutMillis: 3000
});

try {
  const sql = readFileSync(resolve(root, 'apps/customer-service/migrations/002_cart.sql'), 'utf8');
  await pool.query(sql);
  console.log('PASS Customer Cart migration (002_cart.sql)');
} catch (e) {
  console.error('Customer Cart migration failed:', e);
  process.exitCode = 1;
} finally {
  await pool.end();
}
