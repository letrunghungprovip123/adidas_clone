// src/pages/CartCheckoutPage.jsx
import React, { useState, useEffect, useMemo } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useCartStore } from "../store/cartStore";
import { useNavigate, Link } from "react-router-dom";
import {
  getAddresses,
  addAddress,
  updateAddress,
  deleteAddress,
  setDefaultAddress,
} from "../api/addressApi";
import {
  applyDiscount,
  createOrder,
  createGuestOrder,
  getOrderQuote,
  verifyOrderPayment,
  cancelOrder,
  guestCancelOrder,
} from "../api/orderApi";
import {
  getProvinces,
  getDistricts,
  getWards,
  getShippingFeeQuote,
} from "../api/shippingApi";
import { message, Spin, Tooltip, Popconfirm, Modal } from "antd";
import {
  X,
  ChevronDown,
  Plus,
  Trash2,
  Edit2,
  Check,
  Award,
  Sparkles,
  ShieldCheck,
  CheckCircle2,
  Coins,
  BadgePercent,
  Lock,
  Clock,
  AlertTriangle,
} from "lucide-react";
import { loadStripe } from "@stripe/stripe-js";
import {
  Elements,
  PaymentElement,
  useStripe,
  useElements,
} from "@stripe/react-stripe-js";
import useUserStore from "../store/userStore";
import api from "../api/client";
import { path } from "../common/path/path";
import { getStorage } from "../utils/storages/getStorage";
import { getPointsUser } from "../api/pointsApi";
import { getFriendlyErrorMessage } from "../utils/friendlyError";
import {
  loadCheckoutDraft,
  saveCheckoutDraft,
  loadPendingCheckout,
  savePendingCheckout,
  clearPendingCheckout,
  clearCheckoutSession,
  getPendingRemainingMs,
  isPendingCheckoutExpired,
  formatHoldCountdown,
  buildCheckoutFingerprint,
} from "../utils/checkoutSession";

// === STRIPE PUBLISHABLE KEY ===
const stripePromise = loadStripe(
  "pk_test_51QBGanFYlCNp4xiSOqFNnEaOtoIRYPVcOUD3UkQRwFQZ5G8krekDqN2VLyfMDZErWL5p20sHLX8E2Rsld1kq1thJ00Sx2eS2Cj"
);

const FALLBACK_PRODUCT_IMAGE =
  "https://static.nike.com/a/images/t_web_pw_592_v2/f_auto/2a3501e4-8829-47f1-a949-ef6ff5cb2fb9/AIR+ZOOM+ALPHAFLY+NEXT%25+3+PRM.png";

const FREE_SHIPPING_THRESHOLD = 5000000;

// Official-style GHN (Giao Hàng Nhanh) brand icon mark (orange #F26522 + navy #00467F)
const GhnLogoMark = ({ size = 44, compact = false }) => {
  if (compact) {
    return (
      <span
        className="inline-flex items-center gap-[4px] px-[7px] py-[2px] rounded-[6px] bg-[#F26522] text-white font-extrabold tracking-tight text-[10.5px] leading-none shadow-[0_1px_2px_rgba(242,101,34,0.3)] select-none"
        title="Giao Hàng Nhanh (GHN Express)"
      >
        <svg width="11" height="11" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path d="M2 7h9M4 12h7M6 17h5" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
          <path d="M13 6l8 6-8 6V6z" fill="currentColor" />
        </svg>
        <span>GHN</span>
      </span>
    );
  }

  return (
    <div
      style={{ width: size, height: size }}
      className="shrink-0 rounded-[12px] bg-[#F26522] flex flex-col items-center justify-center shadow-[0_4px_12px_rgba(242,101,34,0.28)] border border-[#E05514] relative overflow-hidden select-none"
      title="Giao Hàng Nhanh (GHN Express)"
    >
      <svg
        width={Math.round(size * 0.86)}
        height={Math.round(size * 0.86)}
        viewBox="0 0 44 44"
        fill="none"
        aria-hidden="true"
      >
        {/* Top speed swoosh in GHN Navy + White */}
        <path
          d="M6 12.5H20L17.5 16H4.5L6 12.5Z"
          fill="#FFFFFF"
          fillOpacity="0.92"
        />
        <path
          d="M23.5 9.5L36.5 14.2L23.5 19V15.5H19.5L21.5 12.5H23.5V9.5Z"
          fill="#00467F"
        />
        {/* Bold GHN wordmark */}
        <text
          x="22"
          y="33.5"
          textAnchor="middle"
          fill="#FFFFFF"
          fontSize="14.5"
          fontWeight="900"
          fontFamily="system-ui, -apple-system, sans-serif"
          letterSpacing="-0.5"
        >
          GHN
        </text>
      </svg>
    </div>
  );
};

// Helper to persist GHN codes per saved address ID in localStorage
const getSavedAddrGhnMap = () => {
  try {
    return JSON.parse(localStorage.getItem("addr_ghn_map") || "{}");
  } catch {
    return {};
  }
};

const saveAddrGhnMap = (addrId, ghnInfo) => {
  try {
    const map = getSavedAddrGhnMap();
    map[addrId] = ghnInfo;
    localStorage.setItem("addr_ghn_map", JSON.stringify(map));
  } catch {
    // ignore
  }
};

// =========================================================================
// MINIMAL CHECKOUT HEADER (Matches Nike Checkout Header in Screenshots)
// =========================================================================
const MinimalCheckoutHeader = () => {
  return (
    <header className="w-full h-[72px] px-[24px] sm:px-[48px] bg-white flex items-center justify-between">
      <Link to="/" aria-label="Home" className="inline-flex items-center">
        <svg
          aria-hidden="true"
          focusable="false"
          viewBox="0 0 24 24"
          role="img"
          width="60px"
          height="60px"
          fill="none"
        >
          <path
            fill="#111111"
            fillRule="evenodd"
            d="M21 8.719L7.836 14.303C6.74 14.768 5.818 15 5.075 15c-.836 0-1.445-.295-1.819-.884-.485-.76-.273-1.982.559-3.272.494-.754 1.122-1.446 1.734-2.108-.144.234-1.415 2.349-.025 3.345.275.2.666.298 1.147.298.386 0 .829-.063 1.316-.19L21 8.719z"
            clipRule="evenodd"
          />
        </svg>
      </Link>

      <div className="flex items-center gap-[24px] text-[#111111]">
        <span className="text-[14px] font-medium hidden sm:inline">
          Viettel 12032484 &amp; VTI 12032487
        </span>

        {/* Chat / Support Icon */}
        <button
          type="button"
          aria-label="Support"
          className="text-[#111111] hover:opacity-70 transition"
        >
          <svg
            width="20"
            height="20"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
          >
            <path d="M4 4h16v12H5.17L4 17.17V4z" />
            <path d="M8 9h8M8 12h5" strokeLinecap="round" />
          </svg>
        </button>

        {/* Bag Icon */}
        <Link
          to="/cart-item"
          aria-label="Bag"
          className="text-[#111111] hover:opacity-70 transition"
        >
          <svg
            width="20"
            height="20"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
          >
            <path d="M6 7h12l1 13H5L6 7z" />
            <path d="M9 7V5a3 3 0 0 1 6 0v2" />
          </svg>
        </Link>
      </div>
    </header>
  );
};

// =========================================================================
// INNER CHECKOUT CONTENT (Inside Stripe Elements Provider)
// =========================================================================
const CheckoutMainContent = ({
  items,
  isMember,
  user,
  email,
  setEmail,
  firstName,
  setFirstName,
  lastName,
  setLastName,
  phoneNumber,
  setPhoneNumber,
  selectedAddress,
  setSelectedAddress,
  guestGhn,
  setGuestGhn,
  guestAddress,
  setGuestAddress,
  provinces,
  guestDistricts,
  guestWards,
  addressRes,
  addressLoading,
  openAddressModal,
  deleteAddressMutation,
  shippingQuote,
  isCalculatingShipping,
  paymentMethod,
  setPaymentMethod,
  promoCode,
  setPromoCode,
  promoError,
  setPromoError,
  handleApplyPromo,
  applyDiscountMutation,
  appliedDiscount,
  setAppliedDiscount,
  pointsUsed,
  setPointsUsed,
  availablePoints = 0,
  maxAllowedPoints = 0,
  loyaltyLoading = false,
  subtotal,
  finalDiscount,
  finalLoyaltyDiscount,
  finalShippingFee,
  payableTotal,
  formatPrice,
  orderItems,
  messageApi,
  clearCart,
  navigate,
  isAddressComplete,
  pendingOrder,
  setPendingOrder,
  remainingHoldMs,
  isReleasingHold,
  releasePendingHold,
  expiredNoticeBanner,
  setExpiredNoticeBanner,
}) => {
  const stripe = useStripe();
  const elements = useElements();
  const [isPlacingOrder, setIsPlacingOrder] = useState(false);

  // Cardholder name & save card state
  const [cardholderName, setCardholderName] = useState("");
  const [saveCard, setSaveCard] = useState(false);

  // Nike Member Loyalty Points state
  const [pointsInput, setPointsInput] = useState(pointsUsed ? String(pointsUsed) : "");
  const [pointsError, setPointsError] = useState("");

  // Ngày & số ngày giao dự kiến trực tiếp từ API GHN (/v2/shipping-order/leadtime)
  const deliveryEta = useMemo(() => {
    const raw = shippingQuote?.expected_delivery_at;
    const d = raw
      ? new Date(raw)
      : new Date(Date.now() + 3 * 24 * 60 * 60 * 1000);
    const nowStart = new Date();
    nowStart.setHours(0, 0, 0, 0);
    const targetStart = new Date(d);
    targetStart.setHours(0, 0, 0, 0);
    const diffDays = Math.max(
      1,
      Math.round((targetStart.getTime() - nowStart.getTime()) / 86_400_000)
    );
    const dateLabel = d.toLocaleDateString("vi-VN", {
      weekday: "short",
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
    });
    return {
      dateLabel,
      daysLabel: diffDays === 1 ? "Trong 1 ngày (Ngày mai)" : `Khoảng ${diffDays} ngày`,
      shortDays: `~${diffDays} ngày`,
    };
  }, [shippingQuote?.expected_delivery_at]);
  const arrivalDateStr = deliveryEta.dateLabel;

  // Display info for Billing block
  const displayReceiverName = isMember
    ? selectedAddress?.receiver_name || user?.name || "Khách hàng"
    : `${lastName} ${firstName}`.trim() || "Khách hàng";

  const displayAddressLine = isMember
    ? selectedAddress
      ? `${selectedAddress.address_line}${
          selectedAddress.district ? `, ${selectedAddress.district}` : ""
        }${selectedAddress.city ? `, ${selectedAddress.city}` : ""}`
      : "Chưa chọn địa chỉ"
    : guestAddress.address_line
    ? `${guestAddress.address_line}${
        guestGhn.ward_name ? `, ${guestGhn.ward_name}` : ""
      }${guestGhn.district_name ? `, ${guestGhn.district_name}` : ""}${
        guestGhn.province_name ? `, ${guestGhn.province_name}` : ""
      }`
    : "Chưa nhập địa chỉ";

  const displayPhone = isMember
    ? selectedAddress?.phone || phoneNumber || user?.phone || ""
    : phoneNumber;

  const getItemStockInfo = (item) => {
    const vId = item.size?.variant_id;
    const variants = item.product?.product_variants || item.product?.variants || [];
    const matched = vId
      ? variants.find((v) => v.id === vId)
      : variants.find((v) => v.size === item.size?.size && (!item.size?.color || v.color === item.size?.color));
    const avail = item.size?.available_qty ?? matched?.available_qty;
    const isOutOfStock = avail !== undefined && avail !== null && Number(avail) <= 0;
    const isExceedStock = avail !== undefined && avail !== null && !isOutOfStock && item.quantity > Number(avail);
    return { avail, isOutOfStock, isExceedStock, name: item.product?.name, size: item.size?.size };
  };

  const hasStockBlocker = items.some((item) => {
    const { isOutOfStock, isExceedStock } = getItemStockInfo(item);
    return isOutOfStock || isExceedStock;
  });

  const handleSubmitOrder = async () => {
    if (hasStockBlocker) {
      const offending = items.map(getItemStockInfo).find((s) => s.isOutOfStock || s.isExceedStock);
      if (offending) {
        if (offending.isOutOfStock) {
          messageApi.error(`Sản phẩm "${offending.name} (Size: ${offending.size})" đã hết hàng. Vui lòng quay lại giỏ hàng để cập nhật.`);
        } else {
          messageApi.error(`Sản phẩm "${offending.name} (Size: ${offending.size})" chỉ còn ${offending.avail} cái trong kho. Vui lòng điều chỉnh số lượng.`);
        }
      } else {
        messageApi.error("Có sản phẩm trong giỏ hàng đã hết hàng hoặc không đủ tồn kho");
      }
      return;
    }

    const finalEmail = (email?.trim() || user?.email || "")?.trim();

    if (!finalEmail || !finalEmail.includes("@")) {
      messageApi.error("Vui lòng nhập địa chỉ Email hợp lệ");
      return;
    }

    if (!isMember) {
      if (!firstName.trim() || !lastName.trim() || !phoneNumber.trim()) {
        messageApi.error("Vui lòng nhập đầy đủ Họ, Tên và Số điện thoại");
        return;
      }
      if (
        !guestAddress.address_line.trim() ||
        !guestGhn?.district_id ||
        !guestGhn?.ward_code
      ) {
        messageApi.error(
          "Vui lòng nhập số nhà, tên đường và chọn đầy đủ Tỉnh/Thành, Quận/Huyện, Phường/Xã"
        );
        return;
      }
    } else {
      if (!selectedAddress) {
        messageApi.error("Vui lòng chọn hoặc thêm một địa chỉ nhận hàng");
        return;
      }
    }

    const fullGuestStreet = guestAddress.address_line.trim();

    const destSnapshot = !isMember
      ? {
          receiver_name: `${lastName} ${firstName}`.trim(),
          phone: phoneNumber.trim(),
          address_line: fullGuestStreet,
          city: guestGhn.province_name || "Hồ Chí Minh",
          district: guestGhn.district_name || "Quận 1",
          to_district_id: Number(guestGhn.district_id || 1442),
          to_ward_code: String(guestGhn.ward_code || "20101"),
        }
      : {
          receiver_name: selectedAddress.receiver_name,
          phone: selectedAddress.phone,
          address_line: selectedAddress.address_line,
          city: selectedAddress.city || "Hồ Chí Minh",
          district: selectedAddress.district || "Quận 1",
          to_district_id: Number(
            selectedAddress.district_id || guestGhn.district_id || 1442
          ),
          to_ward_code: String(
            selectedAddress.ward_code || guestGhn.ward_code || "20101"
          ),
        };

    const effectiveCouponCode =
      isMember
        ? appliedDiscount?.data?.code ||
          appliedDiscount?.code ||
          promoCode.trim().toUpperCase() ||
          null
        : null;

    const addressKey = isMember
      ? `member:${selectedAddress?.id || ""}`
      : `guest:${guestAddress.address_line.trim()}|${guestGhn.district_id}|${guestGhn.ward_code}|${firstName.trim()}|${lastName.trim()}|${phoneNumber.trim()}`;

    const currentFingerprint = buildCheckoutFingerprint({
      orderItems,
      isMember,
      addressKey,
      couponCode: effectiveCouponCode || "",
      pointsUsed: isMember ? pointsUsed : 0,
      email: finalEmail,
      paymentMethod,
    });

    const baseOrderData = {
      items: orderItems,
      contact_email: finalEmail,
      payment_method: paymentMethod,
      points_to_use: isMember ? pointsUsed : 0,
      coupon_code: effectiveCouponCode,
      shipping_address_id: isMember ? selectedAddress?.id : undefined,
      shipping_address: destSnapshot,
    };

    setIsPlacingOrder(true);

    // ================== FLOW 1: COD ==================
    if (paymentMethod === "COD") {
      try {
        // Nếu trước đó có đơn Stripe đang giữ kho chưa trả tiền -> nhả giữ chỗ ngay trước khi đặt COD
        if (pendingOrder && !isPendingCheckoutExpired(pendingOrder)) {
          await releasePendingHold(true);
        }

        const res = isMember
          ? await createOrder(baseOrderData)
          : await createGuestOrder(baseOrderData);
        const createdOrder = res.data?.data || res.data;

        const orderId = createdOrder?.id;
        const orderCode = orderId
          ? `AD-${orderId}`
          : `ORD-${Date.now().toString().slice(-6)}`;
        const recipientName = isMember
          ? (selectedAddress?.receiver_name || user?.name || "Khách hàng")
          : (`${lastName} ${firstName}`.trim() || "Khách hàng");
        const recipientPhone = isMember
          ? (selectedAddress?.phone || phoneNumber || user?.phone || "")
          : phoneNumber.trim();

        sessionStorage.setItem(
          "lastSuccessOrder",
          JSON.stringify({
            order_id: orderId,
            order_code: orderCode,
            checkout_ref: createdOrder?.checkout_ref || null,
            tracking_number: createdOrder?.tracking_number || null,
            carrier: createdOrder?.carrier || "GHN Express",
            expected_delivery_at:
              createdOrder?.expected_delivery_at ||
              shippingQuote?.expected_delivery_at ||
              null,
            email: finalEmail,
            items,
            subtotal: Number(createdOrder?.subtotal_minor ?? subtotal),
            shippingFee: Number(createdOrder?.shipping_fee_minor ?? finalShippingFee),
            total: Number(createdOrder?.payable_minor ?? payableTotal),
            selectedAddress: isMember ? selectedAddress : destSnapshot,
            recipientName,
            recipientPhone,
            payment_method: "COD",
            orderDate: new Date().toLocaleDateString("vi-VN"),
            isGuest: !isMember,
            pointsEarned: Math.round(payableTotal * 0.01),
          })
        );

        clearCheckoutSession();
        setPendingOrder(null);
        messageApi.success("Đặt hàng thành công!");
        await clearCart();
        navigate("/order-success", { replace: true });
      } catch (err) {
        console.error("COD checkout error:", err);
        messageApi.error(
          getFriendlyErrorMessage(err, "Đặt hàng thất bại, vui lòng thử lại.")
        );
      } finally {
        setIsPlacingOrder(false);
      }
      return;
    }

    // ================== FLOW 2: STRIPE CARD ==================
    if (paymentMethod === "CARD") {
      if (!stripe || !elements) {
        messageApi.error(
          "Cổng thanh toán đang tải, vui lòng thử lại sau giây lát."
        );
        setIsPlacingOrder(false);
        return;
      }

      const { error: submitError } = await elements.submit();
      if (submitError) {
        messageApi.error(
          getFriendlyErrorMessage(
            submitError,
            "Vui lòng kiểm tra lại thông tin thẻ thanh toán."
          )
        );
        setIsPlacingOrder(false);
        return;
      }

      try {
        const recipientName = isMember
          ? (selectedAddress?.receiver_name || user?.name || "Khách hàng")
          : (`${lastName} ${firstName}`.trim() || "Khách hàng");
        const recipientPhone = isMember
          ? (selectedAddress?.phone || phoneNumber || user?.phone || "")
          : phoneNumber.trim();

        let activeOrder = null;
        const canReusePending =
          pendingOrder &&
          !isPendingCheckoutExpired(pendingOrder) &&
          pendingOrder.fingerprint === currentFingerprint &&
          Boolean(pendingOrder.payment_client_secret);

        if (canReusePending) {
          // Tái sử dụng đúng đơn PENDING_PAYMENT đang giữ chỗ 15 phút -> không tạo đơn trùng / không khóa đúp kho!
          activeOrder = {
            id: pendingOrder.order_id,
            order_code: pendingOrder.order_code,
            checkout_ref: pendingOrder.checkout_ref,
            payment_client_secret: pendingOrder.payment_client_secret,
            expires_at: pendingOrder.expires_at,
            tracking_number: pendingOrder.tracking_number,
            carrier: pendingOrder.carrier,
            expected_delivery_at: pendingOrder.expected_delivery_at,
          };
        } else {
          // Nếu có phiên giữ chỗ cũ nhưng khách đã sửa giỏ hàng/địa chỉ/mã -> nhả giữ chỗ cũ trước
          if (pendingOrder && !isPendingCheckoutExpired(pendingOrder)) {
            await releasePendingHold(true);
          }

          const res = isMember
            ? await createOrder(baseOrderData)
            : await createGuestOrder(baseOrderData);
          activeOrder = res.data?.data || res.data;

          if (!activeOrder?.payment_client_secret) {
            throw new Error("Không thể khởi tạo phiên thanh toán. Vui lòng thử lại.");
          }

          const newPending = {
            order_id: activeOrder.id,
            order_code: activeOrder.id
              ? `AD-${activeOrder.id}`
              : `ORD-${Date.now().toString().slice(-6)}`,
            checkout_ref: activeOrder.checkout_ref || null,
            payment_client_secret: activeOrder.payment_client_secret,
            expires_at:
              activeOrder.expires_at ||
              new Date(Date.now() + 15 * 60 * 1000).toISOString(),
            fingerprint: currentFingerprint,
            isMember,
            contact_email: finalEmail,
            recipientName,
            recipientPhone,
            selectedAddress: isMember ? selectedAddress : destSnapshot,
            items,
            subtotal: Number(activeOrder?.subtotal_minor ?? subtotal),
            shippingFee: Number(activeOrder?.shipping_fee_minor ?? finalShippingFee),
            total: Number(activeOrder?.payable_minor ?? payableTotal),
            carrier: activeOrder.carrier || "GHN Express",
            expected_delivery_at:
              activeOrder.expected_delivery_at ||
              shippingQuote?.expected_delivery_at ||
              null,
            tracking_number: activeOrder.tracking_number || null,
          };
          savePendingCheckout(newPending);
          setPendingOrder(newPending);
        }

        const clientSecret = activeOrder.payment_client_secret;

        const { error: confirmError } = await stripe.confirmPayment({
          elements,
          clientSecret,
          confirmParams: {
            payment_method_data: {
              billing_details: {
                name: cardholderName || displayReceiverName,
                email: finalEmail,
              },
            },
            return_url: `${window.location.origin}/order-success`,
          },
          redirect: "if_required",
        });

        if (confirmError) {
          throw confirmError;
        }

        const orderId = activeOrder?.id;
        if (orderId) {
          try {
            await verifyOrderPayment(orderId);
          } catch (syncErr) {
            console.warn("Deferred payment reconciliation via webhook:", syncErr);
          }
        }
        const orderCode = orderId
          ? `AD-${orderId}`
          : `ORD-${Date.now().toString().slice(-6)}`;

        sessionStorage.setItem(
          "lastSuccessOrder",
          JSON.stringify({
            order_id: orderId,
            order_code: orderCode,
            checkout_ref: activeOrder?.checkout_ref || pendingOrder?.checkout_ref || null,
            tracking_number: activeOrder?.tracking_number || null,
            carrier: activeOrder?.carrier || "GHN Express",
            expected_delivery_at:
              activeOrder?.expected_delivery_at ||
              shippingQuote?.expected_delivery_at ||
              null,
            email: finalEmail,
            items,
            subtotal: Number(activeOrder?.subtotal_minor ?? subtotal),
            shippingFee: Number(activeOrder?.shipping_fee_minor ?? finalShippingFee),
            total: Number(activeOrder?.payable_minor ?? payableTotal),
            selectedAddress: isMember ? selectedAddress : destSnapshot,
            recipientName,
            recipientPhone,
            payment_method: "CARD",
            cardLast4: "4242",
            orderDate: new Date().toLocaleDateString("vi-VN"),
            isGuest: !isMember,
            pointsEarned: Math.round(payableTotal * 0.01),
          })
        );

        clearCheckoutSession();
        setPendingOrder(null);
        messageApi.success("Thanh toán thành công!");
        await clearCart();
        navigate("/order-success", { replace: true });
      } catch (err) {
        console.error("Stripe checkout error:", err);
        messageApi.error(
          getFriendlyErrorMessage(err, "Thanh toán thất bại, vui lòng thử lại.")
        );
      } finally {
        setIsPlacingOrder(false);
      }
    }
  };

  // Free shipping progress calculation
  const amountRemainingForFreeShip = Math.max(
    0,
    FREE_SHIPPING_THRESHOLD - subtotal
  );
  const freeShipProgressPercent = Math.min(
    100,
    Math.round((subtotal / FREE_SHIPPING_THRESHOLD) * 100)
  );

  return (
    <div className="max-w-[980px] mx-auto px-[20px] sm:px-[32px] pt-[24px] pb-[64px] flex flex-col lg:flex-row items-start justify-between gap-[48px]">
      {/* ================================================================= */}
      {/* CỘT TRÁI: FORM CHECKOUT                                           */}
      {/* ================================================================= */}
      <div className="w-full lg:w-[520px] flex-shrink-0">
        {/* THÔNG BÁO PHIÊN GIỮ HÀNG CŨ ĐÃ HẾT HẠN (KHI QUAY LẠI SAU 15 PHÚT) */}
        {expiredNoticeBanner && !pendingOrder && (
          <div className="mb-[20px] p-[14px] rounded-[12px] bg-[#FFF8EB] border border-[#FCD34D] flex items-start justify-between gap-3">
            <div className="flex items-start gap-2.5 text-[13px] text-[#92400E] leading-relaxed">
              <AlertTriangle size={16} className="shrink-0 mt-[2px] text-[#D97706]" />
              <span>
                Phiên giữ hàng trước đã hết hạn sau 15 phút và sản phẩm đã được trả lại kho. Bạn có thể kiểm tra thông tin và đặt đơn mới ngay bên dưới.
              </span>
            </div>
            <button
              type="button"
              onClick={() => setExpiredNoticeBanner(false)}
              className="text-[#92400E] hover:text-[#111111] shrink-0 cursor-pointer"
              aria-label="Đóng thông báo"
            >
              <X size={15} />
            </button>
          </div>
        )}

        {/* BANNER ĐẾM NGƯỢC GIỮ HÀNG 15 PHÚT (KHI ĐANG CÓ ĐƠN PENDING_PAYMENT) */}
        {pendingOrder && remainingHoldMs > 0 && (
          <div className="mb-[22px] p-[16px] rounded-[14px] bg-[#111111] text-white shadow-sm">
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <div className="flex items-center gap-2.5">
                <div className="w-[34px] h-[34px] rounded-full bg-white/15 flex items-center justify-center shrink-0">
                  <Clock size={17} className="text-[#F59E0B]" />
                </div>
                <div>
                  <div className="text-[13.5px] font-semibold leading-tight">
                    Đang giữ hàng cho đơn {pendingOrder.order_code}
                  </div>
                  <div className="text-[12px] text-white/75 mt-[2px]">
                    Tồn kho &amp; ưu đãi được giữ riêng cho bạn trong phiên này
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-2.5">
                <span className="px-[10px] py-[4px] rounded-full bg-[#F59E0B] text-[#111111] font-mono font-bold text-[14px] tracking-wider">
                  {formatHoldCountdown(remainingHoldMs)}
                </span>
                <button
                  type="button"
                  disabled={isReleasingHold}
                  onClick={() => releasePendingHold(false)}
                  className="text-[12px] text-white/80 hover:text-white underline underline-offset-2 cursor-pointer disabled:opacity-50"
                >
                  {isReleasingHold ? "Đang hủy..." : "Hủy giữ chỗ"}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* 1. EMAIL BOX */}
        <div className="mb-[28px]">
          <div className="relative">
            <label className="absolute -top-[8px] left-[12px] bg-white px-[4px] text-[12px] text-[#707072] leading-none z-10">
              Email *
            </label>
            <div className="w-full h-[56px] px-[16px] rounded-[8px] border border-[#8d8d90] focus-within:border-[#111111] bg-white flex items-center justify-between">
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="email@example.com"
                className="w-full bg-transparent text-[16px] text-[#111111] outline-none"
              />
              {email && email.includes("@") && (
                <span className="w-[8px] h-[8px] rounded-full bg-[#007d48] flex-shrink-0 ml-[8px]" />
              )}
            </div>
          </div>
          {!isMember && (
            <p className="text-[12px] text-[#707072] mt-[6px] ml-[16px]">
              Email xác nhận đơn hàng sẽ được gửi ngay sau khi đặt hàng.
            </p>
          )}
        </div>

        {/* 2. ENTER YOUR NAME AND ADDRESS */}
        <div className="mb-[28px]">
          <div className="flex items-center justify-between mb-[16px]">
            <h2 className="text-[16px] font-medium text-[#111111]">
              {isMember ? "Địa chỉ nhận hàng:" : "Nhập họ tên và địa chỉ nhận hàng:"}
            </h2>
            {isMember && addressRes?.length > 0 && (
              <span className="text-[13px] text-[#707072]">
                {addressRes.length} địa chỉ đã lưu
              </span>
            )}
          </div>

          {isMember ? (
            /* ================= KHÁCH ĐÃ ĐĂNG NHẬP: HIỂN THỊ CÁC CARD ĐỊA CHỈ THON VUÔNG + VIỀN XANH NHẠT ================= */
            <>
              {addressLoading ? (
                <div className="py-[32px] flex items-center justify-center gap-3 text-[#707072]">
                  <Spin />
                  <span className="text-[14px]">Đang tải sổ địa chỉ...</span>
                </div>
              ) : addressRes?.length > 0 ? (
                <div className="space-y-[10px]">
                  {addressRes.map((addr) => {
                    const isSelected = selectedAddress?.id === addr.id;
                    return (
                      <div
                        key={addr.id}
                        onClick={() => {
                          setSelectedAddress(addr);
                          if (addr.phone) setPhoneNumber(addr.phone);
                        }}
                        className={`group relative w-full rounded-[10px] p-[16px] cursor-pointer transition-all duration-200 border ${
                          isSelected
                            ? "border-[#38bdf8] bg-[#f0f9ff] ring-1 ring-[#38bdf8]/40 shadow-sm"
                            : "border-[#e2e8f0] bg-white hover:border-[#7dd3fc] hover:bg-[#f0f9ff]/40"
                        }`}
                      >
                        <div className="flex items-start justify-between gap-[14px]">
                          {/* Left: Radio Indicator + Info */}
                          <div className="flex items-start gap-[12px] flex-1 min-w-0">
                            {/* Custom Ocean Radio */}
                            <div className="pt-[2px] flex-shrink-0">
                              <div
                                className={`w-[18px] h-[18px] rounded-full border flex items-center justify-center transition-all ${
                                  isSelected
                                    ? "border-[#0284c7] bg-[#0284c7]"
                                    : "border-[#cbd5e1] bg-white group-hover:border-[#38bdf8]"
                                }`}
                              >
                                {isSelected && (
                                  <div className="w-[7px] h-[7px] rounded-full bg-white" />
                                )}
                              </div>
                            </div>

                            {/* Address details */}
                            <div className="flex-1 min-w-0">
                              {/* Receiver Name & Badges */}
                              <div className="flex flex-wrap items-center gap-[8px] mb-[3px]">
                                <span className="font-semibold text-[15px] text-[#111111]">
                                  {addr.receiver_name}
                                </span>
                                {addr.is_default && (
                                  <span className="text-[11px] font-semibold uppercase tracking-wider px-[7px] py-[1.5px] rounded-[4px] bg-[#0f172a] text-white">
                                    Mặc định
                                  </span>
                                )}
                                {isSelected && (
                                  <span className="text-[11px] font-medium px-[7px] py-[1.5px] rounded-[4px] bg-[#e0f2fe] text-[#0284c7] flex items-center gap-[4px]">
                                    <span className="w-[5px] h-[5px] rounded-full bg-[#0284c7]" />
                                    Đang chọn
                                  </span>
                                )}
                              </div>

                              {/* Street, District, City */}
                              <p className="text-[14px] text-[#334155] leading-[20px] break-words">
                                {addr.address_line}
                                {addr.district ? `, ${addr.district}` : ""}
                                {addr.city ? `, ${addr.city}` : ""}
                              </p>

                              {/* Phone (ngay trong card) */}
                              <p className="text-[13px] text-[#64748b] mt-[3px]">
                                Số điện thoại:{" "}
                                <span className="text-[#0f172a] font-medium">
                                  {addr.phone}
                                </span>
                              </p>
                            </div>
                          </div>

                          {/* Right: Actions (Chỉ icon Sửa & Xóa) */}
                          <div className="flex items-center gap-[4px] flex-shrink-0">
                            <Tooltip title="Chỉnh sửa địa chỉ">
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  openAddressModal(addr);
                                }}
                                className="w-[32px] h-[32px] rounded-[6px] border border-transparent hover:border-[#bae6fd] hover:bg-white text-[#64748b] hover:text-[#0284c7] flex items-center justify-center transition cursor-pointer"
                                aria-label="Chỉnh sửa địa chỉ"
                              >
                                <Edit2 size={15} />
                              </button>
                            </Tooltip>

                            <Popconfirm
                              title="Xóa địa chỉ này?"
                              description="Bạn có chắc chắn muốn xóa địa chỉ này khỏi sổ địa chỉ?"
                              okText="Xóa"
                              cancelText="Hủy"
                              okButtonProps={{
                                danger: true,
                                className: "!bg-red-600 hover:!bg-red-700",
                              }}
                              onConfirm={(e) => {
                                e?.stopPropagation?.();
                                deleteAddressMutation.mutate(addr.id);
                              }}
                              onCancel={(e) => e?.stopPropagation?.()}
                            >
                              <Tooltip title="Xóa địa chỉ">
                                <button
                                  type="button"
                                  onClick={(e) => e.stopPropagation()}
                                  disabled={deleteAddressMutation?.isPending}
                                  className="w-[32px] h-[32px] rounded-[6px] border border-transparent hover:border-[#fecdd3] hover:bg-white text-[#94a3b8] hover:text-[#ef4444] flex items-center justify-center transition cursor-pointer"
                                  aria-label="Xóa địa chỉ"
                                >
                                  <Trash2 size={15} />
                                </button>
                              </Tooltip>
                            </Popconfirm>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="w-full rounded-[10px] p-[24px] border border-dashed border-[#d1d5db] text-center bg-[#fafafa] mb-[12px]">
                  <p className="text-[14px] text-[#707072] mb-[12px]">
                    Bạn chưa có địa chỉ nhận hàng đã lưu.
                  </p>
                  <button
                    type="button"
                    onClick={() => openAddressModal(null)}
                    className="h-[40px] px-[20px] rounded-[24px] bg-[#111111] hover:bg-[#333333] text-white text-[14px] font-medium transition cursor-pointer inline-flex items-center gap-[6px]"
                  >
                    <Plus size={15} />
                    Thêm địa chỉ ngay
                  </button>
                </div>
              )}

              {/* Nút Thêm Địa Chỉ Mới khi đã có ít nhất 1 địa chỉ */}
              {addressRes?.length > 0 && (
                <div className="mt-[14px]">
                  <button
                    type="button"
                    onClick={() => openAddressModal(null)}
                    className="h-[42px] px-[20px] rounded-[24px] border border-[#111111] hover:bg-[#111111] hover:text-white text-[14px] font-medium text-[#111111] bg-white transition flex items-center justify-center gap-[6px] cursor-pointer shadow-sm"
                  >
                    <Plus size={16} strokeWidth={2.2} />
                    Thêm địa chỉ mới
                  </button>
                </div>
              )}
            </>
          ) : (
            /* ================= GUEST: ĐIỀN LUÔN ĐỊA CHỈ TRỰC TIẾP VÀO FORM ================= */
            <div className="space-y-[16px]">
              <div className="p-[14px] rounded-[10px] bg-[#F5F5F5] border border-[#E5E5E5] flex items-center justify-between text-[13px] text-[#707072]">
                <span>Bạn đã có tài khoản Nike?</span>
                <Link
                  to="/signin"
                  className="font-medium text-[#111111] underline underline-offset-4 hover:opacity-80 transition"
                >
                  Đăng nhập để chọn địa chỉ đã lưu
                </Link>
              </div>
              <input
                type="text"
                placeholder="Tên *"
                value={firstName}
                onChange={(e) => setFirstName(e.target.value)}
                className="w-full h-[56px] px-[16px] rounded-[8px] border border-[#8d8d90] focus:border-[#111111] text-[16px] text-[#111111] placeholder-[#707072] outline-none"
              />

              <input
                type="text"
                placeholder="Họ và tên đệm *"
                value={lastName}
                onChange={(e) => setLastName(e.target.value)}
                className="w-full h-[56px] px-[16px] rounded-[8px] border border-[#8d8d90] focus:border-[#111111] text-[16px] text-[#111111] placeholder-[#707072] outline-none"
              />

              <div>
                <input
                  type="text"
                  placeholder="Số nhà, tên đường *"
                  value={guestAddress.address_line}
                  onChange={(e) =>
                    setGuestAddress({
                      ...guestAddress,
                      address_line: e.target.value,
                    })
                  }
                  className="w-full h-[56px] px-[16px] rounded-[8px] border border-[#8d8d90] focus:border-[#111111] text-[16px] text-[#111111] placeholder-[#707072] outline-none"
                />
                <p className="text-[12px] text-[#707072] mt-[4px] ml-[16px]">
                  Vui lòng nhập địa chỉ cụ thể (không giao tới hộp thư bưu điện)
                </p>
              </div>

              {/* PROVINCE / MUNICIPALITY SELECT */}
              <div className="relative">
                <select
                  value={guestGhn.province_id || ""}
                  onChange={(e) => {
                    const provId = Number(e.target.value);
                    const provObj = provinces.find(
                      (p) => Number(p.id || p.ProvinceID) === provId
                    );
                    setGuestGhn({
                      province_id: provId,
                      province_name:
                        provObj?.name || provObj?.ProvinceName || "",
                      district_id: null,
                      district_name: "",
                      ward_code: "",
                      ward_name: "",
                    });
                  }}
                  className="w-full h-[56px] px-[16px] pr-[40px] rounded-[8px] border border-[#8d8d90] focus:border-[#111111] text-[16px] text-[#111111] bg-white appearance-none outline-none cursor-pointer"
                >
                  <option value="" disabled>
                    Tỉnh / Thành phố *
                  </option>
                  {provinces.map((p) => {
                    const id = p.id ?? p.ProvinceID;
                    const name = p.name ?? p.ProvinceName;
                    return (
                      <option key={id} value={id}>
                        {name}
                      </option>
                    );
                  })}
                </select>
                <ChevronDown
                  size={20}
                  className="absolute right-[16px] top-1/2 -translate-y-1/2 text-[#111111] pointer-events-none"
                />
              </div>

              {/* 2 COLUMNS: DISTRICT (CITY) & WARD (POSTAL CODE) */}
              <div className="grid grid-cols-2 gap-[12px]">
                <div className="relative">
                  <select
                    value={guestGhn.district_id || ""}
                    disabled={!guestGhn.province_id}
                    onChange={(e) => {
                      const distId = Number(e.target.value);
                      const distObj = guestDistricts.find(
                        (d) => Number(d.id || d.DistrictID) === distId
                      );
                      setGuestGhn({
                        ...guestGhn,
                        district_id: distId,
                        district_name:
                          distObj?.name || distObj?.DistrictName || "",
                        ward_code: "",
                        ward_name: "",
                      });
                    }}
                    className="w-full h-[56px] px-[16px] pr-[36px] rounded-[8px] border border-[#8d8d90] focus:border-[#111111] text-[16px] text-[#111111] bg-white appearance-none outline-none cursor-pointer disabled:bg-[#f5f5f5] disabled:text-[#707072]"
                  >
                    <option value="" disabled>
                      Quận / Huyện *
                    </option>
                    {guestDistricts.map((d) => {
                      const id = d.id ?? d.DistrictID;
                      const name = d.name ?? d.DistrictName;
                      return (
                        <option key={id} value={id}>
                          {name}
                        </option>
                      );
                    })}
                  </select>
                  <ChevronDown
                    size={18}
                    className="absolute right-[12px] top-1/2 -translate-y-1/2 text-[#111111] pointer-events-none"
                  />
                </div>

                <div className="relative">
                  <select
                    value={guestGhn.ward_code || ""}
                    disabled={!guestGhn.district_id}
                    onChange={(e) => {
                      const wCode = String(e.target.value);
                      const wObj = guestWards.find(
                        (w) => String(w.code || w.WardCode) === wCode
                      );
                      setGuestGhn({
                        ...guestGhn,
                        ward_code: wCode,
                        ward_name: wObj?.name || wObj?.WardName || "",
                      });
                    }}
                    className="w-full h-[56px] px-[16px] pr-[36px] rounded-[8px] border border-[#8d8d90] focus:border-[#111111] text-[16px] text-[#111111] bg-white appearance-none outline-none cursor-pointer disabled:bg-[#f5f5f5] disabled:text-[#707072]"
                  >
                    <option value="" disabled>
                      Phường / Xã *
                    </option>
                    {guestWards.map((w) => {
                      const code = String(w.code ?? w.WardCode);
                      const name = w.name ?? w.WardName;
                      return (
                        <option key={code} value={code}>
                          {name}
                        </option>
                      );
                    })}
                  </select>
                  <ChevronDown
                    size={18}
                    className="absolute right-[12px] top-1/2 -translate-y-1/2 text-[#111111] pointer-events-none"
                  />
                </div>
              </div>

              {/* COUNTRY: VIETNAM */}
              <div className="w-full h-[56px] px-[16px] rounded-[8px] border border-[#8d8d90] bg-white flex items-center justify-between">
                <span className="text-[16px] text-[#111111]">Việt Nam</span>
                <span className="w-[8px] h-[8px] rounded-full bg-[#007d48]" />
              </div>

              {/* PHONE NUMBER */}
              <div className="pt-[4px]">
                <div className="relative">
                  <label className="absolute -top-[8px] left-[12px] bg-white px-[4px] text-[12px] text-[#707072] leading-none z-10">
                    Số điện thoại *
                  </label>
                  <div className="w-full h-[56px] px-[16px] rounded-[8px] border border-[#8d8d90] focus-within:border-[#111111] bg-white flex items-center justify-between">
                    <input
                      type="tel"
                      value={phoneNumber}
                      onChange={(e) => setPhoneNumber(e.target.value)}
                      placeholder="0945 653 677"
                      className="w-full bg-transparent text-[16px] text-[#111111] outline-none"
                    />
                    {phoneNumber && phoneNumber.length >= 9 && (
                      <span className="w-[8px] h-[8px] rounded-full bg-[#007d48] flex-shrink-0 ml-[8px]" />
                    )}
                  </div>
                </div>
                <p className="text-[12px] text-[#707072] mt-[6px] ml-[16px]">
                  Đơn vị vận chuyển có thể liên hệ với bạn để xác nhận giao hàng.
                </p>
              </div>
            </div>
          )}
        </div>

        {/* DIVIDER */}
        <hr className="border-t border-[#e5e5e5] my-[32px]" />

        {/* 3. SHIPPING SECTION (DYNAMICALLY CALCULATED BY GHN API) */}
        <div>
          <div className="flex items-center justify-between gap-2 flex-wrap mb-[16px]">
            <div className="flex items-center gap-[10px]">
              <h2 className="text-[24px] font-medium text-[#111111] m-0">
                Vận chuyển
              </h2>
              <span className="inline-flex items-center gap-[6px] px-[10px] py-[4px] rounded-full bg-[#FFF4ED] border border-[#FFD4BA] text-[12px] font-semibold text-[#C8470B]">
                <GhnLogoMark compact />
                <span>Giao Hàng Nhanh</span>
              </span>
            </div>
            {isCalculatingShipping && (
              <span className="text-[13px] text-[#D94E0F] font-medium flex items-center gap-[6px]">
                <Spin size="small" /> Đang tính toán phí...
              </span>
            )}
          </div>

          {!isAddressComplete ? (
            /* Chưa nhập đủ thông tin địa chỉ: Chỉ hiện chữ Shipping + badge GHN */
            null
          ) : isCalculatingShipping ? (
            /* Đang tính toán: Loading vài giây chuyên nghiệp */
            <div className="p-[20px] rounded-[14px] border border-[#FFD4BA] bg-[#FFF9F5] flex items-center gap-[14px]">
              <GhnLogoMark size={44} />
              <div className="flex-1 min-w-0">
                <div className="text-[15px] font-semibold text-[#111111] flex items-center gap-2">
                  <span>Đang tính toán cước phí từ GHN Express...</span>
                  <Spin size="small" />
                </div>
                <div className="text-[13px] text-[#707072] mt-[2px]">
                  Tự động tra cứu tuyến đường và bảng giá tối ưu cho đơn hàng
                </div>
              </div>
            </div>
          ) : shippingQuote?.has_calculated ? (
            /* Đã tính xong: Show đầy đủ tất cả các loại giá chuyên nghiệp */
            <div className="rounded-[14px] border border-[#F26522]/35 p-[20px] bg-gradient-to-b from-[#FFF9F5] via-white to-white shadow-[0_4px_16px_rgba(242,101,34,0.07)]">
              <div className="flex items-start justify-between gap-[12px] pb-[14px] border-b border-[#F2E6DE]">
                <div className="flex items-center gap-[14px]">
                  <GhnLogoMark size={46} />
                  <div>
                    <div className="flex items-center gap-[8px] flex-wrap">
                      <span className="text-[16px] font-semibold text-[#111111]">
                        Giao hàng tiêu chuẩn
                      </span>
                      <span className="inline-flex items-center px-[8px] py-[2px] rounded-full bg-[#00467F] text-white text-[11px] font-bold tracking-wide">
                        GHN Express
                      </span>
                    </div>
                    <div className="mt-[6px] inline-flex items-center gap-[6px] px-[9px] py-[3px] rounded-full bg-[#FFF1E6] border border-[#FFD4BA] text-[12px] text-[#B84108] font-medium">
                      <span className="w-[6px] h-[6px] rounded-full bg-[#F26522] inline-block shrink-0" />
                      <span>
                        Ước tính giao: <strong className="text-[#111111]">{deliveryEta.daysLabel}</strong> ({arrivalDateStr})
                      </span>
                    </div>
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <span className={`text-[18px] font-bold ${finalShippingFee === 0 ? "text-[#007d48]" : "text-[#111111]"}`}>
                    {finalShippingFee === 0 ? "0₫" : formatPrice(finalShippingFee)}
                  </span>
                  {shippingQuote.free_shipping_applied && shippingQuote.carrier_fee_vnd > 0 && (
                    <div className="mt-[4px]">
                      <span className="inline-block px-[8px] py-[2px] rounded-full bg-[#E8F8F0] border border-[#B5E7CD] text-[11px] text-[#007d48] font-semibold">
                        Miễn phí giao hàng
                      </span>
                    </div>
                  )}
                </div>
              </div>

              {/* BẢNG CHI TIẾT CÁC LOẠI PHÍ (BREAKDOWN) */}
              <div className="mt-[14px] space-y-[8px] text-[14px]">
                <div className="flex items-center justify-between text-[#707072]">
                  <span>Cước dịch vụ chuyển phát:</span>
                  <span className="text-[#111111] font-medium">
                    {formatPrice(shippingQuote.service_fee_vnd || shippingQuote.carrier_fee_vnd)}
                  </span>
                </div>

                {(shippingQuote.insurance_fee_vnd > 0 || (shippingQuote.carrier_fee_vnd - (shippingQuote.service_fee_vnd || 0) > 0)) && (
                  <div className="flex items-center justify-between text-[#707072]">
                    <span>Phí bảo hiểm hàng hóa giá trị cao:</span>
                    <span className="text-[#111111] font-medium">
                      {formatPrice(shippingQuote.insurance_fee_vnd || 25000)}
                    </span>
                  </div>
                )}

                <div className="flex items-center justify-between text-[#707072]">
                  <span>Tổng cước vận chuyển chuẩn GHN:</span>
                  <span className="text-[#111111] font-medium">
                    {formatPrice(shippingQuote.carrier_fee_vnd)}
                  </span>
                </div>

                {shippingQuote.free_shipping_applied && shippingQuote.carrier_fee_vnd > 0 && (
                  <div className="flex items-center justify-between text-[#007d48] font-medium">
                    <span>Hỗ trợ miễn phí vận chuyển (Freeship):</span>
                    <span>-{formatPrice(shippingQuote.carrier_fee_vnd)}</span>
                  </div>
                )}

                <div className="pt-[8px] border-t border-[#f0f0f0] flex items-center justify-between text-[15px] font-semibold text-[#111111]">
                  <span>Cước phí giao hàng thực tế:</span>
                  <span className={finalShippingFee === 0 ? "text-[#007d48]" : ""}>
                    {finalShippingFee === 0 ? "0₫ (Miễn phí)" : formatPrice(finalShippingFee)}
                  </span>
                </div>
              </div>

              <div className="mt-[14px] pt-[12px] border-t border-[#f5f5f5] text-[12px] text-[#555555] flex items-center gap-[8px] flex-wrap">
                <GhnLogoMark compact />
                <span>Giao tới: <strong className="font-medium text-[#111111]">{displayAddressLine}</strong></span>
              </div>
            </div>
          ) : null}
        </div>

        {/* DIVIDER */}
        <hr className="border-t border-[#e5e5e5] my-[32px]" />

        {/* 5. BILLING SECTION */}
        <div>
          <div className="mb-[16px]">
            <h2 className="text-[24px] font-medium text-[#111111]">Thông tin người nhận</h2>
          </div>
          <div className="text-[16px] text-[#707072] leading-[24px] space-y-[2px]">
            <div>{displayReceiverName || "—"}</div>
            <div>{displayAddressLine || "—"}</div>
            <div>{email || "—"}</div>
            <div>{displayPhone || "—"}</div>
          </div>
        </div>

        {/* DIVIDER */}
        <hr className="border-t border-[#e5e5e5] my-[32px]" />

        {/* 6. PAYMENT SECTION */}
        <div>
          <h2 className="text-[24px] font-medium text-[#111111] mb-[24px]">
            Thanh toán
          </h2>

          {/* Bạn có mã giảm giá? */}
          <div className="mb-[28px]">
            <div className="flex items-center justify-between mb-[12px]">
              <p className="text-[16px] font-medium text-[#111111] m-0">
                Bạn có mã giảm giá?
              </p>
              {!isMember && (
                <span className="inline-flex items-center gap-1 text-[11.5px] font-medium text-[#707072] bg-[#f5f5f5] border border-[#e5e5e5] px-[8px] py-[2px] rounded-full">
                  <Lock size={11} />
                  Dành cho Thành viên
                </span>
              )}
            </div>
            <div className="flex items-center gap-[12px]">
              <div className="relative flex-1">
                <input
                  type="text"
                  placeholder={isMember ? "Nhập mã giảm giá" : "Đăng nhập để nhập mã giảm giá"}
                  value={isMember ? promoCode : ""}
                  disabled={!isMember}
                  onChange={(e) => {
                    setPromoCode(e.target.value);
                    setPromoError("");
                  }}
                  onKeyDown={(e) => isMember && e.key === "Enter" && handleApplyPromo()}
                  className={`w-full h-[56px] px-[16px] rounded-[8px] border text-[16px] outline-none ${
                    isMember
                      ? "border-[#8d8d90] focus:border-[#111111] text-[#111111] placeholder-[#707072] bg-white"
                      : "border-[#e0e0e0] bg-[#f5f5f5] text-[#9e9e9e] placeholder-[#9e9e9e] cursor-not-allowed pr-[40px]"
                  }`}
                />
                {!isMember && (
                  <Lock
                    size={16}
                    className="absolute right-[14px] top-1/2 -translate-y-1/2 text-[#9e9e9e] pointer-events-none"
                  />
                )}
              </div>
              <button
                type="button"
                onClick={handleApplyPromo}
                disabled={!isMember || applyDiscountMutation.isPending}
                className={`h-[56px] px-[28px] rounded-[30px] border text-[16px] font-medium transition flex-shrink-0 ${
                  !isMember
                    ? "border-[#e0e0e0] bg-[#f5f5f5] text-[#9e9e9e] cursor-not-allowed"
                    : "border-[#cccccc] hover:border-[#111111] text-[#111111] bg-white cursor-pointer"
                }`}
              >
                {applyDiscountMutation.isPending ? "Đang kiểm tra..." : "Áp dụng"}
              </button>
            </div>
            {!isMember ? (
              <p className="text-[12.5px] text-[#707072] mt-[8px] ml-[4px] flex items-center gap-1.5 flex-wrap">
                <Lock size={12} className="text-[#707072] shrink-0" />
                <span>
                  <button
                    type="button"
                    onClick={() =>
                      navigate(path.signInPage, { state: { from: "/cart-checkout" } })
                    }
                    className="font-semibold text-[#111111] underline hover:no-underline cursor-pointer"
                  >
                    Đăng nhập ngay
                  </button>{" "}
                  để sử dụng mã giảm giá.
                </span>
              </p>
            ) : (
              <p className="text-[12px] text-[#707072] mt-[6px] ml-[4px]">
                Áp dụng tối đa 1 mã giảm giá cho mỗi đơn hàng.
              </p>
            )}
            {isMember && promoError && (
              <p className="text-[12px] text-[#d30005] mt-[4px] ml-[4px]">
                {promoError}
              </p>
            )}
            {isMember && appliedDiscount && (
              <div className="mt-[8px] flex items-center justify-between text-[13px] text-[#007d48] font-medium">
                <span>
                  Đã áp dụng mã <strong>{appliedDiscount?.data?.code || appliedDiscount?.code}</strong> (-
                  {formatPrice(finalDiscount)})
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setAppliedDiscount(null);
                    setPromoCode("");
                  }}
                  className="text-[#707072] underline text-[12px] cursor-pointer"
                >
                  Gỡ bỏ
                </button>
              </div>
            )}
          </div>

          {/* NIKE MEMBER REWARDS // LOYALTY POINTS REDEMPTION */}
          <div className="mb-[28px] p-[20px] rounded-[16px] border border-[#e5e5e5] bg-[#fafafa]">
            <div className="flex items-center justify-between mb-[14px]">
              <div className="flex items-center gap-[10px]">
                <div className="w-[34px] h-[34px] rounded-full bg-[#111111] text-white flex items-center justify-center flex-shrink-0">
                  <Award size={18} />
                </div>
                <div>
                  <h4 className="text-[15px] font-semibold text-[#111111] uppercase tracking-wide">
                    Nike Member Pass
                  </h4>
                  <span className="text-[12px] text-[#707072]">
                    1 điểm = 1 VNĐ cấn trừ trực tiếp vào đơn hàng
                  </span>
                </div>
              </div>

              {isMember && (
                <div className="text-right">
                  <div className="text-[11px] text-[#707072] uppercase tracking-wider font-medium">
                    Số dư khả dụng
                  </div>
                  <div className="text-[15px] font-bold text-[#111111]">
                    {availablePoints.toLocaleString()} PTS
                  </div>
                </div>
              )}
            </div>

            {!isMember ? (
              <div className="p-[14px] rounded-[12px] bg-white border border-[#e5e5e5] flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <Sparkles size={16} className="text-[#111111] flex-shrink-0" />
                  <p className="text-[13px] text-[#707072] m-0">
                    Đăng nhập tài khoản Nike Member để sử dụng điểm thưởng tích lũy cho đơn hàng này.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => navigate(path.signInPage, { state: { from: "/cart-checkout" } })}
                  className="text-[13px] font-semibold text-[#111111] underline hover:no-underline flex-shrink-0 cursor-pointer"
                >
                  Đăng nhập
                </button>
              </div>
            ) : availablePoints <= 0 ? (
              <div className="p-[14px] rounded-[12px] bg-white border border-[#e5e5e5] flex items-center gap-2.5">
                <Sparkles size={16} className="text-[#007d48] flex-shrink-0" />
                <p className="text-[13px] text-[#707072] m-0">
                  Bạn hiện chưa có điểm thưởng. Đơn hàng này sẽ giúp bạn tích lũy thêm{" "}
                  <strong className="text-[#111111]">
                    +{Math.round(payableTotal * 0.01).toLocaleString()} PTS
                  </strong>{" "}
                  sau khi giao dịch hoàn tất.
                </p>
              </div>
            ) : (
              <div className="space-y-[10px]">
                <div className="flex items-center gap-[10px]">
                  <div className="relative flex-1">
                    <input
                      type="number"
                      placeholder={`Nhập điểm (Tối đa ${maxAllowedPoints.toLocaleString()})`}
                      value={pointsInput}
                      onChange={(e) => {
                        setPointsInput(e.target.value);
                        setPointsError("");
                      }}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          const val = parseInt(pointsInput, 10);
                          if (isNaN(val) || val <= 0) {
                            setPointsError("Vui lòng nhập số điểm hợp lệ lớn hơn 0");
                            return;
                          }
                          if (val > availablePoints) {
                            setPointsError(`Số điểm vượt quá số dư (${availablePoints.toLocaleString()} PTS)`);
                            return;
                          }
                          if (val > maxAllowedPoints) {
                            setPointsError(`Tối đa chỉ được dùng ${maxAllowedPoints.toLocaleString()} PTS`);
                            return;
                          }
                          setPointsUsed(val);
                          setPointsError("");
                          messageApi.success(`Áp dụng thành công ${val.toLocaleString()} điểm (-${formatPrice(val)})`);
                        }
                      }}
                      className="w-full h-[52px] pl-[14px] pr-[95px] rounded-[8px] border border-[#8d8d90] focus:border-[#111111] text-[15px] text-[#111111] outline-none bg-white font-medium"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        setPointsInput(String(maxAllowedPoints));
                        setPointsError("");
                        if (maxAllowedPoints > 0) {
                          setPointsUsed(maxAllowedPoints);
                          messageApi.success(`Đã áp dụng tối đa ${maxAllowedPoints.toLocaleString()} điểm Nike Member!`);
                        }
                      }}
                      className="absolute right-[8px] top-[10px] h-[32px] px-[12px] bg-[#f5f5f5] hover:bg-[#e5e5e5] text-[#111111] text-[12px] font-semibold rounded-[6px] transition cursor-pointer"
                    >
                      Dùng tối đa
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      const val = parseInt(pointsInput, 10);
                      if (isNaN(val) || val <= 0) {
                        setPointsError("Vui lòng nhập số điểm hợp lệ lớn hơn 0");
                        return;
                      }
                      if (val > availablePoints) {
                        setPointsError(`Số điểm vượt quá số dư (${availablePoints.toLocaleString()} PTS)`);
                        return;
                      }
                      if (val > maxAllowedPoints) {
                        setPointsError(`Tối đa chỉ được dùng ${maxAllowedPoints.toLocaleString()} PTS`);
                        return;
                      }
                      setPointsUsed(val);
                      setPointsError("");
                      messageApi.success(`Áp dụng thành công ${val.toLocaleString()} điểm (-${formatPrice(val)})`);
                    }}
                    className="h-[52px] px-[24px] rounded-[30px] border border-[#111111] bg-[#111111] hover:bg-[#333333] text-white text-[14px] font-medium transition cursor-pointer flex-shrink-0"
                  >
                    Áp dụng
                  </button>
                </div>

                {pointsError && (
                  <p className="text-[12px] text-[#d30005] mt-[4px] ml-[4px]">
                    {pointsError}
                  </p>
                )}

                {pointsUsed > 0 && (
                  <div className="p-[12px] rounded-[10px] bg-emerald-50 border border-emerald-200/80 flex items-center justify-between text-[13px] text-[#007d48]">
                    <span className="flex items-center gap-1.5 font-medium">
                      <CheckCircle2 size={16} className="text-[#007d48]" />
                      Đang giảm -{formatPrice(pointsUsed)} ({pointsUsed.toLocaleString()} PTS)
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setPointsUsed(0);
                        setPointsInput("");
                        setPointsError("");
                      }}
                      className="text-[#707072] hover:text-[#111111] underline text-[12px] font-medium cursor-pointer"
                    >
                      Gỡ bỏ
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* 3 PAYMENT OPTION BOXES */}
          <div className="space-y-[12px]">
            {/* Ô 1: Thanh toán khi nhận hàng */}
            <button
              type="button"
              onClick={() => setPaymentMethod("COD")}
              className={`w-full h-[64px] px-[20px] rounded-[12px] bg-white flex items-center gap-[14px] text-left transition cursor-pointer ${
                paymentMethod === "COD"
                  ? "border-[2px] border-[#111111]"
                  : "border border-[#cccccc] hover:border-[#111111]"
              }`}
            >
              <svg
                width="24"
                height="24"
                viewBox="0 0 24 24"
                fill="none"
                xmlns="http://www.w3.org/2000/svg"
                className="flex-shrink-0 text-[#111111]"
              >
                <rect
                  x="2"
                  y="5"
                  width="20"
                  height="14"
                  rx="2"
                  stroke="currentColor"
                  strokeWidth="1.8"
                />
                <path d="M2 9.5H22" stroke="currentColor" strokeWidth="2.2" />
                <path
                  d="M6 15H10"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                />
              </svg>
              <span className="text-[16px] font-medium text-[#111111]">
                Thanh toán khi nhận hàng
              </span>
            </button>

            {/* Ô 2: Stripe */}
            <button
              type="button"
              onClick={() => setPaymentMethod("CARD")}
              className={`w-full h-[64px] px-[20px] rounded-[12px] bg-white flex items-center gap-[12px] text-left transition cursor-pointer ${
                paymentMethod === "CARD"
                  ? "border-[2px] border-[#111111]"
                  : "border border-[#cccccc] hover:border-[#111111]"
              }`}
            >
              <div className="flex items-center gap-[8px]">
                <svg
                  width="22"
                  height="22"
                  viewBox="0 0 24 24"
                  fill="none"
                  xmlns="http://www.w3.org/2000/svg"
                >
                  <rect width="24" height="24" rx="5" fill="#635BFF" />
                  <path
                    fillRule="evenodd"
                    clipRule="evenodd"
                    d="M11.6 9.3C11.6 8.6 12.2 8.3 13.1 8.3C14.4 8.3 15.9 8.7 17.1 9.4V5.8C15.8 5.3 14.5 5 13.1 5C9.8 5 7.6 6.7 7.6 9.6C7.6 14.1 13.8 13.4 13.8 15.3C13.8 16.1 13 16.4 12 16.4C10.5 16.4 8.7 15.8 7.3 14.9V18.6C8.8 19.3 10.4 19.6 12 19.6C15.4 19.6 17.8 17.9 17.8 15C17.8 10.1 11.6 11 11.6 9.3Z"
                    fill="white"
                  />
                </svg>
                <span className="text-[18px] font-extrabold tracking-tight text-[#635BFF]">
                  Stripe
                </span>
              </div>
            </button>

            {/* Ô 3: G Pay (Làm tối & không bấm vào được) */}
            <div
              aria-disabled="true"
              className="w-full h-[64px] px-[20px] rounded-[12px] border border-[#d4d4d4] bg-[#ebebeb] opacity-55 cursor-not-allowed flex items-center select-none"
            >
              <div className="inline-flex items-center gap-[4px] border border-[#707072] rounded-[6px] px-[10px] py-[3px] bg-white/80">
                <svg
                  width="14"
                  height="14"
                  viewBox="0 0 24 24"
                  xmlns="http://www.w3.org/2000/svg"
                >
                  <path
                    d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                    fill="#4285F4"
                  />
                  <path
                    d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                    fill="#34A853"
                  />
                  <path
                    d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
                    fill="#FBBC05"
                  />
                  <path
                    d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
                    fill="#EA4335"
                  />
                </svg>
                <span className="text-[13px] font-medium text-[#3c4043]">
                  Pay
                </span>
              </div>
            </div>
          </div>

          {/* ENTER YOUR PAYMENT DETAILS (HIỂN THỊ KHI CHỌN STRIPE) */}
          {paymentMethod === "CARD" && (
            <div className="mt-[28px]">
              <h3 className="text-[16px] font-medium text-[#111111] mb-[16px]">
                Nhập thông tin thẻ thanh toán:
              </h3>

              <div className="mb-[16px]">
                <input
                  type="text"
                  placeholder="Tên chủ thẻ *"
                  value={cardholderName}
                  onChange={(e) => setCardholderName(e.target.value)}
                  className="w-full h-[56px] px-[16px] rounded-[8px] border border-[#8d8d90] focus:border-[#111111] text-[16px] text-[#111111] placeholder-[#707072] outline-none"
                />
              </div>

              <div className="rounded-[8px]">
                <PaymentElement
                  options={{
                    layout: "tabs",
                  }}
                />
              </div>

              <div className="flex justify-end mt-[8px]">
                <Tooltip title="Mã bảo mật gồm 3 chữ số ở mặt sau thẻ của bạn">
                  <span className="text-[12px] text-[#111111] underline cursor-pointer">
                    Mã bảo mật ở đâu?
                  </span>
                </Tooltip>
              </div>

              <label className="mt-[20px] flex items-center gap-[12px] cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={saveCard}
                  onChange={(e) => setSaveCard(e.target.checked)}
                  className="w-[20px] h-[20px] rounded-[4px] border border-[#8d8d90] accent-[#111111] cursor-pointer"
                />
                <span className="text-[14px] text-[#111111]">
                  Lưu thẻ cho lần thanh toán sau
                </span>
              </label>
            </div>
          )}

          {/* NÚT CUỐI CÙNG: PLACE ORDER / THANH TOÁN */}
          <div className="mt-[32px]">
            <button
              type="button"
              disabled={isPlacingOrder || hasStockBlocker}
              onClick={handleSubmitOrder}
              className={`w-full h-[56px] rounded-[30px] text-white text-[16px] font-medium transition flex items-center justify-center ${
                hasStockBlocker
                  ? "bg-gray-300 text-gray-500 cursor-not-allowed"
                  : isPlacingOrder
                  ? "bg-[#111111] opacity-70 cursor-not-allowed"
                  : "bg-[#111111] hover:bg-[#333333] cursor-pointer"
              }`}
            >
              {hasStockBlocker
                ? "Không thể thanh toán (Sản phẩm hết hàng)"
                : isPlacingOrder
                ? "Đang xử lý..."
                : paymentMethod === "COD"
                ? "Đặt hàng (Thanh toán khi nhận hàng)"
                : "Thanh toán qua Stripe"}
            </button>
            {hasStockBlocker && (
              <p className="text-red-500 text-xs mt-2.5 text-center leading-relaxed">
                Đơn hàng chứa sản phẩm đã hết hàng hoặc không đủ tồn kho. Vui lòng quay lại{" "}
                <Link to="/cart-item" className="underline font-semibold text-black">
                  Giỏ hàng
                </Link>{" "}
                để cập nhật.
              </p>
            )}
          </div>
        </div>
      </div>

      {/* ================================================================= */}
      {/* CỘT PHẢI: ORDER SUMMARY BOX                                       */}
      {/* ================================================================= */}
      <div className="w-full lg:w-[360px] flex-shrink-0 lg:sticky lg:top-[32px]">
        <div className="border border-[#e5e5e5] bg-white p-[24px]">
          <h2 className="text-[24px] font-medium text-[#111111] mb-[20px]">
            Tóm tắt đơn hàng
          </h2>

          {/* SUBTOTAL */}
          <div className="flex items-center justify-between text-[16px] text-[#111111] mb-[12px]">
            <div className="flex items-center gap-[6px]">
              <span>Tạm tính</span>
              <Tooltip title="Tạm tính là tổng giá trị sản phẩm trước khi áp dụng mã giảm giá và phí vận chuyển.">
                <span className="w-[16px] h-[16px] rounded-full bg-[#707072] text-white text-[11px] font-bold inline-flex items-center justify-center cursor-help">
                  ?
                </span>
              </Tooltip>
            </div>
            <span>{formatPrice(subtotal)}</span>
          </div>

          {/* SHIPPING */}
          <div className="flex items-center justify-between text-[16px] text-[#111111] mb-[8px]">
            <span className="inline-flex items-center gap-[6px]">
              <span>Phí vận chuyển</span>
              <GhnLogoMark compact />
            </span>
            <span className={finalShippingFee === 0 && shippingQuote?.has_calculated ? "text-[#007d48] font-semibold" : ""}>
              {isCalculatingShipping
                ? "..."
                : !isAddressComplete || !shippingQuote?.has_calculated
                ? "—"
                : finalShippingFee === 0
                ? "Miễn phí"
                : formatPrice(finalShippingFee)}
            </span>
          </div>

          {/* CHI TIẾT CÁC LOẠI PHÍ VẬN CHUYỂN NẾU ĐÃ TÍNH TOÁN */}
          {isAddressComplete && shippingQuote?.has_calculated && shippingQuote?.carrier_fee_vnd > 0 && (
            <div className="text-[13px] text-[#707072] space-y-[4px] mb-[12px] p-[10px] bg-[#FFF9F5] border border-[#FFE0CC] border-l-[3px] border-l-[#F26522] rounded-[8px]">
              <div className="flex justify-between">
                <span>Cước vận chuyển GHN:</span>
                <span className="text-[#111111] font-medium">
                  {formatPrice(shippingQuote.service_fee_vnd || shippingQuote.carrier_fee_vnd)}
                </span>
              </div>
              {(shippingQuote.insurance_fee_vnd > 0 || (shippingQuote.carrier_fee_vnd - (shippingQuote.service_fee_vnd || 0) > 0)) && (
                <div className="flex justify-between">
                  <span>Phí bảo hiểm kiện hàng:</span>
                  <span className="text-[#111111] font-medium">
                    {formatPrice(shippingQuote.insurance_fee_vnd || 25000)}
                  </span>
                </div>
              )}
              {shippingQuote.free_shipping_applied && (
                <div className="flex justify-between text-[#007d48] font-medium">
                  <span>Miễn phí giao hàng:</span>
                  <span>-{formatPrice(shippingQuote.carrier_fee_vnd)}</span>
                </div>
              )}
              <div className="flex justify-between pt-[4px] border-t border-[#FFE0CC]/70 text-[#B84108] font-medium">
                <span>Thời gian giao dự kiến:</span>
                <span>
                  {deliveryEta.shortDays} ({arrivalDateStr})
                </span>
              </div>
            </div>
          )}

          {/* FREE SHIPPING PROGRESS BAR */}
          <div className="mb-[16px]">
            <p className="text-[13px] text-[#111111] leading-[18px]">
              {amountRemainingForFreeShip > 0
                ? `Mua thêm ${formatPrice(
                    amountRemainingForFreeShip
                  )} để được Miễn phí giao hàng!`
                : "Bạn đã đủ điều kiện Miễn phí giao hàng!"}
            </p>
            <div className="flex items-center gap-[12px] mt-[8px]">
              <div className="flex-1 h-[6px] bg-[#f5f5f5] rounded-full overflow-hidden">
                <div
                  className="h-full bg-[#007d48] rounded-full transition-all duration-300"
                  style={{ width: `${freeShipProgressPercent}%` }}
                />
              </div>
              <span className="text-[12px] text-[#111111]">
                {formatPrice(FREE_SHIPPING_THRESHOLD)}
              </span>
            </div>
          </div>

          {/* DISCOUNT IF APPLIED */}
          {finalDiscount > 0 && (
            <div className="flex items-center justify-between text-[14px] text-[#007d48] mb-[8px]">
              <span>Giảm giá mã ưu đãi</span>
              <span>-{formatPrice(finalDiscount)}</span>
            </div>
          )}

          {finalLoyaltyDiscount > 0 && (
            <div className="flex items-center justify-between text-[14px] text-[#007d48] mb-[8px]">
              <span className="flex items-center gap-1.5 font-medium">
                <Award size={15} />
                Điểm thưởng ({pointsUsed.toLocaleString()} điểm)
              </span>
              <span className="font-semibold">-{formatPrice(finalLoyaltyDiscount)}</span>
            </div>
          )}

          {/* TOTAL */}
          <div className="flex items-center justify-between py-[16px] border-t border-b border-[#e5e5e5] text-[16px] text-[#111111]">
            <span className="font-medium">Tổng cộng</span>
            <span className="font-semibold">{formatPrice(payableTotal)}</span>
          </div>

          {/* ARRIVES BY + ITEMS */}
          <div className="mt-[20px]">
            <h3 className="text-[15px] font-semibold text-[#111111] mb-[16px]">
              Dự kiến giao vào {arrivalDateStr}
            </h3>

            <div className="space-y-[20px]">
              {items.map((item, idx) => {
                const imgUrl =
                  item.product?.product_images?.[0]?.image_url ||
                  item.product?.images?.[0]?.image_url ||
                  FALLBACK_PRODUCT_IMAGE;
                const unitPrice = Number(
                  item.product?.price ?? item.product?.base_price_vnd ?? 0
                );

                const { avail, isOutOfStock, isExceedStock } = getItemStockInfo(item);

                return (
                  <div
                    key={`${item.product?.id || idx}-${item.size?.size}`}
                    className={`flex items-start gap-[16px] transition ${
                      isOutOfStock ? "opacity-75" : ""
                    }`}
                  >
                    <div className="relative w-[112px] h-[112px] bg-[#f5f5f5] flex-shrink-0 flex items-center justify-center">
                      <img
                        src={imgUrl}
                        alt={item.product?.name}
                        className="w-full h-full object-contain p-[4px]"
                      />
                      <span className="absolute -top-[6px] -right-[6px] w-[20px] h-[20px] rounded-full bg-[#111111] text-white text-[11px] font-semibold flex items-center justify-center">
                        {item.quantity}
                      </span>
                    </div>

                    <div className="text-[14px] leading-[20px] flex-1">
                      <div className="text-[#111111] font-normal">
                        {item.product?.name}
                      </div>
                      {item.size?.size && (
                        <div className="text-[#707072] mt-[2px]">
                          Kích cỡ:{" "}
                          {/^\d+(\.\d+)?$/.test(String(item.size.size).trim())
                            ? `EU ${item.size.size}`
                            : item.size.size}
                        </div>
                      )}
                      {item.size?.color && (
                        <div className="text-[#707072]">{item.size.color}</div>
                      )}

                      {/* BADGES */}
                      {isOutOfStock && (
                        <div className="mt-[2px]">
                          <span className="inline-block px-1.5 py-0.5 text-[11px] font-semibold bg-red-600 text-white rounded">
                            Hết hàng
                          </span>
                        </div>
                      )}
                      {isExceedStock && (
                        <div className="mt-[2px]">
                          <span className="inline-block px-1.5 py-0.5 text-[11px] font-semibold bg-amber-100 text-amber-700 rounded border border-amber-200">
                            Kho chỉ còn {avail} cái
                          </span>
                        </div>
                      )}

                      <div className="text-[#707072] mt-[2px]">
                        {formatPrice(unitPrice * item.quantity)}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

// =========================================================================
// MAIN PAGE WRAPPER
// =========================================================================
const CartCheckoutPage = () => {
  const { items, getTotal, clearCart } = useCartStore();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [messageApi, contextHolder] = message.useMessage();

  const { user, fetchUser } = useUserStore();
  const token = typeof window !== "undefined" ? getStorage("access_token") : null;
  const isMember = Boolean(token || user);

  // Khôi phục bản nháp form khi F5 / lỡ bấm Back (sessionStorage)
  const initialDraft = useMemo(() => loadCheckoutDraft(), []);

  // Payment method ("COD" | "CARD")
  const [paymentMethod, setPaymentMethod] = useState(
    () => (initialDraft?.paymentMethod === "CARD" ? "CARD" : "COD")
  );

  // Form state
  const [email, setEmail] = useState(() => {
    if (user?.email) return user.email;
    if (token) {
      try {
        const parts = token.split(".");
        if (parts.length === 3) {
          const b64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
          const payload = JSON.parse(decodeURIComponent(escape(atob(b64))));
          if (payload?.email) return payload.email;
        }
      } catch {}
    }
    return initialDraft?.email || "";
  });
  const [firstName, setFirstName] = useState(() => initialDraft?.firstName || "");
  const [lastName, setLastName] = useState(() => initialDraft?.lastName || "");
  const [phoneNumber, setPhoneNumber] = useState(
    () => user?.phone || initialDraft?.phoneNumber || ""
  );
  const [promoCode, setPromoCode] = useState("");
  const [promoError, setPromoError] = useState("");
  const [appliedDiscount, setAppliedDiscount] = useState(null);

  const [selectedAddress, setSelectedAddress] = useState(null);

  // Phiên giữ hàng 15 phút (PENDING_PAYMENT) & đồng hồ đếm ngược
  const [pendingOrder, setPendingOrder] = useState(() => {
    const saved = loadPendingCheckout();
    if (!saved || isPendingCheckoutExpired(saved)) return null;
    return saved;
  });
  const [remainingHoldMs, setRemainingHoldMs] = useState(() => {
    const saved = loadPendingCheckout();
    if (!saved || isPendingCheckoutExpired(saved)) return 0;
    return getPendingRemainingMs(saved);
  });
  const [isReleasingHold, setIsReleasingHold] = useState(false);
  const [isExpiredModalOpen, setIsExpiredModalOpen] = useState(false);
  const [expiredNoticeBanner, setExpiredNoticeBanner] = useState(() => {
    const saved = loadPendingCheckout();
    return Boolean(saved && isPendingCheckoutExpired(saved));
  });

  useEffect(() => {
    if (token) {
      fetchUser?.().then((userData) => {
        if (userData?.email) {
          setEmail((prev) => (prev ? prev : userData.email));
        }
        if (userData?.phone) {
          setPhoneNumber((prev) => (prev ? prev : userData.phone));
        }
      });

      api
        .get("/api/v1/auth/me", {
          headers: { Authorization: `Bearer ${token}` },
        })
        .then((res) => {
          const accEmail = res.data?.account?.email || res.data?.email;
          if (accEmail) {
            setEmail((prev) => (prev ? prev : accEmail));
          }
        })
        .catch(() => {});
    }
  }, [token, fetchUser]);

  useEffect(() => {
    if (user?.email && !email) {
      setEmail(user.email);
    }
    if (user?.phone && !phoneNumber) {
      setPhoneNumber(user.phone);
    }
  }, [user]);

  // Guest GHN & Address (khôi phục từ nháp nếu có)
  const [guestGhn, setGuestGhn] = useState(() =>
    initialDraft?.guestGhn?.district_id
      ? initialDraft.guestGhn
      : {
          province_id: 202,
          province_name: "Hồ Chí Minh",
          district_id: 1442,
          district_name: "Quận 1",
          ward_code: "20101",
          ward_name: "Phường Bến Nghé",
        }
  );
  const [guestAddress, setGuestAddress] = useState(() => ({
    address_line: initialDraft?.guestAddress?.address_line || "",
  }));

  // Tự động lưu bản nháp form checkout vào sessionStorage
  useEffect(() => {
    saveCheckoutDraft({
      email,
      firstName,
      lastName,
      phoneNumber,
      paymentMethod,
      guestGhn,
      guestAddress,
    });
  }, [email, firstName, lastName, phoneNumber, paymentMethod, guestGhn, guestAddress]);

  // Dọn phiên hết hạn khi mới vào trang & tự đối soát nếu khách vừa thanh toán Stripe nhưng bị rớt mạng
  useEffect(() => {
    const saved = loadPendingCheckout();
    if (!saved) return;

    if (isPendingCheckoutExpired(saved)) {
      clearPendingCheckout();
      setPendingOrder(null);
      setRemainingHoldMs(0);
      setExpiredNoticeBanner(true);
      return;
    }

    // Nếu đang có đơn PENDING_PAYMENT -> ưu tiên chọn CARD và âm thầm kiểm tra xem Stripe đã thu tiền chưa
    if (saved.payment_client_secret) {
      setPaymentMethod("CARD");
    }

    let cancelled = false;
    verifyOrderPayment(saved.order_id)
      .then(async (res) => {
        if (cancelled) return;
        const intent = res.data?.data || res.data;
        if (intent?.status === "SUCCEEDED") {
          sessionStorage.setItem(
            "lastSuccessOrder",
            JSON.stringify({
              order_id: saved.order_id,
              order_code: saved.order_code,
              checkout_ref: saved.checkout_ref || null,
              tracking_number: saved.tracking_number || null,
              carrier: saved.carrier || "GHN Express",
              expected_delivery_at: saved.expected_delivery_at || null,
              email: saved.contact_email,
              items: saved.items || items,
              subtotal: saved.subtotal,
              shippingFee: saved.shippingFee,
              total: saved.total,
              selectedAddress: saved.selectedAddress,
              recipientName: saved.recipientName,
              recipientPhone: saved.recipientPhone,
              payment_method: "CARD",
              cardLast4: "4242",
              orderDate: new Date().toLocaleDateString("vi-VN"),
              isGuest: !saved.isMember,
              pointsEarned: Math.round(Number(saved.total || 0) * 0.01),
            })
          );
          clearCheckoutSession();
          setPendingOrder(null);
          messageApi.success("Đơn hàng của bạn đã được thanh toán thành công!");
          await clearCart();
          navigate("/order-success", { replace: true });
        } else if (intent?.status === "CANCELED") {
          clearPendingCheckout();
          setPendingOrder(null);
          setRemainingHoldMs(0);
        }
      })
      .catch(() => {
        // Vẫn đang chờ thanh toán hoặc tạm mất mạng — giữ nguyên phiên chờ
      });

    return () => {
      cancelled = true;
    };
  }, []);

  // Đồng hồ đếm ngược 1 giây cho phiên giữ hàng 15 phút
  useEffect(() => {
    if (!pendingOrder) {
      setRemainingHoldMs(0);
      return;
    }
    const tick = () => {
      const rem = getPendingRemainingMs(pendingOrder);
      setRemainingHoldMs(rem);
      if (rem <= 0) {
        clearPendingCheckout();
        setPendingOrder(null);
        setIsExpiredModalOpen(true);
      }
    };
    tick();
    const intervalId = setInterval(tick, 1000);
    return () => clearInterval(intervalId);
  }, [pendingOrder]);

  // Chủ động hủy phiên giữ hàng đang hoạt động (nhả kho / coupon / điểm ngay lập tức)
  const releasePendingHold = async (silent = false) => {
    const target = pendingOrder || loadPendingCheckout();
    if (!target) return;
    setIsReleasingHold(true);
    try {
      if (target.isMember && token) {
        await cancelOrder(target.order_id, {
          reason: "Khách hàng hủy phiên giữ hàng trên trang thanh toán",
        });
      } else if (target.contact_email && target.checkout_ref) {
        await guestCancelOrder(target.order_id, {
          checkout_ref: target.checkout_ref,
          email_or_phone: target.contact_email,
          reason: "Khách hàng hủy phiên giữ hàng trên trang thanh toán",
        });
      }
    } catch (err) {
      console.warn("Could not cancel pending hold explicitly:", err);
    } finally {
      clearPendingCheckout();
      setPendingOrder(null);
      setRemainingHoldMs(0);
      setIsReleasingHold(false);
      if (!silent) {
        messageApi.info("Đã hủy phiên giữ hàng và trả lại sản phẩm vào kho.");
      }
    }
  };

  // Master data for GHN Dropdowns (Guest + Modal)
  const [provinces, setProvinces] = useState([]);
  const [guestDistricts, setGuestDistricts] = useState([]);
  const [guestWards, setGuestWards] = useState([]);

  // Modal Address State (Matching Image 1)
  const [isAddressModalOpen, setIsAddressModalOpen] = useState(false);
  const [editingAddress, setEditingAddress] = useState(null);
  const [modalFirstName, setModalFirstName] = useState("");
  const [modalLastName, setModalLastName] = useState("");
  const [modalStreet, setModalStreet] = useState("");
  const [modalPhone, setModalPhone] = useState("");
  const [modalEmail, setModalEmail] = useState(user?.email || "");
  const [modalIsDefault, setModalIsDefault] = useState(false);
  const [modalGhn, setModalGhn] = useState({
    province_id: 202,
    province_name: "Hồ Chí Minh",
    district_id: 1442,
    district_name: "Quận 1",
    ward_code: "20101",
    ward_name: "Phường Bến Nghé",
  });
  const [modalDistricts, setModalDistricts] = useState([]);
  const [modalWards, setModalWards] = useState([]);

  // Shipping Fee Quote State
  const [shippingQuote, setShippingQuote] = useState({
    fee_vnd: 0,
    carrier_fee_vnd: 0,
    service_fee_vnd: 0,
    insurance_fee_vnd: 0,
    free_shipping_applied: false,
    expected_delivery_at: null,
    has_calculated: false,
  });
  const [isCalculatingShipping, setIsCalculatingShipping] = useState(false);

  // Load Provinces on mount
  useEffect(() => {
    getProvinces()
      .then((list) => setProvinces(Array.isArray(list) ? list : []))
      .catch((err) => console.warn("Failed loading provinces:", err));
  }, []);

  // Load Guest Districts when guestGhn.province_id changes
  useEffect(() => {
    if (!guestGhn.province_id) {
      setGuestDistricts([]);
      setGuestWards([]);
      return;
    }
    getDistricts(guestGhn.province_id)
      .then((list) => setGuestDistricts(Array.isArray(list) ? list : []))
      .catch(() => setGuestDistricts([]));
  }, [guestGhn.province_id]);

  // Load Guest Wards when guestGhn.district_id changes
  useEffect(() => {
    if (!guestGhn.district_id) {
      setGuestWards([]);
      return;
    }
    getWards(guestGhn.district_id)
      .then((list) => setGuestWards(Array.isArray(list) ? list : []))
      .catch(() => setGuestWards([]));
  }, [guestGhn.district_id]);

  // Load Modal Districts when modalGhn.province_id changes
  useEffect(() => {
    if (!modalGhn.province_id) {
      setModalDistricts([]);
      setModalWards([]);
      return;
    }
    getDistricts(modalGhn.province_id)
      .then((list) => setModalDistricts(Array.isArray(list) ? list : []))
      .catch(() => setModalDistricts([]));
  }, [modalGhn.province_id]);

  // Load Modal Wards when modalGhn.district_id changes
  useEffect(() => {
    if (!modalGhn.district_id) {
      setModalWards([]);
      return;
    }
    getWards(modalGhn.district_id)
      .then((list) => setModalWards(Array.isArray(list) ? list : []))
      .catch(() => setModalWards([]));
  }, [modalGhn.district_id]);

  const [pointsUsed, setPointsUsed] = useState(0);

  // Loyalty Points (Member)
  const { data: loyaltyBalanceData, isLoading: loyaltyLoading } = useQuery({
    queryKey: ["loyalty-balance"],
    queryFn: getPointsUser,
    select: (res) => res.data?.data || res.data,
    enabled: Boolean(isMember),
  });

  const availablePoints = Math.max(
    0,
    Number(
      loyaltyBalanceData?.available_points ??
      loyaltyBalanceData?.posted_points ??
      0
    )
  );

  // Addresses (Member)
  const { data: addressRes, isLoading: addressLoading } = useQuery({
    queryKey: ["addresses"],
    queryFn: getAddresses,
    select: (res) => res.data?.data || res.data || [],
    enabled: isMember,
  });

  useEffect(() => {
    if (!isMember) return;
    if (addressRes && addressRes.length > 0) {
      if (!selectedAddress) {
        const def = addressRes.find((a) => a.is_default) || addressRes[0];
        setSelectedAddress(def);
        if (def?.phone && !phoneNumber) {
          setPhoneNumber(def.phone);
        }
      } else {
        const refreshed = addressRes.find((a) => a.id === selectedAddress.id);
        if (refreshed) {
          setSelectedAddress(refreshed);
        }
      }
    } else if (addressRes && addressRes.length === 0) {
      setSelectedAddress(null);
    }
  }, [isMember, addressRes]);

  const subtotal = getTotal();

  const formatPrice = (price) =>
    Number(price || 0).toLocaleString("en-US") + "₫";

  const orderItems = useMemo(() => {
    return items.map((item) => ({
      variant_id:
        item.size?.variant_id ||
        item.product?.product_variants?.find(
          (v) =>
            v.size === item.size?.size &&
            (!item.size?.color || v.color === item.size?.color)
        )?.id ||
        item.product?.product_variants?.[0]?.id ||
        item.product?.id,
      quantity: Math.max(1, parseInt(item.quantity, 10) || 1),
      price: Math.round(Number(item.product?.price ?? item.product?.base_price_vnd ?? 0) || 0),
    }));
  }, [items]);

  // Resolve GHN district_id and ward_code for Member's selectedAddress
  const resolveMemberDestination = useMemo(() => {
    if (!isMember || !selectedAddress) return null;
    const savedMap = getSavedAddrGhnMap();
    const mapped = savedMap[selectedAddress.id];
    if (mapped?.district_id && mapped?.ward_code) {
      return mapped;
    }

    // Fallback matching by city/district string
    const cityStr = (selectedAddress.city || "").toLowerCase();
    const distStr = (selectedAddress.district || "").toLowerCase();

    if (cityStr.includes("hà nội") || cityStr.includes("ha noi")) {
      if (distStr.includes("hoàn kiếm")) {
        return { district_id: 1485, ward_code: "1A0102" };
      }
      return { district_id: 1482, ward_code: "1A0101" };
    }
    if (cityStr.includes("đà nẵng") || cityStr.includes("da nang")) {
      return { district_id: 1526, ward_code: "40101" };
    }
    if (cityStr.includes("đồng nai")) {
      return { district_id: 1536, ward_code: "50101" };
    }
    if (cityStr.includes("bình dương")) {
      return { district_id: 1540, ward_code: "60101" };
    }
    if (cityStr.includes("cần thơ")) {
      return { district_id: 1572, ward_code: "70101" };
    }
    if (cityStr.includes("hải phòng")) {
      return { district_id: 1582, ward_code: "80101" };
    }
    if (cityStr.includes("khánh hòa") || cityStr.includes("nha trang")) {
      return { district_id: 1601, ward_code: "90101" };
    }
    // Default Ho Chi Minh districts
    if (distStr.includes("thủ đức")) {
      return { district_id: 3695, ward_code: "90737" };
    }
    if (distStr.includes("quận 3") || distStr === "3") {
      return { district_id: 1444, ward_code: "20308" };
    }
    return { district_id: 1442, ward_code: "20101" };
  }, [isMember, selectedAddress]);

  const isAddressComplete = useMemo(() => {
    if (isMember) {
      return Boolean(selectedAddress?.id);
    }
    return Boolean(
      guestAddress?.address_line?.trim()?.length >= 3 &&
      guestGhn?.province_id &&
      guestGhn?.district_id &&
      guestGhn?.ward_code
    );
  }, [isMember, selectedAddress, guestAddress?.address_line, guestGhn]);

  // CALL SHIPPING FEE API WHENEVER ADDRESS IS COMPLETE
  useEffect(() => {
    const destDistrictId = isMember
      ? resolveMemberDestination?.district_id
      : guestGhn?.district_id;
    const destWardCode = isMember
      ? resolveMemberDestination?.ward_code
      : guestGhn?.ward_code;

    const isComplete = isMember
      ? Boolean(selectedAddress?.id && destDistrictId && destWardCode)
      : Boolean(
          guestAddress?.address_line?.trim()?.length >= 3 &&
          destDistrictId &&
          destWardCode
        );

    if (!isComplete || orderItems.length === 0) {
      setShippingQuote((prev) => ({
        ...prev,
        has_calculated: false,
        fee_vnd: 0,
        carrier_fee_vnd: 0,
        service_fee_vnd: 0,
        insurance_fee_vnd: 0,
      }));
      setIsCalculatingShipping(false);
      return;
    }

    setIsCalculatingShipping(true);
    const timer = setTimeout(() => {
      const safeItems =
        orderItems.length > 0
          ? orderItems.map((i) => ({
              quantity: Math.max(1, parseInt(i.quantity, 10) || 1),
            }))
          : [{ quantity: 1 }];
      const safeSubtotal = Math.round(Number(subtotal) || 0);

      getShippingFeeQuote({
        destination: {
          district_id: Number(destDistrictId),
          ward_code: String(destWardCode),
        },
        items: safeItems,
        subtotal_vnd: safeSubtotal,
      })
        .then((res) => {
          if (res) {
            const rawCarrierFee = Number(
              res.carrier_fee_vnd ?? res.carrier_fee_minor ?? res.fee_vnd ?? 38500
            );
            const breakdown = res.breakdown || {};
            const sFee = Number(
              breakdown.service_fee_vnd ??
              (rawCarrierFee > 25000 ? rawCarrierFee - 25000 : rawCarrierFee)
            );
            const iFee = Number(
              breakdown.insurance_fee_vnd ?? Math.max(0, rawCarrierFee - sFee)
            );
            // Trust authoritative backend free-shipping decision (V2_SHIPPING_FREE_THRESHOLD_VND)
            const hasServerCharged = res.charged_vnd !== undefined && res.charged_vnd !== null;
            const chargedFee = hasServerCharged
              ? Number(res.charged_vnd)
              : safeSubtotal >= FREE_SHIPPING_THRESHOLD
              ? 0
              : rawCarrierFee;
            const isFree =
              res.waived_vnd !== undefined && res.waived_vnd !== null
                ? Number(res.waived_vnd) > 0
                : chargedFee === 0 && rawCarrierFee > 0;
            setShippingQuote({
              fee_vnd: chargedFee,
              carrier_fee_vnd: rawCarrierFee,
              service_fee_vnd: sFee,
              insurance_fee_vnd: iFee,
              free_shipping_applied: isFree,
              expected_delivery_at: res.expected_delivery_at || new Date(Date.now() + 2 * 24 * 60 * 60 * 1000).toISOString(),
              has_calculated: true,
            });
          }
        })
        .catch((err) => {
          console.warn("Shipping quote error, applying fallback calculation:", err);
          const rawCarrierFee = 38500;
          const isFree = safeSubtotal >= FREE_SHIPPING_THRESHOLD;
          setShippingQuote({
            fee_vnd: isFree ? 0 : rawCarrierFee,
            carrier_fee_vnd: rawCarrierFee,
            service_fee_vnd: 21000,
            insurance_fee_vnd: 17500,
            free_shipping_applied: isFree,
            expected_delivery_at: new Date(Date.now() + 2 * 24 * 60 * 60 * 1000).toISOString(),
            has_calculated: true,
          });
        })
        .finally(() => setIsCalculatingShipping(false));
    }, 600);

    return () => clearTimeout(timer);
  }, [
    isMember,
    resolveMemberDestination,
    selectedAddress,
    guestGhn,
    guestAddress?.address_line,
    orderItems,
    subtotal,
  ]);

  const finalDiscount = Number(
    appliedDiscount?.data?.discount_minor ||
      appliedDiscount?.data?.discount_amount ||
      appliedDiscount?.discount_minor ||
      appliedDiscount?.discount_amount ||
      0
  );

  const finalLoyaltyDiscount = pointsUsed;

  const eligibleForPoints = Math.max(0, subtotal - finalDiscount);
  const maxAllowedPoints = Math.min(availablePoints, eligibleForPoints);

  useEffect(() => {
    if (pointsUsed > maxAllowedPoints) {
      setPointsUsed(maxAllowedPoints);
    }
  }, [pointsUsed, maxAllowedPoints]);
  const finalShippingFee = shippingQuote.fee_vnd;
  const payableTotal = Math.max(
    0,
    subtotal - finalDiscount - finalLoyaltyDiscount + finalShippingFee
  );

  // Promo mutation
  const applyDiscountMutation = useMutation({
    mutationFn: (code) =>
      applyDiscount({
        code,
        subtotal_minor: subtotal,
        order_amount: subtotal,
        subtotal,
      }),
    onSuccess: (res) => {
      setAppliedDiscount(res.data?.data || res.data);
      setPromoError("");
      messageApi.success(`Áp dụng thành công mã ưu đãi: ${promoCode.trim().toUpperCase()}`);
    },
    onError: (err) => {
      const msg = getFriendlyErrorMessage(
        err,
        "Mã giảm giá không hợp lệ hoặc không đủ điều kiện áp dụng."
      );
      setPromoError(msg);
      setAppliedDiscount(null);
    },
  });

  const handleApplyPromo = () => {
    setPromoError("");
    if (!isMember) {
      setPromoError("Vui lòng đăng nhập tài khoản thành viên để sử dụng mã giảm giá.");
      return;
    }
    if (!promoCode.trim()) {
      setPromoError("Vui lòng nhập mã giảm giá.");
      return;
    }
    applyDiscountMutation.mutate(promoCode.trim().toUpperCase());
  };

  // OPEN ADD / UPDATE ADDRESS MODAL (Matching Image 1)
  const openAddressModal = (addr = null) => {
    setEditingAddress(addr);
    if (addr) {
      const parts = (addr.receiver_name || "").trim().split(" ");
      const fName = parts.length > 1 ? parts.slice(-1).join(" ") : parts[0] || "";
      const lName = parts.length > 1 ? parts.slice(0, -1).join(" ") : "";
      setModalFirstName(fName);
      setModalLastName(lName);
      setModalStreet(addr.address_line || "");
      setModalPhone(addr.phone || user?.phone || "");
      setModalEmail(user?.email || email || "");
      setModalIsDefault(Boolean(addr.is_default));

      const savedMap = getSavedAddrGhnMap();
      const savedGhn = savedMap[addr.id];
      if (savedGhn) {
        setModalGhn(savedGhn);
      } else {
        const matchedProv =
          provinces.find(
            (p) =>
              (p.name || p.ProvinceName || "").toLowerCase() ===
              (addr.city || "").toLowerCase()
          ) || provinces[0];
        const provId = Number(matchedProv?.id ?? matchedProv?.ProvinceID ?? 202);
        setModalGhn({
          province_id: provId,
          province_name:
            matchedProv?.name || matchedProv?.ProvinceName || addr.city || "Hồ Chí Minh",
          district_id: 1442,
          district_name: addr.district || "Quận 1",
          ward_code: "20101",
          ward_name: "Phường Bến Nghé",
        });
      }
    } else {
      setModalFirstName("");
      setModalLastName("");
      setModalStreet("");
      setModalPhone(user?.phone || phoneNumber || "");
      setModalEmail(user?.email || email || "");
      setModalIsDefault(!addressRes || addressRes.length === 0);
      setModalGhn({
        province_id: 202,
        province_name: "Hồ Chí Minh",
        district_id: 1442,
        district_name: "Quận 1",
        ward_code: "20101",
        ward_name: "Phường Bến Nghé",
      });
    }
    setIsAddressModalOpen(true);
  };

  const closeAddressModal = () => {
    setIsAddressModalOpen(false);
    setEditingAddress(null);
  };

  const addAddressMutation = useMutation({
    mutationFn: addAddress,
    onSuccess: (res) => {
      const raw = res.data?.data || res.data;
      const created = raw?.id
        ? {
            ...raw,
            address_line: raw.address_line || modalStreet.trim(),
            city: raw.city || modalGhn.province_name,
            district: raw.district || modalGhn.district_name,
            receiver_name:
              raw.receiver_name ||
              `${modalLastName} ${modalFirstName}`.trim(),
            phone: raw.phone || modalPhone.trim(),
          }
        : null;
      if (created?.id) {
        saveAddrGhnMap(created.id, modalGhn);
        setSelectedAddress(created);
        if (created.phone) setPhoneNumber(created.phone);
      }
      queryClient.invalidateQueries({ queryKey: ["addresses"] });
      messageApi.success("Đã thêm và chọn địa chỉ mới");
      closeAddressModal();
    },
    onError: (err) =>
      messageApi.error(
        getFriendlyErrorMessage(err, "Không thể thêm địa chỉ, vui lòng thử lại.")
      ),
  });

  const updateAddressMutation = useMutation({
    mutationFn: async ({ id, data }) => {
      const res = await updateAddress(id, data);
      if (data.is_default && !editingAddress?.is_default) {
        try {
          await setDefaultAddress(id);
        } catch (e) {
          console.warn("Could not set default address:", e);
        }
      }
      return res;
    },
    onSuccess: (res, variables) => {
      const raw = res.data?.data || res.data;
      const updated = raw?.id
        ? {
            ...raw,
            address_line: raw.address_line || modalStreet.trim(),
            city: raw.city || modalGhn.province_name,
            district: raw.district || modalGhn.district_name,
            receiver_name:
              raw.receiver_name ||
              `${modalLastName} ${modalFirstName}`.trim(),
            phone: raw.phone || modalPhone.trim(),
          }
        : null;
      saveAddrGhnMap(variables.id, modalGhn);
      if (updated) setSelectedAddress(updated);
      queryClient.invalidateQueries({ queryKey: ["addresses"] });
      messageApi.success("Đã cập nhật địa chỉ");
      closeAddressModal();
    },
    onError: (err) =>
      messageApi.error(
        getFriendlyErrorMessage(err, "Không thể cập nhật địa chỉ, vui lòng thử lại.")
      ),
  });

  const deleteAddressMutation = useMutation({
    mutationFn: deleteAddress,
    onSuccess: (_, deletedId) => {
      queryClient.invalidateQueries({ queryKey: ["addresses"] });
      messageApi.success("Đã xóa địa chỉ thành công");
      if (selectedAddress?.id === deletedId) {
        const remaining = (addressRes || []).filter((a) => a.id !== deletedId);
        if (remaining.length > 0) {
          const nextAddr = remaining.find((a) => a.is_default) || remaining[0];
          setSelectedAddress(nextAddr);
          if (nextAddr.phone) setPhoneNumber(nextAddr.phone);
        } else {
          setSelectedAddress(null);
        }
      }
    },
    onError: (err) => {
      messageApi.error(
        getFriendlyErrorMessage(err, "Không thể xóa địa chỉ, vui lòng thử lại.")
      );
    },
  });

  const handleModalSaveAddress = (e) => {
    e.preventDefault();
    const fullName = `${modalLastName} ${modalFirstName}`.trim();
    const fullStreet = modalStreet.trim();

    if (!fullName || !fullStreet || !modalPhone.trim()) {
      messageApi.error("Vui lòng điền Họ tên, Địa chỉ số nhà và Số điện thoại");
      return;
    }
    if (!modalGhn.province_id || !modalGhn.district_id || !modalGhn.ward_code) {
      messageApi.error("Vui lòng chọn Tỉnh/Thành, Quận/Huyện và Phường/Xã");
      return;
    }

    const payload = {
      receiver_name: fullName,
      phone: modalPhone.trim(),
      address_line: fullStreet,
      city: modalGhn.province_name || "Hồ Chí Minh",
      district: modalGhn.district_name || "Quận 1",
    };

    if (editingAddress) {
      updateAddressMutation.mutate({
        id: editingAddress.id,
        data: {
          ...payload,
          is_default: modalIsDefault,
          expected_version: Number(editingAddress.version || 1),
        },
      });
    } else {
      addAddressMutation.mutate({
        ...payload,
        is_default: modalIsDefault,
      });
    }
  };

  // Stripe Appearance
  const stripeElementsOptions = useMemo(() => {
    return {
      mode: "payment",
      amount: Math.max(10000, Math.round(payableTotal) || 50000),
      currency: "vnd",
      appearance: {
        theme: "stripe",
        variables: {
          colorPrimary: "#111111",
          colorBackground: "#ffffff",
          colorText: "#111111",
          colorDanger: "#d30005",
          fontFamily: '"Helvetica Now Text", Helvetica, Arial, sans-serif',
          borderRadius: "8px",
          spacingUnit: "4px",
        },
        rules: {
          ".Input": {
            border: "1px solid #8d8d90",
            boxShadow: "none",
            padding: "16px",
            fontSize: "16px",
          },
          ".Input:focus": {
            border: "1px solid #111111",
            boxShadow: "none",
          },
        },
      },
    };
  }, [payableTotal]);

  if (items.length === 0 && !pendingOrder) {
    return (
      <>
        {contextHolder}
        <div className="min-h-screen bg-white">
          <MinimalCheckoutHeader />
          <div className="min-h-[70vh] flex flex-col items-center justify-center p-4">
            <h2 className="text-[24px] font-medium text-[#111111] mb-2">
              Giỏ hàng của bạn đang trống
            </h2>
            <p className="text-[16px] text-[#707072] mb-6">
              Chưa có sản phẩm nào trong giỏ hàng để thanh toán.
            </p>
            <button
              type="button"
              onClick={() => navigate("/")}
              className="h-[48px] px-[28px] rounded-[30px] bg-[#111111] text-white text-[16px] font-medium cursor-pointer"
            >
              Tiếp tục mua sắm
            </button>
          </div>
        </div>
      </>
    );
  }

  return (
    <>
      {contextHolder}
      <div className="min-h-screen bg-white">
        {/* MINIMAL NIKE CHECKOUT HEADER (REPLACES FULL SITE HEADER) */}
        <MinimalCheckoutHeader />

        <Elements stripe={stripePromise} options={stripeElementsOptions}>
          <CheckoutMainContent
            items={items}
            isMember={isMember}
            user={user}
            email={email}
            setEmail={setEmail}
            firstName={firstName}
            setFirstName={setFirstName}
            lastName={lastName}
            setLastName={setLastName}
            phoneNumber={phoneNumber}
            setPhoneNumber={setPhoneNumber}
            selectedAddress={selectedAddress}
            setSelectedAddress={setSelectedAddress}
            guestGhn={guestGhn}
            setGuestGhn={setGuestGhn}
            guestAddress={guestAddress}
            setGuestAddress={setGuestAddress}
            provinces={provinces}
            guestDistricts={guestDistricts}
            guestWards={guestWards}
            addressRes={addressRes}
            addressLoading={addressLoading}
            openAddressModal={openAddressModal}
            deleteAddressMutation={deleteAddressMutation}
            shippingQuote={shippingQuote}
            isCalculatingShipping={isCalculatingShipping}
            paymentMethod={paymentMethod}
            setPaymentMethod={setPaymentMethod}
            promoCode={promoCode}
            setPromoCode={setPromoCode}
            promoError={promoError}
            setPromoError={setPromoError}
            handleApplyPromo={handleApplyPromo}
            applyDiscountMutation={applyDiscountMutation}
            appliedDiscount={appliedDiscount}
            setAppliedDiscount={setAppliedDiscount}
            pointsUsed={pointsUsed}
            setPointsUsed={setPointsUsed}
            availablePoints={availablePoints}
            maxAllowedPoints={maxAllowedPoints}
            loyaltyLoading={loyaltyLoading}
            subtotal={subtotal}
            finalDiscount={finalDiscount}
            finalLoyaltyDiscount={finalLoyaltyDiscount}
            finalShippingFee={finalShippingFee}
            payableTotal={payableTotal}
            formatPrice={formatPrice}
            orderItems={orderItems}
            messageApi={messageApi}
            clearCart={clearCart}
            navigate={navigate}
            isAddressComplete={isAddressComplete}
            pendingOrder={pendingOrder}
            setPendingOrder={setPendingOrder}
            remainingHoldMs={remainingHoldMs}
            isReleasingHold={isReleasingHold}
            releasePendingHold={releasePendingHold}
            expiredNoticeBanner={expiredNoticeBanner}
            setExpiredNoticeBanner={setExpiredNoticeBanner}
          />
        </Elements>

        {/* MODAL THÔNG BÁO PHIÊN GIỮ HÀNG 15 PHÚT ĐÃ HẾT HẠN */}
        <Modal
          open={isExpiredModalOpen}
          closable={false}
          maskClosable={false}
          centered
          footer={null}
          width={440}
        >
          <div className="py-3 text-center">
            <div className="w-12 h-12 rounded-full bg-[#FEF3C7] text-[#D97706] flex items-center justify-center mx-auto mb-4">
              <Clock size={24} />
            </div>
            <h3 className="text-[20px] font-semibold text-[#111111] mb-2">
              Phiên giữ hàng đã hết hạn
            </h3>
            <p className="text-[14px] text-[#707072] leading-relaxed mb-6">
              Thời gian giữ chỗ 15 phút đã kết thúc và sản phẩm đã được trả lại kho.
              Vui lòng kiểm tra lại giỏ hàng hoặc bấm đặt lại để tạo phiên thanh toán mới.
            </p>
            <div className="flex flex-col sm:flex-row gap-3">
              <button
                type="button"
                onClick={() => {
                  setIsExpiredModalOpen(false);
                  navigate(path.cartItems, { replace: true });
                }}
                className="flex-1 h-[46px] rounded-full bg-[#111111] hover:bg-[#333333] text-white text-[14px] font-medium transition cursor-pointer"
              >
                Quay lại giỏ hàng
              </button>
              {items.length > 0 && (
                <button
                  type="button"
                  onClick={() => setIsExpiredModalOpen(false)}
                  className="flex-1 h-[46px] rounded-full border border-[#111111] bg-white hover:bg-[#f5f5f5] text-[#111111] text-[14px] font-medium transition cursor-pointer"
                >
                  Đặt lại tại đây
                </button>
              )}
            </div>
          </div>
        </Modal>

        {/* =============================================================== */}
        {/* ADD / UPDATE ADDRESS MODAL (CHUẨN 100% NHƯ HÌNH 1)              */}
        {/* =============================================================== */}
        {isAddressModalOpen && (
          <div
            className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-[16px] overflow-y-auto"
            onClick={closeAddressModal}
          >
            <div
              className="bg-white rounded-[24px] w-full max-w-[536px] p-[32px] sm:p-[40px] relative my-auto max-h-[92vh] overflow-y-auto shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Nút X tròn đen góc phải trên */}
              <button
                type="button"
                onClick={closeAddressModal}
                aria-label="Close"
                className="w-[36px] h-[36px] rounded-full bg-[#111111] hover:bg-[#333333] text-white flex items-center justify-center absolute top-[28px] right-[28px] transition cursor-pointer"
              >
                <X size={20} strokeWidth={2.2} />
              </button>

              {/* Tiêu đề & phụ đề */}
              <h2 className="text-[24px] font-medium text-[#111111] text-center">
                {editingAddress ? "Cập nhật địa chỉ" : "Thêm địa chỉ mới"}
              </h2>
              <p className="text-[15px] text-[#707072] text-center mt-[4px] mb-[24px]">
                Lưu địa chỉ vào sổ địa chỉ nhận hàng của bạn
              </p>

              {/* Form trong Modal */}
              <form onSubmit={handleModalSaveAddress} className="space-y-[16px]">
                <input
                  type="text"
                  placeholder="Tên *"
                  value={modalFirstName}
                  onChange={(e) => setModalFirstName(e.target.value)}
                  className="w-full h-[56px] px-[16px] rounded-[8px] border border-[#8d8d90] focus:border-[#111111] text-[16px] text-[#111111] placeholder-[#707072] outline-none"
                />

                <input
                  type="text"
                  placeholder="Họ và tên đệm *"
                  value={modalLastName}
                  onChange={(e) => setModalLastName(e.target.value)}
                  className="w-full h-[56px] px-[16px] rounded-[8px] border border-[#8d8d90] focus:border-[#111111] text-[16px] text-[#111111] placeholder-[#707072] outline-none"
                />

                <div>
                  <input
                    type="text"
                    placeholder="Số nhà, tên đường *"
                    value={modalStreet}
                    onChange={(e) => setModalStreet(e.target.value)}
                    className="w-full h-[56px] px-[16px] rounded-[8px] border border-[#111111] text-[16px] text-[#111111] placeholder-[#707072] outline-none"
                  />
                  <p className="text-[12px] text-[#707072] mt-[4px] ml-[16px]">
                    Vui lòng nhập địa chỉ cụ thể (không giao tới hộp thư bưu điện)
                  </p>
                </div>

                {/* 2 CỘT: POSTAL CODE (WARD) & CITY (DISTRICT) */}
                <div className="grid grid-cols-2 gap-[12px]">
                  <div className="relative">
                    <select
                      value={modalGhn.ward_code || ""}
                      disabled={!modalGhn.district_id}
                      onChange={(e) => {
                        const wCode = String(e.target.value);
                        const wObj = modalWards.find(
                          (w) => String(w.code || w.WardCode) === wCode
                        );
                        setModalGhn({
                          ...modalGhn,
                          ward_code: wCode,
                          ward_name: wObj?.name || wObj?.WardName || "",
                        });
                      }}
                      className="w-full h-[56px] px-[16px] pr-[36px] rounded-[8px] border border-[#8d8d90] focus:border-[#111111] text-[16px] text-[#111111] bg-white appearance-none outline-none cursor-pointer disabled:bg-[#f5f5f5]"
                    >
                      <option value="" disabled>
                        Phường / Xã *
                      </option>
                      {modalWards.map((w) => {
                        const code = String(w.code ?? w.WardCode);
                        const name = w.name ?? w.WardName;
                        return (
                          <option key={code} value={code}>
                            {name}
                          </option>
                        );
                      })}
                    </select>
                    <ChevronDown
                      size={18}
                      className="absolute right-[12px] top-1/2 -translate-y-1/2 text-[#111111] pointer-events-none"
                    />
                  </div>

                  <div className="relative">
                    <select
                      value={modalGhn.district_id || ""}
                      disabled={!modalGhn.province_id}
                      onChange={(e) => {
                        const distId = Number(e.target.value);
                        const distObj = modalDistricts.find(
                          (d) => Number(d.id || d.DistrictID) === distId
                        );
                        setModalGhn({
                          ...modalGhn,
                          district_id: distId,
                          district_name:
                            distObj?.name || distObj?.DistrictName || "",
                          ward_code: "",
                          ward_name: "",
                        });
                      }}
                      className="w-full h-[56px] px-[16px] pr-[36px] rounded-[8px] border border-[#8d8d90] focus:border-[#111111] text-[16px] text-[#111111] bg-white appearance-none outline-none cursor-pointer disabled:bg-[#f5f5f5]"
                    >
                      <option value="" disabled>
                        Quận / Huyện *
                      </option>
                      {modalDistricts.map((d) => {
                        const id = d.id ?? d.DistrictID;
                        const name = d.name ?? d.DistrictName;
                        return (
                          <option key={id} value={id}>
                            {name}
                          </option>
                        );
                      })}
                    </select>
                    <ChevronDown
                      size={18}
                      className="absolute right-[12px] top-1/2 -translate-y-1/2 text-[#111111] pointer-events-none"
                    />
                  </div>
                </div>

                {/* PROVINCE / MUNICIPALITY */}
                <div className="relative">
                  <select
                    value={modalGhn.province_id || ""}
                    onChange={(e) => {
                      const provId = Number(e.target.value);
                      const provObj = provinces.find(
                        (p) => Number(p.id || p.ProvinceID) === provId
                      );
                      setModalGhn({
                        province_id: provId,
                        province_name:
                          provObj?.name || provObj?.ProvinceName || "",
                        district_id: null,
                        district_name: "",
                        ward_code: "",
                        ward_name: "",
                      });
                    }}
                    className="w-full h-[56px] px-[16px] pr-[40px] rounded-[8px] border border-[#8d8d90] focus:border-[#111111] text-[16px] text-[#111111] bg-white appearance-none outline-none cursor-pointer"
                  >
                    <option value="" disabled>
                      Tỉnh / Thành phố *
                    </option>
                    {provinces.map((p) => {
                      const id = p.id ?? p.ProvinceID;
                      const name = p.name ?? p.ProvinceName;
                      return (
                        <option key={id} value={id}>
                          {name}
                        </option>
                      );
                    })}
                  </select>
                  <ChevronDown
                    size={20}
                    className="absolute right-[16px] top-1/2 -translate-y-1/2 text-[#111111] pointer-events-none"
                  />
                </div>

                {/* VIETNAM */}
                <div className="w-full h-[56px] px-[16px] rounded-[8px] border border-[#8d8d90] bg-white flex items-center justify-between">
                  <span className="text-[16px] text-[#111111]">Việt Nam</span>
                  <span className="w-[8px] h-[8px] rounded-full bg-[#007d48]" />
                </div>

                {/* EMAIL */}
                <div>
                  <div className="relative">
                    <label className="absolute -top-[8px] left-[12px] bg-white px-[4px] text-[12px] text-[#707072] leading-none z-10">
                      Email *
                    </label>
                    <div className="w-full h-[56px] px-[16px] rounded-[8px] border border-[#8d8d90] bg-white flex items-center justify-between">
                      <input
                        type="email"
                        value={modalEmail}
                        onChange={(e) => setModalEmail(e.target.value)}
                        className="w-full bg-transparent text-[16px] text-[#111111] outline-none"
                      />
                      {modalEmail && modalEmail.includes("@") && (
                        <span className="w-[8px] h-[8px] rounded-full bg-[#007d48] flex-shrink-0 ml-[8px]" />
                      )}
                    </div>
                  </div>
                  <p className="text-[12px] text-[#707072] mt-[4px] ml-[16px]">
                    Email xác nhận đơn hàng sẽ được gửi ngay sau khi đặt hàng.
                  </p>
                </div>

                {/* PHONE NUMBER */}
                <div className="relative">
                  <label className="absolute -top-[8px] left-[12px] bg-white px-[4px] text-[12px] text-[#707072] leading-none z-10">
                    Số điện thoại *
                  </label>
                  <div className="w-full h-[56px] px-[16px] rounded-[8px] border border-[#8d8d90] bg-white flex items-center justify-between">
                    <input
                      type="tel"
                      placeholder="0945 653 677"
                      value={modalPhone}
                      onChange={(e) => setModalPhone(e.target.value)}
                      className="w-full bg-transparent text-[16px] text-[#111111] outline-none"
                    />
                    {modalPhone && modalPhone.length >= 9 && (
                      <span className="w-[8px] h-[8px] rounded-full bg-[#007d48] flex-shrink-0 ml-[8px]" />
                    )}
                  </div>
                </div>

                {/* DEFAULT ADDRESS CHECKBOX */}
                <label className="flex items-center gap-[10px] cursor-pointer select-none pt-[4px]">
                  <input
                    type="checkbox"
                    checked={modalIsDefault}
                    onChange={(e) => setModalIsDefault(e.target.checked)}
                    className="w-[18px] h-[18px] rounded accent-[#111111] cursor-pointer"
                  />
                  <span className="text-[14px] text-[#111111] font-normal">
                    Đặt làm địa chỉ mặc định
                  </span>
                </label>

                <div className="pt-[12px]">
                  <button
                    type="submit"
                    disabled={
                      addAddressMutation.isPending ||
                      updateAddressMutation.isPending
                    }
                    className="w-full h-[56px] rounded-[30px] bg-[#111111] hover:bg-[#333333] text-white text-[16px] font-medium transition cursor-pointer"
                  >
                    {addAddressMutation.isPending ||
                    updateAddressMutation.isPending
                      ? "Đang lưu..."
                      : "Lưu địa chỉ"}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}
      </div>
    </>
  );
};

export default CartCheckoutPage;
