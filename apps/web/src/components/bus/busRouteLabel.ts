// 버스 노선 표기 도우미 — 버스 도착 행(BusArrivalPanel)·맛집 가는 법(TransitTab)·지도 차량 알약이 같이 쓴다.

// 짧은 노선 번호 — busRouteAbrv('5001예'), 없으면 rtNm('5001(예약)용인'). 서울 노선은 둘이 같고, 경기·광역은 rtNm 에
// 지역·예약 표기가 붙어 길다(2026-12-27 — 도착 행이 긴 이름만 보였다).
export const busRouteShortName = (it: { routeAbbr: string | null; routeName: string }): string => it.routeAbbr || it.routeName;

// 서울시 노선 유형 코드(도착정보 routeType·노선 상세 info.routeType 같은 코드표) → 이름. 색은 @repo/utils busRouteTypeColor.
const ROUTE_TYPE_NAME: Record<string, string> = {
  '1': '공항',
  '2': '마을',
  '3': '간선',
  '4': '지선',
  '5': '순환',
  '6': '광역',
  '7': '인천',
  '8': '경기',
  '0': '공용',
};
export const busRouteTypeName = (routeType: string | null): string | null => (routeType ? (ROUTE_TYPE_NAME[routeType] ?? null) : null);
