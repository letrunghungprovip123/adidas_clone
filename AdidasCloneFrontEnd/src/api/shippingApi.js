import api from "./client";

export const getProvinces = async () => {
  const res = await api.get("/shipping/provinces");
  return res.data?.data || res.data || [];
};

export const getDistricts = async (provinceId) => {
  if (!provinceId) return [];
  const res = await api.get(`/shipping/districts/${provinceId}`);
  return res.data?.data || res.data || [];
};

export const getWards = async (districtId) => {
  if (!districtId) return [];
  const res = await api.get(`/shipping/wards/${districtId}`);
  return res.data?.data || res.data || [];
};

export const getShippingFeeQuote = async (data) => {
  const res = await api.post("/shipping/fee-quote", data);
  return res.data?.data || res.data;
};
