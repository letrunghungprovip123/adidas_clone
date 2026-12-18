import React, { useEffect, useMemo, useState } from "react";
import {
  Table,
  Input,
  Modal,
  Form,
  message,
  Popconfirm,
  Tooltip,
} from "antd";
import {
  EditOutlined,
  PlusOutlined,
  ReloadOutlined,
  SearchOutlined,
  LockOutlined,
  UnlockOutlined,
  CheckCircleOutlined,
  StopOutlined,
} from "@ant-design/icons";
import {
  Squares2X2Icon,
  CheckBadgeIcon,
  EyeSlashIcon,
  CubeIcon,
} from "@heroicons/react/24/outline";
import dayjs from "dayjs";
import PageMeta from "../../components/common/PageMeta";
import {
  getAdminCategories,
  createAdminCategory,
  updateAdminCategory,
  setAdminCategoryStatus,
  type AdminCategoryItem,
} from "../../api/categoryApi";

function toSeoSlug(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/[^a-z0-9\s-]/g, "")
    .trim()
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .slice(0, 80);
}

const CategoryPages: React.FC = () => {
  const [categories, setCategories] = useState<AdminCategoryItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [searchText, setSearchText] = useState("");
  const [statusFilter, setStatusFilter] = useState<"ALL" | "ACTIVE" | "INACTIVE">("ALL");
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingCategory, setEditingCategory] = useState<AdminCategoryItem | null>(null);
  const [manualSlug, setManualSlug] = useState(false);
  const [previewSlug, setPreviewSlug] = useState("");
  const [form] = Form.useForm();
  const [messageApi, contextHolder] = message.useMessage();

  const fetchCategories = async (notify = false) => {
    try {
      setLoading(true);
      const res = await getAdminCategories();
      const raw = res.data?.data || res.data || [];
      setCategories(Array.isArray(raw) ? raw : []);
      if (notify) {
        messageApi.success("Đã đồng bộ danh sách danh mục từ máy chủ");
      }
    } catch {
      messageApi.error("Không thể tải danh sách danh mục sản phẩm");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchCategories(false);
  }, []);

  const stats = useMemo(() => {
    let activeCount = 0;
    let inactiveCount = 0;
    let totalLinkedProducts = 0;
    categories.forEach((c) => {
      if (c.status === "ACTIVE") activeCount += 1;
      else inactiveCount += 1;
      totalLinkedProducts += Number(c.product_count || 0);
    });
    return {
      total: categories.length,
      activeCount,
      inactiveCount,
      totalLinkedProducts,
    };
  }, [categories]);

  const filteredCategories = useMemo(() => {
    return categories.filter((c) => {
      if (statusFilter !== "ALL" && c.status !== statusFilter) return false;
      const q = searchText.trim().toLowerCase();
      if (!q) return true;
      return (
        String(c.name || "").toLowerCase().includes(q) ||
        String(c.slug || "").toLowerCase().includes(q) ||
        String(c.description || "").toLowerCase().includes(q)
      );
    });
  }, [categories, statusFilter, searchText]);

  useEffect(() => {
    if (!isModalOpen) return;
    if (editingCategory) {
      form.setFieldsValue({
        name: editingCategory.name,
        slug: editingCategory.slug,
        description: editingCategory.description || "",
      });
    } else {
      form.resetFields();
    }
  }, [isModalOpen, editingCategory, form]);

  const openCreateModal = () => {
    setEditingCategory(null);
    setManualSlug(false);
    setPreviewSlug("");
    setIsModalOpen(true);
  };

  const openEditModal = (record: AdminCategoryItem) => {
    setEditingCategory(record);
    setManualSlug(true);
    setPreviewSlug(record.slug);
    setIsModalOpen(true);
  };

  const handleNameChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value;
    if (!manualSlug) {
      const generated = toSeoSlug(val);
      form.setFieldsValue({ slug: generated });
      setPreviewSlug(generated);
    }
  };

  const handleSlugChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const clean = toSeoSlug(e.target.value);
    setPreviewSlug(clean);
  };

  const handleSaveCategory = async (values: {
    name: string;
    slug: string;
    description?: string;
  }) => {
    try {
      setSubmitting(true);
      const cleanSlug = toSeoSlug(values.slug || values.name);
      if (!cleanSlug) {
        messageApi.error("Đường dẫn (Slug) không hợp lệ");
        return;
      }

      const payload = {
        name: values.name.trim(),
        slug: cleanSlug,
        description: values.description?.trim() ? values.description.trim() : null,
      };

      if (editingCategory) {
        await updateAdminCategory(editingCategory.id, payload);
        messageApi.success(`Đã cập nhật danh mục "${payload.name}"`);
      } else {
        await createAdminCategory(payload);
        messageApi.success(`Đã tạo danh mục mới "${payload.name}"`);
      }

      setIsModalOpen(false);
      await fetchCategories(false);
    } catch (err: any) {
      const msg =
        err?.response?.data?.message ||
        err?.response?.data?.error?.message ||
        "Không thể lưu danh mục (kiểm tra trùng Slug)";
      messageApi.error(msg);
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleStatus = async (record: AdminCategoryItem) => {
    const nextStatus = record.status === "ACTIVE" ? "INACTIVE" : "ACTIVE";
    try {
      await setAdminCategoryStatus(record.id, nextStatus);
      messageApi.success(
        nextStatus === "ACTIVE"
          ? `Đã kích hoạt lại danh mục "${record.name}"`
          : `Đã ẩn danh mục "${record.name}" trên Storefront`
      );
      await fetchCategories(false);
    } catch (err: any) {
      const msg =
        err?.response?.data?.message ||
        err?.response?.data?.error?.message ||
        "Không thể thay đổi trạng thái danh mục";
      messageApi.error(msg);
    }
  };

  const columns = [
    {
      title: "MÃ",
      dataIndex: "id",
      key: "id",
      width: 72,
      render: (id: number) => (
        <span className="font-mono text-xs font-black tabular-nums text-[#707072]">
          #{String(id).padStart(2, "0")}
        </span>
      ),
    },
    {
      title: "TÊN DANH MỤC & MÔ TẢ",
      key: "name",
      render: (_: unknown, record: AdminCategoryItem) => (
        <div className="py-0.5">
          <div className="text-sm font-black tracking-tight text-[#111111] dark:text-white">
            {record.name}
          </div>
          <div className="mt-0.5 max-w-md truncate text-xs text-[#707072]">
            {record.description || "Chưa có mô tả chi tiết cho danh mục này"}
          </div>
        </div>
      ),
    },
    {
      title: "ĐƯỜNG DẪN (SLUG)",
      dataIndex: "slug",
      key: "slug",
      width: 220,
      render: (slug: string) => (
        <span className="inline-block rounded-lg bg-[#F5F5F5] px-2.5 py-1 font-mono text-xs font-semibold text-[#111111] dark:bg-neutral-800 dark:text-neutral-200">
          /category/{slug}
        </span>
      ),
    },
    {
      title: "SẢN PHẨM",
      key: "product_count",
      width: 170,
      render: (_: unknown, record: AdminCategoryItem) => {
        const totalProd = Number(record.product_count || 0);
        const pubProd = Number(record.published_count || 0);
        return (
          <div className="flex items-center gap-2 tabular-nums">
            <span className="font-mono text-sm font-black text-[#111111] dark:text-white">
              {totalProd}
            </span>
            <span className="rounded-full bg-[#F5F5F5] px-2 py-0.5 text-[10px] font-bold text-[#707072] dark:bg-neutral-800 dark:text-neutral-300">
              {pubProd} đang bán
            </span>
          </div>
        );
      },
    },
    {
      title: "TRẠNG THÁI",
      dataIndex: "status",
      key: "status",
      width: 150,
      render: (status: string) => {
        const isActive = status === "ACTIVE";
        return (
          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold ${
              isActive
                ? "bg-[#128A09]/10 text-[#128A09] dark:bg-[#128A09]/20 dark:text-emerald-400"
                : "bg-[#F5F5F5] text-[#707072] dark:bg-neutral-800 dark:text-neutral-400"
            }`}
          >
            <span
              className={`size-1.5 rounded-full ${
                isActive ? "bg-[#128A09]" : "bg-[#707072]"
              }`}
            />
            {isActive ? "Đang hoạt động" : "Đã ẩn"}
          </span>
        );
      },
    },
    {
      title: "NGÀY TẠO",
      dataIndex: "created_at",
      key: "created_at",
      width: 130,
      render: (d: string) => (
        <span className="font-mono text-xs tabular-nums text-[#707072]">
          {d ? dayjs(d).format("DD/MM/YYYY") : "—"}
        </span>
      ),
    },
    {
      title: "THAO TÁC",
      key: "actions",
      width: 185,
      align: "right" as const,
      render: (_: unknown, record: AdminCategoryItem) => {
        const isActive = record.status === "ACTIVE";
        const hasPublished = Number(record.published_count || 0) > 0;
        const cannotDeactivate = isActive && hasPublished;

        return (
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => openEditModal(record)}
              className="inline-flex h-8 items-center gap-1 rounded-full border border-[#E5E5E5] bg-white px-3 text-xs font-bold text-[#111111] transition-colors hover:border-[#111111] dark:border-neutral-700 dark:bg-neutral-900 dark:text-white"
            >
              <EditOutlined />
              Sửa
            </button>

            {cannotDeactivate ? (
              <Tooltip
                title={`Đang có ${record.published_count} sản phẩm mở bán (PUBLISHED). Hãy gỡ bán hoặc chuyển danh mục trước khi ẩn.`}
              >
                <button
                  type="button"
                  disabled
                  className="inline-flex h-8 cursor-not-allowed items-center gap-1 rounded-full border border-[#E5E5E5] bg-[#F5F5F5] px-3 text-xs font-bold text-[#707072] opacity-60 dark:border-neutral-800 dark:bg-neutral-900"
                >
                  <StopOutlined />
                  Ẩn
                </button>
              </Tooltip>
            ) : (
              <Popconfirm
                title={
                  isActive
                    ? `Ẩn danh mục "${record.name}"?`
                    : `Kích hoạt lại danh mục "${record.name}"?`
                }
                description={
                  isActive
                    ? "Danh mục này sẽ tạm ẩn khỏi bộ lọc trên Storefront."
                    : "Danh mục sẽ hiển thị trở lại trên Storefront."
                }
                okText="Xác nhận"
                cancelText="Hủy"
                onConfirm={() => handleToggleStatus(record)}
              >
                <button
                  type="button"
                  className={`inline-flex h-8 items-center gap-1 rounded-full px-3 text-xs font-bold transition-colors ${
                    isActive
                      ? "border border-[#E5E5E5] text-[#D43F21] hover:border-[#D43F21] hover:bg-[#D43F21]/5"
                      : "bg-[#111111] text-white hover:opacity-90 dark:bg-white dark:text-[#111111]"
                  }`}
                >
                  {isActive ? (
                    <>
                      <StopOutlined />
                      Ẩn
                    </>
                  ) : (
                    <>
                      <CheckCircleOutlined />
                      Bật lại
                    </>
                  )}
                </button>
              </Popconfirm>
            )}
          </div>
        );
      },
    },
  ];

  return (
    <div className="space-y-6">
      {contextHolder}
      <PageMeta
        title="Quản Lý Danh Mục Sản Phẩm | Nike Operations"
        description="Quản trị cấu trúc danh mục, đường dẫn SEO slug và trạng thái hiển thị sản phẩm Nike"
      />

      {/* NIKE STUDIO HEADER */}
      <div className="flex flex-col justify-between gap-4 rounded-2xl border border-[#E5E5E5] bg-white p-5 dark:border-neutral-800 dark:bg-[#0A0A0A] sm:flex-row sm:items-center sm:p-6">
        <div>
          <div className="flex items-center gap-2">
            <span className="font-mono text-[11px] font-bold uppercase tracking-[0.14em] text-[#707072]">
              Nike Catalog Architecture
            </span>
          </div>
          <h1 className="mt-1 text-2xl font-black uppercase tracking-tight text-[#111111] dark:text-white">
            Quản Lý Danh Mục Sản Phẩm
          </h1>
          <p className="mt-0.5 text-xs text-[#707072]">
            Điều phối cây phân loại hàng hóa, chuẩn hóa đường dẫn SEO và bảo vệ danh mục đang mở bán
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => fetchCategories(true)}
            className="inline-flex h-10 items-center gap-1.5 rounded-full border border-[#E5E5E5] bg-white px-4 text-xs font-bold text-[#111111] transition-colors hover:border-[#111111] dark:border-neutral-700 dark:bg-neutral-900 dark:text-white"
          >
            <ReloadOutlined spin={loading} />
            Làm mới
          </button>

          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex h-10 items-center gap-1.5 rounded-full bg-[#111111] px-5 text-xs font-bold text-white transition-opacity hover:opacity-90 dark:bg-white dark:text-[#111111]"
          >
            <PlusOutlined />
            Tạo Danh Mục Mới
          </button>
        </div>
      </div>

      {/* 4 KPI SUMMARY CARDS */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border border-[#E5E5E5] bg-white p-4 dark:border-neutral-800 dark:bg-[#0A0A0A]">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-[0.12em] text-[#707072]">
              Tổng Danh Mục
            </span>
            <Squares2X2Icon className="size-5 text-[#111111] dark:text-white" />
          </div>
          <div className="mt-2 font-mono text-2xl font-black tabular-nums text-[#111111] dark:text-white">
            {stats.total}
          </div>
        </div>

        <div className="rounded-2xl border border-[#E5E5E5] bg-white p-4 dark:border-neutral-800 dark:bg-[#0A0A0A]">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-[0.12em] text-[#707072]">
              Đang Hoạt Động
            </span>
            <CheckBadgeIcon className="size-5 text-[#128A09]" />
          </div>
          <div className="mt-2 font-mono text-2xl font-black tabular-nums text-[#128A09]">
            {stats.activeCount}
          </div>
        </div>

        <div className="rounded-2xl border border-[#E5E5E5] bg-white p-4 dark:border-neutral-800 dark:bg-[#0A0A0A]">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-[0.12em] text-[#707072]">
              Đang Tạm Ẩn
            </span>
            <EyeSlashIcon className="size-5 text-[#707072]" />
          </div>
          <div className="mt-2 font-mono text-2xl font-black tabular-nums text-[#707072]">
            {stats.inactiveCount}
          </div>
        </div>

        <div className="rounded-2xl border border-[#E5E5E5] bg-white p-4 dark:border-neutral-800 dark:bg-[#0A0A0A]">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-[0.12em] text-[#707072]">
              Sản Phẩm Liên Kết
            </span>
            <CubeIcon className="size-5 text-[#111111] dark:text-white" />
          </div>
          <div className="mt-2 font-mono text-2xl font-black tabular-nums text-[#111111] dark:text-white">
            {stats.totalLinkedProducts}
          </div>
        </div>
      </div>

      {/* FILTER BAR & TABLE */}
      <div className="rounded-2xl border border-[#E5E5E5] bg-white p-5 dark:border-neutral-800 dark:bg-[#0A0A0A] sm:p-6">
        <div className="mb-5 flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <div className="inline-flex items-center rounded-full bg-[#F5F5F5] p-1 dark:bg-neutral-900">
            {(
              [
                { key: "ALL", label: `Tất cả (${stats.total})` },
                { key: "ACTIVE", label: `Hoạt động (${stats.activeCount})` },
                { key: "INACTIVE", label: `Đã ẩn (${stats.inactiveCount})` },
              ] as const
            ).map((tab) => {
              const active = statusFilter === tab.key;
              return (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setStatusFilter(tab.key)}
                  className={`rounded-full px-4 py-1.5 text-xs font-bold transition-all ${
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
            placeholder="Tìm theo tên danh mục, slug hoặc mô tả..."
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
            allowClear
            className="max-w-xs rounded-full"
          />
        </div>

        <Table
          rowKey="id"
          columns={columns}
          dataSource={filteredCategories}
          loading={loading}
          pagination={{
            pageSize: 10,
            showTotal: (total) => `Tổng ${total} danh mục`,
          }}
        />
      </div>

      {/* CREATE / EDIT MODAL */}
      <Modal
        open={isModalOpen}
        onCancel={() => setIsModalOpen(false)}
        footer={null}
        width={520}
        destroyOnHidden
        title={
          <div className="pb-2">
            <div className="font-mono text-[10px] font-bold uppercase tracking-[0.14em] text-[#707072]">
              {editingCategory ? `CATEGORY #${editingCategory.id}` : "NEW CATEGORY"}
            </div>
            <div className="text-lg font-black uppercase tracking-tight text-[#111111]">
              {editingCategory ? "Chỉnh Sửa Danh Mục" : "Khởi Tạo Danh Mục Mới"}
            </div>
          </div>
        }
      >
        <Form
          form={form}
          layout="vertical"
          onFinish={handleSaveCategory}
          className="mt-3"
        >
          <Form.Item
            name="name"
            label={
              <span className="text-[11px] font-bold uppercase tracking-wider text-[#707072]">
                Tên Danh Mục
              </span>
            }
            rules={[
              { required: true, message: "Vui lòng nhập tên danh mục" },
              { min: 2, message: "Tên danh mục tối thiểu 2 ký tự" },
            ]}
          >
            <Input
              placeholder="VD: Giày Chạy Bộ Nam"
              onChange={handleNameChange}
              size="large"
            />
          </Form.Item>

          <Form.Item
            name="slug"
            label={
              <div className="flex w-full items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-wider text-[#707072]">
                  Đường Dẫn Chuẩn SEO (Slug)
                </span>
                <button
                  type="button"
                  onClick={() => setManualSlug((v) => !v)}
                  className="inline-flex items-center gap-1 text-[11px] font-bold text-[#111111] hover:underline"
                >
                  {manualSlug ? <UnlockOutlined /> : <LockOutlined />}
                  {manualSlug ? "Đang chỉnh thủ công" : "Tự động sinh từ tên"}
                </button>
              </div>
            }
            rules={[
              { required: true, message: "Vui lòng nhập đường dẫn slug" },
              {
                pattern: /^[a-z0-9]+(?:-[a-z0-9]+)*$/,
                message: "Slug chỉ gồm chữ thường a-z, số 0-9 và dấu gạch ngang",
              },
            ]}
          >
            <Input
              placeholder="giay-chay-bo-nam"
              disabled={!manualSlug}
              onChange={handleSlugChange}
              size="large"
              className="font-mono"
            />
          </Form.Item>

          <div className="mb-4 rounded-xl bg-[#F5F5F5] px-3.5 py-2.5 text-xs">
            <span className="text-[#707072]">URL hiển thị trên Storefront: </span>
            <span className="font-mono font-bold text-[#111111]">
              /category/{previewSlug || "duong-dan-danh-muc"}
            </span>
          </div>

          <Form.Item
            name="description"
            label={
              <span className="text-[11px] font-bold uppercase tracking-wider text-[#707072]">
                Mô Tả Danh Mục (Tùy chọn)
              </span>
            }
          >
            <Input.TextArea
              rows={3}
              placeholder="Mô tả ngắn gọn về dòng sản phẩm thuộc danh mục này..."
            />
          </Form.Item>

          <div className="mt-6 flex items-center justify-end gap-2.5 border-t border-[#E5E5E5] pt-4">
            <button
              type="button"
              onClick={() => setIsModalOpen(false)}
              className="h-10 rounded-full border border-[#E5E5E5] px-5 text-xs font-bold text-[#707072] hover:border-[#111111] hover:text-[#111111]"
            >
              Hủy bỏ
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="h-10 rounded-full bg-[#111111] px-6 text-xs font-bold text-white transition-opacity hover:opacity-90 disabled:opacity-50"
            >
              {submitting
                ? "Đang lưu..."
                : editingCategory
                  ? "Lưu Thay Đổi"
                  : "Tạo Danh Mục"}
            </button>
          </div>
        </Form>
      </Modal>
    </div>
  );
};

export default CategoryPages;
