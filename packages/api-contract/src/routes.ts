export const API_PREFIX = '/api/v1';

export const Auth = {
  register: `${API_PREFIX}/auth/register`,
  login: `${API_PREFIX}/auth/login`,
  me: `${API_PREFIX}/auth/me`,
  logout: `${API_PREFIX}/auth/logout`,
} as const;

export const Users = {
  list: `${API_PREFIX}/users`,
  byId: (id: string) => `${API_PREFIX}/users/${id}`,
} as const;

export const Picks = {
  list: `${API_PREFIX}/picks`,
  create: `${API_PREFIX}/picks`,
  byId: (id: string) => `${API_PREFIX}/picks/${id}`,
} as const;

export const Admin = {
  listUsers: `${API_PREFIX}/admin/users`,
  setUserRole: (id: string) => `${API_PREFIX}/admin/users/${id}/role`,
} as const;

export const Media = {
  // Proxies a Naver-hosted image through friendly, returning a JPEG thumbnail.
  // Public (no auth) — review images themselves are public on Naver and we
  // need plain <img> tags to load them without browser-side auth handling.
  thumbnail: `${API_PREFIX}/media/thumbnail`,
  // 네이버 파노라마 썸네일(apis.naver.com/place/panorama)은 HMAC+msgpad 서명이
  // 박힌 시간제한(TTL) URL이라 저장해두면 곧 만료된다(403 "HMAC 유효 시간 초과").
  // 크롤 시점(아직 유효할 때) 받아 영구 저장한 사본을 placeId 로 서빙한다.
  panorama: (placeId: string) => `${API_PREFIX}/media/panorama/${placeId}`,
} as const;

export const Crawl = {
  naverPlace: `${API_PREFIX}/admin/crawl/naver-place`,
  jobs: `${API_PREFIX}/admin/crawl/jobs`,
  job: (id: string) => `${API_PREFIX}/admin/crawl/jobs/${id}`,
  jobEvents: (id: string) => `${API_PREFIX}/admin/crawl/jobs/${id}/events`,
  // 잡 단위 영속 로그 — SSE 의 실시간 'log' 이벤트와 동일한 데이터를 DB 에
  // 누적해 잡 종료 후에도 조회 가능. cursor pagination.
  jobLogs: (id: string) => `${API_PREFIX}/admin/crawl/jobs/${id}/logs`,
  // 네이버 PC 지도에서 키워드(+선택 영역)로 가게를 검색. /admin/discover 에서
  // 등록할 후보를 고르는 데 사용.
  search: `${API_PREFIX}/admin/crawl/search`,
  // 캐치테이블 자체 API 를 통한 키워드 검색. /admin/catchtable-test 페이지가
  // 어떻게 수집되는지 검증할 때 사용.
  catchtableSearch: `${API_PREFIX}/admin/crawl/catchtable/search`,
  // 캐치테이블 가게 상세 (가벼운 미리보기) — 검색 결과 카드에서 "상세 보기"
  // 클릭 시 같은 페이지의 모달에서 펼침.
  catchtableShop: (shopRef: string) => `${API_PREFIX}/admin/crawl/catchtable/shop/${shopRef}`,
  // 캐치테이블 가게 메뉴 — lazy 페치 (상세 페이지에서 "메뉴 불러오기" 클릭 시).
  catchtableShopMenus: (shopRef: string) =>
    `${API_PREFIX}/admin/crawl/catchtable/shop/${shopRef}/menus`,
  // 캐치테이블 AI 가 만든 가게 리뷰 종합 (한 줄 + 3-4 문장).
  catchtableShopReviewOverview: (shopRef: string) =>
    `${API_PREFIX}/admin/crawl/catchtable/shop/${shopRef}/review-overview`,
  // 다이닝코드 자체 검색 API. /admin/diningcode-test 페이지가 어떤 데이터가
  // 돌아오는지 검증할 때 사용. HTTP 직접 호출이라 Playwright 비용 없음.
  diningcodeSearch: `${API_PREFIX}/admin/crawl/diningcode/search`,
  // 다이닝코드 가게 상세 — POST /API/profile/ 한 방에 메뉴·사진·리뷰 첫 페이지·
  // 블로그·평점 분포 모두 옴. 검색 카드의 "상세 보기" 가 이 경로 호출.
  diningcodeShop: (vRid: string) => `${API_PREFIX}/admin/crawl/diningcode/shop/${vRid}`,
  // 다이닝코드 리뷰 페이지네이션 — 같은 /API/profile/ 에 tab=review&page=N
  // 으로 호출. 응답이 16섹션 모두 오지만 어댑터가 review 만 추려서 가볍게 반환.
  diningcodeShopReviews: (vRid: string) =>
    `${API_PREFIX}/admin/crawl/diningcode/shop/${vRid}/reviews`,
  // 다이닝코드 가게를 DB 에 저장(+모든 리뷰 페이지 끌어와 persist + AI 분석 큐잉).
  // POST. 어드민 상세 페이지의 "DB 에 저장" 버튼이 호출.
  diningcodeShopSave: (vRid: string) => `${API_PREFIX}/admin/crawl/diningcode/shop/${vRid}/save`,
  // 정식 /admin/diningcode 페이지 — 검색 결과 카드의 '등록됨' 배지용. vRid 다수를
  // 한 번에 조회. ids=콤마 분리.
  diningcodeRegistered: `${API_PREFIX}/admin/crawl/diningcode/registered`,
  // 일괄 저장 잡 — 검색 페이지에서 다중 선택 후 한 번에 저장. 진행률은 SSE.
  diningcodeBulkSaveJobs: `${API_PREFIX}/admin/crawl/diningcode/bulk-save/jobs`,
  diningcodeBulkSaveJob: (id: string) =>
    `${API_PREFIX}/admin/crawl/diningcode/bulk-save/jobs/${id}`,
  diningcodeBulkSaveJobEvents: (id: string) =>
    `${API_PREFIX}/admin/crawl/diningcode/bulk-save/jobs/${id}/events`,
  // ── 테이블링 (mobile-v2-api.tabling.co.kr 무인증 REST, 웹·앱 공유 백엔드) ──
  // 키워드 검색 — POST /v1/search/restaurants/map 정규화. 사이트맵 전수열거와
  // 별개로 키워드로 partner idx 를 바로 찾는다. ?q=&cursor=&pageSize=&sort=.
  tablingSearch: `${API_PREFIX}/admin/crawl/tabling/search`,
  // 가게 상세 — GET /v1/restaurant/:idx + /menu + /review 합본. /admin/tabling-test.
  tablingShop: (idx: string) => `${API_PREFIX}/admin/crawl/tabling/shop/${idx}`,
  // 리뷰 커서 페이지네이션 — ?cursor=<응답 nextCursor>.
  tablingShopReviews: (idx: string) => `${API_PREFIX}/admin/crawl/tabling/shop/${idx}/reviews`,
  // 가게를 DB 저장(+리뷰 persist + AI 큐 + 좌표 기반 로컬 canonical 자동매칭). POST.
  tablingShopSave: (idx: string) => `${API_PREFIX}/admin/crawl/tabling/shop/${idx}/save`,
  // 미입점 place(JSON-LD 얕은 티어) 저장. POST.
  tablingPlaceSave: (objectId: string) =>
    `${API_PREFIX}/admin/crawl/tabling/place/${objectId}/save`,
  // 등록됨 배지용 — idx 다수 한 번에 조회. ids=콤마 분리.
  tablingRegistered: `${API_PREFIX}/admin/crawl/tabling/registered`,
  // 사이트맵 기반 발견 — 검색 API 가 없어 사이트맵이 발견 백본.
  // tier=shop(partner ~4k) | place(미입점 ~225k, page 1~5).
  tablingDiscover: `${API_PREFIX}/admin/crawl/tabling/discover`,
  // 일괄 저장 잡 — 발견에서 다수 선택 후 한 번에 저장. 진행률은 SSE.
  tablingBulkSaveJobs: `${API_PREFIX}/admin/crawl/tabling/bulk-save/jobs`,
  tablingBulkSaveJob: (id: string) => `${API_PREFIX}/admin/crawl/tabling/bulk-save/jobs/${id}`,
  tablingBulkSaveJobEvents: (id: string) =>
    `${API_PREFIX}/admin/crawl/tabling/bulk-save/jobs/${id}/events`,
} as const;

export const Restaurant = {
  // 공개 식당 랭킹 — 비로그인/게스트도 접근. 긍정/부정 비율 정렬, 중립 토글.
  ranking: `${API_PREFIX}/restaurants/ranking`,
  // 공개 식당 리스트(지도 페이지). 좌표·대표 이미지·AI 통계 포함.
  publicList: `${API_PREFIX}/restaurants/public`,
  publicByPlaceId: (placeId: string) => `${API_PREFIX}/restaurants/public/${placeId}`,
  publicInsights: (placeId: string) => `${API_PREFIX}/restaurants/public/${placeId}/insights`,
  // 메뉴 탭 칼로리 — 카탈로그 판정 결과만(애매하면 빠짐). 메뉴 탭에서 지연 조회.
  publicMenuNutrition: (placeId: string) =>
    `${API_PREFIX}/restaurants/public/${placeId}/menu-nutrition`,
  // 이 식당의 언급 메뉴를 카테고리 계층 트리로. 멘션 횟수 + 긍/부 누적.
  publicCategoryTree: (placeId: string) =>
    `${API_PREFIX}/restaurants/public/${placeId}/category-tree`,
  // 페이지네이션 방문자 리뷰. detail 응답엔 reviewsFirstPage (10개) 만 동봉되고
  // 나머지는 여기서 offset/limit + sentiment/sort 로 가져온다.
  publicReviews: (placeId: string) => `${API_PREFIX}/restaurants/public/${placeId}/reviews`,
  // 공개 가중 랜덤 픽 — 홈 "오늘 뭐 먹지?" 슬롯. 어드민 smartPick 과 같은 서비스를
  // 입력만 바운드해 무인증으로 연다. POST — 후보 200개 placeId 배열이 URL 한도를 넘는다.
  publicSmartPick: `${API_PREFIX}/restaurants/public/smart-pick`,
  // 맛집 즐겨찾기 — 로그인 사용자 서버 저장분(비로그인은 클라 로컬 + 로그인 시
  // sync 병합). 버스/지하철 즐겨찾기와 동일 계약, 대상 1종(placeId).
  favorites: `${API_PREFIX}/restaurants/favorites`,
  favorite: (placeId: string) => `${API_PREFIX}/restaurants/favorites/${placeId}`,
  favoritesSync: `${API_PREFIX}/restaurants/favorites/sync`,
  list: `${API_PREFIX}/admin/restaurants`,
  byPlaceId: (placeId: string) => `${API_PREFIX}/admin/restaurants/place/${placeId}`,
  delete: (placeId: string) => `${API_PREFIX}/admin/restaurants/place/${placeId}`,
  summaryStatus: (placeId: string) =>
    `${API_PREFIX}/admin/restaurants/place/${placeId}/summary-status`,
  // SSE endpoint that multiplexes summary progress for many placeIds over a
  // single connection (?placeId=A&placeId=B&…). One connection per browser
  // tab keeps us under the HTTP/1.1 6-per-origin SSE cap, even with several
  // crawls in flight.
  summaryEvents: `${API_PREFIX}/admin/restaurants/summary-events`,
  // analysisVersion 이 비었거나 구버전인 done/failed 행을 다시 큐잉.
  // 재크롤 없이 새 분석 스키마를 기존 리뷰에 채울 때 쓴다.
  reanalyze: (placeId: string) => `${API_PREFIX}/admin/restaurants/place/${placeId}/reanalyze`,
  // 이 가게의 진행 중인 요약 작업을 중지. queued/pending 행을 'cancelled' 로
  // 마킹 + chain 클리어. 진행 중 청크는 끝까지 흘러간 뒤 자연 종료. 부팅
  // 자동 재큐잉에서도 cancelled 는 제외.
  cancelSummary: (placeId: string) =>
    `${API_PREFIX}/admin/restaurants/place/${placeId}/cancel-summary`,
  // 중지된(cancelled) 행만 골라 다시 큐잉. failed/parse_failed 등 LLM 에러
  // 카테고리는 손대지 않는다 — 그쪽은 reanalyze 가 담당. cancelledPlaces 표식
  // 도 함께 해제하므로 새 batch 가 들어와도 정상 흐름으로 들어간다.
  resumeSummary: (placeId: string) =>
    `${API_PREFIX}/admin/restaurants/place/${placeId}/resume-summary`,
  // 단건 리뷰를 어드민이 고른 모델로 다시 요약. 모델은 1회성 — 전역
  // defaultModel 은 안 바뀐다. 진행/결과는 summary-events SSE 로 흘러온다.
  reviewResummarize: (reviewId: string) =>
    `${API_PREFIX}/admin/restaurants/review/${reviewId}/resummarize`,
  // 식당 단위 인사이트 — 자주 언급되는 메뉴/팁/키워드 + 평균 점수.
  insights: (placeId: string) => `${API_PREFIX}/admin/restaurants/place/${placeId}/insights`,
  // 어드민 상세 리뷰 탭의 팁·메뉴 필터 — 공개 리뷰 목록과 같은 매칭으로 걸린 리뷰 id 만.
  reviewMatch: (placeId: string) =>
    `${API_PREFIX}/admin/restaurants/place/${placeId}/review-match`,
  // 기존 done 행의 menusJson/tipsJson/keywordsJson 을 정규화 분석 테이블
  // (menu_mentions / review_tags) 로 풀어쓰는 일회성 백필. LLM 재호출 없이
  // 이미 저장된 분석을 그대로 사용 — 분석 스키마 변경 없이 통계 인덱스만
  // 새로 깔 때 호출.
  analyticsBackfill: `${API_PREFIX}/admin/restaurants/analytics/backfill`,
  // 단일 식당 메뉴 그룹핑 — distinct nameNorm 들을 LLM 으로 canonical 그룹에
  // 매핑. 동기 응답 (보통 2~5초). 미분류 메뉴가 있는 식당 상세에서 호출.
  menusGroup: (placeId: string) => `${API_PREFIX}/admin/restaurants/place/${placeId}/menus/group`,
  // 메뉴 그룹핑 결과 + 긍/부 카운트 순위. canonical 매핑 없는 nameNorm 은
  // 자기 자신을 그룹키로 fallback 처리하고 unmappedMenus 에도 같이 노출.
  menusRanking: (placeId: string) =>
    `${API_PREFIX}/admin/restaurants/place/${placeId}/menus/ranking`,
  // 가중 랜덤 픽 — 분석 점수를 가중치로 써서 등록된 식당 중 하나를 고른다.
  // niney의 본 목적("선택 대신 골라주기")에 분석 결과를 직접 활용하는
  // 가장 작은 통합 지점.
  smartPick: `${API_PREFIX}/admin/restaurants/smart-pick`,
  // placeId 단위 누적 크롤 로그. 같은 가게의 여러 잡(과거 재크롤 포함)이 한
  // 흐름으로 보임. 상세 페이지 "크롤 로그" 아코디언이 호출.
  crawlLogs: (placeId: string) => `${API_PREFIX}/admin/restaurants/place/${placeId}/crawl-logs`,
  // 등록된 가게(canonical)의 시/도·시군구별 분포 집계 — 어드민 홈 대시보드의
  // 지역 통계 위젯이 호출. 주소 파싱 + 좌표 폴백으로 시군구를 파생해 집계한다.
  regionStats: `${API_PREFIX}/admin/restaurants/region-stats`,
} as const;

// 가게 정체(canonical) 통합 — 출처 가로지르는 같은 가게 묶기. 어드민이
// 후보 보고 수동 확정. 자동 매칭은 의도적으로 안 함.
export const Canonical = {
  // 후보 조회 — 좌표/이름 매칭 점수 임계 통과한 다른 canonical 들.
  candidates: (id: string) => `${API_PREFIX}/admin/canonical/${id}/candidates`,
  // 두 canonical 통합. body: { sourceCanonicalId, targetCanonicalId }
  merge: `${API_PREFIX}/admin/canonical/merge`,
  // canonical 분리 — 한 Restaurant 만 새 canonical 로 떼어냄.
  // body: { restaurantId }
  split: (id: string) => `${API_PREFIX}/admin/canonical/${id}/split`,
  // list 응답에 1차 매칭 제안이 끼는 걸 영구 닫기. body 없음.
  dismissSuggestion: (id: string) => `${API_PREFIX}/admin/canonical/${id}/suggestion/dismiss`,
  // 자동 매칭 큐 — 두 canonical 이 같은 가게일 수 있다는 검토 대기 쌍.
  proposals: `${API_PREFIX}/admin/canonical/proposals`,
  // 전수 재계산. 어드민 "전체 다시 돌리기" 버튼.
  proposalsRun: `${API_PREFIX}/admin/canonical/proposals/run`,
  proposalAccept: (id: string) => `${API_PREFIX}/admin/canonical/proposals/${id}/accept`,
  proposalReject: (id: string) => `${API_PREFIX}/admin/canonical/proposals/${id}/reject`,
  // canonical 행 통째로 삭제 — DC만 등록된 행도 지울 수 있게 placeId 기반 라우트와
  // 별개로 신설. FK Cascade 로 Restaurant/review/summary/proposal 모두 따라간다.
  delete: (id: string) => `${API_PREFIX}/admin/canonical/${id}`,
} as const;

// AI 분석 운영(메뉴 분류 batch) 화면용. 식당별 라우트는 Restaurant.menusGroup/
// menusRanking 으로 단일 처리하고, 여기는 다건 잡 + 상태 조회 전담.
export const Analytics = {
  // 식당별 정규화 상태 (메뉴 분류 페이지 메인 테이블).
  restaurantsStatus: `${API_PREFIX}/admin/analytics/restaurants`,
  // 다건 그룹핑 잡 시작. body: { placeIds: string[] }.
  groupingJobs: `${API_PREFIX}/admin/analytics/grouping-jobs`,
  // 잡 스냅샷 조회 (재접속/새로고침 직후 SSE 보다 먼저 호출).
  groupingJob: (id: string) => `${API_PREFIX}/admin/analytics/grouping-jobs/${id}`,
  // 잡 진행 SSE — 식당별 done/failed event push.
  groupingJobEvents: (id: string) => `${API_PREFIX}/admin/analytics/grouping-jobs/${id}/events`,
  // ── 글로벌 (식당 가로지르기) ────────────────────────────────────
  // 대시보드 카드용 핵심 카운터.
  overview: `${API_PREFIX}/admin/analytics/overview`,
  // 글로벌 메뉴 통계 — q/sort/minMentions/limit/includeUnlinked querystring.
  globalMenus: `${API_PREFIX}/admin/analytics/global-menus`,
  // 글로벌 머지 잡 시작 (body: {full:boolean}) + 스냅샷 + SSE.
  globalMergeJobs: `${API_PREFIX}/admin/analytics/global-merge-jobs`,
  globalMergeJob: (id: string) => `${API_PREFIX}/admin/analytics/global-merge-jobs/${id}`,
  globalMergeJobEvents: (id: string) =>
    `${API_PREFIX}/admin/analytics/global-merge-jobs/${id}/events`,
  // 카테고리 트리 — 글로벌 머지 이후 채워진 categoryPath 기반 누적 통계.
  categoryTree: `${API_PREFIX}/admin/analytics/category-tree`,
} as const;

// 주기 자동 실행 — 관리자가 cron 으로 "정규화 → 글로벌 머지" 파이프라인을
// 예약. 인프로세스 스케줄러(croner)가 단일 인스턴스 안에서 돌고, 설정은
// SQLite 에 영속화되어 재시작 후 부팅 시 복원된다.
export const Schedule = {
  // 설정 조회/변경 — GET(현재 설정+다음 실행 시각), PUT(enabled/cronExpr/timezone).
  config: `${API_PREFIX}/admin/schedule`,
  // 지금 실행 — cron tick 을 기다리지 않고 즉시 파이프라인을 돌린다(manual).
  run: `${API_PREFIX}/admin/schedule/run`,
  // 실행 이력 — 최근 run 목록 + 진행 중 run id.
  runs: `${API_PREFIX}/admin/schedule/runs`,
  // 진행 SSE — manual/cron run 의 단계별 진행을 push.
  runEvents: `${API_PREFIX}/admin/schedule/run-events`,
  // cron 식 검증 + 다음 실행 시각 미리보기 (저장 전 입력 검증용).
  preview: `${API_PREFIX}/admin/schedule/preview`,
} as const;

// 맛집 자동 발견 — 키워드 한 줄 + 카테고리 칩 + targetCount 받아 AI 키워드 8 개
// 생성 → 다중 검색 → dedupe → 그룹 5 개씩 직렬 크롤(=Naver Place 등록) 까지.
// 잡 상태는 SSE 로 push.
export const AutoDiscover = {
  jobs: `${API_PREFIX}/admin/auto-discover/jobs`,
  job: (id: string) => `${API_PREFIX}/admin/auto-discover/jobs/${id}`,
  // 후보 리스트 확인 후 등록(크롤) 시작 — awaiting_confirmation 해제.
  jobConfirm: (id: string) => `${API_PREFIX}/admin/auto-discover/jobs/${id}/confirm`,
  jobEvents: (id: string) => `${API_PREFIX}/admin/auto-discover/jobs/${id}/events`,
} as const;

// 맛집 자동 발굴 — cron 으로 지역을 (랜덤/고정) 골라 검색 → 후보를 텔레그램
// 으로 보내고 사용자가 고른 가게만 크롤. schedule 과 같은 인프로세스 스케줄러를
// 쓰지만 jobType('random-crawl')·파이프라인·상태머신이 달라 경로를 분리한다.
export const RandomCrawl = {
  // 설정 조회/변경 — GET(현재 설정+다음 실행 시각), PUT(enabled/cron/지역/후보수…).
  config: `${API_PREFIX}/admin/random-crawl`,
  // 지금 실행 — cron tick 을 기다리지 않고 즉시(manual).
  run: `${API_PREFIX}/admin/random-crawl/run`,
  // 실행 이력 — 최근 run 목록 + 진행 중 run id.
  runs: `${API_PREFIX}/admin/random-crawl/runs`,
  // 진행 SSE — 지역선정/검색/후보대기/크롤 단계를 push.
  runEvents: `${API_PREFIX}/admin/random-crawl/run-events`,
  // cron 식 검증 + 다음 실행 시각 미리보기.
  preview: `${API_PREFIX}/admin/random-crawl/preview`,
  // 지역 옵션 — 전체 시도→시군구 트리.
  regions: `${API_PREFIX}/admin/random-crawl/regions`,
  // 특정 시군구의 동 목록 (?sido=&sigungu=).
  regionDongs: `${API_PREFIX}/admin/random-crawl/regions/dongs`,
} as const;

// 음식 카탈로그(food) — 식단 관리(meal)의 마스터 데이터. 사용자 표면은 자동완성 검색
// 하나(인증 사용자, 레이트리밋), 나머지는 어드민(카탈로그 편집 + 적재 잡). 적재 잡은
// random-crawl 과 같은 "설정 + 지금 실행 + 이력 + SSE" 골격(별도 모듈·별도 레지스트리).
export const Food = {
  // 자동완성 — ?q=(1~40자)[&limit≤20]. 인증 사용자.
  search: `${API_PREFIX}/food/search`,
  // 음식 → 수집된 메뉴·리뷰에서 확인된 식당 역검색. 좌표가 있으면 반경 필터.
  restaurants: (foodId: string) => `${API_PREFIX}/food/${foodId}/restaurants`,
  // 카탈로그 목록(필터·정렬·페이지) / 수기 등록(POST).
  adminItems: `${API_PREFIX}/admin/food/items`,
  // 단건 편집(PATCH).
  adminItem: (id: string) => `${API_PREFIX}/admin/food/items/${id}`,
  // 집계(총/활성/분류됨/출처별/조리형태별).
  adminStats: `${API_PREFIX}/admin/food/stats`,
  // 서로 다른 소스의 필드 값이 충돌한 항목 검토 큐 / 단건 해결(PATCH).
  adminMergeConflicts: `${API_PREFIX}/admin/food/merge-conflicts`,
  adminMergeConflict: (id: string) => `${API_PREFIX}/admin/food/merge-conflicts/${id}`,
  // 사진 인식 원본 → 최종 식단 교정 품질 집계(?days=1..365). ADMIN 전용.
  adminRecognitionQuality: `${API_PREFIX}/admin/food/recognition-quality`,
  // 메뉴 칼로리 판정 엔진 어휘(어드민 편집).
  adminMenuLexicon: `${API_PREFIX}/admin/food/menu-lexicon`,
  adminMenuLexiconEntry: (id: string) => `${API_PREFIX}/admin/food/menu-lexicon/${id}`,
  // 열량이 비었거나 이름으로 추정한 식단 항목 이름 목록(기록 수 순) / 추정 다시 돌리기(POST).
  adminMealNutritionGaps: `${API_PREFIX}/admin/food/meal-nutrition-gaps`,
  adminMealNutritionGapsEstimate: `${API_PREFIX}/admin/food/meal-nutrition-gaps/estimate`,
  // 영양 기준 음식 — 목록(GET)·어드민 지정(PUT)·해제(DELETE ?name=) / 다시 연결(POST) / 기준 후보 검색(GET ?q=).
  adminNutrientRefs: `${API_PREFIX}/admin/food/nutrient-refs`,
  adminNutrientRefsLink: `${API_PREFIX}/admin/food/nutrient-refs/link`,
  adminNutrientRefCandidates: `${API_PREFIX}/admin/food/nutrient-refs/candidates`,
  // 적재 잡 설정 조회/변경 — GET/PUT.
  importConfig: `${API_PREFIX}/admin/food/import`,
  // 지금 실행(manual) — body 로 이번 회차 소스/분류 여부 오버라이드 가능.
  importRun: `${API_PREFIX}/admin/food/import/run`,
  // 실행 이력 + 진행 중 run id.
  importRuns: `${API_PREFIX}/admin/food/import/runs`,
  // 진행 SSE(EventSource — 인증은 ?token=).
  importRunEvents: `${API_PREFIX}/admin/food/import/run-events`,
  // cron 식 검증 + 다음 실행 시각 미리보기.
  importPreview: `${API_PREFIX}/admin/food/import/preview`,
} as const;

// 식단 관리(meal) — 개인 기록·사진 인식·통계·선호·추천. 전부 로그인 필수(공개 표면 없음).
// 사진 입력은 앱에서만 하지만 API 는 플랫폼 구분이 없다(웹도 같은 계약으로 조회·추천).
export const Meal = {
  // 기록 목록(?from&to&slot&cursor&limit&withPhotos) / 생성.
  entries: `${API_PREFIX}/meals`,
  // 내 식단 데이터 전체 JSON 내보내기 / 강한 확인 문자열을 요구하는 전체 삭제.
  dataExport: `${API_PREFIX}/meals/data/export`,
  // 사진 바이너리까지 포함한 검증 가능한 휴대용 백업(JSON+base64) / 멱등 복원.
  dataBackup: `${API_PREFIX}/meals/data/backup`,
  dataRestore: `${API_PREFIX}/meals/data/backup/restore`,
  // 텍스트 기록을 보존한 채 오래된 사진만 미리보기/정리.
  photoRetention: `${API_PREFIX}/meals/data/photos/retention`,
  data: `${API_PREFIX}/meals/data`,
  // 단건 조회·수정·삭제.
  entry: (id: string) => `${API_PREFIX}/meals/${id}`,
  // 달력 요약(?month=YYYY-MM).
  calendar: `${API_PREFIX}/meals/calendar`,
  // 기간 통계(?from&to).
  stats: `${API_PREFIX}/meals/stats`,
  // 통계 — 묶음(조리 형태·주재료·요리 계통)별 영양 몫(?from&to).
  statsNutrition: `${API_PREFIX}/meals/stats/nutrition`,
  statsNutrients: `${API_PREFIX}/meals/stats/nutrients`,
  skips: `${API_PREFIX}/meals/skips`,
  // 여러 칸 한 번에 표시·지우기(POST { set, clear }).
  skipsBatch: `${API_PREFIX}/meals/skips/batch`,
  // 사진 업로드(multipart, 필드 file) — 서버가 토큰 발급.
  photos: `${API_PREFIX}/meals/photos`,
  // 원본/썸네일 조회(JWT 필요 — <img src> 직접 불가) + 삭제.
  photo: (token: string) => `${API_PREFIX}/meals/photos/${token}`,
  photoThumb: (token: string) => `${API_PREFIX}/meals/photos/${token}/thumb`,
  // 사진 복제 — 지난 기록의 사진을 이번 기록에 쓸 때. 참조가 아니라 복사여야 원본을 지워도 안 사라진다.
  photoCopy: (token: string) => `${API_PREFIX}/meals/photos/${token}/copy`,
  // 이 음식을 지난번에 어떻게 먹었나(?name=) — 사진·양·분류. 수동 입력 자동완성 보조.
  recentItem: `${API_PREFIX}/meals/items/recent`,
  // 입력 화면 빠른 추가 칩 — 자주 먹은 음식(?slot=&limit=) + 기본 목록.
  frequentItems: `${API_PREFIX}/meals/items/frequent`,
  // 같이 먹은 것 묻기(?date=&exclude=) — 그날 이미 아는 것과 칩으로 낼 반찬·유제품·과일.
  extras: `${API_PREFIX}/meals/extras`,
  // 지난 기록에 한꺼번에 답하기 — 곁들인 것을 다 모르는 날(?days=) / '없음' 답을 여러 기록에 넣고 빼기(POST { set, clear }).
  extrasPending: `${API_PREFIX}/meals/extras/pending`,
  extrasBatch: `${API_PREFIX}/meals/extras/batch`,
  // 끼니별 "내가 보통 먹는 시각" — 시간 입력 프리셋.
  timePresets: `${API_PREFIX}/meals/time-presets`,
  // 식당 메뉴에서 넣기(?placeId=) — 그 집 등록 메뉴를 넣을 음식(표준명·분류·1인분 열량)으로.
  placeMenus: `${API_PREFIX}/meals/place-menus`,
  // 사진 → 음식 인식(동기, purpose meal-photo).
  recognize: `${API_PREFIX}/meals/recognize`,
  // 선호 설정 조회/저장(사용자당 1행).
  preference: `${API_PREFIX}/meals/preference`,
  // 추천 생성(POST) / 최근 목록(GET) / 전체 삭제(DELETE, 확인 문구).
  recommendations: `${API_PREFIX}/meals/recommendations`,
  // 추천 단건 삭제(DELETE).
  recommendation: (id: string) => `${API_PREFIX}/meals/recommendations/${id}`,
  // 추천 화면 진입용 컨텍스트(기록 수·최근 음식·선호·최신 추천).
  recommendationContext: `${API_PREFIX}/meals/recommendations/context`,
  // 추천 피드백(👍👎·먹었어요).
  recommendationFeedback: (id: string) => `${API_PREFIX}/meals/recommendations/${id}/feedback`,
  // 후보 선택·후보별 평가·식당 열기 등 불변 행동 이벤트.
  recommendationEvents: (id: string) => `${API_PREFIX}/meals/recommendations/${id}/events`,
  // 영양소 점검(?days=) — 최근 기록의 하루 평균 섭취 vs 2020 한국인 영양소 섭취기준.
  nutrition: `${API_PREFIX}/meals/nutrition`,
  // 영양제 조언 생성(POST, 텍스트 LLM) / 최근 조언(GET).
  nutritionAdvice: `${API_PREFIX}/meals/nutrition/advice`,
} as const;

// 건강식단 스토리 — 누구나 보는 손수 만든 콘텐츠(원고는 서버 파일). 초안은 관리자에게만.
export const MealStory = {
  list: `${API_PREFIX}/meal-stories`,
  detail: (slug: string) => `${API_PREFIX}/meal-stories/${slug}`,
  // 장면 사진 — <img> 가 바로 부른다(인증 없음).
  image: (slug: string, file: string) => `${API_PREFIX}/meal-stories/${slug}/images/${file}`,
  // 기록 화면이 재료를 펼쳐 놓는 레시피 — 재료마다의 1인분 값과 대신 넣을 수 있는 것.
  recipe: (slug: string) => `${API_PREFIX}/meal-stories/${slug}/recipe`,
  // [이 레시피로 기록](POST, 로그인) — 레시피를 카탈로그 음식으로 맞추고 그 id 를 준다.
  food: (slug: string) => `${API_PREFIX}/meal-stories/${slug}/food`,
} as const;

// provider × purpose 조합으로 row 를 식별한다. purpose='chat' 이 기본이며
// 같은 provider 에 'image' 등 다른 용도를 따로 등록할 수 있다.
export const Ai = {
  complete: `${API_PREFIX}/admin/ai/complete`,
  completeBatch: `${API_PREFIX}/admin/ai/complete-batch`,
  providers: `${API_PREFIX}/admin/ai/providers`,
  provider: (id: string, purpose: string) => `${API_PREFIX}/admin/ai/providers/${id}/${purpose}`,
  testProvider: (id: string, purpose: string) =>
    `${API_PREFIX}/admin/ai/providers/${id}/${purpose}/test`,
  providerModels: (id: string, purpose: string) =>
    `${API_PREFIX}/admin/ai/providers/${id}/${purpose}/models`,
  // 저장 없이 입력 폼의 키를 그대로 써서 모델 목록만 받아옴 — 신규 등록 시
  // 키 검증 + 모델 선택을 한 번에 끝내려고 둔 미리보기 엔드포인트.
  providerModelsPreview: (id: string, purpose: string) =>
    `${API_PREFIX}/admin/ai/providers/${id}/${purpose}/models/preview`,
  // LLM 사용량 텔레메트리 — 스냅샷(초기 로드/폴백) + SSE 스트림(실시간).
  // 표시 전용 인메모리 집계라 서버 재시작 시 리셋된다.
  telemetry: `${API_PREFIX}/admin/ai/telemetry`,
  telemetryStream: `${API_PREFIX}/admin/ai/telemetry/stream`,
} as const;

// 범용 작업 로그 — 모든 기능의 run/스텝 로그 조회 + 실패 run LLM 분석 +
// 보존 기간 설정. 어드민 전용.
export const Logs = {
  runs: `${API_PREFIX}/admin/logs/runs`,
  run: (id: string) => `${API_PREFIX}/admin/logs/runs/${id}`,
  // run 의 스텝 로그 — cursor pagination (debug 포함 4종 level 필터).
  runLogs: (id: string) => `${API_PREFIX}/admin/logs/runs/${id}/logs`,
  // 실패 run 수동 재분석 — 검증 후 비동기로 분석을 띄우고 즉시 running
  // 스냅샷을 반환. 완료는 run 상세 폴링으로 확인.
  analyze: (id: string) => `${API_PREFIX}/admin/logs/runs/${id}/analyze`,
  // 전역 보존 기간 — GET/PUT 동일 경로.
  config: `${API_PREFIX}/admin/logs/config`,
} as const;

// 외부 지도 SDK 키 관리. AI 키와 별개 라우트로 둔다 — provider 식별자 외엔
// 모델·동시성 등 LLM 고유 옵션이 필요 없어서 같은 모듈로 묶기 어색함.
// secret 은 평문 키 반환 (admin only) — vworld JS SDK init 에 필요.
export const SettingsMap = {
  list: `${API_PREFIX}/admin/settings/map`,
  provider: (id: string) => `${API_PREFIX}/admin/settings/map/${id}`,
  secret: (id: string) => `${API_PREFIX}/admin/settings/map/${id}/secret`,
  // 공개 — 맛집 지도 페이지가 vworld WMTS 호출에 쓸 키. 키 미등록 시 404.
  publicConfig: `${API_PREFIX}/settings/map/public`,
} as const;

// 텔레그램 봇 설정 — 어드민 "설정 > 텔레그램". DB 우선 + .env fallback,
// 토큰은 마스킹. 저장 시 즉시 봇 재구성(서버 재시작 불필요).
export const SettingsTelegram = {
  // GET(마스킹 설정 조회), PUT(토큰/chatId 설정), DELETE(DB 행 삭제 → env fallback).
  config: `${API_PREFIX}/admin/settings/telegram`,
  // 현재 저장된 설정으로 getMe → getChat → 테스트 메시지 전송 검증.
  test: `${API_PREFIX}/admin/settings/telegram/test`,
  // 폴러를 잠시 멈추고 message 롱폴로 chat_id 자동 탐색.
  resolveChatId: `${API_PREFIX}/admin/settings/telegram/resolve-chat-id`,
} as const;

// 메뉴판 읽기 — 어드민 테스트(/admin/menu-board). 사진 한 장을 비전 LLM(purpose menu-board)이 메뉴 목록으로
// 읽는다. 샘플은 collect:menu-boards 가 모은 캐치테이블 메뉴판 사진(key = '<shopRef>__board-N'), 정확도는
// eval:menu-boards 가 남긴 회귀 평가 리포트.
export const MenuBoard = {
  read: `${API_PREFIX}/admin/menu-board/read`,
  samples: `${API_PREFIX}/admin/menu-board/samples`,
  sampleImage: (key: string) => `${API_PREFIX}/admin/menu-board/samples/${key}/image`,
  evalReport: `${API_PREFIX}/admin/menu-board/eval`,
} as const;

// 정산하기의 영수증 업로드/추출 엔드포인트. 인증된 사용자(USER+) 만 사용
// 가능 — 정산 자체가 로그인 사용자 기능. 추출은 vision LLM 호출이라 비용이
// 들지만 MVP 에서는 제한 없음.
export const SettlementExtraction = {
  upload: `${API_PREFIX}/settlement-extraction/upload`,
  extract: `${API_PREFIX}/settlement-extraction/extract`,
  preview: (token: string) => `${API_PREFIX}/settlement-extraction/preview/${token}`,
} as const;

// 정산 세션 — 로그인 사용자 본인만 사용한다. list/get/delete 모두 소유자
// 검증을 라우트 핸들러에서 한다.
//
// share/shared 는 한 쌍: share 는 owner 가 토큰을 만들고/회수하는 인증 경로,
// shared 는 누구나 토큰만 알면 read-only 로 결과를 보는 공개 경로. 공개
// 응답에서는 receiptPreviewUrl/userId 가 빠진다.
// 사용자별 단골 참여자 — 본인 데이터만 조회/수정/삭제. 검색은 querystring q.
// 정산 입력 화면 자동완성과 /me/contacts 관리 페이지가 호출.
export const SettlementContact = {
  list: `${API_PREFIX}/me/contacts`,
  one: (id: string) => `${API_PREFIX}/me/contacts/${id}`,
} as const;

export const Settlement = {
  list: `${API_PREFIX}/settlements`,
  create: `${API_PREFIX}/settlements`,
  one: (id: string) => `${API_PREFIX}/settlements/${id}`,
  // PUT 으로 본문(참여자/차수/항목) 전체 replace. 차수 추가/삭제·참여자
  // 명단·참석 변경까지 한 번에. 이전 /participants 부분 엔드포인트 폐기.
  update: (id: string) => `${API_PREFIX}/settlements/${id}`,
  share: (id: string) => `${API_PREFIX}/settlements/${id}/share`,
  shared: (token: string) => `${API_PREFIX}/share/settlements/${token}`,
} as const;

// 그룹 투표 픽 — 방장(로그인)이 맛집 후보로 투표방을 만들고 링크로 공유,
// 참가자는 비로그인 복수 찬성(approval) 투표. 공개 경로는 정산 공유와 동일한
// /share/* 관례. 토큰을 안다 = 접근 허용, 만료 410.
export const Vote = {
  list: `${API_PREFIX}/votes`,
  create: `${API_PREFIX}/votes`,
  close: (id: string) => `${API_PREFIX}/votes/${id}/close`,
  shared: (token: string) => `${API_PREFIX}/share/votes/${token}`,
  sharedBallot: (token: string) => `${API_PREFIX}/share/votes/${token}/ballot`,
} as const;

// 정산 입력 화면의 서버 임시저장. 자동저장으로 다기기 동기화. upsert 는
// (userId, placeId) 키를 서버가 본문에서 추출해 사용 — id 를 클라이언트가
// 모르는 상태에서 PUT 가능. 완성된 정산 저장 성공 시 매칭 draft 가 자동
// 삭제되므로 일반 사용자 흐름에서 DELETE 를 직접 호출할 일은 거의 없다.
// 목록은 메타만(payload 제외), 이어쓰기는 byPlace(?placeId=, 생략 시 식당 미지정 슬롯) 단건 조회.
export const SettlementDraft = {
  list: `${API_PREFIX}/settlement-drafts`,
  upsert: `${API_PREFIX}/settlement-drafts`,
  byPlace: `${API_PREFIX}/settlement-drafts/by-place`,
  one: (id: string) => `${API_PREFIX}/settlement-drafts/${id}`,
} as const;

// 서울시 버스 — 전부 비로그인 공개 (맛집 공개 지도와 동일 정책).
// 검색은 서버 정류소 자료 우선(못 찾으면 서울시 API·DB 30일 캐시), 도착/위치는 무캐싱 실시간 프록시(폴링은 화면 활성 시만).
export const Bus = {
  // 이름·번호 검색 — 서버 정류소 자료 우선, 못 찾으면 서울시 API(키워드 30일 기억·하루 한도)로 보탠다.
  stationSearch: `${API_PREFIX}/bus/stations/search`,
  // 정류장 고유 ID(stId)로 한 곳 — 즐겨찾기·공유 링크로 연 정류장 되살리기(서버 자료만, 없으면 404).
  stationById: (stId: string) => `${API_PREFIX}/bus/stations/by-id/${stId}`,
  // 좌표 기반 주변 정류장 — lat/lng(WGS84) + radius(m, 기본 500·상한 1000).
  stationsNearby: `${API_PREFIX}/bus/stations/nearby`,
  // 정류소 실시간 도착정보 — 노선별 busRouteId/staOrd/도착메시지.
  // arsId '0'(가상정류장)은 400.
  stationArrivals: (arsId: string) => `${API_PREFIX}/bus/stations/${arsId}/arrivals`,
  // 노선 구간 실시간 버스 위치 — startOrd/endOrd 는 도착정보의 staOrd 윈도우.
  busPositions: (busRouteId: string) => `${API_PREFIX}/bus/routes/${busRouteId}/positions`,
  // 노선 상세 합본 — 형상(폴리라인)+경유 정류소+기본정보. 정적 데이터라
  // DB 30일 캐시, 노선당 최초 1회만 업스트림 3콜 소비.
  routeDetail: (busRouteId: string) => `${API_PREFIX}/bus/routes/${busRouteId}/detail`,
  // ── 즐겨찾기 (여기만 인증 필요 — 로그인 사용자의 서버 저장분) ──
  // 비로그인은 클라이언트 저장. PUT/DELETE 응답 = 전체 목록(캐시 통째 교체).
  favorites: `${API_PREFIX}/bus/favorites`,
  favoriteStation: (stId: string) => `${API_PREFIX}/bus/favorites/stations/${stId}`,
  favoriteRoute: (stId: string, busRouteId: string) =>
    `${API_PREFIX}/bus/favorites/routes/${stId}/${busRouteId}`,
  // 로그인 직후 게스트 저장분 union 병합 (POST, 멱등).
  favoritesSync: `${API_PREFIX}/bus/favorites/sync`,
} as const;

// 수도권 전철 — 전부 비로그인 공개 (버스와 동일 정책). 역사마스터를 DB 에
// 전량 적재해 검색은 로컬 조회(업스트림 0콜) — 라이브 검색 허용. 실시간
// 도착/열차위치는 차수 진행에 따라 추가된다.
export const Subway = {
  stationSearch: `${API_PREFIX}/subway/stations/search`,
  // 좌표 기반 주변 역 — lat/lng(WGS84) + radius(m, 기본 1500·상한 3000).
  // 로컬 마스터 조회라 버스와 달리 셀 캐시·쿼터가 없다.
  stationsNearby: `${API_PREFIX}/subway/stations/nearby`,
  // 역 실시간 도착정보 — stationId 는 `${lineId}:${name}` 합성(콜론·한글 포함)
  // 이라 빌더가 인코딩까지 책임진다. 서버는 역명 단위 15초 마이크로 캐시.
  stationArrivals: (stationId: string) =>
    `${API_PREFIX}/subway/stations/${encodeURIComponent(stationId)}/arrivals`,
  // 호선 상세 — 노선별 역 순서(sections, 지선 분리) + 근사 폴리라인 원천.
  // 로컬 적재 데이터라 캐시·쿼터 없음.
  lineDetail: (lineId: string) => `${API_PREFIX}/subway/lines/${lineId}/detail`,
  // 호선 전체 실시간 열차 위치 — 역 기준 상태(GPS 없음), 서버가 역 좌표 enrich.
  // 도착과 같은 15초 마이크로 캐시·쿼터 공유.
  linePositions: (lineId: string) => `${API_PREFIX}/subway/lines/${lineId}/positions`,
  // 역 시간표(1~9호선) — DB blob 30일 캐시. stationId 인코딩은 빌더 책임.
  stationTimetable: (stationId: string) =>
    `${API_PREFIX}/subway/stations/${encodeURIComponent(stationId)}/timetable`,
  // 시간대별 혼잡도(정적 통계, 1~8호선) — 로컬 적재 데이터.
  stationCongestion: (stationId: string) =>
    `${API_PREFIX}/subway/stations/${encodeURIComponent(stationId)}/congestion`,
  // 경로 탐색(로컬 그래프 다익스트라) — ?from=&to= (stationId, 인코딩은 호출측
  // 쿼리 직렬화가 담당).
  path: `${API_PREFIX}/subway/path`,
  // ── 즐겨찾기 (여기만 인증 필요 — 버스 즐겨찾기와 동일 정책) ──
  // 비로그인은 클라이언트 저장. PUT/DELETE 응답 = 전체 목록(캐시 통째 교체).
  favorites: `${API_PREFIX}/subway/favorites`,
  favoriteStation: (stationId: string) =>
    `${API_PREFIX}/subway/favorites/stations/${encodeURIComponent(stationId)}`,
  favoriteLine: (stationId: string, lineId: string) =>
    `${API_PREFIX}/subway/favorites/lines/${encodeURIComponent(stationId)}/${lineId}`,
  // 로그인 직후 게스트 저장분 union 병합 (POST, 멱등).
  favoritesSync: `${API_PREFIX}/subway/favorites/sync`,
} as const;

// ── 대기정보(에어코리아, data.go.kr 15073861 ArpltnInforInqireSvc) ────────────
// 공개 프록시(비로그인). 업스트림 5개 오퍼레이션을 1:1 로 노출하되 서버가 캐시
// (측정 10분·예보 20~60분)와 stale 폴백으로 개발계정 일 500건 쿼터를 지킨다.
export const AirQuality = {
  // 시도별 실시간 측정정보 — 서버는 업스트림 '전국' 1콜을 캐시해 sidoName 으로
  // 거른다(광주·전남 통합 라벨 '전남광주' 포함 매칭). '전국' 이면 전체.
  // 한글 경로라 빌더가 인코딩을 책임진다.
  sidoRealtime: (sidoName: string) => `${API_PREFIX}/air/sido/${encodeURIComponent(sidoName)}`,
  // 측정소별 실시간 측정정보 — ?term=DAILY|MONTH|3MONTH. DAILY 는 시간별 원본,
  // MONTH/3MONTH 는 서버가 일평균으로 접어 내려준다.
  stationHistory: (stationName: string) =>
    `${API_PREFIX}/air/stations/${encodeURIComponent(stationName)}/history`,
  // 통합대기환경지수 '나쁨' 이상 측정소 목록.
  badStations: `${API_PREFIX}/air/bad-stations`,
  // 대기질 예보통보(미세먼지·초미세먼지·오존, 오늘/내일/모레) — ?date=YYYY-MM-DD
  // (기본 오늘, 당일 발표분이 없으면 전일로 폴백).
  forecast: `${API_PREFIX}/air/forecast`,
  // 초미세먼지 주간예보(D+3~D+6) — ?date=발표일(기본 오늘→전일 폴백).
  weeklyForecast: `${API_PREFIX}/air/forecast/weekly`,
  // ── 측정소 정보(별도 API: 측정소정보 15073877 MsrstnInfoInqireSvc) ──
  // 전국 측정소 좌표·주소·측정항목 — 서버 24시간 캐시. 지도 마커 원천.
  stations: `${API_PREFIX}/air/stations`,
  // 좌표 기반 내 주변 측정소 — ?lat&lng&radius(m, 기본 10000)&limit(기본 5). 캐시된
  // 목록에서 거리 계산 + 현재 측정값 조인(업스트림 추가 호출 없음).
  stationsNearby: `${API_PREFIX}/air/stations/nearby`,
  // 측정소명/주소 검색 — ?q=(1~30자), 캐시된 목록 로컬 검색.
  stationSearch: `${API_PREFIX}/air/stations/search`,
  // ── 내 대기 위치(저장 지점, 인증 필요 — 게스트는 클라이언트 persist) ──
  // GET 현재 / PUT 저장(덮어쓰기) / DELETE 해제. 응답은 변경 후 상태.
  location: `${API_PREFIX}/air/location`,
} as const;

// ── 날씨(기상청 단기예보 15084084 VilageFcstInfoService_2.0 · 중기예보 15059468
// MidFcstInfoService) ──────────────────────────────────────────────────────────
// 공개 프록시(비로그인). 업스트림 8개 오퍼레이션을 5개 읽기 엔드포인트로 묶되 서버가
// 발표 시각(base) 계산·캐시(다음 발표 전까지)·stale 폴백을 맡는다. 격자(nx,ny)는
// 위·경도에서 @repo/utils latLngToKmaGrid 로 만든다.
export const Weather = {
  // 초단기실황(정시 관측) + 초단기예보(6시간) — ?nx&ny.
  nowcast: `${API_PREFIX}/weather/nowcast`,
  // 단기예보(발표 +1시간 ~ +3일, 시각별 + 일별 요약) — ?nx&ny.
  forecast: `${API_PREFIX}/weather/forecast`,
  // 예보 버전(ODAM/VSRT/SHRT 파일 생성 시각).
  versions: `${API_PREFIX}/weather/versions`,
  // 중기육상예보 + 중기기온 + 중기전망(D+4~D+10) — ?land=11B00000&ta=11B10101&stn=109.
  mid: `${API_PREFIX}/weather/mid`,
  // 중기해상예보 — ?regId=12A20000.
  midSea: `${API_PREFIX}/weather/mid/sea`,
  // AWS 방재기상관측 매분 자료(기상청 API허브) — ?lat&lng[&radius&limit]. 가장 가까운 관측소의
  // 지금 값으로 격자 실황을 보강. 키/활용신청 없으면 enabled=false 로 200.
  aws: `${API_PREFIX}/weather/aws`,
} as const;

// ── 바다(국립해양조사원 생활해양예보지수 6종 · 조석예보 15156018 · 이안류 15156028) ──────────
// 공개 프록시(비로그인). 활동별 7일 예보를 서버가 전량 받아 캐시(1시간)하고, 물때는 좌표 기준 가장
// 가까운 예보지점의 하루치를 지점·날짜 단위로 캐시한다.
export const Sea = {
  // 활동별 지점 × 7일 오전/오후 지수 — ?activity=beach|surf|fishing|mudflat|seaSplit|seaTrip.
  forecast: `${API_PREFIX}/sea/forecast`,
  // 가장 가까운 조석 예보지점의 만조·간조 — ?lat&lng&date=YYYY-MM-DD.
  tide: `${API_PREFIX}/sea/tide`,
} as const;

// ── 일상지도(전국 CCTV·공중화장실 CSV + 병의원 심평원 API 적재) ─────────────────
// 공개(비로그인). 로컬 SQLite 조회뿐이라 업스트림 쿼터 없음. 지도 뷰포트(bbox)+줌이 조회 단위 —
// 줌이 임계 이상이면 개별 지점, 아니면 서버 집계 셀을 내려준다.
// 주차 — 주차장(표준데이터+서울)·전기차 충전소·공항 주차. docs/PLAN-parking.md
export const Parking = {
  // 적재·실시간 폴링 상태.
  status: `${API_PREFIX}/parking/status`,
  // 주차장 뷰포트 조회 — ?bbox&zoom[&publicOnly=1][&freeOnly=1][&liveOnly=1].
  lotPoints: `${API_PREFIX}/parking/lots/points`,
  // 좌표 기준 거리순 — ?lat&lng[&radius≤3000][&limit≤30][필터].
  lotNearby: `${API_PREFIX}/parking/lots/nearby`,
  lotDetail: (id: string) => `${API_PREFIX}/parking/lots/${encodeURIComponent(id)}`,
  // 충전소 뷰포트/주변/상세 — 필터 fastOnly·freeParkingOnly·availableOnly·openOnly.
  evPoints: `${API_PREFIX}/parking/ev/points`,
  evNearby: `${API_PREFIX}/parking/ev/nearby`,
  evDetail: (id: string) => `${API_PREFIX}/parking/ev/${encodeURIComponent(id)}`,
  // 공항 주차 실시간(한국공항공사 13곳 + 인천) — 서버 폴러 메모리.
  airports: `${API_PREFIX}/parking/airports`,
  // 맛집 상세 '가는 법' — 리뷰의 '주차' 관점 집계·팁.
  restaurantReviews: (placeId: string) => `${API_PREFIX}/restaurants/public/${encodeURIComponent(placeId)}/parking-reviews`,
} as const;

// 등산 — 100대 명산·전국 주요 봉우리·국립공원 공식 코스(GPX·산행안전지도 적재본 + 산림청·등산트레킹지원센터). 공개. 산·코스·주변·사진·GPX 는
// 로컬 SQLite 조회뿐, 오늘의 조건·추천만 공공 API 를 서버 캐시로 부른다. docs/PLAN-hiking.md
export const Hiking = {
  // 산 목록 전부 — 100대 명산 + 전국 주요 봉우리(코스가 있는 곳, 수천 곳). 지도 마커·목록, 검색·권역 필터는 클라이언트.
  mountains: `${API_PREFIX}/hiking/mountains`,
  // 산 상세 + 코스 요약(선 포함).
  mountain: (id: string) => `${API_PREFIX}/hiking/mountains/${encodeURIComponent(id)}`,
  // 코스 상세 — 고도 프로필·노면·지점.
  course: (id: string) => `${API_PREFIX}/hiking/courses/${encodeURIComponent(id)}`,
  // 코스 오늘의 조건 — 오늘·내일·모레 날씨(정상 추정 기온)·대기·산불위험·해 시각.
  conditions: (id: string) => `${API_PREFIX}/hiking/courses/${encodeURIComponent(id)}/conditions`,
  // 코스 주변 — 들머리 정류장·주차·화장실, 하산 후 맛집.
  around: (id: string) => `${API_PREFIX}/hiking/courses/${encodeURIComponent(id)}/around`,
  // 코스 GPX 파일(다른 등산 앱·GPS 에 넣기) — 선·고도·코스 지점.
  gpx: (id: string) => `${API_PREFIX}/hiking/courses/${encodeURIComponent(id)}/gpx`,
  // 오늘 어느 산 — 출발 위치·날짜·출발 시각·산행 시간·난이도·이동 수단으로 추천.
  recommend: `${API_PREFIX}/hiking/recommend`,
  // 산 사진(JPEG, 적재 때 받아 둔 사본) — no 는 산 상세 images 의 순번.
  image: (id: string, no: number | string) => `${API_PREFIX}/hiking/mountains/${encodeURIComponent(id)}/images/${no}`,
} as const;

export const LifeMap = {
  // 레이어별 적재 상태(건수·기준일·적재시각·화장실/병의원 좌표 확보 건수).
  status: `${API_PREFIX}/life-map/status`,
  // 뷰포트 조회 — ?layer=cctv|toilet|hospital&bbox=minLng,minLat,maxLng,maxLat&zoom=
  //   [&purpose=a,b][&category=a,b][&open24=1…].
  points: `${API_PREFIX}/life-map/points`,
  // 좌표 기준 거리순 목록 — ?layer&lat&lng[&radius≤3000][&limit≤30][필터].
  nearby: `${API_PREFIX}/life-map/nearby`,
  // 지역 이동 검색(주소·장소, VWorld 검색 프록시) — ?q=(2~60자)[&limit≤20]. 키 없으면 enabled=false.
  search: `${API_PREFIX}/life-map/search`,
  // 범죄 통계 배경 레이어 — 시군구별 인구 10만 명당 발생률·5등급 경계(정적, 한 번에 전부).
  crime: `${API_PREFIX}/life-map/crime`,
  // 단건 상세 — 인자는 빌더가 인코딩한다(라우트 등록은 decodeURIComponent 로 되돌린 패턴 사용).
  detail: (layer: string, id: string) =>
    `${API_PREFIX}/life-map/${encodeURIComponent(layer)}/${encodeURIComponent(id)}`,
} as const;

// 고속도로 휴게소(일상지도 '휴게소' 레이어) — 공개. 서버가 하루 한 번(유가는 몇 시간마다) 도로공사·공공데이터를 받아 두고
// 그것만 읽는다(요청 경로의 업스트림 0콜). 전국 270곳 남짓이라 목록은 한 번에 전부.
export const RestArea = {
  list: `${API_PREFIX}/rest-areas`,
  detail: (id: string) => `${API_PREFIX}/rest-areas/${encodeURIComponent(id)}`,
} as const;

// ── 집값(아파트 실거래가 + 한국부동산원 단지 마스터) ─────────────────────────────
// 공개(비로그인). 로컬 SQLite 조회뿐(적재는 스크립트·월 스케줄러). 지도 뷰포트(bbox)+줌이 조회 단위 —
// 줌이 임계 이상이면 단지별 가격 배지, 아니면 서버 집계 셀(평당가). 축은
// ?dealType=trade|jeonse|monthly&band=all|b1|b2|b3|b4(전용면적 구간)이며 모든 조회에 공통.
export const Housing = {
  // 적재 상태(단지 수·좌표 확보·거래 적재 범위·통계 시각).
  status: `${API_PREFIX}/housing/status`,
  // 뷰포트 조회 — ?bbox=minLng,minLat,maxLng,maxLat&zoom=[&dealType][&band].
  points: `${API_PREFIX}/housing/points`,
  // 좌표 기준 거리순 단지 — ?lat&lng[&radius≤3000][&limit≤30][&dealType][&band].
  nearby: `${API_PREFIX}/housing/nearby`,
  // 단지명 검색 — ?q=(1~40자)[&limit≤20]. 세대수 큰 순.
  search: `${API_PREFIX}/housing/search`,
  // 단지 상세(속성 + 유형×구간 통계) / 거래 목록(?dealType&band&limit&offset&includeCanceled).
  // 인자는 빌더가 인코딩한다(라우트 등록은 decodeURIComponent 로 되돌린 패턴 사용).
  complex: (id: string) => `${API_PREFIX}/housing/complexes/${encodeURIComponent(id)}`,
  trades: (id: string) => `${API_PREFIX}/housing/complexes/${encodeURIComponent(id)}/trades`,
} as const;

export const Health = `${API_PREFIX}/health` as const;

// review-search — 리뷰 문맥검색 / RAG (어드민 우선). 검색 단위는 식당(restaurantId).
// 공개 QA 는 placeId 기반(공개 상세와 동일 식별자), 인증 없음·레이트리밋.
export const ReviewSearch = {
  restaurants: `${API_PREFIX}/admin/review-search/restaurants`,
  enrich: `${API_PREFIX}/admin/review-search/enrich`,
  ask: `${API_PREFIX}/admin/review-search/ask`,
  // enrich 상태 관리 (어드민)
  status: `${API_PREFIX}/admin/review-search/status`,
  enrichBg: `${API_PREFIX}/admin/review-search/enrich-bg`,
  enrichPending: `${API_PREFIX}/admin/review-search/enrich-pending`,
  // enrich 진행률 SSE(EventSource — 인증은 ?token=). 전체 enrich 이벤트 멀티플렉스.
  enrichEvents: `${API_PREFIX}/admin/review-search/enrich-events`,
  // 공개 (placeId 기반)
  publicQaReady: (placeId: string) => `${API_PREFIX}/restaurants/${placeId}/qa/ready`,
  publicAsk: (placeId: string) => `${API_PREFIX}/restaurants/${placeId}/qa`,
} as const;

// review-clustering — 비슷한 문맥 리뷰 군집화(배치). 계산은 어드민/크롤후 훅으로만,
// 공개는 placeId 기반 읽기 전용(인증 없음).
export const ReviewClustering = {
  run: `${API_PREFIX}/admin/review-clustering/run`,
  // 상태 관리(어드민) — enrich 상태 미러링.
  status: `${API_PREFIX}/admin/review-clustering/status`,
  bg: `${API_PREFIX}/admin/review-clustering/cluster-bg`,
  pending: `${API_PREFIX}/admin/review-clustering/cluster-pending`,
  publicClusters: (placeId: string) => `${API_PREFIX}/restaurants/${placeId}/clusters`,
} as const;

// 타로 — 공개 리딩(무인증, 옵셔널 인증이면 회원 자동 저장) + 회원 기록. 공유 링크는 3차.
export const Tarot = {
  // POST — 카드·스프레드·주제·질문 → 해석. X-Guest-Key 헤더로 게스트 일일 한도.
  readings: `${API_PREFIX}/tarot/readings`,
  // 회원 기록 목록(?cursor&limit) / 단건 조회·삭제.
  myReadings: `${API_PREFIX}/tarot/me/readings`,
  myReading: (id: string) => `${API_PREFIX}/tarot/me/readings/${id}`,
  // 공유 — POST(토큰 발급, 게스트는 리딩 입력·회원은 readingId) / GET 공개 조회.
  shares: `${API_PREFIX}/tarot/shares`,
  shared: (token: string) => `${API_PREFIX}/tarot/shares/${token}`,
  // 웹 공유 페이지(origin 루트, API 아님) — friendly 가 같은 경로에서 OG 를 주입한다
  // (nginx `^~ /tarot/s/` 프록시). 이미지는 satori 렌더(?format=og|story).
  sharePage: (token: string) => `/tarot/s/${token}`,
  shareImage: (token: string, format: 'og' | 'story' = 'og') =>
    `/tarot/s/${token}/image.png${format === 'story' ? '?format=story' : ''}`,
  // GET — 카드 앞면 텍스처(JPEG 384px). 앱 3D 무대(expo-gl)는 WebP 를 못 읽어 웹 정적 자산(webp)을 서버가 바꿔 준다.
  cardTexture: (cardId: string) => `${API_PREFIX}/tarot/cards/${cardId}/texture.jpg`,
} as const;

// 사주(C) — 경로는 /saju-c(다른 사주 구현과 구분). 공개 풀이(무인증, 옵셔널 인증이면 회원 자동 저장) + 섹션 병렬 job + 오늘·궁합·택일·음식 + 회원 프로필·기록·공유.
export const Saju = {
  // POST — 생년월일시·성별 → 원국 + 섹션 4개(정적 본문 즉시, LLM 섹션은 job). X-Guest-Key 로 게스트 일일 한도.
  readings: `${API_PREFIX}/saju-c/readings`,
  // GET(?after&wait) — 섹션 도착 long-poll. 서버 재시작으로 job 이 없으면 410.
  job: (jobId: string) => `${API_PREFIX}/saju-c/readings/jobs/${jobId}`,
  // POST — 테마(인연·재물·직업) 3개 병렬 job(8차). GET jobs/:id 는 readings job 과 같은 long-poll.
  themes: `${API_PREFIX}/saju-c/themes`,
  themeJob: (jobId: string) => `${API_PREFIX}/saju-c/themes/jobs/${jobId}`,
  // POST — 사주에 묻기(9차): 주제·시점·자유 텍스트 → 시점 점수·근거 + LLM 답. 한도 1건.
  ask: `${API_PREFIX}/saju-c/ask`,
  daily: `${API_PREFIX}/saju-c/daily`,
  match: `${API_PREFIX}/saju-c/match`,
  datePick: `${API_PREFIX}/saju-c/date-pick`,
  food: `${API_PREFIX}/saju-c/food`,
  // 회원 프로필(나·가족 여러 명) / 기록.
  profiles: `${API_PREFIX}/saju-c/me/profiles`,
  profile: (id: string) => `${API_PREFIX}/saju-c/me/profiles/${id}`,
  myReadings: `${API_PREFIX}/saju-c/me/readings`,
  myReading: (id: string) => `${API_PREFIX}/saju-c/me/readings/${id}`,
  // 공유 — POST(토큰 발급) / GET 공개 조회. 웹 페이지·이미지는 타로와 같은 패턴(nginx `^~ /saju-c/s/`).
  shares: `${API_PREFIX}/saju-c/shares`,
  shared: (token: string) => `${API_PREFIX}/saju-c/shares/${token}`,
  sharePage: (token: string) => `/saju-c/s/${token}`,
  shareImage: (token: string, format: 'og' | 'story' = 'og') =>
    `/saju-c/s/${token}/image.png${format === 'story' ? '?format=story' : ''}`,
};

// 사주 — 명식 계산·해석·명시적 보관·공개 상징 공유.
export const SajuG = {
  profiles: `${API_PREFIX}/saju-g/me/profiles`,
  profile: (id: string) => `${API_PREFIX}/saju-g/me/profiles/${id}`,
  pairChart: `${API_PREFIX}/saju-g/pair/chart`,
  pairReading: `${API_PREFIX}/saju-g/pair/readings`,
  chart: `${API_PREFIX}/saju-g/chart`,
  readings: `${API_PREFIX}/saju-g/readings`,
  myReadings: `${API_PREFIX}/saju-g/me/readings`,
  myReading: (id: string) => `${API_PREFIX}/saju-g/me/readings/${id}`,
  shares: `${API_PREFIX}/saju-g/shares`,
  shared: (token: string) => `${API_PREFIX}/saju-g/shares/${token}`,
  shareImage: (token: string) => `${API_PREFIX}/saju-g/shares/${token}/image.png`,
  sharePage: (token: string) => `/saju-g/s/${token}`,
} as const;

// 공용 사용량 한도 — 어드민 "설정 > 사용량 한도". 기능별 게스트·IP·전역 일일 한도 + 그날 사용량.
export const UsageQuota = {
  // GET(?date=) — 모든 기능의 설정 + 사용량.
  overview: `${API_PREFIX}/admin/quotas`,
  // PUT — 기능 하나의 설정 부분 갱신.
  setting: (feature: string) => `${API_PREFIX}/admin/quotas/${feature}`,
} as const;

// 여행로그(AI 허브 71780) — 2차 관리자 시드 콘솔. 공개 집계 라우트는 4차에서 같은 블록에 합류한다.
// 원본 행을 내는 라우트는 없다(3차 관리자 allowlist 층에서 별도 prefix 로). docs/PLAN-tour-log.md
export const Tour = {
  // 적재·매칭·폐업 조회 상태 한 번에.
  adminStatus: `${API_PREFIX}/admin/tour/status`,
  // 시드 목록 — ?region=jeju|all&minTravelers=5&status=all|unmatched|matched|closed[&q][&limit≤100][&offset].
  adminSeeds: `${API_PREFIX}/admin/tour/seeds`,
  // 네이버 검색 후보(거리·상호 점수·등록 여부) / 후보 등록(크롤 잡 시작 → 종료 후 매칭).
  adminSeedDiscover: (placeId: string) => `${API_PREFIX}/admin/tour/seeds/${encodeURIComponent(placeId)}/discover`,
  adminSeedRegister: (placeId: string) => `${API_PREFIX}/admin/tour/seeds/${encodeURIComponent(placeId)}/register`,
  // 맛집 ↔ 여행로그 매칭 전체 재실행 / 국세청 사업자 상태 조회(폐업 확인).
  adminMatchRun: `${API_PREFIX}/admin/tour/match/run`,
  adminBizStatusRun: `${API_PREFIX}/admin/tour/biz-status/run`,
  // ── 3차 원본 열람(admin + TOUR_RAW_USER_IDS allowlist, no-store·noindex) — 장소별 개별 방문·주문 원문·영수증·사진 메타·
  // 포함 여행(일차 순서), 여행 타임라인, 썸네일 파일(?token= 허용 — <img> 는 헤더를 못 싣는다).
  adminPlaceVisits: (placeId: string) => `${API_PREFIX}/admin/tour/places/${encodeURIComponent(placeId)}/visits`,
  adminPlaceActivities: (placeId: string) => `${API_PREFIX}/admin/tour/places/${encodeURIComponent(placeId)}/activities`,
  adminPlaceSpend: (placeId: string) => `${API_PREFIX}/admin/tour/places/${encodeURIComponent(placeId)}/spend`,
  adminPlacePhotos: (placeId: string) => `${API_PREFIX}/admin/tour/places/${encodeURIComponent(placeId)}/photos`,
  adminPlaceTrips: (placeId: string) => `${API_PREFIX}/admin/tour/places/${encodeURIComponent(placeId)}/trips`,
  adminTrip: (travelId: string) => `${API_PREFIX}/admin/tour/trips/${encodeURIComponent(travelId)}`,
  adminPhoto: (photoId: string, size: string) => `${API_PREFIX}/admin/tour/photos/${encodeURIComponent(photoId)}/${encodeURIComponent(size)}`,
  // ── 4차 공개 집계(인증 없음, 식별자 없는 스키마·소셀 억제) — 맛집 상세 "여행자" 탭. 매칭 없는 식당은 404.
  publicRestaurantStats: (placeId: string) => `${API_PREFIX}/restaurants/public/${encodeURIComponent(placeId)}/tour-stats`,
  // 5차 — 인사이트(?region&ageGrp&gender&accompany&month&nights) / 코스 추천(POST, 같은 축). 표본 20건 미만이면 insufficient.
  publicInsights: `${API_PREFIX}/tour/public/insights`,
  publicPlan: `${API_PREFIX}/tour/public/plan`,
  // 6차 — 방문 밀도 격자(?kind=all|restaurant[&bbox]) / 숙소 유형 통계 / 지역 비교(제주시·서귀포시·부속섬·읍면동). 뒤 둘의 필터는 insights 와 같은 축.
  publicDensity: `${API_PREFIX}/tour/public/density`,
  publicLodging: `${API_PREFIX}/tour/public/lodging`,
  publicRegions: `${API_PREFIX}/tour/public/regions`,
} as const;
