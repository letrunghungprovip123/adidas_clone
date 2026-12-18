import { writeFileSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const svgPath = resolve(__dirname, 'fig1_system_context.svg');
const pngPath = resolve(__dirname, 'fig1_system_context.png');

// Large, clean, NO-LEGEND layout (minFont 12px / W 2280 = 5.26‰ -> super crisp on A4!)
const W = 2280;
const H = 1540;
const FM = 16;

const C = {
  ink: '#0F172A',
  sub: '#334155',
  muted: '#475569',
  dark: '#1E293B',
  navy: '#1E3A5F',
  amber: '#B45309',
  bandBg: '#F8FAFC',
  bandBorder: '#94A3B8',
  boxBorder: '#334155',
  edgeBg: '#EFF6FF',
  asyncBg: '#FFFBEB',
  asyncBorder: '#D97706'
};

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

let bgLayer = '';
let lineLayer = '';
let nodeLayer = '';
let labelLayer = '';

// 8 evenly spaced spacious columns
const colW = 246;
const colGap = 28;
const totalColsW = 8 * colW + 7 * colGap; // 2164
const startX = (W - totalColsW) / 2; // 58
const colX = (i) => startX + i * (colW + colGap);
const colCx = (i) => colX(i) + colW / 2;

function band({ x, y, w, h, title, rightText = '', fill = C.bandBg, stroke = C.bandBorder, dash = '' }) {
  bgLayer += `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="6" fill="${fill}" stroke="${stroke}" stroke-width="1.3" ${dash ? `stroke-dasharray="${dash}"` : ''}/>`;
  const tw = Math.round(title.length * 7.5 + 18);
  labelLayer += `<g>
    <rect x="${x + 10}" y="${y + 6}" width="${tw}" height="22" rx="3" fill="${fill}"/>
    <text x="${x + 16}" y="${y + 21.5}" fill="${C.muted}" font-size="13.2" font-weight="700">${esc(title)}</text>
  </g>`;
  if (rightText) {
    const rw = Math.round(rightText.length * 6.8 + 18);
    labelLayer += `<g>
      <rect x="${x + w - rw - 10}" y="${y + 6}" width="${rw}" height="22" rx="3" fill="${fill}"/>
      <text x="${x + w - 16}" y="${y + 21.5}" text-anchor="end" fill="${C.muted}" font-size="12" font-weight="600">${esc(rightText)}</text>
    </g>`;
  }
}

function box({ x, y, w, h, title, lines = [], headerFill = '', stroke = C.boxBorder, fill = '#FFFFFF', dash = '', badge = '', titleCol = C.ink }) {
  let g = `<g>
    <rect x="${x}" y="${y}" width="${w}" height="${h}" rx="5" fill="${fill}" stroke="${stroke}" stroke-width="1.65" ${dash ? `stroke-dasharray="${dash}"` : ''}/>`;
  if (headerFill) {
    g += `<path d="M${x + 5},${y} H${x + w - 5} Q${x + w},${y} ${x + w},${y + 5} V${y + 33} H${x} V${y + 5} Q${x},${y} ${x + 5},${y} Z" fill="${headerFill}"/>
      <text x="${x + 12}" y="${y + 22}" fill="#FFFFFF" font-size="14.2" font-weight="700">${esc(title)}</text>`;
    if (badge) {
      const bw = Math.round(badge.length * 6.8 + 14);
      g += `<rect x="${x + w - bw - 8}" y="${y + 7}" width="${bw}" height="19" rx="3" fill="#FFFFFF" fill-opacity="0.2"/>
        <text x="${x + w - bw / 2 - 8}" y="${y + 20}" text-anchor="middle" fill="#FFFFFF" font-size="11" font-weight="700">${esc(badge)}</text>`;
    }
    lines.forEach((ln, i) => {
      g += `<text x="${x + 12}" y="${y + 54 + i * 20}" fill="${i === 0 ? C.ink : C.sub}" font-size="12.4" font-weight="${i === 0 ? 600 : 400}">${esc(ln)}</text>`;
    });
  } else {
    const topPad = lines.length ? 26 : h / 2 + 5;
    g += `<text x="${x + w / 2}" y="${y + topPad}" text-anchor="middle" fill="${titleCol}" font-size="14" font-weight="700">${esc(title)}</text>`;
    lines.forEach((ln, i) => {
      g += `<text x="${x + w / 2}" y="${y + topPad + 20 + i * 18}" text-anchor="middle" fill="${C.sub}" font-size="12.2">${esc(ln)}</text>`;
    });
  }
  g += `</g>`;
  nodeLayer += g;
}

function cylinder({ x, y, w, h, name, meta }) {
  const rx = w / 2;
  const ry = 9;
  nodeLayer += `<g>
    <path d="M${x},${y + ry} V${y + h - ry} A${rx},${ry} 0 0,0 ${x + w},${y + h - ry} V${y + ry} Z" fill="#FFFFFF" stroke="${C.boxBorder}" stroke-width="1.5"/>
    <ellipse cx="${x + rx}" cy="${y + ry}" rx="${rx}" ry="${ry}" fill="#F1F5F9" stroke="${C.boxBorder}" stroke-width="1.5"/>
    <text x="${x + rx}" y="${y + ry + 30}" text-anchor="middle" fill="${C.ink}" font-size="13.6" font-weight="700">${esc(name)}</text>
    <text x="${x + rx}" y="${y + ry + 49}" text-anchor="middle" fill="${C.muted}" font-size="12">${esc(meta)}</text>
  </g>`;
}

function wire(points, { color = C.dark, width = 1.9, dash = '', head = 'dark', both = false } = {}) {
  const d = points.map((p, i) => `${i === 0 ? 'M' : 'L'}${p[0]},${p[1]}`).join(' ');
  const mEnd = head ? `marker-end="url(#a-${head})"` : '';
  const mStart = both && head ? `marker-start="url(#a-${head}-rev)"` : '';
  lineLayer += `<path d="${d}" fill="none" stroke="${color}" stroke-width="${width}" ${dash ? `stroke-dasharray="${dash}"` : ''} ${mStart} ${mEnd} stroke-linejoin="round" stroke-linecap="round"/>`;
}

function pill(x, y, text, { color = C.ink, bg = '#FFFFFF', border = '#CBD5E1', size = 12 } = {}) {
  const pw = Math.round(text.length * size * 0.56 + 16);
  const ph = 22;
  const rx = Math.round(x - pw / 2);
  const ry = Math.round(y - ph / 2);
  labelLayer += `<g>
    <rect x="${rx}" y="${ry}" width="${pw}" height="${ph}" rx="3" fill="${bg}" stroke="${border}" stroke-width="1"/>
    <text x="${x}" y="${y + 4.2}" text-anchor="middle" fill="${color}" font-size="${size}" font-weight="700">${esc(text)}</text>
  </g>`;
}

// =========================================================================
// TIER 1: CLIENT CHANNELS & INBOUND WEBHOOKS (y = 60..168)
// =========================================================================
band({ x: startX, y: 60, w: totalColsW, h: 112, title: '1. Client Channels & Inbound Webhooks' });
box({
  x: 110, y: 94, w: 620, h: 64, title: 'Storefront Web App (React + Vite + Zustand · :3001)',
  lines: ['Nike Catalog · NikeAI Concierge · Cart · Checkout · RMA']
});
box({
  x: 830, y: 94, w: 620, h: 64, title: 'Admin OMS Dashboard (React + Vite + Tailwind · :3002)',
  lines: ['Catalog CRUD · Stock · Fulfillment · RMA · Analytics']
});
box({
  x: 1550, y: 94, w: 620, h: 64, title: 'External Webhooks (HTTPS Inbound)',
  lines: ['Stripe Signed Payment Events · GHN Delivery Callbacks'], dash: '6,4', fill: '#F8FAFC'
});

// =========================================================================
// TIER 2: EDGE GATEWAY LAYER — KONG 3.8 DB-LESS (y = 224..362)
// =========================================================================
band({
  x: startX, y: 224, w: totalColsW, h: 138,
  title: '2. Edge Gateway Layer (Single Public Entry Point — 127.0.0.1:4300)',
  rightText: 'Declarative infra/edge/kong.yml · strip_path: false',
  fill: C.edgeBg, stroke: C.navy
});
box({
  x: 86, y: 258, w: 1620, h: 88,
  title: 'edge-gateway — Kong 3.8 (DB-less · Proxy :4300 -> :8000 | Status/Metrics :8100)',
  headerFill: C.navy, stroke: C.navy, badge: 'SINGLE ENTRY',
  lines: [
    'Global Plugins: CORS · X-Correlation-Id · Prometheus · Header Sanitizer (X-Edge-Gateway: kong-v2)',
    'Route Controls: Redis Rate Limit (25/m AI · 20/m Auth · 120/m Admin/Session) · Caps (3 MB AI · 10 MB Upload)'
  ]
});
box({
  x: 1796, y: 258, w: 398, h: 88,
  title: 'Redis 7 (:6379 — Internal)',
  headerFill: C.dark, stroke: C.dark, badge: 'RL / CACHE',
  lines: [
    'Kong Distributed Rate-Limit Store',
    'BFF HTTP Response Cache (ephemeral)'
  ]
});
wire([[1706, 302], [1796, 302]], { color: C.navy, width: 1.9, head: 'navy', both: true });

// Connect Clients -> Kong Edge (wide 52px gap!)
wire([[420, 158], [420, 258]], { color: C.navy, width: 2.0, head: 'navy' });
wire([[1140, 158], [1140, 258]], { color: C.navy, width: 2.0, head: 'navy' });
wire([[1860, 158], [1860, 196], [1560, 196], [1560, 258]], { color: C.navy, width: 1.8, dash: '6,4', head: 'navy' });
pill(420, 198, 'HTTP/REST :4300', { color: C.navy, border: C.navy });
pill(1140, 198, 'HTTP/REST :4300', { color: C.navy, border: C.navy });
pill(1710, 196, 'Signed POST /webhooks', { color: C.navy });

// =========================================================================
// TIER 3: BFF & DEDICATED AI LAYER (y = 422..594)
// =========================================================================
band({
  x: startX, y: 422, w: totalColsW, h: 172,
  title: '3. BFF & Dedicated AI Layer (3 Internal NestJS Services · libs/bff-core & libs/service-clients · JWKS RS256)',
  rightText: 'NO host ports exposed · /metrics scraped every 5s'
});

box({
  x: 86, y: 456, w: 500, h: 122,
  title: 'storefront-bff', headerFill: C.dark, badge: 'HTTP :4301',
  lines: [
    'Auth · Catalog · Cart · Customer · Orders',
    'Promotions · Shipping · Stripe/GHN Webhooks',
    'JWKS RS256 · Redis Cache · gRPC :50052–57'
  ]
});

box({
  x: 626, y: 456, w: 484, h: 122,
  title: 'admin-bff', headerFill: C.dark, badge: 'HTTP :4302',
  lines: [
    'Admin Catalog · Orders & RMA OMS · Analytics',
    'Promotions · Users/Loyalty · RolesGuard (ADMIN)',
    'JWKS RS256 · Image Upload (10 MB) · gRPC'
  ]
});
box({
  x: 1152, y: 472, w: 204, h: 90,
  title: 'Cloudinary CDN', lines: ['External Media API', 'Product Images'],
  dash: '6,4', fill: '#FFFFFF', stroke: C.muted
});
wire([[1110, 517], [1152, 517]], { color: C.dark, width: 1.8, head: 'dark' });

box({
  x: 1396, y: 456, w: 514, h: 122,
  title: 'ai-assistant-service (NikeAI)', headerFill: C.navy, stroke: C.navy, badge: 'HTTP :4109',
  lines: [
    'POST /api/v1/ai/chat (30s · 3 MB · 25/60s)',
    'Vercel AI SDK · 8 Read/Vision + 1 Write',
    'Optional JWKS RS256 · Deterministic Fallback'
  ]
});
box({
  x: 1952, y: 472, w: 242, h: 90,
  title: 'Google Gemini API', lines: ['Vision + Tool Calling', 'gemini-flash-lite-latest'],
  dash: '6,4', fill: '#FFFFFF', stroke: C.muted
});
wire([[1910, 517], [1952, 517]], { color: C.navy, width: 1.9, head: 'navy', both: true });

// Kong Edge -> 3 BFF/AI Services (spacious 60px gap!)
wire([[336, 346], [336, 456]], { color: C.navy, width: 2.0, head: 'navy' });
wire([[868, 346], [868, 456]], { color: C.navy, width: 2.0, head: 'navy' });
wire([[1550, 346], [1550, 392], [1653, 392], [1653, 456]], { color: C.navy, width: 2.0, head: 'navy' });
pill(336, 392, 'Storefront routes', { color: C.navy });
pill(868, 392, 'Admin OMS routes', { color: C.navy });
pill(1653, 392, '/api/v1/ai/*', { color: C.navy });

// =========================================================================
// SYNC SERVICE MESH BUS (y = 638..676)
// =========================================================================
const SYNC_Y = 657;
nodeLayer += `<rect x="${startX}" y="${SYNC_Y - 19}" width="${totalColsW}" height="38" rx="5" fill="${C.edgeBg}" stroke="${C.navy}" stroke-width="1.6"/>
  <text x="${W / 2}" y="${SYNC_Y + 5}" text-anchor="middle" fill="${C.navy}" font-size="13.6" font-weight="700">Internal Synchronous Service Mesh — gRPC Protobuf (:50052–:50057) Primary · Circuit Breaker · RabbitMQ RPC Fallback · JWKS (:4101) · W3C traceparent</text>`;

wire([[336, 578], [336, SYNC_Y - 19]], { color: C.navy, width: 1.9, head: 'navy', both: true });
wire([[868, 578], [868, SYNC_Y - 19]], { color: C.navy, width: 1.9, head: 'navy', both: true });
wire([[1653, 578], [1653, SYNC_Y - 19]], { color: C.navy, width: 1.9, head: 'navy', both: true });

// =========================================================================
// TIER 4: 8 DOMAIN MICROSERVICES (y = 720..922)
// =========================================================================
band({
  x: startX, y: 720, w: totalColsW, h: 200,
  title: '4. Domain Microservices Tier (8 Autonomous Bounded-Context Services · Internal Network v2_internal Only)',
  rightText: 'Database-per-Service · Zero Cross-DB Queries'
});

const domains = [
  {
    name: 'identity-service', badge: ':4101',
    lines: ['HTTP :4101 (no gRPC)', 'RS256 · JWKS · OAuth', 'Token Rotation & Audit'],
    db: { name: 'identity_db', meta: 'PG 16 · 6 tables' },
    ext: { title: 'Firebase Auth', sub: 'OAuth / Token Verify' },
    sync: true, rmq: 'pub'
  },
  {
    name: 'catalog-service', badge: ':4103',
    lines: ['gRPC :50053 | :4103', 'SKU · ES Search · Reviews', 'CQRS Stock Sync'],
    db: { name: 'catalog_db + ES', meta: 'PG (11t) + ES :9200' },
    ext: null,
    sync: true, rmq: 'both'
  },
  {
    name: 'customer-service', badge: ':4102',
    lines: ['gRPC :50052 | :4102', 'Profiles · Cart · Wishlist', 'Immutable Loyalty'],
    db: { name: 'customer_db', meta: 'PG 16 · 12 tables' },
    ext: null,
    sync: true, rmq: 'both'
  },
  {
    name: 'inventory-service', badge: ':4104',
    lines: ['gRPC :50054 | :4104', 'Atomic Stock Balances', '15m TTL Holds & Ledger'],
    db: { name: 'inventory_db', meta: 'PG 16 · 6 tables' },
    ext: null,
    sync: true, rmq: 'pub'
  },
  {
    name: 'order-service', badge: 'SAGA', highlight: true,
    lines: ['gRPC :50055 | :4105', 'Checkout & RMA Hub', 'Calls :50052–:50057'],
    db: { name: 'order_db', meta: 'PG 16 · 8 tables' },
    ext: { title: 'GHN Shipping API', sub: 'Quotes & Dispatch' },
    sync: true, rmq: 'both'
  },
  {
    name: 'promotion-service', badge: ':4107',
    lines: ['gRPC :50057 | :4107', 'Coupons & Usage Cap', 'Basis-Point Holds'],
    db: { name: 'promotion_db', meta: 'PG 16 · 4 tables' },
    ext: null,
    sync: true, rmq: 'pub'
  },
  {
    name: 'payment-service', badge: ':4106',
    lines: ['gRPC :50056 | :4106', 'Stripe · COD · Refunds', 'Webhook Dedup Store'],
    db: { name: 'payment_db', meta: 'PG 16 · 6 tables' },
    ext: { title: 'Stripe API', sub: 'Intents & Refunds' },
    sync: true, rmq: 'both'
  },
  {
    name: 'notification-service', badge: 'NO DB',
    lines: ['HTTP :4108 (health)', 'Order & RMA Emails', 'Stateless Worker'],
    db: null,
    ext: { title: 'SMTP Mail Relay', sub: 'SMTP :587 / :1025' },
    sync: false, rmq: 'sub'
  }
];

const SVC_Y = 758;
const SVC_H = 142;
const ASYNC_Y = 982;
const DB_Y = 1082;
const DB_H = 88;
const EXT_Y = 1236;
const EXT_H = 72;

// Async RabbitMQ Bus bar (spacious 62px below Domain Services!)
nodeLayer += `<rect x="${startX}" y="${ASYNC_Y - 19}" width="${totalColsW}" height="38" rx="5" fill="${C.asyncBg}" stroke="${C.asyncBorder}" stroke-width="1.6"/>
  <text x="${W / 2}" y="${ASYNC_Y + 5}" text-anchor="middle" fill="${C.amber}" font-size="13.6" font-weight="700">Asynchronous Event Bus — RabbitMQ 3 (:5672 / Mgmt :15672) · Transactional Outbox / Inbox · Domain Events (order.*, payment.*, stock.changed, rma.*)</text>`;

// Persistence band
band({
  x: startX, y: 1046, w: totalColsW, h: 144,
  title: '5. Isolated Persistence Tier — PostgreSQL 16 (:5432 · 7 Logical DBs · 53 Physical Tables · 0 Cross-DB FKs) + Elasticsearch 8.15 (:9200)'
});

domains.forEach((d, i) => {
  const x = colX(i);
  const cx = colCx(i);

  box({
    x, y: SVC_Y, w: colW, h: SVC_H,
    title: d.name,
    headerFill: d.highlight ? C.navy : C.dark,
    stroke: d.highlight ? C.navy : C.boxBorder,
    badge: d.badge,
    lines: d.lines
  });

  if (d.sync) {
    wire([[cx, SVC_Y], [cx, SYNC_Y + 19]], { color: C.navy, width: 1.8, head: 'navy', both: true });
  }

  // Wide 76px horizontal separation between left DB wire (cx - 38) and right AMQP wire (cx + 38)!
  const rx = cx + 38;
  const lx = cx - 38;
  if (d.rmq === 'pub') {
    wire([[rx, SVC_Y + SVC_H], [rx, ASYNC_Y - 19]], { color: C.amber, width: 1.85, dash: '7,5', head: 'amber' });
  } else if (d.rmq === 'sub') {
    wire([[rx, ASYNC_Y - 19], [rx, SVC_Y + SVC_H]], { color: C.amber, width: 1.85, dash: '7,5', head: 'amber' });
  } else if (d.rmq === 'both') {
    wire([[rx, SVC_Y + SVC_H], [rx, ASYNC_Y - 19]], { color: C.amber, width: 1.85, dash: '7,5', head: 'amber', both: true });
  }

  if (d.db) {
    cylinder({ x: x + 8, y: DB_Y, w: colW - 16, h: DB_H, name: d.db.name, meta: d.db.meta });
    wire([[lx, SVC_Y + SVC_H], [lx, DB_Y]], { color: C.dark, width: 1.75, head: 'dark' });
  }

  if (d.ext) {
    box({
      x: x + 6, y: EXT_Y, w: colW - 12, h: EXT_H,
      title: d.ext.title, lines: [d.ext.sub], dash: '6,4', fill: '#F8FAFC', stroke: C.muted
    });
    if (d.db) {
      const gx = x + colW + 13;
      wire([[x + colW - 14, SVC_Y + SVC_H], [x + colW - 14, 932], [gx, 932], [gx, EXT_Y + EXT_H / 2], [x + colW - 6, EXT_Y + EXT_H / 2]], { color: C.muted, width: 1.65, dash: '6,4', head: 'muted' });
    } else {
      wire([[lx, SVC_Y + SVC_H], [lx, EXT_Y]], { color: C.muted, width: 1.75, dash: '6,4', head: 'muted' });
    }
  }
});

// =========================================================================
// TIER 6: OBSERVABILITY & OPERATIONS STRIP (NO LEGEND BELOW -> CLEAN ENDING!)
// =========================================================================
band({
  x: startX, y: 1352, w: totalColsW, h: 146,
  title: '6. Observability & Operations Tooling (docker-compose.v2.yml · 19 Containers · 5 Persistent Named Volumes)',
  fill: C.asyncBg, stroke: C.asyncBorder
});

box({
  x: 86, y: 1392, w: 696, h: 86,
  title: 'Prometheus v2.54 (:9090) — 5s Scrape',
  lines: ['Scrapes 4 targets: edge-gateway:8100 · storefront-bff:4301', 'admin-bff:4302 · ai-assistant-service:4109'],
  stroke: C.asyncBorder, titleCol: C.amber
});
box({
  x: 842, y: 1392, w: 452, h: 86,
  title: 'Grafana 11.1 (:3100 -> :3000)',
  lines: ['Auto-provisioned Prometheus', 'Dashboard: adidas-overview.json'],
  stroke: C.asyncBorder, titleCol: C.amber
});
box({
  x: 1334, y: 1392, w: 414, h: 86,
  title: 'Kibana 8.15 (:5601 · tools)',
  lines: ['Elasticsearch 8.15', 'Index & search diagnostics'],
  stroke: C.asyncBorder, titleCol: C.amber
});
box({
  x: 1788, y: 1392, w: 406, h: 86,
  title: 'RabbitMQ UI & W3C Tracing',
  lines: ['Queue/DLQ Mgmt (:15672)', 'traceparent & X-Correlation-Id'],
  stroke: C.asyncBorder, titleCol: C.amber
});
wire([[842, 1435], [782, 1435]], { color: C.amber, width: 1.9, dash: '3,4', head: 'amber' });

// ---------------- OUTER FRAME ----------------
const title = 'High-Level System Context & Microservices Architecture (Kong Edge + Dual-BFF + Dedicated AI + 8 Domain Services)';
const tabW = 865;
const frame = `<g>
  <rect x="${FM}" y="${FM}" width="${W - FM * 2}" height="${H - FM * 2}" fill="none" stroke="${C.dark}" stroke-width="1.6"/>
  <polygon points="${FM},${FM} ${FM + tabW},${FM} ${FM + tabW},${FM + 23} ${FM + tabW - 10},${FM + 32} ${FM},${FM + 32}" fill="#FFFFFF" stroke="${C.dark}" stroke-width="1.6"/>
  <text x="${FM + 14}" y="${FM + 21.5}" fill="${C.ink}" font-size="14" font-weight="700">${esc(title)}</text>
</g>`;

const mk = (id, col) => `
  <marker id="a-${id}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8.5" markerHeight="8.5" orient="auto">
    <path d="M 0 1 L 10 5 L 0 9 z" fill="${col}"/>
  </marker>
  <marker id="a-${id}-rev" viewBox="0 0 10 10" refX="1" refY="5" markerWidth="8.5" markerHeight="8.5" orient="auto">
    <path d="M 10 1 L 0 5 L 10 9 z" fill="${col}"/>
  </marker>`;

const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="Helvetica Neue, Inter, Arial, sans-serif">
<defs>
  ${mk('dark', C.dark)}
  ${mk('navy', C.navy)}
  ${mk('amber', C.amber)}
  ${mk('muted', C.muted)}
</defs>
<rect width="${W}" height="${H}" fill="#FFFFFF"/>
${frame}
${bgLayer}
${lineLayer}
${nodeLayer}
${labelLayer}
</svg>
`;

writeFileSync(svgPath, svg, 'utf8');
execSync(`/opt/homebrew/bin/rsvg-convert -z 1.6 "${svgPath}" -o "${pngPath}"`);
console.log('Rendered Fig 1 v3 (No Legend, Large Typography):', pngPath);
