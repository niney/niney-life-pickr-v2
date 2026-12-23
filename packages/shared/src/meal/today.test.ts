import { describe, expect, it } from 'vitest';
import type { MealEntryType } from '@repo/api-contract';
import { mealTodayEnergy, mealTodayTiles } from './today.js';

// 식단 홈의 오늘 칸(웹·앱 공통).

const item = (name: string, kcal: number | null) =>
  ({ name, menuName: null, isMain: true, kcal, nutritionBasis: kcal === null ? 'missing' : 'serving' }) as unknown as MealEntryType['items'][number];
const entry = (id: string, slot: MealEntryType['slot'], items: MealEntryType['items']) =>
  ({ id, slot, items }) as unknown as MealEntryType;

describe('mealTodayTiles', () => {
  it('네 칸 — 야식은 간식 칸에 모으고, 이름은 셋까지', () => {
    const tiles = mealTodayTiles([
      entry('a', 'lunch', [item('김치찌개', 400), item('밥', 300), item('김치', 20), item('김', 10), item('달걀', 80)]),
      entry('b', 'late_night', [item('라면', 500)]),
    ]);
    expect(tiles.map((t) => [t.slot, t.entry?.id ?? null, t.foods, t.kcal])).toEqual([
      ['breakfast', null, '', null],
      ['lunch', 'a', '김치찌개, 밥, 김치 외 2', 810],
      ['dinner', null, '', null],
      ['snack', 'b', '라면', 500],
    ]);
  });

  it("'안 먹음'은 기록이 없는 칸에만", () => {
    const tiles = mealTodayTiles([entry('a', 'lunch', [item('밥', 300)])], ['breakfast', 'lunch']);
    expect(tiles.filter((t) => t.skipped).map((t) => t.slot)).toEqual(['breakfast']);
  });
});

describe('mealTodayEnergy', () => {
  it('아는 열량만 더하고, 필요량이나 열량을 모르면 비율은 없다', () => {
    const entries = [entry('a', 'lunch', [item('밥', 300), item('이름 모를 국', null)])];
    expect(mealTodayEnergy(entries, 2400)).toEqual({ kcal: 300, percent: 13 });
    expect(mealTodayEnergy(entries, null).percent).toBeNull();
    expect(mealTodayEnergy([], 2400)).toEqual({ kcal: null, percent: null });
  });
});
