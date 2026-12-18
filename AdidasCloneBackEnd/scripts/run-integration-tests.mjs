import { spawn } from 'node:child_process';
import { readFileSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const envFile = resolve(root, 'infra/docker/.env.local');

// 1. Parse .env.local
function loadEnv() {
  const env = { ...process.env };
  if (existsSync(envFile)) {
    const lines = readFileSync(envFile, 'utf8').split('\n');
    for (const raw of lines) {
      const line = raw.trim();
      if (!line || line.startsWith('#')) continue;
      const idx = line.indexOf('=');
      if (idx > 0) {
        const key = line.slice(0, idx).trim();
        const val = line.slice(idx + 1).trim();
        if (!env[key]) env[key] = val;
      }
    }
  }

  const pgPass = env.V2_POSTGRES_PASSWORD || '';
  const pgPort = env.V2_POSTGRES_HOST_PORT || '5432';
  const rmqPort = env.V2_RABBITMQ_HOST_PORT || '5679';
  const rmqUser = env.V2_RABBITMQ_USER || 'v2_local_user';
  const rmqPass = env.V2_RABBITMQ_PASSWORD || '';

  const domains = ['INVENTORY', 'CATALOG', 'CUSTOMER', 'IDENTITY', 'PROMOTION', 'NOTIFICATION', 'PAYMENT', 'ORDER'];
  for (const d of domains) {
    if (!env[`V2_${d}_DB_HOST`]) env[`V2_${d}_DB_HOST`] = '127.0.0.1';
    if (!env[`V2_${d}_DB_PORT`]) env[`V2_${d}_DB_PORT`] = pgPort;
    if (!env[`V2_${d}_DB_USER`]) env[`V2_${d}_DB_USER`] = 'v2_local';
    if (!env[`V2_${d}_DB_PASSWORD`]) env[`V2_${d}_DB_PASSWORD`] = pgPass;
    if (!env[`V2_${d}_DB_NAME`]) env[`V2_${d}_DB_NAME`] = `${d.toLowerCase()}_db`;
    if (!env[`V2_${d}_RMQ_HOST`]) env[`V2_${d}_RMQ_HOST`] = '127.0.0.1';
    if (!env[`V2_${d}_RMQ_PORT`]) env[`V2_${d}_RMQ_PORT`] = rmqPort;
    if (!env[`V2_${d}_RMQ_USER`]) env[`V2_${d}_RMQ_USER`] = rmqUser;
    if (!env[`V2_${d}_RMQ_PASSWORD`]) env[`V2_${d}_RMQ_PASSWORD`] = rmqPass;
  }
  if (!env.V2_CUSTOMER_INTERNAL_TOKEN || env.V2_CUSTOMER_INTERNAL_TOKEN.length < 32) {
    env.V2_CUSTOMER_INTERNAL_TOKEN = 'ci-local-trusted-customer-internal-token-123456789';
  }
  if (!env.V2_PROMOTION_INTERNAL_TOKEN || env.V2_PROMOTION_INTERNAL_TOKEN.length < 32) {
    env.V2_PROMOTION_INTERNAL_TOKEN = 'ci-local-trusted-promotion-internal-token-123456789';
  }
  if (!env.V2_PAYMENT_INTERNAL_TOKEN || env.V2_PAYMENT_INTERNAL_TOKEN.length < 32) {
    env.V2_PAYMENT_INTERNAL_TOKEN = 'ci-local-trusted-payment-internal-token-123456789';
  }
  if (!env.V2_ORDER_INTERNAL_TOKEN || env.V2_ORDER_INTERNAL_TOKEN.length < 32) {
    env.V2_ORDER_INTERNAL_TOKEN = 'ci-local-trusted-order-internal-token-123456789';
  }
  if (!env.V2_CATALOG_ES_URL) env.V2_CATALOG_ES_URL = `http://127.0.0.1:${env.V2_ELASTICSEARCH_HOST_PORT || '9200'}`;
  return env;
}

const env = loadEnv();

function run(cmd, args) {
  return new Promise((res, rej) => {
    const child = spawn(cmd, args, { cwd: root, env, stdio: 'inherit' });
    child.on('close', code => {
      if (code === 0) res();
      else rej(new Error(`Command ${cmd} ${args.join(' ')} failed with code ${code}`));
    });
  });
}

const targets = process.argv.slice(2);
const suite = targets[0] || 'all';

async function main() {
  const steps = [];
  if (suite === 'inventory' || suite === 'all') {
    steps.push(['node', ['--test', 'tests/inventory.integration.mjs']]);
    steps.push(['node', ['--test', 'tests/inventory.rabbit.integration.mjs']]);
  }
  if (suite === 'catalog' || suite === 'all') {
    steps.push(['node', ['--test', 'tests/catalog.integration.mjs']]);
    steps.push(['node', ['--test', 'tests/catalog.rabbit.integration.mjs']]);
    steps.push(['node', ['--test', 'tests/catalog.search.integration.mjs']]);
  }
  if (suite === 'customer' || suite === 'all') {
    steps.push(['node', ['--test', 'tests/customer.integration.mjs']]);
    steps.push(['node', ['--test', 'tests/customer.rabbit.integration.mjs']]);
  }
  if (suite === 'identity' || suite === 'all') {
    steps.push(['node', ['--test', 'tests/identity.integration.mjs']]);
  }
  if (suite === 'notification' || suite === 'all') {
    steps.push(['node', ['--test', 'tests/notification.integration.mjs']]);
  }
  if (suite === 'promotion' || suite === 'all') {
    steps.push(['node', ['--test', 'tests/promotion.integration.mjs']]);
    steps.push(['node', ['--test', 'tests/promotion.rabbit.integration.mjs']]);
  }
  if (suite === 'shipping' || suite === 'all') {
    steps.push(['node', ['--test', 'tests/shipping.ghn.integration.mjs']]);
  }
  if (suite === 'payment' || suite === 'all') {
    steps.push(['node', ['--test', 'tests/payment.integration.mjs']]);
    steps.push(['node', ['--test', 'tests/payment.rabbit.integration.mjs']]);
  }
  if (suite === 'order' || suite === 'all') {
    steps.push(['node', ['--test', 'tests/order.integration.mjs']]);
    steps.push(['node', ['--test', 'tests/order.saga.rabbit.integration.mjs']]);
  }

  for (const [cmd, args] of steps) {
    console.log(`\n▶ Running: ${cmd} ${args.join(' ')}`);
    await run(cmd, args);
  }
  console.log('\n✅ All requested integration tests finished successfully!');
}

main().catch(err => {
  console.error('\n❌ Integration test failed:', err.message);
  process.exit(1);
});
