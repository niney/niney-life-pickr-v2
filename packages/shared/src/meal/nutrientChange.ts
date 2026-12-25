import {
  MEAL_NUTRIENT_MIN_COVERAGE,
  type MealNutrientStatusType,
  type MealStatsNutrientKeyType,
  type MealStatsNutrientsResultType,
} from '@repo/api-contract';
import {
  formatNutrientAmount,
  mealNutrientDisplayStatus,
  mealNutrientStatusText,
  toLocalDateKey,
  type MealNutrientDisplayKey,
} from '@repo/utils';

// 직전 같은 길이 기간과 견주기(2026-11-09 통계 → 2026-11-11 건강식단 이야기·홈 줄 → 2026-12-23 앱 한눈에도 같이 쓴다) — 하루 평균이 10% 넘게, 그리고
// 날마다의 들쭉날쭉함보다 크게 달라진 영양소에만 한 줄을 붙인다.
//
// 10% 만 보던 때는 거의 모든 영양소가 늘 '달라졌어요'였다(2026-12-22 실제 계정): 하루 한두 끼의 기록은 날마다 크게 출렁여, 두 기간의
// 날을 섞어 아무렇게나 다시 나눠도 그만한 차이가 흔하다. 화면에 뜬 줄 가운데 우연을 넘는 것은 1주 10줄 중 0, 1달 11줄 중 1이었고,
// 지난 두 달 어느 날을 골라도 스무 줄 중 열다섯이 떴다. 그래서 평균의 차이가 그 출렁임으로 생길 만한 크기인지부터 본다.
export const NUTRIENT_CHANGE_MIN = 0.1;

// 기간의 이만큼은 평균에 들어야 그 기간을 대표한다 — 석 달 중 이레를 적은 기간과 견줘 '줄었어요'라고 하지 않는다.
const COMPARE_MIN_SHARE = 1 / 3;

/** 견줄 만한 기간인가 — 판정이 나왔고(평균에 든 날 4일 이상), 기간의 3분의 1 이상이 평균에 들었다. */
export const isComparablePeriod = (
  d: Pick<MealStatsNutrientsResultType, 'status' | 'days' | 'analyzedDays'> | null | undefined,
): boolean => !!d && d.status === 'ok' && d.analyzedDays >= d.days * COMPARE_MIN_SHARE;

/** 견줄 수 있는 한 줄 — 통계 영양소 줄과 영양 점검 줄이 같은 모양이다(같은 셈). */
export interface NutrientPeriodValue {
  intakePerDay: number | null;
  coverage: number;
  unit: string;
  status: MealNutrientStatusType | null;
  recordGap: boolean;
  tentative?: boolean;
  okTentative?: boolean;
  reference?: { kind: string } | null;
  /** 평균에 든 날의 하루 양(countedDailyValues) — 달라진 것이 날마다의 출렁임을 넘는지 본다. */
  days: readonly number[];
}

/** 평균에 든 날의 하루 양 — 그날 값을 아는 기록이 없으면 0(서버의 하루 평균과 같은 셈). from 을 주면 그날부터. */
export const countedDailyValues = (
  data: Pick<MealStatsNutrientsResultType, 'dates' | 'counted' | 'rows'>,
  key: string,
  from = '',
): number[] => {
  const daily = data.rows.find((r) => r.key === key)?.daily ?? [];
  return data.dates.flatMap((date, i) => (data.counted[i] && date >= from ? [daily[i] ?? 0] : []));
};

/** 통계 응답의 한 줄 — 그 영양소 줄이 없으면 null. */
export const periodValueOf = (data: MealStatsNutrientsResultType, key: string): NutrientPeriodValue | null => {
  const row = data.rows.find((r) => r.key === key);
  return row ? { ...row, days: countedDailyValues(data, key) } : null;
};

const meanAndError = (values: readonly number[]): { mean: number; error: number } => {
  const mean = values.reduce((sum, v) => sum + v, 0) / values.length;
  const variance = values.reduce((sum, v) => sum + (v - mean) ** 2, 0) / (values.length - 1);
  return { mean, error: variance / values.length };
};

/**
 * 두 기간의 하루 평균 차이가 날마다의 출렁임으로 생길 만한 크기를 넘는가(Welch t, 95%). 문턱은 날이 적을수록 높다 — t 분포 97.5%
 * 점의 근사식(자유도 4 → 2.73, 10 → 2.23, 60 → 2.00. 실제 값 2.78 · 2.23 · 2.00).
 */
export const beyondDailyNoise = (now: readonly number[], before: readonly number[]): boolean => {
  if (now.length < 2 || before.length < 2) return false;
  const a = meanAndError(now);
  const b = meanAndError(before);
  const error = a.error + b.error;
  if (error === 0) return a.mean !== b.mean;
  const freedom = error ** 2 / (a.error ** 2 / (now.length - 1) + b.error ** 2 / (before.length - 1));
  return Math.abs(a.mean - b.mean) / Math.sqrt(error) >= 1.96 + 2.37 / freedom + 2.82 / freedom ** 2;
};

export interface NutrientChange {
  /** 이번 − 직전(하루 평균, 그 영양소의 단위). */
  diff: number;
  /** 직전 대비 비율(0.2 = 20% 늘었다). */
  rel: number;
  unit: string;
  now: MealNutrientDisplayKey | null;
  before: MealNutrientDisplayKey | null;
  /** 직전 판정의 글자 — 지킨 나트륨 기준은 '충분'이 아니라 '기준 안'. */
  beforeLabel: string | null;
}

const displayOf = (v: NutrientPeriodValue): MealNutrientDisplayKey | null =>
  v.status
    ? mealNutrientDisplayStatus({ status: v.status, recordGap: v.recordGap, tentative: v.tentative, okTentative: v.okTentative })
    : null;

/**
 * 직전 기간보다 하루 평균이 달라진 정도 — 견줄 수 없거나(값 없음·정보 부족), 차이가 10% 안쪽이거나, 날마다의 출렁임으로 생길 만한
 * 크기면 null. 기간끼리 견줄 만한지(isComparablePeriod)는 부르는 쪽이 먼저 본다.
 */
export const nutrientChange = (
  now: NutrientPeriodValue | null | undefined,
  before: NutrientPeriodValue | null | undefined,
): NutrientChange | null => {
  if (!now || !before || now.intakePerDay === null || before.intakePerDay === null || before.intakePerDay <= 0) return null;
  // 정보가 모자란 쪽이 있으면 양이 실제보다 적게 잡혀 차이가 정보 차이일 수 있다.
  if (now.coverage < MEAL_NUTRIENT_MIN_COVERAGE || before.coverage < MEAL_NUTRIENT_MIN_COVERAGE) return null;
  const diff = now.intakePerDay - before.intakePerDay;
  const rel = diff / before.intakePerDay;
  if (Math.abs(rel) < NUTRIENT_CHANGE_MIN || !beyondDailyNoise(now.days, before.days)) return null;
  const was = displayOf(before);
  return {
    diff,
    rel,
    unit: now.unit,
    now: displayOf(now),
    before: was,
    beforeLabel: was && mealNutrientStatusText(was, before.reference?.kind),
  };
};

/**
 * 두 기간의 기록량이 비슷한가 — 하루 평균 열량이 이만큼 넘게 다르면, 영양소 하나의 차이는 먹는 것이 바뀐 것이 아니라 적은(먹은)
 * 양이 달라진 것일 수 있다.
 */
export const ENERGY_CHANGE_MAX = 0.15;
export const comparableRecording = (nowKcal: number | null | undefined, beforeKcal: number | null | undefined): boolean =>
  typeof nowKcal === 'number' && typeof beforeKcal === 'number' && nowKcal > 0 && beforeKcal > 0 && Math.abs(nowKcal / beforeKcal - 1) <= ENERGY_CHANGE_MAX;

/**
 * 영양소 하나의 변화를 말할 때의 규칙 — 건강식단 이야기의 내 값, 홈의 건강식단 줄, 통계 탭의 영양소 줄(열량 줄만 빼고)이 같이 쓴다.
 * 기록량이 다른 두 기간을 견주면 모든 영양소가 함께 움직여, 덜 적은 것을 좋아진 것으로 읽는다(2026-11-11 실제 계정: 하루 열량이
 * 1,495 → 1,047kcal 로 30% 달랐고, 나트륨·식이섬유가 함께 55%·58% '줄었어요'로 나왔다). 그래서 ① 두 기간의 하루 평균 열량이
 * 비슷할 때만(둘 다 알 때), ② 어느 쪽도 '기록 더 필요'가 아닐 때만 말한다. 열량 줄 자체의 변화는 nutrientChange 로 그대로 말한다
 * (그것이 기록량이 달라졌다는 사실이다).
 */
export const comparableNutrientChange = (
  now: NutrientPeriodValue | null | undefined,
  before: NutrientPeriodValue | null | undefined,
  energy: { now: number | null | undefined; before: number | null | undefined },
): NutrientChange | null => {
  if (!comparableRecording(energy.now, energy.before)) return null;
  const change = nutrientChange(now, before);
  return change && change.now !== 'recordGap' && change.before !== 'recordGap' ? change : null;
};

const direction = (c: NutrientChange): string => (c.diff > 0 ? '늘었어요' : '줄었어요');
const percentOf = (c: NutrientChange): number => Math.round(Math.abs(c.rel) * 100);

/** 변화 한 줄 — '직전 1달보다 하루 800mg(31%) 늘었어요 · 직전엔 기준 안'. 판정이 바뀌었을 때만 직전 판정을 덧붙인다. */
export const nutrientChangeText = (c: NutrientChange, prevLabel: string): string => {
  const status = c.beforeLabel && c.now !== c.before ? ` · 직전엔 ${c.beforeLabel}` : '';
  return `${prevLabel}보다 하루 ${formatNutrientAmount(Math.abs(c.diff))}${c.unit}(${percentOf(c)}%) ${direction(c)}${status}`;
};

/** 짧은 변화 한 줄 — '직전 2주보다 31% 늘었어요'. 자리가 좁은 곳(영상의 쪽지). */
export const nutrientChangeShort = (c: NutrientChange, prevLabel: string): string =>
  `${prevLabel}보다 ${percentOf(c)}% ${direction(c)}`;

/** 오늘까지 days 일(오늘 포함)과 그 직전 같은 길이 기간 — 날짜 키(YYYY-MM-DD, 이 기기의 날짜). */
export const periodAndPrevious = (days: number, today: Date = new Date()): { now: { from: string; to: string }; previous: { from: string; to: string } } => {
  const key = (ago: number): string => {
    const d = new Date(today);
    d.setDate(d.getDate() - ago);
    return toLocalDateKey(d);
  };
  return { now: { from: key(days - 1), to: key(0) }, previous: { from: key(2 * days - 1), to: key(days) } };
};

// ── 통계의 두 기간 ──────────────────────────────────────────────────────────

/** 1주는 견주지 않는다 — 열 끼 안팎의 평균은 날마다의 출렁임이 차이보다 크다(2026-12-22). */
export const comparesPreviousPeriod = (days: number): boolean => days > 7;

export interface MealPeriodComparison {
  /** 뚜렷하게 달라진 영양소의 한 줄 — 견주지 못했으면 비어 있다. */
  changes: ReadonlyMap<MealStatsNutrientKeyType, string>;
  /** 무엇과 견줬는지, 못 견줬으면 왜인지. 이번 기간부터 견줄 만하지 않으면 null(그 말은 다른 안내가 한다). */
  note: string | null;
}

// 받침이 있으면 '은', 없으면 '는' — '1달은', '1주는'.
const topicParticle = (word: string): string => {
  const c = word.charCodeAt(word.length - 1);
  return c >= 0xac00 && c <= 0xd7a3 && (c - 0xac00) % 28 !== 0 ? '은' : '는';
};

const kcalText = (v: number | null): string => (v === null ? '모름' : `${Math.round(v).toLocaleString('ko-KR')}kcal`);

/**
 * 고른 기간과 직전 같은 길이 기간 — 영양소 줄마다의 변화와, 무엇과 견줬는지 한 줄. 열량 줄은 달라진 대로 말하고, 영양소 줄은
 * 두 기간의 기록량(하루 열량)이 비슷할 때만 말한다: 하루 열량이 많이 다르면 영양소마다의 차이는 '적은 양'의 차이라 열량 줄만
 * 견주고 그 까닭을 알린다(2026-11-11 — 전에는 모든 영양소가 함께 '줄었어요'로 나왔다).
 */
export const mealPeriodComparison = (
  data: MealStatsNutrientsResultType,
  previous: MealStatsNutrientsResultType | null | undefined,
  /** 고른 기간의 이름(1달·3달). */
  rangeLabel: string,
): MealPeriodComparison => {
  const changes = new Map<MealStatsNutrientKeyType, string>();
  if (!isComparablePeriod(data) || !previous || previous.days !== data.days) return { changes, note: null };
  const prevLabel = `직전 ${rangeLabel}`;
  if (!isComparablePeriod(previous)) {
    const why = previous.analyzedDays > 0 ? `${previous.analyzedDays}일뿐이라` : '없어';
    return { changes, note: `${prevLabel}${topicParticle(rangeLabel)} 평균에 든 날이 ${why} 견주지 않았어요.` };
  }
  const energy = {
    now: periodValueOf(data, 'kcal')?.intakePerDay ?? null,
    before: periodValueOf(previous, 'kcal')?.intakePerDay ?? null,
  };
  for (const { key } of data.rows) {
    const [now, before] = [periodValueOf(data, key), periodValueOf(previous, key)];
    const change = key === 'kcal' ? nutrientChange(now, before) : comparableNutrientChange(now, before, energy);
    if (change) changes.set(key, nutrientChangeText(change, prevLabel));
  }
  if (!comparableRecording(energy.now, energy.before)) {
    return {
      changes,
      note: `${prevLabel}${topicParticle(rangeLabel)} 기록한 양이 달라(하루 열량 ${kcalText(energy.before)} → ${kcalText(energy.now)}) 열량 말고는 견주지 않았어요.`,
    };
  }
  const found = changes.size > 0 ? '날마다의 들쭉날쭉함보다 크게 달라진 영양소만 줄 아래에 적었어요.' : '뚜렷하게 달라진 영양소는 없어요.';
  return { changes, note: `${prevLabel}(평균에 든 날 ${previous.analyzedDays}일)과 견줘 ${found}` };
};
