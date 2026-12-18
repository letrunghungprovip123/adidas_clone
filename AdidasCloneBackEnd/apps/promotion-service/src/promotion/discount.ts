/**
 * Pure coupon money maths. Integer minor units only (VND exponent 0); BigInt is used internally because
 * subtotal * basis-points can exceed Number.MAX_SAFE_INTEGER (1e12 * 1e4 = 1e16).
 * Kept free of imports so it can be unit-tested directly without a database or a build.
 */
export interface DiscountRule {
  discount_type: 'PERCENT' | 'FIXED';
  percent_bps: number | null;
  fixed_amount_minor: number | null;
  max_discount_minor: number | null;
}

/** Rounding policy: percentage discounts round DOWN (in the merchant's favour); never exceeds the subtotal. */
export function computeDiscount(rule: DiscountRule, subtotalMinor: number): number {
  if (!Number.isSafeInteger(subtotalMinor) || subtotalMinor < 0) {
    throw new RangeError('subtotalMinor must be a non-negative safe integer');
  }
  const subtotal = BigInt(subtotalMinor);
  let discount: bigint;
  if (rule.discount_type === 'PERCENT') {
    if (rule.percent_bps === null || !Number.isSafeInteger(rule.percent_bps) ||
        rule.percent_bps < 1 || rule.percent_bps > 10000) {
      throw new RangeError('percent_bps must be an integer between 1 and 10000');
    }
    discount = (subtotal * BigInt(rule.percent_bps)) / 10000n;
    if (rule.max_discount_minor !== null) {
      const cap = BigInt(rule.max_discount_minor);
      if (discount > cap) discount = cap;
    }
  } else if (rule.discount_type === 'FIXED') {
    if (rule.fixed_amount_minor === null || !Number.isSafeInteger(rule.fixed_amount_minor) ||
        rule.fixed_amount_minor < 1) {
      throw new RangeError('fixed_amount_minor must be a positive integer');
    }
    discount = BigInt(rule.fixed_amount_minor);
  } else {
    throw new RangeError('Unknown discount_type');
  }
  if (discount > subtotal) discount = subtotal;
  return Number(discount);
}
