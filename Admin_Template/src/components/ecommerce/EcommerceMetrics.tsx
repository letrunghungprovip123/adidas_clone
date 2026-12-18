import {
  CurrencyDollarIcon,
  ShoppingBagIcon,
  UserGroupIcon,
  TruckIcon,
  ArrowTrendingUpIcon,
  ArrowTrendingDownIcon,
} from "@heroicons/react/24/outline";

export interface EcommerceMetricsProps {
  totalRevenue: number;
  grossRevenue?: number;
  aovMinor?: number;
  totalOrders: number;
  validOrders?: number;
  totalCustomers: number;
  fulfillmentRate: number;
  deliveredCount: number;
  inTransitCount: number;
  cancelledCount: number;
  revenueGrowthPct?: number | null;
  ordersGrowthPct?: number | null;
  loyaltyPointsEarned?: number;
  loading?: boolean;
}

export default function EcommerceMetrics({
  totalRevenue,
  grossRevenue = 0,
  aovMinor = 0,
  totalOrders,
  validOrders = 0,
  totalCustomers,
  fulfillmentRate,
  deliveredCount,
  inTransitCount,
  cancelledCount,
  revenueGrowthPct = null,
  ordersGrowthPct = null,
  loyaltyPointsEarned = 0,
  loading = false,
}: EcommerceMetricsProps) {
  const renderGrowthBadge = (pct: number | null | undefined, fallbackLabel: string) => {
    if (pct === null || pct === undefined) {
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-[#F5F5F5] px-2.5 py-1 text-[11px] font-bold uppercase tracking-wider text-[#707072] dark:bg-neutral-800 dark:text-neutral-400">
          {fallbackLabel}
        </span>
      );
    }
    const isPositive = pct >= 0;
    return (
      <span
        className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-bold tabular-nums ${
          isPositive
            ? "bg-[#128A09]/10 text-[#128A09] dark:bg-[#128A09]/20 dark:text-emerald-400"
            : "bg-[#D43F21]/10 text-[#D43F21] dark:bg-[#D43F21]/20 dark:text-red-400"
        }`}
      >
        {isPositive ? (
          <ArrowTrendingUpIcon className="size-3.5 stroke-[2.5]" />
        ) : (
          <ArrowTrendingDownIcon className="size-3.5 stroke-[2.5]" />
        )}
        {isPositive ? `+${pct}%` : `${pct}%`}
      </span>
    );
  };

  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 md:gap-5">
      {/* 1. DOANH THU THUẦN (NET REVENUE) */}
      <div className="rounded-2xl border border-[#E5E5E5] bg-white p-5 transition-colors hover:border-[#111111] dark:border-neutral-800 dark:bg-[#0A0A0A] dark:hover:border-neutral-600">
        <div className="flex items-center justify-between">
          <div className="flex size-11 items-center justify-center rounded-xl bg-[#111111] text-white dark:bg-white dark:text-[#111111]">
            <CurrencyDollarIcon className="size-5 stroke-[2.2]" />
          </div>
          {renderGrowthBadge(revenueGrowthPct, "SQL Live")}
        </div>

        <div className="mt-4">
          <span className="text-[11px] font-bold uppercase tracking-[0.12em] text-[#707072]">
            Doanh Thu Thuần (Net)
          </span>
          <h3 className="mt-1 font-mono text-2xl font-black tracking-tight tabular-nums text-[#111111] dark:text-white">
            {loading ? "..." : `${Number(totalRevenue || 0).toLocaleString("vi-VN")} ₫`}
          </h3>
          <p className="mt-1.5 text-xs tabular-nums text-[#707072]">
            GMV:{" "}
            <strong className="font-semibold text-[#111111] dark:text-neutral-200">
              {Number(grossRevenue || 0).toLocaleString("vi-VN")} ₫
            </strong>{" "}
            ({validOrders} đơn hợp lệ)
          </p>
        </div>
      </div>

      {/* 2. TỔNG ĐƠN HÀNG & PIPELINE */}
      <div className="rounded-2xl border border-[#E5E5E5] bg-white p-5 transition-colors hover:border-[#111111] dark:border-neutral-800 dark:bg-[#0A0A0A] dark:hover:border-neutral-600">
        <div className="flex items-center justify-between">
          <div className="flex size-11 items-center justify-center rounded-xl bg-[#F5F5F5] text-[#111111] dark:bg-neutral-800 dark:text-white">
            <ShoppingBagIcon className="size-5 stroke-[2.2]" />
          </div>
          {renderGrowthBadge(ordersGrowthPct, "OMS Pipeline")}
        </div>

        <div className="mt-4">
          <span className="text-[11px] font-bold uppercase tracking-[0.12em] text-[#707072]">
            Tổng Đơn Hàng Ghi Nhận
          </span>
          <h3 className="mt-1 text-2xl font-black tracking-tight tabular-nums text-[#111111] dark:text-white">
            {loading ? "..." : `${totalOrders.toLocaleString("vi-VN")} đơn`}
          </h3>
          <p className="mt-1.5 text-xs tabular-nums text-[#707072]">
            <strong className="text-[#128A09]">{deliveredCount} đã giao</strong> •{" "}
            <strong className="text-[#111111] dark:text-white">{inTransitCount} vận chuyển</strong> •{" "}
            <strong className="text-[#D43F21]">{cancelledCount} đã hủy</strong>
          </p>
        </div>
      </div>

      {/* 3. GIÁ TRỊ TB ĐƠN (AOV) & NIKE MEMBER */}
      <div className="rounded-2xl border border-[#E5E5E5] bg-white p-5 transition-colors hover:border-[#111111] dark:border-neutral-800 dark:bg-[#0A0A0A] dark:hover:border-neutral-600">
        <div className="flex items-center justify-between">
          <div className="flex size-11 items-center justify-center rounded-xl bg-[#F5F5F5] text-[#111111] dark:bg-neutral-800 dark:text-white">
            <UserGroupIcon className="size-5 stroke-[2.2]" />
          </div>
          <span className="inline-flex items-center gap-1 rounded-full bg-[#111111] px-2.5 py-1 text-[11px] font-bold uppercase tracking-wider text-white dark:bg-white dark:text-[#111111]">
            Nike Member
          </span>
        </div>

        <div className="mt-4">
          <span className="text-[11px] font-bold uppercase tracking-[0.12em] text-[#707072]">
            Giá Trị Đơn Trung Bình (AOV)
          </span>
          <h3 className="mt-1 font-mono text-2xl font-black tracking-tight tabular-nums text-[#111111] dark:text-white">
            {loading ? "..." : `${Number(aovMinor || 0).toLocaleString("vi-VN")} ₫`}
          </h3>
          <p className="mt-1.5 text-xs tabular-nums text-[#707072]">
            <strong className="text-[#111111] dark:text-neutral-200">
              {totalCustomers.toLocaleString("vi-VN")} thành viên
            </strong>{" "}
            • +{Number(loyaltyPointsEarned || 0).toLocaleString("vi-VN")} pts tích lũy
          </p>
        </div>
      </div>

      {/* 4. TỶ LỆ GIAO VẬN THÀNH CÔNG (SLA) */}
      <div className="rounded-2xl border border-[#E5E5E5] bg-white p-5 transition-colors hover:border-[#111111] dark:border-neutral-800 dark:bg-[#0A0A0A] dark:hover:border-neutral-600">
        <div className="flex items-center justify-between">
          <div className="flex size-11 items-center justify-center rounded-xl bg-[#F5F5F5] text-[#111111] dark:bg-neutral-800 dark:text-white">
            <TruckIcon className="size-5 stroke-[2.2]" />
          </div>
          <span className="inline-flex items-center gap-1 rounded-full bg-[#F5F5F5] px-2.5 py-1 text-[11px] font-bold uppercase tracking-wider text-[#111111] dark:bg-neutral-800 dark:text-neutral-200">
            GHN Express SLA
          </span>
        </div>

        <div className="mt-4">
          <span className="text-[11px] font-bold uppercase tracking-[0.12em] text-[#707072]">
            Tỷ Lệ Giao Vận Thành Công
          </span>
          <h3 className="mt-1 text-2xl font-black tracking-tight tabular-nums text-[#111111] dark:text-white">
            {loading ? "..." : `${fulfillmentRate}%`}
          </h3>
          <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[#F5F5F5] dark:bg-neutral-800">
            <div
              className="h-full rounded-full bg-[#111111] transition-all duration-500 dark:bg-white"
              style={{ width: `${Math.min(100, Math.max(0, fulfillmentRate))}%` }}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
