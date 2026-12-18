import api from "./client";

export const getAllOrder = async () => await api.get("/orders/all-orders");

export const getOrderById = async (id: number) =>
  await api.get(`/orders/all-orders/${id}`);

export const updateStatus = async (data: any, id: number) => {
  return await api.patch(`/orders/${id}/status`, data);
};

export const syncGhnWebhookStatus = async (
  trackingNumber: string,
  status: "storing" | "transporting" | "delivering" | "delivered" | "delivery_fail",
  clientOrderCode?: string
) => {
  return await api.post("/api/v1/webhooks/ghn", {
    OrderCode: trackingNumber,
    ClientOrderCode: clientOrderCode || "",
    Status: status,
    Type: "switch_status",
    Time: new Date().toISOString(),
  });
};
