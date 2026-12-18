import React, { useEffect, useState } from "react";
import { Link } from "react-router";
import {
  Table,
  Input,
  Drawer,
  Image,
  message,
  Popconfirm,
  Tooltip,
} from "antd";
import {
  ReloadOutlined,
  SearchOutlined,
  CheckCircleOutlined,
  CloseCircleOutlined,
  ThunderboltOutlined,
  EyeOutlined,
  InboxOutlined,
} from "@ant-design/icons";
import {
  ArrowPathRoundedSquareIcon,
  ClockIcon,
  TruckIcon,
  CheckBadgeIcon,
  BanknotesIcon,
  CreditCardIcon,
  SparklesIcon,
  CubeIcon,
} from "@heroicons/react/24/outline";
import dayjs from "dayjs";
import PageMeta from "../../components/common/PageMeta";
import {
  getAdminReturns,
  reviewAdminReturn,
  receiveAdminReturn,
  settleAdminReturn,
  type AdminReturnRecord,
  type AdminReturnListKpis,
} from "../../api/returnApi";

const REASON_LABELS: Record<string, string> = {
  SIZE_MISMATCH: "Không vừa kích cỡ (Size)",
  DEFECTIVE: "Lỗi sản xuất / Hư hỏng",
  WRONG_ITEM: "Giao sai mẫu / màu / size",
  CHANGED_MIND: "Đổi ý (Chưa qua sử dụng)",
  OTHER: "Lý do khác",
};

const REFUND_METHOD_META: Record<
  string,
  { label: string; badgeClass: string }
> = {
  STRIPE_REFUND: {
    label: "Stripe Card Refund",
    badgeClass: "bg-[#111111] text-white",
  },
  LOYALTY_CREDIT: {
    label: "Ví Điểm Nike Member",
    badgeClass: "bg-[#F5F5F5] text-[#111111] border border-[#111111]",
  },
  BANK_TRANSFER: {
    label: "Chuyển Khoản NH",
    badgeClass: "bg-[#F5F5F5] text-[#707072]",
  },
};

const STATUS_META: Record<
  string,
  { label: string; pillClass: string; dotClass: string }
> = {
  REQUESTED: {
    label: "Chờ kiểm duyệt",
    pillClass: "bg-[#FA5400]/10 text-[#FA5400]",
    dotClass: "bg-[#FA5400]",
  },
  APPROVED: {
    label: "Chờ nhận hàng hoàn",
    pillClass: "bg-blue-50 text-blue-700",
    dotClass: "bg-blue-600",
  },
  RECEIVED: {
    label: "Kho đã nhận — Chờ hoàn tiền",
    pillClass: "bg-purple-50 text-purple-700",
    dotClass: "bg-purple-600",
  },
  REFUNDED: {
    label: "Đã hoàn tất Saga",
    pillClass: "bg-[#128A09]/10 text-[#128A09]",
    dotClass: "bg-[#128A09]",
  },
  REJECTED: {
    label: "Đã từ chối",
    pillClass: "bg-[#D43F21]/10 text-[#D43F21]",
    dotClass: "bg-[#D43F21]",
  },
};

const ReturnPages: React.FC = () => {
  const [returnsList, setReturnsList] = useState<AdminReturnRecord[]>([]);
  const [kpis, setKpis] = useState<AdminReturnListKpis>({
    total_count: 0,
    requested_count: 0,
    approved_count: 0,
    received_count: 0,
    refunded_count: 0,
    rejected_count: 0,
    total_refunded_minor: 0,
  });
  const [loading, setLoading] = useState(false);
  const [actionLoading, setActionLoading] = useState(false);
  const [statusFilter, setStatusFilter] = useState<string>("ALL");
  const [searchText, setSearchText] = useState<string>("");
  const [selectedRma, setSelectedRma] = useState<AdminReturnRecord | null>(
    null
  );
  const [adminNote, setAdminNote] = useState<string>("");
  const [messageApi, contextHolder] = message.useMessage();

  const fetchReturns = async (
    status = statusFilter,
    q = searchText,
    notify = false
  ) => {
    try {
      setLoading(true);
      const res = await getAdminReturns({
        page: 1,
        limit: 50,
        status: status === "ALL" ? undefined : status,
        q: q.trim() || undefined,
      });
      const root = res.data || {};
      const list = Array.isArray(root.data)
        ? root.data
        : Array.isArray(root)
          ? root
          : [];
      setReturnsList(list);
      if (root.kpis) {
        setKpis(root.kpis as AdminReturnListKpis);
      } else if (root.data?.kpis) {
        setKpis(root.data.kpis as AdminReturnListKpis);
      }

      if (selectedRma) {
        const refreshed = list.find(
          (x: AdminReturnRecord) => x.id === selectedRma.id
        );
        if (refreshed) setSelectedRma(refreshed);
      }

      if (notify) {
        messageApi.success("Đã đồng bộ danh sách hồ sơ Đổi trả & Hoàn tiền (RMA)");
      }
    } catch {
      messageApi.error("Không thể tải danh sách hồ sơ đổi trả");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchReturns(statusFilter, searchText, false);
  }, [statusFilter]);

  const openDetailDrawer = (record: AdminReturnRecord) => {
    setSelectedRma(record);
    setAdminNote(record.admin_note || "");
  };

  const handleReview = async (action: "APPROVED" | "REJECTED") => {
    if (!selectedRma) return;
    if (action === "REJECTED" && adminNote.trim().length < 5) {
      messageApi.warning(
        "Vui lòng nhập lý do từ chối vào ô Ghi chú CSKH (tối thiểu 5 ký tự)"
      );
      return;
    }

    try {
      setActionLoading(true);
      const res = await reviewAdminReturn(selectedRma.id, {
        action,
        admin_note: adminNote.trim() || undefined,
      });
      const updated = res.data?.data || res.data;
      if (updated?.id) setSelectedRma(updated);
      messageApi.success(
        action === "APPROVED"
          ? `Đã duyệt hồ sơ ${selectedRma.rma_code} — Chờ khách gửi hàng về kho`
          : `Đã từ chối hồ sơ ${selectedRma.rma_code}`
      );
      await fetchReturns(statusFilter, searchText, false);
    } catch (err: any) {
      messageApi.error(
        err?.response?.data?.message ||
          err?.response?.data?.error?.message ||
          "Không thể cập nhật trạng thái duyệt hồ sơ"
      );
    } finally {
      setActionLoading(false);
    }
  };

  const handleReceive = async () => {
    if (!selectedRma) return;
    try {
      setActionLoading(true);
      const res = await receiveAdminReturn(selectedRma.id, {
        admin_note: adminNote.trim() || undefined,
      });
      const updated = res.data?.data || res.data;
      if (updated?.id) setSelectedRma(updated);
      messageApi.success(
        `Đã xác nhận kho nhận hàng hoàn cho hồ sơ ${selectedRma.rma_code}`
      );
      await fetchReturns(statusFilter, searchText, false);
    } catch (err: any) {
      messageApi.error(
        err?.response?.data?.message ||
          err?.response?.data?.error?.message ||
          "Không thể xác nhận nhận hàng hoàn"
      );
    } finally {
      setActionLoading(false);
    }
  };

  const handleSettleSaga = async () => {
    if (!selectedRma) return;
    try {
      setActionLoading(true);
      const res = await settleAdminReturn(selectedRma.id, {
        admin_note: adminNote.trim() || undefined,
      });
      const updated = res.data?.data || res.data;
      if (updated?.id) setSelectedRma(updated);
      messageApi.success(
        `Hoàn tất RMA Saga ${selectedRma.rma_code}: Đã hoàn tiền, cộng lại tồn kho & đối soát điểm thưởng`
      );
      await fetchReturns(statusFilter, searchText, false);
    } catch (err: any) {
      messageApi.error(
        err?.response?.data?.message ||
          err?.response?.data?.error?.message ||
          "Lỗi khi chạy RMA Settlement Saga — Các bước hoàn tất trước đó đã lưu checkpoint, có thể bấm thử lại"
      );
    } finally {
      setActionLoading(false);
    }
  };

  const columns = [
    {
      title: "MÃ HỒ SƠ RMA",
      key: "rma_code",
      width: 175,
      render: (_: unknown, record: AdminReturnRecord) => (
        <div>
          <span className="font-mono text-xs font-black text-[#111111] dark:text-white">
            {record.rma_code}
          </span>
          <div className="mt-0.5 font-mono text-[11px] text-[#707072]">
            {record.created_at
              ? dayjs(record.created_at).format("HH:mm DD/MM/YYYY")
              : "—"}
          </div>
        </div>
      ),
    },
    {
      title: "ĐƠN GỐC & KHÁCH HÀNG",
      key: "order",
      width: 230,
      render: (_: unknown, record: AdminReturnRecord) => {
        const isGuest =
          record.customer_id === null || record.customer_id === undefined;
        return (
          <div>
            <div className="flex flex-wrap items-center gap-1.5">
              <Link
                to={`/orders/${record.order_id}`}
                className="font-mono text-xs font-black text-[#111111] underline hover:opacity-80 dark:text-white"
              >
                #{record.order_id}
              </Link>
              <span
                className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-bold ${
                  isGuest
                    ? "bg-[#F5F5F5] text-[#707072] border border-[#E5E5E5]"
                    : "bg-[#111111] text-white"
                }`}
              >
                {isGuest ? "GUEST" : `MEMBER #${record.customer_id}`}
              </span>
            </div>
            <div className="mt-0.5 truncate text-xs font-bold text-[#111111] dark:text-white">
              {record.customer_name || record.contact_email}
            </div>
            <div className="truncate font-mono text-[11px] text-[#707072]">
              {record.contact_email}
            </div>
          </div>
        );
      },
    },
    {
      title: "LÝ DO & SẢN PHẨM",
      key: "reason",
      render: (_: unknown, record: AdminReturnRecord) => {
        const totalUnits = (record.items || []).reduce(
          (s, i) => s + Number(i.return_qty || 0),
          0
        );
        return (
          <div>
            <div className="text-xs font-extrabold text-[#111111] dark:text-white">
              {REASON_LABELS[record.reason_code] || record.reason_code}
            </div>
            <div className="mt-0.5 max-w-xs truncate text-[11px] text-[#707072]">
              {totalUnits} đôi • {record.reason_detail}
            </div>
          </div>
        );
      },
    },
    {
      title: "HOÀN TIỀN & PHƯƠNG THỨC",
      key: "refund",
      width: 205,
      render: (_: unknown, record: AdminReturnRecord) => {
        const m = REFUND_METHOD_META[record.refund_method] || {
          label: record.refund_method,
          badgeClass: "bg-[#F5F5F5] text-[#111111]",
        };
        return (
          <div>
            <div className="font-mono text-sm font-black tabular-nums text-[#111111] dark:text-white">
              {Number(record.refund_minor || 0).toLocaleString("vi-VN")} ₫
            </div>
            <span
              className={`mt-1 inline-block rounded-full px-2.5 py-0.5 text-[10px] font-bold ${m.badgeClass}`}
            >
              {m.label}
            </span>
          </div>
        );
      },
    },
    {
      title: "SAGA CHECKPOINTS",
      key: "checkpoints",
      width: 150,
      render: (_: unknown, record: AdminReturnRecord) => {
        const payDone = Boolean(record.payment_refund_id);
        const invDone = Boolean(record.inventory_restocked);
        const loyDone = Boolean(record.loyalty_reversed);
        return (
          <div className="flex items-center gap-1.5 font-mono text-[10px] font-bold">
            <Tooltip
              title={
                payDone
                  ? `1. Payment Refunded (${record.payment_refund_id})`
                  : "1. Chờ hoàn tiền thanh toán"
              }
            >
              <span
                className={`rounded-md px-1.5 py-0.5 ${
                  payDone
                    ? "bg-[#128A09]/15 text-[#128A09]"
                    : "bg-[#F5F5F5] text-[#707072]"
                }`}
              >
                PAY
              </span>
            </Tooltip>
            <Tooltip
              title={
                invDone
                  ? "2. Đã nhập lại tồn kho khả dụng"
                  : "2. Chờ cộng lại tồn kho"
              }
            >
              <span
                className={`rounded-md px-1.5 py-0.5 ${
                  invDone
                    ? "bg-[#128A09]/15 text-[#128A09]"
                    : "bg-[#F5F5F5] text-[#707072]"
                }`}
              >
                INV
              </span>
            </Tooltip>
            <Tooltip
              title={
                loyDone
                  ? "3. Đã đối soát sổ cái điểm Nike Member"
                  : "3. Chờ đối soát điểm Loyalty"
              }
            >
              <span
                className={`rounded-md px-1.5 py-0.5 ${
                  loyDone
                    ? "bg-[#128A09]/15 text-[#128A09]"
                    : "bg-[#F5F5F5] text-[#707072]"
                }`}
              >
                PTS
              </span>
            </Tooltip>
          </div>
        );
      },
    },
    {
      title: "TRẠNG THÁI",
      dataIndex: "status",
      key: "status",
      width: 190,
      render: (status: string) => {
        const meta = STATUS_META[status] || {
          label: status,
          pillClass: "bg-[#F5F5F5] text-[#111111]",
          dotClass: "bg-[#707072]",
        };
        return (
          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold ${meta.pillClass}`}
          >
            <span className={`size-1.5 rounded-full ${meta.dotClass}`} />
            {meta.label}
          </span>
        );
      },
    },
    {
      title: "THAO TÁC",
      key: "action",
      width: 135,
      align: "right" as const,
      render: (_: unknown, record: AdminReturnRecord) => (
        <button
          type="button"
          onClick={() => openDetailDrawer(record)}
          className="inline-flex h-8 items-center gap-1.5 rounded-full bg-[#111111] px-3.5 text-xs font-bold text-white transition-opacity hover:opacity-90 dark:bg-white dark:text-[#111111]"
        >
          <EyeOutlined />
          Xử lý
        </button>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      {contextHolder}
      <PageMeta
        title="Quản Trị Đổi Trả & Hoàn Tiền (RMA Saga) | Nike Operations"
        description="Trung tâm xử lý đổi trả hàng hóa sau giao và điều phối Saga hoàn tiền 4 Microservices"
      />

      {/* NIKE STUDIO HEADER */}
      <div className="flex flex-col justify-between gap-4 rounded-2xl border border-[#E5E5E5] bg-white p-5 dark:border-neutral-800 dark:bg-[#0A0A0A] sm:flex-row sm:items-center sm:p-6">
        <div>
          <div className="flex items-center gap-2">
            <span className="inline-block size-2 rounded-full bg-[#111111] dark:bg-white" />
            <span className="font-mono text-[11px] font-bold uppercase tracking-[0.14em] text-[#707072]">
              Nike Reverse Logistics • 4-Service Distributed RMA Saga
            </span>
          </div>
          <h1 className="mt-1 text-2xl font-black uppercase tracking-tight text-[#111111] dark:text-white">
            Đổi Trả &amp; Hoàn Tiền Sau Giao (RMA)
          </h1>
          <p className="mt-0.5 text-xs text-[#707072]">
            Kiểm định hàng hoàn, giải ngân tự động qua Stripe / Ví điểm Nike Member và nhập lại tồn kho
          </p>
        </div>

        <button
          type="button"
          onClick={() => fetchReturns(statusFilter, searchText, true)}
          className="inline-flex h-10 items-center gap-1.5 rounded-full border border-[#E5E5E5] bg-white px-4 text-xs font-bold text-[#111111] transition-colors hover:border-[#111111] dark:border-neutral-700 dark:bg-neutral-900 dark:text-white"
        >
          <ReloadOutlined spin={loading} />
          Đồng bộ hồ sơ
        </button>
      </div>

      {/* 4 KPI SUMMARY CARDS */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div
          onClick={() => setStatusFilter("REQUESTED")}
          className="cursor-pointer rounded-2xl border border-[#E5E5E5] bg-white p-4 transition-colors hover:border-[#111111] dark:border-neutral-800 dark:bg-[#0A0A0A]"
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-[0.12em] text-[#707072]">
              1. Chờ Kiểm Duyệt
            </span>
            <ClockIcon className="size-5 text-[#FA5400]" />
          </div>
          <div className="mt-2 font-mono text-2xl font-black tabular-nums text-[#111111] dark:text-white">
            {kpis.requested_count} hồ sơ
          </div>
          <div className="mt-1 text-[11px] text-[#707072]">
            Yêu cầu mới khách vừa gửi
          </div>
        </div>

        <div
          onClick={() => setStatusFilter("APPROVED")}
          className="cursor-pointer rounded-2xl border border-[#E5E5E5] bg-white p-4 transition-colors hover:border-[#111111] dark:border-neutral-800 dark:bg-[#0A0A0A]"
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-[0.12em] text-[#707072]">
              2. Chờ Hàng Về Kho
            </span>
            <TruckIcon className="size-5 text-blue-600" />
          </div>
          <div className="mt-2 font-mono text-2xl font-black tabular-nums text-[#111111] dark:text-white">
            {kpis.approved_count} kiện hàng
          </div>
          <div className="mt-1 text-[11px] text-[#707072]">
            Đã duyệt — chờ kho tiếp nhận
          </div>
        </div>

        <div
          onClick={() => setStatusFilter("RECEIVED")}
          className="cursor-pointer rounded-2xl border border-[#E5E5E5] bg-white p-4 transition-colors hover:border-[#111111] dark:border-neutral-800 dark:bg-[#0A0A0A]"
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-[0.12em] text-[#707072]">
              3. Sẵn Sàng Chạy Saga
            </span>
            <ArrowPathRoundedSquareIcon className="size-5 text-purple-600" />
          </div>
          <div className="mt-2 font-mono text-2xl font-black tabular-nums text-[#111111] dark:text-white">
            {kpis.received_count} hồ sơ
          </div>
          <div className="mt-1 text-[11px] text-[#707072]">
            Kho đã nhận hàng — chờ giải ngân
          </div>
        </div>

        <div
          onClick={() => setStatusFilter("REFUNDED")}
          className="cursor-pointer rounded-2xl border border-[#111111] bg-[#111111] p-4 text-white dark:border-white dark:bg-white dark:text-[#111111]"
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-[0.12em] text-neutral-300 dark:text-neutral-600">
              4. Đã Hoàn Tiền ({kpis.refunded_count} đơn)
            </span>
            <CheckBadgeIcon className="size-5 text-[#128A09]" />
          </div>
          <div className="mt-2 font-mono text-2xl font-black tabular-nums">
            {Number(kpis.total_refunded_minor || 0).toLocaleString("vi-VN")} ₫
          </div>
          <div className="mt-1 text-[11px] text-neutral-300 dark:text-neutral-600">
            Tổng ngân sách đã bồi hoàn
          </div>
        </div>
      </div>

      {/* FILTER BAR & TABLE */}
      <div className="rounded-2xl border border-[#E5E5E5] bg-white p-5 dark:border-neutral-800 dark:bg-[#0A0A0A] sm:p-6">
        <div className="mb-5 flex flex-col justify-between gap-3 lg:flex-row lg:items-center">
          <div className="flex flex-wrap items-center gap-1 rounded-full bg-[#F5F5F5] p-1 dark:bg-neutral-900">
            {[
              { key: "ALL", label: `Tất cả (${kpis.total_count})` },
              { key: "REQUESTED", label: `Chờ duyệt (${kpis.requested_count})` },
              { key: "APPROVED", label: `Chờ nhận hàng (${kpis.approved_count})` },
              { key: "RECEIVED", label: `Chờ hoàn tiền (${kpis.received_count})` },
              { key: "REFUNDED", label: `Đã hoàn tất (${kpis.refunded_count})` },
              { key: "REJECTED", label: `Từ chối (${kpis.rejected_count})` },
            ].map((tab) => {
              const active = statusFilter === tab.key;
              return (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setStatusFilter(tab.key)}
                  className={`rounded-full px-3.5 py-1.5 text-xs font-bold transition-all ${
                    active
                      ? "bg-[#111111] text-white dark:bg-white dark:text-[#111111]"
                      : "text-[#707072] hover:text-[#111111] dark:hover:text-white"
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          <Input
            prefix={<SearchOutlined className="text-[#707072]" />}
            placeholder="Tìm theo mã RMA, mã đơn #1024, email..."
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
            onPressEnter={() => fetchReturns(statusFilter, searchText, false)}
            allowClear
            className="max-w-xs rounded-full"
          />
        </div>

        <Table
          rowKey="id"
          columns={columns}
          dataSource={returnsList}
          loading={loading}
          pagination={{
            pageSize: 10,
            showTotal: (total) => `Tổng ${total} hồ sơ RMA`,
          }}
        />
      </div>

      {/* RMA INSPECTION & 4-SERVICE DISTRIBUTED SAGA EXECUTION DRAWER */}
      <Drawer
        open={Boolean(selectedRma)}
        onClose={() => setSelectedRma(null)}
        width={620}
        destroyOnClose
        title={
          selectedRma && (
            <div className="flex items-center justify-between pr-2">
              <div>
                <div className="font-mono text-[10px] font-bold uppercase tracking-[0.16em] text-[#707072]">
                  RMA DOSSIER • ORDER #{selectedRma.order_id}
                </div>
                <div className="text-base font-black uppercase tracking-tight text-[#111111]">
                  {selectedRma.rma_code} — Kiểm Định &amp; Điều Phối Saga
                </div>
              </div>
              <span
                className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold ${
                  STATUS_META[selectedRma.status]?.pillClass || ""
                }`}
              >
                {STATUS_META[selectedRma.status]?.label || selectedRma.status}
              </span>
            </div>
          )
        }
      >
        {selectedRma && (
          <div className="space-y-6">
            {/* 1. CUSTOMER & REASON SUMMARY */}
            <div className="rounded-2xl border border-[#E5E5E5] bg-[#FAFAFA] p-4 space-y-3">
              <div className="flex items-center justify-between border-b border-[#E5E5E5] pb-2.5">
                <div>
                  <div className="text-xs font-extrabold text-[#111111]">
                    Khách hàng:{" "}
                    {selectedRma.customer_name ||
                      `Customer #${selectedRma.customer_id}`}
                  </div>
                  <div className="font-mono text-[11px] text-[#707072]">
                    {selectedRma.contact_email}{" "}
                    {selectedRma.customer_phone
                      ? `• ${selectedRma.customer_phone}`
                      : ""}
                  </div>
                </div>
                <Link
                  to={`/orders/${selectedRma.order_id}`}
                  className="rounded-full border border-[#111111] px-3 py-1 font-mono text-xs font-bold text-[#111111] hover:bg-[#111111] hover:text-white"
                >
                  Xem đơn gốc #{selectedRma.order_id}
                </Link>
              </div>

              <div>
                <div className="text-[11px] font-bold uppercase tracking-wider text-[#707072]">
                  Lý do đổi trả: {REASON_LABELS[selectedRma.reason_code]}
                </div>
                <p className="mt-1 rounded-xl border border-[#E5E5E5] bg-white p-3 text-xs text-[#111111]">
                  {selectedRma.reason_detail}
                </p>
              </div>

              {selectedRma.evidence_urls &&
                selectedRma.evidence_urls.length > 0 && (
                  <div>
                    <div className="mb-1.5 text-[11px] font-bold uppercase tracking-wider text-[#707072]">
                      Hình ảnh minh chứng khách gửi (
                      {selectedRma.evidence_urls.length})
                    </div>
                    <Image.PreviewGroup>
                      <div className="flex flex-wrap gap-2">
                        {selectedRma.evidence_urls.map((url, idx) => (
                          <Image
                            key={`${url}-${idx}`}
                            src={url}
                            width={72}
                            height={72}
                            className="rounded-xl border border-[#E5E5E5] object-cover"
                          />
                        ))}
                      </div>
                    </Image.PreviewGroup>
                  </div>
                )}
            </div>

            {/* 2. RETURNED SKUS & PRO-RATA FINANCIAL BREAKDOWN */}
            <div className="rounded-2xl border border-[#E5E5E5] bg-white p-4 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-black uppercase tracking-wider text-[#111111]">
                  Danh sách sản phẩm hoàn trả ({selectedRma.items?.length || 0}{" "}
                  dòng)
                </span>
                <span className="rounded-full bg-[#F5F5F5] px-2.5 py-0.5 font-mono text-[10px] font-bold text-[#111111]">
                  Tỷ lệ hoàn: {Math.round(Number(selectedRma.return_ratio || 1) * 100)}%
                </span>
              </div>

              <div className="divide-y divide-[#E5E5E5]">
                {(selectedRma.items || []).map((it) => (
                  <div
                    key={it.id}
                    className="flex items-center justify-between py-2.5 text-xs"
                  >
                    <div>
                      <div className="font-extrabold text-[#111111]">
                        {it.product_name}
                      </div>
                      <div className="mt-0.5 font-mono text-[11px] text-[#707072]">
                        SKU: {it.sku}{" "}
                        {it.size ? `• Size: ${it.size}` : ""}{" "}
                        {it.color ? `• Màu: ${it.color}` : ""}
                      </div>
                    </div>
                    <div className="text-right font-mono tabular-nums">
                      <div className="font-black text-[#111111]">
                        SL trả: {it.return_qty} / {it.ordered_qty}
                      </div>
                      <div className="text-[11px] text-[#707072]">
                        {Number(it.line_refund_minor || 0).toLocaleString(
                          "vi-VN"
                        )}{" "}
                        ₫
                      </div>
                    </div>
                  </div>
                ))}
              </div>

              <div className="rounded-xl bg-[#111111] p-4 text-white space-y-2">
                <div className="flex items-center justify-between text-xs text-neutral-300">
                  <span>Phương thức giải ngân</span>
                  <span className="font-mono font-bold text-white">
                    {REFUND_METHOD_META[selectedRma.refund_method]?.label ||
                      selectedRma.refund_method}
                  </span>
                </div>
                <div className="flex items-center justify-between border-t border-white/15 pt-2">
                  <span className="text-xs font-bold uppercase tracking-wider">
                    Tổng Tiền Hoàn Thực Tế (Pro-Rata)
                  </span>
                  <span className="font-mono text-xl font-black tabular-nums">
                    {Number(selectedRma.refund_minor || 0).toLocaleString(
                      "vi-VN"
                    )}{" "}
                    ₫
                  </span>
                </div>

                {selectedRma.refund_method === "BANK_TRANSFER" &&
                  selectedRma.bank_info && (
                    <div className="mt-2 rounded-lg bg-white/10 p-2.5 font-mono text-xs">
                      <div>
                        Ngân hàng:{" "}
                        <strong>{selectedRma.bank_info.bank_name}</strong>
                      </div>
                      <div>
                        Số TK:{" "}
                        <strong>{selectedRma.bank_info.account_number}</strong>
                      </div>
                      <div>
                        Chủ TK:{" "}
                        <strong>{selectedRma.bank_info.account_holder}</strong>
                      </div>
                    </div>
                  )}
              </div>
            </div>

            {/* 3. DISTRIBUTED RMA SAGA CHECKPOINTS (3 MICROSERVICES) */}
            <div className="rounded-2xl border border-[#E5E5E5] bg-white p-4 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-black uppercase tracking-wider text-[#111111]">
                  Tiến Trình 4-Service Distributed RMA Saga
                </span>
                <span className="font-mono text-[10px] font-bold text-[#707072]">
                  Step-wise Idempotent Checkpoints
                </span>
              </div>

              <div className="space-y-2">
                {/* Checkpoint 1: Payment */}
                <div
                  className={`flex items-center justify-between rounded-xl border p-3 ${
                    selectedRma.payment_refund_id
                      ? "border-[#128A09]/40 bg-[#128A09]/5"
                      : "border-[#E5E5E5] bg-[#FAFAFA]"
                  }`}
                >
                  <div className="flex items-center gap-2.5">
                    {selectedRma.refund_method === "STRIPE_REFUND" ? (
                      <CreditCardIcon className="size-5 text-[#111111]" />
                    ) : (
                      <BanknotesIcon className="size-5 text-[#111111]" />
                    )}
                    <div>
                      <div className="text-xs font-extrabold text-[#111111]">
                        Bước 1: Giải Ngân Hoàn Tiền (payment-service)
                      </div>
                      <div className="font-mono text-[11px] text-[#707072]">
                        {selectedRma.payment_refund_id
                          ? `Mã giao dịch: ${selectedRma.payment_refund_id}`
                          : "Chờ kích hoạt lệnh hoàn tiền"}
                      </div>
                    </div>
                  </div>
                  <span
                    className={`rounded-full px-2.5 py-0.5 font-mono text-[10px] font-bold ${
                      selectedRma.payment_refund_id
                        ? "bg-[#128A09] text-white"
                        : "bg-[#E5E5E5] text-[#707072]"
                    }`}
                  >
                    {selectedRma.payment_refund_id ? "DONE" : "PENDING"}
                  </span>
                </div>

                {/* Checkpoint 2: Inventory */}
                <div
                  className={`flex items-center justify-between rounded-xl border p-3 ${
                    selectedRma.inventory_restocked
                      ? "border-[#128A09]/40 bg-[#128A09]/5"
                      : "border-[#E5E5E5] bg-[#FAFAFA]"
                  }`}
                >
                  <div className="flex items-center gap-2.5">
                    <CubeIcon className="size-5 text-[#111111]" />
                    <div>
                      <div className="text-xs font-extrabold text-[#111111]">
                        Bước 2: Nhập Lại Tồn Kho (inventory-service)
                      </div>
                      <div className="font-mono text-[11px] text-[#707072]">
                        {selectedRma.inventory_restocked
                          ? "Đã cộng lại tồn kho on_hand & đồng bộ Catalog / Elasticsearch"
                          : "Chờ cộng lại số lượng các biến thể hoàn trả"}
                      </div>
                    </div>
                  </div>
                  <span
                    className={`rounded-full px-2.5 py-0.5 font-mono text-[10px] font-bold ${
                      selectedRma.inventory_restocked
                        ? "bg-[#128A09] text-white"
                        : "bg-[#E5E5E5] text-[#707072]"
                    }`}
                  >
                    {selectedRma.inventory_restocked ? "DONE" : "PENDING"}
                  </span>
                </div>

                {/* Checkpoint 3: Loyalty */}
                <div
                  className={`flex items-center justify-between rounded-xl border p-3 ${
                    selectedRma.loyalty_reversed
                      ? "border-[#128A09]/40 bg-[#128A09]/5"
                      : "border-[#E5E5E5] bg-[#FAFAFA]"
                  }`}
                >
                  <div className="flex items-center gap-2.5">
                    <SparklesIcon className="size-5 text-[#111111]" />
                    <div>
                      <div className="text-xs font-extrabold text-[#111111]">
                        Bước 3: Đối Soát Điểm Nike Member (customer-service)
                      </div>
                      <div className="font-mono text-[11px] text-[#707072]">
                        {selectedRma.customer_id === null ||
                        selectedRma.customer_id === undefined ? (
                          "Đơn khách vãng lai (Guest) — Không phát sinh điểm thưởng (Auto-Passed)"
                        ) : (
                          <>
                            Thu hồi: -{selectedRma.loyalty_points_clawed_back}{" "}
                            pts • Hoàn tiêu: +
                            {selectedRma.loyalty_points_refunded} pts
                            {selectedRma.loyalty_credit_points_granted > 0
                              ? ` • Quy đổi COD: +${selectedRma.loyalty_credit_points_granted} pts`
                              : ""}
                          </>
                        )}
                      </div>
                    </div>
                  </div>
                  <span
                    className={`rounded-full px-2.5 py-0.5 font-mono text-[10px] font-bold ${
                      selectedRma.loyalty_reversed
                        ? "bg-[#128A09] text-white"
                        : "bg-[#E5E5E5] text-[#707072]"
                    }`}
                  >
                    {selectedRma.loyalty_reversed ? "DONE" : "PENDING"}
                  </span>
                </div>
              </div>
            </div>

            {/* 4. ADMIN NOTE & WORKFLOW ACTION BUTTONS */}
            <div className="rounded-2xl border border-[#E5E5E5] bg-[#F5F5F5]/70 p-4 space-y-3">
              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-[#707072]">
                  Ghi chú phản hồi CSKH / Kho (Gửi qua Email cho khách)
                </label>
                <Input.TextArea
                  rows={2}
                  value={adminNote}
                  onChange={(e) => setAdminNote(e.target.value)}
                  disabled={
                    selectedRma.status === "REFUNDED" ||
                    selectedRma.status === "REJECTED"
                  }
                  placeholder="Nhập hướng dẫn gửi hàng hoàn hoặc lý do từ chối..."
                  className="mt-1.5"
                />
              </div>

              {selectedRma.status === "REQUESTED" && (
                <div className="grid grid-cols-2 gap-3 pt-1">
                  <button
                    type="button"
                    disabled={actionLoading}
                    onClick={() => handleReview("APPROVED")}
                    className="flex h-10 items-center justify-center gap-1.5 rounded-full bg-[#111111] text-xs font-bold text-white hover:opacity-90 disabled:opacity-50"
                  >
                    <CheckCircleOutlined />
                    Duyệt Yêu Cầu Đổi Trả
                  </button>

                  <button
                    type="button"
                    disabled={actionLoading}
                    onClick={() => handleReview("REJECTED")}
                    className="flex h-10 items-center justify-center gap-1.5 rounded-full border border-[#D43F21] bg-white text-xs font-bold text-[#D43F21] hover:bg-[#D43F21] hover:text-white disabled:opacity-50"
                  >
                    <CloseCircleOutlined />
                    Từ Chối Hồ Sơ
                  </button>
                </div>
              )}

              {selectedRma.status === "APPROVED" && (
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3 pt-1">
                  <button
                    type="button"
                    disabled={actionLoading}
                    onClick={handleReceive}
                    className="sm:col-span-2 flex h-10 items-center justify-center gap-1.5 rounded-full bg-[#111111] text-xs font-bold text-white hover:opacity-90 disabled:opacity-50"
                  >
                    <InboxOutlined />
                    Xác Nhận Kho Đã Nhận Hàng Hoàn
                  </button>

                  <button
                    type="button"
                    disabled={actionLoading}
                    onClick={() => handleReview("REJECTED")}
                    className="flex h-10 items-center justify-center gap-1.5 rounded-full border border-[#D43F21] bg-white text-xs font-bold text-[#D43F21] hover:bg-[#D43F21] hover:text-white disabled:opacity-50"
                  >
                    <CloseCircleOutlined />
                    Hủy / Từ Chối
                  </button>
                </div>
              )}

              {selectedRma.status === "RECEIVED" && (
                <Popconfirm
                  title="Kích hoạt 4-Service RMA Settlement Saga?"
                  description={`Hệ thống sẽ hoàn ${Number(
                    selectedRma.refund_minor || 0
                  ).toLocaleString(
                    "vi-VN"
                  )}₫, cộng lại tồn kho cho ${
                    selectedRma.items?.length || 0
                  } dòng SKU và đối soát điểm Nike Member.`}
                  okText="Chạy Saga Ngay"
                  cancelText="Hủy"
                  onConfirm={handleSettleSaga}
                >
                  <button
                    type="button"
                    disabled={actionLoading}
                    className="flex h-11 w-full items-center justify-center gap-2 rounded-full bg-[#111111] text-xs font-black uppercase tracking-wider text-white hover:opacity-90 disabled:opacity-50"
                  >
                    <ThunderboltOutlined />
                    {actionLoading
                      ? "Đang thực thi Distributed RMA Saga..."
                      : "Chốt Hoàn Tiền & Nhập Kho (Kích Hoạt RMA Saga)"}
                  </button>
                </Popconfirm>
              )}

              {selectedRma.status === "REFUNDED" && (
                <div className="flex items-center justify-between rounded-xl bg-[#128A09]/10 px-4 py-3 text-xs font-bold text-[#128A09]">
                  <span>
                    Đã hoàn tất toàn bộ 3 bước Saga lúc{" "}
                    {selectedRma.refunded_at
                      ? dayjs(selectedRma.refunded_at).format(
                          "HH:mm:ss DD/MM/YYYY"
                        )
                      : ""}
                  </span>
                  <span className="font-mono">
                    Ref: {selectedRma.payment_refund_id}
                  </span>
                </div>
              )}
            </div>
          </div>
        )}
      </Drawer>
    </div>
  );
};

export default ReturnPages;
