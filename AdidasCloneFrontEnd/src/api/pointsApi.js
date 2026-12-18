import api from "./client";
import { getStorage } from "../utils/storages/getStorage";

const getAuthHeader = () => {
  const token = getStorage("access_token");
  return token ? { Authorization: `Bearer ${token}` } : {};
};

export const getPointsUser = () => {
  return api.get("/loyalty-point/me", { headers: getAuthHeader() });
};

export const getPointsLedger = (page = 1, limit = 10) => {
  return api.get(`/loyalty-point/ledger?page=${page}&limit=${limit}`, {
    headers: getAuthHeader(),
  });
};
