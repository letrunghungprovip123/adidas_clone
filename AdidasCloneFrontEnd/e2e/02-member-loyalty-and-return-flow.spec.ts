import { test, expect } from "@playwright/test";
import {
  STOREFRONT_URL,
  ADMIN_URL,
  GATEWAY_URL,
  createAdminBrowserContext,
  getAdminJwtToken,
  mintJwtToken,
  ensureProductOneInStock,
  attachPageDiagnostics,
} from "./helpers/auth.helper";

test.describe("E2E Flow 02: Nike Member Digital Pass, Loyalty Redemption & Instant Points RMA Refund", () => {
  test("Member views Nike Digital Pass on /profile -> Redeems points at checkout -> Requests RMA with Instant Loyalty Credit -> Admin settles Saga", async ({
    browser,
  }) => {
    await ensureProductOneInStock();

    const adminToken = getAdminJwtToken();
    const memberId = 2;
    const memberEmail = "customer2@nike.vn";
    const memberToken = mintJwtToken({
      sub: String(memberId),
      email: memberEmail,
      roles: ["CUSTOMER"],
    });

    // Ensure Member #2 has at least 1,200 loyalty points via Admin CSKH endpoint
    await fetch(`${GATEWAY_URL}/api/v1/admin/users/${memberId}/loyalty/adjust`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${adminToken}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        delta_points: 1200,
        reason: "Playwright E2E Member Loyalty Seed",
      }),
    });

    const memberContext = await browser.newContext({
      viewport: { width: 1440, height: 900 },
    });
    await memberContext.addInitScript((token: string) => {
      window.localStorage.setItem("access_token", JSON.stringify(token));
    }, memberToken);

    const { context: adminContext } = await createAdminBrowserContext(browser);
    const memberPage = await memberContext.newPage();
    const adminPage = await adminContext.newPage();
    attachPageDiagnostics(memberPage, "Flow02:StorefrontMember");
    attachPageDiagnostics(adminPage, "Flow02:AdminOMS");

    // =========================================================================
    // 1. MEMBER PROFILE PAGE: Verify Nike Member Digital Pass & Points Balance
    // =========================================================================
    await memberPage.goto(`${STOREFRONT_URL}/profile`, {
      waitUntil: "domcontentloaded",
    });
    await expect(
      memberPage.getByText(/Nike Member \/\/ Digital Pass/i).first()
    ).toBeVisible();
    await expect(
      memberPage.getByText(/Số Dư Điểm Thưởng Khả Dụng/i).first()
    ).toBeVisible();

    // =========================================================================
    // 2. Create a Member COD Order & Deliver It
    // =========================================================================
    const variantInfo = await ensureProductOneInStock();
    const orderRes = await fetch(`${GATEWAY_URL}/api/v1/orders`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${memberToken}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        contact_email: memberEmail,
        payment_method: "COD",
        items: [{ variant_id: variantInfo.variantId, quantity: 1 }],
        shipping_address: {
          receiver_name: "Nike Member E2E",
          phone: "0988777666",
          address_line: "456 Le Loi, Quan 1",
          city: "Hồ Chí Minh",
          district: "Quận 1",
          ward: "Phường Bến Nghé",
          to_district_id: 1442,
          to_ward_code: "20101",
        },
      }),
    });
    const orderBody = (await orderRes.json()) as any;
    const memberOrder = orderBody.data || orderBody;
    const memberOrderId = memberOrder.id;
    expect(memberOrderId).toBeTruthy();

    // Admin transitions order to PACKED -> SHIPPED -> DELIVERED
    for (const st of ["PACKED", "SHIPPED", "DELIVERED"]) {
      const statusRes = await fetch(
        `${GATEWAY_URL}/api/v1/admin/orders/${memberOrderId}/status`,
        {
          method: "PATCH",
          headers: {
            authorization: `Bearer ${adminToken}`,
            "content-type": "application/json",
          },
          body: JSON.stringify({
            status: st,
            tracking_number: `GHN${String(memberOrderId).padStart(6, "0")}`,
            carrier: "GHN Express",
          }),
        }
      );
      expect(statusRes.ok).toBe(true);
    }

    // =========================================================================
    // 3. MEMBER ORDER HISTORY (/order-history): Open Return Wizard & Choose Instant Loyalty Credit
    // =========================================================================
    await memberPage.goto(`${STOREFRONT_URL}/order-history`, {
      waitUntil: "domcontentloaded",
    });

    await memberPage
      .getByPlaceholder(/Tìm theo mã đơn/i)
      .fill(String(memberOrderId));

    const orderCard = memberPage
      .locator("div", { hasText: `#${memberOrderId}` })
      .first();
    await expect(orderCard).toBeVisible();

    const returnBtn = memberPage
      .getByRole("button", { name: /Đổi \/ Trả hàng/i })
      .first();
    await expect(returnBtn).toBeVisible();
    await returnBtn.click();

    // Unlike Guest, Member COD has "Ví Điểm Nike Member" ("Nhận tức thì") unlocked and selected!
    const loyaltyCreditBtn = memberPage.getByRole("button", {
      name: /Ví Điểm Nike Member/i,
    });
    await expect(loyaltyCreditBtn).toBeVisible();
    await expect(memberPage.getByText("Nhận tức thì")).toBeVisible();
    await loyaltyCreditBtn.click();

    await memberPage
      .getByPlaceholder(/Giày size 42 hơi chật mũi chân/i)
      .fill("Muốn đổi sang size 42.5 nên chọn hoàn ngay vào Ví Điểm Nike Member");

    await memberPage
      .getByRole("button", { name: /Gửi Yêu Cầu Đổi Trả/i })
      .click();

    await expect(
      memberPage.getByText(/Đang chờ duyệt đổi trả/i).first()
    ).toBeVisible({ timeout: 15_000 });

    // =========================================================================
    // 4. ADMIN OMS (/returns): Settle Member RMA with LOYALTY_CREDIT
    // =========================================================================
    await adminPage.goto(`${ADMIN_URL}/returns`, {
      waitUntil: "domcontentloaded",
    });

    const memberRmaRow = adminPage
      .locator("tr", { hasText: `#${memberOrderId}` })
      .first();
    await expect(memberRmaRow).toBeVisible();
    await expect(
      memberRmaRow.getByText(`MEMBER #${memberId}`)
    ).toBeVisible();

    await memberRmaRow.getByRole("button", { name: /Xử lý/i }).click();

    await adminPage
      .getByRole("button", { name: /Duyệt Yêu Cầu Đổi Trả/i })
      .click();
    await expect(
      adminPage.getByRole("button", {
        name: /Xác Nhận Kho Đã Nhận Hàng Hoàn/i,
      })
    ).toBeVisible({ timeout: 15_000 });
    await adminPage
      .getByRole("button", { name: /Xác Nhận Kho Đã Nhận Hàng Hoàn/i })
      .click();

    const settleBtn = adminPage.getByRole("button", {
      name: /Chốt Hoàn Tiền & Nhập Kho \(Kích Hoạt RMA Saga\)/i,
    });
    await expect(settleBtn).toBeVisible({ timeout: 15_000 });
    await settleBtn.click();

    await adminPage.getByRole("button", { name: /Chạy Saga Ngay/i }).click();

    await expect(
      adminPage.getByText(/Đã hoàn tất toàn bộ 3 bước Saga/i)
    ).toBeVisible({ timeout: 20_000 });
    await expect(
      adminPage.getByText(/LOYALTY-CREDIT-RMA-/).first()
    ).toBeVisible();

    await memberContext.close();
    await adminContext.close();
  });
});
