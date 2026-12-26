import { describe, expect, it } from 'vitest';
import type { MealNutrientResultType, MealNutritionAnalysisType, MealStoryListItemType } from '@repo/api-contract';
import {
  findStoryFor,
  focusStory,
  matchMealStories,
  mealStatsStoryStatus,
  mealStoryFlag,
  orderMealStories,
  storyForFood,
  storyLeadFor,
} from './storyMatch.js';
import { dietAxis, statsResult, statsRow } from './stats.fixture.js';

// 건강식단 이야기를 내 판정에 잇는 규칙(웹·앱 공통).

const story = (slug: string, nutrient: string, direction: 'reduce' | 'increase', recipeFoodId: string | null = null) =>
  ({ slug, title: slug, status: 'published', topic: { nutrient, direction }, recipeFoodId }) as unknown as MealStoryListItemType;
const items = [
  story('soup', 'sodium', 'reduce', 'food-1'),
  story('sea', 'sodium', 'reduce'),
  story('milk', 'calcium', 'increase'),
  story('beans', 'fiber', 'increase'),
];

const nutrient = (key: string, label: string, over: Partial<MealNutrientResultType> = {}) =>
  ({ key, label, status: 'ok', recordGap: false, tentative: false, reference: { kind: 'rni' }, ...over }) as unknown as MealNutrientResultType;
const analysis = (nutrients: MealNutrientResultType[], status: 'ok' | 'insufficient' = 'ok') =>
  ({ status, nutrients }) as unknown as MealNutritionAnalysisType;

describe('이야기 하나', () => {
  it('많음은 줄이는 이야기, 부족은 채우는 이야기 — 충분·양이 적어서는 잇지 않는다', () => {
    expect(findStoryFor(items, 'sodium', 'high')?.slug).toBe('soup');
    expect(findStoryFor(items, 'calcium', 'lowTentative')?.slug).toBe('milk');
    expect(findStoryFor(items, 'sodium', 'low')).toBeNull();
    expect(findStoryFor(items, 'sodium', 'ok')).toBeNull();
    expect(findStoryFor(items, 'calcium', 'recordGap')).toBeNull();
    expect(['high', 'borderline', 'ok', null].map(storyLeadFor)).toEqual(['줄이는 법 보기', '채우는 법 보기', null, null]);
  });

  it('레시피로 적은 음식은 음식 id 로만 잇는다', () => {
    expect(storyForFood(items, 'food-1')?.slug).toBe('soup');
    expect(storyForFood(items, null)).toBeNull();
    // 냉장고 바꿔 보기로 고른 조합대로 기록한 음식도 그 이야기로 잇는다(목록의 swapFoodIds).
    const fridge = { ...story('fridge', 'kcal', 'reduce', 'food-9'), swapFoodIds: ['food-10', 'food-11'] } as MealStoryListItemType;
    expect(storyForFood([...items, fridge], 'food-11')?.slug).toBe('fridge');
    expect(storyForFood([...items, fridge], 'food-9')?.slug).toBe('fridge');
    expect(storyForFood(items, 'food-11')).toBeNull();
  });

  it("'먼저 하나만'은 그 축의 영양소를 차례대로 본다", () => {
    const focus = { axis: 'vegetables', direction: 'increase', nutrients: ['vitaminC', 'fiber'], text: '' } as never;
    expect(focusStory(items, focus)?.slug).toBe('beans');
    expect(focusStory(items, null)).toBeNull();
  });
});

describe('matchMealStories', () => {
  const diet = statsResult({
    summary: {
      ...statsResult({}).summary,
      axes: [dietAxis({ key: 'salt', label: '짠맛', kind: 'limit', verdict: 'high', nutrients: ['sodium'] })],
      focus: { axis: 'salt', direction: 'reduce', nutrients: ['sodium'], text: '국물을 남겨 보세요.' },
    },
  });

  it("'먼저 하나만'의 축이 먼저, 그 뒤로 많음·부족·조금 부족 — 같은 이야기는 한 번", () => {
    const rows = [
      nutrient('fiber', '식이섬유', { status: 'borderline' }),
      nutrient('calcium', '칼슘', { status: 'low' }),
      nutrient('sodium', '나트륨', { status: 'high' }),
    ];
    const matches = matchMealStories(items, diet, analysis(rows));
    expect(matches.map((m) => [m.story.slug, m.label])).toEqual([
      ['soup', '짠맛 많음'],
      ['milk', '칼슘 부족'],
      ['beans', '식이섬유 조금 부족'],
    ]);
    // 직전 2주와 견줄 값은 영양소 줄에서 — 축 판정만으로 이은 이야기도 그 영양소의 줄이 있으면 붙인다.
    expect(matches[0]?.nutrient?.key).toBe('sodium');
  });

  it('기록이 모자라면 아무것도 맞추지 않는다', () => {
    const rows = [nutrient('calcium', '칼슘', { status: 'low' })];
    expect(matchMealStories(items, { ...diet, status: 'insufficient' }, analysis(rows, 'insufficient'))).toEqual([]);
    expect(matchMealStories(items, null, null)).toEqual([]);
  });

  it("통계 줄 — '먼저 하나만'의 영양소는 그 방향으로, 나머지는 줄의 판정대로, 판정하지 않은 기간은 없음", () => {
    const reference = { kind: 'rni' as const, amount: 700 };
    const sodium = statsRow({ key: 'sodium', label: '나트륨', status: 'ok', reference: { kind: 'cdrr', amount: 2300 } });
    const calcium = statsRow({ key: 'calcium', label: '칼슘', status: 'low', reference });
    expect(mealStatsStoryStatus(diet, sodium)).toBe('high');
    expect(mealStatsStoryStatus(diet, calcium)).toBe('low');
    expect(mealStatsStoryStatus({ ...diet, status: 'insufficient' }, calcium)).toBeNull();
  });
});

describe('건강식단 목록', () => {
  it('내 판정과 방향이 맞는 이야기에 표시를 달아 앞에 둔다 — 나머지는 서버가 준 차례 그대로', () => {
    const mine = analysis([nutrient('calcium', '칼슘', { status: 'low' }), nutrient('sodium', '나트륨', { status: 'ok' })]);
    expect(items.map((s) => mealStoryFlag(s, mine))).toEqual([null, null, '내 기록 · 칼슘 부족', null]);
    expect(orderMealStories(items, mine).map((s) => s.slug)).toEqual(['milk', 'soup', 'sea', 'beans']);
  });

  it('기록이 모자라거나 아직 못 받았으면 표시 없이 그대로', () => {
    const short = analysis([nutrient('calcium', '칼슘', { status: 'low' })], 'insufficient');
    expect(items.map((s) => mealStoryFlag(s, short))).toEqual([null, null, null, null]);
    expect(orderMealStories(items, undefined)).toEqual(items);
  });
});
