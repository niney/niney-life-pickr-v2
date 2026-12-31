import type {
  MealRecipeAddedType,
  MealRecipeNutrientType,
  MealRecipePantryItemType,
  MealRecipePartsType,
  MealRecipePickType,
  MealRecipePortionType,
  MealRecipeValuesType,
} from './schemas/meal-recipe.js';

// 건강식단 레시피에서 뺀 재료·바꾼 재료대로의 1인분 셈 — 웹(고르는 동안 보이는 열량)과 서버(저장하는 값)가 같은 함수를 쓴다.
// zod 없는 모듈(웹이 값으로 import 해도 스키마가 번들에 딸려 오지 않게). 타입만 스키마에서 가져온다.

/** 단위대로 반올림 — mg·kcal·% 는 정수, g 은 10 미만이면 소수 한 자리. */
export const roundForUnit = (value: number, unit: string): number => {
  if (unit === 'g') return value < 10 ? Math.round(value * 10) / 10 : Math.round(value);
  return Math.round(value);
};

const unitOf = (key: MealRecipeNutrientType): string => (key === 'kcal' ? 'kcal' : key.endsWith('Mg') ? 'mg' : 'g');

type Changes = Pick<MealRecipePickType, 'removed' | 'swaps' | 'added'>;
type Parts = Pick<MealRecipePartsType, 'ingredients' | 'pantry'>;

/** 넣은 재료의 양 배수 — 음식의 양(@repo/utils MEAL_PORTION_FACTOR)과 같은 값이다(테스트가 맞춰 본다). */
export const MEAL_RECIPE_PORTION_FACTOR: Readonly<Record<MealRecipePortionType, number>> = { small: 0.6, normal: 1, large: 1.5 };

const PORTION_WORD: Readonly<Record<MealRecipePortionType, string>> = { small: '(조금)', normal: '', large: '(많이)' };

/** 넣은 재료의 열쇠 — 목록의 것은 id, 이름만 적은 것은 이름. */
export const mealRecipeAddedKey = (added: Pick<MealRecipeAddedType, 'id' | 'name'>): string => added.id ?? `name:${added.name}`;

/** 레시피 그대로인가 — 뺀 것도 바꾼 것도 넣은 것도 없다. */
export const isBaseMealRecipe = (pick: Changes): boolean =>
  pick.removed.length === 0 && Object.keys(pick.swaps).length === 0 && pick.added.length === 0;

/** 같은 고름인가 — 적은 차례는 보지 않는다. */
export const sameMealRecipePick = (a: MealRecipePickType, b: MealRecipePickType): boolean => {
  const key = (p: MealRecipePickType): string =>
    JSON.stringify([
      p.slug,
      [...new Set(p.removed)].sort(),
      Object.entries(p.swaps).sort(([x], [y]) => (x < y ? -1 : 1)),
      p.added.map((x) => `${mealRecipeAddedKey(x)}|${x.portion}`).sort(),
    ]);
  return key(a) === key(b);
};

/** 이 레시피에 없는 재료·대신 넣을 것을 가리키지 않는가(원고가 바뀌면 옛 고름이 어긋날 수 있다). 한 재료를 빼면서 바꿀 수도 없다. */
export const isMealRecipePickKnown = (parts: Parts, pick: Changes): boolean => {
  const byId = new Map(parts.ingredients.map((i) => [i.id, i]));
  const pantry = new Set(parts.pantry.map((i) => i.id));
  return (
    pick.added.every((a) => a.id === null || pantry.has(a.id)) &&
    pick.removed.every((id) => byId.has(id)) &&
    Object.entries(pick.swaps).every(
      ([id, to]) => !pick.removed.includes(id) && (byId.get(id)?.options.some((o) => o.id === to) ?? false),
    )
  );
};

/** 고른 대로 실제로 넣은 재료 가운데 값을 아는 것 — 뺀 것은 없고, 바꾼 것은 대신 넣은 것으로, 넣은 것은 양만큼. */
export const mealRecipeUsed = (parts: Parts, pick: Changes): Array<{ id: string; grams: number; values: MealRecipeValuesType }> => {
  const pantry = new Map<string, MealRecipePantryItemType>(parts.pantry.map((i) => [i.id, i]));
  return [
    ...parts.ingredients.flatMap((ing) => {
      if (pick.removed.includes(ing.id)) return [];
      const to = pick.swaps[ing.id];
      return [(to === undefined ? undefined : ing.options.find((o) => o.id === to)) ?? ing];
    }),
    ...pick.added.flatMap((a) => {
      const item = a.id === null ? undefined : pantry.get(a.id);
      if (!item) return [];
      const f = MEAL_RECIPE_PORTION_FACTOR[a.portion];
      const values: MealRecipeValuesType = {};
      for (const [key, v] of Object.entries(item.values) as Array<[MealRecipeNutrientType, number]>) values[key] = v * f;
      return [{ id: item.id, grams: item.grams * f, values }];
    }),
  ];
};

/** 고른 대로의 1인분 무게와 값. 값을 하나도 모르는 영양소는 칸이 없다. */
export const mealRecipeTotals = (parts: Parts, pick: Changes): { servingG: number; values: MealRecipeValuesType } => {
  const used = mealRecipeUsed(parts, pick);
  const sums: MealRecipeValuesType = {};
  for (const u of used) {
    for (const [key, v] of Object.entries(u.values) as Array<[MealRecipeNutrientType, number]>) sums[key] = (sums[key] ?? 0) + v;
  }
  const values: MealRecipeValuesType = {};
  for (const [key, v] of Object.entries(sums) as Array<[MealRecipeNutrientType, number]>) values[key] = roundForUnit(v, unitOf(key));
  return { servingG: Math.round(used.reduce((s, u) => s + u.grams, 0)), values };
};

/** 한 줄 말 — '달걀 대신 두부 · 오이·상추 뺌 · 배추김치(조금)·들깨가루(열량 모름) 넣음'. 레시피 그대로면 빈 글. */
export const mealRecipeSummary = (parts: Parts, pick: Changes): string => {
  const swapped = parts.ingredients.flatMap((ing) => {
    const to = pick.swaps[ing.id];
    const option = to === undefined ? undefined : ing.options.find((o) => o.id === to);
    return option && !pick.removed.includes(ing.id) ? [`${ing.label} 대신 ${option.label}`] : [];
  });
  const removed = parts.ingredients.filter((ing) => pick.removed.includes(ing.id)).map((ing) => ing.label);
  const label = new Map(parts.pantry.map((i) => [i.id, i.label]));
  const added = pick.added.map((a) =>
    a.id === null ? `${a.name}(열량 모름)` : `${label.get(a.id) ?? a.name}${PORTION_WORD[a.portion]}`,
  );
  return [
    ...swapped,
    ...(removed.length > 0 ? [`${removed.join('·')} 뺌`] : []),
    ...(added.length > 0 ? [`${added.join('·')} 넣음`] : []),
  ].join(' · ');
};
