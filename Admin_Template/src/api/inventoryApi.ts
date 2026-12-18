import api from "./client";

export interface InventoryOverviewItem {
  variant_id: number;
  sku: string | null;
  product_id: number | null;
  product_name: string;
  product_slug: string | null;
  product_status: string | null;
  size: string;
  color: string;
  category_id: number | null;
  category_name: string;
  base_price_vnd: string;
  image_url: string | null;
  on_hand_qty: number;
  reserved_qty: number;
  available_qty: number;
  pending_qc_qty: number;
  rma_quarantine_qty: number;
  clearance_qty: number;
  damaged_qty: number;
  status: "ACTIVE" | "DISABLED";
  last_sold_at: string | null;
  oldest_available_received_at: string | null;
  max_aging_days: number;
  pending_qc_batches: number;
  pending_rma_batches: number;
  active_batch_count: number;
  updated_at: string;
}

export interface InventoryOverviewKpis {
  total_variants: number;
  total_on_hand: number;
  total_available: number;
  total_reserved: number;
  total_pending_qc: number;
  total_rma_quarantine: number;
  total_clearance: number;
  total_damaged: number;
  out_of_stock_variants: number;
  low_stock_variants: number;
  pending_qc_batches: number;
  pending_rma_batches: number;
}

export interface InventoryBatchRecord {
  id: string;
  lot_code: string;
  variant_id: number;
  sku: string | null;
  product_id: number | null;
  product_name: string;
  size: string;
  color: string;
  category_name: string;
  base_price_vnd: string;
  image_url: string | null;
  origin_type: "INITIAL_SEED" | "INBOUND" | "RMA_RETURN" | "MANUAL_ADJUST";
  source_ref: string | null;
  qc_status: "PENDING_QC" | "AVAILABLE" | "CLEARANCE" | "DAMAGED" | "DEPLETED";
  initial_qty: number;
  remaining_qty: number;
  note: string | null;
  received_at: string;
  qc_by: string | null;
  qc_at: string | null;
  qc_note: string | null;
  aging_days: number;
  last_sold_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface InventoryBatchSummary {
  pending_inbound_batches: number;
  pending_inbound_qty: number;
  pending_rma_batches: number;
  pending_rma_qty: number;
  aging_0_30_qty: number;
  aging_31_60_qty: number;
  aging_61_90_qty: number;
  aging_over_90_qty: number;
  aging_over_30_batches: number;
}

export const getInventoryOverview = async (params?: {
  q?: string;
  size?: string;
  color?: string;
  category?: string;
  filter?: string;
  page?: number;
  limit?: number;
}) => await api.get("/api/v1/admin/inventory/overview", { params });

export const getInventoryBatches = async (params?: {
  origin_type?: string;
  qc_status?: string;
  variant_id?: number;
  min_aging_days?: number;
  only_remaining?: boolean;
  q?: string;
}) => await api.get("/api/v1/admin/inventory/batches", { params });

export const getInventoryAging = async (params?: {
  bucket?: string;
  q?: string;
}) => await api.get("/api/v1/admin/inventory/aging", { params });

export const createInboundBatch = async (payload: {
  variant_id: number;
  quantity: number;
  lot_code?: string;
  source_ref?: string;
  note?: string;
}) => await api.post("/api/v1/admin/inventory/inbound", payload);

export const qcInspectBatch = async (
  batchId: string,
  payload: { pass_qty: number; fail_qty: number; qc_note?: string }
) => await api.post(`/api/v1/admin/inventory/batches/${batchId}/qc`, payload);

export const rmaResolveBatch = async (
  batchId: string,
  payload: {
    disposition: "RESTOCK_NEW" | "CLEARANCE" | "DAMAGED";
    qc_note?: string;
  }
) =>
  await api.post(
    `/api/v1/admin/inventory/batches/${batchId}/rma-resolve`,
    payload
  );
