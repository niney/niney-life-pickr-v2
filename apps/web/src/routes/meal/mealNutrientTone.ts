import type { MealNutrientDisplayKey } from '@repo/utils';

// 영양소 판정 표시 — 글자색(값 문구는 @repo/shared mealNutrientVsRefText). 식단 홈 영양정보 라벨·영양 탭·통계 영양소·묶음 카드가 같은 말투(많음 빨강 · 부족 갈색 ·
// 충분 초록 · 판단 못 함 옅게).
export const MEAL_NUTRIENT_TONE: Record<MealNutrientDisplayKey, string> = {
  high: 'meal-over',
  low: 'meal-short',
  lowTentative: 'meal-short',
  borderline: 'meal-short',
  recordGap: 'meal-faint',
  // 기록이 적어 단정하지 않는 '기준 안' — 지켰다는 초록으로 안심시키지 않는다(점선 칩, 2026-12-25).
  okTentative: 'meal-faint',
  ok: 'meal-ok',
  unknown: 'meal-faint',
};
