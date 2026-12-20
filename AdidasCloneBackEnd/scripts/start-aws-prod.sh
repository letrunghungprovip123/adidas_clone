#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT_DIR"

if [ ! -f ".env" ] || [ ! -f "infra/docker/.env.local" ]; then
  echo "ERROR: Missing .env or infra/docker/.env.local in $ROOT_DIR"
  echo "Please scp both files from your Mac first."
  exit 1
fi

# 1. Auto-detect public IPv4 -> free sslip.io HTTPS domain if API_DOMAIN not set
if ! grep -q '^API_DOMAIN=' infra/docker/.env.local 2>/dev/null; then
  PUBLIC_IP="$(curl -fsS https://checkip.amazonaws.com | tr -d '[:space:]')"
  API_DOMAIN="${PUBLIC_IP//./-}.sslip.io"
  echo "API_DOMAIN=${API_DOMAIN}" >> infra/docker/.env.local
  echo "[1/4] Auto-configured HTTPS domain: https://${API_DOMAIN}"
else
  API_DOMAIN="$(grep '^API_DOMAIN=' infra/docker/.env.local | tail -n1 | cut -d= -f2- | tr -d '[:space:]')"
  echo "[1/4] Using configured HTTPS domain: https://${API_DOMAIN}"
fi

# Ensure Vercel origins are allowed in CORS
VERCEL_ORIGINS="https://nike-commerce-storefront.vercel.app,https://nike-commerce-admin.vercel.app,http://localhost:3001,http://localhost:3002"
if grep -q '^V2_ALLOWED_ORIGINS=' .env; then
  sed -i "s|^V2_ALLOWED_ORIGINS=.*|V2_ALLOWED_ORIGINS=${VERCEL_ORIGINS}|" .env
else
  echo "V2_ALLOWED_ORIGINS=${VERCEL_ORIGINS}" >> .env
fi

# 2. Start RAM-optimized infrastructure containers (Postgres, RabbitMQ, Redis, ES 256m, Caddy HTTPS)
echo "[2/4] Starting production infrastructure containers..."
DOCKER_CMD="docker"
if ! docker ps >/dev/null 2>&1; then
  DOCKER_CMD="sudo docker"
fi

$DOCKER_CMD compose --env-file infra/docker/.env.local -f infra/docker/docker-compose.prod.yml up -d

echo "Waiting for PostgreSQL to become ready..."
for i in $(seq 1 30); do
  if $DOCKER_CMD exec nike-commerce-prod-postgres-1 pg_isready -U v2_local -d postgres >/dev/null 2>&1; then
    break
  fi
  sleep 2
done

# 3. Apply idempotent SQL migrations across all 7 isolated databases
echo "[3/4] Applying idempotent SQL migrations..."
$DOCKER_CMD exec -i nike-commerce-prod-postgres-1 psql -U v2_local -d postgres < infra/docker/10-create-databases.sql
$DOCKER_CMD exec -i nike-commerce-prod-postgres-1 psql -U v2_local -d identity_db < apps/identity-service/migrations/001_identity.sql
$DOCKER_CMD exec -i nike-commerce-prod-postgres-1 psql -U v2_local -d customer_db < apps/customer-service/migrations/001_customer.sql
$DOCKER_CMD exec -i nike-commerce-prod-postgres-1 psql -U v2_local -d customer_db < apps/customer-service/migrations/002_cart.sql
$DOCKER_CMD exec -i nike-commerce-prod-postgres-1 psql -U v2_local -d catalog_db < apps/catalog-service/migrations/001_catalog.sql
$DOCKER_CMD exec -i nike-commerce-prod-postgres-1 psql -U v2_local -d catalog_db < apps/catalog-service/migrations/002_catalog_sale_price.sql
$DOCKER_CMD exec -i nike-commerce-prod-postgres-1 psql -U v2_local -d inventory_db < apps/inventory-service/migrations/001_inventory.sql
$DOCKER_CMD exec -i nike-commerce-prod-postgres-1 psql -U v2_local -d inventory_db < apps/inventory-service/migrations/002_inventory_batches.sql
$DOCKER_CMD exec -i nike-commerce-prod-postgres-1 psql -U v2_local -d promotion_db < apps/promotion-service/migrations/001_promotion.sql
$DOCKER_CMD exec -i nike-commerce-prod-postgres-1 psql -U v2_local -d payment_db < apps/payment-service/migrations/001_payment.sql
$DOCKER_CMD exec -i nike-commerce-prod-postgres-1 psql -U v2_local -d order_db < apps/order-service/migrations/001_order.sql

# 4. Start all 12 NestJS services via PM2 (24/7 auto-restart)
echo "[4/4] Starting all 12 microservices under PM2..."
pm2 delete nike-commerce-backend >/dev/null 2>&1 || true
pm2 start ecosystem.config.cjs
pm2 save

echo ""
echo "============================================================"
echo "  ✅ BACKEND DEPLOYED!"
echo "  HTTPS API URL: https://${API_DOMAIN}"
echo "  Check logs:    pm2 logs nike-commerce-backend"
echo "  Check RAM:     free -h"
echo "============================================================"
