import { describe, expect, it } from 'vitest';
import type { MealStatsNutrientKeyType, MealStatsNutrientRowType } from '@repo/api-contract';
import { isSaltyDiet, summarizeDiet, type DietCounts, type DietSummaryInput } from './meal-diet-summary.js';

// 통계 '한눈에' — 다섯 축을 먹은 양 대비로 판정하고 근거 두 줄(영양·먹은 것)과 한 줄 결론·먼저 하나만을 낸다.

const LABEL: Partial<Record<MealStatsNutrientKeyType, string>> = {
  sodium: '나트륨',
  fat: '지방',
  saturatedFat: '포화지방',
  vitaminA: '비타민 A',
  vitaminC: '비타민 C',
  folate: '엽산',
  potassium: '칼륨',
  fiber: '식이섬유',
  calcium: '칼슘',
  vitaminD: '비타민 D',
  protein: '단백질',
  iron: '철',
  thiamin: '비타민 B1(티아민)',
};

const row = (key: MealStatsNutrientKeyType, over: Partial<MealStatsNutrientRowType> = {}): MealStatsNutrientRowType => ({
  key,
  label: LABEL[key] ?? key,
  unit: 'mg',
  group: 'micro',
  parent: null,
  intakePerDay: 100,
  coverage: 1,
  reference: { kind: 'rni', amount: 100 },
  percent: 100,
  energyShare: null,
  energyRange: null,
  status: 'ok',
  recordGap: false,
  tentative: false,
  okTentative: false,
  note: null,
  daily: [],
  topFoods: [],
  ...over,
});

const COUNTS: DietCounts = { meals: 43, days: 29, soupNoodle: 32, fried: 8, vegSide: 2, fruit: 0, dairy: 0, noFruitDays: 0, noDairyDays: 0 };

// 실제 계정의 한 달과 같은 모양 — 하루 양은 기준 아래인데 먹은 양 대비로는 짜고, 채소·과일·칼슘이 모자라고, 단백질은 넉넉하다.
const SALTY: DietSummaryInput = {
  rows: [
    row('sodium', {
      percent: 87,
      reference: { kind: 'cdrr', amount: 2300 },
      topFoods: [
        { name: '라면', share: 0.16, count: 5 },
        { name: '부대찌개', share: 0.12, count: 4 },
        { name: '김치찌개', share: 0.07, count: 2 },
        { name: '칼국수', share: 0.03, count: 1 },
      ],
    }),
    row('fat', { reference: null, percent: null, status: null, energyShare: 0.33, energyRange: { min: 0.15, max: 0.3 } }),
    row('saturatedFat', {
      reference: null,
      percent: null,
      status: null,
      energyShare: 0.09,
      energyRange: { min: null, max: 0.07 },
      topFoods: [{ name: '부대찌개', share: 0.16, count: 4 }],
    }),
    row('vitaminA', { percent: 16, status: 'low' }),
    row('vitaminC', { percent: 16, status: 'low' }),
    row('folate', { percent: 28, status: 'low' }),
    row('potassium', { percent: 35, status: 'low' }),
    row('fiber', { percent: 44, status: 'low' }),
    row('calcium', { percent: 25, status: 'low' }),
    row('vitaminD', { percent: 11, status: 'low' }),
    row('protein', {
      percent: 82,
      status: 'borderline',
      recordGap: true,
      topFoods: [
        { name: '부대찌개', share: 0.1, count: 4 },
        { name: '치킨', share: 0.09, count: 5 },
        { name: '수육', share: 0.06, count: 1 },
      ],
    }),
    row('iron', { percent: 68, status: 'low', recordGap: true }),
    row('thiamin', { percent: 89, status: 'borderline', recordGap: true }),
  ],
  ratios: new Map<MealStatsNutrientKeyType, number | null>([
    ['sodium', 2.05],
    ['vitaminA', 0.38],
    ['vitaminC', 0.37],
    ['folate', 0.65],
    ['potassium', 0.81],
    ['fiber', 1.04],
    ['calcium', 0.59],
    ['vitaminD', 0.25],
    ['protein', 1.92],
    ['iron', 1.5],
    ['thiamin', 2],
  ]),
  judged: true,
  sparse: false,
  sodiumDaysOver: 12,
  counts: COUNTS,
  totalKcal: 32_562,
  dishTypeByFood: new Map([
    ['라면', 'noodle'],
    ['부대찌개', 'stew'],
    ['김치찌개', 'stew'],
  ]),
};

const axisOf = (s: ReturnType<typeof summarizeDiet>, key: string) => s.axes.find((a) => a.key === key)!;
const withRows = (base: DietSummaryInput, patch: Partial<Record<MealStatsNutrientKeyType, Partial<MealStatsNutrientRowType>>>): DietSummaryInput => ({
  ...base,
  rows: base.rows.map((r) => ({ ...r, ...(patch[r.key] ?? {}) })),
});

describe('isSaltyDiet', () => {
  it('하루 양이 기준을 넘었거나, 먹은 양 대비로 기준의 1.5배를 넘으면 짠 식단 — 추천·한 끼 제안이 같이 쓴다', () => {
    expect(isSaltyDiet({ status: 'high', byEnergyRatio: 1.2 })).toBe(true);
    expect(isSaltyDiet({ status: 'ok', byEnergyRatio: 2.02 })).toBe(true);
    // 조금 높은 정도(한눈에의 '조금 많음')로는 켜지 않는다.
    expect(isSaltyDiet({ status: 'ok', byEnergyRatio: 1.5 })).toBe(false);
    // 값이 없는 옛 점검·판정을 미룬 기간·나트륨 줄이 없을 때.
    expect(isSaltyDiet({ status: 'ok' })).toBe(false);
    expect(isSaltyDiet({ status: 'unknown', byEnergyRatio: null })).toBe(false);
    expect(isSaltyDiet(undefined)).toBe(false);
  });
});

describe('summarizeDiet', () => {
  it('하루 양은 기준 안이어도 먹은 양 대비로 판정한다 — 짠맛 많음, 근거는 넘은 날 수와 국물·면 끼니', () => {
    const s = summarizeDiet(SALTY);
    expect(axisOf(s, 'salt')).toMatchObject({
      kind: 'limit',
      verdict: 'high',
      ratio: 2.05,
      // 두 기준을 한 줄에 — 판정(먹은 양 대비)과 아래 영양소 줄의 숫자(기록한 하루 평균)를 이름 붙여 함께.
      nutrientNote: '하루 필요 열량만큼 먹으면 기준의 약 2.1배 · 기록한 하루 평균은 87% · 기준을 넘은 날 12일',
      foodNote: '국·찌개·면 32끼 · 라면 5끼',
      nutrients: ['sodium'],
      lead: 'sodium',
    });
    expect(s.headline).toBe('먹는 양에 비해 짠 편이고, 채소·과일·칼슘 쪽이 모자라요.');
    expect(s.mealsPerDay).toBe(1.5);
    expect(s.kcalPerMeal).toBe(757);
    expect(s.counts).toEqual({ meals: 43, soupNoodle: 32, fried: 8, vegSide: 2, fruit: 0, dairy: 0 });
  });

  it('기름 — 포화지방·지방의 열량 중 비율 가운데 더 넘친 쪽으로, 조금 넘으면 조금 많음', () => {
    const s = summarizeDiet(SALTY);
    // 포화지방 9% ÷ 7% = 1.29, 지방 33% ÷ 30% = 1.1.
    expect(axisOf(s, 'fat')).toMatchObject({
      verdict: 'slightly_high',
      ratio: 1.29,
      nutrientNote: '포화지방이 열량의 9% (7% 미만 권장)',
      foodNote: '튀김 8끼 · 부대찌개 4끼',
      // 판정을 정한 쪽 — 줄을 누르면 지방이 아니라 포화지방의 흐름이 열린다.
      lead: 'saturatedFat',
    });
    // 청소년(포화지방 기준 없음)은 지방 비율만 본다.
    const teen = summarizeDiet(withRows(SALTY, { saturatedFat: { energyRange: null } }));
    expect(axisOf(teen, 'fat')).toMatchObject({
      verdict: 'slightly_high',
      ratio: 1.1,
      nutrientNote: '지방이 열량의 33% (적정 15~30%)',
      lead: 'fat',
    });
    // 반올림하면 한계와 같아지는 만큼만 넘었으면 소수 첫째까지 — '7% (7% 미만 권장)'인데 '조금 많음'으로 보이지 않게.
    const edge = summarizeDiet(withRows(SALTY, { fat: { energyShare: 0.28 }, saturatedFat: { energyShare: 0.073 } }));
    expect(axisOf(edge, 'fat')).toMatchObject({ verdict: 'slightly_high', nutrientNote: '포화지방이 열량의 7.3% (7% 미만 권장)' });
  });

  it("기록이 적으면(sparse) 모자란 축은 단정하지 않는다 — 결론은 '기록상 모자라요', 먼저 하나만은 안 적은 것부터", () => {
    const s = summarizeDiet({ ...SALTY, sparse: true });
    expect(s.axes.map((a) => [a.key, a.verdict, a.tentative])).toEqual([
      ['salt', 'high', false],
      ['fat', 'slightly_high', false],
      ['produce', 'low', true],
      ['calcium', 'low', true],
      ['protein', 'ok', false],
    ]);
    expect(s.headline).toBe('먹는 양에 비해 짠 편이고, 채소·과일·칼슘은 기록상 모자라요.');
    // 넘친 축이 없으면 모자란 축이 먼저 하나만 — 안 적은 것인지부터 묻는다.
    const calm = summarizeDiet({
      ...withRows(SALTY, { fat: { energyShare: 0.25 }, saturatedFat: { energyShare: 0.05 } }),
      ratios: new Map([...SALTY.ratios, ['sodium', 0.8]]),
      sodiumDaysOver: 0,
      sparse: true,
    });
    expect(calm.headline).toBe('채소·과일·칼슘은 기록상 모자라요.');
    expect(calm.focus?.text).toBe('먹고도 안 적은 우유·요거트가 있으면 함께 적어 주세요. 안 먹었다면 하루 한 번 곁들이면 칼슘이 가장 쉽게 채워져요.');
    // 기록이 넉넉하면 예전처럼 단정한다.
    expect(summarizeDiet(SALTY).axes.every((a) => !a.tentative)).toBe(true);
  });

  it("먹은 것 근거 — 적힌 것이 없으면 '기록 없음', '없음'이라고 답한 날이 있으면 안 먹은 날 수", () => {
    const notes = (counts: Partial<DietCounts>) => {
      const s = summarizeDiet({ ...SALTY, counts: { ...COUNTS, ...counts } });
      return [axisOf(s, 'produce').foodNote, axisOf(s, 'calcium').foodNote];
    };
    expect(notes({ vegSide: 0 })).toEqual(['채소 반찬·과일 기록 없음', '유제품 기록 없음']);
    expect(notes({ vegSide: 0, noFruitDays: 10, noDairyDays: 9 })).toEqual(['채소 반찬 기록 없음 · 과일 안 먹은 날 10일', '유제품 안 먹은 날 9일']);
    expect(notes({ vegSide: 4, fruit: 2, dairy: 3, noFruitDays: 10 })).toEqual(['채소 반찬 4끼 · 과일 2번', '유제품 3번']);
  });

  it('채소·과일 — 다섯 영양소의 배수(1 에서 자름) 평균, 근거는 가장 낮은 둘과 채소 반찬·과일 횟수', () => {
    const s = summarizeDiet(SALTY);
    // (0.38 + 0.37 + 0.65 + 0.81 + 1) ÷ 5 = 0.642.
    expect(axisOf(s, 'produce')).toMatchObject({
      kind: 'need',
      verdict: 'low',
      ratio: 0.64,
      nutrientNote: '하루 필요 열량만큼 먹어도 비타민 C 37% · 비타민 A 38%',
      foodNote: '채소 반찬 2끼 · 과일 기록 없음',
      nutrients: ['vitaminA', 'vitaminC', 'folate', 'potassium', 'fiber'],
      // 가장 낮은 영양소 — 묶음의 첫 줄(비타민 A)이 아니다.
      lead: 'vitaminC',
    });
  });

  it('칼슘은 비타민 D 를 판정에 넣지 않고, 단백질은 구성이 넉넉하면 충분 — 하루 양이 모자라면 같은 줄에 밝힌다', () => {
    const s = summarizeDiet(SALTY);
    expect(axisOf(s, 'calcium')).toMatchObject({
      verdict: 'low',
      ratio: 0.59,
      nutrientNote: '하루 필요 열량만큼 먹어도 기준의 59% · 기록한 하루 평균은 25%',
      foodNote: '유제품 기록 없음',
      nutrients: ['calcium', 'vitaminD'],
      lead: 'calcium',
    });
    // 구성은 넉넉한데 하루 양이 모자라면(축은 '충분', 영양소 줄은 '양이 적어서') 두 숫자가 그 까닭이다.
    expect(axisOf(s, 'protein')).toMatchObject({
      verdict: 'ok',
      ratio: 1.92,
      nutrientNote: '하루 필요 열량만큼 먹으면 기준의 약 1.9배 · 기록한 하루 평균은 82%',
      foodNote: '주로 부대찌개·치킨·수육에서',
      lead: 'protein',
    });
    // 1.1배 아래는 '약 1배'로 뭉개지 않고 % 로.
    const just = summarizeDiet({ ...SALTY, ratios: new Map([...SALTY.ratios, ['protein', 1.04]]) });
    expect(axisOf(just, 'protein').nutrientNote).toBe('하루 필요 열량만큼 먹으면 기준의 104% · 기록한 하루 평균은 82%');
    // 양이 적어 낮은 것 — 축이 이미 말한 단백질은 빼고 축 밖의 것만, 괄호 덧말 없이.
    expect(s.lowByAmount).toEqual(['철', '비타민 B1']);
  });

  it('먼저 하나만 — 크게 넘친 축이 먼저, 많이 준 음식이 국물 요리면 국물을 남기라고 한다', () => {
    const s = summarizeDiet(SALTY);
    expect(s.focus).toEqual({
      axis: 'salt',
      direction: 'reduce',
      text: '라면·부대찌개·김치찌개에서 나트륨의 35%가 왔어요. 국물을 남기면 가장 크게 줄어요.',
      nutrients: ['sodium'],
    });
    // 나트륨을 많이 준 음식을 바꿔 본다 — 국물 요리인지는 조리형태와 이름으로 본다(soup-dish).
    const withTop = (foods: [name: string, dishType: string | null][]): DietSummaryInput => ({
      ...SALTY,
      rows: SALTY.rows.map((r) =>
        r.key === 'sodium' ? { ...r, topFoods: foods.map(([name], i) => ({ name, share: [0.16, 0.12, 0.07][i]!, count: 3 })) } : r,
      ),
      dishTypeByFood: new Map(foods),
    });
    // 국물 요리와 아닌 것이 섞여 있으면 국물 요리만 짚는다(치킨에 국물을 남기라고 하지 않는다) — 조사는 받침에 맞춘다.
    const mixed = summarizeDiet(withTop([['라면', 'noodle'], ['부대찌개', 'stew'], ['치킨', 'fried']]));
    expect(mixed.focus?.text).toBe('라면·부대찌개·치킨에서 나트륨의 35%가 왔어요. 라면·부대찌개는 국물을 남기면 크게 줄어요.');
    const one = summarizeDiet(withTop([['라면', 'noodle'], ['치킨', 'fried'], ['제육볶음', 'stir_fry']]));
    expect(one.focus?.text).toContain('라면은 국물을 남기면 크게 줄어요.');
    // 밥·분류 없음으로 적힌 국물 요리도 이름으로 안다.
    const named = summarizeDiet(withTop([['돼지국밥', 'rice'], ['고추짬뽕면', null]]));
    expect(named.focus?.text).toContain('국물을 남기면 가장 크게 줄어요.');
    // 국물 요리가 하나도 없으면 양·메뉴로 말한다 — 면이어도 국물 없는 면·만두(비빔냉면·군만두)는 국물 요리가 아니다.
    const dry = summarizeDiet(withTop([['치킨', 'fried'], ['비빔냉면', 'noodle'], ['군만두', 'noodle']]));
    expect(dry.focus?.text).toBe('치킨·비빔냉면·군만두에서 나트륨의 35%가 왔어요. 양을 줄이거나 덜 짠 메뉴로 바꾸면 가장 크게 줄어요.');
  });

  it('하루 양이 이미 기준을 넘었으면 먹은 양 대비가 낮아도 그 배수로 본다', () => {
    const s = summarizeDiet({
      ...withRows(SALTY, { sodium: { percent: 170 } }),
      ratios: new Map([...SALTY.ratios, ['sodium', 0.9]]),
    });
    // 구성은 기준 안인데 많이 먹어 하루 양이 넘었다 — 두 숫자가 그대로 말한다.
    expect(axisOf(s, 'salt')).toMatchObject({
      verdict: 'high',
      ratio: 1.7,
      nutrientNote: '하루 필요 열량만큼 먹어도 기준 안 · 기록한 하루 평균은 170% · 기준을 넘은 날 12일',
    });
  });

  it("하루 한두 끼만 적은 주 — 위는 '짠맛 많음', 아래 나트륨 줄은 '기준 안'(53%)이어도 한 줄에 두 숫자가 있어 어긋나 보이지 않는다", () => {
    // 2026-12-25 실제 1주 화면: 먹은 양 대비 약 1.7배, 기록한 하루 평균 53%, 기준을 넘은 날 0일.
    const s = summarizeDiet({
      ...withRows(SALTY, { sodium: { percent: 53 } }),
      ratios: new Map([...SALTY.ratios, ['sodium', 1.7]]),
      sodiumDaysOver: 0,
    });
    expect(axisOf(s, 'salt')).toMatchObject({
      verdict: 'high',
      nutrientNote: '하루 필요 열량만큼 먹으면 기준의 약 1.7배 · 기록한 하루 평균은 53%',
    });
  });

  it('넘친 축이 없으면 가장 모자란 축을 먼저 — 이야기를 찾을 영양소는 낮은 것부터', () => {
    const s = summarizeDiet({
      ...withRows(SALTY, { fat: { energyShare: 0.25 }, saturatedFat: { energyShare: 0.05 } }),
      ratios: new Map([...SALTY.ratios, ['sodium', 0.8]]),
      sodiumDaysOver: 0,
    });
    expect(axisOf(s, 'salt')).toMatchObject({ verdict: 'ok', nutrientNote: '하루 필요 열량만큼 먹어도 기준 안 · 기록한 하루 평균은 87%' });
    expect(axisOf(s, 'fat').verdict).toBe('ok');
    expect(s.headline).toBe('채소·과일·칼슘 쪽이 모자라요.');
    // 칼슘 0.59 가 채소·과일 0.64 보다 낮다.
    expect(s.focus).toMatchObject({ axis: 'calcium', direction: 'increase', nutrients: ['calcium'] });
  });

  it('크게 어긋난 축이 없으면 조금 어긋난 것으로, 그것도 없으면 고르다고 한다', () => {
    const mild = summarizeDiet({
      ...withRows(SALTY, { fat: { energyShare: 0.25 }, saturatedFat: { energyShare: 0.05 } }),
      ratios: new Map<MealStatsNutrientKeyType, number | null>([
        ['sodium', 1.3],
        ['vitaminA', 1.2],
        ['vitaminC', 1.1],
        ['folate', 1],
        ['potassium', 1],
        ['fiber', 1],
        ['calcium', 0.8],
        ['protein', 1.5],
      ]),
    });
    expect(mild.headline).toBe('먹는 양에 비해 조금 짠 편이고, 칼슘 쪽이 조금 모자라요.');
    expect(mild.focus?.axis).toBe('salt');
    expect(axisOf(mild, 'produce').nutrientNote).toBe('비타민 A·C·엽산·칼륨·식이섬유가 고르게 들어 있어요');

    const fine = summarizeDiet({
      ...withRows(SALTY, { fat: { energyShare: 0.25 }, saturatedFat: { energyShare: 0.05 } }),
      ratios: new Map<MealStatsNutrientKeyType, number | null>(
        (['sodium', 'vitaminA', 'vitaminC', 'folate', 'potassium', 'fiber', 'calcium', 'protein'] as const).map((k) => [k, k === 'sodium' ? 0.9 : 1.1]),
      ),
      sodiumDaysOver: 0,
    });
    expect(fine.headline).toBe('먹은 것의 구성이 고른 편이에요.');
    expect(fine.focus).toBeNull();
  });

  it('정보가 모자란 영양소는 판정에서 빠지고, 채소·과일은 셋 이상 알아야 평균을 낸다', () => {
    const s = summarizeDiet(
      withRows(SALTY, {
        vitaminA: { coverage: 0.4 },
        vitaminC: { coverage: 0.4 },
        folate: { coverage: 0.4 },
        calcium: { intakePerDay: null },
      }),
    );
    expect(axisOf(s, 'produce')).toMatchObject({ verdict: 'unknown', ratio: null, nutrientNote: null, foodNote: null });
    expect(axisOf(s, 'calcium').verdict).toBe('unknown');
    expect(s.headline).toBe('먹는 양에 비해 짠 편이에요.');
  });

  it('기간 판정이 없으면 축은 모두 보류 — 묶음과 횟수·끼니 수는 그대로 준다', () => {
    const s = summarizeDiet({ ...SALTY, judged: false });
    expect(s.axes.map((a) => a.verdict)).toEqual(['unknown', 'unknown', 'unknown', 'unknown', 'unknown']);
    expect(s.axes.map((a) => a.key)).toEqual(['salt', 'fat', 'produce', 'calcium', 'protein']);
    expect(axisOf(s, 'fat').nutrients).toEqual(['fat', 'saturatedFat', 'cholesterol']);
    expect([s.headline, s.focus, s.lowByAmount]).toEqual([null, null, []]);
    // 판정하지 않은 축은 열 영양소도 없다(화면은 묶음의 첫 줄을 연다).
    expect(s.axes.every((a) => a.lead === null)).toBe(true);
    expect([s.mealsPerDay, s.kcalPerMeal, s.counts.soupNoodle]).toEqual([1.5, 757, 32]);

    const empty = summarizeDiet({ ...SALTY, judged: false, counts: { ...COUNTS, meals: 0, days: 0 }, totalKcal: 0 });
    expect([empty.mealsPerDay, empty.kcalPerMeal]).toEqual([null, null]);
  });
});
