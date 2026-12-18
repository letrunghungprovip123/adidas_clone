import React, { useEffect, useState, useMemo } from "react";
import {
  Table,
  Input,
  Button,
  Space,
  Modal,
  message,
  Form,
  Switch,
  Select,
  InputNumber,
  DatePicker,
  Card,
  Tag,
  Tooltip,
} from "antd";
import {
  EditOutlined,
  DeleteOutlined,
  PlusOutlined,
  ReloadOutlined,
  DownloadOutlined,
  CopyOutlined,
  SearchOutlined,
  CheckCircleOutlined,
  CloseCircleOutlined,
} from "@ant-design/icons";
import {
  getDiscount,
  createDiscount,
  updateDiscount,
  deleteDiscount,
} from "../../api/discountApi";
import dayjs from "dayjs";
import type { ColumnsType } from "antd/es/table";

const { Option } = Select;

const DiscountPages: React.FC = () => {
  const [discounts, setDiscounts] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [searchText, setSearchText] = useState("");
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingDiscount, setEditingDiscount] = useState<any | null>(null);
  const [form] = Form.useForm();
  const [messageApi, contextHolder] = message.useMessage();

  // 📦 Lấy danh sách mã giảm giá
  const fetchDiscounts = async () => {
    try {
      setLoading(true);
      const res = await getDiscount();
      const list = res.data?.data || res.data || [];
      setDiscounts(Array.isArray(list) ? list : (list?.data || []));
    } catch {
      messageApi.error("Không thể tải danh sách mã giảm giá!");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchDiscounts();
  }, []);

  // 📊 Thống kê nhanh khuyến mãi
  const stats = useMemo(() => {
    let activeCount = 0;
    let totalRedeemed = 0;

    discounts.forEach((d) => {
      const isActive = d.status === "ACTIVE" || d.is_active === true;
      if (isActive) activeCount++;
      totalRedeemed += Number(d.redeemed_count ?? d.used_count ?? 0);
    });

    return {
      total: discounts.length,
      activeCount,
      inactiveCount: discounts.length - activeCount,
      totalRedeemed,
    };
  }, [discounts]);

  // 🔎 Lọc kết quả tìm kiếm
  const filteredDiscounts = useMemo(() => {
    return discounts.filter((d) => {
      const q = searchText.trim().toLowerCase();
      if (!q) return true;
      return (
        String(d.code || "").toLowerCase().includes(q) ||
        String(d.description || "").toLowerCase().includes(q)
      );
    });
  }, [discounts, searchText]);

  const copyToClipboard = (code: string) => {
    navigator.clipboard.writeText(code);
    messageApi.success(`Đã sao chép mã voucher: ${code}`);
  };

  // 📥 Xuất danh sách voucher ra Excel / CSV
  const handleExportCSV = () => {
    if (!discounts || discounts.length === 0) {
      messageApi.warning("Chưa có dữ liệu để xuất!");
      return;
    }

    try {
      const headers = [
        "Mã Voucher",
        "Mô Tả",
        "Loại Giảm Giá",
        "Giá Trị",
        "Đơn Tối Thiểu (VNĐ)",
        "Đã Dùng / Giới Hạn",
        "Trạng Thái",
      ];

      const rows = filteredDiscounts.map((d) => {
        const isPercent = d.discount_type === "PERCENT";
        const val = isPercent
          ? `${(d.percent_bps ? d.percent_bps / 100 : d.value) || 0}%`
          : `${Number(d.fixed_amount_minor ?? d.value ?? 0).toLocaleString()} ₫`;

        return [
          `"${d.code}"`,
          `"${(d.description || "").replace(/"/g, '""')}"`,
          `"${isPercent ? "Phần trăm" : "Cố định"}"`,
          `"${val}"`,
          `"${Number(d.min_order_minor ?? 0)}"`,
          `"${d.redeemed_count || 0}/${d.usage_limit || "∞"}"`,
          `"${d.status || "ACTIVE"}"`,
        ];
      });

      const csvContent =
        "\uFEFF" + [headers.join(","), ...rows.map((r) => r.join(","))].join("\n");
      const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `Danh_Sach_Voucher_Nike_${dayjs().format("YYYYMMDD_HHmmss")}.csv`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);

      messageApi.success("Đã xuất danh sách mã giảm giá thành công!");
    } catch {
      messageApi.error("Không thể xuất file vào lúc này!");
    }
  };

  // 🗑️ Xóa mã giảm giá
  const handleDelete = async (id: number) => {
    Modal.confirm({
      title: "Xác nhận xóa voucher",
      content: "Bạn có chắc muốn xóa mã giảm giá này khỏi hệ thống?",
      okText: "Xóa",
      cancelText: "Hủy",
      okButtonProps: { danger: true },
      onOk: async () => {
        try {
          await deleteDiscount(id);
          messageApi.success("Đã xóa mã giảm giá thành công!");
          fetchDiscounts();
        } catch {
          messageApi.error("Lỗi khi xóa mã giảm giá!");
        }
      },
    });
  };

  // 💾 Gửi form thêm/sửa
  const handleSubmit = async () => {
    try {
      const values = await form.validateFields();
      const isPercent = values.discount_type === "percent" || values.discount_type === "PERCENT";
      const payload: any = {
        code: String(values.code || "").trim().toUpperCase(),
        description: values.description,
        discount_type: isPercent ? "PERCENT" : "FIXED",
        usage_limit: values.usage_limit ? Number(values.usage_limit) : 1000,
        min_order_minor: values.min_order_amount ? Number(values.min_order_amount) : 0,
        currency: "VND",
        starts_at: values.valid_from ? values.valid_from.toISOString() : new Date().toISOString(),
        ends_at: values.valid_to ? values.valid_to.toISOString() : null,
        status: values.is_active ? "ACTIVE" : "INACTIVE",
        is_active: Boolean(values.is_active),
      };

      if (isPercent) {
        payload.percent_bps = Math.round(Number(values.value) * 100);
      } else {
        payload.fixed_amount_minor = Number(values.value);
      }

      if (editingDiscount) {
        await updateDiscount(payload, editingDiscount.id);
        messageApi.success("Cập nhật mã giảm giá thành công!");
      } else {
        await createDiscount(payload);
        messageApi.success("Tạo voucher khuyến mãi mới thành công!");
      }

      setIsModalOpen(false);
      form.resetFields();
      fetchDiscounts();
    } catch {
      messageApi.error("Vui lòng kiểm tra lại thông tin nhập!");
    }
  };

  // ⚙️ Cột bảng
  const columns: ColumnsType<any> = [
    {
      title: "Mã Khuyến Mãi",
      dataIndex: "code",
      render: (code: string) => (
        <div className="flex items-center gap-1.5">
          <span className="font-mono text-xs font-black text-gray-900">{code}</span>
          <Tooltip title="Sao chép mã">
            <Button
              type="text"
              size="small"
              icon={<CopyOutlined className="text-gray-400" />}
              onClick={() => copyToClipboard(code)}
              className="h-5 w-5 p-0"
            />
          </Tooltip>
        </div>
      ),
    },
    {
      title: "Mô Tả Chương Trình",
      dataIndex: "description",
      render: (d: string) => <span className="text-xs text-gray-700">{d || "—"}</span>,
    },
    {
      title: "Loại Giảm Giá",
      dataIndex: "discount_type",
      render: (val: string) => {
        const v = String(val || "").toUpperCase();
        return (
          <Tag color={v === "PERCENT" ? "blue" : "purple"} className="font-bold">
            {v === "PERCENT" ? "Phần trăm (%)" : "Số tiền cố định"}
          </Tag>
        );
      },
    },
    {
      title: "Mức Giảm",
      render: (_: any, record: any) => {
        const type = String(record.discount_type || "").toUpperCase();
        if (type === "PERCENT") {
          const pct =
            record.percent_bps !== undefined && record.percent_bps !== null
              ? record.percent_bps / 100
              : record.value || 0;
          return <span className="font-mono text-xs font-black text-blue-600">-{pct}%</span>;
        }
        const amt = Number(record.fixed_amount_minor ?? record.value ?? 0);
        return (
          <span className="font-mono text-xs font-black text-purple-600">
            -{amt.toLocaleString("vi-VN")} ₫
          </span>
        );
      },
    },
    {
      title: "Lượt Đã Dùng / Hạn Mức",
      render: (_: any, r: any) => {
        const used = r.redeemed_count ?? r.used_count ?? 0;
        const limit = r.usage_limit ?? "Không giới hạn";
        return (
          <span className="text-xs font-semibold text-gray-800">
            {used} / {limit}
          </span>
        );
      },
    },
    {
      title: "Thời Hạn Hiệu Lực",
      render: (_: any, r: any) => {
        const from = r.starts_at || r.valid_from;
        const to = r.ends_at || r.valid_to;
        return (
          <span className="text-[11px] text-gray-500">
            {from
              ? `${dayjs(from).format("DD/MM/YYYY")} → ${
                  to ? dayjs(to).format("DD/MM/YYYY") : "Vô thời hạn"
                }`
              : "Không giới hạn"}
          </span>
        );
      },
    },
    {
      title: "Trạng Thái",
      align: "center",
      render: (_: any, r: any) => {
        const isActive = r.status === "ACTIVE" || r.is_active === true;
        return isActive ? (
          <Tag color="green" className="font-bold">
            Đang hoạt động
          </Tag>
        ) : (
          <Tag color="default" className="text-gray-400">
            Tạm dừng
          </Tag>
        );
      },
    },
    {
      title: "Thao Tác",
      align: "center",
      render: (_: any, record: any) => (
        <Space size="small">
          <Button
            size="small"
            icon={<EditOutlined />}
            onClick={() => {
              setEditingDiscount(record);
              const isPercent =
                record.discount_type === "PERCENT" || record.discount_type === "percent";
              const val = isPercent
                ? record.percent_bps !== undefined && record.percent_bps !== null
                  ? record.percent_bps / 100
                  : record.value
                : record.fixed_amount_minor ?? record.value;
              const start = record.starts_at || record.valid_from;
              const end = record.ends_at || record.valid_to;

              form.setFieldsValue({
                ...record,
                discount_type: isPercent ? "percent" : "fixed",
                value: val,
                min_order_amount: record.min_order_minor ?? record.min_order_amount ?? 0,
                usage_limit: record.usage_limit,
                valid_from: start ? dayjs(start) : null,
                valid_to: end ? dayjs(end) : null,
                is_active: record.status === "ACTIVE" || record.is_active === true,
              });
              setIsModalOpen(true);
            }}
            style={{ borderRadius: 6 }}
          />
          <Button
            size="small"
            danger
            icon={<DeleteOutlined />}
            onClick={() => handleDelete(record.id)}
            style={{ borderRadius: 6 }}
          />
        </Space>
      ),
    },
  ];

  return (
    <div style={{ padding: 24 }}>
      {contextHolder}

      {/* 🚀 HEADER KHUYẾN MÃI & PROMOTION */}
      <div className="mb-6 flex flex-col justify-between gap-4 rounded-2xl border border-gray-200 bg-white p-5 shadow-sm sm:flex-row sm:items-center sm:p-6">
        <div>
          <div className="flex items-center gap-2">
            <span className="font-mono text-xs font-black uppercase tracking-wider text-gray-500">
              Nike Promotion &amp; Coupon Engine
            </span>
          </div>
          <h1 className="mt-1 text-2xl font-black tracking-tight text-gray-900 sm:text-3xl">
            QUẢN LÝ MÃ GIẢM GIÁ &amp; VOUCHER
          </h1>
          <p className="mt-1 text-xs text-gray-500">
            Thiết lập chiến dịch coupon, voucher theo phần trăm, số tiền cố định và hạn mức áp dụng
          </p>
        </div>

        <Space wrap size="small">
          <Button
            type="primary"
            icon={<PlusOutlined />}
            onClick={() => {
              setEditingDiscount(null);
              form.resetFields();
              form.setFieldsValue({ is_active: true, discount_type: "percent" });
              setIsModalOpen(true);
            }}
            style={{
              backgroundColor: "#111111",
              borderColor: "#111111",
              borderRadius: 8,
              fontWeight: 700,
              height: 40,
            }}
          >
            Tạo Mã Voucher
          </Button>

          <Button
            icon={<DownloadOutlined />}
            onClick={handleExportCSV}
            style={{ borderRadius: 8, fontWeight: 600, height: 40 }}
          >
            Xuất Excel
          </Button>

          <Button
            icon={<ReloadOutlined spin={loading} />}
            onClick={fetchDiscounts}
            style={{ borderRadius: 8, fontWeight: 600, height: 40 }}
          >
            Làm mới
          </Button>
        </Space>
      </div>

      {/* 📊 3 THẺ CHỈ SỐ PROMOTION */}
      <div className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="rounded-2xl border border-gray-200 bg-white p-4 shadow-sm">
          <span className="text-xs font-bold uppercase tracking-wider text-gray-500">
            Tổng Số Mã Voucher
          </span>
          <div className="mt-2 text-2xl font-black text-gray-900">
            {stats.total} Chiến dịch
          </div>
          <div className="mt-1 text-[11px] text-emerald-600 font-semibold">
            Đang hoạt động: {stats.activeCount} mã
          </div>
        </div>

        <div className="rounded-2xl border border-gray-200 bg-white p-4 shadow-sm">
          <span className="text-xs font-bold uppercase tracking-wider text-gray-500">
            Tổng Lượt Khách Áp Dụng
          </span>
          <div className="mt-2 text-2xl font-black text-blue-600">
            {stats.totalRedeemed} Lượt sử dụng
          </div>
          <div className="mt-1 text-[11px] text-gray-400">
            Được xác thực tại bước checkout
          </div>
        </div>

        <div className="rounded-2xl border border-gray-200 bg-white p-4 shadow-sm">
          <span className="text-xs font-bold uppercase tracking-wider text-gray-500">
            Mã Tạm Dừng / Hết Hạn
          </span>
          <div className="mt-2 text-2xl font-black text-gray-500">
            {stats.inactiveCount} Mã voucher
          </div>
          <div className="mt-1 text-[11px] text-gray-400">
            Hết ngân sách hoặc dừng chương trình
          </div>
        </div>
      </div>

      {/* 📋 BẢNG DANH SÁCH MÃ GIẢM GIÁ */}
      <Card style={{ borderRadius: 16, border: "1px solid #E2E8F0" }}>
        <div className="mb-4 flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <Input
            placeholder="Tìm theo mã voucher hoặc mô tả..."
            prefix={<SearchOutlined className="text-gray-400" />}
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
            style={{ width: 280, borderRadius: 8 }}
            allowClear
          />

          <span className="text-xs font-semibold text-gray-500">
            Hiển thị {filteredDiscounts.length} / {discounts.length} voucher
          </span>
        </div>

        <Table
          rowKey="id"
          columns={columns}
          dataSource={filteredDiscounts}
          loading={loading}
          pagination={{ pageSize: 8, showSizeChanger: true, pageSizeOptions: ["8", "16", "24"] }}
          className="overflow-x-auto"
        />
      </Card>

      {/* 📝 MODAL THÊM / SỬA MÃ GIẢM GIÁ */}
      <Modal
        title={
          <span className="font-black text-gray-900">
            {editingDiscount ? "Chỉnh sửa mã giảm giá" : "Tạo mã giảm giá mới"}
          </span>
        }
        open={isModalOpen}
        onCancel={() => setIsModalOpen(false)}
        onOk={handleSubmit}
        okText="Lưu dữ liệu"
        cancelText="Đóng"
        confirmLoading={loading}
        okButtonProps={{
          style: {
            backgroundColor: "#111111",
            borderColor: "#111111",
            borderRadius: 8,
            fontWeight: 700,
          },
        }}
      >
        <Form layout="vertical" form={form} className="pt-2">
          <Form.Item
            label="Mã Voucher (In hoa, không dấu)"
            name="code"
            rules={[{ required: true, message: "Vui lòng nhập mã voucher!" }]}
          >
            <Input placeholder="VD: NIKE10, AIRMAX2026..." style={{ textTransform: "uppercase" }} />
          </Form.Item>

          <Form.Item
            label="Mô tả chương trình"
            name="description"
            rules={[{ required: true, message: "Vui lòng nhập mô tả!" }]}
          >
            <Input placeholder="VD: Giảm 10% cho hội viên mới..." />
          </Form.Item>

          <div className="grid grid-cols-2 gap-4">
            <Form.Item
              label="Hình thức giảm"
              name="discount_type"
              rules={[{ required: true, message: "Vui lòng chọn hình thức!" }]}
            >
              <Select>
                <Option value="percent">Phần trăm (%)</Option>
                <Option value="fixed">Số tiền cố định (₫)</Option>
              </Select>
            </Form.Item>

            <Form.Item
              label="Giá trị giảm"
              name="value"
              rules={[{ required: true, message: "Vui lòng nhập giá trị!" }]}
            >
              <InputNumber min={1} style={{ width: "100%" }} placeholder="10 hoặc 100000" />
            </Form.Item>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <Form.Item label="Đơn tối thiểu (₫)" name="min_order_amount">
              <InputNumber min={0} style={{ width: "100%" }} placeholder="0 nếu không yêu cầu" />
            </Form.Item>

            <Form.Item label="Giới hạn lượt dùng" name="usage_limit">
              <InputNumber min={1} style={{ width: "100%" }} placeholder="1000" />
            </Form.Item>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <Form.Item label="Ngày bắt đầu" name="valid_from">
              <DatePicker style={{ width: "100%" }} />
            </Form.Item>

            <Form.Item label="Ngày kết thúc" name="valid_to">
              <DatePicker style={{ width: "100%" }} />
            </Form.Item>
          </div>

          <Form.Item label="Kích hoạt ngay" name="is_active" valuePropName="checked">
            <Switch />
          </Form.Item>
        </Form>
      </Modal>
    </div>
  );
};

export default DiscountPages;
