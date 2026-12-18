/**
 * Translates raw API / Stripe / network / backend errors into clean,
 * customer-friendly Vietnamese messages without leaking any technical jargon
 * (such as `customer_id`, `variant_id`, `idempotency_key`, `PaymentIntent`,
 * HTTP status codes, gRPC/SQL errors, or untranslated English strings).
 */

const TECHNICAL_PATTERNS = [
  /\b[a-z]+_id\b/i,
  /\bidempotency/i,
  /\brequest_hash\b/i,
  /\bcheckout_ref\b/i,
  /\bpayment_?intent\b/i,
  /\bclient_secret\b/i,
  /\bgrpc\b/i,
  /\bsql\b/i,
  /\bpostgres/i,
  /\brabbitmq/i,
  /\bredis\b/i,
  /\beconnrefused\b/i,
  /\beconnreset\b/i,
  /\betimedout\b/i,
  /\bnetwork error\b/i,
  /\bstatus code\s*\d{3}/i,
  /\bvalidation_failed\b/i,
  /\binternal server error\b/i,
  /\bbad gateway\b/i,
  /\bservice unavailable\b/i,
  /\bstack\b/i,
  /\bexception\b/i,
  /\bundefined\b/i,
  /\bnull\b/i,
  /\bfailed with status\b/i,
];

const HAS_VIETNAMESE_DIACRITICS =
  /[àáảãạăằắẳẵặâầấẩẫậèéẻẽẹêềếểễệìíỉĩịòóỏõọôồốổỗộơờớởỡợùúủũụưừứửữựỳýỷỹỵđ]/i;

export function getFriendlyErrorMessage(
  err,
  fallback = "Đã có lỗi xảy ra, vui lòng thử lại sau."
) {
  const raw =
    typeof err === "string"
      ? err
      : err?.response?.data?.detail ||
        err?.response?.data?.message ||
        err?.response?.data?.error ||
        err?.message ||
        "";

  const text = String(raw || "").trim();
  const status = err?.response?.status;
  const lower = text.toLowerCase();

  if (!text) {
    if (status === 401) return "Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.";
    if (status === 403) return "Bạn không có quyền thực hiện thao tác này.";
    if (status === 404) return "Không tìm thấy thông tin yêu cầu.";
    if (status === 429) return "Bạn thao tác quá nhanh. Vui lòng thử lại sau ít phút.";
    if (status >= 500) return "Hệ thống đang bận. Vui lòng thử lại sau giây lát.";
    return fallback;
  }

  // Coupon / promotion errors
  if (lower.includes("coupon") || lower.includes("promo") || lower.includes("voucher") || lower.includes("discount")) {
    if (lower.includes("customer_id") || lower.includes("login") || lower.includes("auth") || lower.includes("guest")) {
      return "Vui lòng đăng nhập tài khoản thành viên để sử dụng mã giảm giá.";
    }
    if (lower.includes("min") || lower.includes("minimum") || lower.includes("subtotal")) {
      return "Đơn hàng chưa đạt giá trị tối thiểu để áp dụng mã giảm giá này.";
    }
    if (lower.includes("limit") || lower.includes("exhausted") || lower.includes("already used") || lower.includes("max")) {
      return "Mã giảm giá đã hết lượt sử dụng hoặc bạn đã dùng mã này rồi.";
    }
    if (lower.includes("expired") || lower.includes("ended") || lower.includes("not started") || lower.includes("inactive")) {
      return "Mã giảm giá đã hết hạn hoặc chưa đến thời gian áp dụng.";
    }
    if (lower.includes("not found") || lower.includes("invalid") || lower.includes("unknown")) {
      return "Mã giảm giá không tồn tại hoặc không hợp lệ.";
    }
  }

  // Stock / inventory errors
  if (
    lower.includes("out of stock") ||
    lower.includes("insufficient stock") ||
    lower.includes("not enough stock") ||
    lower.includes("inventory") ||
    lower.includes("sold out")
  ) {
    return "Sản phẩm trong giỏ hiện không đủ số lượng trong kho. Vui lòng kiểm tra lại giỏ hàng.";
  }

  // Loyalty points errors
  if (lower.includes("loyalty") || lower.includes("points")) {
    if (lower.includes("guest")) {
      return "Vui lòng đăng nhập tài khoản thành viên để sử dụng điểm thưởng.";
    }
    return "Số điểm thưởng không đủ hoặc chưa thể áp dụng cho đơn hàng này.";
  }

  // Auth / account errors
  if (
    lower.includes("invalid credentials") ||
    lower.includes("wrong password") ||
    lower.includes("incorrect password") ||
    lower.includes("invalid email or password")
  ) {
    return "Email hoặc mật khẩu chưa chính xác. Vui lòng kiểm tra lại.";
  }
  if (lower.includes("already exists") || lower.includes("already registered") || lower.includes("duplicate email")) {
    return "Email này đã được đăng ký. Vui lòng đăng nhập hoặc sử dụng email khác.";
  }
  if (lower.includes("throttle") || lower.includes("too many") || lower.includes("blocked") || lower.includes("locked") || status === 429) {
    return "Bạn đã thử quá nhiều lần. Vui lòng chờ ít phút rồi thử lại.";
  }
  if (lower.includes("otp") || lower.includes("verification code") || lower.includes("challenge")) {
    return "Mã xác thực không chính xác hoặc đã hết hạn. Vui lòng yêu cầu mã mới.";
  }
  if (lower.includes("email") && lower.includes("not verified")) {
    return "Tài khoản chưa được xác thực email. Vui lòng kiểm tra hộp thư để xác thực.";
  }
  if (status === 401 || lower.includes("unauthorized") || lower.includes("jwt") || lower.includes("token expired")) {
    return "Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.";
  }

  // Order / Return / RMA errors
  if (lower.includes("return") || lower.includes("rma")) {
    if (lower.includes("14") || lower.includes("window") || lower.includes("expired")) {
      return "Đơn hàng đã quá thời hạn 14 ngày hỗ trợ đổi trả.";
    }
    if (lower.includes("delivered")) {
      return "Chỉ có thể gửi yêu cầu trả hàng đối với đơn hàng đã giao thành công.";
    }
    if (lower.includes("already") || lower.includes("active") || lower.includes("exists")) {
      return "Đơn hàng này đã có yêu cầu trả hàng đang được xử lý.";
    }
  }
  if (lower.includes("cannot cancel") || (lower.includes("cancel") && lower.includes("status"))) {
    return "Đơn hàng đã được xử lý nên không thể hủy trực tiếp. Vui lòng liên hệ hỗ trợ.";
  }
  if (lower.includes("order not found")) {
    return "Không tìm thấy đơn hàng khớp với mã đơn và email bạn đã nhập.";
  }

  // Card / Stripe payment errors
  if (lower.includes("card was declined") || lower.includes("card_declined")) {
    return "Thẻ thanh toán bị từ chối. Vui lòng kiểm tra lại thông tin hoặc thử thẻ khác.";
  }
  if (lower.includes("insufficient_funds") || lower.includes("insufficient funds")) {
    return "Số dư thẻ không đủ để hoàn tất thanh toán.";
  }
  if (lower.includes("expired_card") || lower.includes("card has expired")) {
    return "Thẻ thanh toán đã hết hạn. Vui lòng sử dụng thẻ khác.";
  }
  if (lower.includes("incorrect_cvc") || lower.includes("security code")) {
    return "Mã bảo mật CVC của thẻ chưa chính xác.";
  }
  if (lower.includes("incomplete") || lower.includes("card number")) {
    return "Vui lòng điền đầy đủ và chính xác thông tin thẻ thanh toán.";
  }

  // Network / server errors
  if (
    lower.includes("network error") ||
    lower.includes("timeout") ||
    lower.includes("econn") ||
    status === 502 ||
    status === 503 ||
    status >= 500
  ) {
    return "Hệ thống đang bận hoặc kết nối bị gián đoạn. Vui lòng thử lại sau giây lát.";
  }

  // If the message contains any technical trace, hide it behind friendly fallback
  if (TECHNICAL_PATTERNS.some((re) => re.test(text))) {
    return fallback;
  }

  // If the message is already clean Vietnamese prose, keep it
  if (HAS_VIETNAMESE_DIACRITICS.test(text)) {
    return text;
  }

  // Any remaining raw English backend string -> replace with clean Vietnamese fallback
  return fallback;
}
