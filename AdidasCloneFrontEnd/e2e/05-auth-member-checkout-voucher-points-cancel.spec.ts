import { test, expect } from "@playwright/test";
import {
  API_GATEWAY_URL,
  STOREFRONT_URL,
  attachPageDiagnostics,
  ensureProductHasStock,
  loginAdminViaApi,
} from "./helpers/auth.helper";

test.describe("Luồng 05: Route Guards, Auth Lifecycle (/signup, /signin, /forgot-password, /reset-password), Member Checkout (Address Modal + Voucher + Loyalty Points) & Order Cancel (Member + Guest)", () => {
  test.setTimeout(120_000);

  test("Kiểm thử Bảo vệ Route & 404 -> Đăng ký / Đăng nhập UI -> Member Checkout (Địa chỉ + Mã giảm giá + Điểm thưởng) -> Hủy đơn hàng Member & Guest Manual Lookup", async ({
    browser,
  }) => {
    const { variantId, unitPrice } = await ensureProductHasStock(1);
    const admin = await loginAdminViaApi();

    // Tạo mã giảm giá E2EPROMO... mới và ACTIVE cho phiên kiểm thử
    const promoCodeName = `E2EPROMO${Date.now().toString().slice(-6)}`;
    const promoCreateRes = await fetch(
      `${API_GATEWAY_URL}/api/v1/admin/promotions`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${admin.accessToken}`,
          "Idempotency-Key": `e2e-create-promo-${Date.now()}`,
        },
        body: JSON.stringify({
          code: promoCodeName,
          description: "Giảm 10% E2E Automated Test Voucher",
          discount_type: "PERCENT",
          percent_bps: 1000,
          usage_limit: 5000,
          per_customer_limit: 100,
          min_order_minor: 0,
          currency: "VND",
          starts_at: new Date(Date.now() - 86_400_000).toISOString(),
          ends_at: null,
          status: "ACTIVE",
          is_active: true,
        }),
      }
    );
    expect(promoCreateRes.ok).toBeTruthy();

    const context = await browser.newContext({
      viewport: { width: 1440, height: 900 },
    });
    const page = await context.newPage();
    const pageErrors = attachPageDiagnostics(page, "05-auth-member-checkout");

    // =========================================================================
    // BƯỚC 1: ROUTE GUARDS (ProtectedRoute, CheckoutGuardRoute) & 404 NOT FOUND
    // =========================================================================
    for (const protectedPath of [
      "/profile",
      "/wishlist",
      "/manage-address",
      "/order-history",
    ]) {
      await page.goto(`${STOREFRONT_URL}${protectedPath}`, {
        waitUntil: "domcontentloaded",
      });
      await page.waitForURL(/\/signin/, { timeout: 10_000 });
    }

    // Giỏ hàng rỗng vào /cart-checkout -> bị ProtectedCheckoutRoute đẩy về /
    await page.goto(`${STOREFRONT_URL}/cart-checkout`, {
      waitUntil: "domcontentloaded",
    });
    await page.waitForURL(`${STOREFRONT_URL}/`, { timeout: 10_000 });

    // Đường dẫn không tồn tại -> NotFoundPage 404
    await page.goto(`${STOREFRONT_URL}/trang-khong-ton-tai-404`, {
      waitUntil: "domcontentloaded",
    });
    await expect(page.getByText("404").first()).toBeVisible({
      timeout: 10_000,
    });
    await expect(
      page.getByText(/Trang bạn đang tìm kiếm không tồn tại/i).first()
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: /Quay về trang chủ/i })
    ).toBeVisible();

    // =========================================================================
    // BƯỚC 2: AUTH LIFECYCLE UI (/forgot-password, /verify-otp, /reset-password, /signup, /signin)
    // =========================================================================
    // 2.1. Kiểm tra /verify-otp khi chưa có otp_stage -> tự động redirect về /forgot-password
    await page.goto(`${STOREFRONT_URL}/verify-otp`, {
      waitUntil: "domcontentloaded",
    });
    await page.waitForURL(/\/forgot-password/, { timeout: 10_000 });

    // 2.2. Kiểm tra /forgot-password
    await expect(
      page.getByRole("heading", { name: /Forgot your password\?/i })
    ).toBeVisible({ timeout: 10_000 });
    await page
      .getByPlaceholder("Email address*")
      .fill("forgot.e2e@example.com");
    await page.getByRole("button", { name: /Send Reset Link/i }).click();
    await expect(
      page
        .getByText(/Liên kết đặt lại mật khẩu đã được gửi tới email của bạn!/i)
        .first()
    ).toBeVisible({ timeout: 15_000 });

    // Khi đã có otp_stage="sent", truy cập /verify-otp sẽ hiển thị màn hình nhập mã 6 chữ số
    await page.goto(`${STOREFRONT_URL}/verify-otp`, {
      waitUntil: "domcontentloaded",
    });
    await expect(
      page.getByRole("heading", { name: /Enter the 6-digit code/i })
    ).toBeVisible({ timeout: 10_000 });
    await expect(
      page.getByRole("button", { name: /Verify OTP/i })
    ).toBeVisible();

    // 2.3. Kiểm tra /reset-password?token=...
    await page.goto(
      `${STOREFRONT_URL}/reset-password?token=e2e_dummy_reset_token_1234567890123456`,
      { waitUntil: "domcontentloaded" }
    );
    await expect(
      page.getByRole("heading", { name: /Set a New Password/i })
    ).toBeVisible({ timeout: 10_000 });
    await expect(
      page.getByPlaceholder("New password (min 12 characters)*")
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: /Reset Password/i })
    ).toBeVisible();

    // 2.4. Đăng ký tài khoản mới trực tiếp trên giao diện /signup
    const uniqueSuffix = `${Date.now()}_${Math.floor(Math.random() * 1000)}`;
    const memberEmail = `e2e.ui.member.${uniqueSuffix}@example.com`;
    const memberPassword = `TestMember@${uniqueSuffix}`;

    await page.goto(`${STOREFRONT_URL}/signup`, {
      waitUntil: "domcontentloaded",
    });
    await expect(
      page.getByRole("heading", { name: /Become a Nike Member/i })
    ).toBeVisible({ timeout: 10_000 });

    await page.getByPlaceholder("Email address*").fill(memberEmail);
    await page.getByPlaceholder("Password*").fill(memberPassword);
    await expect(
      page.getByText(/Minimum of 12 characters/i)
    ).toBeVisible();
    await page.getByPlaceholder("First Name*").fill("Nguyen");
    await page.getByPlaceholder("Last Name*").fill("E2E Member");

    // Điền Date of Birth (Antd DatePicker)
    const dobInput = page.getByPlaceholder("Date of Birth*");
    await dobInput.click();
    await dobInput.fill("15/05/2000");
    await dobInput.press("Enter");

    // Chọn Gender* (Antd Select)
    const genderSelect = page
      .locator(".ant-select")
      .filter({ hasText: /Gender\*/i })
      .first();
    await genderSelect.click();
    await page
      .locator(".ant-select-item-option")
      .filter({ hasText: /^Male$/i })
      .first()
      .click();

    // Tích chọn đồng ý điều khoản (Terms Agreement checkbox thứ 2)
    await page.locator('input[type="checkbox"]').last().check();

    await page.getByRole("button", { name: /Join Us/i }).click();
    await page.waitForURL(/\/signin/, { timeout: 20_000 });

    // 2.5. Đăng nhập trực tiếp trên giao diện /signin
    await expect(
      page.getByRole("heading", {
        name: /Enter your email to join us or sign in\./i,
      })
    ).toBeVisible({ timeout: 10_000 });
    await page.getByPlaceholder("Email*").fill(memberEmail);
    await page.getByPlaceholder("Password*").fill(memberPassword);
    await page.getByRole("button", { name: /^Sign In$/i }).click();

    await page.waitForURL(`${STOREFRONT_URL}/`, { timeout: 20_000 });

    // Kiểm tra RedirectRoute: Đã đăng nhập mà vào /signin sẽ tự đẩy về /
    await page.goto(`${STOREFRONT_URL}/signin`, {
      waitUntil: "domcontentloaded",
    });
    await page.waitForURL(`${STOREFRONT_URL}/`, { timeout: 10_000 });

    // Lấy user_id của Member vừa đăng nhập để Admin cấp +30,000 điểm thưởng phục vụ test đổi điểm tại Checkout
    const memberToken = await page.evaluate(() => {
      const raw = localStorage.getItem("access_token") || "";
      return raw.replace(/^["']|["']$/g, "").trim();
    });
    const meRes = await fetch(`${API_GATEWAY_URL}/api/v1/auth/me`, {
      headers: { Authorization: `Bearer ${memberToken}` },
    });
    const meJson = (await meRes.json()) as any;
    const memberId = Number(
      meJson?.data?.account?.id ??
        meJson?.account?.id ??
        meJson?.data?.id ??
        meJson?.id ??
        0
    );

    if (memberId > 0) {
      await fetch(
        `${API_GATEWAY_URL}/api/v1/admin/users/${memberId}/loyalty/adjust`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${admin.accessToken}`,
          },
          body: JSON.stringify({
            delta_points: 30000,
            reason: "E2E Checkout Loyalty Redemption Seed",
          }),
        }
      );
    }

    // =========================================================================
    // BƯỚC 3: MEMBER UI CHECKOUT (/cart-checkout) - THÊM ĐỊA CHỈ + VOUCHER + ĐIỂM THƯỞNG
    // =========================================================================
    await page.goto(`${STOREFRONT_URL}/detail-product/1`, {
      waitUntil: "domcontentloaded",
    });
    const availableSizes = page.locator(
      "div.grid.grid-cols-3 button:not([disabled])"
    );
    await expect(availableSizes.first()).toBeVisible({ timeout: 15_000 });
    await availableSizes.first().click();
    await page.getByRole("button", { name: /Add To Bag/i }).click();

    const addedDialog = page.getByRole("dialog", {
      name: /Added to Bag Notification/i,
    });
    await expect(addedDialog).toBeVisible({ timeout: 10_000 });
    await addedDialog.getByRole("button", { name: /Checkout/i }).click();

    await page.waitForURL(/\/cart-checkout/, { timeout: 15_000 });

    // 3.1. Mở Modal thêm địa chỉ nhận hàng ngay tại trang Checkout
    const addAddrCheckoutBtn = page
      .getByRole("button", { name: /Thêm địa chỉ ngay|Thêm địa chỉ mới/i })
      .first();
    await expect(addAddrCheckoutBtn).toBeVisible({ timeout: 15_000 });
    await addAddrCheckoutBtn.click();

    await expect(
      page.getByRole("heading", { name: /Add Address/i })
    ).toBeVisible({ timeout: 10_000 });
    await page.getByPlaceholder("First Name *").fill("Member");
    await page.getByPlaceholder("Last Name *").fill("Checkout E2E");
    await page
      .getByPlaceholder("Apt/House Number, Street Name *")
      .fill("789 Đường Đồng Khởi");
    await page.getByPlaceholder("0945 653 677").fill("0988776655");

    // Đợi Ward dropdown load nếu cần
    await page.waitForTimeout(500);
    await page.getByRole("button", { name: /Save Address/i }).click();

    await expect(page.getByText(/789 Đường Đồng Khởi/i).first()).toBeVisible({
      timeout: 15_000,
    });
    await expect(page.getByText(/Đang chọn/i).first()).toBeVisible();

    // 3.2. Áp dụng Mã giảm giá (Promo Code) trên giao diện Checkout
    const promoInput = page.getByPlaceholder("Promo");
    await expect(promoInput).toBeVisible();

    // Thử nhập mã sai trước để kiểm tra thông báo lỗi
    await promoInput.fill("INVALID_PROMO_999");
    await page.getByRole("button", { name: "Apply", exact: true }).click();
    await expect(
      page.getByText(/không hợp lệ|Invalid|not found/i).first()
    ).toBeVisible({ timeout: 10_000 });

    // Nhập mã hợp lệ E2EPROMO10
    await promoInput.fill(promoCodeName);
    await page.getByRole("button", { name: "Apply", exact: true }).click();
    await expect(page.getByText(/Promo Discount/i).first()).toBeVisible({
      timeout: 10_000,
    });

    // 3.3. Áp dụng Điểm thưởng Nike Member (Loyalty Points) trên giao diện Checkout
    const useMaxPointsBtn = page
      .getByRole("button", { name: /Dùng tối đa/i })
      .first();
    if (await useMaxPointsBtn.isVisible()) {
      await useMaxPointsBtn.click();
      await expect(page.getByText(/Đang giảm -/i).first()).toBeVisible({
        timeout: 10_000,
      });
    }

    // 3.4. Đặt hàng COD -> Chuyển sang /order-success
    await page
      .getByRole("button", { name: /Thanh toán khi nhận hàng/i })
      .last()
      .click();

    await page.waitForURL(/\/order-success/, { timeout: 25_000 });
    await expect(
      page.getByRole("heading", { name: /Cảm ơn bạn đã đặt hàng!/i })
    ).toBeVisible({ timeout: 15_000 });

    // Mở Modal Xem trạng thái đơn hàng ngay trên /order-success rồi đóng lại
    const quickStatusBtn = page.getByRole("button", {
      name: /Xem trạng thái đơn hàng/i,
    });
    if (await quickStatusBtn.isVisible()) {
      await quickStatusBtn.click();
      await expect(
        page.getByText(/Tiến trình xử lý đơn hàng/i).first()
      ).toBeVisible({ timeout: 10_000 });
      const closeModalBtn = page
        .locator(".ant-modal-close")
        .first();
      if (await closeModalBtn.isVisible()) {
        await closeModalBtn.click();
      }
    }

    // =========================================================================
    // BƯỚC 4: LỊCH SỬ ĐƠN HÀNG (/order-history) & HỦY ĐƠN HÀNG MEMBER (/order-tracking/:id)
    // =========================================================================
    await page.goto(`${STOREFRONT_URL}/order-history`, {
      waitUntil: "domcontentloaded",
    });
    await expect(
      page.getByRole("heading", { name: /Đơn hàng của bạn/i })
    ).toBeVisible({ timeout: 15_000 });

    // Bấm "Theo dõi đơn hàng" trên đơn hàng vừa đặt
    const trackOrderBtn = page
      .getByRole("button", { name: /Theo dõi đơn hàng/i })
      .first();
    await expect(trackOrderBtn).toBeVisible({ timeout: 10_000 });
    await trackOrderBtn.click();

    await page.waitForURL(/\/order-tracking\/\d+/, { timeout: 15_000 });

    // Bấm nút "Hủy đơn hàng" -> Mở Modal Xác nhận hủy đơn hàng
    const cancelOrderBtn = page.getByRole("button", {
      name: /Hủy đơn hàng/i,
    });
    await expect(cancelOrderBtn).toBeVisible({ timeout: 15_000 });
    await cancelOrderBtn.click();

    await expect(
      page.getByText(/Xác nhận hủy đơn hàng/i).first()
    ).toBeVisible({ timeout: 10_000 });
    await page
      .getByRole("button", { name: /Xác nhận hủy đơn/i })
      .click();

    // Kiểm tra trạng thái đơn hàng chuyển sang "Đã hủy đơn hàng"
    await expect(page.getByText(/Đã hủy đơn hàng/i).first()).toBeVisible({
      timeout: 15_000,
    });

    // Quay lại /order-history kiểm tra tab "Đã hủy"
    await page.goto(`${STOREFRONT_URL}/order-history`, {
      waitUntil: "domcontentloaded",
    });
    const cancelledTabBtn = page
      .getByRole("button", { name: /Đã hủy/i })
      .first();
    if (await cancelledTabBtn.isVisible()) {
      await cancelledTabBtn.click();
      await expect(page.getByText(/Đã hủy/i).first()).toBeVisible();
    }

    // =========================================================================
    // BƯỚC 5: GUEST MANUAL ORDER LOOKUP (/order-tracking) & GUEST HỦY ĐƠN HÀNG
    // =========================================================================
    const guestEmail = `guest.lookup.${Date.now()}@example.com`;
    const guestOrderRes = await fetch(
      `${API_GATEWAY_URL}/api/v1/orders/guest-checkout`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": `e2e-guest-lookup-${Date.now()}`,
        },
        body: JSON.stringify({
          contact_email: guestEmail,
          payment_method: "COD",
          shipping_fee: 0,
          shipping_address: {
            receiver_name: "Guest Manual Lookup",
            phone: "0933445566",
            address_line: "101 Nguyễn Thị Minh Khai",
            ward: "Phường Bến Nghé",
            district: "Quận 1",
            city: "Hồ Chí Minh",
            province: "Hồ Chí Minh",
          },
          items: [
            {
              variant_id: variantId,
              quantity: 1,
              price: unitPrice,
            },
          ],
        }),
      }
    );
    expect(guestOrderRes.ok).toBeTruthy();
    const guestOrderJson = (await guestOrderRes.json()) as any;
    const guestOrderId = Number(
      guestOrderJson?.data?.id ?? guestOrderJson?.id
    );
    expect(guestOrderId).toBeGreaterThan(0);

    // Mở context Guest mới hoàn toàn (không có JWT token)
    const guestContext = await browser.newContext({
      viewport: { width: 1440, height: 900 },
    });
    const guestPage = await guestContext.newPage();
    const guestPageErrors = attachPageDiagnostics(
      guestPage,
      "05-guest-manual-lookup-cancel"
    );

    await guestPage.goto(`${STOREFRONT_URL}/order-tracking`, {
      waitUntil: "domcontentloaded",
    });
    await expect(
      guestPage.getByRole("heading", { name: /Tra cứu & Quản lý đơn hàng/i })
    ).toBeVisible({ timeout: 15_000 });

    await guestPage.locator("#nike-order-code").fill(`AD-${guestOrderId}`);
    await guestPage.locator("#nike-order-contact").fill(guestEmail);
    await guestPage
      .getByRole("button", { name: /Tra cứu đơn hàng/i })
      .click();

    await expect(
      guestPage.getByRole("heading", {
        name: new RegExp(`Đơn hàng #AD-${guestOrderId}`, "i"),
      })
    ).toBeVisible({ timeout: 15_000 });

    // Guest bấm Hủy đơn hàng
    const guestCancelBtn = guestPage.getByRole("button", {
      name: /Hủy đơn hàng/i,
    });
    await expect(guestCancelBtn).toBeVisible({ timeout: 10_000 });
    await guestCancelBtn.click();

    await guestPage
      .getByRole("button", { name: /Xác nhận hủy đơn/i })
      .click();

    await expect(
      guestPage.getByText(/Đã hủy đơn hàng/i).first()
    ).toBeVisible({ timeout: 15_000 });

    expect(pageErrors).toEqual([]);
    expect(guestPageErrors).toEqual([]);

    await guestContext.close();
    await context.close();
  });
});
