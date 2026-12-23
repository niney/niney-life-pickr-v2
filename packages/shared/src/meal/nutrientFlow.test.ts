import { describe, expect, it } from 'vitest';
import { describeMealFlowBar, mealFlowSummary, mealNutrientFlow, mealTopFoodsTitle } from './nutrientFlow.js';
import { statsResult, statsRow } from './stats.fixture.js';

// 영양소 흐름(웹·앱 공통) — 날마다·주마다를 가르는 규칙과 막대 설명.

const dates = (n: number): string[] =>
  Array.from({ length: n }, (_, i) => new Date(Date.UTC(2026, 10, 1 + i)).toISOString().slice(0, 10));
const daysOf = (n: number, counted: (i: number) => boolean = () => true) =>
  statsResult({
    days: n,
    dates: dates(n),
    meals: Array.from({ length: n }, () => 2),
    skipped: Array.from({ length: n }, () => 0),
    unknownKcal: Array.from({ length: n }, () => 0),
    counted: Array.from({ length: n }, (_, i) => counted(i)),
  });

describe('mealNutrientFlow', () => {
  const kcal = statsRow({ key: 'kcal', label: '열량', unit: 'kcal', group: 'core', daily: [1800, null, 900, 2100] });
  const days = statsResult({
    meals: [2, 0, 1, 3],
    skipped: [1, 0, 0, 0],
    unknownKcal: [0, 0, 0, 2],
    counted: [true, false, false, true],
  });

  it('한 달까지는 날마다 — 한 끼만 적은 날·빈 날을 가르고, 설명에 까닭을 적는다', () => {
    const flow = mealNutrientFlow(kcal, days);
    expect(flow.weekly).toBe(false);
    expect(flow.bars.map((b) => [b.label, b.state, b.value])).toEqual([
      ['12/1', 'full', 1800],
      ['12/2', 'empty', null],
      ['12/3', 'partial', 900],
      ['12/4', 'full', 2100],
    ]);
    expect(flow.bars.map((b) => describeMealFlowBar(b, 'kcal', false))).toEqual([
      '12/1 · 1,800kcal · 2끼 + 안 먹음 1',
      '12/2 · 기록 없음',
      '12/3 · 900kcal · 1끼 — 한 끼만 기록해 평균에서 뺐어요',
      '12/4 · 2,100kcal · 3끼 · 열량 모르는 음식 2개(실제보다 적어요)',
    ]);
  });

  it('막대 높이의 분모는 기준과 값 중 큰 것보다 조금 높다(기준선이 맨 위에 붙지 않게)', () => {
    const reference = { kind: 'eer' as const, amount: 2400 };
    const flow = mealNutrientFlow({ ...kcal, reference }, days);
    expect(flow.reference).toBe(2400);
    expect(flow.top).toBeCloseTo(2400 * 1.12);
    expect(mealNutrientFlow({ ...kcal, daily: [null, null, null, null] }, days).top).toBe(1);
  });

  it('비타민·무기질은 늘 주마다 — 끝에서부터 7일씩, 평균에 든 날만 나눈다', () => {
    const sodium = statsRow({ key: 'sodium', label: '나트륨', daily: Array.from({ length: 16 }, (_, i) => i * 100) });
    const flow = mealNutrientFlow(sodium, daysOf(16, (i) => i !== 15));
    expect(flow.weekly).toBe(true);
    expect(flow.bars.map((b) => [b.label, b.count, b.value])).toEqual([
      ['11/1~11/2', 2, 50],
      ['11/3~11/9', 7, 500],
      ['11/10~11/16', 6, 1150],
    ]);
    expect(describeMealFlowBar(flow.bars[2]!, 'mg', true)).toBe('11/10~11/16 · 하루 평균 1,150mg (두 끼 이상 기록한 6일)');
  });

  it('주마다 볼 영양소인데 한 주뿐이면 막대가 없고, 세 달은 열량도 주마다', () => {
    const vitamin = statsRow({ key: 'vitaminC', label: '비타민 C', daily: [1, 2, 3, 4] });
    expect(mealNutrientFlow(vitamin, days).bars).toEqual([]);
    expect(mealNutrientFlow({ ...kcal, daily: [] }, daysOf(90)).weekly).toBe(true);
  });
});

describe('mealFlowSummary', () => {
  const flowOf = (values: number[], kind: 'rni' | 'cdrr' | 'eer' | null, amount = 100) => {
    const row = statsRow({
      key: 'kcal',
      label: '열량',
      group: 'core',
      daily: values,
      reference: kind ? { kind, amount } : null,
    });
    return mealFlowSummary(row, mealNutrientFlow(row, daysOf(values.length)));
  };

  it('채울 기준은 채운 날, 넘지 말 기준은 넘은 날을 센다', () => {
    expect(flowOf([100, 99, 130], 'rni')).toBe('권장섭취량을 채운 날 — 3일 중 2일');
    expect(flowOf([100, 99, 130], 'cdrr')).toContain('넘은 날 — 3일 중 1일');
  });

  it('열량과 기준 없는 영양소는 가장 많은 날', () => {
    expect(flowOf([100, 99, 130], 'eer')).toBe('가장 많은 날 11/3 · 130mg');
    expect(flowOf([100, 99], null)).toBe('가장 많은 날 11/1 · 100mg');
    expect(flowOf([], null)).toBe('두 끼 이상 기록한 날이 없어요.');
  });
});

describe('mealTopFoodsTitle', () => {
  it('받침에 맞춰 을·를 — 영문으로 끝나면 를', () => {
    expect(['나트륨', '식이섬유', '비타민 C'].map(mealTopFoodsTitle)).toEqual([
      '나트륨을 많이 준 음식',
      '식이섬유를 많이 준 음식',
      '비타민 C를 많이 준 음식',
    ]);
  });
});
