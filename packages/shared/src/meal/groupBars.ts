import type {
  MealGroupNutrientType,
  MealGroupNutritionType,
  MealStatsNutrientsResultType,
} from '@repo/api-contract';
import {
  MEAL_NUTRIENT_REFERENCE_LABEL,
  formatNutrientAmount,
  mealNutrientDisplayStatus,
  type MealNutrientDisplayKey,
  type MealNutrientStatusKey,
} from '@repo/utils';

// 통계 분포 막대(조리 형태·주재료·요리 계통)와 묶음 영양 카드의 셈 — 웹(MealGroupBars·MealBarSummary)과 앱(MealGroupBars)이
// 같은 차례·같은 문턱·같은 문장을 쓴다.

/** 막대의 기준 — 끼니 수(그 분류의 주식이 든 끼니, 통계 API) · 열량·나트륨(이 기간 섭취 중 묶음 몫, 통계 영양 API). */
export type MealBarMetric = 'count' | 'kcal' | 'sodium';

export const MEAL_BAR_METRICS: ReadonlyArray<{ key: MealBarMetric; label: string; hint: string }> = [
  { key: 'count', label: '끼니 수', hint: '그 분류를 주식으로 먹은 끼니 수' },
  { key: 'kcal', label: '열량', hint: '이 기간 먹은 열량 중 몫(반찬 포함)' },
  { key: 'sodium', label: '나트륨', hint: '이 기간 먹은 나트륨 중 몫(반찬 포함)' },
];

/** 0~1 비율 → '37%'. */
export const mealShareText = (share: number): string => `${Math.round(share * 100)}%`;
const fmt = (n: number): string => Math.round(n).toLocaleString('ko-KR');

export interface MealBarRow {
  key: string;
  label: string;
  value: number;
  text: string;
}

const MAX_BARS = 8;

/** 고른 기준의 막대들(많은 순, 최대 8)과 막대 길이의 분모. */
export const mealBarRows = (
  metric: MealBarMetric,
  /** 끼니 수 기준 막대(통계 API — 주식만, 서버가 많은 순으로 준다). */
  counts: ReadonlyArray<{ key: string; label: string; count: number }>,
  groups: ReadonlyArray<MealGroupNutritionType> | undefined,
): { rows: MealBarRow[]; max: number } => {
  const rows: MealBarRow[] =
    metric === 'count'
      ? counts.map((r) => ({ key: r.key, label: r.label, value: r.count, text: `${r.count}` }))
      : (groups ?? [])
          .map((g) => {
            const share = g.nutrients.find((n) => n.key === metric)?.share ?? 0;
            return { key: g.key, label: g.label, value: share, text: mealShareText(share) };
          })
          .filter((r) => r.value > 0)
          .sort((a, b) => b.value - a.value);
  return { rows: rows.slice(0, MAX_BARS), max: Math.max(...rows.map((r) => r.value), metric === 'count' ? 1 : 0.001) };
};

// ── 묶음 카드 ────────────────────────────────────────────────────────────────

const MACRO_ROWS = [
  { key: 'kcal', label: '열량' },
  { key: 'carb', label: '탄수화물' },
  { key: 'protein', label: '단백질' },
  { key: 'fat', label: '지방' },
  { key: 'sodium', label: '나트륨' },
] as const;
// 열량 몫보다 이만큼 크면 '이 묶음이 치우친 영양소'로 굵게(서버의 많이 채운 비타민·무기질과 같은 문턱).
const OVER_KCAL = 1.2;
const OVER_MIN_SHARE = 0.1;
// 모자란 영양소를 이 묶음이 이만큼은 채워야 점검과 잇는 문장을 쓴다.
const LINK_MIN_SHARE = 0.2;
const MAX_LINKS = 2;

export interface MealGroupMacroRow {
  key: string;
  label: string;
  /** 모르면 null. */
  share: number | null;
  /** 열량 몫보다 크게 치우쳤다. */
  over: boolean;
}

const isOver = (n: MealGroupNutrientType, kcal: MealGroupNutrientType | undefined): boolean =>
  kcal !== undefined && n.key !== 'kcal' && n.share >= OVER_MIN_SHARE && n.share >= kcal.share * OVER_KCAL;

/** 열량·탄수화물·단백질·지방·나트륨 중 이 묶음의 몫. */
export const mealGroupMacroRows = (group: MealGroupNutritionType): MealGroupMacroRow[] => {
  const kcal = group.nutrients.find((n) => n.key === 'kcal');
  return MACRO_ROWS.map(({ key, label }) => {
    const n = group.nutrients.find((x) => x.key === key);
    return { key, label, share: n ? n.share : null, over: n !== undefined && isOver(n, kcal) };
  });
};

/**
 * 판정에서 '많음·부족(기록상 부족)·조금 부족'으로 나온 영양소 — 키 → 표시 판정. 충분·판단 보류·양이 적어서는 뺀다. 판정이 없는 줄
 * (통계의 탄수화물·지방 등)은 건너뛰고, 기록이 모자라 판단하지 않은 결과(insufficient)면 비운다.
 */
export const flaggedNutrients = (
  status: 'ok' | 'insufficient' | undefined,
  items:
    | ReadonlyArray<{ key: string; status: MealNutrientStatusKey | null; recordGap?: boolean; tentative?: boolean }>
    | undefined,
): Map<string, MealNutrientDisplayKey> => {
  const out = new Map<string, MealNutrientDisplayKey>();
  if (status !== 'ok' || !items) return out;
  for (const n of items) {
    if (!n.status) continue;
    const d = mealNutrientDisplayStatus({ status: n.status, recordGap: n.recordGap, tentative: n.tentative });
    if (d === 'high' || d === 'low' || d === 'lowTentative' || d === 'borderline') out.set(n.key, d);
  }
  return out;
};

export interface MealGroupLink {
  key: string;
  label: string;
  share: number;
  status: MealNutrientDisplayKey;
}

/**
 * 이 기간 판정과 잇기 — 줄 옆에 '많음'을 붙이면 '이 묶음의 나트륨이 많다'로 읽혀(튀김 6% 옆 '많음'), 이 묶음이 크게 채운 경우만
 * 문장으로 밝힌다. 많은 영양소는 열량 몫보다 크게 채웠을 때, 모자란 영양소는 20% 이상 채웠을 때. 줄일 것(많음)이 먼저 —
 * 모자란 것을 채운 묶음보다 행동으로 바로 이어진다. 같은 쪽이면 몫이 큰 순.
 */
export const mealGroupLinks = (
  group: MealGroupNutritionType,
  flags: ReadonlyMap<string, MealNutrientDisplayKey>,
): MealGroupLink[] => {
  const kcal = group.nutrients.find((n) => n.key === 'kcal');
  return [...group.nutrients, ...group.highlights]
    .filter((n) => n.key !== 'kcal')
    .flatMap((n) => {
      const status = flags.get(n.key);
      if (!status) return [];
      if (status === 'high' ? !isOver(n, kcal) : n.share < LINK_MIN_SHARE) return [];
      return [{ key: n.key, label: n.label, share: n.share, status }];
    })
    .sort((a, b) => Number(b.status === 'high') - Number(a.status === 'high') || b.share - a.share)
    .slice(0, MAX_LINKS);
};

/** 카드 머리 — '주식 12끼 · 반찬 3끼'(그 묶음이 든 끼니 수 — 막대의 '끼니 수'와 같은 셈, 2026-12-25). */
export const mealGroupCountText = (group: Pick<MealGroupNutritionType, 'mainMeals' | 'sideMeals'>): string =>
  `주식 ${group.mainMeals}끼${group.sideMeals > 0 ? ` · 반찬 ${group.sideMeals}끼` : ''}`;

/** 카드 맨 아래 — 몇 개의 기록으로 어림했는지. */
export const mealGroupBasisText = (
  group: Pick<MealGroupNutritionType, 'mainCount' | 'sideCount' | 'knownCount' | 'macroKnownCount'>,
): string =>
  `기록 ${group.mainCount + group.sideCount}개 중 열량 ${group.knownCount}개 · 탄수화물·지방 ${group.macroKnownCount}개 반영 · 표준 영양값으로 어림`;

/** 열량 구성의 세 조각 — 1g = 4·4·9kcal. */
export const MEAL_MACRO_PARTS = [
  { key: 'carb', label: '탄수화물', short: '탄' },
  { key: 'protein', label: '단백질', short: '단' },
  { key: 'fat', label: '지방', short: '지' },
] as const;

// ── 막대 위 한 줄 ────────────────────────────────────────────────────────────

export interface MealBarJudgment {
  /** '나트륨 하루 평균' */
  lead: string;
  /** '2,300mg' — 굵게 쓴다. */
  amount: string;
  /** '만성질환위험감소섭취량 2,300mg의 100%' */
  versus: string;
  /** 많음만 붙인다 — 나트륨의 '충분'(기준 아래)은 어색하고, 기록이 모자라 판단 보류면 표시 없이 양만. */
  high: boolean;
}

/**
 * 열량·나트륨 막대는 '먹은 것이 어디서 왔나'(다 더하면 100%)라 막대만 봐서는 많은지 적은지 모른다 — 고른 기간의 하루 평균과
 * 기준을 막대 위에 붙인다. 낼 수 없으면 null.
 */
export const mealBarJudgment = (
  metric: Exclude<MealBarMetric, 'count'>,
  data: MealStatsNutrientsResultType | undefined,
): MealBarJudgment | null => {
  const row = data?.rows.find((r) => r.key === metric);
  if (!data || !row || row.intakePerDay === null || !row.reference || data.analyzedDays === 0) return null;
  if (metric === 'kcal') {
    return {
      lead: '열량 하루 평균',
      amount: `${fmt(row.intakePerDay)}kcal`,
      versus: `필요량 ${fmt(row.reference.amount)}kcal${row.percent !== null ? `의 ${row.percent}%` : ''}`,
      high: false,
    };
  }
  const shown = row.status ? mealNutrientDisplayStatus({ status: row.status, recordGap: row.recordGap }) : null;
  const name = row.reference.kind === 'eer' ? '필요량' : MEAL_NUTRIENT_REFERENCE_LABEL[row.reference.kind];
  return {
    lead: '나트륨 하루 평균',
    amount: `${formatNutrientAmount(row.intakePerDay)}mg`,
    versus: `${name} ${formatNutrientAmount(row.reference.amount)}mg${row.percent !== null ? `의 ${row.percent}%` : ''}`,
    high: shown === 'high',
  };
};
