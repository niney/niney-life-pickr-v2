import type { PrismaClient } from '@prisma/client';
import {
  isBaseMealRecipe,
  isMealRecipePickKnown,
  mealRecipeSummary,
  mealRecipeTotals,
  mealRecipeUsed,
  type FoodDishTypeType,
  type MealItemRecipeType,
  type MealRecipePickType,
} from '@repo/api-contract';
import { mealPantry, mealRecipePartsOf } from './meal-pantry.js';
import { ensureMealStoryFood, mealStoryFoodIds } from './meal-story.service.js';
import type { MealStoryStore } from './meal-story.store.js';

// 기록에 적은 '실제로 넣은 재료'를 원고로 풀기(2026-12-31) — 고른 것(뺀 재료·바꾼 재료·넣은 재료)만 받아 1인분 값은 서버가 센다.

export interface ResolvedMealRecipe {
  /** 레시피 음식('반반 비빔국수') — 재료를 바꿔도 같은 음식이라 기록 상세의 이야기 연결과 통계가 하나로 이어진다. */
  foodId: string;
  dishType: FoodDishTypeType;
  /** 레시피 그대로면 null — 카탈로그 음식의 값이 곧 그 값이다. */
  recipe: MealItemRecipeType | null;
}

export class MealRecipeResolver {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly store: Pick<MealStoryStore, 'get'>,
  ) {}

  /** 그 편을 볼 수 없거나 레시피에 없는 재료를 가리키면(원고가 바뀌었으면) null. 재료를 모두 뺐어도 null. */
  async resolve(pick: MealRecipePickType, opts: { includeDrafts: boolean }): Promise<ResolvedMealRecipe | null> {
    const loaded = await this.store.get(pick.slug, opts);
    const parts = loaded ? mealRecipePartsOf(loaded, await mealPantry()) : null;
    const spec = loaded?.script.recipe;
    if (!loaded || !parts || !spec) return null;
    if (!isMealRecipePickKnown(parts, pick) || mealRecipeUsed(parts, pick).length === 0) return null;
    const foodId =
      (await mealStoryFoodIds(this.prisma, [pick.slug])).get(pick.slug)?.recipe ??
      (await ensureMealStoryFood(this.prisma, loaded)).foodId;
    if (isBaseMealRecipe(pick)) return { foodId, dishType: spec.dishType, recipe: null };
    return {
      foodId,
      dishType: spec.dishType,
      recipe: {
        slug: pick.slug,
        removed: [...new Set(pick.removed)],
        swaps: { ...pick.swaps },
        // 목록의 이름으로 — 보낸 이름을 그대로 믿지 않는다. 목록에 없는 것은 적은 이름 그대로(값은 세지 않는다).
        added: pick.added.map((a) => ({ ...a, name: parts.pantry.find((i) => i.id === a.id)?.label ?? a.name })),
        summary: mealRecipeSummary(parts, pick),
        ...mealRecipeTotals(parts, pick),
      },
    };
  }
}
