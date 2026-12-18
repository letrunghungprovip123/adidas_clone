import { writeFileSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const svgPath = resolve(__dirname, 'fig6_logical_erd.svg');
const pngPath = resolve(__dirname, 'fig6_logical_erd.png');

// Large typography, spacious corridors, NO LEGEND BAR (minFont 12.2px / W 2540 ≈ 4.8-5.0‰, super crisp!)
const W = 2560;
const H = 1830;
const FM = 16;

const C = {
  ink: '#0F172A',
  sub: '#334155',
  muted: '#475569',
  dark: '#1E293B',
  navy: '#1E3A5F',
  amber: '#B45309',
  ctxBg: '#F8FAFC',
  ctxBorder: '#64748B',
  entHead: '#1E293B',
  entBody: '#FFFFFF',
  entBorder: '#334155',
  footBg: '#F1F5F9',
  footBorder: '#CBD5E1',
  fkLine: '#1E293B',
  softLine: '#1E3A5F',
  evtLine: '#B45309'
};

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

let ctxLayer = '';
let fkLayer = '';
let entLayer = '';
let softLayer = '';
let labelLayer = '';

const E = {};

// ---------------- BOUNDED CONTEXT CONTAINER ----------------
function context({ x, y, w, h, title, badge, footer, highlight = false }) {
  const stroke = highlight ? C.navy : C.ctxBorder;
  const sw = highlight ? 2.4 : 1.6;
  const headBg = highlight ? '#EFF6FF' : '#F1F5F9';
  ctxLayer += `<g>
    <rect x="${x}" y="${y}" width="${w}" height="${h}" rx="6" fill="${C.ctxBg}" stroke="${stroke}" stroke-width="${sw}"/>
    <rect x="${x}" y="${y}" width="${w}" height="38" rx="6" fill="${headBg}" stroke="${stroke}" stroke-width="${sw}"/>
    <rect x="${x + 1}" y="${y + 30}" width="${w - 2}" height="8" fill="${headBg}"/>
    <line x1="${x}" y1="${y + 38}" x2="${x + w}" y2="${y + 38}" stroke="${stroke}" stroke-width="1.3"/>
    <text x="${x + 14}" y="${y + 25}" fill="${highlight ? C.navy : C.ink}" font-size="15.5" font-weight="700">${esc(title)}</text>
    <text x="${x + w - 14}" y="${y + 24.5}" text-anchor="end" fill="${C.muted}" font-size="12.5" font-weight="700">${esc(badge)}</text>
    <rect x="${x + 10}" y="${y + h - 32}" width="${w - 20}" height="24" rx="3" fill="${C.footBg}" stroke="${C.footBorder}" stroke-width="1"/>
    <text x="${x + 18}" y="${y + h - 16}" fill="${C.muted}" font-size="11.8" font-weight="600">${esc(footer)}</text>
  </g>`;
}

// ---------------- LOGICAL ENTITY BOX (LARGE FONT, PURE LOGICAL) ----------------
function entity(id, { x, y, w, name, attrs, subhead = '' }) {
  const rowH = 20;
  const headH = subhead ? 44 : 30;
  const h = headH + attrs.length * rowH + 10;
  E[id] = { x, y, w, h, cx: x + w / 2, cy: y + h / 2, left: x, top: y, right: x + w, bottom: y + h };

  let g = `<g id="${id}">
    <rect x="${x}" y="${y}" width="${w}" height="${h}" rx="4" fill="${C.entBody}" stroke="${C.entBorder}" stroke-width="1.6"/>
    <rect x="${x}" y="${y}" width="${w}" height="${headH}" rx="4" fill="${C.entHead}"/>
    <rect x="${x}" y="${y + headH - 4}" width="${w}" height="4" fill="${C.entHead}"/>
    <text x="${x + 11}" y="${y + 20.5}" fill="#FFFFFF" font-size="14" font-weight="700">${esc(name)}</text>`;
  if (subhead) {
    g += `<text x="${x + 11}" y="${y + 36.5}" fill="#CBD5E1" font-size="11.2" font-weight="500">${esc(subhead)}</text>`;
  }

  attrs.forEach((a, i) => {
    const ty = y + headH + 16.5 + i * rowH;
    const isKey = a.startsWith('PK ') || a.startsWith('PK,FK ') || a.startsWith('FK ') || a.startsWith('UK ') || a.startsWith('UK,');
    const isRef = a.startsWith('REF ') || a.includes(',REF ');
    const col = isRef ? C.navy : (isKey ? C.ink : C.sub);
    const wt = (isKey || isRef) ? 700 : 400;
    g += `<text x="${x + 11}" y="${ty}" fill="${col}" font-size="12.2" font-weight="${wt}">${esc(a)}</text>`;
  });
  g += `</g>`;
  entLayer += g;
}

// ---------------- ENLARGED IE CROW'S FOOT ENDPOINTS (PURE SVG 1.1) ----------------
function crowsFoot(x, y, dx, dy, card, color = C.fkLine) {
  const px = -dy;
  const py = dx;
  let g = `<g stroke="${color}" stroke-width="1.8" fill="#FFFFFF" stroke-linecap="round">`;

  const tick = (dist, half = 7.5) => {
    const cx = x + dx * dist, cy = y + dy * dist;
    g += `<line x1="${cx - px * half}" y1="${cy - py * half}" x2="${cx + px * half}" y2="${cy + py * half}"/>`;
  };
  const circle = (dist, r = 5) => {
    g += `<circle cx="${x + dx * dist}" cy="${y + dy * dist}" r="${r}"/>`;
  };
  const crow = (spread = 8.5, depth = 14) => {
    const bx = x + dx * depth, by = y + dy * depth;
    g += `<line x1="${bx}" y1="${by}" x2="${x + px * spread}" y2="${y + py * spread}"/>`;
    g += `<line x1="${bx}" y1="${by}" x2="${x - px * spread}" y2="${y - py * spread}"/>`;
  };

  if (card === '1') { tick(7); tick(13); }
  else if (card === '01') { tick(7); circle(16.5); }
  else if (card === '1N') { crow(8.5, 14); tick(16); }
  else if (card === '0N') { crow(8.5, 14); circle(21); }
  g += `</g>`;
  fkLayer += g;
}

function fkRel(points, startCard, endCard) {
  const d = points.map((p, i) => `${i === 0 ? 'M' : 'L'}${p[0]},${p[1]}`).join(' ');
  fkLayer += `<path d="${d}" fill="none" stroke="${C.fkLine}" stroke-width="1.8" stroke-linejoin="round"/>`;
  const p0 = points[0], p1 = points[1];
  crowsFoot(p0[0], p0[1], Math.sign(p1[0] - p0[0]), Math.sign(p1[1] - p0[1]), startCard);
  const pn = points[points.length - 1], pm = points[points.length - 2];
  crowsFoot(pn[0], pn[1], Math.sign(pm[0] - pn[0]), Math.sign(pm[1] - pn[1]), endCard);
}

function pill(x, y, text, { color = C.navy, size = 12, bg = '#FFFFFF', border = '#94A3B8' } = {}) {
  const pw = Math.round(text.length * size * 0.56 + 16);
  const ph = 22;
  const rx = Math.round(x - pw / 2);
  const ry = Math.round(y - ph / 2);
  labelLayer += `<g>
    <rect x="${rx}" y="${ry}" width="${pw}" height="${ph}" rx="3" fill="${bg}" stroke="${border}" stroke-width="1"/>
    <text x="${x}" y="${y + 4.2}" text-anchor="middle" fill="${color}" font-size="${size}" font-weight="700">${esc(text)}</text>
  </g>`;
}

function softRef(points, label, lx, ly) {
  const d = points.map((p, i) => `${i === 0 ? 'M' : 'L'}${p[0]},${p[1]}`).join(' ');
  softLayer += `<path d="${d}" fill="none" stroke="${C.softLine}" stroke-width="2" stroke-dasharray="8,5" marker-end="url(#a-soft)" stroke-linejoin="round"/>`;
  if (label) pill(lx, ly, label, { color: C.navy, border: '#64748B' });
}

function eventSync(points, label, lx, ly) {
  const d = points.map((p, i) => `${i === 0 ? 'M' : 'L'}${p[0]},${p[1]}`).join(' ');
  softLayer += `<path d="${d}" fill="none" stroke="${C.evtLine}" stroke-width="2.2" stroke-dasharray="3,5" stroke-linecap="round" marker-end="url(#a-evt)" stroke-linejoin="round"/>`;
  if (label) pill(lx, ly, label, { color: C.amber, bg: '#FFFBEB', border: '#D97706' });
}

// =========================================================================
// TOP ROW: UPSTREAM & MASTER DATA BOUNDED CONTEXTS (y = 64..800, h = 736)
// =========================================================================

// 1. IDENTITY CONTEXT (6 tables) — x = 36..466 (w = 430)
context({
  x: 36, y: 64, w: 430, h: 736,
  title: '1. Identity Context',
  badge: 'identity_db (6)',
  footer: 'Reliability (Fig. 8): Throttles, Outbox'
});
entity('id_acc', {
  x: 68, y: 120, w: 356, name: 'IdentityAccount',
  attrs: [
    'PK id',
    'UK email',
    '   roles (CUSTOMER | ADMIN)',
    '   status, token_version',
    '   provisioning_state'
  ]
});
entity('id_ref', {
  x: 68, y: 318, w: 326, name: 'RefreshSession',
  subhead: 'Token rotation chain (self-ref)',
  attrs: [
    'PK id',
    'FK account_id -> IdentityAccount',
    'UK token_hash',
    'FK parent_id | replaced_by',
    '   family_id, expires_at, revoked'
  ]
});
entity('id_chg', {
  x: 64, y: 526, w: 176, name: 'AuthChallenge',
  attrs: [
    'PK id',
    'FK account_id',
    'UK token_hash',
    '   purpose, consumed'
  ]
});
entity('id_aud', {
  x: 256, y: 526, w: 178, name: 'IdentityAudit',
  attrs: [
    'PK id',
    'FK account_id (null)',
    '   event_type',
    '   metadata, created'
  ]
});

fkRel([[216, E.id_acc.bottom], [216, E.id_ref.top]], '1', '0N');
fkRel([
  [E.id_ref.right, E.id_ref.y + 66],
  [E.id_ref.right + 22, E.id_ref.y + 66],
  [E.id_ref.right + 22, E.id_ref.y + 114],
  [E.id_ref.right, E.id_ref.y + 114]
], '01', '01');
fkRel([[112, E.id_acc.bottom], [112, 290], [50, 290], [50, 594], [E.id_chg.left, 594]], '1', '0N');
fkRel([[378, E.id_acc.bottom], [378, 290], [452, 290], [452, 594], [E.id_aud.right, 594]], '01', '0N');

// 2. CUSTOMER, CART & LOYALTY CONTEXT (12 tables) — x = 588..1504 (w = 916, wide 122px gap on left!)
context({
  x: 588, y: 64, w: 916, h: 736,
  title: '2. Customer, Cart & Loyalty Context',
  badge: 'customer_db (12)',
  footer: 'Reliability (Fig. 8): Operations, Inbox, Outbox, Seed Staging'
});
entity('cu_prof', {
  x: 620, y: 120, w: 280, name: 'CustomerProfile',
  attrs: [
    'PK,REF customer_id -> Identity',
    '   display_name, phone, avatar',
    '   status, version'
  ]
});
entity('cu_addr', {
  x: 620, y: 280, w: 280, name: 'CustomerAddress',
  attrs: [
    'PK id',
    'FK customer_id',
    '   receiver_name, city, district',
    '   is_default (1 active default)'
  ]
});
entity('cu_wish', {
  x: 620, y: 462, w: 280, name: 'CustomerWishlist',
  attrs: [
    'PK,FK customer_id',
    'PK,REF product_id -> Product',
    '   created_at'
  ]
});
entity('cu_cart', {
  x: 620, y: 616, w: 204, name: 'CustomerCart',
  attrs: [
    'PK id',
    'UK,FK customer_id',
    '   version'
  ]
});
entity('cu_citem', {
  x: 882, y: 604, w: 244, name: 'CustomerCartItem',
  attrs: [
    'PK id',
    'FK cart_id -> Cart',
    'REF variant_id -> Variant',
    'UK (cart_id, variant_id), qty'
  ]
});

entity('cu_wall', {
  x: 1154, y: 120, w: 306, name: 'LoyaltyWallet',
  subhead: 'Shared PK (1:0..1 with Profile)',
  attrs: [
    'PK,FK customer_id',
    '   posted_points, reserved_pts',
    '   invariant: reserved <= posted'
  ]
});
entity('cu_hold', {
  x: 1154, y: 308, w: 306, name: 'LoyaltyHold',
  attrs: [
    'PK id',
    'FK customer_id -> Wallet',
    'UK,REF checkout_ref -> Order',
    'UK idempotency_key',
    '   points, status, expires_at'
  ]
});
entity('cu_ledg', {
  x: 1154, y: 516, w: 306, name: 'LoyaltyLedger',
  subhead: 'Append-only + reversal self-ref',
  attrs: [
    'PK id',
    'FK customer_id -> Wallet',
    'FK related_entry_id (self-ref)',
    'UK (source_type, source_ref)',
    '   entry_kind, delta_points'
  ]
});

fkRel([[E.cu_prof.right, 174], [E.cu_wall.left, 174]], '1', '01');
fkRel([[760, E.cu_prof.bottom], [760, E.cu_addr.top]], '1', '0N');
fkRel([[E.cu_prof.right, 206], [932, 206], [932, 514], [E.cu_wish.right, 514]], '1', '0N');
fkRel([[E.cu_prof.left, 190], [602, 190], [602, 668], [E.cu_cart.left, 668]], '1', '01');
fkRel([[E.cu_cart.right, 668], [E.cu_citem.left, 668]], '1', '0N');
fkRel([[1260, E.cu_wall.bottom], [1260, E.cu_hold.top]], '1', '0N');
fkRel([[E.cu_wall.right, 196], [1490, 196], [1490, 566], [E.cu_ledg.right, 566]], '1', '0N');
fkRel([
  [E.cu_ledg.right, E.cu_ledg.y + 92],
  [E.cu_ledg.right + 20, E.cu_ledg.y + 92],
  [E.cu_ledg.right + 20, E.cu_ledg.y + 136],
  [E.cu_ledg.right, E.cu_ledg.y + 136]
], '01', '0N');

// 3. PRODUCT CATALOG & SEARCH CONTEXT (11 tables) — x = 1626..2524 (w = 898, wide 122px gap!)
context({
  x: 1626, y: 64, w: 898, h: 736,
  title: '3. Product Catalog & Search Context',
  badge: 'catalog_db (11)',
  footer: 'Reliability (Fig. 8): Search Sync State, Operations, Inbox, Outbox'
});
entity('ca_cat', {
  x: 1652, y: 120, w: 292, name: 'Category',
  subhead: 'Hierarchical self-ref (parent_id)',
  attrs: [
    'PK id',
    'UK name | UK slug',
    'FK parent_id (nullable)',
    '   status (ACTIVE | INACTIVE)'
  ]
});
entity('ca_prod', {
  x: 1652, y: 326, w: 292, name: 'Product',
  attrs: [
    'PK id',
    'FK category_id (nullable)',
    'UK slug',
    '   name, brand, gender, price',
    '   attributes, status, version'
  ]
});
entity('ca_img', {
  x: 1652, y: 568, w: 224, name: 'ProductImage',
  attrs: [
    'PK id',
    'FK product_id',
    '   image_url, sort_order',
    '   is_primary (1 active)'
  ]
});
entity('ca_prc', {
  x: 1902, y: 568, w: 256, name: 'PriceHistory',
  attrs: [
    'PK id',
    'FK product_id',
    'UK (product_id, version)',
    '   old_price, new_price'
  ]
});
entity('ca_rev', {
  x: 2184, y: 556, w: 314, name: 'Review',
  subhead: 'Verified via Order RPC',
  attrs: [
    'PK id',
    'FK product_id',
    'REF user_id -> Customer',
    '   rating (1..5), status',
    '   legacy_unverified'
  ]
});
entity('ca_var', {
  x: 2076, y: 120, w: 422, name: 'ProductVariant',
  attrs: [
    'PK id',
    'FK product_id -> Product',
    'UK sku | UK (product_id, size, color)',
    '   status, sync_status, version'
  ]
});
entity('ca_proj', {
  x: 2076, y: 336, w: 422, name: 'InventoryProjection',
  subhead: 'CQRS Read Model from inventory_db',
  attrs: [
    'PK,FK variant_id (1:0..1)',
    '   on_hand, reserved, available',
    '   stock_status, stock_version'
  ]
});

fkRel([
  [E.ca_cat.right, E.ca_cat.y + 50],
  [E.ca_cat.right + 22, E.ca_cat.y + 50],
  [E.ca_cat.right + 22, E.ca_cat.y + 94],
  [E.ca_cat.right, E.ca_cat.y + 94]
], '01', '0N');
fkRel([[1798, E.ca_cat.bottom], [1798, E.ca_prod.top]], '01', '0N');
fkRel([[E.ca_prod.right, 376], [2012, 376], [2012, 188], [E.ca_var.left, 188]], '1', '0N');
fkRel([[2287, E.ca_var.bottom], [2287, E.ca_proj.top]], '1', '01');
fkRel([[1756, E.ca_prod.bottom], [1756, E.ca_img.top]], '1', '0N');
fkRel([[1834, E.ca_prod.bottom], [1834, 526], [2030, 526], [2030, E.ca_prc.top]], '1', '0N');
fkRel([[1904, E.ca_prod.bottom], [1904, 504], [2341, 504], [2341, E.ca_rev.top]], '1', '0N');

// =========================================================================
// BOTTOM ROW: CORE COMMERCE & SAGA CONTEXTS (y = 930..1722, h = 792)
// =========================================================================

// 4. PROMOTION CONTEXT (4 tables) — x = 36..466
context({
  x: 36, y: 930, w: 430, h: 792,
  title: '4. Promotion Context',
  badge: 'promotion_db (4)',
  footer: 'Reliability (Fig. 7): Operations, Outbox'
});
entity('pr_cpn', {
  x: 64, y: 1002, w: 374, name: 'PromotionCoupon',
  attrs: [
    'PK id',
    'UK code (uppercase)',
    '   discount_type (PERCENT|FIXED)',
    '   percent_bps | fixed_amount',
    '   usage_limit, reserved, redeemed',
    '   invariant: res + red <= limit'
  ]
});
entity('pr_hld', {
  x: 64, y: 1326, w: 374, name: 'PromotionHold',
  attrs: [
    'PK id',
    'FK coupon_id -> Coupon',
    'REF customer_id -> Customer',
    'UK,REF checkout_ref -> Order',
    'UK idempotency_key',
    '   discount_minor, status, expires'
  ]
});
fkRel([[251, E.pr_cpn.bottom], [251, E.pr_hld.top]], '1', '0N');

// 5. ORDER & RMA CONTEXT — SAGA HUB (8 tables) — x = 588..1334 (w = 746)
context({
  x: 588, y: 930, w: 746, h: 792,
  title: '5. Order & RMA Context (Saga Hub)',
  badge: 'order_db (8)',
  footer: 'Reliability (Fig. 7): Operations, Inbox, Outbox',
  highlight: true
});
entity('or_ord', {
  x: 612, y: 992, w: 356, name: 'Order',
  subhead: 'Aggregate Root — Saga Source of Truth',
  attrs: [
    'PK id',
    'UK checkout_ref | UK idempotency',
    'REF customer_id (null for Guest)',
    '   contact_email, address_snapshot',
    '   subtotal, discount, shipping_fee',
    '   payable_minor, status, saga_st',
    '   carrier, tracking_no, ship_st',
    'REF inv_res_id, promo_hold_id',
    'REF loyalty_hold_id, pay_intent_id'
  ]
});
entity('or_itm', {
  x: 1026, y: 992, w: 274, name: 'OrderItem',
  attrs: [
    'PK id',
    'FK order_id -> Order',
    'REF product_id, variant_id',
    '   sku, qty, unit_price',
    '   line_total_minor'
  ]
});
entity('or_hst', {
  x: 1026, y: 1206, w: 274, name: 'OrderStatusHistory',
  attrs: [
    'PK id',
    'FK order_id -> Order',
    '   from_status -> to_status',
    '   actor_kind, reason'
  ]
});
entity('or_ret', {
  x: 612, y: 1410, w: 356, name: 'OrderReturn (RMA)',
  attrs: [
    'PK id',
    'UK rma_code | UK idempotency',
    'FK order_id -> Order',
    'REF customer_id, pay_refund_id',
    '   status, reason, refund_minor',
    '   refund_method, restocked'
  ]
});
entity('or_rit', {
  x: 1026, y: 1438, w: 274, name: 'OrderReturnItem',
  attrs: [
    'PK id',
    'FK return_id -> OrderReturn',
    'FK order_item_id -> OrderItem',
    'REF variant_id, sku',
    '   return_qty, line_refund'
  ]
});

fkRel([[E.or_ord.right, 1054], [E.or_itm.left, 1054]], '1', '1N');
fkRel([[E.or_ord.right, 1188], [998, 1188], [998, 1266], [E.or_hst.left, 1266]], '1', '0N');
fkRel([[790, E.or_ord.bottom], [790, E.or_ret.top]], '1', '0N');
fkRel([[E.or_ret.right, 1510], [E.or_rit.left, 1510]], '1', '1N');
fkRel([[E.or_itm.right, 1074], [1316, 1074], [1316, 1510], [E.or_rit.right, 1510]], '1', '0N');

// 6. INVENTORY CONTEXT (8 tables) — x = 1430..1976 (w = 546, spacious gutters for crisp routing!)
context({
  x: 1430, y: 930, w: 546, h: 792,
  title: '6. Inventory & WMS Context',
  badge: 'inventory_db (8)',
  footer: 'Reliability (Fig. 7): Operations, Outbox'
});
entity('in_stk', {
  x: 1484, y: 978, w: 456, name: 'InventoryStock',
  attrs: [
    'PK,REF variant_id -> ProductVariant',
    '   sku, on_hand, reserved, last_sold_at',
    '   pending_qc, rma_quar, clearance, dmg',
    '   status, ver | inv: reserved <= on_hand'
  ]
});
entity('in_res', {
  x: 1484, y: 1162, w: 212, name: 'InventoryReservation',
  attrs: [
    'PK id',
    'UK,REF checkout_ref -> Order',
    'UK idempotency_key',
    '   status (ACT|COM|REL|EXP)',
    '   expires_at'
  ]
});
entity('in_bat', {
  x: 1728, y: 1162, w: 212, name: 'InventoryBatch',
  subhead: 'Lot QC · RMA · FIFO Aging',
  attrs: [
    'PK id',
    'FK variant_id | UK lot_code',
    '   origin (SEED|INB|RMA|ADJ)',
    '   qc_st (PEND|AVL|CLR|DMG)',
    '   initial_qty, remaining_qty',
    '   source_ref, received_at'
  ]
});
entity('in_rit', {
  x: 1484, y: 1344, w: 212, name: 'ReservationItem',
  subhead: 'Composite PK',
  attrs: [
    'PK,FK reservation_id',
    'PK,FK variant_id',
    '   quantity (> 0)'
  ]
});
entity('in_bal', {
  x: 1484, y: 1516, w: 212, name: 'BatchAllocation',
  subhead: 'FIFO Lot Consumption',
  attrs: [
    'PK id',
    'FK reservation_id -> Res',
    'FK batch_id -> Batch',
    'FK variant_id, qty (> 0)'
  ]
});
entity('in_mov', {
  x: 1728, y: 1490, w: 212, name: 'StockMovement',
  subhead: 'Immutable Audit Ledger',
  attrs: [
    'PK id',
    'FK variant_id',
    'FK reservation_id (null)',
    'FK batch_id (null)',
    '   type, deltas, source_ref',
    '   actor_id, reason'
  ]
});

// Internal FKs for Inventory & WMS Context (spacious 20px-separated gutters, zero crossings)
fkRel([[1834, E.in_stk.bottom], [1834, E.in_bat.top]], '1', '0N');
fkRel([[E.in_stk.left, 1038], [1466, 1038], [1466, 1400], [E.in_rit.left, 1400]], '1', '0N');
fkRel([[E.in_stk.right, 1038], [1958, 1038], [1958, 1576], [E.in_mov.right, 1576]], '1', '0N');
fkRel([[1590, E.in_res.bottom], [1590, E.in_rit.top]], '1', '1N');
fkRel([[E.in_res.left, 1262], [1446, 1262], [1446, 1582], [E.in_bal.left, 1582]], '1', '0N');
fkRel([[1776, E.in_bat.bottom], [1776, 1486], [1590, 1486], [1590, E.in_bal.top]], '1', '0N');
fkRel([[1868, E.in_bat.bottom], [1868, E.in_mov.top]], '01', '0N');

// 7. PAYMENT & REFUND CONTEXT (6 tables) — x = 2054..2524 (w = 470, wide 92px gap!)
context({
  x: 2054, y: 930, w: 470, h: 792,
  title: '7. Payment & Refund Context',
  badge: 'payment_db (6)',
  footer: 'Reliability (Fig. 7): Operations, Outbox'
});
entity('pa_int', {
  x: 2078, y: 992, w: 422, name: 'PaymentIntent',
  attrs: [
    'PK id',
    'UK,REF order_id | UK,REF checkout_ref',
    'REF customer_id -> Customer',
    '   provider (STRIPE|COD), amount',
    '   refunded_minor, status, version'
  ]
});
entity('pa_att', {
  x: 2078, y: 1236, w: 200, name: 'PaymentAttempt',
  attrs: [
    'PK id',
    'FK payment_intent_id',
    'UK provider_event_id',
    '   status, amount'
  ]
});
entity('pa_ref', {
  x: 2300, y: 1236, w: 200, name: 'PaymentRefund',
  attrs: [
    'PK id',
    'FK payment_intent_id',
    'REF order_id',
    '   amount, status'
  ]
});
entity('pa_whk', {
  x: 2078, y: 1456, w: 422, name: 'PaymentWebhookEvent',
  subhead: 'Idempotent Webhook Dedup Store',
  attrs: [
    'PK event_id',
    '   provider, event_type, intent_id',
    '   payload_hash, outcome, received'
  ]
});

fkRel([[2178, E.pa_int.bottom], [2178, E.pa_att.top]], '1', '0N');
fkRel([[2400, E.pa_int.bottom], [2400, E.pa_ref.top]], '1', '0N');

// =========================================================================
// UNIFIED CROSS-SERVICE LINKS — WIDE SPACIOUS CORRIDORS, ZERO CROSSINGS!
// =========================================================================
// 1) Customer -> Identity (122px gap!)
softRef([[588, 174], [466, 174]], 'customer_id [1]', 527, 152);

// 2) Customer -> Catalog (122px gap!)
softRef([[1504, 668], [1626, 668]], 'variant_id [1]', 1565, 646);

// 3) Order -> Customer (customer_id [0..1]) — wide middle corridor y=800..930!
softRef([[770, 930], [770, 800]], 'Order.customer_id -> Customer [0..1]', 770, 865);

// 4) Order -> Customer LoyaltyHold
softRef([[1135, 930], [1135, 800]], 'Order.loyalty_hold_id [0..1]', 1135, 865);

// 5) OrderItem -> Catalog ProductVariant
softRef([[1305, 930], [1305, 865], [1740, 865], [1740, 800]], 'OrderItem.variant_id -> Variant [1]', 1522, 865);

// 6) Order -> PromotionHold (122px gap!)
softRef([[588, 1384], [466, 1384]], 'promo_hold [0..1]', 527, 1362);

// 7) Order -> InventoryReservation
softRef([[1334, 1204], [1430, 1204]], 'res_id [0..1]', 1382, 1182);

// 7b) OrderReturn (RMA) -> InventoryBatch (RMA Quarantine via RMQ)
softRef([[1334, 1510], [1430, 1510]], 'rma_quar [0..N]', 1382, 1488);

// 8) Order -> PaymentIntent via CLEAN BOTTOM CORRIDOR (y = 1766, ZERO crossings, NO legend below!)
softRef([[1140, 1722], [1140, 1768], [2289, 1768], [2289, 1722]], 'Order.payment_intent_id -> PaymentIntent.id [0..1]', 1714, 1768);

// 9) Dedicated ASYNC EVENT SYNC (CQRS) arrow from Inventory -> Catalog (amber dotted!)
eventSync([[1920, 930], [1920, 800]], '«event sync» stock.changed -> InventoryProjection', 2080, 865);

// ---------------- OUTER FRAME ----------------
const title = 'Logical Entity-Relationship Model — 7 Bounded Contexts (Database-per-Service · 55 Tables · 0 Cross-DB FKs)';
const tabW = 815;
const frame = `<g>
  <rect x="${FM}" y="${FM}" width="${W - FM * 2}" height="${H - FM * 2}" fill="none" stroke="${C.dark}" stroke-width="1.6"/>
  <polygon points="${FM},${FM} ${FM + tabW},${FM} ${FM + tabW},${FM + 23} ${FM + tabW - 10},${FM + 32} ${FM},${FM + 32}" fill="#FFFFFF" stroke="${C.dark}" stroke-width="1.6"/>
  <text x="${FM + 14}" y="${FM + 21.5}" fill="${C.ink}" font-size="14" font-weight="700">${esc(title)}</text>
</g>`;

const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="Helvetica Neue, Inter, Arial, sans-serif">
<defs>
  <marker id="a-soft" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="9" markerHeight="9" orient="auto">
    <path d="M 1 1 L 9 5 L 1 9" fill="none" stroke="${C.softLine}" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>
  </marker>
  <marker id="a-evt" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="9" markerHeight="9" orient="auto">
    <path d="M 1 1 L 9 5 L 1 9" fill="none" stroke="${C.evtLine}" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>
  </marker>
</defs>
<rect width="${W}" height="${H}" fill="#FFFFFF"/>
${frame}
${ctxLayer}
${fkLayer}
${entLayer}
${softLayer}
${labelLayer}
</svg>
`;

writeFileSync(svgPath, svg, 'utf8');
execSync(`/opt/homebrew/bin/rsvg-convert -z 1.6 "${svgPath}" -o "${pngPath}"`);
console.log('Rendered Fig 6 v3 (No Legend, Large Typography):', pngPath);
