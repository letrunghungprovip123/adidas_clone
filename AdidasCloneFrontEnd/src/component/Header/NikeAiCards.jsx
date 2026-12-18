import React, { useState } from "react";
import { useNavigate } from "react-router-dom";
import { message as antdMessage } from "antd";
import { path } from "../../common/path/path";
import { useCartStore } from "../../store/cartStore";

const FONT_MEDIUM =
  "HerticalMedium, 'Helvetica Now Text Medium', Helvetica, Arial, sans-serif";
const FONT_REGULAR =
  "HerticalNor, 'Helvetica Now Text', Helvetica, Arial, sans-serif";

const formatVnd = (val) => {
  const num = Number(val);
  if (!Number.isFinite(num) || num <= 0) return "Liên hệ";
  return `${Math.round(num).toLocaleString("vi-VN")}₫`;
};

const ORDER_STATUS_STYLE = {
  PENDING: "bg-[#FEF3C7] text-[#92400E]",
  CONFIRMED: "bg-[#DBEAFE] text-[#1E40AF]",
  PACKED: "bg-[#E0E7FF] text-[#3730A3]",
  SHIPPING: "bg-[#E0F2FE] text-[#075985]",
  DELIVERED: "bg-[#DCFCE7] text-[#166534]",
  CANCELLED: "bg-[#FEE2E2] text-[#991B1B]",
  REFUNDED: "bg-[#F3E8FF] text-[#6B21A8]",
};

/**
 * Single interactive Nike Product Card inside the horizontal carousel
 * with live Size Selector + one-tap "+ Bag" (triggers AddedToBagModal).
 */
const ProductCardTile = ({ item, onNavigate }) => {
  const { addItem } = useCartStore();
  const availableVariants = (item.variants || []).filter(
    (v) => Number(v.available_qty ?? 0) > 0
  );

  const initialVariant =
    availableVariants.find(
      (v) =>
        item.highlighted_size &&
        String(v.size).toLowerCase() === String(item.highlighted_size).toLowerCase()
    ) ||
    availableVariants[0] ||
    item.variants?.[0] ||
    null;

  const [selectedVariantId, setSelectedVariantId] = useState(
    initialVariant?.id ?? null
  );
  const [addedFlash, setAddedFlash] = useState(false);

  const selectedVariant =
    (item.variants || []).find((v) => v.id === selectedVariantId) ||
    initialVariant;

  const handleQuickAdd = async () => {
    if (!item.in_stock && availableVariants.length === 0) {
      antdMessage.warning("Sản phẩm hiện tạm hết hàng.");
      return;
    }

    const normalizedProduct = {
      id: item.id,
      name: item.name,
      price: item.price_vnd,
      base_price_vnd: item.price_vnd,
      description: item.description || item.category_label || "Nike Performance",
      category: item.category_label || "Nike",
      images: [{ image_url: item.image_url }],
      product_images: [{ image_url: item.image_url }],
      product_variants: (item.variants || []).map((v) => ({
        id: v.id,
        size: v.size,
        color: v.color,
        available_qty: v.available_qty,
      })),
    };

    const chosenSize = selectedVariant
      ? {
          size: selectedVariant.size,
          color: selectedVariant.color || "Default",
          variant_id: selectedVariant.id,
          available_qty: selectedVariant.available_qty,
        }
      : { size: "Standard", color: "Default" };

    const ok = await addItem(normalizedProduct, chosenSize);
    if (ok !== false) {
      setAddedFlash(true);
      setTimeout(() => setAddedFlash(false), 1400);
    }
  };

  return (
    <div className="flex w-[216px] shrink-0 snap-start flex-col overflow-hidden rounded-[18px] border border-black/[0.06] bg-white/[0.95] p-[10px] shadow-[0_4px_14px_rgba(0,0,0,0.06)]">
      {/* Studio Product Image */}
      <button
        type="button"
        onClick={() => onNavigate(`${path.detailProductPage}/${item.id}`)}
        className="group relative mb-[9px] aspect-[4/3] w-full overflow-hidden rounded-[12px] bg-[#F5F5F5] cursor-pointer"
      >
        <img
          src={item.image_url}
          alt={item.name}
          loading="lazy"
          className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.05]"
        />
        <span
          style={{ fontFamily: FONT_MEDIUM }}
          className={`absolute top-[7px] right-[7px] flex items-center gap-[4px] rounded-full px-[7px] py-[2px] text-[10.5px] leading-[14px] ${
            item.in_stock
              ? "bg-white/92 text-[#111111]"
              : "bg-black/75 text-white"
          }`}
        >
          <span
            className={`h-[5px] w-[5px] rounded-full ${
              item.in_stock ? "bg-[#16A34A]" : "bg-[#EF4444]"
            }`}
          />
          {item.in_stock ? "In Stock" : "Sold Out"}
        </span>
      </button>

      {/* Product Info */}
      <div className="flex flex-1 flex-col">
        <span
          style={{ fontFamily: FONT_REGULAR }}
          className="text-[11px] leading-[14px] text-[#707072] truncate"
        >
          {item.category_label || item.gender || "Nike"}
        </span>
        <button
          type="button"
          onClick={() => onNavigate(`${path.detailProductPage}/${item.id}`)}
          style={{ fontFamily: FONT_MEDIUM }}
          className="mt-[2px] line-clamp-2 min-h-[34px] text-left text-[13px] leading-[17px] font-medium text-[#111111] hover:underline cursor-pointer"
        >
          {item.name}
        </button>
        <span
          style={{ fontFamily: FONT_MEDIUM }}
          className="mt-[4px] text-[13.5px] leading-[18px] font-medium text-[#111111]"
        >
          {formatVnd(item.price_vnd)}
        </span>

        {/* Quick Size Pills */}
        {availableVariants.length > 0 && (
          <div className="mt-[8px] flex flex-wrap gap-[4px]">
            {availableVariants.slice(0, 5).map((variant) => {
              const active = selectedVariant?.id === variant.id;
              return (
                <button
                  key={variant.id}
                  type="button"
                  onClick={() => setSelectedVariantId(variant.id)}
                  style={{ fontFamily: FONT_MEDIUM }}
                  className={`rounded-[6px] px-[7px] py-[2.5px] text-[11px] leading-[14px] transition-colors cursor-pointer ${
                    active
                      ? "bg-[#111111] text-white"
                      : "bg-[#F2F2F2] text-[#111111] hover:bg-[#E2E2E2]"
                  }`}
                >
                  {variant.size}
                </button>
              );
            })}
          </div>
        )}

        {/* Action Row: View + Inline Add to Bag */}
        <div className="mt-[10px] flex items-center gap-[6px]">
          <button
            type="button"
            onClick={() => onNavigate(`${path.detailProductPage}/${item.id}`)}
            style={{ fontFamily: FONT_MEDIUM }}
            className="flex h-[32px] flex-1 items-center justify-center rounded-full border border-[#D4D4D4] hover:border-[#111111] text-[12px] font-medium text-[#111111] transition-colors cursor-pointer"
          >
            Xem
          </button>
          <button
            type="button"
            disabled={!item.in_stock && availableVariants.length === 0}
            onClick={handleQuickAdd}
            style={{ fontFamily: FONT_MEDIUM }}
            className={`flex h-[32px] flex-1 items-center justify-center rounded-full text-[12px] font-medium transition-colors ${
              !item.in_stock && availableVariants.length === 0
                ? "bg-[#E5E5E5] text-[#999999] cursor-not-allowed"
                : addedFlash
                  ? "bg-[#16A34A] text-white cursor-pointer"
                  : "bg-[#111111] text-white hover:bg-[#333333] cursor-pointer"
            }`}
          >
            {addedFlash ? "Đã thêm ✓" : "+ Giỏ"}
          </button>
        </div>
      </div>
    </div>
  );
};

/**
 * 1. Product Carousel Card
 */
const AiProductCarouselCard = ({ card, onNavigate }) => (
  <div className="mt-[8px]">
    {card.title && (
      <p
        style={{ fontFamily: FONT_MEDIUM }}
        className="mb-[6px] px-[2px] text-[11.5px] leading-[16px] font-medium uppercase tracking-[0.04em] text-[#111111]/70"
      >
        {card.title}
      </p>
    )}
    <div className="nike-ai-scroll flex snap-x gap-[10px] overflow-x-auto pb-[6px]">
      {(card.items || []).map((item) => (
        <ProductCardTile key={item.id} item={item} onNavigate={onNavigate} />
      ))}
    </div>
  </div>
);

/**
 * 2. Side-by-Side Comparison Card
 */
const AiComparisonCard = ({ card, onNavigate }) => {
  const products = card.products || [];
  if (products.length < 2) return null;

  return (
    <div className="mt-[8px] overflow-hidden rounded-[18px] border border-black/[0.06] bg-white/[0.95] p-[12px] shadow-[0_4px_14px_rgba(0,0,0,0.06)]">
      <p
        style={{ fontFamily: FONT_MEDIUM }}
        className="mb-[10px] text-[12px] font-medium uppercase tracking-[0.04em] text-[#707072]"
      >
        {card.title || "So sánh sản phẩm"}
      </p>

      <div className="grid grid-cols-2 gap-[10px]">
        {products.slice(0, 2).map((p) => (
          <div
            key={p.id}
            className="flex flex-col rounded-[12px] bg-[#F7F7F7] p-[8px]"
          >
            <div className="mb-[6px] aspect-[4/3] w-full overflow-hidden rounded-[8px] bg-white">
              <img
                src={p.image_url}
                alt={p.name}
                className="h-full w-full object-cover"
              />
            </div>
            <span
              style={{ fontFamily: FONT_MEDIUM }}
              className="line-clamp-2 min-h-[30px] text-[12px] leading-[15px] font-medium text-[#111111]"
            >
              {p.name}
            </span>
            <span
              style={{ fontFamily: FONT_MEDIUM }}
              className="mt-[4px] text-[12.5px] font-semibold text-[#111111]"
            >
              {formatVnd(p.price_vnd)}
            </span>

            <div className="mt-[8px] space-y-[4px] border-t border-black/[0.08] pt-[6px] text-[11px] leading-[15px] text-[#555555]">
              <div>
                <span className="text-[#888888]">Đối tượng:</span> {p.gender}
              </div>
              <div className="truncate">
                <span className="text-[#888888]">Chất liệu:</span> {p.material}
              </div>
              <div className="truncate">
                <span className="text-[#888888]">Size còn:</span>{" "}
                {p.available_sizes?.length ? p.available_sizes.join(", ") : "Đang cập nhật"}
              </div>
            </div>

            <button
              type="button"
              onClick={() => onNavigate(`${path.detailProductPage}/${p.id}`)}
              style={{ fontFamily: FONT_MEDIUM }}
              className="mt-[8px] h-[28px] w-full rounded-full bg-[#111111] text-[11.5px] font-medium text-white hover:bg-[#333333] transition-colors cursor-pointer"
            >
              Xem chi tiết
            </button>
          </div>
        ))}
      </div>
    </div>
  );
};

/**
 * 3. Active Voucher List Card with one-click Copy
 */
const AiVoucherCard = ({ card }) => {
  const [copiedCode, setCopiedCode] = useState(null);

  const handleCopy = async (code) => {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedCode(code);
      antdMessage.success(`Đã sao chép mã ${code}`);
      setTimeout(() => setCopiedCode(null), 1800);
    } catch {
      antdMessage.info(`Mã giảm giá: ${code}`);
    }
  };

  return (
    <div className="mt-[8px] rounded-[18px] border border-black/[0.06] bg-white/[0.95] p-[12px] shadow-[0_4px_14px_rgba(0,0,0,0.06)]">
      <p
        style={{ fontFamily: FONT_MEDIUM }}
        className="mb-[8px] text-[12px] font-medium uppercase tracking-[0.04em] text-[#707072]"
      >
        {card.title || "Ưu đãi đang áp dụng"}
      </p>

      <div className="flex flex-col gap-[8px]">
        {(card.vouchers || []).map((v) => {
          const isCopied = copiedCode === v.code;
          return (
            <div
              key={v.code}
              className="flex items-center justify-between gap-[10px] rounded-[12px] border border-dashed border-[#CFCFCF] bg-[#FAFAFA] px-[10px] py-[9px]"
            >
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-[6px]">
                  <span className="font-mono text-[12.5px] font-bold tracking-[0.04em] text-[#111111]">
                    {v.code}
                  </span>
                  <span
                    style={{ fontFamily: FONT_MEDIUM }}
                    className={`rounded-full px-[6px] py-[1px] text-[10px] ${
                      v.eligible
                        ? "bg-[#DCFCE7] text-[#166534]"
                        : "bg-[#FEF3C7] text-[#92400E]"
                    }`}
                  >
                    {v.eligible
                      ? "Đủ điều kiện"
                      : `Thêm ${formatVnd(v.shortfall_vnd)}`}
                  </span>
                </div>
                <p
                  style={{ fontFamily: FONT_REGULAR }}
                  className="mt-[2px] truncate text-[11.5px] text-[#555555]"
                >
                  {v.discount_label}
                  {v.min_order_vnd > 0
                    ? ` · Đơn từ ${formatVnd(v.min_order_vnd)}`
                    : ""}
                </p>
              </div>

              <button
                type="button"
                onClick={() => handleCopy(v.code)}
                style={{ fontFamily: FONT_MEDIUM }}
                className={`h-[28px] shrink-0 rounded-full px-[12px] text-[11.5px] font-medium transition-colors cursor-pointer ${
                  isCopied
                    ? "bg-[#16A34A] text-white"
                    : "bg-[#111111] text-white hover:bg-[#333333]"
                }`}
              >
                {isCopied ? "Copied ✓" : "Copy"}
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
};

/**
 * 4. Order Status Tracking Card
 */
const AiOrderStatusCard = ({ card, onNavigate }) => (
  <div className="mt-[8px] rounded-[18px] border border-black/[0.06] bg-white/[0.95] p-[12px] shadow-[0_4px_14px_rgba(0,0,0,0.06)]">
    <p
      style={{ fontFamily: FONT_MEDIUM }}
      className="mb-[8px] text-[12px] font-medium uppercase tracking-[0.04em] text-[#707072]"
    >
      {card.title || "Đơn hàng của bạn"}
    </p>
    <div className="flex flex-col gap-[8px]">
      {(card.orders || []).map((o) => {
        const badgeStyle =
          ORDER_STATUS_STYLE[o.status] || "bg-[#F3F4F6] text-[#374151]";
        return (
          <div
            key={o.order_code}
            className="flex items-center justify-between gap-[8px] rounded-[12px] bg-[#F7F7F7] px-[11px] py-[9px]"
          >
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-[6px]">
                <span
                  style={{ fontFamily: FONT_MEDIUM }}
                  className="truncate text-[12.5px] font-semibold text-[#111111]"
                >
                  {o.order_code}
                </span>
                <span
                  style={{ fontFamily: FONT_MEDIUM }}
                  className={`rounded-full px-[7px] py-[1px] text-[10px] ${badgeStyle}`}
                >
                  {o.status}
                </span>
              </div>
              <p
                style={{ fontFamily: FONT_REGULAR }}
                className="mt-[2px] text-[11.5px] text-[#666666]"
              >
                {formatVnd(o.total_vnd)} · {o.item_count} SP
              </p>
            </div>

            <button
              type="button"
              onClick={() => onNavigate(path.orderhistory)}
              style={{ fontFamily: FONT_MEDIUM }}
              className="h-[28px] shrink-0 rounded-full bg-[#111111] px-[11px] text-[11.5px] font-medium text-white hover:bg-[#333333] cursor-pointer"
            >
              Chi tiết
            </button>
          </div>
        );
      })}
    </div>
  </div>
);

/**
 * 5. Nike Loyalty Summary Card
 */
const AiLoyaltyCard = ({ card, onNavigate }) => (
  <div className="mt-[8px] overflow-hidden rounded-[18px] bg-[#111111] p-[14px] text-white shadow-[0_6px_18px_rgba(0,0,0,0.16)]">
    <div className="flex items-center justify-between">
      <span
        style={{ fontFamily: FONT_MEDIUM }}
        className="text-[11px] uppercase tracking-[0.06em] text-[#E2FF6A]"
      >
        {card.tier_label || "Nike Member"}
      </span>
      <button
        type="button"
        onClick={() => onNavigate("/profile")}
        style={{ fontFamily: FONT_MEDIUM }}
        className="text-[11px] text-white/75 underline underline-offset-2 hover:text-white cursor-pointer"
      >
        Hồ sơ
      </button>
    </div>
    <div className="mt-[6px] flex items-baseline gap-[8px]">
      <span
        style={{ fontFamily: FONT_MEDIUM }}
        className="text-[24px] leading-[28px] font-semibold text-white"
      >
        {Number(card.points_balance || 0).toLocaleString("vi-VN")} pts
      </span>
      <span
        style={{ fontFamily: FONT_REGULAR }}
        className="text-[12px] text-[#E2FF6A]"
      >
        ≈ {formatVnd(card.estimated_value_vnd)}
      </span>
    </div>
    {card.note && (
      <p
        style={{ fontFamily: FONT_REGULAR }}
        className="mt-[6px] text-[11.5px] leading-[16px] text-white/75"
      >
        {card.note}
      </p>
    )}
  </div>
);

/**
 * 6. Official Nike Size & Fit Guide Card
 */
const AiSizeGuideCard = ({ card, onNavigate }) => (
  <div className="mt-[8px] overflow-hidden rounded-[18px] border border-black/[0.06] bg-white/[0.95] p-[12px] shadow-[0_4px_14px_rgba(0,0,0,0.06)]">
    <p
      style={{ fontFamily: FONT_MEDIUM }}
      className="mb-[8px] text-[11.5px] font-medium uppercase tracking-[0.04em] text-[#707072]"
    >
      {card.title || "Tư vấn Size chuẩn Nike"}
    </p>

    <div className="flex items-center justify-between rounded-[13px] bg-[#111111] px-[14px] py-[11px] text-white">
      <div>
        <span className="block text-[10.5px] uppercase tracking-[0.05em] text-[#E2FF6A]">
          Khuyến nghị
        </span>
        <span
          style={{ fontFamily: FONT_MEDIUM }}
          className="text-[20px] leading-[24px] font-semibold"
        >
          {card.recommended_eu}
        </span>
      </div>
      <div className="text-right">
        <span
          style={{ fontFamily: FONT_MEDIUM }}
          className="block text-[13.5px] text-white"
        >
          {card.recommended_us}
        </span>
        <span
          style={{ fontFamily: FONT_REGULAR }}
          className="block text-[11.5px] text-white/70"
        >
          Chiều dài ~{card.foot_length_cm} cm
        </span>
      </div>
    </div>

    <p
      style={{ fontFamily: FONT_REGULAR }}
      className="mt-[8px] text-[12px] leading-[17px] text-[#444444]"
    >
      {card.fit_note}
    </p>

    {card.stock_match && (
      <div className="mt-[8px] flex items-center justify-between rounded-[10px] bg-[#F5F5F5] px-[10px] py-[7px]">
        <span
          style={{ fontFamily: FONT_MEDIUM }}
          className="text-[11.5px] text-[#111111]"
        >
          {card.stock_match.product_name} · Size {card.stock_match.size}:{" "}
          <strong
            className={
              card.stock_match.in_stock ? "text-[#16A34A]" : "text-[#DC2626]"
            }
          >
            {card.stock_match.in_stock
              ? `Còn ${card.stock_match.available_qty}`
              : "Hết hàng"}
          </strong>
        </span>
        <button
          type="button"
          onClick={() =>
            onNavigate(`${path.detailProductPage}/${card.stock_match.product_id}`)
          }
          className="text-[11px] font-medium text-[#111111] underline cursor-pointer"
        >
          Xem
        </button>
      </div>
    )}
  </div>
);

/**
 * 7. Secure Login / Guest Track Prompt Card
 */
const AiLoginPromptCard = ({ card, onNavigate }) => (
  <div className="mt-[8px] rounded-[18px] border border-black/[0.06] bg-white/[0.95] p-[13px] shadow-[0_4px_14px_rgba(0,0,0,0.06)]">
    <p
      style={{ fontFamily: FONT_MEDIUM }}
      className="text-[13.5px] font-medium text-[#111111]"
    >
      {card.title}
    </p>
    <p
      style={{ fontFamily: FONT_REGULAR }}
      className="mt-[4px] text-[12px] leading-[17px] text-[#555555]"
    >
      {card.description}
    </p>
    <div className="mt-[10px] flex items-center gap-[8px]">
      <button
        type="button"
        onClick={() => onNavigate(path.signInPage)}
        style={{ fontFamily: FONT_MEDIUM }}
        className="h-[32px] flex-1 rounded-full bg-[#111111] text-[12px] font-medium text-white hover:bg-[#333333] cursor-pointer"
      >
        Sign In
      </button>
      {card.show_track_order && (
        <button
          type="button"
          onClick={() => onNavigate(path.ordertracking)}
          style={{ fontFamily: FONT_MEDIUM }}
          className="h-[32px] flex-1 rounded-full border border-[#CCCCCC] text-[12px] font-medium text-[#111111] hover:border-[#111111] cursor-pointer"
        >
          Track Order
        </button>
      )}
    </div>
  </div>
);

/**
 * 8. One-Tap Variant Picker Card (Slot-Filling for Agentic add_to_cart)
 */
const AiVariantPickerCard = ({ card, onQuickSend }) => {
  const colors = Array.isArray(card.colors) ? card.colors : [];
  const variants = Array.isArray(card.variants) ? card.variants : [];
  const hasMultipleColors = colors.length > 1;
  const [selectedColor, setSelectedColor] = useState(colors[0] || "");
  const [submittingSize, setSubmittingSize] = useState(null);

  const visibleVariants = hasMultipleColors && selectedColor
    ? variants.filter((v) => v.color === selectedColor)
    : variants;

  const handlePickSize = (variant) => {
    if (!onQuickSend || submittingSize) return;
    setSubmittingSize(variant.size);
    const colorPart = hasMultipleColors && variant.color ? ` màu ${variant.color}` : "";
    onQuickSend(
      `Thêm ${card.product_name}${colorPart} size ${variant.size} vào giỏ hàng`
    );
  };

  return (
    <div className="mt-[8px] overflow-hidden rounded-[18px] border border-black/[0.06] bg-white/[0.96] p-[12px] shadow-[0_4px_14px_rgba(0,0,0,0.06)]">
      <div className="flex items-center gap-[10px]">
        <div className="h-[54px] w-[62px] shrink-0 overflow-hidden rounded-[10px] bg-[#F5F5F5]">
          <img
            src={card.image_url}
            alt={card.product_name}
            className="h-full w-full object-cover"
          />
        </div>
        <div className="min-w-0 flex-1">
          <p
            style={{ fontFamily: FONT_MEDIUM }}
            className="truncate text-[13px] font-medium text-[#111111]"
          >
            {card.product_name}
          </p>
          <p
            style={{ fontFamily: FONT_MEDIUM }}
            className="mt-[2px] text-[13px] font-semibold text-[#111111]"
          >
            {formatVnd(card.price_vnd)}
          </p>
          {!hasMultipleColors && colors[0] && (
            <span
              style={{ fontFamily: FONT_REGULAR }}
              className="text-[11px] text-[#707072]"
            >
              Màu: {colors[0]}
            </span>
          )}
        </div>
      </div>

      {card.out_of_stock_note && (
        <div
          style={{ fontFamily: FONT_REGULAR }}
          className="mt-[9px] rounded-[10px] bg-[#FEF3C7] px-[10px] py-[7px] text-[11.5px] leading-[16px] text-[#92400E]"
        >
          {card.out_of_stock_note}
        </div>
      )}

      {/* Multi-color selector (only rendered when > 1 in-stock color exists) */}
      {hasMultipleColors && (
        <div className="mt-[10px]">
          <p
            style={{ fontFamily: FONT_MEDIUM }}
            className="mb-[5px] text-[11px] uppercase tracking-[0.04em] text-[#707072]"
          >
            1. Chọn màu sắc
          </p>
          <div className="flex flex-wrap gap-[6px]">
            {colors.map((color) => {
              const active = selectedColor === color;
              return (
                <button
                  key={color}
                  type="button"
                  onClick={() => setSelectedColor(color)}
                  style={{ fontFamily: FONT_MEDIUM }}
                  className={`rounded-full px-[11px] py-[4px] text-[11.5px] transition-colors cursor-pointer ${
                    active
                      ? "bg-[#111111] text-white"
                      : "bg-[#F2F2F2] text-[#111111] hover:bg-[#E2E2E2]"
                  }`}
                >
                  {color}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* 1-tap Size Selector */}
      <div className="mt-[10px]">
        <p
          style={{ fontFamily: FONT_MEDIUM }}
          className="mb-[6px] text-[11px] uppercase tracking-[0.04em] text-[#707072]"
        >
          {hasMultipleColors ? "2. Chạm chọn size (thêm ngay)" : "Chạm chọn size (thêm ngay vào giỏ)"}
        </p>
        <div className="flex flex-wrap gap-[6px]">
          {visibleVariants.map((variant) => {
            const isPicking = submittingSize === variant.size;
            return (
              <button
                key={variant.id}
                type="button"
                disabled={Boolean(submittingSize)}
                onClick={() => handlePickSize(variant)}
                style={{ fontFamily: FONT_MEDIUM }}
                className={`min-w-[40px] rounded-[9px] px-[10px] py-[6px] text-[12px] font-medium transition-all ${
                  isPicking
                    ? "bg-[#111111] text-[#E2FF6A] scale-[0.97]"
                    : submittingSize
                      ? "bg-[#F5F5F5] text-[#AAAAAA] cursor-not-allowed"
                      : "bg-[#F2F2F2] text-[#111111] hover:bg-[#111111] hover:text-white cursor-pointer"
                }`}
              >
                {variant.size}
              </button>
            );
          })}
        </div>
      </div>

      {/* Helper to trigger Nike Size Advisor in 1 tap */}
      {onQuickSend && (
        <button
          type="button"
          onClick={() => onQuickSend("Chưa rõ size, tư vấn size Nike cho mình")}
          style={{ fontFamily: FONT_REGULAR }}
          className="mt-[9px] text-[11.5px] text-[#555555] underline underline-offset-2 hover:text-[#111111] cursor-pointer"
        >
          Chưa rõ size? Nhờ NikeAI tính size chuẩn
        </button>
      )}
    </div>
  );
};

/**
 * 9. Confirmed Zero-Click Cart Added Card with direct View Bag + Undo actions
 */
const AiCartAddedCard = ({ card, onNavigate }) => {
  const { removeItem } = useCartStore();
  const [undone, setUndone] = useState(false);

  const handleUndo = async () => {
    if (undone) return;
    await removeItem(card.product_id, {
      size: card.size,
      color: card.color,
      variant_id: card.variant_id,
    });
    setUndone(true);
    antdMessage.info(`Đã hoàn tác ${card.product_name} (Size ${card.size})`);
  };

  return (
    <div className="mt-[8px] overflow-hidden rounded-[18px] border border-black/[0.08] bg-white/[0.97] shadow-[0_6px_18px_rgba(0,0,0,0.08)]">
      {/* Nike Obsidian + Volt Status Strip */}
      <div className="flex items-center justify-between bg-[#111111] px-[12px] py-[7px]">
        <div className="flex items-center gap-[6px]">
          <span
            className={`flex h-[16px] w-[16px] items-center justify-center rounded-full text-[10px] font-bold ${
              undone ? "bg-[#F59E0B] text-[#111111]" : "bg-[#E2FF6A] text-[#111111]"
            }`}
          >
            {undone ? "↩" : "✓"}
          </span>
          <span
            style={{ fontFamily: FONT_MEDIUM }}
            className="text-[11.5px] font-medium text-white"
          >
            {undone ? "Đã hoàn tác khỏi giỏ hàng" : card.title || "Đã thêm vào giỏ hàng"}
          </span>
        </div>
        {card.server_synced && !undone && (
          <span className="text-[10px] text-[#E2FF6A]">Synced</span>
        )}
      </div>

      {/* Product Summary */}
      <div className="p-[12px]">
        <div className="flex items-center gap-[10px]">
          <div className="h-[54px] w-[62px] shrink-0 overflow-hidden rounded-[10px] bg-[#F5F5F5]">
            <img
              src={card.image_url}
              alt={card.product_name}
              className="h-full w-full object-cover"
            />
          </div>
          <div className="min-w-0 flex-1">
            <p
              style={{ fontFamily: FONT_MEDIUM }}
              className={`truncate text-[13px] font-medium ${
                undone ? "line-through text-[#888888]" : "text-[#111111]"
              }`}
            >
              {card.product_name}
            </p>
            <p
              style={{ fontFamily: FONT_REGULAR }}
              className="mt-[2px] text-[11.5px] text-[#666666]"
            >
              {card.color} · Size {card.size} · SL: {card.quantity || 1}
            </p>
            <p
              style={{ fontFamily: FONT_MEDIUM }}
              className="mt-[2px] text-[13px] font-semibold text-[#111111]"
            >
              {formatVnd(card.price_vnd)}
            </p>
          </div>
        </div>

        {/* Action Buttons: View Cart + Undo */}
        <div className="mt-[10px] flex items-center gap-[8px]">
          <button
            type="button"
            onClick={() => onNavigate(path.cartItems)}
            style={{ fontFamily: FONT_MEDIUM }}
            className="flex h-[33px] flex-1 items-center justify-center rounded-full bg-[#111111] text-[12px] font-medium text-white hover:bg-[#333333] transition-colors cursor-pointer"
          >
            Xem giỏ hàng
          </button>
          <button
            type="button"
            disabled={undone}
            onClick={handleUndo}
            style={{ fontFamily: FONT_MEDIUM }}
            className={`flex h-[33px] px-[14px] items-center justify-center rounded-full border text-[12px] font-medium transition-colors ${
              undone
                ? "border-[#E5E5E5] text-[#AAAAAA] cursor-not-allowed"
                : "border-[#D4D4D4] text-[#111111] hover:border-[#111111] cursor-pointer"
            }`}
          >
            {undone ? "Đã xóa" : "Hoàn tác"}
          </button>
        </div>
      </div>
    </div>
  );
};

/**
 * Master Renderer for all Structured UI Cards returned by NikeAI
 */
const NikeAiCards = ({ cards = [], onQuickSend }) => {
  const navigate = useNavigate();

  if (!Array.isArray(cards) || cards.length === 0) return null;

  const handleNavigate = (to) => {
    navigate(to);
  };

  return (
    <div className="w-full">
      {cards.map((card, idx) => {
        const key = `${card.type}-${idx}`;
        switch (card.type) {
          case "product_carousel":
            return (
              <AiProductCarouselCard
                key={key}
                card={card}
                onNavigate={handleNavigate}
              />
            );
          case "comparison_table":
            return (
              <AiComparisonCard
                key={key}
                card={card}
                onNavigate={handleNavigate}
              />
            );
          case "voucher_list":
            return <AiVoucherCard key={key} card={card} />;
          case "order_status":
            return (
              <AiOrderStatusCard
                key={key}
                card={card}
                onNavigate={handleNavigate}
              />
            );
          case "loyalty_summary":
            return (
              <AiLoyaltyCard
                key={key}
                card={card}
                onNavigate={handleNavigate}
              />
            );
          case "size_guide":
            return (
              <AiSizeGuideCard
                key={key}
                card={card}
                onNavigate={handleNavigate}
              />
            );
          case "login_prompt":
            return (
              <AiLoginPromptCard
                key={key}
                card={card}
                onNavigate={handleNavigate}
              />
            );
          case "variant_picker":
            return (
              <AiVariantPickerCard
                key={key}
                card={card}
                onQuickSend={onQuickSend}
              />
            );
          case "cart_added":
            return (
              <AiCartAddedCard
                key={key}
                card={card}
                onNavigate={handleNavigate}
              />
            );
          default:
            return null;
        }
      })}
    </div>
  );
};

export default NikeAiCards;
