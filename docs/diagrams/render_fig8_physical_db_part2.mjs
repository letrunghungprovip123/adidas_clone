import { writeFileSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const svgPath = resolve(__dirname, 'fig8_physical_db_part2.svg');
const pngPath = resolve(__dirname, 'fig8_physical_db_part2.png');

// NO LEGEND BAR, enlarged SQL typography (11.2–14px), enlarged Crow's Foot, wider FK routing lanes!
const W = 3120;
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
function table(id, { x, y, w, name, cols, footers = [], reliability = false, badgeText = 'RELIABILITY' }) {
  const rowH = 19;
  const headH = 30;
  const footH = footers.length ? footers.length * 16.5 + 10 : 0;
  const h = headH + cols.length * rowH + footH + 6;
  T[id] = { x, y, w, h, cx: x + w / 2, cy: y + h / 2, left: x, top: y, right: x + w, bottom: y + h };

  const border = reliability ? C.relBorder : C.tblBorder;
  const dash = reliability ? 'stroke-dasharray="6,4"' : '';
  const headBg = reliability ? C.relHead : C.domHead;
  const headFg = reliability ? C.ink : '#FFFFFF';
  const tagW = 64;

  let g = `<g id="${id}">
    <rect x="${x}" y="${y}" width="${w}" height="${h}" rx="4" fill="#FFFFFF" stroke="${border}" stroke-width="1.5" ${dash}/>
    <rect x="${x}" y="${y}" width="${w}" height="${headH}" rx="4" fill="${headBg}"/>
    <rect x="${x}" y="${y + headH - 4}" width="${w}" height="4" fill="${headBg}"/>
    <line x1="${x}" y1="${y + headH}" x2="${x + w}" y2="${y + headH}" stroke="${border}" stroke-width="1.1"/>
    <text x="${x + 11}" y="${y + 20.5}" fill="${headFg}" font-size="13.8" font-weight="700">${esc(name)}</text>`;

  if (reliability) {
    g += `<text x="${x + w - 9}" y="${y + 19.5}" text-anchor="end" fill="${C.muted}" font-size="10.4" font-weight="700">${esc(badgeText)}</text>`;
  }

  cols.forEach(([tag, col, typ], i) => {
    const ry = y + headH + 2 + i * rowH;
    const ty = ry + 14;
    if (i % 2 === 1) {
      g += `<rect x="${x + 1}" y="${ry}" width="${w - 2}" height="${rowH}" fill="${C.rowAlt}"/>`;
    }
    const isRef = tag.includes('REF');
    const isKey = tag.includes('PK') || tag.includes('FK') || tag.includes('UK');
    const tagCol = isRef ? C.navy : (isKey ? C.ink : C.muted);
    const colFg = isRef ? C.navy : (isKey ? C.ink : C.sub);
    const colWt = (isKey || isRef) ? 700 : 400;

    if (tag) {
      g += `<text x="${x + 8}" y="${ty}" fill="${tagCol}" font-size="10.8" font-weight="700">${esc(tag)}</text>`;
    }
    g += `<text x="${x + tagW}" y="${ty}" fill="${colFg}" font-size="12" font-weight="${colWt}">${esc(col)}</text>`;
    if (typ) {
      g += `<text x="${x + w - 8}" y="${ty}" text-anchor="end" fill="${C.muted}" font-size="11" font-family="Menlo, Monaco, Consolas, monospace">${esc(typ)}</text>`;
    }
  });

  if (footers.length) {
    const fy = y + h - footH;
    g += `<line x1="${x}" y1="${fy}" x2="${x + w}" y2="${fy}" stroke="#CBD5E1" stroke-width="1"/>
      <rect x="${x + 1}" y="${fy + 0.5}" width="${w - 2}" height="${footH - 1.5}" fill="${C.checkBg}"/>`;
    footers.forEach((f, idx) => {
      g += `<text x="${x + 9}" y="${fy + 15.5 + idx * 16.5}" fill="${C.checkTxt}" font-size="10.5" font-weight="600">${esc(f)}</text>`;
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
// 1. IDENTITY_DB (TOP-LEFT: 6 TABLES = 3 DOMAIN + 3 RELIABILITY · 5 HARD FKs)
// =========================================================================
dbBox({
  x: 38, y: 66, w: 1036, h: 1384,
  name: 'identity_db',
  subtitle: 'Auth, JWT Rotation & Audit (PostgreSQL)',
  badge: '6 Tables · 5 Hard FKs'
});

table('identity_accounts', {
  x: 64, y: 138, w: 454, name: 'identity_accounts',
  cols: [
    ['PK', 'id', 'INTEGER NN'],
    ['UK', 'email', 'VARCHAR(254) NN'],
    ['', 'password_hash', 'TEXT NULL'],
    ['', 'roles', 'TEXT[] NN'],
    ['', 'status', 'TEXT NN DEF ACTIVE'],
    ['', 'email_verified_at', 'TIMESTAMPTZ NULL'],
    ['', 'password_reset_required', 'BOOLEAN NN DEF false'],
    ['', 'token_version', 'INTEGER NN DEF 1'],
    ['', 'provisioning_state', 'TEXT NN DEF PENDING'],
    ['', 'created_at', 'TIMESTAMPTZ NN'],
    ['', 'updated_at', 'TIMESTAMPTZ NN']
  ],
  footers: [
    "UK: (lower(email)); roles <@ ARRAY['CUSTOMER','ADMIN']",
    "CHECK: status IN ('ACTIVE','SUSPENDED','DELETED')"
  ]
});

table('identity_refresh_sessions', {
  x: 580, y: 138, w: 458, name: 'identity_refresh_sessions',
  cols: [
    ['PK', 'id', 'UUID NN'],
    ['', 'family_id', 'UUID NN'],
    ['FK', 'account_id -> identity_accounts [CASCADE]', 'INTEGER NN'],
    ['UK', 'token_hash', 'CHAR(64) NN'],
    ['', 'expires_at', 'TIMESTAMPTZ NN'],
    ['FK', 'parent_id -> self(id) [NO ACTION]', 'UUID NULL'],
    ['FK', 'replaced_by -> self(id) [NO ACTION]', 'UUID NULL'],
    ['', 'revoked_at', 'TIMESTAMPTZ NULL'],
    ['', 'client_fingerprint_hash', 'CHAR(64) NN'],
    ['', 'created_at', 'TIMESTAMPTZ NN']
  ],
  footers: [
    'Partial IDX: (account_id, expires_at) WHERE revoked_at IS NULL',
    'IDX: (family_id) — refresh token reuse detection'
  ]
});

table('identity_challenges', {
  x: 64, y: 528, w: 454, name: 'identity_challenges',
  cols: [
    ['PK', 'id', 'UUID NN'],
    ['FK', 'account_id -> identity_accounts [CASCADE]', 'INTEGER NN'],
    ['', 'purpose', 'TEXT NN'],
    ['UK', 'token_hash', 'CHAR(64) NN'],
    ['', 'expires_at', 'TIMESTAMPTZ NN'],
    ['', 'consumed_at', 'TIMESTAMPTZ NULL'],
    ['', 'requested_ip_hash', 'CHAR(64) NN'],
    ['', 'created_at', 'TIMESTAMPTZ NN']
  ],
  footers: [
    "CHECK: purpose IN ('EMAIL_VERIFY','PASSWORD_RESET')",
    'Partial IDX: (expires_at) WHERE consumed_at IS NULL'
  ]
});

table('identity_audit', {
  x: 580, y: 528, w: 458, name: 'identity_audit', reliability: true, badgeText: 'AUDIT',
  cols: [
    ['PK', 'id', 'UUID NN'],
    ['', 'event_type', 'VARCHAR(80) NN'],
    ['FK', 'account_id -> identity_accounts [SET NULL]', 'INTEGER NULL'],
    ['', 'actor_ip_hash', 'CHAR(64) NULL'],
    ['', 'metadata', 'JSONB NN'],
    ['', 'created_at', 'TIMESTAMPTZ NN']
  ],
  footers: ['IDX: (account_id, created_at DESC), (event_type, created_at DESC)']
});

table('identity_login_throttles', {
  x: 64, y: 842, w: 454, name: 'identity_login_throttles', reliability: true, badgeText: 'SECURITY',
  cols: [
    ['PK', 'throttle_key', 'CHAR(64) NN'],
    ['', 'window_started_at', 'TIMESTAMPTZ NN'],
    ['', 'failure_count', 'INTEGER NN DEF 0'],
    ['', 'blocked_until', 'TIMESTAMPTZ NULL']
  ],
  footers: ['CHECK: failure_count >= 0 (brute-force rate guard)']
});

table('identity_outbox', {
  x: 580, y: 842, w: 458, name: 'identity_outbox', reliability: true,
  cols: [
    ['PK', 'id', 'UUID NN'],
    ['', 'topic', 'VARCHAR(180) NN'],
    ['', 'envelope', 'JSONB NN'],
    ['', 'created_at', 'TIMESTAMPTZ NN'],
    ['', 'published_at', 'TIMESTAMPTZ NULL']
  ],
  footers: ['Partial IDX: (created_at, id) WHERE published_at IS NULL']
});

// 5 Hard FKs inside identity_db (0 crossings!)
fkRel([[T.identity_accounts.right, 224], [T.identity_refresh_sessions.left, 224]], '1', '0N');
fkRel([
  [T.identity_refresh_sessions.right, 210],
  [T.identity_refresh_sessions.right + 24, 210],
  [T.identity_refresh_sessions.right + 24, 252],
  [T.identity_refresh_sessions.right, 252]
], '01', '01');
fkRel([
  [T.identity_refresh_sessions.right, 282],
  [T.identity_refresh_sessions.right + 24, 282],
  [T.identity_refresh_sessions.right + 24, 324],
  [T.identity_refresh_sessions.right, 324]
], '01', '01');
fkRel([[291, T.identity_accounts.bottom], [291, T.identity_challenges.top]], '1', '0N');
fkRel([[T.identity_accounts.right, 386], [548, 386], [548, 608], [T.identity_audit.left, 608]], '01', '0N');

// =========================================================================
// 2. CATALOG_DB (TOP-RIGHT: 11 TABLES = 7 DOMAIN + 4 SYNC/REL · 8 HARD FKs)
// =========================================================================
dbBox({
  x: 1110, y: 66, w: 1972, h: 1384,
  name: 'catalog_db',
  subtitle: 'Products, Variants, Reviews & CQRS Stock Projection (PostgreSQL)',
  badge: '11 Tables · 8 Hard FKs'
});

table('catalog_categories', {
  x: 1138, y: 138, w: 526, name: 'catalog_categories',
  cols: [
    ['PK', 'id', 'INTEGER NN'],
    ['UK', 'name', 'VARCHAR(100) NN'],
    ['UK', 'slug', 'VARCHAR(120) NN'],
    ['', 'description', 'TEXT NULL'],
    ['', 'status', 'TEXT NN DEF ACTIVE'],
    ['FK', 'parent_id -> self(id) [NO ACTION]', 'INTEGER NULL'],
    ['', 'created_at', 'TIMESTAMPTZ NN']
  ],
  footers: ["CHECK: status IN ('ACTIVE','INACTIVE')"]
});

table('catalog_products', {
  x: 1138, y: 416, w: 526, name: 'catalog_products',
  cols: [
    ['PK', 'id', 'INTEGER NN'],
    ['', 'name', 'VARCHAR(255) NN'],
    ['UK', 'slug', 'VARCHAR(255) NN'],
    ['', 'description', 'TEXT NULL'],
    ['', 'base_price_vnd', 'NUMERIC(16,2) NN'],
    ['FK', 'category_id -> catalog_categories [NO ACTION]', 'INTEGER NULL'],
    ['', 'brand', 'VARCHAR(100) NULL'],
    ['', 'gender', 'TEXT NN DEF UNISEX'],
    ['', 'attributes', 'JSONB NN'],
    ['', 'status', 'TEXT NN DEF DRAFT'],
    ['', 'version', 'BIGINT NN DEF 1'],
    ['', 'created_at', 'TIMESTAMPTZ NN'],
    ['', 'updated_at', 'TIMESTAMPTZ NN']
  ],
  footers: [
    "CHECK: base_price_vnd >= 0; status IN ('DRAFT','PUBLISHED','ARCHIVED')",
    'IDX: (category_id, status), (status, created_at DESC); + 2 ts cols'
  ]
});

table('catalog_search_sync_state', {
  x: 1138, y: 842, w: 526, name: 'catalog_search_sync_state', reliability: true, badgeText: 'ES SYNC',
  cols: [
    ['PK,FK', 'product_id -> catalog_products [NO ACTION]', 'INTEGER NN'],
    ['', 'indexed_version', 'BIGINT NN DEF 0'],
    ['', 'indexed_at', 'TIMESTAMPTZ NULL'],
    ['', 'last_error', 'TEXT NULL']
  ],
  footers: ['Tracks PostgreSQL -> Elasticsearch 8.15 index sync version']
});

// Wide 116px routing gap between Col 1 (right=1664) and Col 2 (left=1780)!
table('catalog_variants', {
  x: 1780, y: 138, w: 600, name: 'catalog_variants',
  cols: [
    ['PK', 'id', 'INTEGER NN'],
    ['FK,UK1', 'product_id -> catalog_products [NO ACTION]', 'INTEGER NN'],
    ['UK', 'sku', 'VARCHAR(100) NN'],
    ['UK1', 'size', 'VARCHAR(30) NN'],
    ['UK1', 'color', 'VARCHAR(80) NN'],
    ['', 'status', 'TEXT NN DEF ACTIVE'],
    ['', 'inventory_sync_status', 'TEXT NN DEF PENDING'],
    ['', 'version', 'BIGINT NN DEF 1'],
    ['', 'inventory_status_synced_version', 'BIGINT NN DEF 0'],
    ['', 'created_at', 'TIMESTAMPTZ NN'],
    ['', 'updated_at', 'TIMESTAMPTZ NN']
  ],
  footers: [
    'UK1: (product_id, lower(btrim(size)), lower(btrim(color)))',
    "CHECK: inventory_sync_status IN ('PENDING','SYNCED','ERROR')"
  ]
});

table('catalog_product_images', {
  x: 1780, y: 492, w: 600, name: 'catalog_product_images',
  cols: [
    ['PK', 'id', 'INTEGER NN'],
    ['FK', 'product_id -> catalog_products [NO ACTION]', 'INTEGER NN'],
    ['', 'image_url', 'TEXT NN'],
    ['', 'provider_id', 'TEXT NULL'],
    ['', 'alt_text', 'VARCHAR(500) NULL'],
    ['', 'sort_order', 'INTEGER NN DEF 0'],
    ['', 'is_primary', 'BOOLEAN NN DEF false'],
    ['', 'created_at', 'TIMESTAMPTZ NN']
  ],
  footers: ['Partial UK: (product_id) WHERE is_primary (at most 1 primary)']
});

table('catalog_price_history', {
  x: 1780, y: 780, w: 600, name: 'catalog_price_history',
  cols: [
    ['PK', 'id', 'UUID NN'],
    ['FK,UK1', 'product_id -> catalog_products [NO ACTION]', 'INTEGER NN'],
    ['', 'old_price_vnd', 'NUMERIC(16,2) NN'],
    ['', 'new_price_vnd', 'NUMERIC(16,2) NN'],
    ['UK1', 'product_version', 'BIGINT NN'],
    ['', 'actor_id', 'TEXT NULL'],
    ['', 'reason', 'VARCHAR(250) NULL'],
    ['', 'created_at', 'TIMESTAMPTZ NN']
  ],
  footers: ['UK1: (product_id, product_version)']
});

table('catalog_reviews', {
  x: 1780, y: 1068, w: 600, name: 'catalog_reviews',
  cols: [
    ['PK', 'id', 'INTEGER NN'],
    ['FK', 'product_id -> catalog_products [NO ACTION]', 'INTEGER NN'],
    ['REF', 'user_id', 'INTEGER NN'],
    ['', 'rating', 'INTEGER NN'],
    ['', 'comment', 'TEXT NULL'],
    ['', 'status', 'TEXT NN DEF VISIBLE'],
    ['', 'legacy_unverified', 'BOOLEAN NN DEF true'],
    ['', 'created_at', 'TIMESTAMPTZ NN'],
    ['', 'updated_at', 'TIMESTAMPTZ NULL']
  ],
  footers: [
    'CHECK: rating BETWEEN 1 AND 5; length(comment) <= 3000',
    'IDX: (product_id, status, created_at DESC, id DESC)'
  ]
});

table('catalog_inventory_projection', {
  x: 2460, y: 138, w: 594, name: 'catalog_inventory_projection',
  cols: [
    ['PK,FK', 'variant_id -> catalog_variants [NO ACTION]', 'INTEGER NN'],
    ['', 'on_hand_qty', 'INTEGER NN'],
    ['', 'reserved_qty', 'INTEGER NN'],
    ['', 'available_qty', 'INTEGER NN'],
    ['', 'stock_status', 'TEXT NN DEF ACTIVE'],
    ['', 'stock_version', 'BIGINT NN DEF 0'],
    ['', 'updated_at', 'TIMESTAMPTZ NN']
  ],
  footers: [
    'CQRS Read Model synced from inventory_db events (1:0..1)',
    "CHECK: available = CASE WHEN ACTIVE THEN on_hand-reserved ELSE 0 END"
  ]
});

table('catalog_operations', {
  x: 2460, y: 492, w: 594, name: 'catalog_operations', reliability: true,
  cols: [
    ['PK', 'operation_key', 'VARCHAR(180) NN'],
    ['', 'request_hash', 'CHAR(64) NN'],
    ['', 'result', 'JSONB NULL'],
    ['', 'created_at', 'TIMESTAMPTZ NN']
  ]
});

table('catalog_inbox', {
  x: 2460, y: 660, w: 594, name: 'catalog_inbox', reliability: true,
  cols: [
    ['PK', 'message_id', 'UUID NN'],
    ['', 'topic', 'TEXT NN'],
    ['', 'processed_at', 'TIMESTAMPTZ NN']
  ]
});

table('catalog_outbox', {
  x: 2460, y: 806, w: 594, name: 'catalog_outbox', reliability: true,
  cols: [
    ['PK', 'id', 'UUID NN'],
    ['', 'topic', 'TEXT NN'],
    ['', 'envelope', 'JSONB NN'],
    ['', 'created_at', 'TIMESTAMPTZ NN'],
    ['', 'published_at', 'TIMESTAMPTZ NULL']
  ],
  footers: ['Partial IDX: (created_at, id) WHERE published_at IS NULL']
});

// 8 Hard FKs inside catalog_db (100% PLANAR, WIDE 116px ROUTING CORRIDOR!)
fkRel([
  [T.catalog_categories.right, 188],
  [T.catalog_categories.right + 24, 188],
  [T.catalog_categories.right + 24, 238],
  [T.catalog_categories.right, 238]
], '01', '0N');
fkRel([[1401, T.catalog_categories.bottom], [1401, T.catalog_products.top]], '01', '0N');
fkRel([[1401, T.catalog_products.bottom], [1401, T.catalog_search_sync_state.top]], '1', '01');
fkRel([[T.catalog_products.right, 472], [1724, 472], [1724, 286], [T.catalog_variants.left, 286]], '1', '0N');
fkRel([[T.catalog_products.right, 578], [T.catalog_product_images.left, 578]], '1', '0N');
fkRel([[T.catalog_products.right, 654], [1736, 654], [1736, 864], [T.catalog_price_history.left, 864]], '1', '0N');
fkRel([[T.catalog_products.right, 720], [1702, 720], [1702, 1160], [T.catalog_reviews.left, 1160]], '1', '0N');
fkRel([[T.catalog_variants.right, 238], [T.catalog_inventory_projection.left, 238]], '1', '01');

// =========================================================================
// 3. CUSTOMER_DB (BOTTOM FULL-WIDTH: 12 TABLES · 9 HARD FKs — NO LEGEND BELOW!)
// =========================================================================
dbBox({
  x: 38, y: 1484, w: 3044, h: 1114,
  name: 'customer_db',
  subtitle: 'Customer Profiles, Addresses, Wishlists, Persistent Carts & Immutable Loyalty Ledger (PostgreSQL)',
  badge: '12 Tables · 9 Hard FKs'
});

table('customer_profiles', {
  x: 84, y: 1598, w: 540, name: 'customer_profiles',
  cols: [
    ['PK,REF', 'customer_id', 'INTEGER NN'],
    ['', 'display_name', 'VARCHAR(100) NULL'],
    ['', 'avatar_url', 'TEXT NULL'],
    ['', 'phone', 'VARCHAR(20) NULL'],
    ['', 'status', 'TEXT NN DEF ACTIVE'],
    ['', 'version', 'BIGINT NN DEF 1'],
    ['', 'created_at', 'TIMESTAMPTZ NN'],
    ['', 'updated_at', 'TIMESTAMPTZ NN']
  ],
  footers: ["CHECK: customer_id > 0; status IN ('ACTIVE','SUSPENDED','DELETED')"]
});

table('customer_addresses', {
  x: 84, y: 1900, w: 540, name: 'customer_addresses',
  cols: [
    ['PK', 'id', 'INTEGER NN'],
    ['FK', 'customer_id -> customer_profiles [NO ACTION]', 'INTEGER NN'],
    ['', 'receiver_name', 'VARCHAR(100) NN'],
    ['', 'phone', 'VARCHAR(20) NN'],
    ['', 'address_line', 'VARCHAR(500) NN'],
    ['', 'city', 'VARCHAR(100) NN'],
    ['', 'district', 'VARCHAR(100) NN'],
    ['', 'is_default', 'BOOLEAN NN DEF false'],
    ['', 'deleted_at', 'TIMESTAMPTZ NULL'],
    ['', 'version', 'BIGINT NN DEF 1'],
    ['', 'created_at', 'TIMESTAMPTZ NN'],
    ['', 'updated_at', 'TIMESTAMPTZ NN']
  ],
  footers: [
    'Partial UK: (customer_id) WHERE is_default AND deleted_at IS NULL',
    'Partial IDX: (customer_id, id) WHERE deleted_at IS NULL'
  ]
});

table('customer_wishlists', {
  x: 84, y: 2328, w: 540, name: 'customer_wishlists',
  cols: [
    ['PK,FK', 'customer_id -> customer_profiles [NO ACTION]', 'INTEGER NN'],
    ['PK,REF', 'product_id', 'INTEGER NN'],
    ['', 'created_at', 'TIMESTAMPTZ NN']
  ],
  footers: ['Composite PK: (customer_id, product_id); CHECK: product_id > 0']
});

table('customer_carts', {
  x: 702, y: 1598, w: 522, name: 'customer_carts',
  cols: [
    ['PK', 'id', 'BIGINT NN'],
    ['UK,FK', 'customer_id -> customer_profiles [CASCADE]', 'INTEGER NN'],
    ['', 'version', 'BIGINT NN DEF 1'],
    ['', 'created_at', 'TIMESTAMPTZ NN'],
    ['', 'updated_at', 'TIMESTAMPTZ NN']
  ],
  footers: ['GENERATED ALWAYS AS IDENTITY; 1:0..1 active cart per customer']
});

table('customer_cart_items', {
  x: 702, y: 1844, w: 522, name: 'customer_cart_items',
  cols: [
    ['PK', 'id', 'BIGINT NN'],
    ['FK,UK1', 'cart_id -> customer_carts(id) [CASCADE]', 'BIGINT NN'],
    ['REF,UK1', 'variant_id', 'INTEGER NN'],
    ['', 'quantity', 'INTEGER NN'],
    ['', 'created_at', 'TIMESTAMPTZ NN'],
    ['', 'updated_at', 'TIMESTAMPTZ NN']
  ],
  footers: ['UK1: (cart_id, variant_id); CHECK: qty BETWEEN 1 AND 10000']
});

table('customer_seed_loyalty_rows', {
  x: 702, y: 2134, w: 522, name: 'customer_seed_loyalty_rows', reliability: true, badgeText: 'STAGING',
  cols: [
    ['PK', 'source_id', 'INTEGER NN'],
    ['FK', 'customer_id -> customer_profiles [NO ACTION]', 'INTEGER NN'],
    ['', 'points', 'BIGINT NN'],
    ['', 'source_updated_at', 'TIMESTAMPTZ NULL']
  ],
  footers: ['V1 -> V2 loyalty opening balance idempotent seed tracking']
});

table('loyalty_wallets', {
  x: 1296, y: 1598, w: 540, name: 'loyalty_wallets',
  cols: [
    ['PK,FK', 'customer_id -> customer_profiles [NO ACTION]', 'INTEGER NN'],
    ['', 'posted_points', 'BIGINT NN DEF 0'],
    ['', 'reserved_points', 'BIGINT NN DEF 0'],
    ['', 'version', 'BIGINT NN DEF 1'],
    ['', 'updated_at', 'TIMESTAMPTZ NN']
  ],
  footers: [
    'Shared PK (1:0..1 with customer_profiles)',
    'CHECK: posted_points >= 0 AND reserved_points <= posted_points'
  ]
});

table('loyalty_holds', {
  x: 1296, y: 1872, w: 540, name: 'loyalty_holds',
  cols: [
    ['PK', 'id', 'UUID NN'],
    ['FK', 'customer_id -> loyalty_wallets [NO ACTION]', 'INTEGER NN'],
    ['UK,REF', 'checkout_ref', 'VARCHAR(180) NN'],
    ['UK', 'idempotency_key', 'VARCHAR(180) NN'],
    ['', 'request_hash', 'CHAR(64) NN'],
    ['', 'points', 'BIGINT NN'],
    ['', 'status', 'TEXT NN'],
    ['', 'expires_at', 'TIMESTAMPTZ NN'],
    ['', 'created_at', 'TIMESTAMPTZ NN'],
    ['', 'finalized_at', 'TIMESTAMPTZ NULL']
  ],
  footers: [
    "CHECK: points > 0; status IN ('ACTIVE','COMMITTED','RELEASED','EXPIRED')",
    "Partial IDX: (expires_at, id) WHERE status = 'ACTIVE'"
  ]
});

table('loyalty_ledger', {
  x: 1912, y: 1598, w: 584, name: 'loyalty_ledger',
  cols: [
    ['PK', 'id', 'UUID NN'],
    ['FK', 'customer_id -> loyalty_wallets [NO ACTION]', 'INTEGER NN'],
    ['', 'entry_kind', 'TEXT NN'],
    ['', 'delta_points', 'BIGINT NN'],
    ['UK1', 'source_type', 'TEXT NN'],
    ['UK1', 'source_ref', 'VARCHAR(180) NN'],
    ['FK', 'related_entry_id -> self(id) [NO ACTION]', 'UUID NULL'],
    ['', 'reason', 'VARCHAR(250) NULL'],
    ['', 'created_at', 'TIMESTAMPTZ NN']
  ],
  footers: [
    'UK1: (source_type, source_ref); CHECK: delta_points <> 0',
    'TRIGGER customer_immutable_ledger: BEFORE UPDATE/DELETE -> RAISE',
    'IDX: (customer_id, created_at DESC, id DESC)'
  ]
});

table('customer_operations', {
  x: 2566, y: 1598, w: 488, name: 'customer_operations', reliability: true,
  cols: [
    ['PK', 'operation_key', 'VARCHAR(180) NN'],
    ['', 'request_hash', 'CHAR(64) NN'],
    ['', 'result', 'JSONB NN'],
    ['', 'created_at', 'TIMESTAMPTZ NN']
  ]
});

table('customer_inbox', {
  x: 2566, y: 1764, w: 488, name: 'customer_inbox', reliability: true,
  cols: [
    ['PK', 'message_id', 'UUID NN'],
    ['', 'topic', 'VARCHAR(180) NN'],
    ['', 'processed_at', 'TIMESTAMPTZ NN']
  ]
});

table('customer_outbox', {
  x: 2566, y: 1912, w: 488, name: 'customer_outbox', reliability: true,
  cols: [
    ['PK', 'id', 'UUID NN'],
    ['', 'topic', 'VARCHAR(180) NN'],
    ['', 'envelope', 'JSONB NN'],
    ['', 'created_at', 'TIMESTAMPTZ NN'],
    ['', 'published_at', 'TIMESTAMPTZ NULL']
  ],
  footers: ['Partial IDX: (created_at, id) WHERE published_at IS NULL']
});

// 9 Hard FKs inside customer_db (100% PLANAR, WIDE SPACIOUS LANES!)
fkRel([[354, T.customer_profiles.bottom], [354, T.customer_addresses.top]], '1', '0N');
fkRel([[T.customer_profiles.left, 1680], [56, 1680], [56, 2394], [T.customer_wishlists.left, 2394]], '1', '0N');
fkRel([[T.customer_profiles.right, 1668], [T.customer_carts.left, 1668]], '1', '01');
fkRel([[963, T.customer_carts.bottom], [963, T.customer_cart_items.top]], '1', '0N');
fkRel([[T.customer_profiles.right, 1764], [662, 1764], [662, 2200], [T.customer_seed_loyalty_rows.left, 2200]], '1', '0N');
fkRel([[354, T.customer_profiles.top], [354, 1558], [1566, 1558], [1566, T.loyalty_wallets.top]], '1', '01');
fkRel([[1566, T.loyalty_wallets.bottom], [1566, T.loyalty_holds.top]], '1', '0N');
fkRel([[T.loyalty_wallets.right, 1682], [T.loyalty_ledger.left, 1682]], '1', '0N');
fkRel([
  [T.loyalty_ledger.right, 1738],
  [T.loyalty_ledger.right + 24, 1738],
  [T.loyalty_ledger.right + 24, 1794],
  [T.loyalty_ledger.right, 1794]
], '01', '0N');

// ---------------- OUTER FRAME (NO LEGEND AT BOTTOM!) ----------------
const title = 'Physical Database Schema — Part 2: Identity, Customer & Catalog (identity_db, customer_db, catalog_db · 29 Tables · 22 FKs)';
const tabW = 945;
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
execSync(`/opt/homebrew/bin/rsvg-convert -z 1.4 "${svgPath}" -o "${pngPath}"`);
console.log('Rendered Fig 8 v2 (No Legend, Large Typography):', pngPath);
