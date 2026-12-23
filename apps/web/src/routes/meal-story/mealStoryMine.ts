import { useMemo } from 'react';
import type { MealEntryType, MealItemType, MealStatsNutrientKeyType, MealStatsNutrientRowType, MealStatsNutrientsResultType } from '@repo/api-contract';
import { useAuthStore, useMealEntries, useMealStatsNutrients } from '@repo/shared';
import { MEAL_NUTRIENT_STATUS_LABEL, mealNutrientDisplayStatus, type MealNutrientDisplayKey } from '@repo/utils';
import {
  comparableNutrientChange,
  isComparablePeriod,
  nutrientChangeShort,
  nutrientChangeText,
  periodAndPrevious,
  periodValueOf,
} from '../meal/mealNutrientChange';
import type { MotionMine } from './motion/types';

// 스토리의 '내 최근 2주 하루 평균' — 글 장면(MealStoryFigure)과 영상(MealStoryMotion)이 같은 요청을 나눠 쓴다.

const STORY_DAYS = 14;
/** 변화 한 줄의 '직전 …' — 이야기의 내 값은 최근 2주라 견주는 것도 그 앞 2주다. */
const STORY_PREV_LABEL = '직전 2주';

/**
 * 로그인했을 때만 최근 2주(오늘 포함 14일) 통계 영양소를 부른다. previous 는 그 직전 2주 — 내 값이 얼마나 달라졌는지 견준다
 * ([이 레시피로 기록]한 뒤 다시 오면 변화가 보인다). 직전 기간은 내 값보다 늦게 와도 된다(변화 한 줄만 나중에 붙는다).
 */
export const useStoryMyStats = () => {
  const token = useAuthStore((s) => s.token);
  const range = periodAndPrevious(STORY_DAYS);
  const stats = useMealStatsNutrients(range.now.from, range.now.to, !!token);
  const previous = useMealStatsNutrients(range.previous.from, range.previous.to, !!token);
  return { token, stats, previous };
};

/** 기록한 음식 하나하나에 값이 실리는 영양소 — 나머지는 음식마다의 값을 몰라 바다에 띄우지 못한다. */
const ITEM_FIELD: Partial<Record<MealStatsNutrientKeyType, 'kcal' | 'proteinG' | 'sodiumMg'>> = { kcal: 'kcal', protein: 'proteinG', sodium: 'sodiumMg' };

export interface StoryEaten {
  name: string;
  value: number;
  /** 먹은 날('2026-12-21'). */
  date: string;
}

/** 먹은 음식을 값이 큰 것부터 — 같은 이름은 가장 많았던 한 번만. 값을 모르는 음식은 뺀다. 식당 메뉴로 적었으면 그 집에서 부르는 이름. */
export const eatenFoods = (entries: readonly Pick<MealEntryType, 'eatenDate' | 'items'>[], nutrient: MealStatsNutrientKeyType): StoryEaten[] => {
  const field = ITEM_FIELD[nutrient];
  if (!field) return [];
  const most = new Map<string, StoryEaten>();
  for (const entry of entries) {
    for (const item of entry.items as readonly MealItemType[]) {
      const value = item[field];
      if (value === null || !(value > 0)) continue;
      const name = item.menuName ?? item.name;
      if ((most.get(name)?.value ?? 0) < value) most.set(name, { name, value, date: entry.eatenDate });
    }
  }
  return [...most.values()].sort((a, b) => b.value - a.value);
};

/** 로그인했을 때만 최근 2주에 먹은 음식 — 바다 화면이 제 깊이에 띄운다. nutrient 가 null 이거나 음식마다의 값이 없는 영양소면 부르지 않는다. */
export const useStoryEaten = (nutrient: MealStatsNutrientKeyType | null): StoryEaten[] => {
  const token = useAuthStore((s) => s.token);
  const range = periodAndPrevious(STORY_DAYS).now;
  const known = nutrient !== null && ITEM_FIELD[nutrient] !== undefined;
  const entries = useMealEntries({ from: range.from, to: range.to, limit: 100, withPhotos: false }, !!token && known);
  const items = entries.data?.items;
  return useMemo(() => (items && nutrient ? eatenFoods(items, nutrient) : []), [items, nutrient]);
};

/**
 * 스토리의 판정 글자 — 영양 탭 라벨을 쓰되, '이보다 적게'인 기준(나트륨 — 만성질환위험감소섭취량)을 지킨 경우는 '충분'이
 * 아니라 '기준 안'(사용자 결정 2026-11-10: '나트륨이 충분하다'로 읽힌다). 글로 보기 칩과 영상 도장이 같이 쓴다.
 * 2026-11-27 부터 영양 탭·통계·홈도 같은 글자다(@repo/utils mealNutrientStatusText).
 */
export const storyStatus = (
  row: Pick<MealStatsNutrientRowType, 'status' | 'recordGap' | 'tentative' | 'reference'>,
): { key: MealNutrientDisplayKey; label: string } | null => {
  if (!row.status) return null;
  const key = mealNutrientDisplayStatus({ status: row.status, recordGap: row.recordGap, tentative: row.tentative });
  return { key, label: key === 'ok' && row.reference?.kind === 'cdrr' ? '기준 안' : MEAL_NUTRIENT_STATUS_LABEL[key] };
};

/**
 * 직전 2주보다 달라진 정도 — 두 기간 모두 견줄 만하고(평균에 든 날 5일 이상), 하루 평균이 날마다의 출렁임보다 크게 달라졌고, 두
 * 기간의 기록량(하루 평균 열량)이 비슷할 때만(통계 탭과 같은 규칙 — mealNutrientChange). full 은 글로 보기('직전 2주보다 하루
 * 2.1g(20%) 늘었어요 · 직전엔 부족'), short 는 영상 쪽지('직전 2주보다 20% 늘었어요').
 */
export const storyChange = (
  row: MealStatsNutrientRowType,
  now: MealStatsNutrientsResultType | null | undefined,
  previous: MealStatsNutrientsResultType | null | undefined,
): { full: string; short: string } | null => {
  if (!now || !previous || !isComparablePeriod(now) || !isComparablePeriod(previous)) return null;
  const change = comparableNutrientChange(periodValueOf(now, row.key), periodValueOf(previous, row.key), {
    now: periodValueOf(now, 'kcal')?.intakePerDay,
    before: periodValueOf(previous, 'kcal')?.intakePerDay,
  });
  return change && { full: nutrientChangeText(change, STORY_PREV_LABEL), short: nutrientChangeShort(change, STORY_PREV_LABEL) };
};

/**
 * 영상에 넣을 내 값 — 영양소 키별(하루 평균이 없는 줄은 뺀다). 판정 글자는 storyStatus, 기록이 모자라면 빈 객체.
 * previous(직전 2주)를 받았으면 변화 한 줄(change)도 싣는다.
 */
export const toMotionMine = (data: MealStatsNutrientsResultType, previous?: MealStatsNutrientsResultType | null): MotionMine => {
  if (data.status !== 'ok') return {};
  const mine: MotionMine = {};
  for (const row of data.rows) {
    if (row.intakePerDay === null) continue;
    mine[row.key] = {
      value: row.intakePerDay,
      unit: row.unit,
      percent: row.percent,
      standard: row.reference?.amount ?? null,
      statusLabel: storyStatus(row)?.label ?? null,
      over: row.status === 'high',
      change: storyChange(row, data, previous)?.short ?? null,
    };
  }
  return mine;
};
