import React, { useEffect, useState } from "react";
import { Table, Tag, Button, Input, Space, Tooltip } from "antd";
import { Link } from "react-router";
import { SearchOutlined, EyeOutlined, SyncOutlined } from "@ant-design/icons";
import { getAllOrder } from "../../api/orderApi";
import dayjs from "dayjs";

export default function RecentOrders() {
  const [data, setData] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [searchText, setSearchText] = useState("");

  const fetchOrders = async () => {
    setLoading(true);
    try {
      const res = await getAllOrder();
      const rawOrders = res.data?.data || res.data || [];
      const orders = Array.isArray(rawOrders) ? rawOrders : [];

      // Chuẩn hoá dữ liệu OMS cho bảng
      const formatted = orders.map((order: any) => {
        const receiver =
          order.shipping_address?.receiver_name ||
          (order.contact_email ? order.contact_email.split("@")[0] : null) ||
          "Khách hàng";
        
        const payable = Number(order.payable_minor || order.total_amount || 0);

        return {
          key: order.id,
          id: order.id,
          order_code: order.order_code || `AD-${order.id}`,
          tracking_number: order.tracking_number || `GHN${String(order.id).padStart(6, "0")}`,
          customer: receiver,
          email: order.contact_email || order.guest_email || "N/A",
          phone: order.shipping_address?.phone || "N/A",
          payableAmount: payable,
          total: payable.toLocaleString("vi-VN") + " ₫",
          status: order.status || "PENDING",
          carrier: order.carrier || "GHN Express",
          createdAt: dayjs(order.created_at).format("DD/MM/YYYY HH:mm"),
          rawDate: new Date(order.created_at).getTime(),
        };
      });

      // Sắp xếp đơn mới nhất lên đầu
      formatted.sort((a, b) => b.rawDate - a.rawDate);
      setData(formatted);
    } catch (error) {
      console.error("Fetch recent orders failed:", error);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchOrders();
  }, []);

  const filteredData = data.filter((item) => {
    const q = searchText.toLowerCase();
    return (
      item.order_code.toLowerCase().includes(q) ||
      item.tracking_number.toLowerCase().includes(q) ||
      item.customer.toLowerCase().includes(q) ||
      item.email.toLowerCase().includes(q)
    );
  });

  const columns: any = [
    {
      title: "Mã Đơn",
      dataIndex: "order_code",
      key: "order_code",
      render: (code: string, record: any) => (
        <Link to={`/orders/${record.id}`}>
          <span className="font-mono text-xs font-black text-gray-900 hover:text-blue-600 dark:text-white">
            {code}
          </span>
        </Link>
      ),
    },
    {
      title: "Khách Hàng",
      key: "customer",
      render: (_: any, record: any) => (
        <div>
          <div className="text-xs font-bold text-gray-900 dark:text-white">
            {record.customer}
          </div>
          <div className="text-[11px] text-gray-500">{record.phone}</div>
        </div>
      ),
    },
    {
      title: "Vận Đơn GHN",
      dataIndex: "tracking_number",
      key: "tracking_number",
      responsive: ["md"],
      render: (track: string) => (
        <span className="font-mono text-xs text-blue-600 dark:text-blue-400">
          {track}
        </span>
      ),
    },
    {
      title: "Tổng Tiền",
      dataIndex: "total",
      key: "total",
      render: (total: string) => (
        <span className="font-mono text-xs font-extrabold text-gray-900 dark:text-white">
          {total}
        </span>
      ),
    },
    {
      title: "Trạng Thái",
      dataIndex: "status",
      key: "status",
      render: (status: string) => {
        const s = (status || "").toUpperCase();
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
          label = "Hết hạn";
        }

        return (
          <Tag color={color} style={{ fontWeight: 700, borderRadius: 6, fontSize: 11 }}>
            {label}
          </Tag>
        );
      },
    },
    {
      title: "Thời Gian",
      dataIndex: "createdAt",
      key: "createdAt",
      responsive: ["lg"],
      render: (date: string) => (
        <span className="text-[11px] text-gray-500">{date}</span>
      ),
    },
    {
      title: "Thao Tác",
      key: "action",
      render: (_: any, record: any) => (
        <Link to={`/orders/${record.id}`}>
          <Button
            size="small"
            type="primary"
            icon={<EyeOutlined />}
            style={{
              backgroundColor: "#111111",
              borderColor: "#111111",
              borderRadius: 6,
              fontWeight: 600,
              fontSize: 12,
            }}
          >
            Chi tiết
          </Button>
        </Link>
      ),
    },
  ];

  return (
    <div className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm dark:border-gray-800 dark:bg-white/[0.03] sm:p-6">
      <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h3 className="text-base font-extrabold tracking-tight text-gray-900 dark:text-white">
            Danh Sách Đơn Hàng Gần Đây (OMS Dispatch)
          </h3>
          <p className="text-xs text-gray-500 dark:text-gray-400">
            Theo dõi và điều phối trực tiếp từng kiện hàng trong luồng fulfillment
          </p>
        </div>

        <Space wrap>
          <Input
            placeholder="Tìm mã đơn, GHN, tên..."
            prefix={<SearchOutlined className="text-gray-400" />}
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
            style={{ width: 220, borderRadius: 8 }}
            allowClear
          />
          <Tooltip title="Làm mới danh sách">
            <Button
              icon={<SyncOutlined spin={loading} />}
              onClick={fetchOrders}
              style={{ borderRadius: 8 }}
            />
          </Tooltip>
        </Space>
      </div>

      <Table
        columns={columns}
        dataSource={filteredData}
        loading={loading}
        pagination={{ pageSize: 5, showSizeChanger: false }}
        size="middle"
        className="overflow-x-auto"
      />
    </div>
  );
}
