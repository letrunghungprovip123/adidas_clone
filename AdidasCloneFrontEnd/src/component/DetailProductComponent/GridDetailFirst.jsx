import React, { useState, useEffect } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { getProductById } from "../../api/productApi";
import { getReviewByProduct, createReview } from "../../api/reviewApi";
import { getStorage } from "../../utils/storages/getStorage";
import { getFriendlyErrorMessage } from "../../utils/friendlyError";
import { path } from "../../common/path/path";
import Collapse from "../Collapse/Collapse";
import { Ruler } from "lucide-react";
import { Spin, message, Rate, Input, Button, List, Avatar, Empty } from "antd";
import SizeGuideModal from "./SizeGuideModal";
import { HeartIcon as HeartOutline } from "@heroicons/react/24/outline";
import { HeartIcon as HeartSolid } from "@heroicons/react/24/solid";
import { useCartStore } from "../../store/cartStore";
import useUserStore from "../../store/userStore";
import { useWishlistStore } from "../../store/wishlistStore";

import dayjs from "dayjs";
import relativeTime from "dayjs/plugin/relativeTime";
import "dayjs/locale/vi";

dayjs.extend(relativeTime);
dayjs.locale("vi");

// =============================================================
// =============== REVIEW SECTION — FULL VERSION ================
// =============================================================
const ReviewSection = ({ productId }) => {
  const queryClient = useQueryClient();
  const { user, fetchUser } = useUserStore();
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState("");
  const [messageApi, contextHolder] = message.useMessage();

  useEffect(() => {
    const token = getStorage("access_token");
    if (token && !user?.id) {
      fetchUser?.();
    }
  }, [user?.id, fetchUser]);

  const { data: reviews, isLoading } = useQuery({
    queryKey: ["reviews", productId],
    queryFn: () => getReviewByProduct(productId),
  });

  const mutation = useMutation({
    mutationFn: createReview,
    onSuccess: () => {
      messageApi.success("Đã gửi đánh giá!");
      setRating(0);
      setComment("");
      queryClient.invalidateQueries({ queryKey: ["reviews", productId] });
    },
    onError: (err) => {
      messageApi.error(
        getFriendlyErrorMessage(err, "Không thể gửi đánh giá. Vui lòng thử lại sau.")
      );
    },
  });

  const handleSubmit = () => {
    const token = getStorage("access_token");
    if (!user && !token) return messageApi.warning("Vui lòng đăng nhập để đánh giá");
    if (!rating) return messageApi.warning("Vui lòng chọn số sao");

    mutation.mutate({
      product_id: Number(productId),
      rating,
      comment,
      user_id: user?.id,
    });
  };

  return (
    <div className="space-y-5">
      {contextHolder}

      {/* FORM */}
      <div className="p-4 border rounded-lg bg-gray-50">
        <h4 className="font-semibold mb-2 text-[16px]">
          Viết đánh giá của bạn
        </h4>
        <Rate value={rating} onChange={setRating} />
        <Input.TextArea
          value={comment}
          onChange={(e) => setComment(e.target.value)}
          placeholder="Chia sẻ cảm nhận..."
          rows={3}
          className="mt-2"
        />
        <Button
          type="primary"
          onClick={handleSubmit}
          loading={mutation.isPending}
          className="mt-3"
        >
          Gửi đánh giá
        </Button>
      </div>

      {/* LIST */}
      {isLoading ? (
        <div className="text-center py-4">
          <Spin />
        </div>
      ) : reviews && reviews.length > 0 ? (
        <List
          itemLayout="horizontal"
          dataSource={reviews}
          renderItem={(item) => (
            <List.Item>
              <List.Item.Meta
                avatar={
                  <Avatar src={item.user?.avatar}>
                    {item.user?.name?.charAt(0) || "U"}
                  </Avatar>
                }
                title={
                  <div className="flex items-center gap-2">
                    <span className="font-medium">{item.user?.name}</span>
                    <Rate disabled value={item.rating} />
                    <span className="text-xs text-gray-500">
                      {dayjs(item.created_at).fromNow()}
                    </span>
                  </div>
                }
                description={item.comment}
              />
            </List.Item>
          )}
        />
      ) : (
        <Empty description="Chưa có đánh giá nào" />
      )}
    </div>
  );
};

// =============================================================
// ==================== PRODUCT DETAIL PAGE ====================
// =============================================================
const GridDetailFirst = () => {
  const { id } = useParams();
  const navigate = useNavigate();
  const { addItem } = useCartStore();
  const queryClient = useQueryClient();

  const [selectedSize, setSelectedSize] = useState(null);
  const [selectedColor, setSelectedColor] = useState(null);
  const [mainImage, setMainImage] = useState("");
  const [isSizeGuideOpen, setIsSizeGuideOpen] = useState(false);

  useEffect(() => {
    setSelectedSize(null);
    setSelectedColor(null);
    setMainImage("");
  }, [id]);

  const [messageApi, contextHolder] = message.useMessage();

  // Wishlist store
  const {
    exists,
    addItem: addWish,
    removeItem: removeWish,
  } = useWishlistStore();
  const isWishlisted = exists(id);

  // Query product
  const {
    data: product,
    isLoading,
    error,
  } = useQuery({
    queryKey: ["product", id],
    queryFn: () => getProductById(id),
    select: (res) => res.data,
  });

  // Wishlist Buttons
  const toggleWishlist = async () => {
    const token = getStorage("access_token");
    if (!token) {
      messageApi.warning("Vui lòng đăng nhập để thêm vào yêu thích");
      return navigate(path.signInPage);
    }

    if (isWishlisted) {
      await removeWish(Number(id));
      messageApi.success("Đã xóa khỏi yêu thích");
    } else {
      await addWish(Number(id));
      messageApi.success("Đã thêm vào yêu thích");
    }
  };

  const rawVariants = Array.isArray(product?.variants)
    ? product.variants
    : Array.isArray(product?.product_variants)
    ? product.product_variants
    : [];

  const rawImages = Array.isArray(product?.images)
    ? product.images
    : Array.isArray(product?.product_images)
    ? product.product_images
    : [];

  // Colors from variants
  const colors = [...new Set(rawVariants.map((v) => v.color).filter(Boolean))];

  // Fallback attributes when product has no variants in DB
  const attrColor = product?.attributes?.color;
  const fallbackColors = attrColor
    ? Array.isArray(attrColor)
      ? attrColor.filter(Boolean)
      : [String(attrColor)]
    : [];

  const attrSizes = product?.attributes?.size;
  const fallbackSizes = attrSizes
    ? Array.isArray(attrSizes)
      ? attrSizes.filter(Boolean)
      : [String(attrSizes)]
    : [];

  const displayColors = colors.length > 0 ? colors : fallbackColors;

  const hasNoVariants = rawVariants.length === 0;
  const allVariantsOutOfStock =
    rawVariants.length > 0 &&
    rawVariants.every(
      (v) =>
        v.available_qty !== undefined &&
        v.available_qty !== null &&
        Number(v.available_qty) <= 0
    );
  const isEntireProductOutOfStock = hasNoVariants || allVariantsOutOfStock;

  // Set main image
  useEffect(() => {
    if (rawImages.length > 0) {
      setMainImage(rawImages[0].image_url);
    }
  }, [product]);

  // Auto select first color
  useEffect(() => {
    if (displayColors.length > 0 && !selectedColor) {
      setSelectedColor(displayColors[0]);
    }
  }, [displayColors, selectedColor]);

  if (isLoading)
    return (
      <div className="flex justify-center items-center h-screen col-span-12">
        <Spin size="large" />
      </div>
    );

  if (!product)
    return (
      <div className="text-center py-20 text-red-500 col-span-12">
        Không thể tải sản phẩm
      </div>
    );

  // === CATEGORY & UNIFIED SIZE MATRIX (METHOD A) ===
  const categoryId = Number(product?.category_id);
  const productName = (product?.name || "").toLowerCase();

  // Inspect existing sizes across variants & attributes
  const rawVariantSizes = rawVariants.map((v) => String(v.size));
  const rawAttrSizes = Array.isArray(product?.attributes?.size)
    ? product.attributes.size.map(String)
    : product?.attributes?.size
    ? [String(product.attributes.size)]
    : [];
  const allExistingSizes = [...new Set([...rawVariantSizes, ...rawAttrSizes])].filter(Boolean);

  const hasKidsSizes = allExistingSizes.some((s) => {
    const n = parseFloat(s);
    return !isNaN(n) && n >= 25 && n <= 35;
  });
  const hasApparelSizes = allExistingSizes.some((s) =>
    ["xs", "s", "m", "l", "xl", "xxl"].includes(s.toLowerCase())
  );
  const hasOneSize = allExistingSizes.some((s) =>
    s.toLowerCase().includes("one")
  );

  const isAccessory =
    categoryId === 8 ||
    productName.includes("backpack") ||
    productName.includes("balo") ||
    productName.includes("duffel") ||
    productName.includes("bag") ||
    productName.includes("túi") ||
    productName.includes("nón") ||
    productName.includes("cap") ||
    hasOneSize;

  const isApparel =
    !isAccessory &&
    (categoryId === 2 ||
      categoryId === 6 ||
      categoryId === 7 ||
      hasApparelSizes ||
      productName.includes("áo") ||
      productName.includes("quần") ||
      productName.includes("tee") ||
      productName.includes("hoodie") ||
      productName.includes("top") ||
      productName.includes("tight") ||
      productName.includes("legging") ||
      productName.includes("jogger") ||
      productName.includes("fleece") ||
      productName.includes("bra"));

  const isKids =
    !isApparel &&
    !isAccessory &&
    (categoryId === 9 ||
      productName.includes("kids") ||
      productName.includes("kid") ||
      hasKidsSizes);

  const isShoe = !isApparel && !isAccessory;

  // Standard Unified Matrix
  const STANDARD_ADULT_SHOE_SIZES = ["38", "39", "40", "41", "42", "43", "44", "45", "46"];
  const STANDARD_KIDS_SHOE_SIZES = ["30", "31", "32", "33", "34", "35"];
  const STANDARD_APPAREL_SIZES = ["XS", "S", "M", "L", "XL", "XXL"];
  const STANDARD_ACCESSORY_SIZES = ["One Size"];

  let baseStandard = STANDARD_ADULT_SHOE_SIZES;
  if (isAccessory) baseStandard = STANDARD_ACCESSORY_SIZES;
  else if (isApparel) baseStandard = STANDARD_APPAREL_SIZES;
  else if (isKids) baseStandard = STANDARD_KIDS_SHOE_SIZES;

  // Union with any actual product-specific sizes so none are missed
  const unifiedSizeList = Array.from(new Set([...baseStandard, ...allExistingSizes])).sort((a, b) => {
    const numA = parseFloat(a);
    const numB = parseFloat(b);
    if (!isNaN(numA) && !isNaN(numB)) return numA - numB;
    const order = ["XS", "S", "M", "L", "XL", "XXL", "One Size"];
    const idxA = order.indexOf(a);
    const idxB = order.indexOf(b);
    if (idxA !== -1 && idxB !== -1) return idxA - idxB;
    return a.localeCompare(b);
  });

  const getVariantForSize = (size) => {
    return rawVariants.find(
      (v) =>
        String(v.size).trim().toLowerCase() === String(size).trim().toLowerCase() &&
        (!selectedColor || String(v.color).trim().toLowerCase() === String(selectedColor).trim().toLowerCase())
    );
  };

  const isSizeInStock = (size) => {
    const v = getVariantForSize(size);
    return !!(
      v &&
      v.available_qty !== undefined &&
      v.available_qty !== null &&
      Number(v.available_qty) > 0
    );
  };

  const currentVariant = selectedSize ? getVariantForSize(selectedSize) : null;
  const isSelectedSizeOutOfStock = selectedSize ? !isSizeInStock(selectedSize) : false;
  const isCurrentOutOfStock = isEntireProductOutOfStock || isSelectedSizeOutOfStock;

  const images = rawImages.map((img) => img.image_url).filter(Boolean);
  if (images.length === 0) {
    images.push(
      "https://static.nike.com/a/images/t_web_pw_592_v2/f_auto/2a3501e4-8829-47f1-a949-ef6ff5cb2fb9/AIR+ZOOM+ALPHAFLY+NEXT%25+3+PRM.png"
    );
  }

  const rawBasePrice = Number(product?.base_price_vnd ?? product?.price ?? 0);
  const rawSalePrice =
    product?.sale_price_vnd !== null &&
    product?.sale_price_vnd !== undefined &&
    Number(product.sale_price_vnd) > 0 &&
    Number(product.sale_price_vnd) < rawBasePrice
      ? Number(product.sale_price_vnd)
      : null;
  const discountPct = rawSalePrice
    ? Math.round((1 - rawSalePrice / rawBasePrice) * 100)
    : 0;
  const rawPrice = rawSalePrice ?? rawBasePrice;
  const price = `${rawBasePrice.toLocaleString("vi-VN")}₫`;
  const name = product?.name || "";
  const description = product?.description || "";

  // ====================== RENDER ==========================
  return (
    <>
      {contextHolder}

      {/* === IMAGE AREA === */}
      <div className="col-start-2 col-end-8 row-start-1 row-end-3 pt-[48px]">
        <div className="sticky max-h-[669px] min-h-[455px] pl-[48px] mx-[8px] flex flex-row gap-[16px] justify-end h-[665px] top-[40px]">
          <div className="flex flex-grow gap-[8px] min-w-[60px] max-w-[60px] h-[100%] overflow-y-auto flex-col scrollbar-hide">
            {images.map((img, idx) => (
              <button
                key={idx}
                onClick={() => setMainImage(img)}
                className={`min-h-[60px] min-w-[60px] rounded-[4px] overflow-hidden border-2 ${
                  mainImage === img
                    ? "border-black"
                    : "border-transparent hover:border-gray-400"
                }`}
              >
                <img src={img} className="object-cover w-full h-full" />
              </button>
            ))}
          </div>

          <div className="w-[535px] h-[665px] bg-[#F5F5F5] rounded-lg overflow-hidden">
            <img src={mainImage || images[0]} alt={name} className="object-contain w-full h-full" />
          </div>
        </div>
      </div>

      {/* === PRODUCT INFO === */}
      <div className="max-w-[400px] col-start-8 col-end-[-1] pt-[48px] pl-[24px] self-start">
        <h1 className="text-[20px] font-bold text-[#111111]">{name}</h1>
        <h2 className="text-[#707072] mt-1">{description}</h2>

        <div className="flex items-center gap-3 mb-[24px] mt-[10px] flex-wrap">
          {rawSalePrice ? (
            <>
              <span className="font-bold text-[22px] text-[#D43F21]">
                {rawSalePrice.toLocaleString("vi-VN")}₫
              </span>
              <span className="text-[16px] text-[#707072] line-through">
                {price}
              </span>
              <span className="px-2 py-0.5 rounded-full text-[12px] font-bold bg-[#D43F21]/10 text-[#D43F21]">
                -{discountPct}% Ưu đãi
              </span>
            </>
          ) : (
            <span className="font-bold text-[20px] text-[#111111]">{price}</span>
          )}
          {isEntireProductOutOfStock && (
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-bold uppercase tracking-wider bg-[#F5F5F5] text-[#707072] border border-[#E5E5E5]">
              <span className="w-1.5 h-1.5 rounded-full bg-[#E02020]" />
              Hết hàng (Sold Out)
            </span>
          )}
        </div>

        {/* OUT OF STOCK BANNER */}
        {isEntireProductOutOfStock && (
          <div className="mb-[24px] p-4 rounded-[12px] bg-[#F7F7F7] border border-[#E5E5E5] flex items-start gap-3">
            <div className="w-5 h-5 rounded-full bg-[#111111] text-white flex items-center justify-center text-[11px] font-bold shrink-0 mt-0.5">
              !
            </div>
            <div className="space-y-1">
              <p className="text-[13px] font-bold text-[#111111] leading-tight m-0">
                Sản phẩm hiện đang tạm hết hàng
              </p>
              <p className="text-[12px] text-[#707072] leading-relaxed m-0">
                Mẫu sản phẩm này hiện chưa có sẵn trong kho. Bạn có thể nhấn <strong>Favourite</strong> bên dưới để lưu vào danh sách yêu thích và nhận thông báo khi có hàng lại.
              </p>
            </div>
          </div>
        )}

        {/* ================= COLOR ================= */}
        <div className="mb-[28px]">
          <div className="flex items-center justify-between mb-[10px]">
            <p className="font-bold text-[15px] m-0 text-[#111111]">
              Select Color
              {selectedColor && (
                <span className="text-[#707072] font-normal text-[13px] ml-2">
                  ({selectedColor})
                </span>
              )}
            </p>
            {hasNoVariants && (
              <span className="text-[11px] text-[#707072] font-medium bg-[#F5F5F5] px-2 py-0.5 rounded border border-[#E5E5E5]">
                Hết hàng
              </span>
            )}
          </div>

          <div className="flex flex-wrap gap-[12px]">
            {displayColors.map((color, i) => {
              // ánh xạ màu từ text -> hex
              const colorMap = {
                Vàng: "#FFD700",
                Xanh: "#1E90FF",
                Đỏ: "#FF3B30",
                Xám: "#A9A9A9",
                Trắng: "#FFFFFF",
                Đen: "#000000",
                "Bạc/Trắng": "#E5E5E5",
                "Đỏ/Đen": "#8B0000",
                "Trắng/Xanh": "#B0E0E6",
                "Trắng/Xám/Đỏ": "#DCDCDC",
                "Đen/Trắng": "#333333",
                "Cam/Đen": "#FF7F50",
                "Trắng/Đen": "#F5F5F5",
                "Trắng/Xanh Navy": "#4682B4",
                "Xanh Navy/Trắng": "#000080",
                "Trắng/Xanh Lá": "#2E8B57",
                "Hồng/Trắng": "#FFB6C1",
                Tím: "#800080",
                "Xanh Dương": "#007AFF",
              };

              const displayColor = colorMap[color] || "#C4C4C4";

              const isColorOutOfStock =
                hasNoVariants ||
                (rawVariants.length > 0 &&
                  rawVariants
                    .filter((v) => v.color === color)
                    .every((v) => v.available_qty !== undefined && Number(v.available_qty) <= 0));

              return (
                <div key={i} className="flex flex-col items-center">
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedColor(color);
                      setSelectedSize(null);
                    }}
                    title={isColorOutOfStock ? `${color} (Hết hàng)` : color}
                    className={`relative w-10 h-10 rounded-full border-2 transition-all overflow-hidden ${
                      selectedColor === color
                        ? "border-[#111111] scale-110 shadow-sm"
                        : "border-[#E5E5E5] hover:border-[#111111]"
                    } ${isColorOutOfStock ? "opacity-60" : "opacity-100"}`}
                    style={{
                      backgroundColor: displayColor,
                    }}
                  >
                    {isColorOutOfStock && (
                      <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                        <div className="w-[145%] h-[1.5px] bg-[#EF4444] -rotate-45 shadow-[0_0_2px_rgba(239,68,68,0.35)] opacity-85" />
                      </div>
                    )}
                  </button>

                  <span className="text-[11px] mt-1 text-[#707072] text-center max-w-[70px] truncate">
                    {color}
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        {/* ================= SIZE ================= */}
        <div className="mb-[32px]">
          <div className="flex justify-between items-center mb-[10px]">
            <p className="font-bold text-[15px] m-0 text-[#111111]">
              Select Size
              {selectedSize && (
                <span className="text-[#707072] font-normal text-[13px] ml-2">
                  ({isShoe ? `EU ${selectedSize}` : selectedSize})
                </span>
              )}
            </p>
            <button
              type="button"
              onClick={() => setIsSizeGuideOpen(true)}
              className="text-xs font-bold text-black hover:text-gray-600 underline flex items-center gap-1.5 transition group"
            >
              <Ruler size={14} className="text-gray-700 group-hover:scale-110 transition" />
              <span>Bảng quy đổi kích thước</span>
            </button>
          </div>

          <SizeGuideModal
            open={isSizeGuideOpen}
            onClose={() => setIsSizeGuideOpen(false)}
            selectedSize={selectedSize}
          />

          {/* Unified Standard Size Matrix Grid (Method A) */}
          <div className="grid grid-cols-3 gap-[8px] pt-[8px]">
            {unifiedSizeList.map((size) => {
              const inStock = isSizeInStock(size);
              const isSelected = selectedSize === size;

              return (
                <button
                  key={size}
                  type="button"
                  onClick={() => setSelectedSize(size)}
                  title={
                    inStock
                      ? `Size ${isShoe ? `EU ${size}` : size} (Còn hàng)`
                      : `Size ${isShoe ? `EU ${size}` : size} (Hết hàng)`
                  }
                  className={`relative min-w-[91px] h-[48px] flex justify-center items-center border rounded-[4px] text-[14px] transition overflow-hidden group ${
                    !inStock
                      ? isSelected
                        ? "border-[#111111] bg-[#F8F8F8] text-[#8D8D90] font-medium ring-1 ring-black shadow-sm"
                        : "border-[#E5E5E5] bg-[#F8F8F8] text-[#8D8D90] hover:border-[#111111]"
                      : isSelected
                      ? "border-[#111111] bg-gray-50 font-bold text-black ring-1 ring-black shadow-sm"
                      : "border-[#E5E5E5] hover:border-black text-black font-normal hover:font-medium"
                  }`}
                >
                  <span className={!inStock ? "opacity-70" : "opacity-100"}>
                    {isShoe ? `EU ${size}` : size}
                  </span>

                  {!inStock && (
                    <>
                      {/* Luxury Nike Red Diagonal Slash */}
                      <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                        <div className="w-[145%] h-[1.5px] bg-[#EF4444] -rotate-45 shadow-[0_0_2px_rgba(239,68,68,0.35)] opacity-85 group-hover:opacity-100 transition-opacity" />
                      </div>

                      {/* Red 'Hết' Micro Badge */}
                      <span className="absolute bottom-[2px] right-[4px] text-[9px] text-[#EF4444] font-bold leading-none tracking-tight">
                        Hết
                      </span>
                    </>
                  )}
                </button>
              );
            })}
          </div>

          {selectedSize && isSelectedSizeOutOfStock && (
            <div className="mt-3 p-3 rounded-[8px] bg-[#FEF2F2] border border-[#FCA5A5] flex items-center gap-2.5 text-[#DC2626] text-xs font-medium animate-fadeIn">
              <span className="w-2 h-2 rounded-full bg-[#EF4444] shrink-0" />
              <span>
                Kích thước {isShoe ? `EU ${selectedSize}` : selectedSize} ({selectedColor || "mặc định"}) hiện đã hết hàng. Vui lòng chọn kích thước khác hoặc lưu vào mục Yêu thích.
              </span>
            </div>
          )}
        </div>

        {/* ================= BUTTONS ================= */}
        <div className="mb-[32px]">
          <button
            type="button"
            disabled={isEntireProductOutOfStock || isCurrentOutOfStock}
            onClick={() => {
              if (isEntireProductOutOfStock) {
                return messageApi.error("Sản phẩm hiện đang tạm hết hàng trên hệ thống!");
              }

              if (!selectedColor) {
                return messageApi.warning("Vui lòng chọn màu sắc");
              }

              if (!selectedSize) {
                return messageApi.warning("Vui lòng chọn kích thước");
              }

              const currentVariant = getVariantForSize(selectedSize);
              const inStock = isSizeInStock(selectedSize);

              if (!inStock) {
                return messageApi.error(
                  `Kích thước ${isShoe ? `EU ${selectedSize}` : selectedSize} (${selectedColor}) hiện đã hết hàng, vui lòng chọn size khác!`
                );
              }

              addItem(
                {
                  ...product,
                  price: rawPrice,
                  product_images: rawImages,
                  product_variants: rawVariants,
                },
                {
                  size: selectedSize,
                  color: selectedColor,
                  variant_id: currentVariant?.id,
                  available_qty: currentVariant?.available_qty,
                }
              );
            }}
            className={`w-full py-[18px] rounded-[30px] font-medium transition mb-[12px] flex items-center justify-center ${
              isEntireProductOutOfStock || isCurrentOutOfStock
                ? "bg-[#E5E5E5] text-[#8D8D90] cursor-not-allowed hover:bg-[#E5E5E5]"
                : "bg-[#111111] text-white hover:bg-[#333333] cursor-pointer"
            }`}
          >
            {isEntireProductOutOfStock || isCurrentOutOfStock
              ? "Out of Stock (Hết hàng)"
              : "Add To Bag"}
          </button>

          <button
            onClick={toggleWishlist}
            className={`w-full py-[18px] rounded-[30px] border flex justify-center gap-2 ${
              isWishlisted
                ? "border-red-600 text-red-600"
                : "border-gray-300 hover:border-black"
            }`}
          >
            {isWishlisted ? (
              <HeartSolid className="w-6 h-6" />
            ) : (
              <HeartOutline className="w-6 h-6" />
            )}
            {isWishlisted ? "Added to Favourites" : "Favourite"}
          </button>
        </div>

        {/* DESCRIPTION */}
        <div className="text-sm text-gray-700 mb-[20px]">
          {product.description}
        </div>

        {/* COLLAPSE */}
        <Collapse
          title="Free Delivery and Returns"
          className="py-[15px] border-b"
        >
          <div className="py-4">
            <p>Your order over 5.000.000₫ gets free delivery.</p>
            <ul className="list-disc list-inside mt-3">
              <li>Standard: 4–5 business days</li>
              <li>Express: 2–4 business days</li>
            </ul>
          </div>
        </Collapse>

        <Collapse title="Reviews" className="py-[15px] border-b">
          <ReviewSection productId={id} />
        </Collapse>
      </div>
    </>
  );
};

export default GridDetailFirst;
