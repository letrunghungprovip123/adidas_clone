import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  canCancelOrder,
  canTransitionOrderStatus,
  computeAuthoritativeQuote,
  computeLoyaltyPointsEarned,
  decimalVndToMinor,
  mapShipmentToOrderStatus
} from '../apps/order-service/src/order/order.core.ts';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = p => readFileSync(resolve(root, p), 'utf8');

test('decimalVndToMinor converts Catalog decimal strings to integer minor units using BigInt Half-Up rounding', () => {
  assert.equal(decimalVndToMinor('3250006.49'), 3250006);
  assert.equal(decimalVndToMinor('3250006.50'), 3250007);
  assert.equal(decimalVndToMinor('4138193.10'), 4138193);
  assert.equal(decimalVndToMinor('4413696.27'), 4413696);
  assert.equal(decimalVndToMinor('3590000.00'), 3590000);
  assert.equal(decimalVndToMinor(199000), 199000);

  assert.throws(() => decimalVndToMinor('-100.00'), /not a valid non-negative/);
  assert.throws(() => decimalVndToMinor(123.45), /must be a non-negative integer/);
});

test('computeAuthoritativeQuote derives subtotal, coupon discount, loyalty points, and shipping in integer VND', () => {
  const quote = computeAuthoritativeQuote({
    catalogLines: [
      {
        product_id: 50,
        variant_id: 450,
        sku: 'NIKE-50-45-31cdc',
        name: 'Nike Air Zoom Pegasus 11',
        size: '45',
        color: 'Trắng',
        quantity: 3,
        unit_price_vnd: '3250006.49'
      }
    ],
    discountMinor: 50000,
    loyaltyPointsToUse: 10000,
    vndPerPoint: 1,
    shippingFeeMinor: 0,
    carrierFeeMinor: 32000,
    freeShippingApplied: true
  });

  // 3250006 * 3 = 9750018
  assert.equal(quote.items[0].unit_price_minor, 3250006);
  assert.equal(quote.subtotal_minor, 9750018);
  assert.equal(quote.discount_minor, 50000);
  assert.equal(quote.loyalty_discount_minor, 10000);
  assert.equal(quote.shipping_fee_minor, 0);
  assert.equal(quote.payable_minor, 9690018);

  // Loyalty points cannot exceed remaining merchandise subtotal
  assert.throws(
    () =>
      computeAuthoritativeQuote({
        catalogLines: [
          {
            product_id: 1,
            variant_id: 1,
            sku: 'SKU-1',
            name: 'Shoe',
            quantity: 1,
            unit_price_vnd: '100000.00'
          }
        ],
        discountMinor: 50000,
        loyaltyPointsToUse: 60000,
        shippingFeeMinor: 30000
      }),
    /Loyalty points discount cannot exceed/
  );
});

test('Order state machine and cancellation rules forbid cancelling after SHIPPED', () => {
  assert.equal(canCancelOrder('PENDING_PAYMENT'), true);
  assert.equal(canCancelOrder('CONFIRMED'), true);
  assert.equal(canCancelOrder('PACKED'), true);
  assert.equal(canCancelOrder('SHIPPED'), false);
  assert.equal(canCancelOrder('DELIVERED'), false);

  assert.equal(canTransitionOrderStatus('CONFIRMED', 'PACKED'), true);
  assert.equal(canTransitionOrderStatus('PACKED', 'SHIPPED'), true);
  assert.equal(canTransitionOrderStatus('SHIPPED', 'DELIVERED'), true);
  assert.equal(canTransitionOrderStatus('DELIVERED', 'CANCELLED'), false);

  assert.equal(mapShipmentToOrderStatus('PICKED', 'CONFIRMED'), 'PACKED');
  assert.equal(mapShipmentToOrderStatus('IN_TRANSIT', 'PACKED'), 'SHIPPED');
  assert.equal(mapShipmentToOrderStatus('DELIVERED', 'SHIPPED'), 'DELIVERED');
});

test('computeLoyaltyPointsEarned awards floor(net_merchandise * bps / 10000)', () => {
  assert.equal(computeLoyaltyPointsEarned(3590000, 50000, 40000, 100), 35000);
  assert.equal(computeLoyaltyPointsEarned(100000, 100000, 0, 100), 0);
});

test('order-service stays isolated inside order_db and never touches other domain databases directly', () => {
  const files = [
    'apps/order-service/src/order/order.core.ts',
    'apps/order-service/src/order/database.ts',
    'apps/order-service/src/order/peers.client.ts',
    'apps/order-service/src/order/order.domain.service.ts',
    'apps/order-service/src/order/transport.ts',
    'apps/order-service/src/order/workers.ts'
  ];
  const combined = files.map(read).join('\n');
  assert.match(combined, /database:\s*'order_db'/);
  assert.doesNotMatch(combined, /payment_db|inventory_db|catalog_db|customer_db|promotion_db|identity_db|mydb/);
});
