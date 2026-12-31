import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { z } from 'zod';
import {
  MEAL_MAX_RECIPE_ADDED_NAME,
  type MealRecipeNutrientType,
  type MealRecipePantryItemType,
  type MealRecipePartsType,
  type MealRecipeValuesType,
} from '@repo/api-contract';
import { MealStoryFoodSpec, MealStoryFoodsFile, type MealStoryFoodsFileType } from './meal-story.script.js';
import { MEAL_STORY_FOODS_FILE, mealStoryDir, type LoadedMealStory } from './meal-story.store.js';

// 흔한 재료 목록(2027-01-01) — 건강식단 레시피로 기록할 때 레시피에 없는 재료를 넣는 곳. content/meal-pantry/ 의 두 파일:
//   pantry.json — 재료(원고 foods 와 같은 ref·group·manual 가리킴)와 묶음, 보통 넣는 양(손으로 정한 값), 뺀 재료마다 권할 것(similar).
//   foods.json  — build:meal-stories 가 표준데이터에서 채운 100g당 값(손으로 고치지 않는다).
// 카탈로그(food_items)의 원재료 행을 쓰지 않는 까닭: 790가지에 보통 넣는 양이 없고 이름이 '파_쪽파_생것' 꼴이라 고르기 어렵다.

export const MEAL_PANTRY_FILE = 'pantry.json';
/** 스토리 폴더 옆 — content/meal-pantry. */
export const mealPantryDir = (): string => process.env.MEAL_PANTRY_DIR ?? join(dirname(mealStoryDir()), 'meal-pantry');

const Id = z
  .string()
  .max(40)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);

export const MealPantryScript = z
  .object({
    groups: z
      .array(
        z
          .object({
            label: z.string().min(1).max(20),
            items: z
              .array(
                z
                  .object({
                    food: Id,
                    /** 보통 넣는 양을 말로 — '1/3컵'. */
                    amount: z.string().min(1).max(12),
                    grams: z.number().positive().max(300),
                    /** 찾을 때만 쓰는 다른 이름. */
                    aliases: z.array(z.string().min(1).max(MEAL_MAX_RECIPE_ADDED_NAME)).max(6).optional(),
                  })
                  .strict(),
              )
              .min(1),
          })
          .strict(),
      )
      .min(1),
    /** 레시피 재료(식품 id) → 뺐을 때 권할 재료. 권할 것이 없으면 빈 목록(모든 레시피 재료가 적혀 있어야 한다 — 내용 테스트). */
    similar: z.record(Id, z.array(Id).max(6)),
    foods: z.array(MealStoryFoodSpec),
  })
  .strict();
export type MealPantryScriptType = z.infer<typeof MealPantryScript>;

interface PantryFood {
  id: string;
  label: string;
  detail: string;
  grams: number;
  group: string;
  aliases: string[];
  per100: Partial<Record<MealRecipeNutrientType, number | null>>;
}

export interface MealPantry {
  items: PantryFood[];
  similar: Readonly<Record<string, readonly string[]>>;
  issues: string[];
}

/** 목록 풀기 — 못 푼 재료(값이 없다)는 issues 로 모으고 목록에서 뺀다. */
export const resolveMealPantry = (script: MealPantryScriptType, foodsFile: MealStoryFoodsFileType | null): MealPantry => {
  const issues: string[] = [];
  const specs = new Map(script.foods.map((f) => [f.id, f]));
  const seen = new Set<string>();
  const items = script.groups.flatMap((g) =>
    g.items.flatMap((it): PantryFood[] => {
      const spec = specs.get(it.food);
      const per100 = spec?.manual?.per100 ?? foodsFile?.foods[it.food]?.per100;
      if (seen.has(it.food)) issues.push(`${it.food}: 두 번 나온다`);
      seen.add(it.food);
      if (!spec || !per100 || per100.kcal === null || per100.kcal === undefined) {
        issues.push(`${it.food}: 값이 없다 — pnpm --filter friendly build:meal-stories`);
        return [];
      }
      const detail = `${spec.label} ${it.amount} ${it.grams}g`;
      return [{ id: it.food, label: spec.label, detail, grams: it.grams, group: g.label, aliases: it.aliases ?? [], per100 }];
    }),
  );
  const known = new Set(items.map((i) => i.id));
  for (const spec of script.foods) if (!seen.has(spec.id)) issues.push(`${spec.id}: 어느 묶음에도 없다`);
  for (const [id, list] of Object.entries(script.similar)) {
    for (const to of list) if (!known.has(to)) issues.push(`similar.${id}: '${to}' 가 목록에 없다`);
  }
  return { items, similar: script.similar, issues };
};

export const loadMealPantry = async (dir = mealPantryDir()): Promise<MealPantry> => {
  const script = MealPantryScript.parse(JSON.parse(await readFile(join(dir, MEAL_PANTRY_FILE), 'utf8')));
  const foods = await readFile(join(dir, MEAL_STORY_FOODS_FILE), 'utf8').catch(() => null);
  return resolveMealPantry(script, foods === null ? null : MealStoryFoodsFile.parse(JSON.parse(foods)));
};

const EMPTY: MealPantry = { items: [], similar: {}, issues: [] };
let loading: Promise<MealPantry> | null = null;

/** 배포로만 바뀌어 한 번 읽어 둔다. 못 읽으면 빈 목록(빼기·바꾸기는 그대로 된다)으로 두고 다음에 다시 읽는다. */
export const mealPantry = (logger?: { warn: (obj: object, msg: string) => void }): Promise<MealPantry> => {
  loading ??= loadMealPantry().then(
    (pantry) => {
      if (pantry.issues.length > 0) logger?.warn({ issues: pantry.issues }, '[meal-pantry] 풀리지 않은 재료');
      return pantry;
    },
    (err: unknown) => {
      logger?.warn({ err }, '[meal-pantry] 재료 목록을 읽지 못함 — 넣기 없이 돕니다');
      loading = null;
      return EMPTY;
    },
  );
  return loading;
};

/** 뺀 재료 아래에 보일 것의 수 — 원고의 대신 넣을 것까지 합쳐서. */
const SIMILAR_SHOWN = 4;
const round3 = (v: number): number => Math.round(v * 1000) / 1000;

/**
 * 그 편의 레시피 재료 + 흔한 재료. 흔한 재료의 값은 이 레시피가 세는 영양소만 싣는다 — 레시피 쪽이 모르는 영양소(비빔국수의
 * 칼슘)를 넣은 재료 몫만 세면, 영양 점검이 그 한 그릇의 칼슘을 다 아는 것으로 읽는다.
 */
export const mealRecipePartsOf = (
  loaded: Pick<LoadedMealStory, 'recipeParts' | 'recipeNutrients'>,
  pantry: MealPantry,
): MealRecipePartsType | null => {
  const own = loaded.recipeParts;
  if (!own) return null;
  const label = new Map(pantry.items.map((i) => [i.id, i.label]));
  return {
    ...own,
    ingredients: own.ingredients.map((ing) => {
      const taken = new Set(ing.options.flatMap((o) => [o.id, o.label]));
      const similar = (pantry.similar[ing.id] ?? []).filter((id) => label.has(id) && !taken.has(id) && !taken.has(label.get(id)!));
      return { ...ing, similar: similar.slice(0, Math.max(0, SIMILAR_SHOWN - ing.options.length)) };
    }),
    pantry: pantry.items.map(({ per100, ...item }): MealRecipePantryItemType => {
      const values: MealRecipeValuesType = {};
      for (const n of loaded.recipeNutrients) {
        const v = per100[n];
        if (v !== null && v !== undefined) values[n] = round3((v * item.grams) / 100);
      }
      return { ...item, values };
    }),
  };
};
