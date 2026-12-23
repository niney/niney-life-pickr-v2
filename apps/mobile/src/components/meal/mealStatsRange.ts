import { useMemo } from 'react';
import { periodAndPrevious } from '@repo/shared';

// 통계 기간(1주/1달/3달) — 분석 탭의 한눈에·분포·기록 상태가 같은 기간을 본다. previous 는 바로 앞 같은 길이 기간.

export const MEAL_STATS_RANGES = [
  { value: '7', label: '1주', days: 7 },
  { value: '30', label: '1달', days: 30 },
  { value: '90', label: '3달', days: 90 },
] as const;
export type MealStatsRangeKey = (typeof MEAL_STATS_RANGES)[number]['value'];


export const useMealStatsRange = (key: MealStatsRangeKey) => {
  const range = MEAL_STATS_RANGES.find((r) => r.value === key) ?? MEAL_STATS_RANGES[1];
  const { now, previous } = useMemo(() => periodAndPrevious(range.days), [range.days]);
  return { label: range.label, days: range.days, from: now.from, to: now.to, previous };
};
