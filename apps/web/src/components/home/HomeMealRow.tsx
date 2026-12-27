import {
  mealTodayTiles,
  mealUsualTimes,
  useMealEntries,
  useMealSkips,
  useMealTimePresets,
  type MealTodaySlot,
} from '@repo/shared';
import { MEAL_SLOT_LABEL, toLocalDateKey } from '@repo/utils';
import { useNavigateMealEntry } from '~/routes/meal/mealEntryStart';
import { MEAL_PATH } from '~/routes/meal/mealPaths';
import { useMealDraftReady } from '~/routes/meal/useMealDraftReady';
import { TodayMealHead, TodayRow, TodayRowLink, TodayRowLinks } from './homeRow';
import { homeMealSlots, type HomeMealSlotState } from './mealSlotSummary';

// 홈 '오늘'의 오늘 식단 한 줄(2026-12-27) — 로그인했을 때만. HomeToday 가 로그인 전엔 이 조각을 받지도 않는다(식단 훅·API 가
// 첫 로드에 실리지 않게). 식단 홈의 오늘 칸과 같은 조회(같은 키 — 식단으로 넘어가면 받아 둔 것을 그대로 쓴다)·같은 판정을 한 줄로
// 줄인다(mealSlotSummary): '아침 ✓ · 점심 기록하기 · 저녁 —'. '기록하기'는 그 끼니로 새 기록을 연다 — 식단 셸 밖의 입구라 식당
// 상세의 '먹었어요'처럼 draft 복원이 끝난 뒤에만 누를 수 있다(useMealDraftReady).

const SlotItem = ({
  slot,
  state,
  canRecord,
  onRecord,
}: {
  slot: MealTodaySlot;
  state: HomeMealSlotState;
  canRecord: boolean;
  onRecord: () => void;
}) => {
  const label = MEAL_SLOT_LABEL[slot];
  switch (state) {
    case 'done':
      return (
        <span>
          {label}{' '}
          <span aria-hidden className="font-bold text-emerald-600 dark:text-emerald-400">
            ✓
          </span>
          <span className="sr-only">기록함</span>
        </span>
      );
    case 'skipped':
      return <span className="text-muted-foreground">{label} 안 먹음</span>;
    case 'due':
      return (
        <button
          type="button"
          disabled={!canRecord}
          onClick={onRecord}
          className="rounded-full border px-2.5 py-0.5 font-medium transition-colors hover:bg-accent disabled:opacity-50"
        >
          {label} 기록하기
        </button>
      );
    case 'later':
      return (
        <span className="text-muted-foreground">
          {label} <span aria-hidden>—</span>
          <span className="sr-only">아직</span>
        </span>
      );
  }
};

export const HomeMealRow = () => {
  const today = toLocalDateKey(new Date());
  const entries = useMealEntries({ from: today, to: today, limit: 30 });
  const skips = useMealSkips(today, today);
  const presets = useMealTimePresets();
  const startEntry = useNavigateMealEntry();
  const draftReady = useMealDraftReady();

  const more = (
    <TodayRowLinks>
      <TodayRowLink to={MEAL_PATH.home}>식단</TodayRowLink>
    </TodayRowLinks>
  );
  if (entries.isError && !entries.data) {
    return (
      <TodayRow>
        <TodayMealHead />
        <span className="text-muted-foreground">오늘 기록을 불러오지 못했어요</span>
        {more}
      </TodayRow>
    );
  }
  // '안 먹음'·평소 시각까지 받은 뒤에 그린다 — 먼저 그리면 '안 먹음'인 끼니가 잠깐 '기록하기'로 보인다. 둘은 못 받아도 그린다
  // (식단 홈처럼 '안 먹음' 없음·일반 시각으로).
  if (!entries.data || skips.isPending || presets.isPending) {
    return (
      <TodayRow>
        <TodayMealHead />
        <span className="text-muted-foreground">불러오는 중…</span>
        {more}
      </TodayRow>
    );
  }

  const skipped = (skips.data?.skips ?? []).filter((s) => s.date === today).map((s) => s.slot);
  const slots = homeMealSlots(
    mealTodayTiles(entries.data.items, skipped),
    new Date(),
    mealUsualTimes(presets.data) ?? {},
  );
  return (
    <TodayRow>
      <TodayMealHead />
      <ul aria-label="오늘 끼니" className="flex flex-wrap items-center gap-x-2 gap-y-1">
        {slots.map(({ slot, state }, i) => (
          <li key={slot} data-state={state} className="flex items-center gap-2">
            {i > 0 && (
              <span aria-hidden className="text-muted-foreground/60">
                ·
              </span>
            )}
            <SlotItem
              slot={slot}
              state={state}
              canRecord={draftReady}
              onRecord={() => startEntry({ slot })}
            />
          </li>
        ))}
      </ul>
      {more}
    </TodayRow>
  );
};
