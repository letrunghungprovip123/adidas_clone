import { test, expect } from "@playwright/test";
import {
  ADMIN_EMAIL,
  ADMIN_PASSWORD,
  ADMIN_URL,
  API_GATEWAY_URL,
  attachPageDiagnostics,
  ensureProductHasStock,
  loginAdminViaApi,
  registerAndLoginMember,
} from "./helpers/auth.helper";

test.describe("Luồng 06: Admin OMS Full Operations (/signin Guard, /orders, /orders/:id, /products, /products/:id, /discount, /reviews, /returns Reject, /users, /profile & 404)", () => {
  test.setTimeout(120_000);

  test("Kiểm thử toàn diện 12 màn hình Admin OMS: Phân quyền RBAC -> Đơn hàng -> Sản phẩm & Kho SKU -> Mã giảm giá -> Kiểm duyệt Review -> Từ chối RMA -> Người dùng & Hồ sơ Admin", async ({
    browser,
  }) => {
    const { variantId, unitPrice } = await ensureProductHasStock(1);
    const admin = await loginAdminViaApi();
    const normalMember = await registerAndLoginMember();

    // Chuẩn bị 1 đánh giá (Review) từ Member để Admin kiểm duyệt tại /reviews
    const uniqueReviewText = `Admin Moderation E2E Review ${Date.now()}`;
    await fetch(`${API_GATEWAY_URL}/reviews`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${normalMember.accessToken}`,
      },
      body: JSON.stringify({
        product_id: 1,
        rating: 5,
        comment: uniqueReviewText,
      }),
    });

    // Chuẩn bị 1 đơn hàng DELIVERED + Yêu cầu đổi trả RMA (REQUESTED) để test nhánh Admin Từ chối (REJECTED) tại /returns
    const rmaGuestEmail = `guest.reject.rma.${Date.now()}@example.com`;
    const orderRes = await fetch(
      `${API_GATEWAY_URL}/api/v1/orders/guest-checkout`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": `e2e-admin-reject-order-${Date.now()}`,
        },
        body: JSON.stringify({
          contact_email: rmaGuestEmail,
          payment_method: "COD",
          shipping_fee: 0,
          shipping_address: {
            receiver_name: "Khach Test Reject RMA",
            phone: "0977889900",
            address_line: "202 Điện Biên Phủ",
            ward: "Phường Võ Thị Sáu",
            district: "Quận 3",
            city: "Hồ Chí Minh",
            province: "Hồ Chí Minh",
          },
          items: [{ variant_id: variantId, quantity: 1, price: unitPrice }],
        }),
      }
    );
    expect(orderRes.ok).toBeTruthy();
    const orderJson = (await orderRes.json()) as any;
    const createdOrder = orderJson?.data || orderJson;
    const rmaOrderId = Number(createdOrder?.id);
    expect(rmaOrderId).toBeGreaterThan(0);
    const firstOrderItemId = Number(
      createdOrder?.items?.[0]?.id ??
        createdOrder?.order_items?.[0]?.id ??
        1
    );

    // Chuyển đơn hàng sang DELIVERED để gửi yêu cầu RMA
    for (const st of ["PACKED", "SHIPPED", "DELIVERED"]) {
      await fetch(`${API_GATEWAY_URL}/orders/${rmaOrderId}/status`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${admin.accessToken}`,
        },
        body: JSON.stringify({ status: st, notes: `Auto ${st}` }),
      });
    }

    const rmaRes = await fetch(
      `${API_GATEWAY_URL}/api/v1/orders/${rmaOrderId}/guest-returns`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": `e2e-admin-reject-rma-${Date.now()}`,
        },
        body: JSON.stringify({
          email_or_phone: rmaGuestEmail,
          reason_code: "CHANGED_MIND",
          reason_detail: "Khách đổi ý muốn trả hàng sau khi đã cắt tag sử dụng",
          refund_method: "BANK_TRANSFER",
          bank_info: {
            bank_name: "Vietcombank",
            account_number: "0071009988776",
            account_holder: "KHACH TEST REJECT RMA",
          },
          items: [
            {
              order_item_id: firstOrderItemId,
              variant_id: variantId,
              quantity: 1,
            },
          ],
        }),
      }
    );
    expect(rmaRes.ok).toBeTruthy();
    const rmaJson = (await rmaRes.json()) as any;
    const rejectRmaCode = String(
      rmaJson?.data?.rma_code ?? rmaJson?.rma_code ?? ""
    );
    expect(rejectRmaCode).toMatch(/^RMA-/);

    const context = await browser.newContext({
      viewport: { width: 1536, height: 960 },
    });
    const page = await context.newPage();
    const pageErrors = attachPageDiagnostics(page, "06-admin-full-operations");

    // =========================================================================
    // BƯỚC 1: ADMIN PRIVATE ROUTE GUARD & TRANG ĐĂNG NHẬP (/signin)
    // =========================================================================
    await page.goto(`${ADMIN_URL}/orders`, { waitUntil: "domcontentloaded" });
    await expect(page.getByText(/Access Denied/i).first()).toBeVisible({
      timeout: 15_000,
    });
    await page.getByRole("button", { name: /Đăng nhập ngay/i }).click();
    await page.waitForURL(/\/signin/, { timeout: 15_000 });

    // Thử đăng nhập bằng tài khoản Customer thường -> Bị từ chối quyền Admin
    await page.getByPlaceholder("info@gmail.com").fill(normalMember.email);
    await page
      .getByPlaceholder("Enter your password")
      .fill(normalMember.password);
    await page.getByRole("button", { name: /Sign in$/i }).click();
    await expect(
      page.getByText(/Bạn không có quyền admin!/i).first()
    ).toBeVisible({ timeout: 15_000 });

    // Đăng nhập bằng tài khoản Admin thật
    await page.getByPlaceholder("info@gmail.com").fill(ADMIN_EMAIL);
    await page.getByPlaceholder("Enter your password").fill(ADMIN_PASSWORD);
    await page.getByRole("button", { name: /Sign in$/i }).click();

    await page.waitForURL(`${ADMIN_URL}/`, { timeout: 20_000 });
    await expect(
      page.getByRole("heading", { name: /Trung Tâm Điều Hành Kinh Doanh/i })
    ).toBeVisible({ timeout: 15_000 });

    // =========================================================================
    // BƯỚC 2: QUẢN LÝ ĐƠN HÀNG (/orders) & CHI TIẾT ĐƠN HÀNG (/orders/:id)
    // =========================================================================
    await page.goto(`${ADMIN_URL}/orders`, { waitUntil: "domcontentloaded" });
    await expect(
      page.getByRole("heading", { name: /QUẢN LÝ ĐƠN HÀNG & VẬN CHUYỂN/i })
    ).toBeVisible({ timeout: 15_000 });

    // Chuyển qua lại các tab trạng thái đơn hàng
    await page.getByRole("tab", { name: /Giao thành công/i }).first().click();
    await page.getByRole("tab", { name: /Tất cả/i }).first().click();

    // Mở trang chi tiết đơn hàng /orders/:id
    await page.goto(`${ADMIN_URL}/orders/${rmaOrderId}`, {
      waitUntil: "domcontentloaded",
    });
    await expect(
      page.getByRole("heading", {
        name: new RegExp(`ĐƠN HÀNG #AD-${rmaOrderId}`, "i"),
      })
    ).toBeVisible({ timeout: 15_000 });

    // Mở Modal "Cập nhật thủ công" rồi đóng lại
    const manualStatusBtn = page.getByRole("button", {
      name: /Cập nhật thủ công/i,
    });
    await expect(manualStatusBtn).toBeVisible();
    await manualStatusBtn.click();
    const closeStatusModalBtn = page.locator(".ant-modal-close").first();
    await expect(closeStatusModalBtn).toBeVisible({ timeout: 10_000 });
    await closeStatusModalBtn.click();

    // =========================================================================
    // BƯỚC 3: QUẢN LÝ SẢN PHẨM (/products) & BIẾN THỂ KHO SKU (/products/1)
    // =========================================================================
    await page.goto(`${ADMIN_URL}/products`, { waitUntil: "domcontentloaded" });
    await expect(
      page.getByRole("heading", { name: /QUẢN LÝ SẢN PHẨM & DANH MỤC/i })
    ).toBeVisible({ timeout: 15_000 });

    // Mở Modal Thêm Sản Phẩm Mới và tạo 1 sản phẩm
    await page.getByRole("button", { name: /Thêm Sản Phẩm/i }).click();
    const productModal = page.locator(".ant-modal-content").filter({
      hasText: /Thêm sản phẩm mới/i,
    });
    await expect(productModal).toBeVisible({ timeout: 10_000 });

    const newProdSuffix = Date.now().toString().slice(-6);
    const newProdName = `Nike Air Max E2E ${newProdSuffix}`;
    await productModal
      .getByPlaceholder("VD: Nike Air Zoom Pegasus 40")
      .fill(newProdName);
    await productModal
      .getByPlaceholder("VD: nike-air-zoom-pegasus-40")
      .fill(`nike-air-max-e2e-${newProdSuffix}`);

    // Chọn Danh mục đầu tiên trong Select
    const categorySelect = productModal.locator(".ant-select").first();
    await categorySelect.click();
    await page.locator(".ant-select-item-option").first().click();

    // Nhập Giá niêm yết
    const priceInput = productModal.locator(".ant-input-number-input").first();
    await priceInput.fill("3500000");

    // Chọn Thương hiệu
    const brandSelect = productModal.locator(".ant-select").nth(1);
    await brandSelect.click();
    await page.locator(".ant-select-item-option").last().click();

    await productModal.getByRole("button", { name: /Lưu dữ liệu/i }).click();
    await expect(
      page.getByText(/Thêm sản phẩm mới thành công!/i).first()
    ).toBeVisible({ timeout: 15_000 });

    // Mở trang chi tiết sản phẩm & tồn kho biến thể /products/1
    await page.goto(`${ADMIN_URL}/products/1`, {
      waitUntil: "domcontentloaded",
    });
    await expect(
      page.getByRole("heading", { name: /Chi tiết sản phẩm/i })
    ).toBeVisible({
      timeout: 15_000,
    });
    await expect(
      page.getByText(/Biến thể sản phẩm \(Product Variants\)/i)
    ).toBeVisible();

    // Mở Modal chỉnh sửa biến thể & tồn kho đầu tiên
    const editVariantBtn = page
      .locator("button")
      .filter({ has: page.locator(".anticon-edit") })
      .first();
    await expect(editVariantBtn).toBeVisible({ timeout: 10_000 });
    await editVariantBtn.click();

    const variantModal = page.locator(".ant-modal-content").filter({
      hasText: /Chỉnh sửa biến thể/i,
    });
    await expect(variantModal).toBeVisible({ timeout: 10_000 });
    await variantModal.getByRole("button", { name: /^Lưu$/i }).click();

    // =========================================================================
    // BƯỚC 4: QUẢN LÝ MÃ GIẢM GIÁ & VOUCHER (/discount)
    // =========================================================================
    await page.goto(`${ADMIN_URL}/discount`, { waitUntil: "domcontentloaded" });
    await expect(
      page.getByRole("heading", { name: /QUẢN LÝ MÃ GIẢM GIÁ & VOUCHER/i })
    ).toBeVisible({ timeout: 15_000 });

    const newVoucherCode = `NIKEUI${Date.now().toString().slice(-5)}`;
    await page.getByRole("button", { name: /Tạo Mã Voucher/i }).click();

    const discountModal = page.locator(".ant-modal-content").filter({
      hasText: /Tạo mã giảm giá mới/i,
    });
    await expect(discountModal).toBeVisible({ timeout: 10_000 });

    await discountModal.getByPlaceholder(/VD: NIKE10/i).fill(newVoucherCode);
    await discountModal
      .getByPlaceholder(/VD: Giảm 10% cho hội viên mới/i)
      .fill(`Khuyến mãi E2E UI ${newVoucherCode}`);
    await discountModal.getByPlaceholder(/10 hoặc 100000/i).fill("15");

    await discountModal.getByRole("button", { name: /Lưu dữ liệu/i }).click();
    await expect(
      page.getByText(/Tạo voucher khuyến mãi mới thành công!/i).first()
    ).toBeVisible({ timeout: 15_000 });

    // Tìm kiếm mã voucher vừa tạo trên bảng
    await page
      .getByPlaceholder(/Tìm theo mã voucher hoặc mô tả/i)
      .fill(newVoucherCode);
    await expect(page.getByText(newVoucherCode).first()).toBeVisible({
      timeout: 10_000,
    });

    // =========================================================================
    // BƯỚC 5: QUẢN LÝ ĐÁNH GIÁ & KIỂM DUYỆT REVIEW (/reviews)
    // =========================================================================
    await page.goto(`${ADMIN_URL}/reviews`, { waitUntil: "domcontentloaded" });
    await expect(
      page.getByRole("heading", {
        name: /QUẢN LÝ & KIỂM DUYỆT ĐÁNH GIÁ/i,
      })
    ).toBeVisible({ timeout: 15_000 });

    const reviewSearchInput = page.getByPlaceholder(
      /Tìm theo sản phẩm, khách, nhận xét/i
    );
    await reviewSearchInput.fill(uniqueReviewText);
    await expect(page.getByText(uniqueReviewText).first()).toBeVisible({
      timeout: 10_000,
    });

    // Bấm Switch để Ẩn đánh giá rồi Bật Hiển thị lại
    const reviewRowSwitch = page.locator("tbody tr .ant-switch").first();
    await expect(reviewRowSwitch).toBeVisible();
    await reviewRowSwitch.click();
    await expect(page.getByText(/Đã ẩn đánh giá/i).first()).toBeVisible({
      timeout: 10_000,
    });

    await reviewRowSwitch.click();
    await expect(
      page.getByText(/Đã duyệt hiển thị đánh giá/i).first()
    ).toBeVisible({ timeout: 10_000 });

    // =========================================================================
    // BƯỚC 6: QUẢN LÝ ĐỔI TRẢ RMA (/returns) - NHÁNH TỪ CHỐI HỒ SƠ (REJECTED)
    // =========================================================================
    await page.goto(`${ADMIN_URL}/returns`, { waitUntil: "domcontentloaded" });
    await expect(
      page.getByRole("heading", {
        name: /Đổi Trả & Hoàn Tiền Sau Giao \(RMA\)/i,
      })
    ).toBeVisible({ timeout: 15_000 });

    await page
      .getByPlaceholder(/Tìm theo mã RMA, mã đơn/i)
      .fill(rejectRmaCode);
    await expect(page.getByText(rejectRmaCode).first()).toBeVisible({
      timeout: 10_000,
    });

    await page
      .getByRole("button", { name: /Xử lý/i })
      .first()
      .click();

    const rmaDrawer = page.locator(".ant-drawer-content");
    await expect(rmaDrawer).toBeVisible({ timeout: 10_000 });

    // Bấm "Từ Chối Hồ Sơ" khi chưa nhập ghi chú (< 5 ký tự) -> Kiểm tra cảnh báo
    await rmaDrawer.getByRole("button", { name: /Từ Chối Hồ Sơ/i }).click();
    await expect(
      page.getByText(/Vui lòng nhập lý do từ chối/i).first()
    ).toBeVisible({ timeout: 10_000 });

    // Nhập lý do từ chối hợp lệ (>= 5 ký tự) rồi bấm "Từ Chối Hồ Sơ"
    await rmaDrawer
      .getByPlaceholder(/Nhập hướng dẫn gửi hàng hoàn hoặc lý do từ chối/i)
      .fill("Sản phẩm đã tháo tem mác và qua sử dụng ngoài điều kiện đổi trả");
    await rmaDrawer.getByRole("button", { name: /Từ Chối Hồ Sơ/i }).click();

    await expect(rmaDrawer.getByText(/Đã từ chối/i).first()).toBeVisible({
      timeout: 15_000,
    });

    // Đóng Drawer
    const closeDrawerBtn = rmaDrawer.locator(".ant-drawer-close").first();
    if (await closeDrawerBtn.isVisible()) {
      await closeDrawerBtn.click();
    }

    // =========================================================================
    // BƯỚC 7: QUẢN LÝ NGƯỜI DÙNG (/users), HỒ SƠ ADMIN (/profile) & TRANG 404
    // =========================================================================
    await page.goto(`${ADMIN_URL}/users`, { waitUntil: "domcontentloaded" });
    await expect(
      page.getByRole("heading", { name: /QUẢN LÝ NGƯỜI DÙNG & HỘI VIÊN/i })
    ).toBeVisible({ timeout: 15_000 });

    // Lọc tab Quản trị viên -> Khách hàng Nike Member -> Tất cả tài khoản
    await page.getByRole("tab", { name: /Quản trị viên/i }).first().click();
    await page
      .getByRole("tab", { name: /Khách hàng Nike Member/i })
      .first()
      .click();
    await page.getByRole("tab", { name: /Tất cả tài khoản/i }).first().click();

    // Hồ sơ Quản trị viên (/profile)
    await page.goto(`${ADMIN_URL}/profile`, { waitUntil: "domcontentloaded" });
    await expect(
      page.getByText(/Thông Tin Quản Trị Viên/i).first()
    ).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText(/GHN Express API/i)).toBeVisible();
    await expect(page.getByText(/Stripe Payment & Saga/i)).toBeVisible();

    await page.getByRole("button", { name: /Lưu thay đổi/i }).click();
    await expect(
      page.getByText(/Cập nhật thông tin quản trị viên thành công!/i).first()
    ).toBeVisible({ timeout: 15_000 });

    // Kiểm tra trang 404 NotFound trên Admin OMS
    await page.goto(`${ADMIN_URL}/duong-dan-admin-khong-ton-tai-404`, {
      waitUntil: "domcontentloaded",
    });
    await expect(page.getByText(/ERROR/i).first()).toBeVisible({
      timeout: 10_000,
    });
    await expect(
      page.getByRole("link", { name: /Back to Home Page/i })
    ).toBeVisible();

    expect(pageErrors).toEqual([]);
    await context.close();
  });
});
