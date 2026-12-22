import { describe, expect, it } from 'vitest';
import type { PrismaClient } from '@prisma/client';
import { MENU_NUTRITION_NOTICE } from '@repo/api-contract';
import { AsyncGate } from '../../lib/async-gate.js';
import { MenuNutritionEngine, buildCatalogIndex, catalogRow } from './engine/index.js';
import { MenuServingResolver } from './brand-food.js';
import { MenuNutritionService } from './menu-nutrition.service.js';

// DB 없이 — 인메모리 카탈로그 인덱스로 엔진을 만든다.
const fakePrisma = {} as unknown as PrismaClient;
const engine = new MenuNutritionEngine(
  buildCatalogIndex([
    catalogRow('김치찌개', { kcal: 244, servingG: 300, kcalPer100g: 81 }),
    catalogRow('삼겹살구이', { kcal: 244, servingG: 300, kcalPer100g: 467 }),
  ]),
);

describe('MenuNutritionService', () => {
  it('판정된 항목만 담고, 같은 placeId 는 캐시에서 준다', async () => {
    let matches = 0;
    const svc = new MenuNutritionService({
      prisma: fakePrisma,
      engine: {
        resolveMany: (names: string[]) => {
          matches += names.length;
          return engine.resolveMany(names);
        },
      } as unknown as MenuNutritionEngine,
      loadMenuNames: async (placeId) =>
        placeId === 'p1'
          ? { placeName: '가게', names: ['김치찌개', '생삼겹살 150g', '와규 세트', '음료수', '김치찌개'] }
          : null,
    });

    const first = await svc.forPlace('p1');
    expect(first).not.toBeNull();
    expect(first!.notice).toBe(MENU_NUTRITION_NOTICE);
    expect(first!.items).toEqual([
      {
        name: '김치찌개',
        basis: 'per_serving',
        kcal: 244,
        foodName: '김치찌개',
        matchedBy: 'exact',
        nutritionFrom: null,
      },
      {
        name: '생삼겹살 150g',
        basis: 'per_100g',
        kcal: 467,
        foodName: '삼겹살구이',
        matchedBy: 'variant',
        nutritionFrom: null,
        portion: { grams: 150, kcal: 701, basis: 'stated' },
      },
    ]);

    const matchesAfterFirst = matches;
    const second = await svc.forPlace('p1');
    expect(second).toBe(first);
    expect(matches).toBe(matchesAfterFirst);

    svc.invalidate('p1');
    await svc.forPlace('p1');
    expect(matches).toBe(matchesAfterFirst * 2);
  });

  it('규칙 밖 이름은 LLM 캐시에서 읽고, 없는 이름은 백그라운드로 묻는 동안 llmPending', async () => {
    const asked: string[][] = [];
    type Lookup = { hit: { foodId: string; foodName: string; kcalPer100g: number | null; nutritionFrom: string | null } | null; canonical: string | null };
    let cachedNames = new Map<string, Lookup>([['소주', { hit: null, canonical: null }]]);
    const svc = new MenuNutritionService({
      prisma: fakePrisma,
      engine,
      loadMenuNames: async () => ({ placeName: '가게', names: ['김치찌개', '부타동', '소주'] }),
      llm: {
        lookupCached: async (names) => new Map(names.filter((n) => cachedNames.has(n)).map((n) => [n, cachedNames.get(n)!])),
        matchMany: async (names) => {
          asked.push(names);
          cachedNames = new Map([...cachedNames, ['부타동', { hit: { foodId: 'f2', foodName: '돼지고기덮밥', kcalPer100g: 130, nutritionFrom: null }, canonical: '돼지고기덮밥' }]]);
          return new Map([['부타동', cachedNames.get('부타동')!]]);
        },
      },
    });

    const first = await svc.forPlace('p2');
    expect(first!.llmPending).toBe(true);
    expect(first!.items.map((i) => i.name)).toEqual(['김치찌개']);
    expect(asked).toEqual([['부타동']]);
    await svc.waitForLlm('p2');

    const second = await svc.forPlace('p2');
    expect(second!.llmPending).toBe(false);
    expect(second!.items.map((i) => [i.name, i.matchedBy, i.basis, i.kcal])).toEqual([
      ['김치찌개', 'exact', 'per_serving', 244],
      ['부타동', 'llm', 'per_100g', 130],
    ]);
    // 완료된 결과는 캐시된다 — 세 번째 조회는 LLM 캐시를 다시 읽지 않는다.
    expect(await svc.forPlace('p2')).toBe(second);
    expect(asked).toHaveLength(1);
  });

  it('카탈로그에 이름만 있고 영양이 빈 메뉴(no_kcal)도 LLM 단계로 보낸다', async () => {
    const asked: string[][] = [];
    type Lookup = { hit: { foodId: string; foodName: string; kcalPer100g: number | null; nutritionFrom: string | null } | null; canonical: string | null };
    let cachedNames = new Map<string, Lookup>();
    const withVocab = new MenuNutritionEngine(
      buildCatalogIndex([
        catalogRow('김치찌개', { kcal: 244, servingG: 300, kcalPer100g: 81 }),
        catalogRow('칠리새우', { source: 'menu-canonical', dishType: 'fried' }),
      ]),
    );
    const svc = new MenuNutritionService({
      prisma: fakePrisma,
      engine: withVocab,
      loadMenuNames: async () => ({ placeName: '가게', names: ['김치찌개', '칠리새우'] }),
      llm: {
        lookupCached: async (names) => new Map(names.filter((n) => cachedNames.has(n)).map((n) => [n, cachedNames.get(n)!])),
        matchMany: async (names) => {
          asked.push(names);
          cachedNames = new Map([['칠리새우', { hit: { foodId: 'f4', foodName: '깐쇼새우', kcalPer100g: 170, nutritionFrom: null }, canonical: '칠리새우' }]]);
          return new Map([['칠리새우', cachedNames.get('칠리새우')!]]);
        },
      },
    });

    const first = await svc.forPlace('p-vocab');
    expect(first!.llmPending).toBe(true);
    expect(asked).toEqual([['칠리새우']]);
    await svc.waitForLlm('p-vocab');
    const second = await svc.forPlace('p-vocab');
    expect(second!.items.map((i) => [i.name, i.matchedBy, i.foodName, i.kcal])).toEqual([
      ['김치찌개', 'exact', '김치찌개', 244],
      ['칠리새우', 'llm', '깐쇼새우', 170],
    ]);
  });

  it('LLM 이 카탈로그에서 못 찾은 이름은 표준명으로 웹 추정을 조회하고, 캐시에 없으면 백그라운드 뒤 채운다', async () => {
    const webAsked: string[][] = [];
    let webCache = new Map<string, { kcalPer100g: number; agreeing: number; basis: 'multi' | 'single'; source: string } | null>();
    const svc = new MenuNutritionService({
      prisma: fakePrisma,
      engine,
      loadMenuNames: async () => ({ placeName: '가게', names: ['김치찌개', '화덕치즈불족', '소주 세트'] }),
      llm: {
        // 이미 물어본 이름: 카탈로그 매칭은 없지만 표준명은 있다.
        lookupCached: async (names) =>
          new Map(names.filter((n) => n === '화덕치즈불족').map((n) => [n, { hit: null, canonical: '불족발' }])),
        matchMany: async () => new Map(),
      },
      web: {
        lookupCached: async (qs) => new Map(qs.filter((q) => webCache.has(q)).map((q) => [q, webCache.get(q)!])),
        estimateMany: async (qs) => {
          webAsked.push(qs);
          webCache = new Map([['불족발', { kcalPer100g: 219, agreeing: 5, basis: 'multi', source: 'fatsecret.kr' }]]);
          return new Map();
        },
      },
    });

    const first = await svc.forPlace('p3');
    expect(first!.llmPending).toBe(true);
    expect(first!.items.map((i) => i.name)).toEqual(['김치찌개']);
    await svc.waitForLlm('p3');
    expect(webAsked).toEqual([['불족발']]);

    const second = await svc.forPlace('p3');
    expect(second!.llmPending).toBe(false);
    expect(second!.items[1]).toMatchObject({
      name: '화덕치즈불족',
      basis: 'per_100g',
      kcal: 219,
      foodName: '불족발',
      matchedBy: 'web',
      nutritionFrom: 'fatsecret.kr 5건 중앙값',
    });
  });

  it('결합 기호 세트는 구성요소별 판정을 parts 로 내려주고, 전부 1인분일 때만 합계를 낸다', async () => {
    const svc = new MenuNutritionService({
      prisma: fakePrisma,
      engine,
      loadMenuNames: async () => ({ placeName: '가게', names: ['김치찌개+삼겹살구이', '김치찌개 + 삼겹살 150g', '소라+문어'] }),
    });
    const r = await svc.forPlace('p4');
    expect(r!.items.map((i) => [i.name, i.basis, i.kcal, i.partsTotal, i.parts?.map((p) => [p.name, p.basis, p.kcal])])).toEqual([
      ['김치찌개+삼겹살구이', 'components', 488, 2, [['김치찌개', 'per_serving', 244], ['삼겹살구이', 'per_serving', 244]]],
      ['김치찌개 + 삼겹살 150g', 'components', null, 2, [['김치찌개', 'per_serving', 244], ['삼겹살', 'per_100g', 467]]],
    ]);
  });

  it('프랜차이즈 메뉴는 업체 제공 값으로 — 단품·추정·세트·조각 수·한 판, 구성을 모르는 박스는 비운다', async () => {
    const catalog = new MenuNutritionEngine(
      buildCatalogIndex([catalogRow('콜라', { kcal: 105, servingG: 250, kcalPer100g: 42, dishType: 'beverage' })]),
    );
    const asked: string[] = [];
    const svc = new MenuNutritionService({
      prisma: fakePrisma,
      engine: catalog,
      menuServing: new MenuServingResolver({
        brands: [
          {
            name: 'KFC',
            items: [
              ['버거', '징거타워버거', 238, null, null, 303],
              ['피자', '치짜 피자 (L)', 250, null, null, 900],
            ],
          },
        ],
      }),
      loadMenuNames: async () => ({
        placeName: 'KFC 목동점',
        names: ['징거타워', '칙폴레맵징거타워', '징거타워 세트', '징거타워 박스', '오리지널치킨 (8조각)', '치짜 피자'],
      }),
      decompose: {
        lookupCached: async () => new Map(),
        decomposeMany: async (names) => {
          asked.push(...names);
          return new Map();
        },
      },
    });
    const { items, llmPending } = (await svc.forPlace('kfc'))!;
    expect(llmPending).toBe(false);
    expect(asked).toEqual([]);
    expect(items).toEqual([
      { name: '징거타워', basis: 'per_serving', kcal: 721, matchedBy: 'brand', foodName: 'KFC 제공 영양정보 · 징거타워버거 303g', nutritionFrom: null },
      { name: '칙폴레맵징거타워', basis: 'per_serving', kcal: 721, matchedBy: 'brand', foodName: '칙폴레맵징거타워', nutritionFrom: 'KFC 징거타워버거' },
      {
        name: '징거타워 세트',
        basis: 'components',
        kcal: 1101,
        matchedBy: 'set',
        foodName: '징거타워 세트',
        nutritionFrom: null,
        partsTotal: 3,
        parts: [
          { name: '징거타워', basis: 'per_serving', kcal: 721, foodName: 'KFC 제공 영양정보 · 징거타워버거 303g' },
          { name: '감자튀김', basis: 'per_serving', kcal: 275, foodName: '세트 감자튀김 89g(롯데리아 레귤러)' },
          { name: '콜라', basis: 'per_serving', kcal: 105, foodName: '콜라' },
        ],
      },
      { name: '오리지널치킨 (8조각)', basis: 'per_serving', kcal: 1863, matchedBy: 'brand', foodName: '오리지널치킨', nutritionFrom: '치킨 1조각 82g × 8' },
      {
        name: '치짜 피자',
        basis: 'per_100g',
        kcal: 250,
        matchedBy: 'brand',
        foodName: '치짜 피자',
        nutritionFrom: 'KFC 치짜 피자 (L) · 피자 1인분 210g',
        portion: { grams: 210, kcal: 525, basis: 'typical' },
      },
    ]);
  });

  it('메뉴명이 그대로면 기억한 답을, 메뉴판 사진이 읽혀 이름이 늘면 새로 판정한 답을 준다', async () => {
    const names = ['김치찌개'];
    const catalog = new MenuNutritionEngine(
      buildCatalogIndex([
        catalogRow('김치찌개', { kcal: 200, servingG: 400, kcalPer100g: 50 }),
        catalogRow('된장찌개', { kcal: 160, servingG: 400, kcalPer100g: 40 }),
      ]),
    );
    const svc = new MenuNutritionService({
      prisma: fakePrisma,
      engine: catalog,
      loadMenuNames: async () => ({ placeName: '가게', names: [...names] }),
    });
    const first = await svc.forPlace('p');
    expect(await svc.forPlace('p')).toBe(first);
    names.push('된장찌개');
    expect((await svc.forPlace('p'))!.items.map((i) => i.name)).toEqual(['김치찌개', '된장찌개']);
  });

  it('소스는 한 종지 30g, 양을 모르는 곁들이·조각 수 메뉴는 AI 에 묻지 않는다', async () => {
    const asked: string[] = [];
    const svc = new MenuNutritionService({
      prisma: fakePrisma,
      engine: new MenuNutritionEngine(buildCatalogIndex([catalogRow('칠리소스', { kcal: 200, servingG: 107, kcalPer100g: 187 })])),
      loadMenuNames: async () => ({ placeName: '가게', names: ['스위트칠리소스', '커넬시즈닝', '묵은지 추가', '너겟 4조각', '짜글이'] }),
      llm: {
        lookupCached: async () => new Map(),
        matchMany: async (names) => {
          asked.push(...names);
          return new Map();
        },
      },
    });
    const { items } = (await svc.forPlace('p'))!;
    expect(items).toMatchObject([{ name: '스위트칠리소스', kcal: 187, portion: { grams: 30, kcal: 56, basis: 'typical' } }]);
    await svc.waitForLlm('p');
    expect(asked).toEqual(['짜글이']);
  });

  it('식당이 없으면 null', async () => {
    const svc = new MenuNutritionService({
      prisma: fakePrisma,
      engine,
      loadMenuNames: async () => null,
    });
    expect(await svc.forPlace('missing')).toBeNull();
  });

  it('백그라운드 체인은 전역 상한까지만 돌고(나머지는 대기), 판정 중 응답은 짧게 캐시했다가 끝나면 지운다', async () => {
    let judged = 0;
    let active = 0;
    let maxActive = 0;
    const releases: Array<() => void> = [];
    const known = new Set<string>();
    const svc = new MenuNutritionService({
      prisma: fakePrisma,
      engine: {
        resolveMany: (names: string[]) => {
          judged += 1;
          return engine.resolveMany(names);
        },
      } as unknown as MenuNutritionEngine,
      backgroundGate: new AsyncGate(1, { maxQueue: 1 }),
      loadMenuNames: async (placeId) => ({ placeName: '가게', names: [`${placeId}의메뉴`] }),
      llm: {
        lookupCached: async (names) =>
          new Map(names.filter((n) => known.has(n)).map((n) => [n, { hit: null, canonical: null }])),
        matchMany: async (names) => {
          active += 1;
          maxActive = Math.max(maxActive, active);
          await new Promise<void>((resolve) => releases.push(resolve));
          for (const n of names) known.add(n);
          active -= 1;
          return new Map();
        },
      },
    });

    expect((await svc.forPlace('a'))!.llmPending).toBe(true);
    expect((await svc.forPlace('b'))!.llmPending).toBe(true); // 대기열 1칸
    expect((await svc.forPlace('c'))!.llmPending).toBe(true); // 대기열이 차서 이번엔 기동하지 않는다
    // 판정 중 응답은 캐시에서 준다 — 폴링이 판정을 다시 계산하지 않는다.
    expect((await svc.forPlace('a'))!.llmPending).toBe(true);
    expect(judged).toBe(3);
    expect(releases).toHaveLength(1);
    expect(maxActive).toBe(1);

    releases.shift()!();
    await svc.waitForLlm('a');
    // a 가 끝나면 대기하던 b 가 자리를 받는다(동시 1).
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(releases).toHaveLength(1);
    releases.shift()!();
    await svc.waitForLlm('b');
    expect(maxActive).toBe(1);

    // 끝난 곳은 판정 중 캐시가 지워져 다음 조회가 채워진 결과(판정 완료)를 받는다.
    expect((await svc.forPlace('a'))!.llmPending).toBe(false);
    expect((await svc.forPlace('b'))!.llmPending).toBe(false);
    expect(judged).toBe(5);
  });
});

describe('MenuNutritionService — 세트 구성요소 LLM 연결·LLM 분해', () => {
  const llmHit = (foodName: string, kcalPer100g: number) => ({
    hit: { foodId: `f-${foodName}`, foodName, kcalPer100g, nutritionFrom: null },
    canonical: foodName,
  });

  it('결합 기호 세트의 규칙 밖 구성요소는 LLM 캐시로 채우고, 없으면 백그라운드로 묻는다', async () => {
    const asked: string[][] = [];
    let cache = new Map<string, ReturnType<typeof llmHit>>();
    const svc = new MenuNutritionService({
      prisma: fakePrisma,
      engine,
      loadMenuNames: async () => ({ placeName: '가게', names: ['김치찌개+부타동'] }),
      llm: {
        lookupCached: async (names) => new Map(names.filter((n) => cache.has(n)).map((n) => [n, cache.get(n)!])),
        matchMany: async (names) => {
          asked.push(names);
          cache = new Map([['부타동', llmHit('돼지고기덮밥', 130)]]);
          return new Map();
        },
      },
    });
    const first = await svc.forPlace('s1');
    expect(first!.llmPending).toBe(true);
    expect(first!.items[0]).toMatchObject({ basis: 'components', partsTotal: 2, parts: [{ name: '김치찌개', kcal: 244 }] });
    expect(asked).toEqual([['부타동']]);
    await svc.waitForLlm('s1');
    const second = await svc.forPlace('s1');
    expect(second!.llmPending).toBe(false);
    expect(second!.items[0].parts).toEqual([
      { name: '김치찌개', basis: 'per_serving', kcal: 244, foodName: '김치찌개' },
      { name: '부타동', basis: 'per_100g', kcal: 130, foodName: '돼지고기덮밥' },
    ]);
    expect(second!.items[0].kcal).toBeNull();
    // 구성요소 이름은 단독 항목으로 새지 않는다.
    expect(second!.items).toHaveLength(1);
  });

  it('구성이 이름에 없는 세트는 LLM 분해 캐시로 구성요소를 만들고 partsEstimated 로 표시한다', async () => {
    const decomposed: string[][] = [];
    let cache = new Map<string, string[] | null>([['커플세트', null]]);
    const svc = new MenuNutritionService({
      prisma: fakePrisma,
      engine,
      loadMenuNames: async () => ({ placeName: '가게', names: ['돼지모듬', '커플세트'] }),
      decompose: {
        lookupCached: async (names) => new Map(names.filter((n) => cache.has(n)).map((n) => [n, cache.get(n)!])),
        decomposeMany: async (names) => {
          decomposed.push(names);
          cache = new Map([...cache, ['돼지모듬', ['김치찌개', '삼겹살구이']]]);
          return new Map();
        },
      },
    });
    const first = await svc.forPlace('s2');
    expect(first!.llmPending).toBe(true);
    expect(first!.items).toEqual([]);
    expect(decomposed).toEqual([['돼지모듬']]);
    await svc.waitForLlm('s2');
    const second = await svc.forPlace('s2');
    expect(second!.llmPending).toBe(false);
    expect(second!.items).toEqual([
      {
        name: '돼지모듬',
        basis: 'components',
        kcal: 488,
        foodName: '돼지모듬',
        matchedBy: 'set',
        nutritionFrom: null,
        parts: [
          { name: '김치찌개', basis: 'per_serving', kcal: 244, foodName: '김치찌개' },
          { name: '삼겹살구이', basis: 'per_serving', kcal: 244, foodName: '삼겹살구이' },
        ],
        partsTotal: 2,
        partsEstimated: true,
      },
    ]);
  });
});
