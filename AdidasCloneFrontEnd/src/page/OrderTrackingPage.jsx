import React, { useState, useEffect, useMemo } from "react";
import { getFriendlyErrorMessage } from "../utils/friendlyError";
import {
  Truck,
  Check,
  MapPin,
  Clock,
  Phone,
  Mail,
  Package,
  Loader2,
  AlertCircle,
  Copy,
  ExternalLink,
  XCircle,
  RefreshCw,
  ChevronRight,
  ArrowLeft,
  Search,
  ShieldCheck,
  Lock,
  KeyRound,
  CreditCard,
  UserCheck,
  Sparkles,
  Trash2,
  ShoppingBag,
  PackageCheck,
  Home,
  PartyPopper,
  Boxes,
  RotateCcw,
} from "lucide-react";
import {
  useParams,
  useNavigate,
  useLocation,
  useSearchParams,
  Link,
} from "react-router-dom";
import { useQuery, useQueries, useMutation, useQueryClient } from "@tanstack/react-query";
import { message, Modal, Tooltip } from "antd";
import {
  getOrderUserIdByOrderId,
  cancelOrder,
  lookupOrder,
  guestCancelOrder,
  getOrderReturns,
} from "../api/orderApi";
import ReturnRequestModal, {
  RETURN_STATUS_META,
} from "../components/returns/ReturnRequestModal";
import { getProductById } from "../api/productApi";
import { path } from "../common/path/path";
import { getStorage } from "../utils/storages/getStorage";
import useUserStore from "../store/userStore";

const FALLBACK_SHOE_IMG =
  "https://static.nike.com/a/images/t_web_pw_592_v2/f_auto/2a3501e4-8829-47f1-a949-ef6ff5cb2fb9/AIR+ZOOM+ALPHAFLY+NEXT%25+3+PRM.png";

export default function OrderTrackingPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const queryClient = useQueryClient();
  const { user } = useUserStore();
  const token = getStorage("access_token");

  // ============================================================================
  // 1. RECENT ORDERS & VERIFIED CONTACT RESOLUTION
  // ============================================================================
  const [recentOrders, setRecentOrders] = useState([]);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: "smooth" });
    try {
      const raw = localStorage.getItem("nike_recent_orders");
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) setRecentOrders(parsed);
      }
    } catch {
      setRecentOrders([]);
    }
  }, [id]);

  // Extract numeric ID if URL has AD-25 or 25
  const normalizedUrlOrderId = useMemo(() => {
    if (!id) return null;
    const m = String(id).trim().match(/^#?(?:AD-|ORD-|ORDER-)?(\d+)$/i);
    return m ? m[1] : String(id).trim();
  }, [id]);

  // Find if we already have a verified email/phone for this order in state, query, sessionStorage, or localStorage
  const autoVerifiedContact = useMemo(() => {
    if (!id) return null;
    if (location.state?.email) return location.state.email;
    if (location.state?.phone) return location.state.phone;
    if (searchParams.get("email")) return searchParams.get("email");
    if (searchParams.get("phone")) return searchParams.get("phone");

    // Check sessionStorage("lastSuccessOrder")
    try {
      const savedSession = sessionStorage.getItem("lastSuccessOrder");
      if (savedSession) {
        const parsed = JSON.parse(savedSession);
        if (
          String(parsed.order_id) === String(normalizedUrlOrderId) ||
          String(parsed.order_code).toUpperCase() === String(id).toUpperCase()
        ) {
          return parsed.email || parsed.recipientPhone || null;
        }
      }
    } catch {
      // ignore
    }

    // Check localStorage("nike_recent_orders")
    try {
      const rawRecent = localStorage.getItem("nike_recent_orders");
      if (rawRecent) {
        const list = JSON.parse(rawRecent);
        if (Array.isArray(list)) {
          const matched = list.find(
            (r) =>
              String(r.orderId) === String(normalizedUrlOrderId) ||
              String(r.orderCode).toUpperCase() === String(id).toUpperCase()
          );
          if (matched) return matched.email || matched.phone || null;
        }
      }
    } catch {
      // ignore
    }

    return null;
  }, [id, normalizedUrlOrderId, location.state, searchParams]);

  // Resolve unguessable Guest Security Code (checkout_ref, e.g. NK-XXXX-XXXX-XXXX) if present on this device
  const autoVerifiedCheckoutRef = useMemo(() => {
    if (!id) return "";
    if (location.state?.checkoutRef) return String(location.state.checkoutRef).trim();
    if (searchParams.get("ref")) return String(searchParams.get("ref")).trim();
    const rawIdStr = String(id).trim();
    if (/^(?:NK-[A-Z0-9-]+|chk_[A-Za-z0-9_-]+)$/i.test(rawIdStr)) {
      return rawIdStr;
    }

    try {
      const savedSession = sessionStorage.getItem("lastSuccessOrder");
      if (savedSession) {
        const parsed = JSON.parse(savedSession);
        if (
          parsed.checkout_ref &&
          (String(parsed.order_id) === String(normalizedUrlOrderId) ||
            String(parsed.order_code).toUpperCase() === rawIdStr.toUpperCase())
        ) {
          return String(parsed.checkout_ref).trim();
        }
      }
    } catch {
      // ignore
    }

    try {
      const rawRecent = localStorage.getItem("nike_recent_orders");
      if (rawRecent) {
        const list = JSON.parse(rawRecent);
        if (Array.isArray(list)) {
          const matched = list.find(
            (r) =>
              r.checkoutRef &&
              (String(r.orderId) === String(normalizedUrlOrderId) ||
                String(r.orderCode).toUpperCase() === rawIdStr.toUpperCase())
          );
          if (matched?.checkoutRef) return String(matched.checkoutRef).trim();
        }
      }
    } catch {
      // ignore
    }

    return "";
  }, [id, normalizedUrlOrderId, location.state, searchParams]);

  // ============================================================================
  // 2. LOOKUP FORM STATE (NIKE.COM/ORDERS STYLE)
  // ============================================================================
  const [orderCodeInput, setOrderCodeInput] = useState(
    id
      ? /^(?:AD-|GHN|NK-|CHK_)/i.test(String(id))
        ? String(id).toUpperCase()
        : `AD-${id}`
      : ""
  );
  const [contactInput, setContactInput] = useState(autoVerifiedContact || "");
  const [lookupError, setLookupError] = useState("");
  const [isSubmittingLookup, setIsSubmittingLookup] = useState(false);
  const [isReturnModalOpen, setIsReturnModalOpen] = useState(false);
  const [manualOrderData, setManualOrderData] = useState(
    location.state?.prefetchedOrder || null
  );
  const [verifiedContact, setVerifiedContact] = useState(autoVerifiedContact || "");
  const [verifiedCheckoutRef, setVerifiedCheckoutRef] = useState(
    autoVerifiedCheckoutRef || location.state?.prefetchedOrder?.checkout_ref || ""
  );
  const [unlockSecurityInput, setUnlockSecurityInput] = useState("");
  const [isUnlocking, setIsUnlocking] = useState(false);
  const [forceLookupMode, setForceLookupMode] = useState(false);

  useEffect(() => {
    if (id) {
      setOrderCodeInput(
        /^(?:AD-|GHN|NK-|CHK_)/i.test(String(id))
          ? String(id).toUpperCase()
          : `AD-${id}`
      );
      setForceLookupMode(false);
    } else {
      setManualOrderData(null);
    }
    if (autoVerifiedContact) {
      setContactInput(autoVerifiedContact);
      setVerifiedContact(autoVerifiedContact);
    }
    if (autoVerifiedCheckoutRef) {
      setVerifiedCheckoutRef(autoVerifiedCheckoutRef);
    } else if (location.state?.prefetchedOrder?.checkout_ref) {
      setVerifiedCheckoutRef(location.state.prefetchedOrder.checkout_ref);
    } else {
      setVerifiedCheckoutRef("");
    }
    if (location.state?.prefetchedOrder) {
      setManualOrderData(location.state.prefetchedOrder);
    }
  }, [id, autoVerifiedContact, autoVerifiedCheckoutRef, location.state]);

  // ============================================================================
  // 3. AUTOMATIC QUERY WHEN :id IS PRESENT
  // ============================================================================
  const canAutoFetch = Boolean(id) && !forceLookupMode && (Boolean(autoVerifiedContact) || Boolean(token));

  const {
    data: fetchedOrder,
    isLoading,
    isError,
    error: fetchError,
    refetch,
  } = useQuery({
    queryKey: [
      "unified-order-tracking",
      id,
      autoVerifiedContact || "auth",
      autoVerifiedCheckoutRef || "no-ref",
      Boolean(token),
    ],
    enabled: canAutoFetch,
    retry: false,
    queryFn: async () => {
      // Priority 1: Logged-in Member accessing their own order via JWT (gets full unmasked view)
      if (token && normalizedUrlOrderId && !autoVerifiedCheckoutRef) {
        try {
          const authRes = await getOrderUserIdByOrderId(normalizedUrlOrderId);
          return authRes.data?.data || authRes.data;
        } catch (authErr) {
          if (!autoVerifiedContact) throw authErr;
        }
      }

      // Priority 2: Verified email/phone (+ optional checkout_ref for full Guest access)
      if (autoVerifiedContact) {
        try {
          const res = await lookupOrder({
            order_code: id,
            email_or_phone: autoVerifiedContact,
            ...(autoVerifiedCheckoutRef ? { checkout_ref: autoVerifiedCheckoutRef } : {}),
          });
          return res.data?.data || res.data;
        } catch (err) {
          if (token && normalizedUrlOrderId) {
            const authRes = await getOrderUserIdByOrderId(normalizedUrlOrderId);
            return authRes.data?.data || authRes.data;
          }
          throw err;
        }
      }

      if (token && normalizedUrlOrderId) {
        const authRes = await getOrderUserIdByOrderId(normalizedUrlOrderId);
        return authRes.data?.data || authRes.data;
      }

      throw new Error("Cần xác thực mã đơn hàng và email/số điện thoại");
    },
  });

  const activeOrder = useMemo(() => {
    if (forceLookupMode || !id) return null;
    const raw = manualOrderData || fetchedOrder;
    if (!raw) return null;
    return raw.order || raw;
  }, [id, forceLookupMode, manualOrderData, fetchedOrder]);

  // Save looked-up order to localStorage("nike_recent_orders") so subsequent visits are 1-click
  const persistRecentLookup = (orderObj, usedContact) => {
    if (!orderObj?.id) return;
    try {
      const rawRecent = localStorage.getItem("nike_recent_orders");
      const existing = rawRecent ? JSON.parse(rawRecent) : [];
      const existingMatch = Array.isArray(existing)
        ? existing.find((r) => String(r.orderId) === String(orderObj.id))
        : null;

      const items = orderObj.items || [];
      const entry = {
        orderId: orderObj.id,
        orderCode: `AD-${orderObj.id}`,
        checkoutRef: orderObj.checkout_ref || existingMatch?.checkoutRef || "",
        trackingNumber:
          orderObj.tracking_number || `GHN${String(orderObj.id).padStart(6, "0")}`,
        email:
          (orderObj.pii_masked ? usedContact : orderObj.contact_email) ||
          usedContact ||
          existingMatch?.email ||
          "",
        phone:
          (!orderObj.pii_masked ? orderObj.shipping_address?.phone : "") ||
          existingMatch?.phone ||
          usedContact ||
          "",
        total: Number(orderObj.payable_minor ?? orderObj.total_amount ?? 0),
        orderDate: orderObj.created_at
          ? new Date(orderObj.created_at).toLocaleDateString("vi-VN")
          : new Date().toLocaleDateString("vi-VN"),
        firstItemName:
          items[0]?.product_name || existingMatch?.firstItemName || "Sản phẩm Nike",
        firstItemImage: existingMatch?.firstItemImage || FALLBACK_SHOE_IMG,
        itemCount:
          items.reduce((sum, it) => sum + (Number(it.quantity) || 1), 0) || 1,
        isGuest: orderObj.customer_id === null,
        itemImagesMap: existingMatch?.itemImagesMap || {},
        savedAt: new Date().toISOString(),
      };

      const filtered = Array.isArray(existing)
        ? existing.filter((r) => String(r.orderId) !== String(orderObj.id))
        : [];
      const updated = [entry, ...filtered].slice(0, 5);
      localStorage.setItem("nike_recent_orders", JSON.stringify(updated));
      setRecentOrders(updated);
    } catch {
      // ignore storage errors
    }
  };

  // ============================================================================
  // 4. HANDLE LOOKUP FORM SUBMIT
  // ============================================================================
  const handleLookupSubmit = async (
    e,
    overrideCode,
    overrideContact,
    overrideCheckoutRef
  ) => {
    e?.preventDefault();
    const codeToUse = (overrideCode ?? orderCodeInput).trim();
    const contactToUse = (overrideContact ?? contactInput).trim();
    const refToUse = (overrideCheckoutRef ?? "").trim();

    if (!codeToUse) {
      setLookupError("Vui lòng nhập Mã bảo mật (NK-...) hoặc Mã đơn hàng (VD: AD-114).");
      return;
    }
    if (!contactToUse) {
      setLookupError("Vui lòng nhập Email hoặc Số điện thoại đặt hàng.");
      return;
    }

    setLookupError("");
    setIsSubmittingLookup(true);
    try {
      const res = await lookupOrder({
        order_code: codeToUse,
        email_or_phone: contactToUse,
        ...(refToUse ? { checkout_ref: refToUse } : {}),
      });
      const resultOrder = res.data?.data || res.data;
      const normalized = resultOrder?.order || resultOrder;
      const resolvedRef = normalized?.checkout_ref || refToUse || "";

      setManualOrderData(normalized);
      setVerifiedContact(contactToUse);
      setVerifiedCheckoutRef(resolvedRef);
      setForceLookupMode(false);
      persistRecentLookup(normalized, contactToUse);

      navigate(`${path.ordertracking}/${normalized.id}`, {
        replace: Boolean(id),
        state: {
          email: contactToUse,
          orderCode: `AD-${normalized.id}`,
          checkoutRef: resolvedRef,
          prefetchedOrder: normalized,
        },
      });
    } catch (err) {
      const detail = getFriendlyErrorMessage(
        err,
        "Không tìm thấy đơn hàng khớp với thông tin bạn vừa nhập. Vui lòng kiểm tra lại Mã đơn hàng và Email / Số điện thoại."
      );
      setLookupError(detail);
    } finally {
      setIsSubmittingLookup(false);
    }
  };

  // Unlock full Guest management (unmask PII + enable Cancel / Return) using unguessable checkout_ref
  const handleUnlockGuestOrder = async (e) => {
    e?.preventDefault();
    const code = unlockSecurityInput.trim();
    const contact = (verifiedContact || autoVerifiedContact || "").trim();
    if (!code) {
      message.warning("Vui lòng nhập Mã bảo mật đơn hàng (VD: NK-XXXX-XXXX-XXXX)");
      return;
    }
    if (!contact) {
      message.warning("Thiếu thông tin Email hoặc SĐT xác thực");
      return;
    }
    setIsUnlocking(true);
    try {
      const res = await lookupOrder({
        order_code: activeOrder?.id ? `AD-${activeOrder.id}` : code,
        checkout_ref: code,
        email_or_phone: contact,
      });
      const resultOrder = res.data?.data || res.data;
      const normalized = resultOrder?.order || resultOrder;
      if (!normalized?.can_guest_manage || !normalized?.checkout_ref) {
        message.error("Mã bảo mật không khớp với đơn hàng này. Vui lòng kiểm tra lại.");
        return;
      }
      setManualOrderData(normalized);
      setVerifiedCheckoutRef(normalized.checkout_ref);
      setUnlockSecurityInput("");
      persistRecentLookup(normalized, contact);
      message.success("Đã xác thực Mã bảo mật! Bạn có thể xem đầy đủ và quản lý đơn hàng.");
    } catch (err) {
      message.error(
        getFriendlyErrorMessage(
          err,
          "Mã bảo mật không chính xác. Vui lòng kiểm tra lại trong trang xác nhận hoặc email đặt hàng."
        )
      );
    } finally {
      setIsUnlocking(false);
    }
  };

  const handleClearRecentOrders = () => {
    localStorage.removeItem("nike_recent_orders");
    setRecentOrders([]);
    message.success("Đã xóa lịch sử tra cứu nhanh trên thiết bị này");
  };

  // ============================================================================
  // 5. RESOLVE PRODUCT IMAGES FOR ORDER ITEMS
  // ============================================================================
  const rawItems = activeOrder?.items || activeOrder?.order_items || [];
  const uniqueProductIds = useMemo(() => {
    const set = new Set();
    rawItems.forEach((it) => {
      if (it.product_id) set.add(Number(it.product_id));
    });
    return Array.from(set);
  }, [rawItems]);

  const productQueries = useQueries({
    queries: uniqueProductIds.map((pid) => ({
      queryKey: ["product-thumb", pid],
      queryFn: () => getProductById(pid),
      staleTime: 1000 * 60 * 10,
      retry: false,
    })),
  });

  const productImageMap = useMemo(() => {
    const map = {};
    // 1. From recentOrders localStorage cache
    const matchedRecent = recentOrders.find(
      (r) => String(r.orderId) === String(activeOrder?.id)
    );
    if (matchedRecent?.itemImagesMap) {
      Object.assign(map, matchedRecent.itemImagesMap);
    }
    // 2. From catalog product queries
    productQueries.forEach((q, idx) => {
      const pid = uniqueProductIds[idx];
      const pData = q.data?.data || q.data;
      const img =
        pData?.product_images?.[0]?.image_url ||
        pData?.images?.[0]?.image_url ||
        pData?.image_url;
      if (pid && img) {
        map[pid] = img;
      }
    });
    return map;
  }, [recentOrders, activeOrder?.id, productQueries, uniqueProductIds]);

  // ============================================================================
  // 6. ORDER CANCELLATION (UNIFIED MEMBER + GUEST)
  // ============================================================================
  const [isCancelModalOpen, setIsCancelModalOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState(
    "Tôi muốn đổi kích thước (size) hoặc màu sắc khác"
  );
  const [customReason, setCustomReason] = useState("");

  const cancelMutation = useMutation({
    mutationFn: async (reasonText) => {
      const targetOrderId = activeOrder?.id || normalizedUrlOrderId;
      const isPureGuest =
        activeOrder?.customer_id === null || activeOrder?.customer_id === undefined;

      // Member orders MUST cancel via authenticated JWT route (never guest-cancel)
      if (!isPureGuest) {
        if (!token) {
          throw new Error("Vui lòng đăng nhập tài khoản thành viên để hủy đơn hàng này.");
        }
        return cancelOrder(targetOrderId, { reason: reasonText });
      }

      // Guest orders MUST prove BOTH checkout_ref (unguessable security code) AND email_or_phone
      const contactForCancel =
        verifiedContact ||
        autoVerifiedContact ||
        (!activeOrder?.pii_masked ? activeOrder?.contact_email : "") ||
        (!activeOrder?.pii_masked ? activeOrder?.shipping_address?.phone : "");
      const checkoutRefForCancel = (
        verifiedCheckoutRef ||
        activeOrder?.checkout_ref ||
        autoVerifiedCheckoutRef ||
        ""
      ).trim();

      if (!checkoutRefForCancel) {
        throw new Error(
          "Vui lòng mở khóa bằng Mã bảo mật đơn hàng (NK-...) để hủy đơn hàng này."
        );
      }
      if (!contactForCancel) {
        throw new Error("Thiếu Email hoặc Số điện thoại đặt hàng để xác thực.");
      }

      return guestCancelOrder(targetOrderId, {
        reason: reasonText,
        checkout_ref: checkoutRefForCancel,
        email_or_phone: contactForCancel,
      });
    },
    onSuccess: (res) => {
      const updated = res?.data?.data || res?.data;
      if (updated) {
        setManualOrderData(updated.order || updated);
      }
      message.success(
        "Đơn hàng đã được hủy thành công. Hệ thống đã kích hoạt hoàn trả tự động."
      );
      setIsCancelModalOpen(false);
      queryClient.invalidateQueries({ queryKey: ["unified-order-tracking"] });
      queryClient.invalidateQueries({ queryKey: ["user-orders"] });
      if (canAutoFetch) refetch();
    },
    onError: (err) => {
      const msg = getFriendlyErrorMessage(
        err,
        "Không thể hủy đơn hàng vào thời điểm này. Vui lòng thử lại sau."
      );
      message.error(msg);
    },
  });

  const handleConfirmCancel = () => {
    const finalReason =
      cancelReason === "Khác"
        ? customReason.trim() || "Khách hàng yêu cầu hủy đơn"
        : cancelReason;
    cancelMutation.mutate(finalReason);
  };

  const handleCopyText = (text, label = "mã vận đơn") => {
    if (!text) return;
    navigator.clipboard.writeText(text);
    message.success(`Đã sao chép ${label} vào bộ nhớ tạm`);
  };

  const formatVnd = (price) =>
    new Intl.NumberFormat("vi-VN").format(Math.round(Number(price) || 0)) + "₫";

  // ============================================================================
  // 7. LOADING STATE
  // ============================================================================
  if (isLoading && canAutoFetch && !manualOrderData) {
    return (
      <div className="min-h-[75vh] flex flex-col justify-center items-center bg-white">
        <div className="w-10 h-10 border-3 border-[#111111] border-t-transparent rounded-full animate-spin mb-4" />
        <p className="text-[14px] font-medium text-[#707072]">
          Đang tải thông tin đơn hàng...
        </p>
      </div>
    );
  }

  // ============================================================================
  // 8. STATE 1: OFFICIAL NIKE.COM/ORDERS LOOKUP VIEW ("VIEW OR MANAGE YOUR ORDER")
  //    Shown when:
  //    - Visiting /order-tracking (no :id)
  //    - Visiting /order-tracking/:id without verified credentials or when auth check fails
  //    - Clicking "Tra cứu đơn hàng khác"
  // ============================================================================
  if (!activeOrder) {
    return (
      <div className="min-h-[calc(100vh-96px)] bg-white text-[#111111] py-12 sm:py-16 px-4">
        <div className="max-w-[460px] mx-auto">
          {/* Official Nike Swoosh */}
          <div className="mb-6">
            <svg
              aria-hidden="true"
              focusable="false"
              viewBox="0 0 24 24"
              role="img"
              width="56px"
              height="56px"
              fill="none"
            >
              <path
                fill="#111111"
                fillRule="evenodd"
                clipRule="evenodd"
                d="M21 8.719L7.836 14.303C6.74 14.768 5.818 15 5.075 15c-.836 0-1.445-.295-1.819-.884-.485-.76-.273-1.982.559-3.272.494-.754 1.122-1.446 1.734-2.108-.144.234-1.415 2.349-.025 3.345.275.2.666.298 1.147.298.386 0 .829-.063 1.316-.19L21 8.719z"
              />
            </svg>
          </div>

          {/* Title & Subtitle */}
          <div className="mb-8">
            <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-[#707072] mb-1.5">
              View or Manage Your Order
            </p>
            <h1 className="text-[26px] sm:text-[28px] font-bold tracking-tight text-[#111111] leading-tight">
              Tra cứu &amp; Quản lý đơn hàng
            </h1>
            <p className="text-[14px] text-[#707072] mt-2.5 leading-relaxed">
              Để kiểm tra trạng thái vận chuyển thời gian thực, lấy mã vận đơn GHN
              hoặc yêu cầu hủy đơn hàng, vui lòng nhập mã đơn hàng và email hoặc số
              điện thoại đặt hàng.
            </p>
          </div>

          {/* Pre-filled hint if redirected from /order-tracking/:id without session */}
          {id && isError && !lookupError && (
            <div className="mb-6 p-4 rounded-[8px] bg-[#F5F5F5] border border-[#E5E5E5] text-[13px] text-[#111111] flex items-start gap-3">
              <AlertCircle size={18} className="text-[#111111] flex-shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold">
                  Xác thực bảo mật cho đơn hàng #{orderCodeInput}
                </p>
                <p className="text-[#707072] mt-0.5">
                  Vui lòng nhập Email hoặc Số điện thoại đã dùng khi đặt đơn hàng này
                  để xem chi tiết.
                </p>
              </div>
            </div>
          )}

          {/* Error Alert */}
          {lookupError && (
            <div className="mb-6 p-4 rounded-[8px] bg-[#FFF5F5] border border-[#D30005] text-[13px] text-[#D30005] flex items-start gap-3">
              <AlertCircle size={18} className="flex-shrink-0 mt-0.5" />
              <div className="leading-relaxed font-medium">{lookupError}</div>
            </div>
          )}

          {/* Nike Floating-Label Lookup Form */}
          <form onSubmit={handleLookupSubmit} className="space-y-5">
            {/* Input 1: Order Number */}
            <div className="relative">
              <input
                id="nike-order-code"
                type="text"
                value={orderCodeInput}
                onChange={(e) => setOrderCodeInput(e.target.value)}
                placeholder=" "
                required
                className="peer w-full h-[56px] px-4 pt-5 pb-1.5 text-[15px] font-medium text-[#111111] bg-white border border-[#707072] rounded-[8px] focus:outline-none focus:border-[#111111] focus:ring-1 focus:ring-[#111111] transition"
              />
              <label
                htmlFor="nike-order-code"
                className="absolute left-4 top-2 text-[11px] font-medium text-[#707072] transition-all peer-placeholder-shown:top-[18px] peer-placeholder-shown:text-[15px] peer-focus:top-2 peer-focus:text-[11px] peer-focus:text-[#111111] pointer-events-none"
              >
                Mã bảo mật (NK-...) hoặc Mã đơn hàng* (VD: AD-114)
              </label>
            </div>

            {/* Input 2: Email or Phone */}
            <div className="relative">
              <input
                id="nike-order-contact"
                type="text"
                value={contactInput}
                onChange={(e) => setContactInput(e.target.value)}
                placeholder=" "
                required
                className="peer w-full h-[56px] px-4 pt-5 pb-1.5 text-[15px] font-medium text-[#111111] bg-white border border-[#707072] rounded-[8px] focus:outline-none focus:border-[#111111] focus:ring-1 focus:ring-[#111111] transition"
              />
              <label
                htmlFor="nike-order-contact"
                className="absolute left-4 top-2 text-[11px] font-medium text-[#707072] transition-all peer-placeholder-shown:top-[18px] peer-placeholder-shown:text-[15px] peer-focus:top-2 peer-focus:text-[11px] peer-focus:text-[#111111] pointer-events-none"
              >
                Email hoặc Số điện thoại đặt hàng*
              </label>
            </div>

            <button
              type="submit"
              disabled={isSubmittingLookup}
              className="w-full h-[54px] rounded-full bg-[#111111] hover:bg-[#333333] disabled:opacity-60 text-white font-bold text-[15px] tracking-wide transition flex items-center justify-center gap-2 cursor-pointer mt-2"
            >
              {isSubmittingLookup ? (
                <>
                  <Loader2 size={18} className="animate-spin" />
                  <span>Đang tra cứu...</span>
                </>
              ) : (
                <span>Tra cứu đơn hàng</span>
              )}
            </button>
          </form>

          {/* Member Sign-in / Order History Link */}
          <div className="mt-8 pt-6 border-t border-[#E5E5E5] text-center">
            {!token ? (
              <p className="text-[14px] text-[#707072]">
                Bạn đã có tài khoản Nike Member?{" "}
                <Link
                  to={path.signInPage}
                  className="text-[#111111] font-bold underline hover:opacity-75 transition"
                >
                  Đăng nhập
                </Link>{" "}
                để xem toàn bộ lịch sử đơn hàng.
              </p>
            ) : (
              <div className="flex items-center justify-between bg-[#F5F5F5] px-4 py-3 rounded-[8px]">
                <span className="text-[13px] text-[#707072]">
                  Bạn đang đăng nhập tài khoản Member
                </span>
                <Link
                  to={path.orderhistory}
                  className="text-[13px] font-bold text-[#111111] underline hover:opacity-75 inline-flex items-center gap-1"
                >
                  Lịch sử đơn hàng <ChevronRight size={14} />
                </Link>
              </div>
            )}
          </div>

          {/* Recent Orders on This Device (1-Click Lookup) */}
          {recentOrders.length > 0 && (
            <div className="mt-10 pt-8 border-t border-[#E5E5E5]">
              <div className="flex items-center justify-between mb-4">
                <div>
                  <h2 className="text-[13px] font-bold uppercase tracking-wider text-[#111111]">
                    Đơn hàng gần đây trên thiết bị này
                  </h2>
                  <p className="text-[12px] text-[#707072] mt-0.5">
                    Chạm để xem ngay không cần nhập lại thông tin
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleClearRecentOrders}
                  className="text-[12px] text-[#707072] hover:text-[#111111] flex items-center gap-1 transition"
                  title="Xóa danh sách lưu trên thiết bị này"
                >
                  <Trash2 size={13} />
                  <span>Xóa</span>
                </button>
              </div>

              <div className="space-y-3">
                {recentOrders.map((item, idx) => (
                  <div
                    key={item.orderId || idx}
                    onClick={() => {
                      const code = item.orderId || item.orderCode;
                      const contact = item.email || item.phone;
                      const ref = item.checkoutRef || "";
                      setOrderCodeInput(ref || item.orderCode || `AD-${item.orderId}`);
                      setContactInput(contact);
                      handleLookupSubmit(null, String(code), String(contact), ref);
                    }}
                    className="group border border-[#E5E5E5] hover:border-[#111111] rounded-[8px] p-3.5 flex items-center gap-3.5 cursor-pointer transition bg-white"
                  >
                    <div className="w-14 h-14 bg-[#F5F5F5] border border-[#E5E5E5] rounded-[4px] flex-shrink-0 overflow-hidden">
                      <img
                        src={item.firstItemImage || FALLBACK_SHOE_IMG}
                        alt={item.firstItemName}
                        className="w-full h-full object-contain"
                        onError={(e) => {
                          e.currentTarget.src = FALLBACK_SHOE_IMG;
                        }}
                      />
                    </div>

                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-[14px] text-[#111111]">
                          #{item.orderCode || `AD-${item.orderId}`}
                        </span>
                        <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-[#F5F5F5] text-[#707072] border border-[#E5E5E5]">
                          {item.isGuest ? "Guest" : "Member"}
                        </span>
                      </div>
                      <p className="text-[12px] text-[#707072] truncate mt-0.5">
                        {item.firstItemName}{" "}
                        {item.itemCount > 1 ? `(+${item.itemCount - 1} SP khác)` : ""}
                      </p>
                      <p className="text-[12px] font-semibold text-[#111111] mt-0.5">
                        {formatVnd(item.total)} •{" "}
                        <span className="font-normal text-[#707072]">
                          {item.orderDate}
                        </span>
                      </p>
                    </div>

                    <ChevronRight
                      size={18}
                      className="text-[#707072] group-hover:text-[#111111] group-hover:translate-x-0.5 transition"
                    />
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    );
  }

  // ============================================================================
  // 9. STATE 2: OFFICIAL NIKE ORDER STATUS & SHIPMENT DETAIL VIEW
  // ============================================================================
  const order = activeOrder;
  const rawStatus = String(order.status || "CONFIRMED").toUpperCase();
  const isCancelled =
    rawStatus === "CANCELLED" || rawStatus === "CANCELED" || rawStatus === "EXPIRED";
  const isGuestOrder =
    order.customer_id === null || order.customer_id === undefined;
  const isOwnerLoggedIn =
    Boolean(token) &&
    !isGuestOrder &&
    (!user?.id || String(order?.customer_id) === String(user?.id));
  const effectiveGuestCheckoutRef =
    verifiedCheckoutRef || order.checkout_ref || autoVerifiedCheckoutRef || "";
  const canGuestManage =
    isGuestOrder &&
    (order.can_guest_manage === true || Boolean(effectiveGuestCheckoutRef));
  const canManageOrder = isOwnerLoggedIn || canGuestManage;

  const canCancel = [
    "PLACED",
    "PENDING",
    "PENDING_PAYMENT",
    "CONFIRMED",
    "PROCESSING",
    "PACKED",
  ].includes(rawStatus);
  const isShipping = ["SHIPPED", "IN_TRANSIT"].includes(rawStatus);
  const returnWindowExpired = (() => {
    const refRaw = order?.delivered_at || order?.updated_at || order?.created_at;
    if (!refRaw) return false;
    const refMs = new Date(refRaw).getTime();
    if (Number.isNaN(refMs)) return false;
    return Date.now() - refMs > 14 * 86400 * 1000;
  })();

  const orderCodeDisplay = order.order_code || `AD-${order.id}`;
  const trackingNumber =
    order.tracking_number || `GHN${String(order.id).padStart(6, "0")}VN`;
  const carrierName = order.carrier || "GHN Express";

  // Format Shipping Address
  let addressText = "Địa chỉ nhận hàng đã xác nhận";
  let receiverName = "Quý khách";
  let receiverPhone = "—";

  if (order.shipping_address) {
    if (typeof order.shipping_address === "object") {
      const a = order.shipping_address;
      receiverName = a.receiver_name || a.name || receiverName;
      receiverPhone = a.phone || receiverPhone;
      addressText = [
        a.address_line || a.line1 || a.street,
        a.ward_name || a.ward,
        a.district_name || a.district,
        a.province_name || a.province || a.city,
      ]
        .filter(Boolean)
        .join(", ");
    } else if (typeof order.shipping_address === "string") {
      addressText = order.shipping_address;
    }
  }

  const paymentMethodLabel =
    order.payment_method === "CARD"
      ? "Thẻ quốc tế (Stripe)"
      : "Thanh toán khi nhận hàng (COD)";

  const payableAmount =
    order.payable_minor !== undefined
      ? Number(order.payable_minor)
      : Number(order.total_amount || 0);

  const subtotalAmount =
    order.subtotal_minor !== undefined
      ? Number(order.subtotal_minor)
      : payableAmount;

  const discountAmount = Number(order.discount_minor || 0);
  const loyaltyDiscountAmount = Number(order.loyalty_discount_minor || 0);
  const shippingFeeAmount = Number(order.shipping_fee_minor || 0);
  const pointsUsed = Number(order.loyalty_points_used || 0);

  // Status mapping in official Nike visual style with dynamic phase theme & live messages
  const getNikeStatusConfig = (status) => {
    switch (status) {
      case "PENDING_PAYMENT":
      case "PLACED":
      case "PENDING":
        return {
          label: "Đang chờ xác nhận",
          dotColor: "bg-amber-500",
          badgeBg: "bg-amber-50 text-amber-800 border-amber-200",
          stepIndex: 1,
          liveMessage: "Hệ thống Nike đã ghi nhận đơn hàng. Đang chuẩn bị chuyển tiếp dữ liệu xử lý tới kho tổng.",
          themeColor: "neutral",
        };
      case "CONFIRMED":
      case "PROCESSING":
        return {
          label: "Đã xác nhận đơn hàng",
          dotColor: "bg-[#007D48]",
          badgeBg: "bg-emerald-50 text-[#007D48] border-emerald-200",
          stepIndex: 2,
          liveMessage: "Đơn hàng đã được xác nhận thành công. Kho tổng Nike đang chuẩn bị kiện hàng và kiểm tra size sản phẩm.",
          themeColor: "amber",
        };
      case "PACKED":
        return {
          label: "Đang đóng gói tại kho",
          dotColor: "bg-[#D97706]",
          badgeBg: "bg-amber-50 text-amber-900 border-amber-200",
          stepIndex: 2,
          liveMessage: "Kiện hàng đã hoàn tất đóng hộp tiêu chuẩn Nike, dán tem vận đơn và sẵn sàng chờ bưu tá GHN đến lấy.",
          themeColor: "amber",
        };
      case "SHIPPED":
      case "IN_TRANSIT":
        return {
          label: "Đang vận chuyển",
          dotColor: "bg-[#2563EB]",
          badgeBg: "bg-blue-50 text-blue-700 border-blue-200",
          stepIndex: 3,
          liveMessage: `Bưu kiện đã được bàn giao cho GHN Express (Mã vận đơn: ${trackingNumber}) và đang trên đường giao tới bạn.`,
          themeColor: "blue",
        };
      case "DELIVERED":
        return {
          label: "Đã giao hàng thành công",
          dotColor: "bg-[#007D48]",
          badgeBg: "bg-emerald-50 text-[#007D48] border-emerald-200",
          stepIndex: 4,
          liveMessage: "Kiện hàng đã được giao tận tay bạn. Chúc bạn có những sải bước tuyệt vời cùng đôi giày Nike mới!",
          themeColor: "emerald",
        };
      case "CANCELLED":
      case "CANCELED":
      case "EXPIRED":
        return {
          label: "Đã hủy đơn hàng",
          dotColor: "bg-[#D30005]",
          badgeBg: "bg-[#FFF5F5] text-[#D30005] border-[#F5C2C7]",
          stepIndex: 0,
          liveMessage: "Đơn hàng này đã được hủy. Chuỗi bồi hoàn tự động (Saga Compensation) đang được thực thi.",
          themeColor: "red",
        };
      case "FINALIZING":
        return {
          label: "Đang xử lý đơn hàng",
          dotColor: "bg-blue-500",
          badgeBg: "bg-blue-50 text-blue-800 border-blue-200",
          stepIndex: 1,
          liveMessage: "Đơn hàng đang trong giai đoạn hoàn tất xác nhận kho.",
          themeColor: "neutral",
        };
      default:
        return {
          label: "Đang xử lý",
          dotColor: "bg-[#111111]",
          badgeBg: "bg-[#F5F5F5] text-[#111111] border-[#E5E5E5]",
          stepIndex: 1,
          liveMessage: "Hệ thống đang đồng bộ dữ liệu trạng thái đơn hàng.",
          themeColor: "neutral",
        };
    }
  };

  const statusConfig = getNikeStatusConfig(rawStatus);

  const formattedExpectedDelivery = order.expected_delivery_at
    ? new Date(order.expected_delivery_at).toLocaleDateString("vi-VN", {
        weekday: "long",
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
      })
    : "Dự kiến 2 – 4 ngày làm việc";

  // 4-Step Nike Kinetic Progress Pipeline with specialized dev icons & phase styling
  const steps = [
    {
      key: "ORDERED",
      stepNum: 1,
      label: "Đã đặt hàng",
      sub: order.created_at
        ? new Date(order.created_at).toLocaleString("vi-VN", {
            day: "2-digit",
            month: "2-digit",
            hour: "2-digit",
            minute: "2-digit",
          })
        : "Đã tiếp nhận",
      Icon: ShoppingBag,
      isCompleted: !isCancelled && statusConfig.stepIndex > 1,
      isActive: !isCancelled && statusConfig.stepIndex === 1,
      activeColor: "bg-[#111111] text-white border-[#111111]",
      pulseColor: "bg-black/20",
      badgeText: "Đã tiếp nhận",
      badgeStyle: "bg-[#111111] text-white",
    },
    {
      key: "PREPARING",
      stepNum: 2,
      label: rawStatus === "PACKED" ? "Đã đóng gói" : "Đang chuẩn bị",
      sub: order.confirmed_at
        ? new Date(order.confirmed_at).toLocaleString("vi-VN", {
            day: "2-digit",
            month: "2-digit",
            hour: "2-digit",
            minute: "2-digit",
          })
        : rawStatus === "PACKED"
        ? "Chờ bưu tá GHN"
        : "Soạn hàng & đóng hộp",
      Icon: PackageCheck,
      isCompleted: !isCancelled && statusConfig.stepIndex > 2,
      isActive: !isCancelled && statusConfig.stepIndex === 2,
      activeColor: "bg-[#D97706] text-white border-[#D97706]",
      pulseColor: "bg-amber-400/35",
      badgeText: rawStatus === "PACKED" ? "Đã đóng gói" : "Đang đóng gói",
      badgeStyle: "bg-amber-100 text-amber-900 border border-amber-300",
    },
    {
      key: "SHIPPED",
      stepNum: 3,
      label: "Đang vận chuyển",
      sub: order.shipped_at
        ? new Date(order.shipped_at).toLocaleString("vi-VN", {
            day: "2-digit",
            month: "2-digit",
            hour: "2-digit",
            minute: "2-digit",
          })
        : carrierName,
      Icon: Truck,
      isCompleted: !isCancelled && statusConfig.stepIndex > 3,
      isActive: !isCancelled && statusConfig.stepIndex === 3,
      activeColor: "bg-[#2563EB] text-white border-[#2563EB]",
      pulseColor: "bg-blue-400/35",
      badgeText: "Đang trên đường",
      badgeStyle: "bg-blue-100 text-blue-900 border border-blue-300",
    },
    {
      key: "DELIVERED",
      stepNum: 4,
      label: "Giao thành công",
      sub: order.delivered_at
        ? new Date(order.delivered_at).toLocaleString("vi-VN", {
            day: "2-digit",
            month: "2-digit",
            hour: "2-digit",
            minute: "2-digit",
          })
        : "Nhận hàng",
      Icon: Home,
      isCompleted: !isCancelled && statusConfig.stepIndex >= 4,
      isActive: !isCancelled && statusConfig.stepIndex === 4,
      activeColor: "bg-[#007D48] text-white border-[#007D48]",
      pulseColor: "bg-emerald-400/35",
      badgeText: "Hoàn tất",
      badgeStyle: "bg-emerald-100 text-emerald-900 border border-emerald-300",
    },
  ];

  const progressWidthPercent = isCancelled
    ? 0
    : statusConfig.stepIndex === 1
    ? 14
    : statusConfig.stepIndex === 2
    ? 44
    : statusConfig.stepIndex === 3
    ? 74
    : 100;

  return (
    <div className="min-h-screen bg-[#F5F5F5] text-[#111111] py-8 sm:py-12">
      <div className="max-w-[1200px] mx-auto px-4 sm:px-8">
        {/* =====================================================================
            TOP UTILITY NAVIGATION BAR
           ===================================================================== */}
        <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={() => {
                setForceLookupMode(true);
                setManualOrderData(null);
                navigate(path.ordertracking);
              }}
              className="inline-flex items-center gap-2 text-[13px] font-bold text-[#111111] hover:text-[#707072] transition cursor-pointer"
            >
              <ArrowLeft size={16} />
              <span>Tra cứu đơn hàng khác</span>
            </button>

            {token && (
              <>
                <span className="text-[#CCCCCC]">|</span>
                <Link
                  to={path.orderhistory}
                  className="text-[13px] font-medium text-[#707072] hover:text-[#111111] transition"
                >
                  Lịch sử đơn hàng của tôi
                </Link>
              </>
            )}
          </div>

          <div className="text-[12px] text-[#707072]">
            Hỗ trợ trực tuyến:{" "}
            <strong className="text-[#111111]">1900 633 088</strong>
          </div>
        </div>

        {/* =====================================================================
            CONTEXTUAL BANNER FOR MEMBER CROSS-LOOKUP OR GUEST CONVERSION
           ===================================================================== */}
        {!token && !isGuestOrder && (
          <div className="bg-white border border-[#E5E5E5] px-5 py-3.5 mb-6 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-3 text-[13px]">
              <UserCheck size={18} className="text-[#111111] flex-shrink-0" />
              <span>
                Đơn hàng này thuộc tài khoản <strong>Nike Member</strong> (
                {order.contact_email}). Bạn đang xem ở chế độ Tra cứu nhanh.
              </span>
            </div>
            <Link
              to={path.signInPage}
              className="text-[12px] font-bold uppercase tracking-wider text-[#111111] underline hover:opacity-75 whitespace-nowrap"
            >
              Đăng nhập ngay &rarr;
            </Link>
          </div>
        )}

        {!token && isGuestOrder && (
          <div className="relative rounded-[16px] p-[1.5px] overflow-hidden mb-6 bg-[#E5E5E5] shadow-[0_4px_25px_rgba(0,0,0,0.03)]">
            <style>{`
              @keyframes borderBeamSpin {
                0% { transform: rotate(0deg); }
                100% { transform: rotate(360deg); }
              }
            `}</style>
            {/* 1. Animated Border Beam */}
            <div
              className="absolute -inset-[150%] z-0 pointer-events-none opacity-85"
              style={{
                background:
                  "conic-gradient(from 0deg at 50% 50%, transparent 0deg, transparent 280deg, rgba(17,17,17,0.7) 320deg, #007D48 345deg, #2563EB 358deg, transparent 360deg)",
                animation: "borderBeamSpin 6s linear infinite",
              }}
            />
            {/* 2. Main Card Body */}
            <div className="relative z-10 bg-white rounded-[14.5px] px-6 py-4.5 overflow-hidden flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-[#111111]">
              {/* Faint Nike Swoosh in background */}
              <div className="absolute -right-8 -bottom-8 pointer-events-none select-none opacity-[0.032] transform -rotate-12">
                <svg
                  aria-hidden="true"
                  viewBox="0 0 24 24"
                  role="img"
                  width="200px"
                  height="200px"
                  fill="#111111"
                >
                  <path
                    fillRule="evenodd"
                    clipRule="evenodd"
                    d="M21 8.719L7.836 14.303C6.74 14.768 5.818 15 5.075 15c-.836 0-1.445-.295-1.819-.884-.485-.76-.273-1.982.559-3.272.494-.754 1.122-1.446 1.734-2.108-.144.234-1.415 2.349-.025 3.345.275.2.666.298 1.147.298.386 0 .829-.063 1.316-.19L21 8.719z"
                  />
                </svg>
              </div>

              <div className="flex items-center gap-3.5 text-[13px] relative z-10">
                <div className="w-8 h-8 rounded-full bg-emerald-50 text-[#007D48] border border-emerald-200/80 flex items-center justify-center flex-shrink-0 shadow-2xs">
                  <Sparkles size={16} />
                </div>
                <div>
                  <div className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-[0.14em] text-[#707072] mb-0.5">
                    <span>Nike Member // Digital Pass</span>
                    <span className="w-1.5 h-1.5 rounded-full bg-[#007D48] animate-pulse" />
                  </div>
                  <span className="text-[#707072] leading-relaxed">
                    Đơn hàng <strong className="text-[#111111]">Khách vãng lai (Guest Checkout)</strong>. Tạo tài
                    khoản với email{" "}
                    <span className="font-semibold text-[#111111] underline">{order.contact_email}</span> để tích
                    lũy điểm thưởng và nhận đặc quyền miễn phí vận chuyển cho lần mua tiếp theo.
                  </span>
                </div>
              </div>

              <Link
                to={path.signUpPage}
                className="relative z-10 h-[38px] px-5 rounded-full bg-[#111111] hover:bg-[#333333] text-white font-bold text-[12px] uppercase tracking-wider transition flex items-center justify-center whitespace-nowrap shadow-xs cursor-pointer"
              >
                Tham gia Nike Member &rarr;
              </Link>
            </div>
          </div>
        )}

        {/* =====================================================================
            HERO ORDER STATUS & PROGRESS TRACKER CARD
           ===================================================================== */}
        <div className="bg-white border border-[#E5E5E5] p-6 sm:p-8 mb-8 shadow-sm">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-6 pb-6 border-b border-[#E5E5E5]">
            <div>
              <div className="flex flex-wrap items-center gap-2.5 mb-2">
                <span
                  className={`inline-flex items-center gap-2 px-3 py-1 text-[11px] font-bold uppercase tracking-wider border ${statusConfig.badgeBg}`}
                >
                  <span
                    className={`w-2 h-2 rounded-full ${statusConfig.dotColor}`}
                  />
                  {statusConfig.label}
                </span>

                <span className="px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wider bg-[#F5F5F5] text-[#707072] border border-[#E5E5E5]">
                  {isGuestOrder ? "Guest Checkout" : "Nike Member"}
                </span>
              </div>

              <h1 className="text-[24px] sm:text-[30px] font-black uppercase tracking-tight text-[#111111]">
                Đơn hàng #{orderCodeDisplay}
              </h1>

              <p className="text-[13px] text-[#707072] mt-1">
                Ngày đặt:{" "}
                <span className="text-[#111111] font-medium">
                  {order.created_at
                    ? new Date(order.created_at).toLocaleString("vi-VN")
                    : "—"}
                </span>{" "}
                • Thanh toán:{" "}
                <span className="text-[#111111] font-medium">
                  {paymentMethodLabel}
                </span>
              </p>
            </div>

            {/* Action Buttons */}
            <div className="flex items-center gap-3">
              {canCancel && canManageOrder && (
                <button
                  type="button"
                  onClick={() => setIsCancelModalOpen(true)}
                  className="h-[42px] px-5 rounded-full border border-[#111111] bg-white hover:bg-[#111111] text-[#111111] hover:text-white text-[13px] font-bold transition flex items-center gap-2 cursor-pointer"
                >
                  <XCircle size={15} />
                  <span>Hủy đơn hàng</span>
                </button>
              )}

              {canCancel && !canManageOrder && (
                <Tooltip
                  title={
                    isGuestOrder
                      ? "Vui lòng nhập Mã bảo mật đơn hàng (NK-...) bên dưới để mở khóa chức năng hủy đơn"
                      : "Đơn hàng thuộc tài khoản thành viên — vui lòng đăng nhập để hủy đơn"
                  }
                >
                  <span className="inline-block">
                    <button
                      type="button"
                      disabled
                      className="h-[42px] px-5 rounded-full border border-[#E5E7EB] bg-[#F3F4F6] text-[#9CA3AF] text-[13px] font-bold flex items-center gap-2 cursor-not-allowed select-none"
                    >
                      <Lock size={14} />
                      <span>Hủy đơn hàng</span>
                    </button>
                  </span>
                </Tooltip>
              )}

              {isShipping && (
                <Tooltip title="Bạn không thể hủy đơn đang giao">
                  <span className="inline-block">
                    <button
                      type="button"
                      disabled
                      className="h-[42px] px-5 rounded-full border border-[#E5E7EB] bg-[#F3F4F6] text-[#9CA3AF] text-[13px] font-bold flex items-center gap-2 cursor-not-allowed select-none"
                    >
                      <XCircle size={15} />
                      <span>Hủy đơn hàng</span>
                    </button>
                  </span>
                </Tooltip>
              )}

              <button
                type="button"
                onClick={() => {
                  const contact =
                    verifiedContact ||
                    autoVerifiedContact ||
                    (!order.pii_masked ? order.contact_email : "");
                  if (isOwnerLoggedIn && canAutoFetch) {
                    refetch();
                  } else if (contact) {
                    handleLookupSubmit(
                      null,
                      String(order.id),
                      String(contact),
                      effectiveGuestCheckoutRef
                    );
                  } else if (canAutoFetch) {
                    refetch();
                  }
                }}
                className="h-[42px] px-4 rounded-full border border-[#E5E5E5] hover:border-[#111111] bg-white text-[#111111] text-[13px] font-medium transition flex items-center gap-1.5 cursor-pointer"
                title="Làm mới trạng thái đơn hàng"
              >
                <RefreshCw size={14} />
                <span className="hidden sm:inline">Làm mới</span>
              </button>
            </div>
          </div>

          {/* Guest Security Unlock / Member Login Guard Banner */}
          {!canManageOrder && (
            <div className="mt-5 rounded-[10px] border border-amber-200 bg-amber-50/70 px-4 py-3.5">
              {isGuestOrder ? (
                <form
                  onSubmit={handleUnlockGuestOrder}
                  className="flex flex-col md:flex-row md:items-center justify-between gap-3"
                >
                  <div className="flex items-start gap-2.5">
                    <Lock size={16} className="text-amber-700 flex-shrink-0 mt-0.5" />
                    <div className="text-[13px]">
                      <p className="font-bold text-[#111111]">
                        Đang xem ở chế độ chỉ đọc (thông tin cá nhân đã được ẩn)
                      </p>
                      <p className="text-[#707072] text-[12px] mt-0.5">
                        Để xem đầy đủ thông tin, hủy đơn hoặc gửi yêu cầu đổi trả, vui lòng nhập{" "}
                        <span className="font-semibold text-[#111111]">
                          Mã bảo mật đơn hàng (NK-...)
                        </span>{" "}
                        đã cấp khi đặt hàng.
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 flex-shrink-0">
                    <input
                      type="text"
                      value={unlockSecurityInput}
                      onChange={(e) => setUnlockSecurityInput(e.target.value)}
                      placeholder="VD: NK-8F3A-9C2D-4B1E"
                      className="h-[38px] w-[200px] px-3 rounded-full border border-[#CCCCCC] bg-white text-[12px] font-mono font-semibold text-[#111111] focus:outline-none focus:border-[#111111]"
                    />
                    <button
                      type="submit"
                      disabled={isUnlocking}
                      className="h-[38px] px-4 rounded-full bg-[#111111] hover:bg-[#333333] disabled:opacity-60 text-white text-[12px] font-bold transition flex items-center gap-1.5 cursor-pointer"
                    >
                      {isUnlocking ? (
                        <Loader2 size={14} className="animate-spin" />
                      ) : (
                        <KeyRound size={14} />
                      )}
                      <span>Mở khóa</span>
                    </button>
                  </div>
                </form>
              ) : (
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-start gap-2.5">
                    <Lock size={16} className="text-amber-700 flex-shrink-0 mt-0.5" />
                    <div className="text-[13px]">
                      <p className="font-bold text-[#111111]">
                        Đơn hàng thuộc tài khoản Nike Member
                      </p>
                      <p className="text-[#707072] text-[12px] mt-0.5">
                        Thông tin cá nhân đã được ẩn và thao tác hủy / đổi trả bị khóa. Vui lòng đăng nhập đúng tài khoản đã đặt hàng để quản lý đơn.
                      </p>
                    </div>
                  </div>
                  <Link
                    to={path.signInPage}
                    className="h-[38px] px-4 rounded-full bg-[#111111] hover:bg-[#333333] text-white text-[12px] font-bold transition inline-flex items-center justify-center gap-1.5 flex-shrink-0"
                  >
                    <span>Đăng nhập ngay</span>
                    <ChevronRight size={14} />
                  </Link>
                </div>
              )}
            </div>
          )}

          {isGuestOrder && canGuestManage && effectiveGuestCheckoutRef && (
            <div className="mt-4 inline-flex items-center gap-2 rounded-full border border-[#E5E5E5] bg-[#FAFAFA] px-3.5 py-1.5 text-[12px] text-[#707072]">
              <ShieldCheck size={14} className="text-[#007D48]" />
              <span>Mã bảo mật:</span>
              <span className="font-mono font-bold text-[#111111]">
                {effectiveGuestCheckoutRef}
              </span>
              <button
                type="button"
                onClick={() => handleCopyText(effectiveGuestCheckoutRef, "mã bảo mật đơn hàng")}
                className="text-[#111111] hover:opacity-70 transition cursor-pointer"
                title="Sao chép mã bảo mật"
              >
                <Copy size={13} />
              </button>
            </div>
          )}

          {/* Cancelled Order Alert */}
          {isCancelled ? (
            <div className="pt-6">
              <div className="bg-[#FFF5F5] border border-[#F5C2C7] p-5 rounded-[12px]">
                <div className="flex items-start gap-3">
                  <XCircle
                    size={22}
                    className="text-[#D30005] flex-shrink-0 mt-0.5"
                  />
                  <div className="space-y-1">
                    <h3 className="text-[15px] font-bold uppercase text-[#D30005]">
                      Đơn hàng đã được hủy &amp; Kích hoạt bồi hoàn
                    </h3>
                    <p className="text-[13px] text-[#111111]">
                      Lý do hủy:{" "}
                      <strong>
                        {order.cancel_reason || "Khách hàng yêu cầu hủy đơn hàng"}
                      </strong>
                    </p>
                    <p className="text-[12px] text-[#707072] leading-relaxed">
                      {order.payment_method === "CARD"
                        ? "Khoản thanh toán qua thẻ Stripe đã được lệnh hoàn tiền tự động (REFUNDED) về thẻ của bạn trong 1–5 ngày làm việc."
                        : "Đơn hàng COD đã được hủy trên hệ thống GHN Express, bạn không cần thanh toán khi có cuộc gọi giao hàng."}
                    </p>
                  </div>
                </div>
              </div>
            </div>
          ) : (
            /* Kinetic Nike Delivery Journey Experience with Dev Icons & Dynamic Palette */
            <div className="pt-7">
              {/* CSS Keyframes for shimmer track and micro-animations */}
              <style>{`
                @keyframes nikeTrackShimmer {
                  0% { background-position: 200% 0; }
                  100% { background-position: -200% 0; }
                }
                .nike-shimmer-bar {
                  background: linear-gradient(90deg, #007D48 0%, #2563EB 50%, #007D48 100%);
                  background-size: 200% 100%;
                  animation: nikeTrackShimmer 2.8s linear infinite;
                }
              `}</style>

              {/* Dynamic Live Status Callout Banner */}
              <div
                className={`p-4 rounded-[12px] border flex items-center gap-3.5 mb-6 transition-all duration-300 ${
                  statusConfig.themeColor === "amber"
                    ? "bg-amber-50/90 border-amber-200 text-amber-950"
                    : statusConfig.themeColor === "blue"
                    ? "bg-blue-50/90 border-blue-200 text-blue-950"
                    : statusConfig.themeColor === "emerald"
                    ? "bg-emerald-50/90 border-emerald-200 text-emerald-950"
                    : "bg-[#F7F7F7] border-[#E5E5E5] text-[#111111]"
                }`}
              >
                <div
                  className={`w-9 h-9 rounded-full flex items-center justify-center flex-shrink-0 shadow-sm ${
                    statusConfig.themeColor === "amber"
                      ? "bg-[#D97706] text-white"
                      : statusConfig.themeColor === "blue"
                      ? "bg-[#2563EB] text-white"
                      : statusConfig.themeColor === "emerald"
                      ? "bg-[#007D48] text-white"
                      : "bg-[#111111] text-white"
                  }`}
                >
                  {statusConfig.stepIndex === 1 && <ShoppingBag size={18} strokeWidth={2.2} />}
                  {statusConfig.stepIndex === 2 && <PackageCheck size={18} strokeWidth={2.2} />}
                  {statusConfig.stepIndex === 3 && (
                    <Truck size={18} strokeWidth={2.2} className="animate-pulse" />
                  )}
                  {statusConfig.stepIndex === 4 && <Sparkles size={18} strokeWidth={2.2} />}
                </div>

                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-[11px] font-bold uppercase tracking-wider opacity-75">
                      Cập nhật trực tiếp:
                    </span>
                    <span className="inline-block w-2 h-2 rounded-full bg-current animate-ping" />
                  </div>
                  <p className="text-[13px] sm:text-[14px] font-medium leading-snug mt-0.5">
                    {statusConfig.liveMessage}
                  </p>
                </div>
              </div>

              {/* Expected Delivery & Carrier Header */}
              <div className="flex flex-wrap items-center justify-between gap-2 mb-8">
                <div className="flex items-center gap-2">
                  <Truck size={18} className="text-[#111111]" />
                  <span className="text-[14px] font-bold uppercase tracking-wide text-[#111111]">
                    Dự kiến giao hàng:
                  </span>
                  <span className="text-[14px] font-semibold text-[#007D48]">
                    {formattedExpectedDelivery}
                  </span>
                </div>
                <span className="text-[12px] text-[#707072]">
                  Đơn vị vận chuyển:{" "}
                  <strong className="text-[#111111]">{carrierName}</strong>
                </span>
              </div>

              {/* The 4-Milestone Interactive Kinetic Pipeline */}
              <div className="grid grid-cols-4 gap-2 relative mt-4">
                {/* Background Connecting Rail */}
                <div className="absolute top-[22px] sm:top-[26px] left-[10%] right-[10%] h-[3px] bg-[#E5E5E5] rounded-full z-0" />
                {/* Active Dynamic Shimmer Rail */}
                <div
                  className="absolute top-[22px] sm:top-[26px] left-[10%] h-[3px] rounded-full transition-all duration-700 z-0 nike-shimmer-bar"
                  style={{
                    width: `${Math.min(80, (progressWidthPercent * 80) / 100)}%`,
                  }}
                />

                {steps.map((st) => (
                  <div
                    key={st.key}
                    className="flex flex-col items-center text-center relative z-10"
                  >
                    {/* Icon Container with State-driven Styles & Ping Rings */}
                    <div className="relative">
                      {st.isActive && (
                        <>
                          <span
                            className={`absolute -inset-1.5 sm:-inset-2 rounded-full ${st.pulseColor} animate-ping opacity-70 pointer-events-none`}
                          />
                          <span
                            className={`absolute -inset-1 rounded-full ${st.pulseColor} opacity-40 pointer-events-none`}
                          />
                        </>
                      )}

                      <div
                        className={`w-11 h-11 sm:w-13 sm:h-13 rounded-full flex items-center justify-center transition-all duration-300 relative shadow-sm ${
                          st.isCompleted
                            ? "bg-[#007D48] text-white"
                            : st.isActive
                            ? `${st.activeColor} shadow-md scale-105`
                            : "bg-[#FAFAFA] border border-[#E5E5E5] text-[#9E9E9E]"
                        }`}
                      >
                        {st.key === "SHIPPED" && st.isActive ? (
                          <st.Icon
                            size={22}
                            strokeWidth={2.2}
                            className="animate-[bounce_2s_infinite]"
                          />
                        ) : st.key === "PREPARING" && st.isActive ? (
                          <st.Icon
                            size={22}
                            strokeWidth={2.2}
                            className="animate-pulse"
                          />
                        ) : (
                          <st.Icon
                            size={st.isActive || st.isCompleted ? 20 : 18}
                            strokeWidth={st.isActive || st.isCompleted ? 2.2 : 1.8}
                            className={!st.isCompleted && !st.isActive ? "opacity-60" : ""}
                          />
                        )}

                        {/* Checkmark corner badge when completed */}
                        {st.isCompleted && (
                          <span className="absolute -top-1 -right-1 w-4 h-4 sm:w-4.5 sm:h-4.5 rounded-full bg-[#007D48] text-white border-2 border-white flex items-center justify-center shadow-sm">
                            <Check size={10} strokeWidth={3.5} />
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Step Name */}
                    <span
                      className={`text-[12px] sm:text-[13px] mt-2.5 transition-colors ${
                        st.isCompleted || st.isActive
                          ? "font-bold text-[#111111]"
                          : "font-medium text-[#707072]"
                      }`}
                    >
                      {st.label}
                    </span>

                    {/* Live Processing Sub-badge for Active Step */}
                    {st.isActive && (
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 mt-1 rounded-full text-[9px] font-bold uppercase tracking-wider shadow-xs ${st.badgeStyle}`}
                      >
                        <span className="w-1.5 h-1.5 rounded-full bg-current animate-pulse" />
                        {st.badgeText}
                      </span>
                    )}

                    {/* Subtext info */}
                    <span className="text-[10px] sm:text-[11px] text-[#707072] hidden sm:block mt-0.5 line-clamp-1">
                      {st.sub}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* =====================================================================
            MAIN 2-COLUMN ASYMMETRIC NIKE GRID (LEFT 7 COLS / RIGHT 5 COLS)
           ===================================================================== */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          {/* LEFT COLUMN: SHIPMENT, ADDRESS, AUDIT LOG */}
          <div className="lg:col-span-7 space-y-6">
            {/* Card 1: GHN Express Tracking & Carrier */}
            <div className="bg-white border border-[#E5E5E5] p-6 shadow-sm">
              <div className="flex items-center justify-between pb-4 mb-4 border-b border-[#E5E5E5]">
                <h2 className="text-[15px] font-bold uppercase tracking-wide text-[#111111] flex items-center gap-2">
                  <Truck size={18} />
                  Thông tin bưu kiện &amp; Mã vận đơn
                </h2>
                <a
                  href={`https://donhang.ghn.vn/?order_code=${trackingNumber}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-[12px] font-bold text-[#111111] underline hover:opacity-75 inline-flex items-center gap-1"
                >
                  Tra cứu trên GHN <ExternalLink size={12} />
                </a>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="bg-[#FAFAFA] border border-[#E5E5E5] p-4">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-[#707072] mb-1">
                    Mã vận đơn ({carrierName})
                  </p>
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono font-bold text-[15px] text-[#111111]">
                      {trackingNumber}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleCopyText(trackingNumber, "mã vận đơn")}
                      className="px-2.5 py-1 bg-white border border-[#E5E5E5] hover:border-[#111111] text-[11px] font-semibold text-[#111111] transition inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Copy size={12} />
                      <span>Sao chép</span>
                    </button>
                  </div>
                </div>

                <div className="bg-[#FAFAFA] border border-[#E5E5E5] p-4">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-[#707072] mb-1">
                    Trạng thái kho vận
                  </p>
                  <p className="font-bold text-[14px] text-[#111111]">
                    {order.shipment_status && order.shipment_status !== "NONE"
                      ? order.shipment_status
                      : isCancelled
                      ? "CANCELLED"
                      : "READY_TO_PICK (Chờ lấy hàng)"}
                  </p>
                </div>
              </div>
            </div>

            {/* Card 2: Recipient Address & Payment Details */}
            <div className="bg-white border border-[#E5E5E5] p-6 shadow-sm">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <div>
                  <h3 className="text-[14px] font-bold uppercase tracking-wide text-[#111111] mb-3 flex items-center gap-2">
                    <MapPin size={16} />
                    Địa chỉ nhận hàng
                  </h3>
                  <div className="text-[13px] text-[#707072] space-y-1.5">
                    <p className="font-bold text-[#111111] text-[14px]">
                      {receiverName}
                    </p>
                    <p className="leading-relaxed">{addressText}</p>
                    <p className="text-[#111111] font-medium pt-1">
                      Điện thoại: {receiverPhone}
                    </p>
                    {order.contact_email && (
                      <p className="text-[#707072] text-[12px]">
                        Email: {order.contact_email}
                      </p>
                    )}
                  </div>
                </div>

                <div className="md:border-l md:border-[#E5E5E5] md:pl-6">
                  <h3 className="text-[14px] font-bold uppercase tracking-wide text-[#111111] mb-3 flex items-center gap-2">
                    <CreditCard size={16} />
                    Phương thức thanh toán
                  </h3>
                  <div className="text-[13px] text-[#707072] space-y-2">
                    <p className="font-bold text-[#111111]">
                      {paymentMethodLabel}
                    </p>
                    <p className="text-[12px]">
                      Trạng thái thanh toán:{" "}
                      <strong className="text-[#111111]">
                        {order.payment_status || "SUCCEEDED"}
                      </strong>
                    </p>
                    <p className="text-[12px] leading-relaxed">
                      {order.payment_method === "COD"
                        ? `Thanh toán trực tiếp ${formatVnd(
                            payableAmount
                          )} cho bưu tá GHN khi nhận và kiểm tra kiện hàng.`
                        : "Đã thanh toán trực tuyến an toàn qua cổng Stripe."}
                    </p>
                  </div>
                </div>
              </div>
            </div>

            {/* Card 3: Chronological Status History Log */}
            {Array.isArray(order.status_history) &&
              order.status_history.length > 0 && (
                <div className="bg-white border border-[#E5E5E5] p-6 shadow-sm">
                  <h3 className="text-[14px] font-bold uppercase tracking-wide text-[#111111] mb-4 flex items-center gap-2">
                    <Clock size={16} />
                    Nhật ký trạng thái đơn hàng
                  </h3>
                  <div className="border-l-2 border-[#E5E5E5] ml-2.5 pl-5 space-y-4">
                    {order.status_history
                      .slice()
                      .reverse()
                      .map((h, i) => (
                        <div key={h.id || i} className="relative text-[13px]">
                          <span
                            className={`absolute -left-[25px] top-1.5 w-2.5 h-2.5 rounded-full ${
                              i === 0 ? "bg-[#007D48]" : "bg-[#CCCCCC]"
                            }`}
                          />
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-bold text-[#111111]">
                              {h.to_status}
                            </span>
                            <span className="text-[11px] text-[#707072]">
                              {h.created_at
                                ? new Date(h.created_at).toLocaleString("vi-VN")
                                : ""}
                            </span>
                          </div>
                          {h.reason && (
                            <p className="text-[12px] text-[#707072] mt-0.5">
                              {h.reason}
                            </p>
                          )}
                        </div>
                      ))}
                  </div>
                </div>
              )}
          </div>

          {/* RIGHT COLUMN: ITEMIZED PRODUCTS & FINANCIAL SUMMARY */}
          <div className="lg:col-span-5 space-y-6">
            <div className="bg-white border border-[#E5E5E5] p-6 shadow-sm sticky top-[84px]">
              <h3 className="text-[15px] font-black uppercase tracking-wider text-[#111111] pb-4 mb-4 border-b border-[#E5E5E5] flex items-center justify-between">
                <span>Sản phẩm trong đơn</span>
                <span className="text-[12px] font-normal text-[#707072] normal-case">
                  {rawItems.reduce((acc, it) => acc + (Number(it.quantity) || 1), 0)}{" "}
                  sản phẩm
                </span>
              </h3>

              {/* Itemized List */}
              <div className="space-y-4 max-h-[380px] overflow-y-auto pr-1">
                {rawItems.map((item, idx) => {
                  const product = item.product_variants?.products || {};
                  const productName =
                    item.product_name || product.name || "Sản phẩm Nike";
                  const size =
                    item.size || item.product_variants?.size || "Tiêu chuẩn";
                  const color = item.color || "Tiêu chuẩn";
                  const unitPrice =
                    item.unit_price_minor !== undefined
                      ? Number(item.unit_price_minor)
                      : Number(item.price || 0);
                  const qty = Number(item.quantity || 1);
                  const lineTotal =
                    item.line_total_minor !== undefined
                      ? Number(item.line_total_minor)
                      : unitPrice * qty;

                  const resolvedImg =
                    item.image_url ||
                    product.product_images?.[0]?.image_url ||
                    productImageMap[item.product_id] ||
                    productImageMap[productName] ||
                    FALLBACK_SHOE_IMG;

                  return (
                    <div
                      key={item.id || idx}
                      className="flex gap-4 pb-4 border-b border-[#F0F0F0] last:border-0"
                    >
                      <Link
                        to={
                          item.product_id
                            ? `${path.detailProductPage}/${item.product_id}`
                            : "#"
                        }
                        className="w-20 h-20 bg-[#F5F5F5] border border-[#E5E5E5] flex-shrink-0 overflow-hidden"
                      >
                        <img
                          src={resolvedImg}
                          alt={productName}
                          className="w-full h-full object-contain"
                          onError={(e) => {
                            e.currentTarget.src = FALLBACK_SHOE_IMG;
                          }}
                        />
                      </Link>

                      <div className="flex-1 min-w-0">
                        <Link
                          to={
                            item.product_id
                              ? `${path.detailProductPage}/${item.product_id}`
                              : "#"
                          }
                          className="font-bold text-[13px] text-[#111111] hover:underline truncate block"
                        >
                          {productName}
                        </Link>
                        <p className="text-[11px] text-[#707072] mt-0.5">
                          Màu: <span className="text-[#111111]">{color}</span> •
                          Size: <span className="text-[#111111]">{size}</span>
                        </p>
                        <p className="text-[11px] text-[#707072] mt-0.5">
                          Số lượng:{" "}
                          <span className="text-[#111111] font-semibold">
                            {qty}
                          </span>{" "}
                          × {formatVnd(unitPrice)}
                        </p>
                      </div>

                      <div className="text-right flex-shrink-0">
                        <p className="font-bold text-[13px] text-[#111111]">
                          {formatVnd(lineTotal)}
                        </p>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Financial Breakdown */}
              <div className="pt-4 mt-2 border-t border-[#E5E5E5] space-y-2.5 text-[13px]">
                <div className="flex justify-between text-[#707072]">
                  <span>Tạm tính</span>
                  <span className="text-[#111111] font-medium">
                    {formatVnd(subtotalAmount)}
                  </span>
                </div>

                {discountAmount > 0 && (
                  <div className="flex justify-between text-[#007D48]">
                    <span>
                      Mã giảm giá{" "}
                      {order.coupon_code ? `(${order.coupon_code})` : ""}
                    </span>
                    <span className="font-semibold">
                      -{formatVnd(discountAmount)}
                    </span>
                  </div>
                )}

                {loyaltyDiscountAmount > 0 && (
                  <div className="flex justify-between text-[#007D48]">
                    <span>Điểm thưởng Nike Member ({pointsUsed} điểm)</span>
                    <span className="font-semibold">
                      -{formatVnd(loyaltyDiscountAmount)}
                    </span>
                  </div>
                )}

                <div className="flex justify-between text-[#707072]">
                  <span>Phí giao hàng ({carrierName})</span>
                  <span className="text-[#111111] font-medium">
                    {order.free_shipping_applied || shippingFeeAmount === 0
                      ? "Miễn phí (0₫)"
                      : formatVnd(shippingFeeAmount)}
                  </span>
                </div>

                <div className="flex justify-between items-baseline pt-4 border-t-2 border-[#111111]">
                  <span className="text-[15px] font-black uppercase text-[#111111]">
                    Tổng thanh toán
                  </span>
                  <span className="text-[20px] font-black text-[#111111] tracking-tight">
                    {formatVnd(payableAmount)}
                  </span>
                </div>
              </div>

              {/* POST-DELIVERY RETURN / RMA TRACKER & SELF-SERVICE CTA (UNIFIED MEMBER + GUEST) */}
              {(String(order.status || "").toUpperCase() === "DELIVERED" ||
                (order.return_status && order.return_status !== "NONE")) && (
                <div className="mt-5 rounded-2xl border border-[#111111] bg-[#FAFAFA] p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <RotateCcw size={16} className="text-[#111111]" />
                      <span className="text-xs font-black uppercase tracking-wider text-[#111111]">
                        Chính Sách Đổi Trả &amp; Hoàn Tiền Nike (14 Ngày)
                      </span>
                    </div>
                    {order.return_status &&
                      order.return_status !== "NONE" &&
                      RETURN_STATUS_META[order.return_status] && (
                        <span
                          className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${
                            RETURN_STATUS_META[order.return_status].badgeClass
                          }`}
                        >
                          {RETURN_STATUS_META[order.return_status].shortLabel}
                        </span>
                      )}
                  </div>

                  {order.return_status &&
                  order.return_status !== "NONE" &&
                  RETURN_STATUS_META[order.return_status] ? (
                    <div className="space-y-3">
                      {order.latest_return && (
                        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E5E5E5] bg-white px-3 py-2 text-xs">
                          <span className="font-mono font-black text-[#111111]">
                            {order.latest_return.rma_code}
                          </span>
                          <span className="font-mono font-bold tabular-nums text-[#111111]">
                            Hoàn:{" "}
                            {formatVnd(order.latest_return.refund_minor || 0)}
                          </span>
                        </div>
                      )}

                      <p className="text-xs text-[#707072] leading-relaxed">
                        {RETURN_STATUS_META[order.return_status].description}
                      </p>

                      {order.latest_return?.admin_note && (
                        <div className="rounded-xl border border-[#E5E5E5] bg-white p-2.5 text-xs">
                          <span className="font-bold text-[#111111]">
                            Phản hồi từ Nike Support:{" "}
                          </span>
                          <span className="text-[#707072]">
                            {order.latest_return.admin_note}
                          </span>
                        </div>
                      )}

                      {order.latest_return?.payment_refund_id && (
                        <div className="font-mono text-[11px] font-semibold text-[#128A09]">
                          Mã tham chiếu hoàn tiền:{" "}
                          {order.latest_return.payment_refund_id}
                        </div>
                      )}

                      {/* 4-Stage RMA Stepper */}
                      <div className="grid grid-cols-4 gap-1.5 pt-1">
                        {[
                          { key: "REQUESTED", label: "1. Gửi yêu cầu" },
                          { key: "APPROVED", label: "2. CSKH duyệt" },
                          { key: "RECEIVED", label: "3. Kho nhận hàng" },
                          { key: "REFUNDED", label: "4. Đã hoàn tiền" },
                        ].map((st, idx) => {
                          const stageOrder = [
                            "REQUESTED",
                            "APPROVED",
                            "RECEIVED",
                            "REFUNDED",
                          ];
                          const currIdx = stageOrder.indexOf(
                            order.return_status
                          );
                          const reached = currIdx >= idx;
                          return (
                            <div key={st.key} className="space-y-1">
                              <div
                                className={`h-1.5 w-full rounded-full ${
                                  order.return_status === "REJECTED"
                                    ? "bg-red-200"
                                    : reached
                                      ? "bg-[#111111]"
                                      : "bg-[#E5E5E5]"
                                }`}
                              />
                              <div
                                className={`text-[10px] font-bold ${
                                  reached
                                    ? "text-[#111111]"
                                    : "text-[#8E8E93]"
                                }`}
                              >
                                {st.label}
                              </div>
                            </div>
                          );
                        })}
                      </div>

                      {order.return_status === "REJECTED" &&
                        canManageOrder &&
                        (returnWindowExpired ? (
                          <Tooltip title="Đơn hàng đã quá thời hạn đổi trả 14 ngày kể từ ngày giao hàng">
                            <span className="block w-full">
                              <button
                                type="button"
                                disabled
                                className="w-full inline-flex items-center justify-center gap-2 rounded-full border border-[#E5E7EB] bg-[#F3F4F6] py-2 text-xs font-bold text-[#9CA3AF] cursor-not-allowed select-none"
                              >
                                <Clock size={14} />
                                <span>Quá hạn đổi trả</span>
                              </button>
                            </span>
                          </Tooltip>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setIsReturnModalOpen(true)}
                            className="w-full rounded-full border border-[#111111] bg-white py-2 text-xs font-bold text-[#111111] hover:bg-[#111111] hover:text-white transition-colors cursor-pointer"
                          >
                            Gửi lại yêu cầu đổi / trả hàng
                          </button>
                        ))}
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      <p className="text-xs text-[#707072]">
                        {returnWindowExpired
                          ? "Đơn hàng đã quá thời hạn đổi trả 14 ngày kể từ ngày giao hàng nên không thể tạo yêu cầu đổi / trả."
                          : "Đơn hàng đã giao thành công. Bạn có thể yêu cầu đổi trả sản phẩm và nhận hoàn tiền tự động trong vòng 14 ngày."}
                      </p>
                      {returnWindowExpired ? (
                        <Tooltip title="Đơn hàng đã quá thời hạn đổi trả 14 ngày kể từ ngày giao hàng">
                          <span className="block w-full">
                            <button
                              type="button"
                              disabled
                              className="w-full inline-flex items-center justify-center gap-2 rounded-full border border-[#E5E7EB] bg-[#F3F4F6] py-2.5 text-xs font-bold text-[#9CA3AF] cursor-not-allowed select-none"
                            >
                              <Clock size={14} />
                              <span>Quá hạn đổi trả</span>
                            </button>
                          </span>
                        </Tooltip>
                      ) : canManageOrder ? (
                        <button
                          type="button"
                          onClick={() => setIsReturnModalOpen(true)}
                          className="w-full inline-flex items-center justify-center gap-2 rounded-full bg-[#111111] py-2.5 text-xs font-bold text-white hover:opacity-90 transition-opacity cursor-pointer"
                        >
                          <RotateCcw size={14} />
                          <span>Yêu Cầu Đổi / Trả Hàng &amp; Hoàn Tiền</span>
                        </button>
                      ) : (
                        <p className="text-[11px] font-semibold text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
                          {isGuestOrder
                            ? "Vui lòng nhập Mã bảo mật đơn hàng (NK-...) ở phía trên để gửi yêu cầu đổi / trả."
                            : "Vui lòng đăng nhập tài khoản thành viên để gửi yêu cầu đổi / trả."}
                        </p>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* Official Authenticity Footer */}
              <div className="mt-6 pt-4 border-t border-[#F0F0F0] flex items-center justify-center gap-2 text-[11px] text-[#707072]">
                <ShieldCheck size={16} className="text-[#007D48]" />
                <span>Bảo vệ người mua &amp; Bồi hoàn tự động Nike Việt Nam</span>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* NIKE SELF-SERVICE RETURN WIZARD MODAL (MEMBER + GUEST) */}
      <ReturnRequestModal
        open={isReturnModalOpen}
        onClose={() => setIsReturnModalOpen(false)}
        order={order}
        verifiedContact={
          verifiedContact ||
          autoVerifiedContact ||
          (!order?.pii_masked ? order?.contact_email : "") ||
          (!order?.pii_masked ? order?.shipping_address?.phone : "") ||
          ""
        }
        verifiedCheckoutRef={effectiveGuestCheckoutRef}
        isOwnerLoggedIn={isOwnerLoggedIn}
        onSuccess={(createdRma) => {
          if (createdRma) {
            setManualOrderData((prev) => ({
              ...(prev || order),
              return_status: createdRma.status || "REQUESTED",
              latest_return: createdRma,
            }));
          }
          queryClient.invalidateQueries({ queryKey: ["unified-order-tracking"] });
          queryClient.invalidateQueries({ queryKey: ["user-orders"] });
          refetch?.();
        }}
      />

      {/* =====================================================================
          UNIFIED CANCEL ORDER MODAL (MEMBER & GUEST)
         ===================================================================== */}
      <Modal
        open={isCancelModalOpen}
        onCancel={() => !cancelMutation.isPending && setIsCancelModalOpen(false)}
        footer={null}
        centered
        width={520}
      >
        <div className="py-2 space-y-5 text-[#111111]">
          <div className="border-b border-[#E5E5E5] pb-3">
            <p className="text-[11px] font-bold uppercase tracking-widest text-[#707072]">
              Cancel Order
            </p>
            <h3 className="text-[20px] font-black uppercase tracking-tight text-[#111111]">
              Xác nhận hủy đơn hàng #{orderCodeDisplay}
            </h3>
          </div>

          <p className="text-[13px] text-[#707072] leading-relaxed">
            Bạn có chắc chắn muốn hủy đơn hàng này không? Ngay sau khi xác nhận,
            hệ thống sẽ tự động giải phóng tồn kho và hoàn tiền (nếu đã thanh
            toán thẻ).
          </p>

          <div>
            <label className="block text-[12px] font-bold uppercase tracking-wider text-[#111111] mb-2">
              Lý do hủy đơn hàng
            </label>
            <select
              value={cancelReason}
              onChange={(e) => setCancelReason(e.target.value)}
              className="w-full h-[46px] px-3.5 border border-[#707072] rounded-[8px] text-[13px] bg-white focus:outline-none focus:border-[#111111] font-medium"
            >
              <option value="Tôi muốn đổi kích thước (size) hoặc màu sắc khác">
                Tôi muốn đổi kích thước (size) hoặc màu sắc khác
              </option>
              <option value="Tôi muốn thay đổi địa chỉ hoặc số điện thoại nhận hàng">
                Tôi muốn thay đổi địa chỉ hoặc số điện thoại nhận hàng
              </option>
              <option value="Tôi muốn đổi phương thức thanh toán">
                Tôi muốn đổi phương thức thanh toán
              </option>
              <option value="Tôi đổi ý, chưa có nhu cầu mua lúc này">
                Tôi đổi ý, chưa có nhu cầu mua lúc này
              </option>
              <option value="Khác">Lý do khác...</option>
            </select>

            {cancelReason === "Khác" && (
              <textarea
                rows={2}
                value={customReason}
                onChange={(e) => setCustomReason(e.target.value)}
                placeholder="Nhập lý do chi tiết..."
                className="w-full mt-2.5 p-3 border border-[#707072] rounded-[8px] text-[13px] focus:outline-none focus:border-[#111111]"
              />
            )}
          </div>

          <div className="bg-[#F5F5F5] border border-[#E5E5E5] p-4 rounded-[8px] text-[12px] text-[#707072] space-y-1.5">
            <p className="font-bold text-[#111111] uppercase text-[11px] tracking-wider">
              Chính sách hoàn trả tự động
            </p>
            {order.payment_method === "CARD" ? (
              <p>
                • Hoàn trả <strong>100% ({formatVnd(payableAmount)})</strong> về
                thẻ thanh toán qua cổng Stripe trong 1–5 ngày làm việc.
              </p>
            ) : (
              <p>
                • Hủy lệnh thu hộ COD trên hệ thống vận chuyển {carrierName}.
              </p>
            )}
            {pointsUsed > 0 && (
              <p>
                • Hoàn lại ngay <strong>{pointsUsed} điểm thưởng</strong> vào ví
                Nike Member.
              </p>
            )}
          </div>

          <div className="flex gap-3 pt-2">
            <button
              type="button"
              disabled={cancelMutation.isPending}
              onClick={() => setIsCancelModalOpen(false)}
              className="flex-1 h-[48px] rounded-full border border-[#CCCCCC] hover:border-[#111111] text-[13px] font-bold text-[#111111] transition cursor-pointer"
            >
              Giữ lại đơn hàng
            </button>
            <button
              type="button"
              disabled={cancelMutation.isPending}
              onClick={handleConfirmCancel}
              className="flex-1 h-[48px] rounded-full bg-[#111111] hover:bg-[#333333] text-white text-[13px] font-bold transition flex items-center justify-center gap-2 cursor-pointer"
            >
              {cancelMutation.isPending ? (
                <>
                  <Loader2 size={16} className="animate-spin" />
                  <span>Đang hủy...</span>
                </>
              ) : (
                <span>Xác nhận hủy đơn</span>
              )}
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
