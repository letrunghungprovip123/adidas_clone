import { test, expect } from "@playwright/test";
import {
  STOREFRONT_URL,
  attachPageDiagnostics,
  ensureProductHasStock,
  injectStorefrontMemberSession,
  registerAndLoginMember,
} from "./helpers/auth.helper";

test.describe("Luồng 04: Storefront Discovery, Filters, Cart, Wishlist, Reviews, Address Book & Profile", () => {
  test("Khám phá Trang chủ -> Bộ lọc /list-product -> Size Guide & Cart /cart-item -> Wishlist /wishlist -> Review -> Sổ địa chỉ /manage-address -> Hồ sơ /profile", async ({
    browser,
  }) => {
    await ensureProductHasStock(1);

    const context = await browser.newContext({
      viewport: { width: 1440, height: 900 },
    });
    const page = await context.newPage();
    const pageErrors = attachPageDiagnostics(page, "04-storefront-discovery");

    // =========================================================================
    // BƯỚC 1: TRANG CHỦ (/), MEGA-MENU FLYOUT & THANH TÌM KIẾM HEADER
    // =========================================================================
    await page.goto(`${STOREFRONT_URL}/`, { waitUntil: "domcontentloaded" });
    await expect(page.getByText(/JUST DO IT/i).first()).toBeVisible({
      timeout: 15_000,
    });
    await expect(
      page.getByRole("heading", { name: /Featured/i }).first()
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: /Shop by Icons/i }).first()
    ).toBeVisible();

    // Tương tác với ô tìm kiếm AutoComplete trên Header
    const searchInput = page.getByRole("textbox", { name: "Search" }).first();
    await expect(searchInput).toBeVisible();
    await searchInput.fill("Nike");
    await page.waitForTimeout(400);

    // Hover mở Mega-Menu "Men" trên MiddleHeader rồi bấm "New & Featured" sang /list-product
    const menNavBtn = page.getByRole("button", { name: "Men", exact: true });
    await menNavBtn.hover();
    await expect(page.getByText(/All Shoes/i).first()).toBeVisible({
      timeout: 5_000,
    });

    await page
      .getByRole("button", { name: "New & Featured", exact: true })
      .click();
    await page.waitForURL(/\/list-product/, { timeout: 15_000 });

    // =========================================================================
    // BƯỚC 2: TRANG DANH SÁCH SẢN PHẨM (/list-product) - SORT & FILTERS
    // =========================================================================
    await page.goto(`${STOREFRONT_URL}/list-product`, {
      waitUntil: "domcontentloaded",
    });

    await expect(
      page.getByRole("heading", { name: /Tất Cả Sản Phẩm Thể Thao/i }).first()
    ).toBeVisible({
      timeout: 15_000,
    });

    // Mở accordion "Brand" rồi lọc theo "Nike"
    const brandSectionBtn = page
      .getByRole("button", { name: "Brand", exact: true })
      .first();
    if (await brandSectionBtn.isVisible()) {
      await brandSectionBtn.click();
      await page.waitForTimeout(250);
      const nikeLabel = page
        .locator("label.ant-checkbox-wrapper")
        .filter({ hasText: /^Nike$/i })
        .first();
      if (await nikeLabel.isVisible()) {
        await nikeLabel.click();
        await page.waitForTimeout(300);
        await nikeLabel.click();
      }
    }

    // Sort dropdown interaction (<select>)
    const sortSelect = page.locator("select").first();
    if (await sortSelect.isVisible()) {
      await sortSelect.selectOption({ index: 1 });
      await page.waitForTimeout(250);
      await sortSelect.selectOption({ index: 0 });
    }

    // =========================================================================
    // BƯỚC 3: CHI TIẾT SẢN PHẨM (/detail-product/1) - SIZE GUIDE MODAL & ADD TO BAG FLYOUT
    // =========================================================================
    await page.goto(`${STOREFRONT_URL}/detail-product/1`, {
      waitUntil: "domcontentloaded",
    });
    await expect(
      page.getByRole("button", { name: /Add To Bag/i })
    ).toBeVisible({ timeout: 15_000 });

    // Mở Size Guide Modal
    const sizeGuideBtn = page
      .getByRole("button", { name: /Bảng quy đổi kích thước/i })
      .first();
    await expect(sizeGuideBtn).toBeVisible();
    await sizeGuideBtn.click();

    await expect(
      page.getByText(/Bảng Quy Đổi Kích Thước Giày Adidas/i)
    ).toBeVisible({ timeout: 10_000 });
    await page.getByRole("button", { name: /Nữ \(Women\)/i }).click();
    await page.getByRole("button", { name: /Cách Đo Chân Tại Nhà/i }).click();
    await expect(
      page.getByText(/Hướng Dẫn Tự Đo Chân Chuẩn Xác Tại Nhà/i)
    ).toBeVisible();
    await page.getByRole("button", { name: /Đã Hiểu & Đóng Lại/i }).click();

    // Chọn size còn hàng và bấm Add To Bag -> Kiểm tra AddedToBagModal Flyout
    const availableSizes = page.locator(
      "div.grid.grid-cols-3 button:not([disabled])"
    );
    await expect(availableSizes.first()).toBeVisible({ timeout: 10_000 });
    await availableSizes.first().click();

    await page.getByRole("button", { name: /Add To Bag/i }).click();

    const addedDialog = page.getByRole("dialog", {
      name: /Added to Bag Notification/i,
    });
    await expect(addedDialog).toBeVisible({ timeout: 10_000 });
    await expect(addedDialog.getByText("Added to Bag")).toBeVisible();

    // Bấm "View Bag" từ Flyout để sang /cart-item
    await addedDialog.getByRole("button", { name: /View Bag/i }).click();
    await page.waitForURL(/\/cart-item/, { timeout: 15_000 });

    // =========================================================================
    // BƯỚC 4: GIỎ HÀNG (/cart-item) - TĂNG/GIẢM SỐ LƯỢNG, ĐỔI SIZE, XÓA SẢN PHẨM
    // =========================================================================
    await expect(page.getByRole("heading", { name: "Bag" })).toBeVisible({
      timeout: 10_000,
    });
    await expect(page.getByRole("heading", { name: "Summary" })).toBeVisible();

    // Tăng số lượng (+) lên 2 rồi giảm (−) về 1
    const plusBtn = page.getByRole("button", { name: "+" }).first();
    await expect(plusBtn).toBeVisible();
    await plusBtn.click();
    await page.waitForTimeout(250);

    const minusBtn = page.getByRole("button", { name: "−" }).first();
    if (await minusBtn.isVisible()) {
      await minusBtn.click();
      await page.waitForTimeout(250);
    }

    // Mở Modal "Change" ("Update Options") để đổi size trong giỏ hàng
    const changeSizeBtn = page.getByRole("button", { name: /Change/i }).first();
    if (await changeSizeBtn.isVisible()) {
      await changeSizeBtn.click();
      await expect(
        page.getByRole("heading", { name: /Update Options/i })
      ).toBeVisible({ timeout: 10_000 });
      await page.getByRole("button", { name: /^Update$/i }).click();
    }

    // Xóa sản phẩm khỏi giỏ hàng -> Kiểm tra trạng thái "Giỏ hàng trống"
    const trashBtn = page
      .getByRole("button", { name: /Xóa sản phẩm/i })
      .first();
    await expect(trashBtn).toBeVisible();
    await trashBtn.click();

    await expect(page.getByText(/Giỏ hàng trống/i)).toBeVisible({
      timeout: 10_000,
    });

    // =========================================================================
    // BƯỚC 5: ĐĂNG NHẬP MEMBER -> WISHLIST (/wishlist) & ĐÁNH GIÁ SẢN PHẨM (REVIEWS)
    // =========================================================================
    const member = await registerAndLoginMember();
    await injectStorefrontMemberSession(page, member);

    await page.goto(`${STOREFRONT_URL}/detail-product/1`, {
      waitUntil: "domcontentloaded",
    });
    await expect(
      page.getByRole("button", { name: /Favourite/i })
    ).toBeVisible({ timeout: 15_000 });

    // Thêm vào danh sách yêu thích
    await page.getByRole("button", { name: /Favourite/i }).click();
    await page.waitForTimeout(600);

    // Mở trang /wishlist kiểm tra sản phẩm yêu thích và xóa khỏi wishlist
    await page.goto(`${STOREFRONT_URL}/wishlist`, {
      waitUntil: "domcontentloaded",
    });
    await expect(page.getByText(/Favourites \(1\)/i)).toBeVisible({
      timeout: 15_000,
    });

    const removeWishBtn = page
      .locator("button")
      .filter({ has: page.locator("svg.text-red-600") })
      .first();
    await expect(removeWishBtn).toBeVisible();
    await removeWishBtn.click();

    await expect(
      page.getByText(/Chưa có sản phẩm nào trong danh sách yêu thích/i)
    ).toBeVisible({ timeout: 10_000 });

    // Quay lại /detail-product/1 viết đánh giá 5 sao (Review)
    await page.goto(`${STOREFRONT_URL}/detail-product/1`, {
      waitUntil: "domcontentloaded",
    });
    const reviewsCollapse = page.getByText("Reviews", { exact: true }).first();
    await expect(reviewsCollapse).toBeVisible({ timeout: 15_000 });
    await reviewsCollapse.click();

    const uniqueReviewComment = `Giày chạy bộ rất êm chân E2E Review ${Date.now()}`;
    const reviewTextarea = page.getByPlaceholder("Chia sẻ cảm nhận...");
    await expect(reviewTextarea).toBeVisible({ timeout: 10_000 });

    // Chọn 5 sao trên Antd Rate
    const fifthStar = page
      .locator(".ant-rate-star")
      .nth(4)
      .locator("div[role='radio'], .ant-rate-star-second")
      .first();
    await fifthStar.click();

    await reviewTextarea.fill(uniqueReviewComment);
    await page.getByRole("button", { name: /Gửi đánh giá/i }).click();
    await expect(page.getByText(uniqueReviewComment).first()).toBeVisible({
      timeout: 15_000,
    });

    // =========================================================================
    // BƯỚC 6: QUẢN LÝ SỔ ĐỊA CHỈ (/manage-address) - THÊM / SỬA / XÓA
    // =========================================================================
    await page.goto(`${STOREFRONT_URL}/manage-address`, {
      waitUntil: "domcontentloaded",
    });
    await expect(
      page.getByRole("heading", { name: /Saved Delivery Addresses/i })
    ).toBeVisible({ timeout: 15_000 });

    // Thêm địa chỉ mới
    await page.getByRole("button", { name: /Add Address/i }).click();
    await expect(
      page.getByRole("heading", { name: /Thêm địa chỉ mới/i })
    ).toBeVisible();

    await page.getByPlaceholder("Họ và tên*").fill("Nguyen Van E2E Address");
    await page.getByPlaceholder("Số điện thoại*").fill("0912345678");
    await page
      .getByPlaceholder("Địa chỉ (số nhà, đường)*")
      .fill("123 Đường Lê Lợi");
    await page.getByPlaceholder("Quận/Huyện*").fill("Quận 1");
    await page.getByPlaceholder("Tỉnh/Thành phố*").fill("Hồ Chí Minh");
    await page.getByRole("button", { name: /Lưu địa chỉ/i }).click();

    await expect(page.getByText("Nguyen Van E2E Address").first()).toBeVisible({
      timeout: 10_000,
    });
    await expect(page.getByText(/123 Đường Lê Lợi/i).first()).toBeVisible();

    // Chỉnh sửa địa chỉ
    await page.getByText("Nguyen Van E2E Address").first().click();
    await expect(
      page.getByRole("heading", { name: /Chỉnh sửa địa chỉ/i })
    ).toBeVisible({ timeout: 10_000 });
    await page
      .getByPlaceholder("Địa chỉ (số nhà, đường)*")
      .fill("456 Đường Nguyễn Huệ");
    await page.getByRole("button", { name: /Lưu địa chỉ/i }).click();

    await expect(page.getByText(/456 Đường Nguyễn Huệ/i).first()).toBeVisible({
      timeout: 10_000,
    });

    // Xóa địa chỉ
    const deleteAddrBtn = page
      .locator("button")
      .filter({ has: page.locator("svg.text-red-600") })
      .first();
    await deleteAddrBtn.click();

    const confirmDeleteBtn = page
      .locator(".ant-modal-confirm-btns button")
      .filter({ hasText: /Xoá/i })
      .first();
    await expect(confirmDeleteBtn).toBeVisible({ timeout: 10_000 });
    await confirmDeleteBtn.click();

    await expect(page.getByText(/456 Đường Nguyễn Huệ/i)).toHaveCount(0, {
      timeout: 10_000,
    });

    // =========================================================================
    // BƯỚC 7: HỒ SƠ CÁ NHÂN (/profile) - CẬP NHẬT HỌ TÊN, SĐT & MODAL ĐỔI MẬT KHẨU
    // =========================================================================
    await page.goto(`${STOREFRONT_URL}/profile`, {
      waitUntil: "domcontentloaded",
    });
    await expect(page.getByText(/Nike Member \/\/ Digital Pass/i)).toBeVisible({
      timeout: 15_000,
    });
    await expect(page.getByText(/Lịch Sử Điểm Thưởng/i)).toBeVisible();

    // Cập nhật Full Name & Phone Number
    const fullNameInput = page
      .locator("input.ant-input:not([disabled])")
      .first();
    await expect(fullNameInput).toBeVisible();
    await fullNameInput.fill("Nike Athlete Updated E2E");
    await page.getByRole("button", { name: /Lưu thay đổi/i }).click();
    await expect(
      page.getByText(/Cập nhật thông tin thành công!/i).first()
    ).toBeVisible({ timeout: 10_000 });

    // Mở Modal Đổi mật khẩu & kiểm tra validation < 12 ký tự
    await page.getByRole("button", { name: /Đổi mật khẩu/i }).click();
    await expect(page.getByText("Thay đổi mật khẩu")).toBeVisible({
      timeout: 10_000,
    });
    await page.getByPlaceholder("Mật khẩu hiện tại").fill(member.password);
    await page
      .getByPlaceholder(/Mật khẩu mới/i)
      .first()
      .fill("Short123!");
    await page.getByPlaceholder("Nhập lại mật khẩu mới").fill("Short123!");
    await page.getByRole("button", { name: /Lưu mật khẩu/i }).click();

    await expect(
      page.getByText(/Mật khẩu mới phải có tối thiểu 12 ký tự!/i).first()
    ).toBeVisible({ timeout: 10_000 });
    await page.getByRole("button", { name: /Hủy/i }).click();

    expect(pageErrors).toEqual([]);
    await context.close();
  });
});
