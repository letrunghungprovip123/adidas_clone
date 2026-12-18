import Chart from "react-apexcharts";
import { ApexOptions } from "apexcharts";
import type { AnalyticsKpis } from "../../api/analyticsApi";

interface MonthlyTargetProps {
  kpis?: AnalyticsKpis | null;
  loading?: boolean;
}

export default function MonthlyTarget({ kpis, loading = false }: MonthlyTargetProps) {
  const delivered = Number(kpis?.delivered_orders || 0);
  const shipped = Number(kpis?.in_transit_orders || 0);
  const processing = Number(kpis?.processing_orders || 0);
  const cancelled = Number(kpis?.cancelled_orders || 0);
  const other =
    Number(kpis?.pending_payment_orders || 0) + Number(kpis?.expired_orders || 0);
  const total = Number(kpis?.total_orders || 0);

  const series = [delivered, shipped, processing, cancelled, other];

  const options: ApexOptions = {
    colors: ["#128A09", "#111111", "#FA5400", "#D43F21", "#A3A3A3"],
    labels: [
      "Đã giao thành công (DELIVERED)",
      "Đang vận chuyển (SHIPPED)",
      "Đã xác nhận / Đóng gói",
      "Đã hủy & Hoàn trả (CANCELLED)",
      "Chờ thanh toán / Hết hạn",
    ],
    chart: {
      fontFamily: "Outfit, sans-serif",
      type: "donut",
      height: 270,
    },
    plotOptions: {
      pie: {
        donut: {
          size: "70%",
          labels: {
            show: true,
            total: {
              show: true,
              label: "TỔNG ĐƠN",
              fontSize: "11px",
              fontWeight: 800,
              color: "#707072",
              formatter: () => `${total}`,
            },
            value: {
              fontSize: "26px",
              fontWeight: 900,
              color: "#111111",
            },
          },
        },
      },
    },
    dataLabels: {
      enabled: false,
    },
    legend: {
      position: "bottom",
      horizontalAlign: "center",
      fontSize: "11px",
      fontWeight: 600,
      fontFamily: "Outfit",
      markers: {
        size: 5,
      },
    },
    stroke: {
      width: 2,
      colors: ["#ffffff"],
    },
    tooltip: {
      y: {
        formatter: (val: number) =>
          `${val} đơn (${total > 0 ? Math.round((val / total) * 100) : 0}%)`,
      },
    },
  };

  const rows = [
    { label: "Đã giao hoàn tất", count: delivered, dot: "bg-[#128A09]" },
    { label: "Đang giao GHN", count: shipped, dot: "bg-[#111111] dark:bg-white" },
    { label: "Đang xử lý kho", count: processing, dot: "bg-[#FA5400]" },
    { label: "Đã hủy / Bồi hoàn", count: cancelled, dot: "bg-[#D43F21]" },
  ];

  return (
    <div className="flex h-full flex-col justify-between rounded-2xl border border-[#E5E5E5] bg-white p-5 dark:border-neutral-800 dark:bg-[#0A0A0A] sm:p-6">
      <div>
        <div className="flex items-center justify-between">
          <h3 className="text-base font-black uppercase tracking-tight text-[#111111] dark:text-white">
            Phễu Vận Hành Đơn Hàng
          </h3>
          <span className="rounded-full bg-[#111111] px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-white dark:bg-white dark:text-[#111111]">
            Fulfillment
          </span>
        </div>
        <p className="mt-0.5 text-xs text-[#707072]">
          Phân bổ trạng thái thực thi đơn hàng từ cơ sở dữ liệu
        </p>
      </div>

      <div className="my-auto py-2">
        {loading ? (
          <div className="flex h-48 items-center justify-center text-xs font-bold uppercase tracking-widest text-[#707072]">
            Đang tải phễu trạng thái...
          </div>
        ) : total === 0 ? (
          <div className="flex h-48 flex-col items-center justify-center text-center">
            <p className="text-sm font-bold text-[#111111] dark:text-white">
              Chưa phát sinh đơn hàng trong kỳ
            </p>
            <p className="mt-1 text-xs text-[#707072]">
              Hãy chọn khoảng thời gian rộng hơn để xem phân bổ
            </p>
          </div>
        ) : (
          <Chart options={options} series={series} type="donut" height={265} />
        )}
      </div>

      <div className="grid grid-cols-2 gap-2.5 border-t border-[#E5E5E5] pt-4 text-xs dark:border-neutral-800">
        {rows.map((item) => (
          <div
            key={item.label}
            className="flex items-center justify-between rounded-xl bg-[#F5F5F5]/70 px-3 py-2 dark:bg-neutral-900"
          >
            <span className="flex items-center gap-2 font-medium text-[#707072]">
              <span className={`size-2 rounded-full ${item.dot}`} />
              {item.label}
            </span>
            <span className="font-mono font-black tabular-nums text-[#111111] dark:text-white">
              {item.count}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
