import {
  Routes,
  type BusArrivalsResultType,
  type BusNearbyResultType,
  type BusPositionsResultType,
  type BusRouteDetailResultType,
  type BusStationItemType,
  type BusStationSearchResultType,
} from '@repo/api-contract';
import { apiFetch } from './client.js';

// 서울시 버스 정류장 검색/실시간 조회 — friendly 프록시 호출. 공개 라우트(토큰 불필요).
export const busApi = {
  // 이름·번호 검색 — 서버 정류소 자료 우선, 못 찾으면 서울시 API 로 보탠다(2026-12-27).
  // force: 키워드 기억을 무시하고 서울시 API 재호출(강제 새로고침 버튼). true 일 때만 쿼리에 부착 — 기본 검색 URL 을
  // 깨끗하게 유지. near: '가까운 순' 기준점(선택) — 줄 때만 lat·lng 를 붙인다.
  searchStations: (
    q: string,
    opts: { force?: boolean; near?: { lat: number; lng: number } | null } = {},
  ) => {
    const params = new URLSearchParams();
    params.set('q', q);
    if (opts.force) params.set('force', 'true');
    if (opts.near) {
      params.set('lat', String(opts.near.lat));
      params.set('lng', String(opts.near.lng));
    }
    return apiFetch<BusStationSearchResultType>(
      `${Routes.Bus.stationSearch}?${params.toString()}`,
    );
  },
  // 정류장 고유 ID(stId)로 한 곳 — 즐겨찾기·공유 링크로 연 정류장 되살리기. 서버 자료에 없으면 404(ApiError).
  stationById: (stId: string) =>
    apiFetch<BusStationItemType>(Routes.Bus.stationById(encodeURIComponent(stId))),
  // 좌표 기반 주변 정류장 — 반경(m)은 서버 기본 500·상한 1000. 서버가 셀
  // 단위 DB 30일 캐시를 들고 있어 지도 자동 조회도 업스트림을 거의 안 때린다.
  nearbyStations: (lat: number, lng: number, opts: { radius?: number } = {}) => {
    const params = new URLSearchParams();
    params.set('lat', String(lat));
    params.set('lng', String(lng));
    if (opts.radius !== undefined) params.set('radius', String(opts.radius));
    return apiFetch<BusNearbyResultType>(
      `${Routes.Bus.stationsNearby}?${params.toString()}`,
    );
  },
  // 정류소 실시간 도착정보 — 무캐싱 프록시. arsId '0'(가상정류장)은 서버가
  // 400 으로 거절하므로 호출 전 차단은 훅(enabled)이 담당.
  stationArrivals: (arsId: string) =>
    apiFetch<BusArrivalsResultType>(Routes.Bus.stationArrivals(arsId)),
  // 노선 실시간 버스 위치 — opts 생략 시 노선 전체 차량(getBusPosByRtid,
  // 쿼터 비용 동일), 지정 시 구간(서버 제약: endOrd ≥ startOrd, 구간 ≤ 50).
  busPositions: (busRouteId: string, opts?: { startOrd: number; endOrd: number }) => {
    if (!opts) {
      return apiFetch<BusPositionsResultType>(Routes.Bus.busPositions(busRouteId));
    }
    const params = new URLSearchParams();
    params.set('startOrd', String(opts.startOrd));
    params.set('endOrd', String(opts.endOrd));
    return apiFetch<BusPositionsResultType>(
      `${Routes.Bus.busPositions(busRouteId)}?${params.toString()}`,
    );
  },
  // 노선 상세 합본 — 형상(path) + 경유 정류소(stations) + 기본정보(info).
  // 서버가 3콜을 합쳐 DB 30일 캐시로 서빙(형상 정적) — 노선당 최초 1회만 업스트림.
  routeDetail: (busRouteId: string) =>
    apiFetch<BusRouteDetailResultType>(Routes.Bus.routeDetail(busRouteId)),
};
