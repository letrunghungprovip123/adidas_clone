// src/api/orderApi.js
import api from "./client";
import { getStorage } from "../utils/storages/getStorage";

const getAuthHeader = () => {
  const token = getStorage("access_token");
  return token ? { Authorization: `Bearer ${token}` } : {};
};

export const applyDiscount = (data) =>
  api.post("/discounts/apply", data, { headers: getAuthHeader() });

export const createPaymentIntent = (orderId, checkoutRef = null) =>
  api.post(
    "/orders/paymentIntent",
    {
      order_id: orderId,
      ...(checkoutRef ? { checkout_ref: checkoutRef } : {}),
    },
    { headers: getAuthHeader() }
  );

export const verifyOrderPayment = (orderId) =>
  api.post(`/orders/${orderId}/verify-payment`, {}, { headers: getAuthHeader() });

export const createOrder = (data) =>
  api.post("/orders", data, { headers: getAuthHeader() });

export const getOrderQuote = (data) =>
  api.post("/orders/quote", data, { headers: getAuthHeader() });

export const cancelOrder = (id, data = {}) =>
  api.post(`/orders/${id}/cancel`, data, { headers: getAuthHeader() });

export const getOrderUserId = () =>
  api.get("/orders", { headers: getAuthHeader() });

export const getOrderUserIdByOrderId = (id) =>
  api.get(`/orders/${id}`, { headers: getAuthHeader() });

export const lookupOrder = (data) =>
  api.post("/orders/lookup", data);

export const guestCancelOrder = (id, data = {}) =>
  api.post(`/orders/${id}/guest-cancel`, data);

export const createGuestOrder = (data) =>
  api.post("/orders/guest-checkout", data);

export const createOrderReturn = (orderId, data) =>
  api.post(`/api/v1/orders/${orderId}/returns`, data, {
    headers: getAuthHeader(),
  });

export const createGuestOrderReturn = (orderId, data) =>
  api.post(`/api/v1/orders/${orderId}/guest-returns`, data);

export const getOrderReturns = (orderId) =>
  api.get(`/api/v1/orders/${orderId}/returns`, {
    headers: getAuthHeader(),
  });
