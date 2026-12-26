import { z } from 'zod';

// 서울시 버스 정류장 이름·번호 검색 — friendly 가 서버 정류소 자료(마스터, load:bus-stations)에서 먼저 찾고
// (2026-12-27, 서울시 API·한도 안 씀), 거기서 못 찾았거나 자료가 아직 없을 때만 ws.bus.go.kr(getStationByName)
// 로 보탠다(키워드별 DB 30일 기억·하루 한도). 대부분 서버 자료에서 끝나 클라이언트는 입력하면 바로(디바운스)
// 찾는다.

export const BusStationSearchQuery = z
  .object({
    // NFC 정규화 후 길이 검증 — min(2) 를 먼저 걸면 NFD '가'(코드유닛 2) 가
    // 통과한 뒤 1글자로 업스트림에 도달한다. 이 스키마가 1차 방어이며 서비스의
    // normalize 는 라우트 밖 호출자 대비 이중 방어.
    q: z
      .string()
      .trim()
      .transform((v) => v.normalize('NFC'))
      .refine((v) => v.length >= 2 && v.length <= 50, {
        message: '검색어는 2자 이상 50자 이하여야 합니다.',
      }),
    // true = 키워드 기억을 무시하고 서울시 API 재호출(사용자 강제 재요청 버튼) — 서울시 API 로 보태는 경우에만
    // 뜻이 있다(서버 자료에서 찾은 결과에는 영향 없음). 서버가 60초 내 재요청은 기억으로 응답한다(한도 남용 가드).
    // z.coerce.boolean() 은 'false' 문자열도 true 가 되므로 union+transform.
    force: z
      .union([z.boolean(), z.enum(['true', 'false'])])
      .default(false)
      .transform((v) => (typeof v === 'string' ? v === 'true' : v)),
    // '가까운 순' 기준점(2026-12-27, 선택) — 함께 주면 정류소 번호가 똑같은 정류장만 맨 앞이고 나머지는 이 지점에서
    // 가까운 순으로 늘어선다. WGS84 한국 범위(주변 조회와 같은 계약).
    lat: z.coerce.number().min(33).max(39).optional(),
    lng: z.coerce.number().min(124).max(132).optional(),
  })
  .refine((v) => (v.lat === undefined) === (v.lng === undefined), {
    message: 'lat/lng 는 함께 지정하거나 함께 생략해야 합니다.',
  });
export type BusStationSearchQueryType = z.infer<typeof BusStationSearchQuery>;

export const BusStationItem = z.object({
  // 서울시 9자리 정류소 고유 ID — PK. arsId 가 '0' 인 가상정류장이 여럿이라
  // arsId 는 식별자로 못 쓴다.
  stId: z.string().min(1).max(64),
  // 5자리 정류소번호(승차대 표지판 번호). '0' = 가상정류장 — 도착정보 조회
  // 불가, FE 는 arsId === '0' 으로 판별해 번호 배지를 숨긴다.
  arsId: z.string().max(64),
  name: z.string().max(100),
  // 항상 WGS84 로 정규화해 내려준다 — 원본이 GRS80 TM 이어도 서버가 변환.
  // 한국 범위 검증으로 이 계약을 코드로 강제(TM 값이 새면 직렬화에서 실패).
  lat: z.number().min(33).max(39),
  lng: z.number().min(124).max(132),
});
export type BusStationItemType = z.infer<typeof BusStationItem>;

export const BusStationSearchResult = z.object({
  // 상한 100건으로 절단된 목록. total 과 다르면 FE 가 '일부만 표시' 안내.
  items: z.array(BusStationItem),
  // 절단 전 원본 건수.
  total: z.number().int().min(0),
  // 서울시 원본을 수집한 시각 (ISO) — '마지막 갱신' 표시용. source=db 면 정류소 자료 적재 시각.
  fetchedAt: z.string(),
  // db = 서버 정류소 자료(마스터)에서 찾음 — 서울시 API·한도를 쓰지 않았고 강제 재조회할 것도 없다(2026-12-27).
  // 아래 셋은 서울시 API 로 보탠 경우: cache = 키워드 기억(30일) 응답 / api = 방금 서울시 호출 / stale = API 실패로
  // 만료된 기억이라도 반환(가용성 우선). 예전 클라이언트는 db 를 cache 처럼 다룬다(stale·api 만 따로 본다).
  source: z.enum(['db', 'cache', 'api', 'stale']),
});
export type BusStationSearchResultType = z.infer<typeof BusStationSearchResult>;

// 정류장 고유 ID(stId)로 한 곳(2026-12-27) — 즐겨찾기·공유 링크(/bus?stId=)로 연 정류장을 다른 기기에서도
// 되살린다. 서버 정류소 자료만 본다(업스트림 0콜). 응답은 BusStationItem, 자료에 없는 stId 는 404.
export const BusStationByIdParams = z.object({
  // 즐겨찾기 경로 파라미터(BusFavoriteStationParams)와 같은 형식 — 서울시 9자리 숫자 ID.
  stId: z.string().regex(/^\d{1,12}$/),
});
export type BusStationByIdParamsType = z.infer<typeof BusStationByIdParams>;

// ── 2차: 실시간 도착정보 / 버스 위치 ──────────────────────────────────────
// 둘 다 캐싱 없는 실시간 프록시(getStationByUid / getBusPosByRouteSt).
// 폴링은 화면 활성 + 패널 열림일 때만 — 일 1,000건 한도가 최대 제약이라
// 서버의 일일 쿼터 카운터를 검색과 공유한다.

export const BusArrivalsParams = z.object({
  // 5자리 정류소번호. '0'(가상정류장, "(미정차)")은 도착정보 조회가 불가능해
  // 라우트가 400 으로 거절 — FE 는 목록에서 미리 비활성 처리한다.
  arsId: z
    .string()
    .regex(/^\d{1,5}$/)
    .refine((v) => v !== '0', { message: '가상정류장은 도착정보를 제공하지 않습니다.' }),
});
export type BusArrivalsParamsType = z.infer<typeof BusArrivalsParams>;

export const BusArrivalEntry = z.object({
  // 도착예정 차량 ID — 업스트림 vehId '0'(도착예정 없음)은 null 로 정규화.
  // 이 값이 있으면 위치 API 의 차량 단건 추적(vehId) 입력으로 쓸 수 있다.
  vehId: z.string().nullable(),
  // 도착예정 메시지 원문 — "곧 도착", "12분후[4번째 전]", "운행종료" 등.
  message: z.string(),
});
export type BusArrivalEntryType = z.infer<typeof BusArrivalEntry>;

export const BusArrivalItem = z.object({
  busRouteId: z.string().min(1),
  // rtNm — 노선 번호 표기('141', '6411', 'N61'). 경기·광역 등은 지역이 붙는다('5001(예약)용인', '1005광주').
  routeName: z.string(),
  // busRouteAbrv — 짧은 노선 번호('141', '5001예', '1005'). 서울 노선은 routeName 과 같다.
  // 노선 상세 info.routeName 과 같은 표기. 원문이 비면 null.
  routeAbbr: z.string().nullable(),
  // adirection — 이 정류장에서 향하는 방면('도봉산'). 노선 상세 stations[].direction 과 같은 표기. 비면 null.
  direction: z.string().nullable(),
  // 원문 노선 유형 코드('3') — 노선 상세 info.routeType 과 같은 코드표. 비면 null.
  routeType: z.string().nullable(),
  // 이 정류장의 노선 내 순번 — 버스 위치 구간 조회(startOrd/endOrd)의 입력.
  // null 이면 위치 조회 불가(FE 가 해당 노선의 지도 표시를 비활성).
  staOrd: z.number().int().min(1).nullable(),
  // 1·2번째 도착예정 — 메시지 자체가 없으면 null.
  first: BusArrivalEntry.nullable(),
  second: BusArrivalEntry.nullable(),
});
export type BusArrivalItemType = z.infer<typeof BusArrivalItem>;

export const BusArrivalsResult = z.object({
  arsId: z.string(),
  items: z.array(BusArrivalItem),
  // 서울시 호출 시각 (ISO). stale 이면 마지막 성공 수집 시각.
  fetchedAt: z.string(),
  // true = 업스트림 실패(장애·쿼터 소진)로 최근 성공본(last-known ≤10분)을
  // 대신 서빙 — FE 가 "○분 전 정보" 안내를 띄운다.
  stale: z.boolean(),
});
export type BusArrivalsResultType = z.infer<typeof BusArrivalsResult>;

// ── 3차: 좌표 기반 주변 정류장 ────────────────────────────────────────────
// 정류소 마스터(busStopLocationXyInfo, load:bus-stations 적재) 로컬 바운딩박스
// 조회 — 지하철 nearby 와 동일 설계(업스트림 0콜, 서울시 실시간 API 장애·쿼터
// 무관). dist 는 쿼리 지점 기준으로 서버가 계산해 내려준다.

export const BusNearbyQuery = z.object({
  // WGS84 한국 범위 강제 — 범위 밖 좌표는 서울시 API 를 때리기 전에 400.
  lat: z.coerce.number().min(33).max(39),
  lng: z.coerce.number().min(124).max(132),
  // 반경(m). 상한 1000 — 노선 전체를 훑는 남용 방지, 기본 500.
  radius: z.coerce.number().int().min(50).max(1000).default(500),
});
export type BusNearbyQueryType = z.infer<typeof BusNearbyQuery>;

export const BusNearbyItem = BusStationItem.extend({
  // 요청 좌표로부터의 거리(m) — 서버 계산, 오름차순 정렬 계약.
  dist: z.number().int().min(0),
});
export type BusNearbyItemType = z.infer<typeof BusNearbyItem>;

export const BusNearbyResult = z.object({
  items: z.array(BusNearbyItem),
  total: z.number().int().min(0),
  // 마스터 적재 시각(loadedAt) — 데이터 기준일.
  fetchedAt: z.string(),
  // db = 로컬 마스터 조회(현행 유일값). cache/api/stale 은 셀 캐시 시절 값 —
  // 앱 구버전 클라이언트가 파싱할 수 있게 enum 에 남겨둔다.
  source: z.enum(['db', 'cache', 'api', 'stale']),
});
export type BusNearbyResultType = z.infer<typeof BusNearbyResult>;

export const BusPositionsParams = z.object({
  busRouteId: z.string().regex(/^\d+$/),
});
export type BusPositionsParamsType = z.infer<typeof BusPositionsParams>;

// startOrd/endOrd 둘 다 생략 = 노선 전체 차량(getBusPosByRtid — 업스트림 1콜로
// 구간 조회와 쿼터 동일). 둘 다 지정 = 구간 조회(getBusPosByRouteSt). 하나만
// 지정은 400 — 의도 모호.
export const BusPositionsQuery = z
  .object({
    startOrd: z.coerce.number().int().min(1).optional(),
    endOrd: z.coerce.number().int().min(1).optional(),
  })
  .refine((v) => (v.startOrd === undefined) === (v.endOrd === undefined), {
    message: 'startOrd/endOrd 는 함께 지정하거나 함께 생략해야 합니다.',
  })
  .refine((v) => v.startOrd === undefined || v.endOrd! >= v.startOrd, {
    message: 'endOrd 는 startOrd 이상이어야 합니다.',
  })
  // 구간 상한 — 남용 방지(전체가 필요하면 구간 대신 생략 형태를 쓸 것).
  .refine((v) => v.startOrd === undefined || v.endOrd! - v.startOrd <= 50, {
    message: '조회 구간은 50 정류장 이하여야 합니다.',
  });
export type BusPositionsQueryType = z.infer<typeof BusPositionsQuery>;

export const BusPositionItem = z.object({
  vehId: z.string().min(1),
  // 차량번호판 ('서울74사6531') — getBusPosByRouteSt 응답엔 없을 수 있어 nullable.
  plainNo: z.string().nullable(),
  // 검색과 동일한 WGS84 정규화 계약 (서울시는 tmX/tmY 필드에 WGS84 를 준다).
  lat: z.number().min(33).max(39),
  lng: z.number().min(124).max(132),
  // 현재 구간 순번 — 정류장 staOrd 와 비교해 '몇 정류장 전'인지 계산 가능.
  sectOrd: z.number().int().nullable(),
  // '1' = 정류소 정차 중, '0' = 주행 중 (서울시 원문 보존).
  stopFlag: z.string().nullable(),
});
export type BusPositionItemType = z.infer<typeof BusPositionItem>;

export const BusPositionsResult = z.object({
  busRouteId: z.string(),
  items: z.array(BusPositionItem),
  // 서울시 호출 시각 (ISO). stale 이면 마지막 성공 수집 시각.
  fetchedAt: z.string(),
  // true = 업스트림 실패로 최근 성공본(last-known ≤10분) 서빙 — 도착정보와 동일.
  stale: z.boolean(),
});
export type BusPositionsResultType = z.infer<typeof BusPositionsResult>;

// ── 5차(노선 보기): 노선 상세 합본 — 형상 + 경유 정류소 + 기본정보 ──────────
// busRouteInfo 서비스(getRoutePath/getStaionByRoute/getRouteInfo) 3콜을 서버가
// 한 번에 수집해 하나의 응답으로 합본한다. 프로브 실측(2026-07-04, 141번):
// getRoutePath 1,986점 — gpsX/gpsY 가 WGS84 그대로(posX/posY 는 GRS80 TM),
// 형상은 상행+하행 왕복 전체가 한 줄(첫점≈끝점). 형상·정류소·기본정보는 사실상
// 정적이라 DB 30일 캐시 — 노선당 최초 1회만 업스트림 3콜(쿼터 3)을 소비한다.

export const BusRouteDetailParams = z.object({
  // 기존 BusPositionsParams 와 동일 형식.
  busRouteId: z.string().regex(/^\d+$/),
});
export type BusRouteDetailParamsType = z.infer<typeof BusRouteDetailParams>;

// 형상 점 — 검색/위치와 동일한 WGS84 정규화·한국 범위 계약.
export const BusRoutePathPoint = z.object({
  lat: z.number().min(33).max(39),
  lng: z.number().min(124).max(132),
});
export type BusRoutePathPointType = z.infer<typeof BusRoutePathPoint>;

export const BusRouteStationItem = z.object({
  // 노선 내 순번(getStaionByRoute seq) — 도착정보 staOrd 와 같은 순번 공간.
  seq: z.number().int().min(1),
  // station 필드 — 정류소 고유 ID(stId 와 동일 ID 공간). 지도 점 클릭 시
  // 기존 정류장 선택 흐름(stId 쿼리)으로 그대로 연결한다.
  stId: z.string().min(1),
  // '0' = 가상정류장(도착정보 없음) — 검색 결과와 동일 계약.
  arsId: z.string(),
  name: z.string(),
  lat: z.number().min(33).max(39),
  lng: z.number().min(124).max(132),
  // 진행 방향 — 이 정류소에서 향하는 종점 표기('염곡동'). 상행/하행 구분용.
  direction: z.string(),
  // transYn 'Y' — 회차 지점.
  isTurnPoint: z.boolean(),
});
export type BusRouteStationItemType = z.infer<typeof BusRouteStationItem>;

export const BusRouteInfo = z.object({
  // busRouteAbrv 우선('141', 'N61') — 도착정보 routeAbbr 와 같은 표기.
  routeName: z.string(),
  // 원문 노선 유형 코드 보존 — 1 공항/2 마을/3 간선/4 지선/5 순환/6 광역/
  // 7 인천/8 경기/0 공용. FE 가 폴리라인 색으로 매핑한다.
  routeType: z.string(),
  stStationName: z.string(),
  edStationName: z.string(),
  // length(km) — 원문이 비어 있거나 숫자가 아니면 null.
  lengthKm: z.number().nullable(),
  // term(배차간격 분).
  termMin: z.number().int().nullable(),
  // firstBusTm/lastBusTm('yyyyMMddHHmmss')을 'HH:mm' 으로 정규화. 공백이면 null.
  firstBusTime: z.string().nullable(),
  lastBusTime: z.string().nullable(),
  // corpNm 원문에 전화번호가 섞여 옴('아진교통  02-955-2321') — 연속 공백은
  // 한 칸으로 접어 보존. 비면 null.
  corpName: z.string().nullable(),
});
export type BusRouteInfoType = z.infer<typeof BusRouteInfo>;

export const BusRouteDetailResult = z.object({
  busRouteId: z.string(),
  info: BusRouteInfo,
  path: z.array(BusRoutePathPoint),
  stations: z.array(BusRouteStationItem),
  // 서울시 원본 수집 시각 (ISO).
  fetchedAt: z.string(),
  // cache = TTL 내 DB 응답 / api = 방금 수집 / stale = 수집 실패로 만료
  // 캐시라도 반환(가용성 우선) — 검색·주변과 동일 의미.
  source: z.enum(['cache', 'api', 'stale']),
});
export type BusRouteDetailResultType = z.infer<typeof BusRouteDetailResult>;
