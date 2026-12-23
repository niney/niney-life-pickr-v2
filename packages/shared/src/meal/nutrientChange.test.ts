import { describe, expect, it } from 'vitest';
import type { MealStatsNutrientsResultType } from '@repo/api-contract';
import {
  beyondDailyNoise,
  comparableNutrientChange,
  comparableRecording,
  countedDailyValues,
  comparesPreviousPeriod,
  isComparablePeriod,
  mealPeriodComparison,
  nutrientChange,
  nutrientChangeShort,
  nutrientChangeText,
  periodAndPrevious,
  periodValueOf,
  type NutrientPeriodValue,
} from './nutrientChange.js';
import { statsResult, statsRow } from './stats.fixture.js';

// 직전 같은 길이 기간과 견주기 — 통계 탭·건강식단 이야기의 내 값·홈의 건강식단 줄이 같은 문턱과 같은 문구를 쓴다.

// 날마다 거의 같은 양(±4%)으로 두 주 — 달라진 것이 뚜렷한 기간.
const steady = (mean: number): number[] => Array.from({ length: 14 }, (_, i) => mean * (i % 2 ? 1.04 : 0.96));
const value = (over: Partial<NutrientPeriodValue> = {}): NutrientPeriodValue => ({
  intakePerDay: 2800,
  coverage: 1,
  unit: 'mg',
  status: 'high',
  recordGap: false,
  days: steady(over.intakePerDay ?? 2800),
  ...over,
});

describe('nutrientChange', () => {
  it('하루 평균이 10% 넘게 달라졌을 때만 — 그 안쪽은 잡음이라 말하지 않는다', () => {
    expect(nutrientChange(value({ intakePerDay: 3080 }), value())).toMatchObject({ diff: 280, unit: 'mg' });
    expect(nutrientChange(value({ intakePerDay: 3079 }), value())).toBeNull();
    expect(nutrientChange(value({ intakePerDay: 2521 }), value())).toBeNull();
    expect(nutrientChange(value({ intakePerDay: 2520 }), value())?.rel).toBeCloseTo(-0.1);
  });

  it('견줄 수 없으면 null — 직전 값이 없거나 0, 어느 쪽이든 정보가 모자라면(양이 실제보다 적게 잡힌다)', () => {
    expect(nutrientChange(value({ intakePerDay: 3500 }), null)).toBeNull();
    expect(nutrientChange(value({ intakePerDay: 3500 }), undefined)).toBeNull();
    expect(nutrientChange(value({ intakePerDay: null }), value())).toBeNull();
    expect(nutrientChange(value({ intakePerDay: 3500 }), value({ intakePerDay: null }))).toBeNull();
    expect(nutrientChange(value({ intakePerDay: 3500 }), value({ intakePerDay: 0 }))).toBeNull();
    expect(nutrientChange(value({ intakePerDay: 3500, coverage: 0.2 }), value())).toBeNull();
    expect(nutrientChange(value({ intakePerDay: 3500 }), value({ coverage: 0.2 }))).toBeNull();
    expect(nutrientChange(undefined, value())).toBeNull();
  });

  it('10% 넘게 달라졌어도 날마다의 출렁임 안이면 말하지 않는다', () => {
    // 하루 두 끼의 나트륨처럼 날마다 크게 다른 두 주 — 평균은 2,040 → 2,700mg(32% 늘었다).
    const before = [3900, 400, 2100, 0, 4800, 1700, 900, 3100, 600, 2500, 1200, 4400, 300, 2660];
    const now = [900, 5200, 2600, 3900, 0, 4700, 1500, 3300, 800, 6100, 2300, 1900, 3600, 1000];
    const mean = (days: number[]) => days.reduce((sum, v) => sum + v, 0) / days.length;
    const noisy = nutrientChange(value({ intakePerDay: mean(now), days: now }), value({ intakePerDay: mean(before), days: before }));
    expect(noisy).toBeNull();
    // 같은 평균이라도 날마다 고르게 달라졌으면 말한다.
    expect(nutrientChange(value({ intakePerDay: mean(now) }), value({ intakePerDay: mean(before) }))?.rel).toBeCloseTo(0.32, 1);
  });
});

describe('beyondDailyNoise', () => {
  it('평균 차이가 표준오차의 t 문턱을 넘을 때만 — 날이 적으면 문턱이 높다', () => {
    // 다섯 날의 표본 분산이 1 — 두 평균의 표준오차는 √0.4 = 0.632, 자유도 8 의 문턱은 2.30 배.
    const five = (mean: number) => [mean - 1, mean - 1, mean, mean + 1, mean + 1];
    expect(beyondDailyNoise(five(10), five(8.56))).toBe(false);
    expect(beyondDailyNoise(five(10), five(8.53))).toBe(true);
    expect(beyondDailyNoise(five(8.53), five(10))).toBe(true);
  });

  it('하루뿐이거나 비어 있으면 알 수 없고, 날마다 같은 양이면 차이 그대로다', () => {
    expect([beyondDailyNoise([], [1, 2, 3]), beyondDailyNoise([9], [1, 2, 3])]).toEqual([false, false]);
    expect([beyondDailyNoise([5, 5, 5], [4, 4, 4]), beyondDailyNoise([5, 5], [5, 5])]).toEqual([true, false]);
  });
});

describe('견줄 기간', () => {
  it('판정이 나왔고 기간의 3분의 1 은 평균에 들어야 한다 — 석 달 중 이레는 그 석 달이 아니다', () => {
    expect(isComparablePeriod({ status: 'ok', days: 30, analyzedDays: 10 })).toBe(true);
    expect(isComparablePeriod({ status: 'ok', days: 90, analyzedDays: 7 })).toBe(false);
    expect(isComparablePeriod({ status: 'insufficient', days: 14, analyzedDays: 14 })).toBe(false);
    expect([isComparablePeriod(null), isComparablePeriod(undefined)]).toEqual([false, false]);
  });

  it('평균에 든 날의 값만 꺼낸다 — 값을 아는 기록이 없는 날은 0, from 을 주면 그날부터', () => {
    const data = {
      dates: ['2026-12-19', '2026-12-20', '2026-12-21', '2026-12-22'],
      counted: [true, false, true, true],
      rows: [{ key: 'sodium', unit: 'mg', intakePerDay: 1500, coverage: 1, status: 'ok', recordGap: false, daily: [1800, 900, null, 2700] }],
    } as unknown as MealStatsNutrientsResultType;
    expect(countedDailyValues(data, 'sodium')).toEqual([1800, 0, 2700]);
    expect(countedDailyValues(data, 'sodium', '2026-12-20')).toEqual([0, 2700]);
    expect(periodValueOf(data, 'sodium')).toMatchObject({ intakePerDay: 1500, days: [1800, 0, 2700] });
    expect(periodValueOf(data, 'calcium')).toBeNull();
  });
});

describe('혼자 서는 변화 한 줄(이야기의 내 값·홈 줄) — 기록량이 비슷할 때만', () => {
  it('두 기간의 하루 평균 열량이 15% 넘게 다르면 견줄 수 없다 — 모르는 값도 마찬가지', () => {
    expect(comparableRecording(1900, 2000)).toBe(true);
    expect(comparableRecording(2300, 2000)).toBe(true);
    expect(comparableRecording(2301, 2000)).toBe(false);
    // 실제 계정에서 본 경우 — 최근 2주 1,047kcal, 직전 2주 1,495kcal.
    expect(comparableRecording(1047, 1495)).toBe(false);
    expect(comparableRecording(null, 2000)).toBe(false);
    expect(comparableRecording(1900, undefined)).toBe(false);
    expect(comparableRecording(1900, 0)).toBe(false);
  });

  it('덜 적어서 함께 줄어든 영양소를 줄었어요라고 하지 않는다 — 기록량이 비슷하면 통계 탭과 같은 문턱', () => {
    const now = value({ intakePerDay: 2019, status: 'ok' });
    const before = value({ intakePerDay: 4451 });
    expect(nutrientChange(now, before)).not.toBeNull();
    expect(comparableNutrientChange(now, before, { now: 1047, before: 1495 })).toBeNull();
    expect(comparableNutrientChange(now, before, { now: 1450, before: 1495 })).toMatchObject({ diff: -2432 });
    expect(comparableNutrientChange(value({ intakePerDay: 2850 }), value(), { now: 1450, before: 1495 })).toBeNull();
  });

  it('어느 쪽이든 기록 더 필요면 말하지 않는다(양이 실제보다 적게 잡혔을 수 있다)', () => {
    const gap = value({ intakePerDay: 24.5, unit: 'g', status: 'borderline', recordGap: true });
    const now = value({ intakePerDay: 10.3, unit: 'g', status: 'low' });
    expect(comparableNutrientChange(now, gap, { now: 1500, before: 1495 })).toBeNull();
    expect(comparableNutrientChange(gap, now, { now: 1500, before: 1495 })).toBeNull();
  });
});

describe('변화 한 줄', () => {
  it('늘었는지 줄었는지와 양·비율 — 판정이 바뀌었을 때만 직전 판정을 덧붙인다', () => {
    const up = nutrientChange(value({ intakePerDay: 3600 }), value())!;
    expect(nutrientChangeText(up, '직전 1달')).toBe('직전 1달보다 하루 800mg(29%) 늘었어요');
    expect(nutrientChangeShort(up, '직전 2주')).toBe('직전 2주보다 29% 늘었어요');
    const down = nutrientChange(value({ intakePerDay: 2200, status: 'ok' }), value({ intakePerDay: 3000 }))!;
    expect(nutrientChangeText(down, '직전 2주')).toBe('직전 2주보다 하루 800mg(27%) 줄었어요 · 직전엔 많음');
    expect(nutrientChangeShort(down, '직전 2주')).toBe('직전 2주보다 27% 줄었어요');
  });

  it('직전 판정의 글자 — 지킨 나트륨 기준은 충분이 아니라 기준 안, 단정하지 않은 부족은 기록상 부족', () => {
    const worse = nutrientChange(
      value({ intakePerDay: 3000 }),
      value({ intakePerDay: 2200, status: 'ok', reference: { kind: 'cdrr' } }),
    )!;
    expect(nutrientChangeText(worse, '직전 2주')).toBe('직전 2주보다 하루 800mg(36%) 늘었어요 · 직전엔 기준 안');
    const better = nutrientChange(
      value({ intakePerDay: 420, status: 'ok', reference: { kind: 'rni' } }),
      value({ intakePerDay: 240, status: 'low', tentative: true, reference: { kind: 'rni' } }),
    )!;
    expect(nutrientChangeText(better, '직전 2주')).toBe('직전 2주보다 하루 180mg(75%) 늘었어요 · 직전엔 기록상 부족');
  });

  it('작은 양은 소수로 — 식이섬유 g', () => {
    const fiber = nutrientChange(
      value({ intakePerDay: 12.7, unit: 'g', status: 'low' }),
      value({ intakePerDay: 10.6, unit: 'g', status: 'low' }),
    )!;
    expect(nutrientChangeText(fiber, '직전 2주')).toBe('직전 2주보다 하루 2.1g(20%) 늘었어요');
  });
});

describe('periodAndPrevious', () => {
  it('오늘까지 N일(오늘 포함)과 그 바로 앞 N일 — 겹치지 않고 이어진다', () => {
    expect(periodAndPrevious(14, new Date(2026, 10, 11))).toEqual({
      now: { from: '2026-10-29', to: '2026-11-11' },
      previous: { from: '2026-10-15', to: '2026-10-28' },
    });
    expect(periodAndPrevious(7, new Date(2026, 0, 3))).toEqual({
      now: { from: '2025-12-28', to: '2026-01-03' },
      previous: { from: '2025-12-21', to: '2025-12-27' },
    });
  });
});

describe('mealPeriodComparison', () => {
  const DAYS = 14;
  const at = (i: number) => `2026-12-${String(i + 1).padStart(2, '0')}`;
  const period = (kcal: number, sodium: number, counted = DAYS) =>
    statsResult({
      days: DAYS,
      analyzedDays: counted,
      dates: Array.from({ length: DAYS }, (_, i) => at(i)),
      counted: Array.from({ length: DAYS }, (_, i) => i < counted),
      rows: [
        statsRow({ key: 'kcal', label: '열량', unit: 'kcal', group: 'core', intakePerDay: kcal, daily: steady(kcal) }),
        statsRow({ key: 'sodium', label: '나트륨', intakePerDay: sodium, status: 'high', daily: steady(sodium) }),
      ],
    });

  it('기록량이 비슷하면 달라진 영양소만 줄에 적고, 무엇과 견줬는지 알린다', () => {
    const { changes, note } = mealPeriodComparison(period(2000, 3600), period(2000, 2800), '1달');
    expect([...changes]).toEqual([['sodium', '직전 1달보다 하루 800mg(29%) 늘었어요']]);
    expect(note).toBe('직전 1달(평균에 든 날 14일)과 견줘 날마다의 들쭉날쭉함보다 크게 달라진 영양소만 줄 아래에 적었어요.');
    expect(mealPeriodComparison(period(2000, 2810), period(2000, 2800), '3달').note).toBe(
      '직전 3달(평균에 든 날 14일)과 견줘 뚜렷하게 달라진 영양소는 없어요.',
    );
  });

  it('기록한 양이 다르면 열량 줄만 견주고 까닭을 알린다', () => {
    const { changes, note } = mealPeriodComparison(period(1000, 1400), period(2000, 2800), '1달');
    expect([...changes.keys()]).toEqual(['kcal']);
    expect(note).toBe('직전 1달은 기록한 양이 달라(하루 열량 2,000kcal → 1,000kcal) 열량 말고는 견주지 않았어요.');
  });

  it('직전 기간의 기록이 모자라면 그 사실만, 이번 기간이 모자라거나 직전을 안 받았으면 아무 말도 하지 않는다', () => {
    expect(mealPeriodComparison(period(2000, 3600), period(2000, 2800, 2), '1달')).toEqual({
      changes: new Map(),
      note: '직전 1달은 평균에 든 날이 2일뿐이라 견주지 않았어요.',
    });
    expect(mealPeriodComparison(period(2000, 3600), period(2000, 2800, 0), '2주').note).toBe(
      '직전 2주는 평균에 든 날이 없어 견주지 않았어요.',
    );
    expect(mealPeriodComparison(period(2000, 3600, 2), period(2000, 2800), '1달').note).toBeNull();
    expect(mealPeriodComparison(period(2000, 3600), undefined, '1달').note).toBeNull();
    // 기간을 바꾸는 사이 남은 앞 기간 값 — 길이가 다르면 견주지 않는다.
    expect(mealPeriodComparison(period(2000, 3600), { ...period(2000, 2800), days: 30 }, '1달').note).toBeNull();
  });

  it('1주는 견주지 않는다', () => {
    expect([7, 30, 90].map(comparesPreviousPeriod)).toEqual([false, true, true]);
  });
});
