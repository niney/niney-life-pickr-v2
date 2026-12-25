import { useId, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronDown, ChevronRight } from 'lucide-react';
import type {
  MealStatsNutrientKeyType,
  MealStatsNutrientRowType,
  MealStatsNutrientsResultType,
} from '@repo/api-contract';
import {
  MEAL_STATS_GROUP_NOTE,
  MEAL_STATS_RATIO_NOTE,
  MEAL_STATS_REFERENCE_LABEL,
  MEAL_FLOW_TOO_SHORT,
  MEAL_TOP_FOODS_EMPTY,
  MEAL_TOP_FOODS_NOTE,
  describeMealFlowBar,
  isWeeklyMealFlow,
  mealDietVerdictLabel,
  mealFlowAmountText,
  mealFlowSummary,
  mealNutrientFlow,
  mealPeriodComparison,
  mealShareText,
  mealStatsGroupSummary,
  mealStatsNutrientGroups,
  mealStatsNutrientView,
  mealStatsStoryStatus,
  mealTopFoodsTitle,
  type MealFlowDays,
  type MealNutrientFlow,
  type MealStatsNutrientView,
} from '@repo/shared';
import { MEAL_NUTRIENT_DATA_SOURCES, formatNutrientAmount, mealNutrientProfileLabel } from '@repo/utils';
import { Card, CardContent, CardHeader, CardTitle } from '~/components/ui/card';
import { cn } from '~/lib/utils';
import { useIsDesktopLg } from '~/lib/useMediaQuery';
import { DIET_VERDICT_TONE, dietGroupDomId } from './mealDiet';
import { MealNutrientLine, MealNutrientMeter } from './MealNutrientLine';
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
  const { changes, note: compareNote } = mealPeriodComparison(data, previous, rangeLabel);
  const groups = mealStatsNutrientGroups(data, judged);
  const focus = data.summary.focus;
  // 넓은 화면은 오른쪽 카드가 비지 않게 하나를 골라 둔다 — '먼저 하나만'의 영양소, 없으면 열량.
  const defaultKey = focus?.nutrients.find((k) => data.rows.some((r) => r.key === k)) ?? 'kcal';
  const selectedKey = picked ?? (wide ? defaultKey : null);
  const selected = data.rows.find((r) => r.key === selectedKey) ?? null;
  const pick = (key: MealStatsNutrientKeyType) =>
    // 좁은 화면은 같은 줄을 다시 누르면 접는다. 넓은 화면은 늘 하나가 열려 있다.
    onPick(wide ? key : selectedKey === key ? null : key);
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
          view={mealStatsNutrientView(r, judged)}
          change={changes.get(r.key) ?? null}
          active={active}
          wide={wide}
          detailId={detailId}
          onPick={() => pick(r.key)}
        />
        {!wide && active ? <InlineDetail id={detailId} row={r} days={data} storyStatus={mealStatsStoryStatus(data, r)} /> : null}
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
                        {mealDietVerdictLabel(verdict)}
                      </span>
                    ) : null}
                    <span className="meal-ngroup-sum">{mealStatsGroupSummary(g, judged)}</span>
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
                      {MEAL_STATS_GROUP_NOTE[g.key] ? <p className="meal-ngroup-fine">{MEAL_STATS_GROUP_NOTE[g.key]}</p> : null}
                    </div>
                  ) : null}
                </section>
              );
            })}
          </div>
        ) : null}
        <div className="space-y-1 text-xs text-muted-foreground">
          <p>{MEAL_STATS_RATIO_NOTE}</p>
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
          <DetailCard id={detailId} row={selected} days={data} storyStatus={mealStatsStoryStatus(data, selected)} />
        ) : null}
      </div>
    </div>
  );
};

// 줄의 막대 — 기준 대비는 영양 탭과 같은 막대, 열량 중 비율은 적정 범위를 깐 다른 모양.
const RowBar = ({ view }: { view: MealStatsNutrientView }) => {
  if (!view.bar) return null;
  if (view.bar.kind === 'reference') return <MealNutrientMeter percent={view.bar.percent} tone={view.status ?? undefined} />;
  const { band, fill } = view.bar;
  return (
    <span className="meal-range" aria-hidden>
      {band ? <span className="meal-range-band" style={{ left: `${band.left}%`, width: `${band.width}%` }} /> : null}
      <span className="meal-range-fill" style={{ width: `${fill}%` }} />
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
  view: MealStatsNutrientView;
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
        bar={<RowBar view={view} />}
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

const DetailBody = ({
  row,
  days,
  storyStatus,
}: {
  row: MealStatsNutrientRowType;
  days: MealFlowDays;
  /** 건강식단 이야기를 이을 판정(mealStatsStoryStatus). */
  storyStatus: string | null;
}) => {
  const flow = mealNutrientFlow(row, days);
  return (
    <>
      {flow.bars.length === 0 ? (
        <p className="text-sm text-muted-foreground">{MEAL_FLOW_TOO_SHORT}</p>
      ) : (
        <FlowChart row={row} flow={flow} />
      )}
      <TopFoods row={row} />
      {/* 이 영양소를 다루는 건강식단 이야기(많음 → 줄이는 법, 부족 → 채우는 법) — 판정이 선 기간에만, 맞는 이야기가 있을 때만. */}
      <div className="mt-3 empty:hidden">
        <NutrientStoryLink nutrient={row.key} status={storyStatus} />
      </div>
    </>
  );
};

// 넓은 화면 — 영양 탭의 조언 카드 자리에 같은 흰 카드로.
interface DetailProps {
  id: string;
  row: MealStatsNutrientRowType;
  days: MealFlowDays;
  storyStatus: string | null;
}

const DetailCard = ({ id, row, days, storyStatus }: DetailProps) => (
  <Card id={id} role="region" aria-label={`${row.label} 흐름`}>
    <CardHeader>
      <div className="flex items-baseline justify-between gap-2">
        <CardTitle className="text-base">{row.label}</CardTitle>
        <span className="text-xs text-muted-foreground">
          {isWeeklyMealFlow(row, days.dates) ? '주마다 하루 평균' : '날마다 합계'}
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
      {isWeeklyMealFlow(row, days.dates) ? '주마다 하루 평균' : '날마다 합계'}
    </p>
    <DetailBody row={row} days={days} storyStatus={storyStatus} />
  </div>
);

const FlowChart = ({ row, flow }: { row: MealStatsNutrientRowType; flow: MealNutrientFlow }) => {
  const [active, setActive] = useState<number | null>(null);
  const { bars, weekly, top, reference: ref } = flow;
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
              {MEAL_STATS_REFERENCE_LABEL[row.reference!.kind]} {formatNutrientAmount(ref)}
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
        {current ? describeMealFlowBar(current, row.unit, weekly) : mealFlowSummary(row, flow)}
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
                <td>{mealFlowAmountText(b.value, row.unit)}</td>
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
    <p className="meal-nut-foods-title">{mealTopFoodsTitle(row.label)}</p>
    {row.topFoods.length === 0 ? (
      <p className="text-sm text-muted-foreground">{MEAL_TOP_FOODS_EMPTY}</p>
    ) : (
      <ol>
        {row.topFoods.map((f) => (
          <li key={f.name} className="meal-rank-row">
            <span className="truncate font-bold">{f.name}</span>
            <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
              {mealShareText(f.share)} · {f.count}끼
            </span>
          </li>
        ))}
      </ol>
    )}
    <p className="meal-nut-foods-fine">{MEAL_TOP_FOODS_NOTE}</p>
  </div>
);
