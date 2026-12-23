import type { MealEntryType, MealSkipSlotType, MealSlotType } from '@repo/api-contract';
import { mealItemLabels, summarizeMealNutrition } from '@repo/utils';

// 식단 홈의 '오늘 먹은 것' — 끼니 칸 넷과 오늘 열량. 웹 식단 홈과 앱(홈 카드·기록 탭)이 같은 셈을 쓴다.

/** 오늘 칸 — 야식은 간식 칸에 함께 둔다. */
export const MEAL_TODAY_SLOTS = ['breakfast', 'lunch', 'dinner', 'snack'] as const satisfies readonly MealSlotType[];
export type MealTodaySlot = (typeof MEAL_TODAY_SLOTS)[number];

export interface MealTodayTile {
  slot: MealTodaySlot;
  /** 그 칸의 첫 기록 — 누르면 여는 기록. 없으면 빈 칸(누르면 새 기록). */
  entry: MealEntryType | null;
  /** 음식 이름 — '김치찌개, 밥, 김치 외 2'. */
  foods: string;
  /** 아는 열량의 합 — 하나도 모르면 null. */
  kcal: number | null;
  /** '안 먹음'으로 표시한 끼니. */
  skipped: boolean;
}

const MAX_NAMES = 3;

const entriesOf = (entries: readonly MealEntryType[], slot: MealTodaySlot): MealEntryType[] =>
  entries.filter((e) => e.slot === slot || (slot === 'snack' && e.slot === 'late_night'));

export const mealTodayTiles = (
  entries: readonly MealEntryType[],
  skips: readonly MealSkipSlotType[] = [],
): MealTodayTile[] =>
  MEAL_TODAY_SLOTS.map((slot) => {
    const own = entriesOf(entries, slot);
    const items = own.flatMap((e) => e.items);
    // 끼니마다 따로 부른다 — 세트를 풀어 넣은 줄은 그 끼니 안에서만 구성요소 이름을 쓴다.
    const names = own.flatMap((e) => mealItemLabels(e.items));
    return {
      slot,
      entry: items.length > 0 ? (own[0] ?? null) : null,
      foods: names.slice(0, MAX_NAMES).join(', ') + (names.length > MAX_NAMES ? ` 외 ${names.length - MAX_NAMES}` : ''),
      kcal: items.length > 0 ? summarizeMealNutrition(items).kcal : null,
      skipped: own.length === 0 && (skips as readonly string[]).includes(slot),
    };
  });

/** 오늘 먹은 열량과 하루 필요 열량 대비 — 필요량을 모르거나 아는 열량이 없으면 percent 는 null. */
export const mealTodayEnergy = (
  entries: readonly MealEntryType[],
  requirement: number | null | undefined,
): { kcal: number | null; percent: number | null } => {
  const { kcal } = summarizeMealNutrition(entries.flatMap((e) => e.items));
  return { kcal, percent: kcal !== null && requirement ? Math.round((kcal / requirement) * 100) : null };
};
