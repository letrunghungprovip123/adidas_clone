BEGIN;

ALTER TABLE orders
  ADD COLUMN IF NOT EXISTS return_status VARCHAR(24) NOT NULL DEFAULT 'NONE'
  CHECK (return_status IN ('NONE', 'REQUESTED', 'APPROVED', 'RECEIVED', 'REFUNDED', 'REJECTED'));

CREATE TABLE IF NOT EXISTS order_returns (
  id BIGSERIAL PRIMARY KEY,
  rma_code VARCHAR(40) NOT NULL UNIQUE,
  order_id BIGINT NOT NULL REFERENCES orders(id) ON DELETE RESTRICT,
  customer_id BIGINT NOT NULL,
  status VARCHAR(24) NOT NULL DEFAULT 'REQUESTED'
    CHECK (status IN ('REQUESTED', 'APPROVED', 'RECEIVED', 'REFUNDED', 'REJECTED')),
  reason_code VARCHAR(32) NOT NULL
    CHECK (reason_code IN ('SIZE_MISMATCH', 'DEFECTIVE', 'WRONG_ITEM', 'CHANGED_MIND', 'OTHER')),
  reason_detail VARCHAR(500) NOT NULL,
  evidence_urls JSONB NOT NULL DEFAULT '[]'::jsonb,
  return_ratio NUMERIC(6,4) NOT NULL DEFAULT 1.0000,
  returned_subtotal_minor BIGINT NOT NULL DEFAULT 0 CHECK (returned_subtotal_minor >= 0),
  refund_minor BIGINT NOT NULL DEFAULT 0 CHECK (refund_minor >= 0),
  refund_method VARCHAR(32) NOT NULL
    CHECK (refund_method IN ('STRIPE_REFUND', 'BANK_TRANSFER', 'LOYALTY_CREDIT')),
  bank_info JSONB,
  payment_refund_id VARCHAR(120),
  inventory_restocked BOOLEAN NOT NULL DEFAULT FALSE,
  loyalty_reversed BOOLEAN NOT NULL DEFAULT FALSE,
  loyalty_points_clawed_back INTEGER NOT NULL DEFAULT 0,
  loyalty_points_refunded INTEGER NOT NULL DEFAULT 0,
  loyalty_credit_points_granted INTEGER NOT NULL DEFAULT 0,
  admin_note VARCHAR(500),
  reviewed_by VARCHAR(80),
  idempotency_key VARCHAR(180) NOT NULL UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  approved_at TIMESTAMPTZ,
  received_at TIMESTAMPTZ,
  refunded_at TIMESTAMPTZ,
  rejected_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);

CREATE INDEX IF NOT EXISTS idx_order_returns_order ON order_returns (order_id, id DESC);
CREATE INDEX IF NOT EXISTS idx_order_returns_customer ON order_returns (customer_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_order_returns_status ON order_returns (status, created_at DESC);

CREATE TABLE IF NOT EXISTS order_return_items (
  id BIGSERIAL PRIMARY KEY,
  return_id BIGINT NOT NULL REFERENCES order_returns(id) ON DELETE CASCADE,
  order_item_id BIGINT NOT NULL REFERENCES order_items(id) ON DELETE RESTRICT,
  product_id BIGINT NOT NULL,
  variant_id BIGINT NOT NULL,
  sku VARCHAR(100) NOT NULL,
  product_name VARCHAR(200) NOT NULL,
  size VARCHAR(30),
  color VARCHAR(80),
  ordered_qty INTEGER NOT NULL CHECK (ordered_qty > 0),
  return_qty INTEGER NOT NULL CHECK (return_qty > 0 AND return_qty <= ordered_qty),
  unit_price_minor BIGINT NOT NULL CHECK (unit_price_minor >= 0),
  line_refund_minor BIGINT NOT NULL CHECK (line_refund_minor >= 0)
);

CREATE INDEX IF NOT EXISTS idx_order_return_items_return ON order_return_items (return_id);

COMMIT;
