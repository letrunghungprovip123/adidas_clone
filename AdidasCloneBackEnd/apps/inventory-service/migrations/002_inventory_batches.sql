BEGIN;

-- 1. Extend inventory_stock with separate operational stock buckets & last_sold_at
ALTER TABLE inventory_stock
  ADD COLUMN IF NOT EXISTS pending_qc_qty INTEGER NOT NULL DEFAULT 0 CHECK (pending_qc_qty >= 0),
  ADD COLUMN IF NOT EXISTS rma_quarantine_qty INTEGER NOT NULL DEFAULT 0 CHECK (rma_quarantine_qty >= 0),
  ADD COLUMN IF NOT EXISTS clearance_qty INTEGER NOT NULL DEFAULT 0 CHECK (clearance_qty >= 0),
  ADD COLUMN IF NOT EXISTS damaged_qty INTEGER NOT NULL DEFAULT 0 CHECK (damaged_qty >= 0),
  ADD COLUMN IF NOT EXISTS last_sold_at TIMESTAMPTZ;

-- 2. Create inventory_batches for lot-level Inbound QC, RMA traceability, and FIFO aging
CREATE TABLE IF NOT EXISTS inventory_batches (
  id UUID PRIMARY KEY,
  lot_code TEXT NOT NULL UNIQUE CHECK (length(lot_code) BETWEEN 1 AND 120),
  variant_id INTEGER NOT NULL REFERENCES inventory_stock(variant_id),
  origin_type TEXT NOT NULL CHECK (origin_type IN ('INITIAL_SEED', 'INBOUND', 'RMA_RETURN', 'MANUAL_ADJUST')),
  source_ref TEXT,
  qc_status TEXT NOT NULL CHECK (qc_status IN ('PENDING_QC', 'AVAILABLE', 'CLEARANCE', 'DAMAGED', 'DEPLETED')),
  initial_qty INTEGER NOT NULL CHECK (initial_qty > 0),
  remaining_qty INTEGER NOT NULL CHECK (remaining_qty >= 0 AND remaining_qty <= initial_qty),
  note TEXT,
  received_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  qc_by TEXT,
  qc_at TIMESTAMPTZ,
  qc_note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS inventory_batches_fifo_idx
  ON inventory_batches (variant_id, qc_status, received_at ASC, id ASC);

CREATE INDEX IF NOT EXISTS inventory_batches_origin_status_idx
  ON inventory_batches (origin_type, qc_status, received_at DESC);

-- 3. Create inventory_batch_allocations to track FIFO consumption per committed reservation
CREATE TABLE IF NOT EXISTS inventory_batch_allocations (
  id UUID PRIMARY KEY,
  reservation_id UUID NOT NULL REFERENCES inventory_reservations(id),
  batch_id UUID NOT NULL REFERENCES inventory_batches(id),
  variant_id INTEGER NOT NULL REFERENCES inventory_stock(variant_id),
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS inventory_batch_allocations_res_idx
  ON inventory_batch_allocations (reservation_id);

CREATE INDEX IF NOT EXISTS inventory_batch_allocations_batch_idx
  ON inventory_batch_allocations (batch_id);

-- 4. Extend inventory_stock_movements with batch_id, reason, actor_id, source_ref and new movement types
ALTER TABLE inventory_stock_movements
  ADD COLUMN IF NOT EXISTS batch_id UUID REFERENCES inventory_batches(id),
  ADD COLUMN IF NOT EXISTS reason TEXT,
  ADD COLUMN IF NOT EXISTS actor_id TEXT,
  ADD COLUMN IF NOT EXISTS source_ref TEXT;

ALTER TABLE inventory_stock_movements
  DROP CONSTRAINT IF EXISTS inventory_stock_movements_movement_type_check;

ALTER TABLE inventory_stock_movements
  ADD CONSTRAINT inventory_stock_movements_movement_type_check
  CHECK (movement_type IN (
    'INITIAL', 'ADJUST', 'RESERVE', 'COMMIT', 'RELEASE', 'EXPIRE',
    'INBOUND_RECEIVE', 'QC_PASS', 'QC_FAIL',
    'RMA_QUARANTINE', 'RMA_RESTOCK', 'RMA_CLEARANCE', 'RMA_DAMAGED'
  ));

ALTER TABLE inventory_stock_movements
  DROP CONSTRAINT IF EXISTS inventory_stock_movements_check;

-- Allow movements that affect non-on_hand buckets (pending_qc, rma_quarantine, clearance, damaged)
ALTER TABLE inventory_stock_movements
  ADD CONSTRAINT inventory_stock_movements_check
  CHECK (
    delta_on_hand <> 0
    OR delta_reserved <> 0
    OR movement_type IN ('INBOUND_RECEIVE', 'QC_FAIL', 'RMA_QUARANTINE', 'RMA_CLEARANCE', 'RMA_DAMAGED')
  );

-- 5. Idempotent Backfill: create an INITIAL_SEED batch for every existing variant with on_hand_qty > 0
INSERT INTO inventory_batches (
  id, lot_code, variant_id, origin_type, source_ref, qc_status,
  initial_qty, remaining_qty, note, received_at, created_at, updated_at
)
SELECT
  (
    substr(md5('seed-batch-' || s.variant_id::text), 1, 8) || '-' ||
    substr(md5('seed-batch-' || s.variant_id::text), 9, 4) || '-' ||
    '4' || substr(md5('seed-batch-' || s.variant_id::text), 14, 3) || '-' ||
    'a' || substr(md5('seed-batch-' || s.variant_id::text), 18, 3) || '-' ||
    substr(md5('seed-batch-' || s.variant_id::text), 21, 12)
  )::uuid,
  'SEED-V' || s.variant_id::text,
  s.variant_id,
  'INITIAL_SEED',
  'INITIAL_STOCK_MIGRATION',
  'AVAILABLE',
  s.on_hand_qty,
  s.on_hand_qty,
  'Lô tồn kho ban đầu (backfill tự động từ tồn hiện có)',
  s.created_at,
  s.created_at,
  now()
FROM inventory_stock s
WHERE s.on_hand_qty > 0
  AND NOT EXISTS (
    SELECT 1 FROM inventory_batches b WHERE b.variant_id = s.variant_id
  )
ON CONFLICT (lot_code) DO NOTHING;

COMMIT;
