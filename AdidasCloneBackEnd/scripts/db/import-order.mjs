import { spawnSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
if (
  process.env.V2_ORDER_DB_NAME !== 'order_db' ||
  !process.env.V2_ORDER_DB_HOST ||
  !process.env.V2_ORDER_DB_PASSWORD
) {
  throw new Error('Order importer only permits V2 order_db');
}

const parsed = spawnSync(process.execPath, [resolve(root, 'scripts/db/seed-order.mjs')], {
  cwd: root,
  encoding: 'utf8',
  maxBuffer: 2 * 1024 * 1024
});
if (parsed.status !== 0) {
  throw new Error('Order seed parser failed: ' + parsed.stderr);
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
  await pool.query(parsed.stdout);
  const r = await pool.query(`
    SELECT
      (SELECT count(*)::integer FROM orders WHERE is_legacy_seed = true) AS legacy_orders,
      (SELECT count(*)::integer FROM order_items WHERE order_id <= 25) AS legacy_items,
      (SELECT count(*)::integer FROM orders WHERE is_legacy_seed = true AND customer_id IS NULL) AS guest_orders
  `);
  const x = r.rows[0];
  if (x.legacy_orders !== 9 || x.legacy_items !== 13 || x.guest_orders !== 1) {
    throw new Error(`Order seed reconciliation mismatch: ${JSON.stringify(x)}`);
  }
  console.log('PASS Order seed: 9 legacy orders (1 guest) and 13 legacy order_items reconciled in integer minor units');
} catch (e) {
  console.error('Order import failed:', e.message);
  process.exitCode = 1;
} finally {
  await pool.end();
}
