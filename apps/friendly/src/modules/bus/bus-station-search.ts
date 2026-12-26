// 버스 정류장 이름·번호 검색의 비교·순서(2026-12-27) — 서버 정류소 자료(마스터)에서 찾을 때 bus.service 가 쓴다.
//
// 이름은 공백·문장부호·영문 대소문자를 지우고 비교한다(lib/text normalizeTerm — '강남역 사거리' = '강남역사거리' =
// '강남역.사거리'). 마스터 11,240곳 중 2,715곳이 '목동역.목동오거리'처럼 두 이름을 '.'로 잇고 있어(로컬 prod.db 실측
// 2026-12-27), 이름 일치·앞 일치는 전체 이름과 '.'로 나눈 각 이름 모두에서 본다.
// 정류소 번호(arsId)는 5자리면 정확히 같은 것, 2~4자리면 앞자리가 같은 것 — 앞 두 자리가 자치구 번호라(23 = 강남구)
// 번호를 치는 동안 후보가 좁혀 보이고, 번호 일부로 서울시 API(이름 검색이라 찾을 것이 없다)를 부르는 헛걸음도 막는다.
//
// 순서: 번호 일치 → 이름 일치 → 이름 앞 일치 → 이름 포함 → 번호 앞자리. 같은 등급 안은 이름이 짧은 것 → 가나다
// (번호 앞자리는 번호순). 기준점(lat·lng)을 주면 정류소 번호가 똑같은 것(고유 번호라 그 정류장을 콕 집은 것)만 맨 앞에
// 두고 나머지는 모두 가까운 순 — 이름 일치를 앞에 두면 '우체국'처럼 흔한 이름에서 먼 곳의 '우체국' 정류장이 바로 옆
// '서대문우체국'보다 먼저 나온다(로컬 prod.db 로 확인, 2026-12-27).

import { approxDistanceM, type LatLng } from '@repo/utils';
import { normalizeTerm } from '../../lib/text.js';

export interface BusStationRow {
  stId: string;
  arsId: string;
  name: string;
  lat: number;
  lng: number;
}

// 일치 등급 — 낮을수록 앞.
export const MATCH_ARS_EXACT = 0;
export const MATCH_NAME_EXACT = 1;
export const MATCH_NAME_PREFIX = 2;
export const MATCH_NAME_CONTAINS = 3;
export const MATCH_ARS_PREFIX = 4;

const ARS_ID_LENGTH = 5;
// 한 정류장 이름 안의 이름 구분자 — 실측은 '.' 이 대부분, 드물게 '·'·','.
const NAME_PART_SEP = /[.·,/]/;
// 조합 중인 낱자모(한글 호환 자모) — 정류소 이름에는 없다(실측 0곳). 입력하면 바로 찾는 검색의 중간 상태("강ㄴ")다.
const COMPAT_JAMO = /[ㄱ-ㅎㅏ-ㅣ]/;
const DIGITS = /^\d+$/;

// 검색어 → 비교 키(공백·문장부호 제거, 영문 소문자). 이름 쪽도 같은 함수로 만든다.
export const busSearchKey = (keyword: string): string => normalizeTerm(keyword);

// 서버 자료에도 서울시 API 에도 찾을 것이 없는 키 — 글자·숫자가 없거나(문장부호뿐) 조합 중인 낱자모가 섞였다.
// 서비스는 이런 검색어로 서울시 API 를 부르지 않는다(한도 보호, 결과 손실 없음).
export const isSearchableKey = (key: string): boolean => key.length > 0 && !COMPAT_JAMO.test(key);

// 정류소 번호로 볼 키의 비교 방식 — 5자리 = 정확히, 2~4자리 = 앞자리, 그 밖(숫자 아님·1자리·6자리 이상) = 번호 아님.
export const arsIdMatchMode = (key: string): 'exact' | 'prefix' | null => {
  if (!DIGITS.test(key)) return null;
  if (key.length === ARS_ID_LENGTH) return 'exact';
  if (key.length >= 2 && key.length < ARS_ID_LENGTH) return 'prefix';
  return null;
};

// SQL 로 먼저 거르는 이름 LIKE 패턴(상위집합) — 키 글자 사이마다 % 를 두면 이름에 공백·문장부호가 끼어 있어도
// 걸린다(SQLite LIKE 는 ASCII 대소문자도 무시). 키는 글자·숫자뿐이라 LIKE 의 %·_ 가 섞이지 않는다. 정확한 비교는
// matchBusStation.
export const nameLikePattern = (key: string): string => `%${[...key].join('%')}%`;

// 한 정류장이 키에 맞는 등급 — 안 맞으면 null.
export const matchBusStation = (row: { arsId: string; name: string }, key: string): number | null => {
  const arsMode = arsIdMatchMode(key);
  if (arsMode === 'exact' && row.arsId === key) return MATCH_ARS_EXACT;
  const full = busSearchKey(row.name);
  if (full.includes(key)) {
    const parts = [full, ...row.name.split(NAME_PART_SEP).map(busSearchKey)];
    if (parts.includes(key)) return MATCH_NAME_EXACT;
    if (parts.some((p) => p.startsWith(key))) return MATCH_NAME_PREFIX;
    return MATCH_NAME_CONTAINS;
  }
  if (arsMode === 'prefix' && row.arsId.startsWith(key)) return MATCH_ARS_PREFIX;
  return null;
};

interface Scored {
  row: BusStationRow;
  tier: number;
  dist: number;
}

const compareInTier = (a: Scored, b: Scored): number => {
  if (a.tier === MATCH_ARS_PREFIX) return a.row.arsId.localeCompare(b.row.arsId) || a.row.stId.localeCompare(b.row.stId);
  return (
    a.row.name.length - b.row.name.length ||
    a.row.name.localeCompare(b.row.name, 'ko') ||
    a.row.arsId.localeCompare(b.row.arsId) ||
    a.row.stId.localeCompare(b.row.stId)
  );
};

// 후보 행 → 키에 맞는 것만 머리 주석의 순서로. near 가 있으면 번호 일치 다음은 모두 가까운 순.
export const rankBusStations = (rows: BusStationRow[], key: string, near: LatLng | null): BusStationRow[] => {
  const scored: Scored[] = [];
  for (const row of rows) {
    const rank = matchBusStation(row, key);
    if (rank === null) continue;
    const tier = near && rank !== MATCH_ARS_EXACT ? MATCH_NAME_EXACT : rank;
    scored.push({ row, tier, dist: near ? approxDistanceM(near, row) : 0 });
  }
  scored.sort((a, b) => a.tier - b.tier || a.dist - b.dist || compareInTier(a, b));
  return scored.map((s) => s.row);
};

// 서울시 API 로 보탠 결과(서울시가 준 순서)를 기준점에서 가까운 순으로 — 같은 거리면 원래 순서(안정 정렬).
export const sortByDistance = <T extends LatLng>(rows: T[], near: LatLng): T[] =>
  rows
    .map((row, i) => ({ row, i, dist: approxDistanceM(near, row) }))
    .sort((a, b) => a.dist - b.dist || a.i - b.i)
    .map((s) => s.row);
