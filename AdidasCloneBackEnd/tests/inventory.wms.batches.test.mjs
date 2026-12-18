import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { InventoryDatabase } from '../dist/apps/inventory-service/src/inventory/database.js';
import { InventoryService } from '../dist/apps/inventory-service/src/inventory/inventory.service.js';

test('WMS 4-Pillar Integration: Inbound QC, RMA Quarantine/Resolve, FIFO Deduction & Aging Invariant', async () => {
  const db = new InventoryDatabase();
  const svc = new InventoryService(db);
  const vid = 999991;

  try {
    // Cleanup any stale test rows first
    await db.query('DELETE FROM inventory_batch_allocations WHERE variant_id=$1', [vid]);
    await db.query('DELETE FROM inventory_stock_movements WHERE variant_id=$1', [vid]);
    await db.query('DELETE FROM inventory_reservation_items WHERE variant_id=$1', [vid]);
    await db.query('DELETE FROM inventory_batches WHERE variant_id=$1', [vid]);
    await db.query('DELETE FROM inventory_stock WHERE variant_id=$1', [vid]);

    // 1. Provision variant & seed 20 old units (backdated 65 days ago)
    await svc.ensureVariant(vid, 'SKU-WMS-TEST-42');
    await svc.adjustStock(vid, 20, `wms-init-${randomUUID()}`, 'Initial 20 old units', 'admin-1');
    await db.query(
      `UPDATE inventory_batches SET received_at = now() - interval '65 days' WHERE variant_id=$1`,
      [vid]
    );

    // 2. Inbound receive +10 new units -> must stay in pending_qc_qty, NOT mixed into on_hand_qty (still 20!)
    const inbound = await svc.inboundReceive({
      variant_id: vid,
      quantity: 10,
      lot_code: `LOT-TEST-${randomUUID().slice(0, 6)}`,
      source_ref: 'PO-TEST-01',
      note: '10 đôi mới chiều nay',
      operation_key: `wms-in-${randomUUID()}`,
      actor_id: 'admin-1'
    });
    assert.equal(inbound.stock.on_hand_qty, 20);
    assert.equal(inbound.stock.pending_qc_qty, 10);
    assert.equal(inbound.batch.qc_status, 'PENDING_QC');

    // 3. End-of-day QC split: 9 pass -> on_hand becomes 29; 1 fail -> damaged_qty becomes 1; pending_qc becomes 0
    const qc = await svc.qcInspectBatch({
      batch_id: inbound.batch.id,
      pass_qty: 9,
      fail_qty: 1,
      qc_note: '1 đôi lem keo đế tách riêng',
      operation_key: `wms-qc-${randomUUID()}`,
      actor_id: 'admin-1'
    });
    assert.equal(qc.stock.on_hand_qty, 29);
    assert.equal(qc.stock.pending_qc_qty, 0);
    assert.equal(qc.stock.damaged_qty, 1);
    assert.equal(qc.batch.qc_status, 'AVAILABLE');
    assert.equal(qc.batch.remaining_qty, 9);
    assert.equal(qc.failed_batch.qc_status, 'DAMAGED');
    assert.equal(qc.failed_batch.remaining_qty, 1);

    // 4. FIFO checkout commit of 5 units -> must deduct from 65-day-old batch (20 -> 15), NOT from new batch (still 9!)
    const resv = await svc.reserve({
      checkout_ref: `CHK-WMS-${randomUUID().slice(0, 8)}`,
      idempotency_key: `res-wms-${randomUUID()}`,
      items: [{ variant_id: vid, quantity: 5 }]
    });
    await svc.changeReservation(resv.id, 'COMMITTED');

    const afterCommit = await svc.availability(vid);
    assert.equal(afterCommit.on_hand_qty, 24);
    assert.ok(afterCommit.last_sold_at);

    const batchesAfterFifo = await svc.listBatches({ variant_id: vid, qc_status: 'AVAILABLE' });
    const oldBatch = batchesAfterFifo.items.find(b => b.origin_type === 'MANUAL_ADJUST');
    const newBatch = batchesAfterFifo.items.find(b => b.origin_type === 'INBOUND');
    assert.equal(oldBatch.remaining_qty, 15, 'Old batch should be deducted first (FIFO)');
    assert.equal(newBatch.remaining_qty, 9, 'New batch should remain untouched by FIFO');
    assert.ok(oldBatch.aging_days >= 64, 'Old batch should report >= 64 aging days');

    // 5. RMA Quarantine: 2 returned units -> isolated in rma_quarantine_qty, NOT mixed into on_hand_qty (still 24!)
    const rma = await svc.rmaQuarantineReceive({
      variant_id: vid,
      quantity: 2,
      rma_code: 'RMA-TEST-0099',
      order_id: 999,
      reason_code: 'SIZE_MISMATCH',
      operation_key: `wms-rma-${randomUUID()}`,
      actor_id: 'system'
    });
    assert.equal(rma.stock.on_hand_qty, 24);
    assert.equal(rma.stock.rma_quarantine_qty, 2);
    assert.equal(rma.batch.origin_type, 'RMA_RETURN');
    assert.equal(rma.batch.qc_status, 'PENDING_QC');

    // 6. Resolve RMA -> CLEARANCE (B-Grade): rma_quarantine -> 0, clearance_qty -> 2, on_hand stays 24
    const resolved = await svc.rmaResolveBatch({
      batch_id: rma.batch.id,
      disposition: 'CLEARANCE',
      qc_note: 'Hộp hơi móp, chuyển xả kho giảm 20%',
      operation_key: `wms-rma-res-${randomUUID()}`,
      actor_id: 'admin-1'
    });
    assert.equal(resolved.stock.rma_quarantine_qty, 0);
    assert.equal(resolved.stock.clearance_qty, 2);
    assert.equal(resolved.stock.on_hand_qty, 24);
    assert.equal(resolved.batch.qc_status, 'CLEARANCE');

    // 7. Verify golden invariant: SUM(AVAILABLE remaining_qty) === on_hand_qty
    const invCheck = await db.query(
      `SELECT
         (SELECT on_hand_qty FROM inventory_stock WHERE variant_id=$1) AS on_hand,
         (SELECT COALESCE(SUM(remaining_qty),0)::int FROM inventory_batches WHERE variant_id=$1 AND qc_status='AVAILABLE') AS batch_sum`,
      [vid]
    );
    assert.equal(invCheck.rows[0].on_hand, invCheck.rows[0].batch_sum);
  } finally {
    // Clean up test variant completely
    await db.query('DELETE FROM inventory_batch_allocations WHERE variant_id=$1', [vid]);
    await db.query('DELETE FROM inventory_stock_movements WHERE variant_id=$1', [vid]);
    await db.query('DELETE FROM inventory_reservation_items WHERE variant_id=$1', [vid]);
    await db.query('DELETE FROM inventory_batches WHERE variant_id=$1', [vid]);
    await db.query('DELETE FROM inventory_stock WHERE variant_id=$1', [vid]);
    await db.onModuleDestroy();
  }
});
