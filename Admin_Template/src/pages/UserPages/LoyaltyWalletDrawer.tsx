import React, { useEffect, useState } from "react";
import { Drawer, Input, InputNumber, message } from "antd";
import {
  PlusOutlined,
  MinusOutlined,
  ReloadOutlined,
  CheckCircleOutlined,
  HistoryOutlined,
} from "@ant-design/icons";
import {
  SparklesIcon,
  ShieldCheckIcon,
  ExclamationTriangleIcon,
} from "@heroicons/react/24/outline";
import dayjs from "dayjs";
import {
  getUserLoyaltyWallet,
  adjustUserLoyaltyPoints,
  type LoyaltyWalletBalance,
  type LoyaltyLedgerEntry,
} from "../../api/userApi";

interface LoyaltyWalletDrawerProps {
  open: boolean;
  onClose: () => void;
  customer: {
    id: number;
    customer_id?: number;
    name?: string;
    email?: string;
  } | null;
}

const PRESET_AMOUNTS = [50, 100, 200, 500, 1000];

const ENTRY_KIND_META: Record<
  string,
  { label: string; badgeClass: string }
> = {
  OPENING: {
    label: "Số dư khởi tạo",
    badgeClass: "bg-[#F5F5F5] text-[#707072]",
  },
  EARN: {
    label: "Tích điểm thưởng",
    badgeClass: "bg-[#128A09]/10 text-[#128A09]",
  },
  REDEEM: {
    label: "Đổi điểm thanh toán",
    badgeClass: "bg-[#111111] text-white",
  },
  REVERSAL: {
    label: "Hoàn / Đảo điểm",
    badgeClass: "bg-[#FA5400]/15 text-[#FA5400]",
  },
  ADJUSTMENT: {
    label: "Điều chỉnh CSKH",
    badgeClass: "bg-[#D43F21]/10 text-[#D43F21]",
  },
};

const LoyaltyWalletDrawer: React.FC<LoyaltyWalletDrawerProps> = ({
  open,
  onClose,
  customer,
}) => {
  const [balance, setBalance] = useState<LoyaltyWalletBalance | null>(null);
  const [ledger, setLedger] = useState<LoyaltyLedgerEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [mode, setMode] = useState<"ADD" | "DEDUCT">("ADD");
  const [pointsInput, setPointsInput] = useState<number>(100);
  const [reason, setReason] = useState("");
  const [messageApi, contextHolder] = message.useMessage();

  const customerId = Number(customer?.id || customer?.customer_id || 0);

  const fetchWalletData = async (notify = false) => {
    if (!customerId) return;
    try {
      setLoading(true);
      const res = await getUserLoyaltyWallet(customerId, 1, 50);
      const payload = res.data?.data || res.data || {};
      if (payload.balance) {
        setBalance(payload.balance as LoyaltyWalletBalance);
      }
      setLedger(Array.isArray(payload.ledger) ? payload.ledger : []);
      if (notify) {
        messageApi.success("Đã đồng bộ sổ cái điểm thưởng Nike Member");
      }
    } catch {
      messageApi.error("Không thể tải dữ liệu ví điểm của khách hàng này");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (open && customerId) {
      setMode("ADD");
      setPointsInput(100);
      setReason("");
      fetchWalletData(false);
    }
  }, [open, customerId]);

  const availablePts = Number(balance?.available_points ?? 0);
  const postedPts = Number(balance?.posted_points ?? 0);
  const reservedPts = Number(balance?.reserved_points ?? 0);
  const signedDelta =
    mode === "ADD"
      ? Math.abs(Number(pointsInput || 0))
      : -Math.abs(Number(pointsInput || 0));
  const projectedAvailable = availablePts + signedDelta;
  const isOverDeducting = mode === "DEDUCT" && projectedAvailable < 0;

  const handleAdjustSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!customerId) return;

    const cleanPts = Math.abs(Math.trunc(Number(pointsInput || 0)));
    if (!cleanPts || cleanPts <= 0 || cleanPts > 100000) {
      messageApi.error("Số điểm điều chỉnh phải từ 1 đến 100,000 điểm");
      return;
    }
    const cleanReason = reason.trim();
    if (cleanReason.length < 5) {
      messageApi.error("Vui lòng nhập lý do kiểm toán tối thiểu 5 ký tự");
      return;
    }
    if (isOverDeducting) {
      messageApi.error(
        `Không thể thu hồi vượt quá số điểm khả dụng hiện tại (${availablePts.toLocaleString("vi-VN")} pts)`
      );
      return;
    }

    try {
      setSubmitting(true);
      const delta = mode === "ADD" ? cleanPts : -cleanPts;
      const res = await adjustUserLoyaltyPoints(customerId, {
        delta_points: delta,
        reason: cleanReason,
      });
      const payload = res.data?.data || res.data || {};
      if (payload.balance) {
        setBalance(payload.balance as LoyaltyWalletBalance);
      }
      if (Array.isArray(payload.ledger)) {
        setLedger(payload.ledger);
      } else {
        await fetchWalletData(false);
      }
      setReason("");
      messageApi.success(
        delta > 0
          ? `Đã cộng +${cleanPts.toLocaleString("vi-VN")} pts vào ví khách hàng`
          : `Đã thu hồi -${cleanPts.toLocaleString("vi-VN")} pts từ ví khách hàng`
      );
    } catch (err: any) {
      const msg =
        err?.response?.data?.message ||
        err?.response?.data?.error?.message ||
        "Không thể thực hiện điều chỉnh điểm thưởng";
      messageApi.error(msg);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Drawer
      open={open}
      onClose={onClose}
      width={560}
      destroyOnClose
      title={
        <div className="flex items-center justify-between pr-2">
          <div>
            <div className="font-mono text-[10px] font-bold uppercase tracking-[0.14em] text-[#707072]">
              NIKE MEMBER LOYALTY LEDGER • ID #{customerId}
            </div>
            <div className="text-base font-black uppercase tracking-tight text-[#111111]">
              {customer?.name || "Khách Hàng"} — Ví Điểm &amp; Kiểm Toán
            </div>
          </div>
          <button
            type="button"
            onClick={() => fetchWalletData(true)}
            className="inline-flex h-8 items-center gap-1 rounded-full border border-[#E5E5E5] px-3 text-xs font-bold text-[#111111] hover:border-[#111111]"
          >
            <ReloadOutlined spin={loading} />
            Làm mới
          </button>
        </div>
      }
    >
      {contextHolder}

      <div className="space-y-6">
        {/* 1. NIKE MEMBER DIGITAL PASS (OBSIDIAN BLACK) */}
        <div className="relative overflow-hidden rounded-2xl bg-[#111111] p-6 text-white shadow-sm">
          <div className="flex items-start justify-between">
            <div className="flex items-center gap-2.5">
              <svg
                aria-hidden="true"
                viewBox="0 0 24 24"
                width="34px"
                height="34px"
                fill="currentColor"
              >
                <path d="M21 8.719L7.836 14.303C6.74 14.768 5.818 15 5.075 15c-.836 0-1.445-.295-1.819-.884-.485-.76-.273-1.982.559-3.272.494-.754 1.122-1.446 1.734-2.108-.144.234-1.415 2.349-.025 3.345.275.2.666.298 1.147.298.386 0 .829-.063 1.316-.19L21 8.719z" />
              </svg>
              <div>
                <div className="font-mono text-[10px] font-bold uppercase tracking-[0.2em] text-neutral-400">
                  NIKE DIGITAL PASS
                </div>
                <div className="text-sm font-bold text-white">
                  {customer?.email || `Account #${customerId}`}
                </div>
              </div>
            </div>

            <span className="inline-flex items-center gap-1 rounded-full bg-white/15 px-3 py-1 font-mono text-[11px] font-black uppercase tracking-wider text-white">
              <SparklesIcon className="size-3.5" />
              {balance?.tier_name || "Nike Member"}
            </span>
          </div>

          <div className="mt-6">
            <div className="text-[11px] font-bold uppercase tracking-[0.14em] text-neutral-400">
              Số Dư Điểm Khả Dụng (Available)
            </div>
            <div className="mt-1 flex items-baseline gap-2">
              <span className="font-mono text-4xl font-black tracking-tight tabular-nums text-white">
                {loading ? "..." : availablePts.toLocaleString("vi-VN")}
              </span>
              <span className="font-mono text-sm font-bold uppercase text-neutral-400">
                PTS (≈ {(availablePts * 1000).toLocaleString("vi-VN")} ₫)
              </span>
            </div>
          </div>

          {/* Tier Progress Bar */}
          <div className="mt-5">
            <div className="flex items-center justify-between text-[11px] text-neutral-400">
              <span>Tiến độ hạng thành viên</span>
              <span className="font-mono font-bold tabular-nums text-white">
                {balance?.next_tier_name
                  ? `Còn ${Number(balance.points_to_next_tier || 0).toLocaleString("vi-VN")} pts lên ${balance.next_tier_name}`
                  : "Đã đạt hạng cao nhất (Platinum)"}
              </span>
            </div>
            <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-white/15">
              <div
                className="h-full rounded-full bg-white transition-all duration-500"
                style={{ width: `${balance?.progress_pct ?? 0}%` }}
              />
            </div>
          </div>

          {/* Bottom Split: Posted vs Reserved */}
          <div className="mt-5 grid grid-cols-2 gap-3 border-t border-white/15 pt-4 text-xs">
            <div>
              <span className="text-[10px] font-bold uppercase tracking-wider text-neutral-400">
                Tổng Điểm Sổ Cái (Posted)
              </span>
              <div className="mt-0.5 font-mono text-sm font-black tabular-nums text-white">
                {postedPts.toLocaleString("vi-VN")} pts
              </div>
            </div>
            <div>
              <span className="text-[10px] font-bold uppercase tracking-wider text-neutral-400">
                Đang Giữ Chờ Đơn (Reserved)
              </span>
              <div className="mt-0.5 font-mono text-sm font-black tabular-nums text-white">
                {reservedPts.toLocaleString("vi-VN")} pts
              </div>
            </div>
          </div>
        </div>

        {/* 2. CSKH POINT ADJUSTMENT PANEL */}
        <form
          onSubmit={handleAdjustSubmit}
          className="rounded-2xl border border-[#E5E5E5] bg-[#F5F5F5]/70 p-5"
        >
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <ShieldCheckIcon className="size-4 stroke-[2.2] text-[#111111]" />
              <h4 className="text-xs font-black uppercase tracking-[0.1em] text-[#111111]">
                Nghiệp Vụ Điều Chỉnh Điểm CSKH
              </h4>
            </div>
            <span className="font-mono text-[10px] font-bold uppercase text-[#707072]">
              Source: ADMIN • Append-Only
            </span>
          </div>

          {/* Mode Toggle */}
          <div className="mt-3.5 grid grid-cols-2 gap-2 rounded-full bg-white p-1 border border-[#E5E5E5]">
            <button
              type="button"
              onClick={() => setMode("ADD")}
              className={`flex items-center justify-center gap-1.5 rounded-full py-2 text-xs font-bold transition-all ${
                mode === "ADD"
                  ? "bg-[#111111] text-white"
                  : "text-[#707072] hover:text-[#111111]"
              }`}
            >
              <PlusOutlined />
              Cộng Điểm Thưởng (+)
            </button>
            <button
              type="button"
              onClick={() => setMode("DEDUCT")}
              className={`flex items-center justify-center gap-1.5 rounded-full py-2 text-xs font-bold transition-all ${
                mode === "DEDUCT"
                  ? "bg-[#D43F21] text-white"
                  : "text-[#707072] hover:text-[#111111]"
              }`}
            >
              <MinusOutlined />
              Thu Hồi Điểm (-)
            </button>
          </div>

          {/* Quick Presets */}
          <div className="mt-3.5">
            <div className="text-[11px] font-bold uppercase tracking-wider text-[#707072]">
              Chọn nhanh hoặc nhập số điểm
            </div>
            <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
              {PRESET_AMOUNTS.map((amt) => {
                const active = Number(pointsInput) === amt;
                return (
                  <button
                    key={amt}
                    type="button"
                    onClick={() => setPointsInput(amt)}
                    className={`rounded-full px-3 py-1 font-mono text-xs font-bold tabular-nums transition-colors ${
                      active
                        ? "bg-[#111111] text-white"
                        : "border border-[#E5E5E5] bg-white text-[#111111] hover:border-[#111111]"
                    }`}
                  >
                    {mode === "ADD" ? `+${amt}` : `-${amt}`}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Custom Number Input + Balance Preview */}
          <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <InputNumber
                min={1}
                max={100000}
                value={pointsInput}
                onChange={(val) => setPointsInput(Number(val || 0))}
                addonBefore={mode === "ADD" ? "+" : "-"}
                addonAfter="PTS"
                className="w-full font-mono"
                size="large"
              />
            </div>

            <div className="flex flex-col justify-center rounded-xl border border-[#E5E5E5] bg-white px-3 py-1.5 text-xs">
              <span className="text-[10px] font-bold uppercase text-[#707072]">
                Số dư khả dụng sau điều chỉnh
              </span>
              <div className="font-mono font-black tabular-nums">
                <span className="text-[#707072]">
                  {availablePts.toLocaleString("vi-VN")}
                </span>{" "}
                →{" "}
                <span
                  className={
                    isOverDeducting
                      ? "text-[#D43F21]"
                      : mode === "ADD"
                        ? "text-[#128A09]"
                        : "text-[#111111]"
                  }
                >
                  {projectedAvailable.toLocaleString("vi-VN")} pts
                </span>
              </div>
            </div>
          </div>

          {isOverDeducting && (
            <div className="mt-2.5 flex items-center gap-2 rounded-xl bg-[#D43F21]/10 px-3 py-2 text-xs font-semibold text-[#D43F21]">
              <ExclamationTriangleIcon className="size-4 shrink-0" />
              Số điểm thu hồi vượt quá số dư khả dụng của khách hàng.
            </div>
          )}

          {/* Mandatory Audit Reason */}
          <div className="mt-3.5">
            <label className="block text-[11px] font-bold uppercase tracking-wider text-[#707072]">
              Lý Do Kiểm Toán (Bắt buộc • Lưu vĩnh viễn vào Sổ cái)
            </label>
            <Input
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="VD: Tri ân khách hàng thân thiết / Đền bù giao hàng trễ đơn #NK-1024..."
              className="mt-1.5"
              size="large"
              maxLength={200}
            />
          </div>

          <button
            type="submit"
            disabled={submitting || isOverDeducting}
            className={`mt-4 flex h-10 w-full items-center justify-center gap-2 rounded-full text-xs font-bold text-white transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50 ${
              mode === "ADD" ? "bg-[#111111]" : "bg-[#D43F21]"
            }`}
          >
            <CheckCircleOutlined />
            {submitting
              ? "Đang ghi sổ cái..."
              : mode === "ADD"
                ? `Xác Nhận Cộng +${Number(pointsInput || 0).toLocaleString("vi-VN")} Điểm`
                : `Xác Nhận Thu Hồi -${Number(pointsInput || 0).toLocaleString("vi-VN")} Điểm`}
          </button>
        </form>

        {/* 3. IMMUTABLE LEDGER TIMELINE */}
        <div>
          <div className="mb-3 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <HistoryOutlined className="text-[#111111]" />
              <h4 className="text-xs font-black uppercase tracking-[0.1em] text-[#111111]">
                Lịch Sử Sổ Cái Bất Biến ({ledger.length} giao dịch)
              </h4>
            </div>
            <span className="font-mono text-[10px] font-semibold text-[#707072]">
              Trigger: customer_immutable_ledger
            </span>
          </div>

          <div className="divide-y divide-[#E5E5E5] rounded-2xl border border-[#E5E5E5] bg-white">
            {loading ? (
              <div className="py-10 text-center text-xs font-bold uppercase tracking-widest text-[#707072]">
                Đang tải lịch sử sổ cái...
              </div>
            ) : ledger.length === 0 ? (
              <div className="py-10 text-center text-xs text-[#707072]">
                Chưa có bút toán điểm thưởng nào được ghi nhận
              </div>
            ) : (
              ledger.map((entry) => {
                const delta = Number(entry.delta_points || 0);
                const isPositive = delta >= 0;
                const meta = ENTRY_KIND_META[entry.entry_kind] || {
                  label: entry.entry_kind,
                  badgeClass: "bg-[#F5F5F5] text-[#111111]",
                };

                return (
                  <div
                    key={entry.id}
                    className="flex items-start justify-between gap-3 p-3.5 transition-colors hover:bg-[#F5F5F5]/40"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider ${meta.badgeClass}`}
                        >
                          {meta.label}
                        </span>
                        <span className="rounded bg-[#F5F5F5] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[#707072]">
                          {entry.source_type}
                        </span>
                        <span className="font-mono text-[11px] text-[#707072]">
                          {entry.created_at
                            ? dayjs(entry.created_at).format("HH:mm DD/MM/YYYY")
                            : ""}
                        </span>
                      </div>
                      <div className="mt-1 text-xs font-semibold text-[#111111]">
                        {entry.reason || "Giao dịch điểm thưởng hệ thống"}
                      </div>
                      <div className="mt-0.5 truncate font-mono text-[10px] text-[#707072]">
                        Ref: {entry.source_ref}
                      </div>
                    </div>

                    <div
                      className={`shrink-0 font-mono text-sm font-black tabular-nums ${
                        isPositive ? "text-[#128A09]" : "text-[#D43F21]"
                      }`}
                    >
                      {isPositive
                        ? `+${delta.toLocaleString("vi-VN")}`
                        : delta.toLocaleString("vi-VN")}{" "}
                      pts
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>
    </Drawer>
  );
};

export default LoyaltyWalletDrawer;
