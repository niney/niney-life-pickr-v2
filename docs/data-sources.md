# 원본 데이터 운영 가이드

리포에 **원본 파일은 넣지 않는다**(`/data/` 는 `.gitignore`). 이 문서가 "무엇을 어디서 받아
어디에 두고 어떤 명령으로 적재하는가"의 단일 기준이다. 데이터셋 선정 근거·API 스펙 비교는
[PLAN-meal.md](PLAN-meal.md) 의 데이터 소스 표를 본다.

## 원칙

1. 원본은 **적재기(loader)의 입력일 뿐**이다. 한 번 DB 에 들어가면 서버는 파일을 보지 않는다 →
   원본은 **갱신·재구축 때만** 필요하다.
2. 그래서 보관 기준은 **"다시 받기 얼마나 어려운가"** 이다. 공개 URL 로 즉시 받을 수 있으면 지운다.
   로그인·심의·수십 GB 가 걸리면 **필요한 부분만 추출해** 남긴다.
3. 표준 위치에 두면 적재 명령에 경로를 안 써도 된다(로더가 `data/open/...` 를 기본으로 찾는다).

## 현재 보관 중 (`data/open/`)

| 경로 | 출처 | 크기 | 적재 명령 | 결과 |
|---|---|---|---|---|
| `food/mfds-nutrition.csv` | 식약처 전국통합식품영양성분정보(음식) — data.go.kr **15100070** (CSV 배포본) | 6.9MB | `pnpm --filter friendly load:food-catalog --source=nutrition` | 19,495행 → **1,236종** |
| (같은 파일) | 위 CSV 의 **프랜차이즈 등 업체 제공 영양정보**(126곳 15,225개) + 가공식품 DB 의 업체 전용 소스 → git 의 `apps/friendly/src/modules/food/data/brand-foods.json.gz` | 203KB | `pnpm --filter friendly build:brand-foods`(작업 컴퓨터에서만, 새 배포본을 받았을 때) | 식당 이름이 그 업체일 때 식단 열량에 쓴다(`food/brand-food.ts`) |
| `food/mfds-nutrition-15100065.csv` | 식약처 전국통합식품영양성분정보(**원재료성식품**) — data.go.kr **15100065** (CSV 배포본) | 2.1MB | `pnpm --filter friendly load:food-catalog --source=raw` | 3,704행 → **867종**(생고기 부위·수산물·채소, 100g당만). 2026-11-07 부터 열량과 같은 행 묶음의 **영양소별 중앙값**도 싣는다(전에는 열량만) |
| `food/YYYYMMDD_음식DB_*.xlsx` (예: `20260828_음식DB_19617건.xlsx`) | **K-FIND 식품영양성분 DB 전체판 '음식 DB'**(식약처) — [various.foodsafetykorea.go.kr › 영양성분 DB 내려받기 › DB 다운로드 받기](https://various.foodsafetykorea.go.kr/nutrient/general/down/list.do) | 12MB | `load:food-catalog --source=nutrition`(이 파일이 있으면 CSV 보다 **먼저** 쓴다 — 파일명 날짜가 가장 최근 것) | 19,617행 × **160열**. 15100070 CSV 의 열·값을 그대로 갖고(같은 식품코드 19,495행 값 일치, 2026-11-07 대조) **마그네슘·아연·엽산(μg DFE)** 열이 더 있다 → 점검 영양소 12→15 |
| `food/식품성분표(N개정판).xlsx` (예: `식품성분표(10개정판).xlsx`) | **국가표준식품성분 DB**(농촌진흥청 국립식량과학원) — [nics.go.kr › 국가표준식품성분표](https://www.nics.go.kr/food/kfi/fct/fctIntro/list?menuId=PS03562) '국가표준식품성분 DB (Excel)다운로드' | 13MB | `load:food-catalog --source=raw` 가 있으면 함께 읽는다 | 시트 `국가표준식품성분 Database 10.4`(가장 높은 판) 3,366종 × 약 130성분. 원재료 행에 **마그네슘·아연·엽산**을 식품명으로 짝지어 보탠다(원재료 CSV 905/3,704행) |
| `food/mfds-api/YYYYMMDD/` (쪽 파일 `p0001.json.gz`… + `meta.json`) | 식약처 **식품영양성분DB정보 API** — data.go.kr **15127578** (`FoodNtrCpntDbInfo03/getFoodNtrCpntDbInq03`, 500행씩 약 707쪽, 하루 10,000번) | 약 15MB | `pnpm --filter friendly fetch:mfds-foods`(이어 받기, `--max-minutes=25`) → `load:mfds-foods` | 전체 약 35만 행 중 **가공식품 약 33만 행** → `mfds_foods`(카탈로그와 따로). 식단 이름이 카탈로그에 없고 그 제품의 이름일 때 제품 값(`food/mfds-food.ts`) |
| (파일 없음) | 코드 내장 큐레이션 표 `food-curated-seeds.ts` — 주류·음료·공기밥(제조사 표기 기준 근사값)·유제품·흔한 한 끼 바로잡기·가공식품 대표값(`food-processed-seeds.ts`, 가공식품 DB 제품 중앙값) | — | `pnpm --filter friendly load:food-catalog --source=curated` | **50종**(브랜드 별칭 포함) |
| `food/hansik-800.xlsx` | 한식진흥원 한식메뉴 외국어표기 800선 — data.go.kr **15129784** | 0.5MB | `pnpm --filter friendly load:food-catalog --source=hansik800` | 800행 → **452종**(+348종 별칭 보강) |
| `life/cctv.csv` | 지방행정인허가데이터개방 전국 CCTV 설치현황 (CP949) | 79MB | `pnpm --filter friendly load:life-cctv data/open/life/cctv.csv` | **377,243행** |
| `life/toilet.csv` | 지방행정인허가데이터개방 전국 공중화장실 (CP949) | 16MB | `pnpm --filter friendly load:life-toilets data/open/life/toilet.csv` | **53,559행** |
| `crime/경찰청_범죄 발생 지역별 통계_20241231.csv` | 경찰청 범죄 발생 지역별 통계 — [data.go.kr **3074462**](https://www.data.go.kr/data/3074462/fileData.do) (CP949, 연 1회, 범죄대분류·중분류 38행 × 시군구 230열 + 외국 17열, 파일명 그대로 두면 빌드가 최신 날짜를 고른다) | 29KB | `pnpm --filter friendly build:life-crime` | 시군구 **229곳**(합계 0 인 옛 소속 열 `경북 군위군`·외국 열 제외) → `apps/friendly/src/modules/life-map/data/life-crime-stats.json`(66KB, **커밋**) |
| `crime/population-202412.csv` | 행정안전부 주민등록 인구통계 월간현황 「전체시군구현황」 — [jumin.mois.go.kr](https://jumin.mois.go.kr/statMonth.do) (CP949, 로그인·키 불필요) | 30KB | 위 빌드가 없으면 통계 연도 12월분을 **자동 다운로드**(`downloadCsv.do` 폼 재현) | 시군구 인구(10만 명당 환산·분위 경계) |
| `store/store-202606.zip` | 소상공인시장진흥공단 상가(상권)정보 — [data.go.kr **15083033**](https://www.data.go.kr/data/15083033/fileData.do) (분기, 시도별 CSV 16개 UTF-8 BOM 39열 ~250만 행, zip 항목명은 CP949. 포털 "다운로드" 는 `selectFileDataDownload.do` → `fileDownload.do?atchFileId=` 로 로그인 없이 받아진다) | 353MB(zip) / CSV 1.5GB | `pnpm --filter friendly load:life-stores` (zip 그대로 스트리밍, 관심 업종 9종만) → `match:restaurant-stores` | 채택 ≈ 절반(편의점·마트·약국·세탁·동물병원·미용실·카페·음식점·학원) → `LifeStore`. 생활편의 레이어·맛집 매칭·집값 생활 인프라 공유 |
| `flood/seoul-flood-YYYY.zip` (14개 — 2010~2025, 2015·2021 없음) | 서울시 침수흔적도 — [서울 열린데이터 **OA-15636**](https://data.seoul.go.kr/dataList/OA-15636/S/1/datasetView.do) (= data.go.kr 15133406, 공공누리 1유형). 연도별 SHP zip, 필지 폴리곤, **UTM-K(EPSG:5179)**, DBF CP949(2022 파일에 UTF-8 값 16개 혼재). 연도마다 스키마가 다르다(2023~ 풍수해보험금·2025 재난지원금 기준, 2025 는 '피해일시'만). 페이지의 `downloadFile(seq)` 폼 POST(`nio_download.do`)로 로그인 없이 받아진다 | ~6MB(zip 합) | `pnpm --filter friendly load:life-flood` — 폴더가 비면 **자동 다운로드**, 새 연도는 `--download`(고친 파일 재수신은 `--refresh`) | **43,112점**(2026-09-24, 최신 사건 2025-09) → `LifeFloodTrace` + `LifeMasterSync layer=flood`. 집값 단지 상세·지도 배지(반경 100m) |
| `crime/경찰청_범죄 발생 장소별 통계_20251231.csv` | 경찰청 범죄 발생 장소별 통계 — [data.go.kr **3074463**](https://www.data.go.kr/data/3074463/fileData.do) (전국 합계, 지리 정보 없음) | 8KB | (적재 안 함 — 지도에 올릴 수 없어 참고용) | — |
| `tour/lp-2023/` | AI 허브 「국내 여행로그 데이터(제주도 및 도서지역)」(데이터셋 [71780](https://aihub.or.kr/aihubdata/data/view.do?dataSetSn=71780), 내국인 로그인·승인 필요, 원본 203GB)을 별도 작업공간 `niney-tour-pickr/tour-c` 의 `npm run data:export -- --thumbs s` 가 파생표 10개(`*.jsonl.gz`) + `manifest.json`(exportVersion 1) + 선택 썸네일(`thumbs/{s,m}`)로 내보낸 것. **재배포 금지·국외 반출 금지** — 원본은 이 폴더 밖으로 복사하지 않고, 공개 API 는 집계만 낸다([PLAN-tour-log.md](PLAN-tour-log.md)) | JSONL 17MB / 썸네일 s 178MB (2026-09-13) | `pnpm --filter friendly load:tour --dataset jeju` (27초, 그 세트만 교체) → `match:restaurant-tour`(2차) → `check:tour-biz`(2차). 환수 시 `unload:tour --yes` | `Tour*` 10표(장소 15,679 · 여행 2,880 · 방문 51,596 · 활동 60,957 · 소비 43,664 · 전이 42,385 · 일차 7,633 · 동반 4,427 · 사진 17,513 · 코드 238, `dataset='jeju'`) + `LifeMasterSync layer=tour`. 재취득이 어려우므로 **백업 대상** |
| `tour/lp-west-2023/` | AI 허브 「국내 여행로그 데이터(서부권)」(데이터셋 [71779](https://www.aihub.or.kr/aihubdata/data/view.do?dataSetSn=71779), 내국인 로그인·승인, 원본 102GB — 전북·전남·충남·대전·충북·광주·세종 목적지 여행자 2,880명)을 tour-c 를 `TOUR_DATA_ROOT` 로 147 폴더에 맞춰 실행해 같은 규격으로 내보낸 것. 제주와 이용조건 동일 | JSONL 11MB / 썸네일 s 184MB (2026-09-16) | `pnpm --filter friendly load:tour --dataset west` (약 1분, 그 세트만 교체). 장소 id 는 `west:` 접두 | `Tour*` `dataset='west'`(장소 11,516 · 여행 2,880 · 방문 31,875 · 활동 36,204 · 소비 25,935 · 전이 22,626 · 일차 4,693 · 동반 4,272 · 사진 16,871) + `LifeMasterSync layer=tour-west`. 코드표는 제주와 공용. **백업 대상** |
| `tour/lp-east-2023/` | AI 허브 「국내 여행로그 데이터(동부권)」(데이터셋 [71778](https://www.aihub.or.kr/aihubdata/data/view.do?dataSetSn=71778), 내국인 로그인·승인, 원본 93GB — 강원·경북·경남·부산·대구·울산 목적지 여행자 2,880명)을 `niney-tour-pickr/tour-c-east`(tour-c 스크립트 사본 + 146 폴더 junction 뷰)에서 같은 규격으로 내보낸 것. 이용조건 동일. POI 마스터·코드표는 세 세트가 md5 동일 | JSONL 12MB / 썸네일 s 172MB(16,581장, 원본 1장 변환 실패) (2026-09-18) | `pnpm --filter friendly load:tour --dataset east` (약 1분, 그 세트만 교체). 장소 id 는 `east:` 접두 | `Tour*` `dataset='east'`(장소 12,531 · 여행 2,880 · 방문 32,930 · 활동 38,109 · 소비 27,615 · 전이 23,772 · 일차 4,783 · 동반 4,410 · 사진 16,582) + `LifeMasterSync layer=tour-east`. **백업 대상** |
| `tour/lp-capital-2023/` | AI 허브 「국내 여행로그 데이터(수도권)」(데이터셋 [71581](https://www.aihub.or.kr/aihubdata/data/view.do?dataSetSn=71581), 내국인 로그인·승인, 원본 97GB — 서울·경기·인천 목적지 여행자 2,880명, 85% 가 수도권 거주자의 근교 나들이·당일 67%)을 `niney-tour-pickr/tour-c-capital`(tour-c 스크립트 사본 + 145 폴더 junction 뷰)에서 같은 규격으로 내보낸 것. 이용조건 동일 | JSONL 8.4MB / 썸네일 s 186MB(16,755장, 원본 1장 변환 실패) (2026-09-19) | `pnpm --filter friendly load:tour --dataset capital` (약 1분, 그 세트만 교체). 장소 id 는 `capital:` 접두. 식당 4,761곳 중 여행자 5명↑ 41곳뿐이라 시드보다 운영 맛집 매칭·서울 밀도 용도 | `Tour*` `dataset='capital'`(장소 10,545 · 여행 2,880 · 방문 24,154 · 활동 26,805 · 소비 19,458 · 전이 14,791 · 일차 4,024 · 동반 3,977 · 사진 16,756) + `LifeMasterSync layer=tour-capital`. **백업 대상** |
| `eval/meal-photos/` | AI Hub 「한국 이미지(음식)」에서 **추출**한 평가셋 | 91MB | (적재 안 함 — 모델 평가 전용) | **150클래스 × 5장 = 750장** |
| `housing/reb-complexes.csv` | 한국부동산원 공동주택 단지 식별정보_기본정보 — data.go.kr **15106861** (UTF-8 BOM, 2025-09-18 기준) | 44MB | `pnpm --filter friendly load:housing-complexes data/open/housing/reb-complexes.csv` | 307,408행 중 **아파트 45,920단지**(연립 24,033·다세대 237,454 은 1차 미적재) |
| `housing/reb-complex-names.csv` | 한국부동산원 공동주택 단지 식별정보_단지명 이력정보 — data.go.kr **15106867** | 0.6MB | 위 명령의 `--names=` (기본 경로면 자동) | 8,905행 → 아파트 1,552단지 별칭 |
| `housing/gongsi-2025.zip` | 국토교통부 주택 공시가격 정보(2025) — data.go.kr **3073746** (호별 공시가격, 2025-01-01 기준, 연 1회 · 다운로드 버튼이 JS 라 `selectFileDataDownload.do` → `fileDownload.do?atchFileId=` 순으로 받는다) | 144MB(zip) / CSV 3.4GB | `pnpm --filter friendly load:housing-prices` (zip 그대로 스트리밍) | 15,580,435행 → 아파트 단지 × 면적 구간 공시가격 중위·범위 + 도로명주소 |
| `housing/20260828_단지_기본정보.xlsx` | 국토교통부 공동주택 관리비 공개 의무단지 정보 — [data.go.kr **15098979**](https://www.data.go.kr/data/15098979/fileData.do) (K-apt 단지 기본정보, 주 1회 · 그 페이지에서 로그인 후 "다운로드" 로 수동 다운로드, 파일명 그대로 두면 로더가 최신 날짜 파일을 고른다. 1행은 안내문이고 헤더는 2행 — 로더가 건너뛴다) | 11MB | `pnpm --filter friendly load:housing-kapt` | 21,701행 → **20,273단지** 매칭(지번 17,484 · 이름 924 · 도로명 1,865; 모호 393 · 미매칭 920) — 단지코드·분양형태(임대 판별)·난방·승강기(유형별 열 합산)·도로명주소 |
| `hiking/한국등산트레킹지원센터_산림청 100대명산_20220112.zip` | 한국등산트레킹지원센터 산림청 100대명산 — [data.go.kr **15098177**](https://www.data.go.kr/data/15098177/fileData.do) (GPX 607개 `100대명산/<산>/<산>_<번호>.gpx`, Tranggle 1.1, 2022-01-12 기준 1회성, 이용허락범위 제한 없음. 로그인 후 "다운로드". zip 의 local 헤더 이름은 깨져 있고 central 이름은 UTF-8 플래그라 로더가 압축을 풀지 않고 읽는다) | 5.9MB(zip) / GPX 110MB | `pnpm --filter friendly load:hiking` (폴더에서 이름에 `100대명산`이 든 .zip 을 찾는다. 명산등산로·등산트레킹 POI·산 사진 API 를 같이 부른다 — 사진은 `apps/friendly/data/hiking-images/` 에 받고 다시 받지 않는다) | **산 100 · 코스 607 · 지점 25,406 · 사진 210장(92산)** (2026-10-25) → `Hiking*`. [PLAN-hiking.md](PLAN-hiking.md) |
| `hiking/한국등산트레킹지원센터_전국 주요 봉우리 코스_20221116.zip` | 한국등산트레킹지원센터 전국 주요 봉우리 코스 — [data.go.kr **15108086**](https://www.data.go.kr/data/15108086/fileData.do) (봉우리 4,492 · GPX 6,748 `<봉우리 코드 10자리>_<이름>/<이름>_<번호>.gpx`, 같은 Tranggle 형식, 지점·노면 없음, 2022-11-16 기준 1회성, 이용허락범위 제한 없음. 로그인 없이 받힌다 — 상세 페이지 "다운로드") | 40.6MB(zip) / GPX 538MB | 같은 `load:hiking` (폴더에서 이름에 `봉우리`가 든 .zip — 없으면 100대 명산만. 산정보 전체·들머리 리·동 역지오코딩(브이월드, `apps/friendly/data/hiking-geocode-cache.json` 영구 캐시)·봉우리 사진(한 번에 400곳씩)을 같이 한다) | 5~7차 — 코스가 있는 봉우리 4,271(100대 명산에 합침 492 · 따로 3,779), 등산로 망 3,128파일에서 이어 만든 코스 5,464, 코스 근처 공중화장실·공영 주차장 지점(일상지도·주차 표) → `Hiking*`. [PLAN-hiking.md](PLAN-hiking.md) |
| (파일 없음 — API, 정리한 결과는 `apps/friendly/data/rest-area/snapshot.json`) | 고속도로 휴게소 — ① 한국도로공사 [고속도로 공공데이터 포털](https://data.ex.co.kr)(`EX_API_KEY`, data.go.kr 키와 별개·키 하나로 전부): 시설 목록 `hiwaySvarInfoList`·메뉴 `restBestfoodList`·편의시설 `restConvList`·브랜드 `restBrandList`·위치 `locationinfoRest`·유가 `curStateStation`·운영 중단 공지 `burstInfo/realTimeSms`(문장이라 `rest-area-notice.ts` 가 읽는다) ② 전국휴게소정보표준데이터 [data.go.kr **15025446**](https://www.data.go.kr/data/15025446/standard.do)(`DATA_GO_KR_API_KEY`, 반기 갱신, 좌표·방향·시설 유무). 성공이 HTTP 202 로 오고, curl 기본 요청은 방화벽이 막는다. **쓰지 않는 것**: `representFoodServiceArea`(옛 가격), `restThemeList`(절반이 2016년 값), 시설 목록의 소형·대형·장애인 칸(204곳 중 170곳이 틀림 — 아래 주차장 현황으로) | 1.3MB(JSON) | 서버가 켜질 때 없으면 바로, 그 뒤 하루 한 번 스스로 받는다(`REST_AREA_CRON` 약 110콜·6초, 유가만 `REST_AREA_FUEL_CRON` 3콜, 공지만 `REST_AREA_NOTICE_CRON` 1콜). 확인·손질은 `pnpm --filter friendly load:rest-areas --dry-run --routes` | 271곳(2026-12-30) · 메뉴 약 7,000 · 주유소 222 → 일상지도 '휴게소'. 표준데이터에 없는 57곳의 좌표와 원천 오류는 `modules/rest-area/rest-area-curated.ts` 에 손으로 적었다(새 휴게소가 생기면 여기부터 본다) |
| `rest-area/parking-YYYYMMDD.csv` · `rest-area/traffic-YYYY.csv` | 한국도로공사 휴게소 주차장 현황 — [data.go.kr **15043716**](https://www.data.go.kr/data/15043716/fileData.do)(연 1회, 다음 2027-09) · 휴게소 이용객 및 교통량 현황 — [**15118977**](https://www.data.go.kr/data/15118977/fileData.do)(연 1회, 다음 2027-04). 이용허락범위 제한 없음, 로그인 없이 받힌다. 파일 이름의 기준일을 위 꼴로 바꿔 둔다 | 9KB · 22KB | `pnpm --filter friendly build:rest-area-lots --surveyed=2024-10`(교통량을 조사한 때를 꼭 적는다) | 215곳 → `apps/friendly/src/modules/rest-area/data/rest-area-lots.json`(**커밋**). 하루 차량은 2년마다 10월 평일 하루 조사(206곳), 이용객 수는 2017년 값이라 쓰지 않는다 |
| `rest-area/shelter-YYYYMMDD.csv` | 전국졸음쉼터표준데이터 — [data.go.kr **15028203**](https://www.data.go.kr/data/15028203/standard.do)(연 1회, 기준 2026-02-25). 오픈API(`tn_pubr_public_drowsy_shelter_api`)는 활용신청이 따로 필요해 쓰지 않고, 그 페이지 표의 253행을 같은 열 이름의 CSV 로 옮겨 둔다. 편의시설·CCTV·총연장 열은 전부 비어 있고 화장실은 전부 Y(막힌 곳은 도로공사 공지로 안다). 방향은 `순천기점 + 천안종점` 의 종점, 전화는 도로공사 지역본부 | 60KB | `pnpm --filter friendly build:drowsy-shelters` | 253곳(전부 고속도로) → `apps/friendly/src/modules/rest-area/data/drowsy-shelters.json`(**커밋**). 새 목적지·노선이 나오면 `rest-area-curated.ts` 의 `TOWARD_COORDS`·`REST_AREA_ROUTES` 에 더한다(테스트가 알려 준다) |
| (파일 없음 — API, 받은 원문은 `apps/friendly/data/hiking-park/{course,park,facility}.json`) | 행정안전부 산행안전지도 — [safetydata.go.kr](https://www.safetydata.go.kr) (국립공원공단 원자료, data.go.kr 15153288·15153285 는 링크만). 별도 회원가입·데이터마다 활용신청(수동 승인)·**데이터마다 키 따로·공인 IP 묶임**. 신청 이름과 내용이 엇갈린다 — "국립공원 경계" = 탐방로 코스 `DSSP-IF-00143`(199, 2024-02), "등산로라인" = 국립공원 경계 `DSSP-IF-00145`(WDPA 22, 영문 이름), 주요시설물 `DSSP-IF-00139`(222, 2024-02). 공공누리 3유형(출처표시·변경금지) — 문구는 고치지 않는다 | 코스 21MB · 경계 2MB · 시설 0.1MB(JSON) | 같은 `load:hiking` (`SAFETYDATA_COURSE_KEY`·`SAFETYDATA_PARK_KEY`·`SAFETYDATA_FACILITY_KEY` — 키가 없거나 실패하면 받아 둔 원문) | 9차 — 공식 코스 199 중 같은 길 GPX 코스에 문구 32 · 새 코스 162(산을 못 정한 섬·바닷가 길 5 뺌), 경계 22(정상이 공원 안인 산 203), 탐방지원센터·안내소·대피소 지점 → `Hiking*`·`HikingPark`. [PLAN-hiking.md](PLAN-hiking.md) |
| (파일 없음 — 타일, 받은 것은 `apps/friendly/data/hiking-dem/<z>-<x>-<y>.png`) | AWS Terrain Tiles(terrarium) — [registry.opendata.aws/terrain-tiles](https://registry.opendata.aws/terrain-tiles/), 가입·키 없음. 한국 육지는 SRTM 30m(공개 자료), 바다는 ETOPO1. 출처 표시 "SRTM data courtesy of the U.S. Geological Survey"(웹 등산 푸터) | 줌 13 타일 215장 8.5MB | 같은 `load:hiking`(공식 코스 둘레 타일만, 있으면 다시 받지 않음) | 9차 보강 — 근처 GPX 고도를 못 빌린 국립공원 공식 코스 41개의 고도. [PLAN-hiking.md](PLAN-hiking.md) |

범죄 통계는 DB 가 아니라 **커밋되는 정적 JSON** 이다 — `build:life-crime` 이 경찰청 CSV × 인구 CSV × 시군구 경계
(`apps/web/public/sigungu-geo.json`, KOSIS 코드) 를 이름으로 잇는다(시도 축약표 + 보정 2건: 인천 미추홀구 ↔ 경계 옛
`남구` 23030, 군위군은 대구 소속 열만). 시 단위 통계(수원시 등 11곳)는 하위 구 경계 전부에 같은 값이 간다. 새 연도
CSV 를 `data/open/crime/` 에 두고 다시 빌드해 JSON 을 커밋하면 끝(운영 배포 단계 없음). 서버는 기동 시 그 JSON 을
계약(`LifeCrimeStatsResult`)으로 검증한다.

바다(/sea)도 **API** 만 쓴다 — 국립해양조사원 생활해양예보지수 6종(data.go.kr 15142484 해수욕·15142490 서핑·15142486 바다낚시·15142489 갯벌체험·15142485 바다갈라짐·15142491 바다여행) + 조석예보 15156018 + 이안류 15156028(6~9월), 키는 `DATA_GO_KR_API_KEY`. 원본 파일·적재 없이 서버가 활동별 1시간·물때 지점×날짜 12시간 메모리 캐시. 물때 예보지점 166곳·이안류 해수욕장 10곳 좌표표는 가이드 코드표에 좌표가 없어 2026-09-24 지점별 1회 호출로 모아 `packages/utils/src/seaStations.ts` 에 커밋(지점이 추가되면 다시 모은다).

파일이 아닌 **API** 로 받는 것: 식품안전나라 레시피 `COOKRCP01`(1,156건 → 1,101종). 키는
`.env` 의 `FOOD_RECIPE_API_KEY`. `pnpm --filter friendly load:food-catalog --source=recipe`.

집값 실거래도 **API** — 국토교통부 아파트 매매 실거래가 상세(data.go.kr **15126468**, `RTMSDataSvcAptTradeDev`)·
아파트 전월세 실거래가(**15126474**, `RTMSDataSvcAptRent`). 시군구(법정동 5자리) × 계약년월 단위로
받으므로 원본 파일이 없고 `HousingTradeSync` 장부가 "어느 달을 받았나" 를 기억한다. 키는 `.env` 의
`DATA_GO_KR_API_KEY`(data.go.kr 계정 공용 키 — 두 데이터셋 활용신청 필요, 개발계정 일 10,000콜).
`pnpm --filter friendly load:housing-trades --months=24` 로 백필(≈12,000콜 → 이틀에 나눠 실행해도 장부가
이어 받는다), 이후 `--recent=3` 으로 최근 3개월 재수집(신고 지연·해제 반영) — 서버의 `HOUSING_REFRESH_CRON`
이 같은 일을 자동으로 한다. 단지 좌표는 지번 주소를 VWorld 로 지오코딩하며 일상지도와 **같은 캐시 압축본**
(`apps/friendly/src/modules/life-map/data/life-geocode-cache.json.gz`)에 실린다 — 로컬에서 온라인 적재 후
`export:life-geocode` 로 갱신해 커밋하면 운영은 `--offline` 으로 호출 0건.

집값 보강 적재 순서(단지 마스터 → 실거래 → 공시가격 → K-apt → 건축물대장 → 좌표 보완). 단지 마스터를 재적재해도
보강 컬럼·좌표는 같은 id 에서 이어받는다(`replaceHousingComplexes`).

| 단계 | 명령 | 원천·쿼터 |
|---|---|---|
| 공시가격 | `load:housing-prices` | 위 zip, 쿼터 없음(연 1회 파일 교체) |
| K-apt 속성 | `load:housing-kapt [xlsx]` / `--source=api --max-calls=4900` | 파일(주 1회) 또는 API [15057332](https://www.data.go.kr/data/15057332/openapi.do)·[15058453](https://www.data.go.kr/data/15058453/openapi.do)(`DATA_GO_KR_API_KEY`, 일 5,000 — 경로는 `AptListService4/getTotalAptList4`·`AptBasisInfoServiceV5/getAphusBassInfoV5`·`getAphusDtlInfoV5`, 2026-09-02 확인. 게이트웨이 `12` 는 미신청이 아니라 경로 버전 불일치) |
| 건축물대장 | `load:housing-buildings --max-calls=9800` | 건축HUB 15134735(`DATA_GO_KR_API_KEY`, 일 10,000 — 단지당 2콜, ≈5일) |
| 좌표 보완 | `geocode:housing-missing [--offline]` | 도로명(공시가격·K-apt·건축물대장) → 지번 변형, VWorld 캐시 공유 |
| 실거래 백필 | `load:housing-trades --months=60 --recent=0 --max-calls=9800` (매일) | 매매 2006-01~·전월세 2011-01~ 조회 가능 |

영양성분은 [data.go.kr 15100070](https://www.data.go.kr/data/15100070/standard.do) 에 같은 내용의
API(`tn_pubr_public_nutri_food_info_api`)도 있지만 **쓰지 않는다** — 배포본 CSV 가 같은 데이터이고
쿼터를 안 쓴다. data.go.kr 는 **데이터셋마다 활용신청**이 따로라, 다른 데이터셋용 키를 그대로
쓰면 `30 등록되지 않은 서비스키` 가 난다(키가 잘못된 게 아니라 그 데이터셋에 신청이 안 된 것).

인자 없이 `pnpm --filter friendly load:food-catalog` 를 돌리면 위 파일 2개 + 레시피 API +
로컬 외식 어휘까지 **전체 재적재**가 된다(`--classify` 를 붙이면 미분류 행 LLM 분류까지).

영양성분 CSV 는 포털의 "다운로드" 버튼이 정적 파일이 아니라 브라우저 JS 가 JSON API 두 개로 조립하는
방식이라 `pnpm --filter friendly fetch:mfds-nutrition` 이 같은 호출을 재현해 `data/open/food/mfds-nutrition.csv`
로 저장한다(서비스키·활용신청 불필요, 2026-09-02 기준 19,495행). 같은 스크립트에 `--pk=15100065` 를 주면
원재료성식품 배포본을 `mfds-nutrition-15100065.csv` 로 받는다. 가공식품(15100066)은 포털 배포본이 5만 행에서
잘려 주류가 1행뿐이라 카탈로그에는 쓰지 않는다 — 주류·음료는 큐레이션 표로 채운다.

건강식단 스토리(2026-11-09, [meal-story-authoring.md](meal-story-authoring.md))의 `build:meal-stories` 는 이 두 CSV
(`mfds-nutrition-15100065.csv`·`-15100066.csv`)에서 원고가 가리킨 식품코드·제품 묶음의 100g당 값을 읽어 `foods.json` 을 만든다
(가공식품은 잘린 5만 행 안에서 고른다 — 시판 토마토 소스·파르메산 치즈는 들어 있다). 작업 컴퓨터에서만 돌린다.

제품을 견주는 편(2026-11-21, 여덟째 편 '마트 나트륨')은 5만 행 조각으로 안 된다 — 잘린 조각이 **이름 가나다순의 뒤쪽(ㅋ~ㅎ)**이라
라면 228개가 '큰컵…'·'팔도…'와 수입 제품뿐이고 이름이 ㄴ·ㅅ·ㅇ·ㅊ 으로 시작하는 제품이 통째로 빠진다. 그래서 아래 전체판 엑셀과
같은 곳에서 받는 **가공식품 DB**(`food/YYYYMMDD_가공식품DB_*.xlsx` — 2026-10-29 판 329,378행 · 200MB, 시트 XML 2.3GB)를
`pnpm --filter friendly build:processed-food-csv` 로 줄여 `food/mfds-processed-full.csv`(스토리가 읽는 20열 · 60MB · 약 20초)를
만들고, 원고의 묶음 `db: "processed-full"` 이 그것을 읽는다. 시트가 커서 통째로 못 풀어 행 단위로 흘려 읽는다
(`apps/friendly/src/lib/xlsx-stream.ts`). 받을 때 K-FIND 음식 DB 와 같은 활용정보 입력이 필요하다(사람이 받는다).
같은 CSV 에서 `pnpm --filter friendly build:processed-food-seeds` 가 식단 카탈로그의 가공식품 대표값(소시지·햄·베이컨·어묵·두부 —
제품 100g당 중앙값 + 1회 섭취참고량)을 `apps/friendly/src/modules/food/food-processed-seeds.ts` 로 적는다(2026-12-07). 결과 파일을
커밋하고 `load:food-catalog --source=curated` 로 넣는다 — 운영에는 CSV 가 없어도 된다. 2026-12-27 에 식단에 흔히 적는 **포장 제품 종류**
(호빵·컵라면·그래놀라 — 카탈로그에 없던 이름)를 더했다. 이름 끝말로 고르고(대표식품명 '호빵/찐빵' 에 찐빵이 섞인다), 한 개씩 먹는 것은
1인분을 **한 개 포장 중량의 중앙값**으로 한다(호빵 95g — 1회 섭취참고량 70g 보다 실제 한 개에 가깝다, 컵라면 100g). 카탈로그 값은 맞는데
1인분만 틀리던 삼각김밥(94.5g → 밥 통상 350g 648kcal)·아이스크림(유제품 통상 150g)은 값은 두고 어휘 portion 으로 한 개 무게만 정했다
(`engine/lexicon.ts` — 삼각김밥 110g·아이스크림 100·호빵 95·컵라면 100, 같은 전체판의 한 개 포장 중앙값). 실행 예:
`pnpm --filter friendly build:processed-food-seeds --file=<전체판 CSV>`(worktree 처럼 data/ 가 없는 곳에서).

**가공식품 제품 값(2026-12-27)** — 위 전체판 엑셀은 사람이 받아야 해 운영에서 갱신할 수 없다. 같은 DB 를 식약처 API(15127578)가
준다(키 `DATA_GO_KR_API_KEY`, 같은 계정에서 활용신청 — 2026-12-27 확인. 옛 경로 `FoodNtrCpntDbInfo02` 는 게이트웨이 12 로 막혔다).
`fetch:mfds-foods` 가 쪽마다 쓰는 열만 `food/mfds-api/<받은 날>/` 에 남기고(쪽당 0.3~34초 — 끊겨도 다시 돌리면 이어 받는다),
`load:mfds-foods` 가 가공식품 행만 `mfds_foods` 로 통째로 바꾼다(섀도 표 — 서버가 켜져 있어도 된다). 식단이 이 값을 쓰는 것은
카탈로그가 그 이름의 영양을 모를 때(비슷한 이름뿐이거나, 없거나, 외식 어휘 '신라면'·'새우깡'처럼 영양 없는 행), 그리고 **그 제품의
이름일 때**뿐이다 — 한 업체가 여러 번 실었거나(신라면 6행 모두 농심, 이름을 바꾼 업체는 한 업체 — 롯데제과·롯데웰푸드) 이름에 업체가
들었거나 사용자가 업체를 붙여 적은 경우('농심 신라면', 'CJ 햇반'). 찾는 순서는 똑같은 이름 → 괄호를 지운 이름('진라면' ← 진라면(매운맛)·
(순한맛)) → 그 이름으로 시작하는 한 업체의 제품군(서로 다른 이름 3가지 이상 — '꼬북칩' ← 콘스프맛·초코츄러스맛…). 같은 DB 에
'제육볶음'·'스파게티' 같은 흔한 음식 이름의 가정간편식·건면이 많아(실제 식단 이름 172개 중 122개가 제품명과 같다) 이름만 같다고
쓰면 스파게티가 건면 500g 1,755kcal 가 된다 — 위 판정으로 172개 중 제품으로 보는 이름은 2개(토스트·우유)이고 둘 다 카탈로그가
영양과 함께 알아 실제로는 바뀌지 않는다. 한 번 먹는 양은 한 포장이 1회 섭취참고량의 3배 이하(또는 150 이하)면 한 포장, 넘으면
1회 섭취참고량. 한 포장으로 정해지는 행이 있으면 그것만 본다(새우깡 한 봉 90g 465kcal 와 대용량 봉지의 1회 30g 을 섞지 않는다).
실측(2026-12-27, 707쪽 11분·가공식품 330,111행 적재 8초): 신라면 500 · 햇반 315 · 새우깡 465 · 바나나맛우유 160 · 불닭볶음면 531 ·
빼빼로 270 · 메로나 120 · 포카칩(9종) 368kcal.

판정 규칙·골든셋·어휘 편집은 [menu-calorie-engine.md](menu-calorie-engine.md).

### 영양소 점검용 전체판 엑셀 2종 (2026-11-07, [PLAN-meal-nutrition.md](PLAN-meal-nutrition.md))

공공데이터포털의 표준데이터 4종(15100064·65·66·70)은 모두 **같은 24성분**이라 마그네슘·아연·엽산이 없다. 15100066(가공식품)·
15100064(통합)은 포털 배포본이 **50,000행에서 잘린다**(`columList.json` totalCount=50000). 그래서 점검용 영양소는 원 DB 의
엑셀을 쓴다 — 둘 다 **받을 때 사용자 정보 입력이 필요**해 스크립트로 받지 않고 사람이 받아 위 경로에 둔다.

- **K-FIND 음식 DB**: '시스템 개선을 위한 활용정보 입력'(소속·부서·기관유형·활용 목적·사용 용도)을 채우고 받는다. 활용 목적
  `앱 등 시스템 개발 DB로 활용` · 사용 용도 `시스템·프로그램 개발`. **출처 표시 조건** — 화면에 "식품영양성분 데이터베이스
  (식품의약품안전처)"를 밝힌다(`@repo/utils` `MEAL_NUTRIENT_DATA_SOURCES`). 같은 화면에 가공식품 DB(약 33만 건, 210MB —
  5만 행 상한 없음)·건강기능식품 DB 도 있지만 영양소 점검에는 쓰지 않는다(가공식품은 비타민·무기질 채움 0~3%).
  음식 행의 성분 채움(영양소 있는 4,352행 기준): 마그네슘·아연 77% · 엽산 91% · 비타민 E·오메가3 60% · 셀레늄·B12 ~19% ·
  B6·비타민 K 2% · 요오드 0 — 그래서 점검에는 마그네슘·아연·엽산만 넣었다.
- **국가표준식품성분 DB**: '사용목적·직업군'을 고르고 받는다. 엑셀 DB 는 **공공누리 1유형(출처 표시)**, 같은 페이지의 책자 PDF 는
  2유형(상업적 이용 금지)이라 쓰지 않는다. 미분석은 `-`, 미량은 `Tr`, 추정 0 은 `(0)`(`food-rda-import.ts`).
- 쓰지 않는 것: 농진청 메뉴젠 음식별 영양(15143461, 음식별 마그네슘·아연·엽산이 있지만 **공공누리 4유형**), 가공식품 품목별
  영양성분 DB(15112364, 4유형), 급식 음식 영양성분(88062, 열량·탄단지만).

메뉴 칼로리 관점의 역할 분담: 음식 DB(15100070)가 "김치찌개·삼겹살구이" 같은 조리음식(1인분·100g당),
원재료 DB(15100065)가 고기집·횟집의 "항정살·안창살·곱창·광어·굴" 같은 생것 부위(100g당만, 먹태·마른오징어는
말린것 행), 큐레이션 표가 "소주·맥주·콜라·공기밥"(병·잔 기준 1인분)을 맡는다. 전체 파이프라인 표시율은
`pnpm --filter friendly probe:menu-coverage --ask=N --web=N` 으로 잰다(규칙 → LLM 매칭 → 웹 실측, 캐시 테이블에 저장).

### 메뉴 칼로리의 웹 실측 보조 (fatsecret.kr, 파일 없음)

맛집 메뉴 칼로리(메뉴 탭)는 위 카탈로그를 쓰고, 카탈로그에 없는 음식(까르보나라·불족발·부타동)만
**fatsecret.kr 검색 페이지**를 직접 받아 항목별 100g당을 집계한다(`food-web-estimate.ts`). 검색엔진
(Ollama web_search)은 한국어 음식명을 매칭하지 못해 쓰지 않고, LLM 도 숫자 추출에는 쓰지 않는다.
어휘당 1회 조회(1초 간격) 뒤 `food_web_estimates` 에 영구 캐시(미채택도 저장)라 트래픽은 미미하다.
robots.txt 는 검색 경로를 막지 않지만 제3자 사이트라 약관 변경 시 이 계층만 끄면 된다(`web` 의존성 제거).
채택 규칙(파서 버전 3): 중앙값 ±25% 안에 2건 이상, 아니면 **이름이 질의와 같거나 브랜드 괄호를 뺀 나머지가
3자 이하인 단독 항목**("자연산 골뱅이탕 (동원)", "동치미 국수 (CU)")만. "돼지목살구이주먹밥" 처럼 다른 음식으로
바뀐 항목은 남는 글자가 많아 걸러진다. 검색 결과가 없으면 조리법 접미(구이·볶음·찜·회·사시미·숙회)를 뗀 어간으로
한 번 더 조회한다(항정살구이 → 항정살). 탕·국·튀김은 조성이 크게 바뀌어 떼지 않는다.
파서 재검증: `pnpm --filter friendly probe:food-web-estimate --names=까르보나라,불족발`.

## 평가셋 (`eval/meal-photos/`)

파일명이 곧 정답 라벨이다(`곱창전골_0.jpg` → 정답 `곱창전골`). 그래서 인식 모델 비교가 한 줄이다.

```bash
pnpm --filter friendly probe:meal-vision -- --limit=30 --label-from-filename --models=qwen3.5:397b,gemma4:31b
```

`--limit` 은 앞에서 자르지 않고 **목록 전체에 균등 간격**으로 뽑는다(파일명이 클래스순이라
앞에서 자르면 '가~' 클래스만 평가하게 된다). 같은 `--limit` 이면 표본이 항상 같아 비교가 재현된다.
사진 1장에 약 4~7초 → 150장이면 모델당 10~15분.

원본 `kfood.zip`(16GB, **추출 확인 후 삭제함**)은 150클래스 × 약 1,000장 = 150,507장이었다. 같은 접시를 각도·조명만
바꿔 찍은 연속 컷이 대부분이라 모델 비교에는 클래스당 몇 장이면 충분하다 → 클래스 안에서 고르게
5장씩만 뽑았다(750장, 0.5%). 재다운로드에 AI Hub 로그인·승인이 필요하므로 추출본은 남긴다. 원본은
**중첩 zip 이 무압축 저장**이라 전체를 풀지 않고 필요한 멤버만 스트리밍해서 추출할 수 있다.
재추출이 필요하면(클래스당 장수를 늘리려면) 아래를 쓴다.

```python
# python3 extract_eval.py — kfood.zip → data/open/eval/meal-photos/<클래스>_<N>.jpg
import zipfile, os, re
SRC, OUT, PER_CLASS = "data/open/한국 음식 이미지/kfood.zip", "data/open/eval/meal-photos", 5
dec = lambda n: n.encode('cp437').decode('cp949', 'replace')   # 원본 파일명이 CP949
safe = lambda s: re.sub(r'[\\/:*?"<>|\s_]+', '', s)            # 라벨 파서는 첫 '_' 앞을 클래스로 본다
os.makedirs(OUT, exist_ok=True)
z = zipfile.ZipFile(SRC)
for oi in z.infolist():                                        # 27개 대분류 zip
    if not dec(oi.filename).lower().endswith('.zip'): continue
    with z.open(oi) as f:                                      # stored → seek 가능
        inner = zipfile.ZipFile(f); by = {}
        for ii in inner.infolist():
            n = dec(ii.filename)
            if ii.is_dir() or not n.lower().endswith(('.jpg', '.jpeg', '.png')): continue
            by.setdefault([p for p in n.split('/') if p][-2], []).append(ii)
        for cls, items in by.items():
            picks = sorted(items, key=lambda i: dec(i.filename))
            for k in range(PER_CLASS):                             # 앞 N장이 아니라 고르게 — 연속 컷 회피
                with inner.open(picks[int(k * len(picks) / PER_CLASS)]) as src, \
                     open(f"{OUT}/{safe(cls)}_{k}.jpg", 'wb') as out:
                    out.write(src.read())
```

## 백업 (원본과 별개)

원본은 다시 받으면 되지만 **아래 둘은 복구 불가**다.

- `apps/friendly/data/prod.db` — 크롤링·리뷰 분석·병합 결과·사용자 식단 기록
- `apps/friendly/data/meal-photos/` — 사용자가 올린 식단 사진(DB 에 경로만 있다). 운영 모드 서버는 켤 때 붙은 DB 에 행이 없는
  사진 파일을 지운다 — 이 폴더에서 `NODE_ENV=production` 으로 다른 DB 를 붙여 켜지 말 것(개발 모드는 지우지 않는다, 2026-12-31~)

자세한 절차는 [deploy-friendly.md](deploy-friendly.md).

### 운영 내 식단 → 로컬 (2026-12-25~)

로컬 `prod.db` 는 운영 DB 를 통째로 받아 온 사본이라, 그 뒤에 휴대폰으로 남긴 식단은 없고 사진 파일도 따라오지 않는다.
내 식단만 맞추려면 4.7GB 를 다시 받지 말고:

```bash
pnpm --filter friendly sync:my-meals --dry   # 바뀔 것만(새로 생김·고쳐짐·지움·사진) — 먼저 이것
pnpm --filter friendly sync:my-meals         # 반영 + 로컬에 없는 사진 받기
```

- ninelife.kr 에 그 계정으로 로그인해 **내보내기**(`/meals/data/export`)와 사진을 읽기만 한다. 서버 승인·배포가 필요 없다.
  비밀번호는 실행할 때마다 묻고 남기지 않는다. 로그아웃은 부르지 않는다(이 서버의 로그아웃은 모든 기기 토큰을 끊는다).
- 서버 → 로컬 한 방향, `.env` 의 DB 에서 **같은 이메일** 계정을 서버와 똑같게: 서버에 없는 로컬 기록은 지운다.
  범위는 기록·사진·안 먹음·식단 설정(추천 이력은 그대로). 규칙은 `src/modules/meal/meal-sync.ts`.
- 기존 백업·복원(`/meals/data/backup`)은 쓰지 않는다 — 복원은 덧붙이기만 하고 백업마다 새 번호라 두 번째부터 기록이 겹치고,
  사진 100장·25MB 를 넘으면 백업이 거절된다.
- 반영 전 그 계정 식단을 `data/meal-sync/<시각>-before.json` 에 남긴다. 되돌리기:
  `sync:my-meals --from-file data/meal-sync/<시각>-before.json --email <이메일>`. 결과는 `data/meal-sync/last-run.txt` 에도 적힌다.
- 서버 음식 id 가 로컬 카탈로그에 없으면(따로 적재하면 cuid 가 다르다) 같은 이름의 로컬 음식으로 맞추고, 없으면 그대로 둔다.
  건강식단에서 [이 레시피로 기록]한 음식(바꿔 보기 조합·저울 음식 포함)은 누른 DB 에만 생기므로, 로컬에 없으면 서버와 같은 id 로
  만들어 잇는다 — 기록 상세의 '이야기 보기'와 영양 점검이 그대로 이어진다. 로컬 원고에 없는 편이면 이을 수 없다.

> 테스트는 `.env` 의 `DATABASE_URL`(= prod.db)을 쓰지 않는다(2026-12-23~). `vitest.config.ts` 가 실행마다 임시 파일을
> 정하고 `src/test-utils/global-db.ts` 가 현재 스키마로 빈 DB 를 만들었다 지운다 — 셸에서 준 `DATABASE_URL` 도 무시한다.
> 한 실행의 테스트 파일들은 이 DB 하나를 함께 쓰므로, 표 전체를 집계하는 테스트는 여전히 `useIsolatedDatabase()` 나
> `useSchemaDatabase()` 로 격리한다. 실데이터가 있어야 하는 테스트는 필요한 행을 직접 심는다.
