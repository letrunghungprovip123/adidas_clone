// src/store/cartStore.js
import { create } from "zustand";
import { persist } from "zustand/middleware";
import api from "../api/client";

const hasAuthToken = () => {
  if (typeof window === "undefined") return false;
  const raw = localStorage.getItem("access_token");
  if (!raw) return false;
  return Boolean(raw.replace(/^["']|["']$/g, "").trim());
};

export const useCartStore = create(
  persist(
    (set, get) => ({
      items: [], // [{ product, size: { size, color, variant_id }, quantity }]

      // State for Nike "Added to Bag" flyout modal
      addedToBagModal: {
        isOpen: false,
        item: null, // { id, name, subtitle, size, color, price, image }
        timestamp: 0,
      },

      openAddedToBag: (itemData) => {
        set({
          addedToBagModal: {
            isOpen: true,
            item: itemData,
            timestamp: Date.now(),
          },
        });
      },

      closeAddedToBag: () => {
        set((state) => ({
          addedToBagModal: {
            ...state.addedToBagModal,
            isOpen: false,
          },
        }));
      },

      // Tải giỏ hàng từ server DB
      fetchCart: async () => {
        if (!hasAuthToken()) return;
        try {
          const res = await api.get("/cart");
          const cartData = res.data?.data || res.data;
          if (cartData && Array.isArray(cartData.items) && cartData.items.length > 0) {
            // Reconcile server variant quantities into local items
            const currentItems = get().items;
            const updated = currentItems.map((item) => {
              const vId = item.size?.variant_id || item.product?.product_variants?.find(
                (v) => v.size === item.size?.size
              )?.id;
              const serverMatch = cartData.items.find((si) => si.variant_id === vId);
              if (serverMatch) {
                return { ...item, quantity: serverMatch.quantity };
              }
              return item;
            });
            set({ items: updated });
          }
        } catch (err) {
          console.warn("Could not fetch server cart:", err);
        }
      },

      // Thêm vào giỏ (Optimistic + Server Sync)
      addItem: async (product, size) => {
        const sizeObj = typeof size === "object" && size !== null ? size : { size, color: "Mặc định" };
        const sizeKey = sizeObj.size || size;

        const variantId =
          sizeObj.variant_id ||
          product.product_variants?.find(
            (v) => v.size === sizeObj.size && (!sizeObj.color || v.color === sizeObj.color)
          )?.id ||
          product.variants?.find(
            (v) => v.size === sizeObj.size && (!sizeObj.color || v.color === sizeObj.color)
          )?.id ||
          product.product_variants?.[0]?.id;

        const matchedVariant =
          product.product_variants?.find((v) => v.id === variantId) ||
          product.variants?.find((v) => v.id === variantId);

        const availableQty = sizeObj.available_qty ?? matchedVariant?.available_qty;
        if (availableQty !== undefined && availableQty !== null && Number(availableQty) <= 0) {
          console.warn("Item is out of stock, cannot add to cart:", variantId);
          return false;
        }

        const enrichedSize = {
          ...sizeObj,
          variant_id: variantId,
          available_qty: availableQty !== undefined ? Number(availableQty) : undefined,
        };

        const rawImages = product.product_images || product.images || [];
        const imageUrl =
          (Array.isArray(rawImages) && rawImages.length > 0
            ? typeof rawImages[0] === "string"
              ? rawImages[0]
              : rawImages[0]?.image_url
            : null) ||
          (typeof product.image === "string" ? product.image : null) ||
          "https://static.nike.com/a/images/t_web_pw_592_v2/f_auto/2a3501e4-8829-47f1-a949-ef6ff5cb2fb9/AIR+ZOOM+ALPHAFLY+NEXT%25+3+PRM.png";

        const subtitle =
          product.subtitle ||
          product.category?.name ||
          (typeof product.category === "string" ? product.category : null) ||
          (product.description && product.description.length < 50 ? product.description : null) ||
          "Giày & Thời trang thể thao";

        const modalItem = {
          id: product.id,
          name: product.name || "Sản phẩm Nike",
          subtitle,
          size: enrichedSize.size,
          color: enrichedSize.color,
          price: Number(product.price || 0),
          image: imageUrl,
          variantId,
        };

        set((state) => {
          const existing = state.items.find(
            (i) => i.product.id === product.id && (i.size?.size === sizeKey || i.size === sizeKey)
          );

          if (existing) {
            if (availableQty !== undefined && availableQty !== null && existing.quantity + 1 > Number(availableQty)) {
              console.warn("Quantity would exceed available stock");
              return state;
            }

            return {
              items: state.items.map((i) =>
                i.product.id === product.id && (i.size?.size === sizeKey || i.size === sizeKey)
                  ? { ...i, size: { ...i.size, ...enrichedSize }, quantity: i.quantity + 1 }
                  : i
              ),
              addedToBagModal: {
                isOpen: true,
                item: modalItem,
                timestamp: Date.now(),
              },
            };
          }

          return {
            items: [...state.items, { product, size: enrichedSize, quantity: 1 }],
            addedToBagModal: {
              isOpen: true,
              item: modalItem,
              timestamp: Date.now(),
            },
          };
        });

        // Server sync (only for authenticated Nike Member accounts; guests persist locally)
        if (variantId && hasAuthToken()) {
          try {
            await api.post("/cart/items", { variant_id: Number(variantId), quantity: 1 });
          } catch (err) {
            console.warn("Failed to sync cart item to server", err);
          }
        }
        return true;
      },

      // Zero-click sync for Agentic NikeAI `ADD_TO_CART` client action (no duplicate server POST, no overlapping modal)
      applyAiCartAdd: async (product, variant, quantity = 1, serverSynced = false) => {
        const qtyToAdd = Math.max(1, Math.min(10, Math.round(Number(quantity) || 1)));
        const enrichedSize = {
          size: String(variant?.size ?? "Standard"),
          color: String(variant?.color ?? "Default"),
          variant_id: variant?.id ? Number(variant.id) : undefined,
          available_qty:
            variant?.available_qty !== undefined ? Number(variant.available_qty) : undefined,
        };
        const sizeKey = enrichedSize.size;

        set((state) => {
          const existing = state.items.find(
            (i) => i.product.id === product.id && (i.size?.size === sizeKey || i.size === sizeKey)
          );

          if (existing) {
            const maxQty =
              enrichedSize.available_qty !== undefined && enrichedSize.available_qty > 0
                ? enrichedSize.available_qty
                : 99;
            const nextQty = Math.min(maxQty, existing.quantity + qtyToAdd);
            return {
              items: state.items.map((i) =>
                i.product.id === product.id && (i.size?.size === sizeKey || i.size === sizeKey)
                  ? { ...i, size: { ...i.size, ...enrichedSize }, quantity: nextQty }
                  : i
              ),
            };
          }

          return {
            items: [...state.items, { product, size: enrichedSize, quantity: qtyToAdd }],
          };
        });

        // Only sync to server if backend tool did not already persist it
        if (!serverSynced && enrichedSize.variant_id && hasAuthToken()) {
          try {
            await api.post("/cart/items", {
              variant_id: enrichedSize.variant_id,
              quantity: qtyToAdd,
            });
          } catch (err) {
            console.warn("Failed to sync AI cart item to server", err);
          }
        }
        return true;
      },

      // Cập nhật số lượng
      updateQuantity: async (productId, size, change) => {
        const sizeKey = typeof size === "object" && size !== null ? size.size : size;
        const currentItems = get().items;
        const target = currentItems.find(
          (i) => i.product.id === productId && (i.size?.size === sizeKey || i.size === sizeKey)
        );

        if (!target) return;

        const variantId =
          target.size?.variant_id ||
          target.product?.product_variants?.find(
            (v) => v.size === sizeKey
          )?.id;

        const matchedVariant = target.product?.product_variants?.find((v) => v.id === variantId);
        const availableQty = target.size?.available_qty ?? matchedVariant?.available_qty;

        if (change > 0 && availableQty !== undefined && availableQty !== null && target.quantity + change > Number(availableQty)) {
          console.warn("Cannot increment beyond available stock:", availableQty);
          return;
        }

        const newQty = Math.max(1, target.quantity + change);

        set((state) => ({
          items: state.items
            .map((i) =>
              i.product.id === productId && (i.size?.size === sizeKey || i.size === sizeKey)
                ? { ...i, quantity: newQty }
                : i
            )
            .filter((i) => i.quantity > 0),
        }));

        if (variantId && hasAuthToken()) {
          try {
            await api.patch(`/cart/items/${variantId}`, {
              variant_id: Number(variantId),
              quantity: newQty,
            });
          } catch (err) {
            console.warn("Failed to update cart item on server", err);
          }
        }
      },

      // Cập nhật size + color (đồng bộ variant_id, tồn kho & server cart)
      updateItem: async (productId, oldSizeObj, newSizeObj) => {
        const currentItems = get().items;
        const target = currentItems.find(
          (i) =>
            i.product.id === productId &&
            i.size?.size === oldSizeObj.size &&
            i.size?.color === oldSizeObj.color
        );
        if (!target) return false;

        const productVariants =
          target.product?.product_variants || target.product?.variants || [];
        const matchedVariant =
          (newSizeObj.variant_id
            ? productVariants.find((v) => v.id === newSizeObj.variant_id)
            : null) ||
          productVariants.find(
            (v) =>
              String(v.size) === String(newSizeObj.size) &&
              (!newSizeObj.color || v.color === newSizeObj.color)
          );

        const nextVariantId = newSizeObj.variant_id ?? matchedVariant?.id;
        const nextAvail =
          newSizeObj.available_qty !== undefined
            ? Number(newSizeObj.available_qty)
            : matchedVariant?.available_qty !== undefined &&
              matchedVariant?.available_qty !== null
            ? Number(matchedVariant.available_qty)
            : undefined;

        if (nextAvail !== undefined && nextAvail <= 0) {
          console.warn("Cannot switch cart item to out-of-stock variant:", nextVariantId);
          return false;
        }

        const enrichedNewSize = {
          ...newSizeObj,
          variant_id: nextVariantId,
          available_qty: nextAvail,
        };

        const oldVariantId =
          target.size?.variant_id ||
          productVariants.find(
            (v) =>
              String(v.size) === String(oldSizeObj.size) &&
              (!oldSizeObj.color || v.color === oldSizeObj.color)
          )?.id;

        const isSameCombo =
          String(oldSizeObj.size) === String(enrichedNewSize.size) &&
          oldSizeObj.color === enrichedNewSize.color;

        let finalQty = target.quantity;

        set((state) => {
          if (isSameCombo) {
            return {
              items: state.items.map((i) =>
                i === target ? { ...i, size: { ...i.size, ...enrichedNewSize } } : i
              ),
            };
          }

          const duplicate = state.items.find(
            (i) =>
              i.product.id === productId &&
              String(i.size?.size) === String(enrichedNewSize.size) &&
              i.size?.color === enrichedNewSize.color
          );

          if (duplicate) {
            const combined = duplicate.quantity + target.quantity;
            finalQty =
              nextAvail !== undefined ? Math.min(nextAvail, combined) : combined;
            return {
              items: state.items
                .filter(
                  (i) =>
                    !(
                      i.product.id === productId &&
                      i.size?.size === oldSizeObj.size &&
                      i.size?.color === oldSizeObj.color
                    )
                )
                .map((i) =>
                  i.product.id === productId &&
                  String(i.size?.size) === String(enrichedNewSize.size) &&
                  i.size?.color === enrichedNewSize.color
                    ? { ...i, size: { ...i.size, ...enrichedNewSize }, quantity: finalQty }
                    : i
                ),
            };
          }

          finalQty =
            nextAvail !== undefined
              ? Math.min(nextAvail, target.quantity)
              : target.quantity;

          return {
            items: state.items.map((i) =>
              i.product.id === productId &&
              i.size?.size === oldSizeObj.size &&
              i.size?.color === oldSizeObj.color
                ? { ...i, size: enrichedNewSize, quantity: finalQty }
                : i
            ),
          };
        });

        // Sync variant swap to backend cart when logged in
        if (!isSameCombo && hasAuthToken()) {
          try {
            if (oldVariantId && oldVariantId !== nextVariantId) {
              await api.delete(`/cart/items/${oldVariantId}`);
            }
            if (nextVariantId) {
              await api.post("/cart/items", {
                variant_id: Number(nextVariantId),
                quantity: finalQty,
              });
            }
          } catch (err) {
            console.warn("Failed to sync updated cart variant to server", err);
          }
        }
        return true;
      },

      // Xóa sản phẩm
      removeItem: async (productId, size) => {
        const sizeKey = typeof size === "object" && size !== null ? size.size : size;
        const currentItems = get().items;
        const target = currentItems.find(
          (i) => i.product.id === productId && (i.size?.size === sizeKey || i.size === sizeKey)
        );

        set((state) => ({
          items: state.items.filter(
            (i) => !(i.product.id === productId && (i.size?.size === sizeKey || i.size === sizeKey))
          ),
        }));

        const variantId =
          target?.size?.variant_id ||
          target?.product?.product_variants?.find(
            (v) => v.size === sizeKey
          )?.id;

        if (variantId && hasAuthToken()) {
          try {
            await api.delete(`/cart/items/${variantId}`);
          } catch (err) {
            console.warn("Failed to delete cart item on server", err);
          }
        }
      },

      // Xóa toàn bộ
      clearCart: async () => {
        set({ items: [] });
        if (!hasAuthToken()) return;
        try {
          await api.delete("/cart");
        } catch (err) {
          console.warn("Failed to clear cart on server", err);
        }
      },

      // Tính tổng
      getTotal: () =>
        get().items.reduce((sum, i) => sum + Number(i.product.price || 0) * i.quantity, 0),

      // Số lượng sản phẩm
      getCount: () => get().items.reduce((sum, i) => sum + i.quantity, 0),
    }),
    {
      name: "cart-storage",
      partialize: (state) => ({ items: state.items }),
    }
  )
);
