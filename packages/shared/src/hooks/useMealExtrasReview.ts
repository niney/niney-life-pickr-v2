import { useState } from 'react';
import type { MealExtrasAnswerType } from '@repo/api-contract';
import { toLocalDateKey } from '@repo/utils';
import { mealExtrasAnswersOf, mealExtrasChecksOf, type MealExtrasCheck } from '../meal/extrasReview.js';
import { useBatchMealExtras, useMealExtrasPending } from './useMeal.js';

// 지난 기록에 한꺼번에 답하기의 상태(웹·앱 공통, 2026-12-25) — 규칙·문구는 meal/extrasReview.ts.

/** 방금 보낸 답 — 되돌리기는 added 만 뺀다. */
export interface MealExtrasReviewDone {
  added: MealExtrasAnswerType[];
  /** 남긴 '없음' 수. */
  count: number;
  /** 그 답이 걸친 날 수. */
  days: number;
}

/**
 * 영양 탭 — 점검 기간 중 곁들인 것을 다 모르는 지난날의 체크 목록. 모든 칸을 체크해 두고, 먹은 것·기억나지 않는 날은 풀어 한 번에
 * '없음'을 남긴다. 되돌리기는 방금 남긴 답만 뺀다. enabled 가 꺼지면(기록이 적지 않아 판정을 미루지 않을 때) 받지도 보이지도 않는데,
 * 이 자리에서 한 번 보냈으면 계속 보인다 — 답해서 판정이 풀린 순간 되돌리기가 사라지거나, 되돌린 뒤 점검을 다시 받기 전에 잠깐
 * 사라졌다 접힌 채 다시 나오지 않게. 조회 전이거나, 답할 날이 없고 이 자리에서 보낸 적도 없으면 null.
 */
export const useMealExtrasReview = ({ days, enabled = true }: { days: number; enabled?: boolean }) => {
  // 체크를 푼 칸 — 처음엔 모두 체크해 둔다(다시 받아 새로 생긴 칸도 체크된 채로).
  const [unchecked, setUnchecked] = useState<ReadonlySet<string>>(() => new Set());
  const [done, setDone] = useState<MealExtrasReviewDone | null>(null);
  // 이 자리에서 한 번이라도 보냈는가.
  const [touched, setTouched] = useState(false);
  const active = enabled || touched;
  const pending = useMealExtrasPending(days, active);
  const batch = useBatchMealExtras();
  const data = pending.data;
  if (!active || !data) return null;
  const list = data.days.map((day) => ({ ...day, checks: mealExtrasChecksOf(day) }));
  if (list.length === 0 && !touched) return null;

  const all = list.flatMap((day) => day.checks);
  const selected = all.filter((check) => !unchecked.has(check.key));
  const allSelected = selected.length === all.length;
  return {
    today: toLocalDateKey(new Date()),
    /** 영양소 점검과 같은 셈 — 평균에 넣은 날, 그중 곁들인 것까지 아는 날, 알아야 하는 날. */
    progress: { analyzedDays: data.analyzedDays, extrasKnownDays: data.extrasKnownDays, neededDays: data.neededDays },
    list,
    pendingDays: list.length,
    selected,
    /** 체크한 칸이 걸친 날 수. */
    selectedDays: new Set(selected.map((check) => check.date)).size,
    allSelected,
    busy: batch.isPending,
    failed: batch.isError,
    done,
    isChecked: (check: MealExtrasCheck): boolean => !unchecked.has(check.key),
    toggle: (check: MealExtrasCheck) =>
      setUnchecked((prev) => {
        const next = new Set(prev);
        if (!next.delete(check.key)) next.add(check.key);
        return next;
      }),
    toggleAll: () => setUnchecked(allSelected ? new Set(all.map((check) => check.key)) : new Set()),
    submit: () => {
      const dateOf = new Map(selected.map((check) => [check.entryId, check.date]));
      batch.mutate(
        { set: mealExtrasAnswersOf(selected) },
        {
          onSuccess: (res) => {
            setTouched(true);
            const count = res.added.reduce((n, answer) => n + answer.kinds.length, 0);
            setDone(
              count > 0
                ? { added: res.added, count, days: new Set(res.added.map((answer) => dateOf.get(answer.entryId))).size }
                : null,
            );
          },
        },
      );
    },
    undo: () => {
      if (done) batch.mutate({ clear: done.added }, { onSuccess: () => setDone(null) });
    },
  };
};
