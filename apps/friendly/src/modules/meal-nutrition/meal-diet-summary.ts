import {
  MEAL_NUTRIENT_MIN_COVERAGE,
  type MealDietAxisKeyType,
  type MealDietAxisType,
  type MealDietSummaryType,
  type MealDietVerdictType,
  type MealStatsNutrientKeyType,
  type MealStatsNutrientRowType,
} from '@repo/api-contract';
import { energyShareText } from '@repo/utils';
import { normalizeTerm } from '../../lib/text.js';
import { isSoupDish } from './soup-dish.js';

// 통계 '한눈에'(2026-11-27) — 영양소 줄 스물한 개를 다섯 축으로 접어 판정하고, 축마다 근거 두 줄을 붙인다. 순수 함수.
//
// 왜 먹은 양 대비인가: 줄의 판정(하루 양 ÷ 기준)은 식단이 아니라 기록한 양을 따라간다. 실제 계정에서 같은 식단인데 하루
// 1.5끼를 적은 달은 나트륨 87%('충분'), 2끼를 적은 달은 141%('많음')였고, 먹은 양 대비로는 두 달 모두 기준의 약 2배였다
// (1주·1달·3달 모두 195~217%). 그래서 축은 "지금 식단 그대로 하루 필요 열량을 채우면 기준의 몇 배인가"(영양소 ÷ 그 값을 아는
// 기록의 열량, 기준 ÷ 필요 열량)로 본다. 하루 양이 이미 기준을 넘겼거나(줄일 축) 채웠으면(채울 축) 그 배수를 쓴다.
//
// 판정은 느리게 변한다(식단의 성향이라 그렇다) — 그래서 변화를 따라가는 숫자가 아니라 지금 상태의 설명으로 쓴다. 먹은 것으로
// 본 근거는 끼니 단위 횟수다(그 종류가 하나라도 든 끼니 수). 주재료가 음식마다 하나라 비빔밥 속 채소는 못 세므로 채소는
// '나물·샐러드·김치 같은 채소 반찬'처럼 뜻이 분명한 것만 센다(vegetable-side).
//
// 채울 축은 기록이 적으면 단정하지 않는다(2026-12-22) — 먹은 양 대비라 끼니 수에는 흔들리지 않지만, 반찬·과일·우유를 안 적었으면
// 채소·과일·칼슘은 그만큼 낮게 나온다. 영양소 줄이 '기록상 부족'일 때 같은 화면의 축이 '부족'이라고 하던 것을 맞췄다.

export const DIET_AXES: ReadonlyArray<{
  key: MealDietAxisKeyType;
  label: string;
  kind: 'limit' | 'need';
  /** 이 축 아래로 묶는 영양소 줄(보이는 차례). */
  nutrients: readonly MealStatsNutrientKeyType[];
  /** 판정에 넣는 영양소 — 비타민 D 는 음식만으로는 늘 낮아(하루 세 끼 기록에서도 기준의 22%) 칼슘 축 판정에서 뺀다. */
  judged: readonly MealStatsNutrientKeyType[];
}> = [
  { key: 'salt', label: '짠맛', kind: 'limit', nutrients: ['sodium'], judged: ['sodium'] },
  { key: 'fat', label: '기름', kind: 'limit', nutrients: ['fat', 'saturatedFat', 'cholesterol'], judged: ['fat', 'saturatedFat'] },
  {
    key: 'produce',
    label: '채소·과일',
    kind: 'need',
    nutrients: ['vitaminA', 'vitaminC', 'folate', 'potassium', 'fiber'],
    judged: ['vitaminA', 'vitaminC', 'folate', 'potassium', 'fiber'],
  },
  { key: 'calcium', label: '칼슘', kind: 'need', nutrients: ['calcium', 'vitaminD'], judged: ['calcium'] },
  { key: 'protein', label: '단백질', kind: 'need', nutrients: ['protein'], judged: ['protein'] },
];

// 축 판정의 문턱 — 줄일 축은 기준의 1.5배, 채울 축은 70%(권장섭취량의 70% 안팎이 평균필요량이라 영양소 줄의 '부족'과 결이 같다).
const HIGH_RATIO = 1.5;
const LOW_RATIO = 0.7;

/**
 * 식단이 짠가 — 하루 양이 기준을 넘었거나(영양소 줄의 '많음'), 먹은 양 대비로 기준의 1.5배를 넘는다(한눈에의 짠맛 '많음').
 * 추천의 '나트륨 많음' 신호와 영양 탭의 한 끼·곁들임 제안이 이 규칙을 쓴다 — 예전엔 하루 양만 봐서, 하루 한두 끼를 적는
 * 사람은 통계가 '짠맛 많음'이라고 하는데 추천은 국밥을 권했다(2026-11-27).
 */
export const isSaltyDiet = (
  sodium: { status: string; byEnergyRatio?: number | null } | null | undefined,
): boolean =>
  !!sodium && (sodium.status === 'high' || (typeof sodium.byEnergyRatio === 'number' && sodium.byEnergyRatio > HIGH_RATIO));
// 채소·과일 축은 다섯 가운데 이만큼은 값을 알아야 평균을 낸다.
const MIN_PRODUCE_MEMBERS = 3;
// 근거 줄의 '많이 준 음식' 수.
const FOCUS_FOODS = 3;

export interface DietCounts {
  /** 기간의 모든 끼니(기록) 수와 기록한 날 수. */
  meals: number;
  days: number;
  soupNoodle: number;
  fried: number;
  vegSide: number;
  fruit: number;
  dairy: number;
  /** 과일·우유를 묻는 칸에 '없음'이라고 답했고 기록에도 없는 날 수 — 0번이 안 먹은 것인지 안 적은 것인지 가른다. */
  noFruitDays: number;
  noDairyDays: number;
}

export interface DietSummaryInput {
  /** 화면에 나가는 영양소 줄(하루 양 판정 포함). */
  rows: readonly MealStatsNutrientRowType[];
  /** 먹은 양 대비 기준의 배수 — 섭취기준이 있는 영양소만(정보가 모자라면 null). */
  ratios: ReadonlyMap<MealStatsNutrientKeyType, number | null>;
  /** 기간 판정이 나왔는가(평균에 든 날이 모자라면 false — 축은 모두 'unknown'). */
  judged: boolean;
  /** 기록이 적어 모자람을 단정하지 않는가 — 영양소 점검의 energy.sparse(줄의 '기록상 부족'과 같은 조건). */
  sparse: boolean;
  /** 평균에 든 날 가운데 나트륨이 기준을 넘은 날. */
  sodiumDaysOver: number;
  counts: DietCounts;
  /** 기간 모든 기록의 열량 합(한 끼 평균용). */
  totalKcal: number;
  /** 음식 이름 → 조리 형태(많이 준 음식이 국물 요리인지). */
  dishTypeByFood: ReadonlyMap<string, string | null>;
}

const round = (v: number, digits: number): number => {
  const f = 10 ** digits;
  return Math.round(v * f) / f;
};
const pct = (ratio: number): string => `${Math.round(ratio * 100)}%`;
/** '약 2배'·'약 1.3배' — 소수 첫째까지, 정수면 정수로. */
const times = (ratio: number): string => `약 ${String(round(ratio, 1)).replace(/\.0$/, '')}배`;
/** 기준 대비 — 1.1배부터 배수('약 1.7배'), 그 아래는 %('104%' — '약 1배'로 뭉개지지 않게). */
const vsRef = (ratio: number): string => (ratio >= 1.1 ? times(ratio) : pct(ratio));
const sharePct = (share: number): string => `${Math.round(share * 100)}%`;

// 근거 줄은 두 기준을 함께 쓴다(2026-12-25) — 판정은 먹은 양 대비(이대로 하루 필요 열량만큼 먹으면)인데, 같은 화면 아래 영양소 줄은
// 기록한 하루 평균으로 판정한다. 하루 한두 끼만 적은 주에 위는 '짠맛 많음 · 약 1.7배', 아래는 '나트륨 기준 안 · 53%'로 보여
// 서로 어긋나 보였다 — 한 줄에 두 숫자를 이름 붙여 두면 어느 쪽도 틀리지 않았음이 보인다.
/**
 * 먹은 양 대비(영양 점검의 byEnergyRatio) — 줄일 축은 넘으면 '하루 필요 열량만큼 먹으면 기준의 약 1.7배', 아니면 '…먹어도 기준 안'.
 * 채울 축은 채우면 '…먹으면 기준의 약 1.9배', 모자라면 '…먹어도 기준의 59%'.
 */
const byEnergyText = (density: number, kind: 'limit' | 'need'): string => {
  const reached = kind === 'limit' ? density > 1 : density >= 1;
  if (kind === 'limit' && !reached) return '하루 필요 열량만큼 먹어도 기준 안';
  return `하루 필요 열량만큼 ${reached ? '먹으면' : '먹어도'} 기준의 ${vsRef(density)}`;
};
/** '기록한 하루 평균은 53%' — 영양소 줄의 숫자와 같다. */
const byDayText = (percent: number | null): string | null => (percent === null ? null : `기록한 하루 평균은 ${percent}%`);
/** '과일 2번' · '과일 안 먹은 날 10일' · '과일 기록 없음' — 적힌 것이 없다고 안 먹었다고 하지 않는다. */
const eatenNote = (label: string, count: number, unit: string, noneDays = 0): string =>
  count > 0 ? `${label} ${count}${unit}` : noneDays > 0 ? `${label} 안 먹은 날 ${noneDays}일` : `${label} 기록 없음`;
/** 받침이 있으면 '은', 없으면 '는' — '라면은', '부대찌개는'. */
const topicParticle = (word: string): string => {
  const c = word.charCodeAt(word.length - 1);
  return c >= 0xac00 && c <= 0xd7a3 && (c - 0xac00) % 28 !== 0 ? '은' : '는';
};

const limitVerdict = (ratio: number): MealDietVerdictType =>
  ratio <= 1 ? 'ok' : ratio <= HIGH_RATIO ? 'slightly_high' : 'high';
const needVerdict = (ratio: number): MealDietVerdictType =>
  ratio >= 1 ? 'ok' : ratio >= LOW_RATIO ? 'slightly_low' : 'low';

/** 한눈에 요약 — 순수 함수(DB 없이 테스트). */
export const summarizeDiet = (input: DietSummaryInput): MealDietSummaryType => {
  const { rows, ratios, counts } = input;
  const rowOf = (key: MealStatsNutrientKeyType): MealStatsNutrientRowType | undefined => rows.find((r) => r.key === key);
  const known = (r: MealStatsNutrientRowType | undefined): r is MealStatsNutrientRowType =>
    r !== undefined && r.intakePerDay !== null && r.coverage >= MEAL_NUTRIENT_MIN_COVERAGE;
  // 채울 축의 배수 — 먹은 양 대비와 하루 양 가운데 큰 쪽(하루 양이 이미 기준을 채웠으면 충분이다).
  const needRatio = (key: MealStatsNutrientKeyType): number | null => {
    const density = ratios.get(key) ?? null;
    const row = rowOf(key);
    if (density === null || !known(row)) return null;
    return Math.max(density, (row.percent ?? 0) / 100);
  };
  const topFoods = (key: MealStatsNutrientKeyType): MealStatsNutrientRowType['topFoods'] =>
    (rowOf(key)?.topFoods ?? []).slice(0, FOCUS_FOODS);
  // 많이 준 음식의 횟수 — 그 음식이 든 끼니 수(통계 막대·자주 먹은 음식과 같은 단위).
  const topCount = (key: MealStatsNutrientKeyType): string | null => {
    const f = rowOf(key)?.topFoods[0];
    return f ? `${f.name} ${f.count}끼` : null;
  };
  const join = (parts: Array<string | null>): string | null => {
    const kept = parts.filter((p): p is string => p !== null && p !== '');
    return kept.length > 0 ? kept.join(' · ') : null;
  };

  const built = new Map<
    MealDietAxisKeyType,
    {
      verdict: MealDietVerdictType;
      ratio: number | null;
      nutrientNote: string | null;
      foodNote: string | null;
      lead: MealStatsNutrientKeyType | null;
    }
  >();
  const unknown = { verdict: 'unknown' as const, ratio: null, nutrientNote: null, foodNote: null, lead: null };

  if (input.judged) {
    // ── 짠맛 ──
    {
      const row = rowOf('sodium');
      const density = ratios.get('sodium') ?? null;
      if (density !== null && known(row)) {
        const ratio = Math.max(density, (row.percent ?? 0) / 100);
        const verdict = limitVerdict(ratio);
        const over = input.sodiumDaysOver > 0 ? `기준을 넘은 날 ${input.sodiumDaysOver}일` : null;
        built.set('salt', {
          verdict,
          ratio: round(ratio, 2),
          nutrientNote: join([byEnergyText(density, 'limit'), byDayText(row.percent), over]),
          foodNote: join([counts.soupNoodle > 0 ? `국·찌개·면 ${counts.soupNoodle}끼` : null, topCount('sodium')]),
          lead: 'sodium',
        });
      }
    }
    // ── 기름 — 포화지방(성인 7% 미만)·지방(적정 범위 위쪽)의 열량 중 비율 가운데 더 넘친 쪽 ──
    {
      const parts: Array<{ key: MealStatsNutrientKeyType; ratio: number; note: string }> = [];
      const sat = rowOf('saturatedFat');
      if (known(sat) && sat.energyShare !== null && sat.energyRange?.max) {
        parts.push({
          key: 'saturatedFat',
          ratio: sat.energyShare / sat.energyRange.max,
          note: `포화지방이 열량의 ${energyShareText(sat.energyShare, sat.energyRange.max)} (${sharePct(sat.energyRange.max)} 미만 권장)`,
        });
      }
      const fat = rowOf('fat');
      if (known(fat) && fat.energyShare !== null && fat.energyRange?.max) {
        const min = fat.energyRange.min;
        parts.push({
          key: 'fat',
          ratio: fat.energyShare / fat.energyRange.max,
          note: `지방이 열량의 ${energyShareText(fat.energyShare, fat.energyRange.max)} (적정 ${min !== null ? `${Math.round(min * 100)}~` : ''}${sharePct(fat.energyRange.max)})`,
        });
      }
      const worst = parts.sort((a, b) => b.ratio - a.ratio)[0];
      if (worst) {
        built.set('fat', {
          verdict: limitVerdict(worst.ratio),
          ratio: round(worst.ratio, 2),
          nutrientNote: worst.note,
          foodNote: join([counts.fried > 0 ? `튀김 ${counts.fried}끼` : null, topCount('saturatedFat') ?? topCount('fat')]),
          lead: worst.key,
        });
      }
    }
    // ── 채소·과일 — 다섯 영양소의 배수(1 에서 자름) 평균. 근거는 가장 낮은 둘 ──
    {
      const members = DIET_AXES.find((a) => a.key === 'produce')!.judged.flatMap((key) => {
        const ratio = needRatio(key);
        const density = ratios.get(key) ?? null;
        return ratio === null || density === null ? [] : [{ key, label: rowOf(key)!.label, ratio, density }];
      });
      if (members.length >= MIN_PRODUCE_MEMBERS) {
        const ratio = members.reduce((sum, m) => sum + Math.min(1, m.ratio), 0) / members.length;
        const lowest = [...members].sort((a, b) => a.ratio - b.ratio);
        const short = lowest.filter((m) => m.ratio < 1).slice(0, 2);
        built.set('produce', {
          verdict: needVerdict(ratio),
          ratio: round(ratio, 2),
          // 숫자는 문구 그대로의 값(먹은 양 대비) — 하루 양이 더 높아 판정에 그쪽을 쓴 영양소도 여기서는 먹은 양 대비로 적는다.
          nutrientNote:
            short.length > 0
              ? `하루 필요 열량만큼 먹어도 ${short.map((m) => `${m.label} ${pct(m.density)}`).join(' · ')}`
              : '비타민 A·C·엽산·칼륨·식이섬유가 고르게 들어 있어요',
          foodNote:
            counts.vegSide === 0 && counts.fruit === 0 && counts.noFruitDays === 0
              ? '채소 반찬·과일 기록 없음'
              : `${eatenNote('채소 반찬', counts.vegSide, '끼')} · ${eatenNote('과일', counts.fruit, '번', counts.noFruitDays)}`,
          // 가장 낮은 영양소 — 판정을 끌어내린 것.
          lead: lowest[0]!.key,
        });
      }
    }
    // ── 칼슘 · 단백질 ──
    for (const key of ['calcium', 'protein'] as const) {
      const ratio = needRatio(key);
      const density = ratios.get(key) ?? null;
      if (ratio === null || density === null) continue;
      const row = rowOf(key)!;
      const sources = row.topFoods.slice(0, FOCUS_FOODS).map((f) => f.name);
      built.set(key, {
        verdict: needVerdict(ratio),
        ratio: round(ratio, 2),
        // 두 기준을 함께 — 구성은 넉넉한데 하루 양이 못 미치면(축은 '충분', 영양소 줄은 '양이 적어서') 두 숫자가 그 까닭이다.
        nutrientNote: join([byEnergyText(density, 'need'), byDayText(row.percent)]),
        foodNote: key === 'calcium' ? eatenNote('유제품', counts.dairy, '번', counts.noDairyDays) : sources.length > 0 ? `주로 ${sources.join('·')}에서` : null,
        lead: key,
      });
    }
  }

  const axes: MealDietAxisType[] = DIET_AXES.map((a) => {
    const axis = built.get(a.key) ?? unknown;
    return {
      key: a.key,
      label: a.label,
      kind: a.kind,
      ...axis,
      tentative: input.sparse && (axis.verdict === 'low' || axis.verdict === 'slightly_low'),
      nutrients: [...a.nutrients],
    };
  });

  // 구성은 괜찮은데 양이 적어 낮은 것 — 영양소 줄의 '양이 적어서'(recordGap)와 같은 것을 이름으로. 축이 이미 말한 영양소
  // (단백질·식이섬유…)는 빼고 축 밖의 것(철·아연·비타민 B군…)만 든다.
  const inAxes = new Set(DIET_AXES.flatMap((a) => a.nutrients));
  const lowByAmount = input.judged
    ? rows.filter((r) => r.recordGap && !inAxes.has(r.key)).map((r) => r.label.replace(/\(.*\)$/, ''))
    : [];

  return {
    headline: input.judged ? headlineOf(axes) : null,
    mealsPerDay: counts.days > 0 ? round(counts.meals / counts.days, 1) : null,
    kcalPerMeal: counts.meals > 0 && input.totalKcal > 0 ? Math.round(input.totalKcal / counts.meals) : null,
    axes,
    lowByAmount,
    focus: input.judged ? focusOf(axes, { topFoods, counts, dishTypeByFood: input.dishTypeByFood, ratios, rows }) : null,
    counts: {
      meals: counts.meals,
      soupNoodle: counts.soupNoodle,
      fried: counts.fried,
      vegSide: counts.vegSide,
      fruit: counts.fruit,
      dairy: counts.dairy,
    },
  };
};

const STRONG: ReadonlySet<MealDietVerdictType> = new Set(['high', 'low']);
const MILD: ReadonlySet<MealDietVerdictType> = new Set(['slightly_high', 'slightly_low']);

/**
 * 한 줄 결론 — 크게 어긋난 축(많음·부족)만으로 말하고, 없으면 조금 어긋난 축으로, 그것도 없으면 고르다고 한다.
 * '먹는 양에 비해 짠 편이고, 채소·과일·칼슘 쪽이 모자라요.' 기록이 적으면 모자람은 '…칼슘은 기록상 모자라요'로.
 */
const headlineOf = (axes: readonly MealDietAxisType[]): string | null => {
  const judged = axes.filter((a) => a.verdict !== 'unknown');
  if (judged.length === 0) return null;
  const pick = (level: ReadonlySet<MealDietVerdictType>) => ({
    limits: judged.filter((a) => a.kind === 'limit' && level.has(a.verdict)).map((a) => a.key),
    needs: judged.filter((a) => a.kind === 'need' && level.has(a.verdict)),
  });
  let level = pick(STRONG);
  let soft = '';
  if (level.limits.length + level.needs.length === 0) {
    level = pick(MILD);
    soft = '조금 ';
  }
  if (level.limits.length + level.needs.length === 0) return '먹은 것의 구성이 고른 편이에요.';
  const salty = level.limits.includes('salt');
  const fatty = level.limits.includes('fat');
  const limit = salty && fatty ? `먹는 양에 비해 ${soft}짜고 기름진 편` : salty ? `먹는 양에 비해 ${soft}짠 편` : fatty ? `먹는 양에 비해 ${soft}기름진 편` : null;
  const needs = level.needs.map((a) => a.label).join('·');
  const need = !needs
    ? null
    : level.needs.some((a) => a.tentative)
      ? `${needs}${topicParticle(needs)} 기록상 ${soft}모자라요`
      : `${needs} 쪽이 ${soft}모자라요`;
  if (limit && need) return `${limit}이고, ${need}.`;
  return limit ? `${limit}이에요.` : `${need}.`;
};

/**
 * 먼저 하나만 — 크게 넘친 축, 크게 모자란 축(가장 낮은 것부터), 조금 어긋난 축 순으로 첫째. 넘친 축이 둘이면 짠맛이 먼저다
 * (나트륨은 기록마다 저장된 값이고 포화지방은 표준값 어림이라, 두 배수를 크기로 견주지 않는다).
 */
const focusOf = (
  axes: readonly MealDietAxisType[],
  ctx: {
    topFoods: (key: MealStatsNutrientKeyType) => MealStatsNutrientRowType['topFoods'];
    counts: DietCounts;
    dishTypeByFood: ReadonlyMap<string, string | null>;
    ratios: ReadonlyMap<MealStatsNutrientKeyType, number | null>;
    rows: readonly MealStatsNutrientRowType[];
  },
): MealDietSummaryType['focus'] => {
  const byRatio = (a: MealDietAxisType, b: MealDietAxisType): number =>
    a.kind === 'limit' || b.kind === 'limit' ? 0 : (a.ratio ?? 1) - (b.ratio ?? 1);
  const order = [
    ...axes.filter((a) => a.verdict === 'high').sort(byRatio),
    ...axes.filter((a) => a.verdict === 'low').sort(byRatio),
    ...axes.filter((a) => a.verdict === 'slightly_high').sort(byRatio),
    ...axes.filter((a) => a.verdict === 'slightly_low').sort(byRatio),
  ];
  const axis = order[0];
  if (!axis) return null;
  const sourceText = (key: MealStatsNutrientKeyType, what: string): { text: string; names: string[] } | null => {
    const foods = ctx.topFoods(key);
    if (foods.length === 0) return null;
    const share = foods.reduce((sum, f) => sum + f.share, 0);
    return { text: `${foods.map((f) => f.name).join('·')}에서 ${what}의 ${sharePct(share)}가 왔어요.`, names: foods.map((f) => f.name) };
  };
  switch (axis.key) {
    case 'salt': {
      const src = sourceText('sodium', '나트륨');
      // 많이 준 음식이 모두 국물 요리면 국물을 남기라고, 섞여 있으면 국물 요리만 짚어서(치킨에 국물을 남기라고 하지 않게),
      // 하나도 없으면 양·메뉴로 말한다.
      // 면은 국물째 내는 것만(라면·짬뽕) — 조리형태로만 보면 군만두·비빔냉면에도 국물을 남기라고 한다.
      const soups = src
        ? src.names.filter((n) => isSoupDish({ dishType: ctx.dishTypeByFood.get(n) ?? null, nameNorm: normalizeTerm(n) }))
        : [];
      const leaveBroth = '국물을 남기면 가장 크게 줄어요.';
      const lessSalty = '양을 줄이거나 덜 짠 메뉴로 바꾸면 가장 크게 줄어요.';
      const how = !src
        ? ctx.counts.soupNoodle > 0
          ? leaveBroth
          : lessSalty
        : soups.length === src.names.length
          ? leaveBroth
          : soups.length > 0
            ? `${soups.join('·')}${topicParticle(soups[soups.length - 1]!)} 국물을 남기면 크게 줄어요.`
            : lessSalty;
      return { axis: 'salt', direction: 'reduce', text: src ? `${src.text} ${how}` : how, nutrients: ['sodium'] };
    }
    case 'fat': {
      const src = sourceText('saturatedFat', '포화지방');
      const how = '튀김·가공육이 든 끼니를 줄이면 내려가요.';
      return { axis: 'fat', direction: 'reduce', text: src ? `${src.text} ${how}` : how, nutrients: ['saturatedFat', 'fat'] };
    }
    case 'produce': {
      // 이야기를 찾을 차례 — 먹은 양 대비가 낮은 영양소부터.
      const members = [...axis.nutrients].sort((a, b) => (ctx.ratios.get(a) ?? 1) - (ctx.ratios.get(b) ?? 1));
      return {
        axis: 'produce',
        direction: 'increase',
        text: axis.tentative
          ? '먹고도 안 적은 채소 반찬·과일이 있으면 함께 적어 주세요. 안 먹었다면 끼니에 하나 곁들여 보세요.'
          : '끼니에 나물·샐러드 같은 채소 반찬이나 과일을 하나 곁들여 보세요.',
        nutrients: members,
      };
    }
    case 'calcium':
      return {
        axis: 'calcium',
        direction: 'increase',
        text: axis.tentative
          ? '먹고도 안 적은 우유·요거트가 있으면 함께 적어 주세요. 안 먹었다면 하루 한 번 곁들이면 칼슘이 가장 쉽게 채워져요.'
          : '우유·요거트를 하루 한 번 곁들이면 칼슘이 가장 쉽게 채워져요.',
        nutrients: ['calcium'],
      };
    case 'protein':
      return {
        axis: 'protein',
        direction: 'increase',
        text: '끼니마다 달걀·두부·생선·고기 반찬을 하나 더해 보세요.',
        nutrients: ['protein'],
      };
  }
};
