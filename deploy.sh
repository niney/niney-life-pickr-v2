#!/usr/bin/env bash
#
# niney-life-pickr-v2 배포 스크립트 (운영 서버 전용)
# 사용: cd /home/samplepcb/niney-life-pickr-v2 && ./deploy.sh
#       ./deploy.sh 4        # 번호 바로 지정도 가능
#
# 케이스
#   1) API(friendly)만          — DB 스키마 변경 없음
#   2) API + DB 마이그레이션
#   3) 웹(apps/web)만
#   4) 웹 + API + DB (풀 재배포)
#   5) .env만
#   6) 일상지도 데이터 적재/갱신 — data/open/ 의 CSV + 저장소 지오코딩 캐시
#   7) 음식 카탈로그 적재/갱신 — data/open/food/ 의 배포본 + 레시피 API(코드 배포 없음)
#   8) 집값 데이터 적재/갱신   — data/open/housing/ 의 단지 CSV + 실거래 API(HOUSING_MONTHS 로 개월 지정)
#   9) 주차 데이터 적재/갱신   — 표준데이터·서울 공영주차장·교통안전공단·전기차 충전소 API
#  10) 등산 데이터 적재/갱신   — data/open/hiking/ 의 GPX zip + 산림청·등산트레킹·산행안전지도 API + 지형 고도 타일
#
# 일상지도(전국 CCTV·공중화장실) 데이터는 API 케이스(1,2,4)마다 자동 점검한다:
#   - 테이블이 비어 있으면 첫 적재(CSV 가 data/open/ 에 있을 때), 지오코딩 캐시 압축본이
#     이번 pull 로 바뀌었으면 가져오기 + 화장실 재적재(--offline, 업스트림 호출 0건).
#   - CSV 를 새로 올려 통째로 갱신하려면 6번.
#
# 집값(아파트 실거래가) 데이터도 API 케이스마다 점검한다:
#   - 단지 마스터가 비어 있으면 첫 적재(data/open/housing/reb-complexes.csv + 저장소 지오코딩 캐시,
#     --offline 이라 호출 0건), 거래가 비어 있으면 최근 HOUSING_MONTHS(기본 3)개월만 첫 수집
#     (전국 252 시군구 × 개월 × 매매/전월세 ≈ 개월당 ~500콜, 키 DATA_GO_KR_API_KEY).
#   - 백필·재수집은 8번: `HOUSING_MONTHS=24 ./deploy.sh 8` (개발계정 일 10,000콜 — 이틀에 나눠도 된다,
#     장부가 있어 다시 실행하면 이어서 받는다). 월 자동 갱신은 .env HOUSING_REFRESH_CRON.
#
# 음식 카탈로그(식단 관리)도 같은 방식으로 점검한다:
#   - 카탈로그가 비어 있고 data/open/food/ 에 배포본이 있으면 첫 적재(+LLM 분류·영양 보강).
#   - 배포본을 새로 올려 다시 적재하려면 7번. 카탈로그가 비면 자동완성·영양·추천 후보가 전부
#     빈 채로 돌아가므로(오류는 안 난다) 배포 후 종수를 꼭 확인한다.
#
# 마이그레이션이 포함된 케이스(2,4)는 "서버 중단 여부"를 물어본다.
#   - 추가형 마이그레이션(ADD COLUMN 등) → 중단 불필요(N)
#   - 파괴적 마이그레이션(DROP/NOT NULL/타입변경) → 중단 권장(y)

set -euo pipefail

ROOT="/home/samplepcb/niney-life-pickr-v2"
WEB_DIST="$ROOT/apps/web/dist"

# 일상지도 원천 CSV 는 git 밖(data/open/ 에 직접 업로드), 화장실 지오코딩 캐시는 저장소 압축본.
# 정리 규약(data/open/life/*.csv — docs/data-sources.md)을 먼저 보고, 없으면 localdata.go.kr 에서
# 내려받은 원래 파일명도 찾는다. 이미 서버에 올려둔 파일을 깨지 않기 위한 폴백이다.
# 경로는 환경변수 LIFE_CCTV_CSV / LIFE_TOILET_CSV 로 덮어쓸 수 있다.
LIFE_DATA_DIR="${LIFE_DATA_DIR:-$ROOT/data/open}"
first_existing() { local p; for p in "$@"; do [[ -f "$p" ]] && { printf '%s' "$p"; return 0; }; done; printf '%s' "$1"; }
LIFE_CCTV_CSV="${LIFE_CCTV_CSV:-$(first_existing "$LIFE_DATA_DIR/life/cctv.csv" "$LIFE_DATA_DIR/CCTV정보.csv")}"
LIFE_TOILET_CSV="${LIFE_TOILET_CSV:-$(first_existing "$LIFE_DATA_DIR/life/toilet.csv" "$LIFE_DATA_DIR/공중화장실정보.csv")}"
LIFE_GEOCODE_GZ="apps/friendly/src/modules/life-map/data/life-geocode-cache.json.gz"
# 상가(상권)정보 분기 zip(data.go.kr 15083033) — data/open/store/store-YYYYMM.zip 중 최신(없으면 빈 문자열).
# 주의: `ls … | tail` 은 파일이 없으면 pipefail 로 2 를 돌려 set -e 가 메뉴 전에 스크립트를 조용히 죽인다(2026-09-12 운영 재현).
# K-apt 탐지(kapt_latest_xlsx)와 같이 항상 0 으로 끝나는 글롭 루프로 고른다.
store_latest_zip() {
  local f latest=""
  for f in "$LIFE_DATA_DIR"/store/store-*.zip; do [[ -f "$f" ]] && latest="$f"; done   # 사전순 → YYYYMM 최신
  printf '%s' "$latest"
}
LIFE_STORE_ZIP="${LIFE_STORE_ZIP:-$(store_latest_zip)}"
# 여행로그(AI 허브 71780) — tour-c 가 내보낸 폴더(manifest.json + *.jsonl.gz + thumbs/). 원본은 이 서버 밖으로
# 내보내지 않고 공개 API 는 집계만 낸다(docs/PLAN-tour-log.md). 폴더는 rsync 로 올린다(git 밖).
TOUR_EXPORT_DIR="${TOUR_EXPORT_DIR:-$LIFE_DATA_DIR/tour/lp-2023}"
# 서부권(AI 허브 71779)·동부권(71778)·수도권(71581) export 폴더 — 있으면 --dataset west/east/capital 로 함께 적재한다(없으면 그 세트는 건너뜀).
TOUR_WEST_EXPORT_DIR="${TOUR_WEST_EXPORT_DIR:-$LIFE_DATA_DIR/tour/lp-west-2023}"
TOUR_EAST_EXPORT_DIR="${TOUR_EAST_EXPORT_DIR:-$LIFE_DATA_DIR/tour/lp-east-2023}"
TOUR_CAPITAL_EXPORT_DIR="${TOUR_CAPITAL_EXPORT_DIR:-$LIFE_DATA_DIR/tour/lp-capital-2023}"
# 음식 카탈로그 배포본 — 적재기(load:food-catalog)가 이 경로를 기본으로 찾는다. 출처는
# docs/data-sources.md. 영양성분 API(DATA_GO_KR_API_KEY)는 선택이고, 파일이 있으면 파일이 우선이다.
FOOD_DATA_DIR="$ROOT/data/open/food"
FOOD_NUTRITION_CSV="$FOOD_DATA_DIR/mfds-nutrition.csv"
FOOD_HANSIK_XLSX="$FOOD_DATA_DIR/hansik-800.xlsx"
# 집값 단지 마스터(한국부동산원 공동주택 단지 식별정보 CSV, data.go.kr 15106861) + 단지명 이력(15106867,
# 선택). 실거래는 API 라 파일이 없다. 좌표는 일상지도와 같은 지오코딩 캐시 압축본(LIFE_GEOCODE_GZ)에 실린다.
HOUSING_COMPLEX_CSV="${HOUSING_COMPLEX_CSV:-$LIFE_DATA_DIR/housing/reb-complexes.csv}"
HOUSING_NAMES_CSV="${HOUSING_NAMES_CSV:-$LIFE_DATA_DIR/housing/reb-complex-names.csv}"
HOUSING_PRICES_ZIP="${HOUSING_PRICES_ZIP:-$LIFE_DATA_DIR/housing/gongsi-2025.zip}"
# K-apt 파일은 포털 이름('YYYYMMDD_단지_기본정보.xlsx')이 날짜로 바뀌므로 패턴의 최신 파일을 고른다(없으면 kapt-mandatory.xlsx).
# 주의: set -e 아래서 실패하는 명령 치환을 대입에 쓰면 스크립트가 조용히 죽는다 — 파일이 없어도 0 으로 끝나게 한다.
kapt_latest_xlsx() {
  local f latest=""
  for f in "$LIFE_DATA_DIR"/housing/*단지_기본정보*.xlsx; do [[ -f "$f" ]] && latest="$f"; done   # glob 은 사전순 → 마지막이 최신
  printf '%s' "$latest"
}
HOUSING_KAPT_XLSX="${HOUSING_KAPT_XLSX:-$(kapt_latest_xlsx)}"
HOUSING_KAPT_XLSX="${HOUSING_KAPT_XLSX:-$LIFE_DATA_DIR/housing/kapt-mandatory.xlsx}"
HOUSING_MONTHS="${HOUSING_MONTHS:-3}"
GZ_CHANGED=0   # 이번 pull 로 지오코딩 캐시 압축본이 바뀌었는지 — pull 이 채운다

cd "$ROOT"

# ── 헬퍼 ────────────────────────────────────────────────
step()       { printf '\n\033[1;36m▶ %s\033[0m\n' "$*"; }
pull() {
  step "코드 받기"
  local prev; prev="$(git rev-parse HEAD)"
  git pull --ff-only
  pnpm install --frozen-lockfile
  if [[ -n "$(git diff --name-only "$prev" HEAD -- "$LIFE_GEOCODE_GZ")" ]]; then GZ_CHANGED=1; fi
}
gen()        { step "prisma generate";      pnpm --filter friendly db:generate; }
migrate()    { step "prisma migrate deploy"; pnpm --filter friendly exec prisma migrate deploy; }
# 데이터 적재 케이스(6~10)는 코드만 받고 마이그레이션은 하지 않는다 — 받은 코드가 새 테이블·열을 쓰는데 DB 가 옛 스키마면
# 적재가 중간에 깨진다(2026-11-08 ./deploy.sh 7: link:food-nutrients 가 "food_nutrient_refs 없음"으로 실패). 시작 전에 멈춘다.
require_schema() {
  step "DB 스키마 확인"
  if ! pnpm --filter friendly exec prisma migrate status >/dev/null 2>&1; then
    pnpm --filter friendly exec prisma migrate status || true
    echo "  적용 안 된 마이그레이션이 있습니다 — ./deploy.sh 2(웹도 바뀌었으면 4)로 먼저 적용한 뒤 다시 실행하세요."
    exit 1
  fi
}
build_api()  { step "friendly 빌드";        pnpm --filter friendly build; }
# 예전 `tsc -b` 가 흘린 apps/web/vite.config.js(gitignore 라 pull 로는 안 지워진다)가 남아 있으면 지운다.
# Vite 는 .js 설정을 .ts 보다 먼저 읽어, 그 파일이 있으면 vite.config.ts 의 변경이 조용히 무시된다
# (2026-10 운영 빌드의 청크 구성이 그 상태로 보였다 — 서버에서 직접 확인한 것은 아니다). 빌드 스크립트가
# --config 로 .ts 를 명시하지만 손으로 돌릴 때를 위해 치운다.
# 빌드는 서비스 중인 dist 를 비우고 새로 쓴다 — 배포 전에 열어 둔 탭이 받으러 올 옛 해시 조각을 빌드 앞뒤로 보관·되돌려 14일
# 남긴다(ops/web-assets-keep.sh, 2026-12-27). 별도 배포 스크립트도 같은 save → 빌드 → restore 순서로 부른다. 보관이 실패해도
# 배포는 잇는다 — 옛 조각이 없으면 열린 탭이 한 번 새로고침될 뿐이다(웹 components/chunkReload.ts).
build_web()  {
  step "web 빌드"
  rm -f "$ROOT/apps/web/vite.config.js"
  bash "$ROOT/ops/web-assets-keep.sh" save || echo "  (옛 조각 보관 실패 — 무시하고 빌드. 열린 탭은 한 번 새로고침된다)"
  pnpm --filter web build
  bash "$ROOT/ops/web-assets-keep.sh" restore || echo "  (옛 조각 되돌리기 실패 — 무시하고 진행. 'bash ops/web-assets-keep.sh restore' 로 다시)"
  chmod -R o+rX "$WEB_DIST"
}
pm_stop()    { step "서버 중단";            pm2 stop friendly; }
pm_start()   { step "서버 기동";            pm2 start friendly --update-env; pm2 save; }
pm_reload()  { step "서버 reload";          pm2 reload friendly --update-env; pm2 save; }
# 플래너 통계 — 없으면 집값 지도·공개 목록 집계가 저선택도 인덱스를 골라 10~30배 느리다(docs/PLAN-perf-2.md X-2).
# 테이블별 ANALYZE 라 서버가 떠 있어도 쓰기 락은 짧게(0.1~0.8초씩) 나뉜다. 이후 갱신은 서버의 매일 PRAGMA optimize.
analyze_db() { step "플래너 통계(ANALYZE)"; pnpm --filter friendly db:analyze || echo "  (통계 갱신 실패 — 'pnpm --filter friendly db:analyze' 로 재실행)"; }

# ── 일상지도 데이터 ────────────────────────────────────────
# status:life-map 은 "ok cctv=N toilet=M geocoded=G hospital=H store=S tour=T tour_matched=X cache=C" 한 줄(테이블이 없으면 "missing").
life_status() { pnpm --filter friendly status:life-map 2>/dev/null | grep -E '^(ok|missing)' | tail -n1 || true; }
# "ok a=1 b=2" 한 줄에서 값 하나 뽑기 — 일상지도·음식 카탈로그 상태가 같은 형식이다.
# sed 의 \b 는 GNU 확장이라 BSD sed(macOS)에서 조용히 빈 값이 된다 — 값이 비면 "0 건"으로
# 읽혀 불필요한 재적재를 도니, 이식성 있는 bash 정규식으로 뽑는다.
stat_val() {
  local key="$1" line="$2"
  [[ "$line" =~ (^|[[:space:]])"$key"=([0-9]+) ]] && printf '%s' "${BASH_REMATCH[2]}"
}

# 비어 있으면 첫 적재, 캐시 압축본이 바뀌었으면 가져오기(없는 키만 추가, 수 초) + 화장실 재적재.
# force=1 이면 전부 다시(CSV 를 새로 올린 '데이터 갱신'). CSV 가 없으면 안내만 하고 넘어간다.
# 적재는 Prisma 로 DB 에 직접 쓰므로 서버를 내리지 않아도 된다(WAL, 교체 트랜잭션 수 초~20초).
life_map_data() {
  local force="${1:-0}"
  local st; st="$(life_status)"
  if [[ "$st" != ok* ]]; then
    echo "  (일상지도 테이블 없음 — 마이그레이션(케이스 2/4) 뒤에 적재됩니다)"; return 0
  fi
  local cctv toilet geocoded hospital store flood tour
  cctv="$(stat_val cctv "$st")"; toilet="$(stat_val toilet "$st")"; geocoded="$(stat_val geocoded "$st")"; hospital="$(stat_val hospital "$st")"; store="$(stat_val store "$st")"; flood="$(stat_val flood "$st")"; tour="$(stat_val tour "$st")"
  echo "  일상지도 현재: CCTV ${cctv:-0}건 · 화장실 ${toilet:-0}건(좌표 ${geocoded:-0}) · 병의원 ${hospital:-0}건 · 상가 ${store:-0}건 · 침수 흔적 ${flood:-0}건 · 여행로그 ${tour:-0}곳 · 캐시 압축본 변경=$GZ_CHANGED"
  if [[ "$force" == 1 || "$GZ_CHANGED" == 1 || "${toilet:-0}" == 0 ]]; then
    step "일상지도 지오코딩 캐시 가져오기(압축본)"; pnpm --filter friendly import:life-geocode
  fi
  if [[ "$force" == 1 || "${cctv:-0}" == 0 ]]; then
    if [[ -f "$LIFE_CCTV_CSV" ]]; then step "일상지도 CCTV 적재"; pnpm --filter friendly load:life-cctv "$LIFE_CCTV_CSV"
    else echo "  (CCTV CSV 없음: $LIFE_CCTV_CSV — 올린 뒤 ./deploy.sh 6)"; fi
  fi
  if [[ "$force" == 1 || "$GZ_CHANGED" == 1 || "${toilet:-0}" == 0 ]]; then
    if [[ -f "$LIFE_TOILET_CSV" ]]; then step "일상지도 화장실 적재(--offline, 호출 0건)"; pnpm --filter friendly load:life-toilets "$LIFE_TOILET_CSV" --offline
    else echo "  (화장실 CSV 없음: $LIFE_TOILET_CSV — 올린 뒤 ./deploy.sh 6)"; fi
  fi
  # 병의원 — CSV 가 아니라 심평원 API 전량 페이징(~80콜). 지오코더는 배포 예측성을 위해
  # --offline(좌표 결측 소수는 지도 미표시 — 수동으로 옵션 없이 재실행하면 채워진다).
  if [[ "$force" == 1 || "${hospital:-0}" == 0 ]]; then
    step "일상지도 병의원 적재(HIRA API, 지오코더 --offline)"; pnpm --filter friendly load:life-hospitals --offline || echo "  (병의원 적재 실패 — DATA_GO_KR_API_KEY/활용신청 확인 뒤 재실행)"
  fi
  # 상가(생활 업종) — 분기 zip 을 풀지 않고 스트리밍 적재(~130만 행, 수 분). 스테이징 표에 5천 행씩 짧은 트랜잭션으로
  # 넣은 뒤 원본과 바꿔 끼운다(교체 = 원본 DROP + RENAME + (kind,lat,lng) 인덱스 생성, 쓰기 락 실측 12초 — 예전 한 트랜잭션
  # 전량 교체는 349초). 서버가 떠 있어도 되지만 교체 동안 서버 쓰기가 기다리므로 모든 연결 busy_timeout 30초(prisma 플러그인)
  # 전제다. 디스크는 교체 동안 상가 표 한 벌(~0.4GB)만큼 더 쓰고, 빈 페이지는 다음 적재가 재사용한다. 적재 뒤 맛집 ↔ 상가업소 매칭 갱신.
  if [[ "$force" == 1 || "${store:-0}" == 0 ]]; then
    if [[ -n "$LIFE_STORE_ZIP" && -f "$LIFE_STORE_ZIP" ]]; then
      step "일상지도 상가 적재"; pnpm --filter friendly load:life-stores "$LIFE_STORE_ZIP"
      step "맛집 ↔ 상가업소 매칭"; pnpm --filter friendly match:restaurant-stores || echo "  (매칭 실패 — 수동 재실행)"
    else echo "  (상가 zip 없음: data/open/store/store-YYYYMM.zip — 올린 뒤 ./deploy.sh 6)"; fi
  fi
  # 침수 흔적(서울시 침수흔적도 OA-15636) — 연도별 SHP zip 14개(~6MB)를 data/open/flood/ 에 없으면 서울 열린데이터에서
  # 직접 받아(로그인 불필요) 4.3만 점으로 교체(수 초). 강제 모드는 새 연도가 올라왔는지 목록을 다시 본다(--download).
  if [[ "$force" == 1 || "${flood:-0}" == 0 ]]; then
    step "침수 흔적 적재(서울시 침수흔적도)"
    pnpm --filter friendly load:life-flood $([[ "$force" == 1 ]] && echo --download) || echo "  (침수 흔적 적재 실패 — 서울 열린데이터 접속 확인 뒤 'pnpm --filter friendly load:life-flood --download')"
  fi
  # 여행로그 — tour-c export 폴더를 데이터셋 단위로 갈아끼운다(제주 25만 행 1~2분, 서부권·동부권 12만 행). tour_<세트>=0 이면
  # 첫 적재. 세트가 다 끝난 뒤 맛집 ↔ 여행로그 장소 매칭을 한 번 돌린다. 폐업 조회(check:tour-biz)는 국세청 쿼터라 자동 실행 안 함
  # (어드민 /admin/tour 에서 수동). 세트별 건수는 status:life-map 의 tour_<세트>. 세트 추가는 아래 목록에 "키|폴더|이름" 한 항목.
  local did_tour=0 spec key dir label cnt
  for spec in "jeju|$TOUR_EXPORT_DIR|제주·도서" "west|$TOUR_WEST_EXPORT_DIR|서부권" "east|$TOUR_EAST_EXPORT_DIR|동부권" "capital|$TOUR_CAPITAL_EXPORT_DIR|수도권"; do
    IFS='|' read -r key dir label <<< "$spec"
    cnt="$(stat_val "tour_$key" "$st")"
    if [[ "$force" == 1 || "${cnt:-0}" == 0 ]]; then
      if [[ -f "$dir/manifest.json" ]]; then
        step "여행로그 적재($label)"; pnpm --filter friendly load:tour "$dir" --dataset "$key"; did_tour=1
      else echo "  (여행로그 $label export 없음: $dir/manifest.json — 있으면 rsync 로 올린 뒤 'pnpm --filter friendly load:tour $dir --dataset $key')"; fi
    fi
  done
  if [[ "$did_tour" == 1 ]]; then
    step "맛집 ↔ 여행로그 매칭"; pnpm --filter friendly match:restaurant-tour || echo "  (매칭 실패 — 수동 재실행)"
  fi
}

# ── 집값 데이터 ────────────────────────────────────────────
# status:housing 은 "ok complexes=N geocoded=G trades=T rents=R from=YYYYMM to=YYYYMM stats=S" 한 줄
# (테이블이 없으면 "missing"). 값은 stat_val 로 뽑는다.
housing_status() { pnpm --filter friendly status:housing 2>/dev/null | grep -E '^(ok|missing)' | tail -n1 || true; }

# 단지 마스터가 비어 있으면 첫 적재(CSV + 지오코딩 캐시 --offline), 거래가 비어 있으면 최근 HOUSING_MONTHS
# 개월 첫 수집. force=1(8번)이면 둘 다 다시 — 단지는 전량 교체, 거래는 최근 HOUSING_MONTHS 개월 재수집
# (그 밖의 개월은 장부에 없을 때만 받는다). 지오코더는 배포 예측성을 위해 항상 --offline(좌표 결측 단지는
# 지도 미표시 — 로컬에서 온라인 적재 후 export:life-geocode 로 압축본을 갱신해 커밋한다).
housing_data() {
  local force="${1:-0}"
  local st; st="$(housing_status)"
  if [[ "$st" != ok* ]]; then
    echo "  (집값 테이블 없음 — 마이그레이션(케이스 2/4) 뒤에 적재됩니다)"; return 0
  fi
  local complexes trades rents
  complexes="$(stat_val complexes "$st")"; trades="$(stat_val trades "$st")"; rents="$(stat_val rents "$st")"
  echo "  집값 현재: 단지 ${complexes:-0} · 매매 ${trades:-0}건 · 전월세 ${rents:-0}건 · 캐시 압축본 변경=$GZ_CHANGED"
  if [[ "$force" == 1 || "${complexes:-0}" == 0 ]]; then
    if [[ ! -f "$HOUSING_COMPLEX_CSV" ]]; then
      echo "  (단지 CSV 없음: $HOUSING_COMPLEX_CSV — 올린 뒤 ./deploy.sh 8)"; return 0
    fi
    if [[ "$GZ_CHANGED" == 1 || "${complexes:-0}" == 0 ]]; then
      step "지오코딩 캐시 가져오기(압축본, 일상지도와 공유)"; pnpm --filter friendly import:life-geocode
    fi
    local names=() skip=()
    [[ -f "$HOUSING_NAMES_CSV" ]] && names=(--names="$HOUSING_NAMES_CSV")
    # 거래가 아직 없으면 파생 재구축은 거래 수집 뒤 한 번만.
    [[ "${trades:-0}" == 0 && "${rents:-0}" == 0 ]] && skip=(--skip-derived)
    step "집값 단지 마스터 적재(--offline, 지오코더 호출 0건)"
    pnpm --filter friendly load:housing-complexes "$HOUSING_COMPLEX_CSV" "${names[@]}" --offline "${skip[@]}"
  fi
  if [[ "$force" == 1 || ( "${trades:-0}" == 0 && "${rents:-0}" == 0 ) ]]; then
    step "집값 실거래 수집(최근 ${HOUSING_MONTHS}개월, RTMS API, 지오코더 --offline)"
    pnpm --filter friendly load:housing-trades --months="$HOUSING_MONTHS" --recent="$HOUSING_MONTHS" --offline \
      || echo "  (실거래 수집 실패 — DATA_GO_KR_API_KEY/활용신청·일 한도 확인 뒤 ./deploy.sh 8 — 장부가 있어 이어서 받는다)"
  fi
  # 보강(파일이 있을 때만) — 공시가격 zip(연 1회, 호별 1,558만 행 스트리밍 ≈ 수 분), K-apt 의무단지 xlsx(주 1회).
  # 건축물대장(load:housing-buildings, 일 1만 콜 분할)은 쿼터 소모가 커서 수동으로만 돌린다.
  local prices kapt; prices="$(stat_val prices "$st")"; kapt="$(stat_val kapt "$st")"
  if [[ -f "$HOUSING_PRICES_ZIP" && ( "$force" == 1 || "${prices:-0}" == 0 ) ]]; then
    step "집값 공시가격 적재(호별 파일 → 단지 구간 요약)"; pnpm --filter friendly load:housing-prices "$HOUSING_PRICES_ZIP" || echo "  (공시가격 적재 실패 — 파일 확인 뒤 ./deploy.sh 8)"
  fi
  if [[ -f "$HOUSING_KAPT_XLSX" && ( "$force" == 1 || "${kapt:-0}" == 0 ) ]]; then
    step "집값 K-apt 단지 속성 적재"; pnpm --filter friendly load:housing-kapt "$HOUSING_KAPT_XLSX" || echo "  (K-apt 적재 실패 — 파일 확인 뒤 ./deploy.sh 8)"
  fi
  # 좌표 보완 — 캐시 압축본만으로(호출 0건) 도로명·지번 변형 후보를 다시 맞춘다. 단지·공시가격 적재가 있었던
  # 경우와 압축본이 바뀐 경우에만(수 초).
  if [[ "$force" == 1 || "$GZ_CHANGED" == 1 || "${complexes:-0}" == 0 || "${prices:-0}" == 0 ]]; then
    step "집값 단지 좌표 보완(캐시만)"; pnpm --filter friendly geocode:housing-missing --offline || echo "  (좌표 보완 실패 — 무시하고 진행)"
  fi
  echo "  적재 후: $(housing_status)"
}

# ── 주차 데이터 ────────────────────────────────────────────
# status:parking 은 "ok lots=N std=S seoul=U kotsa=K geocoded=G ev=E chargers=C" 한 줄(테이블 없으면 "missing").
parking_status() { pnpm --filter friendly status:parking 2>/dev/null | grep -E '^(ok|missing)' | tail -n1 || true; }

# 주차장(표준데이터 API ~19콜 + 서울 공영 2콜 + 서울 구영 주소 지오코딩 ~700콜 + 한국교통안전공단 시군구 251곳 ≈ 470콜 —
# 초당 한도 때문에 순차라 5분 남짓)·충전소(환경공단 ~53콜, 1분 남짓)가 비어 있으면 첫 적재, KOTSA 원천이 아직 없으면(kotsa=0 —
# 2026-10 원천 추가 뒤 첫 배포) 한 번 다시, force=1(9번)이면 다시(원천 반기·수시 갱신). 실시간·충전기 상태는 서버 폴러가
# 돌리므로 여기선 적재만.
parking_data() {
  local force="${1:-0}"
  local st; st="$(parking_status)"
  if [[ "$st" != ok* ]]; then
    echo "  (주차 테이블 없음 — 마이그레이션(케이스 2/4) 뒤에 적재됩니다)"; return 0
  fi
  local lots ev kotsa; lots="$(stat_val lots "$st")"; ev="$(stat_val ev "$st")"; kotsa="$(stat_val kotsa "$st")"
  echo "  주차 현재: 주차장 ${lots:-0}곳(표준 $(stat_val std "$st") · 서울 $(stat_val seoul "$st") · 교통안전공단 ${kotsa:-0}) · 충전소 ${ev:-0}곳"
  if [[ "$force" == 1 || "${lots:-0}" == 0 || "${kotsa:-0}" == 0 ]]; then
    step "주차장 적재(표준데이터 API + 서울 공영주차장 + 한국교통안전공단 주차정보)"
    pnpm --filter friendly load:parking-lots \
      || echo "  (주차장 적재 실패 — 표준데이터(15012896)·한국교통안전공단(15099883) 활용신청·SEOUL_OPEN_API_KEY 확인. 원천 하나만 문제면: pnpm --filter friendly load:parking-lots --sources=std,seoul)"
  fi
  if [[ "$force" == 1 || "${ev:-0}" == 0 ]]; then
    step "전기차 충전소 적재(환경공단 API)"
    pnpm --filter friendly load:ev-chargers || echo "  (충전소 적재 실패 — DATA_GO_KR_API_KEY/활용신청(15076352) 확인 뒤 ./deploy.sh 9)"
  fi
  echo "  적재 후: $(parking_status)"
}

# ── 등산(100대 명산 + 전국 주요 봉우리) ────────────────────────────────────────
# status:hiking 은 "ok mountains=N courses=C pois=P images=I stale=S peaks=K parks=Q" 한 줄(테이블 없으면 "missing", K = 봉우리 산 수,
# Q = 국립공원 경계 수 — 9차 행정안전부 산행안전지도).
# stale = 새 열이 빈 코스 — 고도는 있는데 이동 분이 빔(2차) 또는 시군구가 빔(3차). 마이그레이션 뒤 아직 다시 적재 안 함.
hiking_status() { pnpm --filter friendly status:hiking 2>/dev/null | grep -E '^(ok|missing)' | tail -n1 || true; }

# 비어 있거나 stale 이면 적재, 봉우리 zip 을 올렸는데 봉우리가 없어도 적재, force=1(10번)이면 다시. 원천 GPX zip 두 개(100대명산
# 15098177 · 전국 주요 봉우리 15108086)는 data/open/hiking/ 에 손으로 올린다(docs/data-sources.md). 적재는 명산등산로 1콜 + 등산트레킹
# POI ~10콜 + 산정보 5콜 + 산 사진(산마다 1콜 + 최대 3장, 봉우리는 1장·한 번에 400곳씩, 받아 둔 사진은 다시 받지 않음) + 들머리
# 리·동 역지오코딩(브이월드, 처음 1만 3천 곳 남짓을 차례로 — data/hiking-geocode-cache.json 에 남아 다음부터 0)이라 처음 30~40분
# (캐시를 로컬에서 올려 두면 몇 분), 다시 돌리면 몇 분. Prisma 로 DB 에 직접 쓰므로 서버를 내리지 않아도 된다.
# 9차 산행안전지도(국립공원 공식 코스·경계·시설)는 apps/friendly/.env 의 SAFETYDATA_*_KEY 세 개(데이터마다 따로, 서버 공인 IP 를
# safetydata.go.kr 에 등록해야 한다). 키가 있는데 국립공원 경계가 아직 없으면 다시 적재.
hiking_data() {
  local force="${1:-0}"
  local st; st="$(hiking_status)"
  if [[ "$st" != ok* ]]; then
    echo "  (등산 테이블 없음 — 마이그레이션(케이스 2/4) 뒤에 적재됩니다)"; return 0
  fi
  local mountains; mountains="$(stat_val mountains "$st")"
  local stale; stale="$(stat_val stale "$st")"
  local peaks; peaks="$(stat_val peaks "$st")"
  local parks; parks="$(stat_val parks "$st")"
  echo "  등산 현재: 산 ${mountains:-0}(봉우리 ${peaks:-0}) · 코스 $(stat_val courses "$st") · 사진 $(stat_val images "$st") · 국립공원 경계 ${parks:-0} · 다시 적재할 코스(새 열 빔) ${stale:-0}"
  # 전국 주요 봉우리 zip(15108086, 5차)을 올렸는데 봉우리가 아직 없으면 다시 적재.
  local peak_pending=0
  if compgen -G "$ROOT/data/open/hiking/*봉우리*.zip" >/dev/null && [[ "${peaks:-0}" == 0 ]]; then peak_pending=1; fi
  # 산행안전지도 키(9차)를 넣었는데 국립공원 경계가 아직 없으면 다시 적재.
  local park_pending=0
  if grep -Eq '^SAFETYDATA_COURSE_KEY=.+' "$ROOT/apps/friendly/.env" 2>/dev/null && [[ "${parks:-0}" == 0 ]]; then park_pending=1; fi
  if [[ "$force" == 1 || "${mountains:-0}" == 0 || "${stale:-0}" != 0 || "$peak_pending" == 1 || "$park_pending" == 1 ]]; then
    if ! compgen -G "$ROOT/data/open/hiking/*.zip" >/dev/null; then
      echo "  (data/open/hiking/ 에 100대명산 GPX zip(data.go.kr 15098177)이 없어 건너뜁니다 — 올린 뒤 ./deploy.sh 10)"; return 0
    fi
    step "등산 적재(100대명산·전국 주요 봉우리 GPX + 산림청 명산등산로·산정보·사진 + 등산트레킹 POI + 산행안전지도 국립공원 + 들머리 리·동 역지오코딩)"
    pnpm --filter friendly load:hiking \
      || echo "  (등산 적재 실패 — DATA_GO_KR_API_KEY 활용신청(명산등산로 15158915·산정보 15058662·등산트레킹 봉우리·갈림길·교통)·VWORLD_API_KEY 확인 뒤 ./deploy.sh 10)"
  fi
  echo "  적재 후: $(hiking_status)"
}

ask_stop() {
  # 마이그레이션 전 서버 중단 여부 (기본 N = 무중단)
  read -rp $'\n파괴적 마이그레이션인가요? 서버를 중단하고 진행할까요? [y/N] ' a
  [[ "${a:-N}" == "y" || "${a:-N}" == "Y" ]]
}

# ── 케이스 실행 ─────────────────────────────────────────
# ── 음식 카탈로그(식단 관리) ────────────────────────────────────────────
# status:food-catalog 는 "ok items=N classified=C nutrition=U meals=M" 한 줄(테이블 없으면 "missing").
food_status() { pnpm --filter friendly status:food-catalog 2>/dev/null | grep -E '^(ok|missing)' | tail -n1 || true; }

# force=1 이면 이미 차 있어도 다시 적재한다(7번). 평소에는 비어 있을 때만 첫 적재.
food_catalog_data() {
  local force="${1:-0}"
  local st; st="$(food_status)"
  if [[ "$st" != ok* ]]; then
    echo "  (음식 카탈로그 테이블 없음 — 마이그레이션(케이스 2/4) 뒤에 적재됩니다)"; return 0
  fi
  local items; items="$(stat_val items "$st")"
  # 상태를 못 읽었으면 "0 종"으로 넘겨짚지 않는다 — 잘못 재적재하면 LLM 분류를 통째로 다시 돈다.
  if [[ -z "$items" ]]; then
    echo "  (상태 해석 실패: '$st' — 건너뜁니다. 필요하면 ./deploy.sh 7)"; return 0
  fi
  echo "  음식 카탈로그 현재: ${items}종 · 분류 $(stat_val classified "$st") · 영양 $(stat_val nutrition "$st")"
  if [[ "$force" != 1 && "$items" != 0 ]]; then return 0; fi

  if [[ ! -f "$FOOD_NUTRITION_CSV" && ! -f "$FOOD_HANSIK_XLSX" ]]; then
    echo "  (배포본 없음: $FOOD_DATA_DIR — mfds-nutrition.csv / hansik-800.xlsx 올린 뒤 ./deploy.sh 7)"
    return 0
  fi

  # 파일(영양·800선) + 레시피 API + 이 서버의 외식 어휘까지. --classify 는 chat 모델이 없으면
  # 조용히 건너뛰고, --backfill-nutrition 은 이름이 안 맞아 빈 행을 같은 계열에서 채운다.
  step "음식 카탈로그 적재"
  pnpm --filter friendly load:food-catalog --classify --backfill-nutrition

  # 이미 저장된 식단 항목 중 영양이 비어 있던 것을 채운다(기존 값은 건드리지 않는다).
  step "식단 기록 영양 스냅샷 채우기"
  pnpm --filter friendly backfill:meal-nutrition

  # 영양 기준 음식 — 비타민·무기질이 없는 외식 어휘·식단 이름을 표준 음식에 잇는다(규칙 → AI, 이미 물어본 이름은 그대로).
  # 카탈로그가 바뀌면 규칙 판정이 새 후보로 갱신된다. AI(chat 모델)가 없으면 규칙만 저장한다.
  step "영양 기준 음식 연결"
  pnpm --filter friendly link:food-nutrients --llm

  echo "  적재 후: $(food_status)"
}

case_1() {  # API만, DB 변경 없음
  pull; build_api; life_map_data; food_catalog_data; housing_data; parking_data; hiking_data; analyze_db; pm_reload
}

case_2() {  # API + DB 마이그레이션
  pull
  if ask_stop; then
    pm_stop; gen; migrate; life_map_data; food_catalog_data; housing_data; parking_data; hiking_data; analyze_db; build_api; pm_start
  else
    gen; migrate; life_map_data; food_catalog_data; housing_data; parking_data; hiking_data; analyze_db; build_api; pm_reload
  fi
}

case_3() {  # 웹만
  pull; build_web
  step "index.html OG 캐시 비우기"; pm2 reload friendly
}

case_4() {  # 웹 + API + DB (풀)
  pull
  if ask_stop; then
    pm_stop; gen; migrate; life_map_data; food_catalog_data; housing_data; parking_data; hiking_data; analyze_db; build_api; build_web; pm_start
  else
    gen; migrate; life_map_data; food_catalog_data; housing_data; parking_data; hiking_data; analyze_db; build_api; build_web; pm_reload
  fi
}

case_5() {  # .env만
  pm_reload
}

case_6() {  # 일상지도 데이터 적재/갱신 — CSV 를 data/open/ 에 올린 뒤 실행(코드 배포·재기동 없음)
  pull; gen; require_schema; life_map_data 1; analyze_db
}

case_7() {  # 음식 카탈로그 적재/갱신 — 배포본을 data/open/food/ 에 올린 뒤 실행(코드 배포·재기동 없음)
  pull; gen; require_schema; food_catalog_data 1; analyze_db
}

case_8() {  # 집값 데이터 적재/갱신 — 단지 CSV 를 data/open/housing/ 에 올린 뒤 실행. HOUSING_MONTHS=24 로 백필.
  pull; gen; require_schema; housing_data 1; analyze_db
}

case_9() {  # 주차 데이터 적재/갱신 — 표준데이터·서울 공영주차장·교통안전공단·전기차 충전소 API(코드 배포·재기동 없음)
  pull; gen; require_schema; parking_data 1; analyze_db
}

case_10() {  # 등산 데이터 적재/갱신 — data/open/hiking/ 의 100대명산·전국 주요 봉우리 GPX zip + 산림청·등산트레킹 API(코드 배포·재기동 없음)
  pull; gen; require_schema; hiking_data 1; analyze_db
}

# ── 메뉴 ────────────────────────────────────────────────
choice="${1:-}"
if [[ -z "$choice" ]]; then
  cat <<'MENU'

배포 케이스를 선택하세요:
  1) API(friendly)만        — DB 스키마 변경 없음
  2) API + DB 마이그레이션
  3) 웹(apps/web)만
  4) 웹 + API + DB (풀 재배포)
  5) .env만
  6) 일상지도 데이터 적재/갱신 — data/open/ 의 CSV + 저장소 지오코딩 캐시
  7) 음식 카탈로그 적재/갱신   — data/open/food/ 의 배포본 + 레시피 API
  8) 집값 데이터 적재/갱신     — data/open/housing/ 의 단지 CSV + 실거래 API (HOUSING_MONTHS=N 으로 백필)
  9) 주차 데이터 적재/갱신     — 전국주차장 표준데이터·서울 공영주차장·교통안전공단·전기차 충전소 API
 10) 등산 데이터 적재/갱신     — data/open/hiking/ 의 100대명산·전국 주요 봉우리 GPX zip + 산림청·등산트레킹 API
MENU
  read -rp "번호 [1-10]: " choice
fi

case "$choice" in
  1) case_1 ;;
  2) case_2 ;;
  3) case_3 ;;
  4) case_4 ;;
  5) case_5 ;;
  6) case_6 ;;
  7) case_7 ;;
  8) case_8 ;;
  9) case_9 ;;
  10) case_10 ;;
  *) echo "잘못된 선택: '$choice' (1-10)"; exit 1 ;;
esac

step "완료"
pm2 status
