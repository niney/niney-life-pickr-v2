import type {
  MealDietAxisType,
  MealStatsNutrientRowType,
  MealStatsNutrientsResultType,
} from '@repo/api-contract';

// 통계 영양소 응답의 최소 꼴 — 이 폴더의 테스트만 쓴다(index.ts 에서 내보내지 않는다).

export const statsRow = (over: Partial<MealStatsNutrientRowType> & Pick<MealStatsNutrientRowType, 'key' | 'label'>): MealStatsNutrientRowType => ({
  unit: 'mg',
  group: 'micro',
  parent: null,
  intakePerDay: 100,
  coverage: 1,
  reference: null,
  percent: null,
  energyShare: null,
  energyRange: null,
  status: null,
  recordGap: false,
  tentative: false,
  okTentative: false,
  note: null,
  daily: [],
  topFoods: [],
  ...over,
});

export const dietAxis = (over: Partial<MealDietAxisType> & Pick<MealDietAxisType, 'key' | 'label' | 'nutrients'>): MealDietAxisType => ({
  kind: 'need',
  verdict: 'ok',
  tentative: false,
  ratio: 1,
  nutrientNote: null,
  foodNote: null,
  lead: null,
  ...over,
});

export const statsResult = (over: Partial<MealStatsNutrientsResultType>): MealStatsNutrientsResultType => ({
  from: '2026-12-01',
  to: '2026-12-04',
  days: 4,
  analyzedDays: 3,
  extrasKnownDays: 0,
  status: 'ok',
  insufficientReason: null,
  profile: { sex: null, ageGroup: '30-49', basis: 'default' },
  dates: ['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04'],
  meals: [2, 0, 3, 2],
  skipped: [0, 0, 0, 0],
  counted: [true, false, true, true],
  unknownKcal: [0, 0, 0, 0],
  rows: [],
  notes: [],
  summary: {
    headline: null,
    mealsPerDay: 2.3,
    kcalPerMeal: 1234.6,
    axes: [],
    lowByAmount: [],
    focus: null,
    counts: { meals: 7, soupNoodle: 0, fried: 0, vegSide: 0, fruit: 0, dairy: 0 },
  },
  ...over,
});
