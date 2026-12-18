import React from "react";
import { Link } from "react-router-dom";
import { Result, Button } from "antd";

interface AdminRouteGuardProps {
  children: React.ReactNode;
}

function isValidAdminJwt(token: string | null): boolean {
  if (!token) return false;
  const parts = token.split(".");
  if (parts.length !== 3) return false;
  try {
    const base64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const padded = base64 + "=".repeat((4 - (base64.length % 4)) % 4);
    const payload = JSON.parse(atob(padded)) as {
      exp?: number;
      roles?: string[];
    };
    const nowSec = Math.floor(Date.now() / 1000);
    if (!payload.exp || payload.exp <= nowSec) return false;
    if (!Array.isArray(payload.roles) || !payload.roles.includes("ADMIN")) return false;
    return true;
  } catch {
    return false;
  }
}

const AdminRouteGuard: React.FC<AdminRouteGuardProps> = ({ children }) => {
  const token = localStorage.getItem("admin_token");
  const valid = isValidAdminJwt(token);

  if (!valid) {
    if (token) {
      localStorage.removeItem("admin_token");
      localStorage.removeItem("admin_refresh_token");
    }
    return (
      <Result
        status="403"
        title="Access Denied"
        subTitle="Phiên quản trị không hợp lệ hoặc đã hết hạn. Vui lòng đăng nhập lại với quyền Admin."
        extra={
          <Link to="/signin">
            <Button type="primary">Đăng nhập ngay</Button>
          </Link>
        }
      />
    );
  }

  return <>{children}</>;
};

export default AdminRouteGuard;
