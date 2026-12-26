import { Link } from 'react-router-dom';
import { Check, Plus } from 'lucide-react';
import type {
  FrequentMealItemType,
  MealEntryType,
  MealNutritionAnalysisType,
  MealPreferenceType,
  MealRecommendationType,
  MealSkipSlotType,
  MealSlotType,
  MealStatsNutrientsResultType,
} from '@repo/api-contract';
import {
  MEAL_SKIP_CLEAR_ERROR,
  MEAL_SKIP_MARK_ERROR,
  isMealSkippableSlot,
  mealDietVerdictLabel,
  mealSlotTimeReached,
  mealTodayEnergy,
  mealTodayTiles,
  mealUsualTimes,
  useFrequentMealItems,
  useMealCalendar,
  useMealDaySkipActions,
  useMealEntries,
  useMealHomeStory,
  useMealNutrition,
  useMealRecommendationContext,
  useMealSkips,
  useMealStats,
  useMealStatsNutrients,
  useMealTimePresets,
  type MealTodayTile,
  type MealUsualTimes,
} from '@repo/shared';
import {
  MEAL_SLOT_LABEL,
  guessMealSlot,
  toLocalDateKey,
} from '@repo/utils';
import { cn } from '~/lib/utils';
import { DIET_VERDICT_TONE } from './mealDiet';
import { useOpenMealEntry } from './mealEntryStart';
import { MealLink } from './MealLink';
import { MEAL_PATH, MEAL_STORY_PATH, mealNutritionPath } from './mealPaths';
import { MealMissedDaysLink, MealSkipNudge } from './MealSkip';

// 식단 홈(2026-11-08 리뉴얼) — 간단명료한 대시보드. 오늘(끼니 4칸 + 열량), 다음 끼니 추천, 영양정보 라벨(최근 30일 식단의
// 다섯 축 — 2026-11-27, 그 전엔 최근 14일 영양소 줄), 최근 7일, 한 줄 결론, 자주 먹은 음식. 새 API 없이 기존 조회를 함께 부른다.
// 오늘 칸에서는 영양소를 판정하지 않는다 — 하루 중간엔 무엇이든 '부족'으로 보여서, 식단의 구성은 라벨이 맡는다.
// 2026-12-26: 오늘 칸이 오늘의 '안 먹음'을 보인다(앱처럼) — 표시한 칸은 '안 먹음 · 취소', 빈 아침·점심·저녁 칸은 '안 먹음'으로 표시.
// 표시는 그 끼니의 평소 시각이 지난 칸에만 둔다(아침 9시에 저녁을 '안 먹음'으로 묻지 않게). 이미 표시한 칸의 취소는 시각과 상관없다.

const DAY_MS = 86_400_000;
// 영양정보 라벨·한 줄 결론의 기간 — 통계의 기본 기간(1달)과 같아 같은 조회를 나눠 쓴다.
const DIET_DAYS = 30;
const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'] as const;

const parts = (key: string): [number, number, number] => {
  const [y = 1970, m = 1, d = 1] = key.split('-').map(Number);
  return [y, m, d];
};
const shiftDate = (key: string, days: number): string => {
  const [y, m, d] = parts(key);
  return new Date(Date.UTC(y, m - 1, d) + days * DAY_MS).toISOString().slice(0, 10);
};
const weekdayOf = (key: string): string => {
  const [y, m, d] = parts(key);
  return WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()] ?? '';
};
const dayTitle = (key: string): string => {
  const [, m, d] = parts(key);
  return `${m}월 ${d}일 ${weekdayOf(key)}요일`;
};
const fmt = (n: number): string => Math.round(n).toLocaleString('ko-KR');

export const MealHomePage = () => {
  const startEntry = useOpenMealEntry();
  const today = toLocalDateKey(new Date());
  const weekStart = shiftDate(today, -6);
  const slotNow = guessMealSlot(new Date());

  // 오늘 기록·'안 먹음'·평소 시각은 새 기록의 기본 끼니·시각도 정한다 — 입력 화면과 같은 조회라 열자마자 뜬다.
  const entries = useMealEntries({ from: today, to: today, limit: 30 });
  const todaySkips = useMealSkips(today, today);
  const presets = useMealTimePresets();
  const nutrition = useMealNutrition(14);
  const ctx = useMealRecommendationContext();
  const calStart = useMealCalendar(weekStart.slice(0, 7));
  const calEnd = useMealCalendar(today.slice(0, 7), today.slice(0, 7) !== weekStart.slice(0, 7));
  const stats = useMealStats(shiftDate(today, -29), today);
  // 최근 30일 식단의 한눈에(다섯 축 판정·한 줄 결론·먼저 하나만) — 통계 화면의 기본 조회와 같다.
  const diet = useMealStatsNutrients(shiftDate(today, -(DIET_DAYS - 1)), today);
  const frequent = useFrequentMealItems(slotNow);

  const dayEntries = entries.data?.items ?? [];
  const requirement = nutrition.data?.energy.requirement ?? null;
  const byDate = new Map(
    [...(calStart.data?.days ?? []), ...(calEnd.data?.days ?? [])].map((d) => [d.date, d]),
  );
  const week = Array.from({ length: 7 }, (_, i) => {
    const date = shiftDate(weekStart, i);
    const d = byDate.get(date);
    return { date, kcal: d?.kcal ?? null, count: d?.count ?? 0 };
  });

  // 어제 — 한 끼만 적혀 영양 평균에서 빠지면 빈 끼니를 묻는다(달력 조회에 끼니 칸이 이미 있다).
  const yesterday = shiftDate(today, -1);
  const yesterdayInfo = byDate.get(yesterday);
  // 오늘 '안 먹음' — 조회는 오늘 하루만 묻지만 날짜를 한 번 더 본다.
  const skipped = (todaySkips.data?.skips ?? []).filter((s) => s.date === today).map((s) => s.slot);

  return (
    <>
      <header className="mb-6 md:mb-8">
        <h1 className="meal-title">{dayTitle(today)}</h1>
      </header>
      {/* 최근 90일 기록이 없으면(처음 쓰는 사람·오래 쉰 사람) 대시보드 위에 시작 단계를 둔다. */}
      {ctx.data && ctx.data.entryCount === 0 ? (
        <StartGuide preference={ctx.data.preference ?? null} onStart={() => startEntry()} />
      ) : null}
      <MealSkipNudge
        date={yesterday}
        meals={yesterdayInfo?.count ?? 0}
        recorded={yesterdayInfo?.slots ?? []}
        onRecord={(slot) => startEntry({ slot, date: yesterday })}
      />
      {/* 지난 2주에 한 끼만 적힌 날이 둘 이상이면 영양 탭 '빠진 날 정리'(체크 목록)로 — 한 번에 정리. */}
      <MealMissedDaysLink />
      <HomeStory analysis={nutrition.data ?? null} diet={diet.data ?? null} today={today} />
      <div className="meal-dash">
        <Today
          date={today}
          entries={dayEntries}
          skipped={skipped}
          // 평소 시각을 받기 전엔 null — 일반값으로 '안 먹음'을 그렸다가 내 평소 시각이 오면 사라지지 않게 기다린다(못 받으면 일반값).
          usual={presets.isPending ? null : (mealUsualTimes(presets.data) ?? {})}
          requirement={requirement}
          onStart={(slot) => startEntry({ slot })}
        />
        <Recommendation latest={ctx.data?.latest ?? null} />
        <DietLabel diet={diet.data ?? null} loading={diet.isLoading} />
        <Week
          week={week}
          today={today}
          requirement={requirement}
          streak={stats.data?.streakDays ?? 0}
        />
        <DietHeadline diet={diet.data ?? null} />
        <QuickAdd
          items={frequent.data?.items ?? []}
          slot={slotNow}
          onPick={(quick) => startEntry({ quick, slot: slotNow })}
        />
      </div>
    </>
  );
};

// ── 시작하기 ────────────────────────────────────────────────────────────────
// 첫 기록 · 성별·출생연도(영양소 기준) · 추천. 넣어 둔 단계는 표시만 남긴다.
const StartGuide = ({
  preference,
  onStart,
}: {
  preference: MealPreferenceType | null;
  onStart: () => void;
}) => {
  const profileDone = Boolean(preference?.sex && preference?.birthYear);
  return (
    <section className="meal-start" aria-labelledby="meal-start">
      <h2 id="meal-start" className="meal-sec-title">
        식단 시작하기
      </h2>
      <ol className="meal-start-steps">
        <li>
          <span className="meal-start-no" aria-hidden>
            1
          </span>
          <div className="min-w-0">
            <p className="font-bold">첫 끼니 기록하기</p>
            <p className="text-sm text-muted-foreground">
              사진을 넣으면 음식을 찾아 채워요. 직접 적어도 돼요.
              <span className="hidden md:inline">
                {' '}
                화면 아무 데나 사진을 끌어다 놓아도 시작해요.
              </span>
            </p>
          </div>
          <button type="button" className="meal-btn" onClick={onStart}>
            기록하기
          </button>
        </li>
        <li data-done={profileDone ? 'true' : undefined}>
          <span className="meal-start-no" aria-hidden>
            {profileDone ? <Check className="size-4" /> : 2}
          </span>
          <div className="min-w-0">
            <p className="font-bold">성별·출생연도 넣기</p>
            <p className="text-sm text-muted-foreground">영양소 기준을 내 나이·성별에 맞춰요.</p>
          </div>
          {profileDone ? (
            <span className="meal-ok text-sm font-bold">넣었어요</span>
          ) : (
            <Link to={MEAL_PATH.settings} className="meal-btn-line">
              설정
            </Link>
          )}
        </li>
        <li>
          <span className="meal-start-no" aria-hidden>
            3
          </span>
          <div className="min-w-0">
            <p className="font-bold">다음 끼니 추천받기</p>
            <p className="text-sm text-muted-foreground">
              기록이 적어도 좋아하는 음식·알레르기 설정으로 골라 드려요.
            </p>
          </div>
          <Link to={MEAL_PATH.recommend} className="meal-btn-line">
            추천
          </Link>
        </li>
      </ol>
    </section>
  );
};

// ── 오늘 ──────────────────────────────────────────────────────────────────────
interface SlotSkipActions {
  busy: boolean;
  mark: (slot: MealSkipSlotType) => void;
  clear: (slot: MealSkipSlotType) => void;
}

const SlotTile = ({
  tile,
  siblings,
  onStart,
  skips,
  due,
}: {
  tile: MealTodayTile;
  siblings: string[];
  onStart: (slot: MealSlotType) => void;
  skips: SlotSkipActions;
  /** 그 끼니의 평소 시각이 지났다 — 빈 칸에 '안 먹음'을 둔다. */
  due: boolean;
}) => {
  const { slot, entry, foods, kcal, skipped } = tile;
  const label = MEAL_SLOT_LABEL[slot];
  // '안 먹음'으로 표시한 칸 — 표시와 취소만(먹었으면 취소하고 기록한다. 기록하면 서버가 표시를 지운다).
  if (!entry && skipped && isMealSkippableSlot(slot)) {
    return (
      <div className="meal-slot meal-slot-empty meal-slot-skipped">
        <span className="meal-slot-label">{label}</span>
        <span className="meal-slot-skip-text">안 먹음</span>
        <button
          type="button"
          className="meal-btn-quiet self-start"
          disabled={skips.busy}
          aria-label={`${label} 안 먹음 취소`}
          onClick={() => skips.clear(slot)}
        >
          취소
        </button>
      </div>
    );
  }
  if (!entry) {
    // 칸 전체가 '기록하기'. '안 먹음'은 칸 아래 모서리에 겹쳐 둔다(단추 안에 단추를 둘 수 없다) — 간식 칸과 아직 오지 않은 끼니는
    // 표시하지 않는다(앞으로 먹을 끼니다).
    return (
      <div className="meal-slot-cell">
        <button type="button" onClick={() => onStart(slot)} className="meal-slot meal-slot-empty">
          <span className="meal-slot-label">{label}</span>
          <span className="meal-slot-add">
            <Plus className="size-4" aria-hidden />
            기록하기
          </span>
        </button>
        {due && isMealSkippableSlot(slot) ? (
          <button
            type="button"
            className="meal-slot-skip"
            disabled={skips.busy}
            aria-label={`${label} 안 먹음`}
            onClick={() => skips.mark(slot)}
          >
            안 먹음
          </button>
        ) : null}
      </div>
    );
  }
  return (
    <MealLink
      to={MEAL_PATH.entry(entry.id)}
      siblings={siblings}
      swap
      entryId={entry.id}
      className="meal-slot"
    >
      <span className="meal-slot-label">{MEAL_SLOT_LABEL[slot]}</span>
      <span className="meal-slot-foods">{foods}</span>
      <span className="meal-display meal-slot-kcal">{kcal !== null ? `${fmt(kcal)}kcal` : '열량 모름'}</span>
    </MealLink>
  );
};

const Today = ({
  date,
  entries,
  skipped,
  usual,
  requirement,
  onStart,
}: {
  /** 오늘 'YYYY-MM-DD' — '안 먹음' 표시·취소가 쓴다. */
  date: string;
  entries: MealEntryType[];
  /** 오늘 '안 먹음'으로 표시한 끼니. */
  skipped: readonly MealSkipSlotType[];
  /** 끼니별 평소 시각 — 받는 중이면 null(빈 칸에 '안 먹음'을 아직 두지 않는다). */
  usual: MealUsualTimes | null;
  requirement: number | null;
  onStart: (slot: MealSlotType) => void;
}) => {
  // 표시·취소는 기록 목록·어제 묻기와 같은 훅(@repo/shared useMealDaySkipActions) — 바뀌면 오늘 '안 먹음' 조회를 다시 받는다.
  const skipActions = useMealDaySkipActions(date);
  const tiles = mealTodayTiles(entries, skipped);
  const now = new Date();
  const { kcal, percent: pct } = mealTodayEnergy(entries, requirement);
  const meals = tiles.filter((t) => t.entry !== null).length;
  // 상세 패널의 ↑↓ — 칸 순서(아침 → 간식)대로 각 칸의 첫 기록.
  const siblings = tiles.flatMap((t) => (t.entry ? [t.entry.id] : []));
  return (
    <section className="meal-sec meal-area-today" aria-labelledby="meal-today">
      <div className="meal-sec-head">
        <h2 id="meal-today" className="meal-sec-title">
          오늘 먹은 것
        </h2>
        <span className="text-sm font-semibold text-muted-foreground">{meals}끼 기록</span>
      </div>
      <div className="grid grid-cols-2 gap-2.5 md:grid-cols-4">
        {tiles.map((tile) => (
          <SlotTile
            key={tile.slot}
            tile={tile}
            siblings={siblings}
            onStart={onStart}
            skips={skipActions}
            due={usual !== null && mealSlotTimeReached(tile.slot, now, usual)}
          />
        ))}
      </div>
      {skipActions.markFailed ? <p className="mt-2 text-sm meal-over">{MEAL_SKIP_MARK_ERROR}</p> : null}
      {skipActions.clearFailed ? <p className="mt-2 text-sm meal-over">{MEAL_SKIP_CLEAR_ERROR}</p> : null}
      <div className="mt-6">
        <div className="flex flex-wrap items-baseline gap-x-2">
          <span className="meal-display meal-kcal-num">{fmt(kcal ?? 0)}</span>
          <span className="text-lg font-bold text-muted-foreground">
            / {requirement ? fmt(requirement) : '—'} kcal
          </span>
          {pct !== null ? (
            <span className="ml-auto font-extrabold tabular-nums">{pct}%</span>
          ) : null}
        </div>
        <div
          className="meal-bar mt-2.5"
          role="progressbar"
          aria-label="하루 필요 열량 대비"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.min(100, pct ?? 0)}
        >
          <span style={{ width: `${Math.min(100, pct ?? 0)}%` }} />
        </div>
        <p className="mt-2 text-sm text-muted-foreground">
          하루 필요 열량 대비예요. 식단의 구성은 최근 {DIET_DAYS}일로 따로 봐요.
        </p>
      </div>
    </section>
  );
};

// ── 다음 끼니 추천 ───────────────────────────────────────────────────────────
const Recommendation = ({ latest }: { latest: MealRecommendationType | null }) => {
  const sides = latest?.sides ?? [];
  return (
    <section className="meal-sec meal-area-reco" aria-labelledby="meal-reco">
      <div className="meal-sec-head">
        <h2 id="meal-reco" className="meal-sec-title">
          {latest ? `${MEAL_SLOT_LABEL[latest.targetSlot]} 추천` : '다음 끼니 추천'}
        </h2>
        <Link
          to={MEAL_PATH.recommend}
          className="text-sm font-bold underline-offset-4 hover:underline"
        >
          추천 보기
        </Link>
      </div>
      {latest && latest.items.length > 0 ? (
        <>
          <ul>
            {latest.items.slice(0, 3).map((item) => (
              <li key={item.name} className="meal-reco-item">
                <p className="meal-reco-name">{item.name}</p>
                <p className="meal-reco-reason">{item.reason}</p>
              </li>
            ))}
          </ul>
          {sides.length > 0 ? (
            <p className="meal-sides">
              <span className="font-extrabold">곁들이면 좋아요</span>{' '}
              {sides.map((s) => `${s.name}(${s.nutrients.join('·')})`).join(', ')}
            </p>
          ) : null}
        </>
      ) : (
        <div className="space-y-3">
          <p className="text-muted-foreground">아직 받은 추천이 없어요.</p>
          <Link to={MEAL_PATH.recommend} className="meal-btn">
            추천받기
          </Link>
        </div>
      )}
    </section>
  );
};

// ── 영양정보 라벨 ────────────────────────────────────────────────────────────
// 2026-11-27: 영양소를 '부족' 순으로 일곱 줄 늘어놓던 표를 통계 한눈에와 같은 다섯 축(짠맛·기름·채소과일·칼슘·단백질)으로
// 바꿨다 — 하루 한두 끼를 적는 사람은 하루 양 기준으로 거의 모든 줄이 '부족'이고 나트륨만 '충분'이라, 표가 식단이 아니라
// 기록한 양을 말했다. 판정은 서버가 먹은 양 대비로 낸다(계약 MealDietSummary). 통계의 기본 기간(1달)과 같은 조회라
// 통계로 넘어가면 그대로 이어진다. 영양소마다의 하루 양·영양제 조언은 영양 탭이 맡는다 — '영양 자세히'는 영양 탭을 28일로
// 연다(영양 탭의 가장 긴 기간 — 2026-12-26 전엔 기본 14일로 열려 숫자·판정이 달라 보였다).
const DietLabel = ({ diet, loading }: { diet: MealStatsNutrientsResultType | null; loading: boolean }) => {
  const kcal = diet?.rows.find((r) => r.key === 'kcal')?.intakePerDay ?? null;
  return (
    <section className="meal-label meal-area-label xl:sticky xl:top-10" aria-labelledby="meal-label">
      <div className="meal-label-head">
        <h2 id="meal-label" className="meal-label-title">
          영양정보
        </h2>
        <p className="meal-label-total">
          최근 {DIET_DAYS}일 하루 평균
          <br />
          <b>{kcal ? fmt(kcal) : '—'}</b> kcal
        </p>
      </div>
      {!diet ? (
        <p className="p-4 text-sm text-muted-foreground">
          {loading ? '불러오는 중…' : '영양 정보를 불러오지 못했어요.'}
        </p>
      ) : diet.status === 'insufficient' ? (
        <p className="p-4 text-sm">{diet.insufficientReason}</p>
      ) : (
        <DietRows diet={diet} />
      )}
    </section>
  );
};

const DietRows = ({ diet }: { diet: MealStatsNutrientsResultType }) => {
  const { summary } = diet;
  const pace = [
    summary.mealsPerDay !== null ? `하루 ${summary.mealsPerDay}끼` : null,
    summary.kcalPerMeal !== null ? `한 끼 ${fmt(summary.kcalPerMeal)}kcal` : null,
  ].filter(Boolean);
  return (
    <>
      <div className="meal-label-colhead">
        <span>기록 {diet.analyzedDays}일 기준</span>
        <span>먹은 양 대비 기준의 비율</span>
      </div>
      {summary.axes.map((axis) => (
        <div key={axis.key} className="meal-label-row">
          <span className="meal-label-name">{axis.label}</span>
          <span className="whitespace-nowrap">
            <span className="meal-label-pct">{axis.ratio !== null ? `${Math.round(axis.ratio * 100)}%` : '—'}</span>
            <span className={cn('meal-label-flag', DIET_VERDICT_TONE[axis.verdict])}>{mealDietVerdictLabel(axis)}</span>
          </span>
        </div>
      ))}
      {pace.length > 0 ? <p className="meal-label-foot">{pace.join(' · ')}</p> : null}
      <p className="meal-label-fine">
        비율은 지금 식단 그대로 하루 필요 열량을 채우면 기준(2020 한국인 영양소 섭취기준)의 몇 %인지예요 — 짠맛·기름은
        100%를 넘으면 많고, 나머지는 100%에 못 미치면 모자라요. 성별·나이에 따라 달라요.
      </p>
      <div className="flex flex-wrap gap-2 px-[0.85rem] pb-4">
        <Link to={MEAL_PATH.stats} className="meal-btn-line">
          통계 자세히
        </Link>
        <Link to={mealNutritionPath(DIET_DAYS)} className="meal-btn-line">
          영양 자세히
        </Link>
      </div>
    </>
  );
};

// ── 최근 7일 ──────────────────────────────────────────────────────────────────
const Week = ({
  week,
  today,
  requirement,
  streak,
}: {
  week: { date: string; kcal: number | null; count: number }[];
  today: string;
  requirement: number | null;
  streak: number;
}) => {
  // 위에 여유를 둬 필요 열량 점선이 틀 위쪽 선처럼 보이지 않게 한다.
  const max = Math.max(requirement ?? 0, ...week.map((d) => d.kcal ?? 0), 1) * 1.18;
  const recorded = week.filter((d) => d.count > 0).length;
  return (
    <section className="meal-sec meal-area-week" aria-labelledby="meal-week">
      <div className="meal-sec-head">
        <h2 id="meal-week" className="meal-sec-title">
          최근 7일
        </h2>
        {requirement ? <span className="text-xs meal-faint">점선은 하루 필요 열량</span> : null}
      </div>
      <div className="meal-week">
        {week.map((d) => (
          <div key={d.date} className="meal-week-col" data-today={d.date === today}>
            <div className="meal-week-track" aria-hidden>
              {requirement ? (
                <span
                  className="meal-week-ref"
                  style={{ bottom: `${(requirement / max) * 100}%` }}
                />
              ) : null}
              <span
                className="meal-week-bar"
                style={{ height: `${((d.kcal ?? 0) / max) * 100}%` }}
              />
            </div>
            <span className="meal-week-day">{weekdayOf(d.date)}</span>
            <span className="meal-week-kcal">{d.kcal ? fmt(d.kcal) : ''}</span>
          </div>
        ))}
      </div>
      <div className="mt-5 flex gap-10">
        <div className="meal-stat">
          <span className="meal-display meal-stat-num">{recorded}일</span>
          <span className="text-sm text-muted-foreground">7일 중 기록</span>
        </div>
        <div className="meal-stat">
          <span className="meal-display meal-stat-num">{streak}일</span>
          <span className="text-sm text-muted-foreground">연속 기록</span>
        </div>
      </div>
    </section>
  );
};

// 건강식단 한 줄 — 늘 있는 자리(2026-11-10: 건강식단을 별도 메뉴가 아니라 식단 안에 둔다). 어떤 이야기를 왜 보이는지, 직전 2주보다
// 달라진 한 줄은 앱과 같은 규칙이다(@repo/shared useMealHomeStory). 모든 이야기는 '모두 보기'(식단 안 목록)로 — 맞는 이야기가
// 여럿이면(식이섬유도 칼슘도 부족) 이 줄에는 첫째만 보이니 그 단추가 '맞는 이야기 N편 더'가 된다(2026-11-11).
const HomeStory = ({
  analysis,
  diet,
  today,
}: {
  analysis: MealNutritionAnalysisType | null;
  /** 최근 30일 식단의 한눈에 — '먼저 하나만'의 축으로 이야기를 먼저 고른다. */
  diet: MealStatsNutrientsResultType | null;
  today: string;
}) => {
  const home = useMealHomeStory({ analysis, diet, today });
  if (!home) return null;
  const { story, tail, more, change } = home;
  return (
    <section className="meal-story-card" aria-label="건강식단">
      <Link to={MEAL_STORY_PATH.story(story.slug)} className="meal-story-card-main">
        <span className="meal-story-card-kicker">
          <b>건강식단</b>
          {tail}
        </span>
        <span className="meal-story-card-title">{story.title}</span>
        <span className="meal-story-card-go" aria-hidden>
          보기 →
        </span>
        {change ? <span className="meal-story-card-change">{change}</span> : null}
      </Link>
      {/* 맞는 이야기가 더 있으면 그 수를 — 목록은 내 판정에 맞는 이야기를 앞에 둔다. */}
      <Link to={MEAL_STORY_PATH.list} className="meal-story-card-all">
        {more > 0 ? `맞는 이야기 ${more}편 더` : '모두 보기'}
      </Link>
    </section>
  );
};

// 최근 30일 식사 한 줄 — 통계 한눈에의 한 줄 결론과 먼저 해볼 것 하나. 2026-11-27 전에는 기록 빈도의 주간 비교(주간 인사이트
// 첫째)가 이 자리였는데, 제목은 30일인데 내용은 7일 비교였고 매일 적는 사람에게도 자정 직후마다 "줄었어요"가 떴다.
const DietHeadline = ({ diet }: { diet: MealStatsNutrientsResultType | null }) => {
  const headline = diet?.status === 'ok' ? diet.summary.headline : null;
  if (!diet || !headline) return null;
  return (
    <section className="meal-sec meal-area-insight" aria-labelledby="meal-insight">
      <div className="meal-sec-head">
        <h2 id="meal-insight" className="meal-sec-title">
          최근 {DIET_DAYS}일 식사
        </h2>
        <Link to={MEAL_PATH.stats} className="text-sm font-bold underline-offset-4 hover:underline">
          통계 보기
        </Link>
      </div>
      <p className="meal-insight">{headline}</p>
      {diet.summary.focus ? <p className="mt-1 text-sm text-muted-foreground">{diet.summary.focus.text}</p> : null}
    </section>
  );
};

const QuickAdd = ({
  items,
  slot,
  onPick,
}: {
  items: FrequentMealItemType[];
  slot: MealSlotType;
  onPick: (item: FrequentMealItemType) => void;
}) =>
  items.length > 0 ? (
    <section className="meal-sec meal-area-quick" aria-labelledby="meal-quick">
      <div className="meal-sec-head">
        <h2 id="meal-quick" className="meal-sec-title">
          {MEAL_SLOT_LABEL[slot]}에 자주 먹은 음식
        </h2>
        <span className="text-sm text-muted-foreground">누르면 바로 기록</span>
      </div>
      <div className="flex flex-wrap gap-2">
        {items.slice(0, 10).map((item) => (
          <button key={item.name} type="button" onClick={() => onPick(item)} className="meal-chip">
            <Plus className="size-4" aria-hidden />
            {item.name}
          </button>
        ))}
      </div>
    </section>
  ) : null;
