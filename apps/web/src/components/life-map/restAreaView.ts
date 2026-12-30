import type { RestAreaDirType, RestAreaListResultType, RestAreaNoticeType, RestAreaShelterType, RestAreaSummaryType } from '@repo/api-contract';
import { approxDistanceM, buildRestAreaMarkerDataUrl, formatRestAreaDate, isRestAreaDir, restAreaClosedNotice, restAreaFuelOpen, restAreaTowardLabel, type LatLng } from '@repo/utils';
import type { MapMarker, MapViewport } from '~/components/restaurant/MapCanvas';

// 휴게소 레이어의 화면 계산(순수 함수) — 주소의 노선 고르기, 목록에 올릴 순서, 지도 마커.

// 노선 고르기 — 주소의 ?rr=노선코드.방향("0010.fwd"). 방향을 고를 수 없는 노선(순환선 등)은 코드만.
export interface RestRouteSel {
  code: string;
  dir: RestAreaDirType | null;
}
// ?rr=all — 노선을 고르지 않은 휴게소 목록을 연다(사이트 메뉴 '휴게소').
export const REST_ROUTE_ALL = 'all';
export const parseRestRoute = (raw: string | null): RestRouteSel | null => {
  const m = /^(\d{4})(?:\.(\w+))?$/.exec(raw ?? '');
  return m ? { code: m[1]!, dir: isRestAreaDir(m[2]) ? m[2] : null } : null;
};
export const formatRestRoute = (sel: RestRouteSel | null): string | null => (sel ? (sel.dir ? `${sel.code}.${sel.dir}` : sel.code) : null);

// 쉴 곳 하나 — 휴게소이거나 졸음쉼터. 두 가지가 한 줄(seq)에 섞여 있다.
export type RestStop = { shelter: false; at: RestAreaSummaryType } | { shelter: true; at: RestAreaShelterType };
export type RestAreaRowItem = RestStop & {
  // 직선거리(m) — 노선을 고르지 않았으면 지도 중심에서, '앞으로 나올 곳만' 이면 내 위치에서.
  distM: number | null;
};
export const REST_NEAREST_LIMIT = 12;

// 아래쪽 coveredRatio 만큼이 시트에 가렸을 때 눈에 보이는 부분의 중심. 휴게소는 넓은 화면으로 봐서, 시트 밑에 숨은 지도 중심에서 재면
// 수십 km 아래쪽이 가깝다고 나온다(동네 크기에서는 몇백 m 라 다른 목록은 지도 중심 그대로다).
export const visibleCenter = ({ centerLat, centerLng, bbox }: Pick<MapViewport, 'centerLat' | 'centerLng' | 'bbox'>, coveredRatio: number): LatLng => ({
  lat: centerLat + ((bbox.maxLat - bbox.minLat) * coveredRatio) / 2,
  lng: centerLng,
});

export interface RestStopFilter {
  sel: RestRouteSel | null;
  shelters: boolean;
  // '앞으로 나올 곳만' — 노선 위의 내 자리(restAheadOf).
  ahead?: RestAheadPosition | null;
}
// 고른 노선·방향·졸음쉼터 여부에 맞는 곳(차례 없음) — 목록과 지도가 같은 것을 보인다.
export const restStops = (data: RestAreaListResultType, { sel, shelters, ahead = null }: RestStopFilter): RestStop[] => {
  const all: RestStop[] = [
    ...data.items.map((at) => ({ shelter: false as const, at })),
    ...(shelters ? data.shelters.map((at) => ({ shelter: true as const, at })) : []),
  ];
  return all.filter(({ at }) => {
    if (!sel) return true;
    if (at.routeCode !== sel.code || (sel.dir !== null && !at.dirs.includes(sel.dir))) return false;
    if (!ahead || sel.dir === null) return true;
    return sel.dir === 'fwd' ? at.seq >= ahead.pos : at.seq <= ahead.pos;
  });
};

// ── 앞으로 나올 곳만 ─────────────────────────────────────────────────────────
export interface RestAheadPosition {
  // 노선 줄(seq) 위의 자리 — 3.4 면 3번과 4번 사이.
  pos: number;
  // 노선(쉴 곳을 이은 선)까지 거리(m).
  offM: number;
}
// 이보다 멀면 그 노선 위에 있는 것으로 보지 않는다. 쉴 곳을 곧게 이은 선이라 굽은 길에서는 몇 km 벗어나 보인다.
export const REST_AHEAD_MAX_OFF_M = 15_000;

// 내 위치가 노선의 어디쯤인지 — 양방향의 쉴 곳을 차례대로 이은 선에서 가장 가까운 자리. 처음 것보다 앞이거나 마지막 것을 지났으면
// 그 바깥(-0.5 · 끝+0.5). 좌표를 아는 곳이 둘은 있어야 한다. 졸음쉼터는 목록에서 껐어도 선을 잇는 데는 쓴다.
export const restAheadOf = (data: RestAreaListResultType, code: string, me: LatLng): RestAheadPosition | null => {
  const line = restStops(data, { sel: { code, dir: null }, shelters: true })
    .flatMap(({ at }) => (at.lat !== null && at.lng !== null ? [{ seq: at.seq, lat: at.lat, lng: at.lng }] : []))
    .sort((a, b) => a.seq - b.seq);
  if (line.length < 2) return null;
  const k = Math.cos((me.lat * Math.PI) / 180);
  let best: RestAheadPosition | null = null;
  for (let i = 0; i < line.length - 1; i += 1) {
    const [a, b] = [line[i]!, line[i + 1]!];
    const [dx, dy] = [(b.lng - a.lng) * k, b.lat - a.lat];
    const len2 = dx * dx + dy * dy;
    const raw = len2 > 0 ? ((me.lng - a.lng) * k * dx + (me.lat - a.lat) * dy) / len2 : 0;
    const t = Math.min(1, Math.max(0, raw));
    const offM = approxDistanceM(me, { lat: a.lat + t * dy, lng: a.lng + t * (b.lng - a.lng) });
    if (best && offM >= best.offM) continue;
    const before = i === 0 && raw < 0;
    const after = i === line.length - 2 && raw > 1;
    best = { pos: before ? a.seq - 0.5 : after ? b.seq + 0.5 : a.seq + t * (b.seq - a.seq), offM };
  }
  return best;
};

// 목록 — 노선을 골랐으면 그 방향으로 갈 때 만나는 순서, 아니면 지도 중심에서 가까운 순.
// from = 거리를 재는 곳(지도 중심 또는 내 위치). 노선을 골랐을 때는 '앞으로 나올 곳만' 일 때만 거리를 적는다.
export const restAreaRows = (data: RestAreaListResultType, filter: RestStopFilter, from: LatLng): RestAreaRowItem[] => {
  const { sel, ahead = null } = filter;
  const rows = restStops(data, filter).map((s): RestAreaRowItem => {
    const { lat, lng } = s.at;
    return { ...s, distM: (sel && !ahead) || lat === null || lng === null ? null : Math.round(approxDistanceM(from, { lat, lng })) };
  });
  if (sel) return rows.sort((a, b) => (sel.dir === 'bwd' ? b.at.seq - a.at.seq : a.at.seq - b.at.seq));
  return rows
    .filter((r) => r.distM !== null)
    .sort((a, b) => a.distM! - b.distM!)
    .slice(0, REST_NEAREST_LIMIT);
};

// 좌표만 — 지도를 맞출 때.
export const restStopCoords = (stops: readonly RestStop[]): LatLng[] =>
  stops.flatMap(({ at }) => (at.lat !== null && at.lng !== null ? [{ lat: at.lat, lng: at.lng }] : []));

export const restAreaTitle = (a: Pick<RestAreaSummaryType, 'name'>): string => `${a.name}휴게소`;
export const restShelterTitle = (a: Pick<RestAreaShelterType, 'name'>): string => `${a.name}졸음쉼터`;

// 그 방향에서 휘발유가 가장 싼 곳 — 노선을 골랐을 때만. 차이가 50원보다 작으면(28개 방향 중 16개, 40L 에 2천 원 미만) 알리지 않는다.
// 지금 기름을 넣을 수 없는 곳은 뺀다. 값이 같으면 모두.
export const REST_CHEAPEST_MIN_GAP = 50;
export const cheapestFuelIds = (rows: readonly RestAreaRowItem[]): ReadonlySet<string> => {
  const prices = rows.flatMap((r) => {
    if (r.shelter || !restAreaFuelOpen(r.at.notices)) return [];
    const values = r.at.fuels.flatMap((f) => (f.gasoline !== null ? [f.gasoline] : []));
    return values.length > 0 ? [{ id: r.at.id, price: Math.min(...values) }] : [];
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

const iconOf = (closed: boolean, shelter: boolean) => ({ src: buildRestAreaMarkerDataUrl(false, closed, shelter), selectedSrc: buildRestAreaMarkerDataUrl(true, closed, shelter) });
const AREA_ICON = { open: iconOf(false, false), closed: iconOf(true, false) };
const SHELTER_ICON = { open: iconOf(false, true), closed: iconOf(true, true) };
const MARKER_PREFIX = 'rest:';
export const restMarkerId = (id: string): string => `${MARKER_PREFIX}${id}`;
export const parseRestMarkerId = (markerId: string | null): string | null =>
  markerId?.startsWith(MARKER_PREFIX) && markerId.length > MARKER_PREFIX.length ? markerId.slice(MARKER_PREFIX.length) : null;

// 전국 520곳 남짓이라 묶지 않고 전부 점으로(목록과 같은 거르기). 다른 레이어의 숫자 버블 위에, 졸음쉼터는 휴게소 아래에 더 작게.
// 고른 곳(selectedId)은 졸음쉼터를 꺼 두었어도 남긴다 — 상세를 보는 동안 지도에서 사라지지 않게.
export const buildRestAreaMarkers = (data: RestAreaListResultType | undefined, filter: RestStopFilter, selectedId: string | null = null): MapMarker[] => {
  if (!data) return [];
  const { sel } = filter;
  const stops = restStops(data, filter);
  const selected = filter.shelters ? undefined : data.shelters.find((s) => s.id === selectedId);
  if (selected) stops.push({ shelter: true, at: selected });
  return stops.flatMap(({ shelter, at }) => {
    if (at.lat === null || at.lng === null) return [];
    const toward = restAreaTowardLabel(at.toward);
    const closed = restAreaClosedNotice(at.notices) !== null;
    const name = shelter ? `${at.name} 졸음쉼터` : at.name;
    return [
      {
        id: restMarkerId(at.id),
        lat: at.lat,
        lng: at.lng,
        // 고른 방향이 있으면 다 같은 쪽이라 이름만.
        label: `${toward && !sel?.dir ? `${name} · ${toward}` : name}${closed ? ' (이용 불가)' : ''}`,
        icon: (shelter ? SHELTER_ICON : AREA_ICON)[closed ? 'closed' : 'open'],
        labelZoom: shelter ? (sel ? 10 : 12) : sel ? 8 : 11,
        compactScale: shelter ? 0.4 : 0.6,
        zIndex: shelter ? 9 : 10,
      },
    ];
  });
};

// '12월 30일 17:50' — 유가·충전기 기준 시각.
export const formatRestAreaTime = (iso: string | null): string | null => {
  const d = iso ? new Date(iso) : null;
  if (!d || Number.isNaN(d.getTime())) return null;
  return d.toLocaleString('ko-KR', { timeZone: 'Asia/Seoul', month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
};
