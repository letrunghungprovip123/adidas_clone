import api from "./client";

export interface ReviewItem {
  id: number;
  product_id: number;
  product_name?: string;
  user_id: number;
  user_name?: string;
  rating: number;
  comment: string;
  status: "VISIBLE" | "HIDDEN";
  created_at: string;
}

export interface ReviewListResponse {
  data: ReviewItem[];
  total: number;
  page: number;
  limit: number;
}

export const getReviews = async (params?: {
  page?: number;
  limit?: number;
  status?: string;
  productId?: number;
}): Promise<ReviewListResponse> => {
  if (params?.productId) {
    const res = await api.get(`/reviews/${params.productId}`, { params });
    const payload = res.data?.data || res.data;
    return Array.isArray(payload)
      ? { data: payload, total: payload.length, page: 1, limit: payload.length }
      : payload;
  }
  const res = await api.get("/admin/reviews", { params });
  return res.data?.data || res.data;
};

export const moderateReview = async (
  reviewId: number,
  show: boolean
): Promise<{ id: number; status: "VISIBLE" | "HIDDEN" }> => {
  const res = await api.patch(`/admin/reviews/${reviewId}/moderate`, { show });
  return res.data?.data || res.data;
};
