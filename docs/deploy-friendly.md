# friendly 배포 가이드

Fastify + Prisma + SQLite 백엔드 (`apps/friendly`) 를 단독 Linux 서버에 pm2로 띄우는 절차.

## 사전 준비 (최초 1회)

```bash
# Node 20+, pnpm, pm2
curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
sudo apt install -y nodejs git
npm i -g pnpm pm2

# 앱 클론
sudo mkdir -p /home/samplepcb/niney-life-pickr-v2 && sudo chown $USER:$USER /home/samplepcb/niney-life-pickr-v2
cd /home/samplepcb/niney-life-pickr-v2
git clone <repo-url> .

# Playwright 브라우저 바이너리
pnpm install --frozen-lockfile
pnpm --filter friendly exec playwright install --with-deps chromium
```

## 환경 변수

`apps/friendly/.env` (git 제외, 서버에서 직접 작성):

```env
NODE_ENV=production
PORT=3000
HOST=0.0.0.0
DATABASE_URL=file:./data/prod.db
JWT_SECRET=<openssl rand -base64 64 결과>
# 그 외 LLM/지도 API 키 등
```

## 빌드 & 마이그레이션

```bash
pnpm --filter friendly db:generate
pnpm --filter friendly exec prisma migrate deploy
pnpm --filter friendly build
```

`prisma migrate dev` 는 개발용. 운영은 반드시 `migrate deploy`.

## 대중교통 정적 데이터 적재 (최초 1회 + 필요 시 갱신)

`SEOUL_OPEN_API_KEY`(열린데이터광장 일반 인증키) 필요 — 미적재면 해당 API 가 503 안내를 낸다.

```bash
pnpm --filter friendly load:bus-stations       # 버스 정류소 마스터 (주변 정류장 찾기)
pnpm --filter friendly load:subway-stations    # 지하철 역사 마스터
pnpm --filter friendly load:subway-line-orders # 지하철 노선 순서
pnpm --filter friendly load:subway-congestion  # 지하철 혼잡도(정적)
```

정류소·역사는 사실상 정적이라 분기~반기 1회 재실행이면 충분하다.

## 음식 카탈로그 적재 (식단 관리 — 최초 1회 + 필요 시 갱신)

**카탈로그가 비면 오류 없이 조용히 반쪽이 된다** — 자동완성이 안 뜨고, 영양이 안 붙고, 추천 후보가
사용자 본인 기록으로만 좁아진다. 그래서 `deploy.sh` 가 API 배포(1·2·4)마다 종수를 점검하고,
비어 있으면 배포본이 있을 때 자동으로 적재한다.

배포본 2개를 서버에 올려 둔다(리포에 없다 — 출처는 [data-sources.md](data-sources.md)).

```bash
scp data/open/food/{mfds-nutrition.csv,hansik-800.xlsx} 서버:/home/samplepcb/niney-life-pickr-v2/data/open/food/
# 영양소 점검(2026-11-07~) — 원재료 CSV 와 전체판 엑셀 2개(파일명 그대로)
scp data/open/food/mfds-nutrition-15100065.csv "data/open/food/20260828_음식DB_19617건.xlsx" "data/open/food/식품성분표(10개정판).xlsx" 서버:/home/samplepcb/niney-life-pickr-v2/data/open/food/
```

```bash
./deploy.sh 7                                  # 배포본 + 레시피 API + 이 서버의 외식 어휘 재적재
pnpm --filter friendly status:food-catalog     # ok items=N classified=C nutrition=U meals=M
```

**받은 코드에 새 마이그레이션이 있으면 7번보다 `./deploy.sh 2`(웹도 바뀌었으면 4)가 먼저다** — 7번은 코드만 받고 마이그레이션은
하지 않는다. 2026-11-08 마이그레이션 전에 7번을 돌려 `link:food-nutrients` 가 "food_nutrient_refs 테이블 없음"으로 실패했다(지금은
적용 안 된 마이그레이션이 있으면 6~10번이 시작 전에 멈춘다).

영양소 점검 판(2026-11-07~08)을 **처음** 배포할 때의 순서 — 엑셀 2개·원재료 CSV 를 올린 뒤:

```bash
./deploy.sh 4                                                       # 마이그레이션 3건 + API·웹 빌드
pnpm --filter friendly load:food-catalog --source=nutrition --refresh-nutrients --backfill-nutrition
pnpm --filter friendly load:food-catalog --source=raw
pnpm --filter friendly link:food-nutrients --llm                    # 영양 기준 음식 연결(규칙 → AI)
pnpm --filter friendly backfill:meal-nutrition --estimate           # 열량이 빈 식단 항목(이름 추정)
pm2 reload friendly                                                 # 어휘·제안 후보 메모 캐시 비우기
```

**밀린 영양 적재를 한 번에(2026-12-22)** — 2026-12-22 운영 사본에는 아래 항목들의 적재가 들어 있지 않았다(해장국 철 6.83mg, 치킨 342kcal,
영양 기준 음식 43개). 그래서 통계의 철·비타민 B1·B2 가 '충분'으로 부풀어 있었다 — 같은 사본에서 이 순서를 돌리니 한 달 철 106 → 67%, B1 133 →
82%, B2 101 → 96%. **배포가 먼저다**: 업체를 모르는 '소세지'가 피자 값을 받던 버그를 고친 판이어야 한다(그 전 판으로 아래 재계산을 돌리면 소세지
기록 두 건이 72·43kcal 가 아니라 641·384kcal 가 된다). 파일 네 개(`mfds-nutrition.csv`·`mfds-nutrition-15100065.csv`·엑셀 2개)가
`data/open/food/` 에 있는지 먼저 보고, DB 를 백업한다(아래 'SQLite 백업').

```bash
./deploy.sh 4
pnpm --filter friendly load:food-catalog --source=nutrition --refresh-nutrients --backfill-nutrition
pnpm --filter friendly load:food-catalog --source=raw
pnpm --filter friendly load:food-catalog --source=curated
pnpm --filter friendly link:food-nutrients --llm
pnpm --filter friendly backfill:meal-nutrition --refresh --name=치킨,닭갈비,북엇국,참치김밥,칠리새우,양념치킨,등심돈가스,소세지,소시지 --dry-run   # 보고 나서 --dry-run 을 뺀다
pnpm --filter friendly backfill:meal-nutrition --estimate   # 열량이 빈 기록(AI·웹에 묻는다)
pm2 reload friendly
```

확인: `SELECT json_extract(nutrientsPer100gJson,'$.ironMg') FROM food_items WHERE name='해장국'` 이 2.03, `SELECT servingG, kcalPer100g FROM
food_items WHERE name='치킨'` 이 `300.0|301.0`, `SELECT kcal FROM meal_items WHERE name='소세지'` 가 72·43. 앞의 적재 셋은 로컬에서 모두 30초
안에 끝난다.

- 영양성분은 **파일이 기본**이고 `DATA_GO_KR_API_KEY`(data.go.kr 15100070)는 선택이다 — 같은 데이터를
  쿼터 써 가며 받을 뿐이다. 레시피만 `FOOD_RECIPE_API_KEY`(식품안전나라)가 필요하다.
- **영양소 점검(마그네슘·아연·엽산·원재료 영양소)** 은 엑셀 2개가 더 있어야 한다 — `YYYYMMDD_음식DB_*.xlsx`(K-FIND 음식 DB)와
  `식품성분표(N개정판).xlsx`(국가표준식품성분 DB). 받는 곳·조건은 [data-sources.md](data-sources.md). 둘 다 같은 폴더에 두면
  적재기가 알아서 쓴다(음식은 K-FIND 엑셀이 CSV 보다 먼저). 이미 적재된 행에는 **빈 영양소 키만** 더해진다.
  대표값 규칙을 바꾼 2026-11-07 판을 처음 배포할 때는 한 번
  `pnpm --filter friendly load:food-catalog --source=nutrition --refresh-nutrients --backfill-nutrition` 으로 비타민·무기질만
  다시 쓴다(1인분 열량은 그대로 — `--refresh-nutrition` 은 쓰지 말 것). 이어서 `--source=raw`.
- 적재 뒤 `pnpm --filter friendly link:food-nutrients --llm` — 비타민·무기질이 없는 외식 어휘·식단 이름을 표준 음식에 잇는다
  (영양 기준 음식, 규칙 → AI). `deploy.sh 7` 은 이 단계까지 돈다. 결과 확인은 `probe:nutrition-coverage --email=<계정>`.
  AI 가 골랐지만 확신이 낮아 채택하지 않은 후보는 어드민 '영양 기준 음식'에 'AI 후보 … 이걸로'로 남는다(마이그레이션
  `20261107200000_food_nutrient_ref_candidate`).
- 이어서 `pnpm --filter friendly backfill:meal-nutrition --estimate` 한 번 — 열량이 빈 식단 항목을 카탈로그·이름 추정
  (규칙 → AI → 웹)으로 채운다. 열량을 모르는 음식은 영양소 점검에서 빠진다(화면에 "열량을 모르는 음식 N개" 안내).
- 식단 추천 카드의 "곁들이면 좋아요" 한 줄은 새 열 `meal_recommendations.sidesJson`(마이그레이션
  `20261108090000_meal_recommendation_sides`)에 저장된다 — `migrate deploy` 가 처리하고, 예전 추천은 줄 없이 그대로 보인다.
- 메뉴 칼로리 LLM 매칭 v2(2026-11-08)는 별도 작업이 없다 — 영양 없는 행을 골랐던 옛 판정만 메뉴 탭을 볼 때 백그라운드로 다시
  묻는다(운영 사본 기준 약 180건). 맛집 메뉴에서 영양 없는 행에 걸렸던 이름(약 1,400종)도 그때그때 LLM·웹으로 채워진다.
- 통계 영양소·끼니 '안 먹음'(2026-11-08)은 마이그레이션 `20261108200000_meal_skips`(새 표 `meal_skips`)가 있어 **`./deploy.sh 4`**
  로 올린다(서버·웹 함께 — 통계 화면이 새 응답 필드 `skipped`·`counted` 를 읽는다). 적재·백필은 없다. 배포하면 통계의 '하루 평균'이
  두 끼 이상 기록한 날 기준(한 끼만 적은 날은 남은 끼니를 모두 '안 먹음'으로 표시해야 포함 — 2026-11-09 규칙)으로 바뀌어 웹·앱
  숫자가 함께 달라진다. 탄수화물·지방 기준 음식은 계산 경로만 바뀌어 별도 작업이 없고, 남은 빈칸은 위의 `link:food-nutrients --llm`
  이 줄인다. 사진 포함 백업에도 '안 먹음'이 들어간다(2026-11-09, 선택 필드 — 예전 백업 파일도 그대로 복원). 앱은 백업 파일을
  엄격한 계약으로 검사하므로 새 백업 파일은 이 계약으로 다시 빌드한 앱에서만 받는다.
- 100g당 탄수화물·지방·당류(2026-11-08)는 새 영양소 키라 **음식·원재료를 한 번 더 적재**해야 들어간다 — 기본 적재가 빈 키만
  더하므로 `load:food-catalog --source=nutrition` · `--source=raw` 면 된다(이미 위의 `--refresh-nutrients` 순서를 돌릴 차례면
  그것으로 함께 들어간다). 들어가면 원재료(회·참치·닭가슴살·과일)의 탄단지·열량 구성이 통계에 잡힌다.
- **운영에서 대표값 재적재(`--refresh-nutrients`)를 안 했으면** 해장국 100g당 철이 6.83mg(선지 변형)으로 남아, 영양 기준 음식으로
  해장국에 이어진 기록(소고기 해장국·우거지탕)의 철이 부풀어 '충분'으로 보인다(로컬 사본에서 2026-11-08 확인 — 재적재 뒤 2.03mg).
  `SELECT json_extract(nutrientsPer100gJson,'$.ironMg') FROM food_items WHERE name='해장국'` 이 2.03 이면 된 것이다.
- **빌려 온 영양은 직접 값에 물러난다(2026-11-09)** — 예전엔 외식 어휘가 먼저 같은 계열 요리의 1인분을 빌려 온 뒤 원재료가 들어와도
  빈 칸만 채워, 운영 '토마토'가 '연두부 토마토' 값(1인분 155g 110kcal, 100g당 71kcal)으로 남았다. 원재료 '자두'도 요리
  '상큼하자두'에서 빌려 왔다(빌려 오기가 100g당 직접 값이 있는 행까지 대상으로 삼았다). 고친 판을 배포한 뒤
  `pnpm --filter friendly load:food-catalog --source=raw` 를 한 번 돌리면 두 행이 원재료 값으로 바뀐다(로컬 운영 사본: 갱신 2·건너뜀 865).
  `SELECT kcalPer100g, nutritionFrom FROM food_items WHERE name='토마토'` 가 `21|`(빌린 표시 없음)이면 된 것이다. 이후
  `--backfill-nutrition` 은 100g당 직접 값이 있는 행(원재료 등)을 건드리지 않는다.
- **통계 한눈에·유제품 값(2026-11-27)** — 마이그레이션 없음. 서버·웹을 함께 올린다(통계·홈이 `/meals/stats/nutrients` 의 새
  필드 `summary`·`unknownKcal` 을 읽는다 — 웹만 먼저 올리면 통계 화면이 깨진다). 배포 뒤
  `pnpm --filter friendly load:food-catalog --source=curated` 를 한 번 돌린다 — 우유를 흰 우유 한 컵(200ml) 값으로 덮고,
  요구르트(호상·액상)·치즈의 빈 칼슘 칸을 채우고, '요거트' 행을 만든다(로컬 운영 사본: 신규 1·갱신 4, 바로잡기 갱신 1).
  `./deploy.sh 7`(전체 적재)에도 들어 있다. `SELECT servingG, json_extract(nutrientsPer100gJson,'$.calciumMg') FROM food_items
  WHERE name='우유'` 가 `200.0|118` 이면 된 것이다. 이미 적어 둔 우유 기록의 열량(1인분 73kcal)은 그대로다.
- **치킨 값(2026-11-27)** — 마이그레이션 없음. 카탈로그 '치킨' 행이 구운 닭 값(1인분 342kcal·나트륨 290mg)이라 튀김으로
  분류한 음식이 추천·통계에서 가볍게 잡혔다 — 닭튀김 값(300g, 903kcal·나트륨 1,245mg)으로 바로잡는다. 배포 뒤 두 줄:
  `pnpm --filter friendly load:food-catalog --source=curated`(위 유제품과 같은 명령 — 한 번이면 둘 다 된다. 바로잡기 2건:
  우유·치킨) 그리고 `pnpm --filter friendly backfill:meal-nutrition --refresh --name=치킨`(이미 적어 둔 치킨 기록만 새 값으로
  다시 계산 — 먼저 `--dry-run` 을 붙여 건수를 본다. 로컬 운영 사본 9건: 먹은 양에 따라 342→903, 205→542, 514→1,355kcal).
  `SELECT servingG, kcalPer100g FROM food_items WHERE name='치킨'` 이 `300.0|301.0` 이면 된 것이다. `--name` 없이
  `--refresh` 를 돌리면 모든 기록을 다시 계산하니 붙여서 쓴다.
- **같은 음식의 식약처 값(2026-11-28)** — 마이그레이션 없음. 흔한 한 끼 가운데 저염 레시피 값을 빌렸거나(닭갈비·북엇국·
  참치김밥·칠리새우) 값이 없거나(양념치킨) 튀김의 산출 행이던(등심돈가스) 여섯을 같은 음식의 식약처 행 값으로 바로잡는다.
  명령은 위 치킨과 같다 — `load:food-catalog --source=curated` 한 번이면 여덟(우유·치킨 + 여섯)이 함께 된다. 이어서
  `pnpm --filter friendly backfill:meal-nutrition --refresh --name=치킨,닭갈비,북엇국,참치김밥,칠리새우,양념치킨,등심돈가스`
  (먼저 `--dry-run`. 로컬 운영 사본은 치킨 9건 외에 닭갈비 339→558, 칠리새우 116→297kcal 2건). 적재 뒤
  `pnpm --filter friendly check:common-meal-values` 로 남은 약한 값(값 없음·레시피 값·빌린 값)을 볼 수 있다 — 읽기 전용.
- **가공식품 대표값(2026-12-07)** — 마이그레이션 없음. 식단에 곁들인 '소세지'가 카탈로그 '소시지' 행(음식 DB 의 프랜차이즈
  그릴소시지 350g 770kcal, 조리형태 '회')으로 잡혔다. 가공식품 DB 제품 중앙값 + 1회 섭취참고량으로 소시지를 바로잡고(30g 72kcal,
  분류도 '기타'로) 햄·베이컨·어묵·두부를 채운다(`food-processed-seeds.ts` — 운영에 CSV 는 필요 없다). 명령은 위와 같은
  `load:food-catalog --source=curated` 한 번(바로잡기가 아홉으로 는다). 이어서
  `pnpm --filter friendly backfill:meal-nutrition --refresh --name=소세지,소시지`(먼저 `--dry-run`. 로컬 운영 사본 2건: 770→72,
  462→43kcal — '소세지'는 이름 추정 항목이라 이번 판부터 `--refresh` 가 추정도 다시 한다) 그리고 값이 비어 있던 기록 채우기
  `backfill:meal-nutrition --name=두부,햄,베이컨,어묵`(로컬 사본 두부 1건). 맛집 메뉴는 소시지 메뉴가 1인분 770kcal → 100g당
  241kcal 로 바뀌고, 두부·베이컨 메뉴에 값이 붙는다(로컬 사본 10개). `SELECT servingG, kcal, dishType FROM food_items WHERE
  name='소시지'` 가 `30.0|72.0|other` 이면 된 것이다.
- **프랜차이즈 제공 영양정보(2026-12-22)** — 마이그레이션·적재 없음(`./deploy.sh 4`). 값은 git 의
  `apps/friendly/src/modules/food/data/brand-foods.json.gz` 로 올라가고 서버가 처음 쓸 때 읽는다. 이미 저장된 기록까지 바꾸려면
  `pnpm --filter friendly backfill:meal-nutrition --refresh --name=<이름> --dry-run` 으로 먼저 본다(하지 않아도 된다).
- **메뉴판 사진 읽기 바로잡기(2026-12-22)** — 마이그레이션 없음(`./deploy.sh 4`). 가격(500원 → 50만 원)은 배포만으로 고쳐진다.
  등록 메뉴와의 짝은 저장된 값이라 한 번 다시 계산한다(모델 호출 0건, 로컬 운영 사본 460곳 2초):
  `pnpm --filter friendly read:naver-menu-boards --rematch`. 이어서 한 번도 안 읽은 사진(2026-10-10 이전 크롤분, 사본 기준 약
  1,050장)을 나눠 읽는다 — `pnpm --filter friendly read:naver-menu-boards --limit=50` 을 되풀이(장당 약 4초, 읽은 것은 건너뛴다.
  ollama 한도를 식단·사주와 같이 쓰므로 한 번에 다 돌리지 않는다).
- **같이 먹은 것 묻기(2026-12-22)** — 마이그레이션 `20261222180000_meal_no_extras`(`meal_entries` 에 빈 열 하나를 더하는 추가형)가
  있어 **`./deploy.sh 4`**. 서버 중단은 필요 없다(N). 적재·백필 없음 — 예전 기록은 '답하지 않음'으로 남고, 웹만 먼저 올라가면 묻는 줄이
  나오지 않을 뿐 기록은 그대로 된다.
- **통계 횟수·두 기준·기록상 기준 안·치킨무(2026-12-25)** — 마이그레이션 없음. 서버·웹을 함께 올린다(`./deploy.sh 4` — 묶음 카드가
  새 필드 `mainMeals`·`sideMeals` 를 읽어, 웹만 먼저 올라가면 머리가 비어 보인다). 막대·자주 먹은 음식·많이 준 음식의 횟수가 끼니
  단위로 바뀌는 것은 배포만으로 된다. 배포 뒤 `pnpm --filter friendly load:food-catalog --source=curated` 를 한 번 — 치킨무를
  김치·절임·채소로 바로잡는다(바로잡기가 열로 는다, 영양 값은 그대로. 로컬 사본: 바로잡기 갱신 10). `SELECT dishType, mainIngredient
  FROM food_items WHERE name='치킨무'` 가 `kimchi|vegetable` 이면 된 것이다. 이미 적은 기록(운영 1건 — 2026-11-03 저녁)은 저장된 분류라
  그대로다.
- **식약처 가공식품 제품 값(2026-12-27)** — 마이그레이션 `20261227120000_mfds_foods`(새 표 하나를 더하는 추가형)라 `./deploy.sh 4`.
  배포 뒤 제품 표를 채운다: `pnpm --filter friendly fetch:mfds-foods --max-minutes=25`(data.go.kr 15127578 을 500행씩 약 707번 —
  10~40분, 다 못 받고 끝나면 다시 돌리면 이어 받는다. 하루 10,000번 한도) → `pnpm --filter friendly load:mfds-foods`(서버가 켜져 있어도
  된다 — 섀도 표 교체, 식단 저장은 10분 안에 새 값을 본다). 표가 비어 있으면 그 단계만 건너뛰어 식단 저장은 예전 그대로다. 이미 적은
  기록 중 제품 값이 붙는 것만 다시 계산하려면 `pnpm --filter friendly backfill:meal-nutrition --products --dry-run` 으로 본 뒤 빼고 다시.
  키는 `DATA_GO_KR_API_KEY`(같은 계정에서 15127578 활용신청 — 2026-12-27 확인). 받은 쪽 파일은 `data/open/food/mfds-api/`(git 밖).
  같은 날 포장 제품 종류(호빵·컵라면·그래놀라 대표값, 삼각김밥·아이스크림 한 개 무게)도 더해 배포 뒤 `pnpm --filter friendly
  load:food-catalog --source=curated` 를 한 번 — 새 이름 3개가 카탈로그에 들어간다(1인분 무게는 코드 어휘라 배포만으로 된다). 이미 적은
  기록은 저장된 값이라 그대로다 — 바로잡으려면 `backfill:meal-nutrition --refresh --name=삼각김밥,호빵,아이스크림,컵라면,그래놀라 --dry-run` 으로 본 뒤.
- **건강식단 스토리(2026-11-09)** — 마이그레이션·적재 없음. 원고·사진은 git(`apps/friendly/content/meal-stories/`)으로 올라가고
  서버가 몇 초마다 다시 읽는다(`MEAL_STORY_DIR` 로 폴더를 바꿀 수 있다 — 기본은 friendly 작업 폴더의 `content/meal-stories`).
  `build:meal-stories`(재료 값·사진 만들기)는 원본 CSV 가 있는 작업 컴퓨터에서만 돌리고 결과(`foods.json`·`images/`)를 커밋한다
  — 운영에서 돌릴 일은 없다. 공유 미리보기는 아래 nginx `location ^~ /meal/stories` 가 있어야 산다. 초안(`status: draft`)은
  관리자에게만 보인다. 만드는 절차는 [meal-story-authoring.md](meal-story-authoring.md).
- `--classify` 단계는 chat 모델이 설정돼 있을 때만 돈다(없으면 조용히 건너뛴다).
- 외식 어휘는 **그 서버의 식당·리뷰 데이터**에서 나오므로 서버마다 종수가 다르다. 정상이다.

## pm2 기동

루트의 `ecosystem.config.cjs`:

```js
module.exports = {
  apps: [
    {
      name: 'friendly',
      cwd: './apps/friendly',
      script: 'dist/server.js',
      node_args: '--env-file=.env',
      instances: 1,            // SQLite 라 단일 인스턴스 고정
      exec_mode: 'fork',       // cluster 금지 (SQLite 락 충돌)
      max_memory_restart: '500M',
      // UV_THREADPOOL_SIZE — 아래 "libuv 스레드풀" 참고(기본 4).
      env: { NODE_ENV: 'production', UV_THREADPOOL_SIZE: '8' },
      out_file: '/var/log/niney/out.log',
      error_file: '/var/log/niney/err.log',
      time: true,
    },
  ],
};
```

```bash
sudo mkdir -p /var/log/niney && sudo chown $USER:$USER /var/log/niney
pm2 start ecosystem.config.cjs
pm2 save
pm2 startup     # 출력된 sudo 명령 실행 → 부팅 자동 기동
```

### 실제 운영 값과 메모리 상한 (2026-10-05 확인)

- 운영 서버의 실제 로그는 위 예시와 다르게 `/home/samplepcb/niney-life-pickr-v2/log/out-3.log`·`err-3.log`
  (끝 숫자는 pm2 id)다. 확인은 `pm2 describe friendly | grep -E "out log path|error log path"`.
- 실제 `max_memory_restart` 는 **1500M** 이다(위 예시의 500M 아님). 2026-09-13~10-04 에 이 상한 초과로 90회 재시작됐고
  주범은 공개 맛집 목록·상세의 요청당 전량 로드였다(`docs/PLAN-perf-2.md`). 성능 2차 배포 뒤 `pm2 ls` 의 mem·재시작 수(↺)를
  며칠 보고 상한을 정한다 — 지금 올리면 원인을 가린다.
- **로그 로테이션**: pm2 기본은 로그를 무한히 키운다(운영에 5개월치가 쌓여 있었다). 한 번만 설정:

  ```bash
  pm2 install pm2-logrotate
  pm2 set pm2-logrotate:max_size 50M
  pm2 set pm2-logrotate:retain 30
  pm2 set pm2-logrotate:compress true
  ```

- **메모리 관측**(성능 2차부터): 서버가 10분마다 `{"msg":"mem","rss":…,"heap":…,"ext":…}`(MB) 를 info 로 남긴다.
  재시작 직전 추이를 `grep '"msg":"mem"' out-*.log` 로 본다. 코드 수정 뒤에도 RSS 가 시간에 비례해 오르기만 하면(힙은 평평)
  sharp·resvg 같은 네이티브 메모리의 glibc 단편화를 의심하고, ecosystem 의 `env` 에 `MALLOC_ARENA_MAX: '2'` 를 넣어
  하루 이상 비교한다(되돌리기 쉬움). 개발기(Windows)에서는 재현되지 않는다.
- **요청 로그 형식**(성능 2차부터): 요청마다 2줄(`incoming request`/`request completed`, IP·쿼리 포함)을 쓰지 않고 완료 1줄
  `{"msg":"req","m":"GET","route":"/api/v1/...","status":200,"ms":12}`(라우트 패턴, IP·쿼리 없음)만 남긴다. 500ms 이상은
  `"msg":"slow request"`(warn) 로 실제 URL(토큰 가림)까지 남긴다. 경로별 지연은 `route` 로 바로 묶어 볼 수 있다.
- **libuv 스레드풀**(`UV_THREADPOOL_SIZE`, 2026-11 추가): Node 의 스레드풀은 기본 4개이고, sharp(썸네일·식단 사진·영수증·메뉴판)와
  비동기 fs·바깥 API 호출의 DNS 조회가 같이 쓴다. 사진 처리가 몇 건 겹치면 썸네일 캐시 히트의 `fs.stat` 같은 짧은 작업이 줄을 서
  수백 ms~1초를 기다렸다(PLAN-perf-2-findings G-1, 동시 미스 16건에 최대 782ms). ecosystem 의 `env` 에
  `UV_THREADPOOL_SIZE: '8'` 을 넣고 **ecosystem 파일을 지정해** 다시 띄운 뒤 저장한다(리포 루트에서
  `pm2 restart ecosystem.config.cjs --only friendly --update-env && pm2 save`). 이름으로 `pm2 restart friendly --update-env` 하면
  pm2 가 파일을 다시 읽지 않고 지금 셸의 환경만 합쳐 새 값이 들어가지 않는다. 값은 프로세스가 뜰 때 읽으므로 확인은
  `cat /proc/$(pm2 pid friendly)/environ | tr '\0' '\n' | grep UV_THREADPOOL_SIZE` — deploy.sh 의 `pm2 reload friendly --update-env`
  뒤에도 남아 있는지 첫 배포 뒤 한 번 더 본다. 운영은 4코어라 CPU 를 쓰는 작업이 더 빨라지지는 않고, 짧은 fs·DNS 작업이 사진 처리
  뒤에 줄 서지 않게 하는 용도다. Node 24 에서는 `.env`(`node_args: '--env-file=.env'`)에 넣어도 적용되는 것을 확인했다
  (8건 동시 작업 소요 1건 대비 2.9배 → 1.2~1.7배) — 운영 Node 버전에서 확실하지 않으면 ecosystem `env` 쪽이 안전하다.

## Nginx + HTTPS

같은 도메인에서 웹/API 모두 서비스 (`ninelife.kr` 예시).
설정 파일: `/etc/nginx/sites-available/niney_life_pickr_v2_projects` → `sites-enabled` 에 심볼릭 링크.

```bash
chmod o+x /home/samplepcb /home/samplepcb/niney-life-pickr-v2
chmod -R o+rX /home/samplepcb/niney-life-pickr-v2/apps/web/dist
sudo certbot --nginx -d ninelife.kr
```

`location /api/` 의 `proxy_pass` 끝 슬래시 **없이** 작성 — 백엔드 라우트가 `/api/` prefix 포함이라 prefix 보존해야 함.

```nginx
location /api/ {
    proxy_pass http://127.0.0.1:3000;   # 끝 슬래시 X
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
    proxy_read_timeout 86400s;
    proxy_send_timeout 86400s;
    proxy_buffering off;
}
```

### 정산 공유 링크 OG 미리보기 (SSR-lite)

웹은 순수 SPA 라 카카오톡·텔레그램 크롤러(JS 미실행)가 공유 링크를 긁으면 OG
태그가 비어 미리보기가 안 뜬다. 공유 경로만 Fastify 로 보내 `index.html` 의
`<head>` 에 OG 메타(식당명·총액·인원수)를 주입해 내려준다.

**반드시 `^~` 를 붙인다.** 정산 카드 이미지 라우트는 `/share/settlements/<token>/
image.png` 처럼 `.png` 로 끝나는데, nginx 는 **정규식 location 이 일반 prefix 보다
우선**한다. 정적 캐싱용 `location ~* \.(png|...)$` 가 있으면 이 이미지 요청을
가로채 `root`(web/dist)에서 파일을 찾다 없으니 404 가 된다(개발은 Vite proxy 라
정상 → "dev OK / prod 404" 의 전형 원인). `^~` 는 "이 prefix 가 최장 매칭이면
정규식 검사를 건너뛴다"는 의미라, prefix 가 `.png` 정규식을 이긴다.

```nginx
# 정식 공유 경로 + 별칭(/s/). 끝 슬래시 X — Fastify 가 경로 그대로 받는다.
# ^~ 필수: /share/settlements/<token>/image.png 가 .png 정규식 location 에
# 가로채이지 않도록 prefix 우선권을 준다.
location ^~ /share/settlements/ {
    proxy_pass http://127.0.0.1:3000;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $http_cf_connecting_ip;   # Cloudflare 실제 방문자 IP
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto https;            # Flexible SSL: 공개는 항상 https
}
location ^~ /s/ {
    proxy_pass http://127.0.0.1:3000;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $http_cf_connecting_ip;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto https;
}
# 사주(G) 공유 링크 OG. PNG는 기존 /api 프록시를 사용한다.
location ^~ /saju-g/s/ {
    proxy_pass http://127.0.0.1:3000;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $http_cf_connecting_ip;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto https;
}

# 타로 공유 링크(/tarot/s/<token>) OG + 공유 이미지(/tarot/s/<token>/image.png?format=og|story).
# 이미지가 .png 라 정산과 같은 이유로 ^~ 필수. 없으면 SPA 는 동작하고 OG·이미지만 404.
location ^~ /tarot/s/ {
    proxy_pass http://127.0.0.1:3000;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $http_cf_connecting_ip;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto https;
}
# 사주(C) 공유 링크(/saju-c/s/<token>) OG + 공유 이미지(/saju-c/s/<token>/image.png?format=og|story) — 타로와 동일.
location ^~ /saju-c/s/ {
    proxy_pass http://127.0.0.1:3000;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $http_cf_connecting_ip;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto https;
}
# 사주(C) 이미지(apps/web/dist/saju-c/images/*.webp) — 타로 카드와 같은 7일 캐시·진짜 404.
location ^~ /saju-c/images/ {
    expires 7d;
    add_header Cache-Control "public, max-age=604800";
    try_files $uri =404;
}
# 타로 카드 이미지(apps/web/dist/tarot/cards/*.webp) — 아래 1년 immutable 규칙엔 webp 가 없다.
# 카드를 같은 파일명으로 다시 생성해 교체할 수 있어 7일 캐시. 없는 카드는 index.html 폴백 대신
# 진짜 404 로 떨어져야 웹이 대체 카드(이름 박스)를 그린다.
location ^~ /tarot/cards/ {
    expires 7d;
    add_header Cache-Control "public, max-age=604800";
    try_files $uri =404;
}
```

### SPA 폴백과 `/tarot`·`/saju-c` 디렉터리 충돌 (필수)

웹 dist 에 `tarot/cards/`·`saju-c/images/` 가 생기면서 `/tarot`·`/saju-c` 가 **실제 디렉터리**가 됐다. SPA 폴백이
`try_files $uri $uri/ /index.html;` 이면 `/tarot` 요청이 `$uri/`(디렉터리)에 먼저 걸려
`301 → /tarot/` 로 보내고, 거기엔 index 가 없어 **403** 이 난다(2026-09-05 운영 실측 —
직접 진입·새로고침만 깨지고 SPA 내부 이동은 멀쩡해서 눈에 늦게 띈다). SPA 는 디렉터리
인덱스가 필요 없으니 `$uri/` 를 뺀다.

```nginx
location / {
    try_files $uri /index.html;
}
```

덧붙여 nginx 가 만드는 301 이 `http://ninelife.kr/...` 절대 주소로 나가고 있다(TLS 종료
뒤라 스킴이 http 로 보임 → 다시 https 로 한 번 더 튐). server 블록에 `absolute_redirect off;`
를 두면 상대 경로로 나간다.

```nginx
# 그룹 투표 공유 링크(/vote/<token>) OG — friendly 가 head 메타를 주입한다.
# 이 규칙이 없어도 nginx 가 정적 index.html 을 서빙해 SPA(투표)는 정상 동작하고
# 카카오톡 등 미리보기(OG)만 빠진다. PNG 라우트는 없어 정규식 충돌 걱정은 없지만
# 관례대로 ^~ 유지.
location ^~ /vote/ {
    proxy_pass http://127.0.0.1:3000;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $http_cf_connecting_ip;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto https;
}
# 건강식단 스토리(/meal/stories, /meal/stories/<slug>, …/recipe) OG — friendly 가 제목·요약·표지를 head 에 넣는다
# (2026-11-09). 없어도 SPA 는 정적 index.html 로 뜨고 미리보기만 기본값. 사진은 /api/v1/meal-stories/<slug>/images/
# 라 기존 /api 프록시를 탄다. /meal 아래 다른 화면(로그인 식단)은 그대로 정적 index.html.
location ^~ /meal/stories {
    proxy_pass http://127.0.0.1:3000;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $http_cf_connecting_ip;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto https;
}
```

- **Cloudflare 캐시**: `.png` 라 Cloudflare 가 엣지 캐시한다 — 잘못된 404 가 한 번
  캐시되면 nginx 를 고쳐도 한동안(관측상 max-age 14400s ≈ 4h) 404 가 보인다. nginx
  수정 후 Cloudflare 에서 해당 URL 을 **Purge** 해야 즉시 반영된다. 성공 응답은
  origin `cache-control: public, max-age=300` 을 따라 5분 엣지 캐시(편집 시 최대
  5분 지연 — OG 는 어차피 카카오가 더 길게 캐시).

- friendly 가 빌드된 웹 `index.html` 을 읽어 주입한다. 기본 경로는 산출물 기준
  자동 탐색(`apps/web/dist/index.html`). 위치가 다르면 `.env` 에 `WEB_INDEX_PATH`.
- **정산표 이미지(동적 og:image)**: 살아있는 공유 링크의 `og:image` 는
  `/share/settlements/<token>/image.png`(별칭 `/s/<token>/image.png`) 로 — friendly
  가 satori+resvg 로 정산표 매트릭스(행=참여자, 열=차수·카테고리·소계·총계) PNG 를
  즉석 렌더한다. 화면의 SettlementBreakdownTable 과 동일한 표다. 링크만 붙여도
  카카오톡 미리보기에 정산표가 뜨고, 웹/앱 공유 시트의 "정산표 이미지로 공유"
  버튼도 같은 라우트를 쓴다. 만료/없는 토큰이면 404 → 크롤러는 아래 기본
  이미지로 폴백. nginx 의 `location /share/settlements/`·`/s/` prefix 가 그대로
  커버하므로 추가 설정 불필요.
  - 한글 렌더용 폰트 `apps/friendly/assets/fonts/IBMPlexSansKR-{Regular,Bold}.ttf`
    가 레포에 포함(커밋됨) — git pull 만으로 배포된다. 별도 설치 불필요.
  - 공유 이미지(사주·사주(G)·타로) 글 속 한자는 Plex 에 없어 `apps/friendly/assets/fonts/NotoSansKR-Hanja-Regular.otf`
    (Noto Sans CJK KR 의 한자 8,651자 서브셋, OFL, 커밋됨)로 그린다 — 한자가 든 카드를 그릴 때만 불러온다.
    사주 인장 27자는 명조 이미지 `apps/friendly/assets/saju-glyphs/*.png`(개발 머신에서
    `pnpm --filter friendly build:saju-glyphs` 로 생성, 커밋됨). 운영 서버에 CJK 폰트 설치는 불필요.
  - 카드에는 참가자 이름이 들어간다. 공유 페이지를 열면 어차피 같은 명단이
    보이고 링크는 ≤30일 만료라 노출 범위는 동일. 더 보수적으로 가려면
    share-preview 의 og.image 를 `OG_IMAGE_PATH` 기본 이미지로 되돌리면 된다.
- OG 기본 이미지(폴백)는 `apps/web/public/og-default.png` → 빌드 시 `dist/og-default.png`
  → `https://ninelife.kr/og-default.png`. 현재는 앱 아이콘 임시본 — 정식 배너
  (1200×630 권장)로 교체 권장. 경로 변경은 `OG_IMAGE_PATH`.
- **카카오 캐시**: 한 번 긁으면 며칠 캐시. 수정 후 갱신은 카카오 OG 캐시 초기화
  도구(`developers.kakao.com/tool/clear/og`). 텔레그램은 `@WebpageBot`.
- `index.html` 은 프로세스 메모리에 1회 캐시되므로 재배포 후 `pm2 reload friendly`
  필수(reload 시 캐시도 비워짐).

## 재배포 (매번)

```bash
cd /home/samplepcb/niney-life-pickr-v2
git pull --ff-only
pnpm install --frozen-lockfile
pnpm --filter friendly db:generate
pnpm --filter friendly exec prisma migrate deploy
pnpm --filter friendly db:analyze     # 플래너 통계 — 대량 적재·스키마 변경 뒤(테이블별 짧은 쓰기 락)
pnpm --filter friendly build
pm2 reload friendly --update-env
pm2 save
```

`deploy.sh` 는 적재 단계 뒤 `analyze_db` 로 같은 일을 한다. 통계(sqlite_stat1)가 없으면 SQLite 가 값이 하나뿐인 인덱스
(예: 집값 kind)를 골라 지도·집계 쿼리가 10~30배 느려진다. 이후 갱신은 서버가 매일 04:30 `PRAGMA optimize` 로 한다.

웹은 `bash ops/web-assets-keep.sh save` → `pnpm --filter web build` → `bash ops/web-assets-keep.sh restore` → `chmod -R o+rX apps/web/dist` 순서로 다시 빌드한다(deploy.sh 의 build_web 과 같다) — 빌드가 dist 를 비워도 배포 전에 열어 둔 탭이 받으러 오는 옛 해시 조각을 `apps/web/.assets-archive/` 에서 14일 되돌려 둔다(2026-12-27).

### DB 연결 설정

`plugins/prisma.ts` 가 `DATABASE_URL` 에 `socket_timeout=30`·`connection_limit=12` 를 덧붙인다(이미 있으면 그대로).
SQLite PRAGMA 는 실행한 연결에만 걸리므로 busy_timeout 을 PRAGMA 로 주면 풀의 첫 연결만 30초를 기다리고 나머지는 5초에
`database is locked` 로 실패했다. 쓰기 트랜잭션은 DB 전체 쓰기 락이라 본문에서 외부 호출·긴 계산을 하지 않는다.

같은 곳에서 Prisma 엔진 스레드를 16개로 늘린다(`TOKIO_WORKER_THREADS`, 이미 있으면 그대로). 기본은 코어 수(운영 4)인데 잠금을
기다리는 쿼리가 스레드를 붙잡아, 쓰기 여럿과 여러 단계 트랜잭션이 겹치면 읽기까지 30초씩 멈췄다(2026-12-23 97초). 확인:
`P=$(pgrep -f friendly/dist/server.js); cat /proc/$P/task/*/comm | grep -c tokio` → 16.

### Cloudflare·nginx (성능 2차 권장)

- **공개 JSON 캐시**: 공개 맛집 목록·랭킹(30초)·상세류(60초)·여행·집값 상태 등 사용자 무관 GET 은 `Cache-Control: public`
  을 단다. Cloudflare 는 JSON 을 기본으로 캐시하지 않으므로 엣지까지 쓰려면 `/api/v1/restaurants/public*`·`/api/v1/restaurants/ranking`
  등에 Cache Rule(“Eligible for cache”, 원본 헤더 존중)을 추가한다.
- **실제 클라이언트 IP**: 레이트리밋 키는 `CF-Connecting-IP`(없으면 XFF)를 믿는다. 원본(nginx)에 Cloudflare 를 거치지 않고
  직접 붙을 수 있으면 헤더를 위조해 IP 한도를 우회할 수 있다. 80/443 을 Cloudflare IP 대역으로만 허용하거나, nginx 에서
  `set_real_ip_from <Cloudflare 대역>; real_ip_header CF-Connecting-IP;` 로 `$remote_addr` 를 확정한 뒤
  `proxy_set_header CF-Connecting-IP $remote_addr;` 로 덮어쓴다.

## SQLite 백업

```bash
# crontab -e
0 4 * * * sqlite3 /home/samplepcb/niney-life-pickr-v2/apps/friendly/data/prod.db ".backup '/var/backups/niney/prod-$(date +\%F).db'"
```

## 사용자 업로드 파일 (식단 사진·영수증)

`apps/friendly/data/` 아래에 사용자 업로드가 쌓인다 — DB 백업만으로는 복구되지 않으니 같이 챙긴다.

| 경로 | 내용 | 정리 |
|---|---|---|
| `data/meal-photos/<userId>/<token>.jpg` (+`_t.jpg` 썸네일) | 식단 사진(원본 1600px/썸네일 320px) | 기록 삭제 시 unlink, 기록에 안 붙은 업로드는 **매일 04:30 자동 정리**(24h TTL) |
| `data/receipts/<token>.jpg` | 정산 영수증 | 자동 정리 없음(누적) |
| `data/meal-recognition-debug/`, `data/extraction-debug/` | 인식 측정 덤프 | `MEAL_RECOGNITION_DEBUG=1` / `EXTRACTION_DEBUG=1` 일 때만 생성 — 운영에선 끈 채로 둔다 |

```bash
# 사진까지 포함한 주간 백업 예시
0 5 * * 0 tar czf /var/backups/niney/meal-photos-$(date +\%F).tgz -C /home/samplepcb/niney-life-pickr-v2/apps/friendly/data meal-photos
du -sh apps/friendly/data/*                 # 디스크 사용량 점검
```

## 여행로그 원본·사진 (AI 허브 71780 제주·도서 + 71779 서부권 + 71778 동부권 + 71581 수도권 — 관리자 allowlist)

여행로그 파생표(`data/open/tour/<export>/*.jsonl.gz`)와 썸네일(`thumbs/s`)은 git 밖이라 **rsync 로 올린다**. 원본은 AI 허브
이용조건상 재배포·국외 반출 금지 — 서버는 국내에 있어야 하고 공개 API 는 집계만 낸다(`docs/PLAN-tour-log.md`). 데이터셋이 넷이라
`--dataset` 으로 각각 적재한다(그 세트 행만 교체, 다른 세트는 그대로). 제주 export 는 `lp-2023`, 서부권 `lp-west-2023`, 동부권
`lp-east-2023`, 수도권 `lp-capital-2023`(세트 목록·폴더명은 utils `TOUR_DATASETS`).

```bash
# 로컬(tour-c 에서 npm run data:export -- --thumbs s 로 만든 폴더) → 운영. 다른 권역은 tour-c-west/east/capital 에서 TOUR_DATA_ROOT 로 실행.
rsync -av --delete data/open/tour/lp-2023/         samplepcb@<host>:/home/samplepcb/niney-life-pickr-v2/data/open/tour/lp-2023/
rsync -av --delete data/open/tour/lp-west-2023/    samplepcb@<host>:/home/samplepcb/niney-life-pickr-v2/data/open/tour/lp-west-2023/
rsync -av --delete data/open/tour/lp-east-2023/    samplepcb@<host>:/home/samplepcb/niney-life-pickr-v2/data/open/tour/lp-east-2023/
rsync -av --delete data/open/tour/lp-capital-2023/ samplepcb@<host>:/home/samplepcb/niney-life-pickr-v2/data/open/tour/lp-capital-2023/
pnpm --filter friendly load:tour --dataset jeju --dry-run   # manifest sha256 대조·정규화 리포트만 — FTP 로 올렸으면 여기서 깨짐을 잡는다
pnpm --filter friendly load:tour --dataset jeju             # 제주 세트 행만 교체(약 1~2분, 서버 중단 불필요)
pnpm --filter friendly load:tour --dataset west             # 서부권 세트 행만 교체(약 1분). 경로 인자는 절대경로로(--filter 는 apps/friendly 기준)
pnpm --filter friendly load:tour --dataset east             # 동부권 세트 행만 교체(약 1분)
pnpm --filter friendly load:tour --dataset capital          # 수도권 세트 행만 교체(약 1분)
pnpm --filter friendly match:restaurant-tour                # 세트 다 적재한 뒤 한 번 — 수도권부터 운영 맛집(서울)과 실제로 맞는다. 먼저 --dry-run 으로 매칭률 확인
pnpm --filter friendly status:life-map   # ... tour=50271 tour_jeju=15679 tour_west=11516 tour_east=12531 tour_capital=10545 tour_matched=N ...
```

`--dataset` 이 맞는지 적재기가 여행 표의 제주 방문 비율로 검사한다(제주는 절반 이상, 다른 권역은 1할 미만 — 틀리면 중단). API 배포
(케이스 1·2·4)는 `tour_<세트>` 가 0 이고 그 폴더에 `manifest.json` 이 있으면 자동으로 세트별 적재 후 매칭을 한 번 돌린다(세트 목록은
`deploy.sh` 의 "키|폴더|이름" 루프) — 폴더를 배포 뒤에 올렸다면 직접 실행한다(`TOUR_WEST_EXPORT_DIR`·`TOUR_EAST_EXPORT_DIR`·
`TOUR_CAPITAL_EXPORT_DIR` 로 폴더 위치를 바꿀 수 있다). `./deploy.sh 6` 은 force 모드라 CCTV·화장실·병의원·상가까지 전부 다시 적재하므로
여행로그만 넣을 땐 쓰지 않는다. 한 세트만 폐기하려면 `unload:tour --yes --dataset capital`.

| 항목 | 설정 |
|---|---|
| 원본 열람 허용 계정 | `.env` `TOUR_RAW_USER_IDS=<본인 이메일 또는 user id>`(쉼표 구분) — AI 허브에서 데이터를 승인받은 본인만. 비우면 `/admin/tour/places/*`·`trips/*`·`photos/*` 전부 404. 바꾼 뒤 `pm2 restart friendly`(env 는 기동 시 읽음) |
| 썸네일 폴더 | `TOUR_THUMBS_DIR`(제주, 비우면 `data/open/tour/lp-2023/thumbs`) · `TOUR_THUMBS_DIR_WEST`(서부권, 비우면 `lp-west-2023/thumbs`) · `TOUR_THUMBS_DIR_EAST`(동부권, 비우면 `lp-east-2023/thumbs`) · `TOUR_THUMBS_DIR_CAPITAL`(수도권, 비우면 `lp-capital-2023/thumbs`). cwd 기준 `apps/friendly` 또는 리포 루트 |
| 폐업 조회 | `DATA_GO_KR_API_KEY` 에 **15081808** 활용신청 후 어드민 `/admin/tour` "폐업 조회 실행"(100건/콜) 또는 `check:tour-biz` |
| 접근 경로 | 원본 응답은 `private, no-store`·`noindex`. 관리자 원본 화면은 Cloudflare 프록시를 **거치지 않는** 경로(DNS 전용 서브도메인 또는 `ssh -L 3000:127.0.0.1:3000`)로 여는 것을 권장 — 원문이 해외 프록시 장비를 지나지 않게 |
| 환수·폐기 | `pnpm --filter friendly unload:tour --yes`(전부) 또는 `--yes --dataset west|east|capital`(한 세트) + `rm -rf data/open/tour/<export>` |

## 점검 명령

```bash
pm2 status
pm2 logs friendly --lines 50
ls apps/friendly/data/                      # prod.db, prod.db-wal, prod.db-shm 있으면 WAL 정상
curl -I https://<domain>/api/v1/health      # 헬스 라우트 있다면
```

## 리뷰 군집화 (Python 배치 계산기)

리뷰 군집화(분석 탭 "리뷰 주제")는 저장된 임베딩을 **Python**(UMAP→HDBSCAN→c-TF-IDF)으로
계산한다. Node 단일 인스턴스라 호스트에 python3 + 패키지가 필요(임베딩 endpoint 요구와 동급).
**미설치여도 서버는 정상** — 군집화만 graceful skip 되고 분석 탭 섹션이 안 뜰 뿐. 연구·알고리즘
배경은 `apps/friendly/research/review-clustering/README.md`.

### 최초 1회 설치

```bash
# python3 (대부분 기본 설치). venv 권장 — base 오염 방지.
python3 -m venv /home/samplepcb/cluster-venv
/home/samplepcb/cluster-venv/bin/pip install -r apps/friendly/scripts/requirements-cluster.txt
# 의존성: numpy, scikit-learn, umap-learn, hdbscan (torch 불필요 — bertopic 패키지 안 씀)
```

`.env` 에 venv 의 python 경로 지정(미지정 시 PATH 의 `python3`):

```env
CLUSTER_PYTHON_BIN=/home/samplepcb/cluster-venv/bin/python
# 자동 군집화(요약 종료 훅) on/off. 기본 on.
CLUSTER_AUTO_ENABLED=true
# (선택) 자동 재군집 게이트·파라미터 — 기본값으로 충분.
# CLUSTER_GATE_PCT=0.2   CLUSTER_GATE_MIN=20   CLUSTER_MIN_SIZE=8   CLUSTER_ASPECT_WEIGHT=0.5
```

### 검증 (배포 후)

```bash
pnpm --filter friendly probe:cluster-health   # numpy/sklearn/umap/hdbscan 도달 확인
```

### 운영 흐름

- **스키마**: 군집 테이블은 일반 마이그레이션에 포함 — 재배포의 `migrate deploy` 가 처리(별도 작업 없음).
- **임베딩 선행**: 군집화는 enrich(임베딩)된 리뷰가 있어야 한다 — review-search 의 임베딩 endpoint 설정이
  먼저 되어 있어야 함(해당 README 참고).
- **자동**: 새로 크롤·요약된 식당은 요약 종료 후 **조건부 자동 군집화**(첫 군집이거나 리뷰가 충분히 늘었을 때만).
- **수동 백필**: 기존 식당은 어드민 `/admin/review-search` 하단 **"식당별 군집 상태"** 에서 enrich 후
  식당별 "군집화" / "미군집 일괄" 로 채운다.

## 주의

- **cluster 모드 금지** — SQLite 다중 프로세스 쓰기 시 `SQLITE_BUSY` 다발 (PM2 cluster 모드 — 리뷰 군집화와 무관)
- 빌드는 **서버에서 직접** — `sharp`, `@prisma/client` 같은 native 의존성이 OS별로 다름
- `.env` 변경 후 반드시 `pm2 reload friendly --update-env`
- Playwright 버전 올라가면 `playwright install chromium` 다시 실행
- 리뷰 군집화는 python3 + 패키지 필요(위 섹션) — 미설치 시 군집만 skip(서버는 정상)
