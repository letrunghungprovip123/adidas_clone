import React, { useState } from "react";
import { Input, message, Spin } from "antd";
import { EyeInvisibleOutlined, EyeTwoTone } from "@ant-design/icons";
import { useMutation } from "@tanstack/react-query";
import { resetPassword } from "../api/authApi";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useAuthStore } from "../store/useAuthStore";
import { removeStorage } from "../utils/storages/removeStorage";
import { getFriendlyErrorMessage } from "../utils/friendlyError";

const ResetPassword = () => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { clearEmail } = useAuthStore();
  const initialToken = searchParams.get("token") || "";

  const [token, setToken] = useState(initialToken);
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [messageApi, contextHolder] = message.useMessage();

  const resetPasswordMutation = useMutation({
    mutationFn: resetPassword,
    onSuccess: () => {
      messageApi.success("Đặt lại mật khẩu thành công! Vui lòng đăng nhập bằng mật khẩu mới.");
      removeStorage("otp_stage");
      clearEmail();
      setTimeout(() => navigate("/signin", { replace: true }), 1200);
    },
    onError: (error) => {
      const msg = getFriendlyErrorMessage(
        error,
        "Mã đặt lại mật khẩu không hợp lệ hoặc đã hết hạn!"
      );
      messageApi.error(msg);
    },
  });

  const handleSubmit = () => {
    const cleanToken = token.trim();
    const new_password = password.trim();
    if (cleanToken.length < 32) {
      messageApi.warning("Vui lòng nhập mã token đặt lại mật khẩu hợp lệ từ email (tối thiểu 32 ký tự).");
      return;
    }
    if (new_password.length < 12) {
      messageApi.warning("Mật khẩu mới phải có tối thiểu 12 ký tự!");
      return;
    }
    if (new_password !== confirmPassword.trim()) {
      messageApi.warning("Mật khẩu xác nhận không khớp!");
      return;
    }
    resetPasswordMutation.mutate({ token: cleanToken, new_password });
  };

  const loading = resetPasswordMutation.isPending;

  return (
    <div className="min-h-screen bg-white flex flex-col items-center justify-center px-4">
      {contextHolder}
      <div className="w-full max-w-md relative">
        {loading && (
          <div className="absolute inset-0 bg-white/80 flex items-center justify-center z-10">
            <Spin size="large" />
          </div>
        )}

        <h1 className="text-3xl font-medium text-center mb-3">
          Set a New Password
        </h1>
        <p className="text-center text-gray-600 text-sm mb-8">
          Enter the reset token from your email and choose a strong password (minimum 12 characters).
        </p>

        <div className="space-y-4">
          {!initialToken && (
            <Input
              placeholder="Reset Token from email*"
              value={token}
              onChange={(e) => setToken(e.target.value)}
              className="!py-3 !px-4"
            />
          )}

          <Input.Password
            placeholder="New password (min 12 characters)*"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            iconRender={(visible) =>
              visible ? <EyeTwoTone /> : <EyeInvisibleOutlined />
            }
            className="!py-3 !px-4"
          />

          <Input.Password
            placeholder="Confirm new password*"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            iconRender={(visible) =>
              visible ? <EyeTwoTone /> : <EyeInvisibleOutlined />
            }
            className="!py-3 !px-4"
          />

          <button
            onClick={handleSubmit}
            disabled={!token || !password || loading}
            className="w-full py-3 mt-2 bg-black text-white rounded-full hover:bg-gray-800 transition font-medium disabled:bg-gray-400 disabled:cursor-not-allowed cursor-pointer"
          >
            Reset Password
          </button>
        </div>
      </div>
    </div>
  );
};

export default ResetPassword;
