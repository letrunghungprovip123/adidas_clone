/**
 * Manages Checkout form draft persistence and active 15-minute PENDING_PAYMENT
 * hold sessions (`sessionStorage`) so refresh / network drop / card retry
 * stays tightly synchronized with `order_db` & `inventory_reservations`.
 */

const CHECKOUT_DRAFT_KEY = "nike_checkout_draft_v1";
const PENDING_CHECKOUT_KEY = "nike_pending_checkout_v1";

export function loadCheckoutDraft() {
  if (typeof window === "undefined") return null;
  try {
    const raw = sessionStorage.getItem(CHECKOUT_DRAFT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
}

export function saveCheckoutDraft(draft) {
  if (typeof window === "undefined") return;
  try {
    sessionStorage.setItem(CHECKOUT_DRAFT_KEY, JSON.stringify(draft));
  } catch {
    // ignore storage quota errors
  }
}

export function clearCheckoutDraft() {
  if (typeof window === "undefined") return;
  try {
    sessionStorage.removeItem(CHECKOUT_DRAFT_KEY);
  } catch {
    // ignore
  }
}

export function loadPendingCheckout() {
  if (typeof window === "undefined") return null;
  try {
    const raw = sessionStorage.getItem(PENDING_CHECKOUT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || !parsed.order_id) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function savePendingCheckout(pending) {
  if (typeof window === "undefined") return;
  try {
    sessionStorage.setItem(PENDING_CHECKOUT_KEY, JSON.stringify(pending));
  } catch {
    // ignore
  }
}

export function clearPendingCheckout() {
  if (typeof window === "undefined") return;
  try {
    sessionStorage.removeItem(PENDING_CHECKOUT_KEY);
  } catch {
    // ignore
  }
}

export function clearCheckoutSession() {
  clearPendingCheckout();
  clearCheckoutDraft();
}

export function getPendingRemainingMs(pending, nowMs = Date.now()) {
  if (!pending?.expires_at) return 0;
  const expiresMs = Date.parse(pending.expires_at);
  if (!Number.isFinite(expiresMs)) return 0;
  return Math.max(0, expiresMs - nowMs);
}

export function isPendingCheckoutExpired(pending, nowMs = Date.now()) {
  if (!pending) return false;
  return getPendingRemainingMs(pending, nowMs) <= 0;
}

export function formatHoldCountdown(ms) {
  const totalSeconds = Math.max(0, Math.ceil(Number(ms || 0) / 1000));
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export function buildCheckoutFingerprint({
  orderItems = [],
  isMember = false,
  addressKey = "",
  couponCode = "",
  pointsUsed = 0,
  email = "",
  paymentMethod = "CARD",
}) {
  const normalizedItems = [...orderItems]
    .map((i) => `${i.variant_id}:${i.quantity}`)
    .sort()
    .join(",");
  return JSON.stringify({
    items: normalizedItems,
    isMember: Boolean(isMember),
    addressKey: String(addressKey || "").trim(),
    couponCode: String(couponCode || "").trim().toUpperCase(),
    pointsUsed: Number(pointsUsed || 0),
    email: String(email || "").trim().toLowerCase(),
    paymentMethod: String(paymentMethod || "CARD").toUpperCase(),
  });
}
