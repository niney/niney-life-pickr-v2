import type { PrismaClient } from '@prisma/client';
import type {
  MealExtraKindType,
  MealExtrasAnswerType,
  MealExtrasBatchResultType,
  MealExtrasPendingDayType,
  MealExtrasPendingResultType,
  MealSlotType,
} from '@repo/api-contract';
import {
  MEAL_DAY_EXTRA_KINDS,
  MEAL_EXTRA_KINDS,
  isCountedMealDay,
  isMealSideKnown,
  knownDayExtras,
  mealExtrasDaysNeeded,
  type MealExtrasEntry,
} from '@repo/utils';
import { shiftDate } from '../meal-recommendation/meal-pattern.service.js';
import { extrasKnownDates, parseNoExtras, storedNoExtras } from './meal-extras.js';
import { mealMutationBarrier } from './meal-mutation-barrier.js';
import { skippedByDate } from './meal-skip.service.js';

// 지난 기록에 한꺼번에 답하기(2026-12-25) — 같이 먹은 것은 기록할 때 한 번 묻지만, 그 물음이 생기기 전 기록과 그냥 저장한 기록은
// 답이 없어 영양 탭이 '기록상 부족'에 머문다(곁들인 것까지 아는 날이 평균에 넣은 날의 70% 를 넘어야 풀린다). 그런 날을 모아 보여 주고
// '없음'을 한 번에 남긴다. 날을 고르는 셈은 영양소 점검(analyzeMealNutrition)과 같고, 무엇을 묻는지는 @repo/utils mealExtras.
// 쓰기는 식단 쓰기 장벽 안의 한 트랜잭션 — 기록 수정(PATCH)과 같은 규칙으로, 그 종류의 음식이 든 기록에는 '없음'이 남지 않는다.

const ITEM_SELECT = { name: true, dishType: true, mainIngredient: true, isMain: true, source: true } as const;

type PendingRow = {
  id: string;
  eatenDate: string;
  slot: string;
  noExtrasJson: string | null;
  items: Array<{
    name: string;
    dishType: string | null;
    mainIngredient: string | null;
    isMain: boolean;
    source: string;
  }>;
};

const asEntry = (row: PendingRow): MealExtrasEntry => ({ items: row.items, noExtras: parseNoExtras(row.noExtrasJson) });

/** 그날(먹은 시각 순 기록) 아직 모르는 것 — 반찬을 모르는 끼니와 우유·과일. 다 알면 null. */
export const pendingExtrasOfDay = (date: string, rows: readonly PendingRow[]): MealExtrasPendingDayType | null => {
  const meals = rows
    .filter((row) => !isMealSideKnown(asEntry(row)))
    .map((row) => ({ id: row.id, slot: row.slot as MealSlotType, names: row.items.map((it) => it.name) }));
  const known = knownDayExtras(rows.map(asEntry));
  const dayKinds = MEAL_DAY_EXTRA_KINDS.filter((kind) => !known.includes(kind));
  if (meals.length === 0 && dayKinds.length === 0) return null;
  // 우유·과일 답은 그날 마지막 끼니에(음식이 든 기록이 먼저 — 고치기로 열었을 때 빈 기록이 열리지 않게).
  const last = [...rows].reverse().find((row) => row.items.length > 0) ?? rows.at(-1);
  return { date, meals, dayKinds, dayEntryId: dayKinds.length > 0 ? (last?.id ?? null) : null };
};

export class MealExtrasService {
  constructor(private readonly prisma: PrismaClient) {}

  /** 최근 days 일(오늘까지) 가운데 평균에 넣은 지난날에서 곁들인 것을 다 모르는 날 — 최근 날부터. 셈은 영양소 점검과 같다. */
  async pending(userId: string, today: string, days: number): Promise<MealExtrasPendingResultType> {
    const from = shiftDate(today, -(days - 1));
    const [entries, skips] = await Promise.all([
      this.prisma.mealEntry.findMany({
        where: { userId, eatenDate: { gte: from, lte: today } },
        orderBy: [{ eatenAt: 'asc' }, { id: 'asc' }],
        select: {
          id: true,
          eatenDate: true,
          slot: true,
          noExtrasJson: true,
          items: { select: ITEM_SELECT, orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }] },
        },
      }),
      this.prisma.mealSkip.findMany({
        where: { userId, date: { gte: from, lte: today } },
        select: { date: true, slot: true },
      }),
    ]);
    const byDate = new Map<string, PendingRow[]>();
    for (const e of entries) byDate.set(e.eatenDate, [...(byDate.get(e.eatenDate) ?? []), e]);
    const skipped = skippedByDate(skips, entries);
    // 평균에 넣는 날 — 음식이 든 기록으로 센다(영양소 점검이 음식 줄에서 날을 세는 것과 같게).
    const analyzed = [...byDate]
      .filter(([date, rows]) => isCountedMealDay(rows.filter((r) => r.items.length > 0).length, skipped.get(date) ?? 0))
      .map(([date]) => date);
    const known = extrasKnownDates(entries);
    return {
      from,
      to: today,
      analyzedDays: analyzed.length,
      extrasKnownDays: analyzed.filter((date) => known.has(date)).length,
      neededDays: mealExtrasDaysNeeded(analyzed.length),
      days: analyzed
        .filter((date) => date < today && !known.has(date))
        .sort((a, b) => b.localeCompare(a))
        .flatMap((date) => pendingExtrasOfDay(date, byDate.get(date) ?? []) ?? []),
    };
  }

  /**
   * '없음' 답을 여러 기록에 한 번에 — clear 를 먼저 빼고 set 을 더한다. 내 기록이 아닌 id 는 건너뛰고, 그 종류의 음식이 든 기록에는
   * 답이 남지 않는다(기록 수정과 같은 규칙). 한 트랜잭션이고, 되돌리기용으로 이번에 새로 남은 답만 돌려준다.
   */
  async batch(
    userId: string,
    input: { set?: readonly MealExtrasAnswerType[]; clear?: readonly MealExtrasAnswerType[] },
  ): Promise<MealExtrasBatchResultType> {
    const merge = (list: readonly MealExtrasAnswerType[] = []): Map<string, Set<MealExtraKindType>> => {
      const out = new Map<string, Set<MealExtraKindType>>();
      for (const a of list) out.set(a.entryId, new Set([...(out.get(a.entryId) ?? []), ...a.kinds]));
      return out;
    };
    const set = merge(input.set);
    const clear = merge(input.clear);
    const ids = [...new Set([...set.keys(), ...clear.keys()])];
    if (ids.length === 0) return { added: [], cleared: 0 };
    return mealMutationBarrier.runExclusive(userId, () =>
      this.prisma.$transaction(async (tx) => {
        const rows = await tx.mealEntry.findMany({
          where: { userId, id: { in: ids } },
          select: {
            id: true,
            noExtrasJson: true,
            items: { select: { name: true, dishType: true, mainIngredient: true, isMain: true } },
          },
        });
        const byId = new Map(rows.map((r) => [r.id, r]));
        const added: MealExtrasAnswerType[] = [];
        let cleared = 0;
        // 보낸 차례대로 — 되돌리기 목록이 화면의 차례와 같게.
        for (const id of ids) {
          const row = byId.get(id);
          if (!row) continue;
          const before = parseNoExtras(row.noExtrasJson);
          const drop = clear.get(id);
          const kept = drop ? before.filter((kind) => !drop.has(kind)) : before;
          if (kept.length < before.length) cleared += 1;
          const want = set.get(id);
          const answers = want ? MEAL_EXTRA_KINDS.filter((kind) => kept.includes(kind) || want.has(kind)) : kept;
          const json = storedNoExtras(answers, row.items);
          const fresh = parseNoExtras(json).filter((kind) => !kept.includes(kind));
          if (fresh.length > 0) added.push({ entryId: id, kinds: fresh });
          if (json !== row.noExtrasJson) {
            await tx.mealEntry.update({ where: { id }, data: { noExtrasJson: json } });
          }
        }
        return { added, cleared };
      }),
    );
  }
}
