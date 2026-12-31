import { z } from 'zod';
import { MEAL_MAX_RECIPE_ADDED, MEAL_MAX_RECIPE_ADDED_NAME, MEAL_MAX_RECIPE_CHANGES } from '../constants.js';

// 건강식단 레시피로 기록할 때 실제로 넣은 재료(2026-12-31) — 뺀 재료와 바꾼 재료를 기록 항목이 들고 있는다. 조합마다 카탈로그
// 음식을 만들지 않는다: 재료 아홉에 빼기·바꾸기를 더하면 한 편에 만 가지가 넘고, 통계에서도 같은 음식이 조합마다 갈린다.
// 음식은 레시피 하나('반반 비빔국수')로 두고, 고른 것과 그 고른 대로의 1인분 값만 항목에 남긴다.
// 넣은 재료(2027-01-01) — 레시피에 없는 것도 흔한 재료 목록(content/meal-pantry)에서 보통 넣는 양으로 더한다. 목록에 없으면 이름만
// 남기고 값은 세지 않는다(지어내지 않는다).
// 셈(1인분 값·한 줄 말)은 zod 없는 meal-recipe.aggregates.ts — 웹이 고르는 동안 보인 값과 서버가 저장하는 값이 같다.

/** 레시피 1인분 값의 종류 — 건강식단 스토리가 다루는 영양 값과 같다. */
export const MealRecipeNutrient = z.enum([
  'kcal',
  'carbG',
  'proteinG',
  'fatG',
  'sugarG',
  'fiberG',
  'sodiumMg',
  'potassiumMg',
  'calciumMg',
  'vitaminCMg',
]);
export type MealRecipeNutrientType = z.infer<typeof MealRecipeNutrient>;

// 스토리 slug·재료 id — 원고의 이름 규칙(소문자·숫자·붙임표).
const RecipeId = z
  .string()
  .max(60)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);

/** 영양 값 묶음 — 모르는 값은 칸이 없다(0 이 아니다). */
export const MealRecipeValues = z.record(MealRecipeNutrient, z.number().nonnegative());
export type MealRecipeValuesType = z.infer<typeof MealRecipeValues>;

/** 넣은 재료의 양 — 음식의 양(조금·보통·많이)과 같은 배수. */
export const MealRecipePortion = z.enum(['small', 'normal', 'large']);
export type MealRecipePortionType = z.infer<typeof MealRecipePortion>;

/** 레시피에 없는데 넣은 재료 — id 는 흔한 재료 목록의 것, 목록에 없어 이름만 적은 것은 null(값을 모른다). */
export const MealRecipeAdded = z.object({
  id: RecipeId.nullable(),
  name: z.string().trim().min(1).max(MEAL_MAX_RECIPE_ADDED_NAME),
  portion: MealRecipePortion.default('normal'),
});
export type MealRecipeAddedType = z.infer<typeof MealRecipeAdded>;

/** 고른 것 — 저장할 때 보낸다. 값은 보내지 않는다(서버가 센다). */
export const MealRecipePick = z.object({
  slug: RecipeId,
  // 안 넣은 재료(레시피 재료 id).
  removed: z.array(RecipeId).max(MEAL_MAX_RECIPE_CHANGES),
  // 바꾼 재료 — 레시피 재료 id → 대신 넣은 것의 id.
  swaps: z
    .record(RecipeId, RecipeId)
    .refine((v) => Object.keys(v).length <= MEAL_MAX_RECIPE_CHANGES, '바꾼 재료가 너무 많습니다'),
  // 넣은 재료 — 이 칸이 없던 기록·화면은 빈 것으로 본다.
  added: z.array(MealRecipeAdded).max(MEAL_MAX_RECIPE_ADDED).default([]),
});
export type MealRecipePickType = z.infer<typeof MealRecipePick>;

/**
 * 기록 항목에 남는 것 — 고른 것과 저장할 때의 스냅샷. 원고가 바뀌거나 내려가도 기록은 그대로 읽힌다.
 * 레시피 그대로면 남기지 않는다(null — 카탈로그 음식이 곧 그 값이다).
 */
export const MealItemRecipe = MealRecipePick.extend({
  /** '달걀 대신 두부 · 오이 뺌 · 배추김치(조금) 넣음'. */
  summary: z.string().max(1000),
  /** 고른 대로의 1인분 무게(g)와 값 — 항목의 kcal·단백질·나트륨은 여기에 먹은 양을 곱한 것이다. */
  servingG: z.number().nonnegative(),
  values: MealRecipeValues,
});
export type MealItemRecipeType = z.infer<typeof MealItemRecipe>;

const RecipePart = z.object({
  id: z.string(),
  /** 단추에 적는 이름('달걀'). */
  label: z.string(),
  /** 양까지 — '삶은 달걀 1개 50g'. */
  detail: z.string(),
  /** 1인분에 드는 무게(g)와 그 무게의 값(반올림 전). */
  grams: z.number(),
  values: MealRecipeValues,
});

/** 레시피의 재료 하나와 대신 넣을 수 있는 것들(원고에 적힌 것만 — 없으면 빈 목록). */
export const MealRecipeIngredient = RecipePart.extend({
  options: z.array(RecipePart),
  /** 뺐을 때 대신 넣었는지 물어볼 재료 — 흔한 재료 목록(pantry)의 id. options 와 겹치지 않는다. */
  similar: z.array(z.string()),
  /** 냉장고 바꿔 보기 장면에서 이 재료의 칸 차례 — 고른 조합('0201')을 재료로 옮긴다. 바꿔 보기에 없으면 null. */
  slot: z.number().int().nullable(),
});
export type MealRecipeIngredientType = z.infer<typeof MealRecipeIngredient>;

/** 흔한 재료 하나 — 보통 넣는 양과 그 양의 값(이 레시피가 세는 영양소만). */
export const MealRecipePantryItem = RecipePart.extend({
  /** 묶음 이름('김치·채소·과일'). */
  group: z.string(),
  /** 찾을 때만 쓰는 다른 이름('계란'·'스팸'). */
  aliases: z.array(z.string()),
});
export type MealRecipePantryItemType = z.infer<typeof MealRecipePantryItem>;

/** 기록 화면이 재료를 펼쳐 놓는 데 쓰는 레시피 — GET /meal-stories/:slug/recipe. */
export const MealRecipeParts = z.object({
  slug: z.string(),
  name: z.string(),
  ingredients: z.array(MealRecipeIngredient),
  /** 넣을 수 있는 흔한 재료 — 묶음 차례대로. */
  pantry: z.array(MealRecipePantryItem),
});
export type MealRecipePartsType = z.infer<typeof MealRecipeParts>;
