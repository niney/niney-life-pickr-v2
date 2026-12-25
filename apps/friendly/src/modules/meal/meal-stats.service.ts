import type { PrismaClient } from '@prisma/client';
import type { MealStatsResultType } from '@repo/api-contract';
import {
  FOOD_CUISINE_LABEL,
  FOOD_DISH_TYPE_LABEL,
  FOOD_MAIN_INGREDIENT_LABEL,
  MEAL_SLOT_LABEL,
  MEAL_SLOT_ORDER,
  MEAL_TYPE_LABEL,
  dateKeyRange,
  daysBetween,
  isCountedMealDay,
  type FoodCuisine,
  type FoodDishType,
  type FoodMainIngredient,
  type MealSlot,
  type MealType,
} from '@repo/utils';
import { parseMealRecommendationFeedback } from '../meal-recommendation/meal-recommendation.feedback.js';
import { mealItemClass } from './meal-item-class.js';
import { skippedByDate } from './meal-skip.service.js';
import { computeWeeklyMealInsights } from './meal-stats.insights.js';

// 기간 통계 — 집계 로직은 순수 함수(computeMealStats)로 두고 서비스는 조회만 한다.
// "겹침(repeatRate)"·"연속(streakDays)"은 추천의 variety 가중치와 같은 정의를 쓴다.

export interface StatEntryRow {
  eatenDate: string;
  slot: string;
  mealType: string | null;
  items: {
    name: string;
    nameNorm: string;
    dishType: string | null;
    mainIngredient: string | null;
    cuisine: string | null;
    isMain: boolean;
    // 저장 시점 영양 스냅샷(양 배수 반영). 카탈로그에 값이 없던 항목은 null 이라 합계에서 빠진다.
    kcal?: number | null;
    proteinG?: number | null;
    sodiumMg?: number | null;
    nutritionBasis?: string | null;
  }[];
}

export interface RecommendationStatRow {
  feedbackJson: string | null;
  targetDate?: string;
  events?: { kind: string }[];
}

const TOP_FOODS_LIMIT = 10;
// '자주 먹은 음식'에 드는 횟수 — 한 번 먹은 것까지 내면 1주 화면이 모두 1회짜리로 찬다.
const TOP_FOODS_MIN_COUNT = 2;
// 연속 기록을 거슬러 세는 한도(일).
const STREAK_MAX_DAYS = 400;
// 같은 음식을 며칠 안에 다시 먹으면 "겹침"으로 볼지.
export const REPEAT_WINDOW_DAYS = 7;

const bucket = <K extends string>(
  counts: Map<string, number>,
  label: (k: string) => string,
  order?: Record<K, number>,
): { key: string; label: string; count: number }[] => {
  const arr = [...counts.entries()].map(([key, count]) => ({ key, label: label(key), count }));
  if (order) {
    return arr.sort(
      (a, b) => (order[a.key as K] ?? 99) - (order[b.key as K] ?? 99) || b.count - a.count,
    );
  }
  return arr.sort((a, b) => b.count - a.count || a.key.localeCompare(b.key));
};

const labelOf = <T extends string>(map: Record<T, string>, key: string): string =>
  (map as Record<string, string>)[key] ?? '미분류';

export const computeMealStats = (
  rows: StatEntryRow[],
  from: string,
  to: string,
  today: string,
  recommendationRows: RecommendationStatRow[] = [],
  // 끼니 '안 먹음' 표시 — 하루 평균에 넣을 날을 고를 때 기록과 함께 센다.
  skips: ReadonlyArray<{ date: string; slot: string }> = [],
  // 기간 밖까지의 기록한 날 — 연속은 고른 기간(1주·1달)과 상관없이 센다. 없으면 기간 안에서만.
  recordedDates: Iterable<string> = [],
): MealStatsResultType => {
  const days = dateKeyRange(from, to);
  const bySlot = new Map<string, number>();
  const byDishType = new Map<string, number>();
  const byIngredient = new Map<string, number>();
  const byCuisine = new Map<string, number>();
  const byMealType = new Map<string, number>();
  const byDate = new Map<string, number>();
  // 음식별 먹은 날짜(중복 없이, 오름차순 — 겹침용)와 먹은 끼니 수(자주 먹은 음식).
  const foodDates = new Map<string, { name: string; dates: string[]; meals: number }>();

  let itemCount = 0;
  for (const row of rows) {
    bySlot.set(row.slot, (bySlot.get(row.slot) ?? 0) + 1);
    byDate.set(row.eatenDate, (byDate.get(row.eatenDate) ?? 0) + 1);
    if (row.mealType) byMealType.set(row.mealType, (byMealType.get(row.mealType) ?? 0) + 1);
    // 분포는 끼니 단위 — 한 끼에 같은 분류의 주식이 둘(오징어튀김+치킨)이어도 한 끼다. 막대 이름이 '끼니 수'인데 주식 항목을
    // 세어, 한눈에의 '튀김 9끼'와 막대의 10이 어긋났다(2026-12-25).
    const inMeal = { dish: new Set<string>(), ingredient: new Set<string>(), cuisine: new Set<string>(), foods: new Set<string>() };
    for (const item of row.items) {
      itemCount += 1;
      // 분포는 "주식"만 — 반찬까지 넣으면 김치·나물이 모든 축을 지배한다.
      if (!item.isMain) continue;
      const cls = mealItemClass(item);
      inMeal.dish.add(cls.dishType ?? 'unknown');
      inMeal.ingredient.add(cls.mainIngredient ?? 'unknown');
      inMeal.cuisine.add(cls.cuisine ?? 'unknown');
      const key = item.nameNorm || item.name;
      let f = foodDates.get(key);
      if (!f) {
        f = { name: item.name, dates: [], meals: 0 };
        foodDates.set(key, f);
      }
      if (!f.dates.includes(row.eatenDate)) f.dates.push(row.eatenDate);
      if (!inMeal.foods.has(key)) {
        inMeal.foods.add(key);
        f.meals += 1;
      }
    }
    for (const [counts, keys] of [
      [byDishType, inMeal.dish],
      [byIngredient, inMeal.ingredient],
      [byCuisine, inMeal.cuisine],
    ] as const) {
      for (const key of keys) counts.set(key, (counts.get(key) ?? 0) + 1);
    }
  }

  // 겹침: 같은 음식을 REPEAT_WINDOW_DAYS 안에 다시 먹은 "재등장" 횟수 / 전체 주식 등장 횟수.
  let repeats = 0;
  let occurrences = 0;
  const topFoods: { name: string; count: number; lastEatenDate: string }[] = [];
  for (const f of foodDates.values()) {
    const dates = [...f.dates].sort();
    occurrences += dates.length;
    for (let i = 1; i < dates.length; i += 1) {
      const gap = daysBetween(dates[i - 1]!, dates[i]!);
      if (gap !== null && gap <= REPEAT_WINDOW_DAYS) repeats += 1;
    }
    // 횟수는 먹은 끼니 수 — 같은 날 점심·저녁에 먹었으면 둘(전에는 먹은 날 수라 한눈에의 '치킨 10번'이 여기선 9회였다).
    if (f.meals >= TOP_FOODS_MIN_COUNT) {
      topFoods.push({ name: f.name, count: f.meals, lastEatenDate: dates[dates.length - 1]! });
    }
  }
  topFoods.sort((a, b) => b.count - a.count || b.lastEatenDate.localeCompare(a.lastEatenDate));

  // 연속 기록 일수 — 오늘부터 거꾸로 기록이 있는 날을 센다. 오늘 아직 기록이 없으면 어제부터 세어 "어제까지 N일 연속"을
  // 보여 준다(0 으로 떨어뜨리지 않는다). 기간 안에서만 세면 같은 날 1주 화면은 6일, 1달 화면은 14일이 된다(2026-12-22).
  const everRecorded = new Set([...byDate.keys(), ...recordedDates]);
  const anchor = everRecorded.has(today) ? today : shiftDate(today, -1);
  let streak = 0;
  let cursor = anchor;
  while (cursor && everRecorded.has(cursor) && streak < STREAK_MAX_DAYS) {
    streak += 1;
    cursor = shiftDate(cursor, -1);
  }

  // 영양 — 값이 있는 항목만 더한다. 그래서 합계는 실제보다 **적게** 나오고, coverage 로 그
  // 사실을 함께 내려보낸다(UI 가 "78% 반영"이라고 밝힌다). 하루 평균은 기간 전체가 아니라 **두 끼 이상 기록한 날**의
  // 기록만 그 날 수로 나눈다 — 안 적은 날은 안 먹은 날이 아니고, 한 끼만 적은 날이 섞이면 평균이 낮아 보인다. 영양 탭의
  // 영양소 점검·통계의 영양 표와 같은 셈이라 세 곳의 '하루 평균 열량'이 같은 기간이면 같다(2026-11-08, 예전엔 기록한 모든 날).
  // 한 끼만 적은 날도 남은 끼니를 모두 '안 먹음'으로 표시했으면 그날 먹은 전부라 넣는다(@repo/utils isCountedMealDay).
  // 정보 비율(coverage·주식 근거)은 기간의 모든 기록으로 본다.
  const skipped = skippedByDate(skips, rows);
  const averagedDays = new Set(
    [...byDate].filter(([date, entries]) => isCountedMealDay(entries, skipped.get(date) ?? 0)).map(([date]) => date),
  );
  let sumKcal = 0;
  let sumProtein = 0;
  let sumSodium = 0;
  let itemsWithNutrition = 0;
  let itemsDirect = 0;
  let itemsEstimated = 0;
  let mainItems = 0;
  let mainItemsWithNutrition = 0;
  for (const row of rows) {
    const averaged = averagedDays.has(row.eatenDate);
    for (const item of row.items) {
      if (item.isMain) mainItems += 1;
      if (item.kcal === null || item.kcal === undefined) continue;
      itemsWithNutrition += 1;
      if (item.isMain) mainItemsWithNutrition += 1;
      // 추정 = 같은 계열에서 빌린 값 + 통상 1인분 중량으로 환산한 값.
      if (item.nutritionBasis === 'donor_estimate' || item.nutritionBasis === 'typical_portion') {
        itemsEstimated += 1;
      }
      else itemsDirect += 1;
      if (!averaged) continue;
      sumKcal += item.kcal;
      sumProtein += item.proteinG ?? 0;
      sumSodium += item.sodiumMg ?? 0;
    }
  }
  const nutritionDays = averagedDays.size;
  const mainItemCoverage = mainItems === 0 ? 0 : mainItemsWithNutrition / mainItems;
  const averageReliable = itemsWithNutrition > 0 && mainItemCoverage >= 0.6;
  const perDay = (total: number): number | null =>
    !averageReliable || nutritionDays === 0 ? null : Math.round((total / nutritionDays) * 10) / 10;

  // 주간 관찰의 끝 날 — 오늘 아직 기록이 없으면 어제까지로 본다(연속 일수와 같은 처리). 오늘을 넣으면 하루가 덜 찬 주와
  // 꽉 찬 주를 견줘, 29일 연속 기록 중인데도 자정 직후마다 "기록 빈도가 줄었어요"가 떴다(2026-11-27 실제 계정: 6일 대 7일,
  // 끼니 수는 9 대 9).
  const yesterday = shiftDate(today, -1);
  const insightTo = to === today && !byDate.has(today) && yesterday >= from ? yesterday : to;

  let chosenCount = 0;
  let loggedCount = 0;
  let ratedCount = 0;
  let shownCount = 0;
  let dismissedCount = 0;
  let candidateRatedCount = 0;
  for (const row of recommendationRows) {
    if (row.events?.some((event) => event.kind === 'shown')) shownCount += 1;
    if (row.events?.some((event) => event.kind === 'dismissed')) dismissedCount += 1;
    candidateRatedCount += row.events?.filter((event) => event.kind === 'candidate_rated').length ?? 0;
    const feedback = parseMealRecommendationFeedback(row.feedbackJson);
    if (!feedback) continue;
    if (feedback.pickedName) chosenCount += 1;
    if (feedback.eatenEntryId) loggedCount += 1;
    if (feedback.rating !== null) ratedCount += 1;
  }
  const acceptanceRate =
    chosenCount > 0 ? Math.min(1, Math.round((loggedCount / chosenCount) * 1000) / 1000) : 0;

  return {
    from,
    to,
    entryCount: rows.length,
    itemCount,
    nutrition: {
      avgKcalPerDay: perDay(sumKcal),
      avgProteinGPerDay: perDay(sumProtein),
      avgSodiumMgPerDay: perDay(sumSodium),
      coverage: itemCount === 0 ? 0 : Math.round((itemsWithNutrition / itemCount) * 100) / 100,
      mainItemCoverage: Math.round(mainItemCoverage * 100) / 100,
      directCoverage: itemCount === 0 ? 0 : Math.round((itemsDirect / itemCount) * 100) / 100,
      estimatedCoverage: itemCount === 0 ? 0 : Math.round((itemsEstimated / itemCount) * 100) / 100,
      averageReliable,
      itemsWithNutrition,
      itemsDirect,
      itemsEstimated,
    },
    recommendation: {
      chosenCount,
      loggedCount,
      ratedCount,
      acceptanceRate,
      shownCount,
      dismissedCount,
      candidateRatedCount,
      pickRate: shownCount > 0 ? Math.min(1, Math.round((chosenCount / shownCount) * 1000) / 1000) : 0,
      loggedFromShownRate:
        shownCount > 0 ? Math.min(1, Math.round((loggedCount / shownCount) * 1000) / 1000) : 0,
    },
    insights: computeWeeklyMealInsights(rows, from, insightTo, recommendationRows),
    recordedDays: byDate.size,
    totalDays: days.length,
    bySlot: bucket<MealSlot>(bySlot, (k) => labelOf(MEAL_SLOT_LABEL, k), MEAL_SLOT_ORDER),
    byDishType: bucket<FoodDishType>(byDishType, (k) => labelOf(FOOD_DISH_TYPE_LABEL, k)),
    byMainIngredient: bucket<FoodMainIngredient>(byIngredient, (k) => labelOf(FOOD_MAIN_INGREDIENT_LABEL, k)),
    byCuisine: bucket<FoodCuisine>(byCuisine, (k) => labelOf(FOOD_CUISINE_LABEL, k)),
    byMealType: bucket<MealType>(byMealType, (k) => labelOf(MEAL_TYPE_LABEL, k)),
    topFoods: topFoods.slice(0, TOP_FOODS_LIMIT),
    repeatRate: occurrences > 0 ? Math.round((repeats / occurrences) * 1000) / 1000 : 0,
    streakDays: streak,
    byDate: days.map((date) => ({ date, count: byDate.get(date) ?? 0 })),
  };
};

// 'YYYY-MM-DD' 를 days 만큼 이동. 잘못된 형식이면 빈 문자열(호출부 루프가 멈춘다).
const shiftDate = (key: string, days: number): string => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key);
  if (!m) return '';
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  d.setDate(d.getDate() + days);
  const y = d.getFullYear();
  const mo = `${d.getMonth() + 1}`.padStart(2, '0');
  const da = `${d.getDate()}`.padStart(2, '0');
  return `${y}-${mo}-${da}`;
};

export class MealStatsService {
  constructor(private readonly prisma: PrismaClient) {}

  async load(userId: string, from: string, to: string): Promise<StatEntryRow[]> {
    const rows = await this.prisma.mealEntry.findMany({
      where: { userId, eatenDate: { gte: from, lte: to } },
      select: {
        eatenDate: true,
        slot: true,
        mealType: true,
        items: {
          select: {
            name: true,
            nameNorm: true,
            dishType: true,
            mainIngredient: true,
            cuisine: true,
            isMain: true,
            kcal: true,
            proteinG: true,
            sodiumMg: true,
            nutritionBasis: true,
          },
        },
      },
      orderBy: { eatenAt: 'asc' },
    });
    return rows;
  }

  async stats(userId: string, from: string, to: string, today: string): Promise<MealStatsResultType> {
    const [rows, recommendationRows, skips, recorded] = await Promise.all([
      this.load(userId, from, to),
      this.prisma.mealRecommendation.findMany({
        // 노출·닫기 이벤트는 legacy feedbackJson 없이도 존재한다. feedback 행만 읽으면
        // funnel의 분모(shown)가 빠져 pick/logged 비율이 부풀려진다.
        where: { userId, targetDate: { gte: from, lte: to } },
        select: { feedbackJson: true, targetDate: true, events: { select: { kind: true } } },
      }),
      this.prisma.mealSkip.findMany({
        where: { userId, date: { gte: from, lte: to } },
        select: { date: true, slot: true },
      }),
      this.prisma.mealEntry.groupBy({
        by: ['eatenDate'],
        where: { userId, eatenDate: { gte: shiftDate(today, -STREAK_MAX_DAYS), lte: today } },
      }),
    ]);
    return computeMealStats(rows, from, to, today, recommendationRows, skips, recorded.map((r) => r.eatenDate));
  }
}
