import React, { useEffect, useState, useMemo } from "react";
import {
  Table,
  Input,
  Button,
  Space,
  Modal,
  message,
  Form,
  InputNumber,
  Select,
  Card,
  Tag,
  Tooltip,
} from "antd";
import {
  EditOutlined,
  DeleteOutlined,
  PlusOutlined,
  ReloadOutlined,
  FundViewOutlined,
  DownloadOutlined,
  SearchOutlined,
  TagOutlined,
} from "@ant-design/icons";
import {
  getProduct,
  createProduct,
  updateProduct,
  deleteProduct,
  getCategory,
} from "../../api/productApi";
import {
  CubeIcon,
  CheckCircleIcon,
  XCircleIcon,
} from "@heroicons/react/24/solid";
import dayjs from "dayjs";

const { Option } = Select;

const normalizeGender = (g?: string | null): "MEN" | "WOMEN" | "UNISEX" => {
  const val = String(g || "UNISEX").trim().toUpperCase();
  if (val === "MEN" || val === "MALE" || val === "NAM") return "MEN";
  if (val === "WOMEN" || val === "FEMALE" || val === "NỮ" || val === "NU") return "WOMEN";
  return "UNISEX";
};

const formatGenderLabel = (g?: string | null): string => {
  const normalized = normalizeGender(g);
  if (normalized === "MEN") return "Nam";
  if (normalized === "WOMEN") return "Nữ";
  return "Unisex";
};

const ProductPages: React.FC = () => {
  const [products, setProducts] = useState<any[]>([]);
  const [categories, setCategories] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [searchText, setSearchText] = useState("");
  const [selectedBrand, setSelectedBrand] = useState<string>("ALL");
  const [selectedGender, setSelectedGender] = useState<string>("ALL");
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<any | null>(null);
  const [form] = Form.useForm();
  const [messageApi, contextHolder] = message.useMessage();

  const brands = ["Nike", "Adidas", "Jordan", "Puma", "New Balance"];

  // 📦 Lấy danh sách sản phẩm
  const fetchProducts = async () => {
    try {
      setLoading(true);
      const res = await getProduct();
      const raw = res.data?.data ?? res.data;
      const list = Array.isArray(raw) ? raw : raw?.items || raw?.data || [];
      setProducts(Array.isArray(list) ? list : []);
    } catch {
      messageApi.error("Không thể tải danh sách sản phẩm!");
    } finally {
      setLoading(false);
    }
  };

  // 📂 Lấy danh mục
  const fetchCategories = async () => {
    try {
      const res = await getCategory();
      const list = res.data?.data || res.data || [];
      setCategories(Array.isArray(list) ? list : (list?.data || []));
    } catch {
      // Best-effort
    }
  };

  useEffect(() => {
    fetchProducts();
    fetchCategories();
  }, []);

  // 📊 Thống kê nhanh danh mục
  const stats = useMemo(() => {
    const total = products.length;
    let totalValue = 0;
    products.forEach((p) => {
      totalValue += Number(p.base_price_vnd ?? p.price ?? 0);
    });
    const avgPrice = total > 0 ? Math.round(totalValue / total) : 0;
    return { total, avgPrice };
  }, [products]);

  // 🔎 Lọc sản phẩm theo Từ khóa, Thương hiệu và Giới tính
  const filteredProducts = useMemo(() => {
    return products.filter((p) => {
      const name = String(p.name || "").toLowerCase();
      const brand = String(p.brand || "").toLowerCase();
      const slug = String(p.slug || "").toLowerCase();
      const q = searchText.trim().toLowerCase();

      const matchSearch = !q || name.includes(q) || brand.includes(q) || slug.includes(q);
      const matchBrand = selectedBrand === "ALL" || String(p.brand).toLowerCase() === selectedBrand.toLowerCase();
      const matchGender =
        selectedGender === "ALL" ||
        normalizeGender(p.gender) === normalizeGender(selectedGender);

      return matchSearch && matchBrand && matchGender;
    });
  }, [products, searchText, selectedBrand, selectedGender]);

  // 📥 Xuất danh mục sản phẩm ra Excel / CSV
  const handleExportCSV = () => {
    if (!products || products.length === 0) {
      messageApi.warning("Chưa có dữ liệu sản phẩm để xuất!");
      return;
    }

    try {
      const headers = [
        "Mã Sản Phẩm",
        "Tên Sản Phẩm",
        "Slug",
        "Thương Hiệu",
        "Giới Tính",
        "Giá Niêm Yết (VNĐ)",
        "Danh Mục ID",
        "Trạng Thái",
        "Ngày Tạo",
      ];

      const rows = filteredProducts.map((p) => {
        const price = Number(p.base_price_vnd ?? p.price ?? 0);
        return [
          `"${p.id}"`,
          `"${(p.name || "").replace(/"/g, '""')}"`,
          `"${p.slug || ""}"`,
          `"${p.brand || "Nike"}"`,
          `"${formatGenderLabel(p.gender)}"`,
          `"${price}"`,
          `"${p.category_id || 1}"`,
          `"${p.status || "ACTIVE"}"`,
          `"${p.created_at ? dayjs(p.created_at).format("DD/MM/YYYY") : "N/A"}"`,
        ];
      });

      const csvContent =
        "\uFEFF" + [headers.join(","), ...rows.map((r) => r.join(","))].join("\n");
      const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `Danh_Muc_San_Pham_Nike_${dayjs().format("YYYYMMDD_HHmmss")}.csv`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);

      messageApi.success("Đã xuất danh mục sản phẩm thành công!");
    } catch {
      messageApi.error("Không thể xuất file vào lúc này!");
    }
  };

  // 🗑️ Xóa sản phẩm
  const handleDelete = async (id: number) => {
    Modal.confirm({
      title: "Xác nhận xóa sản phẩm",
      content: "Bạn có chắc muốn xóa sản phẩm này khỏi kho?",
      okText: "Xóa",
      cancelText: "Hủy",
      okButtonProps: { danger: true },
      onOk: async () => {
        try {
          await deleteProduct(id);
          messageApi.success("Đã xóa sản phẩm thành công!");
          fetchProducts();
        } catch {
          messageApi.error("Lỗi khi xóa sản phẩm!");
        }
      },
    });
  };

  // 💾 Gửi form thêm / sửa
  const handleSubmit = async () => {
    try {
      const values = await form.validateFields();
      const payload = {
        name: values.name,
        slug: values.slug,
        description: values.description || null,
        price: Number(values.price),
        base_price_vnd: String(values.price),
        category_id: Number(values.category_id),
        brand: values.brand,
        gender: normalizeGender(values.gender),
      };

      if (editingProduct) {
        await updateProduct(payload, editingProduct.id);
        messageApi.success("Cập nhật sản phẩm thành công!");
      } else {
        await createProduct(payload);
        messageApi.success("Thêm sản phẩm mới thành công!");
      }

      setIsModalOpen(false);
      form.resetFields();
      fetchProducts();
    } catch (error) {
      console.error(error);
      messageApi.error("Vui lòng điền đầy đủ các trường thông tin hợp lệ!");
    }
  };

  // ⚙️ Cột bảng sản phẩm
  const columns = [
    {
      title: "Ảnh",
      dataIndex: "images",
      width: 90,
      render: (_: any, record: any) => {
        const imgList = record.images || record.product_images || [];
        const primaryImg = Array.isArray(imgList)
          ? imgList.find((i: any) => i.is_primary) || imgList[0]
          : null;
        const imgUrl =
          primaryImg?.image_url ||
          (typeof record.image === "string" ? record.image : null) ||
          "https://static.nike.com/a/images/t_web_pw_592_v2/f_auto/2a3501e4-8829-47f1-a949-ef6ff5cb2fb9/AIR+ZOOM+ALPHAFLY+NEXT%25+3+PRM.png";

        return (
          <img
            src={imgUrl}
            alt={record.name}
            className="size-16 rounded-xl border border-gray-100 object-cover shadow-sm"
          />
        );
      },
    },
    {
      title: "Tên & Mã Sản Phẩm",
      dataIndex: "name",
      render: (t: string, record: any) => (
        <div>
          <a
            href={`/products/${record.id}`}
            className="text-xs font-bold text-gray-900 hover:text-blue-600"
          >
            {t}
          </a>
          <div className="font-mono text-[11px] text-gray-500">
            Slug: {record.slug || `prod-${record.id}`}
          </div>
        </div>
      ),
    },
    {
      title: "Thương Hiệu",
      dataIndex: "brand",
      render: (brand: string) => {
        const b = String(brand || "Nike").toLowerCase();
        let color = "black";
        if (b.includes("adidas")) color = "blue";
        else if (b.includes("jordan")) color = "red";
        else if (b.includes("puma")) color = "green";
        else if (b.includes("new balance")) color = "purple";

        return (
          <Tag color={color} className="font-bold">
            {brand || "Nike"}
          </Tag>
        );
      },
    },
    {
      title: "Giới Tính",
      dataIndex: "gender",
      render: (g: string) => (
        <span className="text-xs font-semibold text-gray-600">
          {formatGenderLabel(g)}
        </span>
      ),
    },
    {
      title: "Giá Niêm Yết",
      render: (_: any, record: any) => {
        const price = Number(record.base_price_vnd ?? record.price ?? 0);
        return (
          <span className="font-mono text-xs font-extrabold text-gray-900">
            {price.toLocaleString("vi-VN")} ₫
          </span>
        );
      },
    },
    {
      title: "Trạng Thái",
      align: "center" as const,
      render: (r: any) => {
        const isActive =
          r.status === "PUBLISHED" ||
          r.status === "ACTIVE" ||
          r.is_active === true ||
          (Array.isArray(r.product_variants) && r.product_variants.length > 0) ||
          (Array.isArray(r.variants) && r.variants.length > 0);

        return isActive ? (
          <Tag color="green" className="font-bold">
            Đang kinh doanh
          </Tag>
        ) : (
          <Tag color="default" className="font-bold">
            Tạm dừng
          </Tag>
        );
      },
    },
    {
      title: "Thao Tác",
      align: "center" as const,
      render: (_: any, record: any) => (
        <Space size="small">
          <Button
            size="small"
            type="primary"
            icon={<FundViewOutlined />}
            onClick={() => (window.location.href = `/products/${record.id}`)}
            style={{
              backgroundColor: "#111111",
              borderColor: "#111111",
              borderRadius: 6,
              fontWeight: 600,
              fontSize: 12,
            }}
          >
            Kho &amp; Size
          </Button>
          <Button
            size="small"
            icon={<EditOutlined />}
            onClick={() => {
              setEditingProduct(record);
              form.setFieldsValue({
                name: record.name,
                slug: record.slug,
                description: record.description,
                price: Number(record.base_price_vnd ?? record.price ?? 0),
                category_id: record.category_id,
                brand: record.brand,
                gender: normalizeGender(record.gender),
              });
              setIsModalOpen(true);
            }}
            style={{ borderRadius: 6 }}
          />
          <Button
            size="small"
            danger
            icon={<DeleteOutlined />}
            onClick={() => handleDelete(record.id)}
            style={{ borderRadius: 6 }}
          />
        </Space>
      ),
    },
  ];

  return (
    <div style={{ padding: 24 }}>
      {contextHolder}

      {/* 🚀 HEADER CATALOG & PIM */}
      <div className="mb-6 flex flex-col justify-between gap-4 rounded-2xl border border-gray-200 bg-white p-5 shadow-sm sm:flex-row sm:items-center sm:p-6">
        <div>
          <div className="flex items-center gap-2">
            <span className="font-mono text-xs font-black uppercase tracking-wider text-gray-500">
              Product Information Management
            </span>
          </div>
          <h1 className="mt-1 text-2xl font-black tracking-tight text-gray-900 sm:text-3xl">
            QUẢN LÝ SẢN PHẨM &amp; DANH MỤC
          </h1>
          <p className="mt-1 text-xs text-gray-500">
            Quản trị {stats.total} dòng giày thể thao, bảng giá niêm yết và biến thể kho
          </p>
        </div>

        <Space wrap size="small">
          <Button
            type="primary"
            icon={<PlusOutlined />}
            onClick={() => {
              setEditingProduct(null);
              form.resetFields();
              setIsModalOpen(true);
            }}
            style={{
              backgroundColor: "#111111",
              borderColor: "#111111",
              borderRadius: 8,
              fontWeight: 700,
              height: 40,
            }}
          >
            Thêm Sản Phẩm
          </Button>

          <Button
            icon={<TagOutlined />}
            onClick={() => (window.location.href = "/categories")}
            style={{ borderRadius: 8, fontWeight: 700, height: 40 }}
          >
            Quản Lý Danh Mục ({categories.length})
          </Button>

          <Button
            icon={<DownloadOutlined />}
            onClick={handleExportCSV}
            style={{ borderRadius: 8, fontWeight: 600, height: 40 }}
          >
            Xuất Excel
          </Button>

          <Button
            icon={<ReloadOutlined spin={loading} />}
            onClick={fetchProducts}
            style={{ borderRadius: 8, fontWeight: 600, height: 40 }}
          >
            Làm mới
          </Button>
        </Space>
      </div>

      {/* 📊 3 THẺ TỔNG QUAN CATALOG */}
      <div className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="rounded-2xl border border-gray-200 bg-white p-4 shadow-sm">
          <span className="text-xs font-bold uppercase tracking-wider text-gray-500">
            Tổng Sản Phẩm Active
          </span>
          <div className="mt-2 text-2xl font-black text-gray-900">
            {stats.total} dòng giày
          </div>
          <div className="mt-1 text-[11px] text-emerald-600 font-semibold">
            Đồng bộ Elasticsearch &amp; Redis
          </div>
        </div>

        <div className="rounded-2xl border border-gray-200 bg-white p-4 shadow-sm">
          <span className="text-xs font-bold uppercase tracking-wider text-gray-500">
            Giá Bán Trung Bình (AOV)
          </span>
          <div className="mt-2 font-mono text-2xl font-black text-gray-900">
            {stats.avgPrice.toLocaleString("vi-VN")} ₫
          </div>
          <div className="mt-1 text-[11px] text-gray-400">
            Mức giá niêm yết chuẩn phân khúc
          </div>
        </div>

        <div className="rounded-2xl border border-gray-200 bg-white p-4 shadow-sm">
          <span className="text-xs font-bold uppercase tracking-wider text-gray-500">
            Thương Hiệu Phân Phối
          </span>
          <div className="mt-2 text-2xl font-black text-gray-900">
            {brands.length} Hãng thể thao
          </div>
          <div className="mt-1 text-[11px] text-blue-600 font-semibold">
            Nike, Adidas, Jordan, Puma...
          </div>
        </div>
      </div>

      {/* 🔍 THANH TÌM KIẾM & BỘ LỌC ĐA NĂNG */}
      <Card style={{ borderRadius: 16, border: "1px solid #E2E8F0" }}>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <Space wrap size="middle">
            <Input
              placeholder="Tìm theo tên giày, slug, thương hiệu..."
              prefix={<SearchOutlined className="text-gray-400" />}
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              style={{ width: 300, borderRadius: 8 }}
              allowClear
            />

            <Select
              value={selectedBrand}
              onChange={setSelectedBrand}
              style={{ width: 160 }}
              placeholder="Thương hiệu"
            >
              <Option value="ALL">Mọi thương hiệu</Option>
              {brands.map((b) => (
                <Option key={b} value={b}>
                  {b}
                </Option>
              ))}
            </Select>

            <Select
              value={selectedGender}
              onChange={setSelectedGender}
              style={{ width: 140 }}
              placeholder="Giới tính"
            >
              <Option value="ALL">Mọi giới tính</Option>
              <Option value="MEN">Nam</Option>
              <Option value="WOMEN">Nữ</Option>
              <Option value="UNISEX">Unisex</Option>
            </Select>
          </Space>

          <span className="text-xs font-semibold text-gray-500">
            Hiển thị {filteredProducts.length} / {products.length} sản phẩm
          </span>
        </div>

        <Table
          rowKey="id"
          columns={columns}
          dataSource={filteredProducts}
          loading={loading}
          pagination={{ pageSize: 8, showSizeChanger: true, pageSizeOptions: ["8", "16", "24"] }}
          className="overflow-x-auto"
        />
      </Card>

      {/* 📝 MODAL THÊM / SỬA SẢN PHẨM */}
      <Modal
        title={
          <span className="font-black text-gray-900">
            {editingProduct ? "Chỉnh sửa sản phẩm" : "Thêm sản phẩm mới"}
          </span>
        }
        open={isModalOpen}
        onCancel={() => setIsModalOpen(false)}
        onOk={handleSubmit}
        okText="Lưu dữ liệu"
        cancelText="Đóng"
        confirmLoading={loading}
        okButtonProps={{
          style: {
            backgroundColor: "#111111",
            borderColor: "#111111",
            borderRadius: 8,
            fontWeight: 700,
          },
        }}
      >
        <Form layout="vertical" form={form} className="pt-2">
          <Form.Item
            label="Tên sản phẩm"
            name="name"
            rules={[{ required: true, message: "Vui lòng nhập tên sản phẩm!" }]}
          >
            <Input placeholder="VD: Nike Air Zoom Pegasus 40" />
          </Form.Item>

          <Form.Item
            label="Slug (Đường dẫn tĩnh)"
            name="slug"
            rules={[{ required: true, message: "Vui lòng nhập slug!" }]}
          >
            <Input placeholder="VD: nike-air-zoom-pegasus-40" />
          </Form.Item>

          <Form.Item
            label="Danh mục"
            name="category_id"
            rules={[{ required: true, message: "Vui lòng chọn danh mục!" }]}
          >
            <Select placeholder="Chọn danh mục">
              {categories.map((c) => (
                <Option key={c.id} value={c.id}>
                  {c.name}
                </Option>
              ))}
            </Select>
          </Form.Item>

          <Form.Item label="Mô tả chi tiết" name="description">
            <Input.TextArea rows={3} placeholder="Mô tả công nghệ đệm, chất liệu..." />
          </Form.Item>

          <Form.Item
            label="Giá niêm yết (₫)"
            name="price"
            rules={[{ required: true, message: "Vui lòng nhập giá!" }]}
          >
            <InputNumber
              min={0}
              style={{ width: "100%" }}
              formatter={(val) => `${val}`.replace(/\B(?=(\d{3})+(?!\d))/g, ",")}
              parser={(val) => val!.replace(/\$\s?|(,*)/g, "") as any}
            />
          </Form.Item>

          <div className="grid grid-cols-2 gap-4">
            <Form.Item
              label="Thương hiệu"
              name="brand"
              rules={[{ required: true, message: "Vui lòng chọn thương hiệu!" }]}
            >
              <Select placeholder="Chọn hãng">
                {brands.map((b) => (
                  <Option key={b} value={b}>
                    {b}
                  </Option>
                ))}
              </Select>
            </Form.Item>

            <Form.Item label="Giới tính" name="gender">
              <Select placeholder="Chọn giới tính">
                <Option value="MEN">Nam</Option>
                <Option value="WOMEN">Nữ</Option>
                <Option value="UNISEX">Unisex</Option>
              </Select>
            </Form.Item>
          </div>
        </Form>
      </Modal>
    </div>
  );
};

export default ProductPages;
