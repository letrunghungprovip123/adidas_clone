BEGIN;

CREATE TABLE IF NOT EXISTS customer_carts(
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  customer_id INTEGER NOT NULL UNIQUE REFERENCES customer_profiles(customer_id) ON DELETE CASCADE,
  version BIGINT NOT NULL DEFAULT 1 CHECK (version > 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS customer_cart_items(
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  cart_id BIGINT NOT NULL REFERENCES customer_carts(id) ON DELETE CASCADE,
  variant_id INTEGER NOT NULL CHECK (variant_id > 0),
  quantity INTEGER NOT NULL CHECK (quantity > 0 AND quantity <= 10000),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(cart_id, variant_id)
);

CREATE INDEX IF NOT EXISTS customer_cart_items_cart_idx ON customer_cart_items(cart_id, variant_id);

COMMIT;
