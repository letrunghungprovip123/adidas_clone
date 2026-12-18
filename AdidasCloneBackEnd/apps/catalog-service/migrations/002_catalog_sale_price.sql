BEGIN;

ALTER TABLE catalog_products
  ADD COLUMN IF NOT EXISTS sale_price_vnd NUMERIC(12,2) DEFAULT NULL
  CHECK (sale_price_vnd IS NULL OR (sale_price_vnd > 0 AND sale_price_vnd < base_price_vnd));

COMMIT;
