import { mkdir, mkdtemp, readFile, readdir, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import sharp from 'sharp';
import {
  MEAL_MAX_ENTRIES_PER_DAY,
  MEAL_MAX_ENTRIES_PER_USER,
  type ListMealEntriesResultType,
  type MealCalendarResultType,
  type MealEntryType,
  type MealExtrasResultType,
  type MealPreferenceType,
  type RecognizedDishType,
  type MealStatsResultType,
  type UploadMealPhotoResultType,
} from '@repo/api-contract';
import { buildApp } from '../../app.js';
import { seedAuthUsers } from '../../test-utils/seed-users.js';
import { useIsolatedDatabase, type IsolatedDatabase } from '../../test-utils/temp-db.js';
import { upsertFoodSeeds } from '../food/food-import.service.js';
import { toMfdsFoodRow, type MfdsFoodRow } from '../food/mfds-food.js';
import { replaceMfdsFoods } from '../food/mfds-food-load.js';
import { MealPhotoService } from './meal-photo.service.js';
import { MealService } from './meal.service.js';

// 식단 기록 라우트 — 격리 DB. ① 인증 ② 생성 시 카탈로그 매칭으로 분류 자동 채움 ③ 목록/커서
// ④ 달력 ⑤ 통계 ⑥ 사진 업로드·조회·소유 검증 ⑦ 수정(항목 전량 교체)·삭제 ⑧ 선호 설정.

const ENTRIES = '/api/v1/meals';
const PHOTOS = '/api/v1/meals/photos';

const recognizedDish = (overrides: Partial<RecognizedDishType> = {}): RecognizedDishType => ({
  name: '김치찌개',
  candidates: [{ name: '김치찌개', confidence: 0.7 }],
  confidence: 0.7,
  isMain: true,
  portion: 'normal',
  isDrink: false,
  photoIndex: 0,
  foodId: null,
  matchedName: '김치찌개',
  dishType: 'stew',
  mainIngredient: 'pork',
  cuisine: 'korean',
  ...overrides,
});

const multipart = (
  buf: Buffer,
  filename = 'meal.jpg',
): { payload: Buffer; headers: Record<string, string> } => {
  const boundary = '----lifepickrtest';
  const head = Buffer.from(
    `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${filename}"\r\nContent-Type: image/jpeg\r\n\r\n`,
  );
  const tail = Buffer.from(`\r\n--${boundary}--\r\n`);
  return {
    payload: Buffer.concat([head, buf, tail]),
    headers: { 'content-type': `multipart/form-data; boundary=${boundary}` },
  };
};

describe('meal routes (격리 DB)', () => {
  let app: FastifyInstance;
  let isolated: IsolatedDatabase;
  let auth: { authorization: string };
  let otherAuth: { authorization: string };
  let jpeg: Buffer;

  beforeAll(async () => {
    isolated = await useIsolatedDatabase();
    app = await buildApp({ logger: false });
    await app.ready();
    await seedAuthUsers(app, [
      { id: 'meal-user', role: 'USER' },
      { id: 'meal-other', role: 'USER' },
      // 빠른 추가 집계는 사용자 기록 전체를 보므로 다른 테스트 기록과 섞이지 않게 따로 둔다.
      { id: 'meal-quick', role: 'USER' },
      { id: 'meal-extras', role: 'USER' },
    ]);
    auth = {
      authorization: `Bearer ${app.jwt.sign({ userId: 'meal-user', email: 'm@x.com', role: 'USER' })}`,
    };
    otherAuth = {
      authorization: `Bearer ${app.jwt.sign({ userId: 'meal-other', email: 'o@x.com', role: 'USER' })}`,
    };
    await upsertFoodSeeds(app.prisma, [
      {
        name: '김치찌개',
        dishType: 'stew',
        mainIngredient: 'pork',
        cuisine: 'korean',
        source: 'manual',
      },
      {
        name: '영양덮밥',
        dishType: 'rice',
        mainIngredient: 'beef',
        cuisine: 'korean',
        nutrition: {
          kcal: 500,
          carbG: 70,
          proteinG: 20,
          fatG: 14,
          sodiumMg: 800,
          sugarG: 5,
        },
        source: 'manual',
      },
      // 식약처 외식 행처럼 식품중량(1인분)이 기준량 100g 인 주요리 — 한 끼 양이 아니다.
      {
        name: '제육볶음',
        dishType: 'stir_fry',
        mainIngredient: 'pork',
        cuisine: 'korean',
        servingG: 100,
        kcalPer100g: 151,
        nutrition: { kcal: 151, carbG: 5.7, proteinG: 12.2, fatG: 8.4, sodiumMg: 220, sugarG: null },
        source: 'manual',
      },
    ]);
    jpeg = await sharp({
      create: { width: 40, height: 30, channels: 3, background: { r: 200, g: 120, b: 60 } },
    })
      .jpeg()
      .toBuffer();
  });
  afterAll(async () => {
    await app.close();
    isolated.restore();
  });

  let entryId = '';

  it('인증 없으면 401', async () => {
    expect((await app.inject({ method: 'GET', url: ENTRIES })).statusCode).toBe(401);
    expect((await app.inject({ method: 'POST', url: PHOTOS })).statusCode).toBe(401);
  });

  it('기록 생성 — 사용자가 분류를 안 보내면 카탈로그 매칭으로 채운다', async () => {
    const res = await app.inject({
      method: 'POST',
      url: ENTRIES,
      headers: auth,
      payload: {
        eatenAt: '2026-08-20T03:10:00.000Z',
        eatenDate: '2026-08-20',
        slot: 'lunch',
        mealType: 'dining_out',
        placeId: '123',
        placeName: '숯토리',
        memo: '맛있었다',
        source: 'manual',
        items: [
          { name: '김치 찌개', isMain: true, source: 'manual' },
          { name: '공깃밥', isMain: false, source: 'manual', portion: 'normal' },
        ],
      },
    });
    expect(res.statusCode).toBe(201);
    const entry = res.json<MealEntryType>();
    entryId = entry.id;
    expect(entry.items).toHaveLength(2);
    // '김치 찌개' → normalizeTerm 으로 카탈로그 '김치찌개' 와 매칭.
    expect(entry.items[0]).toMatchObject({
      name: '김치 찌개',
      dishType: 'stew',
      mainIngredient: 'pork',
      cuisine: 'korean',
    });
    expect(entry.items[0]?.nutritionBasis).toBe('missing');
    expect(entry.items[0]?.foodId).not.toBeNull();
    // 매칭 안 되는 항목은 이름 규칙만 반영(분류 null 가능) — 실패가 아니다.
    expect(entry.items[1]?.name).toBe('공깃밥');
    expect(entry.placeName).toBe('숯토리');
  });

  it('사용자가 보낸 분류는 서버가 덮어쓰지 않는다', async () => {
    const res = await app.inject({
      method: 'POST',
      url: ENTRIES,
      headers: auth,
      payload: {
        eatenAt: '2026-08-21T10:00:00.000Z',
        eatenDate: '2026-08-21',
        slot: 'dinner',
        source: 'photo',
        items: [
          {
            name: '김치찌개',
            dishType: 'soup',
            mainIngredient: 'beef',
            cuisine: 'other',
            isMain: true,
            source: 'recognized',
            confidence: 0.7,
          },
        ],
        recognition: { model: 'gemma4:31b', version: 1, dishes: [recognizedDish()] },
      },
    });
    expect(res.statusCode).toBe(201);
    const entry = res.json<MealEntryType>();
    expect(entry.items[0]).toMatchObject({
      dishType: 'soup',
      mainIngredient: 'beef',
      cuisine: 'other',
      confidence: 0.7,
    });
    expect(entry.recognition).toMatchObject({ model: 'gemma4:31b', version: 1 });
  });

  it('존재하지 않는 foodId는 이름으로 다시 매칭하고 다른 음식의 영양과 결합하지 않는다', async () => {
    const expectedFood = await app.prisma.foodItem.findFirstOrThrow({
      where: { name: '영양덮밥' },
    });
    const res = await app.inject({
      method: 'POST',
      url: ENTRIES,
      headers: auth,
      payload: {
        eatenAt: '2026-08-21T10:30:00.000Z',
        eatenDate: '2026-08-21',
        slot: 'dinner',
        source: 'manual',
        items: [
          {
            name: '영양덮밥',
            foodId: 'missing-food-id',
            catalogMatchedBy: 'food_id',
            catalogMatchScore: 1,
            isMain: true,
            source: 'manual',
          },
        ],
      },
    });
    expect(res.statusCode).toBe(201);
    const created = res.json<MealEntryType>();
    try {
      expect(created.items[0]).toMatchObject({
        foodId: expectedFood.id,
        catalogMatchedBy: 'normalized_name',
        catalogMatchScore: 1,
        kcal: 500,
        proteinG: 20,
        sodiumMg: 800,
        nutritionBasis: 'direct',
      });
    } finally {
      await app.prisma.mealEntry.delete({ where: { id: created.id } });
    }
  });

  it('카탈로그 1인분이 100g 이하인 주식은 통상 1인분으로, 반찬은 카탈로그 1인분으로 영양을 남긴다', async () => {
    const res = await app.inject({
      method: 'POST',
      url: ENTRIES,
      headers: auth,
      payload: {
        eatenAt: '2026-10-01T10:00:00.000Z',
        eatenDate: '2026-10-01',
        slot: 'dinner',
        source: 'manual',
        items: [
          { name: '제육볶음', isMain: true, source: 'manual' },
          { name: '제육볶음', isMain: true, portion: 'large', source: 'manual' },
          { name: '제육볶음', isMain: false, source: 'manual' },
        ],
      },
    });
    expect(res.statusCode).toBe(201);
    const created = res.json<MealEntryType>();
    try {
      expect(created.items[0]).toMatchObject({
        kcal: 378,
        proteinG: 30.5,
        sodiumMg: 550,
        nutritionBasis: 'typical_portion',
        nutritionFrom: '볶음 통상 1인분 250g',
      });
      // 양 배수는 통상 1인분 위에 곱한다(많이 ×1.5).
      expect(created.items[1]?.kcal).toBe(566);
      expect(created.items[2]).toMatchObject({ kcal: 151, nutritionBasis: 'direct', nutritionFrom: null });
    } finally {
      await app.prisma.mealEntry.delete({ where: { id: created.id } });
    }
  });

  it('카탈로그가 모르는 포장 제품 이름은 그 제품 값 — 카탈로그가 아는 이름·식당 메뉴·흔한 음식 이름은 그대로', async () => {
    const product = (code: string, name: string, maker: string, kcal: string, weight: string): MfdsFoodRow =>
      toMfdsFoodRow({
        FOOD_CD: code,
        FOOD_NM_KR: name,
        DB_GRP_NM: '가공식품',
        DB_CLASS_NM: '상용제품',
        MAKER_NM: maker,
        SERVING_SIZE: '100g',
        AMT_NUM1: kcal,
        AMT_NUM3: '8',
        AMT_NUM13: '1000',
        Z10500: weight,
      })!;
    await replaceMfdsFoods(
      app.prisma,
      [
        product('P1', '신라면', '(주)농심', '417', '120g'),
        product('P2', '신라면', '(주)농심 구미공장', '417', '120g'),
        // 한 업체가 두 번 실어 제품 판정은 통과하지만, 카탈로그가 아는 이름이라 쓰지 않는다.
        product('P3', '제육볶음', '주식회사 오도락', '200', '100g'),
        product('P4', '제육볶음', '주식회사 오도락', '200', '100g'),
        // 여러 업체가 같은 이름으로 낸다 — 흔한 음식 이름.
        product('P5', '스파게티', 'PASTIFICIO LUCIO GAROFALO S.P.A.', '355', '500g'),
        product('P6', '스파게티', 'DURUM GIDA SANAYI', '320', '400g'),
      ],
      'test',
    );
    // 운영 카탈로그처럼 '신라면'이 영양 없는 외식 어휘 행으로 있어도 제품 값을 쓴다.
    await upsertFoodSeeds(app.prisma, [
      { name: '신라면', dishType: 'noodle', mainIngredient: 'other', cuisine: 'korean', source: 'manual' },
    ]);
    const res = await app.inject({
      method: 'POST',
      url: ENTRIES,
      headers: auth,
      payload: {
        eatenAt: '2026-12-27T03:00:00.000Z',
        eatenDate: '2026-12-27',
        slot: 'lunch',
        source: 'manual',
        items: [
          { name: '신라면', isMain: true, source: 'manual' },
          { name: '신라면', isMain: true, servings: 2, source: 'manual' },
          { name: '제육볶음', isMain: true, source: 'manual' },
          { name: '스파게티', isMain: true, source: 'manual' },
          { name: '신라면', menuName: '신라면', menuPrice: 4000, isMain: true, source: 'manual' },
        ],
      },
    });
    expect(res.statusCode).toBe(201);
    const created = res.json<MealEntryType>();
    try {
      expect(created.items[0]).toMatchObject({
        kcal: 500,
        proteinG: 9.6,
        sodiumMg: 1200,
        nutritionBasis: 'direct',
        nutritionFrom: '신라면(농심) 한 포장 120g · 제품 영양정보',
        dishType: 'noodle',
      });
      expect(created.items[1]?.kcal).toBe(1001);
      expect(created.items[2]).toMatchObject({ kcal: 378, nutritionBasis: 'typical_portion' });
      // 흔한 음식 이름은 제품 값을 쓰지 않는다(뒤의 업체 고유 이름 규칙·이름 추정은 그대로 돈다).
      expect(created.items[3]?.nutritionFrom ?? '').not.toContain('제품 영양정보');
      expect(created.items[4]?.nutritionFrom ?? '').not.toContain('제품 영양정보');
    } finally {
      await app.prisma.mealEntry.delete({ where: { id: created.id } });
      await replaceMfdsFoods(app.prisma, [], 'test-empty');
      await app.prisma.foodItem.deleteMany({ where: { name: '신라면' } });
    }
  });

  it('어드민 어휘로 음식별 1인분 중량을 정하면 원본을 고치지 않고 그 중량으로 남긴다', async () => {
    const lexicon = await app.prisma.menuLexicon.create({
      data: { kind: 'portion', term: '제육볶음', target: '300' },
    });
    // 어휘는 10분 캐시라, 방금 넣은 행을 읽도록 새 서비스로 저장한다.
    const meals = new MealService(app.prisma, { photos: app.mealPhotos });
    let entryIdToDelete: string | null = null;
    try {
      const created = await meals.create('meal-user', {
        eatenAt: '2026-10-01T10:00:00.000Z',
        eatenDate: '2026-10-01',
        slot: 'dinner',
        source: 'manual',
        photoTokens: [],
        items: [{ name: '제육볶음', isMain: true, source: 'manual' }],
      });
      entryIdToDelete = created.id;
      expect(created.items[0]).toMatchObject({ kcal: 453, nutritionBasis: 'direct', nutritionFrom: null });
      const food = await app.prisma.foodItem.findFirstOrThrow({ where: { name: '제육볶음' } });
      expect(food).toMatchObject({ servingG: 100, kcal: 151 });
    } finally {
      if (entryIdToDelete) await app.prisma.mealEntry.delete({ where: { id: entryIdToDelete } });
      await app.prisma.menuLexicon.delete({ where: { id: lexicon.id } });
    }
  });

  it('카탈로그로 못 채운 이름은 이름 추정(캐시)으로 채우고, 그래도 빈 이름만 커밋 뒤 백그라운드에 넘긴다', async () => {
    const estimator = {
      lookup: vi.fn(async (name: string) =>
        name === '처음보는탕'
          ? {
              estimate: {
                kcal: 200,
                proteinG: 10,
                sodiumMg: 900,
                nutritionFrom: '해장국',
                basis: 'donor_estimate' as const,
              },
              askable: false,
            }
          : { estimate: null, askable: true },
      ),
      schedule: vi.fn(() => 1),
    };
    const meals = new MealService(app.prisma, { photos: app.mealPhotos, estimator });
    let entryIdToDelete: string | null = null;
    try {
      const created = await meals.create('meal-user', {
        eatenAt: '2026-10-01T10:00:00.000Z',
        eatenDate: '2026-10-01',
        slot: 'dinner',
        source: 'manual',
        photoTokens: [],
        items: [
          { name: '처음보는탕', isMain: true, portion: 'large', source: 'manual' },
          { name: '정말모르는음식', isMain: true, source: 'manual' },
          // 카탈로그로 채워지는 음식은 추정을 묻지 않는다.
          { name: '영양덮밥', isMain: true, source: 'manual' },
        ],
      });
      entryIdToDelete = created.id;
      expect(created.items[0]).toMatchObject({
        foodId: null,
        kcal: 300,
        proteinG: 15,
        sodiumMg: 1350,
        nutritionBasis: 'donor_estimate',
        nutritionFrom: '해장국',
      });
      expect(created.items[1]).toMatchObject({ kcal: null, nutritionBasis: 'missing' });
      expect(created.items[2]).toMatchObject({ kcal: 500, nutritionBasis: 'direct' });
      expect(estimator.lookup.mock.calls.map(([name]) => name)).toEqual(['처음보는탕', '정말모르는음식']);
      expect(estimator.schedule).toHaveBeenCalledWith(['정말모르는음식']);

      // 수정 저장도 같은 규칙.
      estimator.schedule.mockClear();
      await meals.update('meal-user', created.id, {
        items: [{ name: '정말모르는음식', isMain: false, source: 'manual' }],
      });
      expect(estimator.schedule).toHaveBeenCalledWith(['정말모르는음식']);
    } finally {
      if (entryIdToDelete) await app.prisma.mealEntry.delete({ where: { id: entryIdToDelete } });
    }
  });

  it('불완전·범위 초과·임의 필드가 있는 인식 snapshot POST를 400으로 거절한다', async () => {
    const basePayload = {
      eatenAt: '2026-08-21T11:00:00.000Z',
      eatenDate: '2026-08-21',
      slot: 'dinner',
      source: 'photo',
      items: [{ name: '김치찌개', isMain: true, source: 'recognized' }],
    };
    const invalidSnapshots: unknown[] = [
      { model: 'vision', version: 2, dishes: [{ name: '김치찌개' }] },
      {
        model: 'vision',
        version: 2,
        dishes: [recognizedDish({ confidence: 1.1 })],
      },
      {
        model: 'vision',
        version: 2,
        dishes: [{ ...recognizedDish(), hiddenPrompt: '저장하지 마세요' }],
      },
      { model: 'vision', version: 2, dishes: Array.from({ length: 21 }, () => recognizedDish()) },
      { model: 'vision', version: 0, dishes: [recognizedDish()] },
    ];

    for (const recognition of invalidSnapshots) {
      const res = await app.inject({
        method: 'POST',
        url: ENTRIES,
        headers: auth,
        payload: { ...basePayload, recognition },
      });
      expect(res.statusCode).toBe(400);
    }
  });

  it('구버전 recognitionJson 응답은 완전한 dish만 안전하게 남긴다', async () => {
    const id = 'meal-legacy-recognition';
    await app.prisma.mealEntry.create({
      data: {
        id,
        userId: 'meal-user',
        eatenAt: new Date('2026-08-18T03:00:00.000Z'),
        eatenDate: '2026-08-18',
        slot: 'lunch',
        recognitionJson: JSON.stringify({
          model: ' legacy-model ',
          version: 0,
          dishes: [
            recognizedDish({ name: '된장찌개', matchedName: '된장찌개' }),
            { name: '필드가 모자란 구버전' },
            { ...recognizedDish({ name: '비밀 항목' }), secret: true },
          ],
        }),
        items: {
          create: { name: '된장찌개', nameNorm: '된장찌개', isMain: true, source: 'recognized' },
        },
      },
    });

    const res = await app.inject({ method: 'GET', url: `${ENTRIES}/${id}`, headers: auth });
    expect(res.statusCode).toBe(200);
    expect(res.json<MealEntryType>().recognition).toEqual({
      model: 'legacy-model',
      version: null,
      dishes: [recognizedDish({ name: '된장찌개', matchedName: '된장찌개' })],
    });
    await app.prisma.mealEntry.delete({ where: { id } });
  });

  it('수정으로 생성 출처를 바꿀 수 없다', async () => {
    const created = await app.inject({
      method: 'POST',
      url: ENTRIES,
      headers: auth,
      payload: {
        eatenAt: '2026-08-19T01:00:00.000Z',
        eatenDate: '2026-08-19',
        slot: 'breakfast',
        source: 'manual',
        items: [{ name: '출처 고정 테스트', isMain: true }],
      },
    });
    expect(created.statusCode).toBe(201);
    const immutableSourceEntryId = created.json<MealEntryType>().id;

    const res = await app.inject({
      method: 'PATCH',
      url: `${ENTRIES}/${immutableSourceEntryId}`,
      headers: auth,
      payload: { source: 'recommendation', memo: '출처는 그대로' },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json<MealEntryType>()).toMatchObject({ source: 'manual', memo: '출처는 그대로' });
    await app.prisma.mealEntry.delete({ where: { id: immutableSourceEntryId } });
  });

  it('목록은 최신순 + 커서, 남의 기록은 안 보인다', async () => {
    const list = await app.inject({ method: 'GET', url: `${ENTRIES}?limit=1`, headers: auth });
    const body = list.json<ListMealEntriesResultType>();
    expect(body.items).toHaveLength(1);
    expect(body.items[0]?.eatenDate).toBe('2026-08-21');
    expect(body.nextCursor).not.toBeNull();

    const next = await app.inject({
      method: 'GET',
      url: `${ENTRIES}?limit=5&cursor=${encodeURIComponent(body.nextCursor!)}`,
      headers: auth,
    });
    expect(next.json<ListMealEntriesResultType>().items[0]?.eatenDate).toBe('2026-08-20');

    expect(
      (
        await app.inject({ method: 'GET', url: ENTRIES, headers: otherAuth })
      ).json<ListMealEntriesResultType>().items,
    ).toHaveLength(0);
    expect(
      (await app.inject({ method: 'GET', url: `${ENTRIES}/${entryId}`, headers: otherAuth }))
        .statusCode,
    ).toBe(404);
  });

  it('동일한 eatenAt 기록도 opaque 복합 커서로 빠짐없이 페이지네이션한다', async () => {
    const eatenAt = new Date('2026-08-19T03:00:00.000Z');
    for (const id of ['meal-cursor-a', 'meal-cursor-b', 'meal-cursor-c']) {
      await app.prisma.mealEntry.create({
        data: {
          id,
          userId: 'meal-user',
          eatenAt,
          eatenDate: '2026-08-19',
          slot: 'lunch',
          items: { create: { name: id, nameNorm: id, isMain: true, source: 'manual' } },
        },
      });
    }

    const ids: string[] = [];
    let cursor: string | null = null;
    do {
      const qs = new URLSearchParams({ from: '2026-08-19', to: '2026-08-19', limit: '1' });
      if (cursor) qs.set('cursor', cursor);
      const res = await app.inject({ method: 'GET', url: `${ENTRIES}?${qs}`, headers: auth });
      expect(res.statusCode).toBe(200);
      const body = res.json<ListMealEntriesResultType>();
      ids.push(...body.items.map((item) => item.id));
      cursor = body.nextCursor;
      if (cursor) expect(cursor).not.toContain(eatenAt.toISOString());
    } while (cursor);

    expect(ids).toEqual(['meal-cursor-c', 'meal-cursor-b', 'meal-cursor-a']);
    await app.prisma.mealEntry.deleteMany({
      where: { id: { in: ['meal-cursor-a', 'meal-cursor-b', 'meal-cursor-c'] } },
    });
  });

  it('날짜·끼니 필터', async () => {
    const filtered = await app.inject({
      method: 'GET',
      url: `${ENTRIES}?from=2026-08-21&to=2026-08-21&slot=dinner`,
      headers: auth,
    });
    expect(filtered.json<ListMealEntriesResultType>().items).toHaveLength(1);
    const none = await app.inject({
      method: 'GET',
      url: `${ENTRIES}?from=2026-08-21&slot=lunch`,
      headers: auth,
    });
    expect(none.json<ListMealEntriesResultType>().items).toHaveLength(0);
  });

  it('장소·메모·음식 검색과 식사 유형·기록 출처 필터를 함께 적용한다', async () => {
    for (const q of ['숯토리', '맛있었다', '공깃밥']) {
      const res = await app.inject({
        method: 'GET',
        url: `${ENTRIES}?q=${encodeURIComponent(q)}&mealType=dining_out&source=manual&slot=lunch`,
        headers: auth,
      });
      expect(res.statusCode).toBe(200);
      expect(res.json<ListMealEntriesResultType>().items.map((item) => item.id)).toEqual([entryId]);
    }

    const incompatible = await app.inject({
      method: 'GET',
      url: `${ENTRIES}?q=${encodeURIComponent('김치찌개')}&mealType=dining_out&source=photo`,
      headers: auth,
    });
    expect(incompatible.statusCode).toBe(200);
    expect(incompatible.json<ListMealEntriesResultType>().items).toEqual([]);
  });

  it('달력 — 날짜별 끼니 요약, 잘못된 월은 400', async () => {
    const res = await app.inject({
      method: 'GET',
      url: `${ENTRIES}/calendar?month=2026-08`,
      headers: auth,
    });
    expect(res.statusCode).toBe(200);
    const cal = res.json<MealCalendarResultType>();
    expect(cal.days.map((d) => d.date)).toEqual(['2026-08-20', '2026-08-21']);
    expect(cal.days[0]).toMatchObject({ count: 1, slots: ['lunch'], hasPhoto: false });
    // 날짜별 kcal = 그날 항목 영양 스냅샷 합(값이 있는 항목만, 없으면 null) — 목록 응답과 같은 데이터.
    for (const day of cal.days) {
      const dayEntries = (
        await app.inject({
          method: 'GET',
          url: `${ENTRIES}?from=${day.date}&to=${day.date}`,
          headers: auth,
        })
      ).json<ListMealEntriesResultType>().items;
      const kcals = dayEntries.flatMap((e) => e.items.map((i) => i.kcal)).filter((k): k is number => k !== null);
      expect(day.kcal).toBe(kcals.length > 0 ? Math.round(kcals.reduce((a, b) => a + b, 0)) : null);
    }
    expect(
      (await app.inject({ method: 'GET', url: `${ENTRIES}/calendar?month=202608`, headers: auth }))
        .statusCode,
    ).toBe(400);
  });

  it('통계 — 기간 역전은 400', async () => {
    const res = await app.inject({
      method: 'GET',
      url: `${ENTRIES}/stats?from=2026-08-15&to=2026-08-22`,
      headers: auth,
    });
    expect(res.statusCode).toBe(200);
    const stats = res.json<MealStatsResultType>();
    expect(stats.entryCount).toBe(2);
    expect(stats.byDishType.find((b) => b.key === 'stew')?.count).toBe(1);
    expect(stats.recommendation).toEqual({
      chosenCount: 0,
      loggedCount: 0,
      ratedCount: 0,
      acceptanceRate: 0,
      shownCount: 0,
      dismissedCount: 0,
      candidateRatedCount: 0,
      pickRate: 0,
      loggedFromShownRate: 0,
    });
    expect(stats.insights).toEqual([
      expect.objectContaining({ key: 'getting-started', tone: 'info' }),
    ]);
    expect(
      (
        await app.inject({
          method: 'GET',
          url: `${ENTRIES}/stats?from=2026-08-22&to=2026-08-15`,
          headers: auth,
        })
      ).statusCode,
    ).toBe(400);
  });

  it('통계 기간은 최대 400일 — 넘으면 400(범위 행을 전부 읽는 집계라 묶는다)', async () => {
    const stats = (from: string, to: string) =>
      app.inject({ method: 'GET', url: `${ENTRIES}/stats?from=${from}&to=${to}`, headers: auth });
    expect((await stats('2025-07-19', '2026-08-22')).statusCode).toBe(200); // 400일
    expect((await stats('2025-07-18', '2026-08-22')).statusCode).toBe(400); // 401일
    expect((await stats('2000-01-01', '2026-08-22')).statusCode).toBe(400);
  });

  it('연속 기록은 고른 기간 앞까지 이어서 센다 — 기간의 기록일 수는 그 안에서만', async () => {
    await seedAuthUsers(app, [{ id: 'meal-streak', role: 'USER' }]);
    const streakAuth = {
      authorization: `Bearer ${app.jwt.sign({ userId: 'meal-streak', email: 'streak@x.com', role: 'USER' })}`,
    };
    const daysAgo = (n: number) =>
      new Date(Date.now() - n * 86_400_000).toLocaleDateString('en-CA', { timeZone: 'Asia/Seoul' });
    // 어제까지 사흘을 적고(오늘은 아직), 닷새 전은 따로 떨어진 기록이다.
    await app.prisma.mealEntry.createMany({
      data: [1, 2, 3, 5].map((n) => ({
        userId: 'meal-streak',
        eatenAt: new Date(`${daysAgo(n)}T12:00:00+09:00`),
        eatenDate: daysAgo(n),
        slot: 'lunch',
      })),
    });
    const res = await app.inject({
      method: 'GET',
      url: `${ENTRIES}/stats?from=${daysAgo(1)}&to=${daysAgo(0)}`,
      headers: streakAuth,
    });
    expect(res.json<MealStatsResultType>()).toMatchObject({ recordedDays: 1, totalDays: 2, streakDays: 3 });
  });

  it('하루 끼니 상한(30)을 넘는 생성·날짜 이동은 409, 다른 날은 그대로 저장된다', async () => {
    await seedAuthUsers(app, [{ id: 'meal-cap', role: 'USER' }]);
    const capAuth = {
      authorization: `Bearer ${app.jwt.sign({ userId: 'meal-cap', email: 'cap@x.com', role: 'USER' })}`,
    };
    await app.prisma.mealEntry.createMany({
      data: Array.from({ length: MEAL_MAX_ENTRIES_PER_DAY }, (_, i) => ({
        userId: 'meal-cap',
        eatenAt: new Date(Date.UTC(2026, 5, 1, 0, i)),
        eatenDate: '2026-06-01',
        slot: 'snack',
      })),
    });
    const post = (date: string) =>
      app.inject({
        method: 'POST',
        url: ENTRIES,
        headers: capAuth,
        payload: {
          eatenAt: `${date}T03:00:00.000Z`,
          eatenDate: date,
          slot: 'lunch',
          items: [{ name: '상한확인밥', isMain: true }],
        },
      });
    const full = await post('2026-06-01');
    expect(full.statusCode).toBe(409);
    expect(full.json<{ message: string }>().message).toContain('하루에 기록할 수 있는 끼니');
    const other = await post('2026-06-02');
    expect(other.statusCode).toBe(201);
    // 다른 날 기록을 꽉 찬 날로 옮기는 수정도 막는다. 같은 날 안의 수정은 그대로 된다.
    const moved = await app.inject({
      method: 'PATCH',
      url: `${ENTRIES}/${other.json<MealEntryType>().id}`,
      headers: capAuth,
      payload: { eatenDate: '2026-06-01' },
    });
    expect(moved.statusCode).toBe(409);
    const memo = await app.inject({
      method: 'PATCH',
      url: `${ENTRIES}/${other.json<MealEntryType>().id}`,
      headers: capAuth,
      payload: { memo: '같은 날 수정' },
    });
    expect(memo.statusCode).toBe(200);
  });

  it('계정당 기록 상한(20,000)에 닿으면 새 기록은 409', async () => {
    await seedAuthUsers(app, [{ id: 'meal-cap-total', role: 'USER' }]);
    const capAuth = {
      authorization: `Bearer ${app.jwt.sign({ userId: 'meal-cap-total', email: 'cap2@x.com', role: 'USER' })}`,
    };
    await app.prisma.mealEntry.createMany({
      data: Array.from({ length: MEAL_MAX_ENTRIES_PER_USER }, (_, i) => ({
        userId: 'meal-cap-total',
        eatenAt: new Date(Date.UTC(2020, 0, 1) + i * 3_600_000),
        eatenDate: new Date(Date.UTC(2020, 0, 1) + i * 3_600_000).toISOString().slice(0, 10),
        slot: 'snack',
      })),
    });
    const res = await app.inject({
      method: 'POST',
      url: ENTRIES,
      headers: capAuth,
      payload: {
        eatenAt: '2026-06-02T03:00:00.000Z',
        eatenDate: '2026-06-02',
        slot: 'lunch',
        items: [{ name: '상한확인밥', isMain: true }],
      },
    });
    expect(res.statusCode).toBe(409);
    expect(res.json<{ message: string }>().message).toContain('20,000');
    await app.prisma.mealEntry.deleteMany({ where: { userId: 'meal-cap-total' } });
  });

  it('추천 통계는 legacy feedback이 없는 노출·닫기 이벤트도 분모에 포함한다', async () => {
    const recommendation = await app.prisma.mealRecommendation.create({
      data: {
        userId: 'meal-user',
        targetDate: '2026-08-22',
        targetSlot: 'dinner',
        itemsJson: '[]',
        status: 'done',
        events: {
          create: [
            { userId: 'meal-user', kind: 'shown', platform: 'mobile', rankingVersion: 1 },
            { userId: 'meal-user', kind: 'dismissed', platform: 'mobile', rankingVersion: 1 },
          ],
        },
      },
    });

    const res = await app.inject({
      method: 'GET',
      url: `${ENTRIES}/stats?from=2026-08-22&to=2026-08-22`,
      headers: auth,
    });
    expect(res.statusCode).toBe(200);
    expect(res.json<MealStatsResultType>().recommendation).toMatchObject({
      shownCount: 1,
      dismissedCount: 1,
      chosenCount: 0,
      pickRate: 0,
    });

    await app.prisma.mealRecommendation.delete({ where: { id: recommendation.id } });
  });

  it('추천 출처 기록 — 저장 성공 시에만 소유 추천·후보를 검증해 feedback 을 연결한다', async () => {
    const recommendation = await app.prisma.mealRecommendation.create({
      data: {
        userId: 'meal-user',
        targetDate: '2026-09-01',
        targetSlot: 'dinner',
        itemsJson: JSON.stringify([
          {
            name: '김치찌개',
            foodId: null,
            dishType: 'stew',
            mainIngredient: 'pork',
            cuisine: 'korean',
            reason: '테스트 추천',
            tags: [],
            score: 0.8,
            lastEatenDate: null,
            ingredients: [],
          },
        ]),
        summary: '추천',
        status: 'done',
      },
    });
    const payload = {
      eatenAt: '2026-09-01T10:00:00.000Z',
      eatenDate: '2026-09-01',
      slot: 'dinner',
      source: 'recommendation',
      originRecommendationId: recommendation.id,
      items: [{ name: '김치찌개', isMain: true, source: 'recommendation' }],
    };

    // 카드 선택만으로는 feedback 이 없다. 실제 기록 저장 뒤에만 연결된다.
    expect(
      (await app.prisma.mealRecommendation.findUnique({ where: { id: recommendation.id } }))
        ?.feedbackJson,
    ).toBeNull();
    const saved = await app.inject({ method: 'POST', url: ENTRIES, headers: auth, payload });
    expect(saved.statusCode).toBe(201);
    const entry = saved.json<MealEntryType>();
    expect(entry).toMatchObject({
      source: 'recommendation',
      originRecommendationId: recommendation.id,
    });
    expect(
      JSON.parse(
        (await app.prisma.mealRecommendation.findUnique({ where: { id: recommendation.id } }))!
          .feedbackJson!,
      ),
    ).toMatchObject({ pickedName: '김치찌개', eatenEntryId: entry.id });

    expect(
      (await app.inject({ method: 'POST', url: ENTRIES, headers: otherAuth, payload })).statusCode,
    ).toBe(400);
    expect(
      (
        await app.inject({
          method: 'POST',
          url: ENTRIES,
          headers: auth,
          payload: { ...payload, originRecommendationId: undefined, source: 'recommendation' },
        })
      ).statusCode,
    ).toBe(400);

    // 기록을 지우면 추천의 실제 기록 연결만 풀려야 한다. 선택은 남고 같은 추천으로 다시
    // 기록할 수 있어야 JSON 연결이 삭제된 id를 영구히 가리키지 않는다.
    expect(
      (await app.inject({ method: 'DELETE', url: `${ENTRIES}/${entry.id}`, headers: auth }))
        .statusCode,
    ).toBe(204);
    expect(
      JSON.parse(
        (await app.prisma.mealRecommendation.findUnique({ where: { id: recommendation.id } }))!
          .feedbackJson!,
      ),
    ).toMatchObject({ pickedName: '김치찌개', eatenEntryId: null });
    const savedAgain = await app.inject({ method: 'POST', url: ENTRIES, headers: auth, payload });
    expect(savedAgain.statusCode).toBe(201);
    expect(
      (
        await app.inject({
          method: 'DELETE',
          url: `${ENTRIES}/${savedAgain.json<MealEntryType>().id}`,
          headers: auth,
        })
      ).statusCode,
    ).toBe(204);
  });

  it('원본 추천이 지워졌으면 추천 출처 기록도 일반 기록으로 저장한다(남은 초안이 막히지 않게)', async () => {
    const recommendation = await app.prisma.mealRecommendation.create({
      data: {
        userId: 'meal-user',
        targetDate: '2026-09-02',
        targetSlot: 'lunch',
        summary: '추천',
        status: 'done',
      },
    });
    await app.prisma.mealRecommendation.delete({ where: { id: recommendation.id } });
    const saved = await app.inject({
      method: 'POST',
      url: ENTRIES,
      headers: auth,
      payload: {
        eatenAt: '2026-09-02T03:00:00.000Z',
        eatenDate: '2026-09-02',
        slot: 'lunch',
        source: 'recommendation',
        originRecommendationId: recommendation.id,
        items: [{ name: '김치찌개', isMain: true, source: 'recommendation' }],
      },
    });
    expect(saved.statusCode).toBe(201);
    const entry = saved.json<MealEntryType>();
    expect(entry).toMatchObject({ source: 'manual', originRecommendationId: null });
    expect(
      (await app.inject({ method: 'DELETE', url: `${ENTRIES}/${entry.id}`, headers: auth }))
        .statusCode,
    ).toBe(204);
  });

  it('사진 업로드 → 원본·썸네일 조회, 남의 사진은 403', async () => {
    const { payload, headers } = multipart(jpeg);
    const up = await app.inject({
      method: 'POST',
      url: PHOTOS,
      headers: { ...auth, ...headers },
      payload,
    });
    expect(up.statusCode).toBe(200);
    const photo = up.json<UploadMealPhotoResultType>();
    expect(photo.token).toMatch(/^[a-f0-9-]{36}$/);
    expect(photo.byteSize).toBeGreaterThan(0);
    expect(photo.width).toBe(40);

    const full = await app.inject({ method: 'GET', url: photo.previewUrl, headers: auth });
    expect(full.statusCode).toBe(200);
    expect(full.headers['content-type']).toBe('image/jpeg');
    expect(full.headers['cache-control']).toContain('private');
    const thumb = await app.inject({ method: 'GET', url: photo.thumbUrl, headers: auth });
    expect(thumb.statusCode).toBe(200);
    expect(thumb.rawPayload.byteLength).toBeLessThanOrEqual(full.rawPayload.byteLength);

    expect(
      (await app.inject({ method: 'GET', url: photo.previewUrl, headers: otherAuth })).statusCode,
    ).toBe(403);
    // 이미지가 아니면 400.
    const bad = multipart(Buffer.from('not an image'), 'x.jpg');
    expect(
      (
        await app.inject({
          method: 'POST',
          url: PHOTOS,
          headers: { ...auth, ...bad.headers },
          payload: bad.payload,
        })
      ).statusCode,
    ).toBe(400);
  });

  it('HEIC 업로드는 워커에서 JPEG 로 바꿔 저장한다(요청 스레드를 막지 않는다)', async () => {
    const heic = await readFile(
      new URL('../settlement-extraction/__fixtures__/sample.heic', import.meta.url),
    );
    const up = await app.inject({
      method: 'POST',
      url: PHOTOS,
      headers: { ...auth, ...multipart(heic, 'meal.heic').headers },
      payload: multipart(heic, 'meal.heic').payload,
    });
    expect(up.statusCode).toBe(200);
    const photo = up.json<UploadMealPhotoResultType>();
    expect(photo).toMatchObject({ width: 120, height: 90 });
    const full = await app.inject({ method: 'GET', url: `${PHOTOS}/${photo.token}`, headers: auth });
    expect(full.headers['content-type']).toBe('image/jpeg');
    await app.inject({ method: 'DELETE', url: `${PHOTOS}/${photo.token}`, headers: auth });
  });

  it('기록에 연결된 사진은 단독 DELETE를 거절하고 기록 PATCH로만 제거한다', async () => {
    const upload = multipart(jpeg);
    const up = await app.inject({
      method: 'POST',
      url: PHOTOS,
      headers: { ...auth, ...upload.headers },
      payload: upload.payload,
    });
    const photo = up.json<UploadMealPhotoResultType>();
    const created = await app.inject({
      method: 'POST',
      url: ENTRIES,
      headers: auth,
      payload: {
        eatenAt: '2026-08-19T03:00:00.000Z',
        eatenDate: '2026-08-19',
        slot: 'lunch',
        items: [{ name: '사진 삭제 경계 검증', isMain: true }],
        photoTokens: [photo.token],
      },
    });
    expect(created.statusCode).toBe(201);
    const meal = created.json<MealEntryType>();

    const directDelete = await app.inject({
      method: 'DELETE',
      url: `${PHOTOS}/${photo.token}`,
      headers: auth,
    });
    expect(directDelete.statusCode).toBe(409);
    expect(directDelete.json<{ message: string }>().message).toContain('기록에 연결');
    expect(await app.prisma.mealPhoto.findUnique({ where: { token: photo.token } })).toMatchObject({
      entryId: meal.id,
    });
    expect(
      (await app.inject({ method: 'GET', url: photo.previewUrl, headers: auth })).statusCode,
    ).toBe(200);

    const detached = await app.inject({
      method: 'PATCH',
      url: `${ENTRIES}/${meal.id}`,
      headers: auth,
      payload: { photoTokens: [] },
    });
    expect(detached.statusCode).toBe(200);
    expect(detached.json<MealEntryType>().photos).toEqual([]);
    expect(await app.prisma.mealPhoto.findUnique({ where: { token: photo.token } })).toBeNull();
    expect(
      (await app.inject({ method: 'GET', url: photo.previewUrl, headers: auth })).statusCode,
    ).toBe(404);
  });

  it('사진을 기록에 붙이고 수정(항목 전량 교체) → 삭제하면 사진 행도 사라진다', async () => {
    const { payload, headers } = multipart(jpeg);
    const up = await app.inject({
      method: 'POST',
      url: PHOTOS,
      headers: { ...auth, ...headers },
      payload,
    });
    const token = up.json<UploadMealPhotoResultType>().token;

    const patched = await app.inject({
      method: 'PATCH',
      url: `${ENTRIES}/${entryId}`,
      headers: auth,
      payload: {
        memo: '수정함',
        items: [{ name: '순두부찌개', isMain: true, source: 'manual' }],
        photoTokens: [token],
      },
    });
    expect(patched.statusCode).toBe(200);
    const entry = patched.json<MealEntryType>();
    expect(entry.memo).toBe('수정함');
    expect(entry.items).toHaveLength(1);
    expect(entry.photos).toHaveLength(1);
    expect(entry.photos[0]?.token).toBe(token);

    // 남의 기록 수정 404.
    expect(
      (
        await app.inject({
          method: 'PATCH',
          url: `${ENTRIES}/${entryId}`,
          headers: otherAuth,
          payload: { memo: 'x' },
        })
      ).statusCode,
    ).toBe(404);

    const del = await app.inject({ method: 'DELETE', url: `${ENTRIES}/${entryId}`, headers: auth });
    expect(del.statusCode).toBe(204);
    expect(
      (await app.inject({ method: 'GET', url: `${ENTRIES}/${entryId}`, headers: auth })).statusCode,
    ).toBe(404);
    expect(await app.prisma.mealPhoto.findUnique({ where: { token } })).toBeNull();
  });

  it('사진 토큰을 먼저 검증해 생성/수정 실패가 기록 일부를 남기지 않는다', async () => {
    const missingToken = '00000000-0000-4000-8000-000000000099';
    const beforeCount = await app.prisma.mealEntry.count({ where: { userId: 'meal-user' } });
    const create = await app.inject({
      method: 'POST',
      url: ENTRIES,
      headers: auth,
      payload: {
        eatenAt: '2026-08-18T03:00:00.000Z',
        eatenDate: '2026-08-18',
        slot: 'lunch',
        items: [{ name: '생성되면안됨', isMain: true }],
        photoTokens: [missingToken],
      },
    });
    expect(create.statusCode).toBe(404);
    expect(await app.prisma.mealEntry.count({ where: { userId: 'meal-user' } })).toBe(beforeCount);

    const original = await app.prisma.mealEntry.create({
      data: {
        userId: 'meal-user',
        eatenAt: new Date('2026-08-18T04:00:00.000Z'),
        eatenDate: '2026-08-18',
        slot: 'lunch',
        memo: '원본',
        items: {
          create: { name: '원본음식', nameNorm: '원본음식', isMain: true, source: 'manual' },
        },
      },
    });
    const update = await app.inject({
      method: 'PATCH',
      url: `${ENTRIES}/${original.id}`,
      headers: auth,
      payload: {
        memo: '바뀌면안됨',
        items: [{ name: '바뀌면안됨', isMain: true }],
        photoTokens: [missingToken],
      },
    });
    expect(update.statusCode).toBe(404);
    const unchanged = await app.inject({
      method: 'GET',
      url: `${ENTRIES}/${original.id}`,
      headers: auth,
    });
    expect(unchanged.json<MealEntryType>()).toMatchObject({
      memo: '원본',
      items: [{ name: '원본음식' }],
    });
  });

  it('사진 연결 단계 실패 시 항목·메모 변경을 함께 롤백한다', async () => {
    const up = await app.inject({
      method: 'POST',
      url: PHOTOS,
      headers: { ...auth, ...multipart(jpeg).headers },
      payload: multipart(jpeg).payload,
    });
    const token = up.json<UploadMealPhotoResultType>().token;
    const original = await app.prisma.mealEntry.create({
      data: {
        userId: 'meal-user',
        eatenAt: new Date('2026-08-18T05:00:00.000Z'),
        eatenDate: '2026-08-18',
        slot: 'lunch',
        memo: '트랜잭션 전',
        items: {
          create: { name: '원래항목', nameNorm: '원래항목', isMain: true, source: 'manual' },
        },
      },
    });
    const attach = vi
      .spyOn(app.mealPhotos, 'attachToEntry')
      .mockRejectedValueOnce(new Error('forced attach failure'));
    const res = await app.inject({
      method: 'PATCH',
      url: `${ENTRIES}/${original.id}`,
      headers: auth,
      payload: {
        memo: '커밋되면안됨',
        items: [{ name: '새항목', isMain: true }],
        photoTokens: [token],
      },
    });
    attach.mockRestore();
    expect(res.statusCode).toBe(500);
    const unchanged = await app.inject({
      method: 'GET',
      url: `${ENTRIES}/${original.id}`,
      headers: auth,
    });
    expect(unchanged.json<MealEntryType>()).toMatchObject({
      memo: '트랜잭션 전',
      items: [{ name: '원래항목' }],
    });
    expect(await app.prisma.mealPhoto.findUnique({ where: { token } })).toMatchObject({
      entryId: null,
    });
  });

  it('선호 설정 — 행이 없어도 기본값, PUT 은 부분 병합', async () => {
    const initial = await app.inject({
      method: 'GET',
      url: `${ENTRIES}/preference`,
      headers: auth,
    });
    expect(initial.statusCode).toBe(200);
    const pref = initial.json<MealPreferenceType>();
    expect(pref.onboarded).toBe(false);
    expect(pref.weights).toMatchObject({ variety: 4, taste: 4, balance: 3 });
    expect(pref.dislikedFoods).toEqual([]);
    expect(pref.slots).toEqual(['breakfast', 'lunch', 'dinner']);

    const saved = await app.inject({
      method: 'PUT',
      url: `${ENTRIES}/preference`,
      headers: auth,
      payload: {
        weights: {
          variety: 5,
          taste: 2,
          balance: 5,
          health: 4,
          novelty: 1,
          weather: 0,
          convenience: 3,
        },
        excludedFoods: ['오이'],
        dislikedFoods: ['고수', '오 이'],
        likedFoods: ['고 수', '비빔밥'],
        onboarded: true,
      },
    });
    expect(saved.json<MealPreferenceType>()).toMatchObject({
      excludedFoods: ['오이'],
      dislikedFoods: ['고수'],
      likedFoods: ['비빔밥'],
      onboarded: true,
    });

    const merged = await app.inject({
      method: 'PUT',
      url: `${ENTRIES}/preference`,
      headers: auth,
      payload: { slots: ['lunch', 'dinner'] },
    });
    const body = merged.json<MealPreferenceType>();
    expect(body.slots).toEqual(['lunch', 'dinner']);
    // 앞서 저장한 값은 유지된다.
    expect(body.excludedFoods).toEqual(['오이']);
    expect(body.dislikedFoods).toEqual(['고수']);
    expect(body.likedFoods).toEqual(['비빔밥']);
    expect(body.weights.variety).toBe(5);
  });

  it('빠른 추가 — 내 기록에서 자주 먹은 음식을 앞에, 모자라면 기본 목록(반찬)으로 채운다', async () => {
    const quickAuth = {
      authorization: `Bearer ${app.jwt.sign({ userId: 'meal-quick', email: 'q@x.com', role: 'USER' })}`,
    };
    const post = (headers: Record<string, string>, daysAgo: number, items: unknown[]) => {
      const at = new Date(Date.now() - daysAgo * 86_400_000);
      return app.inject({
        method: 'POST',
        url: ENTRIES,
        headers,
        payload: {
          eatenAt: at.toISOString(),
          eatenDate: at.toISOString().slice(0, 10),
          slot: 'dinner',
          source: 'manual',
          items,
        },
      });
    };
    expect((await post(quickAuth, 1, [
      { name: '제육볶음', isMain: true, source: 'manual' },
      { name: '공기밥', isMain: false, portion: 'large', source: 'manual' },
    ])).statusCode).toBe(201);
    expect((await post(quickAuth, 3, [{ name: '제육볶음', isMain: true, source: 'manual' }])).statusCode).toBe(201);
    // 남의 기록은 집계에 들어가지 않는다.
    expect((await post(otherAuth, 1, [{ name: '남의음식', isMain: true, source: 'manual' }])).statusCode).toBe(201);

    const res = await app.inject({
      method: 'GET',
      url: `${ENTRIES}/items/frequent?slot=dinner&limit=4`,
      headers: quickAuth,
    });
    expect(res.statusCode).toBe(200);
    const { items } = res.json<{ items: Array<Record<string, unknown>> }>();
    expect(items).toHaveLength(4);
    expect(items[0]).toMatchObject({ name: '제육볶음', count: 2, isMain: true, from: 'history', dishType: 'stir_fry' });
    expect(items[0]?.foodId).not.toBeNull();
    expect(items[1]).toMatchObject({ name: '공기밥', count: 1, isMain: false, portion: 'large', from: 'history' });
    // 나머지는 기본 목록 — 이미 나온 공기밥은 빼고 반찬으로 채운다.
    expect(items.slice(2).map((i) => [i.name, i.from, i.isMain])).toEqual([
      ['배추김치', 'default', false],
      ['깍두기', 'default', false],
    ]);
    expect(items.some((i) => i.name === '남의음식')).toBe(false);
    expect(items.every((i) => 'kcal' in i)).toBe(true);
    expect((await app.inject({ method: 'GET', url: `${ENTRIES}/items/frequent` })).statusCode).toBe(401);

    // 음식 찾기의 '내 기록' — 이름에 든 말로 거르고, 기본 목록도 이름이 맞는 것만.
    const byName = async (q: string) =>
      (
        await app.inject({
          method: 'GET',
          url: `${ENTRIES}/items/frequent?q=${encodeURIComponent(q)}`,
          headers: quickAuth,
        })
      ).json<{ items: Array<Record<string, unknown>> }>().items;
    expect((await byName('제육')).map((i) => [i.name, i.from])).toEqual([['제육볶음', 'history']]);
    expect((await byName('김치')).map((i) => [i.name, i.from])).toEqual([['배추김치', 'default']]);
    expect(await byName('남의')).toEqual([]);
  });

  it("같이 먹은 것 — '없음' 답을 기록에 남기고 그 종류의 음식을 넣으면 풀린다. 그날 이미 아는 것은 다시 묻지 않는다", async () => {
    const headers = {
      authorization: `Bearer ${app.jwt.sign({ userId: 'meal-extras', email: 'e@x.com', role: 'USER' })}`,
    };
    const extras = async (qs: string): Promise<MealExtrasResultType> => {
      const res = await app.inject({ method: 'GET', url: `${ENTRIES}/extras?${qs}`, headers });
      expect(res.statusCode).toBe(200);
      return res.json<MealExtrasResultType>();
    };
    expect((await app.inject({ method: 'GET', url: `${ENTRIES}/extras?date=2026-12-20` })).statusCode).toBe(401);
    expect((await app.inject({ method: 'GET', url: `${ENTRIES}/extras`, headers })).statusCode).toBe(400);

    const first = await extras('date=2026-12-20');
    expect(first).toMatchObject({ date: '2026-12-20', known: [] });
    expect(first.choices.side.slice(0, 2)).toEqual([
      expect.objectContaining({ name: '배추김치', isMain: false }),
      expect.objectContaining({ name: '깍두기', isMain: false }),
    ]);
    expect(first.choices.dairy[0]).toMatchObject({ name: '우유', dishType: 'dairy', isMain: false });
    expect(first.choices.fruit.map((c) => c.name)).toEqual(['귤', '사과', '딸기', '바나나']);

    const created = await app.inject({
      method: 'POST',
      url: ENTRIES,
      headers,
      payload: {
        eatenAt: '2026-12-20T03:00:00.000Z',
        eatenDate: '2026-12-20',
        slot: 'lunch',
        items: [{ name: '김치찌개' }],
        noExtras: ['dairy', 'side'],
      },
    });
    expect(created.statusCode).toBe(201);
    const entry = created.json<MealEntryType>();
    expect(entry.noExtras).toEqual(['side', 'dairy']);
    // 우유는 이미 안다 — 과일만 남는다. 고치는 중인 기록의 답은 '이미 아는 것'으로 세지 않는다.
    expect((await extras('date=2026-12-20')).known).toEqual(['dairy']);
    expect((await extras(`date=2026-12-20&exclude=${entry.id}`)).known).toEqual([]);
    expect((await extras('date=2026-12-19')).known).toEqual([]);

    const patch = async (payload: Record<string, unknown>): Promise<MealEntryType> => {
      const res = await app.inject({ method: 'PATCH', url: `${ENTRIES}/${entry.id}`, headers, payload });
      expect(res.statusCode).toBe(200);
      return res.json<MealEntryType>();
    };
    // 답을 모르는 옛 앱이 음식만 고쳐도 남는다.
    expect((await patch({ items: [{ name: '김치찌개' }, { name: '공기밥', isMain: false }] })).noExtras).toEqual(['side', 'dairy']);
    // 반찬을 넣으면 '반찬 없음'은 풀린다 — 답을 함께 보내도 든 음식이 이긴다.
    const withSide = await patch({
      items: [{ name: '김치찌개' }, { name: '배추김치', isMain: false }],
      noExtras: ['side', 'dairy'],
    });
    expect(withSide.noExtras).toEqual(['dairy']);
    expect((await patch({ noExtras: ['side', 'fruit'] })).noExtras).toEqual(['fruit']);
    expect((await patch({ memo: '메모만' })).noExtras).toEqual(['fruit']);
    expect((await patch({ noExtras: [] })).noExtras).toEqual([]);
    expect((await app.prisma.mealEntry.findUniqueOrThrow({ where: { id: entry.id } })).noExtrasJson).toBeNull();
    // 답 없이 만든 기록은 빈 목록 — 안 먹었다는 뜻이 아니다. 과일이 든 기록이 있으면 과일은 안다.
    const plain = await app.inject({
      method: 'POST',
      url: ENTRIES,
      headers,
      payload: {
        eatenAt: '2026-12-20T10:00:00.000Z',
        eatenDate: '2026-12-20',
        slot: 'dinner',
        items: [{ name: '귤', mainIngredient: 'fruit', isMain: false }],
      },
    });
    expect(plain.json<MealEntryType>().noExtras).toEqual([]);
    expect((await extras('date=2026-12-20')).known).toEqual(['fruit']);
    expect(
      (await app.inject({ method: 'PATCH', url: `${ENTRIES}/${entry.id}`, headers, payload: { noExtras: ['drink'] } })).statusCode,
    ).toBe(400);
  });

  it('지난번 기록 조회 — 양·분류·그때 사진을 돌려준다', async () => {
    const up = await app.inject({
      method: 'POST',
      url: PHOTOS,
      headers: { ...auth, ...multipart(jpeg).headers },
      payload: multipart(jpeg).payload,
    });
    const photo = up.json<UploadMealPhotoResultType>();

    await app.inject({
      method: 'POST',
      url: ENTRIES,
      headers: auth,
      payload: {
        eatenAt: '2026-08-10T12:00:00.000Z',
        eatenDate: '2026-08-10',
        slot: 'lunch',
        items: [{ name: '지난번확인찌개', portion: 'large', isMain: true }],
        photoTokens: [photo.token],
      },
    });

    const res = await app.inject({
      method: 'GET',
      url: '/api/v1/meals/items/recent?name=지난번 확인찌개',
      headers: auth,
    });
    expect(res.statusCode).toBe(200);
    const body = res.json<{ found: boolean; portion: string | null; photoToken: string | null }>();
    // 이름은 정규화해서 찾는다('지난번 확인찌개' → '지난번확인찌개').
    expect(body.found).toBe(true);
    expect(body.portion).toBe('large');
    expect(body.photoToken).toBe(photo.token);
  });

  it('지난번 기록 조회 — 같은 음식을 여러 번 먹었으면 가장 최근 끼니의 양을 준다', async () => {
    for (const [date, portion] of [
      ['2026-07-01', 'large'],
      ['2026-07-20', 'small'],
      ['2026-07-10', 'normal'],
    ] as const) {
      const res = await app.inject({
        method: 'POST',
        url: ENTRIES,
        headers: auth,
        payload: {
          eatenAt: `${date}T03:00:00.000Z`,
          eatenDate: date,
          slot: 'lunch',
          items: [
            { name: '반찬', isMain: false },
            { name: '최근확인국수', portion, isMain: true },
          ],
        },
      });
      expect(res.statusCode).toBe(201);
    }
    const res = await app.inject({
      method: 'GET',
      url: '/api/v1/meals/items/recent?name=최근확인국수',
      headers: auth,
    });
    expect(res.json<{ found: boolean; lastEatenDate: string; portion: string }>()).toMatchObject({
      found: true,
      lastEatenDate: '2026-07-20',
      portion: 'small',
    });
  });

  it('먹은 적 없는 음식은 found=false — 화면이 아무것도 안 그린다', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/api/v1/meals/items/recent?name=한번도안먹은것',
      headers: auth,
    });
    expect(res.json<{ found: boolean; photoToken: string | null }>()).toMatchObject({
      found: false,
      photoToken: null,
    });
  });

  it('남의 기록은 안 보인다', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/api/v1/meals/items/recent?name=지난번확인찌개',
      headers: otherAuth,
    });
    expect(res.json<{ found: boolean }>().found).toBe(false);
  });

  it('사진 복제 — 새 토큰이 나오고 원본을 지워도 살아 있다', async () => {
    const up = await app.inject({
      method: 'POST',
      url: PHOTOS,
      headers: { ...auth, ...multipart(jpeg).headers },
      payload: multipart(jpeg).payload,
    });
    const src = up.json<UploadMealPhotoResultType>();

    const copied = await app.inject({
      method: 'POST',
      url: `${PHOTOS}/${src.token}/copy`,
      headers: auth,
    });
    expect(copied.statusCode).toBe(201);
    const dst = copied.json<UploadMealPhotoResultType>();
    expect(dst.token).not.toBe(src.token);

    await app.inject({ method: 'DELETE', url: `${PHOTOS}/${src.token}`, headers: auth });
    const read = await app.inject({ method: 'GET', url: `${PHOTOS}/${dst.token}`, headers: auth });
    expect(read.statusCode).toBe(200);
  });

  it('남의 사진은 복제할 수 없다', async () => {
    const up = await app.inject({
      method: 'POST',
      url: PHOTOS,
      headers: { ...auth, ...multipart(jpeg).headers },
      payload: multipart(jpeg).payload,
    });
    const src = up.json<UploadMealPhotoResultType>();
    const res = await app.inject({
      method: 'POST',
      url: `${PHOTOS}/${src.token}/copy`,
      headers: otherAuth,
    });
    expect(res.statusCode).toBe(403);
  });

  it('store/copy 가 사용자 사진 상한을 공유하고 동시 저장도 상한을 넘지 않는다', async () => {
    const storageDir = await mkdtemp(join(tmpdir(), 'lifepickr-meal-photo-quota-'));
    const limited = new MealPhotoService(app.prisma, { storageDir, maxPhotosPerUser: 1 });
    try {
      const writes = await Promise.allSettled([
        limited.store('meal-other', jpeg),
        limited.store('meal-other', jpeg),
      ]);
      const fulfilled = writes.filter(
        (result): result is PromiseFulfilledResult<UploadMealPhotoResultType> =>
          result.status === 'fulfilled',
      );
      const rejected = writes.filter((result) => result.status === 'rejected');
      expect(fulfilled).toHaveLength(1);
      expect(rejected).toHaveLength(1);
      expect(rejected[0]).toMatchObject({ reason: { code: 'quota' } });
      expect(await app.prisma.mealPhoto.count({ where: { userId: 'meal-other' } })).toBe(1);

      await expect(limited.copy('meal-other', fulfilled[0]!.value.token)).rejects.toMatchObject({
        code: 'quota',
      });
      expect(await app.prisma.mealPhoto.count({ where: { userId: 'meal-other' } })).toBe(1);
      await limited.remove('meal-other', fulfilled[0]!.value.token);
    } finally {
      await rm(storageDir, { recursive: true, force: true });
    }
  });

  it('DB 행 생성 전에 종료돼 남은 오래된 사진 파일을 정리한다', async () => {
    const storageDir = await mkdtemp(join(tmpdir(), 'lifepickr-meal-photo-untracked-'));
    const service = new MealPhotoService(app.prisma, { storageDir });
    const userDir = join(storageDir, 'meal-user');
    const token = '11111111-2222-4333-8444-555555555555';
    const fullPath = join(userDir, `${token}.jpg`);
    const thumbPath = join(userDir, `${token}_t.jpg`);
    try {
      await mkdir(userDir, { recursive: true });
      await writeFile(fullPath, jpeg);
      await writeFile(thumbPath, jpeg);
      const old = new Date(Date.now() - 25 * 3_600_000);
      await utimes(fullPath, old, old);
      await utimes(thumbPath, old, old);

      expect(await service.sweepUntrackedFiles(24)).toBe(1);
      expect(await readdir(userDir)).toEqual([]);
    } finally {
      await rm(storageDir, { recursive: true, force: true });
    }
  });

  it('시간 프리셋 — 기록이 적은 끼니는 일반 기본값을 준다', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/api/v1/meals/time-presets',
      headers: otherAuth,
    });
    expect(res.statusCode).toBe(200);
    const { presets } = res.json<{
      presets: { slot: string; time: string; fromRecords: boolean }[];
    }>();
    const breakfast = presets.find((p) => p.slot === 'breakfast');
    expect(breakfast).toMatchObject({ time: '08:00', fromRecords: false });
  });

  it('시간 프리셋 — 기록이 쌓이면 내 중앙값을 준다', async () => {
    // 조회 창(최근 90일) 안에 들어가도록 **오늘 기준 상대 날짜**로 넣는다. 고정 날짜로 두면
    // 시간이 지나 창 밖으로 밀려나면서 테스트가 저절로 깨진다.
    const kstEntry = async (daysAgo: number, hh: number, mm: number): Promise<void> => {
      const base = new Date(Date.now() - daysAgo * 86_400_000);
      const utc = new Date(
        Date.UTC(base.getUTCFullYear(), base.getUTCMonth(), base.getUTCDate(), hh, mm) -
          9 * 3_600_000,
      );
      await app.inject({
        method: 'POST',
        url: ENTRIES,
        headers: auth,
        payload: {
          eatenAt: utc.toISOString(),
          eatenDate: utc.toLocaleDateString('en-CA', { timeZone: 'Asia/Seoul' }),
          slot: 'breakfast',
          items: [{ name: '토스트', isMain: true }],
        },
      });
    };
    // 아침 3건: 07:40 / 08:20 / 09:00(KST) → 중앙값 08:20.
    await kstEntry(3, 7, 40);
    await kstEntry(2, 8, 20);
    await kstEntry(1, 9, 0);

    const res = await app.inject({
      method: 'GET',
      url: '/api/v1/meals/time-presets',
      headers: auth,
    });
    const { presets } = res.json<{
      presets: { slot: string; time: string; fromRecords: boolean; sampleCount: number }[];
    }>();
    expect(presets.find((p) => p.slot === 'breakfast')).toMatchObject({
      time: '08:20',
      fromRecords: true,
      sampleCount: 3,
    });
  });
});
