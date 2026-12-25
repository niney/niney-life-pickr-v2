import { describe, expect, it } from 'vitest';
import type { MealNutrientResultType } from '@repo/api-contract';
import {
  mealNutrientFillRows,
  mealNutritionAdviceAction,
  mealNutritionAdviceFoldLabel,
  mealNutritionAdviceReasonsLabel,
  mealNutritionAdviceSupplementLabel,
  mealNutritionGroupNames,
  mealNutritionGroups,
} from './nutritionGroups.js';

const n = (over: Partial<MealNutrientResultType> & Pick<MealNutrientResultType, 'key' | 'label'>): MealNutrientResultType => ({
  unit: 'mg',
  intakePerDay: 100,
  reference: { kind: 'rni', amount: 200, ear: 150 },
  upperLimit: null,
  percent: 50,
  byEnergyRatio: null,
  coverage: 1,
  status: 'low',
  supplementCandidate: false,
  recordGap: false,
  tentative: false,
  okTentative: false,
  topSources: [],
  foodSuggestions: [],
  sideSuggestions: [],
  typicalFoods: [],
  note: null,
  ...over,
});

describe('mealNutritionGroups', () => {
  it('판정의 성격으로 묶는다 — 먼저 볼 것(넘침·모자람) · 양이 늘면 채워지는 것 · 충분하거나 기준 안 · 판단 보류, 빈 묶음은 뺀다', () => {
    // 실제 14일(2026-12-25): 기록상 부족 6 · 양이 적어서 7 · 기록상 기준 안 1 · 충분 1 — 열다섯이 한 줄로 늘어서 있었다.
    const groups = mealNutritionGroups([
      n({ key: 'protein', label: '단백질', status: 'borderline', recordGap: true }),
      n({ key: 'calcium', label: '칼슘', tentative: true }),
      n({ key: 'thiamin', label: '비타민 B1(티아민)', status: 'ok' }),
      n({ key: 'sodium', label: '나트륨', status: 'ok', okTentative: true, reference: { kind: 'cdrr', amount: 2300, ear: null } }),
      n({ key: 'vitaminA', label: '비타민 A', tentative: true }),
      n({ key: 'iron', label: '철', recordGap: true }),
    ]);
    expect(groups.map((g) => [g.key, g.title, g.rows.map((r) => r.key)])).toEqual([
      ['focus', '먼저 볼 영양소', ['calcium', 'vitaminA']],
      ['amount', '먹는 양이 늘면 채워지는 영양소', ['protein', 'iron']],
      // 기록상 기준 안이 지킨 기준보다 먼저(정렬 차례).
      ['fine', '충분하거나 기준 안', ['sodium', 'thiamin']],
    ]);
    expect(groups[1]!.note).toBe('먹은 것의 구성이 아니라 양이 적어 낮게 나왔어요. 끼니가 늘면 따라와요.');
  });

  it('넘친 것(많음)도 먼저 볼 것이고, 진짜 부족이 기록상 부족보다 먼저, 판단 보류는 맨 뒤', () => {
    const groups = mealNutritionGroups([
      n({ key: 'zinc', label: '아연', status: 'unknown' }),
      n({ key: 'sodium', label: '나트륨', status: 'high' }),
      n({ key: 'calcium', label: '칼슘', tentative: true }),
      n({ key: 'vitaminC', label: '비타민 C' }),
    ]);
    expect(groups.map((g) => [g.key, g.rows.map((r) => r.key)])).toEqual([
      ['focus', ['vitaminC', 'calcium', 'sodium']],
      ['unknown', ['zinc']],
    ]);
  });

  it('접은 묶음의 이름은 넷까지, 괄호 덧말 없이', () => {
    const rows = ['단백질', '식이섬유', '철', '칼륨', '비타민 B2(리보플라빈)', '니아신(비타민 B3)', '아연'].map((label) => ({ label }));
    expect(mealNutritionGroupNames(rows)).toBe('단백질·식이섬유·철·칼륨 외 3개');
    expect(mealNutritionGroupNames(rows.slice(4))).toBe('비타민 B2·니아신·아연');
  });
});

describe('mealNutrientFillRows', () => {
  it('모자란 줄만 — 한 끼로·곁들임·많이 든 음식, 빈 것은 뺀다', () => {
    expect(
      mealNutrientFillRows(n({ key: 'calcium', label: '칼슘', foodSuggestions: ['유부 초밥'], sideSuggestions: ['우유', '요거트'], typicalFoods: ['우유·요거트·치즈', '두부'] })),
    ).toEqual([
      { label: '한 끼로', value: '유부 초밥' },
      { label: '곁들임', value: '우유·요거트' },
      { label: '많이 든 음식', value: '우유·요거트·치즈, 두부' },
    ]);
    expect(mealNutrientFillRows(n({ key: 'vitaminC', label: '비타민 C', sideSuggestions: ['파프리카'] }))).toEqual([
      { label: '곁들임', value: '파프리카' },
    ]);
    // 충분·많음은 채우는 법이 없다.
    expect(mealNutrientFillRows(n({ key: 'thiamin', label: '비타민 B1', status: 'ok', typicalFoods: ['돼지고기'] }))).toEqual([]);
    expect(mealNutrientFillRows(n({ key: 'sodium', label: '나트륨', status: 'high', typicalFoods: ['라면'] }))).toEqual([]);
  });
});

describe('조언 카드', () => {
  it("단추는 하나 — 조언이 없거나 지난 조언이면 받기, 지금 점검과 같은 조언이면 다시 쓰기", () => {
    expect(mealNutritionAdviceAction(undefined)).toBe('request');
    expect(mealNutritionAdviceAction({ advice: null, stale: false })).toBe('request');
    expect(mealNutritionAdviceAction({ advice: {}, stale: true })).toBe('request');
    expect(mealNutritionAdviceAction({ advice: {}, stale: false })).toBe('rewrite');
    expect(mealNutritionAdviceFoldLabel('2026-12-22', 14)).toBe('지난 조언 보기 · 2026-12-22 · 최근 14일 기준');
  });

  it('접는 근거·영양제의 머리 — 영양소 이름은 넷까지, 괄호 덧말 없이', () => {
    expect(mealNutritionAdviceReasonsLabel(6)).toBe('영양소별 근거 보기 (6)');
    expect(mealNutritionAdviceSupplementLabel([{ label: '비타민 D' }, { label: '칼슘' }])).toBe('영양제를 고려한다면 · 비타민 D·칼슘');
    expect(
      mealNutritionAdviceSupplementLabel(['비타민 D', '비타민 C', '비타민 A', '칼슘', '엽산', '비타민 B2(리보플라빈)'].map((label) => ({ label }))),
    ).toBe('영양제를 고려한다면 · 비타민 D·비타민 C·비타민 A·칼슘 외 2개');
  });
});
