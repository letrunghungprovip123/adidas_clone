import { writeFileSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const svgPath = resolve(__dirname, 'fig9_deployment_observability.svg');
const pngPath = resolve(__dirname, 'fig9_deployment_observability.png');

// Large typography, wide left/right corridors, NO LEGEND BAR (minFont 12px / W 2540 ≈ 4.72-5.0‰, huge jump from 3.56‰!)
const W = 2540;
const H = 1860;
const FM = 16;

const C = {
  ink: '#0F172A',
  sub: '#334155',
  muted: '#475569',
  dark: '#1E293B',
  navy: '#1E3A5F',
  amber: '#B45309',
  tierBg: '#F8FAFC',
  tierBorder: '#94A3B8',
  netBorder: '#1E293B',
  nodeFace: '#FFFFFF',
  nodeTop: '#E2E8F0',
  nodeSide: '#CBD5E1',
  edgeTop: '#DBEAFE',
  edgeSide: '#BFDBFE',
  obsTop: '#FEF3C7',
  obsSide: '#FDE68A',
  extBg: '#F8FAFC',
  volBg: '#F1F5F9'
};

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

let zoneLayer = '';
let lineLayer = '';
let nodeLayer = '';
let labelLayer = '';

const N = {};

function node3d(id, { x, y, w, h, stereo = '«container»', title, lines = [], theme = 'default', badge = '' }) {
  const d = 10;
  N[id] = { x, y, w, h, cx: x + w / 2, cy: y + h / 2, left: x, top: y, right: x + w, bottom: y + h };

  let stroke = C.dark;
  let topFill = C.nodeTop;
  let sideFill = C.nodeSide;
  let faceFill = C.nodeFace;
  let titleCol = C.ink;

  if (theme === 'edge') {
    stroke = C.navy;
    topFill = C.edgeTop;
    sideFill = C.edgeSide;
    titleCol = C.navy;
  } else if (theme === 'obs') {
    stroke = C.amber;
    topFill = C.obsTop;
    sideFill = C.obsSide;
    titleCol = '#92400E';
  } else if (theme === 'ext') {
    stroke = C.muted;
    topFill = '#F1F5F9';
    sideFill = '#E2E8F0';
    faceFill = C.extBg;
  }

  let g = `<g id="${id}">
    <polygon points="${x},${y} ${x + d},${y - d} ${x + w + d},${y - d} ${x + w},${y}" fill="${topFill}" stroke="${stroke}" stroke-width="1.45" stroke-linejoin="round"/>
    <polygon points="${x + w},${y} ${x + w + d},${y - d} ${x + w + d},${y + h - d} ${x + w},${y + h}" fill="${sideFill}" stroke="${stroke}" stroke-width="1.45" stroke-linejoin="round"/>
    <rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${faceFill}" stroke="${stroke}" stroke-width="1.65"/>
    <text x="${x + 12}" y="${y + 20}" fill="${C.muted}" font-size="11.2" font-weight="600">${esc(stereo)}</text>
    <text x="${x + 12}" y="${y + 41}" fill="${titleCol}" font-size="14.8" font-weight="700">${esc(title)}</text>`;

  if (badge) {
    const bw = Math.round(badge.length * 6.8 + 14);
    g += `<rect x="${x + w - bw - 10}" y="${y + 8}" width="${bw}" height="19" rx="3" fill="${topFill}" stroke="${stroke}" stroke-width="1"/>
      <text x="${x + w - bw / 2 - 10}" y="${y + 21}" text-anchor="middle" fill="${titleCol}" font-size="10.8" font-weight="700">${esc(badge)}</text>`;
  }

  g += `<line x1="${x + 10}" y1="${y + 51}" x2="${x + w - 10}" y2="${y + 51}" stroke="#E2E8F0" stroke-width="1.1"/>`;

  lines.forEach((ln, i) => {
    const ty = y + 70 + i * 19;
    const isStrong = ln.startsWith('Port:') || ln.startsWith('Host:') || ln.startsWith('gRPC:') || ln.startsWith('HTTP:') || ln.startsWith('Image:') || ln.startsWith('DB:') || ln.startsWith('Scrape:');
    g += `<text x="${x + 12}" y="${ty}" fill="${isStrong ? C.ink : C.sub}" font-size="12" font-weight="${isStrong ? 700 : 400}">${esc(ln)}</text>`;
  });

  g += `</g>`;
  nodeLayer += g;
}

function volume(id, { x, y, w, h, name, mount, owner }) {
  N[id] = { x, y, w, h, cx: x + w / 2, cy: y + h / 2, left: x, top: y, right: x + w, bottom: y + h };
  const ry = 9;
  nodeLayer += `<g id="${id}">
    <path d="M${x},${y + ry} L${x},${y + h - ry} A${w / 2},${ry} 0 0,0 ${x + w},${y + h - ry} L${x + w},${y + ry} Z" fill="${C.volBg}" stroke="${C.dark}" stroke-width="1.5"/>
    <ellipse cx="${x + w / 2}" cy="${y + ry}" rx="${w / 2}" ry="${ry}" fill="#E2E8F0" stroke="${C.dark}" stroke-width="1.5"/>
    <text x="${x + w / 2}" y="${y + 36}" text-anchor="middle" fill="${C.ink}" font-size="13" font-weight="700">${esc(name)}</text>
    <text x="${x + w / 2}" y="${y + 54}" text-anchor="middle" fill="${C.muted}" font-size="11.2" font-family="Menlo, Monaco, Consolas, monospace">${esc(mount)}</text>
    <text x="${x + w / 2}" y="${y + 72}" text-anchor="middle" fill="${C.navy}" font-size="11.4" font-weight="700">Mounted by: ${esc(owner)}</text>
  </g>`;
}

function zone({ x, y, w, h, title, sub = '', dash = '', fill = C.tierBg, stroke = C.tierBorder, sw = 1.4 }) {
  zoneLayer += `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="6" fill="${fill}" stroke="${stroke}" stroke-width="${sw}" ${dash ? `stroke-dasharray="${dash}"` : ''}/>`;
  const tw = Math.round(title.length * 7.4 + 18);
  labelLayer += `<g>
    <rect x="${x + 10}" y="${y + 6}" width="${tw}" height="22" rx="3" fill="${fill}"/>
    <text x="${x + 16}" y="${y + 21.5}" fill="${C.ink}" font-size="13.4" font-weight="700">${esc(title)}</text>
  </g>`;
  if (sub) {
    const rw = Math.round(sub.length * 6.7 + 18);
    labelLayer += `<g>
      <rect x="${x + w - rw - 10}" y="${y + 6}" width="${rw}" height="22" rx="3" fill="${fill}"/>
      <text x="${x + w - 16}" y="${y + 21.5}" text-anchor="end" fill="${C.muted}" font-size="11.8" font-weight="600">${esc(sub)}</text>
    </g>`;
  }
}

function wire(points, { color = C.dark, width = 1.9, dash = '', head = 'dark', both = false } = {}) {
  const d = points.map((p, i) => `${i === 0 ? 'M' : 'L'}${p[0]},${p[1]}`).join(' ');
  const mEnd = head ? `marker-end="url(#a-${head})"` : '';
  const mStart = both && head ? `marker-start="url(#a-${head}-rev)"` : '';
  lineLayer += `<path d="${d}" fill="none" stroke="${color}" stroke-width="${width}" ${dash ? `stroke-dasharray="${dash}"` : ''} ${mStart} ${mEnd} stroke-linejoin="round" stroke-linecap="round"/>`;
}

function pill(x, y, text, { color = C.ink, bg = '#FFFFFF', border = '#94A3B8', size = 11.8 } = {}) {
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
// 1. LEFT COLUMN: CLIENT & OPERATOR HOST (x = 34..330)
// =========================================================================
zone({
  x: 34, y: 66, w: 300, h: 1756,
  title: 'Client & Ops Host',
  sub: '127.0.0.1',
  dash: '6,4', fill: '#F8FAFC', stroke: '#94A3B8'
});

node3d('fe_store', {
  x: 52, y: 162, w: 254, h: 124, stereo: '«client SPA»', title: 'Storefront SPA', badge: ':3001',
  lines: ['React + Vite + Zustand', 'Nike Search & NikeAI', 'Stripe.js + Checkout']
});

node3d('fe_admin', {
  x: 52, y: 334, w: 254, h: 124, stereo: '«client SPA»', title: 'Admin OMS SPA', badge: ':3002',
  lines: ['React + Vite + Tailwind', 'Catalog, Stock, RMA', 'Promotions & Analytics']
});

node3d('ops_browser', {
  x: 52, y: 1344, w: 254, h: 176, stereo: '«device»', title: 'Operator Browser', theme: 'obs',
  lines: ['Grafana:    :3100', 'Prometheus: :9090', 'Kong Stat:  :8100', 'RabbitMQ:   :15672', 'Kibana:     :5601']
});

// =========================================================================
// 2. CENTER: DOCKER COMPOSE PROJECT "adidas-v2" (x = 426..2090 — WIDE 92px LEFT/RIGHT GAPS!)
// =========================================================================
zone({
  x: 426, y: 66, w: 1664, h: 1756,
  title: 'Docker Compose V2 — Project: adidas-v2   |   Isolated Bridge Network: v2_internal',
  sub: '19 Containers · 5 Persistent Named Volumes',
  fill: '#FFFFFF', stroke: C.netBorder, sw: 1.9
});

// ---- TIER 1A: KONG EDGE + 2 BFFs + DEDICATED AI (4 CONTAINERS) ----
zone({
  x: 448, y: 106, w: 1620, h: 310,
  title: 'Tier 1A — Kong Edge Gateway (1) + Dual-BFF & Dedicated AI Microservice (3 Internal)',
  sub: 'no-new-privileges:true · JWKS RS256 · /health/ready (10s)',
  fill: '#EFF6FF', stroke: C.navy
});

node3d('edge_kong', {
  x: 472, y: 196, w: 368, h: 194, stereo: '«container · edge»', title: 'edge-gateway (Kong)', theme: 'edge', badge: ':4300',
  lines: [
    'Image: kong:3.8 (DB-less kong.yml)',
    'Host: 127.0.0.1:4300 -> :8000',
    'Host: 127.0.0.1:8100 -> /metrics',
    'CORS · Correlation-Id · Prometheus',
    'Redis Rate-Limit (25/20/120 rpm)',
    'Payload Caps: 1 MB AI · 10 MB Img'
  ]
});

node3d('bff_store', {
  x: 882, y: 196, w: 362, h: 194, stereo: '«container · BFF»', title: 'storefront-bff', theme: 'edge', badge: ':4301',
  lines: [
    'Image: adidas-v2-backend:phase1',
    'HTTP: :4301 (internal) | /metrics',
    'Auth, Catalog, Cart, Customer,',
    'Orders, Promo, Shipping, Webhooks',
    'JWKS RS256 · Redis HTTP Cache',
    'gRPC -> :50052, 53, 55, 57'
  ]
});

node3d('bff_admin', {
  x: 1286, y: 196, w: 362, h: 194, stereo: '«container · BFF»', title: 'admin-bff', theme: 'edge', badge: ':4302',
  lines: [
    'Image: adidas-v2-backend:phase1',
    'HTTP: :4302 (internal) | /metrics',
    'Admin Catalog, Orders & RMA,',
    'Promotions, Loyalty, Analytics',
    'Cloudinary Upload (10 MB cap)',
    'gRPC -> :50052, 53, 55, 57'
  ]
});

node3d('svc_ai', {
  x: 1690, y: 196, w: 354, h: 194, stereo: '«container · AI»', title: 'ai-assistant-service', theme: 'edge', badge: ':4109',
  lines: [
    'Image: adidas-v2-backend:phase1',
    'HTTP: :4109 (internal) | /metrics',
    'Agentic NikeAI (Vercel AI SDK)',
    '7 Read Tools + add_to_cart Write',
    'Optional JWKS · RateLimit 25/60s',
    'gRPC -> :50052, 53, 55, 57'
  ]
});

// Kong -> 3 BFF/AI routing channel cleanly at y = 156 (well below Tier 1A title, above bevels!)
wire([[N.edge_kong.cx, N.edge_kong.top - 10], [N.edge_kong.cx, 156], [N.svc_ai.cx, 156]], { color: C.navy, width: 2.0, head: '' });
wire([[N.bff_store.cx, 156], [N.bff_store.cx, N.bff_store.top - 10]], { color: C.navy, width: 1.9, head: 'navy' });
wire([[N.bff_admin.cx, 156], [N.bff_admin.cx, N.bff_admin.top - 10]], { color: C.navy, width: 1.9, head: 'navy' });
wire([[N.svc_ai.cx, 156], [N.svc_ai.cx, N.svc_ai.top - 10]], { color: C.navy, width: 1.9, head: 'navy' });

// ---- INTERNAL SERVICE MESH BUS (y = 460) ----
const BUS_Y = 460;
nodeLayer += `<rect x="448" y="${BUS_Y - 17}" width="1620" height="34" rx="5" fill="#EFF6FF" stroke="${C.navy}" stroke-width="1.5"/>
  <text x="1258" y="${BUS_Y + 5}" text-anchor="middle" fill="${C.navy}" font-size="13" font-weight="700">Internal Service Mesh Bus — gRPC Protobuf (:50052–:50057) Primary · Circuit Breaker · AMQP RPC Fallback · JWKS (:4101) · W3C traceparent</text>`;

['bff_store', 'bff_admin', 'svc_ai'].forEach((id) => {
  wire([[N[id].cx, N[id].bottom], [N[id].cx, BUS_Y - 17]], { color: C.navy, width: 1.85, head: 'navy', both: true });
});

// ---- TIER 1B: 8 DOMAIN MICROSERVICES (y = 510..898) ----
zone({
  x: 448, y: 510, w: 1620, h: 392,
  title: 'Tier 1B — 8 Domain Microservices (Internal Network v2_internal Only · NO Host Ports)',
  sub: 'depends_on: postgres & rabbitmq (service_healthy)',
  fill: '#F8FAFC', stroke: '#94A3B8'
});

const DX = [472, 874, 1276, 1678];
const DW = 366;
const DH = 142;

node3d('svc_id', {
  x: DX[0], y: 558, w: DW, h: DH, title: 'identity-service', badge: ':4101',
  lines: ['HTTP: :4101 (JWKS endpoint)', 'AMQP RPC · RS256 Keypair', 'DB: identity_db (6 tables)']
});
node3d('svc_cu', {
  x: DX[1], y: 558, w: DW, h: DH, title: 'customer-service', badge: ':4102',
  lines: ['HTTP: :4102 | gRPC: :50052', 'Profiles, Cart, Loyalty Ledger', 'DB: customer_db (12 tables)']
});
node3d('svc_ca', {
  x: DX[2], y: 558, w: DW, h: DH, title: 'catalog-service', badge: ':4103',
  lines: ['HTTP: :4103 | gRPC: :50053', 'SKU, Reviews, ES 8.15 Search', 'DB: catalog_db (11t) + ES']
});
node3d('svc_in', {
  x: DX[3], y: 558, w: DW, h: DH, title: 'inventory-service', badge: ':4104',
  lines: ['HTTP: :4104 | gRPC: :50054', 'Atomic Stock + 15m TTL Holds', 'DB: inventory_db (6 tables)']
});

node3d('svc_or', {
  x: DX[0], y: 734, w: DW, h: DH, title: 'order-service', theme: 'edge', badge: 'SAGA',
  lines: ['HTTP: :4105 | gRPC: :50055', 'Checkout & RMA (:50052–57)', 'DB: order_db (8 tables)']
});
node3d('svc_pa', {
  x: DX[1], y: 734, w: DW, h: DH, title: 'payment-service', badge: ':4106',
  lines: ['HTTP: :4106 | gRPC: :50056', 'Stripe, Refunds, COD, Dedup', 'DB: payment_db (6 tables)']
});
node3d('svc_pr', {
  x: DX[2], y: 734, w: DW, h: DH, title: 'promotion-service', badge: ':4107',
  lines: ['HTTP: :4107 | gRPC: :50057', 'Coupons & Basis-Point Holds', 'DB: promotion_db (4 tables)']
});
node3d('svc_no', {
  x: DX[3], y: 734, w: DW, h: DH, title: 'notification-service', badge: 'NO DB',
  lines: ['HTTP: :4108 (health only)', 'Consumes Order/RMA AMQP', 'SMTP Mail (:587 / :1025)']
});

['svc_id', 'svc_cu', 'svc_ca', 'svc_in'].forEach((id) => {
  wire([[N[id].cx, N[id].top - 10], [N[id].cx, BUS_Y + 17]], { color: C.navy, width: 1.75, head: 'navy', both: true });
});

// ---- TIER 2: DATA STORES, BROKER & SEARCH (y = 970..1244 — SPACIOUS 68px DATA BUS GAP!) ----
zone({
  x: 448, y: 970, w: 1620, h: 274,
  title: 'Tier 2 — Data Stores, Message Broker & Search Engine (4 Infrastructure Containers)',
  sub: 'PostgreSQL 16 · RabbitMQ 3 · Redis 7 · Elasticsearch 8.15',
  fill: '#F8FAFC', stroke: '#94A3B8'
});

node3d('db_pg', {
  x: 472, y: 1026, w: 468, h: 194, stereo: '«container · RDBMS»', title: 'postgres', badge: ':5432',
  lines: [
    'Image: postgres:16 | Host: :5432',
    'Init: 10-create-databases.sql',
    '7 Isolated DBs (53t · 0 X-DB FK):',
    'identity, customer, catalog, order,',
    'inventory, payment, promotion',
    'Health: pg_isready -U v2_local'
  ]
});

node3d('mq_rmq', {
  x: 978, y: 1026, w: 360, h: 194, stereo: '«container · broker»', title: 'rabbitmq', badge: ':5672',
  lines: [
    'Image: rabbitmq:3-management',
    'AMQP: :5679 -> :5672',
    'Mgmt UI: :15672 -> :15672',
    'Outbox Events & RPC Fallback',
    'W3C traceparent Propagation',
    'Health: rabbitmq-diagnostics'
  ]
});

node3d('cache_redis', {
  x: 1376, y: 1026, w: 300, h: 194, stereo: '«container · cache»', title: 'redis', badge: 'INT',
  lines: [
    'Image: redis:7-alpine',
    'Port: :6379 (internal only)',
    'Cmd: --appendonly no',
    'Kong Distributed Rate-Limit',
    'BFF HTTP Cache State',
    'Health: redis-cli ping'
  ]
});

node3d('search_es', {
  x: 1714, y: 1026, w: 330, h: 194, stereo: '«container · search»', title: 'elasticsearch', badge: ':9200',
  lines: [
    'Image: elasticsearch:8.15.0',
    'Host: 127.0.0.1:9200 -> :9200',
    'Mode: single-node (512m heap)',
    'Full-Text Product Index',
    'Synced by catalog-service',
    'Tracked via search_sync_state'
  ]
});

// Consolidated Tier 1 -> Tier 2 Data Channels (wide 68px gap!)
wire([[706, 902], [706, N.db_pg.top - 10]], { color: C.dark, width: 2.0, head: 'dark' });
pill(706, 936, 'TCP SQL :5432 (7 DBs)', { color: C.ink });

wire([[1158, 902], [1158, N.mq_rmq.top - 10]], { color: C.navy, width: 2.0, dash: '7,5', head: 'navy', both: true });
pill(1158, 936, 'AMQP :5672 (Outbox / RPC)', { color: C.navy });

wire([[1526, 902], [1526, N.cache_redis.top - 10]], { color: C.dark, width: 1.9, head: 'dark' });
pill(1526, 936, 'RESP :6379 (RL + Cache)', { color: C.ink });

wire([[1879, 902], [1879, N.search_es.top - 10]], { color: C.dark, width: 1.9, head: 'dark' });
pill(1879, 936, 'HTTP :9200 (ES Search)', { color: C.ink });

// ---- TIER 3: OBSERVABILITY & OPS TOOLING (y = 1288..1560) ----
zone({
  x: 448, y: 1288, w: 1620, h: 272,
  title: 'Tier 3 — Observability, Metrics & Operations Tooling (3 Containers)',
  sub: 'Prometheus 2.54 · Grafana 11.1 · Kibana 8.15 (profile: tools)',
  fill: '#FFFBEB', stroke: '#D97706'
});

node3d('obs_prom', {
  x: 472, y: 1344, w: 468, h: 192, stereo: '«container · metrics»', title: 'prometheus', theme: 'obs', badge: ':9090',
  lines: [
    'Image: prom/prometheus:v2.54.1',
    'Host: 127.0.0.1:9090 -> :9090',
    'Scrape (5s): edge-gateway:8100',
    'Scrape (5s): storefront & admin BFF',
    'Scrape (5s): ai-assistant:4109',
    'Hybrid: host.docker.internal'
  ]
});

node3d('obs_graf', {
  x: 1066, y: 1344, w: 460, h: 192, stereo: '«container · dashboard»', title: 'grafana', theme: 'obs', badge: ':3100',
  lines: [
    'Image: grafana/grafana:11.1.0',
    'Host: 127.0.0.1:3100 -> :3000',
    'Auto-provisioned Prometheus',
    'Home: adidas-overview.json',
    'Tracks Kong + BFF + AI latency,',
    'RPS, error rate & RabbitMQ'
  ]
});

node3d('obs_kib', {
  x: 1618, y: 1344, w: 426, h: 192, stereo: '«container · optional»', title: 'kibana', theme: 'obs', badge: ':5601',
  lines: [
    'Image: kibana:8.15.0 (tools)',
    'Host: 127.0.0.1:5601 -> :5601',
    'Backend: elasticsearch:9200',
    'Index & search diagnostics',
    'Started via --profile tools'
  ]
});

// ---- TIER 4: PERSISTENT NAMED VOLUMES (y = 1598..1798 — NO LEGEND BELOW!) ----
zone({
  x: 448, y: 1598, w: 1620, h: 200,
  title: 'Persistent Storage — Docker Named Volumes (Survive Container Restarts)',
  sub: '5 Managed Volumes (redis is ephemeral)',
  fill: '#F8FAFC', stroke: '#94A3B8'
});

const VY = 1662;
const VW = 286;
const VH = 104;
volume('vol_pg', { x: 472, y: VY, w: VW, h: VH, name: 'v2_postgres_data', mount: '/var/lib/postgresql/data', owner: 'postgres' });
volume('vol_rmq', { x: 794, y: VY, w: VW, h: VH, name: 'v2_rabbitmq_data', mount: '/var/lib/rabbitmq', owner: 'rabbitmq' });
volume('vol_es', { x: 1116, y: VY, w: VW, h: VH, name: 'v2_elasticsearch_data', mount: '/usr/share/elasticsearch/data', owner: 'elasticsearch' });
volume('vol_prom', { x: 1438, y: VY, w: VW, h: VH, name: 'v2_prometheus_data', mount: '/prometheus', owner: 'prometheus' });
volume('vol_graf', { x: 1760, y: VY, w: VW, h: VH, name: 'v2_grafana_data', mount: '/var/lib/grafana', owner: 'grafana' });

// Observability Telemetry Flows (Amber dotted — wide separation!)
wire([[N.obs_prom.left, 1412], [438, 1412], [438, 360], [N.edge_kong.left, 360]], { color: C.amber, width: 2.0, dash: '3,5', head: 'amber' });
pill(514, 936, '/metrics (4 targets · 5s)', { color: C.amber, bg: '#FFFBEB', border: '#D97706', size: 11.2 });

wire([[N.obs_graf.left, 1440], [N.obs_prom.right + 10, 1440]], { color: C.amber, width: 2.0, dash: '3,5', head: 'amber' });
pill(1008, 1412, 'PromQL :9090', { color: C.amber, bg: '#FFFBEB', border: '#D97706', size: 11.2 });

wire([[N.obs_kib.cx, N.obs_kib.top - 10], [N.obs_kib.cx, N.search_es.bottom]], { color: C.amber, width: 2.0, dash: '3,5', head: 'amber' });
pill(1772, 1266, 'HTTP :9200', { color: C.amber, bg: '#FFFBEB', border: '#D97706', size: 11.2 });

// =========================================================================
// 3. RIGHT COLUMN: 6 EXTERNAL CLOUD & THIRD-PARTY APIS (x = 2180..2506)
// =========================================================================
zone({
  x: 2180, y: 66, w: 326, h: 1756,
  title: 'External Cloud APIs',
  sub: 'HTTPS / SMTP',
  dash: '6,4', fill: '#F8FAFC', stroke: '#94A3B8'
});

node3d('ext_gemini', {
  x: 2198, y: 162, w: 280, h: 120, stereo: '«external SaaS»', title: 'Google Gemini API', theme: 'ext',
  lines: ['HTTPS Function Calling', 'gemini-flash-lite-latest', '<- ai-assistant (:4109)']
});
node3d('ext_cloud', {
  x: 2198, y: 326, w: 280, h: 116, stereo: '«external SaaS»', title: 'Cloudinary CDN', theme: 'ext',
  lines: ['HTTPS Image Storage', '10 MB upload cap', '<- admin-bff (:4302)']
});
node3d('ext_fb', {
  x: 2198, y: 486, w: 280, h: 116, stereo: '«external SaaS»', title: 'Firebase Auth', theme: 'ext',
  lines: ['HTTPS OAuth / Token', 'Google Sign-In', '<- identity-service']
});
node3d('ext_ghn', {
  x: 2198, y: 646, w: 280, h: 118, stereo: '«external SaaS»', title: 'GHN Shipping API', theme: 'ext',
  lines: ['HTTPS REST Sandbox', 'Quotes & Dispatch', '<- order-service']
});
node3d('ext_stripe', {
  x: 2198, y: 808, w: 280, h: 122, stereo: '«external SaaS»', title: 'Stripe & Webhooks', theme: 'ext',
  lines: ['Intents & Refunds', 'Signed Webhooks', '<-> payment-service']
});
node3d('ext_smtp', {
  x: 2198, y: 974, w: 280, h: 118, stereo: '«external relay»', title: 'SMTP Mail Server', theme: 'ext',
  lines: ['SMTP :587 / :1025 dev', 'Order & RMA Emails', '<- notification-service']
});

// =========================================================================
// 4. EXTERNAL BOUNDARY CONNECTIONS (WIDE 92px CORRIDORS, ZERO OVERLAP!)
// =========================================================================
wire([[N.fe_store.right + 10, 224], [N.edge_kong.left, 224]], { color: C.navy, width: 2.2, head: 'navy' });
wire([[N.fe_admin.right + 10, 396], [380, 396], [380, 286], [N.edge_kong.left, 286]], { color: C.navy, width: 2.2, head: 'navy' });
pill(380, 198, 'HTTP :4300', { color: C.navy, border: C.navy });

wire([[N.ops_browser.right + 10, 1432], [380, 1432], [380, 1474], [N.obs_prom.left, 1474]], { color: C.amber, width: 1.9, dash: '3,5', head: 'amber' });
pill(380, 1404, 'Loopback UI', { color: C.amber, bg: '#FFFBEB', border: '#D97706', size: 11.2 });

// Right gap connections (x = 2090..2180 -> wide 90px!)
wire([[N.svc_ai.right + 10, 224], [N.ext_gemini.left, 224]], { color: C.navy, width: 1.9, head: 'navy', both: true });
pill(2134, 200, 'HTTPS', { size: 11 });

wire([[N.bff_admin.cx + 80, N.bff_admin.bottom], [N.bff_admin.cx + 80, 404], [2122, 404], [2122, 384], [N.ext_cloud.left, 384]], { color: C.dark, width: 1.75, head: 'dark' });
wire([[2068, 544], [N.ext_fb.left, 544]], { color: C.dark, width: 1.75, head: 'dark' });
wire([[2068, 705], [N.ext_ghn.left, 705]], { color: C.dark, width: 1.75, head: 'dark' });
wire([[2068, 868], [N.ext_stripe.left, 868]], { color: C.navy, width: 1.9, head: 'navy', both: true });
wire([[N.svc_no.right + 10, 806], [2138, 806], [2138, 1033], [N.ext_smtp.left, 1033]], { color: C.dark, width: 1.8, head: 'dark' });
pill(2138, 1004, 'SMTP', { size: 11 });

// ---------------- OUTER UML 2.5 DEPLOYMENT FRAME ----------------
const title = 'dep  Containerized Deployment & Observability Topology (Docker Compose V2 — 19 Containers · Kong + Dual-BFF + AI)';
const tabW = 875;
const frame = `<g>
  <rect x="${FM}" y="${FM}" width="${W - FM * 2}" height="${H - FM * 2}" fill="none" stroke="${C.dark}" stroke-width="1.6"/>
  <polygon points="${FM},${FM} ${FM + tabW},${FM} ${FM + tabW},${FM + 23} ${FM + tabW - 10},${FM + 32} ${FM},${FM + 32}" fill="#FFFFFF" stroke="${C.dark}" stroke-width="1.6"/>
  <text x="${FM + 14}" y="${FM + 21.5}" fill="${C.ink}" font-size="13.8" font-weight="700">${esc(title)}</text>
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
</defs>
<rect width="${W}" height="${H}" fill="#FFFFFF"/>
${frame}
${zoneLayer}
${lineLayer}
${nodeLayer}
${labelLayer}
</svg>
`;

writeFileSync(svgPath, svg, 'utf8');
execSync(`/opt/homebrew/bin/rsvg-convert -z 1.55 "${svgPath}" -o "${pngPath}"`);
console.log('Rendered Fig 9 v3 (No Legend, Large Typography):', pngPath);
