// src/pages/OrderHistoryPage.jsx
import React, { useState, useEffect, useMemo } from "react";
import { useQuery, useQueries } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { Tooltip } from "antd";
import { getOrderUserId } from "../api/orderApi";
import { getProductById } from "../api/productApi";
import { path } from "../common/path/path";
import {
  Truck,
  CheckCircle2,
  Calendar,
  ChevronRight,
  Loader2,
  AlertCircle,
  Package,
  Clock,
  CreditCard,
  Banknote,
  Search,
  ShoppingBag,
  XCircle,
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Check,
} from "lucide-react";
import ReturnRequestModal, {
  RETURN_STATUS_META,
} from "../components/returns/ReturnRequestModal";

const FALLBACK_PRODUCT_IMAGE =
  "https://static.nike.com/a/images/t_web_pw_592_v2/f_auto/2a3501e4-8829-47f1-a949-ef6ff5cb2fb9/AIR+ZOOM+ALPHAFLY+NEXT%25+3+PRM.png";

const RETURN_WINDOW_DAYS = 14;

const isReturnWindowExpired = (order) => {
  const refRaw = order?.delivered_at || order?.updated_at || order?.created_at;
  if (!refRaw) return false;
  const refMs = new Date(refRaw).getTime();
  if (Number.isNaN(refMs)) return false;
  return Date.now() - refMs > RETURN_WINDOW_DAYS * 86400 * 1000;
};

/**
 * Customer-centric status mapping.
 * Strictly eliminates internal technical enums (e.g. PENDING_PAYMENT, FINALIZING)
 * and maps to natural, reassuring Vietnamese phrases with matching Nike badges.
 */
export const getOrderStatusInfo = (order) => {
  const status = String(order?.status || "").toUpperCase();
  const paymentMethod = String(order?.payment_method || "").toUpperCase();
  const isCOD = paymentMethod === "CASH_ON_DELIVERY" || paymentMethod === "COD";

  switch (status) {
    case "PENDING_PAYMENT":
      if (isCOD) {
        return {
          key: "PENDING",
          label: "Chờ xác nhận",
          sublabel: "Đã tiếp nhận đơn hàng",
          badgeClass: "bg-amber-50 text-amber-900 border-amber-200",
          dotClass: "bg-amber-500",
          iconColorClass: "text-amber-600",
          icon: Clock,
          description: "Đơn hàng COD đã được tiếp nhận thành công và đang chờ nhân viên kiểm duyệt.",
        };
      }
      return {
        key: "PENDING_PAYMENT",
        label: "Chờ thanh toán",
        sublabel: "Vui lòng hoàn tất thanh toán",
        badgeClass: "bg-orange-50 text-orange-900 border-orange-200",
        dotClass: "bg-orange-500",
        iconColorClass: "text-orange-600",
        icon: CreditCard,
        description: "Đơn hàng đang chờ thanh toán trực tuyến để tiến hành xử lý tiếp theo.",
      };

    case "FINALIZING":
    case "PROCESSING":
      return {
        key: "PROCESSING",
        label: "Đang xử lý",
        sublabel: "Kho đang chuẩn bị",
        badgeClass: "bg-blue-50 text-blue-900 border-blue-200",
        dotClass: "bg-blue-500",
        iconColorClass: "text-blue-600",
        icon: Loader2,
        description: "Hệ thống đang chuẩn bị kiện hàng và kiểm tra thông tin xuất kho.",
      };

    case "PLACED":
    case "PENDING":
      return {
        key: "PENDING",
        label: "Đã đặt hàng",
        sublabel: "Chờ xác nhận",
        badgeClass: "bg-amber-50 text-amber-900 border-amber-200",
        dotClass: "bg-amber-500",
        iconColorClass: "text-amber-600",
        icon: Clock,
        description: "Đơn hàng đã được đặt thành công và đang chờ xác nhận từ hệ thống.",
      };

    case "CONFIRMED":
      return {
        key: "CONFIRMED",
        label: "Đã xác nhận",
        sublabel: "Sẵn sàng đóng gói",
        badgeClass: "bg-indigo-50 text-indigo-900 border-indigo-200",
        dotClass: "bg-indigo-500",
        iconColorClass: "text-indigo-600",
        icon: CheckCircle2,
        description: "Đơn hàng đã được xác nhận thành công và chuyển qua bộ phận đóng gói.",
      };

    case "PACKED":
      return {
        key: "PACKED",
        label: "Đang đóng gói",
        sublabel: "Chờ bưu tá lấy hàng",
        badgeClass: "bg-sky-50 text-sky-900 border-sky-200",
        dotClass: "bg-sky-500",
        iconColorClass: "text-sky-600",
        icon: Package,
        description: "Kiện hàng đã được đóng hộp tiêu chuẩn Nike và sẵn sàng bàn giao cho đơn vị vận chuyển.",
      };

    case "SHIPPED":
    case "IN_TRANSIT":
      return {
        key: "SHIPPED",
        label: "Đang vận chuyển",
        sublabel: "Đang trên đường giao",
        badgeClass: "bg-sky-50 text-sky-900 border-sky-200",
        dotClass: "bg-sky-500",
        iconColorClass: "text-sky-600",
        icon: Truck,
        description: order?.tracking_number
          ? `Bưu kiện đang trên đường vận chuyển (Mã vận đơn GHN: ${order.tracking_number}).`
          : "Đơn hàng đang trên đường vận chuyển tới địa chỉ nhận của bạn.",
      };

    case "DELIVERED":
    case "COMPLETED":
      return {
        key: "DELIVERED",
        label: "Giao thành công",
        sublabel: "Đã nhận hàng",
        badgeClass: "bg-emerald-50 text-emerald-900 border-emerald-200",
        dotClass: "bg-emerald-500",
        iconColorClass: "text-emerald-600",
        icon: Check,
        description: "Kiện hàng đã được giao thành công. Chúc bạn có trải nghiệm tuyệt vời cùng Nike!",
      };

    case "CANCELLED":
    case "CANCELED":
      return {
        key: "CANCELLED",
        label: "Đã hủy",
        sublabel: "Đơn hàng đã hủy",
        badgeClass: "bg-zinc-100 text-zinc-700 border-zinc-200",
        dotClass: "bg-zinc-400",
        iconColorClass: "text-zinc-500",
        icon: XCircle,
        description: order?.cancel_reason
          ? `Đơn hàng đã được hủy. Lý do: ${order.cancel_reason}`
          : "Đơn hàng đã được hủy thành công và hoàn trả tài nguyên.",
      };

    case "EXPIRED":
      return {
        key: "EXPIRED",
        label: "Hết hạn thanh toán",
        sublabel: "Đã tự động hủy",
        badgeClass: "bg-zinc-100 text-zinc-700 border-zinc-200",
        dotClass: "bg-zinc-400",
        iconColorClass: "text-zinc-500",
        icon: AlertTriangle,
        description: "Đơn hàng đã quá hạn thanh toán giữ chỗ và tự động hủy.",
      };

    default:
      return {
        key: "UNKNOWN",
        label: "Đang xử lý",
        sublabel: "Hệ thống đang cập nhật",
        badgeClass: "bg-zinc-100 text-zinc-700 border-zinc-200",
        dotClass: "bg-zinc-400",
        iconColorClass: "text-zinc-500",
        icon: Loader2,
        description: "Trạng thái đơn hàng đang được cập nhật.",
      };
  }
};

/**
 * Format payment method for customer view
 */
const getPaymentMethodDisplay = (method) => {
  const m = String(method || "").toUpperCase();
  if (m === "CASH_ON_DELIVERY" || m === "COD") {
    return {
      label: "Thanh toán khi nhận hàng (COD)",
      icon: Banknote,
    };
  }
  if (m === "CARD" || m === "CREDIT_CARD" || m === "STRIPE") {
    return {
      label: "Thẻ quốc tế (Visa / Mastercard)",
      icon: CreditCard,
    };
  }
  return {
    label: "Thanh toán trực tuyến",
    icon: CreditCard,
  };
};

export default function OrderHistoryPage() {
  const navigate = useNavigate();
  const [statusFilter, setStatusFilter] = useState("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [expandedOrders, setExpandedOrders] = useState({});

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: "smooth" });
  }, []);

  // === FETCH ORDERS ===
  const [returnModalOrder, setReturnModalOrder] = useState(null);
  const { data, isLoading, isError, refetch, isFetching } = useQuery({
    queryKey: ["user-orders"],
    queryFn: getOrderUserId,
    select: (res) => res?.data?.data || res?.data || [],
  });

  const orders = useMemo(() => {
    return (data || [])
      .slice()
      .sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
  }, [data]);

  // === DYNAMIC IMAGE RESOLUTION FOR ALL ORDER PRODUCTS ===
  const allProductIds = useMemo(() => {
    const set = new Set();
    orders.forEach((order) => {
      const items = order.items || order.order_items || [];
      items.forEach((item) => {
        if (item.product_id) {
          set.add(Number(item.product_id));
        }
      });
    });
    return Array.from(set);
  }, [orders]);

  const productQueries = useQueries({
    queries: allProductIds.map((pid) => ({
      queryKey: ["product-thumb", pid],
      queryFn: () => getProductById(pid),
      staleTime: 1000 * 60 * 30, // 30 mins
      enabled: Boolean(pid),
      retry: 1,
    })),
  });

  const productImageMap = useMemo(() => {
    const map = {};
    productQueries.forEach((q, idx) => {
      const pid = allProductIds[idx];
      const pData = q.data?.data || q.data;
      const img =
        pData?.images?.[0]?.image_url ||
        pData?.product_images?.[0]?.image_url ||
        pData?.image_url;
      if (pid && img) {
        map[pid] = img;
      }
    });
    return map;
  }, [allProductIds, productQueries]);

  const getItemImage = (item) => {
    if (!item) return FALLBACK_PRODUCT_IMAGE;
    return (
      productImageMap[item.product_id] ||
      item.image_url ||
      item.product_variants?.products?.product_images?.[0]?.image_url ||
      item.product_variants?.product_images?.[0]?.image_url ||
      FALLBACK_PRODUCT_IMAGE
    );
  };

  // === FORMATTERS ===
  const formatPrice = (price) =>
    new Intl.NumberFormat("vi-VN").format(Number(price) || 0) + "₫";

  const formatOrderDate = (dateStr) => {
    if (!dateStr) return "";
    try {
      const d = new Date(dateStr);
      const datePart = d.toLocaleDateString("vi-VN", {
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
      });
      const timePart = d.toLocaleTimeString("vi-VN", {
        hour: "2-digit",
        minute: "2-digit",
      });
      return `${timePart}, ${datePart}`;
    } catch {
      return dateStr;
    }
  };

  // === TAB COUNTS ===
  const tabCounts = useMemo(() => {
    const counts = {
      all: orders.length,
      PENDING: 0,
      CONFIRMED: 0,
      PACKED: 0,
      SHIPPED: 0,
      DELIVERED: 0,
      CANCELLED: 0,
    };

    orders.forEach((o) => {
      const s = String(o.status || "").toUpperCase();
      if (["PENDING_PAYMENT", "FINALIZING", "PLACED", "PENDING"].includes(s)) {
        counts.PENDING++;
      } else if (["CONFIRMED", "PROCESSING"].includes(s)) {
        counts.CONFIRMED++;
      } else if (s === "PACKED") {
        counts.PACKED++;
      } else if (["SHIPPED", "IN_TRANSIT"].includes(s)) {
        counts.SHIPPED++;
      } else if (["DELIVERED", "COMPLETED"].includes(s)) {
        counts.DELIVERED++;
      } else if (["CANCELLED", "CANCELED", "EXPIRED", "FAILED"].includes(s)) {
        counts.CANCELLED++;
      }
    });

    return counts;
  }, [orders]);

  // === FILTER ORDERS ===
  const filteredOrders = useMemo(() => {
    let result = orders;

    // 1. Status Filter
    if (statusFilter !== "all") {
      result = result.filter((o) => {
        const s = String(o.status || "").toUpperCase();
        if (statusFilter === "PENDING") {
          return ["PENDING_PAYMENT", "FINALIZING", "PLACED", "PENDING"].includes(s);
        }
        if (statusFilter === "CONFIRMED") {
          return ["CONFIRMED", "PROCESSING"].includes(s);
        }
        if (statusFilter === "PACKED") {
          return s === "PACKED";
        }
        if (statusFilter === "SHIPPED") {
          return ["SHIPPED", "IN_TRANSIT"].includes(s);
        }
        if (statusFilter === "DELIVERED") {
          return ["DELIVERED", "COMPLETED"].includes(s);
        }
        if (statusFilter === "CANCELLED") {
          return ["CANCELLED", "CANCELED", "EXPIRED", "FAILED"].includes(s);
        }
        return s === statusFilter;
      });
    }

    // 2. Text Search (ID, Code, Product Name)
    if (searchQuery.trim()) {
      const q = searchQuery.trim().toLowerCase();
      result = result.filter((o) => {
        const idMatch = String(o.id).includes(q) || `ad-${o.id}`.toLowerCase().includes(q);
        const codeMatch = String(o.order_code || "").toLowerCase().includes(q);
        const items = o.items || o.order_items || [];
        const itemMatch = items.some((it) =>
          String(it.product_name || "").toLowerCase().includes(q)
        );
        return idMatch || codeMatch || itemMatch;
      });
    }

    return result;
  }, [orders, statusFilter, searchQuery]);

  const toggleOrderExpanded = (orderId) => {
    setExpandedOrders((prev) => ({
      ...prev,
      [orderId]: !prev[orderId],
    }));
  };

  const goToOrderTracking = (order) => {
    navigate(`${path.ordertracking}/${order.id}`, {
      state: {
        email: order.contact_email,
        phone: order.shipping_address?.phone,
        orderCode: `AD-${order.id}`,
      },
    });
  };

  // Status Filter Tabs
  const statusTabs = [
    { key: "all", label: "Tất cả", count: tabCounts.all },
    { key: "PENDING", label: "Chờ xác nhận", count: tabCounts.PENDING },
    { key: "CONFIRMED", label: "Đã xác nhận", count: tabCounts.CONFIRMED },
    { key: "PACKED", label: "Đang đóng gói", count: tabCounts.PACKED },
    { key: "SHIPPED", label: "Đang vận chuyển", count: tabCounts.SHIPPED },
    { key: "DELIVERED", label: "Đã giao", count: tabCounts.DELIVERED },
    { key: "CANCELLED", label: "Đã hủy", count: tabCounts.CANCELLED },
  ];

  // === LOADING STATE ===
  if (isLoading) {
    return (
      <div className="min-h-[70vh] flex flex-col items-center justify-center bg-[#FAFAFA]">
        <div className="w-12 h-12 rounded-full border-2 border-[#111111] border-t-transparent animate-spin mb-4" />
        <p className="text-sm font-medium text-[#707072]">
          Đang tải lịch sử đơn hàng của bạn...
        </p>
      </div>
    );
  }

  // === ERROR STATE ===
  if (isError) {
    return (
      <div className="min-h-[70vh] flex flex-col items-center justify-center bg-[#FAFAFA] px-4">
        <div className="w-16 h-16 rounded-full bg-red-50 flex items-center justify-center mb-4">
          <AlertCircle size={32} className="text-red-500" />
        </div>
        <h2 className="text-xl font-bold text-[#111111] mb-2">
          Không thể tải danh sách đơn hàng
        </h2>
        <p className="text-sm text-[#707072] max-w-md text-center mb-6">
          Đã có lỗi xảy ra trong quá trình truy xuất dữ liệu. Vui lòng kiểm tra kết nối mạng và thử lại.
        </p>
        <button
          type="button"
          onClick={() => refetch()}
          className="inline-flex items-center gap-2 px-6 py-2.5 bg-[#111111] hover:bg-black text-white text-sm font-semibold rounded-full shadow-sm transition-all"
        >
          <RefreshCw size={16} />
          <span>Thử lại</span>
        </button>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#F7F7F8] py-8 sm:py-12">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8">
        {/* HEADER SECTION */}
        <div className="bg-white rounded-2xl border border-[#E5E5E5] p-6 sm:p-8 mb-6 shadow-sm">
          <div className="pb-6 border-b border-[#EBEBEB]">
            <div className="flex items-center gap-3">
              <h1 className="text-2xl sm:text-3xl font-extrabold text-[#111111] tracking-tight">
                Đơn hàng của bạn
              </h1>
              <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-[#111111] text-white">
                {orders.length}
              </span>
            </div>
            <p className="text-xs sm:text-sm text-[#707072] mt-1">
              Theo dõi quá trình vận chuyển, kiểm tra chi tiết và quản lý các đơn hàng Nike của bạn.
            </p>
          </div>

          {/* SEARCH & FILTERS BAR */}
          <div className="pt-6 space-y-4">
            {/* SEARCH INPUT */}
            <div className="relative max-w-md">
              <Search
                size={18}
                className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#8E8E93]"
              />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Tìm theo mã đơn (ví dụ: 34, AD-34) hoặc tên giày..."
                className="w-full pl-10 pr-4 py-2.5 text-xs sm:text-sm bg-[#F9F9F9] border border-[#E5E5E5] rounded-full focus:bg-white focus:outline-none focus:border-[#111111] focus:ring-1 focus:ring-[#111111] transition-all"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery("")}
                  className="absolute right-3.5 top-1/2 -translate-y-1/2 text-xs text-[#707072] hover:text-[#111111]"
                >
                  Xóa
                </button>
              )}
            </div>

            {/* STATUS FILTER TABS */}
            <div className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar">
              {statusTabs.map((tab) => {
                const isActive = statusFilter === tab.key;
                return (
                  <button
                    key={tab.key}
                    type="button"
                    onClick={() => setStatusFilter(tab.key)}
                    className={`whitespace-nowrap px-4 py-2 rounded-full font-medium text-xs sm:text-sm transition-all flex items-center gap-1.5 ${
                      isActive
                        ? "bg-[#111111] text-white shadow-sm"
                        : "bg-[#F5F5F5] text-[#555555] hover:bg-[#EBEBEB] hover:text-[#111111]"
                    }`}
                  >
                    <span>{tab.label}</span>
                    <span
                      className={`text-[11px] px-1.5 py-0.2 rounded-full font-bold ${
                        isActive
                          ? "bg-white/20 text-white"
                          : "bg-white text-[#707072] border border-[#E0E0E0]"
                      }`}
                    >
                      {tab.count}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* ORDER LIST CONTAINER */}
        {filteredOrders.length === 0 ? (
          <div className="bg-white rounded-2xl border border-[#E5E5E5] p-12 text-center shadow-sm">
            <div className="w-16 h-16 rounded-full bg-[#F5F5F5] mx-auto flex items-center justify-center mb-4 text-[#707072]">
              <ShoppingBag size={28} />
            </div>
            {orders.length === 0 ? (
              <>
                <h3 className="text-lg font-bold text-[#111111] mb-1">
                  Bạn chưa có đơn hàng nào
                </h3>
                <p className="text-sm text-[#707072] max-w-sm mx-auto mb-6">
                  Khám phá bộ sưu tập giày thể thao và thời trang mới nhất từ Nike để bắt đầu trải nghiệm mua sắm.
                </p>
                <button
                  type="button"
                  onClick={() => navigate(path.homePage)}
                  className="inline-flex items-center gap-2 px-6 py-2.5 bg-[#111111] hover:bg-black text-white text-sm font-semibold rounded-full shadow-sm transition-all"
                >
                  <Sparkles size={16} />
                  <span>Khám phá sản phẩm ngay</span>
                </button>
              </>
            ) : (
              <>
                <h3 className="text-lg font-bold text-[#111111] mb-1">
                  Không tìm thấy đơn hàng phù hợp
                </h3>
                <p className="text-sm text-[#707072] max-w-sm mx-auto mb-6">
                  Không có đơn hàng nào khớp với bộ lọc hoặc từ khóa tìm kiếm của bạn.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setStatusFilter("all");
                    setSearchQuery("");
                  }}
                  className="inline-flex items-center gap-2 px-5 py-2 bg-[#F5F5F5] hover:bg-[#EBEBEB] text-[#111111] text-xs sm:text-sm font-semibold rounded-full border border-[#E0E0E0] transition-all"
                >
                  <span>Xem tất cả {orders.length} đơn hàng</span>
                </button>
              </>
            )}
          </div>
        ) : (
          <div className="space-y-4">
            {filteredOrders.map((order) => {
              const items = order.items || order.order_items || [];
              const isExpanded = !!expandedOrders[order.id];
              const displayItems = isExpanded ? items : items.slice(0, 2);
              const hasMoreItems = items.length > 2;

              const statusInfo = getOrderStatusInfo(order);
              const StatusIcon = statusInfo.icon;
              const paymentInfo = getPaymentMethodDisplay(order.payment_method);
              const PaymentIcon = paymentInfo.icon;

              const totalAmount =
                order.payable_minor !== undefined
                  ? order.payable_minor
                  : order.total_amount || 0;

              const shippingAddressStr =
                typeof order.shipping_address === "object"
                  ? [
                      order.shipping_address?.address_line ||
                        order.shipping_address?.line1,
                      order.shipping_address?.ward,
                      order.shipping_address?.district,
                      order.shipping_address?.province ||
                        order.shipping_address?.city,
                    ]
                      .filter(Boolean)
                      .join(", ")
                  : order.shipping_address || "";

              return (
                <div
                  key={order.id}
                  className="bg-white rounded-2xl border border-[#E5E5E5] hover:border-[#B0B0B0] shadow-sm hover:shadow-md transition-all duration-200 overflow-hidden flex flex-col group"
                >
                  {/* TOP BAR: ORDER META & STATUS BADGE */}
                  <div className="px-5 sm:px-6 py-4 bg-[#FAFAFA] border-b border-[#EBEBEB] flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
                      <div className="flex items-center gap-2">
                        <span className="text-xs uppercase font-bold text-[#707072] tracking-wider">
                          Đơn hàng
                        </span>
                        <span className="font-extrabold text-[#111111] text-base">
                          #{order.id}
                        </span>
                      </div>
                      <div className="hidden sm:block h-4 w-px bg-[#D5D5D5]" />
                      <div className="flex items-center gap-1.5 text-xs sm:text-sm text-[#707072]">
                        <Calendar size={14} className="text-[#8E8E93]" />
                        <span>{formatOrderDate(order.created_at)}</span>
                      </div>
                      <div className="hidden sm:block h-4 w-px bg-[#D5D5D5]" />
                      <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium bg-white border border-[#E0E0E0] text-[#111111]">
                        <PaymentIcon size={13} className="text-[#707072]" />
                        <span>{paymentInfo.label}</span>
                      </div>
                    </div>

                    {/* CUSTOMER-CENTRIC STATUS BADGE + RMA STATUS PILL */}
                    <div className="flex flex-wrap items-center gap-2">
                      {order.return_status &&
                        order.return_status !== "NONE" &&
                        RETURN_STATUS_META[order.return_status] && (
                          <div
                            className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold border ${
                              RETURN_STATUS_META[order.return_status].badgeClass
                            }`}
                          >
                            <RotateCcw size={12} />
                            <span>
                              {RETURN_STATUS_META[order.return_status].label}
                            </span>
                          </div>
                        )}
                      <div
                        className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold border ${statusInfo.badgeClass}`}
                      >
                        <span
                          className={`w-2 h-2 rounded-full ${statusInfo.dotClass} animate-pulse`}
                        />
                        <span>{statusInfo.label}</span>
                      </div>
                    </div>
                  </div>

                  {/* CARD BODY: PRODUCTS LIST */}
                  <div className="p-5 sm:p-6 divide-y divide-[#F0F0F0] flex-1">
                    {displayItems.map((item, idx) => {
                      const itemImg = getItemImage(item);
                      return (
                        <div
                          key={item.id || idx}
                          onClick={() => goToOrderTracking(order)}
                          className={`flex items-center gap-4 cursor-pointer hover:bg-[#FAFAFA] p-2 rounded-xl transition-colors ${
                            idx > 0 ? "pt-4" : ""
                          } ${idx < displayItems.length - 1 ? "pb-4" : ""}`}
                        >
                          <div className="w-20 h-20 sm:w-24 sm:h-24 rounded-xl bg-[#F6F6F6] border border-[#EAEAEA] p-1.5 flex items-center justify-center flex-shrink-0 overflow-hidden">
                            <img
                              src={itemImg}
                              alt={item.product_name || "Nike Product"}
                              onError={(e) => {
                                e.currentTarget.onerror = null;
                                e.currentTarget.src = FALLBACK_PRODUCT_IMAGE;
                              }}
                              className="w-full h-full object-contain mix-blend-multiply group-hover:scale-105 transition-transform duration-300"
                              loading="lazy"
                            />
                          </div>

                          <div className="flex-1 min-w-0">
                            <h3 className="font-semibold text-sm sm:text-base text-[#111111] line-clamp-1 hover:text-black">
                              {item.product_name || "Sản phẩm Nike"}
                            </h3>
                            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-1 text-xs sm:text-sm text-[#707072]">
                              {item.size && (
                                <span className="inline-flex items-center">
                                  Size:{" "}
                                  <strong className="text-[#111111] font-medium ml-1">
                                    {item.size}
                                  </strong>
                                </span>
                              )}
                              {item.color && (
                                <>
                                  <span className="text-[#C4C4C4]">•</span>
                                  <span className="inline-flex items-center">
                                    Màu:{" "}
                                    <strong className="text-[#111111] font-medium ml-1">
                                      {item.color}
                                    </strong>
                                  </span>
                                </>
                              )}
                              <span className="text-[#C4C4C4]">•</span>
                              <span>
                                Số lượng:{" "}
                                <strong className="text-[#111111] font-medium">
                                  {item.quantity || 1}
                                </strong>
                              </span>
                            </div>
                          </div>

                          <div className="text-right flex-shrink-0">
                            <p className="font-bold text-sm sm:text-base text-[#111111]">
                              {formatPrice(
                                item.line_total_minor ||
                                  (item.unit_price_minor || 0) * (item.quantity || 1)
                              )}
                            </p>
                            {item.quantity > 1 && (
                              <p className="text-xs text-[#8E8E93] mt-0.5">
                                {formatPrice(item.unit_price_minor || 0)} / sản phẩm
                              </p>
                            )}
                          </div>
                        </div>
                      );
                    })}

                    {/* EXPAND/COLLAPSE ACCORDION FOR MULTI-ITEM ORDERS */}
                    {hasMoreItems && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleOrderExpanded(order.id);
                        }}
                        className="w-full pt-3 text-xs font-semibold text-[#707072] hover:text-[#111111] flex items-center justify-center gap-1 transition-colors"
                      >
                        <span>
                          {isExpanded
                            ? "Thu gọn danh sách"
                            : `Xem thêm ${items.length - 2} sản phẩm khác trong đơn`}
                        </span>
                        {isExpanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                      </button>
                    )}
                  </div>

                  {/* REFINED DELIVERY & STATUS BANNER */}
                  <div className="px-5 sm:px-6 py-3 bg-[#F9F9FB] border-t border-[#EBEBEB] text-xs sm:text-sm flex items-start sm:items-center gap-2.5">
                    <StatusIcon
                      size={16}
                      className={`mt-0.5 sm:mt-0 flex-shrink-0 ${statusInfo.iconColorClass}`}
                    />
                    <div className="flex-1 min-w-0">
                      <span className="font-medium text-[#111111]">
                        {statusInfo.description}
                      </span>
                      {shippingAddressStr && (
                        <span className="text-[#707072] ml-1.5 block sm:inline">
                          (Giao tới:{" "}
                          <span className="text-[#333333] font-medium">
                            {shippingAddressStr}
                          </span>
                          )
                        </span>
                      )}
                    </div>
                  </div>

                  {/* CARD FOOTER: TOTAL & CTA ACTIONS */}
                  <div className="px-5 sm:px-6 py-4 bg-white border-t border-[#EBEBEB] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                    <div>
                      <div className="text-xs text-[#707072] uppercase font-bold tracking-wider">
                        Tổng số tiền ({items.length} sản phẩm)
                      </div>
                      <div className="flex flex-wrap items-baseline gap-2 mt-0.5">
                        <span className="text-xl sm:text-2xl font-extrabold text-[#111111]">
                          {formatPrice(totalAmount)}
                        </span>
                        {order.free_shipping_applied ? (
                          <span className="text-[11px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-full">
                            Miễn phí vận chuyển
                          </span>
                        ) : Number(order.shipping_fee_minor || 0) > 0 ? (
                          <span className="text-[11px] font-medium text-[#707072] bg-[#F5F5F5] border border-[#E5E5E5] px-2 py-0.5 rounded-full">
                            Đã gồm phí ship GHN {formatPrice(Number(order.shipping_fee_minor))}
                          </span>
                        ) : null}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2.5">
                      {String(order.status || "").toUpperCase() ===
                        "DELIVERED" &&
                        (!order.return_status ||
                          order.return_status === "NONE" ||
                          order.return_status === "REJECTED") &&
                        (isReturnWindowExpired(order) ? (
                          <Tooltip title="Đơn hàng đã quá thời hạn đổi trả 14 ngày kể từ ngày giao hàng">
                            <span className="flex-1 sm:flex-none inline-flex">
                              <button
                                type="button"
                                disabled
                                className="w-full inline-flex items-center justify-center gap-1.5 px-5 py-2.5 bg-[#F3F4F6] text-[#9CA3AF] border border-[#E5E7EB] text-xs sm:text-sm font-bold rounded-full cursor-not-allowed select-none"
                              >
                                <Clock size={15} />
                                <span>Quá hạn đổi trả</span>
                              </button>
                            </span>
                          </Tooltip>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setReturnModalOrder(order)}
                            className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-5 py-2.5 bg-white hover:bg-[#111111] text-[#111111] hover:text-white border border-[#111111] text-xs sm:text-sm font-bold rounded-full transition-all cursor-pointer"
                          >
                            <RotateCcw size={15} />
                            <span>Đổi / Trả hàng</span>
                          </button>
                        ))}
                      <button
                        type="button"
                        onClick={() => goToOrderTracking(order)}
                        className="flex-1 sm:flex-none inline-flex items-center justify-center gap-2 px-6 py-2.5 bg-[#111111] hover:bg-black text-white text-xs sm:text-sm font-semibold rounded-full shadow-sm hover:shadow transition-all group/btn"
                      >
                        <span>Theo dõi đơn hàng</span>
                        <ChevronRight
                          size={16}
                          className="group-hover/btn:translate-x-0.5 transition-transform"
                        />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* NIKE SELF-SERVICE RETURN WIZARD MODAL */}
      <ReturnRequestModal
        open={Boolean(returnModalOrder)}
        onClose={() => setReturnModalOrder(null)}
        order={returnModalOrder}
        getItemImage={getItemImage}
        onSuccess={() => refetch()}
      />
    </div>
  );
}
