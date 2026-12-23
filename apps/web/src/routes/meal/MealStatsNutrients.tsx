import { useId, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ChevronDown, ChevronRight } from 'lucide-react';
import {
  MEAL_NUTRIENT_MIN_COVERAGE,
  type MealDietAxisType,
  type MealStatsNutrientKeyType,
  type MealStatsNutrientRowType,
  type MealStatsNutrientsResultType,
} from '@repo/api-contract';
import {
  MEAL_NUTRIENT_DATA_SOURCES,
  MEAL_NUTRIENT_REFERENCE_LABEL,
  MEAL_NUTRIENT_STATUS_ORDER,
  energyShareText,
  formatNutrientAmount,
  mealNutrientDisplayStatus,
  mealNutrientProfileLabel,
  mealNutrientStatusText,
  type MealNutrientDisplayKey,
} from '@repo/utils';
import { Card, CardContent, CardHeader, CardTitle } from '~/components/ui/card';
import { cn } from '~/lib/utils';
import { useIsDesktopLg } from '~/lib/useMediaQuery';
import { DIET_VERDICT_TONE, dietGroupDomId, dietVerdictLabel } from './mealDiet';
import { MealNutrientLine, MealNutrientMeter } from './MealNutrientLine';
import {
  comparableNutrientChange,
  comparableRecording,
  isComparablePeriod,
  nutrientChange,
  nutrientChangeText,
  periodValueOf,
} from './mealNutrientChange';
import { nutrientVsRefText } from './mealNutrientTone';
import { MEAL_PATH } from './mealPaths';
import { NutrientStoryLink } from './MealStoryLink';

// 통계의 영양소(2026-11-08) — 고른 기간을 영양 탭과 같은 셈(두 끼 이상 기록한 날의 하루 평균, 2020 섭취기준·판정)으로 본다.
// 모양도 영양 탭 '영양소 점검'과 같게(사용자 "영양에서 나왔던 디자인처럼") — 흰 카드에 같은 줄 부품(MealNutrientLine: 이름 +
// 판정 칩 + "양 / 기준 (N%)" + 막대). 통계에만 있는 것:
// - 영양 탭에 없는 탄수화물·당류·지방·포화지방·콜레스테롤 — 판정 없이 열량 중 비율과 적정 범위. 기준 대비 막대와 모양이 다른
//   범위 막대로 두 비율(기준의 % · 열량 중 %)을 한 축에 섞지 않는다.
// - 줄을 누르면 그 영양소의 흐름(날마다·주마다)과 많이 준 음식 — 넓은 화면은 오른쪽 카드(영양 탭의 조언 카드 자리), 좁은
//   화면은 그 줄 아래.
// 2026-11-27: 줄을 한눈에(MealDietGlance)의 다섯 축 아래로 묶는다 — 짠맛·기름·채소과일·칼슘·단백질, 그리고 축 밖의 비타민·
// 무기질과 열량·탄수화물. 묶음은 접어 두고('먼저 하나만'의 축만 열어 둔다) 머리에 축 판정을 붙인다. 줄의 판정(하루 양 기준,
// 영양 탭과 같은 셈)과 묶음 머리의 판정(먹은 양 대비)은 기준이 달라 머리말에서 밝힌다. 열린 묶음과 고른 줄은 부모(통계 화면)가
// 쥔다 — 한눈에의 줄을 누르면 그 묶음이 열린다.

const REF_LABEL: Record<'eer' | 'rni' | 'ai' | 'cdrr', string> = {
  eer: '필요량',
  ...MEAL_NUTRIENT_REFERENCE_LABEL,
};
// 날마다 막대는 이 일수까지(1주·1달), 더 길면(3달) 주마다. 비타민·무기질은 하루하루 들쭉날쭉해 늘 주마다.
const DAILY_MAX_DAYS = 31;
const WEEK = 7;
// 값을 아는 기록의 열량이 이 비율 아래면 '정보 N%'를 붙인다 — 모르는 기록은 더하지 않아 양이 실제보다 적다
// (탄수화물 93.5g 인데 열량의 39% 처럼 양과 비율이 어긋나 보이는 까닭을 밝힌다).
const COVERAGE_NOTE = 0.9;
// 줄 아래 '주로 …에서' 음식 수 — 영양 탭(주로 먹은 음식 3개)과 같게.
const SOURCE_FOODS = 3;
// 축 밖의 묶음 — 열량·탄수화물(판정 없는 바탕 숫자)과 축에 들지 않은 비타민·무기질.
const ENERGY_GROUP = 'energy';
const OTHERS_GROUP = 'others';
const ENERGY_KEYS: readonly MealStatsNutrientKeyType[] = ['kcal', 'carb', 'sugar'];
// 묶음 아래 덧말 — 그 축의 판정에 넣지 않은 줄이 있는 까닭.
const GROUP_FINE: Record<string, string> = {
  calcium: '비타민 D 는 음식만으로는 채우기 어려워(햇빛으로도 만들어져요) 칼슘 판정에는 넣지 않았어요.',
};

const pct = (share: number): string => `${Math.round(share * 100)}%`;
// 0~1 비율 → 막대 위치(%) — 소수 첫째까지(0.65 - 0.55 가 10.000000000000009 로 새지 않게).
const pctNum = (share: number): number => Math.round(share * 1000) / 10;
// 흐름 표·설명의 양 — 모르면 줄표.
const amountText = (v: number | null, unit: string): string =>
  v === null ? '—' : `${formatNutrientAmount(v)}${unit}`;
const shortDate = (d: string): string => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`;
// 받침이 있으면 '을', 없으면 '를' — 비타민 A·C·D 처럼 영문으로 끝나면 읽는 소리(에이·씨·디)가 모음으로 끝나 '를'.
const objectParticle = (word: string): string => {
  const c = word.charCodeAt(word.length - 1);
  if (c >= 0xac00 && c <= 0xd7a3) return (c - 0xac00) % 28 === 0 ? '를' : '을';
  return '를';
};
// 받침이 있으면 '은', 없으면 '는' — '1달은', '1주는'.
const topicParticle = (word: string): string => {
  const c = word.charCodeAt(word.length - 1);
  return c >= 0xac00 && c <= 0xd7a3 && (c - 0xac00) % 28 !== 0 ? '은' : '는';
};

// 에너지적정비율 문구 — '적정 55~65%', 상한만 있는 성인 포화지방은 '성인 7% 미만'.
const rangeText = (range: MealStatsNutrientRowType['energyRange']): string | null => {
  if (!range || range.max === null) return null;
  const max = Math.round(range.max * 100);
  return range.min !== null ? `적정 ${Math.round(range.min * 100)}~${max}%` : `성인 ${max}% 미만`;
};

// 화면 판정 — 기록이 모자라 판단하지 않은 결과(insufficient)면 칩·색을 붙이지 않는다(전부 '판단 보류'로 덮지 않게).
const displayOf = (r: MealStatsNutrientRowType, judged: boolean): MealNutrientDisplayKey | null =>
  judged && r.status
    ? mealNutrientDisplayStatus({ status: r.status, recordGap: r.recordGap, tentative: r.tentative })
    : null;
const rankOf = (d: MealNutrientDisplayKey | null): number => (d ? MEAL_NUTRIENT_STATUS_ORDER[d] : 99);

const kcalOf = (d: MealStatsNutrientsResultType): number | null => d.rows.find((r) => r.key === 'kcal')?.intakePerDay ?? null;

/**
 * 줄 아래 변화 한 줄 — '직전 1달보다 하루 800mg(31%) 늘었어요 · 직전엔 기준 안'. 견줄 수 없거나 날마다의 출렁임을 넘지 않는 차이면
 * 붙이지 않는다. 열량 줄은 달라진 대로 말하고, 영양소 줄은 두 기간의 기록량(하루 열량)이 비슷할 때만 말한다(mealNutrientChange).
 */
const changeTexts = (
  data: MealStatsNutrientsResultType,
  previous: MealStatsNutrientsResultType,
  prevLabel: string,
  energy: { now: number | null; before: number | null },
): Map<MealStatsNutrientKeyType, string> => {
  const out = new Map<MealStatsNutrientKeyType, string>();
  for (const { key } of data.rows) {
    const [now, before] = [periodValueOf(data, key), periodValueOf(previous, key)];
    const change = key === 'kcal' ? nutrientChange(now, before) : comparableNutrientChange(now, before, energy);
    if (change) out.set(key, nutrientChangeText(change, prevLabel));
  }
  return out;
};

interface RowView {
  status: MealNutrientDisplayKey | null;
  /** 판정 글자 — 지킨 나트륨 기준은 '충분'이 아니라 '기준 안'. */
  statusLabel: string | undefined;
  value: string;
  bar: ReactNode;
  note: string | null;
  meta: string | null;
}

const viewOf = (r: MealStatsNutrientRowType, judged: boolean): RowView => {
  const status = displayOf(r, judged);
  const meta: string[] = [];
  let value: string;
  let bar: ReactNode = null;
  if (r.reference) {
    // 섭취기준이 있는 줄(열량은 필요량) — 영양 탭과 같은 문구·막대. 단백질은 열량 중 비율도 덧붙여 탄수화물·지방과 견준다.
    value = nutrientVsRefText(r.intakePerDay, r.unit, REF_LABEL[r.reference.kind], r.reference.amount, r.percent);
    bar = <MealNutrientMeter percent={r.percent} tone={status ?? undefined} />;
    if (r.energyShare !== null) {
      const range = rangeText(r.energyRange);
      meta.push(`열량의 ${energyShareText(r.energyShare, r.energyRange?.max)}${range ? ` (${range})` : ''}`);
    }
  } else {
    // 판정 없는 줄 — 정보가 모자라면(60% 미만) 양만, 비율·막대는 그리지 않는다(모자란 자료로 길이를 그리면 오해한다).
    const weak = r.intakePerDay === null || r.coverage < MEAL_NUTRIENT_MIN_COVERAGE;
    const amount = r.intakePerDay === null ? '-' : `${formatNutrientAmount(r.intakePerDay)}${r.unit}`;
    if (!weak && r.energyShare !== null) {
      const range = rangeText(r.energyRange);
      value = `${amount} · 열량의 ${energyShareText(r.energyShare, r.energyRange?.max)}${range ? ` (${range})` : ''}`;
      bar = <RangeBar share={r.energyShare} range={r.energyRange} />;
    } else {
      value = amount;
    }
    if (r.coverage < COVERAGE_NOTE) meta.push(r.coverage > 0 ? `정보 ${pct(r.coverage)}` : '정보 없음');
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

// 묶음 머리 오른쪽 한 줄 — 줄의 판정 수('부족 4 · 양이 적어서 1'), 판정이 없는 묶음은 든 영양소 이름. 줄이 하나뿐인 묶음은
// 그 영양소 이름만(묶음 이름과 같으면 비운다) — 머리의 축 판정(먹은 양 대비) 옆에 줄의 판정(하루 양) 하나를 세어 두면
// '많음 … 기준 안 1'처럼 어긋나 보인다.
const groupSummary = (rows: MealStatsNutrientRowType[], judged: boolean, groupLabel: string): string => {
  const names = rows.map((r) => r.label.replace(/\(.*\)$/, ''));
  if (rows.length === 1) return names[0] === groupLabel ? '' : (names[0] ?? '');
  const counts = new Map<string, { n: number; rank: number }>();
  for (const r of rows) {
    const d = displayOf(r, judged);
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

interface NutrientGroup {
  key: string;
  label: string;
  /** 한눈에의 축(짠맛·기름·채소과일·칼슘·단백질) — 축 밖의 묶음은 null. */
  axis: MealDietAxisType | null;
  rows: MealStatsNutrientRowType[];
}

// 서버가 준 축 차례대로, 그 뒤에 축 밖의 비타민·무기질(판정 순)과 열량·탄수화물.
const groupsOf = (data: MealStatsNutrientsResultType, judged: boolean): NutrientGroup[] => {
  const byKey = new Map(data.rows.map((r) => [r.key, r]));
  const pickRows = (keys: readonly MealStatsNutrientKeyType[]): MealStatsNutrientRowType[] =>
    keys.flatMap((k) => {
      const r = byKey.get(k);
      return r ? [r] : [];
    });
  const used = new Set<MealStatsNutrientKeyType>(ENERGY_KEYS);
  const groups: NutrientGroup[] = data.summary.axes.map((axis) => {
    for (const k of axis.nutrients) used.add(k);
    return { key: axis.key, label: axis.label, axis, rows: pickRows(axis.nutrients) };
  });
  const others = data.rows
    .filter((r) => !used.has(r.key))
    .sort((a, b) => rankOf(displayOf(a, judged)) - rankOf(displayOf(b, judged)));
  return [
    ...groups,
    { key: OTHERS_GROUP, label: '그 밖의 비타민·무기질', axis: null, rows: others },
    { key: ENERGY_GROUP, label: '열량·탄수화물', axis: null, rows: pickRows(ENERGY_KEYS) },
  ].filter((g) => g.rows.length > 0);
};

export const MealStatsNutrients = ({
  data,
  loading,
  rangeLabel,
  previous,
  picked,
  onPick,
  openGroups,
  onToggleGroup,
}: {
  data: MealStatsNutrientsResultType | undefined;
  loading: boolean;
  /** 통계에서 고른 기간(1주·1달·3달). */
  rangeLabel: string;
  /** 직전 같은 길이 기간 — 받았을 때만 줄마다 견준다(1주는 날이 적어 늘 우연이라 부르는 쪽이 주지 않는다). */
  previous?: MealStatsNutrientsResultType;
  /** 흐름을 볼 영양소 — null 이면 넓은 화면은 기본 줄('먼저 하나만'의 영양소, 없으면 열량), 좁은 화면은 접힘. */
  picked: MealStatsNutrientKeyType | null;
  onPick: (key: MealStatsNutrientKeyType | null) => void;
  /** 펼친 묶음(축 key · 'others' · 'energy'). */
  openGroups: ReadonlySet<string>;
  onToggleGroup: (key: string) => void;
}) => {
  const titleId = useId();
  const detailId = useId();
  const wide = useIsDesktopLg();

  // 기간을 제목에 둔다 — 줄 모양이 영양 탭과 같아지는 만큼 숫자가 다른 까닭(영양 탭은 최근 14일)을 제목에서 바로 보이게.
  const header = (
    <CardHeader>
      <CardTitle id={titleId} className="text-base">
        영양소 자세히 <span className="font-normal text-muted-foreground">· {rangeLabel}</span>
      </CardTitle>
      <p className="text-sm text-muted-foreground">
        두 끼 이상 기록한 날의 하루 평균을 한국인 영양소 섭취기준(2020)과 견줘요(한 끼만 먹은 날은 남은 끼니를 모두 '안
        먹음'으로 표시하면 들어가요). 줄의 판정은 하루 양 기준이라 영양 탭과 같은 셈이고, 묶음 이름 옆 판정은 위 한눈에와 같은
        먹은 양 대비예요.
      </p>
    </CardHeader>
  );

  if (!data) {
    return (
      <Card role="region" aria-labelledby={titleId}>
        {header}
        <CardContent>
          <p className="text-sm text-muted-foreground">
            {loading ? '불러오는 중…' : '영양소를 불러오지 못했어요.'}
          </p>
        </CardContent>
      </Card>
    );
  }

  const judged = data.status === 'ok';
  // 직전 기간 — 이번 기간이 견줄 만할 때만 본다. 직전도 견줄 만하면 줄마다 견주고, 기록이 모자라면 그 사실만 알린다.
  const prevLabel = `직전 ${rangeLabel}`;
  const prevData = isComparablePeriod(data) && previous && previous.days === data.days ? previous : null;
  // 두 기간의 기록량 — 하루 열량이 많이 다르면 영양소마다의 차이는 '적은 양'의 차이라 열량 줄만 견주고 그 까닭을 알린다
  // (2026-11-11 — 전에는 모든 영양소가 함께 '줄었어요'로 나왔다).
  const energy = { now: kcalOf(data), before: prevData ? kcalOf(prevData) : null };
  const sameVolume = comparableRecording(energy.now, energy.before);
  const changes = prevData && isComparablePeriod(prevData) ? changeTexts(data, prevData, prevLabel, energy) : null;
  const kcalText = (v: number | null): string => (v === null ? '모름' : `${Math.round(v).toLocaleString('ko-KR')}kcal`);
  const compareNote =
    prevData === null
      ? null
      : !changes
        ? `${prevLabel}${topicParticle(rangeLabel)} 평균에 든 날이 ${prevData.analyzedDays > 0 ? `${prevData.analyzedDays}일뿐이라` : '없어'} 견주지 않았어요.`
        : sameVolume
          ? `${prevLabel}(평균에 든 날 ${prevData.analyzedDays}일)과 견줘 ${changes.size > 0 ? '날마다의 들쭉날쭉함보다 크게 달라진 영양소만 줄 아래에 적었어요.' : '뚜렷하게 달라진 영양소는 없어요.'}`
          : `${prevLabel}${topicParticle(rangeLabel)} 기록한 양이 달라(하루 열량 ${kcalText(energy.before)} → ${kcalText(energy.now)}) 열량 말고는 견주지 않았어요.`;
  const groups = groupsOf(data, judged);
  const focus = data.summary.focus;
  // 넓은 화면은 오른쪽 카드가 비지 않게 하나를 골라 둔다 — '먼저 하나만'의 영양소, 없으면 열량.
  const defaultKey = focus?.nutrients.find((k) => data.rows.some((r) => r.key === k)) ?? 'kcal';
  const selectedKey = picked ?? (wide ? defaultKey : null);
  const selected = data.rows.find((r) => r.key === selectedKey) ?? null;
  const pick = (key: MealStatsNutrientKeyType) =>
    // 좁은 화면은 같은 줄을 다시 누르면 접는다. 넓은 화면은 늘 하나가 열려 있다.
    onPick(wide ? key : selectedKey === key ? null : key);
  // 건강식단 이야기를 이을 판정 — '먼저 하나만'의 영양소는 그 방향으로(하루 양은 기준 안이어도 먹은 양에 비해 짠 식단의
  // 나트륨 이야기), 나머지는 줄의 판정대로.
  const storyStatusOf = (r: MealStatsNutrientRowType): string | null =>
    focus && focus.nutrients.includes(r.key) ? (focus.direction === 'reduce' ? 'high' : 'low') : displayOf(r, judged);
  const meals = data.meals.reduce((sum, m) => sum + m, 0);
  const warnings = [
    ...(data.status === 'insufficient' && data.insufficientReason ? [data.insufficientReason] : []),
    ...data.notes,
  ];

  const rowEl = (r: MealStatsNutrientRowType) => {
    const active = selectedKey === r.key;
    return (
      <li key={r.key}>
        <StatsRow
          row={r}
          view={viewOf(r, judged)}
          change={changes?.get(r.key) ?? null}
          active={active}
          wide={wide}
          detailId={detailId}
          onPick={() => pick(r.key)}
        />
        {!wide && active ? <InlineDetail id={detailId} row={r} days={data} storyStatus={storyStatusOf(r)} /> : null}
      </li>
    );
  };

  const list = (
    <Card role="region" aria-labelledby={titleId}>
      {header}
      <CardContent className="space-y-4">
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
          <span>
            {rangeLabel} 중 <b>{data.analyzedDays}일</b> · 끼니 {meals}개
          </span>
          <span className="text-muted-foreground">{mealNutrientProfileLabel(data.profile)}</span>
          {compareNote ? <span className="basis-full text-xs text-muted-foreground">{compareNote}</span> : null}
        </div>
        {warnings.length > 0 ? (
          <div className="meal-note meal-note-block text-xs" data-tone="warn">
            <ul className="space-y-1">
              {warnings.map((note) => (
                <li key={note}>{note}</li>
              ))}
            </ul>
            {data.profile.basis === 'default' ? (
              <Link to={MEAL_PATH.settings} className="inline-block font-medium underline underline-offset-2">
                설정에서 성별·출생연도 넣기
              </Link>
            ) : null}
          </div>
        ) : null}
        {data.analyzedDays > 0 ? (
          <div>
            {groups.map((g) => {
              const open = openGroups.has(g.key);
              const bodyId = `${dietGroupDomId(g.key)}-body`;
              const verdict = judged && g.axis && g.axis.verdict !== 'unknown' ? g.axis : null;
              return (
                <section key={g.key} id={dietGroupDomId(g.key)} className="meal-ngroup" aria-label={g.label}>
                  <button
                    type="button"
                    className="meal-ngroup-head"
                    aria-expanded={open}
                    aria-controls={open ? bodyId : undefined}
                    onClick={() => onToggleGroup(g.key)}
                  >
                    <span className="meal-ngroup-title">{g.label}</span>
                    {verdict ? (
                      <span className={cn('meal-flag', DIET_VERDICT_TONE[verdict.verdict])} data-dashed={verdict.tentative || undefined}>
                        {dietVerdictLabel(verdict)}
                      </span>
                    ) : null}
                    <span className="meal-ngroup-sum">{groupSummary(g.rows, judged, g.label)}</span>
                    <ChevronDown
                      className={cn('size-4 shrink-0 text-muted-foreground transition-transform', open && 'rotate-180')}
                      aria-hidden
                    />
                  </button>
                  {open ? (
                    <div id={bodyId} className="meal-ngroup-body">
                      {/* 머리의 판정이 어디서 나왔는지 — 아래 줄의 판정(하루 양)과 기준이 달라 그 근거를 줄 앞에 둔다. */}
                      {verdict?.nutrientNote ? <p className="meal-ngroup-fine">{verdict.nutrientNote}</p> : null}
                      <ul>{g.rows.map(rowEl)}</ul>
                      {GROUP_FINE[g.key] ? <p className="meal-ngroup-fine">{GROUP_FINE[g.key]}</p> : null}
                    </div>
                  ) : null}
                </section>
              );
            })}
          </div>
        ) : null}
        <div className="space-y-1 text-xs text-muted-foreground">
          <p>
            탄수화물·당류·지방·포화지방·콜레스테롤은 음식 표준값으로 어림해 많고 적음을 따지지 않고, 열량 중 비율만 적정
            범위와 나란히 둬요. '정보 N%'는 그 영양소 값을 아는 기록의 열량 비율이에요 — 모르는 기록은 더하지 않아 양이
            실제보다 적을 수 있어요.
          </p>
          <p>
            채우는 법과 영양제 조언(최근 14일 기준)은{' '}
            <Link to={MEAL_PATH.nutrition} className="font-bold underline underline-offset-2">
              영양
            </Link>
            에서 볼 수 있어요.
          </p>
          <p>{MEAL_NUTRIENT_DATA_SOURCES}</p>
        </div>
      </CardContent>
    </Card>
  );

  if (!wide) return list;
  // 넓은 화면 — 영양 탭(점검 카드 | 조언 카드)처럼 두 카드를 나란히, 오른쪽은 고른 영양소의 흐름.
  return (
    <div className="grid grid-cols-2 items-start gap-6">
      {list}
      <div className="sticky top-10">
        {selected && data.analyzedDays > 0 ? (
          <DetailCard id={detailId} row={selected} days={data} storyStatus={storyStatusOf(selected)} />
        ) : null}
      </div>
    </div>
  );
};

const RangeBar = ({ share, range }: { share: number; range: MealStatsNutrientRowType['energyRange'] }) => {
  const min = range?.min ?? 0;
  return (
    <span className="meal-range" aria-hidden>
      {range && range.max !== null ? (
        <span className="meal-range-band" style={{ left: `${pctNum(min)}%`, width: `${pctNum(range.max - min)}%` }} />
      ) : null}
      <span className="meal-range-fill" style={{ width: `${Math.min(100, pctNum(share))}%` }} />
    </span>
  );
};

// 줄 하나 — 영양 탭과 같은 줄 부품을 줄 전체 단추로 감싼다(넓은 화면은 오른쪽 카드에 보일 것을 고르는 단추, 좁은 화면은
// 아래로 펼치는 단추). 누를 수 있다는 표시로 값 뒤에 작은 화살표. change 는 직전 기간보다 달라진 정도(맨 아래 한 줄).
const StatsRow = ({
  row,
  view,
  change,
  active,
  wide,
  detailId,
  onPick,
}: {
  row: MealStatsNutrientRowType;
  view: RowView;
  change: string | null;
  active: boolean;
  wide: boolean;
  detailId: string;
  onPick: () => void;
}) => {
  const Arrow = wide ? ChevronRight : ChevronDown;
  return (
    <button
      type="button"
      className={cn('meal-nline-btn space-y-1', row.parent && 'pl-6')}
      aria-pressed={wide ? active : undefined}
      aria-expanded={wide ? undefined : active}
      aria-controls={active ? detailId : undefined}
      onClick={onPick}
    >
      <MealNutrientLine
        label={row.label}
        status={view.status}
        statusLabel={view.statusLabel}
        value={view.value}
        bar={view.bar}
        sub={row.parent !== null}
        trailing={
          <Arrow
            className={cn(
              'size-3.5 shrink-0 text-muted-foreground transition-transform',
              !wide && active && 'rotate-180',
            )}
            aria-hidden
          />
        }
      />
      {view.note ? <span className="block text-xs text-muted-foreground">{view.note}</span> : null}
      {view.meta ? <span className="block text-xs text-muted-foreground">{view.meta}</span> : null}
      {change ? <span className="block text-xs text-muted-foreground">{change}</span> : null}
    </button>
  );
};

// ── 흐름 ─────────────────────────────────────────────────────────────────────

interface Bar {
  key: string;
  label: string;
  value: number | null;
  // full = 평균에 든 날(주), partial = 한 끼만 기록한 날(평균에서 뺌), empty = 기록 없음.
  state: 'full' | 'partial' | 'empty';
  // 날마다면 그날 끼니 수, 주마다면 평균에 든 날 수.
  count: number;
  // 날마다 — 그날 기록이 없는 끼니에 붙은 '안 먹음' 수.
  skipped: number;
  // 날마다 — 열량을 모르는 음식 수(그 음식은 합계에서 빠져 막대가 실제보다 낮다).
  unknown: number;
}

// 흐름에 쓰는 날짜별 값 — 서버가 dates 와 같은 순서로 준다. 평균에 든 날(counted)은 서버 판정 그대로 쓴다(한 끼 기록에 남은
// 끼니가 모두 '안 먹음'인 날도 든다).
type FlowDays = Pick<MealStatsNutrientsResultType, 'dates' | 'meals' | 'skipped' | 'counted' | 'unknownKcal' | 'status'>;

const isWeekly = (row: MealStatsNutrientRowType, dates: string[]): boolean =>
  row.group === 'micro' || dates.length > DAILY_MAX_DAYS;

const dailyBars = (row: MealStatsNutrientRowType, days: FlowDays): Bar[] =>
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
const weeklyBars = (row: MealStatsNutrientRowType, days: FlowDays): Bar[] => {
  const { dates } = days;
  const out: Bar[] = [];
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

const describeBar = (b: Bar, unit: string, weekly: boolean): string => {
  if (weekly) {
    return b.value === null
      ? `${b.label} · 두 끼 이상 기록한 날 없음`
      : `${b.label} · 하루 평균 ${amountText(b.value, unit)} (두 끼 이상 기록한 ${b.count}일)`;
  }
  if (b.state === 'empty') return `${b.label} · 기록 없음`;
  const head =
    `${b.label} · ${b.value === null ? '값을 아는 기록 없음' : amountText(b.value, unit)} · ${b.count}끼` +
    (b.skipped > 0 ? ` + 안 먹음 ${b.skipped}` : '') +
    (b.unknown > 0 ? ` · 열량 모르는 음식 ${b.unknown}개(실제보다 적어요)` : '');
  return b.state === 'partial' ? `${head} — 한 끼만 기록해 평균에서 뺐어요` : head;
};

const flowSummary = (row: MealStatsNutrientRowType, bars: Bar[], weekly: boolean): string => {
  const counted = bars.filter((b): b is Bar & { value: number } => b.state === 'full' && b.value !== null);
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
    return `${REF_LABEL[ref.kind]}을 ${verb} ${unit} — ${counted.length}${n} 중 ${hits}${n}`;
  }
  const best = counted.reduce((a, b) => (b.value > a.value ? b : a));
  return `가장 많은 ${unit} ${best.label} · ${amountText(best.value, row.unit)}`;
};

const DetailBody = ({
  row,
  days,
  storyStatus,
}: {
  row: MealStatsNutrientRowType;
  days: FlowDays;
  /** 건강식단 이야기를 이을 판정(줄의 판정, '먼저 하나만'의 영양소는 그 방향). */
  storyStatus: string | null;
}) => {
  const weekly = isWeekly(row, days.dates);
  const bars = weekly ? weeklyBars(row, days) : dailyBars(row, days);
  return (
    <>
      {weekly && bars.length < 2 ? (
        <p className="text-sm text-muted-foreground">
          비타민·무기질은 날마다 들쭉날쭉해 주마다 평균으로 봐요. 1주는 평균이 하나라 흐름은 1달·3달에서 보여요.
        </p>
      ) : (
        <FlowChart row={row} bars={bars} weekly={weekly} />
      )}
      <TopFoods row={row} />
      {/* 이 영양소를 다루는 건강식단 이야기(많음 → 줄이는 법, 부족 → 채우는 법) — 판정이 선 기간에만, 맞는 이야기가 있을 때만. */}
      <div className="mt-3 empty:hidden">
        <NutrientStoryLink nutrient={row.key} status={days.status === 'ok' ? storyStatus : null} />
      </div>
    </>
  );
};

// 넓은 화면 — 영양 탭의 조언 카드 자리에 같은 흰 카드로.
interface DetailProps {
  id: string;
  row: MealStatsNutrientRowType;
  days: FlowDays;
  storyStatus: string | null;
}

const DetailCard = ({ id, row, days, storyStatus }: DetailProps) => (
  <Card id={id} role="region" aria-label={`${row.label} 흐름`}>
    <CardHeader>
      <div className="flex items-baseline justify-between gap-2">
        <CardTitle className="text-base">{row.label}</CardTitle>
        <span className="text-xs text-muted-foreground">
          {isWeekly(row, days.dates) ? '주마다 하루 평균' : '날마다 합계'}
        </span>
      </div>
    </CardHeader>
    <CardContent>
      <DetailBody row={row} days={days} storyStatus={storyStatus} />
    </CardContent>
  </Card>
);

// 좁은 화면 — 누른 줄 바로 아래 얇은 테두리 상자.
const InlineDetail = ({ id, row, days, storyStatus }: DetailProps) => (
  <div id={id} role="region" aria-label={`${row.label} 흐름`} className="meal-nline-detail">
    <p className="mb-2 text-xs text-muted-foreground">
      {isWeekly(row, days.dates) ? '주마다 하루 평균' : '날마다 합계'}
    </p>
    <DetailBody row={row} days={days} storyStatus={storyStatus} />
  </div>
);

const FlowChart = ({ row, bars, weekly }: { row: MealStatsNutrientRowType; bars: Bar[]; weekly: boolean }) => {
  const [active, setActive] = useState<number | null>(null);
  const ref = row.reference?.amount ?? null;
  const max = Math.max(ref ?? 0, ...bars.map((b) => b.value ?? 0));
  // 기준선이 맨 위에 붙지 않게 약간 띄운다.
  const top = max > 0 ? max * 1.12 : 1;
  const current = active !== null ? (bars[active] ?? null) : null;
  const hasPartial = bars.some((b) => b.state === 'partial');
  const hasUnknown = bars.some((b) => b.unknown > 0);
  const what = weekly ? '그 주' : '그날';
  return (
    <figure className="meal-flow">
      <div
        className="meal-flow-plot"
        onPointerLeave={(event) => {
          if (event.pointerType === 'mouse') setActive(null);
        }}
      >
        {ref !== null ? (
          <span className="meal-flow-ref" style={{ bottom: `${(ref / top) * 100}%` }} aria-hidden />
        ) : null}
        {bars.map((b, i) => (
          <span
            key={b.key}
            className="meal-flow-bar"
            data-state={b.state}
            data-unknown={b.unknown > 0 ? 'true' : undefined}
            data-active={active === i ? 'true' : undefined}
            aria-hidden
            onPointerEnter={(event) => {
              if (event.pointerType === 'mouse') setActive(i);
            }}
            onClick={() => setActive((a) => (a === i ? null : i))}
          >
            {/* 열량 모르는 음식만 적은 날은 값이 없다 — 빗금 그루터기라도 남겨 기록한 날임을 보인다. */}
            {b.value !== null ? (
              <span style={{ height: `${Math.max(1.5, (b.value / top) * 100)}%` }} />
            ) : b.unknown > 0 ? (
              <span style={{ height: '4%' }} />
            ) : null}
          </span>
        ))}
      </div>
      <div className="meal-flow-axis" aria-hidden>
        <span>{bars[0]?.label.split('~')[0]}</span>
        <span>{bars[bars.length - 1]?.label.split('~').pop()}</span>
      </div>
      {/* 기준선 이름은 막대를 가리지 않게 아래 범례로 — 선 모양(점선)·흐린 막대를 글자와 함께 둔다. */}
      {ref !== null || hasPartial || hasUnknown ? (
        <p className="meal-flow-legend">
          {ref !== null ? (
            <span className="meal-flow-key" data-kind="ref">
              {REF_LABEL[row.reference!.kind]} {formatNutrientAmount(ref)}
              {row.unit}
            </span>
          ) : null}
          {hasPartial ? (
            <span className="meal-flow-key" data-kind="partial">
              한 끼만 기록한 날(평균에서 뺌)
            </span>
          ) : null}
          {hasUnknown ? (
            <span className="meal-flow-key" data-kind="unknown">
              열량 모르는 음식이 있는 날
            </span>
          ) : null}
        </p>
      ) : null}
      <figcaption className="meal-flow-cap">
        {current ? describeBar(current, row.unit, weekly) : flowSummary(row, bars, weekly)}
      </figcaption>
      <p className="meal-flow-hint">
        <span className="pointer-coarse:hidden">막대에 올리거나 누르면</span>
        <span className="hidden pointer-coarse:inline">막대를 누르면</span> {what} 값이 보여요.
      </p>
      <details className="meal-flow-table">
        <summary>표로 보기</summary>
        <table>
          <thead>
            <tr>
              <th scope="col">{weekly ? '주' : '날짜'}</th>
              <th scope="col">{weekly ? '하루 평균' : '합계'}</th>
              <th scope="col">{weekly ? '두 끼 이상 기록한 날' : '끼니'}</th>
            </tr>
          </thead>
          <tbody>
            {bars.map((b) => (
              <tr key={b.key} data-state={b.state}>
                <th scope="row">{b.label}</th>
                <td>{amountText(b.value, row.unit)}</td>
                <td>{weekly ? `${b.count}일` : `${b.count}끼`}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </figure>
  );
};

const TopFoods = ({ row }: { row: MealStatsNutrientRowType }) => (
  <div className="meal-nut-foods">
    <p className="meal-nut-foods-title">
      {row.label}
      {objectParticle(row.label)} 많이 준 음식
    </p>
    {row.topFoods.length === 0 ? (
      <p className="text-sm text-muted-foreground">이 영양소 값을 아는 기록이 없어요.</p>
    ) : (
      <ol>
        {row.topFoods.map((f) => (
          <li key={f.name} className="meal-rank-row">
            <span className="truncate font-bold">{f.name}</span>
            <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
              {pct(f.share)} · {f.count}번
            </span>
          </li>
        ))}
      </ol>
    )}
    <p className="meal-nut-foods-fine">이 기간 모든 기록(한 끼만 적은 날 포함)에서 그 영양소 중 차지한 몫이에요.</p>
  </div>
);
