import api from "./client";

export type AnalyticsRange = "7d" | "30d" | "90d" | "all";

export interface AnalyticsKpis {
  net_revenue_minor: number;
  gross_revenue_minor: number;
  discount_total_minor: number;
  loyalty_discount_minor: number;
  loyalty_points_used: number;
  loyalty_points_earned: number;
  shipping_total_minor: number;
  aov_minor: number;
  total_orders: number;
  valid_orders: number;
  delivered_orders: number;
  in_transit_orders: number;
  processing_orders: number;
  pending_payment_orders: number;
  cancelled_orders: number;
  expired_orders: number;
  fulfillment_rate: number;
  total_customers?: number;
  prev_net_revenue_minor: number | null;
  prev_total_orders: number | null;
  revenue_growth_pct: number | null;
  orders_growth_pct: number | null;
}

export interface AnalyticsTimeSeriesPoint {
  bucket_key: string;
  label: string;
  net_revenue_minor: number;
  gross_revenue_minor: number;
  orders_count: number;
  valid_orders_count: number;
  delivered_count: number;
}

export interface AnalyticsStatusBreakdownItem {
  status: string;
  count: number;
  amount_minor: number;
}

export interface AnalyticsPaymentSplitItem {
  payment_method: string;
  orders_count: number;
  valid_orders_count: number;
  net_revenue_minor: number;
  share_pct: number;
}

export interface AnalyticsTopProductItem {
  rank: number;
  product_id: number;
  product_name: string;
  sku: string;
  units_sold: number;
  revenue_minor: number;
  order_count: number;
  revenue_share_pct: number;
}

export interface AnalyticsSummaryResponse {
  range: AnalyticsRange;
  generated_at: string;
  kpis: AnalyticsKpis;
  time_series: AnalyticsTimeSeriesPoint[];
  status_breakdown: AnalyticsStatusBreakdownItem[];
  payment_method_split: AnalyticsPaymentSplitItem[];
  top_products: AnalyticsTopProductItem[];
}

export const getAnalyticsSummary = async (range: AnalyticsRange = "30d") =>
  await api.get("/api/v1/admin/analytics/summary", {
    params: { range },
  });
