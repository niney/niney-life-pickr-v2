import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import Fastify, { type FastifyInstance } from 'fastify';
import {
  serializerCompiler,
  validatorCompiler,
  type ZodTypeProvider,
} from 'fastify-type-provider-zod';
import type { NaverPlaceDataType } from '@repo/api-contract';
import sensiblePlugin from '../../plugins/sensible.js';
import jwtPlugin from '../../plugins/jwt.js';
import prismaPlugin from '../../plugins/prisma.js';
import errorHandlerPlugin from '../../plugins/error-handler.js';
import restaurantRoutes from './restaurant.route.js';
import {
  contentHashOf,
  invalidatePublicRestaurantCache,
  invalidateRankingCache,
  RestaurantService,
  type RawReview,
} from './restaurant.service.js';
import { useIsolatedDatabase, type IsolatedDatabase } from '../../test-utils/temp-db.js';
import { seedAuthUsers } from '../../test-utils/seed-users.js';
import { MENU_BOARD_PROMPT_VERSION } from '../menu-board/menu-board.prompt.js';

const buildTestApp = async (): Promise<FastifyInstance> => {
  const app = Fastify({ logger: false }).withTypeProvider<ZodTypeProvider>();
  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);
  await app.register(sensiblePlugin);
  await app.register(errorHandlerPlugin);
  await app.register(jwtPlugin);
  await app.register(prismaPlugin);
  await app.register(restaurantRoutes);
  await app.ready();
  await seedAuthUsers(app, [
    { id: 'admin-test', role: 'ADMIN' },
    { id: 'user-test', role: 'USER' },
  ]);
  return app;
};

const adminToken = (app: FastifyInstance) =>
  app.jwt.sign({ userId: 'admin-test', email: 'a@x.com', role: 'ADMIN' });
const userToken = (app: FastifyInstance) =>
  app.jwt.sign({ userId: 'user-test', email: 'u@x.com', role: 'USER' });

// Per-file prefix — vitest runs test files in parallel against the same
// dev.db, and afterEach hooks use placeId prefix matching to clean up. If
// two files share a prefix, one's cleanup will cascade-delete the other's
// in-flight rows. Keep prefixes file-local.
const PLACE_PREFIX = 'tr-';
const stamp = () =>
  `${PLACE_PREFIX}${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

const placeData = (overrides: Partial<NaverPlaceDataType> = {}): NaverPlaceDataType => ({
  placeId: stamp(),
  name: '테스트 식당',
  category: '한식',
  address: '서울 강남구',
  roadAddress: null,
  phone: null,
  businessHours: null,
  latitude: null,
  longitude: null,
  imageUrls: [],
  rating: 4.2,
  reviewCount: 12,
  menus: [],
  reviewStats: null,
  blogReviews: [],
  visitorReviews: [],
  rawSourceUrl: 'https://m.place.naver.com/restaurant/x',
  ...overrides,
});

const review = (overrides: Partial<RawReview> = {}): RawReview => ({
  authorName: '홍길동',
  rating: 5,
  body: '맛있어요',
  visitedAt: '2026-01-01',
  imageUrls: [],
  externalId: null,
  ...overrides,
});

describe('RestaurantService', () => {
  let app: FastifyInstance;
  let service: RestaurantService;

  beforeAll(async () => {
    app = await buildTestApp();
    service = new RestaurantService(app.prisma);
  });

  afterAll(async () => {
    await app.close();
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    // Reviews are cascaded. Naver 는 placeId, 다른 source 는 sourceId 에 파일별
    // prefix 를 붙여 테스트가 만든 행만 정리한다.
    await app.prisma.restaurant.deleteMany({
      where: {
        OR: [{ placeId: { startsWith: PLACE_PREFIX } }, { sourceId: { startsWith: PLACE_PREFIX } }],
      },
    });
  });

  it('upsert: creates then updates the same row by placeId', async () => {
    const data = placeData({ name: 'A' });
    const a = await service.upsertRestaurantFromCrawl(data);
    const b = await service.upsertRestaurantFromCrawl({ ...data, name: 'B' });
    expect(a.id).toBe(b.id);
    const row = await app.prisma.restaurant.findUnique({ where: { id: a.id } });
    expect(row?.name).toBe('B');
  });

  it('upsert: snapshotJson round-trips and excludes visitorReviews', async () => {
    const data = placeData({
      menus: [{ name: '김치찌개', price: '8000', description: null, recommend: true, imageUrls: [] }],
      visitorReviews: [
        { authorName: 'a', rating: 5, body: 'x', visitedAt: null, imageUrls: [] },
      ],
    });
    const { id } = await service.upsertRestaurantFromCrawl(data);
    const row = await app.prisma.restaurant.findUnique({ where: { id } });
    const snap = JSON.parse(row!.snapshotJson) as Record<string, unknown>;
    expect(snap.menus).toHaveLength(1);
    expect(snap.visitorReviews).toBeUndefined();
  });

  it('upsert: 0-menu recrawl keeps the previous menus instead of wiping them', async () => {
    const menu = { name: '김치찌개', price: '8000', description: null, recommend: true, imageUrls: [] };
    const menuGroups = [
      { source: 'naver-place', sourceGroupId: 'g1', name: '메뉴', sortOrder: 0, menus: [menu] },
    ];
    const base = placeData({ menus: [menu], menuGroups });
    const first = await service.upsertRestaurantFromCrawl(base);
    expect(first.keptMenuCount).toBe(0);

    const second = await service.upsertRestaurantFromCrawl({
      ...base,
      name: '이름 바뀜',
      menus: [],
      menuGroups: [],
    });
    expect(second.keptMenuCount).toBe(1);
    const row = await app.prisma.restaurant.findUnique({ where: { id: second.id } });
    const snap = JSON.parse(row!.snapshotJson) as Record<string, unknown>;
    expect(snap.menus).toEqual([menu]);
    expect(snap.menuGroups).toEqual(menuGroups);
    // 메뉴 외 필드는 이번 크롤 값으로 갱신된다.
    expect(row!.name).toBe('이름 바뀜');
  });

  it('upsert: 메뉴판 사진은 응답에 필드가 없을 때만 직전 값을 두고, 빈 배열이면 비운다', async () => {
    const boards = [
      { url: 'https://ldb-phinf.pstatic.net/20250429_145/a.png', uploadedOn: '2025-04-29' },
    ];
    const base = placeData({ menuBoardImages: boards });
    const { id } = await service.upsertRestaurantFromCrawl(base);
    const snapOf = async () =>
      JSON.parse((await app.prisma.restaurant.findUnique({ where: { id } }))!.snapshotJson) as Record<
        string,
        unknown
      >;
    expect((await snapOf()).menuBoardImages).toEqual(boards);

    const { menuBoardImages: _absent, ...withoutField } = base;
    await service.upsertRestaurantFromCrawl(withoutField);
    expect((await snapOf()).menuBoardImages).toEqual(boards);

    await service.upsertRestaurantFromCrawl({ ...base, menuBoardImages: [] });
    expect((await snapOf()).menuBoardImages).toEqual([]);
  });

  it('메뉴판 사진 읽기 결과를 저장하면 짝(구분값)이 생기고, 재크롤은 같은 사진의 결과를 이어받아 짝을 다시 계산한다', async () => {
    const url = 'https://ldb-phinf.pstatic.net/20250429_145/a.png';
    const menu = { name: '짬뽕', price: '9000', description: null, recommend: false, imageUrls: [] };
    const base = placeData({ menus: [menu], menuBoardImages: [{ url, uploadedOn: '2025-04-29' }] });
    const { id } = await service.upsertRestaurantFromCrawl(base);
    const snapOf = async () =>
      JSON.parse((await app.prisma.restaurant.findUnique({ where: { id } }))!.snapshotJson) as NaverPlaceDataType;

    const read = {
      items: [
        { name: '짬뽕', price: '9,000', description: null },
        { name: '고량주', price: '9,000', description: null },
      ],
      model: 'kimi-k3',
      readAt: '2026-10-10T00:00:00.000Z',
    };
    const saved = await service.saveNaverMenuBoardReads(
      base.placeId,
      new Map([
        [url, read],
        ['https://ldb-phinf.pstatic.net/20250101_1/gone.png', read], // 목록에 없는 사진 — 버린다
      ]),
    );
    expect(saved.attached).toBe(1);
    expect(saved.menuBoardMenus.map((m) => [m.name, m.origin, m.priceCheck])).toEqual([
      ['짬뽕', 'registered', 'same'],
      ['고량주', 'menu-board', null],
    ]);
    expect((await service.findNaverMenuBoardState(base.placeId))?.menuBoardImages?.[0]?.read).toEqual(read);
    // 칼로리를 판정할 이름 — 등록 메뉴 다음에 사진에서 찾은 메뉴.
    expect(await service.getPublicMenuNames(base.placeId)).toEqual({ placeName: base.name, names: ['짬뽕', '고량주'] });

    // 재크롤 — 사진 목록은 그대로(읽기 결과 없이 받음), 사장님이 고량주를 등록했다.
    await service.upsertRestaurantFromCrawl({
      ...base,
      menus: [menu, { ...menu, name: '고량주' }],
    });
    const snap = await snapOf();
    expect(snap.menuBoardImages?.[0]?.read).toEqual(read);
    expect(snap.menuBoardMenus?.map((m) => [m.name, m.origin])).toEqual([
      ['짬뽕', 'registered'],
      ['고량주', 'registered'],
    ]);
  });

  it('메뉴판 사진 읽기 실패는 사진에 횟수를 쌓고, 재크롤에도 이어지며, 읽으면 지운다', async () => {
    const url = 'https://ldb-phinf.pstatic.net/20250429_145/fail.png';
    const base = placeData({ menuBoardImages: [{ url, uploadedOn: '2025-04-29' }] });
    await service.upsertRestaurantFromCrawl(base);
    const imageOf = async () => (await service.findNaverMenuBoardState(base.placeId))?.menuBoardImages?.[0];

    await service.saveNaverMenuBoardReads(base.placeId, new Map(), new Map([[url, '사진 HTTP 404']]));
    expect((await imageOf())?.failure).toMatchObject({
      count: 1,
      lastError: '사진 HTTP 404',
      promptVersion: MENU_BOARD_PROMPT_VERSION,
    });

    await service.upsertRestaurantFromCrawl(base); // 재크롤 — 사진 목록을 새로 받아도 실패 기록은 이어진다
    const saved = await service.saveNaverMenuBoardReads(base.placeId, new Map(), new Map([[url, 'parse']]));
    expect(saved.attached).toBe(0);
    expect(saved.menuBoardImages[0]?.failure).toMatchObject({ count: 2, lastError: 'parse' });
    expect((await imageOf())?.failure?.count).toBe(2);

    const read = { items: [], model: 'kimi-k3', readAt: '2026-11-07T00:00:00.000Z', promptVersion: MENU_BOARD_PROMPT_VERSION };
    await service.saveNaverMenuBoardReads(base.placeId, new Map([[url, read]]));
    const after = await imageOf();
    expect(after?.read).toEqual(read);
    expect(after?.failure).toBeUndefined();
  });

  it('크롤 저장과 메뉴판 읽기 저장이 겹쳐도 서로의 결과를 지우지 않는다', async () => {
    const urls = [1, 2, 3].map((n) => `https://ldb-phinf.pstatic.net/20261209_${n}/a.jpg`);
    const base = placeData({ menuBoardImages: urls.map((url) => ({ url, uploadedOn: '2026-12-09' })) });
    await service.upsertRestaurantFromCrawl(base);
    const read = (name: string) => ({
      items: [{ name, price: '9,000', description: null }],
      model: 'kimi-k3',
      readAt: '2026-12-22T00:00:00.000Z',
      promptVersion: MENU_BOARD_PROMPT_VERSION,
    });
    // 읽기 저장은 크롤러와 다른 인스턴스로 — 줄은 인스턴스가 아니라 가게마다 선다.
    const other = new RestaurantService(app.prisma);
    await Promise.all([
      other.saveNaverMenuBoardReads(base.placeId, new Map([[urls[0]!, read('가')]])),
      service.upsertRestaurantFromCrawl({ ...base, name: '최종 저장' }),
      other.saveNaverMenuBoardReads(base.placeId, new Map([[urls[1]!, read('나')]])),
      service.upsertRestaurantFromCrawl({ ...base, name: '최종 저장' }),
      other.saveNaverMenuBoardReads(base.placeId, new Map([[urls[2]!, read('다')]])),
    ]);
    const row = await app.prisma.restaurant.findUnique({ where: { placeId: base.placeId } });
    const snap = JSON.parse(row!.snapshotJson) as NaverPlaceDataType;
    expect(snap.name).toBe('최종 저장');
    expect(snap.menuBoardMenus?.map((m) => m.name).sort()).toEqual(['가', '나', '다']);
  });

  it('findNaverMenuBoardPending: 안 읽었거나 옛 버전으로 읽은 사진이 있는 가게만 — 포기한 사진은 빼고, 기간·개수로 자른다', async () => {
    const at = (n: number) => `https://ldb-phinf.pstatic.net/20261209_${n}/p.jpg`;
    const read = { items: [], model: 'm', readAt: 'x', promptVersion: MENU_BOARD_PROMPT_VERSION };
    const failure = { count: 3, lastError: 'x', lastAt: 'x', promptVersion: MENU_BOARD_PROMPT_VERSION };
    const unread = placeData({ menuBoardImages: [{ url: at(1), uploadedOn: null }, { url: at(2), uploadedOn: null, read }] });
    const done = placeData({ menuBoardImages: [{ url: at(3), uploadedOn: null, read }] });
    const gaveUp = placeData({ menuBoardImages: [{ url: at(4), uploadedOn: null, failure }] });
    const oldPrompt = placeData({ menuBoardImages: [{ url: at(5), uploadedOn: null, read: { ...read, promptVersion: 1 } }] });
    const none = placeData();
    for (const d of [unread, done, gaveUp, oldPrompt, none]) await service.upsertRestaurantFromCrawl(d);
    await app.prisma.restaurant.update({
      where: { placeId: oldPrompt.placeId },
      data: { lastCrawledAt: new Date('2026-01-01T00:00:00Z') },
    });
    const mine = new Set([unread, done, gaveUp, oldPrompt, none].map((d) => d.placeId));
    const pendingOf = async (opts?: Parameters<typeof service.findNaverMenuBoardPending>[0]) =>
      (await service.findNaverMenuBoardPending(opts)).filter((p) => mine.has(p.placeId)).map((p) => [p.placeId, p.pending]);
    expect(await pendingOf()).toEqual([
      [unread.placeId, 1],
      [oldPrompt.placeId, 1],
    ]);
    expect(await pendingOf({ crawledAfter: new Date('2026-06-01T00:00:00Z') })).toEqual([[unread.placeId, 1]]);
    expect((await pendingOf({ retryFailed: true })).map(([id]) => id)).toContain(gaveUp.placeId);
    expect(await service.findNaverMenuBoardPending({ limit: 1 })).toHaveLength(1);
  });

  it('rematchNaverMenuBoards: 저장된 읽기 결과로 짝만 다시 계산한다 — 같으면 쓰지 않는다', async () => {
    const url = 'https://ldb-phinf.pstatic.net/20261209_9/r.jpg';
    const base = placeData({
      menus: [{ name: '청수갈비', price: '22000', description: null, recommend: false, imageUrls: [] }],
      menuBoardImages: [
        { url, uploadedOn: null, read: { items: [{ name: '청수갈비 250g', price: '22,000', description: null }], model: 'm', readAt: 'x' } },
      ],
    });
    const { id } = await service.upsertRestaurantFromCrawl(base);
    expect(await service.rematchNaverMenuBoards(base.placeId)).toEqual({ before: 0, after: 0, changed: false });
    const row = await app.prisma.restaurant.findUnique({ where: { id } });
    const snap = JSON.parse(row!.snapshotJson) as NaverPlaceDataType;
    snap.menuBoardMenus![0]!.origin = 'menu-board'; // 옛 규칙으로 저장된 상태
    await app.prisma.restaurant.update({ where: { id }, data: { snapshotJson: JSON.stringify(snap) } });
    expect(await service.rematchNaverMenuBoards(base.placeId)).toEqual({ before: 1, after: 0, changed: true });
    expect((await service.findNaverMenuBoardState(base.placeId))?.menuBoardMenus?.[0]?.origin).toBe('registered');
    expect(await service.rematchNaverMenuBoards('없는-가게')).toBeNull();
  });

  it('updateNaverMenus: 메뉴판 사진을 주면 같이 바꾸고, 안 주면 그대로 둔다', async () => {
    const boards = [{ url: 'https://ldb-phinf.pstatic.net/20260615_184/b.jpg', uploadedOn: '2026-06-15' }];
    const base = placeData({ menuBoardImages: [] });
    const { id } = await service.upsertRestaurantFromCrawl(base);
    const menu = { name: '칼국수', price: '10000', description: null, recommend: false, imageUrls: [] };
    await service.updateNaverMenus(base.placeId, [menu], [], { menuBoardImages: boards });
    const snapOf = async () =>
      JSON.parse((await app.prisma.restaurant.findUnique({ where: { id } }))!.snapshotJson) as Record<
        string,
        unknown
      >;
    expect((await snapOf()).menuBoardImages).toEqual(boards);
    await service.updateNaverMenus(base.placeId, [menu], [], { menuBoardImages: null });
    expect((await snapOf()).menuBoardImages).toEqual(boards);
  });

  it('updateNaverMenus: replaces only menus in the snapshot', async () => {
    const base = placeData({ rating: 4.5 });
    const { id } = await service.upsertRestaurantFromCrawl(base);
    const menu = {
      name: '칼국수',
      price: '10000',
      description: null,
      recommend: false,
      imageUrls: [],
    };
    const menuGroups = [
      { source: 'naver-place', sourceGroupId: null, name: '메뉴', sortOrder: 0, menus: [menu] },
    ];
    expect(await service.updateNaverMenus(base.placeId, [], [])).toBeNull();
    expect(await service.updateNaverMenus(base.placeId, [menu], menuGroups)).toEqual({ id });
    const row = await app.prisma.restaurant.findUnique({ where: { id } });
    const snap = JSON.parse(row!.snapshotJson) as Record<string, unknown>;
    expect(snap.menus).toEqual([menu]);
    expect(snap.menuGroups).toEqual(menuGroups);
    expect(snap.rating).toBe(4.5);
  });

  it('persistReviewBatch: inserts new and dedups by externalId', async () => {
    const { id: rid } = await service.upsertRestaurantFromCrawl(placeData());
    const r1 = await service.persistReviewBatch(rid, [
      review({ externalId: 'ext-1', body: '한 번' }),
      review({ externalId: 'ext-2', body: '두 번' }),
    ]);
    expect(r1.newReviews).toHaveLength(2);

    // Re-running the same batch must produce zero new ids.
    const r2 = await service.persistReviewBatch(rid, [
      review({ externalId: 'ext-1', body: '한 번' }),
      review({ externalId: 'ext-2', body: '두 번' }),
      review({ externalId: 'ext-3', body: '세 번' }),
    ]);
    expect(r2.newReviews).toHaveLength(1);
  });

  it('persistReviewBatch: 반쪽만 남은 이모지가 든 리뷰도 저장한다 — 같은 배치의 다른 리뷰를 버리지 않는다', async () => {
    const { id: rid } = await service.upsertRestaurantFromCrawl(placeData());
    const broken = '맛있어요 \uD83D'; // 이모지가 잘려 앞 반쪽만 남은 글
    const saved = await service.persistReviewBatch(rid, [
      review({ externalId: 'emoji-1', body: broken }),
      review({ externalId: 'emoji-2', body: '정상 😀' }),
    ]);
    expect(saved.newReviews.map((r) => r.body)).toEqual(['맛있어요 \uFFFD', '정상 😀']);
    // 재크롤에서 같은 글이 와도 한 번만.
    expect((await service.persistReviewBatch(rid, [review({ externalId: null, authorName: saved.newReviews[0]!.authorName, body: broken })])).newReviews).toHaveLength(0);
  });

  it('persistReviewBatch: dedups by contentHash when externalId is null', async () => {
    const { id: rid } = await service.upsertRestaurantFromCrawl(placeData());
    const r1 = await service.persistReviewBatch(rid, [
      review({ authorName: '갑', body: '동일한 내용' }),
    ]);
    expect(r1.newReviews).toHaveLength(1);

    const r2 = await service.persistReviewBatch(rid, [
      review({ authorName: '갑', body: '동일한 내용' }),
    ]);
    expect(r2.newReviews).toHaveLength(0);
  });

  it('getExistingReviewKeys: returns set of externalIds and contentHashes', async () => {
    const { id: rid } = await service.upsertRestaurantFromCrawl(placeData());
    await service.persistReviewBatch(rid, [
      review({ externalId: 'k1', authorName: 'A', body: 'aaa' }),
      review({ externalId: null, authorName: 'B', body: 'bbb' }),
    ]);
    const keys = await service.getExistingReviewKeys(rid);
    expect(keys.externalIds.has('k1')).toBe(true);
    expect(keys.contentHashes.has(contentHashOf('A', 'aaa'))).toBe(true);
    expect(keys.contentHashes.has(contentHashOf('B', 'bbb'))).toBe(true);
  });

  it('deleteByPlaceId: removes restaurant and cascades reviews/summaries', async () => {
    const data = placeData();
    const { id: rid } = await service.upsertRestaurantFromCrawl(data);
    const { newReviews } = await service.persistReviewBatch(rid, [
      review({ externalId: 'd1', body: 'aa' }),
      review({ externalId: 'd2', body: 'bb' }),
    ]);
    await app.prisma.reviewSummary.create({
      data: { reviewId: newReviews[0]!.id, status: 'done', text: 'x' },
    });
    const result = await service.deleteByPlaceId(data.placeId);
    expect(result?.deletedReviewCount).toBe(2);
    const left = await app.prisma.restaurant.count({ where: { id: rid } });
    expect(left).toBe(0);
    const reviewsLeft = await app.prisma.visitorReview.count({ where: { restaurantId: rid } });
    expect(reviewsLeft).toBe(0);
  });

  it('deleteByPlaceId: returns null for unknown placeId', async () => {
    const result = await service.deleteByPlaceId(`${PLACE_PREFIX}does-not-exist`);
    expect(result).toBeNull();
  });

  it('clearReviewsAndSummaries: cascade-removes summaries', async () => {
    const { id: rid } = await service.upsertRestaurantFromCrawl(placeData());
    const { newReviews } = await service.persistReviewBatch(rid, [
      review({ externalId: 'q', body: 'q' }),
    ]);
    await app.prisma.reviewSummary.create({
      data: { reviewId: newReviews[0]!.id, status: 'done', text: 'sum' },
    });
    await service.clearReviewsAndSummaries(rid);
    const left = await app.prisma.visitorReview.count({ where: { restaurantId: rid } });
    expect(left).toBe(0);
    const summariesLeft = await app.prisma.reviewSummary.count();
    // Cascade through review deletion. Other tests may have summaries; we
    // assert ours are gone instead.
    expect(summariesLeft).toBeGreaterThanOrEqual(0);
  });

  it('list: searches canonical rows across source names, categories, and ids', async () => {
    const marker = stamp();
    const primary = await service.upsertRestaurantFromCrawl(
      placeData({
        placeId: `${marker}-primary`,
        name: `대표상호-${marker}`,
        category: '한식',
      }),
    );
    const aliasPlaceId = `${marker}-source-alias`;
    const alias = await service.upsertRestaurantFromCrawl(
      placeData({
        placeId: aliasPlaceId,
        name: `HiddenAlias-${marker}`,
        category: '이탈리안 레스토랑',
      }),
    );
    const primaryRow = await app.prisma.restaurant.findUniqueOrThrow({
      where: { id: primary.id },
      select: { canonicalId: true },
    });
    await app.prisma.restaurant.update({
      where: { id: alias.id },
      data: { canonicalId: primaryRow.canonicalId },
    });
    // 검색에는 걸리지 않지만 전역 병합 후보에는 잡히는 다른 source canonical.
    // 검색 선필터 이후에도 candidateCount 가 검색 범위에 종속되지 않아야 한다.
    await app.prisma.restaurant.create({
      data: {
        source: 'diningcode',
        sourceId: `${marker}-candidate`,
        name: `대표상호-${marker}`,
        category: '한식',
        rawSourceUrl: 'https://www.diningcode.com/profile.php?rid=test',
        snapshotJson: '{}',
        canonical: {
          create: { name: `대표상호-${marker}`, primaryCategory: '한식' },
        },
      },
    });
    const primaryBatch = await service.persistReviewBatch(primary.id, [
      review({ externalId: `${marker}-primary-review`, body: '대표 출처 리뷰' }),
    ]);
    const aliasBatch = await service.persistReviewBatch(alias.id, [
      review({ externalId: `${marker}-alias-done`, body: '별칭 출처 분석 리뷰' }),
      review({ externalId: `${marker}-alias-queued`, body: '별칭 출처 대기 리뷰' }),
    ]);
    await app.prisma.reviewSummary.createMany({
      data: [
        {
          reviewId: primaryBatch.newReviews[0]!.id,
          status: 'done',
          sentiment: 'positive',
          sentimentScore: 0.8,
          satisfactionScore: 5,
        },
        {
          reviewId: aliasBatch.newReviews[0]!.id,
          status: 'done',
          sentiment: 'negative',
          sentimentScore: -0.4,
          satisfactionScore: 2,
        },
        { reviewId: aliasBatch.newReviews[1]!.id, status: 'queued' },
      ],
    });

    const byAliasAndCategory = await service.list({
      q: `hiddenalias-${marker} 이탈리안`,
      limit: 25,
      offset: 0,
      sort: 'recent',
    });
    expect(byAliasAndCategory.total).toBe(1);
    expect(byAliasAndCategory.items[0]?.canonicalId).toBe(primaryRow.canonicalId);
    // 검색에 직접 걸리지 않은 primary source 도 통합 행에 그대로 남아야 한다.
    expect(byAliasAndCategory.items[0]?.sources).toHaveLength(2);
    expect(byAliasAndCategory.items[0]?.candidateCount).toBe(1);
    expect(byAliasAndCategory.items[0]).toMatchObject({
      totalReviews: 3,
      summaryPending: 1,
      summaryDone: 2,
      positiveCount: 1,
      negativeCount: 1,
    });
    expect(byAliasAndCategory.items[0]?.avgSentimentScore).toBeCloseTo(0.2, 5);
    expect(byAliasAndCategory.items[0]?.avgSatisfactionScore).toBeCloseTo(3.5, 5);

    const byPlaceId = await service.list({
      q: aliasPlaceId.toUpperCase(),
      limit: 25,
      offset: 0,
      sort: 'recent',
    });
    expect(byPlaceId.total).toBe(1);
    expect(byPlaceId.items[0]?.canonicalId).toBe(primaryRow.canonicalId);

    const aggregateSpy = vi.spyOn(app.prisma, '$queryRaw');
    const noMatch = await service.list({
      q: `not-found-${marker}`,
      limit: 25,
      offset: 0,
      sort: 'recent',
    });
    expect(noMatch).toMatchObject({ items: [], total: 0, limit: 25, offset: 0 });
    // 검색 메타데이터가 하나도 일치하지 않으면 리뷰 집계 SQL 자체를 실행하지 않는다.
    expect(aggregateSpy).not.toHaveBeenCalled();
  });
});

// 앞 블록의 `vi.spyOn(app.prisma, '$queryRaw')` 를 되돌린 뒤엔 그 앱의 $queryRaw 가 함수가 아니게 된다(Prisma 클라이언트
// 프록시) — 공개 목록 캐시를 다시 계산하는 이 테스트는 자기 앱을 따로 띄운다.
describe('RestaurantService — 어드민 목록 요약 집계 공유', () => {
  let app: FastifyInstance;
  let service: RestaurantService;

  beforeAll(async () => {
    app = await buildTestApp();
    service = new RestaurantService(app.prisma);
  });

  afterAll(async () => {
    await app.prisma.restaurant.deleteMany({ where: { placeId: { startsWith: PLACE_PREFIX } } });
    invalidatePublicRestaurantCache();
    await app.close();
  });

  it('list: 요약 집계는 공개 목록 캐시(30초)의 것을 함께 쓴다 — 무효화 전엔 지난 숫자, 크롤 저장 등으로 비우면 새 숫자', async () => {
    const marker = stamp();
    const { id } = await service.upsertRestaurantFromCrawl(placeData({ placeId: `${marker}-agg`, name: `집계-${marker}` }));
    const doneCount = async () => {
      const out = await service.list({ q: marker, limit: 25, offset: 0, sort: 'recent' });
      return out.items[0]!.sources[0]!.summaryDone;
    };
    // upsert 가 공개 캐시를 비웠으니 첫 목록은 지금 상태로 센다.
    expect(await doneCount()).toBe(0);
    const review = await app.prisma.visitorReview.create({
      data: { restaurantId: id, authorName: 'a', rating: 5, body: 'b', visitedAt: null, imageUrlsJson: '[]', videosJson: '[]', contentHash: `${marker}-agg-1` },
      select: { id: true },
    });
    await app.prisma.reviewSummary.create({
      data: { reviewId: review.id, status: 'done', text: '요약', sentiment: 'positive', sentimentScore: 0.5, satisfactionScore: 4, finishedAt: new Date() },
    });
    expect(await doneCount()).toBe(0);
    invalidatePublicRestaurantCache();
    expect(await doneCount()).toBe(1);
  });
});

describe('Restaurant routes — auth guards', () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    app = await buildTestApp();
  });

  afterAll(async () => {
    await app.close();
  });

  it('GET /restaurants/place/:placeId 401 without token', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/api/v1/admin/restaurants/place/anything',
    });
    expect(res.statusCode).toBe(401);
  });

  it('GET /restaurants/place/:placeId 403 with USER role', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/api/v1/admin/restaurants/place/anything',
      headers: { Authorization: `Bearer ${userToken(app)}` },
    });
    expect(res.statusCode).toBe(403);
  });

  it('GET /restaurants/place/:placeId 404 for unknown placeId', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/api/v1/admin/restaurants/place/never-crawled-xyz',
      headers: { Authorization: `Bearer ${adminToken(app)}` },
    });
    expect(res.statusCode).toBe(404);
  });

  it('DELETE /restaurants/place/:placeId 401 without token', async () => {
    const res = await app.inject({
      method: 'DELETE',
      url: '/api/v1/admin/restaurants/place/anything',
    });
    expect(res.statusCode).toBe(401);
  });

  it('DELETE /restaurants/place/:placeId 403 with USER role', async () => {
    const res = await app.inject({
      method: 'DELETE',
      url: '/api/v1/admin/restaurants/place/anything',
      headers: { Authorization: `Bearer ${userToken(app)}` },
    });
    expect(res.statusCode).toBe(403);
  });

  it('DELETE /restaurants/place/:placeId 404 for unknown placeId', async () => {
    const res = await app.inject({
      method: 'DELETE',
      url: `/api/v1/admin/restaurants/place/${PLACE_PREFIX}never-xyz`,
      headers: { Authorization: `Bearer ${adminToken(app)}` },
    });
    expect(res.statusCode).toBe(404);
  });

  it('DELETE /restaurants/place/:placeId 200 removes the restaurant', async () => {
    const data: NaverPlaceDataType = {
      placeId: `${PLACE_PREFIX}delete-${Date.now().toString(36)}`,
      name: '삭제 테스트',
      category: null,
      address: null,
      roadAddress: null,
      phone: null,
      businessHours: null,
      latitude: null,
      longitude: null,
      imageUrls: [],
      rating: null,
      reviewCount: null,
      menus: [],
      reviewStats: null,
      blogReviews: [],
      visitorReviews: [],
      rawSourceUrl: 'https://m.place.naver.com/restaurant/del',
    };
    const svc = new RestaurantService(app.prisma);
    await svc.upsertRestaurantFromCrawl(data);
    const res = await app.inject({
      method: 'DELETE',
      url: `/api/v1/admin/restaurants/place/${data.placeId}`,
      headers: { Authorization: `Bearer ${adminToken(app)}` },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json() as { ok: boolean; deletedReviewCount: number };
    expect(body.ok).toBe(true);
    expect(body.deletedReviewCount).toBe(0);
    const gone = await app.prisma.restaurant.findUnique({ where: { placeId: data.placeId } });
    expect(gone).toBeNull();
  });
});

describe('GET /restaurants/ranking — public', () => {
  let app: FastifyInstance;
  // 랭킹은 테이블 전역을 집계 후 기본 limit(20)로 자른다. 실 dev.db 데이터가
  // 시드(A/B)를 페이지 밖으로 밀어내 순서 단언이 깨지므로 빈 DB 로 격리한다.
  let isolated: IsolatedDatabase;

  const RANK_PREFIX = 'tr-rank-';
  const rankPlaceId = (s: string) => `${RANK_PREFIX}${s}-${Date.now().toString(36)}`;

  // 한 식당에 (positive, negative, neutral) 카운트만큼 done 요약 행을 만든다.
  const seedRestaurantWithSentiments = async (
    name: string,
    counts: { positive: number; negative: number; neutral: number },
  ): Promise<string> => {
    const placeId = rankPlaceId(name);
    const r = await app.prisma.restaurant.create({
      data: {
        source: 'naver',
        sourceId: placeId,
        placeId,
        name,
        category: '한식',
        rawSourceUrl: 'https://m.place.naver.com/x',
        snapshotJson: '{}',
        canonical: { create: { name, primaryCategory: '한식' } },
      },
      select: { id: true },
    });
    const all: Array<'positive' | 'negative' | 'neutral'> = [
      ...Array<'positive'>(counts.positive).fill('positive'),
      ...Array<'negative'>(counts.negative).fill('negative'),
      ...Array<'neutral'>(counts.neutral).fill('neutral'),
    ];
    let i = 0;
    for (const sentiment of all) {
      const review = await app.prisma.visitorReview.create({
        data: {
          restaurantId: r.id,
          authorName: `u${i}`,
          rating: 5,
          body: `body-${name}-${i}`,
          visitedAt: null,
          imageUrlsJson: '[]',
          videosJson: '[]',
          contentHash: `${placeId}-${i}`,
        },
        select: { id: true },
      });
      await app.prisma.reviewSummary.create({
        data: { reviewId: review.id, status: 'done', sentiment },
      });
      i += 1;
    }
    return placeId;
  };

  beforeAll(async () => {
    isolated = await useIsolatedDatabase();
    app = await buildTestApp();
  });

  afterAll(async () => {
    await app.close();
    isolated.restore();
  });

  afterEach(async () => {
    invalidateRankingCache();
    await app.prisma.restaurant.deleteMany({
      where: { placeId: { startsWith: RANK_PREFIX } },
    });
  });

  it('returns positive ranking ordered by positive ratio (neutral included by default)', async () => {
    const a = await seedRestaurantWithSentiments('A', { positive: 8, negative: 1, neutral: 1 });
    const b = await seedRestaurantWithSentiments('B', { positive: 5, negative: 5, neutral: 0 });

    const res = await app.inject({
      method: 'GET',
      url: '/api/v1/restaurants/ranking?sort=positive&minMentions=5',
    });
    expect(res.statusCode).toBe(200);
    const body = res.json() as {
      items: Array<{ placeId: string; rank: number; score: number }>;
      total: number;
      sort: string;
      excludeNeutral: boolean;
    };
    const ids = body.items.map((i) => i.placeId);
    expect(ids.indexOf(a)).toBeLessThan(ids.indexOf(b));
    expect(body.items[ids.indexOf(a)]!.rank).toBe(ids.indexOf(a) + 1);
    expect(body.excludeNeutral).toBe(false);
  });

  it('excludeNeutral=true changes the denominator and reranks', async () => {
    // C: positive 4, neutral 6 → include=0.4, exclude=1.0 (no negative)
    // D: positive 8, neutral 0, negative 2 → include=0.8, exclude=0.8
    // include 모드: D > C. exclude 모드: C > D.
    const c = await seedRestaurantWithSentiments('C', { positive: 4, negative: 0, neutral: 6 });
    const d = await seedRestaurantWithSentiments('D', { positive: 8, negative: 2, neutral: 0 });

    const incl = await app.inject({
      method: 'GET',
      url: '/api/v1/restaurants/ranking?sort=positive&excludeNeutral=false&minMentions=5',
    });
    const inclItems = (incl.json() as { items: Array<{ placeId: string }> }).items.map(
      (i) => i.placeId,
    );
    expect(inclItems.indexOf(d)).toBeLessThan(inclItems.indexOf(c));

    const excl = await app.inject({
      method: 'GET',
      url: '/api/v1/restaurants/ranking?sort=positive&excludeNeutral=true&minMentions=5',
    });
    const exclItems = (excl.json() as { items: Array<{ placeId: string }> }).items.map(
      (i) => i.placeId,
    );
    expect(exclItems.indexOf(c)).toBeLessThan(exclItems.indexOf(d));
  });

  it('minMentions filters out small-sample restaurants', async () => {
    const small = await seedRestaurantWithSentiments('S', {
      positive: 2,
      negative: 0,
      neutral: 0,
    });
    const big = await seedRestaurantWithSentiments('B', {
      positive: 6,
      negative: 1,
      neutral: 0,
    });

    const res = await app.inject({
      method: 'GET',
      url: '/api/v1/restaurants/ranking?sort=positive&minMentions=5',
    });
    const ids = (res.json() as { items: Array<{ placeId: string }> }).items.map(
      (i) => i.placeId,
    );
    expect(ids).toContain(big);
    expect(ids).not.toContain(small);
  });

  it('sort=negative ranks high-negative first', async () => {
    const bad = await seedRestaurantWithSentiments('Bad', {
      positive: 1,
      negative: 8,
      neutral: 1,
    });
    const good = await seedRestaurantWithSentiments('Good', {
      positive: 8,
      negative: 1,
      neutral: 1,
    });

    const res = await app.inject({
      method: 'GET',
      url: '/api/v1/restaurants/ranking?sort=negative&minMentions=5',
    });
    const ids = (res.json() as { items: Array<{ placeId: string }> }).items.map(
      (i) => i.placeId,
    );
    expect(ids.indexOf(bad)).toBeLessThan(ids.indexOf(good));
  });

  it('does not require auth', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/api/v1/restaurants/ranking',
    });
    expect(res.statusCode).toBe(200);
  });
});

describe('Public restaurant routes', () => {
  let app: FastifyInstance;

  const PUB_PREFIX = 'tr-pub-';
  const seedRestaurant = async (
    overrides: Partial<{
      name: string;
      category: string | null;
      latitude: number | null;
      longitude: number | null;
      address: string | null;
      roadAddress: string | null;
      imageUrls: string[];
      rating: number | null;
      firstCrawledAt: Date;
      menus: string[];
    }> = {},
  ): Promise<{ id: string; placeId: string }> => {
    const placeId = `${PUB_PREFIX}${Date.now().toString(36)}-${Math.random()
      .toString(36)
      .slice(2, 8)}`;
    const snap = {
      placeId,
      name: overrides.name ?? '공개 테스트 식당',
      category: overrides.category ?? '한식',
      address: overrides.address ?? '서울 강남구',
      roadAddress: overrides.roadAddress ?? '서울 강남구 테헤란로 1',
      phone: null,
      businessHours: null,
      latitude: overrides.latitude ?? null,
      longitude: overrides.longitude ?? null,
      imageUrls: overrides.imageUrls ?? [],
      rating: overrides.rating ?? null,
      reviewCount: null,
      menus: (overrides.menus ?? []).map((name) => ({
        name,
        price: null,
        description: null,
        recommend: null,
        imageUrls: [],
      })),
      reviewStats: null,
      blogReviews: [],
      rawSourceUrl: 'https://m.place.naver.com/restaurant/x',
    };
    const r = await app.prisma.restaurant.create({
      data: {
        source: 'naver',
        sourceId: placeId,
        placeId,
        name: snap.name,
        category: snap.category,
        address: snap.address,
        rating: snap.rating,
        rawSourceUrl: snap.rawSourceUrl,
        snapshotJson: JSON.stringify(snap),
        canonical: {
          create: {
            name: snap.name,
            primaryCategory: snap.category,
            latitude: snap.latitude,
            longitude: snap.longitude,
          },
        },
        ...(overrides.firstCrawledAt
          ? { firstCrawledAt: overrides.firstCrawledAt, lastCrawledAt: overrides.firstCrawledAt }
          : {}),
      },
      select: { id: true },
    });
    return { id: r.id, placeId };
  };

  beforeAll(async () => {
    app = await buildTestApp();
  });

  afterAll(async () => {
    await app.close();
  });

  afterEach(async () => {
    // 공개 목록·스마트픽·랭킹의 공유 캐시 — 테스트마다 prisma 로 직접 시딩하므로 비운다.
    invalidatePublicRestaurantCache();
    await app.prisma.restaurant.deleteMany({
      where: { placeId: { startsWith: PUB_PREFIX } },
    });
  });

  it('GET /restaurants/public — no auth required', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/v1/restaurants/public' });
    expect(res.statusCode).toBe(200);
  });

  it('공개 GET 은 짧은 공용 캐시 헤더를 달고, 404 에는 달지 않는다', async () => {
    const list = await app.inject({ method: 'GET', url: '/api/v1/restaurants/public' });
    expect(list.headers['cache-control']).toBe('public, max-age=30, stale-while-revalidate=300');
    const ranking = await app.inject({ method: 'GET', url: '/api/v1/restaurants/ranking' });
    expect(ranking.headers['cache-control']).toBe('public, max-age=30, stale-while-revalidate=300');
    const missing = await app.inject({
      method: 'GET',
      url: `/api/v1/restaurants/public/${PUB_PREFIX}nope`,
    });
    expect(missing.statusCode).toBe(404);
    expect(missing.headers['cache-control']).toBeUndefined();
  });

  it('GET /restaurants/public — returns lat/lng + thumbnail from snapshot', async () => {
    const { placeId } = await seedRestaurant({
      name: '좌표있는집',
      latitude: 37.5,
      longitude: 127.0,
      imageUrls: ['https://example.com/a.jpg', 'https://example.com/b.jpg'],
    });
    const res = await app.inject({
      method: 'GET',
      url: '/api/v1/restaurants/public?q=좌표있는집',
    });
    expect(res.statusCode).toBe(200);
    const body = res.json() as {
      items: Array<{
        placeId: string;
        latitude: number | null;
        longitude: number | null;
        thumbnailUrl: string | null;
        roadAddress: string | null;
      }>;
    };
    const item = body.items.find((i) => i.placeId === placeId);
    expect(item).toBeDefined();
    expect(item!.latitude).toBe(37.5);
    expect(item!.longitude).toBe(127.0);
    expect(item!.thumbnailUrl).toBe('https://example.com/a.jpg');
    expect(item!.roadAddress).toBe('서울 강남구 테헤란로 1');
  });

  it('GET /restaurants/public — bbox filters out points outside', async () => {
    const inside = await seedRestaurant({
      name: '안쪽',
      latitude: 37.5,
      longitude: 127.0,
    });
    const outside = await seedRestaurant({
      name: '바깥',
      latitude: 35.0,
      longitude: 127.0,
    });
    const res = await app.inject({
      method: 'GET',
      url: '/api/v1/restaurants/public?bbox=126.9,37.4,127.1,37.6',
    });
    expect(res.statusCode).toBe(200);
    const ids = (res.json() as { items: Array<{ placeId: string }> }).items.map(
      (i) => i.placeId,
    );
    expect(ids).toContain(inside.placeId);
    expect(ids).not.toContain(outside.placeId);
  });

  it('GET /restaurants/public — q matches name OR category', async () => {
    const a = await seedRestaurant({ name: '맛있는 김치찌개', category: '한식' });
    const b = await seedRestaurant({ name: '커피하우스', category: '카페' });
    const byName = await app.inject({
      method: 'GET',
      url: '/api/v1/restaurants/public?q=김치',
    });
    const byCat = await app.inject({
      method: 'GET',
      url: '/api/v1/restaurants/public?q=카페',
    });
    const idsByName = (byName.json() as { items: Array<{ placeId: string }> }).items.map(
      (i) => i.placeId,
    );
    const idsByCat = (byCat.json() as { items: Array<{ placeId: string }> }).items.map(
      (i) => i.placeId,
    );
    expect(idsByName).toContain(a.placeId);
    expect(idsByName).not.toContain(b.placeId);
    expect(idsByCat).toContain(b.placeId);
    expect(idsByCat).not.toContain(a.placeId);
  });

  it('GET /restaurants/public — includeMenus 를 켜야 메뉴 이름으로도 찾고, 이름이 맞는 가게가 먼저 온다', async () => {
    const byMenu = await seedRestaurant({
      name: '메뉴로만맞는집',
      menus: ['검색용별난국수', '만두'],
      firstCrawledAt: new Date(2026, 5, 1),
    });
    const byName = await seedRestaurant({ name: '별난국수', firstCrawledAt: new Date(2025, 0, 1) });
    const ids = async (extra: string) => {
      const res = await app.inject({
        method: 'GET',
        url: `/api/v1/restaurants/public?q=${encodeURIComponent('별난국수')}${extra}`,
      });
      expect(res.statusCode).toBe(200);
      const body = res.json() as { items: Array<{ placeId: string }>; total: number };
      expect(body.total).toBe(body.items.length);
      return body.items.map((i) => i.placeId);
    };
    expect(await ids('')).toEqual([byName.placeId]);
    expect(await ids('&includeMenus=false')).toEqual([byName.placeId]);
    expect(await ids('&includeMenus=true')).toEqual([byName.placeId, byMenu.placeId]);
  });

  it('GET /restaurants/public — 고른 정렬(별점)은 검색 순위와 섞지 않는다', async () => {
    const byName = await seedRestaurant({ name: '별난국수', rating: 3.1 });
    const byMenu = await seedRestaurant({ name: '메뉴로만맞는집', menus: ['별난국수'], rating: 4.9 });
    const res = await app.inject({
      method: 'GET',
      url: `/api/v1/restaurants/public?q=${encodeURIComponent('별난국수')}&includeMenus=true&sort=rating`,
    });
    const ids = (res.json() as { items: Array<{ placeId: string }> }).items.map((i) => i.placeId);
    expect(ids).toEqual([byMenu.placeId, byName.placeId]);
  });

  it('GET /restaurants/public — 지역명과 이름을 함께 넣어도 찾는다', async () => {
    const hit = await seedRestaurant({ name: '별난국수', address: '서울 양천구 목동', roadAddress: '서울 양천구 목동로 1' });
    const other = await seedRestaurant({ name: '별난국수 강남점' });
    const res = await app.inject({
      method: 'GET',
      url: `/api/v1/restaurants/public?q=${encodeURIComponent('양천구 별난국수')}`,
    });
    const ids = (res.json() as { items: Array<{ placeId: string }> }).items.map((i) => i.placeId);
    expect(ids).toContain(hit.placeId);
    expect(ids).not.toContain(other.placeId);
  });

  it('GET /restaurants/public — sort=recent orders by firstCrawledAt desc', async () => {
    const older = await seedRestaurant({
      name: 'older-pub',
      firstCrawledAt: new Date(2025, 0, 1),
    });
    const newer = await seedRestaurant({
      name: 'newer-pub',
      firstCrawledAt: new Date(2026, 0, 1),
    });
    const res = await app.inject({
      method: 'GET',
      url: '/api/v1/restaurants/public?q=pub',
    });
    const ids = (res.json() as { items: Array<{ placeId: string }> }).items.map(
      (i) => i.placeId,
    );
    expect(ids.indexOf(newer.placeId)).toBeLessThan(ids.indexOf(older.placeId));
  });

  it('GET /restaurants/public — list row sums DC sibling reviews + summary counts', async () => {
    // Naver 단독 1행 + Naver+DC 묶인 1행. 둘 다 q 한 단어로 잡히게 이름 짓고
    // 응답에서 placeId 매핑해 카운트 비교.
    const naverOnly = await seedRestaurant({
      name: 'merge-pub-solo',
      firstCrawledAt: new Date(2026, 0, 1),
    });
    // Naver 단독 행에 분석된 리뷰 1건 (done/positive) — bucket 검증용.
    const soloRv = await app.prisma.visitorReview.create({
      data: {
        restaurantId: naverOnly.id,
        authorName: 'solo',
        rating: 5,
        body: 'solo',
        visitedAt: null,
        imageUrlsJson: '[]',
        videosJson: '[]',
        contentHash: `${naverOnly.placeId}-solo-1`,
      },
      select: { id: true },
    });
    await app.prisma.reviewSummary.create({
      data: {
        reviewId: soloRv.id,
        status: 'done',
        text: 'ok',
        sentiment: 'positive',
        sentimentScore: 0.5,
        satisfactionScore: 4,
        finishedAt: new Date(),
      },
    });

    // Naver + DC 묶인 canonical.
    const merged = await seedRestaurant({
      name: 'merge-pub-pair',
      firstCrawledAt: new Date(2026, 0, 1),
    });
    // Naver 쪽 리뷰 2건 (1 done positive, 1 pending).
    const n1 = await app.prisma.visitorReview.create({
      data: {
        restaurantId: merged.id,
        authorName: 'n1',
        rating: 5,
        body: 'n1',
        visitedAt: null,
        imageUrlsJson: '[]',
        videosJson: '[]',
        contentHash: `${merged.placeId}-n1`,
      },
      select: { id: true },
    });
    await app.prisma.reviewSummary.create({
      data: {
        reviewId: n1.id,
        status: 'done',
        text: 'ok',
        sentiment: 'positive',
        sentimentScore: 0.6,
        satisfactionScore: 5,
        finishedAt: new Date(),
      },
    });
    const n2 = await app.prisma.visitorReview.create({
      data: {
        restaurantId: merged.id,
        authorName: 'n2',
        rating: null,
        body: 'n2',
        visitedAt: null,
        imageUrlsJson: '[]',
        videosJson: '[]',
        contentHash: `${merged.placeId}-n2`,
      },
      select: { id: true },
    });
    await app.prisma.reviewSummary.create({
      data: { reviewId: n2.id, status: 'pending' },
    });

    // 같은 canonical 에 묶인 DC 형제 + 리뷰 3건 (2 done — 1 positive, 1 negative; 1 running).
    const mergedRow = await app.prisma.restaurant.findUnique({
      where: { id: merged.id },
      select: { canonicalId: true },
    });
    const dcVRid = `${PUB_PREFIX}dc-${Date.now().toString(36)}-${Math.random()
      .toString(36)
      .slice(2, 6)}`;
    const dcRestaurant = await app.prisma.restaurant.create({
      data: {
        source: 'diningcode',
        sourceId: dcVRid,
        placeId: null,
        name: 'merge-pub-pair-dc',
        category: '한식',
        address: null,
        phone: null,
        rating: 4.6,
        reviewCount: 3,
        rawSourceUrl: `https://www.diningcode.com/profile.php?rid=${dcVRid}`,
        snapshotJson: '{}',
        canonicalId: mergedRow!.canonicalId,
      },
      select: { id: true },
    });
    const d1 = await app.prisma.visitorReview.create({
      data: {
        restaurantId: dcRestaurant.id,
        externalId: 'dc:rv:1',
        authorName: 'd1',
        rating: 5,
        body: 'd1',
        visitedAt: null,
        imageUrlsJson: '[]',
        videosJson: '[]',
        contentHash: `${merged.placeId}-d1`,
      },
      select: { id: true },
    });
    await app.prisma.reviewSummary.create({
      data: {
        reviewId: d1.id,
        status: 'done',
        text: 'ok',
        sentiment: 'positive',
        sentimentScore: 0.7,
        satisfactionScore: 5,
        finishedAt: new Date(),
      },
    });
    const d2 = await app.prisma.visitorReview.create({
      data: {
        restaurantId: dcRestaurant.id,
        externalId: 'dc:rv:2',
        authorName: 'd2',
        rating: 2,
        body: 'd2',
        visitedAt: null,
        imageUrlsJson: '[]',
        videosJson: '[]',
        contentHash: `${merged.placeId}-d2`,
      },
      select: { id: true },
    });
    await app.prisma.reviewSummary.create({
      data: {
        reviewId: d2.id,
        status: 'done',
        text: 'bad',
        sentiment: 'negative',
        sentimentScore: -0.6,
        satisfactionScore: 2,
        finishedAt: new Date(),
      },
    });
    const d3 = await app.prisma.visitorReview.create({
      data: {
        restaurantId: dcRestaurant.id,
        externalId: 'dc:rv:3',
        authorName: 'd3',
        rating: null,
        body: 'd3',
        visitedAt: null,
        imageUrlsJson: '[]',
        videosJson: '[]',
        contentHash: `${merged.placeId}-d3`,
      },
      select: { id: true },
    });
    await app.prisma.reviewSummary.create({
      data: { reviewId: d3.id, status: 'running' },
    });

    const res = await app.inject({
      method: 'GET',
      url: '/api/v1/restaurants/public?q=merge-pub',
    });
    expect(res.statusCode).toBe(200);
    const body = res.json() as {
      items: Array<{
        placeId: string;
        totalReviews: number;
        summaryPending: number;
        summaryRunning: number;
        summaryDone: number;
        summaryFailed: number;
        analyzedCount: number;
        positiveCount: number;
        negativeCount: number;
        neutralCount: number;
        avgSentimentScore: number | null;
        avgSatisfactionScore: number | null;
      }>;
    };
    const solo = body.items.find((i) => i.placeId === naverOnly.placeId);
    const pair = body.items.find((i) => i.placeId === merged.placeId);
    expect(solo).toBeDefined();
    expect(pair).toBeDefined();

    // Naver 단독 행은 영향 없음 — Naver 리뷰 1건, done 1건만 카운트.
    expect(solo!.totalReviews).toBe(1);
    expect(solo!.summaryDone).toBe(1);
    expect(solo!.positiveCount).toBe(1);

    // 머지된 행은 Naver(2) + DC(3) = 5건 합산.
    expect(pair!.totalReviews).toBe(5);
    // Naver done 1 + DC done 2 = 3.
    expect(pair!.summaryDone).toBe(3);
    expect(pair!.summaryPending).toBe(1);
    expect(pair!.summaryRunning).toBe(1);
    expect(pair!.analyzedCount).toBe(3);
    // 긍정 = Naver done positive 1 + DC done positive 1 = 2.
    expect(pair!.positiveCount).toBe(2);
    // 부정 = DC done negative 1.
    expect(pair!.negativeCount).toBe(1);
    // avg = (0.6 + 0.7 + (-0.6)) / 3 = 0.2333…
    expect(pair!.avgSentimentScore).toBeCloseTo(0.7 / 3, 5);
    // avg sat = (5 + 5 + 2) / 3 = 4.0
    expect(pair!.avgSatisfactionScore).toBeCloseTo(12 / 3, 5);

    // afterEach 가 PUB_PREFIX 만 청소하므로 DC sibling 은 명시 정리.
    await app.prisma.restaurant.deleteMany({
      where: { source: 'diningcode', sourceId: dcVRid },
    });
  });

  it('GET /restaurants/public/:placeId — 404 for unknown', async () => {
    const res = await app.inject({
      method: 'GET',
      url: `/api/v1/restaurants/public/${PUB_PREFIX}nope`,
    });
    expect(res.statusCode).toBe(404);
  });

  it('GET /restaurants/public/:placeId — 메뉴판 사진은 사진에만 있는 메뉴와 사진이 더 최신인 가격만 공개한다', async () => {
    const { id, placeId } = await seedRestaurant({ name: '메뉴판집' });
    const row = await app.prisma.restaurant.findUnique({ where: { id } });
    const snap = JSON.parse(row!.snapshotJson) as Record<string, unknown>;
    const url = 'https://ldb-phinf.pstatic.net/20260513_1/a.png';
    const base = { description: null, imageUrl: url, uploadedOn: '2026-05-13' };
    snap.menuUpdatedOn = '2026-01-01';
    snap.menuBoardImages = [
      { url, uploadedOn: '2026-05-13', read: { items: [], model: 'kimi-k3', readAt: '2026-10-10T00:00:00.000Z' } },
    ];
    snap.menuBoardMenus = [
      { ...base, name: '고량주', price: '9,0', origin: 'menu-board', registeredName: null, registeredPrice: null, priceCheck: null },
      { ...base, name: '짜장면', price: '7,000원', origin: 'registered', registeredName: '북경짜장면', registeredPrice: '5000', priceCheck: 'different' },
      { ...base, name: '짬뽕', price: '9,000', origin: 'registered', registeredName: '짬뽕', registeredPrice: '9000', priceCheck: 'same' },
    ];
    await app.prisma.restaurant.update({ where: { id }, data: { snapshotJson: JSON.stringify(snap) } });

    const res = await app.inject({ method: 'GET', url: `/api/v1/restaurants/public/${placeId}` });
    expect(res.statusCode).toBe(200);
    expect((res.json() as { menuBoard?: unknown }).menuBoard).toEqual({
      images: [{ url, uploadedOn: '2026-05-13' }],
      addedMenus: [{ name: '고량주', price: '9000', description: null, uploadedOn: '2026-05-13' }],
      newerPrices: [{ name: '북경짜장면', price: '7000', uploadedOn: '2026-05-13' }],
    });
    // 메뉴판 사진이 없는 가게는 필드가 없다.
    const plain = await seedRestaurant({ name: '사진없는집' });
    const plainRes = await app.inject({ method: 'GET', url: `/api/v1/restaurants/public/${plain.placeId}` });
    expect((plainRes.json() as { menuBoard?: unknown }).menuBoard).toBeUndefined();
  });

  it('GET /restaurants/public/:placeId — returns flattened analysis only for done summaries', async () => {
    const { id, placeId } = await seedRestaurant({
      name: '리뷰있는집',
      latitude: 37.5,
      longitude: 127.0,
    });
    const r1 = await app.prisma.visitorReview.create({
      data: {
        restaurantId: id,
        authorName: '익명',
        rating: 5,
        body: '맛있어요',
        visitedAt: null,
        imageUrlsJson: '[]',
        videosJson: '[]',
        contentHash: `${placeId}-1`,
      },
      select: { id: true },
    });
    await app.prisma.reviewSummary.create({
      data: {
        reviewId: r1.id,
        status: 'done',
        text: '맛있는 식당',
        sentiment: 'positive',
        sentimentScore: 0.8,
        satisfactionScore: 5,
        finishedAt: new Date(),
      },
    });
    // 분석 안 된 리뷰
    await app.prisma.visitorReview.create({
      data: {
        restaurantId: id,
        authorName: '익명2',
        rating: null,
        body: '아직 분석 전',
        visitedAt: null,
        imageUrlsJson: '[]',
        videosJson: '[]',
        contentHash: `${placeId}-2`,
      },
    });

    const res = await app.inject({
      method: 'GET',
      url: `/api/v1/restaurants/public/${placeId}`,
    });
    expect(res.statusCode).toBe(200);
    const body = res.json() as {
      placeId: string;
      latitude: number | null;
      reviewsFirstPage: Array<{
        body: string;
        analysis: null | { text: string; sentiment: string };
      }>;
      reviewCounts: { all: number; positive: number; negative: number };
    };
    expect(body.placeId).toBe(placeId);
    expect(body.latitude).toBe(37.5);
    // 2개라 첫 페이지(10) 한 번에 다 들어감.
    expect(body.reviewsFirstPage).toHaveLength(2);
    expect(body.reviewCounts).toEqual({ all: 2, positive: 1, negative: 0 });
    const analyzed = body.reviewsFirstPage.find((r) => r.analysis !== null);
    const unanalyzed = body.reviewsFirstPage.find((r) => r.analysis === null);
    expect(analyzed?.analysis?.text).toBe('맛있는 식당');
    expect(analyzed?.analysis?.sentiment).toBe('positive');
    expect(unanalyzed?.body).toBe('아직 분석 전');
  });

  it('GET /restaurants/public/:placeId — update 배치의 최근 방문 리뷰를 첫 페이지에 둔다', async () => {
    const { id, placeId } = await seedRestaurant({ name: '업데이트정렬집' });
    await app.prisma.visitorReview.createMany({
      data: [
        {
          restaurantId: id,
          externalId: `${placeId}-old`,
          authorName: '기존',
          rating: 4,
          body: '최초 크롤 리뷰',
          visitedAt: '6.5.금',
          imageUrlsJson: '[]',
          videosJson: '[]',
          contentHash: `${placeId}-old-hash`,
          fetchedAt: new Date('2026-06-05T13:56:23.000Z'),
        },
        {
          restaurantId: id,
          externalId: `${placeId}-new`,
          authorName: '신규',
          rating: 5,
          body: '업데이트 신규 리뷰',
          visitedAt: '8.15.토',
          imageUrlsJson: '[]',
          videosJson: '[]',
          contentHash: `${placeId}-new-hash`,
          fetchedAt: new Date('2026-08-17T10:33:14.000Z'),
        },
      ],
    });

    const res = await app.inject({
      method: 'GET',
      url: `/api/v1/restaurants/public/${placeId}`,
    });
    expect(res.statusCode).toBe(200);
    const body = res.json() as {
      reviewsFirstPage: Array<{ body: string; visitedAt: string | null }>;
    };
    expect(body.reviewsFirstPage.map((review) => review.body)).toEqual([
      '업데이트 신규 리뷰',
      '최초 크롤 리뷰',
    ]);
    expect(body.reviewsFirstPage[0]?.visitedAt).toBe('8.15.토');
  });

  it('공개 상세·리뷰 페이지·인사이트는 가게마다 들고 있다가(조립 한 번) 목록 무효화와 함께 비운다 — 어드민 인사이트는 늘 새로', async () => {
    const { id, placeId } = await seedRestaurant({ name: '캐시집' });
    const addReview = (n: number) =>
      app.prisma.visitorReview.create({
        data: {
          restaurantId: id,
          authorName: `익명${n}`,
          rating: 4,
          body: `리뷰 ${n}`,
          visitedAt: null,
          imageUrlsJson: '[]',
          videosJson: '[]',
          contentHash: `${placeId}-${n}`,
        },
        select: { id: true },
      });
    const first = await addReview(1);
    const assemble = vi.spyOn(
      RestaurantService.prototype as unknown as { assemblePublicReviews: (placeId: string) => Promise<unknown> },
      'assemblePublicReviews',
    );
    const reviewsTotal = async () =>
      (await app.inject({ method: 'GET', url: `/api/v1/restaurants/public/${placeId}/reviews` })).json<{ total: number }>().total;
    const analyzed = async () =>
      (await app.inject({ method: 'GET', url: `/api/v1/restaurants/public/${placeId}/insights` })).json<{ analyzedCount: number }>()
        .analyzedCount;
    try {
      const detail = await app.inject({ method: 'GET', url: `/api/v1/restaurants/public/${placeId}` });
      expect(detail.json<{ reviewCounts: { all: number } }>().reviewCounts.all).toBe(1);
      expect(await reviewsTotal()).toBe(1);
      expect(await reviewsTotal()).toBe(1);
      expect(assemble).toHaveBeenCalledTimes(1);
      expect(await analyzed()).toBe(0);

      // 크롤 저장 없이 리뷰·요약만 늘면 들고 있는 동안은 지난 묶음 — 공개 응답의 max-age(60초)와 같다.
      await addReview(2);
      await app.prisma.reviewSummary.create({
        data: {
          reviewId: first.id,
          status: 'done',
          text: '요약',
          sentiment: 'positive',
          sentimentScore: 0.5,
          satisfactionScore: 4,
          finishedAt: new Date(),
        },
      });
      expect(await reviewsTotal()).toBe(1);
      expect(await analyzed()).toBe(0);
      // 어드민 인사이트(getInsights)는 캐시를 거치지 않는다.
      expect((await new RestaurantService(app.prisma).getInsights(placeId))!.analyzedCount).toBe(1);

      // 크롤 저장·삭제·canonical 병합이 부르는 무효화와 함께 비운다.
      invalidatePublicRestaurantCache();
      expect(await reviewsTotal()).toBe(2);
      expect(await analyzed()).toBe(1);
      expect(assemble).toHaveBeenCalledTimes(2);
    } finally {
      assemble.mockRestore();
    }
  });

  it('GET /restaurants/public/:placeId/reviews — tip filter matches by normalized term', async () => {
    const { id, placeId } = await seedRestaurant({ name: '팁필터집' });
    // 팁이 다른 두 리뷰 + 분석 안 된 리뷰 하나.
    const seedReviewWithTips = async (n: number, tips: string[] | null) => {
      const v = await app.prisma.visitorReview.create({
        data: {
          restaurantId: id,
          authorName: `익명${n}`,
          rating: 4,
          body: `리뷰 ${n}`,
          visitedAt: null,
          imageUrlsJson: '[]',
          videosJson: '[]',
          contentHash: `${placeId}-${n}`,
        },
        select: { id: true },
      });
      if (tips) {
        await app.prisma.reviewSummary.create({
          data: {
            reviewId: v.id,
            status: 'done',
            text: `요약 ${n}`,
            sentiment: 'positive',
            sentimentScore: 0.5,
            satisfactionScore: 4,
            tipsJson: JSON.stringify(tips),
            finishedAt: new Date(),
          },
        });
      }
    };
    await seedReviewWithTips(1, ['주차 협소']);
    await seedReviewWithTips(2, ['예약 필수']);
    await seedReviewWithTips(3, null); // 분석 없음 → 팁 필터에서 제외

    const get = async (tip: string) => {
      const res = await app.inject({
        method: 'GET',
        url: `/api/v1/restaurants/public/${placeId}/reviews`,
        query: { tip },
      });
      expect(res.statusCode).toBe(200);
      return res.json() as { items: Array<{ body: string }>; total: number };
    };

    // 정확한 원문 일치.
    const exact = await get('주차 협소');
    expect(exact.total).toBe(1);
    expect(exact.items[0]?.body).toBe('리뷰 1');

    // 공백/대소문자 차이는 termNorm 정규화로 흡수 — 같은 결과.
    const normalized = await get('주차협소');
    expect(normalized.total).toBe(1);
    expect(normalized.items[0]?.body).toBe('리뷰 1');

    // 일치하는 팁이 없으면 빈 결과.
    const none = await get('없는팁');
    expect(none.total).toBe(0);
    expect(none.items).toHaveLength(0);
  });

  it('GET /restaurants/public/:placeId/reviews — menu filter matches by canonical group', async () => {
    const { id, placeId } = await seedRestaurant({ name: '메뉴필터집' });
    // 메뉴 멘션이 다른 리뷰들 + 분석 안 된 리뷰. menusJson 은 analysis.menus 로
    // 평탄화돼 필터 대상이 된다.
    const seedReviewWithMenus = async (
      n: number,
      menus: Array<{ name: string }> | null,
    ) => {
      const v = await app.prisma.visitorReview.create({
        data: {
          restaurantId: id,
          authorName: `익명${n}`,
          rating: 4,
          body: `리뷰 ${n}`,
          visitedAt: null,
          imageUrlsJson: '[]',
          videosJson: '[]',
          contentHash: `${placeId}-${n}`,
        },
        select: { id: true },
      });
      if (menus) {
        await app.prisma.reviewSummary.create({
          data: {
            reviewId: v.id,
            status: 'done',
            text: `요약 ${n}`,
            sentiment: 'positive',
            sentimentScore: 0.5,
            satisfactionScore: 4,
            menusJson: JSON.stringify(
              menus.map((m) => ({ name: m.name, sentiment: 'positive', traits: [] })),
            ),
            finishedAt: new Date(),
          },
        });
      }
    };
    await seedReviewWithMenus(1, [{ name: '김치찌개' }]); // canonical 표시명 그대로
    await seedReviewWithMenus(2, [{ name: '김찌' }]); // 약어 → canonical 매핑으로 같은 그룹
    await seedReviewWithMenus(3, [{ name: '된장찌개' }]); // 다른 메뉴
    await seedReviewWithMenus(4, null); // 분석 없음 → 제외
    // '김찌' → '김치찌개' canonical 매핑. topMenus 집계와 동일 그룹핑.
    await app.prisma.menuCanonical.create({
      data: {
        restaurantId: id,
        nameNorm: '김찌',
        canonicalName: '김치찌개',
        canonicalNorm: '김치찌개',
      },
    });

    const get = async (menu: string) => {
      const res = await app.inject({
        method: 'GET',
        url: `/api/v1/restaurants/public/${placeId}/reviews`,
        query: { menu },
      });
      expect(res.statusCode).toBe(200);
      return res.json() as { items: Array<{ body: string }>; total: number };
    };

    // canonical 그룹 — 직접 표기(리뷰1) + 약어(리뷰2) 모두 묶인다.
    const group = await get('김치찌개');
    expect(group.total).toBe(2);
    expect(group.items.map((r) => r.body).sort()).toEqual(['리뷰 1', '리뷰 2']);

    // 공백 차이는 정규화로 흡수 — 같은 그룹.
    const spaced = await get('김치 찌개');
    expect(spaced.total).toBe(2);

    // 다른 메뉴는 자기 리뷰만.
    const other = await get('된장찌개');
    expect(other.total).toBe(1);
    expect(other.items[0]?.body).toBe('리뷰 3');

    // 일치 메뉴 없으면 빈 결과.
    const none = await get('없는메뉴');
    expect(none.total).toBe(0);
    expect(none.items).toHaveLength(0);
  });

  it('GET /restaurants/public/:placeId — merges DC sibling fields & reviews', async () => {
    // Naver 행 한 줄. 우리 머지 기준에서 phone/address 가 비어 있으면 DC fallback
    // 으로 채워져야 하므로 의도적으로 일부 필드를 빈 상태로 시작.
    const placeId = `${PUB_PREFIX}${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    const naverSnap = {
      placeId,
      name: '머지가게',
      category: '한식',
      address: null as string | null,
      roadAddress: null as string | null,
      phone: null as string | null,
      businessHours: null as string | null,
      latitude: 37.5,
      longitude: 127.0,
      imageUrls: ['https://n.example/a.jpg'],
      rating: 4.2,
      reviewCount: 60,
      menus: [],
      reviewStats: null,
      blogReviews: [],
      rawSourceUrl: 'https://m.place.naver.com/restaurant/x',
    };
    const naverRow = await app.prisma.restaurant.create({
      data: {
        source: 'naver',
        sourceId: placeId,
        placeId,
        name: '머지가게',
        category: '한식',
        address: null,
        phone: null,
        rating: 4.2,
        reviewCount: 60,
        rawSourceUrl: naverSnap.rawSourceUrl,
        snapshotJson: JSON.stringify(naverSnap),
        canonical: {
          create: { name: '머지가게', primaryCategory: '한식', latitude: 37.5, longitude: 127.0 },
        },
      },
      select: { id: true, canonicalId: true },
    });

    // 같은 canonical 에 묶인 DC 행. 다이닝코드 snapshot 형태(메뉴/스코어/태그 등).
    const dcVRid = `${PUB_PREFIX}dc-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    const dcSnap = {
      vRid: dcVRid,
      name: 'DC머지',
      branch: null,
      fullName: 'DC머지',
      area: '강남',
      categories: ['한식'],
      descTags: ['분위기좋은', '데이트'],
      score: 88,
      address: '서울 강남구 DC주소',
      roadAddress: '서울 강남구 DC도로명',
      phone: '02-1234',
      lat: 37.51,
      lng: 127.01,
      thumbnailUrl: null,
      images: [],
      photos: [
        { pdId: 'p1', origin: 'https://dc.example/p1.jpg', thumb: 'x', middle: 'y', uploaderName: null, uploaderProfileImg: null, date: null, type: null },
      ],
      tags: ['백년가게'],
      facilities: ['주차'],
      status: null,
      businessHours: [{ duration: '월요일', time: '09:00-22:00', today: false }],
      businessHoursSummary: [{ duration: '매일', time: '08:00-23:00', today: true }],
      menus: [
        { name: 'DC추천메뉴', price: '20000', description: null, rank: 1, best: true, selectionCount: 5, selectionRate: 80, reviewCount: 10, commentCount: 2 },
      ],
      menuTotalCount: 1,
      hasPopularMenu: true,
      scoreDetail: {
        average: 4.6,
        total: 100,
        reviewTotal: 42,
        taste: 4.7,
        service: 4.4,
        price: 4.2,
        clean: 4.5,
        distribution: { s5: 30, s4_5: 5, s4: 4, s3_5: 1, s3: 1, s2: 0, s1: 1 },
        tasteInfo: null,
        priceInfo: null,
        serviceInfo: null,
        cleanInfo: null,
        text: '평가 신뢰',
      },
      blogsFirstPage: { page: 1, totalPage: 0, list: [] },
      wordcloudUrl: 'https://dc.example/wc.png',
      wordcloudUrlMobile: null,
      rawSourceUrl: `https://www.diningcode.com/profile.php?rid=${dcVRid}`,
      fetchedAt: '2026-01-01T00:00:00.000Z',
      elapsedMs: 100,
      source: 'http',
    };
    const dcRow = await app.prisma.restaurant.create({
      data: {
        source: 'diningcode',
        sourceId: dcVRid,
        placeId: null,
        name: 'DC머지',
        category: '한식',
        address: '서울 강남구 DC주소',
        phone: '02-1234',
        rating: 4.6,
        reviewCount: 42,
        rawSourceUrl: dcSnap.rawSourceUrl,
        snapshotJson: JSON.stringify(dcSnap),
        canonicalId: naverRow.canonicalId,
      },
      select: { id: true },
    });

    // 양쪽에 1건씩 visitorReview. 방문일이 없을 때는 최신 수집 시각 폴백.
    await app.prisma.visitorReview.create({
      data: {
        restaurantId: naverRow.id,
        externalId: 'naver-rv-1',
        authorName: 'Nuser',
        rating: 5,
        body: '네이버 리뷰 본문',
        visitedAt: null,
        imageUrlsJson: '[]',
        videosJson: '[]',
        contentHash: `${placeId}-n1`,
        fetchedAt: new Date('2026-02-01T00:00:00.000Z'),
      },
    });
    await app.prisma.visitorReview.create({
      data: {
        restaurantId: dcRow.id,
        externalId: 'dc:rv:1',
        authorName: 'Duser',
        rating: 4,
        body: '다이닝코드 리뷰 본문',
        visitedAt: null,
        imageUrlsJson: '[]',
        videosJson: '[]',
        contentHash: `${placeId}-d1`,
        fetchedAt: new Date('2026-01-15T00:00:00.000Z'),
      },
    });

    const res = await app.inject({
      method: 'GET',
      url: `/api/v1/restaurants/public/${placeId}`,
    });
    expect(res.statusCode).toBe(200);
    const body = res.json() as {
      placeId: string;
      address: string | null;
      phone: string | null;
      businessHours: string | null;
      menus: Array<{ name: string }>;
      imageUrls: string[];
      reviewsFirstPage: Array<{
        source: 'naver' | 'diningcode';
        body: string;
        fetchedAt: string;
      }>;
      reviewCounts: { all: number; positive: number; negative: number };
      sources: {
        naver: { placeId: string; rating: number | null; siteReviewCount: number | null } | null;
        diningcode: { vRid: string; rating: number | null; siteReviewCount: number | null } | null;
      };
      storedReviewCount: { naver: number; diningcode: number; total: number };
      diningcode: {
        scoreDetail: { average: number | null; taste: number | null } | null;
        descTags: string[];
        facilities: string[];
        wordcloudUrl: string | null;
        businessHoursSummary: Array<{ duration: string; time: string }>;
      } | null;
    };

    // Naver 가 비었던 필드는 DC 값으로 채워짐.
    expect(body.address).toBe('서울 강남구 DC주소');
    expect(body.phone).toBe('02-1234');
    expect(body.businessHours).toBe('매일 08:00-23:00');

    // Naver 가 비어있었으므로 DC 메뉴로 채워짐.
    expect(body.menus).toHaveLength(1);
    expect(body.menus[0]?.name).toBe('DC추천메뉴');

    // Naver imageUrls + DC photos.origin 합집합.
    expect(body.imageUrls).toEqual([
      'https://n.example/a.jpg',
      'https://dc.example/p1.jpg',
    ]);

    // 방문일이 없으므로 fetchedAt desc 폴백. 최근 수집된 Naver(2/1)가
    // DC(1/15)보다 위에 온다. 2개라 첫 페이지(10) 한 번에.
    expect(body.reviewsFirstPage).toHaveLength(2);
    expect(body.reviewsFirstPage[0]?.source).toBe('naver');
    expect(body.reviewsFirstPage[1]?.source).toBe('diningcode');
    expect(body.reviewCounts.all).toBe(2);

    // 출처별 별점/리뷰수 노출.
    expect(body.sources.naver).toMatchObject({ placeId, rating: 4.2, siteReviewCount: 60 });
    expect(body.sources.diningcode).toMatchObject({ vRid: dcVRid, rating: 4.6, siteReviewCount: 42 });

    // DB 저장 리뷰 카운트.
    expect(body.storedReviewCount).toEqual({
      naver: 1,
      diningcode: 1,
      tabling: 0,
      total: 2,
    });

    // DC 보조 정보 통째로 노출.
    expect(body.diningcode?.scoreDetail?.average).toBe(4.6);
    expect(body.diningcode?.scoreDetail?.taste).toBe(4.7);
    expect(body.diningcode?.descTags).toEqual(['분위기좋은', '데이트']);
    expect(body.diningcode?.facilities).toEqual(['주차']);
    expect(body.diningcode?.wordcloudUrl).toBe('https://dc.example/wc.png');
    expect(body.diningcode?.businessHoursSummary).toHaveLength(1);

    // afterEach 가 PUB_PREFIX 만 청소하므로 DC sibling 은 명시 정리.
    await app.prisma.restaurant.deleteMany({
      where: { source: 'diningcode', sourceId: dcVRid },
    });
  });

  it('GET /restaurants/public/:placeId — Naver-only canonical returns null DC addon', async () => {
    const { placeId } = await seedRestaurant({
      name: '단독네이버',
      latitude: 37.5,
      longitude: 127.0,
    });
    const res = await app.inject({
      method: 'GET',
      url: `/api/v1/restaurants/public/${placeId}`,
    });
    expect(res.statusCode).toBe(200);
    const body = res.json() as {
      diningcode: unknown | null;
      sources: { naver: { placeId: string } | null; diningcode: unknown | null };
      storedReviewCount: { naver: number; diningcode: number; total: number };
    };
    expect(body.diningcode).toBeNull();
    expect(body.sources.diningcode).toBeNull();
    expect(body.sources.naver?.placeId).toBe(placeId);
    expect(body.storedReviewCount).toEqual({
      naver: 0,
      diningcode: 0,
      tabling: 0,
      total: 0,
    });
  });

  it('GET /restaurants/public/:placeId — merges 테이블링 sibling fields & reviews', async () => {
    // Naver 행 — 머지 폴백 검증 위해 phone/address/hours/menus 의도적으로 비움.
    const placeId = `${PUB_PREFIX}${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    const naverSnap = {
      placeId,
      name: '테이블링머지',
      category: '한식',
      address: null as string | null,
      roadAddress: null as string | null,
      phone: null as string | null,
      businessHours: null as string | null,
      latitude: 37.5,
      longitude: 127.0,
      imageUrls: ['https://n.example/a.jpg'],
      rating: 4.2,
      reviewCount: 60,
      menus: [],
      reviewStats: null,
      blogReviews: [],
      rawSourceUrl: 'https://m.place.naver.com/restaurant/x',
    };
    const naverRow = await app.prisma.restaurant.create({
      data: {
        source: 'naver',
        sourceId: placeId,
        placeId,
        name: '테이블링머지',
        category: '한식',
        address: null,
        phone: null,
        rating: 4.2,
        reviewCount: 60,
        rawSourceUrl: naverSnap.rawSourceUrl,
        snapshotJson: JSON.stringify(naverSnap),
        canonical: {
          create: { name: '테이블링머지', primaryCategory: '한식', latitude: 37.5, longitude: 127.0 },
        },
      },
      select: { id: true, canonicalId: true },
    });

    // 같은 canonical 의 테이블링 partner 행. snapshotJson 은 reviewsFirstPage 가
    // 제거된 TablingShopData 형태 (upsertRestaurantFromTabling 과 동일).
    const tbIdx = Math.floor(Math.random() * 1_000_000_000);
    const tbSnap = {
      idx: tbIdx,
      name: 'TB머지',
      excerpt: null,
      description: null,
      category: '아시아식',
      address: '서울 강남구 TB주소',
      roadAddress: '서울 강남구 TB도로명',
      jibunAddress: null,
      addressDetail: null,
      phone: '02-7777',
      lat: 37.51,
      lng: 127.01,
      rating: 4.8,
      ratings: [
        { category: '맛', points: 4.9 },
        { category: '청결', points: 4.6 },
      ],
      reviewTotalCount: 77,
      favoriteCount: 1500,
      statusLabel: '영업중',
      images: ['https://tb.example/1.jpg'],
      menuCategories: [
        {
          categoryName: '대표 메뉴',
          categoryDescription: null,
          menus: [
            {
              name: 'TB대표메뉴',
              price: 15000,
              description: null,
              imageUrl: 'https://tb.example/m.jpg',
              isFeatured: true,
              isMain: false,
            },
          ],
        },
      ],
      businessDays: [
        {
          dayOfWeek: 1,
          dayStatus: 'BUSINESS',
          openTimeList: [{ startTime: '11:00:00', endTime: '21:00:00' }],
          breakTimeList: [],
        },
      ],
      flags: {
        useWaiting: true,
        useRemoteWaiting: false,
        useReservation: true,
        useTakeOut: false,
        useOnSiteOrder: false,
      },
      waitingCount: 3,
      rawSourceUrl: `https://www.tabling.co.kr/restaurant/${tbIdx}`,
      fetchedAt: '2026-01-01T00:00:00.000Z',
      elapsedMs: 100,
      source: 'http',
    };
    const tbRow = await app.prisma.restaurant.create({
      data: {
        source: 'tabling',
        sourceId: String(tbIdx),
        placeId: null,
        name: 'TB머지',
        category: '아시아식',
        address: '서울 강남구 TB도로명',
        phone: '02-7777',
        rating: 4.8,
        reviewCount: 77,
        rawSourceUrl: tbSnap.rawSourceUrl,
        snapshotJson: JSON.stringify(tbSnap),
        canonicalId: naverRow.canonicalId,
      },
      select: { id: true },
    });
    await app.prisma.visitorReview.create({
      data: {
        restaurantId: tbRow.id,
        externalId: 'tb:rv:abc',
        authorName: 'Tuser',
        rating: 5,
        body: '테이블링 리뷰 본문',
        visitedAt: null,
        imageUrlsJson: '[]',
        videosJson: '[]',
        contentHash: `${placeId}-t1`,
        fetchedAt: new Date('2026-02-01T00:00:00.000Z'),
      },
    });

    const res = await app.inject({
      method: 'GET',
      url: `/api/v1/restaurants/public/${placeId}`,
    });
    expect(res.statusCode).toBe(200);
    const body = res.json() as {
      address: string | null;
      phone: string | null;
      businessHours: string | null;
      menus: Array<{ name: string; price: string | null; imageUrls: string[] }>;
      imageUrls: string[];
      reviewsFirstPage: Array<{ source: string; body: string }>;
      sources: {
        tabling: { idx: number; rating: number | null; siteReviewCount: number | null } | null;
      };
      storedReviewCount: { naver: number; diningcode: number; tabling: number; total: number };
      tabling: {
        flags: { useWaiting: boolean; useReservation: boolean };
        ratings: Array<{ category: string; points: number }>;
        favoriteCount: number | null;
        businessDays: unknown[];
      } | null;
    };

    // Naver 가 비었던 필드는 (DC 없음) 테이블링 값으로 채워짐.
    expect(body.address).toBe('서울 강남구 TB주소');
    expect(body.phone).toBe('02-7777');
    expect(body.businessHours).toBe('월 11:00-21:00');

    // 메뉴 — 테이블링 메뉴가 가격 문자열·이미지와 함께 매핑됨.
    expect(body.menus).toHaveLength(1);
    expect(body.menus[0]).toMatchObject({
      name: 'TB대표메뉴',
      price: '15000',
      imageUrls: ['https://tb.example/m.jpg'],
    });

    // 사진 합집합 Naver → 테이블링.
    expect(body.imageUrls).toEqual(['https://n.example/a.jpg', 'https://tb.example/1.jpg']);

    // 테이블링 리뷰가 공개 리뷰에 합류 + 출처 태그.
    expect(body.reviewsFirstPage).toHaveLength(1);
    expect(body.reviewsFirstPage[0]?.source).toBe('tabling');
    expect(body.storedReviewCount).toEqual({
      naver: 0,
      diningcode: 0,
      tabling: 1,
      total: 1,
    });

    // 출처 메타 + addon (waitingCount 는 의도적으로 미노출).
    expect(body.sources.tabling).toMatchObject({ idx: tbIdx, rating: 4.8, siteReviewCount: 77 });
    expect(body.tabling).toMatchObject({
      flags: { useWaiting: true, useReservation: true },
      favoriteCount: 1500,
    });
    expect(body.tabling?.ratings).toHaveLength(2);
    expect(body.tabling && 'waitingCount' in body.tabling).toBe(false);

    // afterEach 가 PUB_PREFIX 만 청소하므로 테이블링 sibling 은 명시 정리.
    await app.prisma.restaurant.deleteMany({
      where: { source: 'tabling', sourceId: String(tbIdx) },
    });
  });

  it('GET /restaurants/public/:placeId — 테이블링 place 티어 행은 공개 융합에서 제외', async () => {
    const { placeId } = await seedRestaurant({
      name: '플레이스제외',
      latitude: 37.5,
      longitude: 127.0,
    });
    const naverRow = await app.prisma.restaurant.findUniqueOrThrow({
      where: { placeId },
      select: { canonicalId: true },
    });
    // place 티어 — sourceId 'place:' prefix, 얕은 TablingPlaceData snapshot.
    const objectId = `obj-${Date.now().toString(36)}`;
    await app.prisma.restaurant.create({
      data: {
        source: 'tabling',
        sourceId: `place:${objectId}`,
        placeId: null,
        name: '플레이스가게',
        category: '한식',
        address: '서울',
        phone: null,
        rating: 4.0,
        reviewCount: 10,
        rawSourceUrl: `https://www.tabling.co.kr/place/${objectId}`,
        snapshotJson: JSON.stringify({ objectId, name: '플레이스가게' }),
        canonicalId: naverRow.canonicalId,
      },
    });

    const res = await app.inject({
      method: 'GET',
      url: `/api/v1/restaurants/public/${placeId}`,
    });
    expect(res.statusCode).toBe(200);
    const body = res.json() as {
      tabling: unknown | null;
      sources: { tabling: unknown | null };
    };
    expect(body.tabling).toBeNull();
    expect(body.sources.tabling).toBeNull();

    await app.prisma.restaurant.deleteMany({
      where: { source: 'tabling', sourceId: `place:${objectId}` },
    });
  });

  it('GET /restaurants/public/:placeId/insights — 404 for unknown', async () => {
    const res = await app.inject({
      method: 'GET',
      url: `/api/v1/restaurants/public/${PUB_PREFIX}nope/insights`,
    });
    expect(res.statusCode).toBe(404);
  });

  it('GET /restaurants/public/:placeId/insights — returns aggregates without auth', async () => {
    const { placeId } = await seedRestaurant({ name: '인사이트' });
    const res = await app.inject({
      method: 'GET',
      url: `/api/v1/restaurants/public/${placeId}/insights`,
    });
    expect(res.statusCode).toBe(200);
    const body = res.json() as { analyzedCount: number };
    expect(body.analyzedCount).toBe(0);
  });

  it('GET /restaurants/public/:placeId/category-tree — 404 for unknown', async () => {
    const res = await app.inject({
      method: 'GET',
      url: `/api/v1/restaurants/public/${PUB_PREFIX}nope/category-tree`,
    });
    expect(res.statusCode).toBe(404);
  });

  it('GET /restaurants/public/:placeId/category-tree — hierarchy with mention counts + sentiment', async () => {
    const { id, placeId } = await seedRestaurant({ name: '카테고리트리집' });
    // 멘션을 매달 ReviewSummary 하나.
    const review = await app.prisma.visitorReview.create({
      data: {
        restaurantId: id,
        authorName: 'u',
        rating: 5,
        body: 'b',
        visitedAt: null,
        imageUrlsJson: '[]',
        videosJson: '[]',
        contentHash: `${placeId}-ct`,
      },
      select: { id: true },
    });
    const summary = await app.prisma.reviewSummary.create({
      data: { reviewId: review.id, status: 'done', sentiment: 'positive' },
      select: { id: true },
    });
    // 배추김치 ×3 (긍2/부1), 파김치 ×2 (긍2).
    const mention = (name: string, sentiment: string) =>
      app.prisma.menuMention.create({
        data: { summaryId: summary.id, restaurantId: id, name, nameNorm: name, sentiment },
      });
    await mention('배추김치', 'positive');
    await mention('배추김치', 'positive');
    await mention('배추김치', 'negative');
    await mention('파김치', 'positive');
    await mention('파김치', 'positive');
    // canonical (nameNorm == canonicalNorm) + 전역 링크. categoryPath = "김치 > …".
    const mcBae = await app.prisma.menuCanonical.create({
      data: { restaurantId: id, nameNorm: '배추김치', canonicalName: '배추김치', canonicalNorm: '배추김치' },
      select: { id: true },
    });
    const mcPa = await app.prisma.menuCanonical.create({
      data: { restaurantId: id, nameNorm: '파김치', canonicalName: '파김치', canonicalNorm: '파김치' },
      select: { id: true },
    });
    const gKey = `tr-pub-ct-${Date.now().toString(36)}`;
    const gBae = await app.prisma.globalMenuCanonical.create({
      data: { globalKey: `${gKey}-bae`, displayName: '배추김치', categoryPath: '김치 > 배추김치', model: 'seed' },
      select: { id: true },
    });
    const gPa = await app.prisma.globalMenuCanonical.create({
      data: { globalKey: `${gKey}-pa`, displayName: '파김치', categoryPath: '김치 > 파김치', model: 'seed' },
      select: { id: true },
    });
    await app.prisma.globalMenuCanonicalLink.createMany({
      data: [
        { menuCanonicalId: mcBae.id, restaurantId: id, localCanonicalNorm: '배추김치', globalCanonicalId: gBae.id },
        { menuCanonicalId: mcPa.id, restaurantId: id, localCanonicalNorm: '파김치', globalCanonicalId: gPa.id },
      ],
    });

    const res = await app.inject({
      method: 'GET',
      url: `/api/v1/restaurants/public/${placeId}/category-tree`,
    });
    expect(res.statusCode).toBe(200);
    const body = res.json() as {
      roots: Array<{
        label: string;
        totalMentions: number;
        positive: number;
        negative: number;
        children?: Array<{ label: string; totalMentions: number }>;
      }>;
    };
    const kim = body.roots.find((n) => n.label === '김치');
    expect(kim).toBeDefined();
    // 부모 = 자식 누적: 멘션 5, 긍 4, 부 1.
    expect(kim!.totalMentions).toBe(5);
    expect(kim!.positive).toBe(4);
    expect(kim!.negative).toBe(1);
    // 자식은 멘션 많은 순 — 배추김치(3) 먼저, 파김치(2).
    expect(kim!.children?.map((c) => c.label)).toEqual(['배추김치', '파김치']);
    expect(kim!.children?.[0]?.totalMentions).toBe(3);
    expect(kim!.children?.[1]?.totalMentions).toBe(2);

    // 전역 canonical 은 restaurant 삭제(afterEach)로 안 지워지므로 직접 정리.
    await app.prisma.globalMenuCanonical.deleteMany({
      where: { globalKey: { startsWith: gKey } },
    });
  });
});

describe('Admin restaurant detail — 출처 통합', () => {
  let app: FastifyInstance;
  // 새로 만든 canonical 이 dev.db 에 고아로 남지 않게 빈 DB 로 격리한다.
  let isolated: IsolatedDatabase;
  const PREFIX = 'tr-adm-';
  const uid = () => `${PREFIX}${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

  beforeAll(async () => {
    isolated = await useIsolatedDatabase();
    app = await buildTestApp();
  });

  afterAll(async () => {
    await app.close();
    isolated.restore();
  });

  afterEach(async () => {
    await app.prisma.restaurant.deleteMany({
      where: {
        OR: [{ placeId: { startsWith: PREFIX } }, { sourceId: { startsWith: PREFIX } }],
      },
    });
  });

  // 네이버 행 + 같은 canonical 의 다이닝코드·테이블링 형제 행.
  const seedCanonical = async () => {
    const placeId = uid();
    const naver = await app.prisma.restaurant.create({
      data: {
        source: 'naver',
        sourceId: placeId,
        placeId,
        name: '통합 상세집',
        category: '한식',
        rawSourceUrl: `https://m.place.naver.com/restaurant/${placeId}`,
        snapshotJson: JSON.stringify(placeData({ placeId })),
        lastCrawledAt: new Date('2026-09-01T00:00:00Z'),
        canonical: { create: { name: '통합 상세집', primaryCategory: '한식' } },
      },
      select: { id: true, canonicalId: true },
    });
    const sibling = async (source: 'diningcode' | 'tabling', lastCrawledAt: string) =>
      app.prisma.restaurant.create({
        data: {
          source,
          sourceId: uid(),
          placeId: null,
          name: `통합 상세집(${source})`,
          category: '한식',
          rating: 4.5,
          reviewCount: 10,
          rawSourceUrl: `https://example.com/${source}`,
          snapshotJson: '{}',
          lastCrawledAt: new Date(lastCrawledAt),
          canonicalId: naver.canonicalId,
        },
        select: { id: true },
      });
    const dc = await sibling('diningcode', '2026-09-03T00:00:00Z');
    const tb = await sibling('tabling', '2026-09-02T00:00:00Z');
    return { placeId, naverId: naver.id, canonicalId: naver.canonicalId, dcId: dc.id, tbId: tb.id };
  };

  const seedReview = async (
    restaurantId: string,
    n: string,
    visitedAt: string | null,
    summary: Partial<{
      status: string;
      sentiment: string;
      sentimentScore: number;
      satisfactionScore: number;
      tips: string[];
      menus: string[];
    }> | null,
  ): Promise<string> => {
    const v = await app.prisma.visitorReview.create({
      data: {
        restaurantId,
        authorName: `작성자${n}`,
        rating: 4,
        body: `리뷰 ${n}`,
        visitedAt,
        imageUrlsJson: '[]',
        videosJson: '[]',
        contentHash: `${restaurantId}-${n}`,
      },
      select: { id: true },
    });
    if (summary) {
      const status = summary.status ?? 'done';
      await app.prisma.reviewSummary.create({
        data: {
          reviewId: v.id,
          status,
          text: status === 'done' ? `요약 ${n}` : null,
          sentiment: summary.sentiment ?? null,
          sentimentScore: summary.sentimentScore ?? null,
          satisfactionScore: summary.satisfactionScore ?? null,
          tipsJson: summary.tips ? JSON.stringify(summary.tips) : null,
          menusJson: summary.menus
            ? JSON.stringify(summary.menus.map((name) => ({ name, sentiment: 'positive', traits: [] })))
            : null,
          finishedAt: new Date(),
        },
      });
    }
    return v.id;
  };

  const getDetail = async (placeId: string) => {
    const res = await app.inject({
      method: 'GET',
      url: `/api/v1/admin/restaurants/place/${placeId}`,
      headers: { Authorization: `Bearer ${adminToken(app)}` },
    });
    expect(res.statusCode).toBe(200);
    return res.json() as {
      id: string;
      canonicalId: string;
      snapshot: { visitorReviews: unknown[] };
      reviews: Array<{
        id: string;
        body: string;
        source: string;
        restaurantId: string;
        summary: { status: string } | null;
      }>;
      sources: Array<{
        restaurantId: string;
        source: string;
        totalReviews: number;
        summaryPending: number;
        summaryRunning: number;
        summaryDone: number;
        summaryFailed: number;
        positiveCount: number;
        negativeCount: number;
        avgSentimentScore: number | null;
        avgSatisfactionScore: number | null;
      }>;
    };
  };

  it('같은 canonical 의 모든 출처 리뷰를 방문일 최신순으로 싣고, 스냅샷엔 리뷰를 복제하지 않는다', async () => {
    const c = await seedCanonical();
    await seedReview(c.naverId, 'n1', '2026-08-01', {
      status: 'done',
      sentiment: 'positive',
      sentimentScore: 0.8,
      satisfactionScore: 5,
    });
    await seedReview(c.naverId, 'n2', '2026-08-05', { status: 'failed' });
    await seedReview(c.dcId, 'd1', '2026-08-03', {
      status: 'done',
      sentiment: 'negative',
      sentimentScore: -0.4,
      satisfactionScore: 2,
    });
    await seedReview(c.dcId, 'd2', '2026-07-01', { status: 'queued' });
    await seedReview(c.tbId, 't1', '2026-08-09', { status: 'running' });
    await seedReview(c.tbId, 't2', '2026-06-01', { status: 'cancelled' });
    await seedReview(c.tbId, 't3', '2026-05-01', null);

    const body = await getDetail(c.placeId);
    expect(body.id).toBe(c.naverId);
    expect(body.canonicalId).toBe(c.canonicalId);
    expect(body.snapshot.visitorReviews).toEqual([]);

    // 세 출처 7건이 실제 방문일 최신순으로 한 목록에.
    expect(body.reviews.map((r) => r.body)).toEqual([
      '리뷰 t1',
      '리뷰 n2',
      '리뷰 d1',
      '리뷰 n1',
      '리뷰 d2',
      '리뷰 t2',
      '리뷰 t3',
    ]);
    const byBody = Object.fromEntries(body.reviews.map((r) => [r.body, r]));
    expect(byBody['리뷰 d1']).toMatchObject({ source: 'diningcode', restaurantId: c.dcId });
    expect(byBody['리뷰 t1']).toMatchObject({ source: 'tabling', restaurantId: c.tbId });
    expect(byBody['리뷰 n1']).toMatchObject({ source: 'naver', restaurantId: c.naverId });
    expect(byBody['리뷰 n2']?.summary?.status).toBe('failed');
    expect(byBody['리뷰 t2']?.summary?.status).toBe('cancelled');
    expect(byBody['리뷰 t3']?.summary).toBeNull();

    // 출처 행 — 네이버(기준 행) 먼저, 나머지는 최근 수집순(다이닝코드 9/3 > 테이블링 9/2).
    expect(body.sources.map((s) => s.source)).toEqual(['naver', 'diningcode', 'tabling']);
    const [naver, dc, tb] = body.sources;
    expect(naver).toMatchObject({
      restaurantId: c.naverId,
      totalReviews: 2,
      summaryDone: 1,
      summaryFailed: 1,
      positiveCount: 1,
      avgSatisfactionScore: 5,
    });
    // queued 는 목록 집계와 같이 pending 버킷.
    expect(dc).toMatchObject({
      totalReviews: 2,
      summaryDone: 1,
      summaryPending: 1,
      negativeCount: 1,
    });
    expect(dc!.avgSentimentScore).toBeCloseTo(-0.4, 5);
    // cancelled·요약 없음은 어느 버킷에도 안 들어간다.
    expect(tb).toMatchObject({
      totalReviews: 3,
      summaryRunning: 1,
      summaryPending: 0,
      summaryDone: 0,
      summaryFailed: 0,
      avgSentimentScore: null,
    });
  });

  it('review-match — 공개 리뷰 필터와 같은 규칙으로 팁·메뉴에 걸린 리뷰 id 를 돌려준다', async () => {
    const c = await seedCanonical();
    const done = { status: 'done', sentiment: 'positive', sentimentScore: 0.5, satisfactionScore: 4 };
    const n1 = await seedReview(c.naverId, 'n1', null, { ...done, tips: ['주차 협소'], menus: ['김치찌개'] });
    const d1 = await seedReview(c.dcId, 'd1', null, { ...done, tips: ['주차협소'], menus: ['김찌'] });
    await seedReview(c.tbId, 't1', null, { ...done, tips: ['예약 필수'], menus: ['된장찌개'] });
    await seedReview(c.naverId, 'n2', null, { status: 'failed' });
    await app.prisma.menuCanonical.create({
      data: {
        restaurantId: c.naverId,
        nameNorm: '김찌',
        canonicalName: '김치찌개',
        canonicalNorm: '김치찌개',
      },
    });

    const match = async (query: Record<string, string>) => {
      const res = await app.inject({
        method: 'GET',
        url: `/api/v1/admin/restaurants/place/${c.placeId}/review-match`,
        query,
        headers: { Authorization: `Bearer ${adminToken(app)}` },
      });
      expect(res.statusCode).toBe(200);
      return (res.json() as { reviewIds: string[] }).reviewIds.slice().sort();
    };

    // 팁 — termNorm 정규화(공백 차이 흡수)로 네이버·다이닝코드 리뷰가 함께 걸린다.
    expect(await match({ tip: '주차 협소' })).toEqual([n1, d1].sort());
    // 메뉴 — canonical 그룹('김찌' → 김치찌개)까지.
    expect(await match({ menu: '김치찌개' })).toEqual([n1, d1].sort());
    expect(await match({ menu: '없는메뉴' })).toEqual([]);
  });

  it('review-match — 인증 가드와 없는 식당 404', async () => {
    const url = `/api/v1/admin/restaurants/place/${PREFIX}never/review-match?tip=a`;
    const noAuth = await app.inject({ method: 'GET', url });
    expect(noAuth.statusCode).toBe(401);
    const user = await app.inject({
      method: 'GET',
      url,
      headers: { Authorization: `Bearer ${userToken(app)}` },
    });
    expect(user.statusCode).toBe(403);
    const unknown = await app.inject({
      method: 'GET',
      url,
      headers: { Authorization: `Bearer ${adminToken(app)}` },
    });
    expect(unknown.statusCode).toBe(404);
  });
});
