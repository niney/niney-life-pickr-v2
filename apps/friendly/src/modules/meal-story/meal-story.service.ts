import type { Prisma, PrismaClient } from '@prisma/client';
import type { MealStoryFoodResultType, MealStoryNutrientType } from '@repo/api-contract';
import { normalizeTerm } from '../../lib/text.js';
import { inferFoodAllergens, serializeFoodAllergenMetadata } from '../food/food-allergen.js';
import type { LoadedMealStory } from './meal-story.store.js';

// [이 레시피로 기록] — 스토리 레시피를 카탈로그 음식(source manual, sourceId meal-story:<slug>)으로 맞춘다. 식단 기록은
// 카탈로그 행으로 영양을 계산하므로, 스토리에 보인 1인분 값이 그대로 기록에 들어가게 한다(빌린 값이 아니라 직접 값).
// 처음 누를 때 만들고, 원고 숫자가 바뀌었으면 고친다. 이름이 다른 음식과 겹치면 '(건강식단)'(그것도 겹치면 slug)을 붙인다.
// 바꿔 보기(2026-12-25)에서 재료를 바꿨으면 그 조합의 값으로 따로 맞춘다(sourceId meal-story:<slug>:<조합>, 이름
// '반반 비빔국수(닭가슴살)') — 고른 대로 기록에 들어간다.

type Db = PrismaClient | Prisma.TransactionClient;

export class MealStoryFoodError extends Error {
  constructor(
    readonly code: 'no_recipe' | 'name_taken' | 'no_swap' | 'no_balance_food',
    message: string,
  ) {
    super(message);
  }
}

const SOURCE_ID_PREFIX = 'meal-story:';
const sourceIdOf = (slug: string): string => `${SOURCE_ID_PREFIX}${slug}`;
const swapSourceIdOf = (slug: string, swap: string): string => `${SOURCE_ID_PREFIX}${slug}:${swap}`;
const balanceSourceIdOf = (slug: string, id: string): string => `meal-scale:${slug}:${id}`;
/** 레시피 그대로의 조합('000') — 바꾼 재료가 없다. */
const isBaseSwap = (swap: string | undefined): boolean => !swap || /^0+$/.test(swap);

/**
 * 스토리별 레시피 음식 id — [이 레시피로 기록]으로 이미 만든 것만(slug → 레시피 그대로의 foodId · 바꿔 보기로 고른 조합들의 id).
 * 목록이 이 값을 실어 보내 식단 기록 상세가 '이 레시피로 적은 항목'을 알아본다(기록 항목은 foodId 만 갖는다).
 */
export const mealStoryFoodIds = async (
  prisma: PrismaClient,
  slugs: readonly string[],
): Promise<Map<string, { recipe: string | null; swaps: string[] }>> => {
  if (slugs.length === 0) return new Map();
  const rows = await prisma.foodItem.findMany({
    where: {
      source: 'manual',
      OR: [{ sourceId: { in: slugs.map(sourceIdOf) } }, ...slugs.map((slug) => ({ sourceId: { startsWith: `${sourceIdOf(slug)}:` } }))],
    },
    select: { id: true, sourceId: true },
    orderBy: { createdAt: 'asc' },
  });
  const out = new Map<string, { recipe: string | null; swaps: string[] }>();
  for (const r of rows) {
    if (!r.sourceId) continue;
    const [slug, swap] = r.sourceId.slice(SOURCE_ID_PREFIX.length).split(':');
    if (!slug || !slugs.includes(slug)) continue;
    const entry = out.get(slug) ?? { recipe: null, swaps: [] };
    if (swap === undefined) entry.recipe = r.id;
    else entry.swaps.push(r.id);
    out.set(slug, entry);
  }
  return out;
};

const PER100_KEYS: readonly Exclude<MealStoryNutrientType, 'kcal'>[] = [
  'carbG',
  'proteinG',
  'fatG',
  'sugarG',
  'fiberG',
  'sodiumMg',
  'potassiumMg',
  // 레시피 영양에 그 줄이 있을 때만 들어간다(칼슘 편) — 기록의 영양 점검이 이 값으로 칼슘을 센다.
  'calciumMg',
  'vitaminCMg',
];

const round2 = (v: number): number => Math.round(v * 100) / 100;

/** 바꿔 보기의 조합에서 레시피 재료 대신 넣은 것의 그램(1인분 무게를 다시 잰다). 조합이 아니면 레시피 그대로. */
const swappedGrams = (loaded: LoadedMealStory, swap: string | undefined): number[] | null => {
  const spec = loaded.script.recipe;
  if (!spec) return null;
  if (isBaseSwap(swap)) return spec.ingredients.map((i) => i.grams);
  const scene = loaded.script.scenes.find((sc) => sc.type === 'swap');
  if (scene?.type !== 'swap' || swap!.length !== scene.slots.length) return null;
  const picks = [...swap!].map(Number);
  const subs = new Map<string, number>();
  for (const [k, sl] of scene.slots.entries()) {
    const p = picks[k]!;
    if (p === 0) continue;
    const o = sl.options[p - 1];
    if (!o) return null;
    subs.set(sl.ingredient, o.grams);
  }
  return spec.ingredients.map((i) => subs.get(i.food) ?? i.grams);
};

export const recipeFoodValues = (loaded: LoadedMealStory, swap?: string) => {
  const recipe = loaded.story.recipe;
  const spec = loaded.script.recipe;
  if (!recipe || !spec) return null;
  const combo = isBaseSwap(swap) ? null : loaded.swapNutrition[swap!];
  if (!isBaseSwap(swap) && !combo) return null;
  const grams = swappedGrams(loaded, swap);
  if (!grams) return null;
  const perServing = new Map((combo?.rows ?? recipe.nutrition).map((r) => [r.key, r.figure.value]));
  const servingG = Math.round(grams.reduce((s, g) => s + g, 0) / spec.servings);
  const per100 = (v: number | null | undefined): number | null =>
    v === null || v === undefined || servingG <= 0 ? null : round2((v * 100) / servingG);
  const nutrients: Record<string, number> = {};
  for (const k of PER100_KEYS) {
    const v = per100(perServing.get(k));
    if (v !== null) nutrients[k] = v;
  }
  return {
    name: combo?.name ?? spec.name,
    dishType: spec.dishType,
    cuisine: spec.cuisine ?? ('other' as const),
    servingG,
    kcal: perServing.get('kcal') ?? null,
    carbG: perServing.get('carbG') ?? null,
    proteinG: perServing.get('proteinG') ?? null,
    fatG: perServing.get('fatG') ?? null,
    sodiumMg: perServing.get('sodiumMg') ?? null,
    sugarG: perServing.get('sugarG') ?? null,
    kcalPer100g: per100(perServing.get('kcal')),
    nutrientsPer100gJson: Object.keys(nutrients).length > 0 ? JSON.stringify(nutrients) : null,
    ingredients: combo?.foods ?? recipe.ingredients.map((i) => i.food),
  };
};

export const ensureMealStoryFood = async (
  prisma: Db,
  loaded: LoadedMealStory,
  swap?: string,
  newId?: string,
): Promise<MealStoryFoodResultType> => {
  if (!loaded.script.recipe) throw new MealStoryFoodError('no_recipe', '이 스토리에는 레시피가 없습니다');
  const values = recipeFoodValues(loaded, swap);
  if (!values) throw new MealStoryFoodError('no_swap', '이 스토리에 없는 조합입니다');
  const sourceId = isBaseSwap(swap) ? sourceIdOf(loaded.script.slug) : swapSourceIdOf(loaded.script.slug, swap!);
  return ensureCatalogFood(prisma, loaded.script.slug, sourceId, values, newId);
};

// 원고에 실린 저울 재료마다 고정한 한 가지 분량만 등록한다. 실제 먹은 양은 개인 기록의 servings에만 남는다.
// 레시피·바꿔 보기와 다른 출처 키라 목록의 recipeFoodId / swapFoodIds에 섞이지 않는다.
export const ensureBalanceFood = async (
  prisma: Db,
  loaded: LoadedMealStory,
  id: string,
  newId?: string,
): Promise<MealStoryFoodResultType> => {
  const target = balanceFoods(loaded).find((it) => it.id === id);
  if (!target) throw new MealStoryFoodError('no_balance_food', '저울에 없는 음식입니다');
  const { name, label, per100, servingG, dishType } = target;
  const serving = (k: MealStoryNutrientType) => (per100[k] == null ? null : (per100[k] * servingG) / 100);
  const result = await ensureCatalogFood(prisma, loaded.script.slug, balanceSourceIdOf(loaded.script.slug, id), {
    name,
    dishType,
    cuisine: 'other',
    servingG,
    kcal: serving('kcal'),
    proteinG: serving('proteinG'),
    carbG: serving('carbG'),
    fatG: serving('fatG'),
    sodiumMg: serving('sodiumMg'),
    sugarG: serving('sugarG'),
    kcalPer100g: per100.kcal ?? null,
    nutrientsPer100gJson: JSON.stringify(Object.fromEntries(PER100_KEYS.filter((k) => per100[k] != null).map((k) => [k, per100[k]]))),
    ingredients: [label],
  }, newId);
  return { ...result, servingG };
};

/** 저울 장면에서 기록할 수 있는 음식 — 저울 편이 아니거나 원고에 문제가 있으면 없다. */
const balanceFoods = (loaded: LoadedMealStory) => {
  const scene = loaded.script.scenes.find((sc) => sc.type === 'balance');
  if (loaded.story.look !== 'scale' || !scene || loaded.issues.length) return [];
  return [scene.reference, ...scene.options].flatMap((item) => {
    const label = loaded.script.foods.find((it) => it.id === item.food)?.label;
    const per100 = loaded.balancePer100?.get(item.food);
    if (!label || !per100) return [];
    const { food: id, servingG, dishType } = item;
    return [{ id, label, name: `${label} ${servingG}g`, per100, servingG, dishType }];
  });
};

/** 스토리에서 기록할 때 카탈로그에 생기는 음식 하나 — name 은 기록 항목에 적히는 이름, sourceId 는 카탈로그 행의 출처 키. */
export interface MealStoryFoodTarget {
  name: string;
  sourceId: string;
  /** 카탈로그에 맞춘다(없으면 만든다). newId 를 주면 새로 만들 때 그 id 를 쓴다. */
  ensure: (prisma: Db, newId?: string) => Promise<MealStoryFoodResultType>;
}

/**
 * 스토리들에서 기록할 수 있는 음식 전부(레시피 그대로 · 바꿔 보기 조합 · 저울 음식) — 식단 동기화(meal-sync.ts)가 다른 DB 에서
 * 만들어진 음식을 이름으로 알아보고 이 DB 에도 맞춘다.
 */
export const mealStoryFoodTargets = (stories: readonly LoadedMealStory[]): MealStoryFoodTarget[] =>
  stories.flatMap((loaded) => {
    const { slug, recipe } = loaded.script;
    const swaps = Object.entries(loaded.swapNutrition).filter(([swap]) => !isBaseSwap(swap));
    return [
      ...(recipe
        ? [
            {
              name: recipe.name,
              sourceId: sourceIdOf(slug),
              ensure: (prisma: Db, newId?: string) => ensureMealStoryFood(prisma, loaded, undefined, newId),
            },
            ...swaps.map(([swap, { name }]) => ({
              name,
              sourceId: swapSourceIdOf(slug, swap),
              ensure: (prisma: Db, newId?: string) => ensureMealStoryFood(prisma, loaded, swap, newId),
            })),
          ]
        : []),
      ...balanceFoods(loaded).map(({ id, name }) => ({
        name,
        sourceId: balanceSourceIdOf(slug, id),
        ensure: (prisma: Db, newId?: string) => ensureBalanceFood(prisma, loaded, id, newId),
      })),
    ];
  });

const ensureCatalogFood = async (
  prisma: Db,
  slug: string,
  sourceId: string,
  values: NonNullable<ReturnType<typeof recipeFoodValues>>,
  newId?: string,
): Promise<MealStoryFoodResultType> => {
  const allergens = serializeFoodAllergenMetadata(inferFoodAllergens(values.ingredients));
  const nutrition = {
    dishType: values.dishType,
    cuisine: values.cuisine,
    ingredientsJson: JSON.stringify(values.ingredients),
    ...allergens,
    servingG: values.servingG,
    kcal: values.kcal,
    carbG: values.carbG,
    proteinG: values.proteinG,
    fatG: values.fatG,
    sodiumMg: values.sodiumMg,
    sugarG: values.sugarG,
    kcalPer100g: values.kcalPer100g,
    nutrientsPer100gJson: values.nutrientsPer100gJson,
    nutritionFrom: null,
    sourceCategory: '건강식단',
    active: true,
  };

  const existing = await prisma.foodItem.findFirst({ where: { source: 'manual', sourceId } });
  if (existing) {
    const row = await prisma.foodItem.update({ where: { id: existing.id }, data: nutrition });
    return { foodId: row.id, name: values.name, dishType: values.dishType };
  }

  // 같은 이름의 음식이 있으면 '(건강식단)', 다른 스토리가 그 이름까지 썼으면 slug 까지 붙인다.
  for (const name of [values.name, `${values.name}(건강식단)`, `${values.name}(건강식단·${slug})`]) {
    const nameNorm = normalizeTerm(name);
    if (await prisma.foodItem.findUnique({ where: { nameNorm }, select: { id: true } })) continue;
    try {
      const row = await prisma.foodItem.create({
        data: {
          ...(newId ? { id: newId } : {}),
          name,
          nameNorm,
          aliasesJson: '[]',
          aliasNormsJson: '[]',
          source: 'manual',
          sourceId,
          ...nutrition,
        },
      });
      return { foodId: row.id, name: values.name, dishType: values.dishType };
    } catch (e) {
      // 두 사람이 동시에 처음 눌렀다 — 먼저 만든 행을 쓴다.
      const raced = await prisma.foodItem.findFirst({ where: { source: 'manual', sourceId } });
      if (raced) return { foodId: raced.id, name: values.name, dishType: values.dishType };
      throw e;
    }
  }
  throw new MealStoryFoodError('name_taken', `'${values.name}' 이름의 음식이 이미 있습니다`);
};
