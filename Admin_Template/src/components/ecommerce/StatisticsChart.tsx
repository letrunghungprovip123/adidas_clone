import {
  CreditCardIcon,
  BanknotesIcon,
  TicketIcon,
  SparklesIcon,
} from "@heroicons/react/24/outline";
import type {
  AnalyticsKpis,
  AnalyticsPaymentSplitItem,
} from "../../api/analyticsApi";

interface StatisticsChartProps {
  kpis?: AnalyticsKpis | null;
  paymentSplit?: AnalyticsPaymentSplitItem[];
  loading?: boolean;
}

export default function StatisticsChart({
  kpis,
  paymentSplit = [],
  loading = false,
}: StatisticsChartProps) {
  const cardChannel = paymentSplit.find((x) => x.payment_method === "CARD") || {
    payment_method: "CARD",
    orders_count: 0,
    valid_orders_count: 0,
    net_revenue_minor: 0,
    share_pct: 0,
  };
  const codChannel = paymentSplit.find((x) => x.payment_method === "COD") || {
    payment_method: "COD",
    orders_count: 0,
    valid_orders_count: 0,
    net_revenue_minor: 0,
    share_pct: 0,
  };

  const grossMinor = Number(kpis?.gross_revenue_minor || 0);
  const netMinor = Number(kpis?.net_revenue_minor || 0);
  const discountMinor = Number(kpis?.discount_total_minor || 0);
  const loyaltyMinor = Number(kpis?.loyalty_discount_minor || 0);
  const loyaltyPtsUsed = Number(kpis?.loyalty_points_used || 0);
  const shippingMinor = Number(kpis?.shipping_total_minor || 0);

  return (
    <div className="rounded-2xl border border-[#E5E5E5] bg-white p-5 dark:border-neutral-800 dark:bg-[#0A0A0A] sm:p-6">
      <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-center">
        <div>
          <div className="flex items-center gap-2">
            <h3 className="text-base font-black uppercase tracking-tight text-[#111111] dark:text-white">
              Cấu Trúc Tài Chính &amp; Kênh Thanh Toán
            </h3>
            <span className="rounded-full bg-[#F5F5F5] px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[#111111] dark:bg-neutral-800 dark:text-neutral-200">
              Revenue Waterfall
            </span>
          </div>
          <p className="mt-0.5 text-xs text-[#707072]">
            Đối soát tỷ trọng cổng thanh toán Stripe / COD và ngân sách trợ giá Voucher &amp; Nike Member
          </p>
        </div>
      </div>

      {loading ? (
        <div className="py-12 text-center text-xs font-bold uppercase tracking-widest text-[#707072]">
          Đang tổng hợp báo cáo tài chính...
        </div>
      ) : (
        <div className="mt-5 grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* LEFT: PAYMENT CHANNEL SPLIT (5 COLS) */}
          <div className="flex flex-col justify-between rounded-2xl bg-[#F5F5F5]/70 p-4 dark:bg-neutral-900 lg:col-span-5">
            <div>
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-[0.12em] text-[#707072]">
                  Tỷ Trọng Kênh Thanh Toán
                </span>
                <span className="font-mono text-xs font-bold tabular-nums text-[#111111] dark:text-white">
                  {cardChannel.share_pct}% Card / {codChannel.share_pct}% COD
                </span>
              </div>

              {/* Dual Progress Bar */}
              <div className="mt-3 flex h-2.5 w-full overflow-hidden rounded-full bg-[#E5E5E5] dark:bg-neutral-800">
                <div
                  className="h-full bg-[#111111] transition-all duration-500 dark:bg-white"
                  style={{ width: `${cardChannel.share_pct}%` }}
                  title={`Stripe CARD: ${cardChannel.share_pct}%`}
                />
                <div
                  className="h-full bg-[#707072] transition-all duration-500"
                  style={{ width: `${codChannel.share_pct}%` }}
                  title={`COD: ${codChannel.share_pct}%`}
                />
              </div>
            </div>

            <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="rounded-xl border border-[#E5E5E5] bg-white p-3.5 dark:border-neutral-800 dark:bg-[#0A0A0A]">
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-[#111111] dark:text-white">
                    <CreditCardIcon className="size-4 stroke-[2.2]" />
                    Stripe Card
                  </span>
                  <span className="rounded-full bg-[#111111] px-2 py-0.5 font-mono text-[10px] font-bold tabular-nums text-white dark:bg-white dark:text-[#111111]">
                    {cardChannel.share_pct}%
                  </span>
                </div>
                <div className="mt-2 font-mono text-sm font-black tabular-nums text-[#111111] dark:text-white">
                  {Number(cardChannel.net_revenue_minor || 0).toLocaleString("vi-VN")} ₫
                </div>
                <div className="mt-0.5 text-[11px] text-[#707072]">
                  {cardChannel.valid_orders_count} đơn hoàn tất ({cardChannel.orders_count} tổng)
                </div>
              </div>

              <div className="rounded-xl border border-[#E5E5E5] bg-white p-3.5 dark:border-neutral-800 dark:bg-[#0A0A0A]">
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-[#111111] dark:text-white">
                    <BanknotesIcon className="size-4 stroke-[2.2]" />
                    Thu Hộ COD
                  </span>
                  <span className="rounded-full bg-[#F5F5F5] px-2 py-0.5 font-mono text-[10px] font-bold tabular-nums text-[#111111] dark:bg-neutral-800 dark:text-neutral-200">
                    {codChannel.share_pct}%
                  </span>
                </div>
                <div className="mt-2 font-mono text-sm font-black tabular-nums text-[#111111] dark:text-white">
                  {Number(codChannel.net_revenue_minor || 0).toLocaleString("vi-VN")} ₫
                </div>
                <div className="mt-0.5 text-[11px] text-[#707072]">
                  {codChannel.valid_orders_count} đơn hoàn tất ({codChannel.orders_count} tổng)
                </div>
              </div>
            </div>
          </div>

          {/* RIGHT: REVENUE & PROMOTION WATERFALL (7 COLS) */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:col-span-7">
            <div className="rounded-xl border border-[#E5E5E5] p-4 dark:border-neutral-800">
              <div className="text-[11px] font-bold uppercase tracking-[0.12em] text-[#707072]">
                1. Tổng Giá Trị Hàng Bán (GMV)
              </div>
              <div className="mt-1.5 font-mono text-lg font-black tabular-nums text-[#111111] dark:text-white">
                {grossMinor.toLocaleString("vi-VN")} ₫
              </div>
              <div className="mt-1 text-[11px] text-[#707072]">
                Giá niêm yết trước giảm giá &amp; phí giao vận
              </div>
            </div>

            <div className="rounded-xl border border-[#E5E5E5] p-4 dark:border-neutral-800">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-[0.12em] text-[#707072]">
                  2. Trợ Giá Mã Voucher
                </span>
                <TicketIcon className="size-4 text-[#FA5400]" />
              </div>
              <div className="mt-1.5 font-mono text-lg font-black tabular-nums text-[#D43F21]">
                -{discountMinor.toLocaleString("vi-VN")} ₫
              </div>
              <div className="mt-1 text-[11px] text-[#707072]">
                Chiết khấu trực tiếp từ chiến dịch Coupon
              </div>
            </div>

            <div className="rounded-xl border border-[#E5E5E5] p-4 dark:border-neutral-800">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-[0.12em] text-[#707072]">
                  3. Đổi Điểm Nike Member
                </span>
                <SparklesIcon className="size-4 text-[#111111] dark:text-white" />
              </div>
              <div className="mt-1.5 font-mono text-lg font-black tabular-nums text-[#D43F21]">
                -{loyaltyMinor.toLocaleString("vi-VN")} ₫
              </div>
              <div className="mt-1 text-[11px] tabular-nums text-[#707072]">
                Đã quy đổi{" "}
                <strong className="text-[#111111] dark:text-white">
                  {loyaltyPtsUsed.toLocaleString("vi-VN")} pts
                </strong>{" "}
                tại bước thanh toán
              </div>
            </div>

            <div className="rounded-xl border border-[#111111] bg-[#111111] p-4 text-white dark:border-white dark:bg-white dark:text-[#111111]">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-[0.12em] text-neutral-300 dark:text-neutral-600">
                  4. Thực Thu (Net + Ship GHN)
                </span>
                <span className="rounded-full bg-white/15 px-2 py-0.5 font-mono text-[10px] font-bold dark:bg-black/10">
                  +{shippingMinor.toLocaleString("vi-VN")}₫ ship
                </span>
              </div>
              <div className="mt-1.5 font-mono text-lg font-black tabular-nums">
                {netMinor.toLocaleString("vi-VN")} ₫
              </div>
              <div className="mt-1 text-[11px] text-neutral-300 dark:text-neutral-600">
                Doanh thu ròng thực tế đã đối soát
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
