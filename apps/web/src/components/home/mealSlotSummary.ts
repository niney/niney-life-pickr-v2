import { mealSlotTimeReached, type MealTodaySlot, type MealTodayTile, type MealUsualTimes } from '@repo/shared';

/**
 * 홈 오늘 식단 한 줄의 끼니 상태(2026-12-27) — done: 기록함 · skipped: '안 먹음' 표시 · due: 비었고 평소 시각이 지남(기록하기)
 * · later: 아직 때가 아님.
 */
export type HomeMealSlotState = 'done' | 'skipped' | 'due' | 'later';

export interface HomeMealSlot {
  slot: MealTodaySlot;
  state: HomeMealSlotState;
}

/**
 * 식단 홈의 오늘 칸(@repo/shared mealTodayTiles)을 한 줄로 — 판정은 식단 홈과 같다: 기록·'안 먹음'은 칸 그대로, 빈 칸의 '평소
 * 시각이 지났나'는 식단 홈이 '안 먹음' 단추를 둘 때 쓰는 mealSlotTimeReached(+ 내 평소 시각). 아침·점심·저녁은 늘, 간식(야식
 * 포함)은 적었을 때만 — 간식은 '안 먹음'도 없고 먹지 않는 날이 보통이라 빈 칸으로 두지 않는다.
 */
export const homeMealSlots = (
  tiles: readonly MealTodayTile[],
  now: Date,
  usual: MealUsualTimes,
): HomeMealSlot[] =>
  tiles
    .filter((tile) => tile.slot !== 'snack' || tile.entry !== null)
    .map((tile) => ({
      slot: tile.slot,
      state: tile.entry
        ? 'done'
        : tile.skipped
          ? 'skipped'
          : mealSlotTimeReached(tile.slot, now, usual)
            ? 'due'
            : 'later',
    }));
