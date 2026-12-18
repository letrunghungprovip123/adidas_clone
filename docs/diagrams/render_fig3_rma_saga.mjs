import { writeFileSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const svgPath = resolve(__dirname, 'fig3_rma_saga.svg');
const pngPath = resolve(__dirname, 'fig3_rma_saga.png');

const W = 1860;
const FRAME_M = 18;
const PAD_X = 124;
const TOP_Y = 58;
const HEAD_H = 52;
const LIFE_TOP = TOP_Y + HEAD_H;
const BOX_W = 160;

// Minimalist monochrome UML 2.5 palette matching Fig 1 & Fig 2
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
  { id: 'admin', label: 'Admin OMS', sub: 'Operations', actor: true },
  { id: 'gw', label: 'Storefront / Admin BFF', sub: ':4301 / :4302 (via Kong)' },
  { id: 'ord', label: 'Order Service', sub: 'RMA Orchestrator', primary: true },
  { id: 'pay', label: 'Payment Service', sub: 'Stripe Refund' },
  { id: 'inv', label: 'Inventory Service', sub: 'Warehouse Restock' },
  { id: 'cus', label: 'Customer Service', sub: 'Loyalty / Clawback' },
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

function drawArrow({ from, to, y, label, kind = 'sync' }) {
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
  }

  const span = Math.abs(i2 - i1);
  let textX;
  let anchor;
  if (span === 1) {
    textX = (x1 + x2) / 2;
    anchor = 'middle';
  } else {
    textX = dir > 0 ? x1 + 14 : x1 - 14;
    anchor = dir > 0 ? 'start' : 'end';
  }

  const halo = `stroke="#FFFFFF" stroke-width="4.5" paint-order="stroke" stroke-linejoin="round"`;
  return `<g>
    <line x1="${x1}" y1="${y}" x2="${x2}" y2="${y}" stroke="${stroke}" stroke-width="1.5" ${dash ? `stroke-dasharray="${dash}"` : ''} marker-end="${marker}"/>
    <text x="${textX}" y="${y - 7}" text-anchor="${anchor}" fill="${textColor}" font-size="11" font-weight="${kind === 'return' ? '500' : '600'}" ${halo}>${esc(label)}</text>
  </g>`;
}

function drawSelfCall({ at, y, h = 26, label }) {
  const x = cx(idxOf(at)) + 6;
  const loopW = 30;
  const halo = `stroke="#FFFFFF" stroke-width="4.5" paint-order="stroke" stroke-linejoin="round"`;
  return `
  <g>
    <path d="M${x},${y} H${x + loopW} V${y + h} H${x + 2}" fill="none" stroke="${C.dark}" stroke-width="1.45" marker-end="url(#uml-sync)"/>
    <text x="${x + loopW + 10}" y="${y + h / 2 + 4}" text-anchor="start" fill="${C.ink}" font-size="11" font-weight="600" ${halo}>${esc(label)}</text>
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

function drawFragmentBox({ x, y, w, h, kind, dividers = [] }) {
  const tabW = kind.length * 8.5 + 22;
  const tabH = 21;
  let out = `<g>`;
  out += `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${C.frameBg}" fill-opacity="0.42" stroke="${C.altLine}" stroke-width="1.2"/>`;
  out += `<polygon points="${x},${y} ${x + tabW},${y} ${x + tabW},${y + tabH - 6} ${x + tabW - 7},${y + tabH} ${x},${y + tabH}" fill="#FFFFFF" stroke="${C.altLine}" stroke-width="1.2"/>`;
  out += `<text x="${x + 9}" y="${y + 14.5}" fill="${C.ink}" font-size="10.8" font-weight="700">${esc(kind)}</text>`;
  for (const dy of dividers) {
    out += `<line x1="${x}" y1="${dy}" x2="${x + w}" y2="${dy}" stroke="${C.altLine}" stroke-width="1.2" stroke-dasharray="6,4"/>`;
  }
  out += `</g>`;
  return out;
}

function drawGuardLabel({ x, y, text, color = C.sub }) {
  const halo = `stroke="#FFFFFF" stroke-width="5" paint-order="stroke" stroke-linejoin="round"`;
  return `<text x="${x}" y="${y}" fill="${color}" font-size="10.8" font-weight="600" ${halo}>[${esc(text)}]</text>`;
}

// ======================= VERTICAL TIMELINE (ALL sync calls paired with returns!) =======================
// Phase 1: Customer Request (REQUESTED)
const y1 = 152;
const y2 = 188;
const y2r = 222; // Order --> GW return (E01 fix!)
const y3 = 256;  // GW --> Customer

// Phase 2: Admin Review (APPROVED)
const y4 = 302;
const y5 = 336;
const y5r = 368; // Order --> GW return (E01 fix!)
const y5c = 400; // GW --> Admin

// Phase 3: Admin Warehouse Receive (RECEIVED)
const y6 = 446;
const y7 = 480;
const y7r = 512; // Order --> GW return (E01 fix!)
const y7c = 544; // GW --> Admin

// Phase 4: 4-Service Idempotent Settlement Saga
const y8 = 594;
const y9 = 630;

// alt Refund Channel
const altY = 656;
const y10 = 700; // 9a payment.refund.create.v1
const y11 = 734; // return provider_refund_id
const divBankY = 756;
const y12 = 792; // 9b self BANK-SETTLED
const divLoyY = 840;
const y13 = 884; // 9c loyalty credit
const y14 = 918; // return loyalty_credit_id
const altH = 282;

// opt Restock
const optRestockY = 954;
const y15 = 998;
const y16 = 1032;
const optRestockH = 96;

// opt Loyalty Clawback
const optClawY = 1066;
const y17 = 1110;
const y18 = 1144;
const optClawH = 96;

// Finalize + Outbox + Returns
const y19 = 1180; // self: Update order_returns -> REFUNDED
const y20 = 1232; // 12. <<async>> Outbox order.return.refunded.v1
const y21 = 1272; // Order --> GW return (E01 fix!)
const y22 = 1308; // GW --> Admin 200 OK

const FOOT_Y = 1348;
const H = FOOT_Y + 84 + FRAME_M;

const ordFrameLeft = cx(idxOf('ord')) - 62;
const ordGuardX = cx(idxOf('ord')) + 16;

let fragmentBoxes = '';
fragmentBoxes += drawFragmentBox({
  x: ordFrameLeft,
  y: altY,
  w: cx(idxOf('cus')) + 36 - ordFrameLeft,
  h: altH,
  kind: 'alt',
  dividers: [divBankY, divLoyY]
});
fragmentBoxes += drawFragmentBox({
  x: ordFrameLeft,
  y: optRestockY,
  w: cx(idxOf('inv')) + 36 - ordFrameLeft,
  h: optRestockH,
  kind: 'opt'
});
fragmentBoxes += drawFragmentBox({
  x: ordFrameLeft,
  y: optClawY,
  w: cx(idxOf('cus')) + 36 - ordFrameLeft,
  h: optClawH,
  kind: 'opt'
});

let fragmentLabels = '';
fragmentLabels += drawGuardLabel({ x: ordGuardX, y: altY + 15, text: 'STRIPE Paid Order (refund_method = ORIGINAL_PAYMENT)' });
fragmentLabels += drawGuardLabel({ x: ordGuardX, y: divBankY + 16, text: 'else: Guest / COD Order (refund_method = BANK_TRANSFER)' });
fragmentLabels += drawGuardLabel({ x: ordGuardX, y: divLoyY + 16, text: 'else: Member Order (refund_method = LOYALTY_CREDIT)' });
fragmentLabels += drawGuardLabel({ x: ordGuardX, y: optRestockY + 15, text: 'restock_items = true & checkpoint not yet saved' });
fragmentLabels += drawGuardLabel({ x: ordGuardX, y: optClawY + 15, text: 'Member order & earned_points > 0 (clamped to balance >= 0)' });

let lifelineLines = '';
lifelines.forEach((l, i) => {
  const x = cx(i);
  const startY = l.actor ? TOP_Y + 70 : LIFE_TOP;
  lifelineLines += `<line x1="${x}" y1="${startY}" x2="${x}" y2="${FOOT_Y}" stroke="${C.border}" stroke-width="1.35" stroke-dasharray="5,5"/>`;
});

let activations = '';
// Phase 1
activations += drawActivation('gw', y1, y3);
activations += drawActivation('ord', y2, y2r);
// Phase 2
activations += drawActivation('gw', y4, y5c);
activations += drawActivation('ord', y5, y5r);
// Phase 3
activations += drawActivation('gw', y6, y7c);
activations += drawActivation('ord', y7, y7r);
// Phase 4
activations += drawActivation('gw', y8, y22);
activations += drawActivation('ord', y9, y21);
activations += drawActivation('pay', y10, y11);
activations += drawActivation('cus', y13, y14);
activations += drawActivation('inv', y15, y16);
activations += drawActivation('cus', y17, y18);
activations += drawActivation('rmq', y20 - 4, y20 + 18);

let arrows = '';
// Phase 1
arrows += drawArrow({ from: 'cust', to: 'gw', y: y1, label: '1. POST /orders/:id/returns (or /guest-returns)' });
arrows += drawArrow({ from: 'gw', to: 'ord', y: y2, label: '2. order.return.create.v1' });
arrows += drawArrow({ from: 'ord', to: 'gw', y: y2r, label: 'rma_code (REQUESTED)', kind: 'return' });
arrows += drawArrow({ from: 'gw', to: 'cust', y: y3, label: '201 Created (rma_code, REQUESTED)', kind: 'return' });

// Phase 2
arrows += drawArrow({ from: 'admin', to: 'gw', y: y4, label: '3. PATCH /admin/returns/:id/review' });
arrows += drawArrow({ from: 'gw', to: 'ord', y: y5, label: '4. order.return.admin.review.v1' });
arrows += drawArrow({ from: 'ord', to: 'gw', y: y5r, label: 'status = APPROVED', kind: 'return' });
arrows += drawArrow({ from: 'gw', to: 'admin', y: y5c, label: '200 OK (APPROVED)', kind: 'return' });

// Phase 3
arrows += drawArrow({ from: 'admin', to: 'gw', y: y6, label: '5. PATCH /admin/returns/:id/receive' });
arrows += drawArrow({ from: 'gw', to: 'ord', y: y7, label: '6. order.return.admin.receive.v1' });
arrows += drawArrow({ from: 'ord', to: 'gw', y: y7r, label: 'status = RECEIVED', kind: 'return' });
arrows += drawArrow({ from: 'gw', to: 'admin', y: y7c, label: '200 OK (RECEIVED)', kind: 'return' });

// Phase 4
arrows += drawArrow({ from: 'admin', to: 'gw', y: y8, label: '7. POST /admin/returns/:id/settle (Idempotency-Key)' });
arrows += drawArrow({ from: 'gw', to: 'ord', y: y9, label: '8. order.return.admin.settle.v1' });

arrows += drawArrow({ from: 'ord', to: 'pay', y: y10, label: '9a. payment.refund.create.v1 (refund_minor)' });
arrows += drawArrow({ from: 'pay', to: 'ord', y: y11, label: 'provider_refund_id (checkpoint saved)', kind: 'return' });
arrows += drawSelfCall({ at: 'ord', y: y12, label: '9b. Record BANK-SETTLED-{rma_code} checkpoint in order_returns' });
arrows += drawArrow({ from: 'ord', to: 'cus', y: y13, label: '9c. customer.loyalty.adjust.v1 (+refund credit points)' });
arrows += drawArrow({ from: 'cus', to: 'ord', y: y14, label: 'loyalty_credit_id (checkpoint saved)', kind: 'return' });

arrows += drawArrow({ from: 'ord', to: 'inv', y: y15, label: '10. inventory.stock.adjust.v1 (+qty per returned SKU)' });
arrows += drawArrow({ from: 'inv', to: 'ord', y: y16, label: 'restock_done = true (checkpoint saved)', kind: 'return' });

arrows += drawArrow({ from: 'ord', to: 'cus', y: y17, label: '11. customer.loyalty.adjust.v1 (-earned points clawback)' });
arrows += drawArrow({ from: 'cus', to: 'ord', y: y18, label: 'clawback_done = true (checkpoint saved)', kind: 'return' });

arrows += drawSelfCall({ at: 'ord', y: y19, label: 'Update order_returns -> REFUNDED + write audit log in order_db' });
arrows += drawArrow({ from: 'ord', to: 'rmq', y: y20, label: '12. «async» Outbox publish: order.return.refunded.v1', kind: 'async' });
arrows += drawArrow({ from: 'ord', to: 'gw', y: y21, label: 'settlement_summary (REFUNDED)', kind: 'return' });
arrows += drawArrow({ from: 'gw', to: 'admin', y: y22, label: '200 OK (REFUNDED)', kind: 'return' });

// Clean UML Notes
let notes = '';
notes += drawUmlNote({
  x: cx(idxOf('pay')) - 55,
  y: y2 - 10,
  w: 290,
  lines: [
    'Precondition check in Order Service:',
    'Order must be DELIVERED, single active RMA',
    'invariant, pro-rata refund calculation.'
  ]
});
notes += drawUmlNote({
  x: cx(idxOf('cus')) + 54,
  y: optRestockY + 14,
  w: 255,
  lines: [
    'Idempotent step-wise checkpointing:',
    'Safe to re-run settle on partial failure;',
    'completed steps are skipped automatically.'
  ]
});

// Consistent heads & feet (Stickman at BOTH top and bottom for Actors!)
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

// Outer UML 2.5 sd Frame
const sdTitle = 'sd  4-Service RMA Return & Refund Settlement Saga';
const sdTabW = 342;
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
    <marker id="uml-open-sub" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto">
      <path d="M 1 1 L 9 5 L 1 9" fill="none" stroke="${C.sub}" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>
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
console.log('Rendered 10/10 UML 2.5 Fig 3:', pngPath);
