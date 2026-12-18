import api from "./client";

export interface AdminCategoryItem {
  id: number;
  name: string;
  slug: string;
  description: string | null;
  status: "ACTIVE" | "INACTIVE";
  parent_id: number | null;
  created_at: string;
  product_count: number;
  published_count: number;
}

export const getAdminCategories = async () =>
  await api.get("/api/v1/admin/catalog/categories");

export const createAdminCategory = async (data: {
  name: string;
  slug: string;
  description?: string | null;
}) => await api.post("/api/v1/admin/catalog/categories", data);

export const updateAdminCategory = async (
  id: number,
  data: {
    name?: string;
    slug?: string;
    description?: string | null;
  }
) => await api.patch(`/api/v1/admin/catalog/categories/${id}`, data);

export const setAdminCategoryStatus = async (
  id: number,
  status: "ACTIVE" | "INACTIVE"
) => await api.patch(`/api/v1/admin/catalog/categories/${id}/status`, { status });
