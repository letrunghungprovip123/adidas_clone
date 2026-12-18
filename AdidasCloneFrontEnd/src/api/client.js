import axios from "axios";

const resolveApiBaseUrl = () => {
  if (import.meta.env?.VITE_API_URL) return import.meta.env.VITE_API_URL;
  if (typeof window !== "undefined") {
    const host = window.location.hostname;
    if (host !== "localhost" && host !== "127.0.0.1") {
      return "/_api";
    }
  }
  return "http://localhost:4300";
};

const api = axios.create({
  baseURL: resolveApiBaseUrl(),
  headers: {
    "Content-Type": "application/json",
  },
});

// Auto-inject x-session-id for guest carts and Bearer token for logged-in users
api.interceptors.request.use((config) => {
  if (typeof window !== "undefined") {
    // 1. Guest session ID
    let sessionId = localStorage.getItem("guest_session_id");
    if (!sessionId) {
      sessionId =
        typeof crypto !== "undefined" && crypto.randomUUID
          ? crypto.randomUUID()
          : "sess-" + Math.random().toString(36).substring(2, 15);
      localStorage.setItem("guest_session_id", sessionId);
    }
    config.headers["x-session-id"] = sessionId;

    // 2. Authentication Bearer token
    let token = localStorage.getItem("access_token");
    if (token) {
      token = token.replace(/^["']|["']$/g, "").trim();
      if (token && !config.headers["Authorization"]) {
        config.headers["Authorization"] = `Bearer ${token}`;
      }
    }
  }
  return config;
});

// Single-flight refresh token rotation on 401 Unauthorized
let refreshPromise = null;

api.interceptors.response.use(
  (response) => response,
  async (error) => {
    const originalRequest = error?.config;
    const url = originalRequest?.url || "";
    const isAuthEndpoint =
      url.includes("/auth/login") ||
      url.includes("/auth/social-login") ||
      url.includes("/auth/refresh");
    const hadAuthHeader = !!originalRequest?.headers?.["Authorization"];

    if (
      error?.response?.status === 401 &&
      hadAuthHeader &&
      !isAuthEndpoint &&
      !originalRequest?._retry &&
      typeof window !== "undefined"
    ) {
      const rawRefresh = localStorage.getItem("refresh_token");
      const refreshToken = rawRefresh ? rawRefresh.replace(/^["']|["']$/g, "").trim() : "";

      if (refreshToken) {
        originalRequest._retry = true;
        try {
          if (!refreshPromise) {
            refreshPromise = axios
              .post(`${api.defaults.baseURL}/api/v1/auth/refresh`, {
                refresh_token: refreshToken,
              })
              .then((res) => {
                const payload = res.data?.data || res.data || {};
                const nextAccess = payload.access_token || payload.token;
                const nextRefresh = payload.refresh_token;
                if (!nextAccess) throw new Error("Missing refreshed access_token");
                localStorage.setItem("access_token", JSON.stringify(nextAccess));
                if (nextRefresh) {
                  localStorage.setItem("refresh_token", JSON.stringify(nextRefresh));
                }
                window.dispatchEvent(new Event("auth-change"));
                return nextAccess;
              })
              .finally(() => {
                refreshPromise = null;
              });
          }

          const newAccessToken = await refreshPromise;
          originalRequest.headers["Authorization"] = `Bearer ${newAccessToken}`;
          return api(originalRequest);
        } catch {
          localStorage.removeItem("access_token");
          localStorage.removeItem("refresh_token");
          window.dispatchEvent(new Event("auth-change"));
          return Promise.reject(error);
        }
      }

      localStorage.removeItem("access_token");
      localStorage.removeItem("refresh_token");
      window.dispatchEvent(new Event("auth-change"));
    }
    return Promise.reject(error);
  }
);

export default api;
