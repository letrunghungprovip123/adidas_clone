import { test, expect } from "@playwright/test";
import {
  STOREFRONT_URL,
  ADMIN_URL,
  createAdminBrowserContext,
  ensureProductOneInStock,
  attachPageDiagnostics,
} from "./helpers/auth.helper";

test.describe("E2E Flow 01: Guest Full Purchase, Fulfillment & 4-Service RMA Settlement Saga", () => {
  test("Guest buys shoes on Storefront -> Admin delivers order -> Guest submits RMA (Bank Transfer enforced) -> Admin runs 4-Service RMA Saga", async ({
    browser,
  }) => {
    await ensureProductOneInStock();

    const customerContext = await browser.newContext({
      viewport: { width: 1440, height: 900 },
    });
    const { context: adminContext } = await createAdminBrowserContext(browser);

    const customerPage = await customerContext.newPage();
    const adminPage = await adminContext.newPage();
    attachPageDiagnostics(customerPage, "Flow01:StorefrontGuest");
    attachPageDiagnostics(adminPage, "Flow01:AdminOMS");

    const uniquePhone = "0945653677";
    const uniqueEmail = `guest.e2e.${Date.now()}@nike.vn`;

    // =========================================================================
    // 1. CUSTOMER STOREFRONT: Select Size -> Add to Bag -> Guest COD Checkout
    // =========================================================================
    await customerPage.goto(`${STOREFRONT_URL}/detail-product/1`, {
      waitUntil: "domcontentloaded",
    });

    const inStockSizeBtn = customerPage
      .locator('button[title*="(Còn hàng)"]')
      .first();
    await expect(inStockSizeBtn).toBeVisible();
    await inStockSizeBtn.click();

    const addToBagBtn = customerPage.getByRole("button", {
      name: /Add To Bag/i,
    });
    await expect(addToBagBtn).toBeEnabled();
    await addToBagBtn.click();

    await customerPage.goto(`${STOREFRONT_URL}/cart-checkout`, {
      waitUntil: "domcontentloaded",
    });

    // Fill Guest Checkout Form
    await customerPage.getByPlaceholder("email@example.com").fill(uniqueEmail);
    await customerPage.getByPlaceholder("First Name *").fill("Minh");
    await customerPage.getByPlaceholder("Last Name *").fill("Nguyen E2E");
    await customerPage
      .getByPlaceholder("Apt/House Number, Street Name *")
      .fill("123 Nguyen Hue, Ben Nghe");
    await customerPage.getByPlaceholder("0945 653 677").fill(uniquePhone);

    // Wait for GHN shipping calculation to complete so layout settles before clicking Place Order
    await expect(
      customerPage.getByText("Giao hàng tiêu chuẩn (GHN Express)")
    ).toBeVisible({ timeout: 15_000 });

    const placeOrderBtn = customerPage
      .locator("button", { hasText: "Thanh toán khi nhận hàng" })
      .last();
    await expect(placeOrderBtn).toBeEnabled();
    await placeOrderBtn.scrollIntoViewIfNeeded();
    await placeOrderBtn.click();

    await customerPage.waitForURL(/\/order-success/, { timeout: 30_000 });
    await expect(
      customerPage.getByText(/Nike Member \/\/ Digital Pass/i)
    ).toBeVisible({ timeout: 15_000 });

    const createdOrderId = await customerPage.evaluate(() => {
      const raw = window.sessionStorage.getItem("lastSuccessOrder");
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      return parsed.order_id || parsed.id || null;
    });
    expect(createdOrderId).toBeTruthy();

    // =========================================================================
    // 2. ADMIN OMS: Advance Order from CONFIRMED -> PACKED -> SHIPPED -> DELIVERED
    // =========================================================================
    await adminPage.goto(`${ADMIN_URL}/orders/${createdOrderId}`, {
      waitUntil: "domcontentloaded",
    });

    await expect(
      adminPage.locator("h1", { hasText: new RegExp(`${createdOrderId}`) })
    ).toBeVisible();

    const packBtn = adminPage.getByRole("button", {
      name: /Xác nhận đóng gói \(PACKED\)/i,
    });
    if (await packBtn.isVisible()) {
      await packBtn.click();
      await expect(
        adminPage.getByRole("button", {
          name: /Bàn giao bưu tá GHN \(SHIPPED\)/i,
        })
      ).toBeVisible({ timeout: 15_000 });
    }

    const shipBtn = adminPage.getByRole("button", {
      name: /Bàn giao bưu tá GHN \(SHIPPED\)/i,
    });
    if (await shipBtn.isVisible()) {
      await shipBtn.click();
      await expect(
        adminPage.getByRole("button", {
          name: /Xác nhận giao thành công \(DELIVERED\)/i,
        })
      ).toBeVisible({ timeout: 15_000 });
    }

    const deliverBtn = adminPage.getByRole("button", {
      name: /Xác nhận giao thành công \(DELIVERED\)/i,
    });
    await expect(deliverBtn).toBeVisible();
    await deliverBtn.click();

    await expect(
      adminPage.getByText("Giao hàng thành công").first()
    ).toBeVisible({ timeout: 15_000 });

    // =========================================================================
    // 3. CUSTOMER STOREFRONT: Guest Order Tracking & Self-Service Return Wizard
    // =========================================================================
    await customerPage.goto(
      `${STOREFRONT_URL}/order-tracking/${createdOrderId}?phone=${uniquePhone}`,
      { waitUntil: "domcontentloaded" }
    );

    await expect(
      customerPage.getByText(/Chính Sách Đổi Trả & Hoàn Tiền Nike/i)
    ).toBeVisible();

    const openRmaBtn = customerPage.getByRole("button", {
      name: /Yêu Cầu Đổi \/ Trả Hàng & Hoàn Tiền/i,
    });
    await expect(openRmaBtn).toBeVisible();
    await openRmaBtn.click();

    // Verify Guest COD Refund Method Rule on DOM:
    // Loyalty Wallet must be locked ("Chỉ dành cho Member") and Bank Transfer selected
    await expect(
      customerPage.getByText("Chỉ dành cho Member")
    ).toBeVisible();

    // Choose DEFECTIVE reason (refunds full shipping fee)
    await customerPage
      .getByRole("button", { name: /Lỗi sản xuất \/ Hư hỏng/i })
      .click();

    await customerPage
      .getByPlaceholder(/Giày size 42 hơi chật mũi chân/i)
      .fill("Phát hiện lỗi keo ở phần đế giày khi mở hộp, yêu cầu hoàn tiền");

    // Fill Bank Info for Guest COD refund
    await customerPage.getByPlaceholder("VD: Vietcombank").fill("Vietcombank");
    await customerPage
      .getByPlaceholder("VD: 0071001234567")
      .fill("0071008889999");
    await customerPage
      .getByPlaceholder("VD: NGUYEN VAN A")
      .fill("MINH NGUYEN E2E");

    await customerPage
      .getByRole("button", { name: /Gửi Yêu Cầu Đổi Trả/i })
      .click();

    // Verify RMA Tracker appears immediately on Customer Order Tracking page
    await expect(customerPage.getByText("Chờ duyệt RMA")).toBeVisible({
      timeout: 15_000,
    });
    await expect(customerPage.getByText(/RMA-\d{8}-\d{4}/)).toBeVisible();

    // =========================================================================
    // 4. ADMIN OMS (/returns): Approve -> Receive -> Run 4-Service RMA Saga
    // =========================================================================
    await adminPage.goto(`${ADMIN_URL}/returns`, {
      waitUntil: "domcontentloaded",
    });

    const rmaRow = adminPage
      .locator("tr", { hasText: `#${createdOrderId}` })
      .first();
    await expect(rmaRow).toBeVisible();
    await expect(
      rmaRow.getByText("GUEST", { exact: true })
    ).toBeVisible();

    await rmaRow.getByRole("button", { name: /Xử lý/i }).click();

    // Step A: Approve RMA
    const approveBtn = adminPage.getByRole("button", {
      name: /Duyệt Yêu Cầu Đổi Trả/i,
    });
    await expect(approveBtn).toBeVisible();
    await approveBtn.click();

    // Step B: Confirm Warehouse Receipt
    const receiveBtn = adminPage.getByRole("button", {
      name: /Xác Nhận Kho Đã Nhận Hàng Hoàn/i,
    });
    await expect(receiveBtn).toBeVisible({ timeout: 15_000 });
    await receiveBtn.click();

    // Step C: Trigger 4-Service RMA Settlement Saga
    const settleBtn = adminPage.getByRole("button", {
      name: /Chốt Hoàn Tiền & Nhập Kho \(Kích Hoạt RMA Saga\)/i,
    });
    await expect(settleBtn).toBeVisible({ timeout: 15_000 });
    await settleBtn.click();

    const confirmPopBtn = adminPage
      .getByRole("button", {
        name: /Chạy Saga Ngay/i,
      })
      .last();
    await expect(confirmPopBtn).toBeVisible();
    await confirmPopBtn.click();

    // Verify all 3 Saga checkpoints turn DONE
    await expect(
      adminPage.getByText(/Đã hoàn tất toàn bộ 3 bước Saga/i)
    ).toBeVisible({ timeout: 20_000 });
    await expect(
      adminPage.getByText(/BANK-SETTLED-RMA-/).first()
    ).toBeVisible();

    // =========================================================================
    // 5. CUSTOMER STOREFRONT: Verify Completed Refunded Status & Reference
    // =========================================================================
    await customerPage.reload({ waitUntil: "domcontentloaded" });
    await expect(customerPage.getByText("Đã hoàn tiền").first()).toBeVisible();
    await expect(
      customerPage.getByText(/Mã tham chiếu hoàn tiền: BANK-SETTLED-RMA-/)
    ).toBeVisible();

    await customerContext.close();
    await adminContext.close();
  });
});
