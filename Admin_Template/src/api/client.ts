import axios from "axios";

const VITE_API_URL = import.meta.env.VITE_API_URL;

const api = axios.create({
  baseURL: VITE_API_URL || "http://localhost:4300",
  headers: {
    "Content-Type": "application/json",
  },
});

// Auto-inject Admin Bearer Token
api.interceptors.request.use((config) => {
  if (typeof window !== "undefined") {
    const adminToken = localStorage.getItem("admin_token");
    if (adminToken && !config.headers.Authorization) {
      config.headers.Authorization = `Bearer ${adminToken}`;
    }
  }
  return config;
});

// Single-flight refresh token rotation on 401
let adminRefreshPromise: Promise<string> | null = null;

api.interceptors.response.use(
  (response) => response,
  async (error) => {
    const originalRequest = error?.config;
    const url = String(originalRequest?.url || "");
    const isAuthCall = url.includes("/auth/login") || url.includes("/auth/refresh");

    if (
      error?.response?.status === 401 &&
      !isAuthCall &&
      !originalRequest?._retry &&
      typeof window !== "undefined"
    ) {
      const refreshToken = localStorage.getItem("admin_refresh_token");
      if (refreshToken) {
        originalRequest._retry = true;
        try {
          if (!adminRefreshPromise) {
            adminRefreshPromise = axios
              .post(`${api.defaults.baseURL}/api/v1/auth/refresh`, {
                refresh_token: refreshToken,
              })
              .then((res) => {
                const payload = res.data?.data || res.data || {};
                const nextAccess = payload.access_token || payload.token;
                const nextRefresh = payload.refresh_token;
                if (!nextAccess) throw new Error("Missing refreshed access_token");
                localStorage.setItem("admin_token", nextAccess);
                if (nextRefresh) {
                  localStorage.setItem("admin_refresh_token", nextRefresh);
                }
                return nextAccess;
              })
              .finally(() => {
                adminRefreshPromise = null;
              });
          }
          const nextToken = await adminRefreshPromise;
          originalRequest.headers.Authorization = `Bearer ${nextToken}`;
          return api(originalRequest);
        } catch {
          localStorage.removeItem("admin_token");
          localStorage.removeItem("admin_refresh_token");
          localStorage.removeItem("admin_name");
          localStorage.removeItem("admin_email");
          return Promise.reject(error);
        }
      }

      localStorage.removeItem("admin_token");
      localStorage.removeItem("admin_refresh_token");
      localStorage.removeItem("admin_name");
      localStorage.removeItem("admin_email");
    }
    return Promise.reject(error);
  }
);

export default api;
