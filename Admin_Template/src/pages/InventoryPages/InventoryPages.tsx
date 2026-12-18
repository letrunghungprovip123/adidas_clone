import React, { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  Table,
  Input,
  Select,
  Modal,
  InputNumber,
  message,
  Tag,
  Tooltip,
} from "antd";
import {
  ReloadOutlined,
  SearchOutlined,
  PlusOutlined,
  CheckCircleOutlined,
  ExclamationCircleOutlined,
  ClockCircleOutlined,
  RollbackOutlined,
  TagOutlined,
} from "@ant-design/icons";
import dayjs from "dayjs";
import PageMeta from "../../components/common/PageMeta";
import {
  getInventoryOverview,
  getInventoryBatches,
  getInventoryAging,
  createInboundBatch,
  qcInspectBatch,
  rmaResolveBatch,
  type InventoryOverviewItem,
  type InventoryOverviewKpis,
  type InventoryBatchRecord,
  type InventoryBatchSummary,
} from "../../api/inventoryApi";

type ActiveTab = "OVERVIEW" | "INBOUND_QC" | "RMA" | "AGING";

const QC_STATUS_META: Record<string, { label: string; color: string }> = {
  PENDING_QC: { label: "Chờ kiểm định", color: "orange" },
  AVAILABLE: { label: "Đang mở bán", color: "green" },
  CLEARANCE: { label: "Hàng xả giá rẻ", color: "gold" },
  DAMAGED: { label: "Hàng lỗi / Hỏng", color: "red" },
  DEPLETED: { label: "Đã bán hết lô", color: "default" },
};

const ORIGIN_META: Record<string, { label: string; color: string }> = {
  INITIAL_SEED: { label: "Tồn ban đầu", color: "default" },
  INBOUND: { label: "Lô nhập mới", color: "blue" },
  RMA_RETURN: { label: "Hàng hoàn RMA", color: "purple" },
  MANUAL_ADJUST: { label: "Điều chỉnh tay", color: "cyan" },
};

function unwrap<T>(res: any): T {
  return (res?.data?.data ?? res?.data ?? {}) as T;
}

const InventoryPages: React.FC = () => {
  const [activeTab, setActiveTab] = useState<ActiveTab>("OVERVIEW");
  const [messageApi, contextHolder] = message.useMessage();

  // --- Tab 1: Overview state ---
  const [overviewItems, setOverviewItems] = useState<InventoryOverviewItem[]>([]);
  const [overviewTotal, setOverviewTotal] = useState(0);
  const [overviewPage, setOverviewPage] = useState(1);
  const [overviewKpis, setOverviewKpis] = useState<InventoryOverviewKpis>({
    total_variants: 0,
    total_on_hand: 0,
    total_available: 0,
    total_reserved: 0,
    total_pending_qc: 0,
    total_rma_quarantine: 0,
    total_clearance: 0,
    total_damaged: 0,
    out_of_stock_variants: 0,
    low_stock_variants: 0,
    pending_qc_batches: 0,
    pending_rma_batches: 0,
  });
  const [facets, setFacets] = useState<{
    sizes: string[];
    colors: string[];
    categories: string[];
  }>({ sizes: [], colors: [], categories: [] });
  const [overviewSearch, setOverviewSearch] = useState("");
  const [sizeFilter, setSizeFilter] = useState("ALL");
  const [colorFilter, setColorFilter] = useState("ALL");
  const [categoryFilter, setCategoryFilter] = useState("ALL");
  const [stockFilter, setStockFilter] = useState("ALL");
  const [loadingOverview, setLoadingOverview] = useState(false);

  // Full variant list for Inbound dropdown
  const [allVariants, setAllVariants] = useState<InventoryOverviewItem[]>([]);

  // --- Tab 2: Inbound & QC state ---
  const [inboundBatches, setInboundBatches] = useState<InventoryBatchRecord[]>([]);
  const [inboundStatusFilter, setInboundStatusFilter] = useState("PENDING_QC");
  const [inboundSearch, setInboundSearch] = useState("");
  const [loadingInbound, setLoadingInbound] = useState(false);

  // --- Tab 3: RMA Quarantine state ---
  const [rmaBatches, setRmaBatches] = useState<InventoryBatchRecord[]>([]);
  const [rmaStatusFilter, setRmaStatusFilter] = useState("PENDING_QC");
  const [rmaSearch, setRmaSearch] = useState("");
  const [loadingRma, setLoadingRma] = useState(false);

  // --- Tab 4: Aging Stock state ---
  const [agingBatches, setAgingBatches] = useState<InventoryBatchRecord[]>([]);
  const [agingBucket, setAgingBucket] = useState("ALL");
  const [agingSearch, setAgingSearch] = useState("");
  const [loadingAging, setLoadingAging] = useState(false);
  const [batchSummary, setBatchSummary] = useState<InventoryBatchSummary>({
    pending_inbound_batches: 0,
    pending_inbound_qty: 0,
    pending_rma_batches: 0,
    pending_rma_qty: 0,
    aging_0_30_qty: 0,
    aging_31_60_qty: 0,
    aging_61_90_qty: 0,
    aging_over_90_qty: 0,
    aging_over_30_batches: 0,
  });

  // --- Modals ---
  const [inboundModalOpen, setInboundModalOpen] = useState(false);
  const [inboundVariantId, setInboundVariantId] = useState<number | undefined>();
  const [inboundQty, setInboundQty] = useState<number>(10);
  const [inboundLotCode, setInboundLotCode] = useState("");
  const [inboundSourceRef, setInboundSourceRef] = useState("");
  const [inboundNote, setInboundNote] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const [qcModalBatch, setQcModalBatch] = useState<InventoryBatchRecord | null>(null);
  const [qcPassQty, setQcPassQty] = useState<number>(0);
  const [qcFailQty, setQcFailQty] = useState<number>(0);
  const [qcNote, setQcNote] = useState("");

  const [rmaModalBatch, setRmaModalBatch] = useState<InventoryBatchRecord | null>(null);
  const [rmaDisposition, setRmaDisposition] = useState<
    "RESTOCK_NEW" | "CLEARANCE" | "DAMAGED"
  >("RESTOCK_NEW");
  const [rmaNote, setRmaNote] = useState("");

  const fetchOverview = async (page = overviewPage) => {
    try {
      setLoadingOverview(true);
      const res = await getInventoryOverview({
        q: overviewSearch.trim() || undefined,
        size: sizeFilter !== "ALL" ? sizeFilter : undefined,
        color: colorFilter !== "ALL" ? colorFilter : undefined,
        category: categoryFilter !== "ALL" ? categoryFilter : undefined,
        filter: stockFilter,
        page,
        limit: 25,
      });
      const data = unwrap<any>(res);
      setOverviewItems(data.items || []);
      setOverviewTotal(Number(data.total || 0));
      if (data.kpis) setOverviewKpis(data.kpis);
      if (data.facets) setFacets(data.facets);
    } catch {
      messageApi.error("Không thể tải dữ liệu tổng quan tồn kho");
    } finally {
      setLoadingOverview(false);
    }
  };

  const fetchAllVariantsForSelect = async () => {
    try {
      const res = await getInventoryOverview({ page: 1, limit: 500 });
      const data = unwrap<any>(res);
      setAllVariants(data.items || []);
    } catch {
      // silent
    }
  };

  const fetchInboundBatches = async () => {
    try {
      setLoadingInbound(true);
      const res = await getInventoryBatches({
        origin_type: "INBOUND",
        qc_status: inboundStatusFilter === "ALL" ? undefined : inboundStatusFilter,
        q: inboundSearch.trim() || undefined,
      });
      const data = unwrap<any>(res);
      setInboundBatches(data.items || []);
      if (data.summary) setBatchSummary(data.summary);
    } catch {
      messageApi.error("Không thể tải danh sách lô nhập kho");
    } finally {
      setLoadingInbound(false);
    }
  };

  const fetchRmaBatches = async () => {
    try {
      setLoadingRma(true);
      const res = await getInventoryBatches({
        origin_type: "RMA_RETURN",
        qc_status: rmaStatusFilter === "ALL" ? undefined : rmaStatusFilter,
        q: rmaSearch.trim() || undefined,
      });
      const data = unwrap<any>(res);
      setRmaBatches(data.items || []);
      if (data.summary) setBatchSummary(data.summary);
    } catch {
      messageApi.error("Không thể tải danh sách hàng hoàn RMA");
    } finally {
      setLoadingRma(false);
    }
  };

  const fetchAging = async () => {
    try {
      setLoadingAging(true);
      const res = await getInventoryAging({
        bucket: agingBucket,
        q: agingSearch.trim() || undefined,
      });
      const data = unwrap<any>(res);
      setAgingBatches(data.items || []);
      if (data.summary) setBatchSummary(data.summary);
    } catch {
      messageApi.error("Không thể tải báo cáo tuổi tồn kho");
    } finally {
      setLoadingAging(false);
    }
  };

  const refreshAll = async () => {
    await Promise.all([
      fetchOverview(overviewPage),
      fetchInboundBatches(),
      fetchRmaBatches(),
      fetchAging(),
    ]);
  };

  useEffect(() => {
    fetchAllVariantsForSelect();
    fetchInboundBatches();
    fetchRmaBatches();
    fetchAging();
  }, []);

  useEffect(() => {
    fetchOverview(overviewPage);
  }, [overviewPage, sizeFilter, colorFilter, categoryFilter, stockFilter]);

  useEffect(() => {
    fetchInboundBatches();
  }, [inboundStatusFilter]);

  useEffect(() => {
    fetchRmaBatches();
  }, [rmaStatusFilter]);

  useEffect(() => {
    fetchAging();
  }, [agingBucket]);

  const openInboundModal = (presetVariantId?: number) => {
    setInboundVariantId(presetVariantId);
    setInboundQty(10);
    setInboundLotCode("");
    setInboundSourceRef("");
    setInboundNote("");
    setInboundModalOpen(true);
  };

  const handleCreateInbound = async () => {
    if (!inboundVariantId) {
      messageApi.warning("Vui lòng chọn sản phẩm / size / màu cần nhập lô");
      return;
    }
    if (!inboundQty || inboundQty <= 0) {
      messageApi.warning("Số lượng nhập phải lớn hơn 0");
      return;
    }
    try {
      setSubmitting(true);
      const res = await createInboundBatch({
        variant_id: inboundVariantId,
        quantity: inboundQty,
        lot_code: inboundLotCode.trim() || undefined,
        source_ref: inboundSourceRef.trim() || undefined,
        note: inboundNote.trim() || undefined,
      });
      const created = unwrap<any>(res);
      messageApi.success(
        `Đã nhập lô ${created?.batch?.lot_code || ""} (+${inboundQty} đôi) vào khu Chờ kiểm định QC (chưa mở bán)`
      );
      setInboundModalOpen(false);
      await refreshAll();
    } catch (err: any) {
      messageApi.error(
        err?.response?.data?.detail ||
          err?.response?.data?.message ||
          "Không thể tạo phiếu nhập lô"
      );
    } finally {
      setSubmitting(false);
    }
  };

  const openQcModal = (batch: InventoryBatchRecord) => {
    setQcModalBatch(batch);
    setQcPassQty(batch.remaining_qty);
    setQcFailQty(0);
    setQcNote("");
  };

  const handleQcSubmit = async () => {
    if (!qcModalBatch) return;
    if (qcPassQty + qcFailQty !== qcModalBatch.remaining_qty) {
      messageApi.warning(
        `Tổng số Đạt (${qcPassQty}) + Lỗi (${qcFailQty}) phải đúng bằng số lượng lô (${qcModalBatch.remaining_qty})`
      );
      return;
    }
    try {
      setSubmitting(true);
      await qcInspectBatch(qcModalBatch.id, {
        pass_qty: qcPassQty,
        fail_qty: qcFailQty,
        qc_note: qcNote.trim() || undefined,
      });
      messageApi.success(
        `Đã hoàn tất kiểm định lô ${qcModalBatch.lot_code}: +${qcPassQty} đôi lên kệ bán${qcFailQty > 0 ? `, ${qcFailQty} đôi chuyển hàng lỗi` : ""}`
      );
      setQcModalBatch(null);
      await refreshAll();
    } catch (err: any) {
      messageApi.error(
        err?.response?.data?.detail ||
          err?.response?.data?.message ||
          "Không thể duyệt kiểm định lô hàng"
      );
    } finally {
      setSubmitting(false);
    }
  };

  const openRmaModal = (
    batch: InventoryBatchRecord,
    preset: "RESTOCK_NEW" | "CLEARANCE" | "DAMAGED" = "RESTOCK_NEW"
  ) => {
    setRmaModalBatch(batch);
    setRmaDisposition(preset);
    setRmaNote("");
  };

  const handleRmaResolve = async () => {
    if (!rmaModalBatch) return;
    try {
      setSubmitting(true);
      await rmaResolveBatch(rmaModalBatch.id, {
        disposition: rmaDisposition,
        qc_note: rmaNote.trim() || undefined,
      });
      const label =
        rmaDisposition === "RESTOCK_NEW"
          ? "Nhập lại kệ bán mới"
          : rmaDisposition === "CLEARANCE"
            ? "Chuyển sang hàng xả giá rẻ"
            : "Ghi nhận hàng hỏng / không bán";
      messageApi.success(`Đã xử lý lô hoàn ${rmaModalBatch.lot_code}: ${label}`);
      setRmaModalBatch(null);
      await refreshAll();
    } catch (err: any) {
      messageApi.error(
        err?.response?.data?.detail ||
          err?.response?.data?.message ||
          "Không thể xử lý lô hàng hoàn"
      );
    } finally {
      setSubmitting(false);
    }
  };

  const variantSelectOptions = useMemo(
    () =>
      allVariants.map((v) => ({
        value: v.variant_id,
        label: `${v.product_name} — Màu: ${v.color} · Size: ${v.size} (${v.sku || "#" + v.variant_id}) [Bán được: ${v.available_qty}]`,
      })),
    [allVariants]
  );

  // --- Columns ---
  const overviewColumns = [
    {
      title: "Sản phẩm & Biến thể",
      key: "product",
      render: (_: any, r: InventoryOverviewItem) => (
        <div className="flex items-center gap-3">
          {r.image_url ? (
            <img
              src={r.image_url}
              alt={r.product_name}
              className="w-11 h-11 rounded-lg object-cover border border-gray-200 bg-gray-50 shrink-0"
            />
          ) : (
            <div className="w-11 h-11 rounded-lg bg-gray-100 border border-gray-200 shrink-0" />
          )}
          <div className="min-w-0">
            <div className="font-semibold text-gray-900 truncate max-w-[260px]">
              {r.product_id ? (
                <Link to={`/products/${r.product_id}`} className="hover:underline">
                  {r.product_name}
                </Link>
              ) : (
                r.product_name
              )}
            </div>
            <div className="text-xs text-gray-500 flex flex-wrap gap-1.5 mt-0.5">
              <span className="font-mono text-[11px] bg-gray-100 px-1.5 py-0.5 rounded">
                {r.sku || `V-${r.variant_id}`}
              </span>
              <span>Màu: <b>{r.color}</b></span>
              <span>· Size: <b>{r.size}</b></span>
            </div>
          </div>
        </div>
      ),
    },
    {
      title: "Bán được",
      dataIndex: "available_qty",
      key: "available_qty",
      align: "center" as const,
      render: (qty: number) => (
        <span
          className={`inline-flex items-center justify-center min-w-[42px] px-2.5 py-1 rounded-full text-xs font-bold ${
            qty <= 0
              ? "bg-red-100 text-red-700"
              : qty <= 5
                ? "bg-amber-100 text-amber-800"
                : "bg-emerald-100 text-emerald-800"
          }`}
        >
          {qty}
        </span>
      ),
    },
    {
      title: "Đang giữ đơn",
      dataIndex: "reserved_qty",
      key: "reserved_qty",
      align: "center" as const,
      render: (qty: number) => (
        <span className="text-xs font-medium text-gray-600">{qty}</span>
      ),
    },
    {
      title: "Chờ kiểm định (QC)",
      dataIndex: "pending_qc_qty",
      key: "pending_qc_qty",
      align: "center" as const,
      render: (qty: number) =>
        qty > 0 ? (
          <Tag color="orange" className="font-semibold m-0">
            +{qty} chờ QC
          </Tag>
        ) : (
          <span className="text-xs text-gray-300">0</span>
        ),
    },
    {
      title: "Hàng hoàn (RMA)",
      dataIndex: "rma_quarantine_qty",
      key: "rma_quarantine_qty",
      align: "center" as const,
      render: (qty: number) =>
        qty > 0 ? (
          <Tag color="purple" className="font-semibold m-0">
            {qty} chờ duyệt
          </Tag>
        ) : (
          <span className="text-xs text-gray-300">0</span>
        ),
    },
    {
      title: "Xả kho / Lỗi",
      key: "other",
      align: "center" as const,
      render: (_: any, r: InventoryOverviewItem) => (
        <div className="text-xs text-gray-500">
          {r.clearance_qty > 0 && (
            <Tag color="gold" className="m-0 mr-1">
              Xả: {r.clearance_qty}
            </Tag>
          )}
          {r.damaged_qty > 0 && (
            <Tag color="red" className="m-0">
              Lỗi: {r.damaged_qty}
            </Tag>
          )}
          {r.clearance_qty === 0 && r.damaged_qty === 0 && (
            <span className="text-gray-300">—</span>
          )}
        </div>
      ),
    },
    {
      title: "Tồn lâu nhất",
      dataIndex: "max_aging_days",
      key: "max_aging_days",
      align: "center" as const,
      render: (days: number, r: InventoryOverviewItem) =>
        r.available_qty <= 0 ? (
          <span className="text-xs text-gray-300">—</span>
        ) : (
          <Tag
            color={days > 90 ? "red" : days > 60 ? "volcano" : days > 30 ? "orange" : "default"}
            className="m-0 font-semibold"
          >
            {days} ngày
          </Tag>
        ),
    },
    {
      title: "Thao tác",
      key: "action",
      align: "right" as const,
      render: (_: any, r: InventoryOverviewItem) => (
        <button
          onClick={() => openInboundModal(r.variant_id)}
          className="px-3 py-1.5 rounded-lg bg-[#111111] hover:bg-black/80 text-white text-xs font-semibold transition cursor-pointer"
        >
          + Nhập lô
        </button>
      ),
    },
  ];

  const inboundColumns = [
    {
      title: "Mã lô & Thời gian nhập",
      key: "lot",
      render: (_: any, b: InventoryBatchRecord) => (
        <div>
          <div className="font-mono font-bold text-xs text-gray-900">{b.lot_code}</div>
          <div className="text-[11px] text-gray-500 mt-0.5">
            {dayjs(b.received_at).format("DD/MM/YYYY HH:mm")}
            {b.source_ref ? ` · Phiếu: ${b.source_ref}` : ""}
          </div>
        </div>
      ),
    },
    {
      title: "Sản phẩm / Màu / Size",
      key: "product",
      render: (_: any, b: InventoryBatchRecord) => (
        <div>
          <div className="font-semibold text-sm text-gray-900">{b.product_name}</div>
          <div className="text-xs text-gray-500">
            Màu: <b>{b.color}</b> · Size: <b>{b.size}</b> · {b.sku}
          </div>
          {b.note && <div className="text-[11px] text-gray-400 mt-0.5">{b.note}</div>}
        </div>
      ),
    },
    {
      title: "Số lượng",
      key: "qty",
      align: "center" as const,
      render: (_: any, b: InventoryBatchRecord) => (
        <div className="text-xs">
          <span className="font-bold text-sm text-gray-900">{b.remaining_qty}</span>
          <span className="text-gray-400"> / {b.initial_qty}</span>
        </div>
      ),
    },
    {
      title: "Trạng thái QC",
      dataIndex: "qc_status",
      key: "qc_status",
      align: "center" as const,
      render: (st: string, b: InventoryBatchRecord) => {
        const meta = QC_STATUS_META[st] || { label: st, color: "default" };
        return (
          <div>
            <Tag color={meta.color} className="font-semibold m-0">
              {meta.label}
            </Tag>
            {b.qc_note && (
              <div className="text-[11px] text-gray-500 mt-1 max-w-[180px] truncate">
                {b.qc_note}
              </div>
            )}
          </div>
        );
      },
    },
    {
      title: "Kiểm định cuối ngày",
      key: "action",
      align: "right" as const,
      render: (_: any, b: InventoryBatchRecord) =>
        b.qc_status === "PENDING_QC" ? (
          <button
            onClick={() => openQcModal(b)}
            className="px-3 py-1.5 rounded-lg bg-orange-600 hover:bg-orange-700 text-white text-xs font-semibold transition cursor-pointer"
          >
            Kiểm định QC
          </button>
        ) : (
          <span className="text-xs text-gray-400">
            {b.qc_at ? dayjs(b.qc_at).format("DD/MM HH:mm") : "Đã xử lý"}
          </span>
        ),
    },
  ];

  const rmaColumns = [
    {
      title: "Mã hoàn trả (RMA)",
      key: "rma",
      render: (_: any, b: InventoryBatchRecord) => (
        <div>
          <div className="font-mono font-bold text-xs text-purple-700">
            {b.source_ref || b.lot_code}
          </div>
          <div className="text-[11px] text-gray-500 mt-0.5">
            Về kho: {dayjs(b.received_at).format("DD/MM/YYYY HH:mm")}
          </div>
        </div>
      ),
    },
    {
      title: "Sản phẩm & Lý do hoàn",
      key: "product",
      render: (_: any, b: InventoryBatchRecord) => (
        <div>
          <div className="font-semibold text-sm text-gray-900">{b.product_name}</div>
          <div className="text-xs text-gray-500">
            Màu: <b>{b.color}</b> · Size: <b>{b.size}</b> · SL hoàn: <b>{b.initial_qty}</b>
          </div>
          {b.note && (
            <div className="text-xs text-purple-700 bg-purple-50 px-2 py-0.5 rounded inline-block mt-1">
              {b.note}
            </div>
          )}
        </div>
      ),
    },
    {
      title: "Trạng thái xử lý",
      dataIndex: "qc_status",
      key: "qc_status",
      align: "center" as const,
      render: (st: string, b: InventoryBatchRecord) => {
        const meta = QC_STATUS_META[st] || { label: st, color: "default" };
        return (
          <div>
            <Tag color={meta.color} className="font-semibold m-0">
              {st === "PENDING_QC" ? "Đang cách ly chờ kiểm tra" : meta.label}
            </Tag>
            {b.qc_note && (
              <div className="text-[11px] text-gray-500 mt-1">{b.qc_note}</div>
            )}
          </div>
        );
      },
    },
    {
      title: "Quyết định của Kho",
      key: "action",
      align: "right" as const,
      render: (_: any, b: InventoryBatchRecord) =>
        b.qc_status === "PENDING_QC" ? (
          <div className="flex justify-end gap-1.5 flex-wrap">
            <button
              onClick={() => openRmaModal(b, "RESTOCK_NEW")}
              className="px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer"
            >
              Nhập bán mới
            </button>
            <button
              onClick={() => openRmaModal(b, "CLEARANCE")}
              className="px-2.5 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-600 text-white text-xs font-semibold cursor-pointer"
            >
              Xả giá rẻ
            </button>
            <button
              onClick={() => openRmaModal(b, "DAMAGED")}
              className="px-2.5 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-semibold cursor-pointer"
            >
              Báo hỏng
            </button>
          </div>
        ) : (
          <span className="text-xs text-gray-400">
            {b.qc_at ? dayjs(b.qc_at).format("DD/MM HH:mm") : "Đã xử lý"}
          </span>
        ),
    },
  ];

  const agingColumns = [
    {
      title: "Lô hàng & Nguồn gốc",
      key: "lot",
      render: (_: any, b: InventoryBatchRecord) => {
        const orig = ORIGIN_META[b.origin_type] || { label: b.origin_type, color: "default" };
        return (
          <div>
            <div className="font-mono font-bold text-xs text-gray-900">{b.lot_code}</div>
            <div className="flex items-center gap-1.5 mt-1">
              <Tag color={orig.color} className="m-0 text-[11px]">
                {orig.label}
              </Tag>
              <span className="text-[11px] text-gray-500">
                Nhập: {dayjs(b.received_at).format("DD/MM/YYYY")}
              </span>
            </div>
          </div>
        );
      },
    },
    {
      title: "Sản phẩm / Màu / Size",
      key: "product",
      render: (_: any, b: InventoryBatchRecord) => (
        <div className="flex items-center gap-2.5">
          {b.image_url && (
            <img
              src={b.image_url}
              alt={b.product_name}
              className="w-10 h-10 rounded-lg object-cover border border-gray-200 shrink-0"
            />
          )}
          <div>
            <div className="font-semibold text-sm text-gray-900">{b.product_name}</div>
            <div className="text-xs text-gray-500">
              Màu: <b>{b.color}</b> · Size: <b>{b.size}</b>
            </div>
          </div>
        </div>
      ),
    },
    {
      title: "Tồn còn của lô",
      dataIndex: "remaining_qty",
      key: "remaining_qty",
      align: "center" as const,
      render: (qty: number, b: InventoryBatchRecord) => (
        <span className="font-bold text-sm text-gray-900">
          {qty} <span className="text-xs font-normal text-gray-400">/ {b.initial_qty}</span>
        </span>
      ),
    },
    {
      title: "Tuổi tồn kho",
      dataIndex: "aging_days",
      key: "aging_days",
      align: "center" as const,
      render: (days: number) => (
        <Tag
          color={days > 90 ? "red" : days > 60 ? "volcano" : days > 30 ? "orange" : "green"}
          className="font-bold m-0"
        >
          {days} ngày
        </Tag>
      ),
    },
    {
      title: "Lần bán gần nhất",
      dataIndex: "last_sold_at",
      key: "last_sold_at",
      align: "center" as const,
      render: (dt: string | null) =>
        dt ? (
          <span className="text-xs text-gray-600">{dayjs(dt).format("DD/MM/YYYY")}</span>
        ) : (
          <Tag color="default" className="m-0 text-[11px]">
            Chưa có đơn gần đây
          </Tag>
        ),
    },
    {
      title: "Xả kho / Giảm giá",
      key: "action",
      align: "right" as const,
      render: (_: any, b: InventoryBatchRecord) => (
        <div className="flex justify-end gap-1.5">
          <Tooltip title="Tạo mã giảm giá / Voucher xả lô hàng này">
            <Link
              to="/discount"
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#111111] hover:bg-black/80 text-white text-xs font-semibold"
            >
              <TagOutlined /> Tạo Voucher
            </Link>
          </Tooltip>
          {b.product_id && (
            <Tooltip title="Mở sản phẩm để giảm giá bán trực tiếp">
              <Link
                to={`/products/${b.product_id}`}
                className="inline-flex items-center px-2.5 py-1.5 rounded-lg border border-gray-300 hover:bg-gray-50 text-gray-800 text-xs font-semibold"
              >
                Giảm giá SP
              </Link>
            </Tooltip>
          )}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      {contextHolder}
      <PageMeta
        title="Quản Lý Kho (WMS) | Nike Operations"
        description="Quản lý tồn kho theo biến thể, kiểm định lô nhập cuối ngày, cách ly hàng hoàn RMA và xử lý hàng tồn lâu ngày"
      />

      {/* HEADER */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-black tracking-tight text-gray-900">
            Quản Lý Kho & Kiểm Định Lô Hàng
          </h1>
          <p className="text-sm text-gray-500 mt-0.5">
            Theo dõi tồn kho từng size/màu, tách lô nhập chờ QC cuối ngày, cách ly hàng hoàn RMA và xả hàng tồn lâu.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={refreshAll}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-gray-200 bg-white hover:bg-gray-50 text-sm font-semibold text-gray-700 cursor-pointer"
          >
            <ReloadOutlined /> Làm mới
          </button>
          <button
            onClick={() => openInboundModal()}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#111111] hover:bg-black/85 text-white text-sm font-semibold cursor-pointer"
          >
            <PlusOutlined /> Nhập lô hàng mới
          </button>
        </div>
      </div>

      {/* KPI STRIP */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <div className="bg-white rounded-2xl border border-gray-200 p-4">
          <div className="text-xs font-semibold text-gray-500 uppercase">Tồn bán được</div>
          <div className="text-2xl font-black text-gray-900 mt-1">
            {overviewKpis.total_available.toLocaleString("vi-VN")}
          </div>
          <div className="text-xs text-gray-500 mt-1">
            Trên {overviewKpis.total_variants} biến thể · Giữ đơn: {overviewKpis.total_reserved}
          </div>
        </div>
        <div
          onClick={() => setActiveTab("INBOUND_QC")}
          className="bg-white rounded-2xl border border-orange-200 p-4 cursor-pointer hover:shadow-sm transition"
        >
          <div className="text-xs font-semibold text-orange-600 uppercase flex items-center gap-1">
            <ExclamationCircleOutlined /> Chờ kiểm định QC
          </div>
          <div className="text-2xl font-black text-orange-600 mt-1">
            {overviewKpis.total_pending_qc.toLocaleString("vi-VN")}
          </div>
          <div className="text-xs text-gray-500 mt-1">
            {overviewKpis.pending_qc_batches} lô mới nhập chưa mở bán
          </div>
        </div>
        <div
          onClick={() => setActiveTab("RMA")}
          className="bg-white rounded-2xl border border-purple-200 p-4 cursor-pointer hover:shadow-sm transition"
        >
          <div className="text-xs font-semibold text-purple-600 uppercase flex items-center gap-1">
            <RollbackOutlined /> Hàng hoàn RMA
          </div>
          <div className="text-2xl font-black text-purple-700 mt-1">
            {overviewKpis.total_rma_quarantine.toLocaleString("vi-VN")}
          </div>
          <div className="text-xs text-gray-500 mt-1">
            {overviewKpis.pending_rma_batches} lô đang cách ly chờ duyệt
          </div>
        </div>
        <div
          onClick={() => {
            setActiveTab("OVERVIEW");
            setStockFilter("LOW_STOCK");
          }}
          className="bg-white rounded-2xl border border-red-200 p-4 cursor-pointer hover:shadow-sm transition"
        >
          <div className="text-xs font-semibold text-red-600 uppercase">Hết / Sắp hết hàng</div>
          <div className="text-2xl font-black text-red-600 mt-1">
            {overviewKpis.out_of_stock_variants} / {overviewKpis.low_stock_variants}
          </div>
          <div className="text-xs text-gray-500 mt-1">
            Biến thể bằng 0 / còn ≤ 5 đôi
          </div>
        </div>
        <div
          onClick={() => setActiveTab("AGING")}
          className="bg-white rounded-2xl border border-amber-200 p-4 cursor-pointer hover:shadow-sm transition"
        >
          <div className="text-xs font-semibold text-amber-700 uppercase flex items-center gap-1">
            <ClockCircleOutlined /> Tồn lâu &gt; 30 ngày
          </div>
          <div className="text-2xl font-black text-amber-700 mt-1">
            {(
              batchSummary.aging_31_60_qty +
              batchSummary.aging_61_90_qty +
              batchSummary.aging_over_90_qty
            ).toLocaleString("vi-VN")}
          </div>
          <div className="text-xs text-gray-500 mt-1">
            {batchSummary.aging_over_30_batches} lô cần xem xét xả kho
          </div>
        </div>
      </div>

      {/* 4 TABS */}
      <div className="bg-white rounded-2xl border border-gray-200 overflow-hidden">
        <div className="flex flex-wrap border-b border-gray-200 bg-gray-50/70 px-3 pt-2 gap-1">
          {[
            { id: "OVERVIEW" as ActiveTab, label: "1. Tồn kho theo Biến thể", badge: 0 },
            {
              id: "INBOUND_QC" as ActiveTab,
              label: "2. Nhập lô & Kiểm định cuối ngày (QC)",
              badge: overviewKpis.pending_qc_batches,
            },
            {
              id: "RMA" as ActiveTab,
              label: "3. Hàng hoàn trả (RMA)",
              badge: overviewKpis.pending_rma_batches,
            },
            {
              id: "AGING" as ActiveTab,
              label: "4. Hàng tồn lâu & Xả kho",
              badge: batchSummary.aging_over_30_batches,
            },
          ].map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={`px-4 py-2.5 text-xs md:text-sm font-bold rounded-t-xl transition flex items-center gap-2 cursor-pointer ${
                  active
                    ? "bg-white text-gray-900 border border-b-0 border-gray-200 -mb-px"
                    : "text-gray-500 hover:text-gray-900"
                }`}
              >
                <span>{tab.label}</span>
                {tab.badge > 0 && (
                  <span className="px-1.5 py-0.5 text-[11px] font-bold rounded-full bg-red-600 text-white leading-none">
                    {tab.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        <div className="p-5">
          {/* TAB 1: OVERVIEW */}
          {activeTab === "OVERVIEW" && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center gap-2.5">
                <Input
                  placeholder="Tìm tên sản phẩm, SKU, màu, size..."
                  prefix={<SearchOutlined className="text-gray-400" />}
                  value={overviewSearch}
                  onChange={(e) => setOverviewSearch(e.target.value)}
                  onPressEnter={() => {
                    setOverviewPage(1);
                    fetchOverview(1);
                  }}
                  className="max-w-[280px]"
                  allowClear
                />
                <Select
                  value={categoryFilter}
                  onChange={(v) => {
                    setCategoryFilter(v);
                    setOverviewPage(1);
                  }}
                  className="w-[160px]"
                  options={[
                    { value: "ALL", label: "Tất cả danh mục" },
                    ...facets.categories.map((c) => ({ value: c, label: c })),
                  ]}
                />
                <Select
                  value={sizeFilter}
                  onChange={(v) => {
                    setSizeFilter(v);
                    setOverviewPage(1);
                  }}
                  className="w-[125px]"
                  options={[
                    { value: "ALL", label: "Mọi Size" },
                    ...facets.sizes.map((s) => ({ value: s, label: `Size ${s}` })),
                  ]}
                />
                <Select
                  value={colorFilter}
                  onChange={(v) => {
                    setColorFilter(v);
                    setOverviewPage(1);
                  }}
                  className="w-[140px]"
                  options={[
                    { value: "ALL", label: "Mọi Màu" },
                    ...facets.colors.map((c) => ({ value: c, label: c })),
                  ]}
                />
                <button
                  onClick={() => {
                    setOverviewPage(1);
                    fetchOverview(1);
                  }}
                  className="px-3.5 py-1.5 rounded-lg bg-gray-900 text-white text-xs font-semibold cursor-pointer"
                >
                  Tìm kiếm
                </button>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {[
                  { key: "ALL", label: "Tất cả" },
                  { key: "LOW_STOCK", label: "Sắp hết (≤ 5)" },
                  { key: "OUT_OF_STOCK", label: "Hết hàng (0)" },
                  { key: "PENDING_QC", label: "Có hàng chờ QC" },
                  { key: "HAS_RMA", label: "Có hàng hoàn RMA" },
                  { key: "AGING_30", label: "Tồn lâu > 30 ngày" },
                ].map((pill) => (
                  <button
                    key={pill.key}
                    onClick={() => {
                      setStockFilter(pill.key);
                      setOverviewPage(1);
                    }}
                    className={`px-3 py-1 rounded-full text-xs font-semibold transition cursor-pointer ${
                      stockFilter === pill.key
                        ? "bg-[#111111] text-white"
                        : "bg-gray-100 text-gray-600 hover:bg-gray-200"
                    }`}
                  >
                    {pill.label}
                  </button>
                ))}
              </div>

              <Table
                rowKey="variant_id"
                loading={loadingOverview}
                columns={overviewColumns}
                dataSource={overviewItems}
                pagination={{
                  current: overviewPage,
                  pageSize: 25,
                  total: overviewTotal,
                  onChange: (p) => setOverviewPage(p),
                  showTotal: (t) => `Tổng ${t} biến thể`,
                }}
                scroll={{ x: 860 }}
              />
            </div>
          )}

          {/* TAB 2: INBOUND & QC */}
          {activeTab === "INBOUND_QC" && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2.5">
                <div className="flex flex-wrap items-center gap-2">
                  {[
                    { key: "PENDING_QC", label: "Đang chờ kiểm định QC" },
                    { key: "AVAILABLE", label: "Đã duyệt lên kệ bán" },
                    { key: "DAMAGED", label: "Không đạt QC (Lỗi)" },
                    { key: "ALL", label: "Tất cả lô nhập" },
                  ].map((f) => (
                    <button
                      key={f.key}
                      onClick={() => setInboundStatusFilter(f.key)}
                      className={`px-3 py-1.5 rounded-full text-xs font-semibold cursor-pointer ${
                        inboundStatusFilter === f.key
                          ? "bg-orange-600 text-white"
                          : "bg-gray-100 text-gray-600 hover:bg-gray-200"
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
                <Input
                  placeholder="Tìm mã lô, sản phẩm, SKU..."
                  prefix={<SearchOutlined className="text-gray-400" />}
                  value={inboundSearch}
                  onChange={(e) => setInboundSearch(e.target.value)}
                  onPressEnter={fetchInboundBatches}
                  className="max-w-[260px]"
                  allowClear
                />
              </div>

              <div className="rounded-xl bg-orange-50 border border-orange-200 px-4 py-2.5 text-xs text-orange-900">
                <b>Quy trình chuẩn:</b> Hàng mới nhập sẽ nằm tách biệt ở trạng thái <b>Chờ kiểm định (QC)</b> và <b>chưa mở bán trên website</b>. Cuối ngày thủ kho kiểm tra từng lô → bấm <b>Kiểm định QC</b> để đưa hàng đạt lên kệ bán, tách riêng hàng lỗi.
              </div>

              <Table
                rowKey="id"
                loading={loadingInbound}
                columns={inboundColumns}
                dataSource={inboundBatches}
                pagination={{ pageSize: 15 }}
                scroll={{ x: 760 }}
              />
            </div>
          )}

          {/* TAB 3: RMA QUARANTINE */}
          {activeTab === "RMA" && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2.5">
                <div className="flex flex-wrap items-center gap-2">
                  {[
                    { key: "PENDING_QC", label: "Đang cách ly chờ kiểm tra" },
                    { key: "AVAILABLE", label: "Đã nhập lại bán mới" },
                    { key: "CLEARANCE", label: "Đã chuyển xả giá rẻ" },
                    { key: "DAMAGED", label: "Đã báo hỏng" },
                    { key: "ALL", label: "Tất cả hàng hoàn" },
                  ].map((f) => (
                    <button
                      key={f.key}
                      onClick={() => setRmaStatusFilter(f.key)}
                      className={`px-3 py-1.5 rounded-full text-xs font-semibold cursor-pointer ${
                        rmaStatusFilter === f.key
                          ? "bg-purple-700 text-white"
                          : "bg-gray-100 text-gray-600 hover:bg-gray-200"
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
                <Input
                  placeholder="Tìm mã RMA, sản phẩm, SKU..."
                  prefix={<SearchOutlined className="text-gray-400" />}
                  value={rmaSearch}
                  onChange={(e) => setRmaSearch(e.target.value)}
                  onPressEnter={fetchRmaBatches}
                  className="max-w-[260px]"
                  allowClear
                />
              </div>

              <div className="rounded-xl bg-purple-50 border border-purple-200 px-4 py-2.5 text-xs text-purple-900">
                <b>Truy vết hàng hoàn (RMA):</b> Khi đơn đổi trả được hoàn tất, sản phẩm tự động vào khu <b>Cách ly hàng hoàn</b> (gắn đúng mã <code>RMA-xxx</code>), không bị trộn lẫn vào hàng mới. Thủ kho kiểm tra rồi chọn 1 trong 3 hướng xử lý bên dưới.
              </div>

              <Table
                rowKey="id"
                loading={loadingRma}
                columns={rmaColumns}
                dataSource={rmaBatches}
                pagination={{ pageSize: 15 }}
                scroll={{ x: 760 }}
              />
            </div>
          )}

          {/* TAB 4: AGING STOCK */}
          {activeTab === "AGING" && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 md:grid-cols-5 gap-2.5">
                {[
                  {
                    key: "ALL",
                    title: "Tất cả lô đang bán",
                    qty:
                      batchSummary.aging_0_30_qty +
                      batchSummary.aging_31_60_qty +
                      batchSummary.aging_61_90_qty +
                      batchSummary.aging_over_90_qty,
                    tone: "border-gray-200",
                  },
                  {
                    key: "0_30",
                    title: "0 – 30 ngày (Mới)",
                    qty: batchSummary.aging_0_30_qty,
                    tone: "border-emerald-200",
                  },
                  {
                    key: "31_60",
                    title: "31 – 60 ngày",
                    qty: batchSummary.aging_31_60_qty,
                    tone: "border-amber-200",
                  },
                  {
                    key: "61_90",
                    title: "61 – 90 ngày (Chậm)",
                    qty: batchSummary.aging_61_90_qty,
                    tone: "border-orange-300",
                  },
                  {
                    key: "OVER_90",
                    title: "> 90 ngày (Tồn sâu)",
                    qty: batchSummary.aging_over_90_qty,
                    tone: "border-red-300",
                  },
                ].map((b) => (
                  <button
                    key={b.key}
                    onClick={() => setAgingBucket(b.key)}
                    className={`text-left p-3.5 rounded-xl border transition cursor-pointer ${b.tone} ${
                      agingBucket === b.key
                        ? "ring-2 ring-[#111111] bg-gray-50"
                        : "bg-white hover:bg-gray-50"
                    }`}
                  >
                    <div className="text-xs font-semibold text-gray-500">{b.title}</div>
                    <div className="text-xl font-black text-gray-900 mt-0.5">
                      {b.qty.toLocaleString("vi-VN")}{" "}
                      <span className="text-xs font-normal text-gray-400">đôi</span>
                    </div>
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <button
                  onClick={() =>
                    setAgingBucket(agingBucket === "NO_RECENT_SALE" ? "ALL" : "NO_RECENT_SALE")
                  }
                  className={`px-3 py-1.5 rounded-full text-xs font-semibold cursor-pointer ${
                    agingBucket === "NO_RECENT_SALE"
                      ? "bg-red-600 text-white"
                      : "bg-gray-100 text-gray-700 hover:bg-gray-200"
                  }`}
                >
                  Lọc mẫu chưa bán được trong 30 ngày qua
                </button>
                <Input
                  placeholder="Tìm mã lô, tên sản phẩm..."
                  prefix={<SearchOutlined className="text-gray-400" />}
                  value={agingSearch}
                  onChange={(e) => setAgingSearch(e.target.value)}
                  onPressEnter={fetchAging}
                  className="max-w-[260px]"
                  allowClear
                />
              </div>

              <Table
                rowKey="id"
                loading={loadingAging}
                columns={agingColumns}
                dataSource={agingBatches}
                pagination={{ pageSize: 15 }}
                scroll={{ x: 820 }}
              />
            </div>
          )}
        </div>
      </div>

      {/* MODAL 1: TẠO PHIẾU NHẬP LÔ MỚI */}
      <Modal
        title="Nhập Lô Hàng Mới (Vào khu Chờ kiểm định QC)"
        open={inboundModalOpen}
        onCancel={() => setInboundModalOpen(false)}
        onOk={handleCreateInbound}
        confirmLoading={submitting}
        okText="Tạo lô chờ QC"
        cancelText="Hủy"
      >
        <div className="space-y-4 pt-2">
          <div>
            <label className="block text-xs font-bold text-gray-700 mb-1">
              Chọn Sản phẩm / Màu / Size *
            </label>
            <Select
              showSearch
              optionFilterProp="label"
              placeholder="Gõ tên giày, size hoặc SKU..."
              value={inboundVariantId}
              onChange={(v) => setInboundVariantId(v)}
              options={variantSelectOptions}
              className="w-full"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-gray-700 mb-1">
                Số lượng nhập (đôi) *
              </label>
              <InputNumber
                min={1}
                max={100000}
                value={inboundQty}
                onChange={(v) => setInboundQty(Number(v || 1))}
                className="w-full"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-gray-700 mb-1">
                Mã lô (để trống tự sinh)
              </label>
              <Input
                placeholder="VD: LOT-20261207-01"
                value={inboundLotCode}
                onChange={(e) => setInboundLotCode(e.target.value)}
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-bold text-gray-700 mb-1">
              Số phiếu nhập / Nhà cung cấp (tùy chọn)
            </label>
            <Input
              placeholder="VD: PO-NIKE-1207 / Kho tổng HCM"
              value={inboundSourceRef}
              onChange={(e) => setInboundSourceRef(e.target.value)}
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-gray-700 mb-1">Ghi chú</label>
            <Input.TextArea
              rows={2}
              placeholder="VD: Lô nhập chiều 07/12, cần kiểm keo đế trước khi mở bán"
              value={inboundNote}
              onChange={(e) => setInboundNote(e.target.value)}
            />
          </div>
        </div>
      </Modal>

      {/* MODAL 2: KIỂM ĐỊNH QC CUỐI NGÀY */}
      <Modal
        title={
          qcModalBatch
            ? `Kiểm Định QC Lô ${qcModalBatch.lot_code}`
            : "Kiểm Định QC"
        }
        open={Boolean(qcModalBatch)}
        onCancel={() => setQcModalBatch(null)}
        onOk={handleQcSubmit}
        confirmLoading={submitting}
        okText="Xác nhận kết quả QC"
        cancelText="Hủy"
      >
        {qcModalBatch && (
          <div className="space-y-4 pt-2">
            <div className="p-3 rounded-xl bg-gray-50 border border-gray-200 text-xs">
              <div className="font-bold text-sm text-gray-900">
                {qcModalBatch.product_name}
              </div>
              <div className="text-gray-600 mt-0.5">
                Màu: <b>{qcModalBatch.color}</b> · Size: <b>{qcModalBatch.size}</b> · Tổng lô:{" "}
                <b>{qcModalBatch.remaining_qty} đôi</b>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-emerald-700 mb-1">
                  <CheckCircleOutlined /> Đạt QC (Mở bán ngay)
                </label>
                <InputNumber
                  min={0}
                  max={qcModalBatch.remaining_qty}
                  value={qcPassQty}
                  onChange={(v) => {
                    const p = Number(v || 0);
                    setQcPassQty(p);
                    setQcFailQty(Math.max(0, qcModalBatch.remaining_qty - p));
                  }}
                  className="w-full"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-red-600 mb-1">
                  Không đạt QC (Tách hàng lỗi)
                </label>
                <InputNumber
                  min={0}
                  max={qcModalBatch.remaining_qty}
                  value={qcFailQty}
                  onChange={(v) => {
                    const f = Number(v || 0);
                    setQcFailQty(f);
                    setQcPassQty(Math.max(0, qcModalBatch.remaining_qty - f));
                  }}
                  className="w-full"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-bold text-gray-700 mb-1">
                Ghi chú kiểm định
              </label>
              <Input.TextArea
                rows={2}
                placeholder="VD: Đã kiểm đủ hộp và tem, 1 đôi bị lem keo đế tách riêng"
                value={qcNote}
                onChange={(e) => setQcNote(e.target.value)}
              />
            </div>
          </div>
        )}
      </Modal>

      {/* MODAL 3: XỬ LÝ HÀNG HOÀN RMA */}
      <Modal
        title={
          rmaModalBatch
            ? `Xử Lý Hàng Hoàn ${rmaModalBatch.source_ref || rmaModalBatch.lot_code}`
            : "Xử Lý Hàng Hoàn"
        }
        open={Boolean(rmaModalBatch)}
        onCancel={() => setRmaModalBatch(null)}
        onOk={handleRmaResolve}
        confirmLoading={submitting}
        okText="Xác nhận xử lý"
        cancelText="Hủy"
      >
        {rmaModalBatch && (
          <div className="space-y-4 pt-2">
            <div className="p-3 rounded-xl bg-purple-50 border border-purple-200 text-xs">
              <div className="font-bold text-sm text-gray-900">
                {rmaModalBatch.product_name}
              </div>
              <div className="text-gray-700 mt-0.5">
                Màu: <b>{rmaModalBatch.color}</b> · Size: <b>{rmaModalBatch.size}</b> · SL:{" "}
                <b>{rmaModalBatch.remaining_qty} đôi</b>
              </div>
              {rmaModalBatch.note && (
                <div className="text-purple-800 mt-1">{rmaModalBatch.note}</div>
              )}
            </div>
            <div>
              <label className="block text-xs font-bold text-gray-700 mb-1.5">
                Chọn hướng xử lý sau khi kiểm tra thực tế:
              </label>
              <Select
                value={rmaDisposition}
                onChange={(v) => setRmaDisposition(v)}
                className="w-full"
                options={[
                  {
                    value: "RESTOCK_NEW",
                    label: "1. Nguyên vẹn → Nhập lại kệ bán mới (+on_hand_qty)",
                  },
                  {
                    value: "CLEARANCE",
                    label: "2. Hộp móp / hơi nhăn → Chuyển kho xả giá rẻ (B-Grade)",
                  },
                  {
                    value: "DAMAGED",
                    label: "3. Rách / Lỗi nặng → Ghi nhận hàng hỏng (Không bán)",
                  },
                ]}
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-gray-700 mb-1">
                Ghi chú kiểm tra hàng hoàn
              </label>
              <Input.TextArea
                rows={2}
                placeholder="VD: Giày còn mới nguyên tem, chỉ đổi size → cho nhập lại kệ bán"
                value={rmaNote}
                onChange={(e) => setRmaNote(e.target.value)}
              />
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};

export default InventoryPages;
