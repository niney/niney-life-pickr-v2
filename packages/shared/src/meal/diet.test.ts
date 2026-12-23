import { describe, expect, it } from 'vitest';
import {
  mealDietMetaText,
  mealDietVerdictLabel,
  mealNutrientVsRefText,
  mealStatsGroupSummary,
  mealStatsNutrientGroups,
  mealStatsNutrientView,
} from './diet.js';
import { dietAxis as axis, statsResult as result, statsRow as row } from './stats.fixture.js';

// 한눈에·영양소 묶음(웹·앱 공통) — 앱에는 테스트 러너가 없어 판정 글자·묶음 차례·줄 문구를 여기서 고정한다.

describe('mealDietVerdictLabel', () => {
  it("줄일 축을 지킨 것은 '기준 안', 채울 축을 채운 것은 '충분'", () => {
    expect(mealDietVerdictLabel({ kind: 'limit', verdict: 'ok', tentative: false })).toBe('기준 안');
    expect(mealDietVerdictLabel({ kind: 'need', verdict: 'ok', tentative: false })).toBe('충분');
    expect(mealDietVerdictLabel({ kind: 'limit', verdict: 'slightly_high', tentative: false })).toBe('조금 많음');
  });

  it("기록이 적어 단정하지 않는 모자람은 '기록상 …'", () => {
    expect(mealDietVerdictLabel({ kind: 'need', verdict: 'low', tentative: true })).toBe('기록상 부족');
    expect(mealDietVerdictLabel({ kind: 'need', verdict: 'slightly_low', tentative: true })).toBe('기록상 조금 부족');
  });
});

describe('mealDietMetaText', () => {
  it('기록한 날만 세고, 모르는 값은 뺀다', () => {
    const data = result({});
    expect(mealDietMetaText(data)).toBe('3일 · 7끼 · 하루 2.3끼 · 한 끼 1,235kcal');
    expect(
      mealDietMetaText({ meals: [], summary: { ...data.summary, mealsPerDay: null, kcalPerMeal: null } }),
    ).toBe('0일 · 7끼');
  });
});

describe('mealStatsNutrientView', () => {
  it('섭취기준이 있는 줄 — 양/기준과 기준 대비 막대, 나온 음식 셋까지', () => {
    const view = mealStatsNutrientView(
      row({
        key: 'sodium',
        label: '나트륨',
        intakePerDay: 2000,
        reference: { kind: 'cdrr', amount: 2300 },
        percent: 87,
        status: 'ok',
        topFoods: ['라면', '김치', '국밥', '치킨'].map((name) => ({ name, share: 0.2, count: 1 })),
      }),
      true,
    );
    expect(view).toMatchObject({
      status: 'ok',
      statusLabel: '기준 안',
      value: mealNutrientVsRefText(2000, 'mg', '만성질환위험감소섭취량', 2300, 87),
      bar: { kind: 'reference', percent: 87 },
      meta: '주로 라면·김치·국밥에서',
    });
  });

  it('판정하지 않는 기간이면 판정을 붙이지 않는다', () => {
    const calcium = row({ key: 'calcium', label: '칼슘', status: 'low', reference: { kind: 'rni', amount: 800 }, percent: 40 });
    expect(mealStatsNutrientView(calcium, true).status).toBe('low');
    expect(mealStatsNutrientView(calcium, false)).toMatchObject({ status: null, statusLabel: undefined });
  });

  it('열량 중 비율 줄 — 적정 범위를 깐 막대, 상한만 있으면 0부터', () => {
    expect(
      mealStatsNutrientView(
        row({ key: 'carb', label: '탄수화물', unit: 'g', intakePerDay: 210, energyShare: 0.52, energyRange: { min: 0.55, max: 0.65 } }),
        true,
      ),
    ).toMatchObject({
      value: '210g · 열량의 52% (적정 55~65%)',
      bar: { kind: 'range', band: { left: 55, width: 10 }, fill: 52 },
      meta: null,
    });
    // 반올림하면 상한과 같아지는 넘침은 소수로 — '7% 미만' 옆의 '7%'는 지킨 것으로 읽힌다.
    expect(
      mealStatsNutrientView(
        row({ key: 'saturatedFat', label: '포화지방', unit: 'g', intakePerDay: 16, energyShare: 0.073, energyRange: { min: null, max: 0.07 } }),
        true,
      ),
    ).toMatchObject({ value: '16g · 열량의 7.3% (성인 7% 미만)', bar: { kind: 'range', band: { left: 0, width: 7 }, fill: 7.3 } });
  });

  it('정보가 모자라면 양만 — 길이를 그리지 않고 그 비율을 밝힌다', () => {
    expect(
      mealStatsNutrientView(
        row({ key: 'sugar', label: '당류', unit: 'g', intakePerDay: 30, coverage: 0.4, energyShare: 0.07 }),
        true,
      ),
    ).toMatchObject({ value: '30g', bar: null, meta: '정보 40%' });
    expect(
      mealStatsNutrientView(row({ key: 'cholesterol', label: '콜레스테롤', intakePerDay: null, coverage: 0 }), true),
    ).toMatchObject({ value: '-', bar: null, meta: '정보 없음' });
  });
});

describe('mealStatsNutrientGroups', () => {
  const data = result({
    rows: [
      row({ key: 'kcal', label: '열량', unit: 'kcal' }),
      row({ key: 'sodium', label: '나트륨', status: 'high' }),
      row({ key: 'zinc', label: '아연', status: 'ok' }),
      row({ key: 'iron', label: '철', status: 'low' }),
      row({ key: 'vitaminC', label: '비타민 C', status: 'low' }),
      row({ key: 'folate', label: '엽산(DFE)', status: 'ok' }),
    ],
    summary: {
      ...result({}).summary,
      axes: [
        axis({ key: 'salt', label: '짠맛', kind: 'limit', verdict: 'high', nutrients: ['sodium'] }),
        axis({ key: 'produce', label: '채소·과일', nutrients: ['vitaminC', 'folate'] }),
        // 받은 줄이 없는 축은 묶음도 없다.
        axis({ key: 'calcium', label: '칼슘', nutrients: ['calcium'] }),
      ],
    },
  });

  it('축 차례 → 축 밖의 비타민·무기질(판정 순) → 열량·탄수화물', () => {
    const groups = mealStatsNutrientGroups(data, true);
    expect(groups.map((g) => [g.key, g.axis?.key ?? null, g.rows.map((r) => r.key)])).toEqual([
      ['salt', 'salt', ['sodium']],
      ['produce', 'produce', ['vitaminC', 'folate']],
      ['others', null, ['iron', 'zinc']],
      ['energy', null, ['kcal']],
    ]);
  });

  it('머리 요약 — 여럿이면 판정 수(나쁜 것부터), 하나면 그 이름, 판정이 없으면 이름들', () => {
    const [salt, produce] = mealStatsNutrientGroups(data, true);
    expect(mealStatsGroupSummary(salt!, true)).toBe('나트륨');
    expect(mealStatsGroupSummary(produce!, true)).toBe('부족 1 · 충분 1');
    expect(mealStatsGroupSummary(produce!, false)).toBe('비타민 C·엽산');
    expect(mealStatsGroupSummary({ label: '칼슘', rows: [row({ key: 'calcium', label: '칼슘' })] }, true)).toBe('');
  });
});
