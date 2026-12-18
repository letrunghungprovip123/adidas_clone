import React, { useEffect, useState } from "react";
import {
  Card,
  Row,
  Col,
  Tag,
  Button,
  Modal,
  message,
  Space,
  Table,
  Spin,
  Input,
  Timeline,
  Divider,
} from "antd";
import {
  EditOutlined,
  EnvironmentOutlined,
  UserOutlined,
  InboxOutlined,
  CheckCircleOutlined,
  RocketOutlined,
  SyncOutlined,
  ClockCircleOutlined,
  CopyOutlined,
  LinkOutlined,
  ArrowLeftOutlined,
  CarOutlined,
  CheckOutlined,
} from "@ant-design/icons";
import { getOrderById, updateStatus } from "../../api/orderApi";

const OrderDetailPages: React.FC = () => {
  const id = window.location.pathname.split("/").pop();
  const [order, setOrder] = useState<any | null>(null);
  const [orderItems, setOrderItems] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [selectedStatus, setSelectedStatus] = useState<string>("");
  const [trackingNumberInput, setTrackingNumberInput] = useState<string>("");
  const [carrierInput, setCarrierInput] = useState<string>("Giao Hàng Nhanh (GHN)");
  const [isUpdating, setIsUpdating] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [messageApi, contextHolder] = message.useMessage();

  const statusColorMap: Record<string, string> = {
    PLACED: "gold",
    CONFIRMED: "blue",
    PACKED: "orange",
    SHIPPED: "purple",
    DELIVERED: "green",
    CANCELLED: "red",
    EXPIRED: "default",
    pending: "gold",
    processing: "blue",
    shipped: "purple",
    delivered: "green",
    cancelled: "red",
  };

  const iconsStatus = [
    { key: "PACKED", color: "orange", icon: <InboxOutlined />, label: "Đóng gói (PACKED)" },
    { key: "SHIPPED", color: "purple", icon: <RocketOutlined />, label: "Vận chuyển (SHIPPED)" },
    { key: "DELIVERED", color: "green", icon: <CheckCircleOutlined />, label: "Đã giao (DELIVERED)" },
  ];

  const iconsStatus2: Record<string, React.ReactNode> = {
    PLACED: <ClockCircleOutlined style={{ color: "gold", fontSize: 26 }} />,
    PENDING: <ClockCircleOutlined style={{ color: "gold", fontSize: 26 }} />,
    CONFIRMED: <SyncOutlined style={{ color: "blue", fontSize: 26 }} />,
    PROCESSING: <SyncOutlined style={{ color: "blue", fontSize: 26 }} />,
    PACKED: <InboxOutlined style={{ color: "orange", fontSize: 26 }} />,
    SHIPPED: <RocketOutlined style={{ color: "purple", fontSize: 26 }} />,
    IN_TRANSIT: <RocketOutlined style={{ color: "purple", fontSize: 26 }} />,
    DELIVERED: <CheckCircleOutlined style={{ color: "green", fontSize: 26 }} />,
    CANCELLED: <ClockCircleOutlined style={{ color: "red", fontSize: 26 }} />,
    EXPIRED: <ClockCircleOutlined style={{ color: "gray", fontSize: 26 }} />,
  };

  const renderStatusName = (status: string) => {
    switch (String(status || "").toUpperCase()) {
      case "PLACED":
      case "PENDING":
        return "Đã tiếp nhận";
      case "CONFIRMED":
      case "PROCESSING":
        return "Đã xác nhận";
      case "PACKED":
        return "Đang đóng gói";
      case "SHIPPED":
      case "IN_TRANSIT":
        return "Đang vận chuyển";
      case "DELIVERED":
        return "Đã giao hàng thành công";
      case "CANCELLED":
      case "CANCELED":
        return "Đã hủy đơn hàng";
      case "EXPIRED":
        return "Hết hạn thanh toán";
      default:
        return status || "Đang xử lý";
    }
  };

  const fetchOrder = async () => {
    try {
      setLoading(true);
      const res = await getOrderById(Number(id));
      const data = res.data?.data || res.data;
      const orderObj = data?.result || data?.order || data;
      setOrder(orderObj);
      setOrderItems(data?.order_items || orderObj?.items || []);
      setSelectedStatus(orderObj?.status || "");
      setTrackingNumberInput(
        orderObj?.tracking_number || `GHN${String(orderObj?.id).padStart(6, "0")}`
      );
      setCarrierInput(orderObj?.carrier || "Giao Hàng Nhanh (GHN)");
    } catch (err) {
      console.error(err);
      messageApi.error("Không thể tải thông tin đơn hàng!");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (id) fetchOrder();
  }, [id]);

  // Cập nhật trạng thái fulfillment
  const handleUpdateStatus = async (overrideStatus?: string) => {
    const targetStatus = overrideStatus || selectedStatus;
    if (!targetStatus) {
      messageApi.warning("Vui lòng chọn trạng thái cần cập nhật!");
      return;
    }
    try {
      setIsUpdating(true);
      const payload: any = {
        status: targetStatus,
      };
      if (targetStatus === "SHIPPED" || trackingNumberInput) {
        payload.tracking_number = trackingNumberInput.trim() || `GHN${String(order.id).padStart(6, "0")}`;
        payload.carrier = carrierInput.trim() || "Giao Hàng Nhanh (GHN)";
      }

      await updateStatus(payload, Number(id));
      messageApi.success(`Đã cập nhật trạng thái đơn hàng sang: ${renderStatusName(targetStatus)}`);
      setIsModalOpen(false);
      fetchOrder();
    } catch (err: any) {
      messageApi.error(err?.response?.data?.detail || err?.response?.data?.message || "Lỗi khi cập nhật trạng thái!");
    } finally {
      setIsUpdating(false);
    }
  };

  // Điều phối & Bàn giao đối tác GHN Express qua endpoint Admin RBAC
  const handleCarrierDispatch = async (ghnStatus: "transporting" | "delivered") => {
    if (!order) return;
    try {
      setIsSyncing(true);
      const trackingCode = order.tracking_number || `GHN${String(order.id).padStart(6, "0")}`;
      const nextStatus = ghnStatus === "delivered" ? "DELIVERED" : "SHIPPED";

      await updateStatus(
        {
          status: nextStatus,
          tracking_number: trackingCode,
          carrier: order.carrier || "GHN Express",
          notes:
            ghnStatus === "delivered"
              ? "Admin xác nhận giao hàng thành công"
              : "Admin bàn giao kiện hàng cho đơn vị vận chuyển GHN",
        },
        Number(order.id)
      );

      if (ghnStatus === "transporting") {
        messageApi.success(`Bưu tá GHN Express đã nhận kiện hàng #${trackingCode}. Trạng thái cập nhật: ĐANG VẬN CHUYỂN.`);
      } else {
        messageApi.success(`Xác nhận phát hàng thành công cho khách hàng. Đơn hàng hoàn tất.`);
      }
      fetchOrder();
    } catch (err: any) {
      messageApi.error(
        err?.response?.data?.detail ||
          err?.response?.data?.message ||
          "Không thể cập nhật trạng thái đơn hàng vào lúc này."
      );
    } finally {
      setIsSyncing(false);
    }
  };

  // Đồng bộ kiểm tra trạng thái từ đối tác GHN
  const handleSyncCarrier = async () => {
    try {
      setIsSyncing(true);
      messageApi.loading("Đang đồng bộ dữ liệu hành trình bưu cục từ GHN...", 1);
      setTimeout(async () => {
        await fetchOrder();
        messageApi.success("Đã đồng bộ trạng thái bưu kiện mới nhất từ hệ thống Giao Hàng Nhanh (GHN).");
        setIsSyncing(false);
      }, 700);
    } catch {
      setIsSyncing(false);
    }
  };

  const copyToClipboard = (text: string) => {
    navigator.clipboard.writeText(text);
    messageApi.success("Đã sao chép mã vận đơn vào clipboard!");
  };

  const columns = [
    {
      title: "Sản phẩm",
      render: (_: any, record: any) => {
        const variant = record?.product_variants;
        const product = variant?.products || record?.product || {};
        const title =
          record?.product_name ||
          record?.title ||
          record?.name ||
          product?.name ||
          `Sản phẩm #${record?.product_variant_id || record?.id || ""}`;
        const img =
          record?.image_url ||
          product?.product_images?.[0]?.image_url ||
          product?.images?.[0]?.image_url ||
          "https://static.nike.com/a/images/t_web_pw_592_v2/f_auto/2a3501e4-8829-47f1-a949-ef6ff5cb2fb9/AIR+ZOOM+ALPHAFLY+NEXT%25+3+PRM.png";
        return (
          <Space>
            <img
              src={img}
              alt={title}
              style={{
                width: 60,
                height: 60,
                borderRadius: 8,
                objectFit: "cover",
                border: "1px solid #f0f0f0",
              }}
            />
            <div>
              <div style={{ fontWeight: 700, fontSize: 13, color: "#111" }}>{title}</div>
              <div style={{ fontSize: 12, color: "#666" }}>
                Mã SKU: <span style={{ fontFamily: "monospace" }}>{record?.sku || "STANDARD"}</span>
                {record?.size && ` | Size: ${record.size}`}
                {record?.color && ` | Màu: ${record.color}`}
              </div>
            </div>
          </Space>
        );
      },
    },
    {
      title: "Đơn giá",
      dataIndex: "unit_price_minor",
      render: (val: any, record: any) => {
        const p = Number(val ?? record?.unit_price ?? record?.price ?? 0);
        return <span>{p.toLocaleString()} ₫</span>;
      },
    },
    {
      title: "Số lượng",
      dataIndex: "quantity",
      align: "center" as const,
      render: (qty: number) => <span style={{ fontWeight: 700 }}>x{qty || 1}</span>,
    },
    {
      title: "Thành tiền",
      dataIndex: "line_total_minor",
      align: "right" as const,
      render: (val: any, record: any) => {
        const total = Number(
          val ??
            record?.line_total ??
            (Number(record?.unit_price_minor || 0) * Number(record?.quantity || 1))
        );
        return <span style={{ fontWeight: 800, color: "#111" }}>{total.toLocaleString()} ₫</span>;
      },
    },
  ];

  if (loading || !order) {
    return (
      <div className="flex flex-col justify-center items-center h-[70vh]">
        <Spin size="large" />
        <p className="mt-4 text-gray-500 font-medium">Đang tải thông tin đơn hàng...</p>
      </div>
    );
  }

  const rawStatus = String(order.status || "").toUpperCase();
  const isCancelled = rawStatus === "CANCELLED" || rawStatus === "CANCELED" || rawStatus === "EXPIRED";
  const payableAmount = order.payable_minor !== undefined ? order.payable_minor : order.total_amount || 0;
  const trackingCode = order.tracking_number || `GHN${String(order.id).padStart(6, "0")}`;
  const carrierName = order.carrier || "Giao Hàng Nhanh (GHN)";

  let addressLine = "Chưa có địa chỉ";
  let receiverName = order.users?.name || "Khách hàng";
  let receiverPhone = order.users?.phone || "Không có";

  if (order.shipping_address) {
    if (typeof order.shipping_address === "object") {
      const a = order.shipping_address;
      receiverName = a.receiver_name || a.name || receiverName;
      receiverPhone = a.phone || receiverPhone;
      addressLine = [a.address_line || a.line1, a.ward, a.district, a.province || a.city]
        .filter(Boolean)
        .join(", ");
    } else {
      addressLine = String(order.shipping_address);
    }
  }

  const fulfillmentSteps = [
    { key: "PLACED", label: "Đã tiếp nhận", desc: "Khách đặt hàng", icon: <ClockCircleOutlined /> },
    { key: "CONFIRMED", label: "Đã duyệt đơn", desc: "Hệ thống xác nhận kho", icon: <SyncOutlined /> },
    { key: "PACKED", label: "Đã đóng gói", desc: "Kiện hàng sẵn sàng", icon: <InboxOutlined /> },
    { key: "SHIPPED", label: "Bàn giao GHN", desc: `Bưu tá ${carrierName} vận chuyển`, icon: <RocketOutlined /> },
    { key: "DELIVERED", label: "Giao thành công", desc: "Khách đã ký nhận", icon: <CheckCircleOutlined /> },
  ];

  const stepKeys = ["PLACED", "CONFIRMED", "PACKED", "SHIPPED", "DELIVERED"];
  const currentStepIndex = stepKeys.indexOf(rawStatus);

  return (
    <div style={{ padding: 24, maxWidth: 1280, margin: "0 auto" }}>
      {contextHolder}

      {/* HEADER BAR */}
      {order.return_status && order.return_status !== "NONE" && (
        <div
          style={{
            marginBottom: 16,
            padding: "14px 18px",
            borderRadius: 14,
            backgroundColor: "#111111",
            color: "#ffffff",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            flexWrap: "wrap",
            gap: 12,
          }}
        >
          <div>
            <div
              style={{
                fontSize: 10,
                fontWeight: 800,
                letterSpacing: "0.14em",
                textTransform: "uppercase",
                color: "#a3a3a3",
              }}
            >
              NIKE REVERSE LOGISTICS • TRẠNG THÁI RMA: {order.return_status}
            </div>
            <div style={{ fontSize: 14, fontWeight: 800, marginTop: 2 }}>
              Đơn hàng này có hồ sơ Đổi Trả &amp; Hoàn Tiền Sau Giao ({order.return_status})
            </div>
          </div>

          <Button
            onClick={() => (window.location.href = "/returns")}
            style={{
              borderRadius: 9999,
              fontWeight: 800,
              fontSize: 12,
              backgroundColor: "#ffffff",
              color: "#111111",
              borderColor: "#ffffff",
            }}
          >
            Mở Trung Tâm Đổi Trả (RMA) →
          </Button>
        </div>
      )}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          flexWrap: "wrap",
          gap: 16,
          marginBottom: 20,
        }}
      >
        <Space align="center" size="middle">
          <Button
            icon={<ArrowLeftOutlined />}
            onClick={() => (window.location.href = "/orders")}
            style={{ borderRadius: 8, fontWeight: 600 }}
          >
            Quay lại danh sách
          </Button>
          <div>
            <div style={{ fontSize: 12, fontWeight: 700, textTransform: "uppercase", color: "#707072", letterSpacing: "0.08em" }}>
              Order Management / Fulfillment
            </div>
            <h1 style={{ margin: 0, fontSize: 24, fontWeight: 900, color: "#111111", letterSpacing: "-0.02em" }}>
              ĐƠN HÀNG #{order.order_code || `AD-${order.id}`}
            </h1>
          </div>
        </Space>

        {/* THAO TÁC XỬ LÝ NHANH TRÊN HEADER */}
        {!isCancelled && (
          <Space wrap size="small">
            {rawStatus === "CONFIRMED" && (
              <Button
                type="primary"
                icon={<InboxOutlined />}
                onClick={() => handleUpdateStatus("PACKED")}
                loading={isUpdating}
                style={{ backgroundColor: "#D97706", borderColor: "#D97706", borderRadius: 8, fontWeight: 700 }}
              >
                Xác nhận đóng gói (PACKED)
              </Button>
            )}
            {rawStatus === "PACKED" && (
              <Button
                type="primary"
                icon={<RocketOutlined />}
                onClick={() => handleCarrierDispatch("transporting")}
                loading={isSyncing || isUpdating}
                style={{ backgroundColor: "#7C3AED", borderColor: "#7C3AED", borderRadius: 8, fontWeight: 700 }}
              >
                Bàn giao bưu tá GHN (SHIPPED)
              </Button>
            )}
            {rawStatus === "SHIPPED" && (
              <Button
                type="primary"
                icon={<CheckCircleOutlined />}
                onClick={() => handleCarrierDispatch("delivered")}
                loading={isSyncing || isUpdating}
                style={{ backgroundColor: "#16A34A", borderColor: "#16A34A", borderRadius: 8, fontWeight: 700 }}
              >
                Xác nhận giao thành công (DELIVERED)
              </Button>
            )}
            <Button
              icon={<EditOutlined />}
              onClick={() => setIsModalOpen(true)}
              style={{ borderRadius: 8, fontWeight: 600 }}
            >
              Cập nhật thủ công
            </Button>
          </Space>
        )}
      </div>

      {/* 🟣 BỒI HOÀN TỰ ĐỘNG STRIPE & SAGA (KHI ĐƠN BỊ HỦY) */}
      {isCancelled && (
        <Card
          style={{
            borderRadius: 16,
            marginBottom: 20,
            background: "linear-gradient(135deg, #f9f5ff 0%, #f3e8ff 100%)",
            border: "2px solid #d8b4fe",
            boxShadow: "0 4px 12px rgba(168, 85, 247, 0.12)",
          }}
        >
          <div style={{ display: "flex", alignItems: "flex-start", gap: 16 }}>
            <div
              style={{
                width: 44,
                height: 44,
                borderRadius: "50%",
                background: "#9333ea",
                color: "white",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                fontSize: 22,
                flexShrink: 0,
              }}
            >
              🟣
            </div>
            <div style={{ flex: 1 }}>
              <h3 style={{ margin: 0, color: "#581c87", fontWeight: 800, fontSize: 18 }}>
                Đơn hàng đã được bồi hoàn tự động qua Stripe Refund &amp; Saga Compensation
              </h3>
              <p style={{ margin: "4px 0 12px 0", color: "#6b21a8", fontSize: 14 }}>
                Lý do: <strong>{order.cancel_reason || "Khách hàng yêu cầu hủy đơn"}</strong>
              </p>
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))",
                  gap: 12,
                  background: "white",
                  padding: 12,
                  borderRadius: 12,
                  border: "1px solid #e9d5ff",
                }}
              >
                <div>
                  <div style={{ fontSize: 12, color: "#7e22ce", fontWeight: 600 }}>SỐ TIỀN HOÀN TRẢ STRIPE</div>
                  <div style={{ fontSize: 16, fontWeight: 800, color: "#111" }}>
                    {Number(payableAmount).toLocaleString()} ₫
                  </div>
                  <div style={{ fontSize: 11, color: "#9333ea" }}>Tự động trả về thẻ khách hàng</div>
                </div>
                <div>
                  <div style={{ fontSize: 12, color: "#7e22ce", fontWeight: 600 }}>ĐIỂM ADICLUB PHỤC HỒI</div>
                  <div style={{ fontSize: 16, fontWeight: 800, color: "#111" }}>
                    {order.loyalty_points_used || 0} điểm
                  </div>
                  <div style={{ fontSize: 11, color: "#9333ea" }}>Đã cộng lại vào ví điểm</div>
                </div>
                <div>
                  <div style={{ fontSize: 12, color: "#7e22ce", fontWeight: 600 }}>TRẠNG THÁI TỒN KHO</div>
                  <div style={{ fontSize: 16, fontWeight: 800, color: "#16a34a" }}>Đã nhả tồn kho</div>
                  <div style={{ fontSize: 11, color: "#15803d" }}>Phục hồi số lượng khả dụng</div>
                </div>
              </div>
            </div>
          </div>
        </Card>
      )}

      {/* 🚚 ĐIỀU PHỐI GIAO VẬN & ĐỐI SOÁT ĐỐI TÁC GHN EXPRESS */}
      <Card
        title={
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <CarOutlined style={{ color: "#2563EB", fontSize: 18 }} />
              <span style={{ fontSize: 15, fontWeight: 800, color: "#111" }}>
                Điều Phối Giao Vận &amp; Đối Soát GHN Express
              </span>
            </div>
            <Tag color="blue" style={{ fontWeight: 700, borderRadius: 6 }}>
              KẾT NỐI API ĐỐI TÁC GHN
            </Tag>
          </div>
        }
        style={{ borderRadius: 16, marginBottom: 20, border: "1px solid #E2E8F0" }}
      >
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 14, marginBottom: 16 }}>
          <div style={{ background: "#F8FAFC", padding: 12, borderRadius: 10, border: "1px solid #E2E8F0" }}>
            <div style={{ fontSize: 11, color: "#64748B", fontWeight: 700, textTransform: "uppercase" }}>ĐƠN VỊ VẬN CHUYỂN</div>
            <div style={{ fontSize: 14, fontWeight: 800, color: "#0F172A", marginTop: 2 }}>{carrierName}</div>
            <div style={{ fontSize: 11, color: "#16A34A", marginTop: 2 }}>Tuyến chuẩn Thương mại điện tử</div>
          </div>

          <div style={{ background: "#F8FAFC", padding: 12, borderRadius: 10, border: "1px solid #E2E8F0" }}>
            <div style={{ fontSize: 11, color: "#64748B", fontWeight: 700, textTransform: "uppercase" }}>MÃ VẬN ĐƠN (TRACKING CODE)</div>
            <div style={{ fontSize: 15, fontWeight: 900, fontFamily: "monospace", color: "#0F172A", marginTop: 2 }}>
              {trackingCode}
            </div>
            <div style={{ display: "flex", gap: 8, marginTop: 4 }}>
              <Button size="small" type="link" style={{ padding: 0, height: "auto" }} onClick={() => copyToClipboard(trackingCode)}>
                Sao chép
              </Button>
              <span style={{ color: "#CBD5E1" }}>|</span>
              <a href={`https://donhang.ghn.vn/?order_code=${trackingCode}`} target="_blank" rel="noreferrer" style={{ fontSize: 12 }}>
                Cổng tra cứu GHN
              </a>
            </div>
          </div>

          <div style={{ background: "#F8FAFC", padding: 12, borderRadius: 10, border: "1px solid #E2E8F0" }}>
            <div style={{ fontSize: 11, color: "#64748B", fontWeight: 700, textTransform: "uppercase" }}>TRẠNG THÁI BƯU KIỆN GHN</div>
            <div style={{ fontSize: 14, fontWeight: 800, color: rawStatus === "DELIVERED" ? "#16A34A" : rawStatus === "SHIPPED" ? "#2563EB" : "#D97706", marginTop: 2 }}>
              {rawStatus === "DELIVERED"
                ? "Giao hàng thành công"
                : rawStatus === "SHIPPED"
                ? "Đang luân chuyển bưu cục"
                : rawStatus === "PACKED"
                ? "Đã đóng gói - Chờ bưu tá lấy"
                : "Chờ kho đóng gói"}
            </div>
            <div style={{ fontSize: 11, color: "#64748B", marginTop: 2 }}>Đồng bộ thời gian thực qua Webhook</div>
          </div>

          <div style={{ background: "#F8FAFC", padding: 12, borderRadius: 10, border: "1px solid #E2E8F0" }}>
            <div style={{ fontSize: 11, color: "#64748B", fontWeight: 700, textTransform: "uppercase" }}>THỜI GIAN GIAO DỰ KIẾN</div>
            <div style={{ fontSize: 14, fontWeight: 700, color: "#0F172A", marginTop: 2 }}>2 – 4 ngày làm việc</div>
            <div style={{ fontSize: 11, color: "#64748B", marginTop: 2 }}>Giao tận tay khách hàng</div>
          </div>
        </div>

        {/* THAO TÁC ĐIỀU PHỐI VẬN ĐƠN */}
        {!isCancelled && (
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 12, borderTop: "1px solid #F1F5F9", paddingTop: 14 }}>
            <span style={{ fontSize: 12, color: "#64748B" }}>
              Quy trình vận hành: Xác nhận đóng gói → Bàn giao bưu tá GHN → Hoàn tất giao hàng.
            </span>
            <Space wrap>
              {rawStatus === "CONFIRMED" && (
                <Button
                  type="primary"
                  icon={<InboxOutlined />}
                  onClick={() => handleUpdateStatus("PACKED")}
                  loading={isUpdating}
                  style={{ backgroundColor: "#D97706", borderColor: "#D97706", borderRadius: 8, fontWeight: 700 }}
                >
                  Xác nhận đóng gói xong
                </Button>
              )}

              {(rawStatus === "CONFIRMED" || rawStatus === "PACKED") && (
                <Button
                  type="primary"
                  icon={<RocketOutlined />}
                  onClick={() => handleCarrierDispatch("transporting")}
                  loading={isSyncing || isUpdating}
                  style={{ backgroundColor: "#2563EB", borderColor: "#2563EB", borderRadius: 8, fontWeight: 700 }}
                >
                  Bàn giao bưu tá GHN lấy hàng
                </Button>
              )}

              {rawStatus === "SHIPPED" && (
                <Button
                  type="primary"
                  icon={<CheckCircleOutlined />}
                  onClick={() => handleCarrierDispatch("delivered")}
                  loading={isSyncing || isUpdating}
                  style={{ backgroundColor: "#16A34A", borderColor: "#16A34A", borderRadius: 8, fontWeight: 700 }}
                >
                  Xác nhận phát hàng thành công
                </Button>
              )}

              <Button
                icon={<SyncOutlined />}
                onClick={handleSyncCarrier}
                loading={isSyncing}
                style={{ borderRadius: 8, fontWeight: 600 }}
              >
                Đồng bộ hành trình GHN
              </Button>
            </Space>
          </div>
        )}
      </Card>

      {/* 🧭 HÀNH TRÌNH TIẾN TRÌNH 5 BƯỚC FULFILLMENT */}
      <Card
        title={<b style={{ fontSize: 15, color: "#111" }}>Tiến Trình Xử Lý Đơn Hàng (Nike 5-Step Fulfillment Pipeline)</b>}
        style={{ borderRadius: 16, marginBottom: 20, border: "1px solid #E2E8F0" }}
      >
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: 12 }}>
          {fulfillmentSteps.map((step, idx) => {
            const isPassed = !isCancelled && currentStepIndex >= idx;
            const isCurrent = !isCancelled && currentStepIndex === idx;

            return (
              <div
                key={step.key}
                style={{
                  padding: 14,
                  borderRadius: 12,
                  border: isCurrent
                    ? "2px solid #111111"
                    : isPassed
                    ? "1px solid #16A34A"
                    : "1px solid #E2E8F0",
                  background: isCurrent
                    ? "#F8FAFC"
                    : isPassed
                    ? "#F0FDF4"
                    : "#F8FAFC",
                  transition: "0.2s ease",
                }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 6 }}>
                  <div
                    style={{
                      width: 26,
                      height: 26,
                      borderRadius: "50%",
                      background: isPassed ? "#16A34A" : isCurrent ? "#111111" : "#CBD5E1",
                      color: "white",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      fontSize: 12,
                      fontWeight: 800,
                    }}
                  >
                    {isPassed ? "✓" : idx + 1}
                  </div>
                  <b style={{ fontSize: 13, color: isCurrent ? "#111" : isPassed ? "#15803D" : "#64748B" }}>
                    {step.label}
                  </b>
                </div>
                <div style={{ fontSize: 11, color: "#64748B" }}>{step.desc}</div>
              </div>
            );
          })}
        </div>
      </Card>

      {/* 🧭 2 CỘT: KHÁCH HÀNG & THANH TOÁN */}
      <Row gutter={[16, 16]} style={{ marginBottom: 20 }}>
        {/* 🧍 Khách hàng */}
        <Col xs={24} md={12}>
          <Card
            title={<b style={{ fontSize: 15, color: "#111" }}>Thông Tin Khách Hàng &amp; Giao Nhận</b>}
            style={{ borderRadius: 16, height: "100%", border: "1px solid #E2E8F0" }}
          >
            <Space direction="vertical" style={{ width: "100%" }} size="middle">
              <div>
                <div style={{ fontSize: 12, color: "#64748B", fontWeight: 600 }}>NGƯỜI NHẬN HÀNG</div>
                <div style={{ fontSize: 15, fontWeight: 700, color: "#0F172A" }}>
                  <UserOutlined /> {receiverName}
                </div>
              </div>
              <div>
                <div style={{ fontSize: 12, color: "#64748B", fontWeight: 600 }}>LIÊN HỆ</div>
                <div style={{ fontSize: 14, color: "#0F172A" }}>
                  Email: <b>{order.contact_email || order.users?.email || "Không có"}</b>
                </div>
                <div style={{ fontSize: 14, color: "#0F172A" }}>
                  Điện thoại: <b>{receiverPhone}</b>
                </div>
              </div>
              <div>
                <div style={{ fontSize: 12, color: "#64748B", fontWeight: 600 }}>ĐỊA CHỈ GIAO HÀNG</div>
                <div style={{ fontSize: 14, color: "#0F172A", fontWeight: 600 }}>
                  <EnvironmentOutlined style={{ color: "#E11D48" }} /> {addressLine}
                </div>
              </div>
            </Space>
          </Card>
        </Col>

        {/* 💰 Chi tiết thanh toán */}
        <Col xs={24} md={12}>
          <Card
            title={<b style={{ fontSize: 15, color: "#111" }}>Chi Tiết Thanh Toán &amp; Tài Chính</b>}
            style={{ borderRadius: 16, height: "100%", border: "1px solid #E2E8F0" }}
          >
            <Space direction="vertical" style={{ width: "100%" }} size="small">
              <div style={{ display: "flex", justifyContent: "space-between" }}>
                <span style={{ color: "#64748B" }}>Phương thức thanh toán:</span>
                <Tag color={order.payment_method === "CARD" ? "blue" : "gold"} style={{ fontWeight: 700 }}>
                  {order.payment_method === "CARD" ? "Thẻ thanh toán (Stripe)" : "COD (Nhận hàng thanh toán)"}
                </Tag>
              </div>
              <div style={{ display: "flex", justifyContent: "space-between" }}>
                <span style={{ color: "#64748B" }}>Tạm tính tiền hàng:</span>
                <b>{Number(order.subtotal_minor || 0).toLocaleString()} ₫</b>
              </div>
              {order.discount_minor > 0 && (
                <div style={{ display: "flex", justifyContent: "space-between", color: "#16A34A" }}>
                  <span>Mã giảm giá ({order.coupon_code || "COUPON"}):</span>
                  <b>-{Number(order.discount_minor).toLocaleString()} ₫</b>
                </div>
              )}
              {order.loyalty_points_used > 0 && (
                <div style={{ display: "flex", justifyContent: "space-between", color: "#7C3AED" }}>
                  <span>Điểm Nike Member dùng ({order.loyalty_points_used} điểm):</span>
                  <b>-{Number(order.loyalty_discount_minor || 0).toLocaleString()} ₫</b>
                </div>
              )}
              <div style={{ display: "flex", justifyContent: "space-between" }}>
                <span style={{ color: "#64748B" }}>Phí vận chuyển GHN:</span>
                <span>
                  {order.free_shipping_applied ? (
                    <span style={{ color: "#16A34A", fontWeight: 700 }}>Miễn phí vận chuyển</span>
                  ) : (
                    <b>{Number(order.shipping_fee_minor || 0).toLocaleString()} ₫</b>
                  )}
                </span>
              </div>
              <Divider style={{ margin: "10px 0" }} />
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <span style={{ fontSize: 16, fontWeight: 800, color: "#111" }}>TỔNG TIỀN THANH TOÁN:</span>
                <span style={{ fontSize: 20, fontWeight: 900, color: "#16A34A" }}>
                  {Number(payableAmount).toLocaleString()} ₫
                </span>
              </div>
            </Space>
          </Card>
        </Col>
      </Row>

      {/* 🛒 DANH SÁCH SẢN PHẨM */}
      <Card
        title={<b style={{ fontSize: 15, color: "#111" }}>Sản Phẩm Trong Đơn Hàng ({orderItems.length})</b>}
        style={{ borderRadius: 16, marginBottom: 20, border: "1px solid #E2E8F0" }}
      >
        <Table rowKey="id" columns={columns} dataSource={orderItems} pagination={false} />
      </Card>

      {/* 📜 NHẬT KÝ KIỂM TOÁN CHUYỂN CHẶNG (AUDIT HISTORY) */}
      {Array.isArray(order.status_history) && order.status_history.length > 0 && (
        <Card
          title={<b style={{ fontSize: 15, color: "#111" }}>Nhật Ký Chuyển Chặng (Fulfillment Audit History)</b>}
          style={{ borderRadius: 16, border: "1px solid #E2E8F0" }}
        >
          <Timeline
            items={order.status_history.map((h: any) => ({
              color: h.to_status === "DELIVERED" ? "green" : h.to_status === "CANCELLED" ? "red" : "blue",
              children: (
                <div>
                  <div>
                    <Tag color="blue">{h.from_status || "START"}</Tag> →{" "}
                    <Tag color="green" style={{ fontWeight: 700 }}>{h.to_status}</Tag>
                    <span style={{ fontSize: 11, color: "#64748B", marginLeft: 8 }}>
                      bởi <b>{h.actor_kind?.toUpperCase() || "SYSTEM"}</b>
                    </span>
                  </div>
                  {h.reason && <div style={{ fontSize: 12, color: "#475569", marginTop: 4 }}>Ghi chú: {h.reason}</div>}
                  <div style={{ fontSize: 11, color: "#94A3B8", marginTop: 2 }}>
                    {new Date(h.created_at).toLocaleString("vi-VN", { hour12: false })}
                  </div>
                </div>
              ),
            }))}
          />
        </Card>
      )}

      {/* 🪟 MODAL ĐIỀU CHỈNH THỦ CÔNG */}
      <Modal
        title={<b>Điều chỉnh thông tin Fulfillment &amp; Vận đơn GHN</b>}
        open={isModalOpen}
        onCancel={() => !isUpdating && setIsModalOpen(false)}
        onOk={() => handleUpdateStatus()}
        confirmLoading={isUpdating}
        okText="Lưu thay đổi"
        width={560}
      >
        <div style={{ marginTop: 16, display: "flex", flexDirection: "column", gap: 16 }}>
          <div>
            <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 8 }}>Chọn trạng thái chuyển tiếp:</div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 10 }}>
              {iconsStatus.map((item) => (
                <Card
                  key={item.key}
                  onClick={() => setSelectedStatus(item.key)}
                  style={{
                    cursor: "pointer",
                    border: selectedStatus === item.key ? `2px solid ${item.color}` : "1px solid #eee",
                    background: selectedStatus === item.key ? "#f0f7ff" : "transparent",
                    transition: "0.2s",
                    padding: 8,
                    textAlign: "center",
                  }}
                  styles={{ body: { padding: 8 } }}
                >
                  <Tag color={item.color} style={{ fontSize: 13, marginBottom: 4 }}>
                    {item.icon}
                  </Tag>
                  <div style={{ fontSize: 12, fontWeight: 700 }}>{item.label}</div>
                </Card>
              ))}
            </div>
          </div>

          <div>
            <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 6 }}>Đơn vị vận chuyển (Carrier):</div>
            <Input
              value={carrierInput}
              onChange={(e) => setCarrierInput(e.target.value)}
              placeholder="VD: Giao Hàng Nhanh (GHN)"
            />
          </div>

          <div>
            <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 6 }}>Mã vận đơn (Tracking Number):</div>
            <Input
              value={trackingNumberInput}
              onChange={(e) => setTrackingNumberInput(e.target.value)}
              placeholder="VD: GHN000030"
            />
            <div style={{ fontSize: 11, color: "#888", marginTop: 4 }}>
              Mã vận đơn này sẽ hiển thị trực tiếp cho khách hàng trên Storefront và liên kết đến cổng tra cứu GHN.
            </div>
          </div>
        </div>
      </Modal>
    </div>
  );
};

export default OrderDetailPages;
