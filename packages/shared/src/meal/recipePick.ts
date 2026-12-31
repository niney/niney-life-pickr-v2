import {
  isBaseMealRecipe,
  type MealItemRecipeType,
  type MealRecipePartsType,
  type MealRecipePickType,
} from '@repo/api-contract';

// 건강식단 레시피에서 실제로 넣은 재료 고르기(2026-12-31) — 기록 화면의 재료 단추가 쓰는 셈. 고른 것만 들고 다니고(값은 서버가 센다),
// 레시피 그대로로 돌아오면 null 로 둔다 — 고름이 없는 기록과 같은 뜻이다.

/** 고름이 없을 때의 시작 — 레시피 그대로. */
export const emptyRecipePick = (slug: string): MealRecipePickType => ({ slug, removed: [], swaps: {} });

/** 저장된 항목의 스냅샷 → 고른 것만(보낼 때 값은 싣지 않는다). */
export const recipePickOf = (recipe: MealItemRecipeType | MealRecipePickType | null | undefined): MealRecipePickType | null =>
  recipe ? { slug: recipe.slug, removed: [...recipe.removed], swaps: { ...recipe.swaps } } : null;

/** 지금 레시피에 있는 재료만 남긴 고름 — 원고가 바뀐 뒤 옛 기록을 고칠 때, 없는 재료를 가리킨 채 보내지 않게. */
export const knownRecipePick = (parts: MealRecipePartsType, pick: MealRecipePickType): MealRecipePickType => {
  const byId = new Map(parts.ingredients.map((i) => [i.id, i]));
  const removed = pick.removed.filter((id) => byId.has(id));
  return {
    slug: pick.slug,
    removed,
    swaps: Object.fromEntries(
      Object.entries(pick.swaps).filter(([id, to]) => !removed.includes(id) && byId.get(id)?.options.some((o) => o.id === to)),
    ),
  };
};

const settle = (pick: MealRecipePickType): MealRecipePickType | null => (isBaseMealRecipe(pick) ? null : pick);

const without = (swaps: Record<string, string>, id: string): Record<string, string> =>
  Object.fromEntries(Object.entries(swaps).filter(([key]) => key !== id));

/** 재료 단추 — 넣은 것이면 빼고, 뺐거나 바꾼 것이면 레시피대로 되돌린다. */
export const toggleRecipeIngredient = (pick: MealRecipePickType, id: string): MealRecipePickType | null =>
  settle(
    pick.removed.includes(id) || pick.swaps[id] !== undefined
      ? { ...pick, removed: pick.removed.filter((r) => r !== id), swaps: without(pick.swaps, id) }
      : { ...pick, removed: [...pick.removed, id] },
  );

/** 대신 넣은 것 단추 — 고르면 그것으로 바꾸고, 고른 것을 다시 누르면 안 넣은 것으로 돌아간다. */
export const chooseRecipeSwap = (pick: MealRecipePickType, id: string, to: string): MealRecipePickType | null =>
  settle(
    pick.swaps[id] === to
      ? { ...pick, removed: [...pick.removed.filter((r) => r !== id), id], swaps: without(pick.swaps, id) }
      : { ...pick, removed: pick.removed.filter((r) => r !== id), swaps: { ...pick.swaps, [id]: to } },
  );

/** 냉장고 바꿔 보기의 조합('0201' — 칸마다 고른 차례) → 고른 재료. */
export const recipePickOfSwap = (parts: MealRecipePartsType, swap: string): MealRecipePickType | null => {
  const swaps: Record<string, string> = {};
  for (const ing of parts.ingredients) {
    if (ing.slot === null) continue;
    const option = ing.options[Number(swap[ing.slot] ?? '0') - 1];
    if (option) swaps[ing.id] = option.id;
  }
  return settle({ slug: parts.slug, removed: [], swaps });
};
