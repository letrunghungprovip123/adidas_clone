import { createHash, randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import type { PoolClient } from 'pg';
import { InventoryDatabase } from './database';
import {
  InventoryError,
  assertIdentifier,
  assertNonNegativeInteger,
  assertPositiveInteger,
  assertUuid,
  type AvailabilityResult,
  type InboundReceiveInput,
  type InventoryBatchRow,
  type QcInspectInput,
  type ReservationItem,
  type ReservationStatus,
  type ReserveRequest,
  type ReserveResult,
  type RmaQuarantineInput,
  type RmaResolveInput
} from './inventory.types';

type Row = { id: string; checkout_ref: string; status: ReservationStatus; expires_at: Date };
type StockRow = {
  variant_id: number;
  sku?: string | null;
  on_hand_qty: number;
  reserved_qty: number;
  pending_qc_qty?: number;
  rma_quarantine_qty?: number;
  clearance_qty?: number;
  damaged_qty?: number;
  last_sold_at?: Date | string | null;
  status: 'ACTIVE' | 'DISABLED';
  version: string;
};

type MovementMeta = {
  batchId?: string | null;
  reason?: string | null;
  actorId?: string | null;
  sourceRef?: string | null;
  emitStock?: boolean;
};

const hashOf = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');

function makeLotCode(prefix: string): string {
  const now = new Date();
  const y = now.getUTCFullYear();
  const m = String(now.getUTCMonth() + 1).padStart(2, '0');
  const d = String(now.getUTCDate()).padStart(2, '0');
  const suffix = randomUUID().slice(0, 6).toUpperCase();
  return `${prefix}-${y}${m}${d}-${suffix}`;
}

@Injectable()
export class InventoryService {
  constructor(private readonly db: InventoryDatabase) {}

  async availability(variantId: number): Promise<AvailabilityResult> {
    assertPositiveInteger(variantId, 'variant_id', 2147483647);
    const r = await this.db.query<StockRow>(
      `SELECT variant_id, on_hand_qty, reserved_qty, pending_qc_qty, rma_quarantine_qty,
              clearance_qty, damaged_qty, last_sold_at, status, version
       FROM inventory_stock WHERE variant_id=$1`,
      [variantId]
    );
    if (r.rows.length === 0) throw new InventoryError('NOT_FOUND', 'Unknown inventory variant');
    const s = r.rows[0];
    return {
      variant_id: s.variant_id,
      on_hand_qty: s.on_hand_qty,
      reserved_qty: s.reserved_qty,
      pending_qc_qty: Number(s.pending_qc_qty ?? 0),
      rma_quarantine_qty: Number(s.rma_quarantine_qty ?? 0),
      clearance_qty: Number(s.clearance_qty ?? 0),
      damaged_qty: Number(s.damaged_qty ?? 0),
      last_sold_at: s.last_sold_at ? new Date(s.last_sold_at).toISOString() : null,
      status: s.status,
      stock_version: Number(s.version),
      available_qty: s.status === 'ACTIVE' ? s.on_hand_qty - s.reserved_qty : 0
    };
  }

  private normalized(request: ReserveRequest) {
    assertIdentifier(request.checkout_ref, 'checkout_ref');
    assertIdentifier(request.idempotency_key, 'idempotency_key');
    if (!Array.isArray(request.items) || request.items.length === 0 || request.items.length > 50)
      throw new InventoryError('VALIDATION_FAILED', 'items must contain 1-50 lines');
    const map = new Map<number, number>();
    for (const item of request.items) {
      if (!item || typeof item !== 'object') throw new InventoryError('VALIDATION_FAILED', 'Invalid item');
      assertPositiveInteger(item.variant_id, 'variant_id', 2147483647);
      assertPositiveInteger(item.quantity, 'quantity', 10000);
      const sum = (map.get(item.variant_id) || 0) + item.quantity;
      if (sum > 10000) throw new InventoryError('VALIDATION_FAILED', 'Maximum quantity per variant exceeded');
      map.set(item.variant_id, sum);
    }
    const ttl = request.ttl_seconds ?? 900;
    assertPositiveInteger(ttl, 'ttl_seconds', 1800);
    if (ttl < 60) throw new InventoryError('VALIDATION_FAILED', 'Minimum hold time is 60 seconds');
    const items = [...map.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([variant_id, quantity]) => ({ variant_id, quantity }));
    return { items, ttl, fingerprint: hashOf({ items, ttl }) };
  }

  private async loadResult(client: PoolClient, header: Row): Promise<ReserveResult> {
    const r = await client.query<ReservationItem>(
      'SELECT variant_id, quantity FROM inventory_reservation_items WHERE reservation_id=$1 ORDER BY variant_id',
      [header.id]
    );
    return {
      id: header.id,
      checkout_ref: header.checkout_ref,
      status: header.status,
      expires_at: new Date(header.expires_at).toISOString(),
      items: r.rows
    };
  }

  private async recordMovement(
    client: PoolClient,
    variantId: number,
    reservationId: string | null,
    key: string,
    type: string,
    onHand: number,
    reserved: number,
    meta: MovementMeta = {}
  ) {
    await client.query(
      `INSERT INTO inventory_stock_movements
       (id, variant_id, reservation_id, operation_key, movement_type, delta_on_hand, delta_reserved,
        batch_id, reason, actor_id, source_ref)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
      [
        randomUUID(),
        variantId,
        reservationId,
        key,
        type,
        onHand,
        reserved,
        meta.batchId ?? null,
        meta.reason ?? null,
        meta.actorId ?? null,
        meta.sourceRef ?? null
      ]
    );
    if (meta.emitStock !== false) {
      await this.emitStockChanged(client, variantId);
    }
  }

  private async emitStockChanged(client: PoolClient, variantId: number) {
    const r = await client.query<{ on_hand_qty: number; reserved_qty: number; version: string; status: string }>(
      'SELECT on_hand_qty,reserved_qty,version,status FROM inventory_stock WHERE variant_id=$1',
      [variantId]
    );
    if (!r.rowCount) throw new Error('Cannot emit stock for missing variant');
    const s = r.rows[0];
    await this.emit(client, 'inventory.stock-changed.v1', {
      variant_id: variantId,
      on_hand_qty: s.on_hand_qty,
      reserved_qty: s.reserved_qty,
      available_qty: s.status === 'ACTIVE' ? s.on_hand_qty - s.reserved_qty : 0,
      stock_version: Number(s.version),
      status: s.status
    });
  }

  private async emit(client: PoolClient, topic: string, payload: Record<string, unknown>) {
    const message_id = randomUUID();
    const envelope = {
      message_id,
      correlation_id: payload.reservation_id,
      occurred_at: new Date().toISOString(),
      contract_version: 1,
      actor: { kind: 'system' },
      payload
    };
    await client.query('INSERT INTO inventory_outbox(id,topic,envelope) VALUES ($1,$2,$3)', [
      message_id,
      topic,
      JSON.stringify(envelope)
    ]);
  }

  /** Deduct AVAILABLE batches oldest-first (FIFO) inside an active transaction. */
  private async deductBatchesFifo(
    client: PoolClient,
    variantId: number,
    qtyToDeduct: number,
    reservationId: string | null
  ): Promise<void> {
    let remainingNeed = qtyToDeduct;
    if (remainingNeed <= 0) return;
    const batches = await client.query<{ id: string; remaining_qty: number }>(
      `SELECT id, remaining_qty
       FROM inventory_batches
       WHERE variant_id=$1 AND qc_status='AVAILABLE' AND remaining_qty > 0
       ORDER BY received_at ASC, id ASC
       FOR UPDATE`,
      [variantId]
    );
    for (const batch of batches.rows) {
      if (remainingNeed <= 0) break;
      const take = Math.min(Number(batch.remaining_qty), remainingNeed);
      const nextRemaining = Number(batch.remaining_qty) - take;
      await client.query(
        `UPDATE inventory_batches
         SET remaining_qty=$2,
             qc_status=CASE WHEN $2 = 0 THEN 'DEPLETED' ELSE 'AVAILABLE' END,
             updated_at=clock_timestamp()
         WHERE id=$1`,
        [batch.id, nextRemaining]
      );
      if (reservationId) {
        await client.query(
          `INSERT INTO inventory_batch_allocations (id, reservation_id, batch_id, variant_id, quantity)
           VALUES ($1, $2, $3, $4, $5)`,
          [randomUUID(), reservationId, batch.id, variantId, take]
        );
      }
      remainingNeed -= take;
    }
  }

  async reserve(input: ReserveRequest): Promise<ReserveResult> {
    if (!input || typeof input !== 'object') throw new InventoryError('VALIDATION_FAILED', 'Invalid reservation');
    const { items, ttl, fingerprint } = this.normalized(input);
    const id = randomUUID();
    return this.db.transaction(async client => {
      const inserted = await client.query<Row>(
        `INSERT INTO inventory_reservations (id,checkout_ref,idempotency_key,request_hash,status,expires_at)
         VALUES ($1,$2,$3,$4,'ACTIVE',clock_timestamp()+($5::integer * interval '1 second'))
         ON CONFLICT DO NOTHING RETURNING id,checkout_ref,status,expires_at`,
        [id, input.checkout_ref, input.idempotency_key, fingerprint, ttl]
      );
      if (inserted.rows.length === 0) {
        const prior = await client.query<Row & { request_hash: string; idempotency_key: string }>(
          `SELECT id, checkout_ref, idempotency_key, request_hash, status, expires_at
           FROM inventory_reservations WHERE checkout_ref=$1 OR idempotency_key=$2 FOR UPDATE`,
          [input.checkout_ref, input.idempotency_key]
        );
        const row = prior.rows[0];
        if (
          !row ||
          row.checkout_ref !== input.checkout_ref ||
          row.idempotency_key !== input.idempotency_key ||
          row.request_hash !== fingerprint
        )
          throw new InventoryError('IDEMPOTENCY_CONFLICT', 'Reservation key or checkout payload conflicts');
        await this.expireOneIfNeeded(client, row);
        const updated = await client.query<Row>(
          'SELECT id,checkout_ref,status,expires_at FROM inventory_reservations WHERE id=$1',
          [row.id]
        );
        return this.loadResult(client, updated.rows[0]);
      }
      for (const item of items) {
        const updated = await client.query<StockRow>(
          `UPDATE inventory_stock SET reserved_qty=reserved_qty+$2,
            version=version+1,updated_at=clock_timestamp()
            WHERE variant_id=$1 AND status='ACTIVE' AND on_hand_qty-reserved_qty >= $2
            RETURNING variant_id,on_hand_qty,reserved_qty,status`,
          [item.variant_id, item.quantity]
        );
        if (updated.rowCount !== 1)
          throw new InventoryError(
            'INSUFFICIENT_STOCK',
            'Sản phẩm đã hết hàng hoặc không đủ tồn kho (Variant ' + item.variant_id + ')'
          );
        await client.query(
          'INSERT INTO inventory_reservation_items(reservation_id,variant_id,quantity) VALUES($1,$2,$3)',
          [id, item.variant_id, item.quantity]
        );
        await this.recordMovement(client, item.variant_id, id, 'reserve:' + id, 'RESERVE', 0, item.quantity, {
          sourceRef: input.checkout_ref
        });
      }
      await this.emit(client, 'inventory.reserved.v1', { reservation_id: id, checkout_ref: input.checkout_ref, items });
      return this.loadResult(client, inserted.rows[0]);
    });
  }

  private async expireOneIfNeeded(client: PoolClient, row: Row): Promise<boolean> {
    if (row.status !== 'ACTIVE') return false;
    const check = await client.query<{ expired: boolean }>(
      'SELECT expires_at <= clock_timestamp() AS expired FROM inventory_reservations WHERE id=$1',
      [row.id]
    );
    if (!check.rows[0].expired) return false;
    await this.releaseItems(client, row, 'EXPIRED');
    return true;
  }

  private async releaseItems(client: PoolClient, row: Row, targetStatus: 'EXPIRED' | 'RELEASED') {
    const items = await client.query<ReservationItem>(
      'SELECT variant_id,quantity FROM inventory_reservation_items WHERE reservation_id=$1 ORDER BY variant_id',
      [row.id]
    );
    for (const item of items.rows) {
      const changed = await client.query(
        `UPDATE inventory_stock SET reserved_qty=reserved_qty-$2,version=version+1,
         updated_at=clock_timestamp() WHERE variant_id=$1 AND reserved_qty >= $2 RETURNING variant_id`,
        [item.variant_id, item.quantity]
      );
      if (changed.rowCount !== 1) throw new Error('Inventory invariant broken: release');
      await this.recordMovement(
        client,
        item.variant_id,
        row.id,
        targetStatus.toLowerCase() + ':' + row.id,
        targetStatus === 'EXPIRED' ? 'EXPIRE' : 'RELEASE',
        0,
        -item.quantity,
        { sourceRef: row.checkout_ref }
      );
    }
    await client.query(
      `UPDATE inventory_reservations SET status=$2, released_at=clock_timestamp() WHERE id=$1 AND status='ACTIVE'`,
      [row.id, targetStatus]
    );
    await this.emit(client, targetStatus === 'EXPIRED' ? 'inventory.expired.v1' : 'inventory.released.v1', {
      reservation_id: row.id,
      checkout_ref: row.checkout_ref
    });
  }

  async status(id: string): Promise<ReserveResult> {
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id))
      throw new InventoryError('VALIDATION_FAILED', 'Invalid reservation ID');
    return this.db.transaction(async client => {
      const r = await client.query<Row>(
        'SELECT id,checkout_ref,status,expires_at FROM inventory_reservations WHERE id=$1 FOR UPDATE',
        [id]
      );
      if (!r.rows.length) throw new InventoryError('NOT_FOUND', 'Reservation not found');
      await this.expireOneIfNeeded(client, r.rows[0]);
      const state = await client.query<Row>(
        'SELECT id,checkout_ref,status,expires_at FROM inventory_reservations WHERE id=$1',
        [id]
      );
      return this.loadResult(client, state.rows[0]);
    });
  }

  async changeReservation(id: string, action: 'COMMITTED' | 'RELEASED'): Promise<ReserveResult> {
    if (
      typeof id !== 'string' ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)
    )
      throw new InventoryError('VALIDATION_FAILED', 'Invalid reservation ID');
    // Decide terminal response AFTER transaction: expiry must commit even when commit is rejected.
    const outcome = await this.db.transaction(async client => {
      const result = await client.query<Row>(
        'SELECT id,checkout_ref,status,expires_at FROM inventory_reservations WHERE id=$1 FOR UPDATE',
        [id]
      );
      if (!result.rows.length) throw new InventoryError('NOT_FOUND', 'Reservation not found');
      const row = result.rows[0];
      if (row.status === action) return this.loadResult(client, row);
      if (row.status !== 'ACTIVE') return this.loadResult(client, row);
      if (await this.expireOneIfNeeded(client, row)) {
        const ended = await client.query<Row>(
          'SELECT id,checkout_ref,status,expires_at FROM inventory_reservations WHERE id=$1',
          [id]
        );
        return this.loadResult(client, ended.rows[0]);
      }
      if (action === 'RELEASED') await this.releaseItems(client, row, 'RELEASED');
      else {
        const items = await client.query<ReservationItem>(
          'SELECT variant_id,quantity FROM inventory_reservation_items WHERE reservation_id=$1 ORDER BY variant_id',
          [id]
        );
        for (const item of items.rows) {
          const changed = await client.query(
            `UPDATE inventory_stock SET on_hand_qty=on_hand_qty-$2,
             reserved_qty=reserved_qty-$2, last_sold_at=clock_timestamp(),
             version=version+1, updated_at=clock_timestamp()
             WHERE variant_id=$1 AND reserved_qty >= $2 AND on_hand_qty >= $2 RETURNING variant_id`,
            [item.variant_id, item.quantity]
          );
          if (changed.rowCount !== 1) throw new Error('Inventory invariant broken: commit');
          // FIFO deduction from oldest AVAILABLE batches
          await this.deductBatchesFifo(client, item.variant_id, item.quantity, id);
          await this.recordMovement(
            client,
            item.variant_id,
            id,
            'commit:' + id,
            'COMMIT',
            -item.quantity,
            -item.quantity,
            { sourceRef: row.checkout_ref }
          );
        }
        await client.query(
          `UPDATE inventory_reservations SET status='COMMITTED', committed_at=clock_timestamp()
           WHERE id=$1 AND status='ACTIVE'`,
          [id]
        );
        await this.emit(client, 'inventory.committed.v1', { reservation_id: id, checkout_ref: row.checkout_ref });
      }
      const latest = await client.query<Row>(
        'SELECT id,checkout_ref,status,expires_at FROM inventory_reservations WHERE id=$1',
        [id]
      );
      return this.loadResult(client, latest.rows[0]);
    });
    if (outcome.status !== action)
      throw new InventoryError('CONFLICT', 'Reservation already completed as ' + outcome.status);
    return outcome;
  }

  /** Adjustment is privileged/internal only. A negative delta may never undercut outstanding holds. */
  async adjustStock(variantId: number, delta: number, key: string, reason: string, actorId?: string) {
    assertPositiveInteger(variantId, 'variant_id', 2147483647);
    assertIdentifier(key, 'operation_key');
    if (!Number.isSafeInteger(delta) || delta === 0 || Math.abs(delta) > 100000)
      throw new InventoryError('VALIDATION_FAILED', 'Invalid adjustment');
    if (typeof reason !== 'string' || reason.trim().length < 3 || reason.length > 250)
      throw new InventoryError('VALIDATION_FAILED', 'Reason is required');
    const requestHash = hashOf({ variantId, delta, reason });
    return this.db.transaction(async client => {
      const ins = await client.query(
        'INSERT INTO inventory_operations(operation_key,request_hash) VALUES($1,$2) ON CONFLICT DO NOTHING RETURNING operation_key',
        [key, requestHash]
      );
      if (!ins.rowCount) {
        const prior = await client.query<{ request_hash: string; result: AvailabilityResult }>(
          'SELECT request_hash,result FROM inventory_operations WHERE operation_key=$1 FOR UPDATE',
          [key]
        );
        if (prior.rows[0].request_hash !== requestHash)
          throw new InventoryError('IDEMPOTENCY_CONFLICT', 'Operation payload conflicts');
        return prior.rows[0].result;
      }
      const changed = await client.query<StockRow>(
        `UPDATE inventory_stock SET on_hand_qty=on_hand_qty+$2,version=version+1,
         updated_at=clock_timestamp()
         WHERE variant_id=$1 AND on_hand_qty+$2>=reserved_qty AND on_hand_qty+$2>=0
         AND status='ACTIVE'
         RETURNING variant_id,on_hand_qty,reserved_qty,pending_qc_qty,rma_quarantine_qty,clearance_qty,damaged_qty,status`,
        [variantId, delta]
      );
      if (changed.rowCount !== 1)
        throw new InventoryError('CONFLICT', 'Adjustment would violate available stock or variant is disabled');
      const s = changed.rows[0];

      // Maintain batch invariant: positive manual adjust creates a MANUAL_ADJUST batch; negative deducts FIFO
      let batchId: string | null = null;
      if (delta > 0) {
        batchId = randomUUID();
        const lotCode = makeLotCode('ADJ');
        await client.query(
          `INSERT INTO inventory_batches
           (id, lot_code, variant_id, origin_type, source_ref, qc_status, initial_qty, remaining_qty, note, qc_by, qc_at)
           VALUES ($1,$2,$3,'MANUAL_ADJUST',$4,'AVAILABLE',$5,$5,$6,$7,clock_timestamp())`,
          [batchId, lotCode, variantId, key, delta, reason.trim(), actorId ?? null]
        );
      } else {
        await this.deductBatchesFifo(client, variantId, Math.abs(delta), null);
      }

      const result: AvailabilityResult = {
        variant_id: s.variant_id,
        on_hand_qty: s.on_hand_qty,
        reserved_qty: s.reserved_qty,
        pending_qc_qty: Number(s.pending_qc_qty ?? 0),
        rma_quarantine_qty: Number(s.rma_quarantine_qty ?? 0),
        clearance_qty: Number(s.clearance_qty ?? 0),
        damaged_qty: Number(s.damaged_qty ?? 0),
        status: s.status,
        available_qty: s.on_hand_qty - s.reserved_qty
      };
      await this.recordMovement(client, variantId, null, key, 'ADJUST', delta, 0, {
        batchId,
        reason: reason.trim(),
        actorId: actorId ?? null
      });
      await client.query('UPDATE inventory_operations SET result=$2 WHERE operation_key=$1', [
        key,
        JSON.stringify(result)
      ]);
      await this.emit(client, 'inventory.adjusted.v1', { variant_id: variantId, delta, reason: reason.trim() });
      return result;
    });
  }

  /** Inbound receipt: adds newly arrived units into PENDING_QC bucket (isolated from on_hand_qty until QC). */
  async inboundReceive(input: InboundReceiveInput) {
    assertPositiveInteger(input.variant_id, 'variant_id', 2147483647);
    assertPositiveInteger(input.quantity, 'quantity', 100000);
    assertIdentifier(input.operation_key, 'operation_key');
    const cleanLotCode = (input.lot_code || '').trim() || makeLotCode('LOT');
    if (cleanLotCode.length > 120) {
      throw new InventoryError('VALIDATION_FAILED', 'lot_code max 120 characters');
    }
    const sourceRef = (input.source_ref || '').trim() || null;
    const note = (input.note || '').trim() || null;
    const actorId = input.actor_id ? String(input.actor_id) : null;
    const requestHash = hashOf({
      variant_id: input.variant_id,
      quantity: input.quantity,
      lot_code: input.lot_code || null,
      source_ref: sourceRef,
      note
    });

    return this.db.transaction(async client => {
      const ins = await client.query(
        'INSERT INTO inventory_operations(operation_key,request_hash) VALUES($1,$2) ON CONFLICT DO NOTHING RETURNING operation_key',
        [input.operation_key, requestHash]
      );
      if (!ins.rowCount) {
        const prior = await client.query<{ request_hash: string; result: unknown }>(
          'SELECT request_hash,result FROM inventory_operations WHERE operation_key=$1 FOR UPDATE',
          [input.operation_key]
        );
        if (prior.rows[0].request_hash !== requestHash)
          throw new InventoryError('IDEMPOTENCY_CONFLICT', 'Inbound operation payload conflicts');
        return prior.rows[0].result;
      }

      const stockRes = await client.query<StockRow>(
        `UPDATE inventory_stock
         SET pending_qc_qty = pending_qc_qty + $2,
             version = version + 1,
             updated_at = clock_timestamp()
         WHERE variant_id = $1 AND status = 'ACTIVE'
         RETURNING variant_id, sku, on_hand_qty, reserved_qty, pending_qc_qty, rma_quarantine_qty, clearance_qty, damaged_qty, status, version`,
        [input.variant_id, input.quantity]
      );
      if (stockRes.rowCount !== 1) {
        throw new InventoryError('NOT_FOUND', 'Variant not found or disabled');
      }

      const batchId = randomUUID();
      const batchRes = await client.query<InventoryBatchRow>(
        `INSERT INTO inventory_batches
         (id, lot_code, variant_id, origin_type, source_ref, qc_status, initial_qty, remaining_qty, note, received_at)
         VALUES ($1,$2,$3,'INBOUND',$4,'PENDING_QC',$5,$5,$6,clock_timestamp())
         RETURNING *, 0::int AS aging_days`,
        [batchId, cleanLotCode, input.variant_id, sourceRef, input.quantity, note]
      );

      await this.recordMovement(client, input.variant_id, null, input.operation_key, 'INBOUND_RECEIVE', 0, 0, {
        batchId,
        reason: note || `Nhập lô ${cleanLotCode} (+${input.quantity} chờ kiểm định QC)`,
        actorId,
        sourceRef: cleanLotCode,
        emitStock: false
      });

      const s = stockRes.rows[0];
      const result = {
        batch: { ...batchRes.rows[0], sku: s.sku ?? null },
        stock: {
          variant_id: s.variant_id,
          on_hand_qty: s.on_hand_qty,
          reserved_qty: s.reserved_qty,
          available_qty: s.on_hand_qty - s.reserved_qty,
          pending_qc_qty: Number(s.pending_qc_qty ?? 0),
          rma_quarantine_qty: Number(s.rma_quarantine_qty ?? 0),
          clearance_qty: Number(s.clearance_qty ?? 0),
          damaged_qty: Number(s.damaged_qty ?? 0),
          status: s.status
        }
      };

      await client.query('UPDATE inventory_operations SET result=$2 WHERE operation_key=$1', [
        input.operation_key,
        JSON.stringify(result)
      ]);
      return result;
    });
  }

  /** End-of-day QC inspection: splits PENDING_QC inbound batch into AVAILABLE (sellable) and/or DAMAGED. */
  async qcInspectBatch(input: QcInspectInput) {
    assertUuid(input.batch_id, 'batch_id');
    assertNonNegativeInteger(input.pass_qty, 'pass_qty', 100000);
    assertNonNegativeInteger(input.fail_qty, 'fail_qty', 100000);
    assertIdentifier(input.operation_key, 'operation_key');
    if (input.pass_qty + input.fail_qty <= 0) {
      throw new InventoryError('VALIDATION_FAILED', 'pass_qty + fail_qty must be > 0');
    }
    const qcNote = (input.qc_note || '').trim() || null;
    const actorId = input.actor_id ? String(input.actor_id) : null;
    const requestHash = hashOf({
      batch_id: input.batch_id,
      pass_qty: input.pass_qty,
      fail_qty: input.fail_qty,
      qc_note: qcNote
    });

    return this.db.transaction(async client => {
      const ins = await client.query(
        'INSERT INTO inventory_operations(operation_key,request_hash) VALUES($1,$2) ON CONFLICT DO NOTHING RETURNING operation_key',
        [input.operation_key, requestHash]
      );
      if (!ins.rowCount) {
        const prior = await client.query<{ request_hash: string; result: unknown }>(
          'SELECT request_hash,result FROM inventory_operations WHERE operation_key=$1 FOR UPDATE',
          [input.operation_key]
        );
        if (prior.rows[0].request_hash !== requestHash)
          throw new InventoryError('IDEMPOTENCY_CONFLICT', 'QC inspection payload conflicts');
        return prior.rows[0].result;
      }

      const bRes = await client.query<InventoryBatchRow>(
        'SELECT * FROM inventory_batches WHERE id=$1 FOR UPDATE',
        [input.batch_id]
      );
      if (!bRes.rowCount) throw new InventoryError('NOT_FOUND', 'Batch not found');
      const batch = bRes.rows[0];
      if (batch.origin_type !== 'INBOUND' || batch.qc_status !== 'PENDING_QC') {
        throw new InventoryError('CONFLICT', 'Lô hàng này không ở trạng thái Chờ kiểm định QC');
      }
      const totalChecked = input.pass_qty + input.fail_qty;
      if (totalChecked !== Number(batch.remaining_qty)) {
        throw new InventoryError(
          'VALIDATION_FAILED',
          `Tổng số đạt (${input.pass_qty}) + lỗi (${input.fail_qty}) phải bằng số lượng lô (${batch.remaining_qty})`
        );
      }

      const stockRes = await client.query<StockRow>(
        `UPDATE inventory_stock
         SET pending_qc_qty = pending_qc_qty - $2,
             on_hand_qty = on_hand_qty + $3,
             damaged_qty = damaged_qty + $4,
             version = version + 1,
             updated_at = clock_timestamp()
         WHERE variant_id = $1 AND pending_qc_qty >= $2
         RETURNING variant_id, sku, on_hand_qty, reserved_qty, pending_qc_qty, rma_quarantine_qty, clearance_qty, damaged_qty, status, version`,
        [batch.variant_id, totalChecked, input.pass_qty, input.fail_qty]
      );
      if (stockRes.rowCount !== 1) {
        throw new InventoryError('CONFLICT', 'Inventory pending_qc_qty invariant violated');
      }

      let failedBatch: InventoryBatchRow | null = null;
      if (input.pass_qty > 0 && input.fail_qty === 0) {
        await client.query(
          `UPDATE inventory_batches
           SET qc_status='AVAILABLE', qc_by=$2, qc_at=clock_timestamp(), qc_note=$3, updated_at=clock_timestamp()
           WHERE id=$1`,
          [batch.id, actorId, qcNote]
        );
      } else if (input.pass_qty === 0 && input.fail_qty > 0) {
        await client.query(
          `UPDATE inventory_batches
           SET qc_status='DAMAGED', qc_by=$2, qc_at=clock_timestamp(), qc_note=$3, updated_at=clock_timestamp()
           WHERE id=$1`,
          [batch.id, actorId, qcNote]
        );
      } else {
        // Split: original batch holds passed units (AVAILABLE); child batch holds failed units (DAMAGED)
        await client.query(
          `UPDATE inventory_batches
           SET qc_status='AVAILABLE', initial_qty=$2, remaining_qty=$2,
               qc_by=$3, qc_at=clock_timestamp(), qc_note=$4, updated_at=clock_timestamp()
           WHERE id=$1`,
          [batch.id, input.pass_qty, actorId, qcNote]
        );
        const failId = randomUUID();
        const failCode = `${batch.lot_code}-FAIL`;
        const failInsert = await client.query<InventoryBatchRow>(
          `INSERT INTO inventory_batches
           (id, lot_code, variant_id, origin_type, source_ref, qc_status, initial_qty, remaining_qty,
            note, received_at, qc_by, qc_at, qc_note)
           VALUES ($1,$2,$3,'INBOUND',$4,'DAMAGED',$5,$5,$6,$7,$8,clock_timestamp(),$9)
           RETURNING *, 0::int AS aging_days`,
          [
            failId,
            failCode,
            batch.variant_id,
            batch.source_ref,
            input.fail_qty,
            batch.note,
            batch.received_at,
            actorId,
            qcNote || 'Không đạt kiểm định QC'
          ]
        );
        failedBatch = failInsert.rows[0];
      }

      if (input.pass_qty > 0) {
        await this.recordMovement(
          client,
          batch.variant_id,
          null,
          `${input.operation_key}:pass`,
          'QC_PASS',
          input.pass_qty,
          0,
          {
            batchId: batch.id,
            reason: qcNote || `Đạt QC lô ${batch.lot_code} (+${input.pass_qty} nhập kệ bán)`,
            actorId,
            sourceRef: batch.lot_code,
            emitStock: true
          }
        );
      }
      if (input.fail_qty > 0) {
        await this.recordMovement(
          client,
          batch.variant_id,
          null,
          `${input.operation_key}:fail`,
          'QC_FAIL',
          0,
          0,
          {
            batchId: failedBatch ? failedBatch.id : batch.id,
            reason: qcNote || `Không đạt QC lô ${batch.lot_code} (${input.fail_qty} lỗi)`,
            actorId,
            sourceRef: batch.lot_code,
            emitStock: false
          }
        );
      }

      const updatedBatch = await client.query<InventoryBatchRow>(
        `SELECT *, FLOOR(EXTRACT(EPOCH FROM (now() - received_at)) / 86400)::int AS aging_days
         FROM inventory_batches WHERE id=$1`,
        [batch.id]
      );
      const s = stockRes.rows[0];
      const result = {
        batch: { ...updatedBatch.rows[0], sku: s.sku ?? null },
        failed_batch: failedBatch,
        stock: {
          variant_id: s.variant_id,
          on_hand_qty: s.on_hand_qty,
          reserved_qty: s.reserved_qty,
          available_qty: s.on_hand_qty - s.reserved_qty,
          pending_qc_qty: Number(s.pending_qc_qty ?? 0),
          rma_quarantine_qty: Number(s.rma_quarantine_qty ?? 0),
          clearance_qty: Number(s.clearance_qty ?? 0),
          damaged_qty: Number(s.damaged_qty ?? 0),
          status: s.status
        }
      };

      await client.query('UPDATE inventory_operations SET result=$2 WHERE operation_key=$1', [
        input.operation_key,
        JSON.stringify(result)
      ]);
      return result;
    });
  }

  /** RMA quarantine receive: isolates returned units in rma_quarantine_qty with full RMA traceability. */
  async rmaQuarantineReceive(input: RmaQuarantineInput) {
    assertPositiveInteger(input.variant_id, 'variant_id', 2147483647);
    assertPositiveInteger(input.quantity, 'quantity', 10000);
    assertIdentifier(input.operation_key, 'operation_key');
    const rmaCode = String(input.rma_code || '').trim();
    if (rmaCode.length < 3 || rmaCode.length > 80) {
      throw new InventoryError('VALIDATION_FAILED', 'rma_code is required');
    }
    const note = (input.note || input.reason_code || 'Hàng khách hoàn trả chờ kiểm tra').trim();
    const actorId = input.actor_id ? String(input.actor_id) : 'system';
    const requestHash = hashOf({
      variant_id: input.variant_id,
      quantity: input.quantity,
      rma_code: rmaCode,
      order_id: input.order_id ?? null,
      reason_code: input.reason_code ?? null
    });

    return this.db.transaction(async client => {
      const ins = await client.query(
        'INSERT INTO inventory_operations(operation_key,request_hash) VALUES($1,$2) ON CONFLICT DO NOTHING RETURNING operation_key',
        [input.operation_key, requestHash]
      );
      if (!ins.rowCount) {
        const prior = await client.query<{ request_hash: string; result: unknown }>(
          'SELECT request_hash,result FROM inventory_operations WHERE operation_key=$1 FOR UPDATE',
          [input.operation_key]
        );
        if (prior.rows[0].request_hash !== requestHash)
          throw new InventoryError('IDEMPOTENCY_CONFLICT', 'RMA quarantine payload conflicts');
        return prior.rows[0].result;
      }

      const stockRes = await client.query<StockRow>(
        `UPDATE inventory_stock
         SET rma_quarantine_qty = rma_quarantine_qty + $2,
             version = version + 1,
             updated_at = clock_timestamp()
         WHERE variant_id = $1
         RETURNING variant_id, sku, on_hand_qty, reserved_qty, pending_qc_qty, rma_quarantine_qty, clearance_qty, damaged_qty, status, version`,
        [input.variant_id, input.quantity]
      );
      if (stockRes.rowCount !== 1) {
        throw new InventoryError('NOT_FOUND', 'Unknown inventory variant');
      }

      const batchId = randomUUID();
      const lotCode = `${rmaCode}-V${input.variant_id}-${batchId.slice(0, 4).toUpperCase()}`;
      const batchNote = input.order_id
        ? `Đơn #${input.order_id}${input.reason_code ? ` · Lý do: ${input.reason_code}` : ''}${input.note ? ` · ${input.note}` : ''}`
        : note;

      const batchRes = await client.query<InventoryBatchRow>(
        `INSERT INTO inventory_batches
         (id, lot_code, variant_id, origin_type, source_ref, qc_status, initial_qty, remaining_qty, note, received_at)
         VALUES ($1,$2,$3,'RMA_RETURN',$4,'PENDING_QC',$5,$5,$6,clock_timestamp())
         RETURNING *, 0::int AS aging_days`,
        [batchId, lotCode, input.variant_id, rmaCode, input.quantity, batchNote]
      );

      await this.recordMovement(client, input.variant_id, null, input.operation_key, 'RMA_QUARANTINE', 0, 0, {
        batchId,
        reason: batchNote,
        actorId,
        sourceRef: rmaCode,
        emitStock: false
      });

      const s = stockRes.rows[0];
      const result = {
        batch: { ...batchRes.rows[0], sku: s.sku ?? null },
        stock: {
          variant_id: s.variant_id,
          on_hand_qty: s.on_hand_qty,
          reserved_qty: s.reserved_qty,
          available_qty: s.status === 'ACTIVE' ? s.on_hand_qty - s.reserved_qty : 0,
          pending_qc_qty: Number(s.pending_qc_qty ?? 0),
          rma_quarantine_qty: Number(s.rma_quarantine_qty ?? 0),
          clearance_qty: Number(s.clearance_qty ?? 0),
          damaged_qty: Number(s.damaged_qty ?? 0),
          status: s.status
        }
      };

      await client.query('UPDATE inventory_operations SET result=$2 WHERE operation_key=$1', [
        input.operation_key,
        JSON.stringify(result)
      ]);
      return result;
    });
  }

  /** Admin resolves a quarantined RMA batch: RESTOCK_NEW (A-grade), CLEARANCE (B-grade), or DAMAGED. */
  async rmaResolveBatch(input: RmaResolveInput) {
    assertUuid(input.batch_id, 'batch_id');
    assertIdentifier(input.operation_key, 'operation_key');
    if (!['RESTOCK_NEW', 'CLEARANCE', 'DAMAGED'].includes(input.disposition)) {
      throw new InventoryError('VALIDATION_FAILED', 'disposition must be RESTOCK_NEW, CLEARANCE, or DAMAGED');
    }
    const qcNote = (input.qc_note || '').trim() || null;
    const actorId = input.actor_id ? String(input.actor_id) : null;
    const requestHash = hashOf({
      batch_id: input.batch_id,
      disposition: input.disposition,
      qc_note: qcNote
    });

    return this.db.transaction(async client => {
      const ins = await client.query(
        'INSERT INTO inventory_operations(operation_key,request_hash) VALUES($1,$2) ON CONFLICT DO NOTHING RETURNING operation_key',
        [input.operation_key, requestHash]
      );
      if (!ins.rowCount) {
        const prior = await client.query<{ request_hash: string; result: unknown }>(
          'SELECT request_hash,result FROM inventory_operations WHERE operation_key=$1 FOR UPDATE',
          [input.operation_key]
        );
        if (prior.rows[0].request_hash !== requestHash)
          throw new InventoryError('IDEMPOTENCY_CONFLICT', 'RMA resolve payload conflicts');
        return prior.rows[0].result;
      }

      const bRes = await client.query<InventoryBatchRow>(
        'SELECT * FROM inventory_batches WHERE id=$1 FOR UPDATE',
        [input.batch_id]
      );
      if (!bRes.rowCount) throw new InventoryError('NOT_FOUND', 'RMA batch not found');
      const batch = bRes.rows[0];
      if (batch.origin_type !== 'RMA_RETURN' || batch.qc_status !== 'PENDING_QC') {
        throw new InventoryError('CONFLICT', 'Lô hàng hoàn này đã được xử lý trước đó');
      }

      const qty = Number(batch.remaining_qty);
      const addOnHand = input.disposition === 'RESTOCK_NEW' ? qty : 0;
      const addClearance = input.disposition === 'CLEARANCE' ? qty : 0;
      const addDamaged = input.disposition === 'DAMAGED' ? qty : 0;
      const nextStatus =
        input.disposition === 'RESTOCK_NEW'
          ? 'AVAILABLE'
          : input.disposition === 'CLEARANCE'
            ? 'CLEARANCE'
            : 'DAMAGED';
      const movementType =
        input.disposition === 'RESTOCK_NEW'
          ? 'RMA_RESTOCK'
          : input.disposition === 'CLEARANCE'
            ? 'RMA_CLEARANCE'
            : 'RMA_DAMAGED';

      const stockRes = await client.query<StockRow>(
        `UPDATE inventory_stock
         SET rma_quarantine_qty = rma_quarantine_qty - $2,
             on_hand_qty = on_hand_qty + $3,
             clearance_qty = clearance_qty + $4,
             damaged_qty = damaged_qty + $5,
             version = version + 1,
             updated_at = clock_timestamp()
         WHERE variant_id = $1 AND rma_quarantine_qty >= $2
         RETURNING variant_id, sku, on_hand_qty, reserved_qty, pending_qc_qty, rma_quarantine_qty, clearance_qty, damaged_qty, status, version`,
        [batch.variant_id, qty, addOnHand, addClearance, addDamaged]
      );
      if (stockRes.rowCount !== 1) {
        throw new InventoryError('CONFLICT', 'Inventory rma_quarantine_qty invariant violated');
      }

      const updatedBatch = await client.query<InventoryBatchRow>(
        `UPDATE inventory_batches
         SET qc_status=$2, qc_by=$3, qc_at=clock_timestamp(), qc_note=$4, updated_at=clock_timestamp()
         WHERE id=$1
         RETURNING *, FLOOR(EXTRACT(EPOCH FROM (now() - received_at)) / 86400)::int AS aging_days`,
        [batch.id, nextStatus, actorId, qcNote]
      );

      await this.recordMovement(
        client,
        batch.variant_id,
        null,
        input.operation_key,
        movementType,
        addOnHand,
        0,
        {
          batchId: batch.id,
          reason: qcNote || `Xử lý hàng hoàn ${batch.source_ref || batch.lot_code}: ${input.disposition}`,
          actorId,
          sourceRef: batch.source_ref || batch.lot_code,
          emitStock: addOnHand > 0
        }
      );

      const s = stockRes.rows[0];
      const result = {
        batch: { ...updatedBatch.rows[0], sku: s.sku ?? null },
        stock: {
          variant_id: s.variant_id,
          on_hand_qty: s.on_hand_qty,
          reserved_qty: s.reserved_qty,
          available_qty: s.status === 'ACTIVE' ? s.on_hand_qty - s.reserved_qty : 0,
          pending_qc_qty: Number(s.pending_qc_qty ?? 0),
          rma_quarantine_qty: Number(s.rma_quarantine_qty ?? 0),
          clearance_qty: Number(s.clearance_qty ?? 0),
          damaged_qty: Number(s.damaged_qty ?? 0),
          status: s.status
        }
      };

      await client.query('UPDATE inventory_operations SET result=$2 WHERE operation_key=$1', [
        input.operation_key,
        JSON.stringify(result)
      ]);
      return result;
    });
  }

  /** Returns all variant stock rows with aggregated batch metadata (oldest batch age, pending counts). */
  async listStockOverview() {
    const r = await this.db.query<{
      variant_id: number;
      sku: string | null;
      on_hand_qty: number;
      reserved_qty: number;
      available_qty: number;
      pending_qc_qty: number;
      rma_quarantine_qty: number;
      clearance_qty: number;
      damaged_qty: number;
      status: 'ACTIVE' | 'DISABLED';
      last_sold_at: Date | null;
      oldest_available_received_at: Date | null;
      max_aging_days: number;
      pending_qc_batches: number;
      pending_rma_batches: number;
      active_batch_count: number;
      updated_at: Date;
    }>(
      `SELECT
         s.variant_id,
         s.sku,
         s.on_hand_qty,
         s.reserved_qty,
         CASE WHEN s.status = 'ACTIVE' THEN (s.on_hand_qty - s.reserved_qty) ELSE 0 END AS available_qty,
         s.pending_qc_qty,
         s.rma_quarantine_qty,
         s.clearance_qty,
         s.damaged_qty,
         s.status,
         s.last_sold_at,
         MIN(b.received_at) FILTER (WHERE b.qc_status = 'AVAILABLE' AND b.remaining_qty > 0) AS oldest_available_received_at,
         COALESCE(
           FLOOR(EXTRACT(EPOCH FROM (now() - MIN(b.received_at) FILTER (WHERE b.qc_status = 'AVAILABLE' AND b.remaining_qty > 0))) / 86400)::int,
           0
         ) AS max_aging_days,
         COUNT(b.id) FILTER (WHERE b.origin_type = 'INBOUND' AND b.qc_status = 'PENDING_QC')::int AS pending_qc_batches,
         COUNT(b.id) FILTER (WHERE b.origin_type = 'RMA_RETURN' AND b.qc_status = 'PENDING_QC')::int AS pending_rma_batches,
         COUNT(b.id) FILTER (WHERE b.qc_status = 'AVAILABLE' AND b.remaining_qty > 0)::int AS active_batch_count,
         s.updated_at
       FROM inventory_stock s
       LEFT JOIN inventory_batches b ON b.variant_id = s.variant_id
       GROUP BY s.variant_id
       ORDER BY s.variant_id ASC`
    );

    const kpis = {
      total_variants: r.rows.length,
      total_on_hand: 0,
      total_available: 0,
      total_reserved: 0,
      total_pending_qc: 0,
      total_rma_quarantine: 0,
      total_clearance: 0,
      total_damaged: 0,
      out_of_stock_variants: 0,
      low_stock_variants: 0,
      pending_qc_batches: 0,
      pending_rma_batches: 0
    };

    const items = r.rows.map(row => {
      const avail = Number(row.available_qty);
      kpis.total_on_hand += Number(row.on_hand_qty);
      kpis.total_available += avail;
      kpis.total_reserved += Number(row.reserved_qty);
      kpis.total_pending_qc += Number(row.pending_qc_qty);
      kpis.total_rma_quarantine += Number(row.rma_quarantine_qty);
      kpis.total_clearance += Number(row.clearance_qty);
      kpis.total_damaged += Number(row.damaged_qty);
      kpis.pending_qc_batches += Number(row.pending_qc_batches);
      kpis.pending_rma_batches += Number(row.pending_rma_batches);
      if (avail <= 0) kpis.out_of_stock_variants += 1;
      else if (avail <= 5) kpis.low_stock_variants += 1;
      return {
        ...row,
        last_sold_at: row.last_sold_at ? new Date(row.last_sold_at).toISOString() : null,
        oldest_available_received_at: row.oldest_available_received_at
          ? new Date(row.oldest_available_received_at).toISOString()
          : null,
        updated_at: new Date(row.updated_at).toISOString()
      };
    });

    return { items, kpis };
  }

  /** Lists inventory batches with optional filters (origin_type, qc_status, variant_id, min_aging_days). */
  async listBatches(filter?: {
    origin_type?: string;
    qc_status?: string;
    variant_id?: number;
    min_aging_days?: number;
    only_remaining?: boolean;
    sort?: 'newest' | 'oldest';
    limit?: number;
  }) {
    const clauses: string[] = [];
    const params: unknown[] = [];

    if (filter?.origin_type && filter.origin_type !== 'ALL') {
      params.push(filter.origin_type);
      clauses.push(`b.origin_type = $${params.length}`);
    }
    if (filter?.qc_status && filter.qc_status !== 'ALL') {
      params.push(filter.qc_status);
      clauses.push(`b.qc_status = $${params.length}`);
    }
    if (filter?.variant_id && Number.isSafeInteger(Number(filter.variant_id))) {
      params.push(Number(filter.variant_id));
      clauses.push(`b.variant_id = $${params.length}`);
    }
    if (filter?.only_remaining) {
      clauses.push(`b.remaining_qty > 0`);
    }
    if (typeof filter?.min_aging_days === 'number' && filter.min_aging_days > 0) {
      params.push(filter.min_aging_days);
      clauses.push(`FLOOR(EXTRACT(EPOCH FROM (now() - b.received_at)) / 86400) >= $${params.length}`);
    }

    const whereSql = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    const limit = Math.min(Math.max(Number(filter?.limit ?? 2000), 1), 5000);
    const orderSql =
      filter?.sort === 'oldest'
        ? `b.received_at ASC, b.id ASC`
        : `CASE WHEN b.qc_status = 'PENDING_QC' THEN 0 ELSE 1 END ASC, b.received_at DESC`;
    params.push(limit);

    const rowsRes = await this.db.query<InventoryBatchRow & { last_sold_at: Date | null }>(
      `SELECT
         b.*,
         s.sku,
         s.last_sold_at,
         FLOOR(EXTRACT(EPOCH FROM (now() - b.received_at)) / 86400)::int AS aging_days
       FROM inventory_batches b
       JOIN inventory_stock s ON s.variant_id = b.variant_id
       ${whereSql}
       ORDER BY ${orderSql}
       LIMIT $${params.length}`,
      params
    );

    const summaryRes = await this.db.query<{
      pending_inbound_batches: number;
      pending_inbound_qty: number;
      pending_rma_batches: number;
      pending_rma_qty: number;
      aging_0_30_qty: number;
      aging_31_60_qty: number;
      aging_61_90_qty: number;
      aging_over_90_qty: number;
      aging_over_30_batches: number;
    }>(
      `SELECT
         COUNT(*) FILTER (WHERE origin_type = 'INBOUND' AND qc_status = 'PENDING_QC')::int AS pending_inbound_batches,
         COALESCE(SUM(remaining_qty) FILTER (WHERE origin_type = 'INBOUND' AND qc_status = 'PENDING_QC'), 0)::int AS pending_inbound_qty,
         COUNT(*) FILTER (WHERE origin_type = 'RMA_RETURN' AND qc_status = 'PENDING_QC')::int AS pending_rma_batches,
         COALESCE(SUM(remaining_qty) FILTER (WHERE origin_type = 'RMA_RETURN' AND qc_status = 'PENDING_QC'), 0)::int AS pending_rma_qty,
         COALESCE(SUM(remaining_qty) FILTER (WHERE qc_status = 'AVAILABLE' AND remaining_qty > 0 AND EXTRACT(EPOCH FROM (now() - received_at)) / 86400 <= 30), 0)::int AS aging_0_30_qty,
         COALESCE(SUM(remaining_qty) FILTER (WHERE qc_status = 'AVAILABLE' AND remaining_qty > 0 AND EXTRACT(EPOCH FROM (now() - received_at)) / 86400 > 30 AND EXTRACT(EPOCH FROM (now() - received_at)) / 86400 <= 60), 0)::int AS aging_31_60_qty,
         COALESCE(SUM(remaining_qty) FILTER (WHERE qc_status = 'AVAILABLE' AND remaining_qty > 0 AND EXTRACT(EPOCH FROM (now() - received_at)) / 86400 > 60 AND EXTRACT(EPOCH FROM (now() - received_at)) / 86400 <= 90), 0)::int AS aging_61_90_qty,
         COALESCE(SUM(remaining_qty) FILTER (WHERE qc_status = 'AVAILABLE' AND remaining_qty > 0 AND EXTRACT(EPOCH FROM (now() - received_at)) / 86400 > 90), 0)::int AS aging_over_90_qty,
         COUNT(*) FILTER (WHERE qc_status = 'AVAILABLE' AND remaining_qty > 0 AND EXTRACT(EPOCH FROM (now() - received_at)) / 86400 > 30)::int AS aging_over_30_batches
       FROM inventory_batches`
    );

    const items = rowsRes.rows.map(b => ({
      ...b,
      received_at: new Date(b.received_at).toISOString(),
      qc_at: b.qc_at ? new Date(b.qc_at).toISOString() : null,
      created_at: new Date(b.created_at).toISOString(),
      updated_at: new Date(b.updated_at).toISOString(),
      last_sold_at: b.last_sold_at ? new Date(b.last_sold_at).toISOString() : null
    }));

    return { items, summary: summaryRes.rows[0] };
  }

  /** Expire one row per transaction to minimize lock hold time; multiple workers use SKIP LOCKED. */
  async expireBatch(limit = 20): Promise<number> {
    assertPositiveInteger(limit, 'limit', 100);
    let expired = 0;
    for (let i = 0; i < limit; i++) {
      const didExpire = await this.db.transaction(async client => {
        const pending = await client.query<Row>(
          `SELECT id,checkout_ref,status,expires_at FROM inventory_reservations
           WHERE status='ACTIVE' AND expires_at<=clock_timestamp()
           ORDER BY expires_at,id FOR UPDATE SKIP LOCKED LIMIT 1`
        );
        if (!pending.rows.length) return false;
        await this.releaseItems(client, pending.rows[0], 'EXPIRED');
        return true;
      });
      if (!didExpire) break;
      expired++;
    }
    return expired;
  }

  /** Only trusted Catalog consumer may provision new variants; never changes existing stock. */
  async ensureVariant(variantId: number, sku: string) {
    assertPositiveInteger(variantId, 'variant_id', 2147483647);
    assertIdentifier(sku, 'sku');
    return this.db.transaction(async client => {
      const insert = await client.query(
        `INSERT INTO inventory_stock(variant_id,sku,on_hand_qty,reserved_qty)
         VALUES($1,$2,0,0) ON CONFLICT DO NOTHING RETURNING variant_id`,
        [variantId, sku]
      );
      const stored = await client.query<{ sku: string | null }>(
        'SELECT sku FROM inventory_stock WHERE variant_id=$1 FOR UPDATE',
        [variantId]
      );
      if (!stored.rowCount || (stored.rows[0].sku !== null && stored.rows[0].sku !== sku))
        throw new InventoryError('CONFLICT', 'Variant ID mapped to another SKU');
      if (stored.rows[0].sku === null)
        await client.query('UPDATE inventory_stock SET sku=$2 WHERE variant_id=$1', [variantId, sku]);
      if (insert.rowCount) await this.emitStockChanged(client, variantId);
      return { variant_id: variantId, provisioned: true, created: insert.rowCount === 1 };
    });
  }

  async setVariantStatus(variantId: number, status: 'ACTIVE' | 'DISABLED') {
    assertPositiveInteger(variantId, 'variant_id', 2147483647);
    if (status !== 'ACTIVE' && status !== 'DISABLED')
      throw new InventoryError('VALIDATION_FAILED', 'Invalid stock status');
    return this.db.transaction(async client => {
      const r = await client.query(
        `UPDATE inventory_stock SET status=$2,version=version+1,updated_at=clock_timestamp()
         WHERE variant_id=$1 AND status<>$2 RETURNING variant_id`,
        [variantId, status]
      );
      if (r.rowCount) await this.emitStockChanged(client, variantId);
      const present = await client.query('SELECT 1 FROM inventory_stock WHERE variant_id=$1', [variantId]);
      if (!present.rowCount) throw new InventoryError('NOT_FOUND', 'Unknown variant');
      return { variant_id: variantId, status };
    });
  }
}
