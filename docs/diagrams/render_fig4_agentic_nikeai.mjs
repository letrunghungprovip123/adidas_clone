import { writeFileSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const svgPath = resolve(__dirname, 'fig4_agentic_nikeai.svg');
const pngPath = resolve(__dirname, 'fig4_agentic_nikeai.png');

// Large, spacious, NO-LEGEND/NO-BOTTOM-NOTE layout (minFont 12px / W 2380 = 5.04‰!)
const W = 2380;
const H = 1220;
const FM = 16;

const C = {
  ink: '#0F172A',
  sub: '#334155',
  muted: '#475569',
  dark: '#1E293B',
  navy: '#1E3A5F',
  edgeBg: '#EFF6FF',
  layerBg: '#F8FAFC',
  layerLine: '#94A3B8',
  fb: '#B45309',
  noteBorder: '#94A3B8'
};

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

let layers = '';
let comps = '';
let lines = '';
let labels = '';
const P = {};

function layer({ x, y, w, h, title, dash = '8,5', fill = C.layerBg, stroke = C.layerLine, titleCol = C.sub }) {
  layers += `<g>
    <rect x="${x}" y="${y}" width="${w}" height="${h}" rx="5" fill="${fill}" fill-opacity="0.72" stroke="${stroke}" stroke-width="1.4" ${dash ? `stroke-dasharray="${dash}"` : ''}/>
    <text x="${x + 14}" y="${y + 25}" fill="${titleCol}" font-size="13.5" font-weight="700">${esc(title)}</text>
  </g>`;
}

function comp(id, { x, y, w, title, body, stereo = '«component»', h, fill = '#FFFFFF', stroke = C.dark, titleColor = C.ink, bodyColor = C.sub }) {
  const hh = h ?? 62 + body.length * 19 + 14;
  P[id] = { x, y, w, h: hh };
  comps += `<g>
    <rect x="${x}" y="${y}" width="${w}" height="${hh}" rx="4" fill="${fill}" stroke="${stroke}" stroke-width="1.65"/>
    <rect x="${x + w - 29}" y="${y + 9}" width="17" height="12" fill="${fill}" stroke="${stroke}" stroke-width="1.3"/>
    <rect x="${x + w - 32}" y="${y + 12}" width="6" height="3.5" fill="${fill}" stroke="${stroke}" stroke-width="1.1"/>
    <rect x="${x + w - 32}" y="${y + 17.5}" width="6" height="3.5" fill="${fill}" stroke="${stroke}" stroke-width="1.1"/>
    <text x="${x + 14}" y="${y + 20}" fill="${bodyColor}" font-size="11.5" font-weight="500">${esc(stereo)}</text>
    <text x="${x + 14}" y="${y + 42}" fill="${titleColor}" font-size="15" font-weight="700">${esc(title)}</text>`;
  body.forEach((ln, i) => {
    comps += `<text x="${x + 14}" y="${y + 66 + i * 19}" fill="${bodyColor}" font-size="12.2">${esc(ln)}</text>`;
  });
  comps += `</g>`;
}

function poly(points, { dash = '', color = C.dark, marker = 'a-dark', width = 1.9, noHead = false } = {}) {
  const d = points.map((p, i) => `${i === 0 ? 'M' : 'L'}${p[0]},${p[1]}`).join(' ');
  lines += `<path d="${d}" fill="none" stroke="${color}" stroke-width="${width}" ${dash ? `stroke-dasharray="${dash}"` : ''} ${noHead ? '' : `marker-end="url(#${marker})"`} stroke-linejoin="round"/>`;
}

function lbl(x, y, text, { anchor = 'start', color = C.ink, size = 12, weight = 700, bg = '#FFFFFF' } = {}) {
  const pw = Math.round(text.length * size * 0.55 + 10);
  const ph = Math.round(size + 6);
  const rx = anchor === 'middle' ? x - pw / 2 : anchor === 'end' ? x - pw + 5 : x - 5;
  labels += `<g>
    <rect x="${rx}" y="${y - size - 1}" width="${pw}" height="${ph}" rx="3" fill="${bg}" fill-opacity="0.95"/>
    <text x="${x}" y="${y}" text-anchor="${anchor}" fill="${color}" font-size="${size}" font-weight="${weight}">${esc(text)}</text>
  </g>`;
}

// ---------------- 5 SPACIOUS LAYERS ----------------
layer({ x: 34, y: 68, w: 392, h: 1110, title: 'Storefront Client (React + Zustand)' });
layer({ x: 526, y: 204, w: 296, h: 336, title: 'Kong Edge Gateway :4300', fill: C.edgeBg, stroke: C.navy, titleCol: C.navy, dash: '' });
layer({ x: 924, y: 204, w: 368, h: 974, title: 'ai-assistant-service :4109' });
layer({ x: 1418, y: 244, w: 332, h: 934, title: 'NikeAiToolsRegistry' });
layer({ x: 1844, y: 244, w: 504, h: 934, title: 'libs/service-clients & Domain SOA' });

// ---------------- 1. CLIENT ----------------
comp('overlay', {
  x: 54, y: 112, w: 306, title: 'NikeSearchOverlay',
  body: ['Search entry + "Ask NikeAI" CTA', 'Live suggestions (Elasticsearch)']
});
comp('assistant', {
  x: 54, y: 290, w: 306, title: 'NikeAiAssistant',
  body: [
    'Chat + image upload/paste/drop',
    'Canvas JPEG compress (<=1024px)',
    'sessionStorage · text-only history',
    'Context: page, viewing_id, cart,',
    'recent_products, last_size'
  ]
});
comp('cart', {
  x: 54, y: 564, w: 306, title: 'useCartStore',
  body: ['applyAiCartAdd(): zero-click sync', 'Runs client_actions: ADD_TO_CART', 'server_synced avoids double POST']
});
comp('cards', {
  x: 54, y: 816, w: 306, title: 'NikeAiCards',
  body: [
    '9 grounded card types:',
    'product_carousel, comparison,',
    'voucher_list, order_status,',
    'loyalty_summary, size_guide,',
    'login_prompt, variant_picker,',
    'cart_added (View Bag / Undo)'
  ]
});

// ---------------- 2. KONG EDGE GATEWAY ----------------
comp('kong', {
  x: 544, y: 252, w: 260, title: 'edge-gateway (Kong 3.8)', stereo: '«edge proxy · DB-less»',
  stroke: C.navy, titleColor: C.navy,
  body: [
    'POST /api/v1/ai/chat',
    'strip_path: false · 30s',
    'Redis Rate Limit: 25/min',
    'Payload Cap: 3 MB body',
    'Strips X-Internal-Actor',
    'Adds X-Edge-Gateway',
    'Injects X-Correlation-Id'
  ]
});

// ---------------- 3. DEDICATED AI-ASSISTANT-SERVICE :4109 ----------------
comp('ctrl', {
  x: 944, y: 252, w: 328, title: 'AiController',
  body: [
    'POST /api/v1/ai/chat (@Public)',
    'JwtAuthGuard (libs/bff-core)',
    'RS256 JWKS (identity:4101)',
    'App @RateLimit(25/60s)',
    'msg<=500c · img<=1.5MB (magic)'
  ]
});
comp('svc', {
  x: 944, y: 500, w: 328, title: 'NikeAiService',
  body: [
    'Agent grounding orchestrator',
    'Builds UI cards from tools',
    'Collects client_actions',
    'Parses FOLLOW_UPS chips'
  ]
});
comp('gem', {
  x: 944, y: 734, w: 328, title: 'GeminiClientService',
  body: [
    'Vercel AI SDK: generateText()',
    'stopWhen: stepCountIs(3)',
    'gemini-flash-lite-latest',
    'Timeout budget: 22 s'
  ]
});
comp('fb', {
  x: 944, y: 974, w: 328, title: 'AiFallbackService',
  body: [
    'Deterministic intent router',
    'Active on: no API key, 429,',
    'timeout or empty response'
  ]
});

// ---------------- 4. TOOL REGISTRY ----------------
const rx = 1438;
const rw = 292;
function toolBox({ y, h, title, items, note }) {
  comps += `<g>
    <rect x="${rx}" y="${y}" width="${rw}" height="${h}" rx="4" fill="#FFFFFF" stroke="${C.dark}" stroke-width="1.65"/>
    <text x="${rx + 14}" y="${y + 28}" fill="${C.ink}" font-size="14" font-weight="700">${esc(title)}</text>`;
  items.forEach((t, i) => {
    comps += `<text x="${rx + 14}" y="${y + 56 + i * 26}" fill="${C.ink}" font-size="12.4">${esc(t)}</text>`;
  });
  if (note) {
    comps += `<text x="${rx + 14}" y="${y + 56 + items.length * 26 + 6}" fill="${C.muted}" font-size="11.5">${esc(note)}</text>`;
  }
  comps += `</g>`;
}
toolBox({
  y: 288, h: 304, title: 'Read & Vision tools (8)',
  items: [
    '1  search_catalog',
    '2  get_product_detail_stock',
    '3  compare_products',
    '4  get_active_promotions',
    '5  get_my_orders «JWT»',
    '6  get_my_loyalty «JWT»',
    '7  recommend_nike_size',
    '8  find_similar_products_by_image'
  ],
  note: '3-tier cascade · Zod validated'
});
P.read = { x: rx, y: 288, w: rw, h: 304 };

toolBox({
  y: 632, h: 222, title: 'Write tool (1) — Action',
  items: ['9  add_to_cart'],
  note: ''
});
comps += `<text x="${rx + 14}" y="${632 + 86}" fill="${C.sub}" font-size="12">Slot-filling: NEED_VARIANT</text>
<text x="${rx + 14}" y="${632 + 106}" fill="${C.sub}" font-size="12">or ADDED after live stock check</text>
<text x="${rx + 14}" y="${632 + 126}" fill="${C.sub}" font-size="12">Returns action: ADD_TO_CART</text>
<text x="${rx + 14}" y="${632 + 146}" fill="${C.sub}" font-size="12">Member cart via Customer Svc</text>`;
P.write = { x: rx, y: 632, w: rw, h: 222 };

// Compact Zero-Trust note cleanly inside Tool Registry bottom whitespace (NO bottom legend bar!)
function note(x, y, w, ln) {
  const h = ln.length * 19 + 18;
  const f = 11;
  let out = `<g><path d="M${x},${y} H${x + w - f} L${x + w},${y + f} V${y + h} H${x} Z" fill="#FFFFFF" stroke="${C.noteBorder}" stroke-width="1.25"/>
  <path d="M${x + w - f},${y} V${y + f} H${x + w}" fill="none" stroke="${C.noteBorder}" stroke-width="1.25"/>`;
  ln.forEach((t, i) => { out += `<text x="${x + 12}" y="${y + 22 + i * 19}" fill="${C.sub}" font-size="12">${esc(t)}</text>`; });
  return out + '</g>';
}
const notes = note(rx, 896, rw, [
  'Zero-Trust Identity Gate:',
  'user_id comes ONLY from',
  'verified RS256 JWKS token.',
  'No direct DB/ES access.'
]);

// ---------------- EXTERNAL LLM ----------------
comp('llm', {
  x: 1966, y: 74, w: 362, title: 'Google Gemini API', stereo: '«external system»',
  body: ['Multimodal Vision + Tool Calling', 'model: gemini-flash-lite-latest'], stroke: C.sub
});

// ---------------- 5. SHARED SERVICE CLIENTS & DOMAIN MICROSERVICES ----------------
comp('hub', {
  x: 1866, y: 404, w: 204, title: 'RmqClientService', stereo: '«service-clients»',
  body: ['gRPC first', 'Circuit Breaker', '(5 fail / 15s)', 'RMQ fallback', 'W3C traceparent'],
  fill: '#F1F5F9'
});
const sx = 2124;
const sw = 204;
comp('s_cat', { x: sx, y: 288, w: sw, title: 'catalog (:50053)', body: ['ES + Postgres', 'search, compare'] });
comp('s_inv', { x: sx, y: 444, w: sw, title: 'inventory (:50054)', body: ['Live stock RPC', 'availability.get'] });
comp('s_pro', { x: sx, y: 600, w: sw, title: 'promotion (:50057)', body: ['ACTIVE coupons', 'sanitised output'] });
comp('s_ord', { x: sx, y: 756, w: sw, title: 'order (:50055)', body: ['order.list/lookup', 'scoped by JWT'] });
comp('s_cus', { x: sx, y: 912, w: sw, title: 'customer (:50052)', body: ['loyalty.balance', 'cart.item.add'] });

// ---------------- SPACIOUS CONNECTIONS ----------------
const R = (id) => P[id].x + P[id].w;
const B = (id) => P[id].y + P[id].h;

// Client internal
poly([[207, B('overlay')], [207, P.assistant.y]]);
lbl(218, 258, 'Ask NikeAI');
poly([[207, B('assistant')], [207, P.cart.y]]);
lbl(218, 534, 'client_actions');
poly([[R('assistant'), 440], [386, 440], [386, 920], [R('cards'), 920]]);
lbl(386, 708, 'cards[]', { anchor: 'middle' });

// Client <-> Kong Edge Gateway (:4300) — WIDE 184px GAP!
poly([[R('assistant'), 330], [P.kong.x, 330]], { color: C.navy, marker: 'a-navy', width: 2.1 });
lbl(452, 316, 'POST /api/v1/ai/chat', { anchor: 'middle', color: C.navy });
poly([[P.kong.x, 404], [R('assistant'), 404]], { dash: '6,5', color: C.sub, marker: 'a-open' });
lbl(452, 426, 'reply, cards[], actions[]', { anchor: 'middle', color: C.sub, size: 11.5, weight: 600 });

// Kong Edge Gateway <-> ai-assistant-service (:4109) — WIDE 140px GAP!
poly([[R('kong'), 330], [P.ctrl.x, 330]], { color: C.navy, marker: 'a-navy', width: 2.1 });
lbl(874, 316, 'Proxy :4109', { anchor: 'middle', color: C.navy });
poly([[P.ctrl.x, 404], [R('kong'), 404]], { dash: '6,5', color: C.sub, marker: 'a-open' });
lbl(874, 426, 'JSON 200', { anchor: 'middle', color: C.sub, size: 11.5, weight: 600 });

// ai-assistant-service internal
poly([[1108, B('ctrl')], [1108, P.svc.y]]);
poly([[1108, B('svc')], [1108, P.gem.y]]);
lbl(1120, 696, 'runAgent(tools)');

// Fallback route (spaciously clear of Kong at x = 862!)
poly([[P.svc.x, 594], [862, 594], [862, 1044], [P.fb.x, 1044]], { dash: '7,5', color: C.fb, marker: 'a-fb' });
lbl(852, 780, '«fallback»', { anchor: 'end', color: C.fb });
lbl(852, 802, 'no key / 429', { anchor: 'end', color: C.fb, size: 11.5, weight: 600 });
lbl(852, 822, '/ timeout', { anchor: 'end', color: C.fb, size: 11.5, weight: 600 });

// ai-assistant-service -> Gemini API (WIDE 44px separation between req x=1312 & res x=1360!)
poly([[R('gem'), 772], [1312, 772], [1312, 122], [P.llm.x, 122]]);
lbl(1640, 108, 'HTTPS REST: generateContent(messages, tools)', { anchor: 'middle' });
poly([[P.llm.x, 174], [1360, 174], [1360, 822], [R('gem'), 822]], { dash: '6,5', color: C.sub, marker: 'a-open' });
lbl(1640, 162, 'functionCall | text', { anchor: 'middle', color: C.sub, weight: 600 });

// ai-assistant-service -> Registry
poly([[R('gem'), 874], [1418, 874]]);
lbl(1346, 862, 'tool calls', { anchor: 'middle' });
poly([[R('fb'), 1044], [1418, 1044]], { color: C.fb, marker: 'a-fb', dash: '7,5' });
lbl(1346, 1032, 'tool calls', { anchor: 'middle', color: C.fb });

// Registry -> hub (read) & write
poly([[R('read'), 454], [P.hub.x, 454]]);
lbl(1798, 442, '«read»', { anchor: 'middle' });

poly([[R('write'), 734], [1926, 734], [1926, B('hub')]], { color: C.navy, marker: 'a-navy', width: 2.8 });
lbl(1798, 722, '«write»', { anchor: 'middle', color: C.navy });

// Hub -> services bus (read)
poly([[R('hub'), 496], [2098, 496]], { noHead: true });
poly([[2098, 344], [2098, 954]], { noHead: true });
[344, 500, 656, 812, 954].forEach((yy) => poly([[2098, yy], [sx, yy]]));

// Hub -> Customer Service (write)
poly([[2016, B('hub')], [2016, 1012], [sx, 1012]], { color: C.navy, marker: 'a-navy', width: 2.8 });
lbl(2028, 1000, 'cart.item.add.v1', { color: C.navy, size: 11.5 });

// ---------------- FRAME ----------------
const title = 'cmp  Agentic NikeAI Shopping Concierge — Kong Edge, ai-assistant-service (:4109), Gemini Vision & 9 Tools';
const tabW = 868;
const frame = `<g>
  <rect x="${FM}" y="${FM}" width="${W - FM * 2}" height="${H - FM * 2}" fill="none" stroke="${C.dark}" stroke-width="1.6"/>
  <polygon points="${FM},${FM} ${FM + tabW},${FM} ${FM + tabW},${FM + 23} ${FM + tabW - 10},${FM + 32} ${FM},${FM + 32}" fill="#FFFFFF" stroke="${C.dark}" stroke-width="1.6"/>
  <text x="${FM + 14}" y="${FM + 21.5}" fill="${C.ink}" font-size="13.5" font-weight="700">${esc(title)}</text>
</g>`;

const mk = (id, fill, extra = '') => `<marker id="${id}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto">${extra || `<path d="M 0 1 L 10 5 L 0 9 z" fill="${fill}"/>`}</marker>`;
const openHead = (col) => `<path d="M 1 1 L 9 5 L 1 9" fill="none" stroke="${col}" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>`;

const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="Helvetica Neue, Inter, Arial, sans-serif">
<defs>
  ${mk('a-dark', C.dark)}
  ${mk('a-navy', C.navy)}
  ${mk('a-fb', C.fb)}
  ${mk('a-open', C.sub, openHead(C.sub))}
</defs>
<rect width="${W}" height="${H}" fill="#FFFFFF"/>
${frame}
${layers}
${comps}
${lines}
${notes}
${labels}
</svg>
`;

writeFileSync(svgPath, svg, 'utf8');
execSync(`/opt/homebrew/bin/rsvg-convert -z 1.75 "${svgPath}" -o "${pngPath}"`);
console.log('Rendered Fig 4 v3 (No Legend, Large Typography):', pngPath);
