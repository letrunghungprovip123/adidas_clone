import { useEffect, useState } from "react";
import { message } from "antd";
import { DownloadOutlined, SyncOutlined } from "@ant-design/icons";
import EcommerceMetrics from "../../components/ecommerce/EcommerceMetrics";
import MonthlySalesChart from "../../components/ecommerce/MonthlySalesChart";
import StatisticsChart from "../../components/ecommerce/StatisticsChart";
import MonthlyTarget from "../../components/ecommerce/MonthlyTarget";
import RecentOrders from "../../components/ecommerce/RecentOrders";
import DemographicCard from "../../components/ecommerce/DemographicCard";
import PageMeta from "../../components/common/PageMeta";
import { getAllOrder } from "../../api/orderApi";
import {
  getAnalyticsSummary,
  type AnalyticsRange,
  type AnalyticsSummaryResponse,
} from "../../api/analyticsApi";
import dayjs from "dayjs";

const RANGE_OPTIONS: { value: AnalyticsRange; label: string }[] = [
  { value: "7d", label: "7 Ngày" },
  { value: "30d", label: "30 Ngày" },
  { value: "90d", label: "90 Ngày" },
  { value: "all", label: "Tất Cả" },
];

export default function Home() {
  const [range, setRange] = useState<AnalyticsRange>("30d");
  const [analytics, setAnalytics] = useState<AnalyticsSummaryResponse | null>(
    null
  );
  const [orders, setOrders] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [messageApi, contextHolder] = message.useMessage();

  const fetchDashboardData = async (selectedRange: AnalyticsRange = range, notify = false) => {
    try {
      setLoading(true);
      const [analyticsRes, orderRes] = await Promise.allSettled([
        getAnalyticsSummary(selectedRange),
        getAllOrder(),
      ]);

      if (analyticsRes.status === "fulfilled") {
        const raw =
          analyticsRes.value.data?.data || analyticsRes.value.data || null;
        if (raw && raw.kpis) {
          setAnalytics(raw as AnalyticsSummaryResponse);
        }
      }

      if (orderRes.status === "fulfilled") {
        const rawOrders =
          orderRes.value.data?.data || orderRes.value.data || [];
        setOrders(Array.isArray(rawOrders) ? rawOrders : []);
      }

      if (notify) {
        messageApi.success("Đã đồng bộ số liệu SQL Analytics mới nhất từ máy chủ");
      }
    } catch (err) {
      console.error("Dashboard fetch error:", err);
      messageApi.error("Không thể tải dữ liệu thống kê kinh doanh");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchDashboardData(range, false);
  }, [range]);

  const kpis = analytics?.kpis;

  // Xuất file CSV báo cáo tài chính & vận đơn
  const handleExportCSV = () => {
    if (!orders || orders.length === 0) {
      messageApi.warning("Chưa có dữ liệu đơn hàng để xuất báo cáo");
      return;
    }

    try {
      const headers = [
        "Mã Đơn Hàng",
        "Mã Vận Đơn GHN",
        "Khách Hàng",
        "Số Điện Thoại",
        "Email",
        "Doanh Thu (VNĐ)",
        "Trạng Thái Đơn",
        "Trạng Thái Bồi Hoàn",
        "Phương Thức Thanh Toán",
        "Mã Voucher",
        "Ngày Ghi Nhận",
      ];

      const rows = orders.map((o) => {
        const receiver =
          o.shipping_address?.receiver_name ||
          (o.contact_email ? o.contact_email.split("@")[0] : null) ||
          "Khách hàng";
        const phone = o.shipping_address?.phone || "N/A";
        const payable = Number(o.payable_minor || o.total_amount || 0);
        const code = o.order_code || `NK-${o.id}`;
        const tracking =
          o.tracking_number || `GHN${String(o.id).padStart(6, "0")}`;

        return [
          `"${code}"`,
          `"${tracking}"`,
          `"${receiver.replace(/"/g, '""')}"`,
          `"${phone}"`,
          `"${o.contact_email || "N/A"}"`,
          `"${payable}"`,
          `"${o.status}"`,
          `"${o.saga_status || "NORMAL"}"`,
          `"${o.payment_method || "CARD"}"`,
          `"${o.coupon_code || "Không"}"`,
          `"${dayjs(o.created_at).format("DD/MM/YYYY HH:mm:ss")}"`,
        ];
      });

      const csvContent =
        "\uFEFF" +
        [headers.join(","), ...rows.map((r) => r.join(","))].join("\n");

      const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.setAttribute("href", url);
      link.setAttribute(
        "download",
        `Bao_Cao_Doanh_Thu_Nike_${range}_${dayjs().format("YYYYMMDD_HHmmss")}.csv`
      );
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);

      messageApi.success("Đã xuất báo cáo doanh thu ra file Excel / CSV");
    } catch (e) {
      console.error(e);
      messageApi.error("Không thể xuất file báo cáo vào lúc này");
    }
  };

  return (
    <>
      {contextHolder}
      <PageMeta
        title="Nike Operations Hub | Trung Tâm Phân Tích & Điều Hành"
        description="Trung tâm điều hành kinh doanh, đối soát doanh thu SQL thời gian thực và phân phối vận đơn Nike Store"
      />

      {/* NIKE OPERATIONS STUDIO HEADER */}
      <div className="mb-6 flex flex-col justify-between gap-4 rounded-2xl border border-[#E5E5E5] bg-white p-5 dark:border-neutral-800 dark:bg-[#0A0A0A] lg:flex-row lg:items-center sm:p-6">
        <div>
          <div className="flex items-center gap-2">
            <span className="inline-block size-2 rounded-full bg-[#128A09]" />
            <span className="font-mono text-[11px] font-bold uppercase tracking-[0.14em] text-[#707072]">
              Nike Commerce Operations • SQL Analytics Engine
            </span>
          </div>
          <h1 className="mt-1 text-2xl font-black uppercase tracking-tight text-[#111111] dark:text-white sm:text-3xl">
            Trung Tâm Điều Hành Kinh Doanh
          </h1>
          <p className="mt-1 text-xs text-[#707072]">
            Số liệu tổng hợp trực tiếp từ PostgreSQL (order_db) •{" "}
            {analytics?.generated_at
              ? `Đồng bộ lúc ${dayjs(analytics.generated_at).format("HH:mm:ss DD/MM/YYYY")}`
              : "Đang đồng bộ..."}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {/* Segmented Time-Range Pill */}
          <div className="inline-flex items-center rounded-full bg-[#F5F5F5] p-1 dark:bg-neutral-900">
            {RANGE_OPTIONS.map((opt) => {
              const active = range === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setRange(opt.value)}
                  className={`rounded-full px-3.5 py-1.5 text-xs font-bold transition-all ${
                    active
                      ? "bg-[#111111] text-white shadow-sm dark:bg-white dark:text-[#111111]"
                      : "text-[#707072] hover:text-[#111111] dark:hover:text-white"
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => fetchDashboardData(range, true)}
            disabled={loading}
            className="inline-flex h-9 items-center gap-1.5 rounded-full border border-[#E5E5E5] bg-white px-4 text-xs font-bold text-[#111111] transition-colors hover:border-[#111111] disabled:opacity-50 dark:border-neutral-700 dark:bg-neutral-900 dark:text-white"
          >
            <SyncOutlined spin={loading} />
            Làm mới
          </button>

          <button
            type="button"
            onClick={handleExportCSV}
            className="inline-flex h-9 items-center gap-1.5 rounded-full bg-[#111111] px-4 text-xs font-bold text-white transition-opacity hover:opacity-90 dark:bg-white dark:text-[#111111]"
          >
            <DownloadOutlined />
            Xuất CSV
          </button>
        </div>
      </div>

      {/* BENTO GRID DASHBOARD */}
      <div className="grid grid-cols-12 gap-4 md:gap-6">
        {/* ROW 1: 4 KPI CARDS + SQL TIME-SERIES COMBO CHART (7 COLS) & FULFILLMENT DONUT (5 COLS) */}
        <div className="col-span-12 space-y-6 xl:col-span-7">
          <EcommerceMetrics
            totalRevenue={kpis?.net_revenue_minor ?? 0}
            grossRevenue={kpis?.gross_revenue_minor ?? 0}
            aovMinor={kpis?.aov_minor ?? 0}
            totalOrders={kpis?.total_orders ?? 0}
            validOrders={kpis?.valid_orders ?? 0}
            totalCustomers={kpis?.total_customers ?? 0}
            fulfillmentRate={kpis?.fulfillment_rate ?? 0}
            deliveredCount={kpis?.delivered_orders ?? 0}
            inTransitCount={kpis?.in_transit_orders ?? 0}
            cancelledCount={kpis?.cancelled_orders ?? 0}
            revenueGrowthPct={kpis?.revenue_growth_pct ?? null}
            ordersGrowthPct={kpis?.orders_growth_pct ?? null}
            loyaltyPointsEarned={kpis?.loyalty_points_earned ?? 0}
            loading={loading}
          />

          <MonthlySalesChart
            timeSeries={analytics?.time_series || []}
            range={range}
            loading={loading}
          />
        </div>

        <div className="col-span-12 xl:col-span-5">
          <MonthlyTarget kpis={kpis} loading={loading} />
        </div>

        {/* ROW 2: REVENUE WATERFALL & PAYMENT CHANNEL SPLIT */}
        <div className="col-span-12">
          <StatisticsChart
            kpis={kpis}
            paymentSplit={analytics?.payment_method_split || []}
            loading={loading}
          />
        </div>

        {/* ROW 3: TOP 5 BEST-SELLING PRODUCTS (5 COLS) & RECENT ORDERS (7 COLS) */}
        <div className="col-span-12 xl:col-span-5">
          <DemographicCard
            topProducts={analytics?.top_products || []}
            loading={loading}
          />
        </div>

        <div className="col-span-12 xl:col-span-7">
          <RecentOrders />
        </div>
      </div>
    </>
  );
}
