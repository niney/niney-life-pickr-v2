import type {
  MealNutritionAnalysisType,
  MealStatsNutrientsResultType,
  MealStoryListItemType,
} from '@repo/api-contract';
import { daysBetween } from '@repo/utils';
import {
  comparableNutrientChange,
  countedDailyValues,
  isComparablePeriod,
  nutrientChangeText,
  periodAndPrevious,
  periodValueOf,
} from '../meal/nutrientChange.js';
import { matchMealStories } from '../meal/storyMatch.js';
import { useMealStatsNutrients } from './useMeal.js';
import { useMealStories } from './useMealStory.js';

// 홈의 건강식단 한 줄(웹 식단 홈 · 앱 식단 홈) — 내 식단에 맞는 이야기를 먼저(matchMealStories), 없으면 가장 새 이야기.
// 맞는 이야기가 여럿이면 이 줄에는 첫째만 보이니 나머지는 몇 편인지만 알린다.
// 초안은 관리자에게만 온다 — 받은 대로 보이고 '초안'이라고 표시한다(메뉴 항목이 없어 초안도 여기로 들어간다).
// 내 판정에 맞는 이야기를 이을 때는 그 영양소가 직전 2주보다 얼마나 달라졌는지도 한 줄(이야기의 레시피로 기록한 뒤의 변화가
// 들어오는 문에서 보인다. 날마다의 출렁임보다 크게 달라졌고 두 기간의 기록량이 비슷할 때만 — nutrientChange). 직전 2주 조회는
// 이을 이야기가 있을 때만 부른다.
const NEW_STORY_DAYS = 30;
const STORY_DAYS = 14;

export interface MealHomeStory {
  story: MealStoryListItemType;
  /** 머리말 '건강식단' 뒤에 붙일 까닭 — ' · 짠맛 많음', ' 새 이야기', 없으면 빈 글자. */
  tail: string;
  /** 맞는 이야기가 이 밖에 몇 편 더 있는지. */
  more: number;
  /** 직전 2주보다 달라진 한 줄 — 말할 것이 없으면 null. */
  change: string | null;
}

export const useMealHomeStory = (opts: {
  /** 최근 14일 점검. */
  analysis: MealNutritionAnalysisType | null;
  /** 최근 30일 식단의 한눈에 — '먼저 하나만'의 축으로 이야기를 먼저 고른다. */
  diet: MealStatsNutrientsResultType | null;
  today: string;
}): MealHomeStory | null => {
  const { analysis, diet, today } = opts;
  const stories = useMealStories();
  const items = stories.data?.items ?? [];
  const matches = matchMealStories(items, diet, analysis);
  const matched = matches[0] ?? null;
  const range = periodAndPrevious(STORY_DAYS);
  const compared = matched?.nutrient ?? null;
  const previous = useMealStatsNutrients(range.previous.from, range.previous.to, compared !== null);
  const story = matched?.story ?? items[0];
  if (!story) return null;
  // 두 기간 모두 견줄 만할 때만(평균에 든 날이 모자라면 말하지 않는다). 점검에는 날마다의 값이 없어 최근 30일 식단에서 이 2주를 꺼낸다.
  const before = compared && previous.data && isComparablePeriod(previous.data) ? previous.data : null;
  const change =
    compared && before && diet && analysis && isComparablePeriod(analysis)
      ? comparableNutrientChange(
          { ...compared, days: countedDailyValues(diet, compared.key, range.now.from) },
          periodValueOf(before, compared.key),
          { now: analysis.energy.intakePerDay, before: periodValueOf(before, 'kcal')?.intakePerDay },
        )
      : null;
  const age = daysBetween(story.publishedAt, today);
  const why = matched ? ` · ${matched.label}` : age !== null && age <= NEW_STORY_DAYS ? ' 새 이야기' : '';
  return {
    story,
    tail: story.status === 'draft' ? `${why} · 초안` : why,
    more: Math.max(0, matches.length - 1),
    change: change ? nutrientChangeText(change, '직전 2주') : null,
  };
};
