import { useMemo } from "react";
import Chart from "react-apexcharts";
import { ApexOptions } from "apexcharts";
import type { AnalyticsRange, AnalyticsTimeSeriesPoint } from "../../api/analyticsApi";

interface MonthlySalesChartProps {
  timeSeries?: AnalyticsTimeSeriesPoint[];
  range?: AnalyticsRange;
  loading?: boolean;
}

const RANGE_LABELS: Record<AnalyticsRange, string> = {
  "7d": "7 Ngày Gần Nhất (Theo Ngày)",
  "30d": "30 Ngày Gần Nhất (Theo Ngày)",
  "90d": "90 Ngày Gần Nhất (Theo Tuần)",
  all: "Toàn Thời Gian (6 Tháng Gần Nhất)",
};

export default function MonthlySalesChart({
  timeSeries = [],
  range = "30d",
  loading = false,
}: MonthlySalesChartProps) {
  const { categories, revenueData, orderCountData, totalPeriodRevenue, totalPeriodOrders } =
    useMemo(() => {
      if (!timeSeries || timeSeries.length === 0) {
        return {
          categories: ["01", "02", "03", "04", "05", "06"],
          revenueData: [0, 0, 0, 0, 0, 0],
          orderCountData: [0, 0, 0, 0, 0, 0],
          totalPeriodRevenue: 0,
          totalPeriodOrders: 0,
        };
      }

      const cats = timeSeries.map((pt) => pt.label);
      const revs = timeSeries.map((pt) => Math.round(Number(pt.net_revenue_minor || 0) / 1000));
      const counts = timeSeries.map((pt) => Number(pt.orders_count || 0));
      const sumRev = timeSeries.reduce((acc, pt) => acc + Number(pt.net_revenue_minor || 0), 0);
      const sumOrd = timeSeries.reduce((acc, pt) => acc + Number(pt.orders_count || 0), 0);

      return {
        categories: cats,
        revenueData: revs,
        orderCountData: counts,
        totalPeriodRevenue: sumRev,
        totalPeriodOrders: sumOrd,
      };
    }, [timeSeries]);

  const options: ApexOptions = {
    colors: ["#111111", "#A3A3A3"],
    chart: {
      fontFamily: "Outfit, sans-serif",
      type: "line",
      height: 270,
      toolbar: {
        show: false,
      },
      zoom: {
        enabled: false,
      },
    },
    dataLabels: {
      enabled: false,
    },
    stroke: {
      curve: "smooth",
      width: [3, 0],
    },
    plotOptions: {
      bar: {
        columnWidth: range === "30d" ? "48%" : "36%",
        borderRadius: 4,
      },
    },
    fill: {
      type: ["gradient", "solid"],
      gradient: {
        shadeIntensity: 1,
        opacityFrom: 0.2,
        opacityTo: 0.02,
        stops: [0, 95, 100],
      },
    },
    xaxis: {
      categories,
      axisBorder: {
        show: false,
      },
      axisTicks: {
        show: false,
      },
      labels: {
        rotate: -35,
        hideOverlappingLabels: true,
        style: {
          fontSize: "11px",
          fontWeight: 600,
          colors: "#707072",
        },
      },
    },
    yaxis: [
      {
        title: {
          text: "Doanh thu thuần (nghìn ₫)",
          style: {
            fontSize: "11px",
            fontWeight: 700,
            color: "#111111",
          },
        },
        labels: {
          formatter: (val: number) => `${Math.round(val).toLocaleString("vi-VN")}k`,
          style: {
            colors: "#707072",
            fontSize: "11px",
          },
        },
      },
      {
        opposite: true,
        title: {
          text: "Lượng đơn hàng",
          style: {
            fontSize: "11px",
            fontWeight: 700,
            color: "#707072",
          },
        },
        labels: {
          formatter: (val: number) => `${Math.round(val)} đơn`,
          style: {
            colors: "#707072",
            fontSize: "11px",
          },
        },
      },
    ],
    legend: {
      show: true,
      position: "top",
      horizontalAlign: "right",
      fontFamily: "Outfit",
      fontSize: "12px",
      fontWeight: 700,
    },
    grid: {
      borderColor: "#F5F5F5",
      strokeDashArray: 3,
      yaxis: {
        lines: {
          show: true,
        },
      },
    },
    tooltip: {
      shared: true,
      intersect: false,
      y: [
        {
          formatter: (val: number) => `${(val * 1000).toLocaleString("vi-VN")} ₫`,
        },
        {
          formatter: (val: number) => `${val} đơn hàng`,
        },
      ],
    },
  };

  const series = [
    {
      name: "Doanh thu thuần (k ₫)",
      type: "area",
      data: revenueData,
    },
    {
      name: "Tổng lượng đơn",
      type: "column",
      data: orderCountData,
    },
  ];

  return (
    <div className="rounded-2xl border border-[#E5E5E5] bg-white p-5 dark:border-neutral-800 dark:bg-[#0A0A0A] sm:p-6">
      <div className="mb-3 flex flex-col justify-between gap-2 sm:flex-row sm:items-center">
        <div>
          <div className="flex items-center gap-2">
            <h3 className="text-base font-black uppercase tracking-tight text-[#111111] dark:text-white">
              Biểu Đồ Chuỗi Thời Gian Doanh Thu &amp; Lượng Đơn
            </h3>
            <span className="rounded-full bg-[#F5F5F5] px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[#111111] dark:bg-neutral-800 dark:text-neutral-200">
              PostgreSQL Time-Series
            </span>
          </div>
          <p className="mt-0.5 text-xs text-[#707072]">
            {RANGE_LABELS[range]} • Tổng kỳ:{" "}
            <strong className="font-mono font-bold tabular-nums text-[#111111] dark:text-white">
              {totalPeriodRevenue.toLocaleString("vi-VN")} ₫
            </strong>{" "}
            ({totalPeriodOrders} đơn)
          </p>
        </div>
      </div>

      <div className="max-w-full overflow-x-auto">
        <div className="min-w-[540px] xl:min-w-full">
          {loading ? (
            <div className="flex h-[270px] items-center justify-center text-xs font-bold uppercase tracking-widest text-[#707072]">
              Đang tổng hợp chuỗi thời gian SQL...
            </div>
          ) : (
            <Chart options={options} series={series} type="line" height={270} />
          )}
        </div>
      </div>
    </div>
  );
}
