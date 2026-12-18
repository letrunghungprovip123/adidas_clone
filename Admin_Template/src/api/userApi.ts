import api from "./client";

export const getUser = async () => await api.get("/users");

export const createUser = async (data: any) => await api.post("/users", data);

export const updateUser = async (id: number, data: any) =>
  await api.patch(`/users/${id}`, data);

export const deleteUser = async (id: number) =>
  await api.delete(`/users/${id}`);

export const getUserById = async () => {
  const adminToken = localStorage.getItem("admin_token");

  return await api.get("/users/getById", {
    headers: {
      Authorization: `Bearer ${adminToken}`,
    },
  });
};

export interface LoyaltyWalletBalance {
  customer_id: number;
  posted_points: number;
  reserved_points: number;
  available_points: number;
  version: number;
  tier_code: "MEMBER" | "SILVER" | "GOLD" | "PLATINUM";
  tier_name: string;
  next_tier_name: string | null;
  next_tier_threshold: number | null;
  points_to_next_tier: number;
  progress_pct: number;
}

export interface LoyaltyLedgerEntry {
  id: string;
  entry_kind: "OPENING" | "EARN" | "REDEEM" | "REVERSAL" | "ADJUSTMENT";
  delta_points: string | number;
  source_type: "MIGRATION" | "ORDER" | "REFUND" | "ADMIN";
  source_ref: string;
  reason: string;
  created_at: string;
}

export const getUserLoyaltyWallet = async (
  userId: number,
  page = 1,
  limit = 50
) =>
  await api.get(`/api/v1/admin/users/${userId}/loyalty`, {
    params: { page, limit },
  });

export const adjustUserLoyaltyPoints = async (
  userId: number,
  payload: { delta_points: number; reason: string }
) => await api.post(`/api/v1/admin/users/${userId}/loyalty/adjust`, payload);

