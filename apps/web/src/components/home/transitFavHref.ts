import type { TransitFavTarget } from '~/components/transit/TransitFavoritesSection';

/**
 * 홈 즐겨찾는 정류장·역의 '이동'(↗) 주소(2026-12-27) — 버스·지하철 화면이 서로 넘길 때와 같은 주소 규칙: 버스는
 * /bus?stId=[&routeId=], 지하철(역·역×호선)은 /subway?stn=. 새 주소 규칙을 만들지 않는다.
 */
export const transitFavHref = (target: TransitFavTarget): string => {
  switch (target.kind) {
    case 'bus-station':
      return `/bus?${new URLSearchParams({ stId: target.stId }).toString()}`;
    case 'bus-route':
      return `/bus?${new URLSearchParams({ stId: target.stId, routeId: target.busRouteId }).toString()}`;
    case 'subway-station':
    case 'subway-line':
      return `/subway?${new URLSearchParams({ stn: target.stationId }).toString()}`;
  }
};
