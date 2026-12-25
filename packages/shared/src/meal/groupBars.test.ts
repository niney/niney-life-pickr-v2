import { describe, expect, it } from 'vitest';
import type { MealGroupNutrientType, MealGroupNutritionType } from '@repo/api-contract';
import {
  flaggedNutrients,
  mealBarJudgment,
  mealBarRows,
  mealGroupBasisText,
  mealGroupCountText,
  mealGroupLinks,
  mealGroupMacroRows,
} from './groupBars.js';
import { statsResult, statsRow } from './stats.fixture.js';

// 분포 막대와 묶음 카드(웹·앱 공통).

const nutrient = (key: MealGroupNutrientType['key'], label: string, share: number): MealGroupNutrientType => ({
  key,
  label,
  unit: 'mg',
  amount: 100,
  share,
});
const group = (over: Partial<MealGroupNutritionType> & Pick<MealGroupNutritionType, 'key' | 'label'>): MealGroupNutritionType => ({
  mainCount: 3,
  sideCount: 0,
  mainMeals: 3,
  sideMeals: 0,
  knownCount: 3,
  macroKnownCount: 2,
  kcalPerItem: 500,
  nutrients: [],
  highlights: [],
  foods: [],
  composition: null,
  ...over,
});

describe('mealBarRows', () => {
  const counts = Array.from({ length: 10 }, (_, i) => ({ key: `k${i}`, label: `묶음 ${i}`, count: 10 - i }));
  const groups = [
    group({ key: 'soup', label: '국물', nutrients: [nutrient('kcal', '열량', 0.2), nutrient('sodium', '나트륨', 0.45)] }),
    group({ key: 'fried', label: '튀김', nutrients: [nutrient('kcal', '열량', 0.3), nutrient('sodium', '나트륨', 0.06)] }),
    group({ key: 'raw', label: '회', nutrients: [] }),
  ];

  it('끼니 수는 준 차례대로 여덟 개까지', () => {
    const { rows, max } = mealBarRows('count', counts, undefined);
    expect(rows).toHaveLength(8);
    expect(rows[0]).toEqual({ key: 'k0', label: '묶음 0', value: 10, text: '10' });
    expect(max).toBe(10);
  });

  it('열량·나트륨은 몫이 큰 순, 값을 모르는 묶음은 뺀다', () => {
    expect(mealBarRows('kcal', counts, groups).rows.map((r) => `${r.label} ${r.text}`)).toEqual(['튀김 30%', '국물 20%']);
    expect(mealBarRows('sodium', counts, groups).rows.map((r) => `${r.label} ${r.text}`)).toEqual(['국물 45%', '튀김 6%']);
    expect(mealBarRows('kcal', counts, undefined).rows).toEqual([]);
  });
});

describe('묶음 카드', () => {
  const soup = group({
    key: 'soup',
    label: '국물',
    nutrients: [nutrient('kcal', '열량', 0.2), nutrient('sodium', '나트륨', 0.45), nutrient('protein', '단백질', 0.22)],
    highlights: [nutrient('calcium', '칼슘', 0.3)],
  });

  it('열량 몫보다 크게 치우친 영양소를 가르고, 모르는 값은 null', () => {
    expect(mealGroupMacroRows(soup).map((r) => [r.label, r.share, r.over])).toEqual([
      ['열량', 0.2, false],
      ['탄수화물', null, false],
      ['단백질', 0.22, false],
      ['지방', null, false],
      ['나트륨', 0.45, true],
    ]);
  });

  it('판정과 잇는 문장 — 많은 것은 치우쳤을 때만, 모자란 것은 20% 이상 채웠을 때, 많음이 먼저', () => {
    const flags = flaggedNutrients('ok', [
      { key: 'calcium', status: 'low' },
      { key: 'sodium', status: 'high' },
      { key: 'protein', status: 'ok' },
    ]);
    expect(mealGroupLinks(soup, flags).map((l) => [l.label, l.status])).toEqual([
      ['나트륨', 'high'],
      ['칼슘', 'low'],
    ]);
    const light = group({ key: 'x', label: 'x', nutrients: [nutrient('kcal', '열량', 0.3), nutrient('sodium', '나트륨', 0.3)] });
    expect(mealGroupLinks(light, flags)).toEqual([]);
  });

  it('기록이 모자라 판단하지 않은 기간이면 잇지 않는다', () => {
    expect(flaggedNutrients('insufficient', [{ key: 'sodium', status: 'high' }]).size).toBe(0);
  });

  it('횟수와 어림의 바탕', () => {
    // 머리는 끼니 수(막대의 '끼니 수'와 같은 셈), 맨 아래 바탕은 기록(항목) 수.
    expect(mealGroupCountText({ mainMeals: 12, sideMeals: 3 })).toBe('주식 12끼 · 반찬 3끼');
    expect(mealGroupCountText({ mainMeals: 12, sideMeals: 0 })).toBe('주식 12끼');
    expect(mealGroupBasisText(soup)).toBe('기록 3개 중 열량 3개 · 탄수화물·지방 2개 반영 · 표준 영양값으로 어림');
  });
});

describe('mealBarJudgment', () => {
  const data = statsResult({
    rows: [
      statsRow({ key: 'kcal', label: '열량', unit: 'kcal', intakePerDay: 1800, percent: 75, reference: { kind: 'eer', amount: 2400 } }),
      statsRow({ key: 'sodium', label: '나트륨', intakePerDay: 3000, percent: 130, status: 'high', reference: { kind: 'cdrr', amount: 2300 } }),
    ],
  });

  it('열량은 필요량과, 나트륨은 섭취기준과 — 많음만 표시한다', () => {
    expect(mealBarJudgment('kcal', data)).toMatchObject({ amount: '1,800kcal', versus: '필요량 2,400kcal의 75%', high: false });
    expect(mealBarJudgment('sodium', data)).toMatchObject({ amount: '3,000mg', high: true });
  });

  it('평균에 든 날이 없거나 아직 안 왔으면 null', () => {
    expect(mealBarJudgment('kcal', { ...data, analyzedDays: 0 })).toBeNull();
    expect(mealBarJudgment('kcal', undefined)).toBeNull();
  });
});
