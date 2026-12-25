// 운영(ninelife.kr) 내 식단 기록을 로컬 DB 에 그대로 비추기(2026-12-25) — scripts/sync-my-meals.ts 가 쓴다.
//
// 서버 → 로컬 한 방향. 원본은 서버의 내보내기(MealDataExport)이고, 로컬의 같은 이메일 계정 기록을 그것과 똑같이 맞춘다:
// 서버에 없는 로컬 기록은 지우고, 내용이 다른 기록은 통째로 바꿔 넣고, 같은 기록은 건드리지 않는다. 기록·항목·사진 행의 id 와
// 사진 토큰은 서버 값을 그대로 쓴다 — 로컬 prod.db 가 서버 사본이라 이미 같은 id 이고, 다음 실행이 '같음'으로 수렴한다.
//
// 범위: 기록(항목·사진 행)·안 먹음 표시·식단 설정. 추천 이력·영양 조언(다시 만들어지는 캐시)은 건드리지 않는다.
// 기존 백업·복원(meal-data.service.ts)을 쓰지 않는 이유: 복원은 덧붙이기만 하고 백업마다 새 archiveId 라 두 번째부터
// 기록이 겹쳐 쌓인다. 사진 바이너리는 여기서 다루지 않는다(스크립트가 받는다).

import { isDeepStrictEqual } from 'node:util';
import type { PrismaClient } from '@prisma/client';
import {
  MEAL_DATA_EXPORT_FORMAT,
  MEAL_DATA_EXPORT_VERSION,
  MealDataExport,
  MealPreference,
  type MealDataExportEntryType,
  type MealDataExportType,
  type MealPreferenceType,
  type MealSkipType,
} from '@repo/api-contract';
import { chunk } from '../../lib/array.js';
import { normalizeTerm } from '../../lib/text.js';
import { MEAL_DATA_EXPORT_PHOTO_NOTICE, toMealDataExportEntry } from './meal-data.service.js';
import { noExtrasToJson } from './meal-extras.js';
import { toMealPreference } from './meal-preference.service.js';

type Entry = MealDataExportEntryType;

// SQLite 바인딩 변수 수를 넘지 않게 IN 목록·createMany 를 나눈다.
const IN_CHUNK = 500;
const ENTRY_CHUNK = 500;
const ITEM_CHUNK = 1_500;

export class MealSyncError extends Error {}

export interface MealSyncEntryBrief {
  id: string;
  eatenDate: string;
  slot: string;
  names: string[];
}

export interface MealSyncPlan {
  userId: string;
  /** 로컬에 없는 서버 기록(음식 id 를 로컬 카탈로그에 맞춘 뒤의 모양). */
  added: Entry[];
  /** 로컬에도 있지만 내용이 다른 서버 기록 — 로컬 것을 지우고 이것으로 바꿔 넣는다. */
  changed: Entry[];
  /** 서버에 없는 로컬 기록 — 지운다. */
  removed: MealSyncEntryBrief[];
  unchanged: number;
  skips: { add: MealSkipType[]; remove: Array<MealSkipType & { id: string }> };
  /** none = 서버에 저장한 설정이 없다(로컬 것을 그대로 둔다). */
  preference: { action: 'none' | 'same' | 'update'; value: MealPreferenceType | null };
  /** 서버의 음식 id 가 로컬 카탈로그에 없어 이름으로 다시 맞춘 항목 수와, 이름으로도 못 찾은 음식 이름. */
  food: { remapped: number; unknown: string[] };
  /** 지우거나 바꾸는 기록에서 빠지는 사진 토큰 — 반영한 뒤 로컬 파일도 지운다. */
  droppedPhotoTokens: string[];
  /** 기록에 붙지 않은 내 사진 행 중 서버 토큰과 겹치는 것 — 반영할 때 먼저 지운다. */
  orphanPhotoTokens: string[];
  /** 반영한 뒤 서버 기록에 붙어 있을 사진 토큰 전부(로컬 파일 확인·받기용). */
  photoTokens: string[];
}

export const mealSyncHasChanges = (plan: MealSyncPlan): boolean =>
  plan.added.length + plan.changed.length + plan.removed.length + plan.skips.add.length + plan.skips.remove.length > 0 ||
  plan.preference.action === 'update';

const skipKey = (skip: { date: string; slot: string }): string => `${skip.date}|${skip.slot}`;

const brief = (entry: Entry): MealSyncEntryBrief => ({
  id: entry.id,
  eatenDate: entry.eatenDate,
  slot: entry.slot,
  names: entry.items.map((item) => item.name),
});

const findInChunks = async <T>(ids: string[], query: (part: string[]) => Promise<T[]>): Promise<T[]> => {
  const out: T[] = [];
  for (const part of chunk([...new Set(ids)], IN_CHUNK)) out.push(...(await query(part)));
  return out;
};

const localEntries = async (prisma: PrismaClient, userId: string): Promise<Entry[]> => {
  const rows = await prisma.mealEntry.findMany({
    where: { userId },
    include: { items: true, photos: true },
    orderBy: [{ eatenAt: 'asc' }, { id: 'asc' }],
  });
  return rows.map(toMealDataExportEntry);
};

/**
 * 서버 음식 id 가 로컬 카탈로그에 없으면 같은 이름(nameNorm)의 로컬 음식으로 바꾼다. 카탈로그 id 는 적재할 때 만드는 cuid 라
 * 서버와 로컬이 따로 적재한 음식은 이름이 같아도 id 가 다르다. 이름으로도 없으면 서버 id 를 그대로 둔다(스냅샷, FK 아님).
 */
const remapFoodIds = async (
  prisma: PrismaClient,
  entries: Entry[],
): Promise<{ entries: Entry[]; remapped: number; unknown: string[] }> => {
  const foodIds = entries.flatMap((entry) => entry.items.flatMap((item) => (item.foodId ? [item.foodId] : [])));
  const known = new Set(
    (await findInChunks(foodIds, (part) => prisma.foodItem.findMany({ where: { id: { in: part } }, select: { id: true } }))).map(
      (row) => row.id,
    ),
  );
  const missingNames = entries.flatMap((entry) =>
    entry.items.flatMap((item) => (item.foodId && !known.has(item.foodId) ? [normalizeTerm(item.name)] : [])),
  );
  const byName = new Map(
    (
      await findInChunks(missingNames, (part) =>
        prisma.foodItem.findMany({ where: { nameNorm: { in: part } }, select: { id: true, nameNorm: true } }),
      )
    ).map((row) => [row.nameNorm, row.id]),
  );
  let remapped = 0;
  const unknown = new Set<string>();
  const mapped = entries.map((entry) => {
    if (!entry.items.some((item) => item.foodId && !known.has(item.foodId))) return entry;
    return {
      ...entry,
      items: entry.items.map((item) => {
        if (!item.foodId || known.has(item.foodId)) return item;
        const local = byName.get(normalizeTerm(item.name));
        if (!local) {
          unknown.add(item.name);
          return item;
        }
        remapped += 1;
        return { ...item, foodId: local };
      }),
    };
  });
  return { entries: mapped, remapped, unknown: [...unknown].sort() };
};

/** 로컬 계정(userId)을 서버 내보내기(source)와 같게 만들 계획 — DB 는 읽기만 한다. */
export async function planMealSync(
  prisma: PrismaClient,
  userId: string,
  source: MealDataExportType,
): Promise<MealSyncPlan> {
  const server = MealDataExport.parse(source);
  const { entries: incoming, remapped, unknown } = await remapFoodIds(prisma, server.entries);
  const local = new Map((await localEntries(prisma, userId)).map((entry) => [entry.id, entry]));

  const added: Entry[] = [];
  const changed: Entry[] = [];
  let unchanged = 0;
  for (const entry of incoming) {
    const mine = local.get(entry.id);
    if (!mine) added.push(entry);
    else if (isDeepStrictEqual(mine, entry)) unchanged += 1;
    else changed.push(entry);
  }
  const serverIds = new Set(incoming.map((entry) => entry.id));
  const removedEntries = [...local.values()].filter((entry) => !serverIds.has(entry.id));
  const replaced = new Set([...changed, ...removedEntries].map((entry) => entry.id));
  const writing = [...added, ...changed];

  // 같은 id 가 다른 계정·다른 기록에 이미 있으면 멈춘다 — 이 DB 가 서버 사본이 아니거나 둘이 어긋났다는 뜻이다.
  const foreignEntries = await findInChunks(
    added.map((entry) => entry.id),
    (part) => prisma.mealEntry.findMany({ where: { id: { in: part } }, select: { id: true } }),
  );
  if (foreignEntries.length > 0) {
    throw new MealSyncError(`다른 계정에 같은 id 의 식단 기록이 있습니다(${foreignEntries[0]!.id}) — 대상 DB 를 확인하세요.`);
  }
  const foreignItems = (
    await findInChunks(
      writing.flatMap((entry) => entry.items.map((item) => item.id)),
      (part) => prisma.mealItem.findMany({ where: { id: { in: part } }, select: { id: true, entryId: true } }),
    )
  ).filter((row) => !replaced.has(row.entryId));
  if (foreignItems.length > 0) {
    throw new MealSyncError(`다른 기록에 같은 id 의 음식 항목이 있습니다(${foreignItems[0]!.id}) — 대상 DB 를 확인하세요.`);
  }
  const photoRows = await findInChunks(
    writing.flatMap((entry) => entry.photos.map((photo) => photo.token)),
    (part) =>
      prisma.mealPhoto.findMany({ where: { token: { in: part } }, select: { token: true, userId: true, entryId: true } }),
  );
  const orphanPhotoTokens: string[] = [];
  for (const row of photoRows) {
    if (row.userId === userId && row.entryId === null) orphanPhotoTokens.push(row.token);
    else if (row.userId !== userId || !row.entryId || !replaced.has(row.entryId)) {
      throw new MealSyncError(`다른 기록에 같은 사진이 붙어 있습니다(${row.token}) — 대상 DB 를 확인하세요.`);
    }
  }

  const keptTokens = new Set(writing.flatMap((entry) => entry.photos.map((photo) => photo.token)));
  const droppedPhotoTokens = [...changed.map((entry) => local.get(entry.id)!), ...removedEntries]
    .flatMap((entry) => entry.photos.map((photo) => photo.token))
    .filter((token) => !keptTokens.has(token));

  const localSkips = await prisma.mealSkip.findMany({
    where: { userId },
    select: { id: true, date: true, slot: true },
    orderBy: [{ date: 'asc' }, { slot: 'asc' }],
  });
  const serverSkipKeys = new Set(server.skips.map(skipKey));
  const localSkipKeys = new Set(localSkips.map(skipKey));
  const skips = {
    add: server.skips.filter((skip) => !localSkipKeys.has(skipKey(skip))),
    remove: localSkips
      .filter((skip) => !serverSkipKeys.has(skipKey(skip)))
      .map((skip) => ({ id: skip.id, date: skip.date, slot: skip.slot as MealSkipType['slot'] })),
  };

  let preference: MealSyncPlan['preference'] = { action: 'none', value: null };
  if (server.preference) {
    const row = await prisma.mealPreference.findUnique({ where: { userId } });
    const same = row !== null && isDeepStrictEqual(MealPreference.parse(toMealPreference(row)), server.preference);
    preference = { action: same ? 'same' : 'update', value: server.preference };
  }

  return {
    userId,
    added,
    changed,
    removed: removedEntries.map(brief),
    unchanged,
    skips,
    preference,
    food: { remapped, unknown },
    droppedPhotoTokens,
    orphanPhotoTokens,
    photoTokens: incoming.flatMap((entry) => entry.photos.map((photo) => photo.token)),
  };
}

/** 계획을 한 트랜잭션으로 반영한다 — 중간에 실패하면 아무것도 바뀌지 않는다. 사진 파일은 부른 쪽이 정리한다. */
export async function applyMealSync(prisma: PrismaClient, plan: MealSyncPlan): Promise<void> {
  const { userId } = plan;
  const writing = [...plan.added, ...plan.changed];
  const replacedIds = [...plan.changed.map((entry) => entry.id), ...plan.removed.map((entry) => entry.id)];
  await prisma.$transaction(
    async (tx) => {
      for (const ids of chunk(plan.skips.remove.map((skip) => skip.id), IN_CHUNK)) {
        await tx.mealSkip.deleteMany({ where: { userId, id: { in: ids } } });
      }
      for (const tokens of chunk(plan.orphanPhotoTokens, IN_CHUNK)) {
        await tx.mealPhoto.deleteMany({ where: { userId, entryId: null, token: { in: tokens } } });
      }
      // 항목·사진 행은 cascade 로 함께 지워진다.
      for (const ids of chunk(replacedIds, IN_CHUNK)) {
        await tx.mealEntry.deleteMany({ where: { userId, id: { in: ids } } });
      }
      for (const part of chunk(writing, ENTRY_CHUNK)) {
        await tx.mealEntry.createMany({
          data: part.map((entry) => ({
            id: entry.id,
            userId,
            eatenAt: new Date(entry.eatenAt),
            eatenDate: entry.eatenDate,
            slot: entry.slot,
            mealType: entry.mealType,
            placeId: entry.placeId,
            placeName: entry.placeName,
            memo: entry.memo,
            source: entry.source,
            originRecommendationId: entry.originRecommendationId,
            noExtrasJson: noExtrasToJson(entry.noExtras ?? []),
            recognitionJson: entry.recognition ? JSON.stringify(entry.recognition) : null,
            photoPurgedAt: entry.photoPurgedAt ? new Date(entry.photoPurgedAt) : null,
            createdAt: new Date(entry.createdAt),
            updatedAt: new Date(entry.updatedAt),
          })),
        });
      }
      const items = writing.flatMap((entry) => entry.items.map((item) => ({ entryId: entry.id, item })));
      for (const part of chunk(items, ITEM_CHUNK)) {
        await tx.mealItem.createMany({
          data: part.map(({ entryId, item }) => ({
            id: item.id,
            entryId,
            name: item.name,
            nameNorm: normalizeTerm(item.name),
            foodId: item.foodId,
            dishType: item.dishType,
            mainIngredient: item.mainIngredient,
            cuisine: item.cuisine,
            portion: item.portion,
            servings: item.servings,
            portionSource: item.portionSource,
            isMain: item.isMain,
            confidence: item.confidence,
            recognitionDishId: item.recognitionDishId,
            selectedCandidateRank: item.selectedCandidateRank,
            catalogMatchedBy: item.catalogMatchedBy,
            catalogMatchScore: item.catalogMatchScore,
            source: item.source,
            sortOrder: item.sortOrder,
            kcal: item.kcal,
            proteinG: item.proteinG,
            sodiumMg: item.sodiumMg,
            nutritionFrom: item.nutritionFrom,
            nutritionBasis: item.nutritionBasis,
            menuName: item.menuName,
            menuPrice: item.menuPrice,
          })),
        });
      }
      const photos = writing.flatMap((entry) => entry.photos.map((photo) => ({ entryId: entry.id, photo })));
      for (const part of chunk(photos, ITEM_CHUNK)) {
        await tx.mealPhoto.createMany({
          data: part.map(({ entryId, photo }) => ({
            token: photo.token,
            entryId,
            userId,
            width: photo.width,
            height: photo.height,
            byteSize: photo.byteSize,
            sortOrder: photo.sortOrder,
            createdAt: new Date(photo.createdAt),
          })),
        });
      }
      for (const part of chunk(plan.skips.add, ITEM_CHUNK)) {
        await tx.mealSkip.createMany({ data: part.map((skip) => ({ userId, date: skip.date, slot: skip.slot })) });
      }
      const pref = plan.preference.value;
      if (plan.preference.action === 'update' && pref) {
        const data = {
          weightsJson: JSON.stringify(pref.weights),
          excludedFoodsJson: JSON.stringify(pref.excludedFoods),
          allergensJson: JSON.stringify(pref.allergens),
          dislikedFoodsJson: JSON.stringify(pref.dislikedFoods),
          likedFoodsJson: JSON.stringify(pref.likedFoods),
          mealTypesJson: JSON.stringify(pref.mealTypes),
          slotsJson: JSON.stringify(pref.slots),
          sex: pref.sex ?? null,
          birthYear: pref.birthYear ?? null,
          onboarded: pref.onboarded,
          updatedAt: new Date(pref.updatedAt),
        };
        await tx.mealPreference.upsert({ where: { userId }, update: data, create: { userId, ...data } });
      }
    },
    // 개발 서버가 같은 DB 를 쓰고 있을 수 있다 — 잠금이 풀리길 조금 기다린다.
    { maxWait: 30_000, timeout: 120_000 },
  );
}

/**
 * 로컬 계정의 지금 식단을 내보내기 형식으로 — 반영 전에 파일로 남겨, 같은 스크립트의 `--from-file` 로 되돌린다.
 * 추천 이력은 동기화 범위가 아니라 비워 둔다(되돌릴 때도 건드리지 않는다).
 */
export async function snapshotLocalMeals(prisma: PrismaClient, userId: string, now = new Date()): Promise<MealDataExportType> {
  const [entries, preference, skips] = await Promise.all([
    localEntries(prisma, userId),
    prisma.mealPreference.findUnique({ where: { userId } }),
    prisma.mealSkip.findMany({ where: { userId }, select: { date: true, slot: true }, orderBy: [{ date: 'asc' }, { slot: 'asc' }] }),
  ]);
  return MealDataExport.parse({
    format: MEAL_DATA_EXPORT_FORMAT,
    version: MEAL_DATA_EXPORT_VERSION,
    exportedAt: now.toISOString(),
    notice: { photoBinariesIncluded: false, message: MEAL_DATA_EXPORT_PHOTO_NOTICE },
    entries,
    orphanPhotos: [],
    preference: preference ? toMealPreference(preference) : null,
    recommendations: [],
    skips,
  });
}
