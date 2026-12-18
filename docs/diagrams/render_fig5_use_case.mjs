import { writeFileSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const svgPath = resolve(__dirname, 'fig5_use_case.svg');
const pngPath = resolve(__dirname, 'fig5_use_case.png');

const W = 2060;
const H = 1860;
const FM = 18;

const C = {
  ink: '#0F172A',
  sub: '#334155',
  muted: '#475569',
  dark: '#1E293B',
  navy: '#1E3A5F',
  bandBorder: '#CBD5E1',
  bandAlt: '#F8FAFC',
  ovalFill: '#FFFFFF',
  extFill: '#F8FAFC',
  noteBorder: '#94A3B8',
  busGhn: '#0F172A',
  busStripe: '#1E3A5F',
  busSmtp: '#475569'
};

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

let bgLayer = '';
let lineLayer = '';
let nodeLayer = '';
let labelLayer = '';

// ---------------- HELPERS (100% SVG 1.1 compatible: no paint-order, no tspan dx) ----------------
function stickman(cx, cy, lines, id) {
  let g = `<g id="${id}">
    <circle cx="${cx}" cy="${cy - 34}" r="13.5" fill="#FFFFFF" stroke="${C.dark}" stroke-width="2"/>
    <line x1="${cx}" y1="${cy - 20.5}" x2="${cx}" y2="${cy + 9}" stroke="${C.dark}" stroke-width="2"/>
    <line x1="${cx - 21}" y1="${cy - 9}" x2="${cx + 21}" y2="${cy - 9}" stroke="${C.dark}" stroke-width="2" stroke-linecap="round"/>
    <line x1="${cx}" y1="${cy + 9}" x2="${cx - 17}" y2="${cy + 31}" stroke="${C.dark}" stroke-width="2" stroke-linecap="round"/>
    <line x1="${cx}" y1="${cy + 9}" x2="${cx + 17}" y2="${cy + 31}" stroke="${C.dark}" stroke-width="2" stroke-linecap="round"/>`;
  lines.forEach((ln, i) => {
    g += `<text x="${cx}" y="${cy + 53 + i * 19}" text-anchor="middle" fill="${C.ink}" font-size="15" font-weight="700">${esc(ln)}</text>`;
  });
  g += `</g>`;
  nodeLayer += g;
}

function extActor(x, cy, w, h, title, sub = '', stroke = C.dark) {
  const y = cy - h / 2;
  let g = `<g>
    <rect x="${x}" y="${y}" width="${w}" height="${h}" rx="4" fill="${C.extFill}" stroke="${stroke}" stroke-width="1.8"/>
    <text x="${x + w / 2}" y="${y + 21}" text-anchor="middle" fill="${C.sub}" font-size="11.8">«actor»</text>
    <text x="${x + w / 2}" y="${y + 43}" text-anchor="middle" fill="${C.ink}" font-size="14.5" font-weight="700">${esc(title)}</text>`;
  if (sub) {
    g += `<text x="${x + w / 2}" y="${y + 61}" text-anchor="middle" fill="${C.muted}" font-size="11.5">${esc(sub)}</text>`;
  }
  g += `</g>`;
  nodeLayer += g;
}

const UC = {};
function useCase(id, cx, cy, rx, ry, code, title, line2 = '') {
  UC[id] = { cx, cy, rx, ry, left: cx - rx, right: cx + rx, top: cy - ry, bottom: cy + ry };
  let g = `<g id="${id}">
    <ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" fill="${C.ovalFill}" stroke="${C.dark}" stroke-width="1.65"/>`;
  if (!line2) {
    g += `<text x="${cx}" y="${cy + 5}" text-anchor="middle" fill="${C.ink}" font-size="13.6" font-weight="600">${esc(code)}: ${esc(title)}</text>`;
  } else {
    g += `<text x="${cx}" y="${cy - 4}" text-anchor="middle" fill="${C.ink}" font-size="13.2" font-weight="600">${esc(code)}: ${esc(title)}</text>
          <text x="${cx}" y="${cy + 14}" text-anchor="middle" fill="${C.ink}" font-size="13.2" font-weight="600">${esc(line2)}</text>`;
  }
  g += `</g>`;
  nodeLayer += g;
}

const ellX = (u, dy, side = 1) => Math.round(u.cx + side * u.rx * Math.sqrt(Math.max(0, 1 - (dy / u.ry) ** 2)));

function assoc(points, { color = C.dark, width = 1.65 } = {}) {
  const d = points.map((p, i) => `${i === 0 ? 'M' : 'L'}${p[0]},${p[1]}`).join(' ');
  lineLayer += `<path d="${d}" fill="none" stroke="${color}" stroke-width="${width}" stroke-linejoin="round"/>`;
}

function dot(x, y, color = C.dark) {
  lineLayer += `<circle cx="${x}" cy="${y}" r="3.4" fill="${color}"/>`;
}

// SVG 1.1 safe label pill (solid white rect behind text, never relies on paint-order)
function labelPill(x, y, lines, { color = C.navy, size = 12.2, weight = 700 } = {}) {
  const maxLen = Math.max(...lines.map((l) => l.length));
  const pw = Math.round(maxLen * size * 0.56 + 16);
  const ph = lines.length * 16 + 8;
  const rx = Math.round(x - pw / 2);
  const ry = Math.round(y - ph / 2);
  let g = `<g><rect x="${rx}" y="${ry}" width="${pw}" height="${ph}" rx="3" fill="#FFFFFF"/>`;
  lines.forEach((ln, i) => {
    const ty = ry + 15 + i * 16;
    const isCond = ln.startsWith('[');
    g += `<text x="${x}" y="${ty}" text-anchor="middle" fill="${isCond ? C.sub : color}" font-size="${isCond ? size - 1 : size}" font-weight="${isCond ? 600 : weight}">${esc(ln)}</text>`;
  });
  g += `</g>`;
  labelLayer += g;
}

function dep(points, labelLines, lx, ly, { color = C.navy } = {}) {
  const d = points.map((p, i) => `${i === 0 ? 'M' : 'L'}${p[0]},${p[1]}`).join(' ');
  lineLayer += `<path d="${d}" fill="none" stroke="${color}" stroke-width="1.65" stroke-dasharray="7,5" marker-end="url(#a-open)" stroke-linejoin="round"/>`;
  labelPill(lx, ly, Array.isArray(labelLines) ? labelLines : [labelLines], { color });
}

function gen(points) {
  const d = points.map((p, i) => `${i === 0 ? 'M' : 'L'}${p[0]},${p[1]}`).join(' ');
  lineLayer += `<path d="${d}" fill="none" stroke="${C.dark}" stroke-width="2" marker-end="url(#a-gen)" stroke-linejoin="round"/>`;
}

// ---------------- SYSTEM BOUNDARY & 4 SPACIOUS BANDS ----------------
const SB = { x: 325, y: 74, w: 1215, h: 1730 };
bgLayer += `<rect x="${SB.x}" y="${SB.y}" width="${SB.w}" height="${SB.h}" rx="4" fill="#FFFFFF" stroke="${C.dark}" stroke-width="2"/>`;
bgLayer += `<text x="${SB.x + SB.w / 2}" y="${SB.y + 30}" text-anchor="middle" fill="${C.ink}" font-size="17.5" font-weight="700">Nike Digital Commerce &amp; OMS Platform</text>`;

const bands = [
  { y: 118, h: 376, fill: C.bandAlt, title: 'Authentication, Discovery & Cart' },
  { y: 494, h: 422, fill: '#FFFFFF', title: 'Checkout & Payment Core' },
  { y: 916, h: 374, fill: C.bandAlt, title: 'Member Services' },
  { y: 1290, h: 500, fill: '#FFFFFF', title: 'Operations & Administration' }
];
bands.forEach((b) => {
  bgLayer += `<rect x="${SB.x + 2}" y="${b.y}" width="${SB.w - 4}" height="${b.h}" fill="${b.fill}" stroke="${C.bandBorder}" stroke-width="1.1"/>`;
  bgLayer += `<text x="${SB.x + 20}" y="${b.y + 24}" fill="${C.muted}" font-size="13" font-weight="700">${esc(b.title)}</text>`;
});

// ---------------- LEFT ACTORS (PRIMARY HUMAN ACTORS) ----------------
const AX = 148;
stickman(AX, 375, ['Guest', 'Customer'], 'actor_guest');
stickman(AX, 1085, ['Registered', 'Member'], 'actor_member');
stickman(AX, 1525, ['Operations', 'Admin'], 'actor_admin');

// Generalization: Registered Member ---▷ Guest Customer
gen([[AX, 1024], [AX, 464]]);

// ---------------- USE CASES (LARGER, ULTRA-CLEAR, UNIFORM RX/RY) ----------------
const CX1 = 640;
const CX2 = 1280;
const RX = 212;
const RY = 27;

// Band 1: Authentication, Discovery & Cart (spacing 68px -> 14px breathing room!)
useCase('uc01', CX1, 174, RX, RY, 'UC-01', 'Authenticate (Sign In / Register)');
useCase('uc02', CX1, 242, RX, RY, 'UC-02', 'Browse & Search Catalog');
useCase('uc03', CX1, 310, RX, RY, 'UC-03', 'Consult Agentic NikeAI Concierge');
useCase('uc04', CX2, 382, RX, RY, 'UC-04', 'Add Item via NikeAI');
useCase('uc05', CX1, 382, RX, RY, 'UC-05', 'Manage Shopping Cart');
useCase('uc06', CX1, 452, RX, RY, 'UC-06', 'Track Order & Request RMA');

// Band 2: Checkout & Payment Core (spacious 76px vertical steps on right column!)
useCase('uc07', CX1, 692, RX, 34, 'UC-07', 'Place Checkout Order');
useCase('uc08', CX2, 550, RX, RY, 'UC-08', 'Reserve Inventory');
useCase('uc09', CX2, 624, RX, RY, 'UC-09', 'Quote Shipping Fee');
useCase('uc10', CX2, 698, RX, RY, 'UC-10', 'Process Payment');
useCase('uc11', CX2, 772, RX, RY, 'UC-11', 'Apply Coupon Code');
useCase('uc12', CX2, 852, RX, RY, 'UC-12', 'Finalize Async Payment (Webhook)');

// Band 3: Member Services (spacing 68px)
useCase('uc13', CX1, 976, RX, RY, 'UC-13', 'Redeem Loyalty Points');
useCase('uc14', CX1, 1044, RX, RY, 'UC-14', 'View Loyalty Wallet');
useCase('uc15', CX1, 1112, RX, RY, 'UC-15', 'View Order History');
useCase('uc16', CX1, 1180, RX, RY, 'UC-16', 'Manage Profile, Addresses', '& Wishlist');
useCase('uc17', CX1, 1248, RX, RY, 'UC-17', 'Submit Verified Product Review');

// Band 4: Operations & Administration (spacing 66px)
useCase('uc18', CX1, 1348, RX, RY, 'UC-18', 'Dispatch & Fulfill Shipments');
useCase('uc19', CX1, 1414, RX, RY, 'UC-19', 'Process & Settle RMA Returns');
useCase('uc20', CX1, 1480, RX, RY, 'UC-20', 'Manage Product Catalog');
useCase('uc21', CX1, 1546, RX, RY, 'UC-21', 'Adjust Inventory Stock');
useCase('uc22', CX1, 1612, RX, RY, 'UC-22', 'Manage Promotions & Loyalty Rules');
useCase('uc23', CX1, 1678, RX, RY, 'UC-23', 'Moderate Product Reviews');
useCase('uc24', CX1, 1744, RX, RY, 'UC-24', 'View Operations Analytics');

// ---------------- RIGHT ACTORS (5 EXTERNAL SYSTEMS, WIDE SPACING) ----------------
const EX = 1720;
const EW = 295;
const EH = 74;
extActor(EX, 174, EW, EH, 'Firebase Auth', 'Identity & OAuth Verification');
extActor(EX, 310, EW, EH, 'Google Gemini API', 'Function Calling LLM');
extActor(EX, 634, EW, EH, 'GHN Shipping Carrier', 'Shipping Quotes & Dispatch', C.busGhn);
extActor(EX, 756, EW, EH, 'Stripe Payment Gateway', 'Checkout, Webhooks & Refunds', C.busStripe);
extActor(EX, 902, EW, EH, 'SMTP Mail Server', 'Order & RMA Notifications', C.busSmtp);

// ---------------- LEFT ACTOR ASSOCIATIONS (HEADLESS SOLID LINES) ----------------
['uc01', 'uc02', 'uc03', 'uc05', 'uc06', 'uc07'].forEach((id) => {
  assoc([[AX + 26, 366], [UC[id].left, UC[id].cy]]);
});

['uc13', 'uc14', 'uc15', 'uc16', 'uc17'].forEach((id) => {
  assoc([[AX + 26, 1076], [UC[id].left, UC[id].cy]]);
});

['uc18', 'uc19', 'uc20', 'uc21', 'uc22', 'uc23', 'uc24'].forEach((id) => {
  assoc([[AX + 26, 1516], [UC[id].left, UC[id].cy]]);
});

// Operations Admin -> UC-01 Authenticate via dedicated outer-left lane (x = 58, 0 crossings!)
assoc([[AX - 26, 1516], [58, 1516], [58, 174], [UC.uc01.left, 174]]);

// ---------------- «include» & «extend» RELATIONSHIPS (SUPER SPACIOUS!) ----------------
// 1) UC-04 Add Item via NikeAI --- «extend» [variant confirmed] ---> UC-03 Consult Agentic NikeAI Concierge
// Goes UP from top-left of UC-04 cleanly below the UC-03 -> Gemini horizontal line!
dep(
  [[UC.uc04.cx - 95, UC.uc04.top + 3], [UC.uc04.cx - 95, 325], [ellX(UC.uc03, 15, 1), 325]],
  ['«extend»', '[variant confirmed]'], 965, 342
);
// 2) UC-04 Add Item via NikeAI --- «include» ---> UC-05 Manage Shopping Cart (dead-level straight line!)
dep(
  [[UC.uc04.left, UC.uc04.cy], [UC.uc05.right, UC.uc05.cy]],
  ['«include»'], 965, 392
);

// 3) UC-07 Place Checkout Order --- «include» ---> UC-08 Reserve Inventory
dep(
  [[ellX(UC.uc07, -24, 1), UC.uc07.cy - 24], [910, UC.uc08.cy], [UC.uc08.left, UC.uc08.cy]],
  ['«include»'], 975, 550
);
// 4) UC-07 Place Checkout Order --- «include» ---> UC-09 Quote Shipping Fee
dep(
  [[ellX(UC.uc07, -12, 1), UC.uc07.cy - 12], [910, UC.uc09.cy], [UC.uc09.left, UC.uc09.cy]],
  ['«include»'], 975, 624
);
// 5) UC-07 Place Checkout Order --- «include» ---> UC-10 Process Payment
dep(
  [[UC.uc07.right, UC.uc07.cy + 4], [UC.uc10.left, UC.uc10.cy]],
  ['«include»'], 975, 698
);
// 6) UC-11 Apply Coupon Code --- «extend» [coupon provided] ---> UC-07 Place Checkout Order
dep(
  [[UC.uc11.left, UC.uc11.cy], [910, UC.uc11.cy], [ellX(UC.uc07, 16, 1), UC.uc07.cy + 16]],
  ['«extend»', '[coupon provided]'], 975, 772
);
// 7) UC-13 Redeem Loyalty Points --- «extend» [member & points > 0] ---> UC-07 Place Checkout Order (straight up!)
dep(
  [[UC.uc13.cx, UC.uc13.top], [UC.uc07.cx, UC.uc07.bottom]],
  ['«extend»', '[member & points > 0]'], UC.uc07.cx, 836
);

// ---------------- RIGHT EXTERNAL ACTOR ASSOCIATIONS (WIDE 44px BUS SPACING!) ----------------
// 1) UC-01 -> Firebase Auth (straight horizontal, 0 crossings)
assoc([[UC.uc01.right, UC.uc01.cy], [EX, 174]]);

// 2) UC-03 -> Google Gemini API (straight horizontal, completely clear of UC-04!)
assoc([[UC.uc03.right, UC.uc03.cy], [EX, 310]]);

// 3) GHN Shipping Carrier (outer lane x = 1666)
assoc([[UC.uc09.right, UC.uc09.cy], [EX, 624]], { color: C.busGhn, width: 1.75 });
assoc([[UC.uc18.right, UC.uc18.cy], [1666, UC.uc18.cy], [1666, 646], [EX, 646]], { color: C.busGhn, width: 1.75 });

// 4) Stripe Payment Gateway (middle lane x = 1620, distinct navy + junction dot)
assoc([[UC.uc10.right, UC.uc10.cy], [1585, UC.uc10.cy], [1585, 742], [EX, 742]], { color: C.busStripe, width: 1.75 });
assoc([[UC.uc12.right, UC.uc12.cy], [1585, UC.uc12.cy], [1585, 742]], { color: C.busStripe, width: 1.75 });
dot(1585, 742, C.busStripe);
assoc([[UC.uc19.right, UC.uc19.cy - 8], [1624, UC.uc19.cy - 8], [1624, 770], [EX, 770]], { color: C.busStripe, width: 1.75 });

// 5) SMTP Mail Server (inner lane x = 1574, slate tone)
assoc([[ellX(UC.uc07, 26, 1), UC.uc07.cy + 26], [890, 894], [EX, 894]], { color: C.busSmtp, width: 1.65 });
assoc([[UC.uc19.right, UC.uc19.cy + 10], [1574, UC.uc19.cy + 10], [1574, 914], [EX, 914]], { color: C.busSmtp, width: 1.65 });

// ---------------- UML NOTE ----------------
function note(x, y, w, lines) {
  const h = lines.length * 20 + 20;
  const f = 12;
  let out = `<g>
    <path d="M${x},${y} H${x + w - f} L${x + w},${y + f} V${y + h} H${x} Z" fill="#FFFFFF" stroke="${C.noteBorder}" stroke-width="1.3"/>
    <path d="M${x + w - f},${y} V${y + f} H${x + w}" fill="none" stroke="${C.noteBorder}" stroke-width="1.3"/>`;
  lines.forEach((t, i) => {
    out += `<text x="${x + 14}" y="${y + 24 + i * 20}" fill="${C.sub}" font-size="12.5">${esc(t)}</text>`;
  });
  return out + '</g>';
}

nodeLayer += note(955, 1025, 550, [
  'Modeling Conventions & Access Scope:',
  '• Registered Member inherits all Guest Customer use cases (▷).',
  '• "Manage ..." use cases represent aggregated CRUD per domain.',
  '• Access control covers Guest, Registered Member, and',
  '  Operations Admin (single admin role in current scope).',
  '• Async Stripe webhook settlement (UC-12) aligns with Fig. 2.'
]);

// ---------------- OUTER UML FRAME ----------------
const title = 'uc  System Use Cases';
const tabW = 240;
const frame = `<g>
  <rect x="${FM}" y="${FM}" width="${W - FM * 2}" height="${H - FM * 2}" fill="none" stroke="${C.dark}" stroke-width="1.6"/>
  <polygon points="${FM},${FM} ${FM + tabW},${FM} ${FM + tabW},${FM + 22} ${FM + tabW - 10},${FM + 30} ${FM},${FM + 30}" fill="#FFFFFF" stroke="${C.dark}" stroke-width="1.6"/>
  <text x="${FM + 14}" y="${FM + 20}" fill="${C.ink}" font-size="13.5" font-weight="700">${esc(title)}</text>
</g>`;

const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="Helvetica Neue, Inter, Arial, sans-serif">
<defs>
  <marker id="a-open" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="9" markerHeight="9" orient="auto">
    <path d="M 1 1 L 9 5 L 1 9" fill="none" stroke="${C.navy}" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>
  </marker>
  <marker id="a-gen" viewBox="0 0 14 14" refX="12" refY="7" markerWidth="12" markerHeight="12" orient="auto">
    <path d="M 1 1.5 L 12.5 7 L 1 12.5 Z" fill="#FFFFFF" stroke="${C.dark}" stroke-width="1.6" stroke-linejoin="round"/>
  </marker>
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
execSync(`/opt/homebrew/bin/rsvg-convert -z 1.7 "${svgPath}" -o "${pngPath}"`);
console.log('Rendered Fig 5 v3:', pngPath);
