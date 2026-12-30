import type { RestAreaDirType, RestAreaListResultType, RestAreaNoticeType, RestAreaSummaryType } from '@repo/api-contract';
import { approxDistanceM, buildRestAreaMarkerDataUrl, formatRestAreaDate, isRestAreaDir, restAreaClosedNotice, restAreaFuelOpen, restAreaTowardLabel, type LatLng } from '@repo/utils';
import type { MapMarker } from '~/components/restaurant/MapCanvas';

// 휴게소 레이어의 화면 계산(순수 함수) — 주소의 노선 고르기, 목록에 올릴 순서, 지도 마커.

// 노선 고르기 — 주소의 ?rr=노선코드.방향("0010.fwd"). 방향을 고를 수 없는 노선(순환선 등)은 코드만.
export interface RestRouteSel {
  code: string;
  dir: RestAreaDirType | null;
}
export const parseRestRoute = (raw: string | null): RestRouteSel | null => {
  const m = /^(\d{4})(?:\.(\w+))?$/.exec(raw ?? '');
  return m ? { code: m[1]!, dir: isRestAreaDir(m[2]) ? m[2] : null } : null;
};
export const formatRestRoute = (sel: RestRouteSel | null): string | null => (sel ? (sel.dir ? `${sel.code}.${sel.dir}` : sel.code) : null);

export interface RestAreaRowItem {
  area: RestAreaSummaryType;
  // 노선을 고르지 않았을 때만 — 지도 중심에서 직선거리(m).
  distM: number | null;
}
export const REST_NEAREST_LIMIT = 12;

// 목록 — 노선을 골랐으면 그 방향으로 갈 때 만나는 순서, 아니면 지도 중심에서 가까운 순.
export const restAreaRows = (data: RestAreaListResultType, sel: RestRouteSel | null, center: LatLng): RestAreaRowItem[] => {
  if (sel) {
    const on = data.items.filter((a) => a.routeCode === sel.code && (sel.dir === null || a.dirs.includes(sel.dir)));
    on.sort((a, b) => (sel.dir === 'bwd' ? b.seq - a.seq : a.seq - b.seq));
    return on.map((area) => ({ area, distM: null }));
  }
  return data.items
    .flatMap((area) => (area.lat !== null && area.lng !== null ? [{ area, distM: Math.round(approxDistanceM(center, { lat: area.lat, lng: area.lng })) }] : []))
    .sort((a, b) => a.distM - b.distM)
    .slice(0, REST_NEAREST_LIMIT);
};

// 노선 하나의 좌표 전부(양방향) — 지도를 노선에 맞출 때.
export const restAreaCoords = (data: RestAreaListResultType, routeCode: string): LatLng[] =>
  data.items.flatMap((a) => (a.routeCode === routeCode && a.lat !== null && a.lng !== null ? [{ lat: a.lat, lng: a.lng }] : []));

export const restAreaTitle = (a: Pick<RestAreaSummaryType, 'name'>): string => `${a.name}휴게소`;

// 그 방향에서 휘발유가 가장 싼 곳 — 노선을 골랐을 때만. 차이가 50원보다 작으면(28개 방향 중 16개, 40L 에 2천 원 미만) 알리지 않는다.
// 지금 기름을 넣을 수 없는 곳은 뺀다. 값이 같으면 모두.
export const REST_CHEAPEST_MIN_GAP = 50;
export const cheapestFuelIds = (rows: readonly RestAreaRowItem[]): ReadonlySet<string> => {
  const prices = rows.flatMap(({ area }) => {
    if (!restAreaFuelOpen(area.notices)) return [];
    const values = area.fuels.flatMap((f) => (f.gasoline !== null ? [f.gasoline] : []));
    return values.length > 0 ? [{ id: area.id, price: Math.min(...values) }] : [];
  });
  if (prices.length < 2) return new Set();
  const min = Math.min(...prices.map((p) => p.price));
  if (Math.max(...prices.map((p) => p.price)) - min < REST_CHEAPEST_MIN_GAP) return new Set();
  return new Set(prices.filter((p) => p.price === min).map((p) => p.id));
};

// 한국 날짜 'YYYY-MM-DD' — 공지의 '올해' 판단.
export const kstToday = (): string => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Seoul' });

// 공지 기간 — "2027년 1월 31일까지" · "1월 10일부터". 날짜가 없으면 null.
export const noticeWhen = (n: Pick<RestAreaNoticeType, 'from' | 'until'>): string | null => {
  const today = kstToday();
  const parts = [n.from && `${formatRestAreaDate(n.from, today)}부터`, n.until && `${formatRestAreaDate(n.until, today)}까지`].filter(Boolean);
  return parts.length > 0 ? parts.join(' ') : null;
};

const ICON = { src: buildRestAreaMarkerDataUrl(false), selectedSrc: buildRestAreaMarkerDataUrl(true) };
const CLOSED_ICON = { src: buildRestAreaMarkerDataUrl(false, true), selectedSrc: buildRestAreaMarkerDataUrl(true, true) };
const MARKER_PREFIX = 'rest:';
export const restMarkerId = (id: string): string => `${MARKER_PREFIX}${id}`;
export const parseRestMarkerId = (markerId: string | null): string | null =>
  markerId?.startsWith(MARKER_PREFIX) && markerId.length > MARKER_PREFIX.length ? markerId.slice(MARKER_PREFIX.length) : null;

// 전국 270곳 남짓이라 묶지 않고 전부 점으로. 노선을 고르면 그 노선만 남긴다. 다른 레이어의 숫자 버블 위에 그린다.
export const buildRestAreaMarkers = (data: RestAreaListResultType | undefined, sel: RestRouteSel | null): MapMarker[] =>
  (data?.items ?? []).flatMap((a) => {
    if (a.lat === null || a.lng === null) return [];
    if (sel && (a.routeCode !== sel.code || (sel.dir !== null && !a.dirs.includes(sel.dir)))) return [];
    const toward = restAreaTowardLabel(a.toward);
    const closed = restAreaClosedNotice(a.notices) !== null;
    return [
      {
        id: restMarkerId(a.id),
        lat: a.lat,
        lng: a.lng,
        // 고른 방향이 있으면 다 같은 쪽이라 이름만.
        label: `${toward && !sel?.dir ? `${a.name} · ${toward}` : a.name}${closed ? ' (이용 불가)' : ''}`,
        icon: closed ? CLOSED_ICON : ICON,
        labelZoom: sel ? 8 : 11,
        compactScale: 0.6,
        zIndex: 10,
      },
    ];
  });

// '12월 30일 17:50' — 유가·충전기 기준 시각.
export const formatRestAreaTime = (iso: string | null): string | null => {
  const d = iso ? new Date(iso) : null;
  if (!d || Number.isNaN(d.getTime())) return null;
  return d.toLocaleString('ko-KR', { timeZone: 'Asia/Seoul', month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
};
