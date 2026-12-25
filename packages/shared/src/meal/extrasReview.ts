import type { MealExtraKindType, MealExtrasAnswerType, MealExtrasPendingDayType } from '@repo/api-contract';
import { MEAL_SLOT_LABEL } from '@repo/utils';

// 지난 기록에 한꺼번에 답하기(웹·앱 공통, 2026-12-25) — 영양 탭이 '기록상 부족'을 단정하지 않을 때, 곁들인 것을 다 모르는 지난날을
// 모아 반찬·우유·과일 '없음'을 한 번에 남긴다. 빠진 날 정리처럼 모두 체크해 두고 먹은 것만 풀어 한 번에 보낸다(고르는 것이 곧
// 확인이라 확인창은 없고, 보낸 뒤 방금 남긴 답만 되돌린다). 먹은 것은 '먹은 것 넣기'로 그 기록을 열어 넣는다 — 그래야 영양소에
// 들어간다. 어느 날·무엇을 묻는지는 서버(GET /meals/extras/pending)가 영양소 점검과 같은 셈으로 고른다. 상태는
// hooks/useMealExtrasReview.ts, 화면은 플랫폼마다 따로.

/** 체크 한 칸 — 끼니의 반찬, 또는 그날 우유·과일. */
export interface MealExtrasCheck {
  /** 체크 상태 키 — 다시 받아도 같은 칸이면 같다(반찬은 기록, 우유·과일은 날짜). */
  key: string;
  date: string;
  kind: MealExtraKindType;
  /** 답을 남길 기록 — 반찬은 그 끼니, 우유·과일은 그날 마지막 끼니. '먹은 것 넣기'도 이 기록을 연다. */
  entryId: string;
  /** 무엇을 묻는지 — "점심 반찬" · "우유·유제품" · "과일". */
  subject: string;
  /** 체크 글자 — "점심 반찬 없음". */
  label: string;
  /** 반찬 칸의 끼니 음식 — "김치찌개·공기밥"(어느 끼니인지 알아보게). */
  detail: string | null;
}

// 요거트·치즈도 우유 물음의 답이다(@repo/utils mealExtraKindOf) — 기록 화면의 물음("우유·유제품이 있나요?")과 같은 말.
const DAY_KIND_SUBJECT: Record<Exclude<MealExtraKindType, 'side'>, string> = {
  dairy: '우유·유제품',
  fruit: '과일',
};

const NAMES_SHOWN = 3;

/** 끼니 음식 이름 — 셋까지, 넘으면 "외 N". */
export const mealExtrasNamesText = (names: readonly string[]): string =>
  names.length > NAMES_SHOWN
    ? `${names.slice(0, NAMES_SHOWN).join('·')} 외 ${names.length - NAMES_SHOWN}`
    : names.join('·');

/** 그날의 체크 칸 — 반찬을 모르는 끼니마다 하나(먹은 차례), 그다음 모르는 우유·과일. */
export const mealExtrasChecksOf = (day: MealExtrasPendingDayType): MealExtrasCheck[] => {
  const meals: MealExtrasCheck[] = day.meals.map((meal) => {
    const subject = `${MEAL_SLOT_LABEL[meal.slot]} 반찬`;
    return {
      key: `side|${meal.id}`,
      date: day.date,
      kind: 'side',
      entryId: meal.id,
      subject,
      label: `${subject} 없음`,
      detail: meal.names.length > 0 ? mealExtrasNamesText(meal.names) : null,
    };
  });
  const dayEntryId = day.dayEntryId;
  if (dayEntryId === null) return meals;
  return [
    ...meals,
    ...day.dayKinds.flatMap((kind): MealExtrasCheck[] => {
      if (kind === 'side') return [];
      const subject = DAY_KIND_SUBJECT[kind];
      return [
        { key: `${kind}|${day.date}`, date: day.date, kind, entryId: dayEntryId, subject, label: `${subject} 없음`, detail: null },
      ];
    }),
  ];
};

/** 그날 칸을 화면 줄로 — 반찬은 끼니마다 한 줄, 우유·과일은 한 줄에 함께(같은 기록에 남고 '먹은 것 넣기'도 하나). */
export const mealExtrasRowsOf = (
  checks: readonly MealExtrasCheck[],
): Array<{ key: string; entryId: string; subject: string; checks: MealExtrasCheck[] }> => {
  const day = checks.filter((check) => check.kind !== 'side');
  return [
    ...checks
      .filter((check) => check.kind === 'side')
      .map((check) => ({ key: check.key, entryId: check.entryId, subject: check.subject, checks: [check] })),
    ...(day[0]
      ? [{ key: `day|${day[0].date}`, entryId: day[0].entryId, subject: day.map((c) => c.subject).join('·'), checks: day }]
      : []),
  ];
};

/** 보낼 답 — 같은 기록에 남길 것끼리 묶는다(고른 차례). */
export const mealExtrasAnswersOf = (checks: readonly MealExtrasCheck[]): MealExtrasAnswerType[] => {
  const byEntry = new Map<string, MealExtraKindType[]>();
  for (const check of checks) byEntry.set(check.entryId, [...(byEntry.get(check.entryId) ?? []), check.kind]);
  return [...byEntry].map(([entryId, kinds]) => ({ entryId, kinds }));
};

/** 머리 — 뒤에 답할 날 수("5일")를 굵게 붙인다. 다 답하면 MEAL_EXTRAS_REVIEW_ALL_DONE. */
export const MEAL_EXTRAS_REVIEW_HEAD = '반찬·우유·과일을 아직 모르는 지난날';
export const MEAL_EXTRAS_REVIEW_ALL_DONE = '지난날은 모두 답했어요.';

export const MEAL_EXTRAS_REVIEW_OPEN_LABEL = '한꺼번에 답하기';

export const MEAL_EXTRAS_REVIEW_HINT =
  '먹은 것은 체크를 풀고 ‘먹은 것 넣기’로 그 기록에 넣어 주세요. 기억나지 않는 날은 그날 체크를 모두 풀어 두세요.';

export const MEAL_EXTRAS_REVIEW_ADD_LABEL = '먹은 것 넣기';

export const MEAL_EXTRAS_REVIEW_ERROR = '답을 남기지 못했어요. 다시 눌러 주세요.';

/** 보내기 단추 — "선택한 12개를 ‘없음’으로 남기기 (5일)". */
export const mealExtrasSubmitLabel = (count: number, days: number): string =>
  `선택한 ${count}개를 ‘없음’으로 남기기 (${days}일)`;

/**
 * 보낸 뒤 한 줄 — 몇 날에 몇 개를 남겼는지, 그래서 판정이 어떻게 되는지. 곁들인 것까지 아는 날이 충분해지면(영양소 점검과 같은 셈)
 * '기록상'을 떼고 판정한다.
 */
export const mealExtrasDoneText = (
  done: { count: number; days: number },
  progress: { extrasKnownDays: number; neededDays: number; analyzedDays: number },
): string => {
  const head = `${done.days}일에 ‘없음’ ${done.count}개를 남겼어요.`;
  if (progress.analyzedDays > 0 && progress.extrasKnownDays >= progress.neededDays) {
    return `${head} 이제 반찬·우유·과일까지 아는 날이 충분해 기록한 그대로 판정해요.`;
  }
  const left = progress.neededDays - progress.extrasKnownDays;
  return `${head} ${left}일 더 답하면 부족인지 더 정확하게 볼 수 있어요.`;
};
