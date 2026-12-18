import React, { useEffect, useState, useMemo } from "react";
import {
  Table,
  Button,
  Space,
  message,
  Card,
  Spin,
  Tag,
  Rate,
  Switch,
  Radio,
  Tooltip,
  Input,
} from "antd";
import {
  ReloadOutlined,
  CommentOutlined,
  DownloadOutlined,
  SearchOutlined,
  EyeOutlined,
  EyeInvisibleOutlined,
} from "@ant-design/icons";
import { getReviews, moderateReview, type ReviewItem } from "../../api/reviewApi";
import dayjs from "dayjs";

const ReviewPages: React.FC = () => {
  const [reviews, setReviews] = useState<ReviewItem[]>([]);
  const [loading, setLoading] = useState<boolean>(false);
  const [statusFilter, setStatusFilter] = useState<string>("ALL");
  const [searchText, setSearchText] = useState("");
  const [actionLoadingId, setActionLoadingId] = useState<number | null>(null);
  const [messageApi, contextHolder] = message.useMessage();

  const fetchReviews = async (status?: string) => {
    try {
      setLoading(true);
      const queryStatus = status && status !== "ALL" ? status : undefined;
      const res = await getReviews({ status: queryStatus, limit: 100 });
      const raw = (res as any)?.data || res || [];
      const list = Array.isArray(raw) ? raw : (raw as any)?.data || [];
      setReviews(Array.isArray(list) ? list : []);
    } catch (error) {
      console.error(error);
      messageApi.error("Không thể tải danh sách đánh giá!");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchReviews(statusFilter);
  }, [statusFilter]);

  const handleToggleStatus = async (review: ReviewItem) => {
    const nextShow = review.status !== "VISIBLE";
    try {
      setActionLoadingId(review.id);
      await moderateReview(review.id, nextShow);
      messageApi.success(
        nextShow
          ? `Đã duyệt hiển thị đánh giá #${review.id}!`
          : `Đã ẩn đánh giá #${review.id} khỏi trang web!`
      );
      // Optimistic update local state
      setReviews((prev) =>
        prev.map((r) =>
          r.id === review.id
            ? { ...r, status: nextShow ? "VISIBLE" : "HIDDEN" }
            : r
        )
      );
    } catch (error) {
      console.error(error);
      messageApi.error("Cập nhật trạng thái đánh giá thất bại!");
    } finally {
      setActionLoadingId(null);
    }
  };

  const totalReviews = reviews.length;
  const visibleCount = reviews.filter((r) => r.status === "VISIBLE").length;
  const hiddenCount = reviews.filter((r) => r.status === "HIDDEN").length;

  // Lọc đánh giá theo tìm kiếm
  const filteredReviews = useMemo(() => {
    if (!searchText.trim()) return reviews;
    const q = searchText.trim().toLowerCase();
    return reviews.filter((r) => {
      const prodName = String(r.product_name || "").toLowerCase();
      const userName = String(r.user_name || "").toLowerCase();
      const comment = String(r.comment || "").toLowerCase();
      return prodName.includes(q) || userName.includes(q) || comment.includes(q);
    });
  }, [reviews, searchText]);

  // Xuất file CSV đánh giá
  const handleExportCSV = () => {
    if (!reviews || reviews.length === 0) {
      messageApi.warning("Chưa có đánh giá để xuất file!");
      return;
    }

    try {
      const headers = [
        "Mã Đánh Giá",
        "Sản Phẩm",
        "Khách Hàng",
        "Số Sao",
        "Nội Dung Đánh Giá",
        "Trạng Thái Kiểm Duyệt",
        "Ngày Gửi",
      ];

      const rows = filteredReviews.map((r) => [
        `"${r.id}"`,
        `"${(r.product_name || `Sản phẩm #${r.product_id}`).replace(/"/g, '""')}"`,
        `"${(r.user_name || `User #${r.user_id}`).replace(/"/g, '""')}"`,
        `"${r.rating || 5}"`,
        `"${(r.comment || "").replace(/"/g, '""')}"`,
        `"${r.status === "VISIBLE" ? "Đã duyệt" : "Đã ẩn"}"`,
        `"${r.created_at ? dayjs(r.created_at).format("DD/MM/YYYY HH:mm") : "N/A"}"`,
      ]);

      const csvContent =
        "\uFEFF" + [headers.join(","), ...rows.map((row) => row.join(","))].join("\n");
      const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `Danh_Sach_Danh_Gia_${dayjs().format("YYYYMMDD_HHmmss")}.csv`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);

      messageApi.success("Đã xuất danh sách đánh giá thành công!");
    } catch {
      messageApi.error("Không thể xuất file vào lúc này!");
    }
  };

  const columns = [
    {
      title: "Mã ĐG",
      dataIndex: "id",
      key: "id",
      width: 80,
      render: (id: number) => <span className="font-mono text-xs font-bold text-gray-500">#{id}</span>,
    },
    {
      title: "Sản phẩm",
      dataIndex: "product_name",
      key: "product_name",
      render: (name: string, record: ReviewItem) => (
        <div>
          <div className="font-bold text-gray-900 text-xs">
            {name || `Sản phẩm #${record.product_id}`}
          </div>
          <div className="font-mono text-[10px] text-gray-400">ID: #{record.product_id}</div>
        </div>
      ),
    },
    {
      title: "Khách hàng",
      dataIndex: "user_id",
      key: "user_id",
      width: 140,
      render: (uid: number, record: ReviewItem) => (
        <span className="text-xs font-semibold text-gray-800">
          {record.user_name || `User #${uid}`}
        </span>
      ),
    },
    {
      title: "Đánh giá",
      dataIndex: "rating",
      key: "rating",
      width: 150,
      render: (rating: number) => (
        <Rate disabled value={rating} style={{ fontSize: 13 }} />
      ),
    },
    {
      title: "Nội dung nhận xét",
      dataIndex: "comment",
      key: "comment",
      render: (comment: string) => (
        <p className="text-xs text-gray-700 m-0 max-w-sm italic">
          "{comment || "Không có nhận xét bằng chữ."}"
        </p>
      ),
    },
    {
      title: "Trạng thái",
      dataIndex: "status",
      key: "status",
      width: 130,
      render: (status: string) => (
        <Tag
          color={status === "VISIBLE" ? "green" : "default"}
          className="font-bold rounded-md"
        >
          {status === "VISIBLE" ? "Hiển thị" : "Đã ẩn"}
        </Tag>
      ),
    },
    {
      title: "Kiểm duyệt",
      key: "actions",
      width: 140,
      align: "center" as const,
      render: (_: any, record: ReviewItem) => {
        const isVisible = record.status === "VISIBLE";
        return (
          <Space>
            <Switch
              checked={isVisible}
              loading={actionLoadingId === record.id}
              onChange={() => handleToggleStatus(record)}
              checkedChildren={<EyeOutlined />}
              unCheckedChildren={<EyeInvisibleOutlined />}
            />
            <span className="text-xs font-semibold text-gray-500">
              {isVisible ? "Công khai" : "Ẩn"}
            </span>
          </Space>
        );
      },
    },
  ];

  return (
    <div className="p-6">
      {contextHolder}

      {/* HEADER CARD */}
      <div className="mb-6 flex flex-col justify-between gap-4 rounded-2xl border border-gray-200 bg-white p-5 shadow-sm sm:flex-row sm:items-center sm:p-6">
        <div className="flex items-center gap-3">
          <div className="flex size-12 items-center justify-center rounded-xl bg-purple-50 text-purple-700">
            <CommentOutlined style={{ fontSize: 24 }} />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="font-mono text-xs font-black uppercase tracking-wider text-gray-500">
                Customer Feedback Moderation
              </span>
            </div>
            <h1 className="mt-1 text-2xl font-black tracking-tight text-gray-900 sm:text-3xl">
              QUẢN LÝ &amp; KIỂM DUYỆT ĐÁNH GIÁ
            </h1>
            <p className="mt-1 text-xs text-gray-500">
              Kiểm duyệt bình luận và đánh giá số sao trước khi hiển thị công khai trên Storefront
            </p>
          </div>
        </div>

        <Space wrap size="small">
          <Button
            icon={<DownloadOutlined />}
            onClick={handleExportCSV}
            style={{ borderRadius: 8, fontWeight: 600, height: 40 }}
          >
            Xuất Excel
          </Button>

          <Button
            icon={<ReloadOutlined spin={loading} />}
            onClick={() => fetchReviews(statusFilter)}
            style={{ borderRadius: 8, fontWeight: 600, height: 40 }}
          >
            Làm mới
          </Button>
        </Space>
      </div>

      {/* TABLE */}
      <Card style={{ borderRadius: 16, border: "1px solid #E2E8F0" }}>
        <div className="mb-4 flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <Radio.Group
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            buttonStyle="solid"
          >
            <Radio.Button value="ALL">
              Tất cả ({totalReviews})
            </Radio.Button>
            <Radio.Button value="VISIBLE">
              Đang hiển thị ({visibleCount})
            </Radio.Button>
            <Radio.Button value="HIDDEN">
              Đã ẩn ({hiddenCount})
            </Radio.Button>
          </Radio.Group>

          <Input
            placeholder="Tìm theo sản phẩm, khách, nhận xét..."
            prefix={<SearchOutlined className="text-gray-400" />}
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
            style={{ width: 280, borderRadius: 8 }}
            allowClear
          />
        </div>

        <Spin spinning={loading}>
          <Table
            columns={columns}
            dataSource={filteredReviews}
            rowKey="id"
            pagination={{ pageSize: 8, showTotal: (t) => `Tổng cộng ${t} đánh giá` }}
            locale={{ emptyText: "Chưa có đánh giá nào cần duyệt" }}
            className="overflow-x-auto"
          />
        </Spin>
      </Card>
    </div>
  );
};

export default ReviewPages;
