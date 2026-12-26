// 버스 정류장 검색 + 실시간 도착정보/버스 위치 — 서울시 API 프록시.
//
// 이름·번호 검색은 서버 정류소 자료(마스터, load:bus-stations)를 먼저 본다(2026-12-27) — 거기서 찾으면 서울시 API·
// 한도·키와 무관하게 끝난다(비교·순서는 bus-station-search.ts). 자료가 아직 없거나 거기서 못 찾았을 때만 아래 정책의
// 서울시 API 검색으로 보탠다.
//
// 검색 캐싱 정책 (개발계정 일 1,000건 한도 보호):
//   - TTL 30일 — 정류소 정보는 거의 안 바뀐다.
//   - force(사용자 강제 갱신)라도 60초 내 재수집은 캐시로 응답.
//   - 빈 결과도 검색 행을 남긴다(네거티브 캐싱 — 무의미 키워드 반복 차단).
//   - 업스트림 실패 시 만료된 캐시라도 있으면 'stale' 로 반환(가용성 우선).
//   - 동일 키워드 동시 요청은 in-flight 합류 — 업스트림 1회만 호출.
//   - 일일 업스트림 쿼터 — 단일 인스턴스 전제라 메모리 카운터로 충분(Redis 금지 정책).
// 도착정보/버스 위치는 실시간 프록시 — 15초 마이크로 캐시로 동시 폴링을 흡수하고,
// 업스트림 실패 시 last-known(≤10분)을 stale:true 로 서빙한다(가용성 우선).
// 일일 쿼터는 오퍼레이션별 버킷(검색·도착·위치·노선)이라 검색·노선 상세 남용이 실시간 도착·위치를
// 멈추지 못한다(E-1). 업스트림이 실패한 키는 쿨다운 동안 다시 부르지 않는다(E-V2, lib/upstream-guard).

import { Prisma, type PrismaClient } from '@prisma/client';
import { approxDistanceM, type LatLng } from '@repo/utils';
import { LRUCache } from 'lru-cache';
import { DailyQuota, UpstreamCooldown, retryAfterSec } from '../../lib/upstream-guard.js';
import type {
  BusArrivalEntryType,
  BusArrivalsResultType,
  BusNearbyResultType,
  BusPositionsResultType,
  BusRouteDetailResultType,
  BusRouteInfoType,
  BusRoutePathPointType,
  BusRouteStationItemType,
  BusStationItemType,
  BusStationSearchResultType,
} from '@repo/api-contract';
import {
  arsIdMatchMode,
  busSearchKey,
  isSearchableKey,
  nameLikePattern,
  rankBusStations,
  sortByDistance,
  type BusStationRow,
} from './bus-station-search.js';
import {
  BusApiAuthError,
  BusApiError,
  getBusPositionsByRouteSt,
  getBusPositionsByRtid,
  getRouteInfo,
  getRoutePath,
  getStationArrivals,
  getStationsByName,
  getStationsByRoute,
  toLatLng,
  type BusApiRequestOptions,
  type RawBusPosition,
  type RawBusStation,
  type RawRouteInfo,
  type RawRoutePathPoint,
  type RawRouteStation,
  type RawStationArrival,
} from './bus-api.adapter.js';

export const BUS_SEARCH_TTL_MS = 30 * 24 * 60 * 60 * 1000;
export const FORCE_MIN_INTERVAL_MS = 60_000;
// 응답 상한 — total 은 절단 전 건수 (FE 가 '일부만 표시' 안내).
const MAX_ITEMS = 100;
// 일일 업스트림 쿼터 — 기존 단일 카운터 총량 900(개발계정 1,000 에서 여유)을 업스트림 서비스·오퍼레이션별로
// 나눈다(E-1). 검색·노선 상세를 아무리 불러도 실시간 도착·위치는 멈추지 않는다. 배분은 화면 호출 모형 기준:
// 도착은 정류소 패널이 열린 동안 30초 폴링(15초 마이크로 캐시라 패널당 분당 ≈2콜), 위치는 노선을 추적할 때만
// 15초 폴링(분당 ≈4콜) — 추적은 도착 세션 일부라 세션 평균 도착 ≈2 : 위치 ≈1. 검색(키워드 DB 30일 캐시)과 노선
// 상세(노선 DB 30일 캐시, 3콜)는 처음 보는 키만 업스트림이라 작게. 업스트림 실한도는 서비스별(stationinfo·buspos·
// busRouteInfo 각 1,000)이라 stationinfo(검색+도착 570)도 넘지 않는다. 운영 전체 요청이 하루 ≈700건(2026-05~10
// 로그 10.4만 건)이라 버스 몫은 버킷보다 한참 작다 — 오퍼레이션별 호출 수가 쌓이면 비율을 보정할 것.
export const BUS_QUOTA_LIMITS = { search: 60, arrivals: 510, positions: 240, route: 90 } as const;
export type BusQuotaBucket = keyof typeof BUS_QUOTA_LIMITS;
// 노선 상세(형상+정류소+기본정보)도 사실상 정적 — 검색과 동일 30일 TTL.
export const BUS_ROUTE_TTL_MS = BUS_SEARCH_TTL_MS;
// '노선 없음'(기본정보 0건) 노선 id 네거티브 캐시 — 이 동안 업스트림·쿼터 없이 같은 502. 가짜 id 반복이 매번
// 3콜을 쓰던 경로(E-1: 같은 가짜 id 5회 = 15쿼터). 서로 다른 가짜 id 는 route 버킷이 막는다.
export const BUS_ROUTE_NOT_FOUND_TTL_MS = 24 * 60 * 60_000;
const ROUTE_NOT_FOUND_MAX = 2_000;
// 쿨다운 단위 — data.go.kr 활용신청이 서비스별(정류소정보·버스위치·노선정보)이라 인증·한도 오류도 서비스별.
type BusUpstream = 'stationinfo' | 'buspos' | 'busRouteInfo';

// 실시간(도착/위치) 마이크로 캐시 TTL — 동시 사용자의 업스트림 중복콜을 흡수해
// 일일 쿼터를 지킨다. 실시간성 훼손을 막기 위해 15초로 짧게(지하철과 동일 규율).
export const BUS_REALTIME_MICRO_CACHE_TTL_MS = 15_000;
// last-known stale 상한 — 업스트림 실패(장애·쿼터 소진) 시 마지막 성공본을 이
// 나이까지만 대신 서빙한다(stale:true + FE "○분 전 정보" 안내). 그보다 오래된
// 도착정보는 오정보라 에러가 낫다. 2026-07-13 ws.bus.go.kr 503 장애로 도입.
export const BUS_REALTIME_STALE_MAX_MS = 10 * 60_000;

// 라우트가 HTTP status 로 변환하는 서비스 에러. error-handler 플러그인은
// statusCode >= 500 을 일괄 500 으로 응답하므로 라우트가 직접 코드를 내린다.
export class BusServiceError extends Error {
  constructor(
    message: string,
    readonly statusCode: number,
    opts: { cause?: unknown } = {},
  ) {
    super(message, opts.cause !== undefined ? { cause: opts.cause } : undefined);
    this.name = 'BusServiceError';
  }
}

export interface BusServiceDeps {
  serviceKey: string;
  // 테스트 주입용 — 기본은 실제 서울시 API 어댑터.
  adapter?: {
    getStationsByName: (
      keyword: string,
      opts: BusApiRequestOptions,
    ) => Promise<RawBusStation[]>;
    getStationArrivals?: (
      arsId: string,
      opts: BusApiRequestOptions,
    ) => Promise<RawStationArrival[]>;
    getBusPositionsByRouteSt?: (
      busRouteId: string,
      startOrd: number,
      endOrd: number,
      opts: BusApiRequestOptions,
    ) => Promise<RawBusPosition[]>;
    getBusPositionsByRtid?: (
      busRouteId: string,
      opts: BusApiRequestOptions,
    ) => Promise<RawBusPosition[]>;
    getRoutePath?: (
      busRouteId: string,
      opts: BusApiRequestOptions,
    ) => Promise<RawRoutePathPoint[]>;
    getStationsByRoute?: (
      busRouteId: string,
      opts: BusApiRequestOptions,
    ) => Promise<RawRouteStation[]>;
    getRouteInfo?: (
      busRouteId: string,
      opts: BusApiRequestOptions,
    ) => Promise<RawRouteInfo | null>;
  };
  // 테스트 주입용 — TTL/60초 가드 시간 제어 (가짜 타이머 불필요).
  now?: () => Date;
  // 테스트 주입용 — 모든 버킷에 같은 한도(dailyLimits 가 버킷별로 우선, 기본 BUS_QUOTA_LIMITS).
  dailyLimit?: number;
  dailyLimits?: Partial<Record<BusQuotaBucket, number>>;
}

// 기본정보 0건 — 노선 자체가 없다(계약상 502 유지). 네거티브 캐시 대상이라 다른 실패와 구분한다.
class BusRouteNotFoundError extends Error {
  constructor() {
    super('해당 노선 정보를 찾을 수 없습니다.');
    this.name = 'BusRouteNotFoundError';
  }
}

type CachedSearch = Prisma.BusStationSearchGetPayload<{
  include: { hits: { include: { station: true } } };
}>;

// 도착예정 항목 정규화 — 서울시는 '도착예정 차량 없음'을 vehId '0' 으로
// 표현하므로 null 로 정규화한다. 메시지 자체가 없으면 항목이 없는 것.
const toArrivalEntry = (
  vehId: string | null,
  message: string | null,
): BusArrivalEntryType | null =>
  message === null ? null : { vehId: vehId === '0' ? null : vehId, message };

// 주변 서빙에 필요한 정류소 필드 (dist 는 쿼리 시점 계산).
interface NearbyStation {
  stId: string;
  arsId: string;
  name: string;
  lat: number;
  lng: number;
}

// 정류소 목록 → 쿼리 지점 기준 반경 필터 + dist 계산 + 오름차순.
const serveNearby = (
  stations: NearbyStation[],
  lat: number,
  lng: number,
  radiusM: number,
  fetchedAt: Date,
  source: BusNearbyResultType['source'],
): BusNearbyResultType => {
  const items = stations
    .map((s) => ({ ...s, dist: Math.round(approxDistanceM({ lat, lng }, s)) }))
    .filter((s) => s.dist <= radiusM)
    .sort((a, b) => a.dist - b.dist);
  return {
    items: items.slice(0, MAX_ITEMS),
    total: items.length,
    fetchedAt: fetchedAt.toISOString(),
    source,
  };
};

// 서울시 API 로 보탠 검색 한 번의 결과(절단 전) — 키워드 기억(DB) 또는 방금 받은 응답. 서울시가 준 순서(rank) 그대로.
interface UpstreamSearch {
  stations: BusStationRow[];
  fetchedAt: Date;
  source: 'cache' | 'api' | 'stale';
}

const fromCachedSearch = (cached: CachedSearch, source: 'cache' | 'stale'): UpstreamSearch => ({
  stations: cached.hits.map((h) => ({
    stId: h.station.stId,
    arsId: h.station.arsId,
    name: h.station.name,
    lat: h.station.lat,
    lng: h.station.lng,
  })),
  fetchedAt: cached.fetchedAt,
  source,
});

// 검색 응답 — 상한 100건 절단(total 은 절단 전 건수). near 를 주면 가까운 순으로 다시 늘어세운다(서울시 API 로 보탠
// 결과용 — 서버 자료 결과는 rankBusStations 가 이미 늘어세워 near 없이 넘긴다).
const serveSearch = (
  stations: BusStationRow[],
  fetchedAt: Date,
  source: BusStationSearchResultType['source'],
  near: LatLng | null,
): BusStationSearchResultType => {
  const ordered = near ? sortByDistance(stations, near) : stations;
  return {
    items: ordered.slice(0, MAX_ITEMS).map(({ stId, arsId, name, lat, lng }) => ({ stId, arsId, name, lat, lng })),
    total: ordered.length,
    fetchedAt: fetchedAt.toISOString(),
    source,
  };
};

// ── 5차(노선 보기) 정규화 ────────────────────────────────────────────────
// DB payload 에 담기는 정규화 blob — 서빙 시 busRouteId/fetchedAt/source 만 덧댄다.
interface RouteDetailBlob {
  info: BusRouteInfoType;
  path: BusRoutePathPointType[];
  stations: BusRouteStationItemType[];
}

// 연속 공백을 한 칸으로 접고 trim — corpNm('아진교통  02-955-2321') 정리. 비면 null.
const collapseSpaces = (v: string | null): string | null => {
  if (v === null) return null;
  const t = v.replace(/\s+/g, ' ').trim();
  return t.length > 0 ? t : null;
};

// 'yyyyMMddHHmm(ss)' → 'HH:mm'. 날짜 8자리 뒤 시:분을 취한다(초 유무 무관).
// 공백/자릿수 부족/시분 범위 밖이면 null.
const toHhmm = (v: string | null): string | null => {
  if (v === null) return null;
  const t = v.trim();
  if (!/^\d{12}/.test(t)) return null;
  const hh = t.slice(8, 10);
  const mm = t.slice(10, 12);
  if (Number(hh) > 23 || Number(mm) > 59) return null;
  return `${hh}:${mm}`;
};

const parseFloatOrNull = (v: string | null): number | null => {
  if (v === null) return null;
  const n = Number.parseFloat(v);
  return Number.isFinite(n) ? n : null;
};

const parseIntOrNull = (v: string | null): number | null => {
  if (v === null) return null;
  const n = Number.parseInt(v, 10);
  return Number.isFinite(n) ? n : null;
};

const trimOrNull = (v: string | null): string | null => {
  if (v === null) return null;
  const t = v.trim();
  return t.length > 0 ? t : null;
};

const normalizeRouteInfo = (raw: RawRouteInfo): BusRouteInfoType => ({
  // busRouteAbrv 우선, 비면 busRouteNm, 둘 다 비면 ''.
  routeName: trimOrNull(raw.busRouteAbrv) ?? trimOrNull(raw.busRouteNm) ?? '',
  routeType: raw.routeType ?? '',
  stStationName: raw.stStationNm ?? '',
  edStationName: raw.edStationNm ?? '',
  lengthKm: parseFloatOrNull(raw.length),
  termMin: parseIntOrNull(raw.term),
  firstBusTime: toHhmm(raw.firstBusTm),
  lastBusTime: toHhmm(raw.lastBusTm),
  corpName: collapseSpaces(raw.corpNm),
});

const toRouteResult = (
  busRouteId: string,
  cached: { payload: string; fetchedAt: Date },
  source: 'cache' | 'stale',
): BusRouteDetailResultType => {
  const blob = JSON.parse(cached.payload) as RouteDetailBlob;
  return {
    busRouteId,
    info: blob.info,
    path: blob.path,
    stations: blob.stations,
    fetchedAt: cached.fetchedAt.toISOString(),
    source,
  };
};

export class BusService {
  // 동일 키워드 동시 요청 합류용(서울시 API 로 보태는 검색) — 진행 중 Promise 를 공유하고 finally 에서 제거.
  private readonly inflight = new Map<string, Promise<UpstreamSearch>>();
  // Asia/Seoul 날짜 단위 오퍼레이션별 업스트림 호출 카운터 — 단일 인스턴스 전제(메모리).
  private readonly quota: DailyQuota<BusQuotaBucket>;
  private readonly cooldown = new UpstreamCooldown();
  // 실시간(도착/위치) 키 단위 15초 마이크로 캐시 + in-flight 합류 — 동시 폴링의
  // 업스트림 중복콜을 흡수한다(지하철 fetchRealtime 골격 이식). 쿼터는 캐시 미스 시만.
  private readonly realtimeCache = new Map<
    string,
    { data: unknown[]; fetchedAt: Date; expiresAt: number }
  >();
  private readonly realtimeInflight = new Map<
    string,
    Promise<{ data: unknown[]; fetchedAt: Date }>
  >();
  // 노선 상세 — 같은 id 동시 요청 합류 + '노선 없음' 네거티브 캐시(값 = 풀리는 시각 ms).
  private readonly routeInflight = new Map<string, Promise<BusRouteDetailResultType>>();
  private readonly routeNotFound = new LRUCache<string, number>({ max: ROUTE_NOT_FOUND_MAX });

  constructor(
    private readonly prisma: PrismaClient,
    private readonly deps: BusServiceDeps,
  ) {
    const limits = {} as Record<BusQuotaBucket, number>;
    for (const b of Object.keys(BUS_QUOTA_LIMITS) as BusQuotaBucket[]) {
      limits[b] = deps.dailyLimits?.[b] ?? deps.dailyLimit ?? BUS_QUOTA_LIMITS[b];
    }
    this.quota = new DailyQuota(
      limits,
      () =>
        new BusServiceError(
          '서울시 버스 API 일일 호출 한도를 소진해 요청을 처리할 수 없습니다. 내일 다시 시도해주세요.',
          503,
        ),
    );
  }

  // 쿨다운 중 응답(last-known 도 없을 때) — 업스트림을 부르지 않은 503.
  private cooldownError(blockedUntil: number, nowMs: number): BusServiceError {
    return new BusServiceError(
      `서울시 버스 API 가 응답하지 않아 잠시 조회를 멈췄습니다. ${retryAfterSec(blockedUntil, nowMs)}초 뒤 다시 시도해 주세요.`,
      503,
    );
  }

  // 업스트림 실패만 쿨다운 — 인증·한도 오류(BusApiAuthError)는 그 서비스 전체를, 나머지는 그 키만 쉰다.
  // 쿨다운은 실패한 시각부터 잰다 — 조회 시작 시각으로 재면 오래 걸려 실패한 호출은 기록하는 순간 이미 풀려 있다.
  private recordFailure(upstream: BusUpstream, key: string, e: unknown): void {
    const failedAtMs = (this.deps.now?.() ?? new Date()).getTime();
    if (e instanceof BusApiError) this.cooldown.failure(upstream, key, failedAtMs, e instanceof BusApiAuthError);
  }

  // 이름·번호 검색 — 서버 정류소 자료(마스터) 먼저, 거기서 못 찾았거나 자료가 아직 없으면 서울시 API 로 보탠다
  // (2026-12-27). near = '가까운 순' 기준점(선택).
  async searchStations(
    q: string,
    force: boolean,
    near: LatLng | null = null,
  ): Promise<BusStationSearchResultType> {
    // 1차 방어는 스키마(BusStationSearchQuery 가 NFC 정규화 후 길이 검증) —
    // 여기는 라우트 밖 호출자 대비 이중 방어 + in-flight/캐시 키 정규화.
    const keyword = q.trim().normalize('NFC');
    const key = busSearchKey(keyword);
    // 적재 이력이 있어야 '전 정류소 자료'다 — 없으면 BusStation 에 있는 건 서울시 API 검색으로 흘러든 일부뿐이라
    // 거기서 찾은 결과를 믿을 수 없다(주변 조회와 같은 판정).
    const sync = await this.prisma.busMasterSync.findFirst({ orderBy: { loadedAt: 'desc' } });

    // 문장부호뿐이거나 조합 중인 낱자모("강ㄴ")가 섞인 검색어 — 정류소 이름엔 그런 글자가 없어 어디서도 찾을 것이
    // 없다. 서울시 API·한도를 쓰지 않고 빈 결과(입력하면 바로 찾는 화면의 중간 입력).
    if (!isSearchableKey(key)) {
      return serveSearch([], sync?.loadedAt ?? this.deps.now?.() ?? new Date(), 'db', null);
    }

    if (sync) {
      const hits = await this.searchMaster(key, near);
      if (hits.length > 0) return serveSearch(hits, sync.loadedAt, 'db', null);
    }

    // 자료가 아직 없거나 거기서 못 찾았다 — 종전 검색(서울시 API, 키워드 30일 기억·하루 한도·실패 쿨다운·stale)
    // 그대로. 키가 없거나 한도가 바닥나면 지금처럼 503(사람 문구)이다.
    if (!this.deps.serviceKey) {
      throw new BusServiceError(
        'DATA_GO_KR_API_KEY 가 설정되지 않아 버스 정류장 검색을 사용할 수 없습니다.',
        503,
      );
    }
    const found = await this.searchUpstream(keyword, force);
    return serveSearch(found.stations, found.fetchedAt, found.source, near);
  }

  // 서버 정류소 자료에서 찾기 — SQL 로 이름 상위집합(LIKE)·번호를 거른 뒤 정확한 비교와 순서는 rankBusStations.
  // 가상정류장(arsId '0', 서울시 API 검색으로 흘러든 미정차 행)은 도착정보가 없어 빼고(주변 조회와 같다), 그런
  // 정류장만 맞는 검색어는 0건이 되어 종전처럼 서울시 API 결과로 보인다.
  private async searchMaster(key: string, near: LatLng | null): Promise<BusStationRow[]> {
    const arsMode = arsIdMatchMode(key);
    const arsCond =
      arsMode === 'exact'
        ? Prisma.sql` OR "arsId" = ${key}`
        : arsMode === 'prefix'
          ? Prisma.sql` OR "arsId" LIKE ${`${key}%`}`
          : Prisma.empty;
    const rows = await this.prisma.$queryRaw<BusStationRow[]>(
      Prisma.sql`SELECT "stId", "arsId", "name", "lat", "lng" FROM "bus_stations"
        WHERE "arsId" <> '0' AND ("name" LIKE ${nameLikePattern(key)}${arsCond})`,
    );
    return rankBusStations(rows, key, near);
  }

  // 정류장 고유 ID(stId) 한 곳 — 즐겨찾기·공유 링크로 연 정류장을 다른 기기에서도 되살린다(2026-12-27). 서버 정류소
  // 자료(마스터 + 서울시 API 검색으로 받아 둔 행)만 보고 업스트림은 부르지 않는다. 없으면 404.
  async getStation(stId: string): Promise<BusStationItemType> {
    const row = await this.prisma.busStation.findUnique({
      where: { stId },
      select: { stId: true, arsId: true, name: true, lat: true, lng: true },
    });
    if (!row) throw new BusServiceError('정류장 정보를 찾을 수 없습니다.', 404);
    return row;
  }

  // 서울시 API 로 보태는 검색 — 같은 키워드 동시 요청은 한 번의 수집에 합류.
  private searchUpstream(keyword: string, force: boolean): Promise<UpstreamSearch> {
    const existing = this.inflight.get(keyword);
    if (existing) return existing;
    const task = this.executeSearch(keyword, force).finally(() => {
      this.inflight.delete(keyword);
    });
    this.inflight.set(keyword, task);
    return task;
  }

  private async executeSearch(keyword: string, force: boolean): Promise<UpstreamSearch> {
    const now = this.deps.now?.() ?? new Date();

    const cached = await this.prisma.busStationSearch.findUnique({
      where: { keyword },
      include: { hits: { include: { station: true }, orderBy: { rank: 'asc' } } },
    });

    if (cached) {
      const ageMs = now.getTime() - cached.fetchedAt.getTime();
      if (!force && ageMs < BUS_SEARCH_TTL_MS) return fromCachedSearch(cached, 'cache');
      // force 라도 60초 내 재수집은 캐시로 — 갱신 버튼 연타로 한도 소진 방지.
      if (force && ageMs < FORCE_MIN_INTERVAL_MS) return fromCachedSearch(cached, 'cache');
    }

    // 실패 쿨다운 — 업스트림·쿼터 없이 만료 캐시(stale)나 503.
    const cooldownKey = `search:${keyword}`;
    const blockedUntil = this.cooldown.blockedUntil('stationinfo', cooldownKey, now.getTime());
    if (blockedUntil !== null) {
      if (cached) return fromCachedSearch(cached, 'stale');
      throw this.cooldownError(blockedUntil, now.getTime());
    }

    // 일일 쿼터 가드(검색 버킷) — 한도 초과 시 업스트림 호출 없이 만료 캐시(stale)나 503.
    // consume 은 초과 시 소비 없이 throw 하므로 stale 폴백이 쿼터를 안 먹는다.
    try {
      this.quota.consume('search', now);
    } catch (e) {
      if (cached) return fromCachedSearch(cached, 'stale');
      throw e;
    }

    const fetchStations = this.deps.adapter?.getStationsByName ?? getStationsByName;
    let raw: RawBusStation[];
    try {
      raw = await fetchStations(keyword, { serviceKey: this.deps.serviceKey });
      this.cooldown.success('stationinfo', cooldownKey);
    } catch (e) {
      this.recordFailure('stationinfo', cooldownKey, e);
      // 만료된 캐시라도 있으면 stale 로 반환 — 업스트림 장애에 검색이 통째로
      // 죽는 것보다 오래된 정류소 목록이 낫다.
      if (cached) return fromCachedSearch(cached, 'stale');
      if (e instanceof BusApiError) throw e; // statusCode 502/503 내장
      throw new BusServiceError(
        e instanceof Error ? e.message : '버스 API 호출 실패',
        502,
        { cause: e },
      );
    }

    // 좌표 정규화 실패(WGS84 범위 밖/누락) 행은 drop — 계약(lat 33~39)을
    // 만족할 수 없어 직렬화에서 어차피 막힌다. stId 중복은 첫 등장(상위 rank)
    // 만 채택 — hits 복합 PK 충돌 방지.
    const seen = new Set<string>();
    const stations: BusStationRow[] = [];
    for (const r of raw) {
      const coord = toLatLng(r);
      if (!coord || seen.has(r.stId)) continue;
      seen.add(r.stId);
      stations.push({
        stId: r.stId,
        arsId: r.arsId,
        name: r.stNm,
        lat: coord.lat,
        lng: coord.lng,
      });
    }

    // 전량 좌표 정규화 실패 = TM-only 응답 신호 — 빈 결과로 30일 네거티브
    // 캐싱하면 박제되므로 캐시 기록 없이 502 (만료 캐시가 있으면 stale 우선).
    // raw 자체가 빈 경우(진짜 결과 없음)는 아래에서 기존대로 네거티브 캐싱.
    if (raw.length > 0 && stations.length === 0) {
      if (cached) return fromCachedSearch(cached, 'stale');
      throw new BusServiceError(
        '좌표 정규화 실패 — 서울시 응답이 WGS84 가 아닙니다(좌표계 미지원, probe:bus 확인 필요).',
        502,
      );
    }

    // 빈 결과도 검색 행을 남긴다 — 네거티브 캐싱.
    await this.prisma.$transaction(async (tx) => {
      for (const s of stations) {
        await tx.busStation.upsert({
          where: { stId: s.stId },
          create: s,
          update: { arsId: s.arsId, name: s.name, lat: s.lat, lng: s.lng },
        });
      }
      const search = await tx.busStationSearch.upsert({
        where: { keyword },
        create: { keyword, fetchedAt: now },
        update: { fetchedAt: now },
      });
      await tx.busStationSearchHit.deleteMany({ where: { searchId: search.id } });
      if (stations.length > 0) {
        await tx.busStationSearchHit.createMany({
          data: stations.map((s, i) => ({ searchId: search.id, stId: s.stId, rank: i })),
        });
      }
    });

    return { stations, fetchedAt: now, source: 'api' };
  }

  // 실시간 키 1개 — 캐시 히트 시 fetchedAt 보존, 미스는 in-flight 합류(같은 키 동시
  // 요청 업스트림 1콜). 쿼터는 실제 업스트림 직전(미스 확정)에만 소비. 도착/위치 공용
  // (버킷·업스트림 서비스만 다르다).
  private fetchRealtime<T>(
    key: string,
    bucket: BusQuotaBucket,
    upstream: BusUpstream,
    now: Date,
    load: () => Promise<T[]>,
  ): Promise<{ data: T[]; fetchedAt: Date; stale: boolean }> {
    const cached = this.realtimeCache.get(key);
    if (cached && now.getTime() <= cached.expiresAt) {
      return Promise.resolve({
        data: cached.data as T[],
        fetchedAt: cached.fetchedAt,
        stale: false,
      });
    }
    // 만료 엔트리는 지우지 않는다 — 업스트림 실패 시 last-known 폴백 재료.
    // 대신 stale 상한을 넘긴 전 키를 청소해 메모리 무한 증가를 막는다.
    for (const [k, v] of this.realtimeCache) {
      if (now.getTime() - v.fetchedAt.getTime() > BUS_REALTIME_STALE_MAX_MS) {
        this.realtimeCache.delete(k);
      }
    }

    const existing = this.realtimeInflight.get(key) as
      | Promise<{ data: T[]; fetchedAt: Date; stale: boolean }>
      | undefined;
    if (existing) return existing;

    const task = this.loadRealtime(key, bucket, upstream, now, load).finally(() => {
      this.realtimeInflight.delete(key);
    });
    this.realtimeInflight.set(
      key,
      task as Promise<{ data: unknown[]; fetchedAt: Date; stale: boolean }>,
    );
    return task;
  }

  private async loadRealtime<T>(
    key: string,
    bucket: BusQuotaBucket,
    upstream: BusUpstream,
    now: Date,
    load: () => Promise<T[]>,
  ): Promise<{ data: T[]; fetchedAt: Date; stale: boolean }> {
    const nowMs = now.getTime();
    try {
      // 실패 쿨다운 중이면 업스트림·쿼터 없이 아래 last-known(또는 503)으로(E-V2).
      const blockedUntil = this.cooldown.blockedUntil(upstream, key, nowMs);
      if (blockedUntil !== null) throw this.cooldownError(blockedUntil, nowMs);
      this.quota.consume(bucket, now); // 캐시 미스 확정 — 실제 업스트림 콜 직전에만 쿼터 소비.
      const data = await load();
      this.cooldown.success(upstream, key);
      this.realtimeCache.set(key, {
        data,
        fetchedAt: now,
        expiresAt: nowMs + BUS_REALTIME_MICRO_CACHE_TTL_MS,
      });
      return { data, fetchedAt: now, stale: false };
    } catch (e) {
      this.recordFailure(upstream, key, e);
      // 업스트림 실패(서울시 장애)·쿼터 소진·쿨다운 — 상한(10분) 내 last-known 이 있으면
      // stale 로 서빙(가용성 우선, 검색의 stale 정책과 동일 정신). 없으면 그대로
      // 던져 라우트가 502/503 을 내린다.
      const lastKnown = this.realtimeCache.get(key);
      if (
        lastKnown &&
        now.getTime() - lastKnown.fetchedAt.getTime() <= BUS_REALTIME_STALE_MAX_MS
      ) {
        return { data: lastKnown.data as T[], fetchedAt: lastKnown.fetchedAt, stale: true };
      }
      throw e;
    }
  }

  // 좌표 기반 주변 정류장 — 로컬 마스터(busStopLocationXyInfo, load:bus-stations
  // 적재) 바운딩박스 조회. 지하철 nearby 와 동일 설계: 업스트림 0콜이라 서울시
  // 실시간 API 장애·쿼터·키와 무관하다(2026-07-13 ws.bus.go.kr 503 장애로 전환).
  async getNearbyStations(
    lat: number,
    lng: number,
    radiusM: number,
  ): Promise<BusNearbyResultType> {
    // 등거리 근사 바운딩박스 — 경도는 위도만큼 좁아지므로 cos 보정.
    const degLat = radiusM / 111_320;
    const degLng = radiusM / (111_320 * Math.cos((lat * Math.PI) / 180));

    const [rows, sync] = await Promise.all([
      this.prisma.busStation.findMany({
        where: {
          lat: { gte: lat - degLat, lte: lat + degLat },
          lng: { gte: lng - degLng, lte: lng + degLng },
          // 가상정류장(arsId '0' — ws 검색 캐시로 흘러든 미정차 행) 제외:
          // 도착정보 조회가 불가해 주변 목록에 실어봐야 죽은 항목이다.
          // 마스터 행은 전부 5자리 arsId 라 영향 없음(실측 2026-07-13).
          arsId: { not: '0' },
        },
      }),
      this.prisma.busMasterSync.findFirst({ orderBy: { loadedAt: 'desc' } }),
    ]);

    // 마스터 미적재는 503 — BusStation 에 검색 캐시로 흘러든 부분집합이 있어도
    // 전 정류소 커버리지가 아니라 주변 조회 결과로 신뢰할 수 없다.
    if (!sync) {
      throw new BusServiceError(
        '버스 정류소 마스터가 없습니다 — load:bus-stations 실행 필요',
        503,
      );
    }

    return serveNearby(rows, lat, lng, radiusM, sync.loadedAt, 'db');
  }

  // 정류소 실시간 도착정보 — 15초 마이크로 캐시 프록시. 업스트림 실패 시
  // last-known(≤10분)을 stale 로 서빙하고, 그것도 없으면 BusApiError
  // (statusCode 내장)가 그대로 라우트에 전달된다.
  async getArrivals(arsId: string): Promise<BusArrivalsResultType> {
    if (!this.deps.serviceKey) {
      throw new BusServiceError(
        'DATA_GO_KR_API_KEY 가 설정되지 않아 버스 도착정보 조회를 사용할 수 없습니다.',
        503,
      );
    }
    const now = this.deps.now?.() ?? new Date();
    const serviceKey = this.deps.serviceKey;
    const fetchArrivals = this.deps.adapter?.getStationArrivals ?? getStationArrivals;
    // 15초 마이크로 캐시 + in-flight 합류 — 동시/연속 폴링의 업스트림 중복콜 흡수.
    const { data, fetchedAt, stale } = await this.fetchRealtime(
      `arrivals:${arsId}`,
      'arrivals',
      'stationinfo',
      now,
      () => fetchArrivals(arsId, { serviceKey }),
    );

    return {
      arsId,
      items: data.map((r) => ({
        busRouteId: r.busRouteId,
        routeName: r.rtNm ?? '',
        routeAbbr: trimOrNull(r.busRouteAbrv),
        direction: trimOrNull(r.adirection),
        routeType: trimOrNull(r.routeType),
        staOrd: r.staOrd,
        first: toArrivalEntry(r.vehId1, r.arrmsg1),
        second: toArrivalEntry(r.vehId2, r.arrmsg2),
      })),
      fetchedAt: fetchedAt.toISOString(),
      stale,
    };
  }

  // 노선 실시간 버스 위치 — 무캐싱 프록시 (가드/에러 정책은 도착정보와 동일).
  // startOrd/endOrd 지정 시 구간(getBusPosByRouteSt), 둘 다 생략 시 노선 전체
  // (getBusPosByRtid) — 업스트림 둘 다 1콜이라 쿼터 비용 동일. 페어 검증은
  // 라우트 zod(BusPositionsQuery)가 담당하고, 여기선 startOrd 유무만 본다.
  async getPositions(
    busRouteId: string,
    startOrd?: number,
    endOrd?: number,
  ): Promise<BusPositionsResultType> {
    if (!this.deps.serviceKey) {
      throw new BusServiceError(
        'DATA_GO_KR_API_KEY 가 설정되지 않아 버스 위치 조회를 사용할 수 없습니다.',
        503,
      );
    }
    const now = this.deps.now?.() ?? new Date();
    const serviceKey = this.deps.serviceKey;
    // 15초 마이크로 캐시 + in-flight 합류(구간별 키). 쿼터는 캐시 미스 시에만 소비.
    const load = (): Promise<RawBusPosition[]> => {
      if (startOrd !== undefined && endOrd !== undefined) {
        const fetchPositions =
          this.deps.adapter?.getBusPositionsByRouteSt ?? getBusPositionsByRouteSt;
        return fetchPositions(busRouteId, startOrd, endOrd, { serviceKey });
      }
      const fetchAll = this.deps.adapter?.getBusPositionsByRtid ?? getBusPositionsByRtid;
      return fetchAll(busRouteId, { serviceKey });
    };
    const key = `positions:${busRouteId}:${startOrd ?? ''}:${endOrd ?? ''}`;
    const { data: raw, fetchedAt, stale } = await this.fetchRealtime(
      key,
      'positions',
      'buspos',
      now,
      load,
    );

    // 검색과 동일 정책 — 좌표 정규화 실패(WGS84 쌍 없음)나 vehId 누락 행은
    // 계약(lat 33~39, vehId min 1)을 만족할 수 없어 drop.
    const items: BusPositionsResultType['items'] = [];
    for (const r of raw) {
      const coord = toLatLng(r);
      if (!coord || r.vehId === null) continue;
      items.push({
        vehId: r.vehId,
        plainNo: r.plainNo,
        lat: coord.lat,
        lng: coord.lng,
        sectOrd: r.sectOrd,
        stopFlag: r.stopFlag,
      });
    }

    return { busRouteId, items, fetchedAt: fetchedAt.toISOString(), stale };
  }

  // 노선 상세 — 형상+경유 정류소+기본정보 합본. busRouteInfo 3콜을 한 번에
  // 수집해 정규화 blob 을 DB 30일 캐싱한다(노선당 최초 1회만 업스트림, 쿼터 3).
  // 실패/쿼터 소진 시 만료 캐시라도 있으면 stale — 검색·주변과 동일 정책. 같은 id
  // 동시 요청은 한 번의 수집에 합류한다(E-1).
  async getRouteDetail(busRouteId: string): Promise<BusRouteDetailResultType> {
    if (!this.deps.serviceKey) {
      throw new BusServiceError(
        'DATA_GO_KR_API_KEY 가 설정되지 않아 노선 조회를 사용할 수 없습니다.',
        503,
      );
    }
    const existing = this.routeInflight.get(busRouteId);
    if (existing) return existing;
    const task = this.loadRouteDetail(busRouteId).finally(() => {
      this.routeInflight.delete(busRouteId);
    });
    this.routeInflight.set(busRouteId, task);
    return task;
  }

  private async loadRouteDetail(busRouteId: string): Promise<BusRouteDetailResultType> {
    const now = this.deps.now?.() ?? new Date();
    const nowMs = now.getTime();

    const cached = await this.prisma.busRouteShape.findUnique({ where: { busRouteId } });
    if (cached && nowMs - cached.fetchedAt.getTime() < BUS_ROUTE_TTL_MS) {
      return toRouteResult(busRouteId, cached, 'cache');
    }

    // '노선 없음' 네거티브 캐시 · 실패 쿨다운 — 업스트림·쿼터 없이 stale 이나 에러.
    const notFoundUntil = this.routeNotFound.get(busRouteId);
    if (notFoundUntil !== undefined && nowMs < notFoundUntil) {
      if (cached) return toRouteResult(busRouteId, cached, 'stale');
      throw new BusServiceError('해당 노선 정보를 찾을 수 없습니다.', 502);
    }
    const cooldownKey = `route:${busRouteId}`;
    const blockedUntil = this.cooldown.blockedUntil('busRouteInfo', cooldownKey, nowMs);
    if (blockedUntil !== null) {
      if (cached) return toRouteResult(busRouteId, cached, 'stale');
      throw this.cooldownError(blockedUntil, nowMs);
    }

    // 3콜분 쿼터를 한 번에 소비 — 중간에 소진돼 1콜만 하고 실패하는 걸 막는다.
    // 소진 시 만료 캐시가 있으면 stale, 없으면 503(consume throw, 소비 없음).
    try {
      this.quota.consume('route', now, 3);
    } catch (e) {
      if (cached) return toRouteResult(busRouteId, cached, 'stale');
      throw e;
    }

    let blob: RouteDetailBlob;
    try {
      blob = await this.collectRouteDetail(busRouteId);
      this.cooldown.success('busRouteInfo', cooldownKey);
    } catch (e) {
      if (e instanceof BusRouteNotFoundError) {
        this.routeNotFound.set(busRouteId, nowMs + BUS_ROUTE_NOT_FOUND_TTL_MS);
      } else {
        this.recordFailure('busRouteInfo', cooldownKey, e);
      }
      // 업스트림/정규화 실패 — 만료 캐시라도 있으면 stale 로 가용성 우선.
      if (cached) return toRouteResult(busRouteId, cached, 'stale');
      if (e instanceof BusRouteNotFoundError) throw new BusServiceError(e.message, 502);
      if (e instanceof BusApiError || e instanceof BusServiceError) throw e;
      throw new BusServiceError(
        e instanceof Error ? e.message : '버스 API 호출 실패',
        502,
        { cause: e },
      );
    }

    await this.prisma.busRouteShape.upsert({
      where: { busRouteId },
      create: { busRouteId, payload: JSON.stringify(blob), fetchedAt: now },
      update: { payload: JSON.stringify(blob), fetchedAt: now },
    });

    return {
      busRouteId,
      info: blob.info,
      path: blob.path,
      stations: blob.stations,
      fetchedAt: now.toISOString(),
      source: 'api',
    };
  }

  // 업스트림 3콜 + 정규화. 쿼터는 호출측(getRouteDetail)이 이미 소비했다.
  private async collectRouteDetail(busRouteId: string): Promise<RouteDetailBlob> {
    const fetchPath = this.deps.adapter?.getRoutePath ?? getRoutePath;
    const fetchStations = this.deps.adapter?.getStationsByRoute ?? getStationsByRoute;
    const fetchInfo = this.deps.adapter?.getRouteInfo ?? getRouteInfo;
    const key = { serviceKey: this.deps.serviceKey };

    const [rawPath, rawStations, rawInfo] = await Promise.all([
      fetchPath(busRouteId, key),
      fetchStations(busRouteId, key),
      fetchInfo(busRouteId, key),
    ]);

    // 기본정보가 없으면 사실상 존재하지 않는 노선 — 계약상 info 는 필수라 502(호출측이 네거티브 캐싱).
    if (!rawInfo) throw new BusRouteNotFoundError();

    // 형상: no 오름차순 + 좌표 정규화 실패 점 drop(검색과 동일 정책).
    const path: BusRoutePathPointType[] = [...rawPath]
      .sort((a, b) => (a.no ?? Number.POSITIVE_INFINITY) - (b.no ?? Number.POSITIVE_INFINITY))
      .map((p) => toLatLng(p))
      .filter((c): c is BusRoutePathPointType => c !== null);

    // 정류소: seq 오름차순 + 좌표/seq 없는 행 drop. isTurnPoint=transYn 'Y'.
    const stations: BusRouteStationItemType[] = [...rawStations]
      .sort((a, b) => (a.seq ?? Number.POSITIVE_INFINITY) - (b.seq ?? Number.POSITIVE_INFINITY))
      .map((s): BusRouteStationItemType | null => {
        const coord = toLatLng(s);
        if (!coord || s.seq === null) return null;
        return {
          seq: s.seq,
          stId: s.stId,
          arsId: s.arsId,
          name: s.stNm,
          lat: coord.lat,
          lng: coord.lng,
          direction: s.direction ?? '',
          isTurnPoint: s.transYn === 'Y',
        };
      })
      .filter((s): s is BusRouteStationItemType => s !== null);

    return { info: normalizeRouteInfo(rawInfo), path, stations };
  }
}
