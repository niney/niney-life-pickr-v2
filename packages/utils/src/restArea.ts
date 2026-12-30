import { buildCircleMarkerSvg, buildPinMarkerSvg } from './markerFrame.js';

// 고속도로 휴게소(일상지도 '휴게소' 레이어) 순수 유틸 — 종류·시설 이름표, 표시 문구, 마커.
// 서버(modules/rest-area 가 원천을 이 코드로 정규화)와 웹(칩·범례·마커)이 같은 표를 쓴다.

export const REST_AREA_LABEL = '휴게소';
export const REST_SHELTER_LABEL = '졸음쉼터';
// 졸음쉼터 id — 서버가 's' + 8자리로 만든다(휴게소는 숫자).
export const isRestShelterId = (id: string): boolean => /^s[0-9a-f]{8}$/.test(id);

// ── 종류 ─────────────────────────────────────────────────────────────────────
// temporary = 표준데이터(15025446)에 없고 메뉴도 없는 곳(임시·간이 — 화장실과 주차 정도).
export const REST_AREA_KINDS = ['general', 'truck', 'simple', 'temporary'] as const;
export type RestAreaKindKey = (typeof REST_AREA_KINDS)[number];
export const REST_AREA_KIND_LABEL: Record<RestAreaKindKey, string> = {
  general: '일반',
  truck: '화물차',
  simple: '간이',
  temporary: '임시',
};

// ── 방향 ─────────────────────────────────────────────────────────────────────
// fwd = 노선 축에서 남쪽(동서 노선이면 동쪽)으로 가는 쪽, bwd = 반대. 원천의 상행/하행은 자료마다 서로 반대인 노선이 많아
// (남해·중부내륙·대구포항선) 쓰지 않고, 서버가 이름의 목적지("기흥(부산)")로 판정한다. 화면에는 "부산 방향"만 보인다.
export type RestAreaDirKey = 'fwd' | 'bwd';
export const isRestAreaDir = (v: unknown): v is RestAreaDirKey => v === 'fwd' || v === 'bwd';

export const restAreaTowardLabel = (toward: string | null): string | null =>
  toward === null ? null : toward === '상행' || toward === '하행' ? toward : `${toward} 방향`;

// ── 편의시설 ─────────────────────────────────────────────────────────────────
// 키는 도로공사 restConvList 의 psCode. 화면 표시 순서대로. 99(기타)·13 편의점은 남기되 뒤로.
export const REST_AREA_FACILITIES = [
  { code: '04', label: '수유실' },
  { code: '02', label: '샤워실' },
  { code: '01', label: '수면실' },
  { code: '03', label: '세탁실' },
  { code: '08', label: '화물차 라운지' },
  { code: '05', label: '약국' },
  { code: '14', label: '의원' },
  { code: '07', label: '쉼터' },
  { code: '11', label: '버스 환승' },
  { code: '09', label: '경정비' },
  { code: '06', label: '세차장' },
  { code: '12', label: 'ATM' },
  { code: '13', label: '편의점' },
  { code: '10', label: '특산물' },
  { code: '15', label: '간식 매장' },
] as const;
export type RestAreaFacilityCode = (typeof REST_AREA_FACILITIES)[number]['code'];
const FACILITY_LABEL = new Map<string, string>(REST_AREA_FACILITIES.map((f) => [f.code, f.label]));
export const restAreaFacilityLabel = (code: string): string | null => FACILITY_LABEL.get(code) ?? null;

// 등록된 지 이 햇수를 넘긴 값은 '오래된 값' — 메뉴 가격·브랜드는 감추고, 시설은 등록 연도를 붙인다.
export const REST_AREA_STALE_YEARS = 3;

// ── 표시 ─────────────────────────────────────────────────────────────────────
// 'YYYY-MM-DD' → 'YYYY년' (시설 등록 연도).
export const restAreaYearOf = (date: string | null): string | null => {
  const m = /^(\d{4})/.exec(date ?? '');
  return m ? `${m[1]}년` : null;
};

export interface RestAreaFuelPrices {
  toward: string | null;
  gasoline: number | null;
  diesel: number | null;
  lpg: number | null;
}
// 목록 한 줄 — 방향마다 주유소가 따로인 통합 휴게소는 가장 싼 값(~부터). 값이 하나도 없으면 null.
const minOf = (values: (number | null)[]): { min: number; many: boolean } | null => {
  const nums = values.filter((v): v is number => v !== null);
  if (nums.length === 0) return null;
  const min = Math.min(...nums);
  return { min, many: nums.some((v) => v !== min) };
};
export const restAreaFuelSummary = (fuels: readonly RestAreaFuelPrices[]): string | null => {
  const parts: string[] = [];
  for (const [label, key] of [
    ['휘발유', 'gasoline'],
    ['경유', 'diesel'],
  ] as const) {
    const m = minOf(fuels.map((f) => f[key]));
    if (m) parts.push(`${label} ${m.min.toLocaleString('ko-KR')}원${m.many ? '~' : ''}`);
  }
  return parts.length > 0 ? parts.join(' · ') : null;
};

// ── 공지 ─────────────────────────────────────────────────────────────────────
export type RestAreaNoticeKind = 'closed' | 'fuel' | 'part' | 'info';
interface NoticeLike {
  kind: RestAreaNoticeKind;
  fuelOpen: boolean;
  from: string | null;
}
export const REST_AREA_NOTICE_LABEL: Record<RestAreaNoticeKind, string> = {
  closed: '이용 불가',
  fuel: '주유소 이용 불가',
  part: '일부 시설 이용 불가',
  info: '안내',
};
// 지금 들를 수 없는 휴게소면 그 공지(아직 시작하지 않은 것은 아니다).
export const restAreaClosedNotice = <T extends NoticeLike>(notices: readonly T[]): T | null => notices.find((n) => n.kind === 'closed' && n.from === null) ?? null;
// 지금 기름을 넣을 수 있는지 — 휴게소가 닫혔으면 '주유소 가능' 이라고 적힌 때만.
export const restAreaFuelOpen = (notices: readonly NoticeLike[]): boolean => {
  if (notices.some((n) => n.kind === 'fuel' && n.from === null)) return false;
  const closed = restAreaClosedNotice(notices);
  return closed === null || closed.fuelOpen;
};
// 'YYYY-MM-DD' → '1월 31일', 올해가 아니면 '2027년 1월 31일'.
export const formatRestAreaDate = (date: string, today: string): string => {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  return `${date.slice(0, 4) === today.slice(0, 4) ? '' : `${y}년 `}${m}월 ${d}일`;
};

// ── 붐빔 ─────────────────────────────────────────────────────────────────────
export type RestAreaCrowdKey = 'busy' | 'normal' | 'quiet';
export const REST_AREA_CROWD_LABEL: Record<RestAreaCrowdKey, string> = { busy: '붐비는 편', normal: '보통', quiet: '여유로운 편' };

// ── 마커 ─────────────────────────────────────────────────────────────────────
// 갈색 — 일상지도의 기존 점 색(파랑·주황·초록·인디고·분홍·청록·보라)과 색상환에서 떨어지고, 전국 화면에서 셀 버블과
// 섞여도 갈린다. 화장실·병의원과 같은 원/핀 프레임, 아이콘은 컵.
export const REST_AREA_COLOR = '#6d4c41';
const REST_AREA_ICON =
  '<path d="M5 9h11v5a5 5 0 0 1-5 5h-1a5 5 0 0 1-5-5z"/><path d="M16 10.5h1.5a2.5 2.5 0 0 1 0 5H16"/><path d="M8.5 3.5v2"/><path d="M12.5 3.5v2"/>';
// 졸음쉼터 — 휴게소보다 옅은 황토색에 P(주차). 휴게소와 같은 갈색 계열이라 한 묶음으로 보이고, 그림과 크기로 갈린다.
export const REST_SHELTER_COLOR = '#827717';
const REST_SHELTER_ICON = '<path d="M9 20V4h5a4.5 4.5 0 0 1 0 9H9"/>';
// 닫힌 휴게소는 회색 — 색만으로 알리지 않는다(라벨·목록에 '이용 불가' 를 함께 적는다).
export const REST_AREA_CLOSED_COLOR = '#8a8f98';
export function buildRestAreaMarkerDataUrl(selected: boolean, closed = false, shelter = false): string {
  const opts = { fill: closed ? REST_AREA_CLOSED_COLOR : shelter ? REST_SHELTER_COLOR : REST_AREA_COLOR, innerSvg: shelter ? REST_SHELTER_ICON : REST_AREA_ICON };
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(selected ? buildPinMarkerSvg(opts) : buildCircleMarkerSvg(opts));
}
