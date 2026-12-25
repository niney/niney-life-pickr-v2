import { describe, expect, it } from 'vitest';
import type { MealExtrasPendingDayType } from '@repo/api-contract';
import {
  mealExtrasAnswersOf,
  mealExtrasChecksOf,
  mealExtrasDoneText,
  mealExtrasNamesText,
  mealExtrasRowsOf,
  mealExtrasSubmitLabel,
} from './extrasReview.js';

const day: MealExtrasPendingDayType = {
  date: '2026-12-23',
  meals: [
    { id: 'lunch', slot: 'lunch', names: ['김치찌개', '공기밥'] },
    { id: 'dinner', slot: 'dinner', names: ['된장국', '공기밥', '계란말이', '김', '멸치볶음'] },
  ],
  dayKinds: ['dairy', 'fruit'],
  dayEntryId: 'dinner',
};

describe('지난 기록에 한꺼번에 답하기', () => {
  it('끼니마다 반찬 칸, 그다음 그날 우유·과일 칸 — 우유·과일은 그날 마지막 끼니에 남긴다', () => {
    const checks = mealExtrasChecksOf(day);
    expect(checks.map((c) => [c.key, c.kind, c.entryId, c.label, c.detail])).toEqual([
      ['side|lunch', 'side', 'lunch', '점심 반찬 없음', '김치찌개·공기밥'],
      ['side|dinner', 'side', 'dinner', '저녁 반찬 없음', '된장국·공기밥·계란말이 외 2'],
      ['dairy|2026-12-23', 'dairy', 'dinner', '우유·유제품 없음', null],
      ['fruit|2026-12-23', 'fruit', 'dinner', '과일 없음', null],
    ]);
    // 우유·과일 답을 남길 기록이 없으면(서버가 dayKinds 를 비웠을 때와 같게) 그 칸은 없다.
    expect(mealExtrasChecksOf({ ...day, dayEntryId: null }).map((c) => c.kind)).toEqual(['side', 'side']);
  });

  it('화면 줄 — 반찬은 끼니마다, 우유·과일은 한 줄(먹은 것 넣기도 하나)', () => {
    const rows = mealExtrasRowsOf(mealExtrasChecksOf(day));
    expect(rows.map((r) => [r.key, r.entryId, r.subject, r.checks.length])).toEqual([
      ['side|lunch', 'lunch', '점심 반찬', 1],
      ['side|dinner', 'dinner', '저녁 반찬', 1],
      ['day|2026-12-23', 'dinner', '우유·유제품·과일', 2],
    ]);
    expect(mealExtrasRowsOf(mealExtrasChecksOf({ ...day, meals: [], dayKinds: ['fruit'] })).map((r) => r.subject)).toEqual([
      '과일',
    ]);
  });

  it('보낼 답은 같은 기록끼리 묶는다(고른 차례)', () => {
    const checks = mealExtrasChecksOf(day);
    expect(mealExtrasAnswersOf(checks)).toEqual([
      { entryId: 'lunch', kinds: ['side'] },
      { entryId: 'dinner', kinds: ['side', 'dairy', 'fruit'] },
    ]);
    // 체크를 푼 칸은 빠진다.
    expect(mealExtrasAnswersOf(checks.filter((c) => c.kind !== 'side'))).toEqual([
      { entryId: 'dinner', kinds: ['dairy', 'fruit'] },
    ]);
  });

  it('글 — 이름 셋까지, 보내기 단추, 보낸 뒤 한 줄(충분해지면 판정이 바뀐다고)', () => {
    expect(mealExtrasNamesText(['비빔밥'])).toBe('비빔밥');
    expect(mealExtrasNamesText(['a', 'b', 'c', 'd'])).toBe('a·b·c 외 1');
    expect(mealExtrasSubmitLabel(12, 5)).toBe('선택한 12개를 ‘없음’으로 남기기 (5일)');
    expect(mealExtrasDoneText({ count: 8, days: 3 }, { analyzedDays: 10, extrasKnownDays: 4, neededDays: 7 })).toBe(
      '3일에 ‘없음’ 8개를 남겼어요. 3일 더 답하면 부족인지 더 정확하게 볼 수 있어요.',
    );
    expect(mealExtrasDoneText({ count: 8, days: 3 }, { analyzedDays: 10, extrasKnownDays: 7, neededDays: 7 })).toBe(
      '3일에 ‘없음’ 8개를 남겼어요. 이제 반찬·우유·과일까지 아는 날이 충분해 기록한 그대로 판정해요.',
    );
  });
});
