import React, { useEffect, useState, useMemo } from "react";
import { Table, Button, Space, message, Card, Spin, Tag, Input, Tabs, Tooltip } from "antd";
import {
  FundViewOutlined,
  ReloadOutlined,
  DownloadOutlined,
  SearchOutlined,
  CopyOutlined,
  CarOutlined,
  CheckCircleOutlined,
  ClockCircleOutlined,
  CloseCircleOutlined,
} from "@ant-design/icons";
import { getAllOrder } from "../../api/orderApi";
import dayjs from "dayjs";

const OrderPages: React.FC = () => {
  const [orders, setOrders] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [searchText, setSearchText] = useState(() => new URLSearchParams(window.location.search).get("q") || "");
  const [activeTab, setActiveTab] = useState("ALL");
  const [messageApi, contextHolder] = message.useMessage();

  // 📦 Gọi API lấy danh sách đơn hàng
  const fetchOrders = async () => {
    try {
      setLoading(true);
      const res = await getAllOrder();
      const list = res.data?.data || res.data || [];
      setOrders(Array.isArray(list) ? list : (list?.data || []));
    } catch (error) {
      console.error(error);
      messageApi.error("Không thể tải danh sách đơn hàng!");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchOrders();
  }, []);

  // 📊 Tính toán các chỉ số thống kê đơn hàng
  const stats = useMemo(() => {
    let totalRevenue = 0;
    let pendingCount = 0;
    let inTransitCount = 0;
    let deliveredCount = 0;
    let cancelledCount = 0;

    orders.forEach((o) => {
      const s = String(o.status || "").toUpperCase();
      const payable = Number(o.payable_minor ?? o.total_amount ?? 0);

      if (["CONFIRMED", "PACKED", "SHIPPED", "DELIVERED"].includes(s)) {
        totalRevenue += payable;
      }

      if (s === "CONFIRMED" || s === "PACKED") pendingCount += 1;
      else if (s === "SHIPPED") inTransitCount += 1;
      else if (s === "DELIVERED") deliveredCount += 1;
      else if (s === "CANCELLED") cancelledCount += 1;
    });

    return {
      totalRevenue,
      totalOrders: orders.length,
      pendingCount,
      inTransitCount,
      deliveredCount,
      cancelledCount,
    };
  }, [orders]);

  // 🔎 Lọc đơn hàng theo Tab và Tìm kiếm
  const filteredOrders = useMemo(() => {
    let list = orders;

    // Lọc theo Tab trạng thái
    if (activeTab === "PENDING_GROUP") {
      list = list.filter((o) => ["CONFIRMED", "PACKED"].includes(String(o.status || "").toUpperCase()));
    } else if (activeTab === "SHIPPED") {
      list = list.filter((o) => String(o.status || "").toUpperCase() === "SHIPPED");
    } else if (activeTab === "DELIVERED") {
      list = list.filter((o) => String(o.status || "").toUpperCase() === "DELIVERED");
    } else if (activeTab === "CANCELLED") {
      list = list.filter((o) => String(o.status || "").toUpperCase() === "CANCELLED");
    }

    // Lọc theo từ khóa tìm kiếm
    if (searchText.trim()) {
      const q = searchText.trim().toLowerCase();
      list = list.filter((o) => {
        const orderCode = String(o.order_code || `AD-${o.id}`).toLowerCase();
        const tracking = String(o.tracking_number || "").toLowerCase();
        const email = String(o.contact_email || "").toLowerCase();
        const receiver = String(o.shipping_address?.receiver_name || "").toLowerCase();
        const phone = String(o.shipping_address?.phone || "").toLowerCase();
        return (
          orderCode.includes(q) ||
          tracking.includes(q) ||
          email.includes(q) ||
          receiver.includes(q) ||
          phone.includes(q)
        );
      });
    }

    // Sắp xếp đơn mới nhất lên trên
    return [...list].sort(
      (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
    );
  }, [orders, activeTab, searchText]);

  // 📥 Xuất file Excel / CSV danh sách đơn hàng
  const handleExportCSV = () => {
    if (!orders || orders.length === 0) {
      messageApi.warning("Chưa có dữ liệu để xuất file!");
      return;
    }

    try {
      const headers = [
        "Mã Đơn",
        "Mã Vận Đơn GHN",
        "Người Nhận",
        "Số Điện Thoại",
        "Email",
        "Địa Chỉ Giao Hàng",
        "Tổng Tiền (VNĐ)",
        "Trạng Thái",
        "Trạng Thái Saga",
        "PT Thanh Toán",
        "Ngày Tạo",
      ];

      const rows = filteredOrders.map((o) => {
        const addr = o.shipping_address;
        const fullAddr = addr
          ? [addr.address_line, addr.ward, addr.district, addr.city]
              .filter(Boolean)
              .join(", ")
          : "N/A";
        const receiver = addr?.receiver_name || o.contact_email?.split("@")[0] || "Khách hàng";
        const phone = addr?.phone || "N/A";
        const payable = Number(o.payable_minor ?? o.total_amount ?? 0);

        return [
          `"${o.order_code || `AD-${o.id}`}"`,
          `"${o.tracking_number || "N/A"}"`,
          `"${receiver.replace(/"/g, '""')}"`,
          `"${phone}"`,
          `"${o.contact_email || "N/A"}"`,
          `"${fullAddr.replace(/"/g, '""')}"`,
          `"${payable}"`,
          `"${o.status}"`,
          `"${o.saga_status || "NORMAL"}"`,
          `"${o.payment_method || "CARD"}"`,
          `"${dayjs(o.created_at).format("DD/MM/YYYY HH:mm:ss")}"`,
        ];
      });

      const csvContent =
        "\uFEFF" + [headers.join(","), ...rows.map((r) => r.join(","))].join("\n");
      const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `Danh_Sach_Don_Hang_Nike_${dayjs().format("YYYYMMDD_HHmmss")}.csv`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);

      messageApi.success("Đã xuất danh sách đơn hàng ra file Excel thành công!");
    } catch {
      messageApi.error("Không thể xuất file vào lúc này!");
    }
  };

  const copyToClipboard = (text: string) => {
    navigator.clipboard.writeText(text);
    messageApi.success(`Đã sao chép: ${text}`);
  };

  // ⚙️ Cột bảng đơn hàng
  const columns = [
    {
      title: "Mã Đơn / GHN",
      render: (_: any, record: any) => {
        const orderCode = record.order_code || `AD-${record.id}`;
        const tracking = record.tracking_number || `GHN${String(record.id).padStart(6, "0")}`;
        return (
          <div>
            <div className="flex items-center gap-1 font-mono text-xs font-black text-gray-900">
              <a href={`/orders/${record.id}`} className="hover:text-blue-600">
                {orderCode}
              </a>
              <Tooltip title="Sao chép mã đơn">
                <Button
                  type="text"
                  size="small"
                  icon={<CopyOutlined className="text-gray-400" />}
                  onClick={() => copyToClipboard(orderCode)}
                  className="h-5 w-5 p-0"
                />
              </Tooltip>
            </div>
            <div className="font-mono text-[11px] text-blue-600">
              {tracking}
            </div>
          </div>
        );
      },
    },
    {
      title: "Khách Hàng & Liên Hệ",
      render: (_: any, record: any) => {
        const addr = record.shipping_address;
        const receiver = addr?.receiver_name || record.contact_email?.split("@")[0] || "Khách hàng";
        const phone = addr?.phone;

        return (
          <div>
            <div className="text-xs font-bold text-gray-900">{receiver}</div>
            <div className="text-[11px] text-gray-500">{record.contact_email || "N/A"}</div>
            {phone && <div className="text-[11px] font-semibold text-gray-600">SĐT: {phone}</div>}
          </div>
        );
      },
    },
    {
      title: "Địa Chỉ Nhận Hàng",
      render: (_: any, record: any) => {
        const addr = record.shipping_address;
        if (!addr) return <span className="text-gray-400 text-xs">Chưa có địa chỉ</span>;
        if (typeof addr === "string") return <span className="text-xs">{addr}</span>;
        const line = [
          addr.address_line || addr.line1,
          addr.ward,
          addr.district,
          addr.province || addr.city,
        ]
          .filter(Boolean)
          .join(", ");
        return (
          <Tooltip title={line}>
            <div className="max-w-[220px] truncate text-xs text-gray-600">
              {line || "Địa chỉ bưu cục"}
            </div>
          </Tooltip>
        );
      },
    },
    {
      title: "Tổng Tiền",
      render: (_: any, record: any) => {
        const price = Number(record.payable_minor ?? record.total_amount ?? 0);
        return (
          <div>
            <div className="font-mono text-xs font-extrabold text-gray-900">
              {price.toLocaleString("vi-VN")} ₫
            </div>
            {record.coupon_code && (
              <Tag color="cyan" className="mt-0.5 text-[10px] font-bold">
                Mã: {record.coupon_code}
              </Tag>
            )}
          </div>
        );
      },
    },
    {
      title: "Trạng Thái Fulfillment",
      dataIndex: "status",
      render: (status: string, record: any) => {
        const s = String(status || "").toUpperCase();
        let color = "default";
        let label = s;

        if (s === "DELIVERED") {
          color = "green";
          label = "Giao thành công";
        } else if (s === "SHIPPED") {
          color = "blue";
          label = "Bưu tá GHN giao";
        } else if (s === "PACKED") {
          color = "gold";
          label = "Đã đóng gói";
        } else if (s === "CONFIRMED") {
          color = "cyan";
          label = "Đã duyệt đơn";
        } else if (s === "CANCELLED") {
          color = "purple";
          label = "Đã bồi hoàn";
        } else if (s === "EXPIRED") {
          color = "default";
          label = "Hết hạn thanh toán";
        }

        return (
          <div>
            <Tag color={color} style={{ fontWeight: 700, borderRadius: 6, fontSize: 11 }}>
              {label}
            </Tag>
            {record.saga_status === "COMPENSATED" && (
              <div className="mt-0.5 text-[10px] font-bold text-purple-600">
                Stripe Saga Refund
              </div>
            )}
          </div>
        );
      },
    },
    {
      title: "Thời Gian",
      dataIndex: "created_at",
      render: (date: string) => (
        <span className="text-xs text-gray-500">
          {date ? dayjs(date).format("DD/MM/YYYY HH:mm") : "—"}
        </span>
      ),
    },
    {
      title: "Thao Tác",
      align: "center" as const,
      render: (_: any, record: any) => (
        <Button
          type="primary"
          icon={<FundViewOutlined />}
          onClick={() => (window.location.href = `/orders/${record.id}`)}
          style={{
            backgroundColor: "#111111",
            borderColor: "#111111",
            borderRadius: 8,
            fontWeight: 700,
            fontSize: 12,
          }}
        >
          Xử lý
        </Button>
      ),
    },
  ];

  const tabItems = [
    { key: "ALL", label: `Tất cả (${orders.length})` },
    { key: "PENDING_GROUP", label: `Chờ duyệt / Đóng gói (${stats.pendingCount})` },
    { key: "SHIPPED", label: `Đang giao GHN (${stats.inTransitCount})` },
    { key: "DELIVERED", label: `Giao thành công (${stats.deliveredCount})` },
    { key: "CANCELLED", label: `Đã bồi hoàn / Hủy (${stats.cancelledCount})` },
  ];

  return (
    <div style={{ padding: 24 }}>
      {contextHolder}

      {/* 🚀 HEADER QUẢN TRỊ ĐƠN HÀNG */}
      <div className="mb-6 flex flex-col justify-between gap-4 rounded-2xl border border-gray-200 bg-white p-5 shadow-sm sm:flex-row sm:items-center sm:p-6">
        <div>
          <div className="flex items-center gap-2">
            <span className="font-mono text-xs font-black uppercase tracking-wider text-gray-500">
              Nike Order Management System
            </span>
            <Tag color="blue" className="font-bold">
              GHN LOGISTICS
            </Tag>
          </div>
          <h1 className="mt-1 text-2xl font-black tracking-tight text-gray-900 sm:text-3xl">
            QUẢN LÝ ĐƠN HÀNG &amp; VẬN CHUYỂN
          </h1>
          <p className="mt-1 text-xs text-gray-500">
            Giám sát toàn bộ tiến trình đóng gói, bàn giao bưu chính GHN Express và bồi hoàn phân tán
          </p>
        </div>

        <Space wrap size="small">
          <Button
            type="primary"
            icon={<DownloadOutlined />}
            onClick={handleExportCSV}
            style={{
              backgroundColor: "#111111",
              borderColor: "#111111",
              borderRadius: 8,
              fontWeight: 700,
              height: 40,
            }}
          >
            Xuất Excel Đơn Hàng
          </Button>

          <Button
            icon={<ReloadOutlined spin={loading} />}
            onClick={fetchOrders}
            style={{ borderRadius: 8, fontWeight: 600, height: 40 }}
          >
            Làm mới
          </Button>
        </Space>
      </div>

      {/* 📊 4 THẺ THỐNG KÊ NHANH CHO ĐƠN HÀNG */}
      <div className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border border-gray-200 bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between text-xs font-bold text-gray-500 uppercase">
            <span>Tổng Doanh Thu Hợp Lệ</span>
            <span className="text-emerald-600">VND</span>
          </div>
          <div className="mt-2 font-mono text-xl font-black text-gray-900">
            {stats.totalRevenue.toLocaleString("vi-VN")} ₫
          </div>
          <div className="mt-1 text-[11px] text-gray-400">Đã trừ các đơn hoàn trả Stripe</div>
        </div>

        <div className="rounded-2xl border border-gray-200 bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between text-xs font-bold text-gray-500 uppercase">
            <span>Chờ Kho Đóng Gói</span>
            <ClockCircleOutlined className="text-amber-500" />
          </div>
          <div className="mt-2 text-xl font-black text-amber-600">
            {stats.pendingCount} đơn hàng
          </div>
          <div className="mt-1 text-[11px] text-gray-400">Cần pick &amp; pack đóng hộp</div>
        </div>

        <div className="rounded-2xl border border-gray-200 bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between text-xs font-bold text-gray-500 uppercase">
            <span>Bưu Tá GHN Đang Giao</span>
            <CarOutlined className="text-blue-500" />
          </div>
          <div className="mt-2 text-xl font-black text-blue-600">
            {stats.inTransitCount} đơn hàng
          </div>
          <div className="mt-1 text-[11px] text-gray-400">Đang luân chuyển theo tuyến GHN</div>
        </div>

        <div className="rounded-2xl border border-gray-200 bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between text-xs font-bold text-gray-500 uppercase">
            <span>Đã Giao Thành Công</span>
            <CheckCircleOutlined className="text-emerald-500" />
          </div>
          <div className="mt-2 text-xl font-black text-emerald-600">
            {stats.deliveredCount} đơn hàng
          </div>
          <div className="mt-1 text-[11px] text-gray-400">Khách đã nhận &amp; tích lũy AdiClub</div>
        </div>
      </div>

      {/* 📋 BẢNG DANH SÁCH ĐƠN HÀNG VỚI TABS & TOOLBAR */}
      <Card style={{ borderRadius: 16, border: "1px solid #E2E8F0" }}>
        <div className="mb-4 flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <Tabs
            activeKey={activeTab}
            onChange={setActiveTab}
            items={tabItems}
            className="mb-0 font-semibold"
          />

          <Input
            placeholder="Tìm mã đơn, mã GHN, tên khách, SĐT..."
            prefix={<SearchOutlined className="text-gray-400" />}
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
            style={{ width: 280, borderRadius: 8 }}
            allowClear
          />
        </div>

        <Table
          rowKey="id"
          columns={columns}
          dataSource={filteredOrders}
          loading={loading}
          pagination={{ pageSize: 8, showSizeChanger: true, pageSizeOptions: ["8", "16", "32"] }}
          className="overflow-x-auto"
        />
      </Card>
    </div>
  );
};

export default OrderPages;
