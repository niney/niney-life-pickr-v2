import type { MealDietAxisType, MealDietSummaryType, MealDietVerdictType, MealStoryListItemType } from '@repo/api-contract';
import { MEAL_NUTRIENT_LIMIT_OK_LABEL } from '@repo/utils';
import { findStoryFor } from './mealStoryMatch';

// 한눈에(2026-11-27)의 축 판정 표시 — 통계의 한눈에 카드·영양소 묶음 머리, 홈의 영양정보 표가 같은 글자·색을 쓴다.
// 줄일 축(짠맛·기름)을 지킨 것은 '충분'이 아니라 '기준 안'.

const LABEL: Record<MealDietVerdictType, string> = {
  high: '많음',
  slightly_high: '조금 많음',
  ok: '충분',
  slightly_low: '조금 부족',
  low: '부족',
  unknown: '판단 보류',
};

/** 축 판정 글자 — 색만으로 말하지 않게 늘 글자로 쓴다. 기록이 적어 단정하지 않는 모자람은 영양소 줄처럼 '기록상 부족'. */
export const dietVerdictLabel = (axis: Pick<MealDietAxisType, 'kind' | 'verdict' | 'tentative'>): string => {
  if (axis.verdict === 'ok' && axis.kind === 'limit') return MEAL_NUTRIENT_LIMIT_OK_LABEL;
  return axis.tentative ? `기록상 ${LABEL[axis.verdict]}` : LABEL[axis.verdict];
};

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

/**
 * '먼저 하나만'에 이을 건강식단 이야기 — 그 축의 영양소를 차례대로 보며 방향(줄이기·채우기)이 맞는 첫 이야기.
 * 영양소 줄의 판정으로는 안 이어지던 것(하루 양은 기준 안인데 먹은 양에 비해 짠 식단의 나트륨 이야기)이 여기서 이어진다.
 */
export const focusStory = (
  items: readonly MealStoryListItemType[],
  focus: MealDietSummaryType['focus'],
): MealStoryListItemType | null => {
  if (!focus) return null;
  const status = focus.direction === 'reduce' ? 'high' : 'low';
  for (const nutrient of focus.nutrients) {
    const story = findStoryFor(items, nutrient, status);
    if (story) return story;
  }
  return null;
};
