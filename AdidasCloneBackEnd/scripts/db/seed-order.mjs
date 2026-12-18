import { readFileSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { decimalVndToMinor } from '../../apps/order-service/src/order/order.core.ts';

const __dir = dirname(fileURLToPath(import.meta.url));
const seedPath = [
  resolve(__dir, '../../../init-postgres/nike_shop.sql'),
  resolve('init-postgres/nike_shop.sql'),
  resolve('../init-postgres/nike_shop.sql')
].find(existsSync);
if (!seedPath) throw new Error('nike_shop.sql not found');
const src = readFileSync(seedPath, 'utf8');

function values(row) {
  const raw = row.trim().replace(/[,;]$/, '');
  const a = [];
  let s = '';
  let inside = false;
  if (raw[0] !== '(' || raw.at(-1) !== ')') throw new Error('Bad SQL tuple');
  for (let i = 1; i < raw.length - 1; i++) {
    const ch = raw[i];
    if (ch === "'") {
      if (inside && raw[i + 1] === "'") {
        s += "'";
        i++;
      } else inside = !inside;
    } else if (ch === ',' && !inside) {
      a.push(s.trim());
      s = '';
    } else s += ch;
  }
  if (inside) throw new Error('Unclosed literal');
  a.push(s.trim());
  return a.map(x => (x === 'NULL' ? null : x));
}

function table(name) {
  const expr = new RegExp('INSERT INTO "public"\\."' + name + '"[^\\n]*\\n([\\s\\S]*?);');
  const m = src.match(expr);
  if (!m) throw new Error('Missing source table ' + name);
  return m[1]
    .split('\n')
    .map(x => x.trim())
    .filter(x => x.startsWith('('))
    .map(values);
}

const orders = table('orders');
const orderItems = table('order_items');
const variants = table('product_variants');
const products = table('products');
const users = table('users');
const coupons = table('discount_codes');
const addresses = table('addresses');

if (orders.length !== 9 || orderItems.length !== 13) {
  throw new Error(`Unexpected legacy order seed counts: orders=${orders.length}, items=${orderItems.length}`);
}

const userEmailById = new Map(users.map(u => [Number(u[0]), u[1]]));
const couponCodeById = new Map(coupons.map(c => [Number(c[0]), c[1].toUpperCase()]));
const productById = new Map(products.map(p => [Number(p[0]), { name: p[1] }]));
const variantById = new Map(
  variants.map(v => [
    Number(v[0]),
    { product_id: Number(v[1]), size: v[2], color: v[3], sku: v[5] }
  ])
);
const addressById = new Map(
  addresses.map(a => [
    Number(a[0]),
    {
      address_id: Number(a[0]),
      receiver_name: a[2],
      phone: a[3],
      address_line: a[4],
      city: a[5],
      district: a[6]
    }
  ])
);

const itemsByOrder = new Map();
for (const row of orderItems) {
  const id = Number(row[0]);
  const orderId = Number(row[1]);
  const variantId = Number(row[2]);
  const qty = Number(row[3]);
  const unitMinor = decimalVndToMinor(row[4], 'order_items.price');
  const v = variantById.get(variantId);
  if (!v) throw new Error(`Missing variant ${variantId} for order item ${id}`);
  const p = productById.get(v.product_id);
  if (!p) throw new Error(`Missing product ${v.product_id} for variant ${variantId}`);
  const list = itemsByOrder.get(orderId) || [];
  list.push({
    id,
    order_id: orderId,
    product_id: v.product_id,
    variant_id: variantId,
    sku: v.sku,
    product_name: p.name,
    size: v.size,
    color: v.color,
    quantity: qty,
    unit_price_minor: unitMinor,
    line_total_minor: unitMinor * qty
  });
  itemsByOrder.set(orderId, list);
}

const model = orders.map(o => {
  const id = Number(o[0]);
  const customerId = o[1] === null ? null : Number(o[1]);
  const couponId = o[2] === null ? null : Number(o[2]);
  const couponCode = couponId ? couponCodeById.get(couponId) || null : null;
  const rawTotalMinor = decimalVndToMinor(o[3], 'orders.total_amount');
  const rawStatus = o[4];
  const status =
    rawStatus === 'delivered'
      ? 'DELIVERED'
      : rawStatus === 'shipped'
        ? 'SHIPPED'
        : 'PENDING_PAYMENT';
  const sagaStatus = status === 'PENDING_PAYMENT' ? 'AWAITING_PAYMENT' : 'COMPLETED';
  const createdAt = o[5];
  const shippingFeeMinor = decimalVndToMinor(o[6] ?? '0', 'orders.shipping_cost');
  const pointsUsed = Number(o[7] ?? '0');
  const guestEmail = o[8];
  const addressId = o[9] === null ? null : Number(o[9]);
  const contactEmail =
    guestEmail || (customerId !== null ? userEmailById.get(customerId) : null) || `legacy-${id}@example.invalid`;

  const lines = itemsByOrder.get(id) || [];
  const itemsSubtotal = lines.reduce((sum, l) => sum + l.line_total_minor, 0);
  const subtotalMinor = lines.length > 0 ? itemsSubtotal : Math.max(0, rawTotalMinor - shippingFeeMinor);
  const discountMinor = Math.max(0, subtotalMinor + shippingFeeMinor - rawTotalMinor);
  const payableMinor = rawTotalMinor;
  const addrSnap =
    addressId && addressById.get(addressId)
      ? addressById.get(addressId)
      : {
          address_id: addressId,
          receiver_name: 'Legacy Customer',
          phone: '0900000000',
          address_line: 'Legacy Seed Address',
          city: 'TP.HCM',
          district: 'Quận 1'
        };

  return {
    id,
    checkout_ref: `legacy-order:${id}`,
    idempotency_key: `legacy-order:${id}`,
    customer_id: customerId,
    contact_email: contactEmail,
    subtotal_minor: subtotalMinor,
    discount_minor: discountMinor,
    loyalty_points_used: pointsUsed,
    shipping_fee_minor: shippingFeeMinor,
    payable_minor: payableMinor,
    coupon_id: couponId,
    coupon_code: couponCode,
    status,
    saga_status: sagaStatus,
    shipping_address_id: addressId,
    shipping_address_snapshot: addrSnap,
    created_at: createdAt,
    lines
  };
});

console.error(
  'PASS checked Order legacy shape (no PII emitted)',
  JSON.stringify({
    orders: model.length,
    order_items: orderItems.length,
    guest_orders: model.filter(m => m.customer_id === null).length,
    delivered_orders: model.filter(m => m.status === 'DELIVERED').length
  })
);
if (process.argv.includes('--check')) process.exit(0);

const lit = x => (x === null || x === undefined ? 'NULL' : "'" + String(x).replaceAll("'", "''") + "'");
const sql = ['BEGIN;'];

for (const m of model) {
  sql.push(
    `INSERT INTO orders(
       id, checkout_ref, idempotency_key, request_hash, customer_id, contact_email, currency,
       subtotal_minor, discount_minor, loyalty_points_used, loyalty_discount_minor,
       shipping_fee_minor, carrier_fee_minor, free_shipping_applied, payable_minor,
       coupon_code, coupon_id, payment_method, status, saga_status,
       shipping_address_id, shipping_address_snapshot, is_legacy_seed,
       expires_at, created_at, updated_at
     ) VALUES (
       ${[
         m.id,
         lit(m.checkout_ref),
         lit(m.idempotency_key),
         "repeat('0',64)",
         m.customer_id ?? 'NULL',
         lit(m.contact_email),
         "'VND'",
         m.subtotal_minor,
         m.discount_minor,
         m.loyalty_points_used,
         0,
         m.shipping_fee_minor,
         m.shipping_fee_minor,
         m.shipping_fee_minor === 0 ? 'true' : 'false',
         m.payable_minor,
         lit(m.coupon_code),
         m.coupon_id ?? 'NULL',
         "'CARD'",
         lit(m.status),
         lit(m.saga_status),
         m.shipping_address_id ?? 'NULL',
         lit(JSON.stringify(m.shipping_address_snapshot)),
         'true',
         `(${lit(m.created_at)}::timestamp AT TIME ZONE 'UTC') + interval '15 minutes'`,
         `(${lit(m.created_at)}::timestamp AT TIME ZONE 'UTC')`,
         `(${lit(m.created_at)}::timestamp AT TIME ZONE 'UTC')`
       ].join(',')}
     ) ON CONFLICT (id) DO NOTHING;`
  );
  for (const l of m.lines) {
    sql.push(
      `INSERT INTO order_items(
         id, order_id, product_id, variant_id, sku, product_name, size, color,
         quantity, unit_price_minor, line_total_minor, weight_grams
       ) OVERRIDING SYSTEM VALUE VALUES (
         ${[
           l.id,
           l.order_id,
           l.product_id,
           l.variant_id,
           lit(l.sku),
           lit(l.product_name),
           lit(l.size),
           lit(l.color),
           l.quantity,
           l.unit_price_minor,
           l.line_total_minor,
           700
         ].join(',')}
       ) ON CONFLICT (id) DO NOTHING;`
    );
  }
}

sql.push("SELECT setval(pg_get_serial_sequence('order_items','id'), (SELECT COALESCE(MAX(id), 1) FROM order_items), true);");
sql.push('COMMIT;');
process.stdout.write(sql.join('\n') + '\n');
