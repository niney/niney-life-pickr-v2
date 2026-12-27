import { AIR_SIDO_OPTIONS, airSidoMatches, roundCoord, type LatLng } from '@repo/utils';

// 화면끼리 잇는 링크 주소(2026-12-27) — 한 자리(좌표·측정소·역)에서 그 자리의 날씨·대기·버스·지하철 화면으로 가는 주소를
// 한 곳에서 만든다(순수 함수 — 그리기는 PlaceLinks). 받는 쪽 규칙은 각 화면 그대로 따른다.
//   날씨   /weather?ll=위도,경도&n=장소 이름 — 좌표는 소수 5자리(날씨 화면의 '내 위치'·상단바 칩과 같은 꼴). n 은 날씨 화면
//          제목에 그 자리 이름을 적게 한다("해운대해수욕장 · 부산 해운대구 기준"). 이름이 없으면 날씨 화면은 저장한 내 위치면
//          '내 위치', 아니면 '고른 위치'로 적는다 — 저장한 내 위치로 가는 상단바 칩은 이름을 넘기지 않는다.
//   대기   /air?sido=시도&station=측정소 — 대기 화면은 고른 시도의 목록 안에서 측정소를 찾는다. 측정소의 시도를 못 맞추면
//          sido=전국(시도 없이 측정소만 주면 기본 시도 서울에서 못 찾아 서울 첫 측정소로 열렸다 — 상단바 칩도 이 규칙).
//   버스·지하철  /bus?near=…·/subway?near=… — 소수 5자리 반올림(두 화면이 서로 넘겨주는 near 와 같은 꼴).
//   지하철 길찾기  /subway?to=역 id — 도착역만 정한 길찾기(출발역은 그 화면에서 고른다).
// 모두 같은 탭 이동이다 — 지도 화면들은 위치·선택을 주소에 들고 있어 뒤로 가기로 보던 자리에 그대로 돌아온다.

export type PlaceLinkKind = 'weather' | 'air' | 'bus' | 'subway';

export interface PlaceLink {
  kind: PlaceLinkKind;
  to: string;
  label: string;
}

// 날씨 주소의 장소 이름(n) 최대 글자 수 — 넘치면 잘라 '…'(이 글자 수 안에서).
export const WEATHER_PLACE_NAME_MAX = 24;

// 화면에 안 보이게 글자를 숨기거나 뒤집는 문자 — 제어 문자, 폭 없는 문자, 방향 바꾸기 문자, 짝 없는 대리 문자.
const isHiddenChar = (ch: string): boolean => {
  const cp = ch.codePointAt(0) ?? 0;
  return (
    cp < 0x20 ||
    (cp >= 0x7f && cp <= 0x9f) ||
    (cp >= 0x200b && cp <= 0x200f) ||
    (cp >= 0x202a && cp <= 0x202e) ||
    (cp >= 0x2060 && cp <= 0x2069) ||
    cp === 0xfeff ||
    (cp >= 0xd800 && cp <= 0xdfff)
  );
};

/**
 * 날씨 주소의 장소 이름 다듬기 — 숨는 문자는 공백으로, 앞뒤·연속 공백은 하나로, WEATHER_PLACE_NAME_MAX 자에서 자른다. 빈 이름은
 * null. 링크를 만들 때와 날씨 화면이 주소에서 읽을 때 같이 쓴다(주소는 누구나 고칠 수 있다 — 화면은 글자로만 그린다).
 */
export const cleanWeatherPlaceName = (raw: string | null | undefined): string | null => {
  if (!raw) return null;
  const text = Array.from(raw, (ch) => (isHiddenChar(ch) ? ' ' : ch))
    .join('')
    .replace(/\s+/g, ' ')
    .trim();
  if (!text) return null;
  const chars = Array.from(text);
  return chars.length > WEATHER_PLACE_NAME_MAX ? `${chars.slice(0, WEATHER_PLACE_NAME_MAX - 1).join('').trimEnd()}…` : text;
};

export const weatherHref = (p: LatLng, name?: string | null): string => {
  const ll = `/weather?ll=${p.lat.toFixed(5)},${p.lng.toFixed(5)}`;
  const n = cleanWeatherPlaceName(name);
  return n ? `${ll}&n=${encodeURIComponent(n)}` : ll;
};

export const busNearHref = (p: LatLng): string => `/bus?near=${roundCoord(p.lat)},${roundCoord(p.lng)}`;

export const subwayNearHref = (p: LatLng): string => `/subway?near=${roundCoord(p.lat)},${roundCoord(p.lng)}`;

export const subwayRouteToHref = (stationId: string): string => `/subway?to=${encodeURIComponent(stationId)}`;

/** 측정소의 시도(주소 앞머리 약칭 — '서울'·'전남' 등) → 대기 화면 시도 선택지 값('전남광주' 같은 통합 라벨 포함). 못 맞추면 null. */
export const airSidoOptionOf = (sidoName: string | null): string | null =>
  sidoName === null
    ? null
    : (AIR_SIDO_OPTIONS.find((o) => o.value !== '전국' && airSidoMatches(o.value, sidoName))?.value ?? null);

/** 측정소 하나의 대기정보 주소 — 시도를 못 맞추면 전국에서 찾게 한다. */
export const airStationHref = (station: { stationName: string; sidoName: string | null }): string =>
  `/air?${new URLSearchParams({ sido: airSidoOptionOf(station.sidoName) ?? '전국', station: station.stationName }).toString()}`;

// 좌표만으로 만드는 링크(대기는 측정소가 있어야 해서 따로 — airStationHref).
export type CoordLinkKind = Exclude<PlaceLinkKind, 'air'>;

export const PLACE_LINK_LABEL: Record<CoordLinkKind, string> = {
  weather: '이 자리 날씨',
  bus: '주변 버스',
  subway: '주변 지하철',
};

export interface CoordPlaceLinkOptions {
  // 그 자리 이름 — 날씨 링크의 n(날씨 화면 제목). 버스·지하철 화면은 이름을 받지 않는다.
  name?: string | null;
  // 링크 글자 바꾸기(기본 PLACE_LINK_LABEL).
  labels?: Partial<Record<CoordLinkKind, string>>;
}

/** 한 자리 → 고른 종류의 링크(고른 순서대로). 좌표가 없으면 빈 목록 — 화면은 줄을 뺀다. */
export const coordPlaceLinks = (
  p: { lat: number | null; lng: number | null } | null,
  kinds: readonly CoordLinkKind[],
  { name = null, labels = {} }: CoordPlaceLinkOptions = {},
): PlaceLink[] => {
  if (!p || p.lat === null || p.lng === null) return [];
  const at = { lat: p.lat, lng: p.lng };
  const hrefOf = (kind: CoordLinkKind): string =>
    kind === 'weather' ? weatherHref(at, name) : kind === 'bus' ? busNearHref(at) : subwayNearHref(at);
  return kinds.map((kind) => ({ kind, to: hrefOf(kind), label: labels[kind] ?? PLACE_LINK_LABEL[kind] }));
};
