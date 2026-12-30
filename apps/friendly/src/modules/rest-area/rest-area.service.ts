// 휴게소 서비스 — 원천을 하루 한 번(유가는 몇 시간마다, 공지는 30분마다) 받아 메모리와 파일 하나(data/rest-area/snapshot.json)에 두고, 요청은
// 그것만 읽는다. 표를 만들지 않은 까닭: 전부 합쳐 몇 MB 이고 항상 통째로 갈아 끼우며 다른 표와 조인하지 않는다 — DB 쓰기
// 잠금(운영에서 겪은 병목)을 늘리지 않고 마이그레이션 없이 배포된다. 단일 인스턴스라 메모리 한 벌로 충분하다.
//
// 첫 배포엔 파일이 없으므로 서버가 켜지자마자 한 번 받는다(약 10초, 그동안 503). 받기에 실패하거나 결과가 이상하면(휴게소·메뉴가
// 확 줄면) 이전 것을 그대로 쓴다. 충전기 상태는 주차 메뉴의 ev_stations(10분 폴러)를 휴게소에 이어 읽는다.

import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { Cron } from 'croner';
import type { PrismaClient } from '@prisma/client';
import type { RestAreaDetailType, RestAreaEvStationType, RestAreaEvType, RestAreaListResultType, RestAreaNoticeType, RestAreaShelterType, RestAreaSummaryType } from '@repo/api-contract';
import { fetchExAll, fetchRestAreaRaw, type FetchLike } from './ex-api.adapter.js';
import { SNAPSHOT_VERSION, buildFuels, buildRestAreaSnapshot, type BuildReport, type RestAreaRecord, type RestAreaSnapshot } from './rest-area-build.js';
import { linkRestAreaEv } from './rest-area-ev.js';
import { linkNotices, parseNoticeRows, type NoticeArea } from './rest-area-notice.js';
import { DROWSY_SHELTERS } from './rest-area-shelters.js';

export const REST_AREA_SNAPSHOT_FILE = 'data/rest-area/snapshot.json';

interface LoggerLike {
  info(obj: unknown, msg?: string): void;
  warn(obj: unknown, msg?: string): void;
}

export class RestAreaServiceError extends Error {
  constructor(
    message: string,
    public readonly statusCode: number,
  ) {
    super(message);
    this.name = 'RestAreaServiceError';
  }
}

// 이보다 적으면 원천이 잘못 준 것으로 본다(2026-12-30: 휴게소 270 남짓, 메뉴 6,800 남짓).
const MIN_AREAS = 200;
const MIN_KEEP_RATIO = 0.7;
// 켤 때 이보다 오래된 파일이면 정해진 시각을 기다리지 않고 바로 새로 받는다(밤새 꺼져 있던 경우).
const REFRESH_IF_OLDER_MS = 26 * 60 * 60_000;
const EV_LINK_TTL_MS = 24 * 60 * 60_000;
const EV_STATUS_TTL_MS = 60_000;

// 한국 날짜 'YYYY-MM-DD'.
const kstDate = (d: Date): string => d.toLocaleDateString('en-CA', { timeZone: 'Asia/Seoul' });

// 공지가 붙을 수 있는 곳 전부 — 휴게소와 졸음쉼터.
export const noticePlaces = (s: RestAreaSnapshot): NoticeArea[] => [...s.areas, ...s.shelters.map((r) => ({ ...r, shelter: true }))];

const menuTotal = (s: RestAreaSnapshot): number => s.areas.reduce((acc, a) => acc + a.menus.length, 0);

// 새로 받은 것이 쓸 만한지 — 아니면 까닭을 돌려준다.
export const snapshotProblem = (next: RestAreaSnapshot, prev: RestAreaSnapshot | null): string | null => {
  if (next.areas.length < MIN_AREAS) return `휴게소가 ${next.areas.length}곳뿐`;
  const menus = menuTotal(next);
  if (menus === 0) return '메뉴가 하나도 없음';
  if (prev && next.areas.length < prev.areas.length * MIN_KEEP_RATIO) return `휴게소가 ${prev.areas.length} → ${next.areas.length}곳`;
  if (prev && menus < menuTotal(prev) * MIN_KEEP_RATIO) return `메뉴가 ${menuTotal(prev)} → ${menus}개`;
  return null;
};

export const readSnapshotFile = async (path: string): Promise<RestAreaSnapshot | null> => {
  try {
    const json = JSON.parse(await readFile(path, 'utf-8')) as RestAreaSnapshot;
    if (!Array.isArray(json.areas) || !(json.version <= SNAPSHOT_VERSION)) return null;
    if (json.version === SNAPSHOT_VERSION) return json;
    // 옛 꼴 — 새로 받는 몇 초 동안만 쓴다. 2까지는 졸음쉼터가, 1에는 공지·붐빔도 없었고 주차면 나눔이 틀렸다(버린다).
    const v2 = { ...json, shelters: [], routes: json.routes.map((r) => ({ ...r, shelterCount: 0 })) };
    if (json.version === 2) return v2;
    return {
      ...v2,
      areas: json.areas.map((a) => ({ ...a, parking: { total: a.parking.total, small: null, large: null, disabled: null }, traffic: null, crowd: null })),
      notices: [],
      noticeAt: null,
    };
  } catch {
    // 없음·깨짐 — 새로 받으면 된다.
    return null;
  }
};
// 쓰다 만 파일이 남지 않게 임시 파일에 쓰고 바꿔 끼운다.
export const writeSnapshotFile = async (path: string, snapshot: RestAreaSnapshot): Promise<void> => {
  await mkdir(dirname(path), { recursive: true });
  const tmp = `${path}.${process.pid}.tmp`;
  await writeFile(tmp, JSON.stringify(snapshot), 'utf-8');
  await rename(tmp, path);
};

export interface RestAreaServiceDeps {
  prisma: PrismaClient;
  log: LoggerLike;
  snapshotPath: string;
  exKey: string;
  dataGoKrKey: string;
  // 빈 문자열이면 자동 갱신 안 함.
  cron: string;
  fuelCron: string;
  noticeCron: string;
  fetchImpl?: FetchLike;
  now?: () => Date;
}

interface EvRow {
  id: string;
  name: string;
  operator: string | null;
  chargerCount: number;
  fastCount: number;
  availableCount: number;
  statusAt: Date | null;
}

export class RestAreaService {
  private snapshot: RestAreaSnapshot | null = null;
  private loading: Promise<RestAreaSnapshot | null> | null = null;
  private jobs: Cron[] = [];
  private running = false;
  private evLinks: { at: number; snapshotAt: string; links: Map<string, string[]> } | null = null;
  private notices: { key: string; byArea: Map<string, RestAreaNoticeType[]> } | null = null;
  private evStatus: { at: number; rows: Map<string, EvRow> } | null = null;

  constructor(private readonly deps: RestAreaServiceDeps) {}

  private now(): Date {
    return this.deps.now?.() ?? new Date();
  }

  // ── 갱신 ───────────────────────────────────────────────────────────────────
  async start(): Promise<void> {
    const { cron, fuelCron, noticeCron, exKey, dataGoKrKey, log } = this.deps;
    if (!exKey || !dataGoKrKey) {
      log.warn({ exKey: Boolean(exKey), dataGoKrKey: Boolean(dataGoKrKey) }, '[rest-area] 키가 없어 휴게소 자료를 받지 않습니다(EX_API_KEY · DATA_GO_KR_API_KEY)');
      return;
    }
    const opts = { timezone: 'Asia/Seoul', unref: true, catch: true } as const;
    if (cron) this.jobs.push(new Cron(cron, { ...opts, name: 'rest-area' }, () => void this.refresh()));
    if (fuelCron) this.jobs.push(new Cron(fuelCron, { ...opts, name: 'rest-area-fuel' }, () => void this.refreshFuel()));
    if (noticeCron) this.jobs.push(new Cron(noticeCron, { ...opts, name: 'rest-area-notice' }, () => void this.refreshNotices()));
    if (!cron) return;
    const current = await this.load();
    const outdated = !current || current.version !== SNAPSHOT_VERSION || this.now().getTime() - Date.parse(current.loadedAt) > REFRESH_IF_OLDER_MS;
    // 전부 받으면 공지도 함께 온다. 아니면 공지만 — 꺼져 있던 사이 닫힌 곳을 바로 알리려고.
    if (outdated) await this.refresh();
    else if (noticeCron) await this.refreshNotices();
  }

  stop(): void {
    for (const job of this.jobs) job.stop();
    this.jobs = [];
  }

  private async load(): Promise<RestAreaSnapshot | null> {
    if (this.snapshot) return this.snapshot;
    this.loading ??= readSnapshotFile(this.deps.snapshotPath).finally(() => {
      this.loading = null;
    });
    const fromFile = await this.loading;
    // 읽는 사이 새로 받은 것이 들어왔으면 그쪽이 새것.
    this.snapshot ??= fromFile;
    return this.snapshot;
  }

  // 전부 새로 받기. 성공하면 결과 요약, 실패·이상·이미 도는 중이면 null(이전 것을 그대로 쓴다).
  async refresh(): Promise<BuildReport | null> {
    if (this.running) return null;
    this.running = true;
    const startedAt = Date.now();
    try {
      const raw = await fetchRestAreaRaw({ exKey: this.deps.exKey, dataGoKrKey: this.deps.dataGoKrKey }, { fetchImpl: this.deps.fetchImpl });
      const { snapshot, report } = buildRestAreaSnapshot(raw, this.now());
      const problem = snapshotProblem(snapshot, await this.load());
      if (problem) {
        this.deps.log.warn({ problem }, '[rest-area] 새로 받은 자료가 이상해 이전 것을 그대로 씁니다');
        return null;
      }
      this.snapshot = snapshot;
      await writeSnapshotFile(this.deps.snapshotPath, snapshot);
      this.deps.log.info(
        {
          ms: Date.now() - startedAt,
          areas: report.areas,
          shelters: report.shelters,
          menus: report.menus,
          fuels: report.fuelStations,
          noCoord: report.noCoord,
          coordConflicts: report.coordConflicts,
          stdUnmatched: report.stdUnmatched,
        },
        '[rest-area] 휴게소 자료 갱신',
      );
      return report;
    } catch (e) {
      this.deps.log.warn({ err: e }, '[rest-area] 휴게소 자료 받기 실패 — 이전 것을 그대로 씁니다');
      return null;
    } finally {
      this.running = false;
    }
  }

  // 유가만 새로 — 3콜. 이어 붙이는 표(fuelLinks)는 전체 갱신 때 만든 것을 쓴다.
  async refreshFuel(): Promise<number | null> {
    if (this.running) return null;
    this.running = true;
    try {
      const current = await this.load();
      if (!current) return null;
      const fuels = buildFuels(await fetchExAll('fuels', this.deps.exKey, { fetchImpl: this.deps.fetchImpl }), current.fuelLinks);
      const count = Object.values(fuels).reduce((acc, f) => acc + f.length, 0);
      const before = Object.values(current.fuels).reduce((acc, f) => acc + f.length, 0);
      if (count === 0 || count < before * MIN_KEEP_RATIO) {
        this.deps.log.warn({ count, before }, '[rest-area] 유가가 확 줄어 이전 값을 그대로 씁니다');
        return null;
      }
      this.snapshot = { ...current, fuels, fuelAt: this.now().toISOString() };
      await writeSnapshotFile(this.deps.snapshotPath, this.snapshot);
      return count;
    } catch (e) {
      this.deps.log.warn({ err: e }, '[rest-area] 유가 받기 실패 — 이전 값을 그대로 씁니다');
      return null;
    } finally {
      this.running = false;
    }
  }

  // 공지만 새로 — 1콜. 닫힌 휴게소를 늦게 알리지 않게 자주 받는다. 하나도 없으면 원천 이상으로 보고 이전 것을 둔다(늘 수십 건이 있다).
  async refreshNotices(): Promise<number | null> {
    if (this.running) return null;
    this.running = true;
    try {
      const current = await this.load();
      if (!current) return null;
      const raw = await fetchExAll('notices', this.deps.exKey, { fetchImpl: this.deps.fetchImpl });
      if (raw.length === 0) {
        this.deps.log.warn({}, '[rest-area] 공지가 하나도 없어 이전 것을 그대로 씁니다');
        return null;
      }
      const notices = parseNoticeRows(raw);
      const changed = JSON.stringify(notices) !== JSON.stringify(current.notices);
      this.snapshot = { ...current, notices, noticeAt: this.now().toISOString() };
      if (changed) {
        await writeSnapshotFile(this.deps.snapshotPath, this.snapshot);
        const { byArea, unmatched } = linkNotices(notices, noticePlaces(current), kstDate(this.now()));
        const closed = noticePlaces(current)
          .filter((a) => byArea.get(a.id)?.some((n) => n.kind === 'closed' && n.from === null))
          .map((a) => `${a.name}${a.shelter ? '쉼터' : ''}(${a.toward ?? ''})`);
        this.deps.log.info({ notices: notices.length, closed, unmatched }, '[rest-area] 휴게소 공지 갱신');
      }
      return notices.length;
    } catch (e) {
      this.deps.log.warn({ err: e }, '[rest-area] 공지 받기 실패 — 이전 것을 그대로 씁니다');
      return null;
    } finally {
      this.running = false;
    }
  }

  // 공지를 휴게소에 잇기 — 날이 바뀌면(끝나는 날) 다시 잇는다.
  private noticesOf(s: RestAreaSnapshot): Map<string, RestAreaNoticeType[]> {
    const today = kstDate(this.now());
    const key = `${s.loadedAt}|${s.noticeAt ?? ''}|${today}`;
    if (this.notices?.key !== key) this.notices = { key, byArea: linkNotices(s.notices, noticePlaces(s), today).byArea };
    return this.notices.byArea;
  }

  // ── 조회 ───────────────────────────────────────────────────────────────────
  private async requireSnapshot(): Promise<RestAreaSnapshot> {
    const s = await this.load();
    if (!s) throw new RestAreaServiceError('휴게소 자료를 아직 받지 못했습니다. 잠시 뒤 다시 시도해 주세요.', 503);
    return s;
  }

  // 휴게소 → 충전소 id. 충전소 표를 이름으로 훑는 조회라(약 10만 행) 하루 한 번만 한다.
  private async getEvLinks(s: RestAreaSnapshot): Promise<Map<string, string[]>> {
    const now = this.now().getTime();
    if (this.evLinks && this.evLinks.snapshotAt === s.loadedAt && now - this.evLinks.at < EV_LINK_TTL_MS) return this.evLinks.links;
    const stations = await this.deps.prisma.evStation.findMany({
      where: { OR: [{ name: { contains: '휴게소' } }, { name: { contains: '임시주차장' } }, { kindDetail: 'C001' }] },
      select: { id: true, name: true, lat: true, lng: true },
    });
    const links = linkRestAreaEv(s.areas, stations);
    // 충전소가 아직 적재되지 않았으면 기억하지 않는다 — 적재되는 대로 이어지게.
    if (stations.length > 0) this.evLinks = { at: now, snapshotAt: s.loadedAt, links };
    return links;
  }

  private async getEvRows(links: Map<string, string[]>): Promise<Map<string, EvRow>> {
    const now = this.now().getTime();
    if (this.evStatus && now - this.evStatus.at < EV_STATUS_TTL_MS) return this.evStatus.rows;
    const ids = [...links.values()].flat();
    const rows = ids.length
      ? await this.deps.prisma.evStation.findMany({
          where: { id: { in: ids } },
          select: { id: true, name: true, operator: true, chargerCount: true, fastCount: true, availableCount: true, statusAt: true },
        })
      : [];
    this.evStatus = { at: now, rows: new Map(rows.map((r) => [r.id, r])) };
    return this.evStatus.rows;
  }

  // 충전소를 못 읽어도(표 없음·잠금) 휴게소는 보여 준다.
  private async getEv(s: RestAreaSnapshot): Promise<(id: string) => EvRow[]> {
    try {
      const links = await this.getEvLinks(s);
      const rows = await this.getEvRows(links);
      return (id) => (links.get(id) ?? []).flatMap((sid) => rows.get(sid) ?? []);
    } catch (e) {
      this.deps.log.warn({ err: e }, '[rest-area] 충전소 조회 실패 — 충전 정보 없이 응답');
      return () => [];
    }
  }

  async list(): Promise<RestAreaListResultType> {
    const s = await this.requireSnapshot();
    const evOf = await this.getEv(s);
    const notices = this.noticesOf(s);
    return {
      items: s.areas.map((a) => toSummary(a, s, evOf(a.id), notices.get(a.id) ?? [])),
      shelters: s.shelters.map((r): RestAreaShelterType => ({ ...r, notices: notices.get(r.id) ?? [] })),
      shelterBaseDate: s.shelters.length > 0 ? DROWSY_SHELTERS.baseDate : null,
      routes: s.routes,
      baseDate: s.baseDate,
      loadedAt: s.loadedAt,
      fuelAt: s.fuelAt,
      noticeAt: s.noticeAt,
    };
  }

  async detail(id: string): Promise<RestAreaDetailType> {
    const s = await this.requireSnapshot();
    const a = s.areas.find((x) => x.id === id);
    if (!a) throw new RestAreaServiceError('해당 휴게소를 찾을 수 없습니다.', 404);
    const ev = (await this.getEv(s))(id);
    return {
      ...toSummary(a, s, ev, this.noticesOf(s).get(id) ?? []),
      routeName: s.routes.find((r) => r.code === a.routeCode)?.name ?? '',
      addr: a.addr,
      phone: a.phone,
      parking: a.parking,
      traffic: a.traffic,
      menus: a.menus,
      menuUpdatedAt: a.menuUpdatedAt,
      menuStale: a.menuStale,
      facilities: a.facilities,
      brands: a.brands,
      evStations: ev.map(
        (r): RestAreaEvStationType => ({
          id: r.id,
          name: r.name,
          operator: r.operator,
          chargers: r.chargerCount,
          fast: r.fastCount,
          available: r.availableCount,
        }),
      ),
      baseDate: s.baseDate,
      fuelAt: s.fuelAt,
      noticeAt: s.noticeAt,
    };
  }
}

const toEv = (rows: EvRow[]): RestAreaEvType | null => {
  if (rows.length === 0) return null;
  const statusAt = rows.reduce<Date | null>((acc, r) => (r.statusAt && (!acc || r.statusAt > acc) ? r.statusAt : acc), null);
  const sum = (key: 'chargerCount' | 'fastCount' | 'availableCount'): number => rows.reduce((acc, r) => acc + r[key], 0);
  return { chargers: sum('chargerCount'), fast: sum('fastCount'), available: sum('availableCount'), statusAt: statusAt?.toISOString() ?? null };
};

const toSummary = (a: RestAreaRecord, s: RestAreaSnapshot, ev: EvRow[], notices: RestAreaNoticeType[]): RestAreaSummaryType => ({
  id: a.id,
  name: a.name,
  toward: a.toward,
  kind: a.kind,
  routeCode: a.routeCode,
  dirs: a.dirs,
  seq: a.seq,
  lat: a.lat,
  lng: a.lng,
  headlineMenus: a.headlineMenus,
  menuCount: a.menus.length,
  fuels: s.fuels[a.id] ?? [],
  ev: toEv(ev),
  notices,
  crowd: a.crowd,
});
