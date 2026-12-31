import { MealItemRecipe, type MealItemRecipeType, type MealRecipeNutrientType, type MealRecipeValuesType } from '@repo/api-contract';

// 식단 항목에 남긴 '실제로 넣은 재료'(meal_items.recipeJson, 2026-12-31) — 읽기·쓰기와, 그 1인분 값을 카탈로그 행의 모양으로 바꾸기.
// 뺀 재료·바꾼 재료대로의 값은 항목마다 달라 카탈로그 음식으로 만들지 않는다. 영양 점검·통계는 항목의 카탈로그 행(레시피 그대로)
// 자리에 이 값을 끼워 읽는다 — 달걀을 뺀 비빔국수의 식이섬유가 달걀 든 비율로 셈해지지 않게.

/** 손상된 값은 없는 것으로 — 열량 스냅샷은 항목에 따로 있어 기록은 그대로 읽힌다. */
export const parseMealItemRecipe = (json: string | null | undefined): MealItemRecipeType | null => {
  if (!json) return null;
  try {
    const parsed = MealItemRecipe.safeParse(JSON.parse(json));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
};

export const mealItemRecipeToJson = (recipe: MealItemRecipeType | null | undefined): string | null =>
  recipe ? JSON.stringify(recipe) : null;

export const RECIPE_PER100_KEYS: readonly Exclude<MealRecipeNutrientType, 'kcal'>[] = [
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

/** 레시피 1인분 값 → 카탈로그 행의 영양 칸(1인분 값 + 100g당 값). 레시피 음식을 만들 때와 항목의 값을 읽을 때가 같이 쓴다. */
export const recipeCatalogNutrition = (perServing: MealRecipeValuesType, servingG: number) => {
  const per100 = (v: number | undefined): number | null => (v === undefined || servingG <= 0 ? null : round2((v * 100) / servingG));
  const nutrients: Record<string, number> = {};
  for (const k of RECIPE_PER100_KEYS) {
    const v = per100(perServing[k]);
    if (v !== null) nutrients[k] = v;
  }
  return {
    servingG,
    kcal: perServing.kcal ?? null,
    carbG: perServing.carbG ?? null,
    proteinG: perServing.proteinG ?? null,
    fatG: perServing.fatG ?? null,
    sodiumMg: perServing.sodiumMg ?? null,
    sugarG: perServing.sugarG ?? null,
    kcalPer100g: per100(perServing.kcal),
    nutrientsPer100gJson: Object.keys(nutrients).length > 0 ? JSON.stringify(nutrients) : null,
  };
};
