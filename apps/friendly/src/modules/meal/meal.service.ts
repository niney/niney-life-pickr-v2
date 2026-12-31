import type {
  MealEntry as PrismaMealEntry,
  MealItem as PrismaMealItem,
  MealPhoto as PrismaMealPhoto,
  Prisma,
  PrismaClient,
} from '@prisma/client';
import {
  FoodCuisine,
  FoodDishType,
  FoodMainIngredient,
  MEAL_MAX_ENTRIES_PER_DAY,
  MEAL_MAX_ENTRIES_PER_USER,
  MEAL_MAX_ITEMS_PER_ENTRY,
  MealEntrySource,
  MealItemSource,
  MealNutritionBasis,
  MealPortion,
  MealPortionSource,
  MealSlot,
  MealType,
  RecognizedDish,
  sameMealRecipePick,
  type CreateMealEntryInputType,
  type FoodCuisineType,
  type FrequentMealItemsQueryType,
  type FrequentMealItemsResultType,
  type FoodDishTypeType,
  type FoodMainIngredientType,
  type ListMealEntriesQueryType,
  type ListMealEntriesResultType,
  type MealCalendarResultType,
  type MealEntryType,
  type MealExtraKindType,
  type MealExtrasQueryType,
  type MealExtrasResultType,
  type MealItemInputType,
  type MealItemRecipeType,
  type MealItemType,
  type MealTimePresetsResultType,
  type RecentMealItemResultType,
  type MealPhotoType,
  type MealSlotType,
  type UpdateMealEntryInputType,
} from '@repo/api-contract';
import {
  MEAL_SLOTS,
  MEAL_SLOT_DEFAULT_TIME,
  formatTimeOfDay,
  knownDayExtras,
  mealPortionFactor,
  monthRange,
} from '@repo/utils';
import { normalizeTerm } from '../../lib/text.js';
import { FoodService } from '../food/food.service.js';
import type { MenuServingResolver } from '../food/brand-food.js';
import { mealServingNutrition, type MealServingNutrition, type ServingCatalogRow } from '../food/food-serving.js';
import type { MfdsFoodService } from '../food/mfds-food.service.js';
import { isEstimableMenu } from '../food/menu-ask-rules.js';
import type { MealRecipeResolver } from '../meal-story/meal-story.recipe.js';
import type { MealNutritionEstimator } from './meal-nutrition-estimate.js';
import type { FoodNutrientRefService } from '../food/food-nutrient-ref.service.js';
import {
  findMealRecommendationCandidate,
  parseMealRecommendationFeedback,
  parseMealRecommendationItems,
} from '../meal-recommendation/meal-recommendation.feedback.js';
import { mealExtraDefaultNames, parseNoExtras, pickMealExtraChoices, storedNoExtras } from './meal-extras.js';
import {
  FREQUENT_SEARCH_WINDOW_DAYS,
  FREQUENT_WINDOW_DAYS,
  MEAL_QUICK_DEFAULT_NAMES,
  rankFrequentMealItems,
  type FrequentDefault,
  type FrequentOccurrence,
} from './meal-frequent.js';
import { mealItemRecipeToJson, parseMealItemRecipe } from './meal-item-recipe.js';
import { mealMutationBarrier } from './meal-mutation-barrier.js';
import type { MealPhotoFileRef, MealPhotoService } from './meal-photo.service.js';

// 식단 기록 CRUD — 전부 소유자(userId) 스코프. 항목은 저장 시 카탈로그에 매칭해 분류 스냅샷을
// 채운다(FK 없음). 사용자가 이미 고른 값(foodId/dishType…)이 있으면 그대로 존중하고, 없을 때만
// 서버가 matchFood 로 보강한다 — 인식/자동완성에서 이미 붙여 온 값을 덮어쓰지 않기 위해서다.

export class MealServiceError extends Error {
  constructor(
    readonly code: 'not_found' | 'invalid' | 'photo_not_found' | 'limit',
    message: string,
  ) {
    super(message);
    this.name = 'MealServiceError';
  }
}

type EntryWithRelations = PrismaMealEntry & { items: PrismaMealItem[]; photos: PrismaMealPhoto[] };

const enumOrNull = <T extends string>(
  schema: { safeParse: (v: unknown) => { success: boolean; data?: T } },
  v: string | null,
): T | null => {
  if (v === null) return null;
  const r = schema.safeParse(v);
  return r.success ? (r.data as T) : null;
};

// 프리셋을 뽑는 기간과 최소 표본. 1~2건으로 "내 점심은 15시"라고 단정하면 오히려 방해가 된다.
const PRESET_WINDOW_DAYS = 90;
const PRESET_MIN_SAMPLES = 3;
// 빠른 추가 집계의 행 상한 — 90일치 항목이 이보다 많으면 최근 것만 본다.
const FREQUENT_MAX_ROWS = 3000;

const MINUTES_PER_DAY = 1440;
const SEOUL_OFFSET_MINUTES = 9 * 60;

/**
 * UTC Date → Asia/Seoul 기준 자정으로부터의 분. 서버 시간대와 무관하게 계산한다.
 * 한국은 1988년 이후 일광절약시간이 없어 +9시간 산술이 Intl 포매터와 같다 — 행마다
 * toLocaleTimeString 이 ICU 포매터를 새로 만들어 1만 행에 0.4초가 걸리던 것을 없앤다.
 */
export const minutesOfDayInSeoul = (d: Date): number => {
  const minutes = Math.floor(d.getTime() / 60_000) + SEOUL_OFFSET_MINUTES;
  return ((minutes % MINUTES_PER_DAY) + MINUTES_PER_DAY) % MINUTES_PER_DAY;
};

/**
 * 끼니별 대표 시각(중앙값). 표본이 모자라면 null(호출부가 일반값을 쓴다).
 *
 * 평균이 아니라 중앙값인 이유: 어쩌다 새벽 3시에 먹은 한 끼가 평균을 통째로 끌고 간다.
 * 야식은 자정을 걸쳐서(23:30, 00:30) 단순 중앙값이 정오로 튄다 — 그래서 새벽 시각을 +24시로
 * 펴서 계산하고 마지막에 되감는다.
 */
export const medianSlotTime = (slot: string, minutes: number[]): string | null => {
  if (minutes.length < PRESET_MIN_SAMPLES) return null;
  const unwrapped =
    slot === 'late_night' ? minutes.map((m) => (m < 6 * 60 ? m + 1440 : m)) : [...minutes];
  unwrapped.sort((a, b) => a - b);
  const mid =
    unwrapped.length % 2 === 1
      ? unwrapped[(unwrapped.length - 1) / 2]!
      : (unwrapped[unwrapped.length / 2 - 1]! + unwrapped[unwrapped.length / 2]!) / 2;
  return formatTimeOfDay(mid);
};

interface DecodedMealEntryCursor {
  eatenAt: Date;
  // null 은 전환 전 ISO eatenAt 단독 커서다.
  id: string | null;
}

/** eatenAt+id 복합 정렬 키를 클라이언트가 해석하지 않는 base64url 토큰으로 만든다. */
export const encodeMealEntryCursor = (eatenAt: Date, id: string): string =>
  Buffer.from(JSON.stringify({ v: 1, t: eatenAt.toISOString(), i: id }), 'utf8').toString(
    'base64url',
  );

/** 새 opaque 커서와 전환 전 ISO eatenAt 커서를 함께 읽는다. 잘못된 값은 기존처럼 무시한다. */
export const decodeMealEntryCursor = (cursor: string): DecodedMealEntryCursor | null => {
  try {
    const raw: unknown = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
    if (typeof raw === 'object' && raw !== null) {
      const value = raw as { v?: unknown; t?: unknown; i?: unknown };
      if (
        value.v === 1 &&
        typeof value.t === 'string' &&
        typeof value.i === 'string' &&
        value.i.length > 0
      ) {
        const eatenAt = new Date(value.t);
        if (!Number.isNaN(eatenAt.getTime())) return { eatenAt, id: value.i };
      }
    }
  } catch {
    // 아래 ISO 커서 하위 호환 파싱으로 이어진다.
  }

  const legacy = new Date(cursor);
  return Number.isNaN(legacy.getTime()) ? null : { eatenAt: legacy, id: null };
};

const toItem = (r: PrismaMealItem): MealItemType => ({
  id: r.id,
  name: r.name,
  foodId: r.foodId,
  dishType: enumOrNull<FoodDishTypeType>(FoodDishType, r.dishType),
  mainIngredient: enumOrNull<FoodMainIngredientType>(FoodMainIngredient, r.mainIngredient),
  cuisine: enumOrNull<FoodCuisineType>(FoodCuisine, r.cuisine),
  portion: enumOrNull(MealPortion, r.portion),
  servings: r.servings,
  portionSource: enumOrNull(MealPortionSource, r.portionSource),
  isMain: r.isMain,
  confidence: r.confidence,
  recognitionDishId: r.recognitionDishId,
  selectedCandidateRank: r.selectedCandidateRank,
  catalogMatchedBy:
    r.catalogMatchedBy === 'food_id' ||
    r.catalogMatchedBy === 'normalized_name' ||
    r.catalogMatchedBy === 'alias' ||
    r.catalogMatchedBy === 'fuzzy' ||
    r.catalogMatchedBy === 'none'
      ? r.catalogMatchedBy
      : null,
  catalogMatchScore: r.catalogMatchScore,
  source: enumOrNull(MealItemSource, r.source) ?? 'manual',
  sortOrder: r.sortOrder,
  kcal: r.kcal,
  proteinG: r.proteinG,
  sodiumMg: r.sodiumMg,
  nutritionFrom: r.nutritionFrom,
  nutritionBasis: enumOrNull(MealNutritionBasis, r.nutritionBasis) ?? 'missing',
  menuName: r.menuName,
  menuPrice: r.menuPrice,
  recipe: parseMealItemRecipe(r.recipeJson),
});

const toPhoto = (r: PrismaMealPhoto): MealPhotoType => ({
  token: r.token,
  width: r.width,
  height: r.height,
  byteSize: r.byteSize,
  sortOrder: r.sortOrder,
});

const parseRecognition = (json: string | null): MealEntryType['recognition'] => {
  if (!json) return null;
  try {
    const v: unknown = JSON.parse(json);
    if (typeof v !== 'object' || v === null) return null;
    const o = v as { model?: unknown; version?: unknown; dishes?: unknown };
    const model = typeof o.model === 'string' ? o.model.trim() : '';
    const version = o.version;
    const dishes = Array.isArray(o.dishes)
      ? o.dishes
          .flatMap((dish) => {
            const parsed = RecognizedDish.safeParse(dish);
            return parsed.success ? [parsed.data] : [];
          })
          .slice(0, MEAL_MAX_ITEMS_PER_ENTRY)
      : [];
    return {
      model: model.length > 0 && model.length <= 120 ? model : null,
      version:
        typeof version === 'number' &&
        Number.isInteger(version) &&
        version >= 1 &&
        version <= 10_000
          ? version
          : null,
      dishes,
    };
  } catch {
    return null;
  }
};

export const toMealEntry = (
  row: EntryWithRelations,
  opts: { withRecognition?: boolean; withPhotos?: boolean } = {},
): MealEntryType => ({
  id: row.id,
  eatenAt: row.eatenAt.toISOString(),
  eatenDate: row.eatenDate,
  slot: enumOrNull<MealSlotType>(MealSlot, row.slot) ?? 'lunch',
  mealType: enumOrNull(MealType, row.mealType),
  placeId: row.placeId,
  placeName: row.placeName,
  memo: row.memo,
  source: enumOrNull(MealEntrySource, row.source) ?? 'manual',
  originRecommendationId: row.originRecommendationId,
  noExtras: parseNoExtras(row.noExtrasJson),
  items: [...row.items].sort((a, b) => a.sortOrder - b.sortOrder).map(toItem),
  photos:
    opts.withPhotos === false
      ? []
      : [...row.photos].sort((a, b) => a.sortOrder - b.sortOrder).map(toPhoto),
  recognition: opts.withRecognition ? parseRecognition(row.recognitionJson) : null,
  photoPurgedAt: row.photoPurgedAt?.toISOString() ?? null,
  createdAt: row.createdAt.toISOString(),
  updatedAt: row.updatedAt.toISOString(),
});

export interface MealServiceDeps {
  photos: MealPhotoService;
  food?: FoodService;
  /** 없으면 카탈로그로 못 채운 열량은 빈 채로 둔다. */
  estimator?: Pick<MealNutritionEstimator, 'lookup' | 'schedule'>;
  /** 프랜차이즈 제공 영양정보·조각 수 규칙(brand-food). 없으면 카탈로그부터 본다. */
  menuServing?: Pick<MenuServingResolver, 'resolveItem' | 'uniqueByName'>;
  /** 포장 제품 값(식약처 가공식품 DB — '신라면'·'햇반'). 없으면 건너뛴다. */
  products?: Pick<MfdsFoodService, 'lookup'>;
  /** 건강식단 레시피에서 뺀 재료·바꾼 재료 → 레시피 음식과 그대로의 1인분 값. 없으면 고름을 받아도 레시피 그대로로 저장한다. */
  recipes?: Pick<MealRecipeResolver, 'resolve'>;
  /** 영양 기준 음식 — 비타민·무기질이 없는 이름을 저장 뒤 백그라운드로 표준 음식에 잇는다(영양소 점검용). */
  nutrientRefs?: Pick<FoodNutrientRefService, 'schedule'>;
}

/** 저장하는 사람 — 관리자는 건강식단 초안의 레시피로도 기록한다. */
export interface MealWriteOptions {
  includeDrafts?: boolean;
}

/** 고치는 기록의 지금 항목 가운데 레시피 재료를 고른 것 — 고름을 안 보낸 옛 앱의 수정이나 내려간 편의 고름을 지킨다. */
type KeptRecipe = { foodId: string | null; nameNorm: string; recipe: MealItemRecipeType };

export class MealService {
  private readonly food: FoodService;

  constructor(
    private readonly prisma: PrismaClient,
    private readonly deps: MealServiceDeps,
  ) {
    this.food = deps.food ?? new FoodService(prisma);
  }

  /**
   * 끼니별 "내가 보통 먹는 시각" — 시간 입력 프리셋. 최근 PRESET_WINDOW_DAYS 일 기록의 중앙값이고,
   * 표본이 적으면 일반 기본값을 쓴다.
   */
  async timePresets(userId: string): Promise<MealTimePresetsResultType> {
    const since = new Date(Date.now() - PRESET_WINDOW_DAYS * 86_400_000);
    const rows = await this.prisma.mealEntry.findMany({
      where: { userId, eatenAt: { gte: since } },
      select: { slot: true, eatenAt: true },
    });

    const byslot = new Map<string, number[]>();
    for (const r of rows) {
      const list = byslot.get(r.slot) ?? [];
      list.push(minutesOfDayInSeoul(r.eatenAt));
      byslot.set(r.slot, list);
    }

    return {
      presets: MEAL_SLOTS.map((slot) => {
        const minutes = byslot.get(slot) ?? [];
        const time = medianSlotTime(slot, minutes);
        return {
          slot,
          time: time ?? MEAL_SLOT_DEFAULT_TIME[slot],
          fromRecords: time !== null,
          sampleCount: minutes.length,
        };
      }),
    };
  }

  /**
   * "이 음식을 지난번에 어떻게 먹었나" — 수동 입력 보조. 같은 이름(정규화)으로 먹은 가장 최근
   * 기록에서 양·분류와 그 끼니의 대표 사진을 돌려준다. 사진은 참고용이고 붙일지는 화면이 정한다.
   */
  async findRecentItem(userId: string, name: string): Promise<RecentMealItemResultType> {
    const empty: RecentMealItemResultType = {
      found: false,
      name: null,
      lastEatenDate: null,
      portion: null,
      servings: null,
      portionSource: null,
      isMain: null,
      dishType: null,
      mainIngredient: null,
      cuisine: null,
      photoToken: null,
    };
    const nameNorm = normalizeTerm(name);
    if (!nameNorm) return empty;

    // 내 기록(userId+eatenAt 인덱스)에서 최신순으로 훑고 끼니마다 (nameNorm, entryId) 인덱스로 존재만 확인한다.
    // 항목 쪽(nameNorm)에서 시작하면 그 음식을 먹은 전체 사용자의 행을 다 읽은 뒤에야 내 것을 고른다.
    const entry = await this.prisma.mealEntry.findFirst({
      where: { userId, items: { some: { nameNorm } } },
      orderBy: { eatenAt: 'desc' },
      select: {
        eatenDate: true,
        items: { where: { nameNorm }, orderBy: { sortOrder: 'asc' }, take: 1 },
        photos: { orderBy: { sortOrder: 'asc' }, take: 1, select: { token: true } },
      },
    });
    const item = entry?.items[0];
    if (!entry || !item) return empty;

    return {
      found: true,
      name: item.name,
      lastEatenDate: entry.eatenDate,
      portion: enumOrNull(MealPortion, item.portion),
      servings: item.servings,
      portionSource: enumOrNull(MealPortionSource, item.portionSource),
      isMain: item.isMain,
      dishType: enumOrNull<FoodDishTypeType>(FoodDishType, item.dishType),
      mainIngredient: enumOrNull<FoodMainIngredientType>(FoodMainIngredient, item.mainIngredient),
      cuisine: enumOrNull<FoodCuisineType>(FoodCuisine, item.cuisine),
      photoToken: entry.photos[0]?.token ?? null,
    };
  }

  /**
   * 기록 수 상한 — 계정당 MEAL_MAX_ENTRIES_PER_USER, 하루 MEAL_MAX_ENTRIES_PER_DAY. 같은 사용자 장벽 안에서
   * 부르므로 센 뒤 쓰기 사이에 다른 쓰기가 끼지 않는다. excludeId 는 날짜를 옮기는 수정 자신을 빼고 센다.
   */
  private async assertEntryCapacity(
    userId: string,
    eatenDate: string,
    opts: { newEntry: boolean; excludeId?: string },
  ): Promise<void> {
    const [total, sameDay] = await Promise.all([
      opts.newEntry ? this.prisma.mealEntry.count({ where: { userId } }) : Promise.resolve(0),
      this.prisma.mealEntry.count({
        where: { userId, eatenDate, ...(opts.excludeId ? { id: { not: opts.excludeId } } : {}) },
      }),
    ]);
    if (opts.newEntry && total >= MEAL_MAX_ENTRIES_PER_USER) {
      throw new MealServiceError(
        'limit',
        `식단 기록은 계정당 최대 ${MEAL_MAX_ENTRIES_PER_USER.toLocaleString('ko-KR')}건까지 저장할 수 있습니다. 오래된 기록을 정리한 뒤 다시 시도해 주세요.`,
      );
    }
    if (sameDay >= MEAL_MAX_ENTRIES_PER_DAY) {
      throw new MealServiceError(
        'limit',
        `하루에 기록할 수 있는 끼니는 최대 ${MEAL_MAX_ENTRIES_PER_DAY}개입니다(${eatenDate}).`,
      );
    }
  }

  /**
   * 입력 화면 빠른 추가 — 최근 90일 자주 먹은 음식(끼니 우선) + 기본 목록(공기밥·김치…).
   * q 를 주면 음식 찾기의 '내 기록' — 이름에 그 말이 든 최근 1년 기록과 이름이 맞는 기본 목록만.
   */
  async frequentItems(userId: string, query: FrequentMealItemsQueryType): Promise<FrequentMealItemsResultType> {
    const now = new Date();
    const qNorm = query.q ? normalizeTerm(query.q) : '';
    const windowDays = qNorm ? FREQUENT_SEARCH_WINDOW_DAYS : FREQUENT_WINDOW_DAYS;
    const [occurrences, defaults] = await Promise.all([
      this.recentOccurrences(userId, new Date(now.getTime() - windowDays * 86_400_000), qNorm),
      this.quickDefaults(MEAL_QUICK_DEFAULT_NAMES.filter((name) => !qNorm || normalizeTerm(name).includes(qNorm))),
    ]);
    return {
      items: rankFrequentMealItems(occurrences, {
        ...(query.slot ? { slot: query.slot } : {}),
        limit: query.limit,
        now,
        defaults,
      }),
    };
  }

  /**
   * 같이 먹은 것 묻기 — 그날 다른 기록으로 이미 아는 것(우유·과일)과, 칩으로 낼 반찬·유제품·과일(내가 자주 곁들인 것 + 흔한 것).
   * 언제 무엇을 묻는지는 화면이 정한다(@repo/utils mealExtras).
   */
  async extras(userId: string, query: MealExtrasQueryType): Promise<MealExtrasResultType> {
    const now = new Date();
    const names = mealExtraDefaultNames(query.date);
    const [sameDay, occurrences, defaults] = await Promise.all([
      this.prisma.mealEntry.findMany({
        where: { userId, eatenDate: query.date, ...(query.exclude ? { id: { not: query.exclude } } : {}) },
        select: {
          noExtrasJson: true,
          items: { select: { name: true, dishType: true, mainIngredient: true, isMain: true } },
        },
      }),
      this.recentOccurrences(userId, new Date(now.getTime() - FREQUENT_WINDOW_DAYS * 86_400_000)),
      this.quickDefaults([...names.side, ...names.dairy, ...names.fruit]),
    ]);
    const byNorm = new Map(defaults.map((d) => [d.nameNorm, d]));
    const defaultsOf = (kind: MealExtraKindType): FrequentDefault[] =>
      names[kind].flatMap((name) => byNorm.get(normalizeTerm(name)) ?? []);
    return {
      date: query.date,
      known: knownDayExtras(sameDay.map((e) => ({ items: e.items, noExtras: parseNoExtras(e.noExtrasJson) }))),
      choices: pickMealExtraChoices(
        occurrences,
        { side: defaultsOf('side'), dairy: defaultsOf('dairy'), fruit: defaultsOf('fruit') },
        now,
      ),
    };
  }

  // since 뒤에 먹은 음식(빠른 추가·같이 먹은 것) — 최근 것부터 FREQUENT_MAX_ROWS 줄까지. nameNorm 을 주면 이름에 그 말이 든 것만.
  private async recentOccurrences(userId: string, since: Date, nameNorm = ''): Promise<FrequentOccurrence[]> {
    const rows = await this.prisma.mealItem.findMany({
      where: {
        entry: { userId, eatenAt: { gte: since } },
        ...(nameNorm ? { nameNorm: { contains: nameNorm } } : {}),
      },
      select: {
        name: true,
        nameNorm: true,
        foodId: true,
        dishType: true,
        mainIngredient: true,
        cuisine: true,
        isMain: true,
        portion: true,
        servings: true,
        portionSource: true,
        kcal: true,
        recipeJson: true,
        entry: { select: { id: true, eatenAt: true, eatenDate: true, slot: true } },
      },
      orderBy: { entry: { eatenAt: 'desc' } },
      take: FREQUENT_MAX_ROWS,
    });
    return rows.map((r) => ({
      entryId: r.entry.id,
      eatenAt: r.entry.eatenAt,
      eatenDate: r.entry.eatenDate,
      slot: r.entry.slot,
      name: r.name,
      nameNorm: r.nameNorm,
      foodId: r.foodId,
      dishType: enumOrNull<FoodDishTypeType>(FoodDishType, r.dishType),
      mainIngredient: enumOrNull<FoodMainIngredientType>(FoodMainIngredient, r.mainIngredient),
      cuisine: enumOrNull<FoodCuisineType>(FoodCuisine, r.cuisine),
      isMain: r.isMain,
      portion: enumOrNull(MealPortion, r.portion),
      servings: r.servings,
      portionSource: enumOrNull(MealPortionSource, r.portionSource),
      kcal: r.kcal,
      recipe: parseMealItemRecipe(r.recipeJson),
    }));
  }

  // 기본 목록의 이름 → 카탈로그 연결·분류와 반찬 1인분 열량(기본 목록은 반찬으로 들어간다). 카탈로그에 없으면(운영 카탈로그 차이)
  // 이름만 준다 — 저장할 때 서버가 이름으로 다시 매칭한다.
  private async quickDefaults(names: readonly string[]): Promise<FrequentDefault[]> {
    const norms = names.map((name) => normalizeTerm(name));
    const [catalog, lexicon] = await Promise.all([
      this.prisma.foodItem.findMany({
        where: { nameNorm: { in: norms }, active: true },
        select: {
          id: true,
          name: true,
          nameNorm: true,
          mainIngredient: true,
          cuisine: true,
          source: true,
          sourceCategory: true,
          dishType: true,
          servingG: true,
          kcal: true,
          kcalPer100g: true,
          proteinG: true,
          sodiumMg: true,
          nutritionFrom: true,
        },
      }),
      this.food.servingLexicon(),
    ]);
    const byNorm = new Map(catalog.map((c) => [c.nameNorm, c]));
    return names.map((name, i) => {
      const c = byNorm.get(norms[i]!);
      const kcal = c ? mealServingNutrition(c, { isMain: false }, lexicon).kcal : null;
      return {
        name: c?.name ?? name,
        nameNorm: norms[i]!,
        foodId: c?.id ?? null,
        dishType: enumOrNull<FoodDishTypeType>(FoodDishType, c?.dishType ?? null),
        mainIngredient: enumOrNull<FoodMainIngredientType>(FoodMainIngredient, c?.mainIngredient ?? null),
        cuisine: enumOrNull<FoodCuisineType>(FoodCuisine, c?.cuisine ?? null),
        kcal: kcal === null ? null : Math.round(kcal),
      };
    });
  }

  // 이 항목에 적을 '실제로 넣은 재료' — 고른 것이 있으면 원고로 풀어 레시피 음식·1인분 값을 얻는다. 원고로 못 풀면(그 편이
  // 내려갔거나 재료가 바뀜) 저장돼 있던 같은 고름을 그대로 두고, 그것도 없으면 레시피 그대로로 본다(값을 지어내지 않는다).
  private async recipeFor(
    item: MealItemInputType,
    kept: readonly KeptRecipe[],
    opts: MealWriteOptions,
  ): Promise<{ foodId: string | null; dishType: FoodDishTypeType | null; recipe: MealItemRecipeType | null } | null> {
    if (item.recipe === null) return null;
    const picked = item.recipe;
    if (picked === undefined) {
      const nameNorm = normalizeTerm(item.name);
      const same = kept.find((k) => k.foodId !== null && k.foodId === item.foodId && k.nameNorm === nameNorm);
      return same ? { foodId: same.foodId, dishType: null, recipe: same.recipe } : null;
    }
    const resolved = await this.deps.recipes?.resolve(picked, { includeDrafts: opts.includeDrafts === true });
    if (resolved) return resolved;
    const same = kept.find((k) => sameMealRecipePick(k.recipe, picked));
    return same ? { foodId: same.foodId, dishType: null, recipe: same.recipe } : null;
  }

  // 항목 입력 → DB 행 데이터. 분류가 비어 있으면 카탈로그 매칭으로 채운다.
  // placeName 은 기록의 식당 이름 — 프랜차이즈면 그 업체가 제공한 값을 먼저 쓴다.
  private async buildItemData(
    items: MealItemInputType[],
    placeName: string | null,
    opts: MealWriteOptions = {},
    kept: readonly KeptRecipe[] = [],
  ): Promise<Omit<Prisma.MealItemCreateManyEntryInput, 'entryId'>[]> {
    const out: Omit<Prisma.MealItemCreateManyEntryInput, 'entryId'>[] = [];
    const lexicon = await this.food.servingLexicon();
    for (const [i, item] of items.entries()) {
      const name = item.name.trim();
      const nameNorm = normalizeTerm(name);
      const picked = await this.recipeFor(item, kept, opts);
      const recipe = picked?.recipe ?? null;
      let foodId = picked?.foodId ?? item.foodId ?? null;
      let dishType = item.dishType ?? picked?.dishType ?? null;
      let mainIngredient = item.mainIngredient ?? null;
      let cuisine = item.cuisine ?? null;
      let invalidSuppliedFoodId = false;
      let validSuppliedFoodId = false;
      // 영양은 항상 서버가 붙인다(클라이언트가 보내지 않는다). 클라이언트가 foodId 를 이미
      // 골라 왔으면 그 행을 그대로 보고, 아니면 이름으로 매칭한다.
      let catalogRow: ServingCatalogRow | null = null;
      if (foodId) {
        const row = await this.food.getServingRow(foodId);
        if (row) {
          catalogRow = row;
          validSuppliedFoodId = true;
        } else {
          // 삭제·비활성·조작된 id를 이름 매칭 결과의 영양과 결합하지 않는다.
          foodId = null;
          invalidSuppliedFoodId = true;
        }
      }
      // 메뉴 이름으로 정해지는 값(업체 제공·조각 수) — 카탈로그보다 먼저. 식당 메뉴 목록이 미리 보여 준 값과 같다.
      const served =
        this.deps.menuServing?.resolveItem({ name, menuName: item.menuName ?? null, placeName }, lexicon) ?? null;
      let fallbackMatch: Awaited<ReturnType<FoodService['matchFood']>> = null;
      if (!foodId || !dishType || !mainIngredient || !cuisine || !catalogRow) {
        const matched = await this.food.matchFood(name);
        // 이름이 비슷할 뿐인 카탈로그 음식에 잇지 않는 것 — 업체 메뉴('트위스터' → 다른 샌드위치)와 여럿을 묶은 메뉴
        // ('탄산음료+감자튀김' → 탄산음료).
        const loose = served !== null || (!!item.menuName && !isEstimableMenu(item.menuName));
        const match = loose && matched?.matchedBy === 'fuzzy' ? null : matched;
        fallbackMatch = match;
        if (match) {
          foodId = foodId ?? match.foodId;
          dishType = dishType ?? match.dishType;
          mainIngredient = mainIngredient ?? match.mainIngredient;
          cuisine = cuisine ?? match.cuisine;
          catalogRow = catalogRow ?? match;
        }
      }
      // 한 끼 1인분 — 카탈로그 1인분이 식약처 시료·급식 중량(≤100g)이면 주식은 통상 1인분으로 환산한다.
      // 레시피에서 재료를 빼거나 바꿨으면 그대로 센 값(레시피 음식의 값은 다 넣은 한 그릇이다).
      let nutrition: MealServingNutrition = recipe
        ? {
            kcal: recipe.values.kcal ?? null,
            proteinG: recipe.values.proteinG ?? null,
            sodiumMg: recipe.values.sodiumMg ?? null,
            nutritionFrom: null,
            basis: 'direct',
          }
        : (served ?? mealServingNutrition(catalogRow, { isMain: item.isMain }, lexicon));
      // 카탈로그가 그 이름의 영양을 모르면(비슷한 이름뿐이거나, 없거나, 외식 어휘 '신라면'처럼 영양 없는 행) 포장 제품의
      // 이름인지 본다 — '신라면'은 '라면'의 값이 아니라 그 제품이 표시한 값. 식당 메뉴·업체 값·사용자가 고른 카탈로그 음식은
      // 그대로. 흔한 음식 이름은 제품으로 보지 않는다(mfds-food.ts).
      const catalogKnowsName =
        (fallbackMatch?.matchedBy === 'exact' || fallbackMatch?.matchedBy === 'alias') && nutrition.basis !== 'missing';
      if (!recipe && !served && !validSuppliedFoodId && !item.menuName && !catalogKnowsName) {
        const product = (await this.deps.products?.lookup(name)) ?? null;
        if (product) nutrition = product;
      }
      // 업체를 몰라도 한 업체에만 있는 이름('빅맥')이면 그 값.
      if (nutrition.basis === 'missing') nutrition = this.deps.menuServing?.uniqueByName(name, lexicon) ?? nutrition;
      // 카탈로그로 못 채운 이름은 메뉴 칼로리와 같은 규칙·LLM·웹 캐시로 "○○ 기준 추정"을 붙인다(캐시만 — 빠르게).
      // 아직 안 물어본 이름은 커밋 뒤 백그라운드가 묻고 채운다(scheduleEstimates).
      if (nutrition.basis === 'missing' && this.deps.estimator && (!item.menuName || isEstimableMenu(item.menuName))) {
        const { estimate } = await this.deps.estimator.lookup(name, item.isMain);
        if (estimate) nutrition = estimate;
      }
      // 사용자가 직접 인분 수를 넣었으면 그 값이 우선이다. 없을 때만 서수(small/normal/large)
      // 배수를 쓴다. 사진에서 g/인분을 자동으로 만들어 내지는 않는다.
      const f = item.servings ?? mealPortionFactor(item.portion);
      const scale = (v: number | null, digits: number): number | null =>
        v === null ? null : Number((v * f).toFixed(digits));
      const inferredMatchedBy = validSuppliedFoodId
        ? 'food_id'
        : fallbackMatch
          ? fallbackMatch.matchedBy === 'exact'
            ? 'normalized_name'
            : fallbackMatch.matchedBy
          : foodId
            ? 'food_id'
            : 'none';
      const inferredMatchScore = validSuppliedFoodId
        ? 1
        : (fallbackMatch?.score ?? (foodId ? 1 : null));
      out.push({
        name,
        nameNorm,
        foodId,
        dishType,
        mainIngredient,
        cuisine,
        portion: item.portion ?? null,
        servings: item.servings ?? null,
        portionSource:
          item.portionSource ??
          (item.servings !== null && item.servings !== undefined
            ? 'user_serving'
            : item.portion
              ? 'vision_ordinal'
              : null),
        isMain: item.isMain,
        confidence: item.confidence ?? null,
        recognitionDishId: item.recognitionDishId ?? null,
        selectedCandidateRank: item.selectedCandidateRank ?? null,
        catalogMatchedBy: invalidSuppliedFoodId
          ? inferredMatchedBy
          : (item.catalogMatchedBy ?? inferredMatchedBy),
        catalogMatchScore: invalidSuppliedFoodId
          ? inferredMatchScore
          : (item.catalogMatchScore ?? inferredMatchScore),
        source: item.source,
        sortOrder: i,
        kcal: scale(nutrition.kcal, 0),
        proteinG: scale(nutrition.proteinG, 1),
        sodiumMg: scale(nutrition.sodiumMg, 0),
        nutritionFrom: nutrition.nutritionFrom,
        nutritionBasis: nutrition.basis,
        // 식당 메뉴 스냅샷 — 받은 그대로 남긴다. 가격은 메뉴명이 있을 때만 뜻이 있다.
        menuName: item.menuName ?? null,
        menuPrice: item.menuName ? (item.menuPrice ?? null) : null,
        recipeJson: mealItemRecipeToJson(recipe),
      });
    }
    return out;
  }

  async create(userId: string, input: CreateMealEntryInputType, opts: MealWriteOptions = {}): Promise<MealEntryType> {
    return mealMutationBarrier.runExclusive(userId, () => this.createUnlocked(userId, input, opts));
  }

  private async createUnlocked(
    userId: string,
    input: CreateMealEntryInputType,
    opts: MealWriteOptions,
  ): Promise<MealEntryType> {
    const originRecommendationId = input.originRecommendationId?.trim() || null;
    if ((input.source === 'recommendation') !== (originRecommendationId !== null)) {
      throw new MealServiceError('invalid', '추천 출처와 원본 추천 id가 일치하지 않습니다.');
    }
    await this.assertEntryCapacity(userId, input.eatenDate, { newEntry: true });
    // 토큰 오류가 기록 생성 뒤에 드러나 반쪽 기록이 남지 않도록 모든 DB 쓰기 전에 검증한다.
    if (input.photoTokens.length > 0) {
      await this.deps.photos.validateForEntry(userId, null, input.photoTokens);
    }
    const itemData = await this.buildItemData(input.items, input.placeName ?? null, opts);
    const entry = await this.prisma.$transaction(async (tx) => {
      let recommendationFeedback: {
        id: string;
        pickedName: string;
        candidateFoodId: string | null;
        candidateRank: number;
        rankingVersion: number;
        rating: number | null;
      } | null = null;
      let source = input.source;
      let originId = originRecommendationId;
      const recommendation = originRecommendationId
        ? await tx.mealRecommendation.findUnique({
            where: { id: originRecommendationId },
            select: {
              id: true,
              userId: true,
              itemsJson: true,
              feedbackJson: true,
              promptVersion: true,
            },
          })
        : null;
      if (recommendation && recommendation.userId !== userId) {
        throw new MealServiceError('invalid', '원본 추천을 찾을 수 없습니다.');
      }
      if (originRecommendationId && !recommendation) {
        // 원본 추천이 지워졌으면(추천 삭제 — 다른 기기에서 지웠는데 이 기기 초안이 남은 경우 등) 일반 기록으로
        // 남긴다. 먹은 사실까지 막을 이유는 없다. 남의 추천 id 는 위에서 그대로 거부한다.
        source = 'manual';
        originId = null;
      }
      if (recommendation) {
        const pickedName = findMealRecommendationCandidate(
          recommendation.itemsJson,
          input.items.filter((item) => item.isMain).map((item) => item.name),
        );
        if (!pickedName)
          throw new MealServiceError('invalid', '추천 후보와 일치하는 주 음식이 없습니다.');
        const previous = parseMealRecommendationFeedback(recommendation.feedbackJson);
        if (previous?.eatenEntryId) {
          throw new MealServiceError('invalid', '이미 식단 기록으로 연결된 추천입니다.');
        }
        const candidates = parseMealRecommendationItems(recommendation.itemsJson);
        const candidateRank = candidates.findIndex(
          (candidate) => normalizeTerm(candidate.name) === normalizeTerm(pickedName),
        );
        recommendationFeedback = {
          id: recommendation.id,
          pickedName,
          candidateFoodId: candidateRank >= 0 ? (candidates[candidateRank]?.foodId ?? null) : null,
          candidateRank: Math.max(0, candidateRank),
          rankingVersion: recommendation.promptVersion,
          rating: previous?.rating ?? null,
        };
      }
      const created = await tx.mealEntry.create({
        data: {
          userId,
          eatenAt: new Date(input.eatenAt),
          eatenDate: input.eatenDate,
          slot: input.slot,
          mealType: input.mealType ?? null,
          placeId: input.placeId ?? null,
          placeName: input.placeName ?? null,
          memo: input.memo ?? null,
          source,
          originRecommendationId: originId,
          noExtrasJson: storedNoExtras(input.noExtras ?? [], itemData),
          recognitionJson: input.recognition ? JSON.stringify(input.recognition) : null,
          items: { createMany: { data: itemData } },
        },
      });
      // 같은 날·끼니의 '안 먹음' 표시는 기록이 이긴다 — 먹었다고 적었으니 지운다.
      await tx.mealSkip.deleteMany({ where: { userId, date: input.eatenDate, slot: input.slot } });
      if (input.photoTokens.length > 0) {
        await this.deps.photos.attachToEntry(userId, created.id, input.photoTokens, tx);
      }
      if (recommendationFeedback) {
        await tx.mealRecommendation.update({
          where: { id: recommendationFeedback.id },
          data: {
            feedbackJson: JSON.stringify({
              pickedName: recommendationFeedback.pickedName,
              rating: recommendationFeedback.rating,
              eatenEntryId: created.id,
            }),
          },
        });
        await tx.mealRecommendationEvent.create({
          data: {
            recommendationId: recommendationFeedback.id,
            userId,
            kind: 'logged',
            candidateName: recommendationFeedback.pickedName,
            candidateFoodId: recommendationFeedback.candidateFoodId,
            candidateRank: recommendationFeedback.candidateRank,
            platform: 'server',
            rankingVersion: recommendationFeedback.rankingVersion,
          },
        });
      }
      return created;
    });
    this.scheduleEstimates(itemData);
    return this.get(userId, entry.id);
  }

  // 커밋 뒤 — 열량이 빈 항목 이름을 백그라운드로 추정해 채운다(LLM·웹). 저장 응답은 기다리지 않는다.
  private scheduleEstimates(
    itemData: {
      name: string;
      menuName?: string | null;
      nutritionBasis?: string | null;
      foodId?: string | null;
      dishType?: string | null;
    }[],
  ): void {
    const missing = itemData
      .filter((d) => d.nutritionBasis === 'missing' && (!d.menuName || isEstimableMenu(d.menuName)))
      .map((d) => d.name);
    if (missing.length > 0) this.deps.estimator?.schedule(missing);
    // 영양 기준 음식 — 행에 비타민·무기질이 없거나 카탈로그 밖 이름이면 백그라운드로 잇는다(이미 이은 이름은 그대로).
    this.deps.nutrientRefs?.schedule(
      itemData.map((d) => ({ name: d.name, foodId: d.foodId ?? null, dishType: d.dishType ?? null })),
    );
  }

  async get(userId: string, id: string): Promise<MealEntryType> {
    const row = await this.prisma.mealEntry.findFirst({
      where: { id, userId },
      include: { items: true, photos: true },
    });
    if (!row) throw new MealServiceError('not_found', '기록을 찾을 수 없습니다.');
    return toMealEntry(row, { withRecognition: true });
  }

  async update(
    userId: string,
    id: string,
    input: UpdateMealEntryInputType,
    opts: MealWriteOptions = {},
  ): Promise<MealEntryType> {
    return mealMutationBarrier.runExclusive(userId, () => this.updateUnlocked(userId, id, input, opts));
  }

  private async updateUnlocked(
    userId: string,
    id: string,
    input: UpdateMealEntryInputType,
    opts: MealWriteOptions,
  ): Promise<MealEntryType> {
    const existing = await this.prisma.mealEntry.findFirst({
      where: { id, userId },
      select: {
        id: true,
        eatenDate: true,
        slot: true,
        placeName: true,
        noExtrasJson: true,
        items: { where: { recipeJson: { not: null } }, select: { foodId: true, nameNorm: true, recipeJson: true } },
      },
    });
    if (!existing) throw new MealServiceError('not_found', '기록을 찾을 수 없습니다.');
    // 다른 날로 옮길 때만 그 날의 끼니 상한을 본다(같은 날 수정은 수가 늘지 않는다).
    if (input.eatenDate !== undefined && input.eatenDate !== existing.eatenDate) {
      await this.assertEntryCapacity(userId, input.eatenDate, { newEntry: false, excludeId: id });
    }

    // 항목/기록을 바꾸기 전에 토큰 전체의 소유권·미사용 상태를 먼저 확인한다.
    if (input.photoTokens !== undefined) {
      await this.deps.photos.validateForEntry(userId, id, input.photoTokens);
    }

    const data: Prisma.MealEntryUpdateInput = {};
    if (input.eatenAt !== undefined) data.eatenAt = new Date(input.eatenAt);
    if (input.eatenDate !== undefined) data.eatenDate = input.eatenDate;
    if (input.slot !== undefined) data.slot = input.slot;
    if (input.mealType !== undefined) data.mealType = input.mealType;
    if (input.placeId !== undefined) data.placeId = input.placeId;
    if (input.placeName !== undefined) data.placeName = input.placeName;
    if (input.memo !== undefined) data.memo = input.memo;
    // 보존 정책으로 사진만 정리된 기록에 새 사진을 붙이면 더 이상 "사진 정리됨" 상태가 아니다.
    // 사진 attach와 같은 transaction에서 해제해 메타데이터와 실제 연결이 엇갈리지 않게 한다.
    if (input.photoTokens !== undefined && input.photoTokens.length > 0) data.photoPurgedAt = null;
    // 영양/카탈로그 조회는 트랜잭션 밖에서 끝내 잠금 시간을 짧게 유지한다.
    const placeName = input.placeName !== undefined ? input.placeName : existing.placeName;
    const kept = existing.items.flatMap((i): KeptRecipe[] => {
      const recipe = parseMealItemRecipe(i.recipeJson);
      return recipe ? [{ foodId: i.foodId, nameNorm: i.nameNorm, recipe }] : [];
    });
    const itemData = input.items !== undefined ? await this.buildItemData(input.items, placeName, opts, kept) : null;
    // '없음' 답 — 보내지 않았으면 저장된 답 그대로(답을 모르는 옛 앱이 고쳐도 남는다). 음식이 바뀌면 어긋나는 답은 풀린다.
    if (input.noExtras !== undefined || itemData !== null) {
      const foods =
        itemData ??
        (await this.prisma.mealItem.findMany({
          where: { entryId: id },
          select: { name: true, dishType: true, mainIngredient: true, isMain: true },
        }));
      const json = storedNoExtras(input.noExtras ?? parseNoExtras(existing.noExtrasJson), foods);
      if (json !== existing.noExtrasJson) data.noExtrasJson = json;
    }
    let detachedFiles: MealPhotoFileRef[] = [];
    await this.prisma.$transaction(async (tx) => {
      // 항목은 전량 교체 — 편집 화면이 항상 전체를 들고 있다(부분 패치 계약이 아니다).
      if (itemData !== null) {
        await tx.mealItem.deleteMany({ where: { entryId: id } });
        await tx.mealItem.createMany({ data: itemData.map((d) => ({ ...d, entryId: id })) });
      }
      if (Object.keys(data).length > 0) {
        await tx.mealEntry.update({ where: { id }, data });
      }
      // 다른 날·끼니로 옮겼으면 그 날·끼니의 '안 먹음' 표시를 지운다(기록이 이긴다).
      if (input.eatenDate !== undefined || input.slot !== undefined) {
        await tx.mealSkip.deleteMany({
          where: { userId, date: input.eatenDate ?? existing.eatenDate, slot: input.slot ?? existing.slot },
        });
      }
      if (input.photoTokens !== undefined) {
        detachedFiles = await this.deps.photos.attachToEntry(userId, id, input.photoTokens, tx);
      }
    });
    // 파일 삭제는 롤백할 수 없으므로 DB 커밋 뒤에만 실행한다.
    await this.deps.photos.removeFiles(detachedFiles);
    if (itemData !== null) this.scheduleEstimates(itemData);
    return this.get(userId, id);
  }

  async remove(userId: string, id: string): Promise<void> {
    return mealMutationBarrier.runExclusive(userId, () => this.removeUnlocked(userId, id));
  }

  private async removeUnlocked(userId: string, id: string): Promise<void> {
    const row = await this.prisma.mealEntry.findFirst({
      where: { id, userId },
      select: {
        id: true,
        originRecommendationId: true,
        photos: { select: { userId: true, token: true } },
      },
    });
    if (!row) throw new MealServiceError('not_found', '기록을 찾을 수 없습니다.');
    // 추천에서 만든 기록을 지우면 추천의 "실제 기록" 연결도 함께 해제한다. 선택·평가는
    // 사용자가 남긴 별도 신호이므로 보존한다. 둘은 같은 트랜잭션이어야 통계가 어긋나지 않는다.
    await this.prisma.$transaction(async (tx) => {
      await tx.mealEntry.delete({ where: { id } });
      if (row.originRecommendationId) {
        const recommendation = await tx.mealRecommendation.findFirst({
          where: { id: row.originRecommendationId, userId },
          select: { id: true, feedbackJson: true },
        });
        const feedback = parseMealRecommendationFeedback(recommendation?.feedbackJson ?? null);
        if (recommendation && feedback?.eatenEntryId === id) {
          await tx.mealRecommendation.update({
            where: { id: recommendation.id },
            data: { feedbackJson: JSON.stringify({ ...feedback, eatenEntryId: null }) },
          });
        }
      }
    });
    // DB 삭제가 실패했는데 파일만 먼저 사라지는 일이 없도록 커밋 뒤 파일을 지운다.
    await this.deps.photos.removeFiles(row.photos);
  }

  // 최신순 커서 페이지네이션. 새 커서는 eatenAt+id 복합 키라 같은 시각 기록도 빠지지 않는다.
  // 전환 전 ISO eatenAt 단독 커서는 하위 호환으로 기존 lt 동작을 유지한다.
  async list(userId: string, query: ListMealEntriesQueryType): Promise<ListMealEntriesResultType> {
    const where: Prisma.MealEntryWhereInput = { userId };
    if (query.from || query.to) {
      where.eatenDate = {
        ...(query.from ? { gte: query.from } : {}),
        ...(query.to ? { lte: query.to } : {}),
      };
    }
    if (query.slot) where.slot = query.slot;
    if (query.mealType) where.mealType = query.mealType;
    if (query.source) where.source = query.source;
    const and: Prisma.MealEntryWhereInput[] = [];
    if (query.q) {
      and.push({
        OR: [
          { placeName: { contains: query.q } },
          { memo: { contains: query.q } },
          // 그 집 메뉴명("묵은지김치찌개")으로도 찾는다 — 항목 이름은 표준명("김치찌개")이라 메뉴명만 기억하면 안 잡힌다.
          {
            items: {
              some: { OR: [{ name: { contains: query.q } }, { menuName: { contains: query.q } }] },
            },
          },
        ],
      });
    }
    if (query.cursor) {
      const cursor = decodeMealEntryCursor(query.cursor);
      if (cursor?.id) {
        and.push({
          OR: [
            { eatenAt: { lt: cursor.eatenAt } },
            { eatenAt: cursor.eatenAt, id: { lt: cursor.id } },
          ],
        });
      } else if (cursor) {
        where.eatenAt = { lt: cursor.eatenAt };
      }
    }
    if (and.length > 0) where.AND = and;
    const rows = await this.prisma.mealEntry.findMany({
      where,
      include: { items: true, photos: query.withPhotos !== false },
      orderBy: [{ eatenAt: 'desc' }, { id: 'desc' }],
      take: query.limit + 1,
    });
    const page = rows.slice(0, query.limit);
    const last = page[page.length - 1];
    const nextCursor =
      rows.length > query.limit && last ? encodeMealEntryCursor(last.eatenAt, last.id) : null;
    return {
      items: page.map((r) =>
        toMealEntry({ ...r, photos: 'photos' in r ? r.photos : [] } as EntryWithRelations, {
          withPhotos: query.withPhotos !== false,
        }),
      ),
      nextCursor,
    };
  }

  async calendar(userId: string, month: string): Promise<MealCalendarResultType> {
    const range = monthRange(month);
    if (!range) throw new MealServiceError('invalid', '월 형식이 올바르지 않습니다.');
    const rows = await this.prisma.mealEntry.findMany({
      where: { userId, eatenDate: { gte: range.from, lte: range.to } },
      select: {
        eatenDate: true,
        slot: true,
        photos: { select: { token: true }, take: 1 },
        items: { select: { kcal: true } },
      },
      orderBy: { eatenAt: 'asc' },
    });
    const byDate = new Map<
      string,
      { count: number; slots: Set<string>; hasPhoto: boolean; kcal: number | null }
    >();
    for (const r of rows) {
      let d = byDate.get(r.eatenDate);
      if (!d) {
        d = { count: 0, slots: new Set(), hasPhoto: false, kcal: null };
        byDate.set(r.eatenDate, d);
      }
      d.count += 1;
      d.slots.add(r.slot);
      if (r.photos.length > 0) d.hasPhoto = true;
      // 값이 있는 항목만 더한다(없는 값을 0 으로 채우면 '안 먹었다'가 된다) — 하나도 없으면 null 그대로.
      for (const item of r.items) {
        if (item.kcal !== null) d.kcal = (d.kcal ?? 0) + item.kcal;
      }
    }
    return {
      month,
      days: [...byDate.entries()]
        .sort((a, b) => a[0].localeCompare(b[0]))
        .map(([date, v]) => ({
          date,
          count: v.count,
          slots: [...v.slots].filter((s): s is MealSlotType => MealSlot.safeParse(s).success),
          hasPhoto: v.hasPhoto,
          kcal: v.kcal === null ? null : Math.round(v.kcal),
        })),
    };
  }

  async countForUser(userId: string): Promise<number> {
    return this.prisma.mealEntry.count({ where: { userId } });
  }
}
