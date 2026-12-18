import React, { useState, useMemo, useEffect } from "react";
import { message } from "antd";
import {
  X,
  RotateCcw,
  Check,
  Minus,
  Plus,
  CreditCard,
  Sparkles,
  Building2,
  ShieldCheck,
  AlertCircle,
  ImagePlus,
  Trash2,
  ArrowRight,
  Loader2,
  Lock,
} from "lucide-react";
import { createOrderReturn, createGuestOrderReturn } from "../../api/orderApi";
import { getFriendlyErrorMessage } from "../../utils/friendlyError";

const FALLBACK_PRODUCT_IMAGE =
  "https://static.nike.com/a/images/t_web_pw_592_v2/f_auto/2a3501e4-8829-47f1-a949-ef6ff5cb2fb9/AIR+ZOOM+ALPHAFLY+NEXT%25+3+PRM.png";

const RETURN_REASONS = [
  {
    code: "SIZE_MISMATCH",
    title: "Không vừa kích cỡ (Size)",
    subtitle: "Chật hoặc rộng so với form chân, sản phẩm còn nguyên tem",
    refundsShipping: false,
  },
  {
    code: "DEFECTIVE",
    title: "Lỗi sản xuất / Hư hỏng",
    subtitle: "Bung keo, lỗi đường may, trầy xước hoặc hư hại khi nhận",
    refundsShipping: true,
  },
  {
    code: "WRONG_ITEM",
    title: "Giao sai mẫu / màu / size",
    subtitle: "Sản phẩm nhận được không khớp với đơn đặt hàng",
    refundsShipping: true,
  },
  {
    code: "CHANGED_MIND",
    title: "Đổi ý (Chưa qua sử dụng)",
    subtitle: "Sản phẩm còn nguyên hộp Nike, tag và chưa mang ra ngoài",
    refundsShipping: false,
  },
];

export const RETURN_STATUS_META = {
  REQUESTED: {
    label: "Đang chờ duyệt đổi trả",
    shortLabel: "Chờ duyệt RMA",
    badgeClass: "bg-amber-50 text-amber-900 border-amber-200",
    dotClass: "bg-amber-500",
    description:
      "Yêu cầu đổi trả của bạn đã được ghi nhận và đang chờ bộ phận Nike Member Support kiểm duyệt.",
  },
  APPROVED: {
    label: "Đã duyệt — Chờ gửi hàng hoàn",
    shortLabel: "Đã duyệt RMA",
    badgeClass: "bg-blue-50 text-blue-900 border-blue-200",
    dotClass: "bg-blue-600",
    description:
      "Yêu cầu đã được chấp thuận. Vui lòng đóng gói sản phẩm nguyên hộp để bưu tá thu hồi về kho Nike.",
  },
  RECEIVED: {
    label: "Kho đã nhận hàng hoàn",
    shortLabel: "Đã nhận hàng hoàn",
    badgeClass: "bg-purple-50 text-purple-900 border-purple-200",
    dotClass: "bg-purple-600",
    description:
      "Kho Nike đã tiếp nhận kiện hàng hoàn trả và đang tiến hành lệnh giải ngân hoàn tiền.",
  },
  REFUNDED: {
    label: "Đã hoàn tiền thành công",
    shortLabel: "Đã hoàn tiền",
    badgeClass: "bg-[#111111] text-white border-[#111111]",
    dotClass: "bg-emerald-400",
    description:
      "Quy trình đổi trả & hoàn tiền đã hoàn tất. Số tiền và điểm thưởng đã được đối soát.",
  },
  REJECTED: {
    label: "Từ chối đổi trả",
    shortLabel: "Từ chối RMA",
    badgeClass: "bg-red-50 text-red-900 border-red-200",
    dotClass: "bg-red-600",
    description:
      "Yêu cầu đổi trả không đủ điều kiện duyệt. Xem chi tiết phản hồi từ CSKH bên dưới.",
  },
};

export default function ReturnRequestModal({
  open,
  onClose,
  order,
  getItemImage,
  verifiedContact = "",
  verifiedCheckoutRef = "",
  isOwnerLoggedIn = true,
  onSuccess,
}) {
  const items = useMemo(
    () => order?.items || order?.order_items || [],
    [order]
  );

  const isCardOrder =
    String(order?.payment_method || "").toUpperCase() === "CARD";
  const isPureGuestOrder =
    order?.customer_id === null ||
    order?.customer_id === undefined ||
    Boolean(order?.is_guest_order);

  const [selectedMap, setSelectedMap] = useState({});
  const [reasonCode, setReasonCode] = useState("SIZE_MISMATCH");
  const [reasonDetail, setReasonDetail] = useState("");
  const [evidenceInput, setEvidenceInput] = useState("");
  const [evidenceUrls, setEvidenceUrls] = useState([]);
  const [refundMethod, setRefundMethod] = useState(
    isCardOrder
      ? "STRIPE_REFUND"
      : isPureGuestOrder
        ? "BANK_TRANSFER"
        : "LOYALTY_CREDIT"
  );
  const [bankName, setBankName] = useState("");
  const [accountNumber, setAccountNumber] = useState("");
  const [accountHolder, setAccountHolder] = useState("");
  const [contactVerifyInput, setContactVerifyInput] = useState("");
  const [securityCodeInput, setSecurityCodeInput] = useState("");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (open && order) {
      const init = {};
      (order.items || order.order_items || []).forEach((it) => {
        const key = it.id || it.variant_id;
        init[key] = {
          selected: true,
          returnQty: Number(it.quantity || 1),
          item: it,
        };
      });
      setSelectedMap(init);
      setReasonCode("SIZE_MISMATCH");
      setReasonDetail("");
      setEvidenceInput("");
      setEvidenceUrls([]);
      const card =
        String(order.payment_method || "").toUpperCase() === "CARD";
      const guest =
        order.customer_id === null ||
        order.customer_id === undefined ||
        Boolean(order.is_guest_order);
      setRefundMethod(
        card ? "STRIPE_REFUND" : guest ? "BANK_TRANSFER" : "LOYALTY_CREDIT"
      );
      setBankName("");
      setAccountNumber("");
      setAccountHolder("");
      setContactVerifyInput(
        verifiedContact ||
          (!order.pii_masked ? order.contact_email : "") ||
          (!order.pii_masked ? order.shipping_address?.phone : "") ||
          ""
      );
      setSecurityCodeInput(verifiedCheckoutRef || order.checkout_ref || "");
    }
  }, [open, order, verifiedContact, verifiedCheckoutRef]);

  // Real-time Pro-Rata Refund & Loyalty Math matching OrderDomainService.computeProRataReturnQuote
  const proRataPreview = useMemo(() => {
    if (!order) {
      return {
        selectedCount: 0,
        totalReturnUnits: 0,
        returnedSubtotal: 0,
        returnRatio: 0,
        discountDeduction: 0,
        shippingRefund: 0,
        estimatedRefund: 0,
        clawbackPoints: 0,
        refundedPoints: 0,
        codLoyaltyCreditPoints: 0,
      };
    }

    const subtotal = Math.max(
      1,
      Number(order.subtotal_minor ?? order.total_amount ?? 0)
    );
    const payable = Math.max(
      0,
      Number(order.payable_minor ?? order.total_amount ?? 0)
    );
    const shippingFee = Math.max(0, Number(order.shipping_fee_minor ?? 0));

    let returnedSubtotal = 0;
    let selectedCount = 0;
    let totalReturnUnits = 0;
    let isFullOrder = true;

    items.forEach((it) => {
      const key = it.id || it.variant_id;
      const entry = selectedMap[key];
      const orderedQty = Number(it.quantity || 1);
      const unitPrice = Number(it.unit_price_minor || 0);
      if (entry?.selected && entry.returnQty > 0) {
        selectedCount += 1;
        totalReturnUnits += entry.returnQty;
        returnedSubtotal += unitPrice * entry.returnQty;
        if (entry.returnQty < orderedQty) isFullOrder = false;
      } else {
        isFullOrder = false;
      }
    });

    const rawRatio = Math.min(1, Math.max(0, returnedSubtotal / subtotal));
    const netGoodsPaid = Math.max(0, payable - shippingFee);
    const goodsRefund = isFullOrder
      ? netGoodsPaid
      : Math.round(netGoodsPaid * rawRatio);
    const discountDeduction = Math.max(0, returnedSubtotal - goodsRefund);

    const isMerchantFault =
      reasonCode === "DEFECTIVE" || reasonCode === "WRONG_ITEM";
    const shippingRefund = isMerchantFault && isFullOrder ? shippingFee : 0;

    const estimatedRefund =
      selectedCount > 0
        ? Math.min(payable, Math.max(0, goodsRefund + shippingRefund))
        : 0;

    const earnedPts = Number(order.loyalty_points_earned || 0);
    const usedPts = Number(order.loyalty_points_used || 0);
    const clawbackPoints =
      order.loyalty_earn_status === "AWARDED" && earnedPts > 0
        ? Math.floor(earnedPts * rawRatio)
        : 0;
    const refundedPoints =
      usedPts > 0 ? Math.floor(usedPts * rawRatio) : 0;
    const codLoyaltyCreditPoints =
      !isCardOrder && refundMethod === "LOYALTY_CREDIT"
        ? Math.floor(estimatedRefund / 1000)
        : 0;

    return {
      selectedCount,
      totalReturnUnits,
      returnedSubtotal,
      returnRatio: Math.round(rawRatio * 100),
      discountDeduction,
      shippingRefund,
      estimatedRefund,
      clawbackPoints,
      refundedPoints,
      codLoyaltyCreditPoints,
    };
  }, [order, items, selectedMap, reasonCode, isCardOrder, refundMethod]);

  if (!open || !order) return null;

  const formatVnd = (amount) =>
    `${new Intl.NumberFormat("vi-VN").format(Math.round(Number(amount) || 0))}₫`;

  const toggleItem = (key) => {
    setSelectedMap((prev) => {
      const cur = prev[key];
      if (!cur) return prev;
      return {
        ...prev,
        [key]: { ...cur, selected: !cur.selected },
      };
    });
  };

  const adjustQty = (key, delta) => {
    setSelectedMap((prev) => {
      const cur = prev[key];
      if (!cur) return prev;
      const maxQty = Number(cur.item?.quantity || 1);
      const nextQty = Math.min(maxQty, Math.max(1, cur.returnQty + delta));
      return {
        ...prev,
        [key]: { ...cur, selected: true, returnQty: nextQty },
      };
    });
  };

  const handleAddEvidenceUrl = () => {
    const clean = evidenceInput.trim();
    if (!clean) return;
    if (!/^https?:\/\/.+/i.test(clean)) {
      message.warning("Vui lòng nhập đường dẫn hình ảnh hợp lệ (https://...)");
      return;
    }
    if (evidenceUrls.length >= 5) {
      message.warning("Tối đa 5 hình ảnh minh chứng");
      return;
    }
    setEvidenceUrls((prev) => [...prev, clean]);
    setEvidenceInput("");
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    const selectedItems = Object.values(selectedMap)
      .filter((x) => x.selected && x.returnQty > 0)
      .map((x) => ({
        order_item_id: Number(x.item.id),
        variant_id: Number(x.item.variant_id),
        quantity: Number(x.returnQty),
      }));

    if (selectedItems.length === 0) {
      message.warning("Vui lòng chọn ít nhất 1 sản phẩm cần đổi / trả");
      return;
    }

    if (reasonDetail.trim().length < 5) {
      message.warning(
        "Vui lòng nhập mô tả tình trạng sản phẩm (tối thiểu 5 ký tự)"
      );
      return;
    }

    if (!isCardOrder && refundMethod === "BANK_TRANSFER") {
      if (
        !bankName.trim() ||
        !accountNumber.trim() ||
        !accountHolder.trim()
      ) {
        message.warning(
          "Vui lòng điền đầy đủ Tên ngân hàng, Số tài khoản và Tên chủ tài khoản"
        );
        return;
      }
    }

    const effectiveContact = (
      verifiedContact ||
      contactVerifyInput ||
      (!order?.pii_masked ? order?.contact_email : "") ||
      (!order?.pii_masked ? order?.shipping_address?.phone : "") ||
      ""
    ).trim();
    const effectiveCheckoutRef = (
      securityCodeInput ||
      verifiedCheckoutRef ||
      order?.checkout_ref ||
      ""
    ).trim();

    if (isPureGuestOrder && !effectiveCheckoutRef) {
      message.warning(
        "Vui lòng nhập Mã bảo mật đơn hàng (NK-...) để xác thực yêu cầu đổi trả"
      );
      return;
    }

    if (isPureGuestOrder && !effectiveContact) {
      message.warning(
        "Vui lòng nhập Email hoặc Số điện thoại đặt hàng để xác thực yêu cầu đổi trả"
      );
      return;
    }

    if (!isPureGuestOrder && !isOwnerLoggedIn) {
      message.warning(
        "Đơn hàng này thuộc tài khoản thành viên. Vui lòng đăng nhập để gửi yêu cầu đổi trả."
      );
      return;
    }

    try {
      setSubmitting(true);
      const effectiveMethod = isCardOrder
        ? "STRIPE_REFUND"
        : isPureGuestOrder
          ? "BANK_TRANSFER"
          : refundMethod;
      const payload = {
        reason_code: reasonCode,
        reason_detail: reasonDetail.trim(),
        evidence_urls: evidenceUrls,
        refund_method: effectiveMethod,
        bank_info:
          !isCardOrder && effectiveMethod === "BANK_TRANSFER"
            ? {
                bank_name: bankName.trim(),
                account_number: accountNumber.trim(),
                account_holder: accountHolder.trim().toUpperCase(),
              }
            : undefined,
        items: selectedItems,
      };

      let res;
      if (isPureGuestOrder) {
        res = await createGuestOrderReturn(order.id, {
          ...payload,
          checkout_ref: effectiveCheckoutRef,
          email_or_phone: effectiveContact,
        });
      } else {
        res = await createOrderReturn(order.id, payload);
      }
      const created = res.data?.data || res.data;
      message.success(
        `Đã gửi yêu cầu đổi trả ${created?.rma_code || ""} thành công`
      );
      onSuccess?.(created);
      onClose();
    } catch (err) {
      const errMsg = getFriendlyErrorMessage(
        err,
        "Không thể tạo yêu cầu đổi trả vào lúc này. Vui lòng thử lại sau."
      );
      message.error(errMsg);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-3 sm:p-4 backdrop-blur-xs">
      <div className="relative flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-3xl border border-[#E5E5E5] bg-white shadow-2xl">
        {/* HEADER NIKE STUDIO */}
        <div className="flex items-center justify-between border-b border-[#E5E5E5] bg-[#111111] px-6 py-4 text-white">
          <div className="flex items-center gap-3">
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              width="32px"
              height="32px"
              fill="currentColor"
            >
              <path d="M21 8.719L7.836 14.303C6.74 14.768 5.818 15 5.075 15c-.836 0-1.445-.295-1.819-.884-.485-.76-.273-1.982.559-3.272.494-.754 1.122-1.446 1.734-2.108-.144.234-1.415 2.349-.025 3.345.275.2.666.298 1.147.298.386 0 .829-.063 1.316-.19L21 8.719z" />
            </svg>
            <div>
              <div className="font-mono text-[10px] font-bold uppercase tracking-[0.2em] text-neutral-400">
                NIKE SELF-SERVICE RETURNS • ORDER #{order.id}
              </div>
              <h2 className="text-base sm:text-lg font-black uppercase tracking-tight">
                Yêu Cầu Đổi / Trả Hàng &amp; Hoàn Tiền
              </h2>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="flex h-9 w-9 items-center justify-center rounded-full bg-white/10 text-white transition-colors hover:bg-white/20"
          >
            <X size={18} />
          </button>
        </div>

        {/* BODY SCROLLABLE */}
        <form
          onSubmit={handleSubmit}
          className="flex-1 overflow-y-auto px-6 py-5 space-y-6"
        >
          {/* STEP 1: SELECT ITEMS & QUANTITIES */}
          <div>
            <div className="flex items-center justify-between mb-2.5">
              <span className="text-[11px] font-extrabold uppercase tracking-[0.12em] text-[#707072]">
                1. Chọn sản phẩm &amp; số lượng hoàn trả
              </span>
              <span className="text-xs font-bold tabular-nums text-[#111111]">
                Đã chọn {proRataPreview.selectedCount}/{items.length} sản phẩm
              </span>
            </div>

            <div className="space-y-2.5">
              {items.map((item) => {
                const key = item.id || item.variant_id;
                const state = selectedMap[key] || {
                  selected: false,
                  returnQty: 1,
                };
                const maxQty = Number(item.quantity || 1);
                const imgUrl = getItemImage
                  ? getItemImage(item)
                  : item.image_url || FALLBACK_PRODUCT_IMAGE;

                return (
                  <div
                    key={key}
                    className={`flex items-center justify-between gap-3 rounded-2xl border p-3.5 transition-all ${
                      state.selected
                        ? "border-[#111111] bg-white"
                        : "border-[#E5E5E5] bg-[#FAFAFA] opacity-70"
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <button
                        type="button"
                        onClick={() => toggleItem(key)}
                        className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md border transition-colors ${
                          state.selected
                            ? "border-[#111111] bg-[#111111] text-white"
                            : "border-[#C4C4C4] bg-white"
                        }`}
                      >
                        {state.selected && <Check size={13} strokeWidth={3} />}
                      </button>

                      <img
                        src={imgUrl}
                        alt={item.product_name}
                        onError={(e) => {
                          e.currentTarget.onerror = null;
                          e.currentTarget.src = FALLBACK_PRODUCT_IMAGE;
                        }}
                        className="h-14 w-14 shrink-0 rounded-xl border border-[#EAEAEA] bg-[#F6F6F6] object-contain p-1"
                      />

                      <div className="min-w-0">
                        <div className="truncate text-sm font-bold text-[#111111]">
                          {item.product_name || "Sản phẩm Nike"}
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-[#707072]">
                          {item.size && <span>Size: {item.size}</span>}
                          {item.color && <span>• Màu: {item.color}</span>}
                          <span className="font-mono font-semibold text-[#111111]">
                            • {formatVnd(item.unit_price_minor)}
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* Quantity Stepper */}
                    <div className="flex flex-col items-end gap-1 shrink-0">
                      <div className="inline-flex items-center rounded-full border border-[#E5E5E5] bg-[#F5F5F5] p-0.5">
                        <button
                          type="button"
                          disabled={!state.selected || state.returnQty <= 1}
                          onClick={() => adjustQty(key, -1)}
                          className="flex h-6 w-6 items-center justify-center rounded-full text-[#111111] disabled:opacity-30"
                        >
                          <Minus size={12} />
                        </button>
                        <span className="px-2.5 font-mono text-xs font-black tabular-nums text-[#111111]">
                          {state.returnQty}/{maxQty}
                        </span>
                        <button
                          type="button"
                          disabled={!state.selected || state.returnQty >= maxQty}
                          onClick={() => adjustQty(key, 1)}
                          className="flex h-6 w-6 items-center justify-center rounded-full text-[#111111] disabled:opacity-30"
                        >
                          <Plus size={12} />
                        </button>
                      </div>
                      <span className="font-mono text-xs font-extrabold tabular-nums text-[#111111]">
                        {formatVnd(
                          Number(item.unit_price_minor || 0) * state.returnQty
                        )}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* STEP 2: REASON SELECTION & EVIDENCE */}
          <div>
            <span className="block mb-2.5 text-[11px] font-extrabold uppercase tracking-[0.12em] text-[#707072]">
              2. Lý do đổi / trả &amp; Tình trạng sản phẩm
            </span>

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              {RETURN_REASONS.map((r) => {
                const active = reasonCode === r.code;
                return (
                  <button
                    key={r.code}
                    type="button"
                    onClick={() => setReasonCode(r.code)}
                    className={`flex flex-col items-start rounded-2xl border p-3.5 text-left transition-all ${
                      active
                        ? "border-[#111111] bg-[#111111] text-white"
                        : "border-[#E5E5E5] bg-white text-[#111111] hover:border-[#111111]"
                    }`}
                  >
                    <div className="flex w-full items-center justify-between">
                      <span className="text-xs font-extrabold">{r.title}</span>
                      {r.refundsShipping && (
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                            active
                              ? "bg-white/15 text-white"
                              : "bg-[#F5F5F5] text-[#111111]"
                          }`}
                        >
                          Hoàn cả phí ship
                        </span>
                      )}
                    </div>
                    <p
                      className={`mt-1 text-[11px] leading-snug ${
                        active ? "text-neutral-300" : "text-[#707072]"
                      }`}
                    >
                      {r.subtitle}
                    </p>
                  </button>
                );
              })}
            </div>

            <div className="mt-3.5">
              <label className="block text-xs font-bold text-[#111111]">
                Mô tả chi tiết tình trạng sản phẩm (Bắt buộc)
              </label>
              <textarea
                rows={2}
                value={reasonDetail}
                onChange={(e) => setReasonDetail(e.target.value)}
                placeholder="VD: Giày size 42 hơi chật mũi chân, sản phẩm còn nguyên hộp Nike và tem mác chưa qua sử dụng..."
                className="mt-1.5 w-full rounded-2xl border border-[#E5E5E5] px-4 py-2.5 text-xs text-[#111111] outline-none transition-colors focus:border-[#111111]"
              />
            </div>

            {/* Evidence URLs */}
            <div className="mt-3">
              <label className="block text-xs font-bold text-[#111111]">
                Đường dẫn ảnh chụp sản phẩm / tem hộp (Tùy chọn)
              </label>
              <div className="mt-1.5 flex gap-2">
                <input
                  type="url"
                  value={evidenceInput}
                  onChange={(e) => setEvidenceInput(e.target.value)}
                  placeholder="https://... (Dán link ảnh chụp thực tế sản phẩm)"
                  className="flex-1 rounded-full border border-[#E5E5E5] px-4 py-2 text-xs outline-none focus:border-[#111111]"
                />
                <button
                  type="button"
                  onClick={handleAddEvidenceUrl}
                  className="inline-flex items-center gap-1.5 rounded-full border border-[#111111] px-4 py-2 text-xs font-bold text-[#111111] hover:bg-[#111111] hover:text-white transition-colors"
                >
                  <ImagePlus size={14} />
                  Thêm ảnh
                </button>
              </div>

              {evidenceUrls.length > 0 && (
                <div className="mt-2.5 flex flex-wrap gap-2">
                  {evidenceUrls.map((url, idx) => (
                    <div
                      key={`${url}-${idx}`}
                      className="group relative h-14 w-14 overflow-hidden rounded-xl border border-[#E5E5E5] bg-[#F5F5F5]"
                    >
                      <img
                        src={url}
                        alt={`Evidence ${idx + 1}`}
                        className="h-full w-full object-cover"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setEvidenceUrls((prev) =>
                            prev.filter((_, i) => i !== idx)
                          )
                        }
                        className="absolute inset-0 flex items-center justify-center bg-black/60 text-white opacity-0 transition-opacity group-hover:opacity-100"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* STEP 3: REFUND METHOD */}
          <div>
            <span className="block mb-2.5 text-[11px] font-extrabold uppercase tracking-[0.12em] text-[#707072]">
              3. Phương thức nhận hoàn tiền
            </span>

            {isCardOrder ? (
              <div className="flex items-center justify-between rounded-2xl border border-[#111111] bg-[#FAFAFA] p-4">
                <div className="flex items-center gap-3">
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#111111] text-white">
                    <CreditCard size={18} />
                  </div>
                  <div>
                    <div className="text-xs font-extrabold text-[#111111]">
                      Hoàn tiền tự động qua cổng Stripe (Thẻ thanh toán gốc)
                    </div>
                    <div className="text-[11px] text-[#707072]">
                      Tiền hoàn sẽ tự động chuyển về thẻ đã thanh toán đơn hàng ngay khi kho xác nhận
                    </div>
                  </div>
                </div>
                <span className="rounded-full bg-[#111111] px-3 py-1 font-mono text-[10px] font-bold uppercase text-white">
                  Stripe Refund
                </span>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  {isPureGuestOrder ? (
                    <div className="flex flex-col items-start rounded-2xl border border-dashed border-[#D4D4D8] bg-[#FAFAFA] p-3.5 text-left opacity-70 cursor-not-allowed">
                      <div className="flex w-full items-center justify-between">
                        <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-[#707072]">
                          <Lock size={13} />
                          Ví Điểm Nike Member
                        </span>
                        <span className="rounded-full bg-[#EBEBEB] px-2 py-0.5 text-[10px] font-bold text-[#707072]">
                          Chỉ dành cho Member
                        </span>
                      </div>
                      <p className="mt-1 text-[11px] text-[#707072]">
                        Đơn hàng khách vãng lai (Guest) không có ví điểm — hoàn tiền sẽ chuyển trực tiếp qua ngân hàng
                      </p>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setRefundMethod("LOYALTY_CREDIT")}
                      className={`flex flex-col items-start rounded-2xl border p-3.5 text-left transition-all ${
                        refundMethod === "LOYALTY_CREDIT"
                          ? "border-[#111111] bg-[#111111] text-white"
                          : "border-[#E5E5E5] bg-white text-[#111111] hover:border-[#111111]"
                      }`}
                    >
                      <div className="flex w-full items-center justify-between">
                        <span className="inline-flex items-center gap-1.5 text-xs font-extrabold">
                          <Sparkles size={14} />
                          Ví Điểm Nike Member
                        </span>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                            refundMethod === "LOYALTY_CREDIT"
                              ? "bg-white text-[#111111]"
                              : "bg-[#F5F5F5] text-[#111111]"
                          }`}
                        >
                          Nhận tức thì
                        </span>
                      </div>
                      <p
                        className={`mt-1 text-[11px] ${
                          refundMethod === "LOYALTY_CREDIT"
                            ? "text-neutral-300"
                            : "text-[#707072]"
                        }`}
                      >
                        Cộng ngay +
                        {proRataPreview.codLoyaltyCreditPoints.toLocaleString(
                          "vi-VN"
                        )}{" "}
                        pts (1.000₫ = 1 pt) để đặt đơn mới ngay lập tức
                      </p>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => setRefundMethod("BANK_TRANSFER")}
                    className={`flex flex-col items-start rounded-2xl border p-3.5 text-left transition-all ${
                      refundMethod === "BANK_TRANSFER"
                        ? "border-[#111111] bg-[#111111] text-white"
                        : "border-[#E5E5E5] bg-white text-[#111111] hover:border-[#111111]"
                    }`}
                  >
                    <div className="flex w-full items-center justify-between">
                      <span className="inline-flex items-center gap-1.5 text-xs font-extrabold">
                        <Building2 size={14} />
                        Chuyển Khoản Ngân Hàng
                      </span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                          refundMethod === "BANK_TRANSFER"
                            ? "bg-white/15 text-white"
                            : "bg-[#F5F5F5] text-[#707072]"
                        }`}
                      >
                        1-3 ngày
                      </span>
                    </div>
                    <p
                      className={`mt-1 text-[11px] ${
                        refundMethod === "BANK_TRANSFER"
                          ? "text-neutral-300"
                          : "text-[#707072]"
                      }`}
                    >
                      Hoàn tiền mặt qua tài khoản ngân hàng nội địa sau khi kho kiểm hàng
                    </p>
                  </button>
                </div>

                {refundMethod === "BANK_TRANSFER" && (
                  <div className="grid grid-cols-1 gap-2.5 rounded-2xl border border-[#E5E5E5] bg-[#FAFAFA] p-3.5 sm:grid-cols-3">
                    <div>
                      <label className="block text-[10px] font-bold uppercase text-[#707072]">
                        Tên Ngân Hàng
                      </label>
                      <input
                        type="text"
                        value={bankName}
                        onChange={(e) => setBankName(e.target.value)}
                        placeholder="VD: Vietcombank"
                        className="mt-1 w-full rounded-xl border border-[#E5E5E5] bg-white px-3 py-2 text-xs outline-none focus:border-[#111111]"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold uppercase text-[#707072]">
                        Số Tài Khoản
                      </label>
                      <input
                        type="text"
                        value={accountNumber}
                        onChange={(e) => setAccountNumber(e.target.value)}
                        placeholder="VD: 0071001234567"
                        className="mt-1 w-full rounded-xl border border-[#E5E5E5] bg-white px-3 py-2 font-mono text-xs outline-none focus:border-[#111111]"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold uppercase text-[#707072]">
                        Chủ Tài Khoản (Không dấu)
                      </label>
                      <input
                        type="text"
                        value={accountHolder}
                        onChange={(e) => setAccountHolder(e.target.value)}
                        placeholder="VD: NGUYEN VAN A"
                        className="mt-1 w-full rounded-xl border border-[#E5E5E5] bg-white px-3 py-2 text-xs uppercase outline-none focus:border-[#111111]"
                      />
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* PRO-RATA FINANCIAL SETTLEMENT PREVIEW */}
          <div className="rounded-2xl border border-[#111111] bg-[#FAFAFA] p-4 space-y-2.5">
            <div className="flex items-center justify-between border-b border-[#E5E5E5] pb-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-black uppercase tracking-wider text-[#111111]">
                <ShieldCheck size={15} />
                Bảng Đối Soát Hoàn Tiền Dự Kiến (Pro-Rata)
              </span>
              <span className="rounded-full bg-[#111111] px-2.5 py-0.5 font-mono text-[10px] font-bold text-white">
                Tỷ lệ hoàn: {proRataPreview.returnRatio}%
              </span>
            </div>

            <div className="space-y-1.5 text-xs">
              <div className="flex items-center justify-between text-[#707072]">
                <span>
                  Giá trị niêm yết sản phẩm trả ({proRataPreview.totalReturnUnits}{" "}
                  sản phẩm)
                </span>
                <span className="font-mono font-semibold tabular-nums text-[#111111]">
                  {formatVnd(proRataPreview.returnedSubtotal)}
                </span>
              </div>

              {proRataPreview.discountDeduction > 0 && (
                <div className="flex items-center justify-between text-[#707072]">
                  <span>Khấu trừ theo tỷ lệ Voucher &amp; Điểm thưởng đã dùng</span>
                  <span className="font-mono font-semibold tabular-nums text-[#D43F21]">
                    -{formatVnd(proRataPreview.discountDeduction)}
                  </span>
                </div>
              )}

              <div className="flex items-center justify-between text-[#707072]">
                <span>Phí vận chuyển hoàn lại</span>
                <span className="font-mono font-semibold tabular-nums text-[#111111]">
                  {proRataPreview.shippingRefund > 0
                    ? `+${formatVnd(proRataPreview.shippingRefund)}`
                    : "0₫ (Chỉ hoàn khi lỗi NSX / Giao sai)"}
                </span>
              </div>

              <div className="flex items-center justify-between border-t border-[#E5E5E5] pt-2 text-sm font-black text-[#111111]">
                <span>TỔNG SỐ TIỀN HOÀN DỰ KIẾN</span>
                <span className="font-mono text-lg tabular-nums text-[#111111]">
                  {formatVnd(proRataPreview.estimatedRefund)}
                </span>
              </div>
            </div>

            {(proRataPreview.clawbackPoints > 0 ||
              proRataPreview.refundedPoints > 0 ||
              proRataPreview.codLoyaltyCreditPoints > 0) && (
              <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-white px-3 py-2 text-[11px] border border-[#E5E5E5]">
                <span className="font-semibold text-[#707072]">
                  Đối soát Ví điểm Nike Member:
                </span>
                <div className="flex flex-wrap items-center gap-2 font-mono font-bold tabular-nums">
                  {proRataPreview.refundedPoints > 0 && (
                    <span className="text-[#128A09]">
                      +{proRataPreview.refundedPoints} pts hoàn điểm đã tiêu
                    </span>
                  )}
                  {proRataPreview.codLoyaltyCreditPoints > 0 && (
                    <span className="text-[#128A09]">
                      +{proRataPreview.codLoyaltyCreditPoints.toLocaleString("vi-VN")}{" "}
                      pts quy đổi COD
                    </span>
                  )}
                  {proRataPreview.clawbackPoints > 0 && (
                    <span className="text-[#D43F21]">
                      -{proRataPreview.clawbackPoints} pts thu hồi điểm thưởng đơn
                    </span>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* FOOTER ACTIONS */}
          <div className="flex items-center justify-end gap-3 border-t border-[#E5E5E5] pt-4">
            <button
              type="button"
              onClick={onClose}
              className="rounded-full border border-[#E5E5E5] px-5 py-2.5 text-xs font-bold text-[#707072] hover:border-[#111111] hover:text-[#111111] transition-colors"
            >
              Hủy bỏ
            </button>
            <button
              type="submit"
              disabled={submitting || proRataPreview.selectedCount === 0}
              className="inline-flex items-center gap-2 rounded-full bg-[#111111] px-6 py-2.5 text-xs font-bold text-white transition-opacity hover:opacity-90 disabled:opacity-40"
            >
              {submitting ? (
                <>
                  <Loader2 size={15} className="animate-spin" />
                  <span>Đang tạo hồ sơ RMA...</span>
                </>
              ) : (
                <>
                  <RotateCcw size={15} />
                  <span>Gửi Yêu Cầu Đổi Trả</span>
                  <ArrowRight size={15} />
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
