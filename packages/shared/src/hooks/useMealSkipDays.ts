import { useState } from 'react';
import type { MealSkipSlotType, MealSkipType, MealSlotType } from '@repo/api-contract';
import { dateKeyRange, toLocalDateKey } from '@repo/utils';
import {
  mealDaySkipState,
  mealDaysBefore,
  mealSkipKey,
  mealSkipsByDate,
  mealSkipsOf,
  type MealDaySkipState,
} from '../meal/skips.js';
import {
  useBatchMealSkips,
  useClearMealSkip,
  useMealCalendar,
  useMealSkips,
  useSetMealSkip,
} from './useMeal.js';

// 끼니 '안 먹음' 묻기·정리의 상태(웹·앱 공통, 화면은 각자) — 규칙은 meal/skips.ts.

/** 한 끼만 적힌 날과 그날 상태. */
export interface OneMealDay extends MealDaySkipState {
  date: string;
  recorded: MealSlotType[];
}

/**
 * 기간(from~last)의 한 끼만 적힌 날과 그날 상태(최근 날부터) — 끼니 칸은 달력 조회로, 표시는 '안 먹음' 조회로. 두 끼 이상 적은 날은
 * 늘 평균에 들어 뺀다. '안 먹음' 조회는 한 끼만 적힌 날이 minDays 이상일 때만 부른다. 준비 전이면 null.
 */
export const useOneMealDays = (from: string, last: string, minDays = 1): OneMealDay[] | null => {
  const ranged = from <= last;
  const fromMonth = from.slice(0, 7);
  const lastMonth = last.slice(0, 7);
  // 기간은 최대 28일이라 달력은 두 달까지.
  const calFrom = useMealCalendar(fromMonth, ranged);
  const calLast = useMealCalendar(lastMonth, ranged && lastMonth !== fromMonth);
  const lastDays = lastMonth !== fromMonth ? calLast.data?.days : [];
  const byDate =
    ranged && calFrom.data && lastDays ? new Map([...calFrom.data.days, ...lastDays].map((d) => [d.date, d])) : null;
  const candidates = byDate
    ? dateKeyRange(from, last)
        .reverse()
        .filter((d) => byDate.get(d)?.count === 1)
    : [];
  const enough = candidates.length >= minDays;
  const skips = useMealSkips(from, last, enough);
  if (!byDate) return null;
  if (!enough) return [];
  if (!skips.data) return null;
  const skipsOn = mealSkipsByDate(skips.data.skips);
  return candidates.map((date) => {
    const cal = byDate.get(date)!;
    return { date, recorded: cal.slots, ...mealDaySkipState(cal.slots, skipsOn.get(date) ?? [], cal.count) };
  });
};

/** 하루치 표시·취소 — 한 칸, 남은 칸 모두. onChanged 는 서버에 남은 뒤에 부른다. */
export const useMealDaySkipActions = (date: string, onChanged?: () => void) => {
  const set = useSetMealSkip();
  const clear = useClearMealSkip();
  const batch = useBatchMealSkips();
  const done = { onSuccess: () => onChanged?.() };
  return {
    busy: set.isPending || clear.isPending || batch.isPending,
    markFailed: set.isError || batch.isError,
    clearFailed: clear.isError,
    mark: (slot: MealSkipSlotType) => set.mutate({ date, slot }, done),
    markAll: (slots: readonly MealSkipSlotType[]) => batch.mutate({ set: mealSkipsOf(date, slots) }, done),
    clear: (slot: MealSkipSlotType) => clear.mutate({ date, slot }, done),
  };
};

/**
 * '빠진 날 정리' 체크 목록 — 점검 기간 중 한 끼만 적혀 평균에서 빠진 지난날. 빈 끼니를 모두 체크해 두고, 먹은 끼니·기억나지 않는
 * 날은 체크를 풀어 한 번에 표시한다. 되돌리기는 방금 표시한 칸만 지운다. 오늘은 아직 지나지 않은 끼니가 있어 뺀다. 이 자리에서
 * 고친 날은 평균에 들어도 남긴다(표시를 취소할 수 있게). 조회 전이거나 정리할 날이 없으면 null.
 */
export const useMealSkipReview = ({ from, to }: { from: string; to: string }) => {
  const today = toLocalDateKey(new Date());
  const last = to < today ? to : mealDaysBefore(today, 1);
  const days = useOneMealDays(from, last);
  const batch = useBatchMealSkips();
  const clearOne = useClearMealSkip();
  const [touched, setTouched] = useState<ReadonlySet<string>>(() => new Set());
  // 체크를 푼 칸 — 처음엔 빈 끼니를 모두 체크해 둔다(새로 생긴 칸도 체크된 채로).
  const [unchecked, setUnchecked] = useState<ReadonlySet<string>>(() => new Set());
  // 방금 표시한 칸 — 되돌리기는 이것만 지운다.
  const [lastAdded, setLastAdded] = useState<MealSkipType[] | null>(null);
  if (!days) return null;
  const list = days.filter((d) => !d.counted || touched.has(d.date));
  if (list.length === 0) return null;

  const pending = list.filter((d) => !d.counted);
  const all = pending.flatMap((d) => mealSkipsOf(d.date, d.missing));
  const selected = all.filter((s) => !unchecked.has(mealSkipKey(s)));
  const allSelected = selected.length === all.length;
  return {
    today,
    list,
    /** 아직 평균에서 빠지는 날 수. */
    pendingDays: pending.length,
    selected,
    /** 체크한 칸이 걸친 날 수. */
    selectedDays: new Set(selected.map((s) => s.date)).size,
    allSelected,
    busy: batch.isPending || clearOne.isPending,
    failed: batch.isError || clearOne.isError,
    lastAdded: lastAdded && lastAdded.length > 0 ? lastAdded : null,
    isChecked: (s: MealSkipType): boolean => !unchecked.has(mealSkipKey(s)),
    toggle: (s: MealSkipType) =>
      setUnchecked((u) => {
        const next = new Set(u);
        if (!next.delete(mealSkipKey(s))) next.add(mealSkipKey(s));
        return next;
      }),
    toggleAll: () => setUnchecked(allSelected ? new Set(all.map(mealSkipKey)) : new Set()),
    submit: () =>
      batch.mutate(
        { set: selected },
        {
          onSuccess: (res) => {
            setTouched((t) => new Set([...t, ...selected.map((s) => s.date)]));
            setLastAdded(res.added);
          },
        },
      ),
    undo: () => {
      if (lastAdded) batch.mutate({ clear: lastAdded }, { onSuccess: () => setLastAdded(null) });
    },
    clear: (s: MealSkipType) =>
      clearOne.mutate(s, { onSuccess: () => setTouched((t) => new Set(t).add(s.date)) }),
  };
};
