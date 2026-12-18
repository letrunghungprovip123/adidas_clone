import React, { useState, useEffect } from "react";
import { Dropdown } from "../ui/dropdown/Dropdown";
import { Link } from "react-router";
import { getAllOrder } from "../../api/orderApi";
import {
  BellOutlined,
  CheckCircleFilled,
  CarFilled,
  ClockCircleFilled,
  CloseCircleFilled,
  InboxOutlined,
} from "@ant-design/icons";
import dayjs from "dayjs";

export default function NotificationDropdown() {
  const [isOpen, setIsOpen] = useState(false);
  const [notifying, setNotifying] = useState(true);
  const [notifications, setNotifications] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);

  const fetchLiveNotifications = async () => {
    try {
      setLoading(true);
      const res = await getAllOrder();
      const rawOrders = res.data?.data || res.data || [];
      const orders = Array.isArray(rawOrders) ? rawOrders : [];

      // Sắp xếp đơn mới nhất lên đầu
      const sorted = [...orders].sort(
        (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
      );

      // Tạo thông báo nghiệp vụ từ 6 đơn mới nhất
      const formatted = sorted.slice(0, 6).map((order) => {
        const s = String(order.status || "").toUpperCase();
        const code = order.order_code || `AD-${order.id}`;
        const receiver =
          order.shipping_address?.receiver_name ||
          (order.contact_email ? order.contact_email.split("@")[0] : null) ||
          "Khách hàng";
        const tracking = order.tracking_number || `GHN${String(order.id).padStart(6, "0")}`;

        let title = "";
        let desc = "";
        let badgeColor = "#2563EB";
        let icon = <ClockCircleFilled style={{ color: "#2563EB" }} />;

        if (s === "DELIVERED") {
          title = `Phát hàng thành công #${code}`;
          desc = `Bưu tá GHN đã giao kiện ${tracking} cho ${receiver}.`;
          badgeColor = "#16A34A";
          icon = <CheckCircleFilled style={{ color: "#16A34A" }} />;
        } else if (s === "SHIPPED") {
          title = `Bưu tá GHN đang giao #${code}`;
          desc = `Kiện hàng ${tracking} đang luân chuyển trên tuyến giao vận.`;
          badgeColor = "#2563EB";
          icon = <CarFilled style={{ color: "#2563EB" }} />;
        } else if (s === "PACKED") {
          title = `Đã đóng gói kiện hàng #${code}`;
          desc = `Kho hoàn tất đóng gói, chờ bưu tá GHN tiếp nhận.`;
          badgeColor = "#D97706";
          icon = <InboxOutlined style={{ color: "#D97706" }} />;
        } else if (s === "CANCELLED") {
          title = `Bồi hoàn tự động đơn #${code}`;
          desc = `Đã hoàn trả số tiền qua Stripe Saga cho ${receiver}.`;
          badgeColor = "#9333EA";
          icon = <CloseCircleFilled style={{ color: "#9333EA" }} />;
        } else if (s === "CONFIRMED") {
          title = `Đơn hàng mới đã duyệt #${code}`;
          desc = `Khách hàng ${receiver} đã thanh toán thành công.`;
          badgeColor = "#0284C7";
          icon = <ClockCircleFilled style={{ color: "#0284C7" }} />;
        } else {
          title = `Ghi nhận đơn hàng #${code}`;
          desc = `Khách hàng ${receiver} tạo phiên mua sắm.`;
          badgeColor = "#64748B";
          icon = <ClockCircleFilled style={{ color: "#64748B" }} />;
        }

        return {
          id: order.id,
          code,
          title,
          desc,
          badgeColor,
          icon,
          time: dayjs(order.created_at).format("HH:mm DD/MM"),
        };
      });

      setNotifications(formatted);
    } catch (e) {
      console.error("Fetch notifications failed:", e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchLiveNotifications();
  }, []);

  function toggleDropdown() {
    setIsOpen(!isOpen);
    if (!isOpen) {
      setNotifying(false);
    }
  }

  function closeDropdown() {
    setIsOpen(false);
  }

  return (
    <div className="relative">
      <button
        className="relative flex items-center justify-center text-gray-500 transition-colors bg-white border border-gray-200 rounded-full dropdown-toggle hover:text-gray-700 h-10 w-10 hover:bg-gray-100 dark:border-gray-800 dark:bg-gray-900 dark:text-gray-400 dark:hover:bg-gray-800 dark:hover:text-white"
        onClick={toggleDropdown}
        title="Thông báo vận hành"
      >
        {notifying && (
          <span className="absolute right-0 top-0.5 z-10 flex h-2.5 w-2.5">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75"></span>
            <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-emerald-500"></span>
          </span>
        )}
        <BellOutlined style={{ fontSize: 18 }} />
      </button>

      <Dropdown
        isOpen={isOpen}
        onClose={closeDropdown}
        className="absolute -right-[120px] mt-[14px] flex h-[460px] w-[360px] flex-col rounded-2xl border border-gray-200 bg-white p-4 shadow-xl dark:border-gray-800 dark:bg-gray-900 sm:w-[380px] lg:right-0"
      >
        <div className="flex items-center justify-between pb-3 border-b border-gray-100 dark:border-gray-800">
          <div>
            <h5 className="text-sm font-black text-gray-900 dark:text-white">
              Thông Báo Vận Hành &amp; GHN
            </h5>
            <p className="text-[11px] text-gray-500">Cập nhật tiến trình đơn hàng thời gian thực</p>
          </div>
          <button
            onClick={closeDropdown}
            className="text-gray-400 hover:text-gray-600 text-sm"
          >
            ✕
          </button>
        </div>

        <ul className="flex flex-col h-auto overflow-y-auto divide-y divide-gray-100 dark:divide-gray-800 my-1 custom-scrollbar">
          {loading ? (
            <div className="py-8 text-center text-xs text-gray-400">
              Đang đồng bộ sự kiện bưu cục...
            </div>
          ) : notifications.length > 0 ? (
            notifications.map((item) => (
              <li key={item.id}>
                <a
                  href={`/orders/${item.id}`}
                  onClick={closeDropdown}
                  className="flex gap-3 p-3 transition hover:bg-gray-50 dark:hover:bg-white/5 rounded-xl"
                >
                  <div className="mt-0.5 shrink-0 text-lg">
                    {item.icon}
                  </div>
                  <div className="flex-1">
                    <div className="flex items-center justify-between gap-1">
                      <span className="font-bold text-xs text-gray-900 dark:text-white">
                        {item.title}
                      </span>
                      <span className="font-mono text-[10px] text-gray-400 shrink-0">
                        {item.time}
                      </span>
                    </div>
                    <p className="mt-0.5 text-[11px] text-gray-600 dark:text-gray-400 leading-snug">
                      {item.desc}
                    </p>
                  </div>
                </a>
              </li>
            ))
          ) : (
            <div className="py-8 text-center text-xs text-gray-400">
              Chưa có thông báo đơn hàng mới
            </div>
          )}
        </ul>

        <div className="border-t border-gray-100 pt-3 dark:border-gray-800">
          <Link
            to="/orders"
            onClick={closeDropdown}
            className="block w-full py-2 text-xs font-bold text-center text-gray-900 bg-gray-50 rounded-lg hover:bg-gray-100 dark:bg-gray-800 dark:text-white dark:hover:bg-gray-700 transition"
          >
            Xem toàn bộ danh sách đơn hàng →
          </Link>
        </div>
      </Dropdown>
    </div>
  );
}
