import { Link } from "react-router";
import { ArrowRightIcon, TrophyIcon } from "@heroicons/react/24/outline";
import type { AnalyticsTopProductItem } from "../../api/analyticsApi";

interface DemographicCardProps {
  topProducts?: AnalyticsTopProductItem[];
  loading?: boolean;
}

export default function DemographicCard({
  topProducts = [],
  loading = false,
}: DemographicCardProps) {
  return (
    <div className="flex h-full flex-col justify-between rounded-2xl border border-[#E5E5E5] bg-white p-5 dark:border-neutral-800 dark:bg-[#0A0A0A] sm:p-6">
      <div>
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="flex size-9 items-center justify-center rounded-xl bg-[#111111] text-white dark:bg-white dark:text-[#111111]">
              <TrophyIcon className="size-5 stroke-[2]" />
            </div>
            <div>
              <h3 className="text-base font-black uppercase tracking-tight text-[#111111] dark:text-white">
                Top 5 Sản Phẩm Bán Chạy
              </h3>
              <p className="text-xs text-[#707072]">
                Xếp hạng theo sản lượng thực bán từ bảng order_items
              </p>
            </div>
          </div>
          <span className="rounded-full bg-[#F5F5F5] px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-[#111111] dark:bg-neutral-800 dark:text-neutral-200">
            Top SKUs
          </span>
        </div>

        <div className="mt-5 divide-y divide-[#E5E5E5] dark:divide-neutral-800">
          {loading ? (
            <div className="py-10 text-center text-xs font-bold uppercase tracking-widest text-[#707072]">
              Đang truy vấn xếp hạng sản phẩm...
            </div>
          ) : topProducts.length > 0 ? (
            topProducts.map((item) => {
              const isTop1 = item.rank === 1;
              return (
                <div
                  key={`${item.product_id}-${item.rank}`}
                  className="py-3 transition-colors first:pt-1 last:pb-1"
                >
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-3">
                      <span
                        className={`flex size-8 shrink-0 items-center justify-center rounded-full font-mono text-xs font-black tabular-nums ${
                          isTop1
                            ? "bg-[#111111] text-white dark:bg-white dark:text-[#111111]"
                            : "bg-[#F5F5F5] text-[#111111] dark:bg-neutral-800 dark:text-neutral-200"
                        }`}
                      >
                        {String(item.rank).padStart(2, "0")}
                      </span>
                      <div className="min-w-0">
                        <Link
                          to={`/products/${item.product_id}`}
                          className="block truncate text-xs font-extrabold text-[#111111] hover:underline dark:text-white"
                        >
                          {item.product_name}
                        </Link>
                        <div className="mt-0.5 flex items-center gap-2 text-[11px] text-[#707072]">
                          <span className="rounded bg-[#F5F5F5] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[#111111] dark:bg-neutral-800 dark:text-neutral-300">
                            {item.sku}
                          </span>
                          <span>• {item.order_count} đơn</span>
                        </div>
                      </div>
                    </div>

                    <div className="shrink-0 text-right">
                      <div className="font-mono text-xs font-black tabular-nums text-[#111111] dark:text-white">
                        {Number(item.revenue_minor || 0).toLocaleString("vi-VN")} ₫
                      </div>
                      <div className="mt-0.5 text-[11px] font-bold tabular-nums text-[#128A09]">
                        {item.units_sold} đôi ({item.revenue_share_pct}%)
                      </div>
                    </div>
                  </div>

                  <div className="mt-2 h-1 w-full overflow-hidden rounded-full bg-[#F5F5F5] dark:bg-neutral-800">
                    <div
                      className={`h-full rounded-full ${
                        isTop1 ? "bg-[#111111] dark:bg-white" : "bg-[#707072]"
                      }`}
                      style={{
                        width: `${Math.min(100, Math.max(6, item.revenue_share_pct))}%`,
                      }}
                    />
                  </div>
                </div>
              );
            })
          ) : (
            <div className="py-10 text-center">
              <p className="text-xs font-bold text-[#111111] dark:text-white">
                Chưa có sản phẩm bán ra trong kỳ lọc này
              </p>
              <p className="mt-1 text-[11px] text-[#707072]">
                Số liệu sẽ tự động tổng hợp khi đơn hàng được xác nhận
              </p>
            </div>
          )}
        </div>
      </div>

      <div className="mt-4 border-t border-[#E5E5E5] pt-3 dark:border-neutral-800">
        <Link
          to="/products"
          className="inline-flex w-full items-center justify-center gap-1.5 rounded-full border border-[#E5E5E5] py-2 text-xs font-bold text-[#111111] transition-colors hover:border-[#111111] hover:bg-[#111111] hover:text-white dark:border-neutral-700 dark:text-white dark:hover:bg-white dark:hover:text-[#111111]"
        >
          Quản lý toàn bộ danh mục sản phẩm
          <ArrowRightIcon className="size-3.5 stroke-[2.5]" />
        </Link>
      </div>
    </div>
  );
}
