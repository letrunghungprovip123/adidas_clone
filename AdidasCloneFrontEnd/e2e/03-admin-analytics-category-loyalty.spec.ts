import { test, expect } from "@playwright/test";
import {
  ADMIN_URL,
  createAdminBrowserContext,
  attachPageDiagnostics,
} from "./helpers/auth.helper";

test.describe("E2E Flow 03: Admin Operations Suite (SQL Analytics Dashboard, Category CRUD & CSKH Loyalty Wallet)", () => {
  test("Admin filters SQL Analytics by time range -> Creates & toggles Category -> Adjusts Customer Loyalty Wallet with Audit Trail", async ({
    browser,
  }) => {
    const { context: adminContext } = await createAdminBrowserContext(browser);
    const adminPage = await adminContext.newPage();
    attachPageDiagnostics(adminPage, "Flow03:AdminOMS");

    // =========================================================================
    // 1. DASHBOARD SQL ANALYTICS (Home.tsx)
    // =========================================================================
    await adminPage.goto(`${ADMIN_URL}/`, { waitUntil: "domcontentloaded" });

    await expect(
      adminPage.getByText("Trung Tâm Điều Hành Kinh Doanh")
    ).toBeVisible();
    await expect(adminPage.getByText("Doanh Thu Thuần (Net)")).toBeVisible();
    await expect(
      adminPage.getByText("Cấu Trúc Tài Chính & Kênh Thanh Toán")
    ).toBeVisible();
    await expect(adminPage.getByText("Top 5 Sản Phẩm Bán Chạy")).toBeVisible();

    // Test Segmented Time-Range Pill transitions
    for (const label of ["7 Ngày", "90 Ngày", "Tất Cả", "30 Ngày"]) {
      const rangeBtn = adminPage.getByRole("button", {
        name: label,
        exact: true,
      });
      await rangeBtn.click();
      await expect(rangeBtn).toHaveClass(/bg-\[#111111\]/);
    }

    // =========================================================================
    // 2. CATEGORY MANAGEMENT (/categories)
    // =========================================================================
    await adminPage.goto(`${ADMIN_URL}/categories`, {
      waitUntil: "domcontentloaded",
    });

    await expect(
      adminPage.getByText("Quản Lý Danh Mục Sản Phẩm")
    ).toBeVisible();

    await adminPage
      .getByRole("button", { name: /Tạo Danh Mục Mới/i })
      .click();

    const suffix = Date.now().toString().slice(-5);
    const categoryName = `Giày Chạy Marathon ${suffix}`;
    const expectedSlug = `giay-chay-marathon-${suffix}`;

    const nameInput = adminPage.getByPlaceholder("VD: Giày Chạy Bộ Nam");
    await expect(nameInput).toBeVisible();
    await nameInput.fill(categoryName);

    // Verify Vietnamese-to-SEO-slug auto-generation
    await expect(
      adminPage.getByText(`/category/${expectedSlug}`)
    ).toBeVisible();

    await adminPage
      .getByPlaceholder(/Mô tả ngắn gọn về dòng sản phẩm/i)
      .fill("Danh mục tạo tự động bởi Playwright E2E Test");

    await adminPage
      .getByRole("button", { name: "Tạo Danh Mục", exact: true })
      .click();

    await adminPage
      .getByPlaceholder(/Tìm theo tên danh mục/i)
      .fill(categoryName);

    // Verify new category appears in table
    const catRow = adminPage.locator("tr", { hasText: categoryName }).first();
    await expect(catRow).toBeVisible({ timeout: 15_000 });
    await expect(catRow.getByText(`/category/${expectedSlug}`)).toBeVisible();

    // Toggle category to INACTIVE ("Ẩn") and back to ACTIVE ("Bật lại")
    const activePopconfirm = adminPage.locator(
      ".ant-popconfirm:not(.ant-popover-hidden)"
    );

    await catRow.getByRole("button", { name: /Ẩn/i }).click();
    await expect(
      activePopconfirm.getByText(/Ẩn danh mục/i)
    ).toBeVisible();
    await activePopconfirm
      .getByRole("button", { name: /Xác nhận/i })
      .click();
    await expect(catRow.getByText("Đã ẩn")).toBeVisible({ timeout: 10_000 });
    await expect(activePopconfirm).toHaveCount(0, { timeout: 10_000 });
    // Wait briefly for Ant Design rc-trigger zoom-leave transition to finish
    await adminPage.waitForTimeout(350);

    const enableBtn = catRow.getByRole("button", { name: /Bật lại/i });
    await expect(enableBtn).toBeVisible();
    await enableBtn.click();

    await expect(
      activePopconfirm.getByText(/Kích hoạt lại danh mục/i)
    ).toBeVisible({ timeout: 10_000 });
    await activePopconfirm
      .getByRole("button", { name: /Xác nhận/i })
      .click();
    await expect(catRow.getByText("Đang hoạt động")).toBeVisible({
      timeout: 10_000,
    });

    // =========================================================================
    // 3. NIKE MEMBER LOYALTY WALLET & CSKH AUDIT (/users)
    // =========================================================================
    await adminPage.goto(`${ADMIN_URL}/users`, {
      waitUntil: "domcontentloaded",
    });

    await expect(
      adminPage.getByText("QUẢN LÝ NGƯỜI DÙNG & HỘI VIÊN")
    ).toBeVisible();

    const walletBtn = adminPage
      .getByRole("button", { name: /Ví Điểm/i })
      .first();
    await expect(walletBtn).toBeVisible();
    await walletBtn.click();

    // Verify Nike Digital Pass card & CSKH Adjustment form inside Drawer
    await expect(adminPage.getByText("NIKE DIGITAL PASS")).toBeVisible();
    await expect(
      adminPage.getByText("Nghiệp Vụ Điều Chỉnh Điểm CSKH")
    ).toBeVisible();

    await adminPage.getByRole("button", { name: "+200", exact: true }).click();

    const auditNote = `Playwright E2E CSKH Audit #${suffix}`;
    await adminPage
      .getByPlaceholder(/Tri ân khách hàng thân thiết/i)
      .fill(auditNote);

    await adminPage
      .getByRole("button", { name: /Xác Nhận Cộng \+200 Điểm/i })
      .click();

    // Verify new immutable ledger entry appears immediately at top of ledger timeline
    await expect(adminPage.getByText(new RegExp(auditNote))).toBeVisible({
      timeout: 15_000,
    });

    await adminContext.close();
  });
});
