import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
// discount.ts has no imports on purpose, so Node can run it directly without a prior build.
import { computeDiscount } from '../apps/promotion-service/src/promotion/discount.ts';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(resolve(root, p), 'utf8');
const percent = (bps, max = null) => ({ discount_type: 'PERCENT', percent_bps: bps, fixed_amount_minor: null, max_discount_minor: max });
const fixed = (amount) => ({ discount_type: 'FIXED', percent_bps: null, fixed_amount_minor: amount, max_discount_minor: null });

test('percentage discounts use basis points and round down in the merchant favour', () => {
  assert.equal(computeDiscount(percent(1000), 5_000_000), 500_000);
  assert.equal(computeDiscount(percent(1000), 1_234_567), 123_456); // 123456.7 -> floor
  assert.equal(computeDiscount(percent(1), 9_999), 0);              // 0.9999 -> floor
  assert.equal(computeDiscount(percent(10000), 777), 777);          // 100% never exceeds subtotal
});

test('maximum discount cap and fixed amounts never exceed the subtotal', () => {
  assert.equal(computeDiscount(percent(2000, 300_000), 5_000_000), 300_000);
  assert.equal(computeDiscount(percent(2000, 300_000), 1_000_000), 200_000);
  assert.equal(computeDiscount(fixed(50_000), 500_000), 50_000);
  assert.equal(computeDiscount(fixed(100_000), 30_000), 30_000);
});

test('large totals stay exact where floating point would lose precision', () => {
  const subtotal = 999_999_999_999;
  const bps = 9999;
  const expected = Number((BigInt(subtotal) * BigInt(bps)) / 10000n);
  assert.ok(BigInt(subtotal) * BigInt(bps) > BigInt(Number.MAX_SAFE_INTEGER), 'product really exceeds 2^53');
  assert.equal(computeDiscount(percent(bps), subtotal), expected);
  assert.equal(computeDiscount(percent(10000), 1_000_000_000_000), 1_000_000_000_000);
});

test('invalid money input is rejected instead of silently coerced', () => {
  for (const bad of [10.5, -1, Number.NaN, Number.MAX_SAFE_INTEGER + 1, '100'])
    assert.throws(() => computeDiscount(fixed(1000), bad), RangeError);
  assert.throws(() => computeDiscount(percent(0), 1000), RangeError);
  assert.throws(() => computeDiscount(percent(10001), 1000), RangeError);
  assert.throws(() => computeDiscount(percent(null), 1000), RangeError);
  assert.throws(() => computeDiscount(fixed(0), 1000), RangeError);
  assert.throws(() => computeDiscount({ discount_type: 'BOGO' }, 1000), RangeError);
});

test('promotion service stays inside its own database and has no payment or customer dependencies', () => {
  const src = ['database.ts', 'promotion.service.ts', 'transport.ts', 'workers.ts']
    .map((f) => read('apps/promotion-service/src/promotion/' + f)).join('\n');
  assert.match(src, /promotion_db/);
  assert.doesNotMatch(src, /customer_db|order_db|payment_db|catalog_db|inventory_db|identity_db/);
  assert.doesNotMatch(src, /stripe|nodemailer|DATABASE_URL/i);
  assert.doesNotMatch(src, /parseFloat|toFixed|Math\.round|Math\.floor/, 'money maths must stay integer');
  const money = read('apps/promotion-service/migrations/001_promotion.sql').replace(/^\s*--.*$/gm, '');
  assert.doesNotMatch(money, /\b(NUMERIC|DECIMAL|REAL|DOUBLE|FLOAT|MONEY)\b/i);
  assert.match(money, /reserved_count \+ redeemed_count <= usage_limit/);
});

test('hold, commit, release and status are system-only; coupon admin is never customer-writable', () => {
  const transport = read('apps/promotion-service/src/promotion/transport.ts');
  const methods = [...transport.matchAll(/@MessagePattern\(\{cmd:COMMANDS\.(\w+)\}\)[\s\S]*?return this\.handle\(c,p,'(\w+)'/g)]
    .map((m) => [m[1], m[2]]);
  const access = Object.fromEntries(methods);
  assert.equal(access.promotionCouponQuote, 'customer');
  for (const name of ['promotionHoldCreate', 'promotionHoldCommit', 'promotionHoldRelease', 'promotionHoldStatusGet'])
    assert.equal(access[name], 'system', name);
  for (const name of ['promotionCouponList', 'promotionCouponGet', 'promotionCouponCreate',
    'promotionCouponUpdate', 'promotionCouponStatus'])
    assert.equal(access[name], 'admin', name);
  assert.equal(methods.length, 10);
});
