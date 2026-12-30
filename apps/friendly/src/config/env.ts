import { z } from 'zod';

const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.coerce.number().int().positive().default(3000),
  HOST: z.string().default('0.0.0.0'),
  // 개발 서버가 공인 주소 접속을 끊을 때(plugins/dev-network-guard.ts) 예외로 열어 줄 주소 — 쉼표 구분. 운영에서는 쓰지 않는다.
  DEV_ALLOW_IPS: z.string().default(''),
  DATABASE_URL: z.string().min(1),
  JWT_SECRET: z.string().min(32),
  JWT_EXPIRES_IN: z.string().default('7d'),
  // 어드민 외 API 의 허용 origin(prod 만 적용). '*' = 전부 허용, 좁힐 땐 콤마 구분 목록 — plugins/cors.ts.
  CORS_ORIGIN: z.string().default('*'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']).default('info'),

  // Ollama Cloud — DB-backed config wins over these. env values are used
  // only when no LlmProviderConfig row exists for 'ollama-cloud' or the row
  // leaves a field unset.
  OLLAMA_CLOUD_API_KEY: z.string().default(''),
  OLLAMA_CLOUD_BASE_URL: z.string().url().default('https://ollama.com'),
  OLLAMA_CLOUD_TIMEOUT_MS: z.coerce.number().int().positive().default(60_000),
  OLLAMA_CLOUD_MAX_CONCURRENT: z.coerce.number().int().positive().default(15),
  // 용도별 기본 모델 fallback — DB(LlmProviderConfig) row 의 defaultModel 이
  // 비어 있을 때만 사용. 비우면 "기본 없음" — 해당 용도는 model 을 명시받거나
  // (chat) skip(image/log-analysis/meal-photo/meal-recommend) 된다.
  // .env → LlmProviderEnv 조립은 modules/ai/llm-provider-env.ts 한 곳에서 한다.
  //  - OLLAMA_DEFAULT_MODEL:        텍스트(chat) 기본 모델.
  //  - OLLAMA_IMAGE_MODEL:          이미지(vision) 기본 모델 (영수증 추출 등).
  //  - OLLAMA_LOG_ANALYSIS_MODEL:   로그 분석(log-analysis) 기본 모델.
  //  - OLLAMA_MEAL_PHOTO_MODEL:     식단 사진 인식(meal-photo, vision) 기본 모델 — 식단 관리.
  //  - OLLAMA_MEAL_RECOMMEND_MODEL: 식단 추천(meal-recommend, 텍스트) 기본 모델 — 식단 관리.
  //  - OLLAMA_MEAL_SUPPLEMENT_MODEL: 영양제 조언(meal-supplement, 텍스트) — 식단 기록의 부족한 영양소 점검.
  //                                 가끔 보는 리포트라 지연보다 구체성을 우선해 kimi-k3(2026-10-04, probe:meal-models 비교).
  //  - OLLAMA_TAROT_MODEL:          타로 해석(tarot, 텍스트) 기본 모델. 무인증 공개 기능이라
  //                                 어드민에서 전용 키를 두는 것을 권장. 재측정: probe:tarot-reading.
  OLLAMA_DEFAULT_MODEL: z.string().default(''),
  OLLAMA_IMAGE_MODEL: z.string().default(''),
  OLLAMA_LOG_ANALYSIS_MODEL: z.string().default(''),
  OLLAMA_MEAL_PHOTO_MODEL: z.string().default(''),
  OLLAMA_MEAL_RECOMMEND_MODEL: z.string().default(''),
  OLLAMA_MEAL_SUPPLEMENT_MODEL: z.string().default('kimi-k3'),
  OLLAMA_TAROT_MODEL: z.string().default('gpt-oss:120b'),
  //  - OLLAMA_SAJU_MODEL:           사주 풀이(saju, 텍스트). 섹션 4개 병렬이라 지연보다 한국어·명리 용어 품질을
  //                                 우선. 프로브(2026-09-06, 3사주×4섹션): kimi-k3 가 문맥(계절·오행)을 가장 자연스럽게
  //                                 엮어 기본. JSON 준수는 4모델 모두 12/12, p50 kimi 5.6s / qwen3.5 5.5s /
  //                                 deepseek-v4-pro 3.5s / gpt-oss:120b 2.0s. 재측정: probe:saju-reading.
  OLLAMA_SAJU_MODEL: z.string().default('kimi-k3'),
  // 사주(C)의 OLLAMA_SAJU_MODEL과 별도로 사주(G)의 모델을 설정한다.
  OLLAMA_SAJU_G_MODEL: z.string().default('kimi-k3'),
  // 메뉴판 읽기(menu-board, vision) — 어드민 테스트. 검수 정답 20장(2026-10-10): kimi-k3 + 규칙 프롬프트 F1 99.8%·
  // 장당 중앙 약 7초(OCR 힌트 없이도 같은 점수). gemma4:31b 는 OCR 힌트가 없으면 89.6%. 재측정: eval:menu-boards.
  OLLAMA_MENU_BOARD_MODEL: z.string().default('kimi-k3'),
  // 메뉴 칼로리 LLM 매칭(chat 용도 키 상속, 모델만 지정). 골든셋 84건 실측(2026-09-02):
  // gemma4:31b 88%(high 신뢰도만 29/30, p50 1.2s) / qwen3.5:397b 77% / gpt-oss:120b 68%.
  // 비우면 chat 기본 모델. 재측정: pnpm --filter friendly probe:menu-decompose.
  OLLAMA_MENU_MATCH_MODEL: z.string().default('gemma4:31b'),

  // 텔레그램 봇 — 맛집 자동 발굴(random-crawl)이 후보를 보내고 사용자가
  // 인라인 버튼으로 고르면 그 응답을 long-polling 으로 받는다. 둘 다 비어 있으면
  // 텔레그램 비활성 — 자동 발굴 회차는 후보를 못 보내 skip 된다.
  // - TELEGRAM_BOT_TOKEN: @BotFather 로 발급한 봇 토큰.
  // - TELEGRAM_CHAT_ID: 후보를 받을 대상 chat id(개인/그룹). 봇과 1회 대화하거나
  //   그룹에 추가한 뒤 getUpdates 로 확인할 수 있다.
  TELEGRAM_BOT_TOKEN: z.string().default(''),
  TELEGRAM_CHAT_ID: z.string().default(''),

  // 지도(vworld) — 설정>지도 의 DB(MapProviderConfig) 행이 있으면 그 키가
  // 우선, 비어 있으면 아래 값으로 fallback. WMTS 키는 어차피 브라우저에 노출
  // 되는 클라이언트 자원이라 .env 기본값을 둬도 보안 등급 차이가 없다.
  // - VWORLD_API_KEY: vworld JavaScript/WMTS 키.
  // - VWORLD_DOMAINS: 허용 도메인 메모(콤마 구분). 런타임 미사용 — 표시·기록용.
  VWORLD_API_KEY: z.string().default(''),
  VWORLD_DOMAINS: z.string().default(''),

  // Deep link (Universal Links / App Links) 검증 파일 콘텐츠를 /.well-known/
  // 라우트가 동적으로 만든다. 비어 있으면 그 라우트가 404 — iOS/Android 도
  // 자동 검증 실패로 폴백(브라우저 오픈)한다.
  //
  // - APP_TEAM_ID: Apple Developer Team ID (10자, 예: ABCDE12345).
  //   apps/mobile/app.config.ts 의 ios.bundleIdentifier 와 합쳐
  //   "ABCDE12345.com.niney.lifepickr" 로 AASA appIDs 에 들어간다.
  // - APP_BUNDLE_ID: iOS bundle id. 미설정 시 'com.niney.lifepickr' 폴백.
  // - ANDROID_APP_PACKAGE: 안드로이드 package. 미설정 시 'com.niney.lifepickr' 폴백.
  // - ANDROID_SHA256_FINGERPRINTS: 콤마 구분 SHA-256 지문 (대문자 16진수,
  //   콜론 구분 64자). EAS 빌드는 `eas credentials` 로 확인.
  APP_TEAM_ID: z.string().default(''),
  APP_BUNDLE_ID: z.string().default('com.niney.lifepickr'),
  ANDROID_APP_PACKAGE: z.string().default('com.niney.lifepickr'),
  ANDROID_SHA256_FINGERPRINTS: z.string().default(''),

  // 공공데이터포털(data.go.kr) 인증키 — 계정당 1개. 포털의 "일반 인증키(Encoding)" 를 그대로 붙여넣으면
  // 되고(Decoding 키도 어댑터가 자동 처리), 데이터셋마다 **활용신청만 추가**하면 같은 키로 전부 부른다.
  // 신청 안 된 데이터셋을 부르면 `30 등록되지 않은 서비스키`(키가 틀린 게 아니다), 경로 버전이 틀리면 `12`.
  // 이 키를 쓰는 곳(빈 값이면 해당 라우트 503 / 스크립트는 종료):
  //  - 버스(ws.bus.go.kr 15000303·15000332) — bus 라우트. 승인 후 서울시 인증모듈 동기화 반나절(에러 20).
  //  - 에어코리아 대기오염정보(B552584, 15073861) — air 라우트. 일 500건(측정 10분·예보 20~60분 캐시).
  //  - 기상청 단기예보(15084084)·중기예보(15059468) — weather 라우트. 일 10,000건(발표 시각 단위 캐시).
  //  - 국립해양조사원 생활해양예보지수 6종(15142484·15142490·15142486·15142489·15142485·15142491)·조석예보(15156018)·
  //    이안류(15156028) — sea 라우트. 각 일 10,000건(활동별 1시간·물때 지점×날짜 12시간 캐시).
  //  - 심평원 병원정보서비스(B551182, 15001698) — load:life-hospitals·probe:hira 만.
  //  - 국토교통부 실거래가(1613000, 15126468·15126474) — load:housing-trades·월 스케줄러·probe:rtms 만. 일 10,000건.
  //  - K-apt 단지 목록(15057332)·기본정보(15058453) — load:housing-kapt --source=api 만. 일 5,000건.
  //  - 건축HUB 건축물대장정보(15134735) — load:housing-buildings 만. 일 10,000건.
  //  - 전국통합식품영양성분정보(15100070) — load:food-catalog 의 파일 없을 때 대안.
  //  - 국세청 사업자등록정보 진위확인·상태조회(15081808, odcloud) — check:tour-biz·어드민 /admin/tour 만. 100건/콜.
  //  - 주차(/parking): 전국주차장정보표준데이터(15012896) — load:parking-lots 만(1,000행 × 19콜). 한국공항공사 주차 혼잡도
  //    (15158689)·인천공항 주차 정보(15095047) — 실시간 폴러(PARKING_LIVE_CRON). 환경공단 전기차 충전소(15076352) —
  //    load:ev-chargers(전량 53콜) + 상태 폴러(EV_STATUS_CRON, 개발계정 일 1,000건). 한국교통안전공단 주차정보(15099883,
  //    심의승인) — load:parking-lots 만(시군구 251곳 ≈ 470콜, 개발계정 일 1만 건). docs/PLAN-parking.md
  //  - 전국휴게소정보표준데이터(15025446) — 휴게소 좌표·방향·시설(REST_AREA_CRON, 하루 1콜). 신청 안 된 키면 휴게소를 못 받는다.
  DATA_GO_KR_API_KEY: z.string().default(''),
  // 여행로그(AI 허브 71780 제주·도서, 71779 서부권, 71778 동부권, 71581 수도권) 원본 열람 허용 사용자 id·이메일(쉼표) — 다운로드 승인을 받은
  // 본인만. 비우면 원본 라우트 전부 404.
  TOUR_RAW_USER_IDS: z.string().default(''),
  // 여행로그 썸네일 폴더 — 비우면 data/open/tour/<export>/thumbs(로더 export 폴더). 제주=TOUR_THUMBS_DIR, 그 밖은 TOUR_THUMBS_DIR_<세트 키 대문자>
  // (서부권 _WEST, 동부권 _EAST, 수도권 _CAPITAL — resolveTourThumbsDir). 관리자 인증 라우트로만 서빙.
  TOUR_THUMBS_DIR: z.string().default(''),
  TOUR_THUMBS_DIR_WEST: z.string().default(''),
  TOUR_THUMBS_DIR_EAST: z.string().default(''),
  TOUR_THUMBS_DIR_CAPITAL: z.string().default(''),

  // 기상청 API허브(apihub.kma.go.kr) 인증키 — AWS 매분 관측으로 현재 날씨 보강(선택). data.go.kr
  // 키와 별개. 비우면 /weather/aws 가 enabled=false 로 응답하고 페이지는 보강을 생략한다.
  KMA_APIHUB_KEY: z.string().default(''),
  // 집값 거래 자동 갱신 cron(Asia/Seoul) — 최근 HOUSING_REFRESH_MONTHS 개월 파티션을 다시 받고 통계를
  // 재계산한다(신고 지연 30일·해제 반영). 빈 값이면 끔(스크립트로만 갱신). 예: '0 4 2,17 * *'.
  HOUSING_REFRESH_CRON: z.string().default(''),
  HOUSING_REFRESH_MONTHS: z.coerce.number().int().min(1).max(12).default(3),
  // 주차 실시간 폴러 cron(Asia/Seoul) — 서울 시영 실시간(SEOUL_OPEN_API_KEY)·공항 주차(DATA_GO_KR_API_KEY)를 받아
  // 메모리에 두고 혼잡 이력(요일×시)에 누적한다. 빈 값이면 끔. 전기차 충전기 상태 폴러(period 10분 변경분 → 충전소
  // 집계 갱신)는 EV_STATUS_CRON — 개발계정 일 1,000건이라 10분 간격(하루 ~290콜)이 기본. 테스트에선 등록하지 않는다.
  PARKING_LIVE_CRON: z.string().default("*/5 * * * *"),
  EV_STATUS_CRON: z.string().default("*/10 * * * *"),

  // 고속도로 휴게소(일상지도 '휴게소' 레이어) — 한국도로공사 고속도로 공공데이터 포털(data.ex.co.kr) 인증키. data.go.kr 키와
  // 별개이고 하나로 휴게소 API 전부를 부른다(메뉴·시설·브랜드·위치·유가). 비우면 받지 않는다(받아 둔 파일이 있으면 그것만 쓴다).
  // REST_AREA_CRON(하루 한 번, 약 110콜)·REST_AREA_FUEL_CRON(유가만 3콜)·REST_AREA_NOTICE_CRON(운영 중단·공사 공지만 1콜) —
  // Asia/Seoul, 빈 값이면 끔. listen 할 때만 돈다.
  EX_API_KEY: z.string().default(''),
  REST_AREA_CRON: z.string().default('20 4 * * *'),
  REST_AREA_FUEL_CRON: z.string().default('50 */3 * * *'),
  REST_AREA_NOTICE_CRON: z.string().default('5,35 * * * *'),

  // 서울시 지하철 API — 모두 data.seoul.go.kr(열린데이터광장) 발급. 발급처가
  // 키를 2종으로 쪼개 둔다: '지하철 인증키'는 실시간 swopenAPI(도착/위치) 전용,
  // '일반 인증키'는 openapi.seoul.go.kr:8088 정적(역사마스터) 전용 — 서로 호환
  // 되지 않는다. 각 기능은 자기 키가 빈 값이면 비활성(라우트/스크립트가 503).
  //  - SUBWAY_API_KEY:     실시간 swopenAPI(도착/위치) — 2차~ 라우트가 사용.
  //  - SEOUL_OPEN_API_KEY: openapi 정적(역사마스터) — load:subway-stations 가 사용.
  SUBWAY_API_KEY: z.string().default(''),
  SEOUL_OPEN_API_KEY: z.string().default(''),

  // 음식 카탈로그(food) 적재 소스 키 — 식단 관리. 요청 경로가 아니라 어드민 적재 잡/CLI 만 쓴다.
  // (영양성분 표준데이터 15100070 은 위 DATA_GO_KR_API_KEY.)
  //  - FOOD_RECIPE_API_KEY: 식품안전나라(foodsafetykorea.go.kr) OpenAPI 키 — 조리식품 레시피 DB COOKRCP01.
  //  - MAFRA_API_KEY:       data.mafra.go.kr 키 — 레시피 기본/재료(선택).
  // 비어 있는 소스는 적재 회차에서 오류로 기록하고 건너뛴다(다른 소스는 진행).
  FOOD_RECIPE_API_KEY: z.string().default(''),
  MAFRA_API_KEY: z.string().default(''),

  // 식단 관리 per-user 일일 LLM 호출 한도(인메모리 카운터, Asia/Seoul 기준). 0 이면 무제한.
  // 사용자 트리거 호출이라 계정 동시성 게이트만으론 비용이 안 막힌다.
  MEAL_RECOGNIZE_DAILY_LIMIT: z.coerce.number().int().min(0).default(30),
  MEAL_RECOMMEND_DAILY_LIMIT: z.coerce.number().int().min(0).default(20),
  // 영양제 조언(meal-supplement) — 캐시(같은 날·같은 기록)는 차감하지 않는다.
  MEAL_SUPPLEMENT_DAILY_LIMIT: z.coerce.number().int().min(0).default(10),

  // 정산 영수증 추출(비전 LLM) per-user 일일 한도(KST 자정 기준, SQLite 카운터). 0 이면 무제한.
  // 한 사진에 영수증 N장이면 N회(최대 5) 차감된다.
  SETTLEMENT_EXTRACT_DAILY_LIMIT: z.coerce.number().int().min(0).default(50),

  // 정산 공유 링크 SNS 미리보기(OG)용. 빌드된 웹 index.html 경로 — Fastify 가
  // 읽어 <head> 에 OG 메타를 주입한다. 미설정 시 모노레포 기본 위치
  // (apps/web/dist/index.html) 를 빌드 산출물 기준 상대경로로 탐색.
  WEB_INDEX_PATH: z.string().optional(),
  // 공개 URL/canonical 생성 기준 origin. Cloudflare/Flexible SSL/nginx Host 변형에
  // 흔들리지 않게 SEO 표면은 기본 운영 도메인으로 고정한다.
  PUBLIC_ORIGIN: z.string().url().default('https://ninelife.kr'),
  // OG 기본 이미지. 같은 도메인 정적 파일의 path (또는 절대 URL).
  OG_IMAGE_PATH: z.string().default('/og-default.png'),
});

export type Env = z.infer<typeof EnvSchema>;

const parsed = EnvSchema.safeParse(process.env);
if (!parsed.success) {
  console.error('Invalid environment variables:', parsed.error.flatten().fieldErrors);
  process.exit(1);
}

export const env: Env = parsed.data;
export const isDev = env.NODE_ENV === 'development';
export const isProd = env.NODE_ENV === 'production';
export const isTest = env.NODE_ENV === 'test';
