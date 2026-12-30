import { z } from 'zod';

// 고속도로 휴게소·졸음쉼터 — 일상지도 '휴게소' 레이어의 공개 조회 계약. 전국 270곳 남짓이라 지도 영역(bbox)으로 나누지 않고 요약을
// 한 번에 전부 준다(노선·방향 고르기·지도 점·거리순은 클라이언트). 메뉴·시설·충전소는 상세에서.
// 일상지도의 LifeMapLayer 와 따로 둔다 — 그쪽은 걸어갈 거리(bbox·반경 3km)가 전제라 휴게소와 맞지 않는다.

export const RestAreaKind = z.enum(['general', 'truck', 'simple', 'temporary']);
export type RestAreaKindType = z.infer<typeof RestAreaKind>;

// fwd = 노선 축에서 남쪽(동서 노선이면 동쪽)으로 가는 쪽, bwd = 반대.
export const RestAreaDir = z.enum(['fwd', 'bwd']);
export type RestAreaDirType = z.infer<typeof RestAreaDir>;

// 주유소 값(원/L) — 통합 휴게소는 방향마다 주유소가 따로라 여러 개일 수 있다. 없는 유종은 null.
export const RestAreaFuel = z.object({
  toward: z.string().nullable(),
  gasoline: z.number().int().nullable(),
  diesel: z.number().int().nullable(),
  lpg: z.number().int().nullable(),
});
export type RestAreaFuelType = z.infer<typeof RestAreaFuel>;

// 전기차 충전기 — 환경공단 자료(주차 메뉴와 같은 표, 상태 10분 갱신)에서 휴게소에 이어 붙인 합계.
export const RestAreaEv = z.object({
  chargers: z.number().int().min(0),
  fast: z.number().int().min(0),
  available: z.number().int().min(0),
  statusAt: z.string().nullable(),
});
export type RestAreaEvType = z.infer<typeof RestAreaEv>;

// 도로공사 실시간 안내에서 읽은 공지 — 문장을 규칙으로 읽은 것이라 원문(text)을 늘 함께 준다.
export const RestAreaNotice = z.object({
  // closed = 휴게소 이용 불가, fuel = 주유소 이용 불가, part = 일부 시설 이용 불가, info = 그 밖의 안내.
  kind: z.enum(['closed', 'fuel', 'part', 'info']),
  // 휴게소는 닫혀도 주유소는 연다고 적힌 경우.
  fuelOpen: z.boolean(),
  text: z.string(),
  registeredAt: z.string(),
  // 아직 시작하지 않았으면 시작하는 날, 이미 시작했거나 모르면 null.
  from: z.string().nullable(),
  // 끝나는 날. 적혀 있지 않으면 null.
  until: z.string().nullable(),
});
export type RestAreaNoticeType = z.infer<typeof RestAreaNotice>;

// 붐비는 정도 — 하루 차량 ÷ 주차면을 전국과 견준 것(위 25% busy · 아래 25% quiet). 실시간이 아니라 평일 하루 조사.
export const RestAreaCrowd = z.enum(['busy', 'normal', 'quiet']);
export type RestAreaCrowdType = z.infer<typeof RestAreaCrowd>;

export const RestAreaMenuBrief = z.object({ name: z.string(), price: z.number().int() });
export type RestAreaMenuBriefType = z.infer<typeof RestAreaMenuBrief>;

export const RestAreaSummary = z.object({
  // 도로공사 휴게시설 코드(6자리).
  id: z.string(),
  // 방향을 뺀 이름("기흥")과 이름 속 목적지("부산"). 방향이 없는 곳(통합·양방향)은 null.
  name: z.string(),
  toward: z.string().nullable(),
  kind: RestAreaKind,
  routeCode: z.string(),
  // 들어갈 수 있는 방향 — 통합 휴게소는 둘 다.
  dirs: z.array(RestAreaDir).min(1),
  // 노선 안 순서(fwd 로 갈 때 만나는 순서) — 졸음쉼터(shelters)와 함께 매긴 하나의 줄이라 휴게소만 보면 번호가 건너뛴다. bwd 는 거꾸로 읽는다.
  seq: z.number().int().min(0),
  // 위치를 확인하지 못한 곳은 null(지도에 안 보이고 목록에만).
  lat: z.number().nullable(),
  lng: z.number().nullable(),
  // 휴게소가 추천·인기로 표시한 메뉴 중 앞 2개(최근 3년 안에 고친 값만).
  headlineMenus: z.array(RestAreaMenuBrief),
  menuCount: z.number().int().min(0),
  fuels: z.array(RestAreaFuel),
  ev: RestAreaEv.nullable(),
  // 지금 걸린 공지(심한 것 먼저).
  notices: z.array(RestAreaNotice),
  crowd: RestAreaCrowd.nullable(),
});
export type RestAreaSummaryType = z.infer<typeof RestAreaSummary>;

// 졸음쉼터 — 주차와 화장실만 있는 쉴 곳. 따로 상세 조회가 없다(여기 있는 것이 전부).
export const RestAreaShelter = z.object({
  // 's' + 8자리. 원천에 식별자가 없어 이름·노선·방향으로 만든다.
  id: z.string(),
  name: z.string(),
  toward: z.string(),
  routeCode: z.string(),
  dirs: z.array(RestAreaDir).min(1),
  seq: z.number().int().min(0),
  lat: z.number(),
  lng: z.number(),
  lots: z.number().int().nullable(),
  toilet: z.boolean(),
  addr: z.string().nullable(),
  // 관리 기관(도로공사 본부·민자 회사) 전화.
  phone: z.string().nullable(),
  notices: z.array(RestAreaNotice),
});
export type RestAreaShelterType = z.infer<typeof RestAreaShelter>;

export const RestAreaRoute = z.object({
  code: z.string(),
  // 고속도로 번호(1, 10, 451 …). 모르면 null.
  no: z.number().int().nullable(),
  name: z.string(),
  // 휴게소 수 / 졸음쉼터 수. 졸음쉼터만 있는 노선은 count 가 0.
  count: z.number().int().min(0),
  shelterCount: z.number().int().min(0),
  // 방향 고르기 이름("부산 방향"). 한쪽에만 휴게소가 있으면 하나.
  directions: z.array(z.object({ dir: RestAreaDir, label: z.string() })),
});
export type RestAreaRouteType = z.infer<typeof RestAreaRoute>;

export const RestAreaListResult = z.object({
  items: z.array(RestAreaSummary),
  shelters: z.array(RestAreaShelter),
  // 졸음쉼터 자료의 기준일(연 1회 파일).
  shelterBaseDate: z.string().nullable(),
  // 고속도로 번호 오름차순.
  routes: z.array(RestAreaRoute),
  // 전국휴게소정보표준데이터 기준일 'YYYY-MM-DD'.
  baseDate: z.string().nullable(),
  // 메뉴·시설을 받은 시각 / 유가를 받은 시각.
  loadedAt: z.string(),
  fuelAt: z.string().nullable(),
  // 공지를 받은 시각.
  noticeAt: z.string().nullable(),
});
export type RestAreaListResultType = z.infer<typeof RestAreaListResult>;

export const RestAreaMenu = z.object({
  name: z.string(),
  // 오래된 메뉴(menuStale)는 가격을 주지 않는다(null).
  price: z.number().int().nullable(),
  desc: z.string().nullable(),
  // 휴게소가 표시한 추천·인기·프리미엄.
  recommended: z.boolean(),
  best: z.boolean(),
  premium: z.boolean(),
  // 여름·겨울에만 파는 메뉴. 사철이면 null.
  season: z.enum(['summer', 'winter']).nullable(),
});
export type RestAreaMenuType = z.infer<typeof RestAreaMenu>;

export const RestAreaFacility = z.object({
  // @repo/utils REST_AREA_FACILITIES 의 코드.
  code: z.string(),
  desc: z.string().nullable(),
  // 'HH:MM~HH:MM'. 24시간이거나 모르면 null.
  hours: z.string().nullable(),
  // 원천에 등록된 날 'YYYY-MM-DD'.
  asOf: z.string().nullable(),
  // 등록된 지 3년이 넘은 값.
  stale: z.boolean(),
});
export type RestAreaFacilityType = z.infer<typeof RestAreaFacility>;

export const RestAreaBrand = z.object({ name: z.string(), hours: z.string().nullable() });
export type RestAreaBrandType = z.infer<typeof RestAreaBrand>;

export const RestAreaEvStation = z.object({
  id: z.string(),
  name: z.string(),
  operator: z.string().nullable(),
  chargers: z.number().int().min(0),
  fast: z.number().int().min(0),
  available: z.number().int().min(0),
});
export type RestAreaEvStationType = z.infer<typeof RestAreaEvStation>;

export const RestAreaDetail = RestAreaSummary.extend({
  routeName: z.string(),
  addr: z.string().nullable(),
  phone: z.string().nullable(),
  // 주차면 수(전국휴게소정보표준데이터 · 도로공사 주차장 현황). 나눈 값은 합이 total 과 맞을 때만 준다. 모르면 null.
  parking: z.object({
    total: z.number().int().nullable(),
    small: z.number().int().nullable(),
    large: z.number().int().nullable(),
    disabled: z.number().int().nullable(),
  }),
  // 하루 차량 조사(평일 24시간). perLot = 주차 한 면당 하루 차량. 조사하지 않은 곳은 null.
  traffic: z.object({ daily: z.number().int(), perLot: z.number(), surveyed: z.string() }).nullable(),
  menus: z.array(RestAreaMenu),
  // 가장 최근에 고친 메뉴의 날 'YYYY-MM-DD'. menuStale = 전부 3년 넘은 값.
  menuUpdatedAt: z.string().nullable(),
  menuStale: z.boolean(),
  facilities: z.array(RestAreaFacility),
  brands: z.array(RestAreaBrand),
  evStations: z.array(RestAreaEvStation),
  baseDate: z.string().nullable(),
  fuelAt: z.string().nullable(),
  noticeAt: z.string().nullable(),
});
export type RestAreaDetailType = z.infer<typeof RestAreaDetail>;

export const RestAreaDetailParams = z.object({ id: z.string().regex(/^\d{1,10}$/, '휴게소 코드는 숫자여야 합니다.') });
export type RestAreaDetailParamsType = z.infer<typeof RestAreaDetailParams>;
