import { writeFileSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const svgPath = resolve(__dirname, 'fig7_physical_db_part1.svg');
const pngPath = resolve(__dirname, 'fig7_physical_db_part1.png');

// NO LEGEND BAR, enlarged SQL typography (11.4–14.2px), larger Crow's Foot, wider routing gaps!
const W = 2940;
const H = 2640;
const FM = 16;

const C = {
  ink: '#0F172A',
  sub: '#334155',
  muted: '#475569',
  dark: '#1E293B',
  navy: '#1E3A5F',
  dbBg: '#F8FAFC',
  dbBorder: '#64748B',
  domHead: '#1E293B',
  relHead: '#E2E8F0',
  relBorder: '#64748B',
  tblBorder: '#334155',
  rowAlt: '#F8FAFC',
  fkLine: '#1E293B',
  checkBg: '#F1F5F9',
  checkTxt: '#334155'
};

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

let dbLayer = '';
let fkLayer = '';
let tblLayer = '';

const T = {};

// ---------------- DATABASE CONTAINER ----------------
function dbBox({ x, y, w, h, name, subtitle, badge }) {
  dbLayer += `<g>
    <rect x="${x}" y="${y}" width="${w}" height="${h}" rx="6" fill="${C.dbBg}" stroke="${C.dbBorder}" stroke-width="1.7"/>
    <rect x="${x}" y="${y}" width="${w}" height="44" rx="6" fill="#EFF6FF" stroke="${C.dbBorder}" stroke-width="1.7"/>
    <rect x="${x + 1}" y="${y + 34}" width="${w - 2}" height="10" fill="#EFF6FF"/>
    <line x1="${x}" y1="${y + 44}" x2="${x + w}" y2="${y + 44}" stroke="${C.dbBorder}" stroke-width="1.3"/>
    <text x="${x + 18}" y="${y + 29}" fill="${C.navy}" font-size="17.5" font-weight="700">${esc(name)}</text>
    <text x="${x + 18 + name.length * 11.2}" y="${y + 28.5}" fill="${C.muted}" font-size="13.5" font-weight="500">— ${esc(subtitle)}</text>
    <text x="${x + w - 18}" y="${y + 28.5}" text-anchor="end" fill="${C.ink}" font-size="13.8" font-weight="700">${esc(badge)}</text>
  </g>`;
}

// ---------------- PHYSICAL TABLE BOX (LARGE FONT, STRICT 1 ROW = 1 PHYSICAL COLUMN) ----------------
function table(id, { x, y, w, name, cols, footers = [], reliability = false }) {
  const rowH = 19.5;
  const headH = 30;
  const footH = footers.length ? footers.length * 17 + 10 : 0;
  const h = headH + cols.length * rowH + footH + 6;
  T[id] = { x, y, w, h, cx: x + w / 2, cy: y + h / 2, left: x, top: y, right: x + w, bottom: y + h };

  const border = reliability ? C.relBorder : C.tblBorder;
  const dash = reliability ? 'stroke-dasharray="6,4"' : '';
  const headBg = reliability ? C.relHead : C.domHead;
  const headFg = reliability ? C.ink : '#FFFFFF';
  const tagW = 66;

  let g = `<g id="${id}">
    <rect x="${x}" y="${y}" width="${w}" height="${h}" rx="4" fill="#FFFFFF" stroke="${border}" stroke-width="1.5" ${dash}/>
    <rect x="${x}" y="${y}" width="${w}" height="${headH}" rx="4" fill="${headBg}"/>
    <rect x="${x}" y="${y + headH - 4}" width="${w}" height="4" fill="${headBg}"/>
    <line x1="${x}" y1="${y + headH}" x2="${x + w}" y2="${y + headH}" stroke="${border}" stroke-width="1.1"/>
    <text x="${x + 11}" y="${y + 20.5}" fill="${headFg}" font-size="14" font-weight="700">${esc(name)}</text>`;

  if (reliability) {
    g += `<text x="${x + w - 10}" y="${y + 19.5}" text-anchor="end" fill="${C.muted}" font-size="10.8" font-weight="700">RELIABILITY</text>`;
  }

  cols.forEach(([tag, col, typ], i) => {
    const ry = y + headH + 2 + i * rowH;
    const ty = ry + 14.5;
    if (i % 2 === 1) {
      g += `<rect x="${x + 1}" y="${ry}" width="${w - 2}" height="${rowH}" fill="${C.rowAlt}"/>`;
    }
    const isRef = tag.includes('REF');
    const isKey = tag.includes('PK') || tag.includes('FK') || tag.includes('UK');
    const tagCol = isRef ? C.navy : (isKey ? C.ink : C.muted);
    const colFg = isRef ? C.navy : (isKey ? C.ink : C.sub);
    const colWt = (isKey || isRef) ? 700 : 400;

    if (tag) {
      g += `<text x="${x + 9}" y="${ty}" fill="${tagCol}" font-size="11" font-weight="700">${esc(tag)}</text>`;
    }
    g += `<text x="${x + tagW}" y="${ty}" fill="${colFg}" font-size="12.2" font-weight="${colWt}">${esc(col)}</text>`;
    if (typ) {
      g += `<text x="${x + w - 9}" y="${ty}" text-anchor="end" fill="${C.muted}" font-size="11.2" font-family="Menlo, Monaco, Consolas, monospace">${esc(typ)}</text>`;
    }
  });

  if (footers.length) {
    const fy = y + h - footH;
    g += `<line x1="${x}" y1="${fy}" x2="${x + w}" y2="${fy}" stroke="#CBD5E1" stroke-width="1"/>
      <rect x="${x + 1}" y="${fy + 0.5}" width="${w - 2}" height="${footH - 1.5}" fill="${C.checkBg}"/>`;
    footers.forEach((f, idx) => {
      g += `<text x="${x + 9}" y="${fy + 16 + idx * 17}" fill="${C.checkTxt}" font-size="10.8" font-weight="600">${esc(f)}</text>`;
    });
  }

  g += `</g>`;
  tblLayer += g;
}

// ---------------- ENLARGED IE CROW'S FOOT ENDPOINTS (PURE SVG 1.1) ----------------
function crowsFoot(x, y, dx, dy, card) {
  const px = -dy;
  const py = dx;
  let g = `<g stroke="${C.fkLine}" stroke-width="1.8" fill="#FFFFFF" stroke-linecap="round">`;
  const tick = (dist, half = 7.5) => {
    const cx = x + dx * dist, cy = y + dy * dist;
    g += `<line x1="${cx - px * half}" y1="${cy - py * half}" x2="${cx + px * half}" y2="${cy + py * half}"/>`;
  };
  const circle = (dist, r = 4.8) => {
    g += `<circle cx="${x + dx * dist}" cy="${y + dy * dist}" r="${r}"/>`;
  };
  const crow = (spread = 8, depth = 13) => {
    const bx = x + dx * depth, by = y + dy * depth;
    g += `<line x1="${bx}" y1="${by}" x2="${x + px * spread}" y2="${y + py * spread}"/>`;
    g += `<line x1="${bx}" y1="${by}" x2="${x - px * spread}" y2="${y - py * spread}"/>`;
  };
  if (card === '1') { tick(7); tick(13); }
  else if (card === '01') { tick(7); circle(16); }
  else if (card === '1N') { crow(8, 13); tick(15); }
  else if (card === '0N') { crow(8, 13); circle(20); }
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

// =========================================================================
// 1. ORDER_DB (TOP-LEFT: 8 TABLES = 5 DOMAIN + 3 RELIABILITY · 5 HARD FKs)
// =========================================================================
dbBox({
  x: 38, y: 66, w: 1580, h: 1538,
  name: 'order_db',
  subtitle: 'Order, Checkout Saga Orchestrator & RMA Service (PostgreSQL)',
  badge: '8 Tables · 5 Hard FKs'
});

table('orders', {
  x: 64, y: 170, w: 504, name: 'orders',
  cols: [
    ['PK', 'id', 'BIGINT NN'],
    ['UK', 'checkout_ref', 'VARCHAR(120) NN'],
    ['UK', 'idempotency_key', 'VARCHAR(180) NN'],
    ['', 'request_hash', 'CHAR(64) NN'],
    ['REF', 'customer_id', 'BIGINT NULL'],
    ['', 'contact_email', 'VARCHAR(200) NN'],
    ['', 'currency', 'CHAR(3) NN DEF VND'],
    ['', 'subtotal_minor', 'BIGINT NN'],
    ['', 'discount_minor', 'BIGINT NN DEF 0'],
    ['', 'loyalty_points_used', 'INTEGER NN DEF 0'],
    ['', 'loyalty_discount_minor', 'BIGINT NN DEF 0'],
    ['', 'shipping_fee_minor', 'BIGINT NN DEF 0'],
    ['', 'carrier_fee_minor', 'BIGINT NN DEF 0'],
    ['', 'payable_minor', 'BIGINT NN'],
    ['REF', 'coupon_id', 'BIGINT NULL'],
    ['', 'coupon_code', 'VARCHAR(50) NULL'],
    ['', 'payment_method', 'VARCHAR(20) NN DEF CARD'],
    ['', 'status', 'VARCHAR(32) NN'],
    ['', 'saga_status', 'VARCHAR(32) NN'],
    ['', 'return_status', 'VARCHAR(24) NN DEF NONE'],
    ['REF', 'inventory_reservation_id', 'UUID NULL'],
    ['REF', 'promotion_hold_id', 'UUID NULL'],
    ['REF', 'loyalty_hold_id', 'UUID NULL'],
    ['REF', 'payment_intent_id', 'UUID NULL'],
    ['', 'shipping_address_snapshot', 'JSONB NN'],
    ['', 'carrier', 'VARCHAR(40) NN DEF GHN'],
    ['', 'tracking_number', 'VARCHAR(80) NULL'],
    ['', 'shipment_status', 'VARCHAR(32) NN DEF NONE'],
    ['', 'version', 'BIGINT NN DEF 1'],
    ['', 'expires_at', 'TIMESTAMPTZ NN'],
    ['', 'created_at', 'TIMESTAMPTZ NN']
  ],
  footers: [
    "CHECK: discount_minor >= 0 AND <= subtotal_minor; *_minor >= 0",
    "Partial IDX: (status, expires_at) WHERE status = 'PENDING_PAYMENT'",
    "+ 14 hold-status / lifecycle timestamp cols in 001_order.sql"
  ]
});

table('order_items', {
  x: 634, y: 170, w: 468, name: 'order_items',
  cols: [
    ['PK', 'id', 'BIGSERIAL NN'],
    ['FK', 'order_id -> orders(id) [CASCADE]', 'BIGINT NN'],
    ['REF', 'product_id', 'BIGINT NN'],
    ['REF', 'variant_id', 'BIGINT NN'],
    ['', 'sku', 'VARCHAR(120) NN'],
    ['', 'product_name', 'VARCHAR(255) NN'],
    ['', 'size', 'VARCHAR(40) NULL'],
    ['', 'color', 'VARCHAR(80) NULL'],
    ['', 'quantity', 'INTEGER NN'],
    ['', 'unit_price_minor', 'BIGINT NN'],
    ['', 'line_total_minor', 'BIGINT NN'],
    ['', 'weight_grams', 'INTEGER NN DEF 700'],
    ['', 'created_at', 'TIMESTAMPTZ NN']
  ],
  footers: [
    'CHECK: quantity > 0 AND <= 10000; unit_price_minor >= 0',
    'IDX: (order_id, id)'
  ]
});

table('order_status_history', {
  x: 1144, y: 170, w: 448, name: 'order_status_history',
  cols: [
    ['PK', 'id', 'UUID NN'],
    ['FK', 'order_id -> orders(id) [CASCADE]', 'BIGINT NN'],
    ['', 'from_status', 'VARCHAR(32) NULL'],
    ['', 'to_status', 'VARCHAR(32) NN'],
    ['', 'actor_kind', 'VARCHAR(20) NN'],
    ['', 'reason', 'VARCHAR(250) NULL'],
    ['', 'created_at', 'TIMESTAMPTZ NN']
  ],
  footers: ['IDX: (order_id, created_at)']
});

table('order_returns', {
  x: 64, y: 954, w: 504, name: 'order_returns',
  cols: [
    ['PK', 'id', 'BIGSERIAL NN'],
    ['UK', 'rma_code', 'VARCHAR(40) NN'],
    ['UK', 'idempotency_key', 'VARCHAR(180) NN'],
    ['FK', 'order_id -> orders(id) [RESTRICT]', 'BIGINT NN'],
    ['REF', 'customer_id', 'BIGINT NULL'],
    ['', 'status', 'VARCHAR(24) NN DEF REQUESTED'],
    ['', 'reason_code', 'VARCHAR(32) NN'],
    ['', 'reason_detail', 'VARCHAR(500) NN'],
    ['', 'evidence_urls', 'JSONB NN'],
    ['', 'return_ratio', 'NUMERIC(6,4) NN DEF 1.0000'],
    ['', 'returned_subtotal_minor', 'BIGINT NN DEF 0'],
    ['', 'refund_minor', 'BIGINT NN DEF 0'],
    ['', 'refund_method', 'VARCHAR(32) NN'],
    ['', 'bank_info', 'JSONB NULL'],
    ['REF', 'payment_refund_id', 'VARCHAR(120) NULL'],
    ['', 'inventory_restocked', 'BOOLEAN NN DEF false'],
    ['', 'loyalty_reversed', 'BOOLEAN NN DEF false'],
    ['', 'loyalty_points_clawed_back', 'INTEGER NN DEF 0'],
    ['', 'loyalty_points_refunded', 'INTEGER NN DEF 0'],
    ['', 'reviewed_by', 'VARCHAR(80) NULL'],
    ['', 'created_at', 'TIMESTAMPTZ NN']
  ],
  footers: [
    'customer_id nullable via 004_order_guest_returns.sql (Guest RMA)',
    'IDX: (order_id, id DESC), (customer_id, created_at DESC); + 7 cols'
  ]
});

table('order_return_items', {
  x: 634, y: 954, w: 468, name: 'order_return_items',
  cols: [
    ['PK', 'id', 'BIGSERIAL NN'],
    ['FK', 'return_id -> order_returns(id) [CASCADE]', 'BIGINT NN'],
    ['FK', 'order_item_id -> order_items(id) [RESTRICT]', 'BIGINT NN'],
    ['REF', 'product_id', 'BIGINT NN'],
    ['REF', 'variant_id', 'BIGINT NN'],
    ['', 'sku', 'VARCHAR(100) NN'],
    ['', 'product_name', 'VARCHAR(200) NN'],
    ['', 'size', 'VARCHAR(30) NULL'],
    ['', 'color', 'VARCHAR(80) NULL'],
    ['', 'ordered_qty', 'INTEGER NN'],
    ['', 'return_qty', 'INTEGER NN'],
    ['', 'unit_price_minor', 'BIGINT NN'],
    ['', 'line_refund_minor', 'BIGINT NN']
  ],
  footers: [
    'CHECK: ordered_qty > 0 AND return_qty > 0 AND <= ordered_qty',
    'IDX: (return_id)'
  ]
});

table('order_operations', {
  x: 1144, y: 954, w: 448, name: 'order_operations', reliability: true,
  cols: [
    ['PK', 'operation_key', 'VARCHAR(220) NN'],
    ['', 'request_hash', 'CHAR(64) NN'],
    ['', 'result', 'JSONB NN'],
    ['', 'created_at', 'TIMESTAMPTZ NN']
  ]
});
table('order_inbox', {
  x: 1144, y: 1112, w: 448, name: 'order_inbox', reliability: true,
  cols: [
    ['PK', 'message_id', 'VARCHAR(180) NN'],
    ['', 'topic', 'VARCHAR(120) NN'],
    ['', 'order_id', 'BIGINT NULL'],
    ['', 'processed_at', 'TIMESTAMPTZ NN']
  ]
});
table('order_outbox', {
  x: 1144, y: 1270, w: 448, name: 'order_outbox', reliability: true,
  cols: [
    ['PK', 'id', 'UUID NN'],
    ['', 'topic', 'VARCHAR(120) NN'],
    ['', 'envelope', 'JSONB NN'],
    ['', 'created_at', 'TIMESTAMPTZ NN'],
    ['', 'published_at', 'TIMESTAMPTZ NULL']
  ],
  footers: ['Partial IDX: (created_at, id) WHERE published_at IS NULL']
});

// =========================================================================
// 2. INVENTORY_DB (TOP-RIGHT: 6 TABLES = 4 DOMAIN + 2 RELIABILITY · 4 HARD FKs)
// =========================================================================
dbBox({
  x: 1656, y: 66, w: 1246, h: 1538,
  name: 'inventory_db',
  subtitle: 'Stock Balances, TTL Holds & Ledger Service (PostgreSQL)',
  badge: '6 Tables · 4 Hard FKs'
});

table('inventory_stock', {
  x: 1684, y: 170, w: 562, name: 'inventory_stock',
  cols: [
    ['PK,REF', 'variant_id', 'INTEGER NN'],
    ['', 'sku', 'TEXT NULL'],
    ['', 'on_hand_qty', 'INTEGER NN DEF 0'],
    ['', 'reserved_qty', 'INTEGER NN DEF 0'],
    ['', 'status', 'TEXT NN DEF ACTIVE'],
    ['', 'version', 'BIGINT NN DEF 0'],
    ['', 'created_at', 'TIMESTAMPTZ NN'],
    ['', 'updated_at', 'TIMESTAMPTZ NN']
  ],
  footers: ['CHECK: variant_id > 0 AND reserved_qty >= 0 AND <= on_hand_qty']
});

table('inventory_reservations', {
  x: 2300, y: 170, w: 558, name: 'inventory_reservations',
  cols: [
    ['PK', 'id', 'UUID NN'],
    ['UK,REF', 'checkout_ref', 'TEXT NN'],
    ['UK', 'idempotency_key', 'TEXT NN'],
    ['', 'request_hash', 'CHAR(64) NN'],
    ['', 'status', 'TEXT NN'],
    ['', 'expires_at', 'TIMESTAMPTZ NN'],
    ['', 'created_at', 'TIMESTAMPTZ NN'],
    ['', 'committed_at', 'TIMESTAMPTZ NULL'],
    ['', 'released_at', 'TIMESTAMPTZ NULL']
  ],
  footers: [
    "CHECK: status IN ('ACTIVE','COMMITTED','RELEASED','EXPIRED')",
    "Partial IDX: (expires_at, id) WHERE status = 'ACTIVE'"
  ]
});

table('inventory_stock_movements', {
  x: 1684, y: 604, w: 562, name: 'inventory_stock_movements',
  cols: [
    ['PK', 'id', 'UUID NN'],
    ['FK,UK1', 'variant_id -> inventory_stock(variant_id) [NO ACTION]', 'INTEGER NN'],
    ['FK', 'reservation_id -> inventory_reservations(id) [NO ACTION]', 'UUID NULL'],
    ['UK1', 'operation_key', 'TEXT NN'],
    ['UK1', 'movement_type', 'TEXT NN'],
    ['', 'delta_on_hand', 'INTEGER NN'],
    ['', 'delta_reserved', 'INTEGER NN'],
    ['', 'created_at', 'TIMESTAMPTZ NN']
  ],
  footers: [
    'UK1: (operation_key, variant_id, movement_type)',
    'CHECK: delta_on_hand <> 0 OR delta_reserved <> 0'
  ]
});

table('inventory_reservation_items', {
  x: 2300, y: 604, w: 558, name: 'inventory_reservation_items',
  cols: [
    ['PK,FK', 'reservation_id -> inventory_reservations(id) [NO ACTION]', 'UUID NN'],
    ['PK,FK', 'variant_id -> inventory_stock(variant_id) [NO ACTION]', 'INTEGER NN'],
    ['', 'quantity', 'INTEGER NN']
  ],
  footers: [
    'Composite PK: (reservation_id, variant_id)',
    'CHECK: quantity > 0'
  ]
});

table('inventory_operations', {
  x: 1684, y: 1094, w: 562, name: 'inventory_operations', reliability: true,
  cols: [
    ['PK', 'operation_key', 'TEXT NN'],
    ['', 'request_hash', 'CHAR(64) NN'],
    ['', 'result', 'JSONB NULL'],
    ['', 'created_at', 'TIMESTAMPTZ NN']
  ]
});

table('inventory_outbox', {
  x: 2300, y: 1094, w: 558, name: 'inventory_outbox', reliability: true,
  cols: [
    ['PK', 'id', 'UUID NN'],
    ['', 'topic', 'TEXT NN'],
    ['', 'envelope', 'JSONB NN'],
    ['', 'created_at', 'TIMESTAMPTZ NN'],
    ['', 'published_at', 'TIMESTAMPTZ NULL']
  ],
  footers: ['Partial IDX: (created_at, id) WHERE published_at IS NULL']
});

// =========================================================================
// 3. PAYMENT_DB (BOTTOM-LEFT: 6 TABLES = 3 DOMAIN + 3 RELIABILITY · 2 HARD FKs)
// =========================================================================
dbBox({
  x: 38, y: 1640, w: 1580, h: 958,
  name: 'payment_db',
  subtitle: 'Payment Intents, Attempts, Refunds & Stripe Webhooks (PostgreSQL)',
  badge: '6 Tables · 2 Hard FKs'
});

table('payment_intents', {
  x: 64, y: 1708, w: 504, name: 'payment_intents',
  cols: [
    ['PK', 'id', 'UUID NN'],
    ['UK,REF', 'order_id', 'BIGINT NN'],
    ['UK,REF', 'checkout_ref', 'VARCHAR(120) NN'],
    ['REF', 'customer_id', 'BIGINT NULL'],
    ['', 'provider', 'VARCHAR(20) NN'],
    ['', 'payment_method', 'VARCHAR(20) NN'],
    ['UK', 'provider_intent_id', 'VARCHAR(180) NN'],
    ['', 'client_secret', 'VARCHAR(300) NULL'],
    ['', 'amount_minor', 'BIGINT NN'],
    ['', 'refunded_minor', 'BIGINT NN DEF 0'],
    ['', 'currency', 'CHAR(3) NN DEF VND'],
    ['', 'status', 'VARCHAR(32) NN'],
    ['UK', 'idempotency_key', 'VARCHAR(180) NN'],
    ['', 'request_hash', 'CHAR(64) NN'],
    ['', 'last_error_code', 'VARCHAR(100) NULL'],
    ['', 'last_error_message', 'VARCHAR(500) NULL'],
    ['', 'version', 'BIGINT NN DEF 1'],
    ['', 'created_at', 'TIMESTAMPTZ NN'],
    ['', 'succeeded_at', 'TIMESTAMPTZ NULL'],
    ['', 'refunded_at', 'TIMESTAMPTZ NULL']
  ],
  footers: [
    'CHECK: amount_minor >= 0 AND refunded_minor >= 0 AND <= amount_minor',
    'Synthetic provider_intent_id for COD; + updated_at, canceled_at'
  ]
});

table('payment_attempts', {
  x: 634, y: 1708, w: 468, name: 'payment_attempts',
  cols: [
    ['PK', 'id', 'UUID NN'],
    ['FK', 'payment_intent_id -> payment_intents(id) [RESTRICT]', 'UUID NN'],
    ['UK', 'provider_event_id', 'VARCHAR(180) NN'],
    ['', 'attempt_status', 'VARCHAR(32) NN'],
    ['', 'amount_minor', 'BIGINT NN'],
    ['', 'failure_code', 'VARCHAR(100) NULL'],
    ['', 'failure_message', 'VARCHAR(500) NULL'],
    ['', 'occurred_at', 'TIMESTAMPTZ NN']
  ],
  footers: [
    "CHECK: attempt_status IN ('SUCCEEDED','FAILED','CANCELED')",
    'IDX: (payment_intent_id, occurred_at DESC)'
  ]
});

table('payment_refunds', {
  x: 634, y: 2010, w: 468, name: 'payment_refunds',
  cols: [
    ['PK', 'id', 'UUID NN'],
    ['FK', 'payment_intent_id -> payment_intents(id) [RESTRICT]', 'UUID NN'],
    ['REF', 'order_id', 'BIGINT NN'],
    ['UK', 'provider_refund_id', 'VARCHAR(180) NN'],
    ['', 'amount_minor', 'BIGINT NN'],
    ['', 'currency', 'CHAR(3) NN DEF VND'],
    ['', 'reason', 'VARCHAR(250) NN'],
    ['', 'status', 'VARCHAR(24) NN'],
    ['UK', 'idempotency_key', 'VARCHAR(180) NN'],
    ['', 'request_hash', 'CHAR(64) NN'],
    ['', 'created_at', 'TIMESTAMPTZ NN']
  ],
  footers: [
    "CHECK: amount_minor > 0 AND status IN ('SUCCEEDED','FAILED')",
    'IDX: (payment_intent_id)'
  ]
});

table('payment_webhook_events', {
  x: 1144, y: 1708, w: 448, name: 'payment_webhook_events', reliability: true,
  cols: [
    ['PK', 'event_id', 'VARCHAR(180) NN'],
    ['', 'provider', 'VARCHAR(20) NN'],
    ['', 'event_type', 'VARCHAR(100) NN'],
    ['', 'provider_intent_id', 'VARCHAR(180) NULL'],
    ['', 'payload_hash', 'CHAR(64) NN'],
    ['', 'outcome', 'VARCHAR(40) NN'],
    ['', 'received_at', 'TIMESTAMPTZ NN']
  ],
  footers: ['Idempotent Stripe Webhook Deduplication Store']
});

table('payment_operations', {
  x: 1144, y: 1966, w: 448, name: 'payment_operations', reliability: true,
  cols: [
    ['PK', 'operation_key', 'VARCHAR(220) NN'],
    ['', 'request_hash', 'CHAR(64) NN'],
    ['', 'result', 'JSONB NN'],
    ['', 'created_at', 'TIMESTAMPTZ NN']
  ]
});

table('payment_outbox', {
  x: 1144, y: 2142, w: 448, name: 'payment_outbox', reliability: true,
  cols: [
    ['PK', 'id', 'UUID NN'],
    ['', 'topic', 'VARCHAR(120) NN'],
    ['', 'envelope', 'JSONB NN'],
    ['', 'created_at', 'TIMESTAMPTZ NN'],
    ['', 'published_at', 'TIMESTAMPTZ NULL']
  ],
  footers: ['Partial IDX: (created_at, id) WHERE published_at IS NULL']
});

// =========================================================================
// 4. PROMOTION_DB (BOTTOM-RIGHT: 4 TABLES = 2 DOMAIN + 2 RELIABILITY · 1 HARD FK)
// =========================================================================
dbBox({
  x: 1656, y: 1640, w: 1246, h: 958,
  name: 'promotion_db',
  subtitle: 'Coupon Rules & Reservation Hold Service (PostgreSQL)',
  badge: '4 Tables · 1 Hard FK'
});

table('promotion_coupons', {
  x: 1684, y: 1708, w: 562, name: 'promotion_coupons',
  cols: [
    ['PK', 'id', 'INTEGER NN'],
    ['UK', 'code', 'VARCHAR(50) NN'],
    ['', 'discount_type', 'TEXT NN'],
    ['', 'percent_bps', 'INTEGER NULL'],
    ['', 'fixed_amount_minor', 'BIGINT NULL'],
    ['', 'max_discount_minor', 'BIGINT NULL'],
    ['', 'currency', 'CHAR(3) NN DEF VND'],
    ['', 'min_order_minor', 'BIGINT NN DEF 0'],
    ['', 'usage_limit', 'INTEGER NULL'],
    ['', 'per_customer_limit', 'INTEGER NN DEF 1'],
    ['', 'starts_at', 'TIMESTAMPTZ NULL'],
    ['', 'ends_at', 'TIMESTAMPTZ NULL'],
    ['', 'status', 'TEXT NN DEF ACTIVE'],
    ['', 'reserved_count', 'INTEGER NN DEF 0'],
    ['', 'redeemed_count', 'INTEGER NN DEF 0'],
    ['', 'version', 'BIGINT NN DEF 1']
  ],
  footers: [
    'CHECK: reserved >= 0 AND redeemed >= 0; discount_type XOR CHECK',
    'CHECK: usage_limit IS NULL OR reserved + redeemed <= usage_limit'
  ]
});

table('promotion_holds', {
  x: 2300, y: 1708, w: 558, name: 'promotion_holds',
  cols: [
    ['PK', 'id', 'UUID NN'],
    ['FK', 'coupon_id -> promotion_coupons(id) [NO ACTION]', 'INTEGER NN'],
    ['REF', 'customer_id', 'INTEGER NN'],
    ['UK,REF', 'checkout_ref', 'VARCHAR(180) NN'],
    ['UK', 'idempotency_key', 'VARCHAR(180) NN'],
    ['', 'request_hash', 'CHAR(64) NN'],
    ['', 'subtotal_minor', 'BIGINT NN'],
    ['', 'discount_minor', 'BIGINT NN'],
    ['', 'source', 'TEXT NN DEF CHECKOUT'],
    ['', 'status', 'TEXT NN'],
    ['', 'expires_at', 'TIMESTAMPTZ NN'],
    ['', 'created_at', 'TIMESTAMPTZ NN'],
    ['', 'finalized_at', 'TIMESTAMPTZ NULL']
  ],
  footers: [
    'CHECK: discount_minor >= 0 AND <= subtotal_minor',
    "Partial IDX: (expires_at, id) WHERE status = 'ACTIVE'"
  ]
});

table('promotion_operations', {
  x: 1684, y: 2214, w: 562, name: 'promotion_operations', reliability: true,
  cols: [
    ['PK', 'operation_key', 'VARCHAR(180) NN'],
    ['', 'request_hash', 'CHAR(64) NN'],
    ['', 'result', 'JSONB NN'],
    ['', 'created_at', 'TIMESTAMPTZ NN']
  ]
});

table('promotion_outbox', {
  x: 2300, y: 2214, w: 558, name: 'promotion_outbox', reliability: true,
  cols: [
    ['PK', 'id', 'UUID NN'],
    ['', 'topic', 'VARCHAR(180) NN'],
    ['', 'envelope', 'JSONB NN'],
    ['', 'created_at', 'TIMESTAMPTZ NN'],
    ['', 'published_at', 'TIMESTAMPTZ NULL']
  ],
  footers: ['Partial IDX: (created_at, id) WHERE published_at IS NULL']
});

// =========================================================================
// ALL 12 INTRA-DB HARD FOREIGN KEYS (100% PLANAR, WIDE SPACIOUS ROUTING!)
// =========================================================================
// order_db (5 FKs)
fkRel([[T.orders.right, 252], [T.order_items.left, 252]], '1', '1N');
fkRel([[420, T.orders.top], [420, 134], [1368, 134], [1368, T.order_status_history.top]], '1', '1N');
fkRel([[316, T.orders.bottom], [316, T.order_returns.top]], '1', '0N');
fkRel([[T.order_returns.right, 1044], [T.order_return_items.left, 1044]], '1', '1N');
fkRel([[868, T.order_items.bottom], [868, T.order_return_items.top]], '1', '0N');

// inventory_db (4 FKs — 100% PLANAR!)
fkRel([[1965, T.inventory_stock.bottom], [1965, T.inventory_stock_movements.top]], '1', '0N');
fkRel([[2579, T.inventory_reservations.bottom], [2579, T.inventory_reservation_items.top]], '1', '1N');
fkRel([[2430, T.inventory_reservations.bottom], [2430, 502], [2140, 502], [2140, T.inventory_stock_movements.top]], '01', '0N');
fkRel([
  [2120, T.inventory_stock.top],
  [2120, 134],
  [2880, 134],
  [2880, 686],
  [T.inventory_reservation_items.right, 686]
], '1', '0N');

// payment_db (2 FKs)
fkRel([[T.payment_intents.right, 1806], [T.payment_attempts.left, 1806]], '1', '0N');
fkRel([[T.payment_intents.right, 2096], [T.payment_refunds.left, 2096]], '1', '0N');

// promotion_db (1 FK)
fkRel([[T.promotion_coupons.right, 1850], [T.promotion_holds.left, 1850]], '1', '0N');

// ---------------- OUTER FRAME (NO LEGEND AT BOTTOM!) ----------------
const title = 'Physical Database Schema — Part 1: Core Commerce (order_db, inventory_db, payment_db, promotion_db · 24 Tables · 12 FKs)';
const tabW = 915;
const frame = `<g>
  <rect x="${FM}" y="${FM}" width="${W - FM * 2}" height="${H - FM * 2}" fill="none" stroke="${C.dark}" stroke-width="1.6"/>
  <polygon points="${FM},${FM} ${FM + tabW},${FM} ${FM + tabW},${FM + 23} ${FM + tabW - 10},${FM + 32} ${FM},${FM + 32}" fill="#FFFFFF" stroke="${C.dark}" stroke-width="1.6"/>
  <text x="${FM + 14}" y="${FM + 21.5}" fill="${C.ink}" font-size="14" font-weight="700">${esc(title)}</text>
</g>`;

const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="Helvetica Neue, Inter, Arial, sans-serif">
<rect width="${W}" height="${H}" fill="#FFFFFF"/>
${frame}
${dbLayer}
${fkLayer}
${tblLayer}
</svg>
`;

writeFileSync(svgPath, svg, 'utf8');
execSync(`/opt/homebrew/bin/rsvg-convert -z 1.45 "${svgPath}" -o "${pngPath}"`);
console.log('Rendered Fig 7 v3 (No Legend, Large Typography):', pngPath);
