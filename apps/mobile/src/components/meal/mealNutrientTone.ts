import type { MealDietVerdictType } from '@repo/api-contract';
import { isTentativeNutrientDisplay, type MealNutrientDisplayKey } from '@repo/utils';

// 영양 판정 색 — 영양소 점검의 줄, 한눈에의 축과 그 아래 영양소 줄이 같은 말투를 쓴다(많음 주황 · 부족 빨강 · 조금 노랑 ·
// 지킨 것 초록 · 판단 못 함 회색). 글자는 @repo/utils·@repo/shared 의 판정 글자.

export const MEAL_NUTRIENT_COLOR: Record<MealNutrientDisplayKey, string> = {
  low: '#ef4444',
  lowTentative: '#ef4444',
  borderline: '#f59e0b',
  recordGap: '#f59e0b',
  // 기록이 적어 단정하지 않는 '기준 안' — 지켰다는 초록으로 안심시키지 않는다(웹과 같다, 2026-12-25).
  okTentative: '#a1a1aa',
  ok: '#10b981',
  high: '#f97316',
  unknown: '#a1a1aa',
};

export const MEAL_DIET_COLOR: Record<MealDietVerdictType, string> = {
  high: '#f97316',
  slightly_high: '#f59e0b',
  ok: '#10b981',
  slightly_low: '#f59e0b',
  low: '#ef4444',
  unknown: '#a1a1aa',
};

/** '양이 적어서'·'기록상 부족'·'기록상 기준 안'은 점선 배지로 잠정임을 보인다(웹과 같은 기준 — @repo/utils). */
export const isTentativeNutrient = (status: MealNutrientDisplayKey): boolean => isTentativeNutrientDisplay(status);
