import React, { useState, useEffect } from "react";
import { Card, Tag, Button, Input, Form, message, Space, Divider } from "antd";
import {
  UserOutlined,
  MailOutlined,
  SafetyCertificateOutlined,
  KeyOutlined,
  CheckCircleFilled,
  CloudServerOutlined,
  CarOutlined,
  CreditCardOutlined,
  SaveOutlined,
} from "@ant-design/icons";
import PageMeta from "../components/common/PageMeta";
import api from "../api/client";

export default function UserProfiles() {
  const [adminName, setAdminName] = useState("");
  const [adminEmail, setAdminEmail] = useState("");
  const [messageApi, contextHolder] = message.useMessage();
  const [form] = Form.useForm();
  const [passForm] = Form.useForm();

  useEffect(() => {
    const name = localStorage.getItem("admin_name") || "Quản trị viên";
    const email = localStorage.getItem("admin_email") || "admin@nike.local";
    setAdminName(name);
    setAdminEmail(email);

    form.setFieldsValue({
      name,
      email,
      role: "Super Administrator (Toàn quyền quản trị)",
      department: "Ban Điều Hành & Kho Vận Nike Việt Nam",
      location: "TP. Hồ Chí Minh, Việt Nam",
    });
  }, [form]);

  const handleUpdateInfo = (values: any) => {
    localStorage.setItem("admin_name", values.name);
    setAdminName(values.name);
    messageApi.success("Cập nhật thông tin quản trị viên thành công!");
  };

  const handleChangePassword = async () => {
    try {
      const values = await passForm.validateFields();
      const oldPassword = values.currentPassword || values.old_password;
      const newPassword = values.newPassword || values.new_password;
      if (!newPassword || String(newPassword).length < 12) {
        messageApi.error("Mật khẩu mới phải có tối thiểu 12 ký tự!");
        return;
      }
      await api.post("/api/v1/auth/change-password", {
        old_password: oldPassword,
        new_password: newPassword,
      });
      messageApi.success("Mật khẩu tài khoản quản trị đã được cập nhật an toàn!");
      passForm.resetFields();
    } catch (err: any) {
      if (err?.errorFields) return;
      messageApi.error(
        err?.response?.data?.detail ||
          err?.response?.data?.message ||
          "Không thể cập nhật mật khẩu. Vui lòng kiểm tra mật khẩu hiện tại."
      );
    }
  };

  return (
    <div style={{ padding: 24, maxWidth: 1200, margin: "0 auto" }}>
      {contextHolder}
      <PageMeta
        title="Hồ Sơ Quản Trị Viên | Nike Operations"
        description="Thông tin tài khoản quản trị và phân quyền hệ thống"
      />

      {/* HEADER BANNER */}
      <div className="mb-6 rounded-2xl border border-gray-200 bg-white p-6 shadow-sm dark:border-gray-800 dark:bg-white/[0.03]">
        <div className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-4">
            <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-black text-2xl font-black text-white shadow-md">
              {adminName.charAt(0).toUpperCase() || "A"}
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="m-0 text-xl font-black text-gray-900 dark:text-white">
                  {adminName}
                </h1>
                <Tag color="black" className="font-bold">
                  <SafetyCertificateOutlined className="mr-1" />
                  SUPER ADMIN
                </Tag>
              </div>
              <p className="mt-1 font-mono text-xs text-gray-500">
                {adminEmail} • Phiên hoạt động bảo mật cao
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <Tag color="green" className="py-1 px-2.5 font-bold rounded-lg text-xs">
              <CheckCircleFilled className="mr-1" /> Tài khoản kích hoạt
            </Tag>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* CỘT TRÁI: THÔNG TIN TÀI KHOẢN & ĐỔI MẬT KHẨU */}
        <div className="lg:col-span-8 space-y-6">
          <Card
            title={
              <span className="font-bold text-gray-900 text-sm">
                <UserOutlined className="mr-2 text-blue-600" />
                Thông Tin Quản Trị Viên
              </span>
            }
            style={{ borderRadius: 16, border: "1px solid #E2E8F0" }}
          >
            <Form layout="vertical" form={form} onFinish={handleUpdateInfo}>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Form.Item
                  label="Họ và tên"
                  name="name"
                  rules={[{ required: true, message: "Vui lòng nhập họ tên" }]}
                >
                  <Input prefix={<UserOutlined />} />
                </Form.Item>

                <Form.Item label="Email đăng nhập" name="email">
                  <Input prefix={<MailOutlined />} disabled />
                </Form.Item>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Form.Item label="Vai trò hệ thống" name="role">
                  <Input disabled />
                </Form.Item>

                <Form.Item label="Bộ phận điều hành" name="department">
                  <Input disabled />
                </Form.Item>
              </div>

              <Form.Item label="Khu vực hoạt động" name="location">
                <Input disabled />
              </Form.Item>

              <div className="text-right">
                <Button
                  type="primary"
                  htmlType="submit"
                  icon={<SaveOutlined />}
                  style={{
                    backgroundColor: "#111111",
                    borderColor: "#111111",
                    borderRadius: 8,
                    fontWeight: 700,
                  }}
                >
                  Lưu thay đổi
                </Button>
              </div>
            </Form>
          </Card>

          {/* ĐỔI MẬT KHẨU */}
          <Card
            title={
              <span className="font-bold text-gray-900 text-sm">
                <KeyOutlined className="mr-2 text-amber-600" />
                Bảo Mật &amp; Đổi Mật Khẩu
              </span>
            }
            style={{ borderRadius: 16, border: "1px solid #E2E8F0" }}
          >
            <Form layout="vertical" form={passForm} onFinish={handleChangePassword}>
              <Form.Item
                label="Mật khẩu hiện tại"
                name="currentPassword"
                rules={[{ required: true, message: "Vui lòng nhập mật khẩu hiện tại" }]}
              >
                <Input.Password placeholder="Nhập mật khẩu hiện tại" />
              </Form.Item>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Form.Item
                  label="Mật khẩu mới"
                  name="newPassword"
                  rules={[{ required: true, message: "Nhập mật khẩu mới" }, { min: 12, message: "Tối thiểu 12 ký tự" }]}
                >
                  <Input.Password placeholder="Tối thiểu 12 ký tự" />
                </Form.Item>

                <Form.Item
                  label="Xác nhận mật khẩu mới"
                  name="confirmPassword"
                  dependencies={["newPassword"]}
                  rules={[
                    { required: true, message: "Xác nhận lại mật khẩu" },
                    ({ getFieldValue }) => ({
                      validator(_, value) {
                        if (!value || getFieldValue("newPassword") === value) {
                          return Promise.resolve();
                        }
                        return Promise.reject(new Error("Mật khẩu xác nhận không khớp!"));
                      },
                    }),
                  ]}
                >
                  <Input.Password placeholder="Nhập lại mật khẩu mới" />
                </Form.Item>
              </div>

              <div className="text-right">
                <Button
                  type="default"
                  htmlType="submit"
                  style={{ borderRadius: 8, fontWeight: 700 }}
                >
                  Cập nhật mật khẩu
                </Button>
              </div>
            </Form>
          </Card>
        </div>

        {/* CỘT PHẢI: TRẠNG THÁI CÁC CỔNG TÍCH HỢP */}
        <div className="lg:col-span-4 space-y-6">
          <Card
            title={
              <span className="font-bold text-gray-900 text-sm">
                <CloudServerOutlined className="mr-2 text-purple-600" />
                Hạ Tầng Tích Hợp Hệ Thống
              </span>
            }
            style={{ borderRadius: 16, border: "1px solid #E2E8F0" }}
          >
            <div className="space-y-4 text-xs">
              <div className="rounded-xl bg-gray-50 p-3.5 border border-gray-100">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 font-bold text-gray-900">
                    <CarOutlined className="text-blue-600" />
                    <span>GHN Express API</span>
                  </div>
                  <Tag color="green" className="m-0 font-bold">
                    CONNECTED
                  </Tag>
                </div>
                <p className="mt-1.5 text-gray-500 m-0 leading-relaxed">
                  Đồng bộ vận đơn và lắng nghe Webhook luân chuyển bưu cục tự động.
                </p>
              </div>

              <div className="rounded-xl bg-gray-50 p-3.5 border border-gray-100">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 font-bold text-gray-900">
                    <CreditCardOutlined className="text-purple-600" />
                    <span>Stripe Payment &amp; Saga</span>
                  </div>
                  <Tag color="green" className="m-0 font-bold">
                    ACTIVE
                  </Tag>
                </div>
                <p className="mt-1.5 text-gray-500 m-0 leading-relaxed">
                  Cổng thanh toán thẻ quốc tế và cơ chế bồi hoàn tự động phân tán.
                </p>
              </div>

              <div className="rounded-xl bg-gray-50 p-3.5 border border-gray-100">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 font-bold text-gray-900">
                    <CloudServerOutlined className="text-emerald-600" />
                    <span>Redis &amp; Elasticsearch</span>
                  </div>
                  <Tag color="green" className="m-0 font-bold">
                    ONLINE
                  </Tag>
                </div>
                <p className="mt-1.5 text-gray-500 m-0 leading-relaxed">
                  Bộ nhớ đệm tốc độ cao và công cụ tìm kiếm sản phẩm theo thời gian thực.
                </p>
              </div>
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}
