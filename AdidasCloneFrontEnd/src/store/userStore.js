// src/store/userStore.js
import { create } from "zustand";
import { devtools, persist } from "zustand/middleware";
import api from "../api/client";
import { getStorage } from "../utils/storages/getStorage";
const useUserStore = create(
  persist(
    (set, get) => ({
      user: null,
      loading: false,
      initialized: false,

      fetchUser: async () => {
        let token = getStorage("access_token");
        if (!token) {
          set({ user: null, loading: false });
          return null;
        }

        token = typeof token === "string" ? token.replace(/^["']|["']$/g, "").trim() : token;
        set({ loading: true });
        try {
          const res = await api.get("/users/getById", {
            headers: { Authorization: `Bearer ${token}` },
          });
          let userData = res.data?.data || res.data || {};

          // Fallback if email or social_provider metadata is missing from /users/getById
          if (!userData?.email || userData?.social_provider === undefined) {
            try {
              const meRes = await api.get("/api/v1/auth/me", {
                headers: { Authorization: `Bearer ${token}` },
              });
              const account = meRes.data?.account || meRes.data?.data?.account || meRes.data;
              if (account) {
                userData = {
                  ...userData,
                  email: userData.email || account.email,
                  name: (!userData.name || userData.name === "User" || userData.name === "Guest")
                    ? (account.name || account.email?.split("@")[0] || userData.name)
                    : userData.name,
                  social_provider:
                    userData.social_provider ?? account.social_provider ?? null,
                  has_password:
                    userData.has_password ?? account.has_password,
                };
              }
            } catch {
              // best effort
            }
          }

          // JWT payload fallback for email & auth_provider
          try {
            const parts = token.split(".");
            if (parts.length === 3) {
              const b64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
              const payload = JSON.parse(decodeURIComponent(escape(atob(b64))));
              if (!userData?.email && payload?.email) {
                userData = { ...userData, email: payload.email };
              }
              if (!userData?.social_provider && payload?.auth_provider && payload.auth_provider !== "local") {
                userData = { ...userData, social_provider: payload.auth_provider };
              }
            }
          } catch {}

          // LocalStorage hint from social login button
          if (!userData?.social_provider) {
            const storedProvider = localStorage.getItem("auth_provider");
            if (storedProvider && storedProvider !== "local") {
              userData = { ...userData, social_provider: storedProvider };
            }
          }

          set({ user: userData, loading: false });
          return userData;
        } catch (err) {
          console.error("fetchUser failed:", err);
          set({ user: null, loading: false });
          return null;
        }
      },

      clearUser: () => {
        localStorage.removeItem("auth_provider");
        set({ user: null, loading: false });
      },
    }),
    {
      name: "user-store",
      partialize: (state) => ({ user: state.user }),
      onRehydrateStorage: () => (state, error) => {
        // Đợi 1 tick để chắc chắn đã hydrate
        setTimeout(() => {
          useUserStore.setState({ initialized: true });
        }, 0);
      },
    }
  )
);

export default useUserStore;
