import React, { useState, useEffect } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Trash2, Edit2, Award } from "lucide-react";
import { useCartStore } from "../store/cartStore";
import useUserStore from "../store/userStore";
import { path } from "../common/path/path";
import { getProductById } from "../api/productApi";
import { Modal, Radio, Tooltip, Button, message } from "antd";

const CartItemsPage = () => {
  const navigate = useNavigate();
  const { items, updateQuantity, removeItem, getTotal, updateItem, fetchCart } =
    useCartStore();
  const { user } = useUserStore();

  useEffect(() => {
    fetchCart?.();
  }, [fetchCart]);

  const subtotal = getTotal();
  const total = subtotal;

  const getItemStockInfo = (item) => {
    const vId = item.size?.variant_id;
    const variants = item.product?.product_variants || item.product?.variants || [];
    const matched = vId
      ? variants.find((v) => v.id === vId)
      : variants.find((v) => v.size === item.size?.size && (!item.size?.color || v.color === item.size?.color));
    const avail = item.size?.available_qty ?? matched?.available_qty;
    const isOutOfStock = avail !== undefined && avail !== null && Number(avail) <= 0;
    const isExceedStock = avail !== undefined && avail !== null && !isOutOfStock && item.quantity > Number(avail);
    return { avail, isOutOfStock, isExceedStock };
  };

  const hasStockError = items.some((item) => {
    const { isOutOfStock, isExceedStock } = getItemStockInfo(item);
    return isOutOfStock || isExceedStock;
  });

  const colorHexMap = {
    Vàng: "#FFD700",
    Xanh: "#1E90FF",
    "Xanh Dương": "#007AFF",
    "Xanh dương": "#007AFF",
    "Xanh navy": "#000080",
    Đỏ: "#FF3B30",
    Xám: "#A9A9A9",
    Đen: "#000000",
    Trắng: "#FFFFFF",
    Hồng: "#FF69B4",
    Tím: "#800080",
    Cam: "#FFA500",
    "Bạc/Trắng": "#E5E5E5",
    "Đỏ/Đen": "#8B0000",
    "Đen/Đỏ": "#8B0000",
    "Trắng/Xanh": "#B0E0E6",
    "Trắng/Xám/Đỏ": "#DCDCDC",
    "Đen/Trắng": "#333333",
    "Cam/Đen": "#FF7F50",
    "Trắng/Đen": "#F5F5F5",
    "Trắng/Xanh Navy": "#4682B4",
    "Xanh Navy/Trắng": "#000080",
    "Trắng/Xanh Lá": "#2E8B57",
    "Hồng/Trắng": "#FFB6C1",
  };

  const [editItem, setEditItem] = useState(null);

  const formatPrice = (price) =>
    new Intl.NumberFormat("vi-VN").format(price) + "đ";

  const handleCheckout = () => navigate(path.cartCheckout);

  if (items.length === 0) {
    return (
      <div className="min-h-screen bg-white flex items-center justify-center">
        <div className="text-center">
          <p className="text-xl text-gray-600 mb-4">Giỏ hàng trống</p>
          <Link
            to="/"
            className="px-6 py-3 bg-black text-white rounded-full hover:bg-gray-800"
          >
            Tiếp tục mua sắm
          </Link>
        </div>
      </div>
    );
  }

  return (
    <>
      {/* ==== UPDATE MODAL ==== */}
      <Modal
        open={!!editItem}
        onCancel={() => setEditItem(null)}
        footer={null}
        centered
        width={420}
      >
        {editItem && (
          <UpdateModalContent
            editItem={editItem}
            setEditItem={setEditItem}
            updateItem={updateItem}
            colorHexMap={colorHexMap}
          />
        )}
      </Modal>

      {/* ==== CART PAGE ==== */}
      <div className="min-h-screen bg-white">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
            {/* LEFT */}
            <div className="lg:col-span-2">
              <h1 className="text-2xl font-medium mb-8">
                Giỏ hàng ({items.length})
              </h1>

              <div className="space-y-8">
                {items.map((item) => {
                  const { avail, isOutOfStock, isExceedStock } = getItemStockInfo(item);
                  const isMaxReached = avail !== undefined && avail !== null && item.quantity >= Number(avail);

                  return (
                    <div
                      key={`${item.product.id}-${item.size.size}`}
                      className={`flex gap-6 pb-8 border-b border-gray-200 transition ${
                        isOutOfStock ? "opacity-75 bg-red-50/20 p-2 rounded" : ""
                      }`}
                    >
                      <Link
                        to={`/detail-product/${item.product.id}`}
                        className="flex-shrink-0"
                      >
                        <img
                          src={
                            item.product.product_images?.[0]?.image_url ||
                            "/placeholder.jpg"
                          }
                          alt={item.product.name}
                          className="w-40 h-40 object-cover rounded"
                        />
                      </Link>

                      <div className="flex-grow">
                        <div className="flex justify-between">
                          <div>
                            <h3 className="font-medium text-lg">
                              {item.product.name}
                            </h3>

                            <p className="text-gray-600 mt-1">
                              {item.product.description}
                            </p>

                            {/* COLOR */}
                            <div className="flex items-center gap-2 mt-2">
                              <span className="text-gray-600">Màu sắc:</span>
                              <div
                                className="w-5 h-5 rounded-full border"
                                style={{
                                  backgroundColor:
                                    colorHexMap[item.size.color] || "#999",
                                  borderColor:
                                    item.size.color === "Trắng"
                                      ? "#ccc"
                                      : "transparent",
                                }}
                              />
                              <span className="text-gray-600">
                                {item.size.color}
                              </span>
                            </div>

                            {/* SIZE */}
                            <p className="text-gray-600 mt-2">
                              Kích cỡ: {formatSizeLabel(item.size.size)}
                            </p>

                            {/* STOCK STATUS BADGES */}
                            {isOutOfStock && (
                              <div className="mt-2.5 flex items-center gap-2">
                                <span className="inline-block px-2.5 py-1 text-xs font-semibold bg-red-600 text-white rounded">
                                  Hết hàng
                                </span>
                                <span className="text-xs text-red-600 font-medium">
                                  Vui lòng xóa để tiếp tục thanh toán
                                </span>
                              </div>
                            )}

                            {isExceedStock && (
                              <div className="mt-2.5 flex items-center gap-2">
                                <span className="inline-block px-2 py-0.5 text-xs font-semibold bg-amber-100 text-amber-700 rounded border border-amber-200">
                                  Kho chỉ còn {avail} cái
                                </span>
                                <span className="text-xs text-amber-600">
                                  Vui lòng giảm số lượng
                                </span>
                              </div>
                            )}

                            <button
                              onClick={() =>
                                setEditItem({
                                  item,
                                  newSize: {
                                    size: item.size.size,
                                    color: item.size.color,
                                  },
                                })
                              }
                              className="mt-2 text-sm text-blue-600 hover:underline flex items-center gap-1"
                            >
                              <Edit2 size={14} /> Thay đổi
                            </button>
                          </div>

                          <p className="font-medium">
                            {formatPrice(item.product.price)}
                          </p>
                        </div>

                        {/* ACTIONS */}
                        <div className="flex items-center gap-4 mt-6">
                          <div className="flex items-center gap-3 border border-gray-300 rounded-full px-4 py-2">
                            <button
                              onClick={() =>
                                removeItem(item.product.id, item.size.size)
                              }
                              title="Xóa sản phẩm"
                            >
                              <Trash2 size={18} className="text-red-500 hover:text-red-700" />
                            </button>

                            <button
                              onClick={() =>
                                updateQuantity(
                                  item.product.id,
                                  item.size.size,
                                  -1
                                )
                              }
                              className="text-xl hover:text-gray-600"
                            >
                              −
                            </button>

                            <span className="w-8 text-center font-medium">
                              {item.quantity}
                            </span>

                            <button
                              disabled={isMaxReached}
                              onClick={() =>
                                updateQuantity(item.product.id, item.size.size, 1)
                              }
                              className={`text-xl ${
                                isMaxReached
                                  ? "opacity-30 cursor-not-allowed"
                                  : "hover:text-gray-600 cursor-pointer"
                              }`}
                              title={isMaxReached ? "Đã đạt giới hạn tồn kho" : "Tăng số lượng"}
                            >
                              +
                            </button>
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* RIGHT */}
            <div className="lg:col-span-1">
              <div className="bg-white sticky top-8">
                <h2 className="text-2xl font-medium mb-6">Tóm tắt đơn hàng</h2>

                <div className="space-y-4 mb-6">
                  <div className="flex justify-between items-center">
                    <span>Tạm tính</span>
                    <span className="font-medium">{formatPrice(subtotal)}</span>
                  </div>

                  <div className="flex justify-between">
                    <span>Phí giao hàng dự kiến</span>
                    <span className="font-medium">Tính ở bước thanh toán</span>
                  </div>
                </div>

                <div className="border-t border-b border-gray-200 py-4 mb-6">
                  <div className="flex justify-between">
                    <span className="font-medium">Tổng tạm tính</span>
                    <span className="font-medium">{formatPrice(total)}</span>
                  </div>
                </div>

                <button
                  disabled={hasStockError}
                  onClick={handleCheckout}
                  className={`w-full inline-flex justify-center items-center py-4 rounded-full font-medium transition ${
                    hasStockError
                      ? "bg-gray-300 text-gray-500 cursor-not-allowed"
                      : "bg-black text-white hover:bg-gray-800 cursor-pointer"
                  }`}
                >
                  {user ? "Thanh toán thành viên" : "Tiến hành thanh toán"}
                </button>

                {total > 0 && (
                  <div className="mt-4 p-3.5 bg-gray-50 rounded-2xl border border-gray-200/90 flex items-center gap-3">
                    <div className="w-8 h-8 rounded-full bg-black text-white flex items-center justify-center flex-shrink-0">
                      <Award size={16} />
                    </div>
                    <div className="text-[12px] text-gray-600 leading-snug">
                      <span className="font-semibold text-black uppercase tracking-wider block text-[11px] mb-0.5">
                        Nike Member Rewards
                      </span>
                      Tích lũy ước tính{" "}
                      <strong className="text-black font-bold">
                        +{Math.round(total * 0.01).toLocaleString()} PTS
                      </strong>{" "}
                      (1% giá trị đơn) khi hoàn tất thanh toán.
                    </div>
                  </div>
                )}

                {hasStockError && (
                  <p className="text-red-500 text-xs mt-3 text-center leading-relaxed">
                    Giỏ hàng có sản phẩm hết hàng hoặc vượt quá số lượng tồn kho. Vui lòng điều chỉnh hoặc xóa sản phẩm để tiếp tục thanh toán.
                  </p>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    </>
  );
};

export default CartItemsPage;

/* ============================================================
   UPDATE MODAL CONTENT
============================================================ */

const APPAREL_SIZE_ORDER = ["XS", "S", "M", "L", "XL", "XXL", "ONE SIZE"];

const sortSizeLabels = (a, b) => {
  const numA = parseFloat(a);
  const numB = parseFloat(b);
  if (!Number.isNaN(numA) && !Number.isNaN(numB)) return numA - numB;
  const idxA = APPAREL_SIZE_ORDER.indexOf(String(a).trim().toUpperCase());
  const idxB = APPAREL_SIZE_ORDER.indexOf(String(b).trim().toUpperCase());
  if (idxA !== -1 && idxB !== -1) return idxA - idxB;
  if (idxA !== -1) return -1;
  if (idxB !== -1) return 1;
  return String(a).localeCompare(String(b));
};

const formatSizeLabel = (size) => {
  const s = String(size || "").trim();
  return /^\d+(\.\d+)?$/.test(s) ? `EU ${s}` : s;
};

const UpdateModalContent = ({
  editItem,
  setEditItem,
  updateItem,
  colorHexMap,
}) => {
  const [messageApi, contextHolder] = message.useMessage();
  const productId = editItem.item.product.id;

  // Fetch live product detail so variants & available_qty stay 100% synced with Detail Page
  const { data: liveProduct } = useQuery({
    queryKey: ["product", String(productId)],
    queryFn: () => getProductById(productId),
    select: (res) => res?.data,
    staleTime: 30_000,
  });

  const rawVariants = Array.isArray(liveProduct?.variants)
    ? liveProduct.variants
    : Array.isArray(liveProduct?.product_variants)
    ? liveProduct.product_variants
    : Array.isArray(editItem.item.product.product_variants)
    ? editItem.item.product.product_variants
    : Array.isArray(editItem.item.product.variants)
    ? editItem.item.product.variants
    : [];

  const isVariantInStock = (v) =>
    v &&
    v.status !== "DISABLED" &&
    (v.available_qty === undefined || v.available_qty === null || Number(v.available_qty) > 0);

  // Only expose variants that are actually purchasable (in stock), matching Detail Page
  const inStockVariants = rawVariants.filter(isVariantInStock);
  const allColors = [...new Set(inStockVariants.map((v) => v.color).filter(Boolean))];

  const { size: selectedSize, color: selectedColor } = editItem.newSize;

  // Các biến thể còn hàng thuộc màu hiện tại (đã sắp xếp chuẩn)
  const variantsOfColor = inStockVariants
    .filter((v) => v.color === selectedColor)
    .sort((a, b) => sortSizeLabels(a.size, b.size));

  const sizesOfColor = variantsOfColor.map((v) => v.size);

  const matchedVariant = inStockVariants.find(
    (v) => v.color === selectedColor && String(v.size) === String(selectedSize)
  );

  // Tổ hợp hợp lệ (còn hàng)?
  const validCombo = Boolean(selectedColor && selectedSize && matchedVariant);

  // Chọn màu
  const handleSelectColor = (color) => {
    const colorSizes = inStockVariants
      .filter((v) => v.color === color)
      .map((v) => v.size);

    const newSize = colorSizes.includes(selectedSize) ? selectedSize : colorSizes[0] ?? null;

    setEditItem((prev) => ({
      ...prev,
      newSize: { color, size: newSize },
    }));
  };

  // Chọn size
  const handleSelectSize = (size) => {
    const valid = inStockVariants.some(
      (v) => v.color === selectedColor && String(v.size) === String(size)
    );

    if (!valid) {
      messageApi.error("Size này hiện đã hết hàng hoặc không tồn tại!");
      return;
    }

    setEditItem((prev) => ({
      ...prev,
      newSize: { ...prev.newSize, size },
    }));
  };

  // Update
  const confirmUpdate = () => {
    if (!selectedColor || !selectedSize) {
      messageApi.error("Vui lòng chọn màu và size hợp lệ trước khi cập nhật.");
      return;
    }

    if (!validCombo || !matchedVariant) {
      messageApi.error("Size này hiện đã hết hàng, vui lòng chọn size khác!");
      return;
    }

    updateItem(editItem.item.product.id, editItem.item.size, {
      color: matchedVariant.color,
      size: matchedVariant.size,
      variant_id: matchedVariant.id,
      available_qty:
        matchedVariant.available_qty !== undefined && matchedVariant.available_qty !== null
          ? Number(matchedVariant.available_qty)
          : undefined,
    });

    setEditItem(null);
  };

  return (
    <div className="p-3">
      {contextHolder}

      <h3 className="text-lg font-semibold mb-5">Cập nhật tùy chọn</h3>

      {/* COLOR */}
      <div className="mb-4">
        <p className="font-medium mb-2">
          Màu sắc
          {selectedColor && (
            <span className="text-gray-500 font-normal text-sm ml-2">
              ({selectedColor})
            </span>
          )}
        </p>
        <div className="flex gap-4 flex-wrap">
          {allColors.map((color) => (
            <Tooltip title={color} key={color}>
              <div
                onClick={() => handleSelectColor(color)}
                className={`w-8 h-8 rounded-full cursor-pointer border-2 transition-all ${
                  selectedColor === color ? "border-black scale-110" : "border-gray-300"
                }`}
                style={{
                  backgroundColor: colorHexMap[color] || "#999",
                }}
              />
            </Tooltip>
          ))}
        </div>
      </div>

      {/* SIZE */}
      <div className="mb-5">
        <p className="font-medium mb-2">Kích cỡ</p>

        {sizesOfColor.length === 0 ? (
          <p className="text-sm text-red-500">Màu này hiện tạm hết hàng.</p>
        ) : (
          <Radio.Group value={selectedSize} className="w-full">
            <div className="grid grid-cols-3 gap-2">
              {sizesOfColor.map((size) => (
                <Radio.Button
                  key={size}
                  value={size}
                  onClick={() => handleSelectSize(size)}
                  style={{ textAlign: "center" }}
                >
                  {formatSizeLabel(size)}
                </Radio.Button>
              ))}
            </div>
          </Radio.Group>
        )}
      </div>

      <div className="flex gap-3 mt-6">
        <Button block onClick={() => setEditItem(null)}>
          Hủy
        </Button>

        <Button type="primary" block disabled={!validCombo} onClick={confirmUpdate}>
          Cập nhật
        </Button>
      </div>
    </div>
  );
};


