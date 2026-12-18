import React, { useEffect, useState, useMemo } from "react";
import {
  Table,
  Input,
  Button,
  Space,
  Modal,
  message,
  Form,
  Card,
  Tag,
  Tabs,
  Tooltip,
} from "antd";
import {
  EditOutlined,
  DeleteOutlined,
  PlusOutlined,
  ReloadOutlined,
  DownloadOutlined,
  SearchOutlined,
  SafetyCertificateOutlined,
  UserOutlined,
  CheckCircleOutlined,
  WalletOutlined,
} from "@ant-design/icons";
import { getUser, createUser, updateUser, deleteUser } from "../../api/userApi";
import LoyaltyWalletDrawer from "./LoyaltyWalletDrawer";
import dayjs from "dayjs";

const UserPages: React.FC = () => {
  const [users, setUsers] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [searchText, setSearchText] = useState("");
  const [activeRoleTab, setActiveRoleTab] = useState("ALL");
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<any | null>(null);
  const [walletCustomer, setWalletCustomer] = useState<any | null>(null);
  const [form] = Form.useForm();
  const [messageApi, contextHolder] = message.useMessage();

  // 📦 Lấy danh sách user
  const fetchUsers = async () => {
    try {
      setLoading(true);
      const res = await getUser();
      const list = res.data?.data || res.data || [];
      setUsers(Array.isArray(list) ? list : []);
    } catch {
      messageApi.error("Không thể tải danh sách tài khoản người dùng!");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchUsers();
  }, []);

  // 📊 Thống kê nhanh người dùng
  const stats = useMemo(() => {
    let adminCount = 0;
    let customerCount = 0;
    let verifiedCount = 0;

    users.forEach((u) => {
      const isAdmin = u.is_admin || (Array.isArray(u.roles) && u.roles.includes("ADMIN"));
      if (isAdmin) adminCount++;
      else customerCount++;

      if (u.is_email_verified) verifiedCount++;
    });

    return {
      total: users.length,
      adminCount,
      customerCount,
      verifiedCount,
    };
  }, [users]);

  // 🔎 Lọc theo Role Tab và Search Text
  const filteredUsers = useMemo(() => {
    return users.filter((u) => {
      const isAdmin = u.is_admin || (Array.isArray(u.roles) && u.roles.includes("ADMIN"));
      if (activeRoleTab === "ADMIN" && !isAdmin) return false;
      if (activeRoleTab === "CUSTOMER" && isAdmin) return false;

      const q = searchText.trim().toLowerCase();
      if (!q) return true;

      const name = String(u.name || "").toLowerCase();
      const email = String(u.email || "").toLowerCase();
      const phone = String(u.phone || "").toLowerCase();
      return name.includes(q) || email.includes(q) || phone.includes(q);
    });
  }, [users, activeRoleTab, searchText]);

  // 📥 Xuất danh sách người dùng ra CSV / Excel
  const handleExportCSV = () => {
    if (!users || users.length === 0) {
      messageApi.warning("Chưa có dữ liệu người dùng để xuất!");
      return;
    }

    try {
      const headers = [
        "Mã User ID",
        "Họ Tên",
        "Email",
        "Số Điện Thoại",
        "Địa Chỉ",
        "Vai Trò",
        "Xác Thực Email",
        "Trạng Thái",
      ];

      const rows = filteredUsers.map((u) => {
        const isAdmin = u.is_admin || (Array.isArray(u.roles) && u.roles.includes("ADMIN"));
        return [
          `"${u.id || u.customer_id}"`,
          `"${(u.name || "").replace(/"/g, '""')}"`,
          `"${u.email || "N/A"}"`,
          `"${u.phone || "N/A"}"`,
          `"${(u.address || "N/A").replace(/"/g, '""')}"`,
          `"${isAdmin ? "ADMIN" : "CUSTOMER"}"`,
          `"${u.is_email_verified ? "Đã xác thực" : "Chưa xác thực"}"`,
          `"${u.status || "ACTIVE"}"`,
        ];
      });

      const csvContent =
        "\uFEFF" + [headers.join(","), ...rows.map((r) => r.join(","))].join("\n");
      const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `Danh_Sach_Nguoi_Dung_${dayjs().format("YYYYMMDD_HHmmss")}.csv`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);

      messageApi.success("Đã xuất danh sách tài khoản thành công!");
    } catch {
      messageApi.error("Không thể xuất file vào lúc này!");
    }
  };

  // 🗑️ Vô hiệu hóa / Xóa user
  const handleDelete = async (id: number) => {
    Modal.confirm({
      title: "Xác nhận xóa tài khoản",
      content: "Bạn có chắc muốn vô hiệu hóa tài khoản này khỏi hệ thống?",
      okText: "Vô hiệu hóa",
      cancelText: "Hủy",
      okButtonProps: { danger: true },
      onOk: async () => {
        try {
          await deleteUser(id);
          messageApi.success("Đã vô hiệu hóa tài khoản thành công!");
          fetchUsers();
        } catch {
          messageApi.error("Lỗi khi vô hiệu hóa tài khoản!");
        }
      },
    });
  };

  // 💾 Gửi form thêm/sửa
  const handleSubmit = async () => {
    try {
      const values = await form.validateFields();
      if (editingUser) {
        await updateUser(editingUser.id!, values);
        messageApi.success("Cập nhật thông tin tài khoản thành công!");
      } else {
        await createUser(values);
        messageApi.success("Tạo tài khoản mới thành công!");
      }
      setIsModalOpen(false);
      form.resetFields();
      fetchUsers();
    } catch {
      messageApi.error("Vui lòng điền đúng và đủ thông tin!");
    }
  };

  // ⚙️ Cột bảng người dùng
  const columns = [
    {
      title: "Mã ID",
      dataIndex: "id",
      width: 70,
      render: (id: number, record: any) => (
        <span className="font-mono text-xs font-bold text-gray-500">
          #{id || record.customer_id}
        </span>
      ),
    },
    {
      title: "Họ & Tên",
      dataIndex: "name",
      render: (name: string, record: any) => (
        <div>
          <div className="text-xs font-bold text-gray-900">{name || "Chưa đặt tên"}</div>
          <div className="font-mono text-[11px] text-gray-500">{record.email}</div>
        </div>
      ),
    },
    {
      title: "Số Điện Thoại",
      dataIndex: "phone",
      render: (phone: string) => (
        <span className="text-xs text-gray-700">{phone || "Chưa cập nhật"}</span>
      ),
    },
    {
      title: "Địa Chỉ Mặc Định",
      dataIndex: "address",
      ellipsis: true,
      render: (addr: string) => (
        <Tooltip title={addr || "Chưa có địa chỉ"}>
          <span className="text-xs text-gray-600">{addr || "Chưa có địa chỉ"}</span>
        </Tooltip>
      ),
    },
    {
      title: "Vai Trò",
      render: (_: any, record: any) => {
        const isAdmin = record.is_admin || (Array.isArray(record.roles) && record.roles.includes("ADMIN"));
        return isAdmin ? (
          <Tag color="black" className="font-bold">
            <SafetyCertificateOutlined className="mr-1" />
            ADMIN
          </Tag>
        ) : (
          <Tag color="blue" className="font-semibold">
            <UserOutlined className="mr-1" />
            CUSTOMER
          </Tag>
        );
      },
    },
    {
      title: "Xác Thực Email",
      dataIndex: "is_email_verified",
      align: "center" as const,
      render: (val: boolean) =>
        val ? (
          <Tag color="green" className="font-bold">
            <CheckCircleOutlined className="mr-1" />
            Đã xác thực
          </Tag>
        ) : (
          <Tag color="default" className="text-gray-400">
            Chưa xác thực
          </Tag>
        ),
    },
    {
      title: "Thao Tác",
      align: "center" as const,
      render: (_: any, record: any) => {
        const isAdmin =
          record.is_admin ||
          (Array.isArray(record.roles) && record.roles.includes("ADMIN"));
        return (
          <Space size="small">
            {!isAdmin && (
              <Tooltip title="Ví Điểm Nike Member & Sổ Cái CSKH">
                <Button
                  size="small"
                  icon={<WalletOutlined />}
                  onClick={() => setWalletCustomer(record)}
                  style={{
                    borderRadius: 9999,
                    backgroundColor: "#111111",
                    borderColor: "#111111",
                    color: "#ffffff",
                    fontWeight: 700,
                    fontSize: 11,
                  }}
                >
                  Ví Điểm
                </Button>
              </Tooltip>
            )}
            <Button
              size="small"
              icon={<EditOutlined />}
              onClick={() => {
                setEditingUser(record);
                form.setFieldsValue(record);
                setIsModalOpen(true);
              }}
              style={{ borderRadius: 6 }}
            />
            <Button
              size="small"
              danger
              icon={<DeleteOutlined />}
              onClick={() => handleDelete(record.id || record.customer_id)}
              style={{ borderRadius: 6 }}
            />
          </Space>
        );
      },
    },
  ];

  const tabItems = [
    { key: "ALL", label: `Tất cả tài khoản (${stats.total})` },
    { key: "ADMIN", label: `Quản trị viên (${stats.adminCount})` },
    { key: "CUSTOMER", label: `Khách hàng Nike Member (${stats.customerCount})` },
  ];

  return (
    <div style={{ padding: 24 }}>
      {contextHolder}

      {/* HEADER QUẢN LÝ TÀI KHOẢN & CRM */}
      <div className="mb-6 flex flex-col justify-between gap-4 rounded-2xl border border-gray-200 bg-white p-5 shadow-sm sm:flex-row sm:items-center sm:p-6">
        <div>
          <div className="flex items-center gap-2">
            <span className="font-mono text-xs font-black uppercase tracking-wider text-gray-500">
              Identity &amp; Customer Relationship Management
            </span>
          </div>
          <h1 className="mt-1 text-2xl font-black tracking-tight text-gray-900 sm:text-3xl">
            QUẢN LÝ NGƯỜI DÙNG &amp; HỘI VIÊN
          </h1>
          <p className="mt-1 text-xs text-gray-500">
            Phân quyền tài khoản quản trị hệ thống và quản lý hồ sơ khách hàng tích điểm Nike Member
          </p>
        </div>

        <Space wrap size="small">
          <Button
            type="primary"
            icon={<PlusOutlined />}
            onClick={() => {
              setEditingUser(null);
              form.resetFields();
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
            Tạo Tài Khoản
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
            onClick={fetchUsers}
            style={{ borderRadius: 8, fontWeight: 600, height: 40 }}
          >
            Làm mới
          </Button>
        </Space>
      </div>

      {/* 📊 3 THẺ CHỈ SỐ CRM */}
      <div className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="rounded-2xl border border-gray-200 bg-white p-4 shadow-sm">
          <span className="text-xs font-bold uppercase tracking-wider text-gray-500">
            Tổng Thành Viên Hệ Thống
          </span>
          <div className="mt-2 text-2xl font-black text-gray-900">
            {stats.total} Người dùng
          </div>
          <div className="mt-1 text-[11px] text-emerald-600 font-semibold">
            Đã đồng bộ cơ sở dữ liệu Auth &amp; Customer
          </div>
        </div>

        <div className="rounded-2xl border border-gray-200 bg-white p-4 shadow-sm">
          <span className="text-xs font-bold uppercase tracking-wider text-gray-500">
            Khách Hàng Nike Member
          </span>
          <div className="mt-2 text-2xl font-black text-blue-600">
            {stats.customerCount} Khách hàng
          </div>
          <div className="mt-1 text-[11px] text-gray-400">
            Tài khoản mua sắm &amp; tích lũy hoàn tiền
          </div>
        </div>

        <div className="rounded-2xl border border-gray-200 bg-white p-4 shadow-sm">
          <span className="text-xs font-bold uppercase tracking-wider text-gray-500">
            Đội Ngũ Quản Trị (Admins)
          </span>
          <div className="mt-2 text-2xl font-black text-gray-900">
            {stats.adminCount} Quản trị viên
          </div>
          <div className="mt-1 text-[11px] text-purple-600 font-semibold">
            Quyền điều hành toàn diện OMS &amp; Catalog
          </div>
        </div>
      </div>

      {/* 📋 BẢNG USER */}
      <Card style={{ borderRadius: 16, border: "1px solid #E2E8F0" }}>
        <div className="mb-4 flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <Tabs
            activeKey={activeRoleTab}
            onChange={setActiveRoleTab}
            items={tabItems}
            className="mb-0 font-semibold"
          />

          <Input
            placeholder="Tìm theo tên, email, số điện thoại..."
            prefix={<SearchOutlined className="text-gray-400" />}
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
            style={{ width: 280, borderRadius: 8 }}
            allowClear
          />
        </div>

        <Table
          rowKey={(r) => r.id || r.customer_id}
          columns={columns}
          dataSource={filteredUsers}
          loading={loading}
          pagination={{ pageSize: 8, showSizeChanger: true, pageSizeOptions: ["8", "16", "24"] }}
          className="overflow-x-auto"
        />
      </Card>

      {/* 📝 MODAL THÊM / SỬA USER */}
      <Modal
        title={
          <span className="font-black text-gray-900">
            {editingUser ? "Chỉnh sửa thông tin tài khoản" : "Tạo tài khoản người dùng mới"}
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
            label="Họ và tên"
            name="name"
            rules={[{ required: true, message: "Vui lòng nhập họ tên!" }]}
          >
            <Input placeholder="VD: Nguyễn Văn A" />
          </Form.Item>

          <Form.Item
            label="Địa chỉ Email"
            name="email"
            rules={[
              { required: true, message: "Vui lòng nhập email!" },
              { type: "email", message: "Email không hợp lệ!" },
            ]}
          >
            <Input placeholder="VD: customer@gmail.com" />
          </Form.Item>

          {!editingUser && (
            <Form.Item
              label="Mật khẩu khởi tạo"
              name="password"
              rules={[
                { required: true, message: "Vui lòng nhập mật khẩu!" },
                { min: 12, message: "Mật khẩu tối thiểu 12 ký tự!" },
              ]}
            >
              <Input.Password placeholder="Tối thiểu 12 ký tự" />
            </Form.Item>
          )}

          <Form.Item label="Số điện thoại" name="phone">
            <Input placeholder="VD: 0987654321" />
          </Form.Item>

          <Form.Item label="Địa chỉ giao hàng" name="address">
            <Input.TextArea rows={2} placeholder="Số nhà, tên đường, phường xã..." />
          </Form.Item>
        </Form>
      </Modal>

      {/* DRAWER VÍ ĐIỂM NIKE MEMBER & CSKH AUDIT */}
      <LoyaltyWalletDrawer
        open={Boolean(walletCustomer)}
        onClose={() => setWalletCustomer(null)}
        customer={walletCustomer}
      />
    </div>
  );
};

export default UserPages;
