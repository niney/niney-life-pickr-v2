import { describe, expect, it } from 'vitest';
import { MealExtraKind, MealItemSource, MealPortion, MealSlot, MealType } from '@repo/api-contract';
import {
  MEAL_EXTRA_KINDS,
  MEAL_ITEM_SOURCES,
  MEAL_PORTIONS,
  MEAL_SLOTS,
  MEAL_TYPES,
  guessMealSlotFromHour,
} from '@repo/utils';
import { computeMealStats, type StatEntryRow } from './meal-stats.service.js';

// 통계는 순수 함수 — DB 없이 검증한다.

const item = (
  name: string,
  opts: Partial<{ dishType: string; mainIngredient: string; cuisine: string; isMain: boolean }> = {},
): StatEntryRow['items'][number] => ({
  name,
  nameNorm: name.replace(/\s+/g, ''),
  dishType: opts.dishType ?? null,
  mainIngredient: opts.mainIngredient ?? null,
  cuisine: opts.cuisine ?? null,
  isMain: opts.isMain ?? true,
});

describe('meal 계약 ↔ @repo/utils 키 목록 동기화', () => {
  it('slot/type/portion/itemSource/extra 키와 순서가 같다', () => {
    expect(MealSlot.options).toEqual([...MEAL_SLOTS]);
    expect(MealType.options).toEqual([...MEAL_TYPES]);
    expect(MealPortion.options).toEqual([...MEAL_PORTIONS]);
    expect(MealItemSource.options).toEqual([...MEAL_ITEM_SOURCES]);
    expect(MealExtraKind.options).toEqual([...MEAL_EXTRA_KINDS]);
  });
  it('끼니 추정 경계', () => {
    expect(guessMealSlotFromHour(7)).toBe('breakfast');
    expect(guessMealSlotFromHour(12)).toBe('lunch');
    expect(guessMealSlotFromHour(15)).toBe('snack');
    expect(guessMealSlotFromHour(19)).toBe('dinner');
    expect(guessMealSlotFromHour(23)).toBe('late_night');
    expect(guessMealSlotFromHour(2)).toBe('late_night');
  });
});

describe('computeMealStats', () => {
  const rows: StatEntryRow[] = [
    {
      eatenDate: '2026-08-18',
      slot: 'lunch',
      mealType: 'dining_out',
      items: [
        item('김치찌개', { dishType: 'stew', mainIngredient: 'pork', cuisine: 'korean' }),
        item('공깃밥', { dishType: 'rice', mainIngredient: 'grain', cuisine: 'korean' }),
        item('김치', { dishType: 'kimchi', mainIngredient: 'vegetable', isMain: false }),
      ],
    },
    {
      eatenDate: '2026-08-19',
      slot: 'dinner',
      mealType: 'home',
      items: [item('된장찌개', { dishType: 'stew', mainIngredient: 'tofu_bean', cuisine: 'korean' })],
    },
    {
      // 김치찌개 재등장 — 3일 간격이라 겹침으로 잡힌다.
      eatenDate: '2026-08-21',
      slot: 'lunch',
      mealType: 'dining_out',
      items: [item('김치찌개', { dishType: 'stew', mainIngredient: 'pork', cuisine: 'korean' })],
    },
    {
      eatenDate: '2026-08-22',
      slot: 'breakfast',
      mealType: null,
      items: [item('토스트', { dishType: 'bakery', mainIngredient: 'grain', cuisine: 'western' })],
    },
  ];

  const stats = computeMealStats(rows, '2026-08-16', '2026-08-22', '2026-08-22');

  it('기간·건수·기록일', () => {
    expect(stats.entryCount).toBe(4);
    expect(stats.itemCount).toBe(6);
    expect(stats.recordedDays).toBe(4);
    expect(stats.totalDays).toBe(7);
    expect(stats.byDate).toHaveLength(7);
    expect(stats.byDate.find((d) => d.date === '2026-08-20')?.count).toBe(0);
  });

  it('분포는 주식만 — 반찬(김치)은 dishType 분포에서 빠진다', () => {
    expect(stats.byDishType.find((b) => b.key === 'kimchi')).toBeUndefined();
    expect(stats.byDishType[0]).toMatchObject({ key: 'stew', label: '찌개·전골', count: 3 });
    expect(stats.byMainIngredient.find((b) => b.key === 'pork')?.count).toBe(2);
    // 끼니 단위 — 8/18 점심의 김치찌개·공깃밥은 둘 다 한식이지만 한식 끼니는 하나(8/18·8/19·8/21).
    expect(stats.byCuisine.find((b) => b.key === 'korean')?.count).toBe(3);
    expect(stats.byMealType.find((b) => b.key === 'dining_out')?.count).toBe(2);
  });

  it("분포는 끼니 수 — 한 끼에 같은 분류의 주식이 둘이어도 한 끼(막대 이름이 '끼니 수'다)", () => {
    // 실제 기록(2026-12): 오징어튀김+치킨, 유린기+탕수육 — 항목으로 세면 4, 끼니로 세면 2.
    const s = computeMealStats(
      [
        {
          eatenDate: '2026-12-11',
          slot: 'dinner',
          mealType: null,
          items: [item('오징어튀김', { dishType: 'fried' }), item('치킨', { dishType: 'fried' })],
        },
        {
          eatenDate: '2026-12-18',
          slot: 'lunch',
          mealType: null,
          items: [item('유린기', { dishType: 'fried' }), item('탕수육', { dishType: 'fried' })],
        },
      ],
      '2026-12-11',
      '2026-12-18',
      '2026-12-18',
    );
    expect(s.byDishType).toEqual([{ key: 'fried', label: '튀김', count: 2 }]);
  });

  it('자주 먹은 음식은 먹은 끼니 수 — 같은 날 점심·저녁이면 둘, 한 끼에 두 번 적어도 하나(겹침은 그대로 날로 센다)', () => {
    const chicken = () => item('치킨', { dishType: 'fried' });
    const s = computeMealStats(
      [
        { eatenDate: '2026-10-31', slot: 'lunch', mealType: null, items: [chicken()] },
        { eatenDate: '2026-10-31', slot: 'dinner', mealType: null, items: [chicken()] },
        { eatenDate: '2026-11-03', slot: 'dinner', mealType: null, items: [chicken(), chicken()] },
      ],
      '2026-10-31',
      '2026-11-03',
      '2026-11-03',
    );
    expect(s.topFoods).toEqual([{ name: '치킨', count: 3, lastEatenDate: '2026-11-03' }]);
    // 겹침(7일 안에 다시 먹은 주식)은 먹은 날로 — 10/31·11/03 두 날 중 다시 먹은 것 하나.
    expect(s.repeatRate).toBeCloseTo(0.5, 3);
  });

  it('끼니 분포는 하루 순서대로 정렬', () => {
    expect(stats.bySlot.map((b) => b.key)).toEqual(['breakfast', 'lunch', 'dinner']);
    expect(stats.bySlot[1]).toMatchObject({ label: '점심', count: 2 });
  });

  it('많이 먹은 음식·겹침 비율·연속 일수', () => {
    // 한 번 먹은 것(공깃밥·된장찌개·토스트)은 '자주 먹은 음식'이 아니다.
    expect(stats.topFoods).toEqual([{ name: '김치찌개', count: 2, lastEatenDate: '2026-08-21' }]);
    // 주식 등장 5회(김치찌개 2 + 공깃밥·된장찌개·토스트) 중 7일 내 재등장 1회.
    expect(stats.repeatRate).toBeCloseTo(0.2, 3);
    // 8/22·8/21 연속, 8/20 은 비어 있다.
    expect(stats.streakDays).toBe(2);
  });

  it('연속은 고른 기간과 상관없다 — 기간 앞까지 이어진 기록도 센다', () => {
    // 기간(8/21~8/22) 앞의 8/18~8/20 도 기록했다.
    const recorded = ['2026-08-18', '2026-08-19', '2026-08-20', '2026-08-21', '2026-08-22'];
    const inRange = rows.filter((r) => r.eatenDate >= '2026-08-21');
    const s = computeMealStats(inRange, '2026-08-21', '2026-08-22', '2026-08-22', [], [], recorded);
    expect(s.streakDays).toBe(5);
    // 기간의 기록일 수는 그대로 기간 안에서만.
    expect([s.recordedDays, s.totalDays]).toEqual([2, 2]);
    // 지난 기간을 봐도 지금의 연속이다.
    expect(computeMealStats([], '2026-07-01', '2026-07-31', '2026-08-22', [], [], recorded).streakDays).toBe(5);
  });

  it('오늘 기록이 없으면 어제까지의 연속을 센다', () => {
    const s = computeMealStats(rows, '2026-08-16', '2026-08-23', '2026-08-23');
    expect(s.streakDays).toBe(2);
  });

  it('주간 관찰도 오늘 기록 전이면 어제까지로 본다 — 매일 적는 사람에게 자정 직후 "기록 빈도가 줄었어요"가 뜨지 않는다', () => {
    // 11/13~11/26 을 하루도 빠짐없이 한 끼씩(14일). 오늘(11/27)은 아직 기록 전.
    const daily: StatEntryRow[] = Array.from({ length: 14 }, (_, i) => ({
      eatenDate: `2026-11-${13 + i}`,
      slot: 'dinner',
      mealType: null,
      items: [item(`메뉴${i}`)],
    }));
    const before = computeMealStats(daily, '2026-10-29', '2026-11-27', '2026-11-27');
    const activity = before.insights.find((x) => x.key === 'weekly-activity')!;
    // 어제(11/26)를 끝으로 7일 대 7일 — 오늘을 넣으면 6일 대 7일이라 '줄었어요'였다.
    expect(activity.title).toBe('기록 흐름이 비슷하게 이어졌어요');
    expect(activity.detail).toBe('최근 7일은 7일·7끼, 직전 7일은 7일·7끼를 기록했어요.');
    // 오늘 기록이 생기면 오늘까지로 본다.
    const today: StatEntryRow = { eatenDate: '2026-11-27', slot: 'lunch', mealType: null, items: [item('오늘')] };
    const after = computeMealStats([...daily, today], '2026-10-29', '2026-11-27', '2026-11-27');
    expect(after.insights.find((x) => x.key === 'weekly-activity')!.detail).toBe(
      '최근 7일은 7일·7끼, 직전 7일은 7일·7끼를 기록했어요.',
    );
    // 지난 기간(끝이 오늘이 아님)은 그대로.
    const past = computeMealStats(daily, '2026-11-13', '2026-11-26', '2026-11-27');
    expect(past.insights.find((x) => x.key === 'weekly-activity')!.detail).toContain('최근 7일은 7일·7끼');
  });

  it('빈 기간', () => {
    const s = computeMealStats([], '2026-08-01', '2026-08-03', '2026-08-03');
    expect(s).toMatchObject({ entryCount: 0, itemCount: 0, recordedDays: 0, totalDays: 3, repeatRate: 0, streakDays: 0 });
    expect(s.byDate.every((d) => d.count === 0)).toBe(true);
  });

  it('분류가 비어 있으면 미분류 버킷', () => {
    const s = computeMealStats(
      [{ eatenDate: '2026-08-22', slot: 'lunch', mealType: null, items: [item('알 수 없음')] }],
      '2026-08-22',
      '2026-08-22',
      '2026-08-22',
    );
    expect(s.byDishType[0]).toMatchObject({ key: 'unknown', label: '미분류', count: 1 });
  });

  it('분류가 비었어도 이름으로 알면 그 버킷 — 카탈로그에 없는 식당 메뉴 이름', () => {
    const s = computeMealStats(
      [{ eatenDate: '2026-08-22', slot: 'lunch', mealType: null, items: [item('돼지고기 애호박 고추장찌개'), item('토마토 미트소스 파스타')] }],
      '2026-08-22',
      '2026-08-22',
      '2026-08-22',
    );
    expect(s.byDishType.map((b) => b.key).sort()).toEqual(['noodle', 'stew']);
    expect(s.byMainIngredient.map((b) => b.key).sort()).toEqual(['grain', 'pork']);
  });

  it('주식 영양 커버리지가 낮으면 불완전한 하루 평균을 숨기고 근거 비율만 낸다', () => {
    const r = computeMealStats(
      [
        {
          eatenDate: '2026-08-20',
          slot: 'lunch',
          mealType: null,
          items: [
            { name: '라면', nameNorm: '라면', dishType: null, mainIngredient: null, cuisine: null, isMain: true, kcal: 528, proteinG: 12, sodiumMg: 1800 },
            { name: '양념치킨', nameNorm: '양념치킨', dishType: null, mainIngredient: null, cuisine: null, isMain: true, kcal: null, proteinG: null, sodiumMg: null },
          ],
        },
      ],
      '2026-08-20',
      '2026-08-21',
      '2026-08-21',
    );
    expect(r.nutrition.avgKcalPerDay).toBeNull();
    expect(r.nutrition.avgProteinGPerDay).toBeNull();
    expect(r.nutrition.itemsWithNutrition).toBe(1);
    expect(r.nutrition.coverage).toBe(0.5);
    expect(r.nutrition.mainItemCoverage).toBe(0.5);
    expect(r.nutrition.directCoverage).toBe(0.5);
    expect(r.nutrition.estimatedCoverage).toBe(0);
    expect(r.nutrition.averageReliable).toBe(false);
  });

  it('영양 값이 하나도 없으면 평균은 null 이다 — 0 으로 보이면 안 굶은 걸 굶었다고 말하게 된다', () => {
    const r = computeMealStats(
      [
        {
          eatenDate: '2026-08-20',
          slot: 'lunch',
          mealType: null,
          items: [{ name: '양념치킨', nameNorm: '양념치킨', dishType: null, mainIngredient: null, cuisine: null, isMain: true, kcal: null }],
        },
      ],
      '2026-08-20',
      '2026-08-21',
      '2026-08-21',
    );
    expect(r.nutrition.avgKcalPerDay).toBeNull();
    expect(r.nutrition.coverage).toBe(0);
  });

  it('하루 평균은 두 끼 이상 기록한 날만 — 한 끼만 적은 날은 평균에서 빠진다(영양 탭 점검과 같은 셈)', () => {
    const meal = (eatenDate: string, slot: string, kcal: number, sodiumMg: number) => ({
      eatenDate,
      slot,
      mealType: null,
      items: [{ name: '밥', nameNorm: '밥', dishType: null, mainIngredient: null, cuisine: null, isMain: true, kcal, proteinG: 10, sodiumMg }],
    });
    const r = computeMealStats(
      [
        meal('2026-08-20', 'lunch', 600, 1000),
        meal('2026-08-20', 'dinner', 900, 1500),
        meal('2026-08-21', 'lunch', 300, 800),
      ],
      '2026-08-20',
      '2026-08-21',
      '2026-08-21',
    );
    // 예전 셈(기록한 모든 날)이면 (600+900+300)/2 = 900.
    expect(r.nutrition.avgKcalPerDay).toBe(1500);
    expect(r.nutrition.avgSodiumMgPerDay).toBe(2500);
    expect(r.nutrition.avgProteinGPerDay).toBe(20);
    // 정보 비율은 기간의 모든 기록으로 본다.
    expect(r.nutrition.itemsWithNutrition).toBe(3);
    expect(r.nutrition.coverage).toBe(1);
  });

  it("한 끼만 적었어도 남은 두 끼를 '안 먹음'으로 표시한 날은 평균에 든다 — 하나만 표시했거나 기록한 끼니에 붙은 표시로는 모자라다", () => {
    const meal = (eatenDate: string, slot: string, kcal: number) => ({
      eatenDate,
      slot,
      mealType: null,
      items: [{ name: '밥', nameNorm: '밥', dishType: null, mainIngredient: null, cuisine: null, isMain: true, kcal, proteinG: 10, sodiumMg: 100 }],
    });
    const r = computeMealStats(
      [meal('2026-08-20', 'lunch', 600), meal('2026-08-21', 'lunch', 500)],
      '2026-08-20',
      '2026-08-21',
      '2026-08-21',
      [],
      [
        { date: '2026-08-20', slot: 'breakfast' },
        { date: '2026-08-20', slot: 'dinner' },
        // 기록한 점심에 붙은 표시는 세지 않는다 — 8/21 은 저녁 하나만 표시라 아침을 몰라 그대로 빠진다.
        { date: '2026-08-21', slot: 'lunch' },
        { date: '2026-08-21', slot: 'dinner' },
      ],
    );
    expect(r.nutrition.avgKcalPerDay).toBe(600);
  });

  it('두 끼 이상 기록한 날이 없으면 하루 평균은 null', () => {
    const r = computeMealStats(
      [
        {
          eatenDate: '2026-08-20',
          slot: 'lunch',
          mealType: null,
          items: [{ name: '밥', nameNorm: '밥', dishType: null, mainIngredient: null, cuisine: null, isMain: true, kcal: 500 }],
        },
      ],
      '2026-08-20',
      '2026-08-21',
      '2026-08-21',
    );
    expect(r.nutrition.avgKcalPerDay).toBeNull();
    expect(r.nutrition.averageReliable).toBe(true);
  });

  it('추천 선택·실제 기록·평가와 수락률을 집계한다', () => {
    const r = computeMealStats([], '2026-08-20', '2026-08-21', '2026-08-21', [
      { feedbackJson: JSON.stringify({ pickedName: '김치찌개', eatenEntryId: 'e1', rating: 1 }), events: [{ kind: 'shown' }, { kind: 'candidate_rated' }] },
      { feedbackJson: JSON.stringify({ pickedName: '비빔밥', eatenEntryId: null, rating: null }), events: [{ kind: 'shown' }, { kind: 'dismissed' }] },
      { feedbackJson: JSON.stringify({ pickedName: null, eatenEntryId: null, rating: -1 }), events: [{ kind: 'shown' }] },
      { feedbackJson: '{bad json' },
    ]);
    expect(r.recommendation).toEqual({
      chosenCount: 2,
      loggedCount: 1,
      ratedCount: 2,
      acceptanceRate: 0.5,
      shownCount: 3,
      dismissedCount: 1,
      candidateRatedCount: 1,
      pickRate: 0.667,
      loggedFromShownRate: 0.333,
    });
  });
});
