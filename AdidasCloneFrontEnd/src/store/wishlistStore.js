// src/store/wishlistStore.js
import { create } from "zustand";
import { devtools } from "zustand/middleware";
import {
  getWishlists,
  addToWishlist,
  removeFromWishlist,
} from "../api/wishlistApi";
import { getProductById } from "../api/productApi";

export const useWishlistStore = create(
  devtools((set, get) => ({
    wishlist: [],
    loading: false,
    error: null,

    // ==== LẤY DANH SÁCH WISHLIST TỪ BACKEND ====
    fetchWishlist: async () => {
      const token = localStorage.getItem("access_token");
      if (!token) {
        set({ wishlist: [], loading: false, error: null });
        return;
      }

      try {
        set({ loading: true });

        const res = await getWishlists();
        const raw = res.data?.data ?? res.data ?? [];
        const rawList = Array.isArray(raw)
          ? raw
          : Array.isArray(raw?.data)
          ? raw.data
          : [];

        const hydrated = await Promise.all(
          rawList.map(async (item) => {
            if (item?.products && item.products.id) {
              return { ...item, id: item.id ?? item.product_id };
            }
            const productId = Number(item?.product_id ?? item?.id);
            if (!productId) return item;
            try {
              const prodRes = await getProductById(productId);
              const prod = prodRes?.data || prodRes;
              return {
                ...item,
                id: item.id ?? productId,
                product_id: productId,
                products: prod || {
                  id: productId,
                  name: `Nike Product #${productId}`,
                  price: 0,
                  gender: "Unisex",
                  brand: "Nike",
                  product_images: [],
                },
              };
            } catch {
              return {
                ...item,
                id: item.id ?? productId,
                product_id: productId,
                products: {
                  id: productId,
                  name: `Nike Product #${productId}`,
                  price: 0,
                  gender: "Unisex",
                  brand: "Nike",
                  product_images: [],
                },
              };
            }
          })
        );

        set({
          wishlist: hydrated,
          loading: false,
          error: null,
        });
      } catch (err) {
        set({
          error:
            err.response?.data?.detail ||
            err.response?.data?.message ||
            "Lỗi tải wishlist",
          loading: false,
        });
      }
    },

    // ==== THÊM SẢN PHẨM VÀO WISHLIST ====
    addItem: async (productId) => {
      try {
        await addToWishlist(productId);
        await get().fetchWishlist(); // cập nhật danh sách
      } catch (err) {
        throw err; // cho component xử lý toast
      }
    },

    // ==== XÓA KHỎI WISHLIST ====
    removeItem: async (productId) => {
      try {
        await removeFromWishlist(productId);
        await get().fetchWishlist();
      } catch (err) {
        throw err;
      }
    },

    // ==== KIỂM TRA SẢN PHẨM ĐÃ TỒN TẠI CHƯA ====
    exists: (productId) => {
      return get().wishlist.some(
        (item) => item.product_id === Number(productId)
      );
    },
  }))
);
