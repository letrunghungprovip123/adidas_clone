import { spawn } from 'node:child_process';
import { readFileSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
// Standard 12-Factor precedence: process.env > root `.env` > legacy `infra/docker/.env.local`
const envFiles = [
  resolve(root, '.env'),
  resolve(root, 'infra/docker/.env.local')
];

function loadEnv() {
  const env = { ...process.env };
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
        if (!env[key] && val !== '') env[key] = val;
      }
    }
  }

  const pgPass = env.V2_POSTGRES_PASSWORD || '';
  const pgPort = env.V2_POSTGRES_HOST_PORT || '5432';
  const rmqPort = env.V2_RABBITMQ_HOST_PORT || '5679';
  const rmqUser = env.V2_RABBITMQ_USER || 'v2_local_user';
  const rmqPass = env.V2_RABBITMQ_PASSWORD || '';

  const domains = [
    'INVENTORY',
    'CATALOG',
    'CUSTOMER',
    'IDENTITY',
    'PROMOTION',
    'NOTIFICATION',
    'PAYMENT',
    'ORDER'
  ];

  for (const d of domains) {
    env[`V2_${d}_ENABLED`] = 'true';
    env[`V2_${d}_RMQ_ENABLED`] = 'true';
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
  env.V2_CATALOG_WRITES_ENABLED = 'true';
  if (!env.V2_CATALOG_WRITE_TOKEN || env.V2_CATALOG_WRITE_TOKEN.length < 24) {
    env.V2_CATALOG_WRITE_TOKEN = 'ci-local-trusted-catalog-write-token-123456789';
  }
  if (!env.V2_CATALOG_ES_URL) {
    env.V2_CATALOG_ES_URL = `http://127.0.0.1:${env.V2_ELASTICSEARCH_HOST_PORT || '9200'}`;
  }
  if (!env.V2_NOTIFICATION_SMTP_HOST) env.V2_NOTIFICATION_SMTP_HOST = '127.0.0.1';
  if (!env.V2_NOTIFICATION_SMTP_PORT) env.V2_NOTIFICATION_SMTP_PORT = '1025';
  if (!env.V2_NOTIFICATION_EMAIL_FROM) env.V2_NOTIFICATION_EMAIL_FROM = 'noreply@adidas.local';
  if (!env.V2_NOTIFICATION_SMTP_DRY_RUN && !env.V2_NOTIFICATION_SMTP_PASSWORD) {
    env.V2_NOTIFICATION_SMTP_DRY_RUN = 'true';
  }

  if (!env.V2_IDENTITY_INTERNAL_TOKEN && env.V2_CUSTOMER_INTERNAL_TOKEN) {
    env.V2_IDENTITY_INTERNAL_TOKEN = env.V2_CUSTOMER_INTERNAL_TOKEN;
  }
  if (!env.V2_INVENTORY_INTERNAL_TOKEN && env.V2_CATALOG_WRITE_TOKEN) {
    env.V2_INVENTORY_INTERNAL_TOKEN = env.V2_CATALOG_WRITE_TOKEN;
  }

  env.V2_CUSTOMER_REWARDS_ENABLED = 'true';
  env.V2_SHIPPING_FREE_THRESHOLD_VND = env.V2_SHIPPING_FREE_THRESHOLD_VND || '5000000';
  if (!env.V2_GHN_ENV) env.V2_GHN_ENV = 'sandbox';
  if (!env.V2_GHN_DRY_RUN) env.V2_GHN_DRY_RUN = 'true';
  if (!env.V2_GHN_FROM_DISTRICT_ID) env.V2_GHN_FROM_DISTRICT_ID = '1442';
  if (!env.V2_GHN_FROM_WARD_CODE) env.V2_GHN_FROM_WARD_CODE = '20101';
  if (!env.V2_SHIPPING_PROVIDER) env.V2_SHIPPING_PROVIDER = 'ghn';
  if (!env.V2_ORDER_SHIPPING_ENABLED) env.V2_ORDER_SHIPPING_ENABLED = 'true';

  // gRPC Mesh configuration
  env.V2_CATALOG_GRPC_ENABLED = 'true';
  env.V2_CATALOG_GRPC_PORT = '50053';
  env.V2_CATALOG_GRPC_HOST = '127.0.0.1';

  env.V2_CUSTOMER_GRPC_ENABLED = 'true';
  env.V2_CUSTOMER_GRPC_PORT = '50052';
  env.V2_CUSTOMER_GRPC_HOST = '127.0.0.1';

  env.V2_INVENTORY_GRPC_ENABLED = 'true';
  env.V2_INVENTORY_GRPC_PORT = '50054';
  env.V2_INVENTORY_GRPC_HOST = '127.0.0.1';

  env.V2_ORDER_GRPC_ENABLED = 'true';
  env.V2_ORDER_GRPC_PORT = '50055';
  env.V2_ORDER_GRPC_HOST = '127.0.0.1';
  env.V2_ORDER_SAGA_USE_GRPC = 'true';

  env.V2_PAYMENT_GRPC_ENABLED = 'true';
  env.V2_PAYMENT_GRPC_PORT = '50056';
  env.V2_PAYMENT_GRPC_HOST = '127.0.0.1';

  env.V2_PROMOTION_GRPC_ENABLED = 'true';
  env.V2_PROMOTION_GRPC_PORT = '50057';
  env.V2_PROMOTION_GRPC_HOST = '127.0.0.1';

  // Redis configuration for local dev
  if (!env.REDIS_HOST) env.REDIS_HOST = '127.0.0.1';
  if (!env.REDIS_PORT) env.REDIS_PORT = '6379';
  if (!env.V2_REDIS_HOST) env.V2_REDIS_HOST = env.REDIS_HOST;
  if (!env.V2_REDIS_PORT) env.V2_REDIS_PORT = env.REDIS_PORT;

  // Identity JWKS & Edge Proxy upstream configuration
  if (!env.V2_IDENTITY_SERVICE_URL) env.V2_IDENTITY_SERVICE_URL = 'http://127.0.0.1:4101';
  if (!env.V2_STOREFRONT_BFF_URL) env.V2_STOREFRONT_BFF_URL = 'http://127.0.0.1:4301';
  if (!env.V2_ADMIN_BFF_URL) env.V2_ADMIN_BFF_URL = 'http://127.0.0.1:4302';
  if (!env.V2_AI_ASSISTANT_URL) env.V2_AI_ASSISTANT_URL = 'http://127.0.0.1:4109';

  return env;
}

const env = loadEnv();

const services = [
  { name: 'identity-service', script: 'dist/apps/identity-service/src/main.js', port: '4101' },
  { name: 'customer-service', script: 'dist/apps/customer-service/src/main.js', port: '4102' },
  { name: 'catalog-service', script: 'dist/apps/catalog-service/src/main.js', port: '4103' },
  { name: 'inventory-service', script: 'dist/apps/inventory-service/src/main.js', port: '4104' },
  { name: 'order-service', script: 'dist/apps/order-service/src/main.js', port: '4105' },
  { name: 'payment-service', script: 'dist/apps/payment-service/src/main.js', port: '4106' },
  { name: 'promotion-service', script: 'dist/apps/promotion-service/src/main.js', port: '4107' },
  { name: 'notification-service', script: 'dist/apps/notification-service/src/main.js', port: '4108' },
  { name: 'ai-assistant-service', script: 'dist/apps/ai-assistant-service/src/main.js', port: '4109' },
  { name: 'storefront-bff', script: 'dist/apps/storefront-bff/src/main.js', port: '4301' },
  { name: 'admin-bff', script: 'dist/apps/admin-bff/src/main.js', port: '4302' },
];

if (env.V2_EDGE_EXTERNAL !== 'true') {
  services.push({
    name: 'local-edge-proxy',
    script: 'scripts/local-edge-proxy.mjs',
    port: env.V2_EDGE_PORT || '4300'
  });
}

const children = [];
let shuttingDown = false;

console.log('🚀 Starting Nike Commerce Backend Services, BFFs & Edge Proxy...');

function spawnService(svc) {
  if (shuttingDown) return;
  const svcEnv = { ...env, PORT: svc.port, V2_SERVICE_NAME: svc.name };
  const p = spawn('node', [svc.script], { cwd: root, env: svcEnv, stdio: ['ignore', 'pipe', 'pipe'] });
  const entry = { name: svc.name, proc: p };
  children.push(entry);

  p.stdout.on('data', data => {
    const text = data.toString().trim();
    if (text) {
      console.log(`[${svc.name}] ${text}`);
    }
  });

  p.stderr.on('data', data => {
    const text = data.toString().trim();
    if (text) console.error(`[${svc.name} ERR] ${text}`);
  });

  p.on('exit', code => {
    const idx = children.indexOf(entry);
    if (idx >= 0) children.splice(idx, 1);
    if (!shuttingDown) {
      console.log(`⚠️ [${svc.name}] exited with code ${code}. Restarting in 2s...`);
      setTimeout(() => spawnService(svc), 2000);
    }
  });
}

for (const svc of services) {
  spawnService(svc);
}

process.on('SIGINT', () => {
  shuttingDown = true;
  console.log('\n🛑 Shutting down backend services...');
  for (const c of children) {
    c.proc.kill('SIGTERM');
  }
  process.exit(0);
});

process.on('SIGTERM', () => {
  shuttingDown = true;
  for (const c of children) {
    c.proc.kill('SIGTERM');
  }
  process.exit(0);
});
