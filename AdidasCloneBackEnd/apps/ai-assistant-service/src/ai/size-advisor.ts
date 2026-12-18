export interface SizeRecommendationInput {
  foot_length_cm?: number;
  current_eu?: number;
  current_us?: number;
  foot_width?: 'slim' | 'regular' | 'wide';
  sport?: 'running' | 'basketball' | 'football' | 'lifestyle';
  gender?: 'MEN' | 'WOMEN' | 'KIDS';
}

export interface SizeRecommendationResult {
  foot_length_cm: number;
  recommended_eu: string;
  recommended_us: string;
  fit_note: string;
  base_eu: number;
  adjusted_eu: number;
}

interface NikeSizeRow {
  cm: number;
  eu: number;
  usMen: number;
  usWomen: number;
}

const NIKE_SIZE_CHART: NikeSizeRow[] = [
  { cm: 22.0, eu: 35.5, usMen: 3.5, usWomen: 5.0 },
  { cm: 22.5, eu: 36, usMen: 4.0, usWomen: 5.5 },
  { cm: 23.0, eu: 36.5, usMen: 4.5, usWomen: 6.0 },
  { cm: 23.5, eu: 37.5, usMen: 5.0, usWomen: 6.5 },
  { cm: 24.0, eu: 38.5, usMen: 6.0, usWomen: 7.5 },
  { cm: 24.5, eu: 39, usMen: 6.5, usWomen: 8.0 },
  { cm: 25.0, eu: 40, usMen: 7.0, usWomen: 8.5 },
  { cm: 25.5, eu: 40.5, usMen: 7.5, usWomen: 9.0 },
  { cm: 26.0, eu: 41, usMen: 8.0, usWomen: 9.5 },
  { cm: 26.5, eu: 42, usMen: 8.5, usWomen: 10.0 },
  { cm: 27.0, eu: 42.5, usMen: 9.0, usWomen: 10.5 },
  { cm: 27.5, eu: 43, usMen: 9.5, usWomen: 11.0 },
  { cm: 28.0, eu: 44, usMen: 10.0, usWomen: 11.5 },
  { cm: 28.5, eu: 44.5, usMen: 10.5, usWomen: 12.0 },
  { cm: 29.0, eu: 45, usMen: 11.0, usWomen: 12.5 },
  { cm: 29.5, eu: 45.5, usMen: 11.5, usWomen: 13.0 },
  { cm: 30.0, eu: 46, usMen: 12.0, usWomen: 13.5 }
];

function findNearestRowByCm(cm: number): number {
  const clamped = Math.max(22.0, Math.min(30.0, cm));
  for (let i = 0; i < NIKE_SIZE_CHART.length; i++) {
    if (NIKE_SIZE_CHART[i].cm >= clamped - 0.05) {
      return i;
    }
  }
  return NIKE_SIZE_CHART.length - 1;
}

function findNearestRowByEu(eu: number): number {
  let bestIdx = 0;
  let bestDiff = Number.POSITIVE_INFINITY;
  for (let i = 0; i < NIKE_SIZE_CHART.length; i++) {
    const diff = Math.abs(NIKE_SIZE_CHART[i].eu - eu);
    if (diff < bestDiff) {
      bestDiff = diff;
      bestIdx = i;
    }
  }
  return bestIdx;
}

function findNearestRowByUs(us: number, isWomen: boolean): number {
  let bestIdx = 0;
  let bestDiff = Number.POSITIVE_INFINITY;
  for (let i = 0; i < NIKE_SIZE_CHART.length; i++) {
    const val = isWomen ? NIKE_SIZE_CHART[i].usWomen : NIKE_SIZE_CHART[i].usMen;
    const diff = Math.abs(val - us);
    if (diff < bestDiff) {
      bestDiff = diff;
      bestIdx = i;
    }
  }
  return bestIdx;
}

export function recommendNikeSize(input: SizeRecommendationInput): SizeRecommendationResult {
  const isWomen = input.gender === 'WOMEN';
  let baseIdx = 9; // default EU 42 / 26.5cm if nothing specified

  if (typeof input.foot_length_cm === 'number' && Number.isFinite(input.foot_length_cm)) {
    baseIdx = findNearestRowByCm(input.foot_length_cm);
  } else if (typeof input.current_eu === 'number' && Number.isFinite(input.current_eu)) {
    baseIdx = findNearestRowByEu(input.current_eu);
  } else if (typeof input.current_us === 'number' && Number.isFinite(input.current_us)) {
    baseIdx = findNearestRowByUs(input.current_us, isWomen);
  }

  const baseRow = NIKE_SIZE_CHART[baseIdx];
  let stepOffset = 0;
  const reasons: string[] = [];

  if (input.foot_width === 'wide') {
    stepOffset += 1;
    reasons.push('bàn chân bè nên tăng +0.5 size để mũi chân thoải mái');
  }

  if (input.sport === 'running' || input.sport === 'football') {
    stepOffset += 1;
    reasons.push(
      input.sport === 'running'
        ? 'giày chạy bộ Nike cần khoảng dư ~0.5cm mũi chân khi chạy đường dài'
        : 'giày bóng đá form ôm sát nên nên nhích thêm 0.5 size'
    );
  } else if (input.sport === 'basketball') {
    reasons.push('giày bóng rổ ôm cổ chân tốt, giữ chuẩn true-to-size');
  }

  // Cap total upward offset at +1 chart row (~0.5-1 EU) to avoid oversizing
  const finalIdx = Math.min(NIKE_SIZE_CHART.length - 1, baseIdx + Math.min(stepOffset, 1));
  const finalRow = NIKE_SIZE_CHART[finalIdx];

  const usVal = isWomen ? finalRow.usWomen : finalRow.usMen;
  const usPrefix = isWomen ? 'US W' : 'US';

  const fitNote =
    reasons.length > 0
      ? `Khuyến nghị ${reasons.join('; ')}.`
      : 'Form chuẩn True-to-Size theo bảng đo chính thức của Nike.';

  return {
    foot_length_cm:
      typeof input.foot_length_cm === 'number' && Number.isFinite(input.foot_length_cm)
        ? Number(input.foot_length_cm.toFixed(1))
        : baseRow.cm,
    recommended_eu: `EU ${finalRow.eu}`,
    recommended_us: `${usPrefix} ${usVal}`,
    fit_note: fitNote,
    base_eu: baseRow.eu,
    adjusted_eu: finalRow.eu
  };
}
