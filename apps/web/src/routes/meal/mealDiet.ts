import type { MealDietVerdictType } from '@repo/api-contract';

// 한눈에(2026-11-27)의 축 판정 표시 — 통계의 한눈에 카드·영양소 묶음 머리, 홈의 영양정보 표가 같은 색을 쓴다.
// 글자는 앱과 함께 쓰는 @repo/shared mealDietVerdictLabel.

/** 축 판정 색 — 영양소 줄과 같은 말투(많음 빨강 · 부족 갈색 · 지킨 것 초록 · 판단 못 함 옅게). */
export const DIET_VERDICT_TONE: Record<MealDietVerdictType, string> = {
  high: 'meal-over',
  slightly_high: 'meal-over',
  ok: 'meal-ok',
  slightly_low: 'meal-short',
  low: 'meal-short',
  unknown: 'meal-faint',
};

/** 영양소 묶음이 붙는 자리(통계 화면) — 한눈에의 줄을 누르면 이 id 로 간다. */
export const dietGroupDomId = (key: string): string => `meal-ngroup-${key}`;
