import type {
  MealRecipePartsType,
  MealRecipeValuesType,
  MealStoryFigureType,
  MealStoryIngredientType,
  MealStoryListItemType,
  MealStoryNutrientType,
  MealStoryNutritionRowType,
  MealStoryScaleFoodType,
  MealStorySceneType,
  MealStoryType,
} from '@repo/api-contract';
import {
  MEAL_STORY_BUILTIN_SOURCES,
  MEAL_STORY_NUTRIENTS,
  MEAL_STORY_RECIPE_NUTRIENTS,
  SODIUM_TO_SALT,
  cautionText,
  fractionOf,
  kdriFigure,
  roundForUnit,
} from './meal-story.defs.js';
import type {
  MealStoryFoodsFileType,
  MealStoryPer100CountsType,
  MealStoryPer100Type,
  MealStoryScriptSceneType,
  MealStoryScriptType,
  MealStoryValueRefType,
} from './meal-story.script.js';

// 원고 → 화면이 받는 스토리. 숫자는 여기서 모두 계산한다(원고에는 가리키는 말만 있다). 순수 함수 — 파일·DB 를 모른다.
// 못 푼 가리킴(없는 식품·출처·단계)은 issues 로 모은다. 서버는 issues 가 있어도 보여 주고(값은 null), 점검 스크립트와
// 내용 테스트는 issues 를 실패로 센다.

/** 원고만으로 아는 재료 — 흔한 재료 목록(pantry)과 권할 것(similar)은 meal-pantry.ts 가 붙인다. */
export type MealRecipeOwnParts = Omit<MealRecipePartsType, 'ingredients' | 'pantry'> & {
  ingredients: Array<Omit<MealRecipePartsType['ingredients'][number], 'similar'>>;
};

export interface ResolvedMealStory {
  story: MealStoryType;
  listItem: MealStoryListItemType;
  issues: string[];
  /**
   * 바꿔 보기의 조합(combos 키) → 그 조합의 1인분 영양(레시피 영양 표와 같은 줄) — [이 레시피로 기록]이 고른 조합의 값으로 음식을
   * 맞출 때 쓴다. 화면에는 열량·단백질·나트륨만 간다(swap 장면의 combos). 바꿔 보기가 없으면 빈 것.
   */
  swapNutrition: Record<string, { name: string; rows: MealStoryNutritionRowType[]; foods: string[] }>;
  /**
   * 기록 화면이 펼쳐 놓는 재료 — 재료마다의 1인분 값(반올림 전)과 바꿔 보기에 적힌 대신 넣을 것. 뺀 것·바꾼 것대로의 셈은
   * api-contract mealRecipeTotals 가 하고, 아무것도 안 바꾸면 영양정보 장면의 값과 같다. 레시피가 없으면 null.
   */
  recipeParts: MealRecipeOwnParts | null;
  /** 그 셈이 다루는 영양소 — 레시피 영양 표의 줄. */
  recipeNutrients: readonly MealStoryNutrientType[];
  /** 저울 음식의 기록용 원본. 화면에는 비교할 눈금만 보낸다. */
  balancePer100?: Map<string, MealStoryPer100Type>;
}

/** 바꿔 보기 조합의 수 상한 — 칸마다 고를 수의 곱. 화면이 조합마다의 값을 한꺼번에 받는다. */
export const MEAL_STORY_SWAP_COMBOS_MAX = 256;

interface FoodValues {
  label: string;
  per100: MealStoryPer100Type;
  source: string;
  /** 묶음 중앙값이면 — 제품 수와, 값을 적은 제품이 그보다 적은 영양소의 수. pick = 중앙값이 아니라 낮은·높은 쪽 값. */
  group?: { count: number; counts: MealStoryPer100CountsType; pick?: 'low' | 'high' };
  /** 음식 표준데이터의 한 그릇 무게(g). */
  servingG?: number;
  /** 100ml 당 값인 식품(음료·간장) — 양을 g 이 아니라 ml 로 적는다. */
  ml?: boolean;
}

const MY_BASIS = '내 최근 2주 하루 평균';

export const resolveMealStory = (
  script: MealStoryScriptType,
  foodsFile: MealStoryFoodsFileType | null,
  imageUrl: (file: string) => string | null,
): ResolvedMealStory => {
  const issues: string[] = [];
  const usedSources = new Set<string>();
  const scriptSources = new Map(script.sources.map((s) => [s.id, s]));

  const foods = new Map<string, FoodValues>();
  for (const spec of script.foods) {
    if (spec.manual) {
      if (!scriptSources.has(spec.manual.source)) issues.push(`식품 ${spec.id}: 출처 '${spec.manual.source}' 가 sources 에 없다`);
      foods.set(spec.id, { label: spec.label, per100: spec.manual.per100, source: spec.manual.source });
      continue;
    }
    const built = foodsFile?.foods[spec.id];
    if (!built) {
      issues.push(`식품 ${spec.id}: foods.json 에 값이 없다 — pnpm --filter friendly build:meal-stories 를 돌린다`);
      const db = spec.ref?.db ?? spec.group?.db;
      foods.set(spec.id, {
        label: spec.label,
        per100: {},
        source: db === 'processed-full' ? 'mfds-processed-full' : db === 'processed' ? 'mfds-processed' : db === 'dish' ? 'mfds-dish' : 'mfds-raw',
      });
      continue;
    }
    foods.set(spec.id, {
      label: spec.label,
      per100: built.per100,
      source: built.source,
      group: built.matched ? { count: built.matched.count, counts: built.matched.counts ?? {}, pick: built.matched.pick } : undefined,
      servingG: built.servingG,
      ml: built.basis === '100ml',
    });
  }

  const unitOf = (n: MealStoryNutrientType) => MEAL_STORY_NUTRIENTS[n].unit;
  const figure = (f: Partial<MealStoryFigureType> & { unit: string }): MealStoryFigureType => ({
    value: f.value ?? null,
    unit: f.unit,
    basis: f.basis ?? null,
    detail: f.detail ?? null,
    sources: f.sources ?? [],
    my: f.my ?? null,
    equivalent: f.equivalent ?? null,
  });

  const recipe = script.recipe ?? null;
  /**
   * 레시피 1인분 값 — subs 를 주면 그 재료(식품 id)를 대신 넣을 것(식품·그램·이름)으로 바꿔 센다(바꿔 보기). 레시피 영양 장면과
   * 같은 계산·반올림이라 아무것도 안 바꾼 조합은 영양정보 장면의 값과 같다.
   */
  const recipeFigure = (
    n: MealStoryNutrientType,
    part: string | undefined,
    where: string,
    subs?: ReadonlyMap<string, { food: string; grams: number; label: string }>,
  ): MealStoryFigureType => {
    const unit = unitOf(n);
    if (!recipe) {
      issues.push(`${where}: 레시피가 없는데 recipe 값을 가리킨다`);
      return figure({ unit });
    }
    const rows = recipe.ingredients
      .filter((i) => part === undefined || i.part === part)
      .map((i) => {
        const sub = subs?.get(i.food);
        return sub ? { ...i, ...sub } : i;
      });
    if (rows.length === 0) issues.push(`${where}: 묶음 '${part}' 에 든 재료가 없다`);
    let sum = 0;
    let known = 0;
    const missing: string[] = [];
    const sources = new Set<string>();
    for (const ing of rows) {
      const food = foods.get(ing.food);
      if (!food) {
        issues.push(`${where}: 재료 ${ing.label} 의 식품 '${ing.food}' 가 foods 에 없다`);
        missing.push(ing.label);
        continue;
      }
      const v = food.per100[n];
      if (v === null || v === undefined) {
        missing.push(ing.label);
        continue;
      }
      sum += (v * ing.grams) / 100;
      known += 1;
      sources.add(food.source);
    }
    for (const s of sources) usedSources.add(s);
    const labels = rows.map((r) => r.label);
    const basis =
      part === undefined
        ? '1인분'
        : `1인분 중 ${labels.slice(0, 4).join('·')}${labels.length > 4 ? ` 외 ${labels.length - 4}가지` : ''}`;
    return figure({
      value: known === 0 ? null : roundForUnit(sum / recipe.servings, unit),
      unit,
      basis,
      detail: missing.length > 0 && known > 0 ? `값을 모르는 재료(${missing.join('·')})는 빼고 셌어요` : null,
      sources: [...sources],
    });
  };

  // 묶음 중 일부 제품만 그 영양소를 적었으면 밝힌다(통밀 파스타 식이섬유 — 라벨에 없는 제품이 많다). 거의 다 적었으면
  // (열에 아홉 넘게) 밝히지 않는다 — 천 개 넘는 묶음에서 한두 개가 빈 것까지 화면에 덧말로 붙으면 소음이다.
  const partialNote = (food: FoodValues, n: MealStoryNutrientType): string | null => {
    const c = food.group?.counts[n];
    return food.group && c !== undefined && c < food.group.count * 0.9
      ? `${food.label}의 ${MEAL_STORY_NUTRIENTS[n].label} 값은 표시한 제품 ${c}개${food.group.pick ? '에서 고른 값' : '의 중앙값'}이에요`
      : null;
  };

  const valueFigure = (ref: MealStoryValueRefType, where: string): MealStoryFigureType => {
    if ('kdri' in ref) {
      usedSources.add('kdri-2020');
      const k = kdriFigure(ref.kdri, ref.sex);
      return figure({ value: k.value, unit: k.unit, basis: k.basis, detail: k.detail, sources: ['kdri-2020'] });
    }
    if ('food' in ref) {
      const unit = unitOf(ref.nutrient);
      const food = foods.get(ref.food);
      if (!food) {
        issues.push(`${where}: 식품 '${ref.food}' 가 foods 에 없다`);
        return figure({ unit });
      }
      const v = food.per100[ref.nutrient];
      if (v === null || v === undefined) issues.push(`${where}: ${food.label} 의 ${MEAL_STORY_NUTRIENTS[ref.nutrient].label} 값이 없다`);
      else usedSources.add(food.source);
      return figure({
        value: v === null || v === undefined ? null : roundForUnit((v * ref.grams) / 100, unit),
        unit,
        basis: `${food.label} ${ref.grams.toLocaleString('ko-KR')}${food.ml ? 'ml' : 'g'}`,
        detail: v === null || v === undefined ? null : partialNote(food, ref.nutrient),
        sources: v === null || v === undefined ? [] : [food.source],
      });
    }
    if ('dish' in ref) {
      // 식당 음식 한 그릇 — 100g당 값 × 표준데이터의 한 그릇 무게.
      const unit = unitOf(ref.nutrient);
      const food = foods.get(ref.dish);
      if (!food) {
        issues.push(`${where}: 식품 '${ref.dish}' 가 foods 에 없다`);
        return figure({ unit });
      }
      if (!food.servingG) {
        issues.push(`${where}: ${food.label} 의 한 그릇 무게가 없다 — 음식 표준데이터(ref.db dish)의 식품만 한 그릇으로 가리킨다`);
        return figure({ unit, basis: food.label });
      }
      const v = food.per100[ref.nutrient];
      if (v === null || v === undefined) issues.push(`${where}: ${food.label} 의 ${MEAL_STORY_NUTRIENTS[ref.nutrient].label} 값이 없다`);
      else usedSources.add(food.source);
      return figure({
        value: v === null || v === undefined ? null : roundForUnit((v * food.servingG) / 100, unit),
        unit,
        basis: `${food.label} 한 그릇 ${food.servingG.toLocaleString('ko-KR')}g`,
        sources: v === null || v === undefined ? [] : [food.source],
      });
    }
    if ('foods' in ref) {
      const unit = unitOf(ref.nutrient);
      let sum = 0;
      let complete = true;
      const parts: string[] = [];
      const notes: string[] = [];
      const sources = new Set<string>();
      for (const part of ref.foods) {
        const food = foods.get(part.food);
        const grams = `${part.grams.toLocaleString('ko-KR')}${food?.ml ? 'ml' : 'g'}`;
        if (!food) {
          issues.push(`${where}: 식품 '${part.food}' 가 foods 에 없다`);
          parts.push(`${part.food} ${grams}`);
          complete = false;
          continue;
        }
        parts.push(`${food.label} ${grams}`);
        const v = food.per100[ref.nutrient];
        if (v === null || v === undefined) {
          issues.push(`${where}: ${food.label} 의 ${MEAL_STORY_NUTRIENTS[ref.nutrient].label} 값이 없다`);
          complete = false;
          continue;
        }
        sum += (v * part.grams) / 100;
        sources.add(food.source);
        const note = partialNote(food, ref.nutrient);
        if (note) notes.push(note);
      }
      // 하나라도 모르면 합을 내지 않는다(반쪽 합은 틀린 값이다).
      if (complete) for (const s of sources) usedSources.add(s);
      return figure({
        value: complete ? roundForUnit(sum, unit) : null,
        unit,
        basis: parts.join(' + '),
        detail: complete && notes.length > 0 ? [...new Set(notes)].join(' · ') : null,
        sources: complete ? [...sources] : [],
      });
    }
    if ('recipe' in ref) return recipeFigure(ref.recipe, ref.part, where);
    if ('my' in ref) return figure({ unit: '', basis: MY_BASIS, my: ref.my });
    if (!scriptSources.has(ref.source)) issues.push(`${where}: 출처 '${ref.source}' 가 sources 에 없다`);
    usedSources.add(ref.source);
    return figure({ value: ref.value, unit: ref.unit, sources: [ref.source] });
  };

  // 나트륨을 가리키는 값인가 — 큰 숫자 장면에서 소금으로도 보여 준다.
  const isSodium = (ref: MealStoryValueRefType): boolean =>
    ('kdri' in ref && ref.kdri === 'sodium') ||
    ('my' in ref && ref.my === 'sodium') ||
    (('food' in ref || 'foods' in ref || 'dish' in ref) && ref.nutrient === 'sodiumMg') ||
    ('recipe' in ref && ref.recipe === 'sodiumMg');

  /** 큰 숫자 장면의 숫자 — 나트륨이면 소금 환산을 붙인다(내 기록은 화면이 같은 per 로 나눈다). */
  const statFigure = (ref: MealStoryValueRefType, where: string): MealStoryFigureType => {
    const f = valueFigure(ref, where);
    if (!isSodium(ref) || (f.value === null && !f.my)) return f;
    usedSources.add(SODIUM_TO_SALT.source);
    return {
      ...f,
      sources: [...f.sources, SODIUM_TO_SALT.source],
      equivalent: {
        label: SODIUM_TO_SALT.label,
        value: f.value === null ? null : roundForUnit(f.value / SODIUM_TO_SALT.per, SODIUM_TO_SALT.unit),
        unit: SODIUM_TO_SALT.unit,
        per: SODIUM_TO_SALT.per,
      },
    };
  };

  const asideLabel = (ref: MealStoryValueRefType, where: string): string => {
    if ('food' in ref || 'foods' in ref || 'dish' in ref) return MEAL_STORY_NUTRIENTS[ref.nutrient].label;
    if ('recipe' in ref) return MEAL_STORY_NUTRIENTS[ref.recipe].label;
    issues.push(`${where}: aside 는 food·recipe 값만 쓴다`);
    return '';
  };

  const ingredients: MealStoryIngredientType[] = (recipe?.ingredients ?? []).map((i) => ({
    label: i.label,
    grams: i.grams,
    note: i.note ?? null,
    food: foods.get(i.food)?.label ?? i.food,
    icon: i.icon ?? null,
  }));
  if (recipe) {
    for (const [k, i] of recipe.ingredients.entries()) {
      // 재료는 식품 id 로 가리킨다(바꿔 보기·기록에서 뺀 재료) — 같은 식품이 두 줄이면 어느 줄인지 모른다.
      if (recipe.ingredients.findIndex((o) => o.food === i.food) !== k) issues.push(`재료 ${i.label}: 식품 '${i.food}' 가 두 번 나온다 — 한 줄로 합친다`);
      if (!foods.has(i.food)) issues.push(`재료 ${i.label}: 식품 '${i.food}' 가 foods 에 없다`);
    }
  }

  // 레시피 영양 표의 줄 — 늘 보이는 줄 뒤에, 이 편의 영양정보 장면이 가리키는 그 밖의 영양소(칼슘)를 붙인다.
  const recipeNutrients: MealStoryNutrientType[] = [...MEAL_STORY_RECIPE_NUTRIENTS];
  for (const s of script.scenes) {
    if (s.type !== 'nutrition') continue;
    for (const n of s.nutrients) if (!recipeNutrients.includes(n)) recipeNutrients.push(n);
  }
  const nutritionRows = (keys: readonly MealStoryNutrientType[], where: string): MealStoryNutritionRowType[] =>
    keys.map((key) => ({ key, label: MEAL_STORY_NUTRIENTS[key].label, figure: recipeFigure(key, undefined, where) }));

  // 기록 화면의 재료 — 짧은 이름은 냉장고에 붙인 것, 없으면 식품 이름에서 괄호를 뗀 것('참깨(볶은 것)' → '참깨').
  const recipeParts = (): MealRecipeOwnParts | null => {
    if (!recipe) return null;
    const swap = script.scenes.find((s) => s.type === 'swap');
    const shelfLabel = new Map(
      (swap?.type === 'swap' ? swap.shelves : []).flatMap((sh) => sh.items.flatMap((it) => (it.label ? [[it.ingredient, it.label] as const] : []))),
    );
    const part = (id: string, grams: number, label: string, says: string) => {
      const food = foods.get(id);
      const values: MealRecipeValuesType = {};
      for (const n of recipeNutrients) {
        const v = food?.per100[n];
        if (v !== null && v !== undefined) values[n] = (v * grams) / 100 / recipe.servings;
      }
      return {
        id,
        label,
        detail: `${says} ${grams.toLocaleString('ko-KR')}${food?.ml ? 'ml' : 'g'}`,
        grams: grams / recipe.servings,
        values,
      };
    };
    return {
      slug: script.slug,
      name: recipe.name,
      ingredients: recipe.ingredients.map((i) => {
        const slot = swap?.type === 'swap' ? swap.slots.findIndex((sl) => sl.ingredient === i.food) : -1;
        const options = swap?.type === 'swap' && slot >= 0 ? swap.slots[slot]!.options : [];
        const label = shelfLabel.get(i.food) ?? (foods.get(i.food)?.label ?? i.label).replace(/\s*\([^)]*\)/g, '').trim();
        return {
          ...part(i.food, i.grams, label, i.label),
          options: options.map((o) => part(o.food, o.grams, o.label, [o.label, o.sub].filter(Boolean).join(' '))),
          slot: slot >= 0 ? slot : null,
        };
      }),
    };
  };

  const image = (file: string | undefined, where: string): string | null => {
    if (!file) return null;
    const url = imageUrl(file);
    if (!url) issues.push(`${where}: 사진 '${file}' 이 images/ 에 없다`);
    return url;
  };

  // 바꿔 보기 — 조합마다의 1인분 영양(기록용 전체 줄). 장면을 풀며 채운다.
  const swapNutrition: ResolvedMealStory['swapNutrition'] = {};

  const swapScene = (s: Extract<MealStoryScriptSceneType, { type: 'swap' }>, where: string): MealStorySceneType => {
    const ingredientOf = new Map((recipe?.ingredients ?? []).map((i) => [i.food, i]));
    if (!recipe) issues.push(`${where}: 레시피가 없다 — 바꿔 보기는 레시피 재료를 바꾼다`);
    const grams = (g: number, food: string): string => `${g.toLocaleString('ko-KR')}${foods.get(food)?.ml ? 'ml' : 'g'}`;
    const slotOf = new Map(s.slots.map((sl, k) => [sl.ingredient, k]));
    const placed = new Set<string>();
    const shelves = s.shelves.map((sh) => ({
      shelf: sh.shelf,
      items: sh.items.map((it) => {
        const ing = ingredientOf.get(it.ingredient);
        if (recipe && !ing) issues.push(`${where}: 칸의 재료 '${it.ingredient}' 가 레시피에 없다`);
        if (placed.has(it.ingredient)) issues.push(`${where}: 재료 '${it.ingredient}' 를 두 칸에 놓았다`);
        placed.add(it.ingredient);
        return {
          label: it.label ?? ing?.label ?? it.ingredient,
          amount: ing ? grams(ing.grams, ing.food) : null,
          item: it.item ?? null,
          slot: slotOf.get(it.ingredient) ?? null,
        };
      }),
    }));
    for (const ing of recipe?.ingredients ?? []) {
      if (!placed.has(ing.food)) issues.push(`${where}: 레시피 재료 ${ing.label}('${ing.food}') 를 냉장고 칸에 놓지 않았다`);
    }
    const slots = s.slots.map((sl, k) => {
      const ing = ingredientOf.get(sl.ingredient);
      if (recipe && !ing) issues.push(`${where}: 바꿀 재료 '${sl.ingredient}' 가 레시피에 없다`);
      if (s.slots.findIndex((o) => o.ingredient === sl.ingredient) !== k) issues.push(`${where}: 재료 '${sl.ingredient}' 를 두 번 바꾼다`);
      const shelfItem = s.shelves.flatMap((sh) => sh.items).find((it) => it.ingredient === sl.ingredient);
      for (const o of sl.options) {
        if (!foods.has(o.food)) issues.push(`${where}: 대신 넣을 '${o.food}' 가 foods 에 없다`);
      }
      return {
        missing: sl.missing,
        options: [
          { label: shelfItem?.label ?? ing?.label ?? sl.ingredient, amount: ing ? grams(ing.grams, ing.food) : null, item: shelfItem?.item ?? null },
          ...sl.options.map((o) => ({
            label: o.label,
            amount: [o.sub, grams(o.grams, o.food)].filter(Boolean).join(' '),
            item: o.item ?? null,
          })),
        ],
      };
    });
    // 조합 — 칸마다 고른 차례(0 = 레시피 그대로)를 이은 글. 칸마다 고를 수의 곱만큼.
    const sizes = s.slots.map((sl) => sl.options.length + 1);
    const count = sizes.reduce((a, b) => a * b, 1);
    const combos: Extract<MealStorySceneType, { type: 'swap' }>['combos'] = {};
    if (count > MEAL_STORY_SWAP_COMBOS_MAX) {
      issues.push(`${where}: 조합이 ${count}가지 — ${MEAL_STORY_SWAP_COMBOS_MAX}가지까지(칸이나 대신 넣을 것을 줄인다)`);
    } else if (recipe) {
      const keys: number[][] = [[]];
      for (const size of sizes) keys.splice(0, keys.length, ...keys.flatMap((k) => Array.from({ length: size }, (_, i) => [...k, i])));
      for (const pick of keys) {
        const key = pick.join('');
        const subs = new Map<string, { food: string; grams: number; label: string }>();
        const changed: string[] = [];
        pick.forEach((p, k) => {
          const sl = s.slots[k]!;
          const o = p > 0 ? sl.options[p - 1] : undefined;
          if (!o) return;
          subs.set(sl.ingredient, { food: o.food, grams: o.grams, label: o.label });
          changed.push(o.label);
        });
        const name = changed.length > 0 ? `${recipe.name}(${changed.join('·')})` : recipe.name;
        const rows = recipeNutrients.map((key2) => ({
          key: key2,
          label: MEAL_STORY_NUTRIENTS[key2].label,
          figure: recipeFigure(key2, undefined, where, subs),
        }));
        const v = (n: MealStoryNutrientType) => rows.find((r) => r.key === n)?.figure.value ?? null;
        combos[key] = { name, kcal: v('kcal'), proteinG: v('proteinG'), sodiumMg: v('sodiumMg') };
        swapNutrition[key] = {
          name,
          rows,
          foods: recipe.ingredients.map((i) => {
            const sub = subs.get(i.food);
            return sub ? (foods.get(sub.food)?.label ?? sub.food) : (foods.get(i.food)?.label ?? i.food);
          }),
        };
      }
    }
    const courses = (s.courses ?? []).map((c, k) => {
      const pick = s.slots
        .map((sl) => {
          const to = c.picks[sl.ingredient];
          if (to === undefined) return 0;
          const at = sl.options.findIndex((o) => o.food === to);
          if (at < 0) issues.push(`${where} 조합 ${k + 1}(${c.name}): '${sl.ingredient}' 대신 '${to}' 는 그 칸에 없다`);
          return at + 1;
        })
        .join('');
      for (const ing of Object.keys(c.picks)) {
        if (!slotOf.has(ing)) issues.push(`${where} 조합 ${k + 1}(${c.name}): '${ing}' 는 바꿀 재료가 아니다`);
      }
      return { name: c.name, say: c.say ?? null, pick };
    });
    return { type: 'swap', title: s.title, basis: s.basis ?? null, shelves, slots, combos, courses, note: s.note ?? null };
  };

  // 따라가기 장면의 합계(이름 → 끝까지 쌓인 값) — 뒤의 따라가기 장면이 견준다(versus). 장면은 앞에서부터 차례로 푼다.
  const journeyTotals = new Map<string, number | null>();
  // 한 상 장면의 합계(이름 → 그릇들의 합) — 뒤의 한 상 장면이 견준다.
  const spreadTotals = new Map<string, number | null>();

  /**
   * 옆 글 뒤에 양을 붙인다('편의점 · 250g' · '식당 한 그릇 · 400g') — 식품은 원고의 그램, 한 그릇은 표준데이터의 무게.
   * 원고가 양을 따로 적으면 가리킴과 어긋날 수 있어 서버가 붙인다(따라가기의 정류장·한 상의 그릇).
   */
  const withAmount = (sub: string | undefined, ref: MealStoryValueRefType): string | null => {
    const food = 'food' in ref ? foods.get(ref.food) : 'dish' in ref ? foods.get(ref.dish) : undefined;
    const amount =
      'food' in ref
        ? `${ref.grams.toLocaleString('ko-KR')}${food?.ml ? 'ml' : 'g'}`
        : 'dish' in ref && food?.servingG
          ? `${food.servingG.toLocaleString('ko-KR')}g`
          : null;
    return [sub, amount].filter((x): x is string => !!x).join(' · ') || null;
  };

  const balancePer100 = new Map<string, MealStoryPer100Type>();
  const balanceScene = (s: Extract<MealStoryScriptSceneType, { type: 'balance' }>, where: string): MealStorySceneType => {
    const seen = new Set<string>();
    const protein = foods.get(s.reference.food)?.per100.proteinG;
    const target = protein ? protein * s.reference.grams : 0; // 100으로 나누기 전 값끼리 견준다.
    const resolveScaleItem = (item: typeof s.options[number]): MealStoryScaleFoodType | null => {
      const id = item.food;
      const f = foods.get(id);
      if (seen.has(id)) {
        issues.push(`${where}: 저울에 '${id}'가 두 번 있다`);
        return null;
      }
      seen.add(id);
      const p = f?.per100.proteinG;
      const kcal = f?.per100.kcal;
      if (!f || f.ml || !p || kcal == null) {
        issues.push(`${where}: 저울 음식 '${id}'의 100g당 단백질과 열량을 확인한다`);
        return null;
      }
      if (!target) return null;
      const matchG = Math.round(target / p);
      if (matchG < 1 || matchG > 300) {
        issues.push(`${where}: '${id}'의 균형점이 1~300g 밖이다`);
        return null;
      }
      usedSources.add(f.source);
      balancePer100.set(id, f.per100);
      // 가장 가까운 1g과 그 양의 앞뒤 2%까지. 표시값이 아닌 원래 단백질로 판정한다.
      const low = Math.min(matchG, Math.ceil((target * 0.98) / p));
      const high = Math.max(matchG, Math.floor(target / (p * 0.98)));
      const max = Math.min(400, Math.max(100, Math.ceil(matchG / 50) * 75));
      // 기록과 같은 순서로 1인분 값 × 인분 수를 반올림한다. 경곗값에서 표시가 다르지 않게 한다.
      const at = (v: number, g: number, digits: number) =>
        Number((((v * item.servingG) / 100) * (g / item.servingG)).toFixed(digits));
      const values = Array.from({ length: max + 1 }, (_, g): [number, number] => [at(p, g, 1), at(kcal, g, 0)]);
      const detail = f.group
        ? `${f.label} · 제품 ${f.group.count.toLocaleString('ko-KR')}개의 ${f.group.pick ? (f.group.pick === 'low' ? '낮은 쪽 값' : '높은 쪽 값') : '중앙값'}`
        : null;
      return { id, label: f.label, short: item.short, icon: item.icon, servingG: item.servingG, source: f.source, detail, matchG, near: [low, high], values };
    };
    const reference = resolveScaleItem(s.reference);
    const options = s.options.map(resolveScaleItem).filter((v): v is MealStoryScaleFoodType => v !== null);
    return { type: 'balance', title: s.title, basis: s.basis, note: s.note, reference, options };
  };

  const scene = (s: MealStoryScriptSceneType, i: number): MealStorySceneType => {
    const where = `장면 ${i + 1}(${s.type})`;
    switch (s.type) {
      case 'cover':
        return {
          type: 'cover',
          kicker: s.kicker,
          title: s.title,
          subtitle: s.subtitle ?? null,
          image: image(s.image ?? script.cover, where),
        };
      case 'stat':
        return {
          type: 'stat',
          title: s.title,
          figures: s.figures.map((f, k) => ({ label: f.label, figure: statFigure(f.value, `${where} 숫자 ${k + 1}`) })),
          note: s.note ?? null,
        };
      case 'bars': {
        const bars = s.bars.map((b, k) => ({
          label: b.label,
          figure: valueFigure(b.value, `${where} 막대 ${k + 1}`),
          aside: b.aside
            ? { label: asideLabel(b.aside, `${where} 막대 ${k + 1}`), figure: valueFigure(b.aside, `${where} 막대 ${k + 1} 옆 값`) }
            : null,
          highlight: b.highlight ?? false,
        }));
        // 둘을 견주는 장면이고 단위가 같으면 — 작은 쪽이 큰 쪽의 '약 N분의 1'. 강조한 막대가 큰 쪽이면(한 접시가 권장량보다
        // 많다) 그 막대에 '약 N배'라고 한다 — 기준 막대에 '2분의 1'을 붙이면 거꾸로 읽힌다.
        const [a, b] = bars;
        let fraction: { bar: number; denominator: number; multiple: boolean } | null = null;
        if (bars.length === 2 && a && b && a.figure.value !== null && b.figure.value !== null && a.figure.unit === b.figure.unit) {
          const small = a.figure.value <= b.figure.value ? 0 : 1;
          const large = 1 - small;
          const denominator = fractionOf(Math.min(a.figure.value, b.figure.value), Math.max(a.figure.value, b.figure.value));
          const multiple = bars[large]!.highlight && !bars[small]!.highlight;
          if (denominator !== null) fraction = { bar: multiple ? large : small, denominator, multiple };
        }
        return { type: 'bars', title: s.title, bars, fraction, note: s.note ?? null };
      }
      case 'lineup':
        return {
          type: 'lineup',
          title: s.title,
          basis: s.basis ?? null,
          rows: s.rows.map((r, k) => ({
            label: r.label,
            // 한 그릇 값이면 옆 글을 안 적어도 그 무게를 보인다 — 한 그릇의 크기가 값의 절반이다(우동 1,000g · 김밥 250g).
            sub: r.sub ?? ('dish' in r.value && foods.get(r.value.dish)?.servingG ? `${foods.get(r.value.dish)!.servingG!.toLocaleString('ko-KR')}g` : null),
            figure: valueFigure(r.value, `${where} 줄 ${k + 1}`),
            icon: r.icon ?? null,
            highlight: r.highlight ?? false,
          })),
          note: s.note ?? null,
        };
      case 'journey': {
        // 따라가기 — 정류장마다 값을 내고 차례로 더한다. 더하는 것은 화면에 보이는 값(단위대로 반올림한 것)이라 그림의 숫자가
        // 그대로 맞아떨어진다. 값을 하나라도 모르면 그 뒤의 쌓인 값은 비운다(반쪽 합은 틀린 값이다).
        if ('my' in s.limit.value) issues.push(`${where} 기준: 내 기록(my)은 기준으로 쓸 수 없다`);
        const limit = valueFigure(s.limit.value, `${where} 기준`);
        const limitValue = limit.my ? null : limit.value;
        let sum: number | null = 0;
        const stops = s.stops.map((st, k) => {
          const w = `${where} 정류장 ${k + 1}`;
          if ('my' in st.value || 'kdri' in st.value) issues.push(`${w}: 더하는 값은 식품·음식·레시피·고정값으로 가리킨다(섭취기준·내 기록은 안 된다)`);
          const f = valueFigure(st.value, w);
          const addable = f.value !== null && !f.my && f.unit === limit.unit;
          if (f.value !== null && !f.my && f.unit !== limit.unit) issues.push(`${w}: 단위(${f.unit})가 기준(${limit.unit})과 다르다`);
          sum = sum === null || !addable ? null : Math.round((sum + (f.value ?? 0)) * 10) / 10;
          const total = sum === null ? null : roundForUnit(sum, limit.unit);
          return {
            label: st.label,
            time: st.time ?? null,
            name: st.name,
            sub: withAmount(st.sub, st.value),
            figure: f,
            total,
            percent: total !== null && limitValue !== null && limitValue > 0 ? Math.round((total / limitValue) * 100) : null,
          };
        });
        const end = stops[stops.length - 1]?.total ?? null;
        const crossed = limitValue === null ? -1 : stops.findIndex((st) => st.total !== null && st.total > limitValue);
        let versus: { label: string; total: number } | null = null;
        if (s.versus) {
          const other = journeyTotals.get(s.versus.journey);
          if (other === undefined) issues.push(`${where}: 견줄 따라가기 장면 '${s.versus.journey}' 가 이 장면보다 앞에 없다`);
          else if (other !== null) versus = { label: s.versus.label, total: other };
        }
        if (s.id) {
          if (journeyTotals.has(s.id)) issues.push(`${where}: 따라가기 장면의 이름 '${s.id}' 가 겹친다`);
          journeyTotals.set(s.id, end);
        }
        return {
          type: 'journey',
          title: s.title,
          basis: s.basis,
          limit: { label: s.limit.label, figure: limit },
          stops,
          crossAt: crossed < 0 ? null : crossed,
          // 끝까지 쌓인 값이 기준을 넘었고 정수배로 말해도 될 때만(막대의 '약 N배'와 같은 어림).
          multiple: end !== null && limitValue !== null && end > limitValue ? fractionOf(limitValue, end) : null,
          versus,
          note: s.note ?? null,
        };
      }
      case 'spread': {
        // 한 상 — 그릇마다 값을 내고 더한 뒤 몫을 낸다. 더하는 것은 화면에 보이는 값(단위대로 반올림한 것)이고, 값을 하나라도
        // 모르거나 단위가 섞이면 합계·몫을 비운다(반쪽 합으로 낸 몫은 틀린 값이다).
        const figures = s.dishes.map((d, k) => {
          const w = `${where} 그릇 ${k + 1}`;
          if ('my' in d.value || 'kdri' in d.value) issues.push(`${w}: 그릇의 값은 식품·음식·레시피·고정값으로 가리킨다(섭취기준·내 기록은 안 된다)`);
          return valueFigure(d.value, w);
        });
        const unit = figures[0]?.unit ?? '';
        figures.forEach((f, k) => {
          if (f.unit !== unit) issues.push(`${where} 그릇 ${k + 1}: 단위(${f.unit})가 첫 그릇(${unit})과 다르다`);
        });
        const known = figures.every((f) => f.value !== null && !f.my && f.unit === unit);
        const sum = known ? Math.round(figures.reduce((n, f) => n + (f.value ?? 0), 0) * 10) / 10 : null;
        const total = sum === null ? null : roundForUnit(sum, unit);
        const shares = figures.map((f) => (sum === null || !(sum > 0) ? null : Math.round(((f.value ?? 0) / sum) * 100)));
        let versus: { label: string; total: number } | null = null;
        if (s.versus) {
          const other = spreadTotals.get(s.versus.spread);
          if (other === undefined) issues.push(`${where}: 견줄 한 상 장면 '${s.versus.spread}' 가 이 장면보다 앞에 없다`);
          else if (other !== null) versus = { label: s.versus.label, total: other };
        }
        if (s.id) {
          if (spreadTotals.has(s.id)) issues.push(`${where}: 한 상 장면의 이름 '${s.id}' 가 겹친다`);
          spreadTotals.set(s.id, total);
        }
        return {
          type: 'spread',
          title: s.title,
          basis: s.basis,
          dishes: s.dishes.map((d, k) => ({
            label: d.label,
            sub: withAmount(d.sub, d.value),
            kind: d.kind ?? null,
            figure: figures[k]!,
            share: shares[k] ?? null,
            highlight: d.highlight ?? false,
          })),
          total,
          unit,
          // 몫이 가장 큰 그릇 — 값이 같으면 앞의 것.
          top: sum === null || !(sum > 0) ? null : figures.reduce((best, f, k) => ((f.value ?? 0) > (figures[best]!.value ?? 0) ? k : best), 0),
          versus,
          note: s.note ?? null,
        };
      }
      case 'board': {
        // 칸 채우기 — 기준을 칸으로 나눈 판에 항목이 몇 칸을 채우는지. 따로 세는 판은 항목마다 그 값의 칸 수, 쌓는 판은 차례로
        // 더해 가며 '여기까지의 칸 수'에서 앞 항목까지를 뺀다(항목마다 따로 반올림하면 합과 칸 수가 어긋난다).
        // 값을 모르거나 단위가 기준과 다르면 그 항목(쌓는 판은 그 뒤 모두)의 칸 수를 비운다.
        if ('my' in s.limit.value) issues.push(`${where} 기준: 내 기록(my)은 기준으로 쓸 수 없다`);
        const limit = valueFigure(s.limit.value, `${where} 기준`);
        const limitValue = limit.my ? null : limit.value;
        const cells = s.cells ?? 50;
        const cell = limitValue !== null && limitValue > 0 ? limitValue / cells : null;
        const stack = s.stack ?? false;
        const cellsOf = (value: number): number | null => (cell === null ? null : Math.max(value > 0 ? 1 : 0, Math.round(value / cell)));
        const percentOf = (value: number): number | null => (limitValue !== null && limitValue > 0 ? Math.round((value / limitValue) * 100) : null);
        let sum: number | null = 0;
        let filled = 0;
        const items = s.items.map((it, k) => {
          const w = `${where} 항목 ${k + 1}`;
          if ('my' in it.value || 'kdri' in it.value) issues.push(`${w}: 판에 올리는 값은 식품·음식·레시피·고정값으로 가리킨다(섭취기준·내 기록은 안 된다)`);
          const f = valueFigure(it.value, w);
          const usable = f.value !== null && !f.my && f.unit === limit.unit;
          if (f.value !== null && !f.my && f.unit !== limit.unit) issues.push(`${w}: 단위(${f.unit})가 기준(${limit.unit})과 다르다`);
          const head = { label: it.label, sub: withAmount(it.sub, it.value), figure: f };
          if (!stack) {
            const value = usable ? (f.value ?? 0) : null;
            return { ...head, cells: value === null ? null : cellsOf(value), percent: value === null ? null : percentOf(value), total: null };
          }
          sum = sum === null || !usable ? null : Math.round((sum + (f.value ?? 0)) * 10) / 10;
          const total = sum === null ? null : roundForUnit(sum, limit.unit);
          const upto = total === null ? null : cellsOf(total);
          const own = upto === null ? null : Math.max(0, upto - filled);
          if (upto !== null) filled = Math.max(filled, upto);
          return { ...head, cells: own, percent: total === null ? null : percentOf(total), total };
        });
        const end = stack ? (items[items.length - 1]?.total ?? null) : null;
        const crossed = !stack || limitValue === null ? -1 : items.findIndex((it) => it.total !== null && it.total > limitValue);
        return {
          type: 'board',
          title: s.title,
          basis: s.basis,
          limit: { label: s.limit.label, figure: limit },
          cells,
          cell,
          stack,
          items,
          crossAt: crossed < 0 ? null : crossed,
          multiple: end !== null && limitValue !== null && end > limitValue ? fractionOf(limitValue, end) : null,
          note: s.note ?? null,
        };
      }
      case 'dive': {
        // 깊이 내려가기 — 음식마다 값을 내고 얕은 것(작은 값)부터 놓는다. 값을 모르거나 단위가 기준과 다르면 놓을 깊이가 없어 뺀다.
        // 구간 이름·바꿔 보기는 원고가 음식의 이름(id)으로 적고, 여기서 놓인 차례로 바꾼다.
        if ('my' in s.limit.value) issues.push(`${where} 기준: 내 기록(my)은 기준으로 쓸 수 없다`);
        const limit = valueFigure(s.limit.value, `${where} 기준`);
        const limitValue = limit.my ? null : limit.value;
        const percentOf = (value: number): number | null => (limitValue !== null && limitValue > 0 ? Math.round((value / limitValue) * 100) : null);
        const ids = new Set<string>();
        const placed = s.items
          .flatMap((it, k) => {
            const w = `${where} 음식 ${k + 1}`;
            if (ids.has(it.id)) issues.push(`${w}: 이름 '${it.id}' 가 겹친다`);
            ids.add(it.id);
            if ('my' in it.value || 'kdri' in it.value) issues.push(`${w}: 놓는 값은 식품·음식·레시피·고정값으로 가리킨다(섭취기준·내 기록은 안 된다)`);
            const f = valueFigure(it.value, w);
            if (f.value !== null && !f.my && f.unit !== limit.unit) issues.push(`${w}: 단위(${f.unit})가 기준(${limit.unit})과 다르다`);
            return f.value === null || f.my || f.unit !== limit.unit ? [] : [{ it, value: f.value, figure: f }];
          })
          // 값이 같으면 원고 차례대로(sort 는 차례를 지킨다).
          .sort((a, b) => a.value - b.value);
        const orderOf = new Map(placed.map((p, i) => [p.it.id, i]));
        const items = placed.map(({ it, value, figure: f }) => ({
          label: it.label,
          sub: withAmount(it.sub, it.value),
          creature: it.creature,
          figure: f,
          percent: percentOf(value),
          over: limitValue !== null && value > limitValue,
        }));
        const crossed = items.findIndex((it) => it.over);
        const zones = (s.zones ?? []).flatMap((z) => {
          const before = orderOf.get(z.before);
          if (before === undefined) issues.push(`${where}: 구간 '${z.label}' 이 가리키는 음식 '${z.before}' 가 없다`);
          return before === undefined ? [] : [{ before, label: z.label, text: z.text ?? null }];
        });
        const swaps = (s.swaps ?? []).flatMap((sw) => {
          const from = orderOf.get(sw.from);
          const to = orderOf.get(sw.to);
          if (from === undefined || to === undefined) {
            issues.push(`${where}: 바꿔 보기 '${sw.from} → ${sw.to}' 의 음식이 없다`);
            return [];
          }
          const diff = roundForUnit(placed[from]!.value - placed[to]!.value, limit.unit);
          if (!(diff > 0)) {
            issues.push(`${where}: 바꿔 보기 '${sw.from} → ${sw.to}' 는 얕아지지 않는다`);
            return [];
          }
          return [{ from, to, diff, percent: percentOf(diff) }];
        });
        // 세어 둔 수(foods.json)가 지금 기준·영양소의 것인지 본다 — 기준이 바뀌었는데 다시 만들지 않으면 틀린 말이 된다.
        let census: { total: number; over: number } | null = null;
        if (s.census) {
          const built = foodsFile?.census;
          const first = s.items[0]?.value;
          const nutrient = first && 'nutrient' in first ? first.nutrient : null;
          if (built && built.scope === s.census && built.nutrient === nutrient && built.limit === limitValue) census = { total: built.total, over: built.over };
          else issues.push(`${where}: census 가 foods.json 에 없거나 지금 기준과 다르다 — pnpm --filter friendly build:meal-stories 를 돌린다`);
        }
        return {
          type: 'dive',
          title: s.title,
          basis: s.basis,
          each: s.each,
          limit: { label: s.limit.label, figure: limit },
          items,
          zones,
          crossAt: crossed < 0 ? null : crossed,
          swaps,
          my: s.my ?? null,
          census,
          note: s.note ?? null,
        };
      }
      case 'swap':
        return swapScene(s, where);
      case 'balance':
        return balanceScene(s, where);
      case 'list':
        return {
          type: 'list',
          title: s.title,
          items: s.items.map((it) => ({ title: it.title, text: it.text ?? null, icon: it.icon ?? null })),
          note: s.note ?? null,
        };
      case 'ingredients':
        if (!recipe) issues.push(`${where}: 레시피가 없다`);
        return { type: 'ingredients', title: s.title, servings: recipe?.servings ?? 1, items: ingredients };
      case 'step': {
        const step = recipe?.steps[s.step - 1];
        if (!step) issues.push(`${where}: 레시피 ${s.step}단계가 없다`);
        return {
          type: 'step',
          number: s.step,
          total: recipe?.steps.length ?? 0,
          text: step?.text ?? '',
          tip: step?.tip ?? null,
          image: image(step?.image, where),
          icon: step?.icon ?? null,
        };
      }
      case 'nutrition':
        return {
          type: 'nutrition',
          title: s.title,
          servings: recipe?.servings ?? 1,
          rows: nutritionRows(s.nutrients, where),
          cautions: (s.cautions ?? []).map(cautionText).filter((c) => c.length > 0),
          note: s.note ?? null,
        };
      case 'outro':
        if (!recipe && s.actions.some((a) => a === 'record' || a === 'recipe')) {
          issues.push(`${where}: 레시피가 없는데 기록·레시피 버튼을 단다`);
        }
        return { type: 'outro', title: s.title, text: s.text ?? null, actions: s.actions };
    }
  };

  const scenes = script.scenes.map(scene);
  // 목록 카드·공유 미리보기의 표지 — 사진이 먼저, 없으면 그림 표지. 영상의 표지 장면(위 scene)은 사진만 쓴다.
  const coverUrl = image(script.cover, '표지 사진') ?? image(script.poster, '그림 표지');
  const recipeOut: MealStoryType['recipe'] = recipe
    ? {
        name: recipe.name,
        servings: recipe.servings,
        dishType: recipe.dishType,
        ingredients,
        steps: recipe.steps.map((st, k) => ({
          text: st.text,
          tip: st.tip ?? null,
          image: image(st.image, `레시피 ${k + 1}단계`),
        })),
        nutrition: nutritionRows(recipeNutrients, '레시피 영양'),
      }
    : null;

  // 출처 — 원고가 적은 것 + 값에 쓰인 기본 출처(섭취기준·식품 표준데이터). 원고 차례 뒤에 기본 출처.
  const sources = script.sources.map((s) => ({ id: s.id, label: s.label, url: s.url ?? null }));
  for (const id of usedSources) {
    if (scriptSources.has(id)) continue;
    const label = MEAL_STORY_BUILTIN_SOURCES[id];
    if (label) sources.push({ id, label, url: null });
    else issues.push(`출처 '${id}' 를 알 수 없다`);
  }

  const story: MealStoryType = {
    slug: script.slug,
    status: script.status,
    title: script.title,
    summary: script.summary,
    topic: script.topic ?? null,
    publishedAt: script.publishedAt,
    reviewedAt: script.reviewedAt,
    coverUrl,
    look: script.look ?? 'paper',
    scenes,
    recipe: recipeOut,
    sources,
  };
  const listItem: MealStoryListItemType = {
    slug: story.slug,
    status: story.status,
    title: story.title,
    summary: story.summary,
    topic: story.topic,
    // 목록 카드의 이름 — 표지 장면의 머리말.
    kicker: scenes.find((s): s is Extract<MealStorySceneType, { type: 'cover' }> => s.type === 'cover')?.kicker ?? null,
    publishedAt: story.publishedAt,
    coverUrl,
    sceneCount: scenes.length,
    look: story.look,
    // 카탈로그 음식은 DB 에 있다 — 목록 라우트가 채운다(mealStoryFoodIds).
    recipeFoodId: null,
    swapFoodIds: [],
  };
  return { story, listItem, issues: [...new Set(issues)], swapNutrition, recipeParts: recipeParts(), recipeNutrients, balancePer100 };
};
