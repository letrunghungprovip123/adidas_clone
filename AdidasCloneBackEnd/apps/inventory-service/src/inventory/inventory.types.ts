export type ReservationStatus = 'ACTIVE' | 'COMMITTED' | 'RELEASED' | 'EXPIRED';
export type ReservationItem = { variant_id: number; quantity: number };
export type ReserveRequest = {
  checkout_ref: string;
  idempotency_key: string;
  items: ReservationItem[];
  ttl_seconds?: number;
};
export type ReserveResult = {
  id: string; checkout_ref: string; status: ReservationStatus;
  expires_at: string; items: ReservationItem[];
};
export type AvailabilityResult = {
  variant_id: number; on_hand_qty: number; reserved_qty: number;
  available_qty: number; stock_version?: number; status: 'ACTIVE' | 'DISABLED';
  pending_qc_qty?: number; rma_quarantine_qty?: number;
  clearance_qty?: number; damaged_qty?: number;
  last_sold_at?: string | null;
};

export type BatchOriginType = 'INITIAL_SEED' | 'INBOUND' | 'RMA_RETURN' | 'MANUAL_ADJUST';
export type BatchQcStatus = 'PENDING_QC' | 'AVAILABLE' | 'CLEARANCE' | 'DAMAGED' | 'DEPLETED';
export type RmaDisposition = 'RESTOCK_NEW' | 'CLEARANCE' | 'DAMAGED';

export type InventoryBatchRow = {
  id: string;
  lot_code: string;
  variant_id: number;
  sku?: string | null;
  origin_type: BatchOriginType;
  source_ref: string | null;
  qc_status: BatchQcStatus;
  initial_qty: number;
  remaining_qty: number;
  note: string | null;
  received_at: string;
  qc_by: string | null;
  qc_at: string | null;
  qc_note: string | null;
  aging_days: number;
  created_at: string;
  updated_at: string;
};

export type InboundReceiveInput = {
  variant_id: number;
  quantity: number;
  lot_code?: string;
  source_ref?: string;
  note?: string;
  operation_key: string;
  actor_id?: string;
};

export type QcInspectInput = {
  batch_id: string;
  pass_qty: number;
  fail_qty: number;
  qc_note?: string;
  operation_key: string;
  actor_id?: string;
};

export type RmaQuarantineInput = {
  variant_id: number;
  quantity: number;
  rma_code: string;
  order_id?: number;
  reason_code?: string;
  note?: string;
  operation_key: string;
  actor_id?: string;
};

export type RmaResolveInput = {
  batch_id: string;
  disposition: RmaDisposition;
  qc_note?: string;
  operation_key: string;
  actor_id?: string;
};

export class InventoryError extends Error {
  constructor(public readonly code: string, message: string) { super(message); this.name = 'InventoryError'; }
}
export function assertPositiveInteger(value: unknown, name: string, upper = 1000000): asserts value is number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value <= 0 || value > upper)
    throw new InventoryError('VALIDATION_FAILED', name + ' must be a positive bounded integer');
}
export function assertNonNegativeInteger(value: unknown, name: string, upper = 1000000): asserts value is number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0 || value > upper)
    throw new InventoryError('VALIDATION_FAILED', name + ' must be a non-negative bounded integer');
}
export function assertIdentifier(value: unknown, name: string): asserts value is string {
  if (typeof value !== 'string' || value.length < 1 || value.length > 180 ||
      !/^[\w:.-]+$/.test(value))
    throw new InventoryError('VALIDATION_FAILED', name + ' must be a safe 1-180 character identifier');
}
export function assertUuid(value: unknown, name: string): asserts value is string {
  if (typeof value !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value))
    throw new InventoryError('VALIDATION_FAILED', name + ' must be a valid UUID');
}
