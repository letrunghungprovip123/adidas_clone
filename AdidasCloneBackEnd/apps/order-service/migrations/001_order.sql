-- Phase 9: Isolated V2 Order, Checkout Saga, GHN Shipping & Loyalty Earn schema (order_db only)
BEGIN;

CREATE TABLE IF NOT EXISTS orders (
  id BIGINT PRIMARY KEY,
  checkout_ref VARCHAR(120) NOT NULL UNIQUE,
  idempotency_key VARCHAR(180) NOT NULL UNIQUE,
  request_hash CHAR(64) NOT NULL,
  customer_id BIGINT,
  contact_email VARCHAR(200) NOT NULL,
  currency CHAR(3) NOT NULL DEFAULT 'VND',
  subtotal_minor BIGINT NOT NULL CHECK (subtotal_minor >= 0),
  discount_minor BIGINT NOT NULL DEFAULT 0 CHECK (discount_minor >= 0 AND discount_minor <= subtotal_minor),
  loyalty_points_used INTEGER NOT NULL DEFAULT 0 CHECK (loyalty_points_used >= 0),
  loyalty_discount_minor BIGINT NOT NULL DEFAULT 0 CHECK (loyalty_discount_minor >= 0),
  shipping_fee_minor BIGINT NOT NULL DEFAULT 0 CHECK (shipping_fee_minor >= 0),
  carrier_fee_minor BIGINT NOT NULL DEFAULT 0 CHECK (carrier_fee_minor >= 0),
  free_shipping_applied BOOLEAN NOT NULL DEFAULT false,
  payable_minor BIGINT NOT NULL CHECK (payable_minor >= 0),
  coupon_code VARCHAR(50),
  coupon_id BIGINT,
  payment_method VARCHAR(20) NOT NULL DEFAULT 'CARD' CHECK (payment_method IN ('CARD', 'COD')),
  status VARCHAR(32) NOT NULL CHECK (
    status IN ('PENDING_PAYMENT', 'FINALIZING', 'CONFIRMED', 'PACKED', 'SHIPPED', 'DELIVERED', 'CANCELLED', 'EXPIRED')
  ),
  saga_status VARCHAR(32) NOT NULL CHECK (
    saga_status IN ('HOLDING', 'AWAITING_PAYMENT', 'FINALIZING', 'COMPLETED', 'COMPENSATED', 'REFUNDED')
  ),
  inventory_reservation_id UUID,
  inventory_hold_status VARCHAR(24) NOT NULL DEFAULT 'NONE' CHECK (
    inventory_hold_status IN ('NONE', 'ACTIVE', 'COMMITTED', 'RELEASED')
  ),
  promotion_hold_id UUID,
  promotion_hold_status VARCHAR(24) NOT NULL DEFAULT 'NONE' CHECK (
    promotion_hold_status IN ('NONE', 'ACTIVE', 'COMMITTED', 'RELEASED')
  ),
  loyalty_hold_id UUID,
  loyalty_hold_status VARCHAR(24) NOT NULL DEFAULT 'NONE' CHECK (
    loyalty_hold_status IN ('NONE', 'ACTIVE', 'COMMITTED', 'RELEASED')
  ),
  payment_intent_id UUID,
  provider_intent_id VARCHAR(180),
  payment_client_secret VARCHAR(300),
  payment_status VARCHAR(32) NOT NULL DEFAULT 'NONE',
  shipping_address_id BIGINT,
  shipping_address_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
  carrier VARCHAR(40) NOT NULL DEFAULT 'GHN',
  tracking_number VARCHAR(80),
  shipment_status VARCHAR(32) NOT NULL DEFAULT 'NONE',
  expected_delivery_at TIMESTAMPTZ,
  loyalty_points_earned INTEGER NOT NULL DEFAULT 0 CHECK (loyalty_points_earned >= 0),
  loyalty_earn_status VARCHAR(24) NOT NULL DEFAULT 'NONE' CHECK (
    loyalty_earn_status IN ('NONE', 'AWARDED', 'SKIPPED')
  ),
  is_legacy_seed BOOLEAN NOT NULL DEFAULT false,
  cancel_reason VARCHAR(250),
  expires_at TIMESTAMPTZ NOT NULL,
  confirmed_at TIMESTAMPTZ,
  shipped_at TIMESTAMPTZ,
  delivered_at TIMESTAMPTZ,
  cancelled_at TIMESTAMPTZ,
  version BIGINT NOT NULL DEFAULT 1 CHECK (version >= 1),
  created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);

CREATE INDEX IF NOT EXISTS idx_orders_customer ON orders (customer_id, created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_orders_status_expiry ON orders (status, expires_at) WHERE status = 'PENDING_PAYMENT';
CREATE INDEX IF NOT EXISTS idx_orders_tracking ON orders (tracking_number) WHERE tracking_number IS NOT NULL;

CREATE TABLE IF NOT EXISTS order_items (
  id BIGSERIAL PRIMARY KEY,
  order_id BIGINT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  product_id BIGINT NOT NULL,
  variant_id BIGINT NOT NULL,
  sku VARCHAR(120) NOT NULL,
  product_name VARCHAR(255) NOT NULL,
  size VARCHAR(40),
  color VARCHAR(80),
  quantity INTEGER NOT NULL CHECK (quantity > 0 AND quantity <= 10000),
  unit_price_minor BIGINT NOT NULL CHECK (unit_price_minor >= 0),
  line_total_minor BIGINT NOT NULL CHECK (line_total_minor >= 0),
  weight_grams INTEGER NOT NULL DEFAULT 700 CHECK (weight_grams > 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);

CREATE INDEX IF NOT EXISTS idx_order_items_order ON order_items (order_id, id);

CREATE TABLE IF NOT EXISTS order_status_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id BIGINT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  from_status VARCHAR(32),
  to_status VARCHAR(32) NOT NULL,
  actor_kind VARCHAR(20) NOT NULL,
  reason VARCHAR(250),
  created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);

CREATE INDEX IF NOT EXISTS idx_order_status_history_order ON order_status_history (order_id, created_at);

CREATE TABLE IF NOT EXISTS order_operations (
  operation_key VARCHAR(220) PRIMARY KEY,
  request_hash CHAR(64) NOT NULL,
  result JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);

CREATE TABLE IF NOT EXISTS order_inbox (
  message_id VARCHAR(180) PRIMARY KEY,
  topic VARCHAR(120) NOT NULL,
  order_id BIGINT,
  processed_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);

CREATE TABLE IF NOT EXISTS order_outbox (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  topic VARCHAR(120) NOT NULL,
  envelope JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  published_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_order_outbox_pending
  ON order_outbox (created_at, id)
  WHERE published_at IS NULL;

COMMIT;
