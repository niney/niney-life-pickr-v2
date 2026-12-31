import type {
  MealDietSummaryType,
  MealNutrientResultType,
  MealNutritionAnalysisType,
  MealStatsNutrientRowType,
  MealStatsNutrientsResultType,
  MealStoryListItemType,
} from '@repo/api-contract';
import {
  MEAL_NUTRIENT_STATUS_LABEL,
  mealNutrientDisplayStatus,
  mealNutrientStatusText,
  type MealNutrientDisplayKey,
} from '@repo/utils';
import { mealDietVerdictLabel, mealStatsNutrientDisplay } from './diet.js';

// 건강식단 이야기를 내 영양 판정에 잇는 규칙 — 영양 탭·통계·홈·건강식단 목록이 같이 쓴다(2026-11-10: 건강식단을 별도 메뉴가
// 아니라 식단 안에서 맥락에 맞게 보인다). '많음'이면 그 영양소를 줄이는 이야기, '부족'·'조금 부족'이면 채우는 이야기.
// 목록은 새 것이 앞이라 처음 맞는 것이 가장 새 이야기다.
// 게시 여부는 서버가 가른다 — 초안은 관리자에게만 온다. 화면은 받은 대로 잇고 초안이면 '초안'이라고 표시한다: 메뉴 항목이
// 없어 초안으로 들어가는 길도 이 연결뿐이고, 관리자가 게시 전에 식단 안에서 어떻게 보일지 확인한다.

export type StoryDirection = 'reduce' | 'increase';

/** 판정(영양 탭의 status 또는 화면 판정) → 이야기 방향. '충분'·'양이 적어서'·'판단 보류'는 잇지 않는다. */
export const storyDirectionFor = (status: string | null | undefined): StoryDirection | null =>
  status === 'high'
    ? 'reduce'
    : status === 'low' || status === 'lowTentative' || status === 'borderline'
      ? 'increase'
      : null;

export const findStoryFor = (
  items: readonly MealStoryListItemType[],
  nutrient: string,
  status: string | null | undefined,
): MealStoryListItemType | null => {
  const direction = storyDirectionFor(status);
  if (!direction) return null;
  return (
    items.find((s) => s.topic?.nutrient === nutrient && s.topic.direction === direction) ?? null
  );
};

/**
 * 이 음식(기록 항목의 foodId)이 건강식단 레시피로 적은 것이면 그 이야기 — 서버가 목록에 맞춘 음식 id 를 실어 보낸다(레시피 그대로와
 * 바꿔 보기로 고른 조합들).
 */
export const storyForFood = (
  items: readonly MealStoryListItemType[],
  foodId: string | null | undefined,
): MealStoryListItemType | null =>
  foodId ? (items.find((s) => s.recipeFoodId === foodId || (s.swapFoodIds ?? []).includes(foodId)) ?? null) : null;

/** 레시피 그대로의 음식('반반 비빔국수')이면 그 이야기 — 재료를 펼칠 수 있다. 예전에 조합으로 만든 음식('…(두부)')은 아니다. */
export const recipeStoryForFood = (
  items: readonly MealStoryListItemType[],
  foodId: string | null | undefined,
): MealStoryListItemType | null => (foodId ? (items.find((s) => s.recipeFoodId === foodId) ?? null) : null);

/** 이야기로 잇는 말 — '줄이는 법 보기' · '채우는 법 보기'. 이을 판정이 아니면 null. */
export const storyLeadFor = (status: string | null | undefined): string | null => {
  const direction = storyDirectionFor(status);
  return direction ? `${direction === 'reduce' ? '줄이는 법' : '채우는 법'} 보기` : null;
};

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

/**
 * 통계 영양소 줄에 건강식단 이야기를 이을 판정 — '먼저 하나만'의 영양소는 그 방향으로(하루 양은 기준 안이어도 먹은 양에 비해
 * 짠 식단의 나트륨 이야기), 나머지는 줄의 판정대로. 기록이 모자라 판정하지 않은 기간이면 null.
 */
export const mealStatsStoryStatus = (
  data: Pick<MealStatsNutrientsResultType, 'status' | 'summary'>,
  row: MealStatsNutrientRowType,
): string | null => {
  if (data.status !== 'ok') return null;
  const { focus } = data.summary;
  if (focus?.nutrients.includes(row.key)) return focus.direction === 'reduce' ? 'high' : 'low';
  return mealStatsNutrientDisplay(row, true);
};

// 최근 14일 판정에서 이야기를 고르는 차례 — 많음, 부족, 조금 부족.
const FLAG_ORDER: Record<MealNutrientDisplayKey, number> = {
  high: 0,
  low: 1,
  lowTentative: 1,
  borderline: 2,
  recordGap: 3,
  okTentative: 9,
  ok: 9,
  unknown: 9,
};

export interface MealStoryMatch {
  story: MealStoryListItemType;
  /** 왜 이 이야기인지 — '짠맛 많음', '칼슘 부족'. */
  label: string;
  /** 직전 2주와 견줄 최근 14일 값(없으면 견주지 않는다). */
  nutrient: MealNutrientResultType | null;
}

/**
 * 내 식단에 맞는 이야기들 — 차례대로, 같은 이야기는 한 번. ① 최근 30일 한눈에의 '먼저 하나만'(가장 크게 어긋난 축 —
 * 2026-11-27. 하루 양은 기준 안인데 먹은 양에 비해 짠 식단은 줄의 판정이 '기준 안'이라 나트륨 이야기가 한 번도 안 이어졌다)
 * ② 최근 14일 영양소 줄의 판정('나트륨 많음' → 나트륨 줄이기). '양이 적어서'면 잇지 않는다(먹은 것의 구성 탓이 아니다).
 */
export const matchMealStories = (
  items: readonly MealStoryListItemType[],
  diet: MealStatsNutrientsResultType | null | undefined,
  analysis: MealNutritionAnalysisType | null | undefined,
): MealStoryMatch[] => {
  const rows =
    analysis && analysis.status !== 'insufficient'
      ? analysis.nutrients
          .map((n) => ({ n, d: mealNutrientDisplayStatus(n) }))
          .sort((a, b) => FLAG_ORDER[a.d] - FLAG_ORDER[b.d])
      : [];
  const matches: MealStoryMatch[] = [];
  const focus = diet?.status === 'ok' ? diet.summary.focus : null;
  const focusAxis = focus ? diet?.summary.axes.find((a) => a.key === focus.axis) : undefined;
  const focused = focusStory(items, focus);
  if (focused && focusAxis) {
    matches.push({
      story: focused,
      label: `${focusAxis.label} ${mealDietVerdictLabel(focusAxis)}`,
      nutrient: rows.find((r) => r.n.key === focused.topic?.nutrient)?.n ?? null,
    });
  }
  for (const { n, d } of rows) {
    const story = findStoryFor(items, n.key, d);
    if (story && !matches.some((m) => m.story.slug === story.slug)) {
      matches.push({ story, label: `${n.label} ${mealNutrientStatusText(d, n.reference.kind)}`, nutrient: n });
    }
  }
  return matches;
};

/** 건강식단 목록의 카드 위 한 줄 — 내 최근 14일 판정이 이 이야기의 방향과 맞으면 '내 기록 · 나트륨 많음', 아니면 null. */
export const mealStoryFlag = (
  story: Pick<MealStoryListItemType, 'topic'>,
  analysis: MealNutritionAnalysisType | null | undefined,
): string | null => {
  if (!analysis || analysis.status === 'insufficient' || !story.topic) return null;
  const n = analysis.nutrients.find((x) => x.key === story.topic?.nutrient);
  if (!n) return null;
  const shown = mealNutrientDisplayStatus(n);
  return storyDirectionFor(shown) === story.topic.direction ? `내 기록 · ${n.label} ${MEAL_NUTRIENT_STATUS_LABEL[shown]}` : null;
};

/** 건강식단 목록의 차례 — 내 기록에 맞는 이야기를 앞에(그 안에서는 서버가 준 차례 — 새 것 먼저). */
export const orderMealStories = (
  items: readonly MealStoryListItemType[],
  analysis: MealNutritionAnalysisType | null | undefined,
): MealStoryListItemType[] =>
  [...items].sort((a, b) => Number(mealStoryFlag(b, analysis) !== null) - Number(mealStoryFlag(a, analysis) !== null));
