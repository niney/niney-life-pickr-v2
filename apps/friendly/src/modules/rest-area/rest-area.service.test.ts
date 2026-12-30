import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { PrismaClient } from '@prisma/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ExApiError, fetchExAll } from './ex-api.adapter.js';
import { DROWSY_SHELTERS } from './rest-area-shelters.js';
import { RestAreaService, readSnapshotFile, type RestAreaServiceDeps } from './rest-area.service.js';

// 원천을 흉내 내는 fetch — 휴게소 210곳(적음 판정 200곳을 넘게)·메뉴·유가.
const AREAS = 210;
const code = (i: number): string => String(800000 + i);
// 실제 이름처럼 한글만 — 공지는 문장에서 한글 이름을 찾는다.
const nm = (i: number): string => `시험${String.fromCharCode(0xac00 + i * 28)}`;
const ex = (list: unknown[]) => new Response(JSON.stringify({ code: 'SUCCESS', message: 'ok', count: list.length, list }), { status: 202 });
const upstream = (over: { areas?: number; menus?: number; gasoline?: string; fail?: boolean; notice?: string } = {}) => {
  const n = over.areas ?? AREAS;
  return vi.fn(async (url: string): Promise<Response> => {
    if (over.fail) throw new Error('끊김');
    const page = Number(/pageNo=(\d+)/.exec(url)?.[1] ?? 1);
    if (url.includes('hiwaySvarInfoList')) {
      return ex(
        Array.from({ length: n }, (_, i) => ({
          svarCd: code(i),
          svarNm: `${nm(i)}(부산)휴게소`,
          svarGsstClssNm: '휴게소',
          routeCd: '0010',
          gudClssNm: '하행',
        })),
      );
    }
    if (url.includes('locationinfoRest')) return ex(Array.from({ length: n }, (_, i) => ({ stdRestCd: code(i), yValue: String(37.4 - i * 0.01), xValue: '127.1' })));
    if (url.includes('restBestfoodList')) {
      const total = over.menus ?? 150;
      const rows = Array.from({ length: total }, (_, i) => ({ stdRestCd: code(i), foodNm: '국밥', foodCost: '9000', recommendyn: 'Y', lastDtime: '2026-06-01' }));
      const list = rows.slice((page - 1) * 99, page * 99);
      return new Response(JSON.stringify({ code: 'SUCCESS', count: total, list }), { status: 202 });
    }
    if (url.includes('curStateStation')) return ex([{ serviceAreaCode2: '900000', serviceAreaName: `${nm(0)}(부산)주유소`, gasolinePrice: over.gasoline ?? '1,700원', diselPrice: '1,600원', lpgPrice: 'X' }]);
    if (url.includes('tn_pubr_public_rest_area_api')) {
      return new Response(JSON.stringify({ header: { resultCode: '00' }, body: { items: { item: [{ entrpsNm: `${nm(0)}(부산)`, latitude: '37.4', longitude: '127.1', restAreaType: '일반휴게소', referenceDate: '2026-09-17' }] }, totalCount: 1 } }));
    }
    if (url.includes('realTimeSms')) {
      const row = { smsText: over.notice ?? `** ${nm(0)}(부산)휴게소 공사 중 이용불가, 주유소 이용가능(~27.01.31) **`, accDate: '2026.12.01', nosunNM: '0010', accProcessNM: '진행' };
      return new Response(JSON.stringify({ code: 'SUCCESS', count: 1, realTimeSMSList: over.notice === '' ? [] : [row] }), { status: 202 });
    }
    return ex([]);
  });
};

const station = (id: string, name: string, available: number) => ({
  id,
  name,
  lat: 37.4,
  lng: 127.1,
  operator: '운영사',
  chargerCount: 4,
  fastCount: 3,
  availableCount: available,
  statusAt: new Date('2026-12-30T01:00:00Z'),
});

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'rest-area-'));
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

const make = (over: Partial<RestAreaServiceDeps> = {}, findMany = vi.fn(async () => [station('E1', `${nm(0)}(부산) 휴게소`, 2)])) => {
  const log = { info: vi.fn(), warn: vi.fn() };
  const service = new RestAreaService({
    prisma: { evStation: { findMany } } as unknown as PrismaClient,
    log,
    snapshotPath: join(dir, 'sub', 'snapshot.json'),
    exKey: 'EXKEY',
    dataGoKrKey: 'DATAKEY',
    cron: '',
    fuelCron: '',
    noticeCron: '',
    now: () => new Date('2026-12-30T02:00:00Z'),
    fetchImpl: upstream(),
    ...over,
  });
  return { service, log, findMany };
};

describe('RestAreaService', () => {
  it('아직 받지 못했으면 503, 받으면 목록·상세를 주고 파일에 남긴다', async () => {
    const { service } = make();
    await expect(service.list()).rejects.toMatchObject({ statusCode: 503 });
    expect(await service.refresh()).toMatchObject({ areas: AREAS, menus: 150 });
    const list = await service.list();
    expect(list.items).toHaveLength(AREAS);
    // 휴게소는 부산 쪽만 있지만 졸음쉼터(커밋한 자료)는 양쪽에 있다.
    expect(list.routes.find((r) => r.code === '0010')).toEqual({
      code: '0010',
      no: 1,
      name: '경부선',
      count: AREAS,
      shelterCount: DROWSY_SHELTERS.rows.filter((r) => r.routeCode === '0010').length,
      directions: [
        { dir: 'fwd', label: '부산 방향' },
        { dir: 'bwd', label: '서울 방향' },
      ],
    });
    expect(list.shelters).toHaveLength(DROWSY_SHELTERS.rows.length);
    expect(list.shelterBaseDate).toBe(DROWSY_SHELTERS.baseDate);
    expect(list.items[0]).toMatchObject({
      name: nm(0),
      toward: '부산',
      headlineMenus: [{ name: '국밥', price: 9000 }],
      fuels: [{ toward: '부산', gasoline: 1700, diesel: 1600, lpg: null }],
      ev: { chargers: 4, fast: 3, available: 2, statusAt: '2026-12-30T01:00:00.000Z' },
    });
    const detail = await service.detail(code(0));
    expect(detail).toMatchObject({ routeName: '경부선', menuStale: false, evStations: [{ id: 'E1', operator: '운영사', available: 2 }] });
    await expect(service.detail('1')).rejects.toMatchObject({ statusCode: 404 });

    // 다시 켠 서버는 파일에서 바로 읽는다(업스트림 0콜).
    const fetchImpl = upstream();
    const again = make({ fetchImpl });
    expect((await again.service.list()).items).toHaveLength(AREAS);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('받기에 실패하거나 확 줄어든 결과면 이전 것을 그대로 쓴다', async () => {
    const { service } = make();
    await service.refresh();
    for (const fetchImpl of [upstream({ fail: true }), upstream({ areas: 30 }), upstream({ menus: 10 })]) {
      const next = make({ fetchImpl });
      expect(await next.service.refresh()).toBeNull();
      expect(next.log.warn).toHaveBeenCalled();
      expect((await next.service.list()).items[0]!.menuCount).toBe(1);
    }
    expect((await readSnapshotFile(join(dir, 'sub', 'snapshot.json')))!.areas).toHaveLength(AREAS);
  }, 20_000);

  it('유가만 새로 받는다', async () => {
    await make().service.refresh();
    const { service } = make({ fetchImpl: upstream({ gasoline: '1,650원' }), now: () => new Date('2026-12-30T05:00:00Z') });
    expect(await service.refreshFuel()).toBe(1);
    const list = await service.list();
    expect(list.items[0]!.fuels[0]!.gasoline).toBe(1650);
    expect(list.fuelAt).toBe('2026-12-30T05:00:00.000Z');
    expect(list.loadedAt).toBe('2026-12-30T02:00:00.000Z');
  });

  it('공지만 새로 받고, 끝나는 날이 지나면 저절로 사라진다', async () => {
    await make().service.refresh();
    const first = await make().service.list();
    expect(first.items[0]!.notices).toMatchObject([{ kind: 'closed', fuelOpen: true, until: '2027-01-31', registeredAt: '2026-12-01' }]);
    expect(first.items[1]!.notices).toEqual([]);
    // 한국 시각으로 2월 1일 0시.
    const later = make({ now: () => new Date('2027-01-31T15:00:00Z') });
    expect((await later.service.list()).items[0]!.notices).toEqual([]);

    const { service } = make({ fetchImpl: upstream({ notice: `** ${nm(1)}(부산)휴게소 주유소 이용 불가 **` }), now: () => new Date('2026-12-30T03:00:00Z') });
    expect(await service.refreshNotices()).toBe(1);
    const list = await service.list();
    expect(list.items[0]!.notices).toEqual([]);
    expect(list.items[1]!.notices).toMatchObject([{ kind: 'fuel' }]);
    expect(list.noticeAt).toBe('2026-12-30T03:00:00.000Z');
    expect((await service.detail(code(1))).notices).toHaveLength(1);
  });

  it('공지가 통째로 비어 오면 이전 것을 둔다', async () => {
    await make().service.refresh();
    const { service, log } = make({ fetchImpl: upstream({ notice: '' }) });
    expect(await service.refreshNotices()).toBeNull();
    expect(log.warn).toHaveBeenCalled();
    expect((await service.list()).items[0]!.notices).toHaveLength(1);
  });

  it('옛 꼴의 파일은 틀린 주차면을 버리고 쓰다가, 켜지면 바로 새로 받는다', async () => {
    await make().service.refresh();
    const path = join(dir, 'sub', 'snapshot.json');
    const old = JSON.parse(await readFile(path, 'utf-8')) as Record<string, unknown> & { areas: Record<string, unknown>[] };
    const { notices: _n, noticeAt: _a, ...rest } = old;
    const areas = old.areas.map(({ traffic: _t, crowd: _c, ...a }) => ({ ...a, parking: { total: 100, small: 9, large: 9, disabled: 999 } }));
    await writeFile(path, JSON.stringify({ ...rest, version: 1, areas }));
    const { service } = make({ cron: '0 0 1 1 *' });
    const before = await service.detail(code(0));
    expect(before).toMatchObject({ parking: { total: 100, small: null, disabled: null }, traffic: null, crowd: null, notices: [] });
    await service.start();
    service.stop();
    expect((await service.detail(code(0))).notices).toHaveLength(1);
    expect((await readSnapshotFile(path))!.version).toBe(3);
  });

  it('졸음쉼터가 없던 파일은 주차면·공지를 그대로 두고 쉼터만 비운다', async () => {
    await make().service.refresh();
    const path = join(dir, 'sub', 'snapshot.json');
    const { shelters: _s, ...old } = JSON.parse(await readFile(path, 'utf-8')) as Record<string, unknown> & { routes: Record<string, unknown>[] };
    const routes = old.routes.map(({ shelterCount: _c, ...r }) => r);
    await writeFile(path, JSON.stringify({ ...old, version: 2, routes }));
    const list = await make().service.list();
    expect(list).toMatchObject({ shelters: [], shelterBaseDate: null });
    expect(list.routes[0]!.shelterCount).toBe(0);
    expect(list.items[0]!.notices).toHaveLength(1);
  });

  it('졸음쉼터 공지는 쉼터에 붙는다', async () => {
    const fetchImpl = upstream({ notice: '** 신탄진졸음쉼터(부산방향) 임시폐쇄 **' });
    const { service } = make({ fetchImpl });
    await service.refresh();
    const list = await service.list();
    expect(list.shelters.filter((r) => r.notices.length > 0).map((r) => [r.name, r.toward, r.notices[0]!.kind])).toEqual([['신탄진', '부산', 'closed']]);
    expect(list.items.every((a) => a.notices.length === 0)).toBe(true);
  });

  it('충전소를 못 읽어도 휴게소는 보여 준다', async () => {
    const { service } = make({}, vi.fn(async () => Promise.reject(new Error('no such table'))));
    await service.refresh();
    expect((await service.list()).items[0]).toMatchObject({ name: nm(0), ev: null });
  });

  it('깨진 파일은 없는 것으로 본다', async () => {
    const path = join(dir, 'broken.json');
    await writeFile(path, '{"version":1,"areas"');
    expect(await readSnapshotFile(path)).toBeNull();
    expect(await readFile(path, 'utf-8')).toContain('version');
  });
});

describe('도로공사 어댑터', () => {
  it('여러 쪽을 순서대로 이어 붙인다', async () => {
    const fetchImpl = vi.fn(async (url: string) => {
      const page = Number(/pageNo=(\d+)/.exec(url)![1]);
      return new Response(JSON.stringify({ code: 'SUCCESS', count: 250, list: Array.from({ length: page < 3 ? 99 : 52 }, (_, i) => ({ i: (page - 1) * 99 + i })) }), { status: 202 });
    });
    const rows = await fetchExAll('foods', 'K', { fetchImpl });
    expect(rows.map((r) => r['i'])).toEqual(Array.from({ length: 250 }, (_, i) => i));
    expect(fetchImpl).toHaveBeenCalledTimes(3);
  });
  it('방화벽 HTML 은 다시 불러 보고, 오류에 키를 싣지 않는다', async () => {
    const fetchImpl = vi.fn(async () => new Response('<H1>Request Blocked</H1>', { status: 400 }));
    const e = await fetchExAll('foods', 'SECRETKEY', { fetchImpl, retryDelayMs: 0 }).catch((x: unknown) => x as ExApiError);
    expect(e).toBeInstanceOf(ExApiError);
    expect(fetchImpl).toHaveBeenCalledTimes(3);
    expect(JSON.stringify({ ...(e as ExApiError), m: (e as ExApiError).message })).not.toContain('SECRETKEY');
  });
  it('키 오류는 다시 부르지 않는다', async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ code: 'ERROR', message: '인증키가 유효하지 않습니다.' })));
    await expect(fetchExAll('foods', 'K', { fetchImpl })).rejects.toMatchObject({ statusCode: 503 });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });
});
