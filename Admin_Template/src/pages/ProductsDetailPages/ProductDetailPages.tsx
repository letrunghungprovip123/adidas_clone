import React, { useEffect, useState } from "react";
import {
  Card,
  Table,
  Button,
  Modal,
  Form,
  Input,
  InputNumber,
  Space,
  message,
  Spin,
  Upload,
  Tag,
  Alert,
  Switch,
} from "antd";
import {
  PlusOutlined,
  EditOutlined,
  DeleteOutlined,
  ArrowLeftOutlined,
  UploadOutlined,
} from "@ant-design/icons";
import {
  getProductById,
  updateProduct,
  createProductVariant,
  updateProductVariant,
  createImageProduct,
  setVariantStatus,
  adjustVariantStock,
} from "../../api/productApi";

const ProductDetailPages: React.FC = () => {
  // 🆔 Lấy ID sản phẩm từ URL
  const id = window.location.pathname.split("/").pop();

  const [product, setProduct] = useState<any | null>(null);
  const [variants, setVariants] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingVariant, setEditingVariant] = useState<any | null>(null);
  const [form] = Form.useForm();
  const [messageApi, contextHolder] = message.useMessage();
  const [saleEnabled, setSaleEnabled] = useState(false);
  const [salePriceInput, setSalePriceInput] = useState<number | null>(null);
  const [savingSale, setSavingSale] = useState(false);

  // -------------------------------
  // 📦 Lấy chi tiết sản phẩm theo ID
  // -------------------------------
  const fetchProductDetail = async () => {
    try {
      setLoading(true);
      if (!id) throw new Error("Thiếu ID sản phẩm");

      const res = await getProductById(Number(id));
      const data = res.data?.data || res.data;

      setProduct(data);
      setVariants(data?.variants || data?.product_variants || []);
      const existingSale =
        data?.sale_price_vnd !== null &&
        data?.sale_price_vnd !== undefined &&
        Number(data.sale_price_vnd) > 0
          ? Number(data.sale_price_vnd)
          : null;
      setSaleEnabled(existingSale !== null);
      setSalePriceInput(existingSale);
    } catch (err) {
      console.error(err);
      messageApi.error("Không thể tải chi tiết sản phẩm!");
    } finally {
      setLoading(false);
    }
  };

  const handleToggleSaleSwitch = async (checked: boolean) => {
    if (!product) return;
    const basePrice = Number(product.base_price_vnd ?? product.price ?? 0);
    setSaleEnabled(checked);
    if (checked) {
      if (!salePriceInput || salePriceInput >= basePrice) {
        setSalePriceInput(Math.max(1000, Math.round((basePrice * 0.8) / 1000) * 1000));
      }
      return;
    }
    // Tắt công tắc → xóa giá ưu đãi, giữ nguyên giá gốc
    if (product.sale_price_vnd !== null && product.sale_price_vnd !== undefined) {
      try {
        setSavingSale(true);
        await updateProduct({ sale_price_vnd: null }, Number(product.id));
        messageApi.success("Đã tắt giá ưu đãi — sản phẩm trở về giá gốc");
        setSalePriceInput(null);
        await fetchProductDetail();
      } catch (err: any) {
        messageApi.error(
          err?.response?.data?.detail || "Không thể tắt giá ưu đãi!"
        );
        setSaleEnabled(true);
      } finally {
        setSavingSale(false);
      }
    } else {
      setSalePriceInput(null);
    }
  };

  const handleSaveSalePrice = async () => {
    if (!product) return;
    const basePrice = Number(product.base_price_vnd ?? product.price ?? 0);
    if (!salePriceInput || salePriceInput <= 0) {
      messageApi.warning("Vui lòng nhập giá ưu đãi hợp lệ (> 0)");
      return;
    }
    if (salePriceInput >= basePrice) {
      messageApi.warning(
        `Giá ưu đãi phải nhỏ hơn giá gốc (${basePrice.toLocaleString("vi-VN")} ₫)`
      );
      return;
    }
    try {
      setSavingSale(true);
      await updateProduct({ sale_price_vnd: salePriceInput }, Number(product.id));
      messageApi.success(
        `Đã áp dụng giá ưu đãi ${salePriceInput.toLocaleString("vi-VN")} ₫ (giữ nguyên giá gốc ${basePrice.toLocaleString("vi-VN")} ₫)`
      );
      await fetchProductDetail();
    } catch (err: any) {
      messageApi.error(
        err?.response?.data?.detail || "Không thể lưu giá ưu đãi!"
      );
    } finally {
      setSavingSale(false);
    }
  };

  useEffect(() => {
    if (id) fetchProductDetail();
  }, [id]);

  // --------------------------------
  // 💾 Thêm / Sửa biến thể & Điều chỉnh tồn kho thực tế qua Inventory Service
  // --------------------------------
  const handleSubmitVariant = async () => {
    try {
      const values = await form.validateFields();
      const targetStock = Number(values.stock ?? 0);
      const catalogPayload = {
        product_id: Number(id),
        sku: values.sku,
        size: values.size,
        color: values.color,
      };

      if (editingVariant) {
        await updateProductVariant(
          { size: values.size, color: values.color, sku: values.sku },
          editingVariant.id
        );
        const currentOnHand = Number(
          editingVariant.on_hand_qty ??
            editingVariant.on_hand ??
            editingVariant.stock ??
            editingVariant.available_qty ??
            0
        );
        const delta = targetStock - currentOnHand;
        if (Number.isSafeInteger(delta) && delta !== 0) {
          await adjustVariantStock(editingVariant.id, delta, "Admin variant stock update");
        }
        messageApi.success("Cập nhật biến thể và tồn kho thành công!");
      } else {
        const createdRes = await createProductVariant(catalogPayload);
        const createdVariant = createdRes?.data?.data ?? createdRes?.data;
        const newVariantId = Number(createdVariant?.id);
        if (
          Number.isSafeInteger(newVariantId) &&
          newVariantId > 0 &&
          Number.isSafeInteger(targetStock) &&
          targetStock > 0
        ) {
          await adjustVariantStock(
            newVariantId,
            targetStock,
            "Initial stock on variant creation"
          ).catch(() => undefined);
        }
        messageApi.success("Thêm biến thể thành công!");
      }

      setIsModalOpen(false);
      form.resetFields();
      fetchProductDetail();
    } catch (err: any) {
      console.error(err);
      messageApi.error(err?.response?.data?.detail || err?.response?.data?.message || "Lỗi khi lưu biến thể!");
    }
  };

  // --------------------------------
  // 🗑️ Vô hiệu hóa biến thể (Catalog Variant Status)
  // --------------------------------
  const handleDeleteVariant = async (variantId: number) => {
    Modal.confirm({
      title: "Xác nhận vô hiệu hóa biến thể?",
      okText: "Vô hiệu hóa",
      cancelText: "Hủy",
      okButtonProps: { danger: true },
      onOk: async () => {
        try {
          await setVariantStatus(variantId, "DISABLED");
          messageApi.success("Đã vô hiệu hóa biến thể thành công!");
          fetchProductDetail();
        } catch (err: any) {
          messageApi.error(err?.response?.data?.detail || "Lỗi khi vô hiệu hóa biến thể!");
        }
      },
    });
  };

  // --------------------------------
  // 📤 Upload ảnh sản phẩm
  // --------------------------------
  const handleUpload = async ({ file }: any) => {
    if (!file) return;
    try {
      await createImageProduct(file, Number(id), "Ảnh sản phẩm");
      messageApi.success("Tải ảnh lên thành công!");
      fetchProductDetail();
    } catch (error) {
      console.error(error);
      messageApi.error("Lỗi khi tải ảnh lên!");
    }
  };

  // ⚙️ Cột bảng Variant với mô hình kiểm soát tồn kho đa trạng thái
  const variantColumns = [
    { title: "Size", dataIndex: "size", render: (s: string) => <b>EU {s}</b> },
    { title: "Màu sắc", dataIndex: "color" },
    { title: "SKU", dataIndex: "sku", render: (sku: string) => <code className="text-xs bg-gray-100 px-1.5 py-0.5 rounded">{sku || "N/A"}</code> },
    {
      title: "Tồn kho thực tế (On-hand)",
      key: "on_hand",
      render: (_: any, record: any) => {
        const onHand = Number(record?.on_hand_qty ?? record?.on_hand ?? record?.stock ?? 0);
        return <span className="font-mono font-bold text-gray-800">{onHand}</span>;
      },
    },
    {
      title: "Đang giữ chỗ (Reserved)",
      key: "reserved",
      render: (_: any, record: any) => {
        const reserved = Number(record?.reserved_qty ?? record?.reserved ?? 0);
        return (
          <Tag color={reserved > 0 ? "orange" : "default"}>
            {reserved > 0 ? `+${reserved} đơn` : "0"}
          </Tag>
        );
      },
    },
    {
      title: "Khả dụng bán (Available)",
      key: "available",
      render: (_: any, record: any) => {
        const onHand = Number(record?.on_hand_qty ?? record?.on_hand ?? record?.stock ?? 0);
        const reserved = Number(record?.reserved_qty ?? record?.reserved ?? 0);
        const available =
          record?.available_qty !== undefined || record?.available !== undefined
            ? Number(record.available_qty ?? record.available)
            : record?.on_hand_qty !== undefined || record?.on_hand !== undefined
              ? Math.max(0, onHand - reserved)
              : Number(record?.stock ?? 0);
        const color = available > 5 ? "green" : available > 0 ? "warning" : "error";
        return (
          <Tag color={color} style={{ fontWeight: 700 }}>
            {available > 0 ? `${available} sản phẩm` : "Hết hàng"}
          </Tag>
        );
      },
    },
    {
      title: "Hành động",
      render: (_: any, record: any) => (
        <Space>
          <Button
            icon={<EditOutlined />}
            onClick={() => {
              setEditingVariant(record);
              form.setFieldsValue({
                ...record,
                stock: Number(
                  record?.on_hand_qty ??
                    record?.on_hand ??
                    record?.stock ??
                    record?.available_qty ??
                    0
                ),
              });
              setIsModalOpen(true);
            }}
          />
          <Button
            danger
            icon={<DeleteOutlined />}
            onClick={() => handleDeleteVariant(record.id)}
          />
        </Space>
      ),
    },
  ];

  const productImages = (product?.images?.length ? product.images : product?.product_images) || [];

  if (loading)
    return (
      <div className="flex justify-center items-center h-[70vh]">
        <Spin size="large" />
      </div>
    );

  return (
    <div style={{ padding: 24 }}>
      {contextHolder}

      {/* 🔙 Header */}
      <Space style={{ marginBottom: 16 }}>
        <Button
          icon={<ArrowLeftOutlined />}
          onClick={() => window.history.back()}
        >
          Quay lại
        </Button>
        <h2 style={{ fontWeight: "bold", margin: 0 }}>Chi tiết sản phẩm</h2>
      </Space>

      {/* 🧾 Thông tin sản phẩm */}
      {product && (
        <Card style={{ marginBottom: 24 }}>
          <p>
            <b>Tên sản phẩm:</b> {product.name}
          </p>
          <div style={{ margin: "12px 0", padding: "12px 16px", background: "#fafafa", borderRadius: 10, border: "1px solid #f0f0f0" }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 12 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                <b>Giá gốc:</b>
                <span
                  style={{
                    fontSize: 16,
                    fontWeight: 700,
                    textDecoration: saleEnabled ? "line-through" : "none",
                    color: saleEnabled ? "#9ca3af" : "#111827",
                  }}
                >
                  {Number(product.base_price_vnd ?? product.price ?? 0).toLocaleString("vi-VN")} ₫
                </span>
                {saleEnabled && salePriceInput && salePriceInput < Number(product.base_price_vnd ?? product.price ?? 0) && (
                  <>
                    <span style={{ fontSize: 18, fontWeight: 800, color: "#dc2626" }}>
                      {Number(salePriceInput).toLocaleString("vi-VN")} ₫
                    </span>
                    <Tag color="red" style={{ fontWeight: 700 }}>
                      -{Math.round((1 - salePriceInput / Number(product.base_price_vnd ?? product.price ?? 1)) * 100)}%
                    </Tag>
                  </>
                )}
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <span style={{ fontSize: 13, fontWeight: 600 }}>Áp dụng giá ưu đãi (Xả kho):</span>
                <Switch
                  checked={saleEnabled}
                  loading={savingSale}
                  onChange={handleToggleSaleSwitch}
                  checkedChildren="BẬT"
                  unCheckedChildren="TẮT"
                />
              </div>
            </div>

            {saleEnabled && (
              <div style={{ display: "flex", alignItems: "center", gap: 10, marginTop: 12, flexWrap: "wrap" }}>
                <span style={{ fontSize: 13, fontWeight: 600 }}>Nhập giá ưu đãi (₫):</span>
                <InputNumber
                  min={1000}
                  step={50000}
                  value={salePriceInput}
                  onChange={(v) => setSalePriceInput(v ? Number(v) : null)}
                  formatter={(value) => `${value}`.replace(/\B(?=(\d{3})+(?!\d))/g, ",")}
                  parser={(value) => Number((value || "").replace(/,/g, ""))}
                  style={{ width: 190 }}
                  placeholder="Nhập giá ưu đãi..."
                />
                <Button
                  type="primary"
                  danger
                  loading={savingSale}
                  onClick={handleSaveSalePrice}
                >
                  Lưu giá ưu đãi
                </Button>
                <span style={{ fontSize: 12, color: "#6b7280" }}>
                  (Giá gốc vẫn được giữ nguyên — gạt tắt công tắc sẽ tự khôi phục giá gốc)
                </span>
              </div>
            )}
          </div>
          <p>
            <b>Thương hiệu:</b> {product.brand}
          </p>
          <p>
            <b>Giới tính:</b> {product.gender}
          </p>
        </Card>
      )}

      {/* 📦 Biến thể */}
      <Card
        title="Biến thể sản phẩm (Product Variants)"
        extra={
          <Button
            type="primary"
            icon={<PlusOutlined />}
            onClick={() => {
              setEditingVariant(null);
              form.resetFields();
              setIsModalOpen(true);
            }}
          >
            Thêm biến thể
          </Button>
        }
      >
        <Alert
          type="info"
          showIcon
          message="Mô hình kiểm soát tồn kho đa trạng thái"
          description="Tồn kho thực tế (On-hand) trừ đi số lượng đang được giữ chỗ trong các phiên checkout (Reserved) sẽ ra số lượng khả dụng thực tế cho khách đặt hàng (Available)."
          style={{ marginBottom: 16 }}
        />
        <Table
          rowKey="id"
          columns={variantColumns}
          dataSource={variants}
          pagination={{ pageSize: 5 }}
        />
      </Card>

      {/* 🖼️ Hình ảnh sản phẩm */}
      <Card
        title="Hình ảnh sản phẩm (Product Images)"
        style={{ marginTop: 24 }}
        extra={
          <Upload
            name="file"
            accept="image/*"
            showUploadList={false}
            customRequest={handleUpload}
          >
            <Button type="primary" icon={<UploadOutlined />}>
              Upload ảnh
            </Button>
          </Upload>
        }
      >
        <Space wrap>
          {productImages.length ? (
            productImages.map((img: any) => (
              <img
                key={img.id}
                src={img.image_url}
                alt={img.alt_text || "Ảnh sản phẩm"}
                style={{
                  width: 120,
                  height: 120,
                  borderRadius: 8,
                  objectFit: "cover",
                  border: "1px solid #eee",
                }}
              />
            ))
          ) : (
            <p>🚧 Sản phẩm chưa có hình ảnh.</p>
          )}
        </Space>
      </Card>

      {/* 🪟 Modal thêm/sửa Variant */}
      <Modal
        title={editingVariant ? "Chỉnh sửa biến thể" : "Thêm biến thể mới"}
        open={isModalOpen}
        onCancel={() => setIsModalOpen(false)}
        onOk={handleSubmitVariant}
        okText="Lưu"
        confirmLoading={loading}
      >
        <Form layout="vertical" form={form}>
          <Form.Item
            label="Size"
            name="size"
            rules={[{ required: true, message: "Vui lòng nhập size!" }]}
          >
            <Input placeholder="VD: 40, 41, S, M..." />
          </Form.Item>

          <Form.Item
            label="Màu sắc"
            name="color"
            rules={[{ required: true, message: "Vui lòng nhập màu sắc!" }]}
          >
            <Input placeholder="VD: Đen, Trắng, Đỏ..." />
          </Form.Item>

          <Form.Item label="Tồn kho" name="stock">
            <InputNumber min={0} style={{ width: "100%" }} />
          </Form.Item>

          <Form.Item label="SKU" name="sku">
            <Input placeholder="VD: PROD1-S-RED" />
          </Form.Item>
        </Form>
      </Modal>
    </div>
  );
};

export default ProductDetailPages;
