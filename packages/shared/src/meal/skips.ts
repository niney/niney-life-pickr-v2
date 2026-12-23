import {
  MEAL_SKIPPABLE_SLOTS,
  type MealSkipSlotType,
  type MealSkipType,
  type MealSlotType,
} from '@repo/api-contract';
import { MEAL_SLOT_LABEL, isCountedMealDay, toLocalDateKey } from '@repo/utils';

// 끼니 '안 먹음' — 빈 칸이 '안 적음'인지 '안 먹음'인지 가린다. 한 끼만 적힌 날은 영양 평균에서 빠지는데(나머지를 안 적었을
// 공산이 커서), 남은 끼니를 모두 '안 먹음'으로 표시하면 그날 먹은 전부라 평균에 든다(@repo/utils isCountedMealDay — 서버와 같은
// 규칙, 하나만 표시해서는 안 든다). 그래서 묻는 곳을 '평균에서 빠지는 날'로 좁힌다 — 아침을 늘 거르는 사람에게 매일 묻지 않게.
// 웹(routes/meal/MealSkip.tsx)과 앱(components/meal/MealSkip.tsx)이 같은 판정·문구를 쓴다. 상태가 있는 것은 hooks/useMealSkipDays.ts.

export const MEAL_SKIP_HINT = '남은 끼니를 모두 기록하거나 ‘안 먹음’으로 표시하면 들어가요.';
export const MEAL_SKIP_ALL_LABEL = '남은 끼니 모두 안 먹음';
export const MEAL_SKIP_MARK_ERROR = '표시하지 못했어요. 다시 눌러 주세요.';
export const MEAL_SKIP_CLEAR_ERROR = '취소하지 못했어요. 다시 눌러 주세요.';

/** '안 먹음'으로 표시할 수 있는 끼니인가(아침·점심·저녁) — 간식·야식은 빈칸이 보통이라 묻지 않는다. */
export const isMealSkippableSlot = (slot: MealSlotType): slot is MealSkipSlotType =>
  (MEAL_SKIPPABLE_SLOTS as readonly string[]).includes(slot);

export const mealSkipsOf = (date: string, slots: readonly MealSkipSlotType[]): MealSkipType[] =>
  slots.map((slot) => ({ date, slot }));

export const mealSkipKey = (s: MealSkipType): string => `${s.date}|${s.slot}`;

/** '아침·저녁' — 같은 끼니를 두 번 적었어도 한 번만. */
export const mealSlotsLabel = (slots: readonly MealSlotType[]): string =>
  [...new Set(slots)].map((s) => MEAL_SLOT_LABEL[s]).join('·');

/** 날짜 키에서 n일 앞 — '2026-03-01', 1 → '2026-02-28'. */
export const mealDaysBefore = (key: string, n: number): string => {
  const [y = 1970, m = 1, d = 1] = key.split('-').map(Number);
  return toLocalDateKey(new Date(y, m - 1, d - n));
};

/** 날짜 → 그날의 '안 먹음' 끼니. */
export const mealSkipsByDate = (skips: readonly MealSkipType[]): Map<string, MealSkipSlotType[]> => {
  const out = new Map<string, MealSkipSlotType[]>();
  for (const s of skips) out.set(s.date, [...(out.get(s.date) ?? []), s.slot]);
  return out;
};

export interface MealDaySkipState {
  /** 기록이 없는 끼니에 붙은 '안 먹음'(기록이 이긴다). */
  skipped: MealSkipSlotType[];
  /** 아직 비어 있는 아침·점심·저녁. */
  missing: MealSkipSlotType[];
  /** 하루 평균에 드는 날인가. */
  counted: boolean;
}

/** 그날 상태 — recorded 는 기록한 끼니 칸, meals 는 기록 수(같은 끼니를 둘로 나눠 적으면 둘). */
export const mealDaySkipState = (
  recorded: readonly MealSlotType[],
  skips: readonly MealSkipSlotType[],
  meals: number,
): MealDaySkipState => {
  const has = new Set<string>(recorded);
  const skipped = skips.filter((s) => !has.has(s));
  const missing = MEAL_SKIPPABLE_SLOTS.filter((s) => !has.has(s) && !skipped.includes(s));
  return { skipped, missing, counted: isCountedMealDay(meals, skipped.length) };
};

/** 표시했거나 비어 있는 끼니를 아침·점심·저녁 차례로 — 표시해도 줄 차례가 바뀌지 않게. */
export const mealOpenSkipSlots = (day: {
  skipped: readonly MealSkipSlotType[];
  missing: readonly MealSkipSlotType[];
}): MealSkipSlotType[] =>
  MEAL_SKIPPABLE_SLOTS.filter((s) => day.skipped.includes(s) || day.missing.includes(s));
