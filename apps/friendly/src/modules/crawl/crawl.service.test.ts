import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { NaverPlaceDataType } from '@repo/api-contract';
import type * as NaverPlaceAdapter from './adapters/naver-place.playwright.adapter.js';
import { CrawlService } from './crawl.service.js';
import { JobRegistry, MAX_CONCURRENT_PER_ACTOR } from './job-registry.js';
import type { RestaurantService } from '../restaurant/restaurant.service.js';
import type { SummaryService } from '../summary/summary.service.js';

// CrawlService 의 결과 캐시 상한(A-1)과 actor 대기열 공유(A-V1)를 고정한다. Playwright 어댑터는
// 가짜로 바꿔(외부 호출 없음) 가게별로 완료 시점을 테스트가 쥔다. DB 도 쓰지 않는다(가짜 저장소).

const adapterCalls: string[] = [];
const adapterHooks = new Map<string, { existingReviewKeys?: unknown }>();
const holds = new Map<string, { promise: Promise<void>; release: () => void }>();

vi.mock('./adapters/naver-place.playwright.adapter.js', async (importOriginal) => {
  const actual = await importOriginal<typeof NaverPlaceAdapter>();
  return {
    ...actual,
    fetchNaverPlaceWithPlaywright: vi.fn(
      async (
        placeId: string,
        _url: string,
        hooks?: { signal?: AbortSignal; onPartial?: (data: NaverPlaceDataType) => void; existingReviewKeys?: unknown },
      ) => {
        adapterCalls.push(placeId);
        adapterHooks.set(placeId, hooks ?? {});
        hooks?.onPartial?.(fakePlace(placeId)); // 실제 어댑터처럼 리뷰를 모으기 전에 먼저 알린다
        const hold = holds.get(placeId);
        if (hold) await hold.promise;
        if (hooks?.signal?.aborted) throw new actual.CrawlCancelledError();
        return fakePlace(placeId);
      },
    ),
  };
});

const fakePlace = (placeId: string): NaverPlaceDataType => ({
  placeId,
  name: `가게 ${placeId}`,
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
  rawSourceUrl: `https://m.place.naver.com/restaurant/${placeId}/home`,
});

const hold = (placeId: string): (() => void) => {
  let release!: () => void;
  const promise = new Promise<void>((r) => {
    release = r;
  });
  holds.set(placeId, { promise, release });
  return release;
};

const fakeRestaurants = {
  findByPlaceId: async () => null,
  upsertRestaurantFromCrawl: async (d: NaverPlaceDataType) => ({ id: `rest-${d.placeId}`, keptMenuCount: 0 }),
  persistReviewBatch: async () => ({ newReviews: [] }),
  getCanonicalIdForRestaurant: async () => null,
} as unknown as RestaurantService;
const fakeSummaries = { queueSummariesForReviews: () => undefined } as unknown as SummaryService;

const makeService = (registry: JobRegistry) =>
  new CrawlService(fakeRestaurants, fakeSummaries, registry, null, null, null);
const url = (placeId: string) => `https://map.naver.com/p/entry/place/${placeId}`;
const ACTOR = 'admin-1';

beforeEach(() => {
  adapterCalls.length = 0;
  adapterHooks.clear();
  holds.clear();
});

describe('CrawlService 대기열 공유 (A-V1)', () => {
  it('다른 인스턴스의 잡이 슬롯을 비우면 대기열의 잡이 이어서 시작된다', async () => {
    const registry = new JobRegistry();
    const x = makeService(registry);
    const y = makeService(registry);
    const releases: Array<() => void> = [];
    for (let i = 0; i < MAX_CONCURRENT_PER_ACTOR; i += 1) {
      releases.push(hold(`10${i}`));
      const r = await x.startCrawl(url(`10${i}`), ACTOR);
      expect(r).toMatchObject({ ok: true });
    }
    expect(registry.countActive(ACTOR)).toBe(MAX_CONCURRENT_PER_ACTOR);

    // 자동 발견·여행 시드 등록 같은 다른 진입점이 같은 actor 로 크롤을 시작 → 대기열.
    const queued = await y.startCrawl(url('901'), ACTOR);
    expect(queued).toMatchObject({ ok: true, queued: true });
    if (!queued.ok) throw new Error('unreachable');
    expect(registry.pendingCount(ACTOR)).toBe(1);

    for (const release of releases) release();
    // 예전엔 y 의 대기열이 인스턴스 필드라 x 의 잡이 끝나도 영영 시작되지 않았다(timeout).
    await expect(registry.waitForTerminal(queued.jobId, 2_000)).resolves.toBe('terminal');
    expect(registry.get(queued.jobId)?.status).toBe('done');
    expect(adapterCalls).toContain('901');
    expect(registry.pendingCount()).toBe(0);
  });

  it('대기 중 취소는 대기열에서 빼고 abort 한다 — 슬롯이 나도 좀비로 시작되지 않는다', async () => {
    const registry = new JobRegistry();
    const x = makeService(registry);
    const y = makeService(registry);
    const releases: Array<() => void> = [];
    for (let i = 0; i < MAX_CONCURRENT_PER_ACTOR; i += 1) {
      releases.push(hold(`10${i}`));
      await x.startCrawl(url(`10${i}`), ACTOR);
    }
    const queued = await y.startCrawl(url('902'), ACTOR);
    if (!queued.ok) throw new Error('unreachable');

    // 어느 인스턴스로 취소하든 같은 대기열을 본다.
    expect(x.cancel(queued.jobId, ACTOR)).toBe(true);
    const job = registry.get(queued.jobId);
    expect(job?.status).toBe('cancelled');
    expect(job?.abort.signal.aborted).toBe(true);
    expect(registry.pendingCount(ACTOR)).toBe(0);

    for (const release of releases) release();
    for (let i = 0; i < MAX_CONCURRENT_PER_ACTOR; i += 1) {
      const id = registry.list(ACTOR).find((j) => j.placeId === `10${i}`)!.id;
      await registry.waitForTerminal(id, 2_000);
    }
    expect(adapterCalls).not.toContain('902');
  });
});

describe('CrawlService 결과 캐시 상한 (A-1)', () => {
  it('최근 크롤만 30초 캐시하고 개수 상한(30)을 넘으면 오래된 가게부터 버린다', async () => {
    const registry = new JobRegistry();
    const svc = makeService(registry);
    for (let i = 0; i < 40; i += 1) {
      const r = await svc.startCrawl(url(`5${String(i).padStart(2, '0')}`), ACTOR);
      if (!r.ok) throw new Error('unreachable');
      await registry.waitForTerminal(r.jobId, 2_000);
    }
    expect(adapterCalls).toHaveLength(40);

    // 가장 최근 가게 — create 재요청은 캐시 히트로 즉시 끝난다(어댑터 호출 없음).
    const hit = await svc.startCrawl(url('539'), ACTOR);
    if (!hit.ok) throw new Error('unreachable');
    const hitJob = registry.get(hit.jobId)!;
    expect(hitJob.status).toBe('done');
    expect(hitJob.events.some((e) => e.type === 'progress' && e.message === 'cache hit')).toBe(true);
    expect(adapterCalls).toHaveLength(40);

    // 가장 오래된 가게 — 상한 밖으로 밀려나 다시 크롤한다(예전 Map 은 무한히 들고 있었다).
    const miss = await svc.startCrawl(url('500'), ACTOR);
    if (!miss.ok) throw new Error('unreachable');
    await registry.waitForTerminal(miss.jobId, 2_000);
    expect(adapterCalls).toHaveLength(41);
    expect(adapterCalls.at(-1)).toBe('500');
  });
});

describe('CrawlService 메뉴판 사진 자동 읽기', () => {
  it('크롤이 끝나면 그 가게의 안 읽은 메뉴판 사진을 읽는다(done 을 막지 않는다)', async () => {
    const registry = new JobRegistry();
    const reader = {
      pendingCount: vi.fn(async () => 2),
      readPending: vi.fn(async () => ({ total: 2, alreadyRead: 0, read: 2, failed: [], added: 5, noProvider: false })),
    };
    const svc = new CrawlService(fakeRestaurants, fakeSummaries, registry, null, null, null, reader as never);
    const r = await svc.startCrawl(url('777'), ACTOR);
    if (!r.ok) throw new Error('unreachable');
    await registry.waitForTerminal(r.jobId, 2_000);
    await vi.waitFor(() => expect(reader.readPending).toHaveBeenCalledWith('777'));
    expect(reader.pendingCount).toHaveBeenCalledWith('777');
  });

  it('리뷰를 모으는 동안 읽기 시작한다 — 크롤이 끝나지 않아도(취소·실패) 읽는다', async () => {
    const registry = new JobRegistry();
    const reader = {
      pendingCount: vi.fn(async () => 1),
      readPending: vi.fn(async () => ({ total: 1, alreadyRead: 0, read: 1, failed: [], gaveUp: 0, added: 0, noProvider: false })),
    };
    const release = hold('779'); // 리뷰 수집이 끝나지 않은 상태
    const svc = new CrawlService(fakeRestaurants, fakeSummaries, registry, null, null, null, reader as never);
    const r = await svc.startCrawl(url('779'), ACTOR);
    if (!r.ok) throw new Error('unreachable');
    await vi.waitFor(() => expect(reader.readPending).toHaveBeenCalledWith('779'));
    expect(registry.get(r.jobId)?.phase).not.toBe('finished');
    release();
    await registry.waitForTerminal(r.jobId, 2_000);
  });

  it('서버가 뜨면 최근에 크롤했는데 못 읽은 가게를 차례로 이어 읽는다 — 조회가 실패해도 던지지 않는다', async () => {
    const summary = { total: 1, alreadyRead: 0, read: 1, failed: [], gaveUp: 0, added: 0, noProvider: false };
    const reader = { pendingCount: vi.fn(async () => 1), readPending: vi.fn(async (_placeId: string) => summary) };
    const findNaverMenuBoardPending = vi.fn(async (_opts: { crawledAfter: Date; limit: number }) => [
      { placeId: '1', name: 'a', pending: 1 },
      { placeId: '2', name: 'b', pending: 3 },
    ]);
    const make = (restaurants: object, r: object | null = reader) =>
      new CrawlService(restaurants as never, fakeSummaries, new JobRegistry(), null, null, null, r as never);
    expect(await make({ findNaverMenuBoardPending }).resumeMenuBoardReads()).toBe(2);
    expect(reader.readPending.mock.calls.map((c) => c[0])).toEqual(['1', '2']);
    const opts = findNaverMenuBoardPending.mock.calls[0]![0];
    expect(Date.now() - opts.crawledAfter.getTime()).toBeLessThan(4 * 24 * 60 * 60_000);
    expect(opts.limit).toBeGreaterThan(0);

    const broken = { findNaverMenuBoardPending: async () => Promise.reject(new Error('db')) };
    expect(await make(broken).resumeMenuBoardReads()).toBe(0);
    expect(await make({ findNaverMenuBoardPending }, null).resumeMenuBoardReads()).toBe(0);
  });

  it('읽을 사진이 없으면 모델을 부르지 않는다', async () => {
    const registry = new JobRegistry();
    const reader = { pendingCount: vi.fn(async () => 0), readPending: vi.fn() };
    const svc = new CrawlService(fakeRestaurants, fakeSummaries, registry, null, null, null, reader as never);
    const r = await svc.startCrawl(url('778'), ACTOR);
    if (!r.ok) throw new Error('unreachable');
    await registry.waitForTerminal(r.jobId, 2_000);
    await vi.waitFor(() => expect(reader.pendingCount).toHaveBeenCalledWith('778'));
    expect(reader.readPending).not.toHaveBeenCalled();
  });

  it('같은 가게 읽기가 겹치면 한 줄로 세우고, 읽는 동안 끝난 크롤 몫은 끝난 뒤 한 번만 더 읽는다', async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => {
      release = r;
    });
    const summary = { total: 1, alreadyRead: 0, read: 1, failed: [], gaveUp: 0, added: 0, noProvider: false };
    const reader = {
      pendingCount: vi.fn(async () => 1),
      readPending: vi.fn(async (placeId: string) => {
        if (placeId === '900') await gate;
        return summary;
      }),
    };
    const svc = new CrawlService(fakeRestaurants, fakeSummaries, new JobRegistry(), null, null, null, reader as never);
    const trigger = (placeId: string): Promise<void> =>
      (svc as unknown as { readMenuBoards(p: string): Promise<void> }).readMenuBoards(placeId);

    const first = trigger('900');
    await vi.waitFor(() => expect(reader.readPending).toHaveBeenCalledTimes(1));
    const second = trigger('900');
    const third = trigger('900');
    await trigger('901'); // 다른 가게는 기다리지 않고 따로 돈다
    expect(reader.readPending.mock.calls.map((c) => c[0])).toEqual(['900', '901']);

    release();
    await Promise.all([first, second, third]);
    // 읽는 동안 두 번 겹쳤어도 한 번만 더 읽는다(그 크롤들이 가져온 새 사진만 — 이미 읽은 사진은 저장돼 건너뛴다).
    expect(reader.readPending.mock.calls.map((c) => c[0])).toEqual(['900', '901', '900']);

    await trigger('900'); // 끝난 뒤의 크롤은 새로 읽는다
    expect(reader.readPending).toHaveBeenCalledTimes(4);
  });
});

describe('업데이트 크롤 — 지난 수집이 끊겼으면 아는 리뷰에서 멈추지 않는다(2026-12-26)', () => {
  // 이미 등록된 가게 — 업데이트는 이 가게의 리뷰 키를 어댑터에 넘겨 아는 리뷰에서 멈추게 한다.
  const known = {
    ...fakeRestaurants,
    findByPlaceId: async (placeId: string) => ({ id: `rest-${placeId}` }),
    getExistingReviewKeys: async () => ({ externalIds: new Set(['r1']), contentHashes: new Set<string>() }),
  } as unknown as RestaurantService;
  // 작업 기록 — 크롤이 쓰는 것만 흉내 내고, 지난 크롤 기록(최근 것부터)을 정해 준다.
  const oplogWith = (runs: Array<{ status: string; errorCode: string | null; meta: unknown }>) => {
    const messages: string[] = [];
    let seq = 1;
    return {
      messages,
      startRun: async () => 'run-1',
      log: (entry: { message: string }) => {
        messages.push(entry.message);
      },
      finishRun: async () => undefined,
      allocSeq: () => seq++,
      recentRunOutcomes: async () => runs,
    };
  };
  const update = async (placeId: string, oplog: ReturnType<typeof oplogWith>) => {
    const registry = new JobRegistry();
    const svc = new CrawlService(known, fakeSummaries, registry, null, null, oplog as never);
    const started = await svc.startCrawl(url(placeId), ACTOR, 'update');
    if (!started.ok) throw new Error('크롤을 시작하지 못했다');
    await expect(registry.waitForTerminal(started.jobId, 2_000)).resolves.toBe('terminal');
    return adapterHooks.get(placeId);
  };

  it('끊긴 크롤 뒤의 업데이트가 아는 리뷰에서 멈췄어도 — 이번엔 리뷰 키 없이 끝까지 받는다', async () => {
    const oplog = oplogWith([
      { status: 'done', errorCode: null, meta: { mode: 'update', visitorPagination: { reason: 'known_boundary', complete: true } } },
      { status: 'failed', errorCode: 'server_restart', meta: { mode: 'create' } },
    ]);
    const hooks = await update('7001', oplog);
    expect(hooks?.existingReviewKeys).toBeUndefined();
    expect(oplog.messages).toContain('업데이트 — 지난 수집이 실패(server_restart). 이번엔 리뷰를 끝까지 받는다');
  });

  it('지난 수집이 끝까지 갔으면 — 지금처럼 리뷰 키를 넘겨 아는 리뷰에서 멈춘다', async () => {
    const oplog = oplogWith([{ status: 'done', errorCode: null, meta: { mode: 'create', visitorPagination: { reason: 'no_more', complete: true } } }]);
    const hooks = await update('7002', oplog);
    expect(hooks?.existingReviewKeys).toMatchObject({ externalIds: new Set(['r1']) });
  });
});
