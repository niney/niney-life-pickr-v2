import { useId, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ChevronDown, Loader2, RefreshCw, Salad, Sparkles } from 'lucide-react';
import type {
  MealNutrientResultType,
  MealNutritionAdviceType,
  MealNutritionAnalysisType,
  MealSkipSlotType,
} from '@repo/api-contract';
import {
  MEAL_NUTRIENT_METER_LEGEND,
  MEAL_NUTRITION_ADVICE_FOOD_TITLE,
  MEAL_NUTRITION_ADVICE_RECOMMEND_LINK,
  MEAL_NUTRITION_ADVICE_SPARSE_NOTE,
  MEAL_NUTRITION_ADVICE_STALE_NOTE,
  MEAL_NUTRITION_ADVICE_TITLE,
  mealNutrientFillRows,
  mealNutrientVsRefText,
  mealNutritionAdviceAction,
  mealNutritionAdviceEmptyText,
  mealNutritionAdviceFoldLabel,
  mealNutritionAdviceReasonsLabel,
  mealNutritionAdviceSupplementLabel,
  mealNutritionGroupNames,
  mealNutritionGroups,
  useCreateMealNutritionAdvice,
  useLatestMealNutritionAdvice,
  useMealNutrition,
  type MealNutritionGroup,
} from '@repo/shared';
import {
  MEAL_NUTRIENT_DATA_SOURCES,
  MEAL_NUTRIENT_REFERENCE_LABEL,
  formatNutrientAmount,
  mealExtrasProgressText,
  mealNutrientDisplayStatus,
  mealNutrientProfileLabel,
  mealNutrientStatusText,
} from '@repo/utils';
import { Button } from '~/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '~/components/ui/card';
import { cn } from '~/lib/utils';
import { useOpenMealEntry } from './mealEntryStart';
import { MealLink } from './MealLink';
import { MealNutrientLine, MealNutrientMeter } from './MealNutrientLine';
import { useMealOpen } from './mealPanel';
import { MEAL_NUTRITION_PERIODS, MEAL_PATH, nutritionPeriodOf, type MealNutritionPeriod } from './mealPaths';
import { NutrientStoryLink } from './MealStoryLink';
import { MealExtrasReview } from './MealExtrasReview';
import { MealSkipReview } from './MealSkip';

// 영양 — 최근 기록의 하루 평균을 한국인 영양소 섭취기준(2020)과 견주고(서버 계산), 모자란 영양소를 음식·영양제
// (성분·형태, 제품명 없음)로 채우는 조언을 받는다. 조언은 LLM 이라 누를 때만 만들고, 같은 날·같은 기록이면 서버가
// 저장본을 준다("다시 쓰기"만 새로). 차트 라이브러리를 쓰지 않는 리포 관례대로 막대는 div 폭으로 그린다.
// 2026-12-25: 점검 줄을 판정의 성격으로 묶고(먼저 볼 것만 펼침) 줄의 덧말·채우는 법은 눌러야 펼친다 — 기록이 적은 사람에게
// 열다섯 줄 중 열셋이 모자라 보였고 휴대폰에서 점검만 2,800px 이었다. 조언은 고른 기간으로 받은 것만 보이고, 판정이 달라진
// 지난 조언은 접는다(@repo/shared meal/nutritionGroups — 앱과 같은 묶음·글).

const amount = (v: number, unit: string) => `${formatNutrientAmount(v)}${unit}`;

// done+model 은 AI 문장, done 에 모델이 없으면 조언할 영양소가 없어 계산만으로 끝난 것.
const adviceSourceLabel = (advice: MealNutritionAdviceType): string =>
  advice.status === 'insufficient'
    ? '기록 부족'
    : advice.status === 'fallback'
      ? 'AI 없이 계산으로 쓴 조언'
      : advice.model
        ? 'AI 조언'
        : '계산 결과';

export const MealNutritionTab = () => {
  const [params] = useSearchParams();
  // 다른 화면이 기간을 실어 보내면(?days= — 홈 '최근 30일'은 28일, 통계는 고른 기간에 가깝게) 그 기간으로 연다. 기본 14일.
  // 단추로 바꾼 기간은 이 화면에만 둔다(주소를 바꾸면 화면이 맨 위로 튄다).
  const [days, setDays] = useState<MealNutritionPeriod>(() => nutritionPeriodOf(params.get('days')) ?? 14);
  // 기간을 바꾸는 동안 이전 기간 결과를 흐리게 둔다 — 로딩으로 바꾸면 긴 목록이 접혔다 펴지며 화면이 튄다.
  const analysis = useMealNutrition(days, true, { keepPrevious: true });
  const open = useMealOpen();
  const startEntry = useOpenMealEntry();
  // 빠진 날 정리의 [기록하기] — 그날 그 끼니로 새 기록을 연다(홈의 어제 묻기와 같은 시작).
  const recordMissing = (date: string, slot: MealSkipSlotType) => startEntry({ slot, date });
  // 홈의 '한 번에 정리'(?skips=open)로 오면 빠진 날 정리를, 통계 한눈에의 '한꺼번에 답하기'(?extras=open)로 오면 곁들인 것
  // 답하기를 펼친 채 연다.
  const openSkips = params.get('skips') === 'open';
  const openExtras = params.get('extras') === 'open';
  // 곁들인 것 답하기의 '먹은 것 넣기' — 그 기록의 수정 화면(같이 먹은 것 물음이 칩과 함께 나온다).
  const addExtras = (entryId: string) => open(MEAL_PATH.edit(entryId));

  // 데스크톱은 점검과 조언을 나란히 — 조언(이 탭의 결론)이 점검 목록 아래(1,440px)로 밀리지 않게.
  return (
    <div className="space-y-4 lg:grid lg:grid-cols-2 lg:items-start lg:gap-6 lg:space-y-0">
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <CardTitle className="text-base">영양소 점검</CardTitle>
            <div className="meal-seg meal-seg-sm" role="group" aria-label="점검 기간">
              {MEAL_NUTRITION_PERIODS.map((d) => (
                <button key={d} type="button" onClick={() => setDays(d)} aria-pressed={days === d}>
                  {d}일
                </button>
              ))}
            </div>
          </div>
          <p className="text-sm text-muted-foreground">
            두 끼 이상 기록한 날의 하루 평균을 한국인 영양소 섭취기준(2020)과 견줘요(한 끼만 먹은 날은 남은 끼니를 모두
            '안 먹음'으로 표시하면 들어가요).
          </p>
        </CardHeader>
        <CardContent>
          {analysis.isLoading ? (
            <div className="flex items-center justify-center gap-2 py-8 text-sm text-muted-foreground">
              <Loader2 className="size-4 animate-spin" /> 기록을 살펴보는 중…
            </div>
          ) : analysis.isError || !analysis.data ? (
            <div className="space-y-3 text-sm">
              <p className="text-destructive">영양소 점검을 불러오지 못했어요.</p>
              <Button variant="outline" size="sm" onClick={() => void analysis.refetch()}>
                다시 시도
              </Button>
            </div>
          ) : (
            <NutritionAnalysisView
              data={analysis.data}
              dim={analysis.isPlaceholderData}
              onRecord={recordMissing}
              openSkips={openSkips}
              onAddExtras={addExtras}
              openExtras={openExtras}
            />
          )}
        </CardContent>
      </Card>

      <SupplementAdviceCard days={days} analysisReady={analysis.data?.status === 'ok'} />
    </div>
  );
};

// dim: 기간 전환 중 이전 기간 결과를 보여 주는 동안(재조회가 끝나면 풀린다). onRecord: 빠진 날 정리의 [기록하기].
// openSkips: 빠진 날 정리를 펼친 채 연다(홈 링크). onAddExtras·openExtras: 곁들인 것 답하기의 '먹은 것 넣기'와 펼친 채 열기.
const NutritionAnalysisView = ({
  data,
  dim,
  onRecord,
  openSkips,
  onAddExtras,
  openExtras,
}: {
  data: MealNutritionAnalysisType;
  dim?: boolean;
  onRecord: (date: string, slot: MealSkipSlotType) => void;
  openSkips: boolean;
  onAddExtras: (entryId: string) => void;
  openExtras: boolean;
}) => {
  // 한 끼만 적혀 평균에서 빠진 지난날 — 판단을 미룰 때가 가장 쓸모 있어 이유 바로 아래, 점검이 나올 때는 요약 줄 아래.
  const review = <MealSkipReview from={data.from} to={data.to} onRecord={onRecord} defaultExpanded={openSkips} />;
  if (data.status === 'insufficient') {
    return (
      <div className={cn('space-y-4', dim && 'opacity-60')}>
        <div className="meal-empty">
          <p>{data.insufficientReason ?? '기록이 더 쌓이면 볼 수 있어요.'}</p>
          <MealLink to={MEAL_PATH.new} className="meal-btn-line">
            기록하러 가기
          </MealLink>
        </div>
        {review}
      </div>
    );
  }
  const groups = mealNutritionGroups(data.nutrients);
  return (
    <div className={cn('space-y-4', dim && 'opacity-60')}>
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
        <span>
          최근 {data.days}일 중 <b>{data.analyzedDays}일</b> · 끼니 {data.mealCount}개
        </span>
        {data.energy.intakePerDay !== null ? (
          <span className="text-muted-foreground">
            하루 평균 {formatNutrientAmount(data.energy.intakePerDay)}kcal (필요량{' '}
            {formatNutrientAmount(data.energy.requirement)}kcal의 {data.energy.percent}%)
          </span>
        ) : null}
        <span className="text-muted-foreground">{mealNutrientProfileLabel(data.profile)}</span>
      </div>
      {review}
      {data.notes.length > 0 ? (
        <div className="meal-note meal-note-block text-xs" data-tone="warn">
          <ul className="space-y-1">
            {data.notes.map((note, i) => (
              // 기록이 적은 상태의 첫 안내('기록한 음식만 본 결과예요…')는 아래 판정을 읽는 법이라 굵게.
              <li key={note} className={data.energy.sparse && i === 0 ? 'text-sm font-semibold' : undefined}>
                {note}
              </li>
            ))}
            {/* 부족을 단정하지 않을 때 — 무엇을 하면 분명해지는지. */}
            {data.energy.sparse ? <li>{mealExtrasProgressText(data.extrasKnownDays, data.analyzedDays)}</li> : null}
          </ul>
          {data.profile.basis === 'default' ? (
            <Link to={MEAL_PATH.settings} className="inline-block font-medium underline underline-offset-2">
              설정에서 성별·출생연도 넣기
            </Link>
          ) : null}
        </div>
      ) : null}
      {/* 위 안내의 마지막 줄(반찬·우유·과일까지 답한 날)을 여기서 바로 채운다 — 판정을 미룰 때만 보인다. */}
      <MealExtrasReview days={data.days} sparse={data.energy.sparse} onAdd={onAddExtras} defaultExpanded={openExtras} />
      <div>
        <p className="text-xs text-muted-foreground">{MEAL_NUTRIENT_METER_LEGEND}</p>
        {/* 처음엔 첫 묶음(대개 '먼저 볼 영양소')만 펼친다. */}
        {groups.map((g, i) => (
          <NutrientGroup key={g.key} group={g} defaultOpen={i === 0} />
        ))}
      </div>
      <p className="text-xs text-muted-foreground">
        식단 데이터에 값이 없어 판단하지 않는 영양소: {data.notMeasured.join(', ')}
      </p>
      <p className="text-xs text-muted-foreground">{MEAL_NUTRIENT_DATA_SOURCES}</p>
    </div>
  );
};

// 판정 묶음 하나 — 머리를 누르면 펼치고 접는다. 접혀 있으면 머리에 든 영양소 이름을 보인다. 처음 펼친 묶음은 첫 줄의
// 채우는 법까지 펼쳐 둔다(줄을 누르면 무엇이 나오는지 보이게).
const NutrientGroup = ({ group, defaultOpen }: { group: MealNutritionGroup; defaultOpen: boolean }) => {
  const [open, setOpen] = useState(defaultOpen);
  const [openRows, setOpenRows] = useState<ReadonlySet<string>>(
    () => new Set(defaultOpen && group.rows[0] ? [group.rows[0].key] : []),
  );
  const bodyId = useId();
  const toggleRow = (key: string) =>
    setOpenRows((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  const count = `${group.rows.length}개`;
  return (
    <section className="meal-ngroup" aria-label={group.title}>
      <button
        type="button"
        className="meal-ngroup-head"
        aria-expanded={open}
        aria-controls={open ? bodyId : undefined}
        onClick={() => setOpen((v) => !v)}
      >
        <span className="meal-ngroup-title">{group.title}</span>
        <span className="meal-ngroup-sum">{open ? count : `${count} · ${mealNutritionGroupNames(group.rows)}`}</span>
        <ChevronDown
          className={cn('size-4 shrink-0 text-muted-foreground transition-transform', open && 'rotate-180')}
          aria-hidden
        />
      </button>
      {open ? (
        <div id={bodyId} className="meal-ngroup-body">
          {group.note ? <p className="meal-ngroup-fine">{group.note}</p> : null}
          <ul className="space-y-1">
            {group.rows.map((n) => (
              <NutrientRow key={n.key} n={n} open={openRows.has(n.key)} onToggle={() => toggleRow(n.key)} />
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
};

// 줄 하나 — 이름·판정 칩·"양 / 기준 (N%)"·막대는 늘 보이고(통계 영양소와 같은 부품, 막대 색은 판정), 덧말·채우는 법·주로 먹은
// 음식은 줄을 눌러야 펼친다. 건강식단 이야기 링크는 접어도 보인다(맞는 이야기가 있을 때만 한 줄).
const NutrientRow = ({ n, open, onToggle }: { n: MealNutrientResultType; open: boolean; onToggle: () => void }) => {
  const shown = mealNutrientDisplayStatus(n);
  const detailId = useId();
  const fill = mealNutrientFillRows(n);
  const sources = fill.length === 0 && n.status !== 'unknown' ? n.topSources : [];
  const hasDetail = n.note !== null || fill.length > 0 || sources.length > 0;
  const line = (
    <MealNutrientLine
      label={n.label}
      status={shown}
      // 지킨 나트륨 기준은 '충분'이 아니라 '기준 안'(나트륨이 충분하다로 읽힌다).
      statusLabel={mealNutrientStatusText(shown, n.reference.kind)}
      value={mealNutrientVsRefText(
        n.intakePerDay,
        n.unit,
        MEAL_NUTRIENT_REFERENCE_LABEL[n.reference.kind],
        n.reference.amount,
        n.percent,
      )}
      bar={
        <MealNutrientMeter
          percent={n.percent}
          tone={shown}
          // 누르는 줄 안에서는 옆 글자가 같은 값을 말한다 — 막대는 읽지 않는다.
          ariaLabel={hasDetail ? undefined : `${n.label} 기준 대비 ${n.percent ?? '알 수 없음'}%`}
        />
      }
      trailing={
        hasDetail ? (
          <ChevronDown
            className={cn('size-3.5 shrink-0 text-muted-foreground transition-transform', open && 'rotate-180')}
            aria-hidden
          />
        ) : undefined
      }
    />
  );
  return (
    <li>
      {hasDetail ? (
        <button
          type="button"
          className="meal-nline-btn"
          aria-expanded={open}
          aria-controls={open ? detailId : undefined}
          onClick={onToggle}
        >
          {line}
        </button>
      ) : (
        <div className="py-1.5">{line}</div>
      )}
      {open && hasDetail ? (
        <div id={detailId} className="space-y-1.5 pb-2 pt-1">
          {n.note ? <p className="text-xs text-muted-foreground">{n.note}</p> : null}
          {fill.length > 0 ? (
            <dl className="meal-nfill">
              {fill.map((r) => (
                <div key={r.label}>
                  <dt>{r.label}</dt>
                  <dd>{r.value}</dd>
                </div>
              ))}
            </dl>
          ) : null}
          {sources.length > 0 ? <p className="text-xs text-muted-foreground">주로 {sources.join('·')}에서</p> : null}
        </div>
      ) : null}
      <NutrientStoryLink nutrient={n.key} status={n.status} />
    </li>
  );
};

// 조언 — 고른 기간(7·14·28일)으로 받은 것만 보인다(없으면 받기 단추만). 조언 방식이 바뀌었거나 지금 점검의 판정이 조언 때와
// 달라진 지난 조언은 접어 두고 다시 받기를 권한다 — 흐리게 펼쳐 두면 화면 절반을 차지해 지금 조언처럼 읽혔다(2026-12-25).
// 단추는 하나 — 받기(같은 날·같은 기록이면 서버가 저장본을 준다) 또는, 지금과 같은 조언이 있으면 다시 쓰기(새로 쓴다).
const SupplementAdviceCard = ({ days, analysisReady }: { days: number; analysisReady: boolean }) => {
  const latest = useLatestMealNutritionAdvice(days);
  const create = useCreateMealNutritionAdvice();
  const advice = latest.data?.advice ?? null;
  const stale = !!advice && latest.data?.stale === true;
  const action = mealNutritionAdviceAction(latest.data);

  const request = (force: boolean) => create.mutate({ days, force });

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <Salad className="size-4" /> {MEAL_NUTRITION_ADVICE_TITLE}
        </CardTitle>
        <p className="text-sm text-muted-foreground">
          모자란 영양소를 음식으로 먼저 채우는 법과, 영양제를 고른다면 어떤 성분·형태가 좋은지 알려 드려요.
          제품은 추천하지 않아요.
        </p>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          {action === 'rewrite' ? (
            <Button variant="outline" onClick={() => request(true)} disabled={create.isPending || !analysisReady}>
              {create.isPending ? <Loader2 className="size-4 animate-spin" /> : <RefreshCw className="size-4" />}
              {create.isPending ? '조언을 쓰는 중…' : '다시 쓰기'}
            </Button>
          ) : (
            <Button onClick={() => request(false)} disabled={create.isPending || !analysisReady}>
              {create.isPending ? <Loader2 className="size-4 animate-spin" /> : <Sparkles className="size-4" />}
              {create.isPending ? '조언을 쓰는 중…' : `최근 ${days}일로 조언 받기`}
            </Button>
          )}
        </div>
        {!analysisReady ? (
          <p className="text-xs text-muted-foreground">기록이 더 쌓이면 조언을 받을 수 있어요.</p>
        ) : create.isPending ? (
          <p className="text-xs text-muted-foreground">AI가 기록을 읽고 있어요. 20초쯤 걸릴 수 있어요.</p>
        ) : null}
        {create.error ? (
          <p className="text-sm text-destructive">
            {create.error instanceof Error ? create.error.message : '조언을 받지 못했어요.'}
          </p>
        ) : null}
        {stale && !create.isPending ? (
          <p className="meal-note text-xs" data-tone="warn">
            {MEAL_NUTRITION_ADVICE_STALE_NOTE}
          </p>
        ) : null}
        {latest.isLoading ? (
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="size-4 animate-spin" /> 지난 조언을 불러오는 중…
          </div>
        ) : advice && stale ? (
          <details className="meal-fold">
            <summary>{mealNutritionAdviceFoldLabel(advice.targetDate, advice.analysis.days)}</summary>
            <AdviceView advice={advice} />
          </details>
        ) : advice ? (
          <AdviceView advice={advice} />
        ) : analysisReady && !create.isPending ? (
          <p className="text-xs text-muted-foreground">{mealNutritionAdviceEmptyText(days)}</p>
        ) : null}
      </CardContent>
    </Card>
  );
};

// 조언 본문 — 요약 → 음식으로 채우기(영양소마다 한 줄) → 다음 끼니 추천 → 접힌 근거 → 접힌 영양제 → 한계 문구(2026-12-25).
// 예전엔 영양소마다 이유·음식·영양제·주의가 한 상자씩 여섯 개 이어졌다. 화면 차례만 바꾼다(모델 글은 그대로). 주의 문구는
// 영양제 팁이 있으면 영양제와 함께, 없으면(단백질·식이섬유·칼륨 — 음식으로만 권한다) 음식 줄 아래에 둔다.
const AdviceView = ({ advice }: { advice: MealNutritionAdviceType }) => {
  const sparse = advice.analysis.energy.sparse;
  const supplements = advice.items.filter((i) => i.supplementTip !== null);
  return (
    <div className="space-y-4">
      <p className="text-xs text-muted-foreground">
        {advice.targetDate} · 최근 {advice.analysis.days}일 기록 기준 · {adviceSourceLabel(advice)}
      </p>
      <p className="text-sm leading-relaxed">{advice.summary}</p>
      {sparse && advice.items.length > 0 ? (
        <p className="text-xs text-muted-foreground">{MEAL_NUTRITION_ADVICE_SPARSE_NOTE}</p>
      ) : null}
      {advice.items.length > 0 ? (
        <section className="space-y-2" aria-label={MEAL_NUTRITION_ADVICE_FOOD_TITLE}>
          <p className="text-xs font-bold">{MEAL_NUTRITION_ADVICE_FOOD_TITLE}</p>
          <ul className="meal-advice-foods">
            {advice.items.map((item) => (
              <li key={item.nutrient}>
                <div className="flex flex-wrap items-baseline justify-between gap-x-2">
                  <b className="text-sm">{item.label}</b>
                  {item.shortfallPerDay !== null && item.shortfallPerDay > 0 ? (
                    <span className="text-xs text-muted-foreground">
                      하루 약 {amount(item.shortfallPerDay, item.unit)} 모자람
                    </span>
                  ) : null}
                </div>
                <p className="text-sm text-muted-foreground">{item.foodTip}</p>
                {item.supplementTip === null ? <p className="text-xs text-muted-foreground">{item.caution}</p> : null}
              </li>
            ))}
          </ul>
          <MealLink to={MEAL_PATH.recommend} className="inline-block text-xs font-bold underline underline-offset-4">
            {MEAL_NUTRITION_ADVICE_RECOMMEND_LINK}
          </MealLink>
        </section>
      ) : null}
      {advice.items.length > 0 ? (
        <details className="meal-fold">
          <summary>{mealNutritionAdviceReasonsLabel(advice.items.length)}</summary>
          <ul className="space-y-2">
            {advice.items.map((item) => (
              <li key={item.nutrient} className="text-sm">
                <b>{item.label}</b> <span className="text-muted-foreground">{item.reason}</span>
              </li>
            ))}
          </ul>
        </details>
      ) : null}
      {supplements.length > 0 ? (
        <details className="meal-fold">
          <summary>{mealNutritionAdviceSupplementLabel(supplements)}</summary>
          <ul className="space-y-3">
            {supplements.map((item) => (
              <li key={item.nutrient} className="space-y-1">
                <p className="text-sm">
                  <b>{item.label}</b> <span className="text-muted-foreground">{item.supplementTip}</span>
                </p>
                <p className="meal-note text-xs text-muted-foreground" data-tone="info">
                  {item.caution}
                </p>
              </li>
            ))}
          </ul>
        </details>
      ) : null}
      <p className="text-xs text-muted-foreground">{advice.disclaimer}</p>
    </div>
  );
};
