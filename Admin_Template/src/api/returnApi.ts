import api from "./client";

export type ReturnStatus =
  | "REQUESTED"
  | "APPROVED"
  | "RECEIVED"
  | "REFUNDED"
  | "REJECTED";

export interface AdminReturnItemLine {
  id: number;
  return_id: number;
  order_item_id: number;
  product_id: number;
  variant_id: number;
  sku: string;
  product_name: string;
  size: string | null;
  color: string | null;
  ordered_qty: number;
  return_qty: number;
  unit_price_minor: number;
  line_refund_minor: number;
}

export interface AdminReturnRecord {
  id: number;
  rma_code: string;
  order_id: number;
  order_code: string;
  customer_id: number;
  customer_name?: string;
  customer_phone?: string;
  contact_email?: string;
  order_payment_method?: string;
  order_payable_minor?: number;
  status: ReturnStatus;
  reason_code: string;
  reason_detail: string;
  evidence_urls: string[];
  return_ratio: number;
  returned_subtotal_minor: number;
  refund_minor: number;
  refund_method: "STRIPE_REFUND" | "BANK_TRANSFER" | "LOYALTY_CREDIT";
  bank_info?: {
    bank_name?: string;
    account_number?: string;
    account_holder?: string;
  } | null;
  payment_refund_id: string | null;
  inventory_restocked: boolean;
  loyalty_reversed: boolean;
  loyalty_points_clawed_back: number;
  loyalty_points_refunded: number;
  loyalty_credit_points_granted: number;
  admin_note: string | null;
  reviewed_by: string | null;
  created_at: string;
  approved_at: string | null;
  received_at: string | null;
  refunded_at: string | null;
  rejected_at: string | null;
  items: AdminReturnItemLine[];
}

export interface AdminReturnListKpis {
  total_count: number;
  requested_count: number;
  approved_count: number;
  received_count: number;
  refunded_count: number;
  rejected_count: number;
  total_refunded_minor: number;
}

export const getAdminReturns = async (params?: {
  page?: number;
  limit?: number;
  status?: string;
  q?: string;
}) => await api.get("/api/v1/admin/returns", { params });

export const getAdminReturnDetail = async (id: number) =>
  await api.get(`/api/v1/admin/returns/${id}`);

export const reviewAdminReturn = async (
  id: number,
  payload: { action: "APPROVED" | "REJECTED"; admin_note?: string }
) => await api.patch(`/api/v1/admin/returns/${id}/review`, payload);

export const receiveAdminReturn = async (
  id: number,
  payload?: { admin_note?: string }
) => await api.patch(`/api/v1/admin/returns/${id}/receive`, payload || {});

export const settleAdminReturn = async (
  id: number,
  payload?: { admin_note?: string }
) => await api.post(`/api/v1/admin/returns/${id}/settle`, payload || {});
