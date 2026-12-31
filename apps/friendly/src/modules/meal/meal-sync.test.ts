import { copyFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PrismaClient } from '@prisma/client';
import type { FastifyInstance } from 'fastify';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MealDataExport, type MealDataExportType } from '@repo/api-contract';
import { buildApp } from '../../app.js';
import { normalizeTerm } from '../../lib/text.js';
import { emptyDatabasePath } from '../../test-utils/schema-db.js';
import { seedAuthUsers } from '../../test-utils/seed-users.js';
import { useIsolatedDatabase, type IsolatedDatabase } from '../../test-utils/temp-db.js';
import { mealStoryStore } from '../meal-story/meal-story.instance.js';
import { ensureBalanceFood, ensureMealStoryFood, mealStoryFoodIds, mealStoryFoodTargets } from '../meal-story/meal-story.service.js';
import type { LoadedMealStory } from '../meal-story/meal-story.store.js';
import { MealSyncError, applyMealSync, mealSyncHasChanges, planMealSync, snapshotLocalMeals } from './meal-sync.js';

// 서버 = 이 파일의 앱(격리 DB), 로컬 = 빈 스키마 DB 를 따로 복사한 것. 서버 계정과 로컬 계정은 이메일만 같고 id 는 다르다.
const SERVER_USER = 'sync-server-user';
const EMAIL = `${SERVER_USER}@seed.local`;
const LOCAL_USER = 'sync-local-user';

describe('식단 동기화(서버 내보내기 → 로컬 DB)', () => {
  let isolated: IsolatedDatabase;
  let app: FastifyInstance;
  let auth: { authorization: string };
  const targets: Array<{ prisma: PrismaClient; folder: string }> = [];
  const ids: Record<string, string> = {};
  let photoToken = '';

  const freshTarget = async (): Promise<PrismaClient> => {
    const folder = mkdtempSync(join(tmpdir(), 'friendly-meal-sync-'));
    const file = join(folder, 'local.db');
    copyFileSync(emptyDatabasePath(), file);
    const prisma = new PrismaClient({ datasources: { db: { url: `file:${file.replace(/\\/g, '/')}` } } });
    targets.push({ prisma, folder });
    await prisma.user.create({ data: { id: LOCAL_USER, email: EMAIL, passwordHash: 'x' } });
    return prisma;
  };

  const serverExport = async (): Promise<MealDataExportType> => {
    const res = await app.inject({ method: 'GET', url: '/api/v1/meals/data/export', headers: auth });
    expect(res.statusCode).toBe(200);
    return MealDataExport.parse(res.json());
  };

  const createEntry = async (payload: Record<string, unknown>): Promise<string> => {
    const res = await app.inject({ method: 'POST', url: '/api/v1/meals', headers: auth, payload });
    expect(res.statusCode).toBe(201);
    return (res.json() as { id: string }).id;
  };

  const entry = (date: string, slot: string, names: string[], extra: Record<string, unknown> = {}) => ({
    eatenAt: `${date}T03:00:00.000Z`,
    eatenDate: date,
    slot,
    items: names.map((name, i) => ({ name, isMain: i === 0, source: 'manual' })),
    ...extra,
  });

  const syncAll = async (target: PrismaClient, source: MealDataExportType): Promise<void> => {
    await applyMealSync(target, await planMealSync(target, LOCAL_USER, source));
  };

  beforeAll(async () => {
    isolated = await useIsolatedDatabase();
    app = await buildApp({ logger: false });
    await app.ready();
    await seedAuthUsers(app, [{ id: SERVER_USER, role: 'USER' }]);
    auth = { authorization: `Bearer ${app.jwt.sign({ userId: SERVER_USER, email: EMAIL, role: 'USER' })}` };

    const jpeg = await sharp({ create: { width: 24, height: 18, channels: 3, background: { r: 200, g: 90, b: 40 } } })
      .jpeg()
      .toBuffer();
    photoToken = (await app.mealPhotos.store(SERVER_USER, jpeg)).token;

    ids.stew = await createEntry(entry('2026-08-03', 'lunch', ['김치찌개', '공깃밥'], { memo: '구내식당' }));
    ids.pork = await createEntry(entry('2026-08-03', 'dinner', ['제육볶음'], { source: 'photo', photoTokens: [photoToken] }));
    ids.toast = await createEntry(entry('2026-08-04', 'breakfast', ['토스트']));
    await app.prisma.mealSkip.create({ data: { userId: SERVER_USER, date: '2026-08-04', slot: 'lunch' } });
    await app.prisma.mealPreference.create({
      data: {
        userId: SERVER_USER,
        weightsJson: JSON.stringify({ variety: 4, taste: 5, balance: 3, health: 2, novelty: 1, weather: 1, convenience: 3 }),
        likedFoodsJson: JSON.stringify(['비빔밥']),
        onboarded: true,
      },
    });
  });

  afterAll(async () => {
    for (const { prisma, folder } of targets) {
      await prisma.$disconnect();
      rmSync(folder, { recursive: true, force: true });
    }
    await app.close();
    isolated.restore();
  });

  it('처음엔 서버 기록을 모두 더하고, 반영한 뒤 다시 계획하면 바뀔 것이 없다', async () => {
    const target = await freshTarget();
    const source = await serverExport();

    const first = await planMealSync(target, LOCAL_USER, source);
    expect(first.added.map((e) => e.id).sort()).toEqual([ids.stew, ids.pork, ids.toast].sort());
    expect(first.changed).toHaveLength(0);
    expect(first.removed).toHaveLength(0);
    expect(first.skips.add).toEqual([{ date: '2026-08-04', slot: 'lunch' }]);
    expect(first.preference.action).toBe('update');
    expect(first.photoTokens).toEqual([photoToken]);

    await applyMealSync(target, first);

    const again = await planMealSync(target, LOCAL_USER, source);
    expect(again.unchanged).toBe(3);
    expect(again.preference.action).toBe('same');
    expect(mealSyncHasChanges(again)).toBe(false);

    // 로컬 계정의 기록이 서버 내보내기와 id 까지 똑같다.
    const local = await snapshotLocalMeals(target, LOCAL_USER);
    expect(local.entries).toEqual(source.entries);
    expect(local.skips).toEqual(source.skips);
    expect(local.preference).toEqual(source.preference);
  });

  it('서버에서 고치고·지우고·더한 것과 사진을 뺀 것을 따라가고, 로컬에서만 만든 기록은 지운다', async () => {
    const target = await freshTarget();
    await syncAll(target, await serverExport());
    await target.mealEntry.create({
      data: { id: 'local-only-entry', userId: LOCAL_USER, eatenAt: new Date('2026-08-05T03:00:00Z'), eatenDate: '2026-08-05', slot: 'lunch' },
    });

    const patched = await app.inject({
      method: 'PATCH',
      url: `/api/v1/meals/${ids.stew}`,
      headers: auth,
      payload: { memo: '집밥', items: [{ name: '김치찌개', isMain: true, source: 'manual' }] },
    });
    expect(patched.statusCode).toBe(200);
    expect((await app.inject({ method: 'DELETE', url: `/api/v1/meals/${ids.toast}`, headers: auth })).statusCode).toBe(204);
    ids.bibim = await createEntry(entry('2026-08-06', 'lunch', ['비빔밥']));
    // 사진 정리로 기록의 사진만 빠진 경우 — 기록 자체는 수정 시각이 그대로다.
    await app.prisma.mealPhoto.delete({ where: { token: photoToken } });
    await app.prisma.mealSkip.deleteMany({ where: { userId: SERVER_USER } });
    await app.prisma.mealSkip.create({ data: { userId: SERVER_USER, date: '2026-08-05', slot: 'dinner' } });

    const source = await serverExport();
    const plan = await planMealSync(target, LOCAL_USER, source);
    expect(plan.added.map((e) => e.id)).toEqual([ids.bibim]);
    expect(plan.changed.map((e) => e.id).sort()).toEqual([ids.stew, ids.pork].sort());
    expect(plan.removed.map((e) => e.id).sort()).toEqual(['local-only-entry', ids.toast].sort());
    expect(plan.droppedPhotoTokens).toEqual([photoToken]);
    expect(plan.skips.add).toEqual([{ date: '2026-08-05', slot: 'dinner' }]);
    expect(plan.skips.remove.map(({ date, slot }) => ({ date, slot }))).toEqual([{ date: '2026-08-04', slot: 'lunch' }]);

    await applyMealSync(target, plan);
    expect(mealSyncHasChanges(await planMealSync(target, LOCAL_USER, source))).toBe(false);
    expect((await snapshotLocalMeals(target, LOCAL_USER)).entries).toEqual(source.entries);
    expect(await target.mealPhoto.count()).toBe(0);
  });

  it('서버 음식 id 가 로컬 카탈로그에 없으면 같은 이름의 로컬 음식으로 맞추고, 다음 계획은 같음으로 본다', async () => {
    const target = await freshTarget();
    await target.foodItem.create({ data: { id: 'local-food-stew', name: '김치찌개', nameNorm: normalizeTerm('김치찌개'), source: 'test' } });
    const base = await serverExport();
    const source: MealDataExportType = {
      ...base,
      entries: base.entries.map((e) => ({
        ...e,
        items: e.items.map((item) =>
          item.name === '김치찌개'
            ? { ...item, foodId: 'server-food-stew' }
            : item.name === '비빔밥'
              ? { ...item, foodId: 'server-food-bibim' }
              : item,
        ),
      })),
    };

    const plan = await planMealSync(target, LOCAL_USER, source);
    expect(plan.food).toEqual({ remapped: 1, unknown: ['비빔밥'] });
    await applyMealSync(target, plan);

    const items = await target.mealItem.findMany({ where: { name: { in: ['김치찌개', '비빔밥'] } }, select: { name: true, foodId: true } });
    expect(Object.fromEntries(items.map((i) => [i.name, i.foodId]))).toEqual({
      김치찌개: 'local-food-stew',
      // 이름으로도 없으면 서버 id 를 스냅샷으로 둔다.
      비빔밥: 'server-food-bibim',
    });
    expect(mealSyncHasChanges(await planMealSync(target, LOCAL_USER, source))).toBe(false);
  });

  describe('건강식단 스토리에서 기록한 음식', () => {
    const SLUG = 'kcal-bibim-noodle-swaps';
    const SWAP = '01000';
    let stories: LoadedMealStory[];
    let story: LoadedMealStory;
    let source: MealDataExportType;
    let entryId = '';
    const serverFoods: Record<'recipe' | 'swap' | 'balance', string> = { recipe: '', swap: '', balance: '' };

    beforeAll(async () => {
      stories = await mealStoryStore().list({ includeDrafts: true });
      story = stories.find((s) => s.script.slug === SLUG)!;
      const scale = stories.find((s) => s.script.slug === 'protein-balance')!;
      const recipe = await ensureMealStoryFood(app.prisma, story);
      const swap = await ensureMealStoryFood(app.prisma, story, SWAP);
      const balance = await ensureBalanceFood(app.prisma, scale, 'egg');
      Object.assign(serverFoods, { recipe: recipe.foodId, swap: swap.foodId, balance: balance.foodId });
      entryId = await createEntry({
        ...entry('2026-08-10', 'dinner', []),
        items: [recipe, swap, balance].map((f, i) => ({ name: f.name, foodId: f.foodId, isMain: i === 0, source: 'catalog' })),
      });
      source = await serverExport();
    });

    const itemFoodIds = async (target: PrismaClient): Promise<Array<string | null>> =>
      (await target.mealItem.findMany({ where: { entryId }, orderBy: { sortOrder: 'asc' } })).map((i) => i.foodId);

    it('이미 기록만 맞춘 로컬에도 서버와 같은 id·영양으로 만들어, 스토리 목록이 그 기록을 알아본다', async () => {
      const target = await freshTarget();
      const plain = await planMealSync(target, LOCAL_USER, source);
      expect(plain.food.unknown).toHaveLength(3);
      await applyMealSync(target, plain);
      expect((await mealStoryFoodIds(target, [SLUG])).size).toBe(0);

      const plan = await planMealSync(target, LOCAL_USER, source, mealStoryFoodTargets(stories));
      expect(plan.food).toEqual({ remapped: 0, unknown: [] });
      expect(plan.storyFoods.map((f) => f.id).sort()).toEqual(Object.values(serverFoods).sort());
      expect(plan.added.length + plan.changed.length + plan.removed.length).toBe(0);
      expect(mealSyncHasChanges(plan)).toBe(true);
      await applyMealSync(target, plan);

      expect((await mealStoryFoodIds(target, [SLUG])).get(SLUG)).toEqual({ recipe: serverFoods.recipe, swaps: [serverFoods.swap] });
      expect(await itemFoodIds(target)).toEqual([serverFoods.recipe, serverFoods.swap, serverFoods.balance]);
      const values = (db: PrismaClient) =>
        db.foodItem.findMany({
          where: { id: { in: Object.values(serverFoods) } },
          select: { id: true, name: true, sourceId: true, kcal: true, servingG: true, nutrientsPer100gJson: true },
          orderBy: { id: 'asc' },
        });
      expect(await values(target)).toEqual(await values(app.prisma));
      expect(mealSyncHasChanges(await planMealSync(target, LOCAL_USER, source, mealStoryFoodTargets(stories)))).toBe(false);
    });

    it('로컬에서 이미 그 레시피로 기록했으면 새로 만들지 않고 로컬 음식에 잇는다 — 이름에 (건강식단)이 붙었어도', async () => {
      const target = await freshTarget();
      const name = story.script.recipe!.name;
      await target.foodItem.create({ data: { id: 'same-name-food', name, nameNorm: normalizeTerm(name), source: 'test' } });
      const mine = await ensureMealStoryFood(target, story);

      const plan = await planMealSync(target, LOCAL_USER, source, mealStoryFoodTargets(stories));
      expect(plan.food.remapped).toBe(1);
      expect(plan.storyFoods.map((f) => f.id)).not.toContain(serverFoods.recipe);
      await applyMealSync(target, plan);
      expect(await itemFoodIds(target)).toEqual([mine.foodId, serverFoods.swap, serverFoods.balance]);
      expect(mealSyncHasChanges(await planMealSync(target, LOCAL_USER, source, mealStoryFoodTargets(stories)))).toBe(false);
    });

    it('계획을 세운 뒤 로컬에 같은 음식이 생기면 아무것도 바꾸지 않고 멈춘다', async () => {
      const target = await freshTarget();
      const plan = await planMealSync(target, LOCAL_USER, source, mealStoryFoodTargets(stories));
      await ensureMealStoryFood(target, story);
      await expect(applyMealSync(target, plan)).rejects.toBeInstanceOf(MealSyncError);
      expect(await target.mealEntry.count({ where: { userId: LOCAL_USER } })).toBe(0);
      expect(await target.foodItem.count()).toBe(1);
    });
  });

  it('반영 전 남긴 파일로 되돌릴 수 있다', async () => {
    const target = await freshTarget();
    await target.mealEntry.create({
      data: {
        id: 'before-sync-entry',
        userId: LOCAL_USER,
        eatenAt: new Date('2026-07-01T03:00:00Z'),
        eatenDate: '2026-07-01',
        slot: 'dinner',
        items: { create: [{ id: 'before-sync-item', name: '냉면', nameNorm: normalizeTerm('냉면') }] },
      },
    });
    await target.mealSkip.create({ data: { userId: LOCAL_USER, date: '2026-07-02', slot: 'breakfast' } });
    const before = await snapshotLocalMeals(target, LOCAL_USER);

    await syncAll(target, await serverExport());
    expect(await target.mealEntry.count({ where: { id: 'before-sync-entry' } })).toBe(0);

    await syncAll(target, before);
    const after = await snapshotLocalMeals(target, LOCAL_USER);
    expect(after.entries).toEqual(before.entries);
    expect(after.skips).toEqual(before.skips);
  });

  it('같은 id 의 기록이 로컬의 다른 계정에 있으면 아무것도 바꾸지 않고 멈춘다', async () => {
    const target = await freshTarget();
    await target.user.create({ data: { id: 'someone-else', email: 'someone@seed.local', passwordHash: 'x' } });
    await target.mealEntry.create({
      data: { id: ids.stew!, userId: 'someone-else', eatenAt: new Date('2026-08-03T03:00:00Z'), eatenDate: '2026-08-03', slot: 'lunch' },
    });

    await expect(planMealSync(target, LOCAL_USER, await serverExport())).rejects.toBeInstanceOf(MealSyncError);
    expect(await target.mealEntry.count({ where: { userId: LOCAL_USER } })).toBe(0);
  });
});
