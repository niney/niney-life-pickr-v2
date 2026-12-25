import {
  MEAL_NUTRIENT_MIN_COVERAGE,
  type MealDietAxisType,
  type MealDietVerdictType,
  type MealStatsNutrientKeyType,
  type MealStatsNutrientRowType,
  type MealStatsNutrientsResultType,
} from '@repo/api-contract';
import {
  MEAL_NUTRIENT_LIMIT_OK_LABEL,
  MEAL_NUTRIENT_REFERENCE_LABEL,
  MEAL_NUTRIENT_STATUS_ORDER,
  energyShareText,
  formatNutrientAmount,
  mealNutrientDisplayStatus,
  mealNutrientStatusText,
  type MealNutrientDisplayKey,
} from '@repo/utils';

// 통계 '한눈에'(다섯 축 판정)와 그 축 아래로 묶은 영양소 줄 — 웹(MealDietGlance·MealStatsNutrients·홈 영양정보)과 앱
// (MealDietGlance)이 같은 글자·같은 묶음·같은 값 문구를 쓴다. 판정과 근거는 서버가 낸다(계약 MealDietSummary 머리말) — 여기는
// 그것을 화면 글자로 옮기는 규칙뿐이고, 색과 막대 그리기는 플랫폼별 화면에 둔다.

// ── 한눈에 ──────────────────────────────────────────────────────────────────

const VERDICT_LABEL: Record<MealDietVerdictType, string> = {
  high: '많음',
  slightly_high: '조금 많음',
  ok: '충분',
  slightly_low: '조금 부족',
  low: '부족',
  unknown: '판단 보류',
};

/**
 * 축 판정 글자 — 색만으로 말하지 않게 늘 글자로 쓴다. 줄일 축(짠맛·기름)을 지킨 것은 '충분'이 아니라 '기준 안', 기록이 적어
 * 단정하지 않는 모자람은 영양소 줄처럼 '기록상 부족'.
 */
export const mealDietVerdictLabel = (axis: Pick<MealDietAxisType, 'kind' | 'verdict' | 'tentative'>): string => {
  if (axis.verdict === 'ok' && axis.kind === 'limit') return MEAL_NUTRIENT_LIMIT_OK_LABEL;
  return axis.tentative ? `기록상 ${VERDICT_LABEL[axis.verdict]}` : VERDICT_LABEL[axis.verdict];
};

/** 머리 한 줄 — '12일 · 24끼 · 하루 2끼 · 한 끼 700kcal'. */
export const mealDietMetaText = ({ meals, summary }: Pick<MealStatsNutrientsResultType, 'meals' | 'summary'>): string =>
  [
    `${meals.filter((m) => m > 0).length}일`,
    `${summary.counts.meals}끼`,
    summary.mealsPerDay !== null ? `하루 ${summary.mealsPerDay}끼` : null,
    summary.kcalPerMeal !== null ? `한 끼 ${Math.round(summary.kcalPerMeal).toLocaleString('ko-KR')}kcal` : null,
  ]
    .filter(Boolean)
    .join(' · ');

export const MEAL_DIET_NO_SUMMARY = '이 기간은 기록이 모자라 요약하지 않았어요.';
export const MEAL_DIET_NO_NUTRIENT_NOTE = '정보가 모자라 판정하지 않았어요.';
export const MEAL_DIET_TENTATIVE_NOTE = '안 적은 반찬·과일·우유가 있을 수 있어 단정하지 않았어요.';
// 횟수 단위(2026-12-25) — 한눈에·막대·자주 먹은 음식·묶음 카드 모두 끼니로 센다. 한눈에만 반찬까지 세고(가지 튀김을 곁들인
// 뷔페도 튀김 한 끼) 막대는 주식만이라, 그 차이를 여기서 밝힌다.
export const MEAL_DIET_JUDGE_NOTE =
  '판정은 먹은 양 대비예요 — 지금 식단 그대로 하루 필요 열량을 채우면 기준의 몇 배인지로 봐요(하루 양만 보면 기록한 끼니 수에 따라 달라져서요). 횟수는 그 음식이 든 끼니 수예요(반찬 포함 — 아래 막대는 주식만 세요).';

// ── 영양소 줄 ───────────────────────────────────────────────────────────────

/** 판정 없는 줄(탄수화물·지방 등)과 '정보 N%'가 무슨 뜻인지. */
export const MEAL_STATS_RATIO_NOTE =
  "탄수화물·당류·지방·포화지방·콜레스테롤은 음식 표준값으로 어림해 많고 적음을 따지지 않고, 열량 중 비율만 적정 범위와 나란히 둬요. '정보 N%'는 그 영양소 값을 아는 기록의 열량 비율이에요 — 모르는 기록은 더하지 않아 양이 실제보다 적을 수 있어요.";

/** 양 기준 이름 — 열량은 '필요량', 나머지는 섭취기준 이름. */
export const MEAL_STATS_REFERENCE_LABEL: Record<'eer' | 'rni' | 'ai' | 'cdrr', string> = {
  eer: '필요량',
  ...MEAL_NUTRIENT_REFERENCE_LABEL,
};

// 값을 아는 기록의 열량이 이 비율 아래면 '정보 N%'를 붙인다 — 모르는 기록은 더하지 않아 양이 실제보다 적다
// (탄수화물 93.5g 인데 열량의 39% 처럼 양과 비율이 어긋나 보이는 까닭을 밝힌다).
const COVERAGE_NOTE = 0.9;
// 줄 아래 '주로 …에서' 음식 수 — 영양 탭(주로 먹은 음식 3개)과 같게.
const SOURCE_FOODS = 3;

/** "276mg / 권장섭취량 800mg (35%)" — 영양 탭과 통계 영양소 줄이 같은 문구를 쓴다. 모르는 양은 '-'. */
export const mealNutrientVsRefText = (
  intake: number | null,
  unit: string,
  refLabel: string,
  refAmount: number,
  percent: number | null,
): string =>
  `${intake !== null ? `${formatNutrientAmount(intake)}${unit}` : '-'} / ${refLabel} ${formatNutrientAmount(refAmount)}${unit}` +
  (percent !== null ? ` (${percent}%)` : '');

// 에너지적정비율 문구 — '적정 55~65%', 상한만 있는 성인 포화지방은 '성인 7% 미만'.
const rangeText = (range: MealStatsNutrientRowType['energyRange']): string | null => {
  if (!range || range.max === null) return null;
  const max = Math.round(range.max * 100);
  return range.min !== null ? `적정 ${Math.round(range.min * 100)}~${max}%` : `성인 ${max}% 미만`;
};

/** 화면 판정 — 기록이 모자라 판단하지 않은 결과(insufficient)면 붙이지 않는다(전부 '판단 보류'로 덮지 않게). */
export const mealStatsNutrientDisplay = (r: MealStatsNutrientRowType, judged: boolean): MealNutrientDisplayKey | null =>
  judged && r.status
    ? mealNutrientDisplayStatus({ status: r.status, recordGap: r.recordGap, tentative: r.tentative, okTentative: r.okTentative })
    : null;

/**
 * 줄의 막대 — reference 는 기준 대비(0~150%, 세로선 100%), range 는 열량 중 비율과 적정 범위(0~100% 축). 두 비율을 한 축에
 * 섞지 않게 모양을 가른다. left·width·fill 은 막대 위치(%), band 가 없으면 적정 범위를 모르는 줄(당류).
 */
export type MealStatsNutrientBar =
  | { kind: 'reference'; percent: number | null }
  | { kind: 'range'; band: { left: number; width: number } | null; fill: number };

export interface MealStatsNutrientView {
  /** 판정 — 판정하지 않는 줄(열량·탄수화물·지방 등)은 null. */
  status: MealNutrientDisplayKey | null;
  /** 판정 글자 — 지킨 나트륨 기준은 '충분'이 아니라 '기준 안'(기록이 적으면 '기록상 기준 안'). */
  statusLabel: string | undefined;
  value: string;
  /** 정보가 모자라 길이를 그리지 않는 줄은 null. */
  bar: MealStatsNutrientBar | null;
  note: string | null;
  meta: string | null;
}

// 0~1 비율 → 막대 위치(%) — 소수 첫째까지(0.65 - 0.55 가 10.000000000000009 로 새지 않게).
const pctNum = (share: number): number => Math.round(share * 1000) / 10;

const rangeBar = (share: number, range: MealStatsNutrientRowType['energyRange']): MealStatsNutrientBar => {
  const min = range?.min ?? 0;
  return {
    kind: 'range',
    band: range && range.max !== null ? { left: pctNum(min), width: pctNum(range.max - min) } : null,
    fill: Math.min(100, pctNum(share)),
  };
};

/** 영양소 한 줄에 적을 것 — 판정·값·막대·덧말. */
export const mealStatsNutrientView = (r: MealStatsNutrientRowType, judged: boolean): MealStatsNutrientView => {
  const status = mealStatsNutrientDisplay(r, judged);
  const meta: string[] = [];
  const shareText = (share: number): string => {
    const range = rangeText(r.energyRange);
    return `열량의 ${energyShareText(share, r.energyRange?.max)}${range ? ` (${range})` : ''}`;
  };
  let value: string;
  let bar: MealStatsNutrientBar | null = null;
  if (r.reference) {
    // 섭취기준이 있는 줄(열량은 필요량) — 영양 탭과 같은 문구·막대. 단백질은 열량 중 비율도 덧붙여 탄수화물·지방과 견준다.
    value = mealNutrientVsRefText(
      r.intakePerDay,
      r.unit,
      MEAL_STATS_REFERENCE_LABEL[r.reference.kind],
      r.reference.amount,
      r.percent,
    );
    bar = { kind: 'reference', percent: r.percent };
    if (r.energyShare !== null) meta.push(shareText(r.energyShare));
  } else {
    // 판정 없는 줄 — 정보가 모자라면(60% 미만) 양만, 비율·막대는 그리지 않는다(모자란 자료로 길이를 그리면 오해한다).
    const weak = r.intakePerDay === null || r.coverage < MEAL_NUTRIENT_MIN_COVERAGE;
    const amount = r.intakePerDay === null ? '-' : `${formatNutrientAmount(r.intakePerDay)}${r.unit}`;
    if (!weak && r.energyShare !== null) {
      value = `${amount} · ${shareText(r.energyShare)}`;
      bar = rangeBar(r.energyShare, r.energyRange);
    } else {
      value = amount;
    }
    if (r.coverage < COVERAGE_NOTE) {
      meta.push(r.coverage > 0 ? `정보 ${Math.round(r.coverage * 100)}%` : '정보 없음');
    }
  }
  const sources = r.topFoods.slice(0, SOURCE_FOODS).map((f) => f.name);
  if (sources.length > 0) meta.push(`주로 ${sources.join('·')}에서`);
  return {
    status,
    statusLabel: status ? mealNutrientStatusText(status, r.reference?.kind) : undefined,
    value,
    bar,
    note: r.note,
    meta: meta.length > 0 ? meta.join(' · ') : null,
  };
};

// ── 묶음 ────────────────────────────────────────────────────────────────────

// 축 밖의 묶음 — 열량·탄수화물(판정 없는 바탕 숫자)과 축에 들지 않은 비타민·무기질.
const ENERGY_GROUP = 'energy';
const OTHERS_GROUP = 'others';
const ENERGY_KEYS: readonly MealStatsNutrientKeyType[] = ['kcal', 'carb', 'sugar'];

/** 묶음 아래 덧말 — 그 축의 판정에 넣지 않은 줄이 있는 까닭. */
export const MEAL_STATS_GROUP_NOTE: Readonly<Record<string, string>> = {
  calcium: '비타민 D 는 음식만으로는 채우기 어려워(햇빛으로도 만들어져요) 칼슘 판정에는 넣지 않았어요.',
};

export interface MealStatsNutrientGroup {
  key: string;
  label: string;
  /** 한눈에의 축(짠맛·기름·채소과일·칼슘·단백질) — 축 밖의 묶음은 null. */
  axis: MealDietAxisType | null;
  rows: MealStatsNutrientRowType[];
}

const rankOf = (d: MealNutrientDisplayKey | null): number => (d ? MEAL_NUTRIENT_STATUS_ORDER[d] : 99);

/** 서버가 준 축 차례대로, 그 뒤에 축 밖의 비타민·무기질(판정 순)과 열량·탄수화물. 줄이 없는 묶음은 뺀다. */
export const mealStatsNutrientGroups = (data: MealStatsNutrientsResultType, judged: boolean): MealStatsNutrientGroup[] => {
  const byKey = new Map(data.rows.map((r) => [r.key, r]));
  const pickRows = (keys: readonly MealStatsNutrientKeyType[]): MealStatsNutrientRowType[] =>
    keys.flatMap((k) => {
      const r = byKey.get(k);
      return r ? [r] : [];
    });
  const used = new Set<MealStatsNutrientKeyType>(ENERGY_KEYS);
  const groups: MealStatsNutrientGroup[] = data.summary.axes.map((axis) => {
    for (const k of axis.nutrients) used.add(k);
    return { key: axis.key, label: axis.label, axis, rows: pickRows(axis.nutrients) };
  });
  const others = data.rows
    .filter((r) => !used.has(r.key))
    .sort((a, b) => rankOf(mealStatsNutrientDisplay(a, judged)) - rankOf(mealStatsNutrientDisplay(b, judged)));
  return [
    ...groups,
    { key: OTHERS_GROUP, label: '그 밖의 비타민·무기질', axis: null, rows: others },
    { key: ENERGY_GROUP, label: '열량·탄수화물', axis: null, rows: pickRows(ENERGY_KEYS) },
  ].filter((g) => g.rows.length > 0);
};

/**
 * 묶음 머리의 요약 한 줄 — 줄의 판정 수('부족 4 · 양이 적어서 1'), 판정이 없는 묶음은 든 영양소 이름. 줄이 하나뿐인 묶음은 그
 * 영양소 이름만(묶음 이름과 같으면 비운다) — 머리의 축 판정(먹은 양 대비) 옆에 줄의 판정(하루 양) 하나를 세어 두면
 * '많음 … 기준 안 1'처럼 어긋나 보인다.
 */
export const mealStatsGroupSummary = (group: Pick<MealStatsNutrientGroup, 'label' | 'rows'>, judged: boolean): string => {
  const names = group.rows.map((r) => r.label.replace(/\(.*\)$/, ''));
  if (group.rows.length === 1) return names[0] === group.label ? '' : (names[0] ?? '');
  const counts = new Map<string, { n: number; rank: number }>();
  for (const r of group.rows) {
    const d = mealStatsNutrientDisplay(r, judged);
    if (!d) continue;
    const label = mealNutrientStatusText(d, r.reference?.kind);
    counts.set(label, { n: (counts.get(label)?.n ?? 0) + 1, rank: rankOf(d) });
  }
  if (counts.size === 0) return names.join('·');
  return [...counts.entries()]
    .sort((a, b) => a[1].rank - b[1].rank)
    .map(([label, c]) => `${label} ${c.n}`)
    .join(' · ');
};
