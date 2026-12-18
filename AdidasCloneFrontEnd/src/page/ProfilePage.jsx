// src/pages/ProfilePage.jsx
import React, { useState, useMemo, useEffect } from "react";
import { getFriendlyErrorMessage } from "../utils/friendlyError";
import {
  Card,
  Input,
  Button,
  Modal,
  message,
  Divider,
  Avatar,
  Tag,
  Tooltip,
} from "antd";
import {
  UserOutlined,
  PhoneOutlined,
  MailOutlined,
  LockOutlined,
  InfoCircleOutlined,
} from "@ant-design/icons";
import {
  Award,
  Sparkles,
  ShieldCheck,
  CheckCircle2,
  TrendingUp,
  TrendingDown,
  Clock,
  ChevronRight,
  Zap,
} from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { updateUser, changePassword } from "../api/authApi";
import useUserStore from "../store/userStore";
import { getPointsUser, getPointsLedger } from "../api/pointsApi";
import { getOrderUserId } from "../api/orderApi";

export default function ProfilePage() {
  const { user, fetchUser } = useUserStore();

  const { data: pointsRes, isLoading: pointsLoading } = useQuery({
    queryKey: ["loyalty-points"],
    queryFn: getPointsUser,
    select: (res) => res.data?.data || res.data,
  });

  const { data: ledgerRes, isLoading: ledgerLoading } = useQuery({
    queryKey: ["loyalty-ledger"],
    queryFn: () => getPointsLedger(1, 10),
    select: (res) => res.data?.data || res.data || [],
  });

  const { data: memberOrdersRes } = useQuery({
    queryKey: ["profile-member-orders"],
    queryFn: getOrderUserId,
    select: (res) => {
      const payload = res.data?.data ?? res.data ?? [];
      return Array.isArray(payload) ? payload : [];
    },
  });

  const pendingLoyaltySummary = useMemo(() => {
    const orders = Array.isArray(memberOrdersRes) ? memberOrdersRes : [];
    let pendingPoints = 0;
    let pendingOrderCount = 0;
    for (const o of orders) {
      const st = String(o?.status || "").toUpperCase();
      const earnStatus = String(o?.loyalty_earn_status || "NONE").toUpperCase();
      if (
        ["CONFIRMED", "PACKED", "SHIPPED", "PROCESSING"].includes(st) &&
        earnStatus !== "AWARDED"
      ) {
        const netGoods = Math.max(
          0,
          Number(o?.subtotal_minor || 0) -
            Number(o?.discount_minor || 0) -
            Number(o?.loyalty_discount_minor || 0)
        );
        const est = Math.floor(netGoods * 0.01);
        if (est > 0) {
          pendingPoints += est;
          pendingOrderCount += 1;
        }
      }
    }
    return { pendingPoints, pendingOrderCount };
  }, [memberOrdersRes]);

  const totalPoints = Number(
    pointsRes?.available_points ??
    pointsRes?.posted_points ??
    (Array.isArray(pointsRes) ? pointsRes.reduce((sum, p) => sum + (p.points || 0), 0) : 0)
  );

  const tierInfo = useMemo(() => {
    if (totalPoints >= 200000) {
      return {
        name: "GOLD MEMBER",
        nextTier: null,
        nextThreshold: 200000,
        progress: 100,
        badgeClass: "bg-amber-400/20 text-amber-300 border-amber-400/30",
      };
    }
    if (totalPoints >= 50000) {
      return {
        name: "SILVER MEMBER",
        nextTier: "GOLD",
        nextThreshold: 200000,
        progress: Math.min(100, Math.round(((totalPoints - 50000) / 150000) * 100)),
        badgeClass: "bg-slate-300/20 text-slate-200 border-slate-400/30",
      };
    }
    return {
      name: "STANDARD MEMBER",
      nextTier: "SILVER",
      nextThreshold: 50000,
      progress: Math.min(100, Math.round((totalPoints / 50000) * 100)),
      badgeClass: "bg-white/10 text-white border-white/20",
    };
  }, [totalPoints]);

  const [messageApi, contextHolder] = message.useMessage();

  const [form, setForm] = useState({
    name: user?.name || "",
    phone: user?.phone || "",
    address: user?.address || "",
  });

  useEffect(() => {
    fetchUser?.();
  }, [fetchUser]);

  const socialProviderName = user?.social_provider
    ? String(user.social_provider).toLowerCase()
    : null;
  const isSocialAccount = Boolean(socialProviderName) || user?.has_password === false;
  const socialProviderLabel =
    socialProviderName === "facebook" ? "Facebook" : "Google";

  useEffect(() => {
    if (user) {
      setForm((prev) => ({
        name: prev.name || user.name || "",
        phone: prev.phone || user.phone || "",
        address: prev.address || user.address || "",
      }));
    }
  }, [user]);

  const [loadingSave, setLoadingSave] = useState(false);

  const [passwordModalOpen, setPasswordModalOpen] = useState(false);
  const [passwordForm, setPasswordForm] = useState({
    currentPassword: "",
    newPassword: "",
    confirmPassword: "",
  });
  const [passwordLoading, setPasswordLoading] = useState(false);

  const firstLetter = user?.name?.charAt(0)?.toUpperCase() ?? "U";

  // =====================
  // HANDLE UPDATE PROFILE
  // =====================
  const handleSaveProfile = async () => {
    try {
      setLoadingSave(true);

      const payload = {
        display_name: form.name,
        phone: form.phone,
      };

      await updateUser(payload, user?.id);

      messageApi.success("Cập nhật thông tin thành công!");

      await fetchUser(); // cập nhật Zustand

      setLoadingSave(false);
    } catch (err) {
      console.error(err);
      messageApi.error(
        getFriendlyErrorMessage(err, "Có lỗi xảy ra, không thể cập nhật thông tin.")
      );
      setLoadingSave(false);
    }
  };

  // =====================
  // CHANGE PASSWORD
  // =====================
  const handleSavePassword = async () => {
    if (passwordForm.newPassword.length < 12) {
      return messageApi.error("Mật khẩu mới phải có tối thiểu 12 ký tự!");
    }
    if (passwordForm.newPassword !== passwordForm.confirmPassword) {
      return messageApi.error("Mật khẩu mới không khớp!");
    }

    try {
      setPasswordLoading(true);

      await changePassword(
        {
          currentPassword: passwordForm.currentPassword,
          newPassword: passwordForm.newPassword,
        },
        localStorage.getItem("access_token")
      );

      messageApi.success("Đổi mật khẩu thành công!");

      setPasswordModalOpen(false);
      setPasswordForm({
        currentPassword: "",
        newPassword: "",
        confirmPassword: "",
      });

      setPasswordLoading(false);
    } catch (err) {
      console.error(err);
      messageApi.error(
        getFriendlyErrorMessage(err, "Không thể đổi mật khẩu. Vui lòng kiểm tra lại mật khẩu hiện tại.")
      );
      setPasswordLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#f7f7f8] py-10 px-4 sm:px-6 lg:px-8">
      {contextHolder}

      <div className="max-w-4xl mx-auto space-y-8">
        {/* ============================================================== */}
        {/* 1. NIKE MEMBER PASS // DIGITAL REWARDS CARD                    */}
        {/* ============================================================== */}
        <div className="bg-[#111111] text-white rounded-[24px] p-6 sm:p-8 relative overflow-hidden shadow-2xl border border-neutral-800">
          {/* Subtle Nike Swoosh Background Watermark */}
          <div className="absolute -right-12 -bottom-16 opacity-5 pointer-events-none select-none">
            <svg viewBox="0 0 24 24" width="360" height="360" fill="currentColor">
              <path
                fillRule="evenodd"
                clipRule="evenodd"
                d="M21 8.719L7.836 14.303C6.74 14.768 5.818 15 5.075 15c-.836 0-1.445-.295-1.819-.884-.485-.76-.273-1.982.559-3.272.494-.754 1.122-1.446 1.734-2.108-.144.234-1.415 2.349-.025 3.345.275.2.666.298 1.147.298.386 0 .829-.063 1.316-.19L21 8.719z"
              />
            </svg>
          </div>

          {/* Top Bar: Pass Title & Tier Badge */}
          <div className="relative z-10 flex flex-wrap items-center justify-between gap-4 pb-6 border-b border-neutral-800">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-full bg-white text-black flex items-center justify-center font-black">
                <Award size={20} />
              </div>
              <div>
                <div className="text-[11px] font-bold uppercase tracking-[0.2em] text-neutral-400">
                  Nike Member // Digital Pass
                </div>
                <h3 className="text-[18px] sm:text-[20px] font-black uppercase tracking-tight text-white m-0">
                  {user?.name || "Nike Athlete"}
                </h3>
              </div>
            </div>

            <div className={`px-3.5 py-1.5 rounded-full border text-[11px] font-bold tracking-[0.15em] uppercase flex items-center gap-2 ${tierInfo.badgeClass}`}>
              <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
              <span>{tierInfo.name}</span>
            </div>
          </div>

          {/* Middle: Available Balance */}
          <div className="relative z-10 py-6 sm:py-8 flex flex-col sm:flex-row sm:items-end justify-between gap-6">
            <div>
              <div className="text-[12px] font-semibold uppercase tracking-[0.15em] text-neutral-400 mb-1">
                Số Dư Điểm Thưởng Khả Dụng
              </div>
              <div className="flex items-baseline gap-3">
                <span className="text-[40px] sm:text-[52px] font-black tracking-tight text-white leading-none">
                  {totalPoints.toLocaleString()}
                </span>
                <span className="text-[20px] sm:text-[24px] font-bold tracking-wider text-emerald-400 uppercase">
                  PTS
                </span>
              </div>
              <div className="mt-2 text-[13px] text-neutral-400 flex items-center gap-2">
                <CheckCircle2 size={15} className="text-emerald-400 flex-shrink-0" />
                <span>
                  Tương đương <strong className="text-white">{Number(totalPoints).toLocaleString()} ₫</strong> cấn trừ trực tiếp khi thanh toán đơn hàng.
                </span>
              </div>
              {pendingLoyaltySummary.pendingPoints > 0 && (
                <div className="mt-3 inline-flex items-center gap-2 rounded-xl border border-amber-400/30 bg-amber-400/10 px-3.5 py-2 text-[12px] text-amber-200">
                  <Clock size={14} className="text-amber-300 flex-shrink-0" />
                  <span>
                    <strong className="text-amber-300">
                      +{pendingLoyaltySummary.pendingPoints.toLocaleString()} PTS đang chờ cộng
                    </strong>{" "}
                    từ {pendingLoyaltySummary.pendingOrderCount} đơn hàng đang giao (tự động cộng ngay khi đơn giao thành công).
                  </span>
                </div>
              )}
            </div>

            {/* Next Tier Progress */}
            {tierInfo.nextTier && (
              <div className="w-full sm:w-[260px] bg-neutral-900/90 p-4 rounded-xl border border-neutral-800">
                <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-neutral-400 mb-2">
                  <span>Tiến trình lên {tierInfo.nextTier}</span>
                  <span className="text-white">{tierInfo.progress}%</span>
                </div>
                <div className="w-full h-2 bg-neutral-800 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-emerald-400 rounded-full transition-all duration-500"
                    style={{ width: `${tierInfo.progress}%` }}
                  />
                </div>
                <div className="mt-2 text-[11px] text-neutral-400 text-right">
                  Còn {(Math.max(0, tierInfo.nextThreshold - totalPoints)).toLocaleString()} PTS
                </div>
              </div>
            )}
          </div>

          {/* Bottom Perks Row: 3 Pillars */}
          <div className="relative z-10 pt-6 border-t border-neutral-800 grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="flex items-start gap-3 bg-neutral-900/60 p-3.5 rounded-xl border border-neutral-800/80">
              <Zap size={18} className="text-emerald-400 flex-shrink-0 mt-0.5" />
              <div>
                <div className="text-[12px] font-bold uppercase text-white tracking-wide">
                  1 Điểm = 1 VNĐ
                </div>
                <div className="text-[11px] text-neutral-400 mt-0.5 leading-relaxed">
                  Cấn trừ trực tiếp vào đơn hàng tại trang thanh toán.
                </div>
              </div>
            </div>

            <div className="flex items-start gap-3 bg-neutral-900/60 p-3.5 rounded-xl border border-neutral-800/80">
              <Sparkles size={18} className="text-amber-400 flex-shrink-0 mt-0.5" />
              <div>
                <div className="text-[12px] font-bold uppercase text-white tracking-wide">
                  Tích Lũy 1% Mỗi Đơn
                </div>
                <div className="text-[11px] text-neutral-400 mt-0.5 leading-relaxed">
                  Tự động cộng điểm thưởng cho mỗi đơn hàng giao thành công.
                </div>
              </div>
            </div>

            <div className="flex items-start gap-3 bg-neutral-900/60 p-3.5 rounded-xl border border-neutral-800/80">
              <ShieldCheck size={18} className="text-sky-400 flex-shrink-0 mt-0.5" />
              <div>
                <div className="text-[12px] font-bold uppercase text-white tracking-wide">
                  Bảo Toàn Điểm Saga
                </div>
                <div className="text-[11px] text-neutral-400 mt-0.5 leading-relaxed">
                  Tự động hoàn 100% điểm nếu đơn hàng bị hủy hoặc lỗi thanh toán.
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* ============================================================== */}
        {/* 2. POINT HISTORY LEDGER // LỊCH SỬ BIẾN ĐỘNG ĐIỂM             */}
        {/* ============================================================== */}
        <div className="bg-white rounded-[24px] p-6 sm:p-8 shadow-sm border border-neutral-200">
          <div className="flex items-center justify-between mb-6 pb-4 border-b border-neutral-100">
            <div className="flex items-center gap-2.5">
              <Clock size={18} className="text-neutral-700" />
              <h3 className="text-[16px] font-bold uppercase tracking-wider text-neutral-900 m-0">
                Lịch Sử Điểm Thưởng
              </h3>
            </div>
            <span className="text-[12px] text-neutral-500">
              {Array.isArray(ledgerRes) ? ledgerRes.length : 0} giao dịch gần nhất
            </span>
          </div>

          {ledgerLoading ? (
            <div className="py-8 text-center text-neutral-400 text-[13px]">
              Đang tải lịch sử điểm thưởng...
            </div>
          ) : Array.isArray(ledgerRes) && ledgerRes.length > 0 ? (
            <div className="divide-y divide-neutral-100">
              {ledgerRes.map((item, idx) => {
                const delta = Number(item.delta_points || 0);
                const isPositive = delta >= 0;
                const formattedDate = item.created_at
                  ? new Date(item.created_at).toLocaleString("vi-VN", {
                      dateStyle: "short",
                      timeStyle: "short",
                    })
                  : "Vừa xong";

                return (
                  <div key={item.id || idx} className="py-3.5 flex items-center justify-between gap-4">
                    <div className="flex items-center gap-3">
                      <div
                        className={`w-9 h-9 rounded-full flex items-center justify-center flex-shrink-0 ${
                          isPositive
                            ? "bg-emerald-50 text-emerald-600 border border-emerald-200"
                            : "bg-neutral-100 text-neutral-700 border border-neutral-200"
                        }`}
                      >
                        {isPositive ? <TrendingUp size={16} /> : <TrendingDown size={16} />}
                      </div>
                      <div>
                        <div className="text-[13px] font-semibold text-neutral-900">
                          {item.reason || (isPositive ? "Tích lũy từ đơn hàng" : "Cấn trừ thanh toán")}
                        </div>
                        <div className="text-[11px] text-neutral-400">
                          {item.source_ref ? `Mã: ${item.source_ref} • ` : ""}
                          {formattedDate}
                        </div>
                      </div>
                    </div>

                    <div
                      className={`text-[14px] font-bold ${
                        isPositive ? "text-emerald-600" : "text-neutral-900"
                      }`}
                    >
                      {isPositive ? `+${delta.toLocaleString()}` : delta.toLocaleString()} PTS
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="py-8 text-center">
              <div className="w-12 h-12 rounded-full bg-neutral-100 text-neutral-400 flex items-center justify-center mx-auto mb-3">
                <Clock size={22} />
              </div>
              <p className="text-[13px] text-neutral-500 m-0">
                Chưa có lịch sử giao dịch điểm. Hoàn tất đơn hàng đầu tiên để nhận điểm thưởng!
              </p>
            </div>
          )}
        </div>

        {/* ============================================================== */}
        {/* 3. THÔNG TIN CÁ NHÂN & BẢO MẬT                                 */}
        {/* ============================================================== */}
        <div className="bg-white rounded-[24px] p-6 sm:p-8 shadow-sm border border-neutral-200">
          <div className="flex items-center gap-6 mb-8 pb-6 border-b border-neutral-100">
            <Avatar
              size={84}
              style={{
                backgroundColor: "#111111",
                fontSize: "36px",
                fontWeight: "bold",
              }}
            >
              {firstLetter}
            </Avatar>

            <div>
              <h2 className="text-2xl font-bold text-neutral-900 m-0">{user?.name}</h2>
              <p className="text-neutral-500 text-sm mt-1 mb-0">
                {isSocialAccount
                  ? `Tài khoản ${socialProviderLabel} (Đã xác thực)`
                  : "Nike Member Verified"}
              </p>
            </div>
          </div>

          <div className="space-y-5">
            {/* EMAIL */}
            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-neutral-500 mb-1.5">
                Email
              </label>
              <Input
                size="large"
                prefix={<MailOutlined />}
                disabled
                value={user?.email || ""}
                className="bg-neutral-50 text-neutral-500 cursor-not-allowed rounded-xl h-12 border-neutral-200"
              />
            </div>

            {/* FULL NAME */}
            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-neutral-500 mb-1.5">
                Full Name
              </label>
              <Input
                size="large"
                prefix={<UserOutlined />}
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                className="rounded-xl h-12 border-neutral-300 focus:border-black"
              />
            </div>

            {/* PHONE */}
            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-neutral-500 mb-1.5">
                Phone Number
              </label>
              <Input
                size="large"
                prefix={<PhoneOutlined />}
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
                className="rounded-xl h-12 border-neutral-300 focus:border-black"
              />
            </div>

            {/* BUTTON SAVE */}
            <div className="pt-4">
              <Button
                type="primary"
                size="large"
                block
                loading={loadingSave}
                onClick={handleSaveProfile}
                className="!bg-black !border-black !rounded-full !h-12 text-base font-semibold hover:!bg-neutral-800"
              >
                Lưu thay đổi
              </Button>
            </div>

            {/* CHANGE PASSWORD — HIDDEN FOR SOCIAL LOGIN ACCOUNTS */}
            {!isSocialAccount ? (
              <div className="pt-2">
                <Button
                  type="default"
                  size="large"
                  block
                  icon={<LockOutlined />}
                  onClick={() => setPasswordModalOpen(true)}
                  className="rounded-full !h-12 text-base font-semibold border-neutral-300 hover:border-black"
                >
                  Đổi mật khẩu
                </Button>
              </div>
            ) : (
              <div className="pt-2">
                <div className="rounded-2xl border border-neutral-200 bg-neutral-50 px-4 py-3.5 flex items-start gap-3">
                  <ShieldCheck
                    size={18}
                    className="text-emerald-600 flex-shrink-0 mt-0.5"
                  />
                  <div className="text-xs leading-relaxed text-neutral-600">
                    <p className="font-semibold text-neutral-900 m-0">
                      Đăng nhập &amp; bảo mật qua {socialProviderLabel}
                    </p>
                    <p className="m-0 mt-0.5">
                      Tài khoản này không sử dụng mật khẩu riêng tại Nike Việt Nam. Vui lòng quản lý mật khẩu và bảo mật 2 lớp trực tiếp trên tài khoản {socialProviderLabel} của bạn.
                    </p>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* PASSWORD MODAL */}
      <Modal
        open={passwordModalOpen}
        onCancel={() => setPasswordModalOpen(false)}
        onOk={handleSavePassword}
        confirmLoading={passwordLoading}
        okText="Lưu mật khẩu"
        cancelText="Hủy"
        title={<span className="font-bold text-lg">Thay đổi mật khẩu</span>}
      >
        <div className="space-y-4 mt-4">
          <Input.Password
            size="large"
            placeholder="Mật khẩu hiện tại"
            value={passwordForm.currentPassword}
            onChange={(e) =>
              setPasswordForm({
                ...passwordForm,
                currentPassword: e.target.value,
              })
            }
            className="rounded-xl"
          />
          <Input.Password
            size="large"
            placeholder="Mật khẩu mới (Tối thiểu 12 ký tự)"
            value={passwordForm.newPassword}
            onChange={(e) =>
              setPasswordForm({
                ...passwordForm,
                newPassword: e.target.value,
              })
            }
            className="rounded-xl"
          />
          <Input.Password
            size="large"
            placeholder="Nhập lại mật khẩu mới"
            value={passwordForm.confirmPassword}
            onChange={(e) =>
              setPasswordForm({
                ...passwordForm,
                confirmPassword: e.target.value,
              })
            }
            className="rounded-xl"
          />
        </div>
      </Modal>
    </div>
  );
}
