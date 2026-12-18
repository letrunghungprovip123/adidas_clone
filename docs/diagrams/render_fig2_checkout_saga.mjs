import { writeFileSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const svgPath = resolve(__dirname, 'fig2_checkout_saga.svg');
const pngPath = resolve(__dirname, 'fig2_checkout_saga.png');

const W = 1860;
const FRAME_M = 18;
const PAD_X = 124;
const TOP_Y = 58;
const HEAD_H = 52;
const LIFE_TOP = TOP_Y + HEAD_H;
const BOX_W = 160;

// Minimalist monochrome UML 2.5 palette (100% readable in grayscale print)
const C = {
  ink: '#111827',
  sub: '#475569',
  muted: '#64748B',
  border: '#CBD5E1',
  dark: '#1E293B',
  navy: '#1E3A5F',
  frameBg: '#F8FAFC',
  altLine: '#64748B',
  async: '#92400E',
  asyncLine: '#B45309',
  comp: '#7F1D1D',
  compLine: '#991B1B',
  actFill: '#F1F5F9',
  actStroke: '#334155',
  noteBg: '#FFFFFF',
  noteBorder: '#94A3B8'
};

const esc = (s) =>
  String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');

const lifelines = [
  { id: 'cust', label: 'Customer', sub: 'Guest / Member', actor: true },
  { id: 'gw', label: 'Storefront BFF', sub: ':4301 (via Kong :4300)', actor: false },
  { id: 'ord', label: 'Order Service', sub: 'Saga Orchestrator', primary: true },
  { id: 'inv', label: 'Inventory Service', sub: 'Stock Holds' },
  { id: 'pro', label: 'Promotion Service', sub: 'Coupon Holds' },
  { id: 'cus', label: 'Customer Service', sub: 'Loyalty Holds' },
  { id: 'pay', label: 'Payment Service', sub: 'COD / Stripe' },
  { id: 'rmq', label: 'RabbitMQ', sub: 'Event Broker' }
];

const N = lifelines.length;
const COL_STEP = (W - PAD_X * 2) / (N - 1);
const cx = (idx) => Math.round(PAD_X + idx * COL_STEP);
const idxOf = (id) => lifelines.findIndex((l) => l.id === id);

function drawStickman(x, y, label, sub) {
  const headY = y + 9;
  return `
  <g>
    <circle cx="${x}" cy="${headY}" r="7.5" fill="#FFFFFF" stroke="${C.dark}" stroke-width="1.6"/>
    <line x1="${x}" y1="${headY + 7.5}" x2="${x}" y2="${headY + 23}" stroke="${C.dark}" stroke-width="1.6"/>
    <line x1="${x - 11}" y1="${headY + 13}" x2="${x + 11}" y2="${headY + 13}" stroke="${C.dark}" stroke-width="1.6"/>
    <line x1="${x}" y1="${headY + 23}" x2="${x - 9}" y2="${headY + 34}" stroke="${C.dark}" stroke-width="1.6"/>
    <line x1="${x}" y1="${headY + 23}" x2="${x + 9}" y2="${headY + 34}" stroke="${C.dark}" stroke-width="1.6"/>
    <text x="${x}" y="${y + 52}" text-anchor="middle" fill="${C.ink}" font-size="12" font-weight="700">${esc(label)}</text>
    <text x="${x}" y="${y + 65}" text-anchor="middle" fill="${C.muted}" font-size="10">${esc(sub)}</text>
  </g>`;
}

function drawParticipantBox(x, y, label, sub, primary = false) {
  const bx = x - BOX_W / 2;
  const fill = primary ? C.navy : '#FFFFFF';
  const stroke = primary ? C.navy : C.dark;
  const tColor = primary ? '#FFFFFF' : C.ink;
  const sColor = primary ? '#CBD5E1' : C.muted;
  return `
  <g>
    <rect x="${bx}" y="${y}" width="${BOX_W}" height="${HEAD_H}" rx="4" fill="${fill}" stroke="${stroke}" stroke-width="1.5"/>
    <text x="${x}" y="${y + 22}" text-anchor="middle" fill="${tColor}" font-size="12" font-weight="700">${esc(label)}</text>
    <text x="${x}" y="${y + 39}" text-anchor="middle" fill="${sColor}" font-size="10.2">${esc(sub)}</text>
  </g>`;
}

function drawActivation(colId, y1, y2) {
  const x = cx(idxOf(colId)) - 5;
  return `<rect x="${x}" y="${y1}" width="10" height="${Math.max(12, y2 - y1)}" fill="${C.actFill}" stroke="${C.actStroke}" stroke-width="1.2"/>`;
}

function drawArrow({ from, to, y, label, kind = 'sync', align = 'auto' }) {
  const i1 = idxOf(from);
  const i2 = idxOf(to);
  const x1Raw = cx(i1);
  const x2Raw = cx(i2);
  const dir = x2Raw >= x1Raw ? 1 : -1;
  const x1 = x1Raw + dir * 6;
  const x2 = x2Raw - dir * 7;

  let stroke = C.dark;
  let dash = '';
  let marker = 'url(#uml-sync)';
  let textColor = C.ink;

  if (kind === 'return') {
    stroke = C.sub;
    dash = '5,4';
    marker = 'url(#uml-open-sub)';
    textColor = C.sub;
  } else if (kind === 'async') {
    stroke = C.asyncLine;
    marker = 'url(#uml-open-amber)';
    textColor = C.async;
  } else if (kind === 'comp') {
    // E07 FIX: Compensation request uses SOLID line + filled arrowhead (not dashed!)
    stroke = C.compLine;
    marker = 'url(#uml-comp)';
    textColor = C.comp;
  } else if (kind === 'comp-return') {
    stroke = C.compLine;
    dash = '5,4';
    marker = 'url(#uml-open-comp)';
    textColor = C.comp;
  }

  const span = Math.abs(i2 - i1);
  let textX;
  let anchor;
  if (align === 'start') {
    textX = dir > 0 ? x1 + 12 : x2 + 12;
    anchor = 'start';
  } else if (span === 1) {
    textX = (x1 + x2) / 2;
    anchor = 'middle';
  } else {
    textX = dir > 0 ? x1 + 14 : x1 - 14;
    anchor = dir > 0 ? 'start' : 'end';
  }

  const halo = `stroke="#FFFFFF" stroke-width="4.5" paint-order="stroke" stroke-linejoin="round"`;
  return `<g>
    <line x1="${x1}" y1="${y}" x2="${x2}" y2="${y}" stroke="${stroke}" stroke-width="1.5" ${dash ? `stroke-dasharray="${dash}"` : ''} marker-end="${marker}"/>
    <text x="${textX}" y="${y - 7}" text-anchor="${anchor}" fill="${textColor}" font-size="11" font-weight="${kind.includes('return') ? '500' : '600'}" ${halo}>${esc(label)}</text>
  </g>`;
}

function drawSelfCall({ at, y, h = 26, label, color = C.ink }) {
  const x = cx(idxOf(at)) + 6;
  const loopW = 30;
  const halo = `stroke="#FFFFFF" stroke-width="4.5" paint-order="stroke" stroke-linejoin="round"`;
  return `
  <g>
    <path d="M${x},${y} H${x + loopW} V${y + h} H${x + 2}" fill="none" stroke="${color}" stroke-width="1.45" marker-end="${color === C.comp ? 'url(#uml-comp)' : 'url(#uml-sync)'}"/>
    <text x="${x + loopW + 10}" y="${y + h / 2 + 4}" text-anchor="start" fill="${color}" font-size="11" font-weight="600" ${halo}>${esc(label)}</text>
  </g>`;
}

function drawUmlNote({ x, y, w, lines }) {
  const lineH = 15;
  const h = lines.length * lineH + 14;
  const fold = 10;
  let out = `<g>`;
  out += `<path d="M${x},${y} H${x + w - fold} L${x + w},${y + fold} V${y + h} H${x} Z" fill="${C.noteBg}" stroke="${C.noteBorder}" stroke-width="1.15"/>`;
  out += `<path d="M${x + w - fold},${y} V${y + fold} H${x + w}" fill="none" stroke="${C.noteBorder}" stroke-width="1.15"/>`;
  lines.forEach((ln, idx) => {
    out += `<text x="${x + 9}" y="${y + 18 + idx * lineH}" fill="${C.sub}" font-size="10">${esc(ln)}</text>`;
  });
  out += `</g>`;
  return out;
}

function drawFragmentBox({ x, y, w, h, kind, dividers = [], strokeColor = C.altLine, bgOpacity = 0.42 }) {
  const tabW = kind.length * 8.5 + 22;
  const tabH = 21;
  let out = `<g>`;
  out += `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${C.frameBg}" fill-opacity="${bgOpacity}" stroke="${strokeColor}" stroke-width="1.2"/>`;
  out += `<polygon points="${x},${y} ${x + tabW},${y} ${x + tabW},${y + tabH - 6} ${x + tabW - 7},${y + tabH} ${x},${y + tabH}" fill="#FFFFFF" stroke="${strokeColor}" stroke-width="1.2"/>`;
  out += `<text x="${x + 9}" y="${y + 14.5}" fill="${C.ink}" font-size="10.8" font-weight="700">${esc(kind)}</text>`;
  for (const dy of dividers) {
    out += `<line x1="${x}" y1="${dy}" x2="${x + w}" y2="${dy}" stroke="${strokeColor}" stroke-width="1.2" stroke-dasharray="6,4"/>`;
  }
  out += `</g>`;
  return out;
}

function drawGuardLabel({ x, y, text, color = C.sub }) {
  const halo = `stroke="#FFFFFF" stroke-width="5" paint-order="stroke" stroke-linejoin="round"`;
  return `<text x="${x}" y="${y}" fill="${color}" font-size="10.8" font-weight="600" ${halo}>[${esc(text)}]</text>`;
}

// ======================= VERTICAL TIMELINE =======================
// 1. Entry
const y1 = 152; // Customer -> GW
const y2 = 190; // GW -> Ord

// 2. Inventory Hold + Break on failure
const y3 = 232; // Ord -> Inv
const y4 = 266; // Inv --> Ord
const brkInvY = 286;
const yBrk1 = 326; // Ord --> GW
const yBrk2 = 360; // GW --> Cust
const brkInvH = 92;

// 3. Optional Promotion & Loyalty Holds
const optPromoY = 396;
const y5 = 438;
const y6 = 472;
const optPromoH = 92;

const optLoyY = 504;
const y7 = 546;
const y8 = 580;
const optLoyH = 92;

// 4. Outer ALT: All holds succeeded vs Promotion/Loyalty Hold Failed (E02 fix!)
const outerAltY = 612;

// 4A. Holds succeeded -> Persist PENDING_PAYMENT -> Create PaymentIntent -> Reply BEFORE inner alt (E03 fix!)
const y9 = 648; // self: Persist order (PENDING_PAYMENT)
const y10 = 706; // Ord -> Pay: payment.intent.create.v1
const y11 = 740; // Pay --> Ord: payment_status (SUCCEEDED | REQUIRES_ACTION | error)

// 5. Inner ALT: Payment Result (COD SUCCEEDED vs STRIPE REQUIRES_ACTION vs Payment Failed) (E05 + E06 fix!)
const payAltY = 762;

// Branch 1: COD SUCCEEDED
const y12 = 798; // self: Update order -> FINALIZING
const y13 = 852; // 8a commit inv
const y14 = 882; // inv reply
const optCommitProY = 898;
const y15 = 936; // 8b commit promo
const y16 = 966; // promo reply
const optCommitProH = 82;
const optCommitLoyY = 992;
const y17 = 1030; // 8c commit loy
const y18 = 1060; // loy reply
const optCommitLoyH = 82;
const y19 = 1094; // self: Update order -> CONFIRMED (COMPLETED)
const y20 = 1146; // 9. <<async>> Outbox order.confirmed.v1
const y21 = 1184; // Ord --> GW: CONFIRMED (E01 fix!)
const y22 = 1218; // GW --> Cust: 201 Created (CONFIRMED)

// Branch 2: STRIPE REQUIRES_ACTION
const payDivStripeY = 1244;
const y23 = 1286; // Ord --> GW: PENDING_PAYMENT + client_secret
const y24 = 1320; // GW --> Cust: 201 Created (PENDING_PAYMENT)
const stripeNoteY = 1334;

// Branch 3: Payment Intent Failed -> Compensation + CANCELLED
const payDivFailY = 1388;
const optCompLoyY = 1418;
const y25 = 1456; // C1 <<compensation>> loy release (SOLID!)
const y26 = 1486; // reply
const optCompLoyH = 82;
const optCompProY = 1512;
const y27 = 1550; // C2 <<compensation>> promo release (SOLID!)
const y28 = 1580; // reply
const optCompProH = 82;
const y29 = 1618; // C3 <<compensation>> inv release (SOLID!)
const y30 = 1648; // reply
const y31 = 1674; // self: Update order -> CANCELLED (COMPENSATED)
const y32 = 1724; // <<async>> order.cancelled.v1
const y33 = 1760; // Ord --> GW: error
const y34 = 1794; // GW --> Cust: 422 / 502 Error
const payAltH = 1814 - payAltY;

// 4B. Outer ALT Else: Promotion or Loyalty Hold Failed (E02 + E04 fix!)
const outerDivFailY = 1834;
const optHoldCompProY = 1864;
const y35 = 1902; // <<compensation>> promo release
const y36 = 1932; // reply
const optHoldCompProH = 82;
const y37 = 1970; // <<compensation>> inv release
const y38 = 2000; // reply
const y39 = 2036; // Ord --> GW: error
const y40 = 2070; // GW --> Cust: 422 Error
const outerAltH = 2094 - outerAltY;

const FOOT_Y = 2126;
const H = FOOT_Y + 84 + FRAME_M;

// Horizontal boundaries for fragments
const custFrameLeft = cx(idxOf('cust')) - 48;
const ordFrameLeft = cx(idxOf('ord')) - 54;
const innerOrdLeft = cx(idxOf('ord')) - 34;
const frameRight = cx(idxOf('rmq')) + 34;
const ordGuardX = cx(idxOf('ord')) + 16;

let fragmentBoxes = '';
// Break after Inventory Hold
fragmentBoxes += drawFragmentBox({
  x: custFrameLeft,
  y: brkInvY,
  w: cx(idxOf('ord')) + 36 - custFrameLeft,
  h: brkInvH,
  kind: 'break',
  strokeColor: C.compLine
});
// Opt Promotion Hold
fragmentBoxes += drawFragmentBox({
  x: ordFrameLeft,
  y: optPromoY,
  w: cx(idxOf('pro')) + 36 - ordFrameLeft,
  h: optPromoH,
  kind: 'opt'
});
// Opt Loyalty Hold
fragmentBoxes += drawFragmentBox({
  x: ordFrameLeft,
  y: optLoyY,
  w: cx(idxOf('cus')) + 36 - ordFrameLeft,
  h: optLoyH,
  kind: 'opt'
});
// Outer ALT (All holds succeeded vs Promotion/Loyalty Hold Failed)
fragmentBoxes += drawFragmentBox({
  x: custFrameLeft,
  y: outerAltY,
  w: frameRight - custFrameLeft,
  h: outerAltH,
  kind: 'alt',
  dividers: [outerDivFailY],
  bgOpacity: 0.25
});
// Inner ALT (Payment result: COD vs STRIPE vs Failed)
fragmentBoxes += drawFragmentBox({
  x: custFrameLeft + 14,
  y: payAltY,
  w: frameRight - 14 - (custFrameLeft + 14),
  h: payAltH,
  kind: 'alt',
  dividers: [payDivStripeY, payDivFailY],
  bgOpacity: 0.35
});
// Opt commits inside COD success
fragmentBoxes += drawFragmentBox({
  x: innerOrdLeft,
  y: optCommitProY,
  w: cx(idxOf('pro')) + 34 - innerOrdLeft,
  h: optCommitProH,
  kind: 'opt'
});
fragmentBoxes += drawFragmentBox({
  x: innerOrdLeft,
  y: optCommitLoyY,
  w: cx(idxOf('cus')) + 34 - innerOrdLeft,
  h: optCommitLoyH,
  kind: 'opt'
});
// Opt compensations inside Payment Failed (E04 fix!)
fragmentBoxes += drawFragmentBox({
  x: innerOrdLeft,
  y: optCompLoyY,
  w: cx(idxOf('cus')) + 34 - innerOrdLeft,
  h: optCompLoyH,
  kind: 'opt',
  strokeColor: C.compLine
});
fragmentBoxes += drawFragmentBox({
  x: innerOrdLeft,
  y: optCompProY,
  w: cx(idxOf('pro')) + 34 - innerOrdLeft,
  h: optCompProH,
  kind: 'opt',
  strokeColor: C.compLine
});
// Opt compensation inside Hold Failed
fragmentBoxes += drawFragmentBox({
  x: innerOrdLeft,
  y: optHoldCompProY,
  w: cx(idxOf('pro')) + 34 - innerOrdLeft,
  h: optHoldCompProH,
  kind: 'opt',
  strokeColor: C.compLine
});

let fragmentLabels = '';
fragmentLabels += drawGuardLabel({ x: cx(idxOf('gw')) + 16, y: brkInvY + 15, text: 'reservation failed (out of stock)', color: C.comp });
fragmentLabels += drawGuardLabel({ x: ordGuardX, y: optPromoY + 15, text: 'coupon_code provided' });
fragmentLabels += drawGuardLabel({ x: ordGuardX, y: optLoyY + 15, text: 'Member & loyalty_points > 0' });
fragmentLabels += drawGuardLabel({ x: ordGuardX, y: outerAltY + 15, text: 'All requested holds succeeded' });
fragmentLabels += drawGuardLabel({ x: ordGuardX, y: payAltY + 15, text: 'COD: payment_status = SUCCEEDED (immediate finalizeOrder)' });
fragmentLabels += drawGuardLabel({ x: ordGuardX, y: optCommitProY + 15, text: 'promotion_hold_id exists' });
fragmentLabels += drawGuardLabel({ x: ordGuardX, y: optCommitLoyY + 15, text: 'loyalty_hold_id exists' });
fragmentLabels += drawGuardLabel({ x: ordGuardX, y: payDivStripeY + 16, text: 'else: STRIPE: payment_status = REQUIRES_ACTION (awaiting async webhook)' });
fragmentLabels += drawGuardLabel({ x: ordGuardX, y: payDivFailY + 16, text: 'else: Payment Intent creation failed — Saga Compensation', color: C.comp });
fragmentLabels += drawGuardLabel({ x: ordGuardX, y: optCompLoyY + 15, text: 'loyalty_hold_id exists', color: C.comp });
fragmentLabels += drawGuardLabel({ x: ordGuardX, y: optCompProY + 15, text: 'promotion_hold_id exists', color: C.comp });
fragmentLabels += drawGuardLabel({ x: ordGuardX, y: outerDivFailY + 16, text: 'else: Promotion or Loyalty hold failed — Saga Compensation', color: C.comp });
fragmentLabels += drawGuardLabel({ x: ordGuardX, y: optHoldCompProY + 15, text: 'promotion_hold_id exists', color: C.comp });

let lifelineLines = '';
lifelines.forEach((l, i) => {
  const x = cx(i);
  const startY = l.actor ? TOP_Y + 70 : LIFE_TOP;
  lifelineLines += `<line x1="${x}" y1="${startY}" x2="${x}" y2="${FOOT_Y}" stroke="${C.border}" stroke-width="1.35" stroke-dasharray="5,5"/>`;
});

let activations = '';
activations += drawActivation('gw', y1, y40);
activations += drawActivation('ord', y2, y39);
activations += drawActivation('inv', y3, y4);
activations += drawActivation('pro', y5, y6);
activations += drawActivation('cus', y7, y8);
activations += drawActivation('pay', y10, y11);
activations += drawActivation('inv', y13, y14);
activations += drawActivation('pro', y15, y16);
activations += drawActivation('cus', y17, y18);
activations += drawActivation('rmq', y20 - 4, y20 + 18);
// Compensation activations (E07 fix!)
activations += drawActivation('cus', y25, y26);
activations += drawActivation('pro', y27, y28);
activations += drawActivation('inv', y29, y30);
activations += drawActivation('rmq', y32 - 4, y32 + 18);
activations += drawActivation('pro', y35, y36);
activations += drawActivation('inv', y37, y38);

let arrows = '';
arrows += drawArrow({ from: 'cust', to: 'gw', y: y1, label: '1. POST /api/v1/orders (Idempotency-Key)' });
arrows += drawArrow({ from: 'gw', to: 'ord', y: y2, label: '2. order.checkout.create.v1 (gRPC)' });
arrows += drawArrow({ from: 'ord', to: 'inv', y: y3, label: '3. inventory.reservation.create.v1' });
arrows += drawArrow({ from: 'inv', to: 'ord', y: y4, label: 'reservation_id (TTL 15m) | error', kind: 'return' });
arrows += drawArrow({ from: 'ord', to: 'gw', y: yBrk1, label: 'error (CONFLICT)', kind: 'return' });
arrows += drawArrow({ from: 'gw', to: 'cust', y: yBrk2, label: '409 Conflict', kind: 'return' });

arrows += drawArrow({ from: 'ord', to: 'pro', y: y5, label: '4. promotion.hold.create.v1 (coupon_code, subtotal)' });
arrows += drawArrow({ from: 'pro', to: 'ord', y: y6, label: 'promotion_hold_id, discount | error', kind: 'return' });

arrows += drawArrow({ from: 'ord', to: 'cus', y: y7, label: '5. customer.loyalty-hold.create.v1 (points)' });
arrows += drawArrow({ from: 'cus', to: 'ord', y: y8, label: 'loyalty_hold_id, discount | error', kind: 'return' });

arrows += drawSelfCall({ at: 'ord', y: y9, label: '6. Persist order (status = PENDING_PAYMENT) + snapshots in order_db' });
arrows += drawArrow({ from: 'ord', to: 'pay', y: y10, label: '7. payment.intent.create.v1 (COD | STRIPE, payable_minor)' });
arrows += drawArrow({ from: 'pay', to: 'ord', y: y11, label: 'payment_intent_id, payment_status | error', kind: 'return' });

// COD Success branch
arrows += drawSelfCall({ at: 'ord', y: y12, label: 'Update order -> FINALIZING (resumable saga checkpoint)' });
arrows += drawArrow({ from: 'ord', to: 'inv', y: y13, label: '8a. inventory.reservation.commit.v1' });
arrows += drawArrow({ from: 'inv', to: 'ord', y: y14, label: 'committed (checkpoint saved)', kind: 'return' });
arrows += drawArrow({ from: 'ord', to: 'pro', y: y15, label: '8b. promotion.hold.commit.v1' });
arrows += drawArrow({ from: 'pro', to: 'ord', y: y16, label: 'committed (checkpoint saved)', kind: 'return' });
arrows += drawArrow({ from: 'ord', to: 'cus', y: y17, label: '8c. customer.loyalty-hold.commit.v1' });
arrows += drawArrow({ from: 'cus', to: 'ord', y: y18, label: 'committed (checkpoint saved)', kind: 'return' });
arrows += drawSelfCall({ at: 'ord', y: y19, label: 'Update order -> CONFIRMED (saga_status = COMPLETED)' });
arrows += drawArrow({ from: 'ord', to: 'rmq', y: y20, label: '9. «async» Outbox publish: order.confirmed.v1', kind: 'async' });
arrows += drawArrow({ from: 'ord', to: 'gw', y: y21, label: 'order (CONFIRMED)', kind: 'return' });
arrows += drawArrow({ from: 'gw', to: 'cust', y: y22, label: '201 Created (CONFIRMED)', kind: 'return' });

// STRIPE REQUIRES_ACTION branch
arrows += drawArrow({ from: 'ord', to: 'gw', y: y23, label: 'PENDING_PAYMENT, client_secret', kind: 'return' });
arrows += drawArrow({ from: 'gw', to: 'cust', y: y24, label: '201 Created (PENDING_PAYMENT)', kind: 'return' });

// Payment Failed Compensation branch (SOLID lines + filled arrows + replies!)
arrows += drawArrow({ from: 'ord', to: 'cus', y: y25, label: 'C1. «compensation» customer.loyalty-hold.release.v1', kind: 'comp' });
arrows += drawArrow({ from: 'cus', to: 'ord', y: y26, label: 'released (idempotent)', kind: 'comp-return' });
arrows += drawArrow({ from: 'ord', to: 'pro', y: y27, label: 'C2. «compensation» promotion.hold.release.v1', kind: 'comp' });
arrows += drawArrow({ from: 'pro', to: 'ord', y: y28, label: 'released (idempotent)', kind: 'comp-return' });
arrows += drawArrow({ from: 'ord', to: 'inv', y: y29, label: 'C3. «compensation» inventory.reservation.release.v1', kind: 'comp', align: 'start' });
arrows += drawArrow({ from: 'inv', to: 'ord', y: y30, label: 'released', kind: 'comp-return' });
arrows += drawSelfCall({ at: 'ord', y: y31, label: 'Update order -> CANCELLED (saga_status = COMPENSATED)', color: C.comp });
arrows += drawArrow({ from: 'ord', to: 'rmq', y: y32, label: '«async» Outbox publish: order.cancelled.v1', kind: 'async' });
arrows += drawArrow({ from: 'ord', to: 'gw', y: y33, label: 'error (PAYMENT_FAILED)', kind: 'return' });
arrows += drawArrow({ from: 'gw', to: 'cust', y: y34, label: '422 / 502 Error (rolled back)', kind: 'return' });

// Outer Hold Failed Compensation branch
arrows += drawArrow({ from: 'ord', to: 'pro', y: y35, label: '«compensation» promotion.hold.release.v1', kind: 'comp' });
arrows += drawArrow({ from: 'pro', to: 'ord', y: y36, label: 'released (idempotent)', kind: 'comp-return' });
arrows += drawArrow({ from: 'ord', to: 'inv', y: y37, label: '«compensation» inventory.reservation.release.v1', kind: 'comp', align: 'start' });
arrows += drawArrow({ from: 'inv', to: 'ord', y: y38, label: 'released', kind: 'comp-return' });
arrows += drawArrow({ from: 'ord', to: 'gw', y: y39, label: 'error (HOLD_FAILED)', kind: 'return' });
arrows += drawArrow({ from: 'gw', to: 'cust', y: y40, label: '422 Unprocessable Entity', kind: 'return' });

// Technical UML Notes (E10 clean separation of infra details from business flow!)
let notes = '';
notes += drawUmlNote({
  x: cx(idxOf('inv')) + 18,
  y: y3 - 10,
  w: 230,
  lines: ['PostgreSQL concurrency guard:', 'SELECT ... FOR UPDATE SKIP LOCKED']
});
notes += drawUmlNote({
  x: cx(idxOf('ord')) + 16,
  y: stripeNoteY,
  w: 495,
  lines: [
    'Holds remain active (TTL 15m). Once customer completes Stripe checkout,',
    'Stripe webhook -> Payment Service publishes «async» payment.succeeded.v1 -> finalizeOrder (Steps 8a–9).'
  ]
});
notes += drawUmlNote({
  x: cx(idxOf('pay')) - 55,
  y: y15 - 12,
  w: 270,
  lines: [
    'Sequential forward-recovery commits:',
    'Each hold state is checkpointed in order_db;',
    'interrupted finalization safely resumes via retry.'
  ]
});

// Consistent heads & feet (E11 fix: Customer is Stickman at BOTH top and bottom!)
let headsAndFeet = '';
lifelines.forEach((l, i) => {
  const x = cx(i);
  if (l.actor) {
    headsAndFeet += drawStickman(x, TOP_Y, l.label, l.sub);
    headsAndFeet += drawStickman(x, FOOT_Y, l.label, l.sub);
  } else {
    headsAndFeet += drawParticipantBox(x, TOP_Y, l.label, l.sub, l.primary);
    headsAndFeet += drawParticipantBox(x, FOOT_Y, l.label, l.sub, l.primary);
  }
});

// Outer UML 2.5 sd Frame (E11 fix!)
const sdTitle = 'sd  Distributed Checkout & Inventory Reservation Saga';
const sdTabW = 348;
const sdTabH = 26;
const sdFrame = `
  <g>
    <rect x="${FRAME_M}" y="${FRAME_M}" width="${W - FRAME_M * 2}" height="${H - FRAME_M * 2}" fill="none" stroke="${C.dark}" stroke-width="1.4"/>
    <polygon points="${FRAME_M},${FRAME_M} ${FRAME_M + sdTabW},${FRAME_M} ${FRAME_M + sdTabW},${FRAME_M + sdTabH - 7} ${FRAME_M + sdTabW - 9},${FRAME_M + sdTabH} ${FRAME_M},${FRAME_M + sdTabH}" fill="#FFFFFF" stroke="${C.dark}" stroke-width="1.4"/>
    <text x="${FRAME_M + 12}" y="${FRAME_M + 17.5}" fill="${C.ink}" font-size="11.5" font-weight="700">${esc(sdTitle)}</text>
  </g>
`;

const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="Helvetica Neue, Inter, Arial, sans-serif">
  <defs>
    <marker id="uml-sync" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto">
      <path d="M 0 1 L 10 5 L 0 9 z" fill="${C.dark}"/>
    </marker>
    <marker id="uml-comp" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto">
      <path d="M 0 1 L 10 5 L 0 9 z" fill="${C.compLine}"/>
    </marker>
    <marker id="uml-open-sub" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto">
      <path d="M 1 1 L 9 5 L 1 9" fill="none" stroke="${C.sub}" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>
    </marker>
    <marker id="uml-open-comp" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto">
      <path d="M 1 1 L 9 5 L 1 9" fill="none" stroke="${C.compLine}" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>
    </marker>
    <marker id="uml-open-amber" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto">
      <path d="M 1 1 L 9 5 L 1 9" fill="none" stroke="${C.asyncLine}" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>
    </marker>
  </defs>

  <rect width="${W}" height="${H}" fill="#FFFFFF"/>
  ${sdFrame}
  ${fragmentBoxes}
  ${lifelineLines}
  ${activations}
  ${fragmentLabels}
  ${notes}
  ${arrows}
  ${headsAndFeet}
</svg>
`;

writeFileSync(svgPath, svg, 'utf8');
execSync(`/opt/homebrew/bin/rsvg-convert -z 2.0 "${svgPath}" -o "${pngPath}"`);
console.log('Rendered 10/10 UML 2.5 Fig 2:', pngPath);
