# 테이블링(tabling.co.kr) 크롤링 수집 범위 + 머지 적합성 조사 보고서

> 조사일 2026-06-12 · 방법: Claude-in-Chrome 라이브 네트워크 캡처 + API 직접 호출 반복 분석 + 공개 웹/약관 교차검증
> 용도: niney-life-pickr-v2 웹 관리자 > 맛집 > 크롤링 (비상업·내부 토이프로젝트)

---

## 0. 결론 요약 (TL;DR)

- **크롤링 수집 가능 등급: A (매우 높음).** 테이블링은 모바일 앱과 공유하는 **무인증 REST API**(`mobile-v2-api.tabling.co.kr/v1/`)를 보유하며, 가게 상세·메뉴·리뷰를 깔끔한 JSON으로 내려준다. 추가로 모든 가게 페이지에 **JSON-LD(`FoodEstablishment`)**가 박혀 있어 좌표·주소·전화·평점을 HTML 파싱만으로도 얻는다. 사이트맵으로 **partner 4,177곳 + place 약 225,000곳**이 전수 열거된다.
- **수집 방식: 다이닝코드형(순수 HTTP).** Playwright 불필요. 기존 **캐치테이블**(httpOnly 쿠키 + UI 폴링 필요)보다 훨씬 쉽다.
- **자동 머지 가능 등급: A (직접 가능).** `idx`(안정 ID) + **좌표(lat/lng)** + 전화 + 주소가 전부 확보되어, 기존 머지 로직(좌표 있으면 score≥0.45, 50m 자동매칭)에 **그대로 투입 가능**. 기존 `tryAutoMatchDiningcode`와 동형의 `tryAutoMatchTabling`을 구현하면 된다.
- **리스크 구간은 "수집"이 아니라 "영리적 재배포".** robots는 전체 허용, 약관은 ① 자동접속 **서버 부하 유발** ② **영리 목적 재사용·유통**을 금지. 비상업·저부하 내부 용도라는 현재 전제는 위험도가 낮으나, 리뷰 개인정보(닉네임·userIdx) 수집은 최소화해야 한다.

---

## 1. 아키텍처

| 레이어 | 내용 |
|---|---|
| 공개 웹(www) | **Next.js App Router SPA** (RSC `?_rsc=`, Server Action 난독화 POST, `/_next/image`) |
| 공유 백엔드 API | **`mobile-v2-api.tabling.co.kr`** — 웹·앱(`com.mealant.tabling`)이 같은 백엔드 사용. Express+NestJS/TS, ECS Fargate, MongoDB Atlas + Elasticsearch |
| 이미지 CDN | `image.tabling.co.kr/prod|production/restaurant/<hash>.jpg` |
| 지도 | 네이버 지도(`oapi.map.naver.com`) 임베드 → **좌표 보유** |

**가게 ID 체계가 2종**:
- `/restaurant/{숫자 idx}` — **입점 partner 매장**(4,177곳). 카카오 알림톡 딥링크 `restaurant_idx`와 동일 키. 리뷰·웨이팅·예약 등 풍부한 데이터 + 전용 API.
- `/place/{24자리 MongoDB ObjectId}` — **미입점 플레이스**(~225,000곳). "아직 입점 안 됨" 표시지만 **JSON-LD에 좌표·주소·평점·cuisine 보유**. 리뷰/메뉴 API는 제한적.

---

## 2. 수집(검색·열거) 능력

- **사이트맵 전수 열거** (robots에 `Sitemap:` 선언, 무인증):
  - `sitemap-shop.xml` → partner `/restaurant/{idx}` **4,177개**
  - `sitemap-place-1..5.xml` → place `/place/{objectId}` 각 45,000 = **약 225,000개**
  - `sitemap-curation.xml` / `sitemap-default.xml` → 큐레이션·정적
- **키워드 검색 [정정 2026-06-13]**: 깔끔한 키워드 검색 **JSON API 가 존재한다** —
  **`POST mobile-v2-api/v1/search/restaurants/map`** (웹·앱 검색창이 그대로 호출하는
  무인증 Elasticsearch). 라이브 네트워크 캡처로 확인. body `{"search":"<kw>","pageSize":20,
  "sort":"RECOMMEND","categories":[][,"last":<커서>]}` → `{list[],total,last}`. `list[]` 한
  건에 `restaurantIdx`(숫자)·name·classification·rating·reviewCount·summaryAddress·
  **latitude/longitude**·waiting 플래그·recommendedMenus 까지. 정렬은 RECOMMEND/DISTANCE/
  RATING 만 유효(그 외 `ONLY_SORT`). `last`(search_after 토큰)로 페이지네이션(경계 1건
  겹칠 수 있어 idx dedup). 좌표 중심 파라미터가 없어 사실상 전국 키워드 매칭.
  - **초기 오판 원인**: GET 으로만 탐침했고(이 라우트는 POST), 경로(`/v1/search/restaurants/map`)가
    후보에 없었다. `mobile-v2-api/v1/restaurant/search` 의 400(`BASE_RESTAURANTIDX`)도 별도
    검색 라우트가 아니라 `/v1/restaurant/:idx` 가 "search"를 idx 로 파싱해 실패한 것.
  - 웹 `GET /search?keyword=` 의 Next.js Server Action 은 내부적으로 바로 이 REST POST 를
    호출한다(즉 Server Action replay 는 불필요 — REST 를 직접 부르면 됨).
- → **discovery는 키워드 검색(위 REST)으로 타깃 발견 + 사이트맵으로 전수 열거** 병행.
  키워드 검색이 가능하므로 RSC/Server Action HTML 파싱은 불필요.

---

## 3. 엔드포인트 카탈로그 (직접 캡처·호출 검증)

| # | 엔드포인트 | 메서드 | 인증 | 응답 | 비고 |
|---|---|---|---|---|---|
| 1 | `mobile-v2-api/v1/restaurant/{idx}` | GET | **무인증** | 상세 JSON | 좌표·주소·전화·평점·메뉴가격대·웨이팅/예약 플래그 50여 개 |
| 2 | `mobile-v2-api/v1/restaurant/{idx}/menu` | GET | **무인증** | `{list[], menuUpdatedAt, foodOrigin, allergyInfo}` | list = 메뉴 카테고리, 각 `menus[]` |
| 3 | `mobile-v2-api/v1/review/restaurant/{idx}?pageSize=&cursorId=` | GET | **무인증** | `{reviewTotalCount, rating, ratings[], imageReviewTotalCount, reviews[]}` | **커서 페이지네이션** |
| 4 | `www/restaurant/{idx}` | GET | 무인증 | HTML + **JSON-LD** | `geo`, `address`, `telephone`, `aggregateRating` |
| 5 | `www/place/{objectId}` | GET | 무인증 | HTML + **JSON-LD** | `geo`, `address`, `aggregateRating`, `servesCuisine[]` (미입점) |
| 6 | `www/sitemap-shop.xml` / `sitemap-place-1..5.xml` | GET | 무인증 | URL 목록 | 전수 열거 |
| 7 | `www/search?keyword=` | GET(page) | 무인증 | HTML(RSC) | 검색 결과(Server Action) |

- **무인증 검증**: `accept: application/json` 헤더만으로 1·2·3 모두 200. Authorization/쿠키/토큰 불필요. 연속 15+ 호출에도 차단·캡차 없음(단, rate-limit 임계는 미측정).
- **CORS**: 웹 오리진(`www`)에서 `fetch`로 직접 호출 성공 → 서버측(curl/node) 호출은 더 자유로움. (`api.tabling.co.kr`는 별도 호스트로 웹 오리진엔 미개방.)

---

## 4. 수집 가능 데이터 (필드 맵)

**상세 `/v1/restaurant/{idx}`** (예: idx=27 델리인디아)
```
idx, name, excerpt, description, categories
address, address1(도로명), address2(지번), addressDetail, tel
longitude, latitude            ← 문자열, 예 "126.9197444" / "37.5486904"
rating, ratings[{category:"SERVICE|TASTE|...", points}], reviewTotalCount, favoriteCount
menuPriceRange, restaurantStatusLabel("영업중")
waitingCount, useWaitingQueue, waitingQueues[]
use{Waiting,RemoteWaiting,Reservation,TakeOut,OnSiteOrder,...}, is{...}Available,
remoteWaitingStatus/Label, reservationStatus/Label …(웨이팅·예약 실시간 상태 50+ 필드)
```

**메뉴 `/v1/restaurant/{idx}/menu`**: `list[{categoryName, categoryDescription, menus[{name, price, ...}]}]`(카테고리 11), `foodOrigin`(원산지), `allergyInfo`, `menuUpdatedAt`

**리뷰 `/v1/review/restaurant/{idx}`**: `reviews[{_id, idx, cursorId, mobileUserIdx, nickname, reviewDate, contents, rating, images[], menuOrders[], likeCount, reply(사장답글), isBlinded}]` — **방문자만 작성 가능(신뢰도↑), menuOrders로 주문 메뉴까지 노출**

**JSON-LD (4·5 공통)**: `@type:FoodEstablishment, name, image[], description, address.streetAddress, geo.{latitude,longitude}, telephone(restaurant), servesCuisine[](place), aggregateRating.{ratingValue, reviewCount}`

> ⚠️ 데이터 일관성 메모: idx=27의 JSON-LD `reviewCount=17` vs API `reviewTotalCount=1` 불일치 관측 → 카운트 의미(별점만 vs 텍스트리뷰) 차이로 추정, 저장 시 어느 값을 쓸지 정의 필요.

---

## 5. 수집 방식 권고

**다이닝코드형(순수 HTTP)로 붙인다. Playwright 불필요.**
- partner: 사이트맵 → `idx` 목록 → `/v1/restaurant/{idx}` + `/menu` + `/review/...`(커서 순회) 호출. 다이닝코드 bulk-save처럼 **직렬 + 200ms 간격** 권장(약관 12조 부하 회피).
- place(미입점 225k): 전용 JSON API 미확인이므로 **HTML JSON-LD 파싱**으로 name/좌표/주소/평점/cuisine 수집(얕지만 머지키는 충족).
- 캐치테이블 모듈을 레퍼런스로 신규 `tabling` 소스 모듈을 `apps/friendly/src/modules`에 추가.

---

## 6. 머지 적합성 판정 ★

기존 머지 로직 요건 대비:

| 머지 요건 | 테이블링 제공 | 판정 |
|---|---|---|
| 안정적 `sourceId` | `idx`(숫자, 카카오딥링크와 동일) / place는 ObjectId | ✅ |
| 이름 (정규화+Bigram Jaccard) | `name`("덕수파스타 본점" 등 — 기존 `본점/지점/점` 접미사 제거 로직 그대로 적용) | ✅ |
| **좌표 (Haversine, ±0.007° prefilter)** | `latitude/longitude` (partner API + 양 페이지 JSON-LD) | ✅ **핵심 확보** |
| 보조키 | `tel`, `address1`(도로명)/`address2`(지번) | ✅ |

- **좌표가 있으므로** 기존 임계 **score ≥ 0.45**(0.6·이름 + 0.4·거리)와 **50m 자동매칭** 파이프라인에 직결. 이름만 0.7 폴백에 의존할 필요 없음.
- 구현: 네이버 canonical에 tabling source 없고 좌표 있으면 200m 반경 검색 → top 후보 임계 통과 시 자동 저장+머지하는 **`tryAutoMatchTabling`** (= `tryAutoMatchDiningcode` 동형).
- **구체 검증**: 델리인디아 `idx=27` (37.5486904, 126.9197444, 서울 마포구 독막로9길 8, 02-2631-2109). 네이버에 동일 "델리인디아"가 같은 좌표대로 존재하면 이름 Jaccard≈1.0 · 거리≈0 → **score≈1.0 ≫ 0.45 → 자동 머지 제안 성립.**
- 권고: 현재 머지는 name+coords만 사용 → **`tel` 정규화(하이픈 제거)를 추가 dedup 보조키**로 넣으면 동명·근접 가게 오매칭을 더 줄일 수 있음.

---

## 7. snapshotJson 스키마 초안 (`TablingShopData`)

`packages/api-contract/src/schemas/crawl.ts`에 `CatchtableShopData` 형태로 추가 제안:

```ts
// 핵심 필드(전체 50+ 플래그 중 발췌)
TablingShopData = {
  idx: number,                 // sourceId
  name, excerpt, description: string,
  categories: string,
  address1, address2, addressDetail, tel: string,
  latitude, longitude: string, // 문자열 → 저장 시 Number 변환
  rating: number,
  ratings: { category: string; points: number }[],   // 맛/분위기/서비스/청결
  reviewTotalCount, favoriteCount: number,
  restaurantStatusLabel: string,
  menuPriceRange: ... | null,
  // 메뉴
  menuCategories: { categoryName; menus: { name; price }[] }[],
  foodOrigin, allergyInfo: ...,
  // 리뷰(선택 저장)
  reviews: { idx; nickname; reviewDate; contents; rating; images[]; menuOrders[]; reply }[],
  images: string[],            // JSON-LD image[]
}
```
매핑: `Restaurant.source='tabling'`, `sourceId=idx`, `name/category/address/phone/rating/reviewCount` ← 위 필드, `rawSourceUrl=https://www.tabling.co.kr/restaurant/{idx}`, 좌표 → `CanonicalRestaurant.latitude/longitude`.

---

## 8. 법적·약관·안티봇 리스크와 가드레일

- **robots.txt**: `User-agent:* / Allow:/` 전체 허용 + 레거시 `/restaurant/{id}$` 약 455개만 선별 Disallow. **수집 대상 `/place/*`·신규 partner는 차단 없음**, Crawl-delay 없음.
- **이용약관(info.tabling.co.kr/policy/service.html)**:
  - 제12조 — "**자동접속 프로그램으로 서버 부하를 일으켜 정상 서비스 방해**" 금지(부하 결과요건 결합 → 저부하 수집과 구분 가능), 리버스엔지니어링 금지.
  - 제17조 — IP는 회사 귀속, "**서비스로 얻은 정보를 영리 목적으로 사용·복사·유통 금지**" → **상업적 재배포가 실질 위험 구간**.
- **개인정보(PIPA)**: 리뷰 `nickname`·`mobileUserIdx` 등은 개인정보 → **리뷰어 식별정보는 수집 최소화/비식별** 권장.
- **판례 배경**: 대법원 2021도1533(야놀자 v 여기어때) — 약관·기술조치로 객관적으로 드러난 접근권한 기준, 크롤링 형사 무죄 확정. robots·기술조치로 강하게 차단하지 않은 경우 '침입' 문턱 높음. 단 **DB제작자권·부정경쟁방지법·약관위반 민사**는 별개.
- **안티봇**: 현재 공개 GET API는 무인증·무차단. 단 한국 예약 플랫폼은 IP rate-limit/가상대기실(NetFUNNEL류) 도입 가능 → **저속·저부하 원칙 필수**.
- ✅ **현재 전제(비상업·내부·저부하·머지용 메타데이터)는 위험도 낮음.** 외부 노출/영리 재배포로 전환 시 재검토 필요.

---

## 9. 미해결 항목 처리 방안 (2차 탐침 후 결론)

1. **키워드 검색 JSON API → [정정 2026-06-13] 존재 확정, 구현 완료.** 초기엔 "없음(Server
   Action 전용)"으로 오판했으나, 이는 GET 으로만 탐침한 탓. 실제는 **`POST /v1/search/
   restaurants/map`** (위 §2). 라이브 캡처 + curl/node 서버사이드 재현 + 어댑터 스모크까지
   통과. 어드민 키워드 검색 UX 를 이 REST 로 구현(`tabling-search.http.adapter.ts` →
   `searchTabling` → `GET /admin/crawl/tabling/search` → 웹 `useTablingSearch`). 응답 카드의
   `restaurantIdx`(+좌표)로 별도 상세 호출 없이 등록 후보를 추리고, 누르면 기존 상세/저장
   흐름으로 이어진다. (좌표 역매칭 `tryAutoMatchTabling` 과 사이트맵 전수열거는 그대로 병행.)
2. **place 전용 JSON API → "JSON-LD로 확정".** `/v1/place/{objectId}` 등 전부 404, `/v1/restaurant/{objectId}`는 400(`BASE_RESTAURANTIDX`). 225k place는 **페이지 JSON-LD 파싱**(name/좌표/주소/평점/cuisine)이 유일·충분 경로. 단 메뉴/리뷰는 없음 → place는 "얕은 좌표·메타" 티어로 저장하고, 사용자가 입점 partner(`/restaurant/{idx}`)와 매칭되면 그때 풍부 데이터로 승격.
3. **rate-limit → "측정하지 말고 보수적 정책".** 의도적 부하 테스트는 IP 플래그 위험 + 약관 12조 저촉이므로 지양. **직렬 + 200ms 간격(다이닝코드 bulk-save와 동일), 429/5xx 시 지수 백오프, 동시성 1**을 기본값으로. 잡 로그에 상태코드 분포를 남겨 사후 관측.
4. **reviewCount 불일치 → "API가 기준".** API의 `detail.reviewTotalCount`와 `review.reviewTotalCount`가 상호 일치(self-consistent), `ratings`는 4축 항목평점. JSON-LD `aggregateRating.reviewCount`는 별개 집계(스테일 추정)이므로 **partner는 API값 저장**, place는 JSON-LD값을 "근사치"로 저장(필드에 출처/근사 플래그).
5. **좌표계 → WGS84로 결론(변환 불필요).** 네이버 지도 v3(`oapi.map.naver.com`) 사용 + 표본이 WGS84 십진도(마포 37.5487/126.9197, 제주 33.5115/126.5200)와 정합. 기존 네이버/다이닝코드 좌표와 **동일 좌표계** → Haversine 그대로 사용. 도입 시 partner 1건만 기존 네이버 좌표와 교차검증으로 최종 확인 권장.

---

## 10. 구현 (백엔드 스캐폴드 — 2026-06-13)

다이닝코드 모듈을 레퍼런스로 `source='tabling'` 소스 구현. **DB 마이그레이션 불필요**
(`Restaurant.source` 는 String — 'tabling' 값만 추가, 새 컬럼 없음). `pnpm --filter friendly
typecheck` + 기존 crawl/matching 테스트 34개 통과.

**신규 파일**: `crawl/adapters/tabling-shop.http.adapter.ts`(상세+메뉴+리뷰 무인증 HTTP),
`tabling-place.http.adapter.ts`(place JSON-LD), `tabling-sitemap.http.adapter.ts`(발견).

**수정**: `api-contract/schemas/crawl.ts`(`TablingShopData`/`TablingPlaceData`/리뷰/결과 스키마),
`api-contract/routes.ts`(`Routes.Crawl.tabling*`), `restaurant.service.ts`(`upsertRestaurantFromTabling`
/`…Place`, `mapTablingReviewToRaw`=`tb:rv:<idx>`, `findRegisteredTablingByIdxs`,
`getTablingReviewSummaryMap`, `findCanonicalAutoMatchCandidates`), `crawl.service.ts`
(`fetchTablingShopDetail`/`…ReviewsPage`, `saveTablingShop`, `saveTablingPlace`, `discoverTabling`,
`tryAutoMatchTabling`), `crawl.route.ts`(GET shop/reviews/registered/discover, POST shop·place save).

**핵심 설계**: DC 자동매칭은 외부 검색 API에 의존하나 테이블링은 검색 API가 없어 **방향을
뒤집어** 저장 시점에 우리 DB canonical 을 좌표 박스(±0.007°)로 역매칭 — 이름≥0.85·거리≤50m·
tie≥0.1 통과 시 기존 canonical 로 자동 머지(`tryAutoMatchTabling`). 미달이면 제안 큐
(`generateProposalsForRestaurant`)가 보조.

**미포함(후속)**: 웹 어드민 UI(`apps/web`), 일괄 저장 SSE 잡, place→partner 승격. place 행은
`sourceId='place:<objectId>'` prefix 로 partner(`<idx>`)와 구분.

### 10.1 라이브 스모크 검증 (`pnpm --filter friendly probe:tabling`)

실제 테이블링 API + dev.db 로 어댑터→저장→자동매칭 전 경로를 돌려 통과. 이 과정에서
초기 추정과 달랐던 **3가지를 실측으로 바로잡음**:

1. **리뷰 `idx` 는 숫자가 아니라 24-hex ObjectId 문자열** (가게 idx 는 숫자). `TablingShopReview.idx`
   를 `z.string()` 으로, externalId 는 `tb:rv:<objectId>`. (처음엔 `intOrNull` 로 파싱해 전체
   리뷰가 필터링됐다.)
2. **리뷰 페이지네이션은 `?lastIdx=<직전 페이지 마지막 리뷰 idx>`** (리뷰의 `cursorId` 필드는
   페이지네이션 토큰이 아님). 어댑터가 `nextCursor`=마지막 리뷰 idx 를 돌려주고 다음 호출에
   `lastIdx` 로 넣는다. 실측: page2 가 page1 과 중복 0, 정상 진행.
3. **place JSON-LD 는 실제 `<script>` 태그가 아니라 RSC flight(`__next_f`) 안에 이중 인코딩**된
   문자열. `tabling-place` 어댑터가 flight 청크 1단계 디코드 후 stringified prop 을 한 번 더
   파싱해 복원(우진 해장국 좌표/평점/리뷰수 정상 추출).

스모크 결과 예: shop 27(델리인디아) 좌표·메뉴 11·리뷰 1 저장 + canonical 생성, shop 10851
(광화문미진) 리뷰 1,978·페이지네이션 진행, place(우진 해장국) JSON-LD 저장, sitemap shop
4,177건 발견. 자동매칭은 dev.db 에 근접 네이버/DC canonical 이 없어 false(경로는 정상 실행).
