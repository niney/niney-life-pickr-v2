import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  MealDataExport,
  MealRecipeParts,
  mealRecipeSummary,
  mealRecipeTotals,
  type MealEntryType,
  type MealItemInputType,
  type MealRecipePartsType,
  type MealRecipePickType,
} from '@repo/api-contract';
import { buildApp } from '../../app.js';
import { seedAuthUsers } from '../../test-utils/seed-users.js';
import { useIsolatedDatabase, type IsolatedDatabase } from '../../test-utils/temp-db.js';
import { resolveItemNutrients, type AnalysisCatalogRow } from '../meal-nutrition/meal-nutrition.service.js';
import { MEAL_RECIPE_PORTION_FACTOR } from '@repo/api-contract';
import { MEAL_PORTION_FACTOR } from '@repo/utils';
import { loadMealPantry, mealRecipePartsOf } from './meal-pantry.js';
import { mealStoryStore } from './meal-story.instance.js';
import { recipeFoodValues } from './meal-story.service.js';
import type { LoadedMealStory } from './meal-story.store.js';

// 건강식단 레시피에서 뺀 재료·바꾼 재료로 기록하기 — 실제 원고로. 셈이 영양정보 장면·바꿔 보기의 값과 같은지, 저장·수정·백업이
// 고름을 지키는지 본다(숫자를 적어 두지 않고 원고에서 다시 센다 — 원고가 바뀌어도 규칙이 맞으면 통과한다).

const SLUG = 'kcal-bibim-noodle-swaps';
const base = (slug: string): MealRecipePickType => ({ slug, removed: [], swaps: {}, added: [] });

describe('레시피 재료의 셈', () => {
  let stories: LoadedMealStory[];
  let partsOf: (s: LoadedMealStory) => MealRecipePartsType;
  beforeAll(async () => {
    stories = (await mealStoryStore().list({ includeDrafts: true })).filter((s) => s.recipeParts !== null);
    const pantry = await loadMealPantry();
    partsOf = (s) => mealRecipePartsOf(s, pantry)!;
  });

  it('아무것도 안 바꾸면 영양정보 장면의 값·레시피 음식의 무게와 같다 — 레시피가 있는 모든 편', () => {
    expect(stories.length).toBeGreaterThanOrEqual(5);
    for (const s of stories) {
      const totals = mealRecipeTotals(partsOf(s), base(s.script.slug));
      for (const row of s.story.recipe!.nutrition) expect(totals.values[row.key] ?? null, `${s.script.slug} ${row.key}`).toBe(row.figure.value);
      expect(totals.servingG).toBe(recipeFoodValues(s)!.servingG);
      expect(new Set(s.recipeParts!.ingredients.map((i) => i.id)).size).toBe(s.recipeParts!.ingredients.length);
      expect(s.recipeParts!.ingredients.every((i) => i.label.length > 0 && !i.label.includes('('))).toBe(true);
    }
  });

  it('바꾼 재료의 값은 바꿔 보기의 조합 값과 같다 — 모든 조합', () => {
    const s = stories.find((x) => x.script.slug === SLUG)!;
    const parts = partsOf(s);
    const bySlot = parts.ingredients.filter((i) => i.slot !== null);
    const combos = Object.entries(s.swapNutrition);
    expect(combos.length).toBeGreaterThan(100);
    for (const [key, combo] of combos) {
      const swaps = Object.fromEntries(
        bySlot.flatMap((i) => {
          const at = Number(key[i.slot!]);
          return at > 0 ? [[i.id, i.options[at - 1]!.id]] : [];
        }),
      );
      const totals = mealRecipeTotals(parts, { removed: [], swaps, added: [] });
      for (const row of combo.rows) expect(totals.values[row.key] ?? null, `${key} ${row.key}`).toBe(row.figure.value);
      expect(totals.servingG).toBe(recipeFoodValues(s, key)!.servingG);
    }
  });

  it('넣은 재료 — 보통 넣는 양에 조금·많이를 곱해 더하고, 이름만 적은 것은 세지 않는다. 레시피가 안 세는 영양소는 싣지 않는다', () => {
    expect(MEAL_RECIPE_PORTION_FACTOR).toEqual(MEAL_PORTION_FACTOR);
    const s = stories.find((x) => x.script.slug === SLUG)!;
    const parts = partsOf(s);
    const kimchi = parts.pantry.find((i) => i.id === 'kimchi')!;
    const added = [
      { id: 'kimchi', name: '배추김치', portion: 'large' as const },
      { id: null, name: '들깨가루', portion: 'normal' as const },
    ];
    const before = mealRecipeTotals(parts, base(SLUG));
    const after = mealRecipeTotals(parts, { removed: [], swaps: {}, added });
    expect(after.values.kcal! - before.values.kcal!).toBeCloseTo(kimchi.values.kcal! * 1.5, -0.4);
    expect(after.values.sodiumMg! - before.values.sodiumMg!).toBeCloseTo(kimchi.values.sodiumMg! * 1.5, -0.4);
    expect(after.servingG).toBe(before.servingG + 75);
    expect(mealRecipeSummary(parts, { removed: [], swaps: {}, added })).toBe('배추김치(많이)·들깨가루(열량 모름) 넣음');
    const counted = new Set(s.story.recipe!.nutrition.map((r) => r.key));
    for (const item of parts.pantry) expect(Object.keys(item.values).every((k) => counted.has(k as never)), item.id).toBe(true);
    // 칼슘을 세는 편은 넣은 재료의 칼슘도 싣는다.
    const calcium = partsOf(stories.find((x) => x.script.slug === 'calcium-anchovy-kale-rice')!);
    expect(calcium.pantry.find((i) => i.id === 'tofu')!.values.calciumMg).toBeGreaterThan(0);
  });
});

describe('레시피 재료를 고른 기록', () => {
  let isolated: IsolatedDatabase;
  let app: FastifyInstance;
  let parts: MealRecipePartsType;
  let foodId = '';
  const auth = (userId: string, role: 'ADMIN' | 'USER') => ({
    authorization: `Bearer ${app.jwt.sign({ userId, email: `${userId}@seed.local`, role })}`,
  });
  const admin = () => auth('recipe-admin', 'ADMIN');

  const item = (extra: Partial<MealItemInputType> = {}) => ({ name: parts.name, foodId, isMain: true, source: 'catalog', ...extra });
  const send = async (method: 'POST' | 'PATCH', url: string, payload: object, headers = admin()): Promise<MealEntryType> => {
    const res = await app.inject({ method, url, headers, payload });
    expect(res.statusCode, res.body).toBeLessThan(300);
    return res.json() as MealEntryType;
  };
  const create = (items: object[], headers = admin()) =>
    send('POST', '/api/v1/meals', { eatenAt: '2026-08-10T10:00:00.000Z', eatenDate: '2026-08-10', slot: 'dinner', items }, headers);
  const swapped = () => parts.ingredients.find((i) => i.options.length > 0)!;
  const plain = () => parts.ingredients.filter((i) => i.options.length === 0);
  // 하나를 바꾸고 하나를 빼고 하나를 넣는다.
  const pick = (): MealRecipePickType => ({
    slug: SLUG,
    removed: [plain()[0]!.id],
    swaps: { [swapped().id]: swapped().options[0]!.id },
    added: [{ id: 'cheese', name: '슬라이스 치즈', portion: 'small' }],
  });

  beforeAll(async () => {
    isolated = await useIsolatedDatabase();
    app = await buildApp({ logger: false });
    await app.ready();
    await seedAuthUsers(app, [
      { id: 'recipe-admin', role: 'ADMIN' },
      { id: 'recipe-user', role: 'USER' },
    ]);
    const res = await app.inject({ method: 'GET', url: `/api/v1/meal-stories/${SLUG}/recipe`, headers: admin() });
    expect(res.statusCode).toBe(200);
    parts = MealRecipeParts.parse(res.json());
    foodId = ((await app.inject({ method: 'POST', url: `/api/v1/meal-stories/${SLUG}/food`, headers: admin() })).json() as { foodId: string }).foodId;
  });
  afterAll(async () => {
    await app.close();
    isolated.restore();
  });

  it('재료 조회 — 초안은 관리자만, 레시피가 없는 편은 404', async () => {
    const get = (slug: string, headers?: object) => app.inject({ method: 'GET', url: `/api/v1/meal-stories/${slug}/recipe`, headers: { ...headers } });
    if (mealStoryStore() && (await mealStoryStore().get(SLUG, { includeDrafts: false })) === null) expect((await get(SLUG)).statusCode).toBe(404);
    expect((await get('sodium-sea', admin())).statusCode).toBe(404);
    expect((await get('no-such-story', admin())).statusCode).toBe(404);
  });

  it('고른 대로 센 값 × 먹은 양으로 저장하고, 음식은 레시피 하나로 남는다', async () => {
    const before = await app.prisma.foodItem.count();
    const totals = mealRecipeTotals(parts, pick());
    const entry = await create([item({ recipe: pick(), servings: 0.5 })]);
    const saved = entry.items[0]!;
    expect(saved).toMatchObject({
      name: parts.name,
      foodId,
      kcal: Number((totals.values.kcal! * 0.5).toFixed(0)),
      proteinG: Number((totals.values.proteinG! * 0.5).toFixed(1)),
      sodiumMg: Number((totals.values.sodiumMg! * 0.5).toFixed(0)),
      nutritionBasis: 'direct',
      recipe: { ...pick(), summary: mealRecipeSummary(parts, pick()), ...totals },
    });
    expect(saved.recipe!.summary).toBe(`${swapped().label} 대신 ${swapped().options[0]!.label} · ${plain()[0]!.label} 뺌 · 슬라이스 치즈(조금) 넣음`);
    expect(await app.prisma.foodItem.count()).toBe(before);
  });

  it('넣은 재료만 있어도 남고, 이름은 목록의 것으로 바로잡는다 — 넣기 전의 고름(added 없음)도 그대로 받는다', async () => {
    const only = { ...base(SLUG), added: [{ id: 'kimchi', name: '엉뚱한 이름', portion: 'normal' as const }, { id: null, name: ' 들깨가루 ', portion: 'normal' as const }] };
    const saved = (await create([item({ recipe: only })])).items[0]!;
    expect(saved.recipe!.added).toEqual([
      { id: 'kimchi', name: '배추김치', portion: 'normal' },
      { id: null, name: '들깨가루', portion: 'normal' },
    ]);
    expect(saved.kcal).toBe(mealRecipeTotals(parts, only).values.kcal);
    const { added: _added, ...old } = pick();
    expect((await create([item({ recipe: old as MealRecipePickType })])).items[0]!.recipe).toMatchObject({ ...old, added: [] });
  });

  it('레시피 그대로 고르면 고름을 남기지 않는다(카탈로그 음식의 값 그대로)', async () => {
    const picked = (await create([item({ recipe: base(SLUG) })])).items[0]!;
    const without = (await create([item()])).items[0]!;
    expect(picked.recipe).toBeNull();
    expect([picked.kcal, picked.proteinG, picked.sodiumMg]).toEqual([without.kcal, without.proteinG, without.sodiumMg]);
  });

  it('고치기 — 고름을 안 보내면(옛 앱) 지키고 양만 다시 곱하며, null 이면 레시피 그대로로 되돌린다', async () => {
    const entry = await create([item({ recipe: pick() })]);
    const kcal = mealRecipeTotals(parts, pick()).values.kcal!;
    const url = `/api/v1/meals/${entry.id}`;
    const kept = (await send('PATCH', url, { items: [item({ servings: 2 }), { name: '우유', isMain: false, source: 'manual' }] })).items[0]!;
    expect(kept.recipe).toEqual(entry.items[0]!.recipe);
    expect(kept.kcal).toBe(kcal * 2);
    const cleared = (await send('PATCH', url, { items: [item({ recipe: null })] })).items[0]!;
    expect(cleared.recipe).toBeNull();
    // 다른 음식으로 바꾸면 옛 고름이 따라오지 않는다.
    const again = await create([item({ recipe: pick() })]);
    expect((await send('PATCH', `/api/v1/meals/${again.id}`, { items: [{ name: '우유', isMain: true, source: 'manual' }] })).items[0]!.recipe).toBeNull();
  });

  it('풀 수 없는 고름 — 저장돼 있던 같은 고름이면 그대로 두고(내려간 편), 처음 보는 것이면 레시피 그대로로 적는다', async () => {
    // 일반 사용자는 초안을 못 본다 — 편이 내려간 것과 같다.
    const user = auth('recipe-user', 'USER');
    const first = (await create([item({ recipe: pick() })], user)).items[0]!;
    const draft = (await mealStoryStore().get(SLUG, { includeDrafts: false })) === null;
    if (draft) expect(first.recipe).toBeNull();
    const entry = await create([item()], user);
    const snapshot = { ...pick(), summary: '옛 고름', servingG: 300, values: { kcal: 200, proteinG: 5 } };
    await app.prisma.mealItem.updateMany({ where: { entryId: entry.id }, data: { recipeJson: JSON.stringify(snapshot) } });
    if (draft) {
      const kept = (await send('PATCH', `/api/v1/meals/${entry.id}`, { items: [item({ recipe: pick(), servings: 2 })] }, user)).items[0]!;
      expect(kept).toMatchObject({ recipe: snapshot, kcal: 400, proteinG: 10, sodiumMg: null });
    }
    const unknown = { slug: SLUG, removed: ['no-such-food'], swaps: {}, added: [] };
    expect((await create([item({ recipe: unknown })])).items[0]!.recipe).toBeNull();
    expect((await create([item({ recipe: { ...base(SLUG), added: [{ id: 'no-such-food', name: '없는 것', portion: 'normal' }] } })])).items[0]!.recipe).toBeNull();
    const all = { slug: SLUG, removed: parts.ingredients.map((i) => i.id), swaps: {}, added: [] };
    expect((await create([item({ recipe: all })])).items[0]!.recipe).toBeNull();
  });

  it('자주 먹은 음식·내보내기가 고름을 싣고, 백업을 복원해도 남는다', async () => {
    const latest = await send('POST', '/api/v1/meals', {
      eatenAt: new Date().toISOString(),
      eatenDate: new Date().toISOString().slice(0, 10),
      slot: 'lunch',
      items: [item({ recipe: pick() })],
    });
    const frequent = await app.inject({ method: 'GET', url: '/api/v1/meals/items/frequent', headers: admin() });
    const row = (frequent.json() as { items: Array<{ foodId: string; kcal: number; recipe: unknown }> }).items.find((i) => i.foodId === foodId)!;
    expect(row).toMatchObject({ kcal: latest.items[0]!.kcal, recipe: latest.items[0]!.recipe });
    const exported = await app.inject({ method: 'GET', url: '/api/v1/meals/data/export', headers: admin() });
    const same = MealDataExport.parse(exported.json()).entries.find((e) => e.id === latest.id)!;
    expect(same.items[0]!.recipe).toEqual(latest.items[0]!.recipe);

    const backup = await app.inject({ method: 'GET', url: '/api/v1/meals/data/backup', headers: admin() });
    expect(backup.statusCode, backup.body.slice(0, 200)).toBe(200);
    const restored = await app.inject({ method: 'POST', url: '/api/v1/meals/data/backup/restore', headers: auth('recipe-user', 'USER'), payload: backup.json() as object });
    expect(restored.statusCode, restored.body.slice(0, 300)).toBeLessThan(300);
    const rows = await app.prisma.mealItem.findMany({ where: { entry: { userId: 'recipe-user', eatenDate: latest.eatenDate } } });
    expect(JSON.parse(rows[0]!.recipeJson!)).toEqual(latest.items[0]!.recipe);
  });

  it('영양 점검은 레시피 음식의 비율이 아니라 고른 대로의 값을 센다', async () => {
    const totals = mealRecipeTotals(parts, pick());
    const row = (await app.prisma.foodItem.findUniqueOrThrow({ where: { id: foodId } })) as unknown as AnalysisCatalogRow;
    const fiber = (recipeJson: string | null, kcal: number): number =>
      resolveItemNutrients(
        { eatenDate: '2026-08-10', entryId: 'e', name: parts.name, foodId, dishType: 'noodle', kcal, proteinG: 1, sodiumMg: 1, recipeJson },
        kcal,
        new Map([[foodId, row]]),
        new Map(),
      ).values.get('fiber')!;
    const json = JSON.stringify({ ...pick(), summary: 'x', ...totals });
    expect(fiber(json, totals.values.kcal!)).toBeCloseTo(totals.values.fiberG!, 0);
    const recipe = mealRecipeTotals(parts, base(SLUG));
    expect(fiber(null, recipe.values.kcal!)).toBeCloseTo(recipe.values.fiberG!, 0);
  });
});
