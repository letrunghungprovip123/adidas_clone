BEGIN;

CREATE INDEX IF NOT EXISTS idx_orders_created_status
  ON orders (created_at DESC, status);

CREATE INDEX IF NOT EXISTS idx_order_items_order_product
  ON order_items (order_id, product_id);

COMMIT;
