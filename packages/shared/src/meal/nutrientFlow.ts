import type { MealStatsNutrientRowType, MealStatsNutrientsResultType } from '@repo/api-contract';
import { formatNutrientAmount } from '@repo/utils';
import { MEAL_STATS_REFERENCE_LABEL } from './diet.js';

// 영양소 하나의 흐름(날마다·주마다) — 통계 영양소 줄을 누르면 나오는 막대와 그 설명. 웹(MealStatsNutrients)과 앱
// (MealNutrientFlow)이 같은 막대·같은 문장을 쓰고, 그리기(색·크기·누르기)만 플랫폼별 화면에 둔다.

// 날마다 막대는 이 일수까지(1주·1달), 더 길면(3달) 주마다. 비타민·무기질은 하루하루 들쭉날쭉해 늘 주마다.
const DAILY_MAX_DAYS = 31;
const WEEK = 7;

/** 흐름에 쓰는 날짜별 값 — 서버가 dates 와 같은 순서로 준다. 평균에 든 날(counted)은 서버 판정 그대로 쓴다(한 끼 기록에 남은
 * 끼니가 모두 '안 먹음'인 날도 든다). */
export type MealFlowDays = Pick<
  MealStatsNutrientsResultType,
  'dates' | 'meals' | 'skipped' | 'counted' | 'unknownKcal' | 'status'
>;

type FlowRow = Pick<MealStatsNutrientRowType, 'group' | 'daily' | 'reference' | 'unit'>;

export interface MealFlowBar {
  key: string;
  label: string;
  value: number | null;
  /** full = 평균에 든 날(주), partial = 한 끼만 기록한 날(평균에서 뺌), empty = 기록 없음. */
  state: 'full' | 'partial' | 'empty';
  /** 날마다면 그날 끼니 수, 주마다면 평균에 든 날 수. */
  count: number;
  /** 날마다 — 그날 기록이 없는 끼니에 붙은 '안 먹음' 수. */
  skipped: number;
  /** 날마다 — 열량을 모르는 음식 수(그 음식은 합계에서 빠져 막대가 실제보다 낮다). */
  unknown: number;
}

const shortDate = (d: string): string => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`;

/** 흐름 표·설명의 양 — 모르면 줄표. */
export const mealFlowAmountText = (v: number | null, unit: string): string =>
  v === null ? '—' : `${formatNutrientAmount(v)}${unit}`;

/** 주마다 볼 영양소·기간인가 — 아니면 날마다. */
export const isWeeklyMealFlow = (row: Pick<FlowRow, 'group'>, dates: readonly string[]): boolean =>
  row.group === 'micro' || dates.length > DAILY_MAX_DAYS;

const dailyBars = (row: FlowRow, days: MealFlowDays): MealFlowBar[] =>
  days.dates.map((d, i) => {
    const m = days.meals[i] ?? 0;
    return {
      key: d,
      label: shortDate(d),
      value: row.daily[i] ?? null,
      state: m === 0 ? 'empty' : days.counted[i] ? 'full' : 'partial',
      count: m,
      skipped: days.skipped[i] ?? 0,
      unknown: days.unknownKcal[i] ?? 0,
    };
  });

// 주마다 — 끝(오늘)에서부터 7일씩 묶어 평균에 든 날만 평균(점검과 같은 셈). 맨 앞 묶음은 7일이 안 될 수 있다.
const weeklyBars = (row: FlowRow, days: MealFlowDays): MealFlowBar[] => {
  const { dates } = days;
  const out: MealFlowBar[] = [];
  for (let end = dates.length; end > 0; end -= WEEK) {
    const start = Math.max(0, end - WEEK);
    let sum = 0;
    let n = 0;
    for (let i = start; i < end; i += 1) {
      if (!days.counted[i]) continue;
      sum += row.daily[i] ?? 0;
      n += 1;
    }
    out.unshift({
      key: dates[start]!,
      label: `${shortDate(dates[start]!)}~${shortDate(dates[end - 1]!)}`,
      value: n > 0 ? sum / n : null,
      state: n > 0 ? 'full' : 'empty',
      count: n,
      skipped: 0,
      unknown: 0,
    });
  }
  return out;
};

export interface MealNutrientFlow {
  weekly: boolean;
  /** 비었으면 흐름이 없다(주마다 볼 영양소인데 한 주뿐인 기간). */
  bars: MealFlowBar[];
  /** 기준선(필요량·섭취기준)의 양 — 기준이 없는 영양소는 null. */
  reference: number | null;
  /** 막대 높이의 분모 — 기준선이 맨 위에 붙지 않게 약간 띄운다. */
  top: number;
}

export const MEAL_FLOW_TOO_SHORT =
  '비타민·무기질은 날마다 들쭉날쭉해 주마다 평균으로 봐요. 1주는 평균이 하나라 흐름은 1달·3달에서 보여요.';

export const mealNutrientFlow = (row: FlowRow, days: MealFlowDays): MealNutrientFlow => {
  const weekly = isWeeklyMealFlow(row, days.dates);
  const bars = weekly ? weeklyBars(row, days) : dailyBars(row, days);
  const reference = row.reference?.amount ?? null;
  const max = Math.max(reference ?? 0, ...bars.map((b) => b.value ?? 0));
  return {
    weekly,
    bars: weekly && bars.length < 2 ? [] : bars,
    reference,
    top: max > 0 ? max * 1.12 : 1,
  };
};

/** 막대 하나의 설명 — 고른 막대 아래에 글로 적는다. */
export const describeMealFlowBar = (b: MealFlowBar, unit: string, weekly: boolean): string => {
  if (weekly) {
    return b.value === null
      ? `${b.label} · 두 끼 이상 기록한 날 없음`
      : `${b.label} · 하루 평균 ${mealFlowAmountText(b.value, unit)} (두 끼 이상 기록한 ${b.count}일)`;
  }
  if (b.state === 'empty') return `${b.label} · 기록 없음`;
  const head =
    `${b.label} · ${b.value === null ? '값을 아는 기록 없음' : mealFlowAmountText(b.value, unit)} · ${b.count}끼` +
    (b.skipped > 0 ? ` + 안 먹음 ${b.skipped}` : '') +
    (b.unknown > 0 ? ` · 열량 모르는 음식 ${b.unknown}개(실제보다 적어요)` : '');
  return b.state === 'partial' ? `${head} — 한 끼만 기록해 평균에서 뺐어요` : head;
};

/** 아무 막대도 고르지 않았을 때의 한 줄 — 기준을 채운(넘은) 날 수, 기준이 없으면 가장 많은 날. */
export const mealFlowSummary = (
  row: Pick<FlowRow, 'reference' | 'unit'>,
  { bars, weekly }: Pick<MealNutrientFlow, 'bars' | 'weekly'>,
): string => {
  const counted = bars.filter((b): b is MealFlowBar & { value: number } => b.state === 'full' && b.value !== null);
  const unit = weekly ? '주' : '날';
  const n = weekly ? '주' : '일';
  if (counted.length === 0) return weekly ? '두 끼 이상 기록한 날이 있는 주가 없어요.' : '두 끼 이상 기록한 날이 없어요.';
  const ref = row.reference;
  // 열량은 필요량을 '채운 날'을 세지 않는다 — 채우는 것이 목표가 아니고, 하루 한두 끼를 먹는 사람에게는 늘 0일이다.
  if (ref && ref.kind !== 'eer') {
    const hits =
      ref.kind === 'cdrr'
        ? counted.filter((b) => b.value > ref.amount).length
        : counted.filter((b) => b.value >= ref.amount).length;
    const verb = ref.kind === 'cdrr' ? '넘은' : '채운';
    return `${MEAL_STATS_REFERENCE_LABEL[ref.kind]}을 ${verb} ${unit} — ${counted.length}${n} 중 ${hits}${n}`;
  }
  const best = counted.reduce((a, b) => (b.value > a.value ? b : a));
  return `가장 많은 ${unit} ${best.label} · ${mealFlowAmountText(best.value, row.unit)}`;
};

// 받침이 있으면 '을', 없으면 '를' — 비타민 A·C·D 처럼 영문으로 끝나면 읽는 소리(에이·씨·디)가 모음으로 끝나 '를'.
const objectParticle = (word: string): string => {
  const c = word.charCodeAt(word.length - 1);
  if (c >= 0xac00 && c <= 0xd7a3) return (c - 0xac00) % 28 === 0 ? '를' : '을';
  return '를';
};

/** '나트륨을 많이 준 음식' */
export const mealTopFoodsTitle = (label: string): string => `${label}${objectParticle(label)} 많이 준 음식`;
export const MEAL_TOP_FOODS_EMPTY = '이 영양소 값을 아는 기록이 없어요.';
export const MEAL_TOP_FOODS_NOTE = '이 기간 모든 기록(한 끼만 적은 날 포함)에서 그 영양소 중 차지한 몫이에요.';
