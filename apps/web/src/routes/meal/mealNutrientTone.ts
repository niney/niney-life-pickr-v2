import {
  formatNutrientAmount,
  mealNutrientDisplayStatus,
  type MealNutrientDisplayKey,
  type MealNutrientStatusKey,
} from '@repo/utils';

// 영양소 판정 표시 — 글자색·문구. 식단 홈 영양정보 라벨·영양 탭·통계 영양소·묶음 카드가 같은 말투(많음 빨강 · 부족 갈색 ·
// 충분 초록 · 판단 못 함 옅게).
export const MEAL_NUTRIENT_TONE: Record<MealNutrientDisplayKey, string> = {
  high: 'meal-over',
  low: 'meal-short',
  lowTentative: 'meal-short',
  borderline: 'meal-short',
  recordGap: 'meal-faint',
  ok: 'meal-ok',
  unknown: 'meal-faint',
};

/** "276mg / 권장섭취량 800mg (35%)" — 영양 탭과 통계 영양소 줄이 같은 문구를 쓴다. 모르는 양은 '-'. */
export const nutrientVsRefText = (
  intake: number | null,
  unit: string,
  refLabel: string,
  refAmount: number,
  percent: number | null,
): string =>
  `${intake !== null ? `${formatNutrientAmount(intake)}${unit}` : '-'} / ${refLabel} ${formatNutrientAmount(refAmount)}${unit}` +
  (percent !== null ? ` (${percent}%)` : '');

/**
 * 판정에서 '많음·부족(기록상 부족)·조금 부족'으로 나온 영양소 — 키 → 표시 판정. 충분·판단 보류·양이 적어서는 뺀다. 판정이 없는 줄
 * (통계의 탄수화물·지방 등)은 건너뛰고, 기록이 모자라 판단하지 않은 결과(insufficient)면 비운다.
 */
export const flaggedNutrients = (
  status: 'ok' | 'insufficient' | undefined,
  items:
    | ReadonlyArray<{ key: string; status: MealNutrientStatusKey | null; recordGap?: boolean; tentative?: boolean }>
    | undefined,
): Map<string, MealNutrientDisplayKey> => {
  const out = new Map<string, MealNutrientDisplayKey>();
  if (status !== 'ok' || !items) return out;
  for (const n of items) {
    if (!n.status) continue;
    const d = mealNutrientDisplayStatus({ status: n.status, recordGap: n.recordGap, tentative: n.tentative });
    if (d === 'high' || d === 'low' || d === 'lowTentative' || d === 'borderline') out.set(n.key, d);
  }
  return out;
};
