// src/pages/OrderSuccessPage.jsx
import React, { useEffect, useState, useMemo } from "react";
import { getFriendlyErrorMessage } from "../utils/friendlyError";
import { useNavigate, Link } from "react-router-dom";
import {
  Check,
  Package,
  Truck,
  MapPin,
  CreditCard,
  Mail,
  Copy,
  ChevronRight,
  ShieldCheck,
  Award,
  ArrowRight,
  ExternalLink,
  Eye,
  EyeOff,
  ShoppingBag,
  PackageCheck,
  Home,
  Sparkles,
} from "lucide-react";
import { message, Modal } from "antd";
import { path } from "../common/path/path";
import { useCartStore } from "../store/cartStore";
import useUserStore from "../store/userStore";
import { signup } from "../api/authApi";

const FALLBACK_IMAGE =
  "https://static.nike.com/a/images/t_web_pw_592_v2/f_auto/2a3501e4-8829-47f1-a949-ef6ff5cb2fb9/AIR+ZOOM+ALPHAFLY+NEXT%25+3+PRM.png";

export default function OrderSuccessPage() {
  const navigate = useNavigate();
  const { clearCart } = useCartStore();
  const { user } = useUserStore();
  const [messageApi, contextHolder] = message.useMessage();

  const [orderDetails, setOrderDetails] = useState(null);
  const [isActivating, setIsActivating] = useState(false);
  const [accountActivated, setAccountActivated] = useState(false);
  const [activationPassword, setActivationPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [isTrackingModalOpen, setIsTrackingModalOpen] = useState(false);
  const [copiedTracking, setCopiedTracking] = useState(false);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: "smooth" });
  }, []);

  useEffect(() => {
    const saved = sessionStorage.getItem("lastSuccessOrder");
    if (!saved) {
      // If directly accessed without order context, redirect to home
      navigate("/", { replace: true });
      return;
    }

    try {
      const data = JSON.parse(saved);

      const itemsList = Array.isArray(data.items)
        ? data.items.map((item) => ({
            id: item.product?.id || item.id || Math.random(),
            name: item.product?.name || item.name || "Sản phẩm Nike",
            category:
              item.product?.subtitle ||
              item.product?.category?.name ||
              "Giày & Thời trang thể thao",
            color: item.size?.color || item.color || "Tiêu chuẩn",
            size: item.size?.size || item.size || "M",
            price: Number(item.product?.price || item.price || 0),
            quantity: Number(item.quantity || 1),
            image:
              item.product?.product_images?.[0]?.image_url ||
              item.product?.images?.[0]?.image_url ||
              item.image ||
              FALLBACK_IMAGE,
          }))
        : [];

      // Format recipient address
      const addr = data.selectedAddress;
      const addrParts = [];
      if (addr) {
        if (typeof addr === "string") {
          addrParts.push(addr);
        } else {
          if (addr.address_line) addrParts.push(addr.address_line);
          if (addr.ward_name || addr.ward)
            addrParts.push(addr.ward_name || addr.ward);
          if (addr.district_name || addr.district)
            addrParts.push(addr.district_name || addr.district);
          if (addr.province_name || addr.city)
            addrParts.push(addr.province_name || addr.city);
        }
      }
      const fullAddress =
        addrParts.filter(Boolean).join(", ") ||
        "Địa chỉ giao hàng đã được xác nhận";

      const recipientName =
        data.recipientName ||
        data.selectedAddress?.receiver_name ||
        data.selectedAddress?.name ||
        "Quý khách";

      const recipientPhone =
        data.recipientPhone ||
        data.selectedAddress?.phone ||
        data.phoneNumber ||
        "";

      const orderCode =
        data.order_code ||
        (data.order_id ? `AD-${data.order_id}` : `AD-${Date.now().toString().slice(-6)}`);

      const trackingNumber =
        data.tracking_number ||
        `GHN${data.order_id ? String(data.order_id).padStart(6, "0") : Date.now().toString().slice(-6)}VN`;

      const carrier = data.carrier || "GHN Express";

      const totalVal = Number(data.total || 0);
      const subtotalVal = Number(data.subtotal || totalVal);
      const shippingFeeVal = Number(data.shippingFee || 0);
      const pointsEarnedVal =
        Number(data.pointsEarned) || Math.round(totalVal * 0.01);

      const newOrderSummary = {
        orderId: data.order_id,
        orderCode,
        checkoutRef: data.checkout_ref || "",
        trackingNumber,
        carrier,
        expectedDeliveryAt: data.expected_delivery_at,
        orderDate: data.orderDate || new Date().toLocaleDateString("vi-VN"),
        email: data.email || user?.email || "khachhang@nike.vn",
        items: itemsList,
        subtotal: subtotalVal,
        shippingFee: shippingFeeVal,
        total: totalVal,
        recipientName,
        recipientPhone,
        fullAddress,
        paymentMethod: data.payment_method || "COD",
        cardLast4: data.cardLast4 || "4242",
        isGuest: Boolean(data.isGuest),
        pointsEarned: pointsEarnedVal,
      };

      setOrderDetails(newOrderSummary);

      // Persist to localStorage("nike_recent_orders") for 1-click lookup on this device
      try {
        const rawRecent = localStorage.getItem("nike_recent_orders");
        const existingRecent = rawRecent ? JSON.parse(rawRecent) : [];
        const itemImagesMap = {};
        itemsList.forEach((it) => {
          if (it.id && it.image) itemImagesMap[it.id] = it.image;
          if (it.name && it.image) itemImagesMap[it.name] = it.image;
        });
        const recentEntry = {
          orderId: data.order_id,
          orderCode,
          checkoutRef: data.checkout_ref || "",
          trackingNumber,
          email: newOrderSummary.email,
          phone: recipientPhone,
          total: totalVal,
          orderDate: newOrderSummary.orderDate,
          firstItemName: itemsList[0]?.name || "Sản phẩm Nike",
          firstItemImage: itemsList[0]?.image || FALLBACK_IMAGE,
          itemCount: itemsList.reduce((acc, it) => acc + (it.quantity || 1), 0),
          isGuest: Boolean(data.isGuest),
          itemImagesMap,
          savedAt: new Date().toISOString(),
        };
        const filtered = Array.isArray(existingRecent)
          ? existingRecent.filter(
              (r) =>
                String(r.orderId) !== String(recentEntry.orderId) &&
                String(r.orderCode) !== String(recentEntry.orderCode)
            )
          : [];
        localStorage.setItem(
          "nike_recent_orders",
          JSON.stringify([recentEntry, ...filtered].slice(0, 5))
        );
      } catch (storageErr) {
        console.warn("Could not save recent order to localStorage:", storageErr);
      }

      // Clear cart items upon successful order confirmation
      clearCart();
    } catch (err) {
      console.error("Error parsing order success details:", err);
      navigate("/", { replace: true });
    }
  }, [navigate, clearCart, user]);

  const formatVnd = (price) =>
    new Intl.NumberFormat("vi-VN").format(Math.round(price || 0)) + "₫";

  const formattedDeliveryDate = useMemo(() => {
    if (!orderDetails?.expectedDeliveryAt) {
      const fallback = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000);
      return fallback.toLocaleDateString("vi-VN", {
        weekday: "long",
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
      });
    }
    const d = new Date(orderDetails.expectedDeliveryAt);
    if (isNaN(d.getTime())) return String(orderDetails.expectedDeliveryAt);
    return d.toLocaleDateString("vi-VN", {
      weekday: "long",
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
    });
  }, [orderDetails?.expectedDeliveryAt]);

  const handleCopyTracking = () => {
    if (!orderDetails?.trackingNumber) return;
    navigator.clipboard.writeText(orderDetails.trackingNumber);
    setCopiedTracking(true);
    messageApi.success("Đã sao chép mã vận đơn vào bộ nhớ tạm");
    setTimeout(() => setCopiedTracking(false), 2500);
  };

  const handleActivateAccount = async (e) => {
    e?.preventDefault();
    if (!activationPassword || activationPassword.length < 12) {
      messageApi.error("Mật khẩu tối thiểu 12 ký tự");
      return;
    }
    setIsActivating(true);
    try {
      await signup({
        email: orderDetails.email,
        password: activationPassword,
        name: orderDetails.recipientName,
        phone: orderDetails.recipientPhone,
        address: orderDetails.fullAddress,
      });
      setAccountActivated(true);
      messageApi.success(
        "🎉 Chúc mừng bạn đã kích hoạt tài khoản Nike Member thành công!"
      );
    } catch (err) {
      console.error("Activation failed:", err);
      const msg = getFriendlyErrorMessage(
        err,
        "Kích hoạt tài khoản không thành công. Email này có thể đã được đăng ký trước đó."
      );
      messageApi.error(msg);
    } finally {
      setIsActivating(false);
    }
  };

  const handleContinueShopping = () => {
    sessionStorage.removeItem("lastSuccessOrder");
    navigate(path.homePage);
  };

  const handleCopySecurityCode = () => {
    if (!orderDetails?.checkoutRef) return;
    navigator.clipboard.writeText(orderDetails.checkoutRef);
    messageApi.success("Đã sao chép Mã bảo mật đơn hàng vào bộ nhớ tạm");
  };

  const handleGoToOrderTracking = () => {
    if (!orderDetails) return;
    const targetId = orderDetails.orderId || orderDetails.orderCode;
    navigate(`${path.ordertracking}/${targetId}`, {
      state: {
        email: orderDetails.email,
        phone: orderDetails.recipientPhone,
        orderCode: orderDetails.orderCode,
        checkoutRef: orderDetails.checkoutRef || "",
      },
    });
  };

  if (!orderDetails) {
    return (
      <div className="min-h-screen bg-[#F5F5F5] flex items-center justify-center">
        <div className="text-center">
          <div className="w-10 h-10 border-4 border-[#111111] border-t-transparent rounded-full animate-spin mx-auto mb-4" />
          <p className="text-[14px] text-[#707072] font-medium tracking-wide">
            Đang xác nhận đơn hàng...
          </p>
        </div>
      </div>
    );
  }

  return (
    <>
      {contextHolder}

      <div className="min-h-screen bg-[#F5F5F5] text-[#111111] pb-20">
        {/* =========================================================================
            MINIMALIST NIKE HEADER WITH OFFICIAL SWOOSH
           ========================================================================= */}
        <header className="bg-white border-b border-[#E5E5E5] sticky top-0 z-30">
          <div className="max-w-[1200px] mx-auto px-4 sm:px-8 h-[64px] flex items-center justify-between">
            <Link
              to="/"
              onClick={() => sessionStorage.removeItem("lastSuccessOrder")}
              className="inline-flex items-center"
              aria-label="Nike Home"
            >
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
                  clipRule="evenodd"
                  d="M21 8.719L7.836 14.303C6.74 14.768 5.818 15 5.075 15c-.836 0-1.445-.295-1.819-.884-.485-.76-.273-1.982.559-3.272.494-.754 1.122-1.446 1.734-2.108-.144.234-1.415 2.349-.025 3.345.275.2.666.298 1.147.298.386 0 .829-.063 1.316-.19L21 8.719z"
                />
              </svg>
            </Link>

            <div className="flex items-center gap-6 text-[13px] font-medium text-[#707072]">
              <span className="hidden sm:inline">
                Hỗ trợ đơn hàng:{" "}
                <span className="text-[#111111] font-semibold">1900 633 088</span>
              </span>
              <button
                onClick={handleContinueShopping}
                className="text-[#111111] hover:text-[#707072] transition font-semibold"
              >
                Tiếp tục mua sắm &rarr;
              </button>
            </div>
          </div>
        </header>

        {/* =========================================================================
            MAIN CONTENT AREA: ASYMMETRIC 2-COLUMN NIKE LAYOUT
           ========================================================================= */}
        <main className="max-w-[1200px] mx-auto px-4 sm:px-8 pt-8">
          {/* Top Success Hero Banner */}
          <div className="bg-white border border-[#E5E5E5] p-6 sm:p-10 mb-8 shadow-sm">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-6 pb-6 border-b border-[#E5E5E5]">
              <div className="flex items-start gap-4">
                <div className="w-12 h-12 rounded-full bg-[#007D48] text-white flex items-center justify-center flex-shrink-0 mt-1 shadow-sm">
                  <Check size={26} strokeWidth={2.5} />
                </div>
                <div>
                  <div className="inline-block px-2.5 py-0.5 bg-emerald-50 text-[#007D48] border border-emerald-200 text-[11px] font-bold tracking-widest uppercase mb-2">
                    Đặt hàng thành công
                  </div>
                  <h1 className="text-[24px] sm:text-[30px] font-black uppercase tracking-tight text-[#111111] leading-tight">
                    Cảm ơn bạn đã đặt hàng!
                  </h1>
                  <p className="text-[14px] text-[#707072] mt-1">
                    Email xác nhận chi tiết đơn hàng đã được gửi tới{" "}
                    <span className="text-[#111111] font-semibold">
                      {orderDetails.email}
                    </span>
                  </p>
                </div>
              </div>

              <div className="bg-[#FAFAFA] border border-[#E5E5E5] p-4 text-left sm:text-right min-w-[220px]">
                <p className="text-[11px] uppercase tracking-wider text-[#707072] font-semibold mb-1">
                  Mã đơn hàng
                </p>
                <p className="text-[18px] font-black text-[#111111] tracking-tight">
                  {orderDetails.orderCode}
                </p>
                <p className="text-[12px] text-[#707072] mt-0.5">
                  Ngày đặt: {orderDetails.orderDate}
                </p>
              </div>
            </div>

            {/* Guest Security Code Box (required for cross-device cancel/return) */}
            {orderDetails.isGuest && orderDetails.checkoutRef && (
              <div className="mt-5 rounded-[10px] border border-[#111111]/20 bg-[#FAFAFA] px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-start gap-3">
                  <div className="w-9 h-9 rounded-full bg-[#111111] text-white flex items-center justify-center flex-shrink-0 mt-0.5">
                    <ShieldCheck size={17} />
                  </div>
                  <div>
                    <p className="text-[11px] font-bold uppercase tracking-wider text-[#111111]">
                      Mã bảo mật đơn hàng (Dành cho Khách vãng lai)
                    </p>
                    <p className="text-[16px] font-mono font-black tracking-wider text-[#111111] mt-0.5">
                      {orderDetails.checkoutRef}
                    </p>
                    <p className="text-[12px] text-[#707072] mt-0.5 leading-relaxed">
                      Vui lòng lưu lại mã này để tra cứu đầy đủ, hủy đơn hoặc yêu cầu đổi trả từ thiết bị khác. Không chia sẻ cho người lạ.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleCopySecurityCode}
                  className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-full border border-[#111111] bg-white hover:bg-[#111111] text-[#111111] hover:text-white text-[12px] font-bold transition cursor-pointer flex-shrink-0"
                >
                  <Copy size={13} />
                  <span>Sao chép mã</span>
                </button>
              </div>
            )}

            {/* Visual 4-Step Delivery Progress Tracker */}
            <div className="pt-8">
              <div className="flex items-center justify-between mb-4">
                <div className="flex items-center gap-2">
                  <Truck size={18} className="text-[#111111]" />
                  <span className="text-[14px] font-bold uppercase tracking-wide text-[#111111]">
                    Dự kiến giao hàng:
                  </span>
                  <span className="text-[14px] font-semibold text-[#111111]">
                    {formattedDeliveryDate}
                  </span>
                </div>
                <span className="text-[12px] font-medium text-[#707072]">
                  Đơn vị vận chuyển:{" "}
                  <span className="text-[#111111] font-bold">
                    {orderDetails.carrier}
                  </span>
                </span>
              </div>

              {/* Steps Graphic with Dev Icons & Cohesive Nike Palette */}
              <div className="grid grid-cols-4 gap-2 relative mt-6">
                {/* Progress bar background line */}
                <div className="absolute top-[18px] sm:top-[22px] left-[10%] right-[10%] h-[3px] bg-[#E5E5E5] rounded-full -z-0" />
                <div className="absolute top-[18px] sm:top-[22px] left-[10%] w-[28%] h-[3px] bg-[#007D48] rounded-full -z-0" />

                {/* Step 1: Placed */}
                <div className="flex flex-col items-center text-center relative z-10">
                  <div className="w-10 h-10 sm:w-11 sm:h-11 rounded-full bg-[#007D48] text-white flex items-center justify-center font-bold text-[12px] shadow-sm relative">
                    <ShoppingBag size={18} strokeWidth={2.2} />
                    <span className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-[#007D48] text-white border-2 border-white flex items-center justify-center shadow-xs">
                      <Check size={9} strokeWidth={3.5} />
                    </span>
                  </div>
                  <span className="text-[12px] sm:text-[13px] font-bold text-[#111111] mt-2">
                    Đã đặt hàng
                  </span>
                  <span className="text-[10px] text-[#707072] hidden sm:block mt-0.5">
                    Hệ thống xác nhận
                  </span>
                </div>

                {/* Step 2: Processing (Active Step) */}
                <div className="flex flex-col items-center text-center relative z-10">
                  <div className="relative">
                    <span className="absolute -inset-1 rounded-full bg-amber-400/40 animate-ping opacity-60 pointer-events-none" />
                    <div className="w-10 h-10 sm:w-11 sm:h-11 rounded-full bg-[#D97706] text-white flex items-center justify-center font-bold text-[12px] shadow-md relative z-10">
                      <PackageCheck size={18} strokeWidth={2.2} className="animate-pulse" />
                    </div>
                  </div>
                  <span className="text-[12px] sm:text-[13px] font-bold text-[#111111] mt-2">
                    Đang chuẩn bị
                  </span>
                  <span className="inline-flex items-center gap-1 px-1.5 py-0.2 rounded-full text-[9px] font-bold uppercase tracking-wider bg-amber-100 text-amber-900 border border-amber-300 mt-1">
                    <span className="w-1.5 h-1.5 rounded-full bg-current animate-pulse" />
                    Đang xử lý
                  </span>
                </div>

                {/* Step 3: In Transit */}
                <div className="flex flex-col items-center text-center relative z-10">
                  <div className="w-10 h-10 sm:w-11 sm:h-11 rounded-full bg-[#FAFAFA] border border-[#E5E5E5] text-[#9E9E9E] flex items-center justify-center font-bold text-[12px]">
                    <Truck size={17} strokeWidth={1.8} className="opacity-60" />
                  </div>
                  <span className="text-[12px] sm:text-[13px] font-medium text-[#707072] mt-2">
                    Đang vận chuyển
                  </span>
                  <span className="text-[10px] text-[#707072] hidden sm:block mt-0.5">
                    GHN Express
                  </span>
                </div>

                {/* Step 4: Delivered */}
                <div className="flex flex-col items-center text-center relative z-10">
                  <div className="w-10 h-10 sm:w-11 sm:h-11 rounded-full bg-[#FAFAFA] border border-[#E5E5E5] text-[#9E9E9E] flex items-center justify-center font-bold text-[12px]">
                    <Home size={17} strokeWidth={1.8} className="opacity-60" />
                  </div>
                  <span className="text-[12px] sm:text-[13px] font-medium text-[#707072] mt-2">
                    Giao thành công
                  </span>
                  <span className="text-[10px] text-[#707072] hidden sm:block mt-0.5">
                    Nhận hàng
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* 2-Column Grid */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
            {/* =========================================================================
                LEFT COLUMN (~60% = col-span-7): Logistics, Recipient, Guest/Member Cards
               ========================================================================= */}
            <div className="lg:col-span-7 space-y-6">
              {/* Card 1: Logistics & Tracking Code */}
              <div className="bg-white border border-[#E5E5E5] p-6 shadow-sm">
                <div className="flex items-center justify-between mb-4 pb-3 border-b border-[#E5E5E5]">
                  <h3 className="text-[15px] font-bold uppercase tracking-wide text-[#111111] flex items-center gap-2">
                    <Truck size={18} />
                    Thông tin bưu kiện &amp; Vận đơn
                  </h3>
                  <span className="inline-flex items-center px-2 py-0.5 text-[11px] font-bold uppercase bg-emerald-50 text-emerald-700 border border-emerald-200">
                    Sẵn sàng bàn giao
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-[13px]">
                  <div className="bg-[#FAFAFA] p-4 border border-[#E5E5E5]">
                    <p className="text-[11px] uppercase tracking-wider text-[#707072] font-semibold mb-1">
                      Mã vận đơn ({orderDetails.carrier})
                    </p>
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono font-bold text-[14px] text-[#111111]">
                        {orderDetails.trackingNumber}
                      </span>
                      <button
                        type="button"
                        onClick={handleCopyTracking}
                        className="p-1.5 hover:bg-white rounded transition text-[#707072] hover:text-[#111111] flex items-center gap-1 text-[11px]"
                        title="Sao chép mã"
                      >
                        <Copy size={14} />
                        <span>{copiedTracking ? "Đã chép" : "Chép"}</span>
                      </button>
                    </div>
                  </div>

                  <div className="bg-[#FAFAFA] p-4 border border-[#E5E5E5]">
                    <p className="text-[11px] uppercase tracking-wider text-[#707072] font-semibold mb-1">
                      Thời gian dự kiến nhận
                    </p>
                    <p className="font-semibold text-[14px] text-[#111111]">
                      {formattedDeliveryDate}
                    </p>
                  </div>
                </div>

                <div className="mt-4 pt-3 flex items-center justify-between text-[12px] text-[#707072]">
                  <p>Bưu tá GHN sẽ liên hệ số điện thoại trước khi giao hàng.</p>
                  <button
                    onClick={handleGoToOrderTracking}
                    className="text-[#111111] font-bold underline hover:opacity-75 transition inline-flex items-center gap-1"
                  >
                    Chi tiết hành trình &amp; Quản lý đơn
                    <ChevronRight size={14} />
                  </button>
                </div>
              </div>

              {/* Card 2: Recipient Address & Payment Details */}
              <div className="bg-white border border-[#E5E5E5] p-6 shadow-sm">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  {/* Shipping Address */}
                  <div>
                    <h3 className="text-[14px] font-bold uppercase tracking-wide text-[#111111] mb-3 flex items-center gap-2">
                      <MapPin size={16} />
                      Địa chỉ nhận hàng
                    </h3>
                    <div className="text-[13px] text-[#707072] space-y-1">
                      <p className="font-bold text-[#111111] text-[14px]">
                        {orderDetails.recipientName}
                      </p>
                      <p className="leading-relaxed">
                        {orderDetails.fullAddress}
                      </p>
                      {orderDetails.recipientPhone && (
                        <p className="text-[#111111] font-medium pt-1">
                          Số điện thoại: {orderDetails.recipientPhone}
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Payment Method */}
                  <div className="md:border-l md:border-[#E5E5E5] md:pl-6">
                    <h3 className="text-[14px] font-bold uppercase tracking-wide text-[#111111] mb-3 flex items-center gap-2">
                      <CreditCard size={16} />
                      Phương thức thanh toán
                    </h3>
                    <div className="text-[13px] text-[#707072] space-y-2">
                      {orderDetails.paymentMethod === "COD" ? (
                        <>
                          <div className="flex items-center gap-2 text-[#111111] font-bold">
                            <span className="w-2.5 h-2.5 rounded-full bg-emerald-500" />
                            Thanh toán khi nhận hàng (COD)
                          </div>
                          <p className="text-[12px] leading-relaxed">
                            Quý khách vui lòng chuẩn bị số tiền{" "}
                            <span className="font-bold text-[#111111]">
                              {formatVnd(orderDetails.total)}
                            </span>{" "}
                            để thanh toán trực tiếp cho nhân viên bưu tá.
                          </p>
                        </>
                      ) : (
                        <>
                          <div className="flex items-center gap-2 text-[#111111] font-bold">
                            <span className="w-2.5 h-2.5 rounded-full bg-emerald-500" />
                            Thẻ tín dụng / ghi nợ quốc tế
                          </div>
                          <p className="text-[12px]">
                            Thanh toán thành công qua cổng bảo mật Stripe (Thẻ kết
                            thúc bằng •••• {orderDetails.cardLast4}).
                          </p>
                        </>
                      )}
                    </div>
                  </div>
                </div>
              </div>

              {/* =========================================================================
                  CONDITIONAL MODULE: GUEST CONVERSION CARD vs MEMBER POINTS REWARD
                 ========================================================================= */}
              {orderDetails.isGuest ? (
                /* GUEST EXPERIENCE: Nike Digital Member Pass with Animated Border Beam & Faint Swoosh */
                <div className="relative rounded-[16px] p-[1.5px] overflow-hidden mb-8 bg-[#E5E5E5] shadow-[0_4px_25px_rgba(0,0,0,0.04)]">
                  {/* CSS Keyframes for Border Beam rotation */}
                  <style>{`
                    @keyframes borderBeamSpin {
                      0% { transform: rotate(0deg); }
                      100% { transform: rotate(360deg); }
                    }
                  `}</style>

                  {/* 1. Rotating Conic Light Beam that sweeps along the border perimeter */}
                  <div
                    className="absolute -inset-[150%] z-0 pointer-events-none opacity-85"
                    style={{
                      background:
                        "conic-gradient(from 0deg at 50% 50%, transparent 0deg, transparent 280deg, rgba(17,17,17,0.7) 320deg, #007D48 345deg, #2563EB 358deg, transparent 360deg)",
                      animation: "borderBeamSpin 6s linear infinite",
                    }}
                  />

                  {/* 2. Main Card Body (White, clean, with faint official Swoosh in background) */}
                  <div className="relative z-10 bg-white rounded-[14.5px] p-6 sm:p-8 overflow-hidden text-[#111111]">
                    {/* Official Large Faint Nike Swoosh Watermark */}
                    <div className="absolute -right-10 -bottom-10 pointer-events-none select-none opacity-[0.038] transform -rotate-12">
                      <svg
                        aria-hidden="true"
                        viewBox="0 0 24 24"
                        role="img"
                        width="300px"
                        height="300px"
                        fill="#111111"
                      >
                        <path
                          fillRule="evenodd"
                          clipRule="evenodd"
                          d="M21 8.719L7.836 14.303C6.74 14.768 5.818 15 5.075 15c-.836 0-1.445-.295-1.819-.884-.485-.76-.273-1.982.559-3.272.494-.754 1.122-1.446 1.734-2.108-.144.234-1.415 2.349-.025 3.345.275.2.666.298 1.147.298.386 0 .829-.063 1.316-.19L21 8.719z"
                        />
                      </svg>
                    </div>

                    {/* Pass Top Bar */}
                    <div className="flex items-center justify-between gap-3 mb-3 border-b border-[#F0F0F0] pb-3">
                      <div className="flex items-center gap-2 text-[#707072] text-[11px] font-bold uppercase tracking-[0.15em]">
                        <Award size={15} className="text-[#111111]" />
                        <span>Nike Member // Digital Pass</span>
                        <span className="w-1.5 h-1.5 rounded-full bg-[#007D48] animate-pulse" />
                      </div>

                      <div className="px-3 py-1 bg-emerald-50 border border-emerald-200/80 rounded-full text-[#007D48] font-bold text-[11px] sm:text-[12px] flex items-center gap-1.5 shadow-2xs">
                        <Sparkles size={12} className="text-[#007D48]" />
                        <span>+{orderDetails.pointsEarned} PTS</span>
                      </div>
                    </div>

                    {/* Pass Title */}
                    <h3 className="text-[19px] sm:text-[21px] font-black uppercase tracking-tight text-[#111111] mb-2">
                      {accountActivated
                        ? "Tài khoản Nike Member đã được kích hoạt!"
                        : "Kích hoạt tài khoản Nike Member cho đơn hàng này"}
                    </h3>

                    {/* Pass Subtext */}
                    <p className="text-[13px] text-[#707072] leading-relaxed mb-6 max-w-2xl">
                      {accountActivated ? (
                        <>
                          Đơn hàng <span className="font-bold text-[#111111]">{orderDetails.orderCode}</span> đã được liên kết với email{" "}
                          <span className="font-bold text-[#111111]">{orderDetails.email}</span>. Bạn đã nhận được{" "}
                          <span className="text-[#007D48] font-bold">+{orderDetails.pointsEarned} điểm</span> tích lũy vào tài khoản thành viên!
                        </>
                      ) : (
                        <>
                          Đơn hàng này tích lũy được{" "}
                          <span className="text-[#007D48] font-bold">
                            +{orderDetails.pointsEarned} điểm thưởng
                          </span>{" "}
                          (1% giá trị đơn hàng). Tạo mật khẩu để kích hoạt tài khoản
                          Nike Member với email{" "}
                          <span className="font-bold text-[#111111]">
                            {orderDetails.email}
                          </span>
                          , tự động lưu trữ toàn bộ lịch sử đơn hàng và nhận
                          đặc quyền miễn phí vận chuyển cho lần mua tiếp theo.
                        </>
                      )}
                    </p>

                    {!accountActivated ? (
                      <form
                        onSubmit={handleActivateAccount}
                        className="space-y-4 max-w-md"
                      >
                        <div className="relative">
                          <input
                            type={showPassword ? "text" : "password"}
                            placeholder="Mật khẩu tối thiểu 12 ký tự"
                            value={activationPassword}
                            onChange={(e) =>
                              setActivationPassword(e.target.value)
                            }
                            required
                            minLength={12}
                            disabled={isActivating}
                            className="w-full bg-[#FAFAFA] border border-[#707072] focus:border-[#111111] text-[#111111] px-4 py-3 text-[13px] rounded-full focus:outline-none focus:ring-1 focus:ring-[#111111] transition pr-11"
                          />
                          <button
                            type="button"
                            onClick={() => setShowPassword(!showPassword)}
                            className="absolute right-3.5 top-1/2 -translate-y-1/2 text-[#707072] hover:text-[#111111] transition"
                          >
                            {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                          </button>
                        </div>

                        <button
                          type="submit"
                          disabled={isActivating}
                          className="w-full sm:w-auto px-8 py-3.5 bg-[#111111] text-white font-bold text-[13px] uppercase tracking-wider hover:bg-[#333333] transition rounded-full shadow-md disabled:opacity-50 flex items-center justify-center gap-2 cursor-pointer"
                        >
                          {isActivating
                            ? "Đang kích hoạt..."
                            : "Kích hoạt tài khoản"}
                        </button>
                      </form>
                    ) : (
                      <div className="flex flex-wrap gap-4 pt-1">
                        <Link
                          to={path.orderhistory}
                          className="inline-flex items-center gap-2 px-6 py-3 bg-[#111111] text-white font-bold text-[13px] uppercase tracking-wider hover:bg-[#333333] transition rounded-full shadow-md"
                        >
                          Xem lịch sử đơn hàng
                          <ArrowRight size={16} />
                        </Link>
                      </div>
                    )}
                  </div>
                </div>
              ) : (
                /* MEMBER EXPERIENCE: Nike Digital Pass Automatic Loyalty Points Notice */
                <div className="bg-white border border-[#E5E5E5] p-6 shadow-sm">
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                    <div className="flex items-start gap-3">
                      <div className="w-10 h-10 rounded-full bg-[#111111] text-white flex items-center justify-center flex-shrink-0">
                        <Award size={20} />
                      </div>
                      <div>
                        <div className="text-[10px] font-bold uppercase tracking-[0.15em] text-[#707072] mb-0.5">
                          Nike Member // Digital Pass
                        </div>
                        <h4 className="text-[15px] font-bold uppercase text-[#111111] tracking-wide">
                          Điểm thưởng Nike Member
                        </h4>
                        <p className="text-[13px] text-[#707072] mt-1 leading-relaxed">
                          Đơn hàng này dự kiến tích lũy{" "}
                          <span className="font-bold text-[#007D48]">
                            +{orderDetails.pointsEarned} pts
                          </span>
                          . Điểm thưởng sẽ được{" "}
                          <span className="font-semibold text-[#111111]">
                            tự động cộng vào Nike Digital Pass
                          </span>{" "}
                          của bạn ngay khi đơn hàng giao thành công (DELIVERED).
                        </p>
                      </div>
                    </div>

                    <div className="inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-emerald-50 text-[#007D48] border border-emerald-200 rounded-full text-[12px] font-bold uppercase tracking-wider flex-shrink-0 self-start">
                      <Sparkles size={13} />
                      <span>+{orderDetails.pointsEarned} pts • Tự động</span>
                    </div>
                  </div>
                </div>
              )}

              {/* Action Buttons for Guest vs Member */}
              <div className="flex flex-col sm:flex-row gap-4 pt-4">
                <button
                  type="button"
                  onClick={handleContinueShopping}
                  className="flex-1 py-4 px-6 border-2 border-[#111111] bg-white text-[#111111] font-bold text-[13px] uppercase tracking-wider hover:bg-[#111111] hover:text-white transition text-center"
                >
                  Tiếp tục mua sắm
                </button>

                {!orderDetails.isGuest && (
                  <button
                    type="button"
                    onClick={() => {
                      sessionStorage.removeItem("lastSuccessOrder");
                      navigate(path.orderhistory);
                    }}
                    className="flex-1 py-4 px-6 bg-[#111111] text-white font-bold text-[13px] uppercase tracking-wider hover:bg-[#333333] transition text-center"
                  >
                    Xem lịch sử đơn hàng
                  </button>
                )}

                {orderDetails.isGuest && (
                  <button
                    type="button"
                    onClick={handleGoToOrderTracking}
                    className="flex-1 py-4 px-6 bg-[#111111] text-white font-bold text-[13px] uppercase tracking-wider hover:bg-[#333333] transition text-center"
                  >
                    Theo dõi &amp; Quản lý đơn hàng
                  </button>
                )}
              </div>
            </div>

            {/* =========================================================================
                RIGHT COLUMN (~40% = col-span-5): Sticky Order Summary & Items
               ========================================================================= */}
            <div className="lg:col-span-5">
              <div className="bg-white border border-[#E5E5E5] p-6 shadow-sm sticky top-[84px]">
                <h3 className="text-[15px] font-black uppercase tracking-wider text-[#111111] pb-4 mb-4 border-b border-[#E5E5E5] flex items-center justify-between">
                  <span>Tóm tắt đơn hàng</span>
                  <span className="text-[12px] font-normal text-[#707072] normal-case">
                    {orderDetails.items.reduce(
                      (acc, item) => acc + item.quantity,
                      0
                    )}{" "}
                    sản phẩm
                  </span>
                </h3>

                {/* Products List */}
                <div className="space-y-4 max-h-[360px] overflow-y-auto pr-1">
                  {orderDetails.items.map((item, idx) => (
                    <div
                      key={idx}
                      className="flex gap-4 pb-4 border-b border-[#F0F0F0] last:border-0"
                    >
                      <div className="w-20 h-20 bg-[#F5F5F5] flex-shrink-0 border border-[#E5E5E5] overflow-hidden">
                        <img
                          src={item.image}
                          alt={item.name}
                          className="w-full h-full object-contain"
                          onError={(e) => {
                            e.currentTarget.src = FALLBACK_IMAGE;
                          }}
                        />
                      </div>
                      <div className="flex-1 min-w-0">
                        <h4 className="font-bold text-[13px] text-[#111111] leading-tight truncate">
                          {item.name}
                        </h4>
                        <p className="text-[11px] text-[#707072] mt-0.5">
                          {item.category}
                        </p>
                        <p className="text-[11px] text-[#707072] mt-0.5">
                          Màu: <span className="text-[#111111]">{item.color}</span>{" "}
                          • Size: <span className="text-[#111111]">{item.size}</span>
                        </p>
                        <p className="text-[11px] text-[#707072] mt-0.5">
                          Số lượng:{" "}
                          <span className="text-[#111111] font-semibold">
                            {item.quantity}
                          </span>
                        </p>
                      </div>
                      <div className="text-right flex-shrink-0">
                        <p className="font-bold text-[13px] text-[#111111]">
                          {formatVnd(item.price * item.quantity)}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>

                {/* Financial Summary */}
                <div className="pt-4 mt-2 border-t border-[#E5E5E5] space-y-2.5 text-[13px]">
                  <div className="flex justify-between text-[#707072]">
                    <span>Tạm tính</span>
                    <span className="text-[#111111] font-medium">
                      {formatVnd(orderDetails.subtotal)}
                    </span>
                  </div>

                  <div className="flex justify-between text-[#707072]">
                    <span>Phí vận chuyển (GHN Express)</span>
                    <span className="text-[#111111] font-medium">
                      {orderDetails.shippingFee > 0
                        ? formatVnd(orderDetails.shippingFee)
                        : "Miễn phí (0₫)"}
                    </span>
                  </div>

                  <div className="flex justify-between items-baseline pt-4 border-t-2 border-[#111111]">
                    <span className="text-[15px] font-black uppercase text-[#111111]">
                      Tổng thanh toán
                    </span>
                    <span className="text-[20px] font-black text-[#111111] tracking-tight">
                      {formatVnd(orderDetails.total)}
                    </span>
                  </div>
                </div>

                {/* Trust Badge */}
                <div className="mt-6 pt-4 border-t border-[#F0F0F0] flex items-center justify-center gap-2 text-[11px] text-[#707072]">
                  <ShieldCheck size={16} className="text-emerald-600" />
                  <span>Cam kết 100% hàng chính hãng Nike Việt Nam</span>
                </div>
              </div>
            </div>
          </div>
        </main>
      </div>

      {/* =========================================================================
          TRACKING POPUP MODAL (For both Guest & Member)
         ========================================================================= */}
      <Modal
        title={
          <div className="flex items-center gap-2 font-bold uppercase tracking-wide text-[14px]">
            <Truck size={18} />
            Hành trình bưu kiện ({orderDetails?.carrier})
          </div>
        }
        open={isTrackingModalOpen}
        onCancel={() => setIsTrackingModalOpen(false)}
        footer={null}
        width={560}
      >
        <div className="py-4 space-y-6">
          <div className="bg-[#F5F5F5] p-4 rounded flex items-center justify-between">
            <div>
              <p className="text-[11px] uppercase tracking-wider text-[#707072]">
                Mã tra cứu vận đơn
              </p>
              <p className="font-mono font-bold text-[16px] text-[#111111]">
                {orderDetails?.trackingNumber}
              </p>
            </div>
            <button
              onClick={handleCopyTracking}
              className="px-3 py-1.5 bg-white border border-[#E5E5E5] text-[12px] font-semibold hover:bg-[#FAFAFA] transition rounded flex items-center gap-1"
            >
              <Copy size={13} />
              {copiedTracking ? "Đã sao chép" : "Sao chép"}
            </button>
          </div>

          <div className="space-y-4">
            <h4 className="text-[12px] font-bold uppercase text-[#707072] tracking-wider">
              Lịch trình dự kiến
            </h4>
            <div className="border-l-2 border-[#111111] ml-3 pl-4 space-y-4 text-[13px]">
              <div className="relative">
                <span className="absolute -left-[23px] top-1 w-3 h-3 rounded-full bg-[#111111]" />
                <p className="font-bold text-[#111111]">
                  Đã tiếp nhận đơn hàng thành công
                </p>
                <p className="text-[11px] text-[#707072]">
                  Đơn hàng #{orderDetails?.orderCode} đã được hệ thống ghi nhận vào lúc{" "}
                  {orderDetails?.orderDate}
                </p>
              </div>

              <div className="relative">
                <span className="absolute -left-[23px] top-1 w-3 h-3 rounded-full bg-[#E5E5E5]" />
                <p className="font-bold text-[#707072]">Đang đóng gói kiện hàng</p>
                <p className="text-[11px] text-[#707072]">
                  Kho tổng Nike đang chuẩn bị kiện hàng để bàn giao cho GHN Express
                </p>
              </div>

              <div className="relative">
                <span className="absolute -left-[23px] top-1 w-3 h-3 rounded-full bg-[#E5E5E5]" />
                <p className="font-bold text-[#707072]">Bàn giao đơn vị vận chuyển</p>
                <p className="text-[11px] text-[#707072]">
                  Dự kiến giao hàng tới địa chỉ người nhận vào ngày{" "}
                  <span className="font-semibold text-[#111111]">
                    {formattedDeliveryDate}
                  </span>
                </p>
              </div>
            </div>
          </div>

          <div className="pt-2 text-right">
            <button
              onClick={() => setIsTrackingModalOpen(false)}
              className="px-6 py-2.5 bg-[#111111] text-white text-[12px] font-bold uppercase tracking-wider hover:bg-[#333333] transition"
            >
              Đóng
            </button>
          </div>
        </div>
      </Modal>
    </>
  );
}