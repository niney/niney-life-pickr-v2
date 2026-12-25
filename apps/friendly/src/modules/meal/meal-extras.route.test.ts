import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type {
  MealEntryType,
  MealExtrasBatchResultType,
  MealExtrasPendingResultType,
  MealItemInputType,
  MealNutritionAnalysisType,
} from '@repo/api-contract';
import { buildApp } from '../../app.js';
import { seedAuthUsers } from '../../test-utils/seed-users.js';
import { useIsolatedDatabase, type IsolatedDatabase } from '../../test-utils/temp-db.js';
import { pendingExtrasOfDay } from './meal-extras.service.js';

// 지난 기록에 한꺼번에 답하기 — 답할 날은 영양소 점검과 같은 셈(평균에 넣은 지난날 가운데 곁들인 것을 다 모르는 날)이고, '없음'
// 답은 여러 기록에 한 번에 넣고 빼며 그 종류의 음식이 든 기록에는 남지 않는다. 본인 기록만.

const ENTRIES = '/api/v1/meals';
const PENDING = '/api/v1/meals/extras/pending';
const BATCH = '/api/v1/meals/extras/batch';
const NUTRITION = '/api/v1/meals/nutrition';
const kstToday = (): string => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Seoul' });
const shift = (date: string, days: number): string => {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d) + days * 86_400_000).toISOString().slice(0, 10);
};

const row = (
  id: string,
  slot: string,
  items: Array<{ name: string; dishType?: string | null; mainIngredient?: string | null; isMain?: boolean; source?: string }>,
  noExtras: string[] = [],
) => ({
  id,
  eatenDate: '2026-12-20',
  slot,
  noExtrasJson: noExtras.length > 0 ? JSON.stringify(noExtras) : null,
  items: items.map((it) => ({
    name: it.name,
    dishType: it.dishType ?? null,
    mainIngredient: it.mainIngredient ?? null,
    isMain: it.isMain ?? true,
    source: it.source ?? 'manual',
  })),
});

describe('pendingExtrasOfDay', () => {
  it('반찬을 모르는 밥상 끼니와 모르는 우유·과일 — 우유·과일 답은 그날 마지막 끼니에', () => {
    const day = pendingExtrasOfDay('2026-12-20', [
      row('a', 'breakfast', [{ name: '김치찌개' }, { name: '공기밥' }]),
      row('b', 'lunch', [{ name: '된장국' }, { name: '배추김치', dishType: 'kimchi', isMain: false }]),
      row('c', 'dinner', [{ name: '짜장면', dishType: 'noodle' }]),
    ]);
    expect(day).toEqual({
      date: '2026-12-20',
      meals: [{ id: 'a', slot: 'breakfast', names: ['김치찌개', '공기밥'] }],
      dayKinds: ['dairy', 'fruit'],
      dayEntryId: 'c',
    });
  });

  it("사진에서 찾은 끼니·'반찬 없음'이라고 답한 끼니는 묻지 않고, 그날 든 우유·답한 과일은 안다 — 다 알면 null", () => {
    expect(
      pendingExtrasOfDay('2026-12-20', [
        row('a', 'lunch', [{ name: '김치찌개', source: 'recognized' }]),
        row('b', 'dinner', [{ name: '비빔밥' }], ['side', 'fruit']),
        row('c', 'snack', [{ name: '우유', dishType: 'dairy', mainIngredient: 'dairy', isMain: false }]),
      ]),
    ).toBeNull();
    const fruitOnly = pendingExtrasOfDay('2026-12-20', [
      row('a', 'lunch', [{ name: '라면', dishType: 'noodle' }], ['dairy']),
      row('b', 'dinner', []),
    ]);
    // 마지막 기록에 음식이 없으면 음식이 든 기록에 남긴다(고치기로 열었을 때 빈 기록이 열리지 않게).
    expect(fruitOnly).toEqual({ date: '2026-12-20', meals: [], dayKinds: ['fruit'], dayEntryId: 'a' });
  });
});

describe('meal extras routes (격리 DB)', () => {
  let app: FastifyInstance;
  let isolated: IsolatedDatabase;
  let auth: { authorization: string };
  let otherAuth: { authorization: string };
  const today = kstToday();

  const createEntry = async (
    date: string,
    slot: string,
    hour: number,
    items: Array<Partial<MealItemInputType> & { name: string }>,
    headers = auth,
    noExtras?: string[],
  ): Promise<MealEntryType> => {
    const res = await app.inject({
      method: 'POST',
      url: ENTRIES,
      headers,
      payload: {
        // KST 시각(9시 이후) → UTC 로 hour-9 — 그날 안에서 먹은 차례가 갈리게.
        eatenAt: `${date}T${String(hour - 9).padStart(2, '0')}:00:00.000Z`,
        eatenDate: date,
        slot,
        source: 'manual',
        items: items.map((it) => ({ isMain: true, source: 'manual', ...it })),
        ...(noExtras ? { noExtras } : {}),
      },
    });
    expect(res.statusCode).toBe(201);
    return res.json<MealEntryType>();
  };
  const pending = async (days = 14, headers = auth): Promise<MealExtrasPendingResultType> => {
    const res = await app.inject({ method: 'GET', url: `${PENDING}?days=${days}`, headers });
    expect(res.statusCode).toBe(200);
    return res.json<MealExtrasPendingResultType>();
  };
  const batch = async (payload: unknown, headers = auth): Promise<MealExtrasBatchResultType> => {
    const res = await app.inject({ method: 'POST', url: BATCH, headers, payload: payload as object });
    expect(res.statusCode).toBe(200);
    return res.json<MealExtrasBatchResultType>();
  };
  const noExtrasOf = async (id: string): Promise<string[]> =>
    (await app.inject({ method: 'GET', url: `${ENTRIES}/${id}`, headers: auth })).json<MealEntryType>().noExtras ?? [];

  beforeAll(async () => {
    isolated = await useIsolatedDatabase();
    app = await buildApp({ logger: false });
    await app.ready();
    await seedAuthUsers(app, [
      { id: 'extras-user', role: 'USER' },
      { id: 'extras-other', role: 'USER' },
    ]);
    auth = { authorization: `Bearer ${app.jwt.sign({ userId: 'extras-user', email: 'e@x.com', role: 'USER' })}` };
    otherAuth = { authorization: `Bearer ${app.jwt.sign({ userId: 'extras-other', email: 'o@x.com', role: 'USER' })}` };
  });

  afterAll(async () => {
    await app.close();
    isolated.restore();
  });

  it('로그인 필요, 기간은 7~28일, 빈 요청·모르는 종류는 400', async () => {
    expect((await app.inject({ method: 'GET', url: `${PENDING}?days=14` })).statusCode).toBe(401);
    expect((await app.inject({ method: 'POST', url: BATCH, payload: { set: [] } })).statusCode).toBe(401);
    expect((await app.inject({ method: 'GET', url: `${PENDING}?days=3`, headers: auth })).statusCode).toBe(400);
    expect((await app.inject({ method: 'GET', url: `${PENDING}?days=29`, headers: auth })).statusCode).toBe(400);
    expect((await app.inject({ method: 'POST', url: BATCH, headers: auth, payload: {} })).statusCode).toBe(400);
    expect((await app.inject({ method: 'POST', url: BATCH, headers: auth, payload: { set: [] } })).statusCode).toBe(400);
    const drink = await app.inject({
      method: 'POST',
      url: BATCH,
      headers: auth,
      payload: { set: [{ entryId: 'x', kinds: ['drink'] }] },
    });
    expect(drink.statusCode).toBe(400);
    const empty = await app.inject({ method: 'POST', url: BATCH, headers: auth, payload: { set: [{ entryId: 'x', kinds: [] }] } });
    expect(empty.statusCode).toBe(400);
    // 기록이 없으면 답할 날도 없다.
    expect(await pending()).toMatchObject({ analyzedDays: 0, extrasKnownDays: 0, neededDays: 0, days: [] });
  });

  it('답할 날 — 평균에 넣은 지난날만(한 끼만 적은 날·오늘은 빼고), 최근 날부터, 셈은 영양소 점검과 같다', async () => {
    const d2 = shift(today, -2);
    const d3 = shift(today, -3);
    const d4 = shift(today, -4);
    // 이틀 전 — 두 끼 모두 밥상, 아무것도 모른다.
    const d2Lunch = await createEntry(d2, 'lunch', 12, [{ name: '김치찌개' }, { name: '공기밥' }]);
    const d2Dinner = await createEntry(d2, 'dinner', 19, [{ name: '된장국' }]);
    // 사흘 전 — 반찬·우유·과일을 다 안다(평균에 들고 답할 것이 없다).
    await createEntry(d3, 'lunch', 12, [{ name: '비빔밥' }, { name: '배추김치', dishType: 'kimchi', isMain: false }]);
    await createEntry(d3, 'dinner', 19, [{ name: '라면', dishType: 'noodle' }], auth, ['dairy', 'fruit']);
    // 나흘 전 — 한 끼만 적혀 평균에서 빠진다.
    await createEntry(d4, 'lunch', 12, [{ name: '김치찌개' }]);
    // 오늘 — 두 끼라 평균에 들지만 아직 끝나지 않은 날이라 묻지 않는다.
    await createEntry(today, 'breakfast', 9, [{ name: '미역국' }]);
    await createEntry(today, 'lunch', 12, [{ name: '김밥' }]);
    // 남의 기록은 섞이지 않는다.
    await createEntry(d2, 'lunch', 12, [{ name: '순두부찌개' }], otherAuth);
    await createEntry(d2, 'dinner', 19, [{ name: '설렁탕' }], otherAuth);

    const res = await pending(14);
    expect(res).toMatchObject({ from: shift(today, -13), to: today, analyzedDays: 3, extrasKnownDays: 1, neededDays: 3 });
    expect(res.days).toEqual([
      {
        date: d2,
        meals: [
          { id: d2Lunch.id, slot: 'lunch', names: ['김치찌개', '공기밥'] },
          { id: d2Dinner.id, slot: 'dinner', names: ['된장국'] },
        ],
        dayKinds: ['dairy', 'fruit'],
        dayEntryId: d2Dinner.id,
      },
    ]);
    const analysis = (
      await app.inject({ method: 'GET', url: `${NUTRITION}?days=14`, headers: auth })
    ).json<MealNutritionAnalysisType>();
    expect({ analyzedDays: analysis.analyzedDays, extrasKnownDays: analysis.extrasKnownDays }).toEqual({
      analyzedDays: res.analyzedDays,
      extrasKnownDays: res.extrasKnownDays,
    });
    // 7일로 보면 기간 밖의 날은 빠진다(이틀 전은 여전히 안).
    expect((await pending(7)).days.map((d) => d.date)).toEqual([d2]);

    // 한꺼번에 '없음' — 그날이 곁들인 것까지 아는 날이 되고, 점검의 아는 날도 함께 는다.
    const done = await batch({
      set: [
        { entryId: d2Lunch.id, kinds: ['side'] },
        { entryId: d2Dinner.id, kinds: ['side', 'dairy', 'fruit'] },
      ],
    });
    expect(done).toEqual({
      added: [
        { entryId: d2Lunch.id, kinds: ['side'] },
        { entryId: d2Dinner.id, kinds: ['side', 'dairy', 'fruit'] },
      ],
      cleared: 0,
    });
    expect(await noExtrasOf(d2Dinner.id)).toEqual(['side', 'dairy', 'fruit']);
    const after = await pending(14);
    expect(after).toMatchObject({ analyzedDays: 3, extrasKnownDays: 2, days: [] });
    expect(
      (await app.inject({ method: 'GET', url: `${NUTRITION}?days=14`, headers: auth })).json<MealNutritionAnalysisType>()
        .extrasKnownDays,
    ).toBe(2);

    // 되돌리기 — 방금 남긴 답만 뺀다.
    expect(await batch({ clear: done.added })).toEqual({ added: [], cleared: 2 });
    expect(await noExtrasOf(d2Lunch.id)).toEqual([]);
    expect((await pending(14)).days.map((d) => d.date)).toEqual([d2]);
  });

  it("'없음'은 더하기 — 전부터 있던 답은 그대로·added 에 안 넣고, 그 종류의 음식이 든 기록과 남의 기록에는 남지 않는다", async () => {
    const date = shift(today, -6);
    const lunch = await createEntry(date, 'lunch', 12, [{ name: '김치찌개' }], auth, ['dairy']);
    const dinner = await createEntry(date, 'dinner', 19, [
      { name: '된장찌개' },
      { name: '사과', mainIngredient: 'fruit', isMain: false },
    ]);
    const others = await createEntry(date, 'lunch', 12, [{ name: '설렁탕' }], otherAuth);

    const res = await batch({
      set: [
        { entryId: lunch.id, kinds: ['side', 'dairy'] },
        // 같은 기록을 두 번 보내도 한 번으로.
        { entryId: lunch.id, kinds: ['side'] },
        { entryId: dinner.id, kinds: ['fruit', 'side'] },
        { entryId: others.id, kinds: ['side'] },
        { entryId: 'no-such-entry', kinds: ['side'] },
      ],
    });
    expect(res).toEqual({
      added: [
        { entryId: lunch.id, kinds: ['side'] },
        { entryId: dinner.id, kinds: ['side'] },
      ],
      cleared: 0,
    });
    expect(await noExtrasOf(lunch.id)).toEqual(['side', 'dairy']);
    // 사과가 든 기록에는 '과일 없음'이 남지 않는다.
    expect(await noExtrasOf(dinner.id)).toEqual(['side']);
    const otherRow = await app.prisma.mealEntry.findUniqueOrThrow({ where: { id: others.id } });
    expect(otherRow.noExtrasJson).toBeNull();

    // 빼기는 남의 기록을 건드리지 않고, 답이 없는 종류를 빼도 센 것으로 치지 않는다.
    await app.prisma.mealEntry.update({ where: { id: others.id }, data: { noExtrasJson: JSON.stringify(['side']) } });
    expect(await batch({ clear: [{ entryId: others.id, kinds: ['side'] }, { entryId: dinner.id, kinds: ['fruit'] }] })).toEqual({
      added: [],
      cleared: 0,
    });
    expect((await app.prisma.mealEntry.findUniqueOrThrow({ where: { id: others.id } })).noExtrasJson).toBe(
      JSON.stringify(['side']),
    );
    // 다 빼면 저장값은 null.
    expect(await batch({ clear: [{ entryId: lunch.id, kinds: ['side', 'dairy', 'fruit'] }] })).toEqual({ added: [], cleared: 1 });
    expect((await app.prisma.mealEntry.findUniqueOrThrow({ where: { id: lunch.id } })).noExtrasJson).toBeNull();
  });
});
