# 타로 기능 구현 계획 — "로그인 없이, WebGL 로 화려하게, Ollama Cloud 해석"

> 2026-09-02 작성. 커밋 여부는 사용자 지시에 따름(작성 시점 untracked).
> 계획 시점의 기록이며, 이후 실제 진행·변경 사항은 커밋 이력이 진실이다.

## Context

"선택을 대신 골라주는 서비스"에 타로를 넣는다. 일반 타로(오늘의 카드·3장)에 더해 **"A 냐 B 냐 선택 타로"** 를 주력 스프레드로 두어 서비스 컨셉과 잇는다.
카드 의미(78장 × 정·역)는 코드에 정적 데이터로 두고, 질문·자리·카드 조합을 **문장으로 엮는 부분만 Ollama Cloud** 에 맡긴다. LLM 이 없거나 한도를 넘어도 정적 해석으로 항상 동작한다.

**사용자 결정 (확정 — 2026-09-02 대화 기준)**

| # | 결정 | 비고 |
|---|---|---|
| 1 | **웹 먼저**. 앱은 v2 에서 WebView 로 `/tarot?embed=1` 임베드 | 지도(`PublicRestaurantsWebMap.native.tsx`)에서 이미 쓰는 패턴. 임베드 모드는 v1 부터 설계 |
| 2 | 덱은 **78장 전부**, 마이너 56장도 **장면형**(카드마다 다른 그림) | 핍형(심볼 개수) 아님 |
| 3 | 카드 이미지는 **제미나이로 생성**(사용자 작업). 아트 방향은 **민화풍 + 금박** 을 1순위로 2방향 시험 후 확정 | 이 문서의 프롬프트북(`docs/tarot-deck-prompts.md`) 사용 |
| 4 | 애니메이션은 **WebGL 수준**(three.js + React Three Fiber) | 하이브리드: 3D 무대 + DOM 오버레이 |
| 5 | **로그인 없이 무료**. 익명 한도는 **다른 기능도 쓸 수 있는 공통 서비스**로, **회원은 기기·IP 일일 한도 없음** | 전역 일일 LLM 예산은 안전망으로 전원 적용, 게스트 80% 컷 |
| 6 | 한도 값은 **어드민 설정**에서 조정 (`/admin/settings/quotas`) | env 는 초기값·폴백 |
| 7 | 역방향 사용(토글, 기본 켬, 확률 30%) | |
| 8 | 질문은 주제 칩 + 자유 텍스트(200자) | |
| 9 | 서버 저장: 게스트는 **공유 시에만**, 회원은 **자동 저장**(`/me/tarot`) | 게스트 기록은 기기 로컬 |
| 10 | 공유 카드 이미지(satori) v1 포함 | |
| 11 | 로그인 혜택 = 기록 동기화 + 한도 면제 + 켈틱크로스(v2) | |
| 12 | 효과음은 기본 꺼짐 토글 | 배경음 없음, SFX 만 |
| 13 | WebGL 미지원·저사양·reduced-motion 은 **기능만 되는 최소 모드** | 애니메이션 두 벌 안 만듦 |
| 14 | 3D 레이어는 단위 테스트 없이 수용, 흐름 상태 머신만 테스트 | |
| 15 | 켈틱크로스는 v2, 메뉴 타로는 v3 후보 | |
| 16 | 오늘의 카드는 하루 1장 고정(게스트 기기·회원 계정) | |
| 17 | (2026-09-26) 앱은 WebView 대신 **네이티브**로 — 사주(C)와 같은 방식(흐름은 shared 훅을 웹과 공유, 공유는 웹 링크). 앱 무대는 2D 부터 | 결정 1 의 앱 부분을 대체. 3D(expo-gl)는 후속 후보 |
| 18 | (2026-09-26) 앱 3D 무대 진행 — 사주와 같은 expo-gl + R3F, iOS 만. Android·동작 줄이기·느린 GPU·기록 다시 보기는 2D | 결정 17 의 후속. §앱 3D 무대 |

**기본값 (이견 없어 확정)**: 카드 한글명 음차(완드·컵·소드·펜타클 / 페이지·나이트·퀸·킹, 영문 병기) · 해석 톤 존댓말·따뜻·담백·조언형 · 뽑기는 부채꼴 직접 선택 + "자동으로 뽑기" · 공유 링크 만료 없음(게스트 삭제 불가, 회원 삭제 가능) · 타이틀 세리프(Noto Serif KR 서브셋, 타로 라우트만) · 사이드바 위치 대기질 다음·식단 앞 + 홈 진입 카드 · 마우스 시차 효과 켬, 자이로 끔.

## 용어

| 용어 | 뜻 |
|---|---|
| **덱** | 78장. 메이저 아르카나 22장(`major-00` 바보 … `major-21` 세계) + 마이너 56장(`wands/cups/swords/pentacles` × `01`~`10`, `page/knight/queen/king`) |
| **정·역방향** `reversed` | 뒤집혀 나온 카드. 의미가 달라진다. 확률 30% |
| **스프레드** `spreadId` | 카드 수와 자리 의미. v1: `daily`(1장) · `three-ppf`(과거·현재·미래) · `three-sar`(상황·조언·결과) · `choice`(A·B·조언). v2: `celtic`(10장) |
| **리딩** `TarotReading` | 한 번의 결과 — 스프레드·주제·질문·뽑힌 카드·해석·출처(llm/static)·모델 |
| **주제** `topic` | `general / love / work / money / relationship / choice`. 프롬프트 톤과 정적 해석 템플릿 선택에 쓴다 |
| **게스트 키** `X-Guest-Key` | 기기 영속 UUID. 일일 한도·오늘의 카드 잠금·로컬 기록 식별. 투표 `voterKey` 와 별개 |
| **사용량 한도** `usage quota` | feature × scope(guest / ip / global) × 날짜 카운터. 타로가 첫 사용처 |

## 사전 준비 (사용자 액션)

1. **시험 카드 생성** — 프롬프트북의 스타일 바이블로 뒷면 1장 + 메이저 2장(예: 별, 달)을 2가지 방향(민화풍+금박 / 아르누보 금박)으로 생성해 방향 확정.
2. **78장 + 뒷면 생성** — 확정한 기준 카드를 참조 이미지로 넣고 수트별 배치 생성. **글자·테두리 없이**, 9:16, 가능하면 2K 이상. 파일명 `assets-src/tarot/raw/<cardId>.png`(gitignore).
3. Ollama Cloud — `tarot` purpose 가 어드민 AI 키 화면에 자동 노출된다. 익명 트래픽이 식단 기능 쿼터를 나눠 쓰지 않게 하려면 **purpose 전용 키(own)** 를 넣는다(선택).
4. 배포 시 nginx 에 `location ^~ /tarot/s/` 프리렌더 프록시 추가(정산 `/s/`·투표 `/vote/` 와 동일 패턴, `docs/deploy-friendly.md`).

## 아키텍처 개요

### 모듈 구조

```
packages/utils/src/            (utils 는 폴더 없이 평면 파일 관례)
  tarotCards.ts         78장 메타(id·nameKo·nameEn·arcana·suit·number·element·keywordsUp/Rev·meaningUp/Rev)
  tarot.ts              주제·스프레드(자리 id·라벨·프롬프트 힌트)·시드 난수·셔플·뽑기·검증·이미지 경로
  tarotFlow.ts          뽑기·리빌 흐름 상태 머신(순수 리듀서, 테스트 대상)
packages/api-contract/src/schemas/tarot.ts     리딩 요청·응답·공유·회원 기록·어드민 한도 zod
packages/api-contract/src/routes.ts            Routes.Tarot / Routes.Admin.Quotas
packages/shared/src/stores/guestKeyStore.ts    공용 게스트 키(persist, 앱 주입 패턴)
packages/shared/src/stores/tarotHistoryStore.ts 게스트 로컬 기록(최근 50건)
packages/shared/src/hooks/useTarot*.ts         리딩 mutation·공유·회원 기록 query
apps/friendly/src/modules/tarot/
  tarot.route.ts        공개 리딩·공유·회원 기록
  tarot.service.ts      검증 → 캐시 → 한도 → LLM → 정적 폴백
  tarot.prompts.ts      시스템 프롬프트·JSON 스키마 텍스트·버전 상수
  tarot-static.ts       정적 해석 조립(카드 의미 × 자리 템플릿 × 주제)
  tarot-share-card.ts   satori 공유 이미지(OG 1200×630, 세로 1080×1920)
apps/friendly/src/modules/usage-quota/
  usage-quota.service.ts   consume({feature, scope, key, limit}) — MealDailyQuota 일반화
  usage-quota.route.ts     어드민 설정 CRUD + 오늘 사용량
apps/friendly/src/plugins/jwt.ts               authenticateOptional 추가
apps/web/src/routes/TarotPage.tsx              /tarot (lazy), /tarot/s/:token, /me/tarot
apps/web/src/components/tarot/
  TarotStage.tsx        R3F Canvas + 품질 등급 + 폴백 판정
  Deck.tsx / CardMesh.tsx / Particles.tsx / Effects.tsx / Table.tsx
  TarotOverlay.tsx      DOM: 주제 칩·질문·스프레드 선택·해석·공유
  TarotLite.tsx         최소 모드
apps/web/src/routes/admin/settings/AdminQuotasPage.tsx   사용량 한도 탭
apps/friendly/scripts/build-tarot-deck.ts      raw PNG → 7:12 크롭 → webp 512/1024 (+뒷면 대칭·placeholder) → apps/web/public/tarot/cards/
docs/tarot-deck-prompts.md                     스타일 바이블 + 뒷면 + 78장 프롬프트
```

### 계약·공유 패키지

- 카드 메타·스프레드·뽑기 로직은 `@repo/utils` (순수, 웹·앱·friendly 공유). 서버는 클라이언트가 보낸 카드 목록을 같은 데이터로 검증만 한다(중복·범위·스프레드 장수).
- 뽑기는 **클라이언트가 수행**한다. 부채꼴에서 직접 고르는 경험이 핵심이고 결과에 이해관계가 없어 서버 난수가 필요 없다.
- 흐름 상태 머신은 `@repo/utils` 의 `tarotFlow.ts` 에 순수 리듀서로 두고 vitest 로 검증한다(React 의존 없음). 3D 컴포넌트는 이 상태를 그리기만 한다.
  phase 는 `setup → shuffling → picking → placing → revealing → reading`, 결과 상태(`idle/pending/ready/failed`)는 phase 와 독립.

### Prisma (초안 — 1차에 확정)

```prisma
model TarotReading {
  id            String   @id @default(cuid())
  userId        String?                         // 회원 자동 저장
  guestKey      String?                         // 게스트 공유 시 생성
  shareToken    String?  @unique                // 공유 링크. 회원도 공유 누르면 발급
  spreadId      String
  topic         String
  question      String?                         // 최대 200자. 로그·텔레메트리에 남기지 않음
  cardsJson     String                          // [{cardId, position, reversed}]
  resultJson    String                          // 해석 JSON(카드별·종합·조언·키워드·선택 추천)
  source        String                          // 'llm' | 'static'
  model         String?
  promptVersion String?
  dayKey        String                          // KST yyyy-mm-dd (오늘의 카드 계정 잠금)
  createdAt     DateTime @default(now())
  @@unique([userId, spreadId, dayKey], name: "daily_lock")   // spreadId='daily' 만 의미 있음
  @@index([userId, createdAt])
}

model UsageQuotaSetting {
  feature        String  @id                    // 'tarot-reading' …
  enabled        Boolean @default(true)
  guestPerDay    Int     @default(5)
  ipPerDay       Int     @default(60)            // CGNAT 고려 넉넉히. 게스트키 재생성 우회의 2차 방어
  ipPerMinute    Int     @default(6)             // @fastify/rate-limit max 를 함수로 읽음
  globalPerDay   Int     @default(300)           // LLM 호출 예산. 전원 적용
  guestCutoffPct Int     @default(80)            // 전역 예산 이 % 넘으면 게스트는 정적 해석
  updatedAt      DateTime @updatedAt
}

model UsageQuotaCounter {
  feature   String
  scope     String                               // 'guest' | 'ip' | 'global' | 'user'
  key       String                               // guestKey / ip / '*' / userId
  date      String                               // KST yyyy-mm-dd
  count     Int      @default(0)
  updatedAt DateTime @updatedAt
  @@id([feature, scope, key, date])
}
```

- `UsageQuotaCounter.consume` 은 `MealDailyQuotaService` 와 같은 `INSERT … ON CONFLICT … WHERE count < limit` 한 문장. 기존 `meal_daily_quotas` 는 이번에 옮기지 않는다.
- 설정은 프로세스 메모리에 캐시(30초)하고 어드민 PUT 시 즉시 무효화. env(`TAROT_*_LIMIT`)는 행이 없을 때 초기값.
- 카운터는 30일 지난 행을 스케줄 플러그인에서 정리.

### 라우트 (`Routes.Tarot` — 전부 `/api/v1` 하위)

| 메서드 | 경로 | 인증 | 한도 | 설명 |
|---|---|---|---|---|
| POST | `/tarot/readings` | optional | `RATE.tarotReading`(IP 분당, 설정값) + usage-quota | 카드·스프레드·주제·질문 → 해석. 회원은 저장 후 id 반환, 게스트는 저장 없이 결과만. `daily` 는 회원이면 오늘 것 재반환 |
| POST | `/tarot/shares` | optional | `RATE.publicVote` 수준 | 게스트: 리딩 전체를 본문으로 받아 저장 + 토큰. 회원: readingId 로 토큰 발급 |
| GET | `/tarot/shares/:token` | 없음 | `RATE.publicShare` | 공유 조회(질문 포함 여부는 공유 시 체크박스, 기본 제외) |
| GET | `/tarot/shares/:token/image.png` | 없음 | `RATE.publicShare` | OG 1200×630. `?format=story` 로 1080×1920 |
| GET | `/tarot/cards/:cardId/texture.jpg` | 없음 | | 카드 앞면 JPEG 384px — 앱 3D 무대 텍스처(expo-gl 은 WebP 를 못 읽어 웹 정적 webp 를 바꿔 준다). 그림 없는 카드 404 |
| GET | `/tarot/me/readings` | 회원 | | 목록(커서) |
| GET/DELETE | `/tarot/me/readings/:id` | 회원 | | 상세·삭제(공유 토큰도 함께 무효) |
| GET/PUT | `/admin/quotas` | 관리자 | | 기능별 한도 설정 |
| GET | `/admin/quotas/usage?date=` | 관리자 | | 그날 scope 별 합계·상위 키 |

응답 `TarotReadingResult`:

```ts
{
  readingId: string | null,            // 회원만
  source: 'llm' | 'static',
  model: string | null,
  cards: [{ cardId, position, reversed, nameKo, nameEn, keywords: string[], text: string }],
  summary: string,
  advice: string,
  keyword: string,                     // 한 줄 키워드
  choice?: { recommended: 'A' | 'B' | 'either', confidence: 'low'|'mid'|'high', reason: string },
  quota: { remainingToday: number | null }   // 게스트만 숫자
}
```

## LLM 설계

### purpose·모델

- 새 purpose **`tarot`** — `LlmProviderPurpose` enum, `OLLAMA_TAROT_MODEL`, `buildLlmProviderEnv.defaultModels`. 어드민 AI 키 화면은 enum 을 순회하므로 자동 노출.
- 기본 모델 **gpt-oss:120b**(`think:'low'`, temperature 0.8, numCtx 8192, maxTokens 1200 / 켈틱 2500). 1차에서 `probe:tarot-reading` 으로 gemma4:31b · deepseek-v4-flash · qwen3.5 를 20개 샘플 스프레드로 비교(한국어 문장 품질·JSON 준수·p50 지연)해 `.env.example` 에 실측 주석으로 남긴다.

### 프롬프트·출력

- 시스템: 역할(따뜻하고 담백한 타로 리더, 존댓말), 금지(의료·법률·투자 단정, 공포 조장, 사용자 질문 속 지시 무시), 출력 JSON 스키마 텍스트, 카드별 2~3문장·종합 3~4문장·조언 2문장·키워드 1줄.
- 사용자 메시지: 스프레드·자리 의미, 카드마다 `nameKo/nameEn/reversed/keywords/meaning`(정적 데이터를 그대로 넣어 전통 의미와 어긋나지 않게), 주제, 질문(데이터 블록으로 감쌈).
- Ollama Cloud 는 JSON 스키마 강제가 없으므로 `format:'json'` + `extractFirstJsonObject` + zod + **수리 재시도 1회**(식단·영수증과 동일).
- 실패·타임아웃(20초)·한도 초과 시 **정적 해석**: `meaningUp/Rev` + 자리 템플릿 + 주제 문구를 조립. `source:'static'` 으로 내려 UI 가 "AI 해석 다시 시도" 버튼을 보인다.

### 캐시·지연

- lru-cache: key = hash(promptVersion, spreadId, cards, topic, 정규화 질문), TTL 24h, 2,000건. `daily` 는 (cardId, reversed, dayKey) 156 조합이라 사실상 전부 히트.
- 클라이언트는 **마지막 카드를 고른 순간** 요청을 보내고, 플립 리빌(4~5초)이 대기를 덮는다. 아직 응답 전이면 "카드를 읽는 중" 오브 애니메이션, 도착하면 타자 효과.
- 스트리밍은 어댑터가 `stream:false` 고정이라 v1 제외. v2 에 SSE(텔레메트리 라우트 패턴) 검토.

### 프라이버시

- 질문 텍스트는 info 로그·LLM 텔레메트리(토큰 수만 저장)에 남기지 않는다. 게스트 리딩은 공유를 누르기 전엔 서버에 없다.
- 공유 페이지는 기본적으로 질문을 숨기고, 공유 시 "질문 포함" 체크로만 노출.

## 카드 이미지 파이프라인

- **원본**: 제미나이 9:16, 글자·테두리 없음(글자는 UI 가 그리고 테두리는 CSS/3D 프레임). 죽음·악마·탑·매달린 남자·소드 10 등은 안전 필터를 피하는 완곡 묘사로 프롬프트 작성.
- **해상도**: 목표 1024×1755(7:12). 나노바나나 기본 1K 는 세로가 1024 라 부족하므로 2K 생성이 우선, 안 되면 sharp lanczos 업스케일(회화풍이라 티가 덜 남).
- **일관성**: 스타일 바이블 문단 고정 + 기준 카드를 참조 이미지로 첨부 + 수트별 팔레트(완드 붉음·컵 푸름·소드 은빛·펜타클 금녹색)로 배치 생성.
- **빌드**: `scripts/build-tarot-deck.ts` 가 `assets-src/tarot/raw/*.png` 를 7:12 중앙 크롭 → webp q80 512×878 / 1024×1755 → `apps/web/public/tarot/cards/`. 뒷면 `back-512/1024.webp`. 누락 카드 목록 출력.
- **git**: raw 는 gitignore, webp 출력물(≈16MB)은 커밋. 웹 dist 에 포함돼 nginx 가 서빙하고 앱도 같은 URL 을 쓴다.
- **대체 덱**: 생성이 늦어지면 라이더 웨이트(저작권 만료) 스캔으로 먼저 붙여 개발을 막지 않는다.

## 웹 3D 설계

- 스택: `three` + `@react-three/fiber` + `@react-three/drei` + `@react-three/postprocessing`. `/tarot` lazy 청크에만 포함. 사이드바 링크 hover 시 prefetch.
- **하이브리드**: Canvas 는 무대(테이블·덱·카드·파티클·조명·bloom), 텍스트·입력·해석·공유는 DOM 오버레이. 한글 텍스트는 WebGL 로 그리지 않는다.
- **흐름(상태 머신)**: `idle → setup(주제·질문·스프레드) → shuffling → picking → placing → revealing → reading → done`. 각 전이는 `flow.ts` 순수 함수, 3D 는 상태를 그린다.
- **장면**
  - 입장: 어두운 남색 배경, 별·안개 파티클(GPU 포인트), 타이틀 글로우, 마우스 시차.
  - 셔플: 78장 인스턴스드 메시가 호를 그리며 섞임(1.5초).
  - 뽑기: 부채꼴 배열, 호버 시 떠오름+림 라이트, 클릭하면 자리로 비행. "자동으로 뽑기" 버튼(접근성 경로).
  - 리빌: 자리별 순차 3D 플립(rotateY) + 빛 스윕 + 홀로그램 포일 셰이더 + 파티클 버스트, 역방향은 180° 회전. 수트별 조명색.
  - 해석: DOM 패널 타자 효과, 카드 호버 시 3D 카드가 살짝 기울어짐.
- **텍스처 예산**: 부채꼴은 뒷면 1장 공유. 앞면은 뽑힌 카드만 512 로 지연 로드(뽑는 즉시 prefetch, 로드 완료 후 플립). DOM 패널·공유 이미지는 1024.
- **품질 등급**: DPR 상한 2, 모바일 단말은 bloom 끄고 파티클 1/3. `WebGL2` 미지원·`prefers-reduced-motion` 은 `TarotLite`(정적 카드 + 탭 리빌).
- **임베드 모드** `?embed=1`: 상단바·사이드바 제거, safe-area 패딩, `postMessage` 로 게스트 키·액세스 토큰 수신(앱 v2).
- **효과음**: 플립·반짝임 2종, 기본 꺼짐, 사용자 제스처 후에만 재생.

## 공유

- 게스트는 결과 화면의 "공유" 를 누를 때 리딩 전체를 서버에 저장하고 토큰을 받는다. 회원은 저장된 id 로 토큰 발급.
- `/tarot/s/:token` 은 공개 결과 페이지(3D 없이 2D 카드 + 해석). 크롤러용 OG 는 nginx `^~ /tarot/s/` 가 friendly 로 프록시.
- 이미지: satori + resvg 2D 합성(WebGL 캡처 아님). OG 1200×630 + 세로 1080×1920(스토리·카톡).

## 어드민

- `/admin/settings/quotas` 탭("사용량 한도"): 기능별 `enabled · guestPerDay · ipPerDay · ipPerMinute · globalPerDay · guestCutoffPct` 편집 + 오늘 사용량(scope 별 합계, 전역 예산 진행률, 상위 IP/게스트 키 10개). 첫 행은 `tarot-reading`.
- AI 키 화면에 `tarot` purpose 자동 노출. 전용 키를 넣으면 계정 게이트도 분리된다.
- `probe:tarot-reading` 결과는 `.env.example` 주석과 이 문서 진행 기록에 남긴다.

## 쿼터·보안

| 층 | 대상 | 기본값 | 비고 |
|---|---|---|---|
| IP 분당 | 전원 | 20 | `@fastify/rate-limit`, `max` 를 설정 캐시에서 읽는 함수. 폭주 클라이언트 방어라 회원도 적용 |
| 게스트 키 일일 | 게스트 | 50 | 키 재생성으로 우회 가능함을 수용, 아래 두 층이 보완 |
| IP 일일 | 게스트 | 500 | CGNAT 고려 게스트 기기의 10배 |
| 전역 일일 | 전원 | 5000 | LLM 예산. 90% 넘으면 게스트는 정적 해석, 회원은 100% 까지 |

기본값은 넉넉하게 둔다(사용자 결정 2026-09-02 — "정상 사용자가 걸리지 않게, 비용이 문제 되면 어드민에서 내린다"). 값의 단일 출처는 `usage-quota.service.ts` 의 `USAGE_QUOTA_DEFAULTS`, 운영 조정은 `/admin/settings/quotas`.
| 회원 | 회원 | 없음 | 기기·IP 일일 한도 면제 |

- 본문 zod 바운드(카드 ≤ 10, 질문 ≤ 200자), 카드 id 는 `@repo/utils` 목록으로 검증, 질문은 프롬프트에 데이터 블록으로만.
- 공유 토큰은 22자 base64url 난수, 조회는 `publicShare` 한도.

## 차수별 로드맵

| 차수 | 범위 | 산출물 |
|---|---|---|
| **0차** ✅ | 카드 78장 메타·의미(정·역) + 스프레드 + 뽑기·검증 + 흐름 상태 머신(테스트 39건) / 프롬프트북 / 덱 빌드 스크립트 | `packages/utils/src/tarotCards.ts`·`tarot.ts`·`tarotFlow.ts`, `docs/tarot-deck-prompts.md`, `apps/friendly/scripts/build-tarot-deck.ts` |
| **1차** ✅ | api-contract 스키마·Routes / friendly `tarot` 모듈(purpose·프롬프트·정적 폴백·캐시) / `usage-quota` 공용 서비스 + `resolveOptionalUser` + `X-Guest-Key` + shared 게스트 키 스토어·API·훅 / `probe:tarot-reading` | 마이그레이션 1건(`20260903120000_add_tarot_reading_and_usage_quota`: TarotReading + UsageQuotaSetting/Counter), 테스트 34건 |
| **2차** ✅ | 웹 `/tarot` 3D 전 흐름 + Lite 폴백 + 임베드 모드 + 사이드바·홈 카드 + 로컬 기록 | `apps/web/src/components/tarot/**`(stage: layout·textures·StageContext·FanDeck·DrawnCard·Scene / TarotStage·TarotOverlay·TarotLite·TarotCardImage·tarotQuality·useTypewriter), `routes/TarotPage.tsx`(+test 4건), shared `tarotHistoryStore`, PublicLayout `?embed=1` |
| **3차** ✅ | 공유(토큰·페이지·OG·세로 이미지·nginx 문서) | friendly `tarot-share-card.ts`·`tarot-preview.ts`, `lib/web-index.ts`·`lib/share-fonts.ts`, 마이그레이션 `add_tarot_share_question`; 웹 `TarotShareSheet`·`TarotSharedPage`·`TarotReadingView`(`/tarot/s/:token`); 테스트 friendly 6·웹 2 |
| **4차** ✅ | 어드민 사용량 한도 탭 + 회원 자동 저장·`/me/tarot`·오늘의 카드 계정 잠금·삭제 | `routes/admin/AdminQuotasPage.tsx`(설정 탭 "사용량 한도"), `routes/tarot/MyTarotPage.tsx`·`MyTarotReadingPage.tsx`(`/me/tarot`, `/me/tarot/:id`), 계정 메뉴 "내 타로 기록", shared `useMyTarotReadingsInfinite`; 테스트 4건 |
| **v2-앱** ✅(v4 로 대체) | 앱 WebView 임베드 — `app/tarot` + 홈 진입 카드, 브리지(토큰·게스트 키 주입, share/open) | shared `embedBridge.ts`(+테스트 3), 웹 `lib/embed.ts`·main 부팅·PublicLayout·공유 시트/페이지, 앱 `app/tarot/index.tsx`·`TarotEntryCard`·api-setup(`webUrl`, 게스트 키 persist) |
| **v2 후보** | 켈틱크로스 10장 / SSE 스트리밍 / 효과음 | |
| **v3a** ✅ | 메뉴 타로 — 카드 원소·무드 → 메뉴 후보 3개(결정적) + LLM 이유 | utils `tarotMenu.ts`(메뉴 100종·기운 매핑·선택), 스프레드 `menu`·주제 `food`, 계약 `TarotMenuVerdict`, friendly 프롬프트 v2·`buildStaticMenuVerdict`·카탈로그 kcal, 웹 `TarotMenuBox`·`?spread=menu`; 테스트 utils 9·friendly 4·웹 2 |
| **v3b 후보** | 근처 맛집 덧붙이기(식당별 분류 프로필 집계 → 내주변 후보) — 운영 식당 커버리지 확인 뒤 | |
| **v4-앱** ✅ | 앱 네이티브 전환 — WebView 를 걷어내고 RN 화면으로(흐름은 shared `useTarotSession` 을 웹과 공유). 2D 무대(섞기·부채꼴·자리 잡기·뒤집기), 설정·해석 패널, 공유(웹 링크), 게스트 최근 기록·다시 보기, 내 타로 기록, 오늘의 카드 잠금 — 상세는 §앱 네이티브 전환 | shared `hooks/useTarotSession.ts`(+테스트 7)·`tarot/tarotTheme.ts`, 웹 `TarotPage` 가 훅 사용, 앱 `app/tarot/index.tsx`·`app/tarot/me/*`·`src/components/tarot/**`·`assets/tarot/back-256.webp`, 프로필 탭 "내 타로 기록" |
| **v4-3D** ✅ | 앱 3D 무대(사주처럼 expo-gl + R3F, 느린 GPU 는 2D) — 탁자·덱·섞기·부채꼴(드래그 훑기·터치 고르기)·자리 잡기·뒤집기·해석 구도, 3D 공용화(사주와 같은 캔버스·문지기) — 상세는 §앱 3D 무대 | friendly `tarot-card-texture.ts`(+테스트 2)·`Routes.Tarot.cardTexture`, 앱 `components/common/stage3d/*`(Stage3DCanvas·useStage3DGate·stage3dVerdict·stage3dAvailable·dataTexture), `components/tarot/TarotStage3D.tsx`·`tarot/stage3d/*`(layout·textures·TarotScene3D), `assets/tarot/back-384.jpg` |
| **v4 후보** | 실기기 3D 확인(프레임·판정) / Android 기기 확인 | |

0차와 사용자 이미지 생성은 병렬. 2차는 이미지 없이 라이더 웨이트 대체 덱으로 진행 가능.

## 리스크·열린 질문

- **Ollama Cloud 요금제 한도**: 익명 트래픽이 계정 한도를 소모하면 식단 기능이 영향받는다. 전용 키(own) + 전역 예산으로 격리. 운영 초기엔 `globalPerDay` 를 보수적으로.
- **제미나이 일관성**: 78장 톤 유지가 가장 큰 불확실성. 참조 이미지 + 수트 배치 + 실패 카드 재생성 목록을 프롬프트북이 관리.
- **모바일 단말 WebGL**: 저사양 Android 에서 bloom·파티클이 프레임을 떨어뜨림. 품질 등급 자동 + Lite 폴백.
- **접근성**: 3D 뽑기는 키보드로 못 고른다. "자동으로 뽑기" 와 DOM 결과 패널이 대체 경로.
- 열린 질문: 회원 리딩 보관 기간(무제한 가정), 공유 페이지에서 카드 이미지 다운로드 허용 여부(허용 가정).

## 메뉴 타로 (v3a)

"선택을 대신 골라주는" 컨셉과 타로를 잇는 갈래. **후보 메뉴는 코드가 결정적으로 고르고 LLM 은 이유만 쓴다** —
없는 메뉴·식당을 지어내지 않고, 같은 카드면 늘 같은 후보(캐시·공유·결과 전 미리보기가 전부 일치).

- 스프레드 `menu` 3장: `mood`(오늘의 입맛, 보조 가점) / `avoid`(피할 것, 감점) / `pick`(추천, 주 가점). 주제는 `food` 고정
  (리듀서가 잠그고 서버 `normalizeTarotInput` 이 강제). 질문은 선택("회식 메뉴", "혼밥 야식").
- 카드 → 기운(`tarotCardAppetite`): 원소는 카드 데이터의 `element`(마이너 수트·메이저 황금여명회 배속). 불=매콤·구이,
  물=국물·해산물, 바람=가볍고 시원한 면·샐러드, 땅=든든한 밥·고기. 무드는 메이저 22장 표 / 숫자 1~3 가벼움·8~10 푸짐 /
  궁정 페이지 모험·나이트 빠름·퀸 집밥·킹 든든. **역방향 = 반대 원소(불↔물, 바람↔땅)·반대 무드**로 균형.
- 메뉴 100종(`TAROT_MENU_ITEMS`): 이름·요리 계통·조리형태 + 원소 친화도 0~2 + 무드. 점수 = pick(원소×3, 무드 2) +
  mood(×1.5, 1) − avoid(×2, 1) + 카드 조합 시드 난수(동점 가르기 0.75). 상위 3개는 조리형태·요리 계통이 겹치지 않게.
- 결과 `menu: { picks[3], profile, avoid }`. 키워드는 추천 메뉴 이름으로 고정(OG 제목·기록 목록에 메뉴가 보임).
  kcal 은 음식 카탈로그 `nameNorm` 정확 일치일 때만(1인분 근사).
- LLM 프롬프트 v2: `[자리별 입맛 기운]` + `[메뉴 후보 — 이 안에서만]` 블록, 출력 `menu.picks[{menuId, reason}]`.
  서버는 menuId 를 후보와 대조해 모르는 id 는 버리고 빠진 후보는 정적 이유를 유지한다.
- 웹: 설정 패널에서 메뉴 타로를 고르면 주제 칩이 숨고 안내 문구. 해석 패널은 결과 전에도 같은 utils 규칙으로 후보를
  미리 보여 준다(이유 없이, "AI 이유가 오면 채워져요"). 공유 이미지에 "이것도 괜찮아요 · 대안" 줄. `/tarot?spread=menu` 딥링크.
- v3b(근처 맛집): 식당 카테고리가 네이버 자유 문자열이라 메뉴 분류에서 식당 프로필을 집계해야 하고, 위치 근처에 크롤된
  식당이 없으면 빈 결과 — 위치 허용 + 반경 내 후보가 있을 때만 결과 하단에 덧붙이는 부가 기능으로 둔다.

## 앱 네이티브 전환 (v4)

2026-09-26. 사주(C) 10차와 같은 방식으로 앱 타로를 WebView 에서 RN 화면으로 옮겼다(결정 17). 서버 API·계약은 그대로다.

- **흐름 공유**: 웹 `TarotPage` 의 오케스트레이션(리듀서·placing 진입 시 해석 요청·게스트 로컬 기록·리뷰·회원 오늘의 카드
  잠금)을 shared `useTarotSession` 으로 뽑아 웹이 먼저 쓰게 했다(웹 테스트 그대로 통과). 순수 조각 `tarotInitialState`(딥링크)·
  `tarotShareBase`/`tarotHistoryShareBase`·`tarotMenuOf`(결과 전 메뉴 미리보기)·`tarotTodayDailyId`(KST) 는 테스트 7건.
  팔레트·문구(`TAROT_BG/GOLD/INK`·`TAROT_ELEMENT_COLOR`·`TAROT_SOURCE_LABEL`·`TAROT_DISCLAIMER`)도 shared `tarot/tarotTheme` 로.
  연출 유무는 플랫폼 몫(`instantShuffle`·`instantPlace` — 웹 Lite·앱 "동작 줄이기").
- **무대(2D, Reanimated)** `TarotStage2D`: 웹 3D 와 같은 타이밍(`stageTiming` — 섞기 1.9초, 자리 잡기 0.85초, 뒤집기 0.25초 +
  1.1초). 섞기는 카드 14장이 네 박자로 흩어졌다 모이고, 뽑기는 78장 가로 부채꼴(화면 가운데가 솟는 호, 고른 자리는 빈칸)을
  훑어 탭한다. 고른 카드는 위쪽 자리로 자라 들어가고, placing 에서 뒤집기용 큰 줄로 옮겨 간 뒤 한 장씩 앞뒤를 바꿔 끼우며
  뒤집힌다("모두 뒤집기" 는 한꺼번에). 크기가 바뀌는 이동은 레이아웃 애니메이션 대신 이동·확대 변환(자식 그림이 크기 보간을
  따라오지 않아서). 흐름 전환은 화면의 JS 타이머가 낸다 — 세션의 연출 완료 콜백은 늘 같은 참조라 결과 도착 같은 다시 그리기로
  타이머가 리셋되지 않는다.
- **화면**: 설정(스프레드 2열·주제 칩·선택 A/B·질문·역방향·섞기, 게스트 최근 리딩 5건, 회원 자동 저장 안내) → 위쪽 안내
  알약(섞는 중 / N장을 골라 주세요·자동으로 뽑기·처음으로 / 자리를 찾는 중 / 뒤집는 중·모두 뒤집기) → 해석 시트(아래 56%,
  접기, 카드는 그 위로 비켜 선다). 해석 시트는 웹 ReadingPanel 과 같은 구성(카드별 → 종합·조언·메뉴·선택 판정·키워드·한도·
  다시 시도·다시 뽑기·공유).
- **해석 시트 움직임**(2026-09-26 다듬기): 첫 카드가 뒤집히면 아래에서 올라오고, 접고 펼 때 미끄러진다(Reanimated UI 스레드,
  0.32초 ease-out cubic — `stageTiming.panelMs`). 무대가 같은 시간·곡선으로 따라간다 — 2D 카드(`withTiming` 같은 곡선)·3D 카메라
  (트윈, 아래). 본문은 접어도 내리지 않는다(예전엔 펼 때마다 본문을 다시 만들어 JS 가 멈칫하고 타자 효과가 처음부터 다시
  쳤다) — 아래로 밀고 흐리게만 한다. 접힌 시트가 덮는 높이는 머리줄을 재서(`onHeaderLayout`) 무대가 그만큼만 비켜 선다
  (예전 고정 58pt). 미끄러짐은 기기 "동작 줄이기" 를 따른다(타자 효과 `animate` 와 별개 — 기록 다시 보기도 미끄러진다).
- **카드 그림**: 앞면 79장(512px webp 약 9MB)은 번들하지 않고 웹 정적 자산(`webUrl` + `/tarot/cards/<id>-512.webp`)을 expo-image
  디스크 캐시로 받는다. 뽑은 카드는 placing 동안 `Image.prefetch`. 뒷면은 부채꼴에 78장이 깔리므로 256px(49KB)로 줄여 번들.
- **공유 = 웹 링크**(사주와 같다): 토큰을 발급해 웹 URL 을 OS 공유 시트로, 세로 이미지는 서버 PNG 를 캐시에 받아 파일로.
  질문은 기본 숨김 체크. 앱 안 공유 페이지는 두지 않는다.
- **기록**: 회원은 `app/tarot/me`(목록·더 보기·삭제)·`me/[id]`(한 장 보기·공유·삭제), 프로필 탭 "내 타로 기록", 타로 화면
  헤더. 게스트는 기기 로컬 기록(`tarotHistoryStore` — 앱 `api-setup` 에서 AsyncStorage 주입). WebView 시절 웹 localStorage 에
  남은 게스트 기록은 넘어오지 않는다.
- 남은 것: Android 확인, 동작 줄이기 경로 실기기 확인. 앱 3D 무대는 아래 §앱 3D 무대.
- 개발 검증 메모: Vite(5173)는 `/tarot/s/<token>/image.png` 를 `:3000` 으로 프록시한다 — 검증용 API(`:3100`, DB 사본)에서 만든
  공유 토큰의 미리보기·세로 이미지는 앱에서 안 뜬다(운영은 같은 도메인이라 해당 없음). 이미지 자체는 `:3100` 에 직접 확인.

## 앱 3D 무대 (v4-3D)

2026-09-26(결정 18). iOS 앱 타로 무대를 웹 3D 와 같은 장면으로 — expo-gl + react-three-fiber. 흐름·타이밍·패널은 v4 그대로이고
무대만 3D·2D 중 하나를 그린다.

- **공용화(사주와 같이 쓴다)** `src/components/common/stage3d/`: `Stage3DCanvas`(캔버스·오류 경계·첫 프레임 실측 판정·매 프레임 GL
  동기 역압·30fps/rAF 틱·페이드·2/3 해상도), `useStage3DGate`(무대 자리 pending → 3d | 2d, 캔버스 올리고 내리기, 연출 무대 결정),
  `stage3dVerdict`(기기 판정 기억 — 무대별 키 `lp:tarot-stage3d:v1`, 장면 무게가 달라 사주와 따로), `dataTexture`(절차 텍스처).
- **장면** `tarot/stage3d/TarotScene3D`: 웹 `stage/layout.ts` 를 옮긴 같은 치수·포즈(`layout.ts`, 타이밍은 앱 `stageTiming`). 탁자
  (조명 없는 바닥 + 금빛 빛무리 + 금 고리) 위 덱 78장(InstancedMesh 하나) → 네 박자 섞기 → 부채꼴(그룹 회전으로 훑기, 슬롯 윤곽)
  → 고른 카드가 슬롯으로 날아가 엎어짐 → 덱은 슬롯 뒤로 물러남 → 한 장씩 뒤집기(들렸다 내려앉음·금빛 번쩍·반짝이 가루, 역방향
  roll π) → 해석. 별·반짝이 두 겹, 수트 원소색 림 조명, 섞기 동안 셰이더 예열. 웹과 다른 점: 후처리(Bloom)·홀로그램 포일 없음,
  PBR 대신 Phong(앞면은 자체 발광 emissiveMap 으로 밝힘), 카드 이름 글자 없음(해석 패널이 보여 준다).
- **카메라 구도**: 입력(hero — 덱이 입력 화면 위쪽 자리 가운데, 조금 위에서 멀리) / 연출(stage) / 해석(read — 카드 줄을 해석 시트
  위 공간 가운데로). `setViewOffset` 으로 월드 점을 원하는 화면 높이에 둔다(사주와 같은 방식). 해석 → 다시 뽑기면 캔버스를
  그대로 두고 카메라가 입력 구도로 돌아간다. 해석 시트가 오르내리는 변화(해석 구도로 들어감·접고 펴기)는 시트와 같은 0.32초
  ease-out cubic 트윈으로 옮기고, 나머지(입력 ↔ 연출)는 감쇠로 따라간다. 카메라가 움직이는 동안은 다음 프레임을 바로 청해
  (`invalidate`) 화면 새로 고침마다 그린다 — 입력·해석 무대는 평소 30fps 라 그대로면 전환이 끊겨 보였다. 구도가 바뀌면
  곧바로 한 프레임을 청해 시트 애니메이션과 같이 출발한다.
- **입력**: 캔버스는 터치를 받지 않는다(R3F 네이티브 Canvas 가 자체 PanResponder 로 모든 터치를 잡아서). 뽑는 동안 화면이 캔버스
  위에 터치 층을 얹는다 — 누르는 동안 가까운 카드가 들리고(부채꼴 카드 중심을 투영해 세로 띠 안에서 가로로 가장 가까운 카드,
  웹 호버와 같은 규칙), 좌우로 8pt 넘게 밀면 부채꼴을 돌리고(웹과 같은 감도·한계), 밀지 않고 떼면 고른다. 장면과는
  `controlRef`(fanOffset·hovered·nearestAt)로 주고받는다(렌더와 무관). 안내 문구 "옆으로 밀어 훑고, 마음이 가는 카드를 누르세요".
- **텍스처**: 뒷면은 번들 JPEG 384px(`assets/tarot/back-384.jpg`, 89KB). 앞면은 뽑힌 카드만 서버 JPEG(`Routes.Tarot.cardTexture` —
  friendly 가 웹 정적 `-512.webp` 를 sharp 로 384px JPEG 로, 메모리 LRU 80장, `cache-control` 1주). expo-gl 은 이미지를 stb_image 로
  풀어 WebP 를 못 읽는다. 못 받으면 대체 앞면(남색 + 금 테두리).
- **3D·2D 결정**: 사주와 같은 문지기 — 입력 화면 위쪽 덱 자리를 방문마다 한 번 정하고(3D 준비를 처음 보는 기기 0.9초·3D 로 기억된
  기기 2.5초 기다림), 설정을 떠나는 순간(섞기) 그 자리가 3D 이고 캔버스가 준비됐으면 연출도 3D, 아니면 2D 로 끝까지 간다. 기록
  다시 보기는 2D(캔버스를 내린다). 개발 빌드 `?stage=3d|2d` 강제. Android·동작 줄이기·expo-gl 없는 빌드·느린 GPU(시뮬레이터
  소프트웨어 GL 포함)는 2D. 뽑은 카드 앞면(webp)은 두 경우 모두 expo-image 로 미리 받고(2D 무대·해석 패널 그림), 3D 장면은
  따로 JPEG 텍스처를 받는다.
- **성능**: 덱 78장은 인스턴스 칸을 매 프레임 카메라에 가까운 카드부터 채운다(삽입 정렬) — 겹친 면을 깊이 테스트로 먼저
  버린다(쌓인 덱을 아래부터 그리면 윗면을 78번 덧칠해 시뮬레이터 소프트웨어 GL 19초/프레임. 실기기 Apple GPU 는 HSR 로
  거른다). 뽑힌 카드는 옆면 넷을 한 그룹으로 묶어 그리기 3번(재질 [옆면, 앞면, 뒷면]). 셰이더 예열(카드·선)은 캔버스를 올리면
  3프레임만 그리고 숨긴다 — 예열·슬롯 윤곽 재질은 모듈 공유라 버려지지 않는다(JSX 재질이면 내려갈 때 R3F 가 버려 셰이더가
  해제되고, 부채꼴이 뜨는 첫 프레임마다 다시 컴파일하며 멈칫했다). 리딩이 끝나면 뽑힌 카드의 앞면 재질·GPU 사본·반짝이를
  푼다. 입력·해석 30fps, 연출은 rAF, 준비 판정 동안은 rAF.
- **문지기 고침(사주도 해당)**: 처음엔 연출 무대를 화면이 렌더 중 상태 갱신으로 다음 렌더에 정했는데, 그 사이 버려지는 렌더
  패스에서 문지기가 캔버스를 잠깐 "내림"으로 보고 준비 표시를 지웠다 — 캔버스는 그대로라 준비를 다시 알리지 않아 해석 → 다시
  뽑기에서 덱이 안 보이고 다음 리딩이 2D 로 갔다. 결정은 문지기가 입력 화면을 떠나는 렌더에서 하고, 준비 표시는 캔버스가 실제로
  내려갈 때(`onLost`, unmount)만 끈다.
- **최적화 실측**(2026-09-26, iOS 26.5 시뮬레이터 소프트웨어 GL, 강제 3D, 같은 시나리오 리딩 4회 — 개발 계측
  `__stage3dPhaseStats`): 프레임 ms 섞기 795 → 565, 부채꼴 1184 → 572(부채꼴 첫 프레임 재컴파일 멈춤 1.2초 없어짐), 자리 잡기
  652 → 517, 입력·해석은 같음(바닥·빛무리 전체 화면 채우기가 대부분). 그리기 수 입력 14 → 6, 해석 24 → 15. GPU 자원 리딩 4회
  뒤 텍스처 15 → 7·지오메트리 39 → 11(늘지 않음). 공유 텍스처에 붙던 렌더러 리스너(캔버스를 올릴 때마다 옛 렌더러가 남음)
  5 → 0 — 캔버스를 내릴 때 장면 자원을 모두 dispose(공용 Stage3DCanvas).
- 남은 것: 실기기 확인(프레임·판정 ok 저장·터치 감), Android.

## 앱 WebView 임베드 (v2)

> 2026-09-26 v4 로 앱 타로·사주 모두 네이티브가 되어 타로·사주는 WebView 임베드를 쓰지 않는다(2026-12-26 부터 건강식단 이야기가 같은 브리지를 쓴다 — PLAN-mobile-meal.md 5번). 웹의 임베드 모드·브리지는
> 호환 경로로 남는다(아래는 당시 설계 기록).

3D 무대를 RN 으로 다시 만들지 않는다 — 앱 `app/tarot/index.tsx` 가 웹 `/tarot?embed=1` 을 WebView 로 연다.

- 브리지 계약은 `@repo/shared` `embedBridge.ts` 한 곳. 앱 → 웹은 로드 전 `window.__LP_EMBED__ = {token, guestKey, theme}`
  주입(`injectedJavaScriptBeforeContentLoaded`, JSON 직렬화라 인젝션 없음). 웹 `main.tsx` 가 부팅 때 읽어 세션 토큰·게스트
  키를 스토어에 넣는다 — 앱 회원은 WebView 에서도 회원(자동 저장·한도 면제), 게스트 키는 앱이 AsyncStorage 에 보관한 값이라
  기기 한도·오늘의 카드 잠금이 앱과 WebView 사이에 일치. **토큰은 URL 에 싣지 않는다.**
- 웹 → 앱은 `postMessage(JSON)`: `share`(OS 공유 시트 — WebView 는 navigator.share 가 없거나 제한적) / `open`(외부 브라우저 —
  `<a download>` 가 WebView 에서 동작하지 않아 이미지는 공유·열기로) / `title`. 앱은 모르는 type 무시.
- `saju-profiles`(2026-09-07, 사주(C)): 웹의 게스트 사주 프로필 스토어를 앱으로 미러(전체 교체). shared
  `stores/sajuProfileMirror.ts` 의 `startSajuProfileMirror()` 를 웹 `main.tsx` 가 부팅 때 호출해 복원된 현재
  상태·변경마다 보내고, 앱 `app/saju-c` 가 `useSajuProfileStore.setState` 로 AsyncStorage 사본을 갈아끼운다.
  파서는 프로필을 계약 `SajuBirthInput` 으로 검증하며 한 명이라도 틀리면 메시지를 통째로 버린다. 홈
  `SajuEntryCard` 의 "오늘의 운세" 줄이 이 프로필(회원은 서버 프로필)로 utils 엔진을 기기에서 돌린다.
- 임베드 판정(`apps/web/src/lib/embed.ts`): `?embed=1` 을 한 번 보면 sessionStorage 에 기억해 WebView 안에서 링크로 이동한
  공유 페이지·내 타로 기록도 크롬 없이 이어진다. 브리지가 주입돼 있으면 쿼리 없이도 임베드.
- 앱: 같은 origin 은 WebView 안, 밖은 외부 브라우저. Android 뒤로가기는 WebView 히스토리 먼저. 웹 origin 은 `webUrl`
  (운영 = API 와 같은 도메인, 개발 = `:3000` → `:5173`, 다르면 `EXPO_PUBLIC_WEB_URL`).
- 주입값은 첫 마운트에 고정 — 로그인 상태가 바뀌면 화면을 다시 열어야 반영(타로 화면 안에서 로그인은 없음).

## 진행 기록

- 2026-09-02: 계획 작성. 결정 1~16 확정.
- 2026-09-26: **해석 시트·무대 전환 다듬기.** 위 "해석 시트 움직임"·"카메라 구도". 시트가 즉시 바뀌고(접으면 본문을 내렸다가
  펼 때 다시 만듦 — 타자 효과 재시작) 3D 카메라는 30fps·1초 감쇠로, 2D 카드는 0.45초로 따로 움직이던 것을 같은 0.32초
  ease-out cubic 으로 맞췄다. 검증(iOS 26.5 시뮬레이터 녹화 → AVFoundation 으로 프레임 추출): 2D 접기·펼치기·첫 등장 모두
  시트와 카드가 같은 프레임에 출발해 약 0.3초에 함께 멈춤, 접힌 머리줄 실측 77pt(안전 영역 포함), 펼 때 본문이 그대로(타자
  효과 다시 안 침). 3D(강제)는 소프트웨어 GL 이 프레임당 0.35초라 트윈이 1~2프레임에 끝나 중간 모습은 못 보지만 도착 구도는
  맞음 — 실기기 부드러움은 미확인. 미커밋.
- 2026-09-26: **3D 무대 최적화.** 위 "앱 3D 무대" 절 성능·최적화 실측. 계측(개발 빌드 — 프레임을 갱신 JS·렌더 명령·GL 대기로
  나눠 단계별 누적 `__stage3dPhaseStats`, 최근 200프레임 `__stage3dFrames`, 1초 요약 `__stage3dStats`)으로 찾은 것: 부채꼴 첫
  프레임 셰이더 재컴파일 멈춤(예열이 내려가며 선 재질을 버림), 부채꼴·섞기 겹친 면 덧칠, 리딩마다 늘던 GPU 자원, 캔버스를 올릴
  때마다 남던 옛 렌더러, 뽑힌 카드 그리기 6번, 매 프레임 슬롯 포즈 객체 생성. 준비 판정은 rAF 로(실기기 7프레임 0.23 → 0.12초).
  사주도 같은 예열 문제(첫 인장 재컴파일 0.45초)를 고쳤다. 화면은 전후 스크린샷으로 같음 확인. 미커밋.
- 2026-09-26: **v4-3D 앱 3D 무대.** 위 "앱 3D 무대" 절. friendly 카드 텍스처 JPEG 라우트(+테스트 2, API 문서 재생성 193개), 앱 3D 공용화(`common/stage3d/*` — 사주가 먼저 옮겨 씀, 판정 키 무대별), 타로 장면(`tarot/stage3d/*`)·`TarotStage3D`·화면 통합(터치 층·부채꼴 훑기·2D 폴백), 뒷면 384px JPEG 번들. 검증: 전체 typecheck 6/6, friendly 타로 테스트 34, 앱 lint(바꾼 파일) 경고 0. iOS 26.5 시뮬레이터(Hermes CDP, 검증용 API :3100 + 내 Metro 8082) 강제 3D — 입력 화면 덱, 섞기, 부채꼴·슬롯, 드래그 훑기(부채꼴·슬롯 회전), 터치 고르기(훑은 뒤 포함), 자동으로 뽑기, 자리 잡기·뒤집기(서버 텍스처), 해석 구도, 다시 뽑기 → 입력 화면 3D 유지 → 다음 리딩 3D, 기록 다시 보기 왕복(캔버스 내림 → 다시 올려 준비 후 표시). 기본 경로 — 소프트웨어 GL → slow 저장 → 2D 입력·2D 무대, 재방문은 캔버스 없이 바로 2D. 사주 회귀 — 강제 3D 연출·붙잡기·다시 입력 → 재연출 3D, 기본 2D. 실기기·Android 미확인. 미커밋.
- 2026-09-26: **v4 앱 네이티브 전환.** 위 "앱 네이티브 전환" 절. shared `useTarotSession`(+테스트 7)·`tarot/tarotTheme` → 웹 `TarotPage`·`TarotOverlay`·기록 보기·3D 무대가 사용(웹 tarotTheme 삭제). 앱 `app/tarot` 네이티브(2D 무대·설정·해석 시트·공유)·`app/tarot/me`·`me/[id]`·프로필 탭 진입·게스트 기록 저장소 주입, 뒷면 256px 번들, `common/Para`(사주와 공용). 검증: 전체 typecheck 6/6, shared 95·웹 145 green, 앱·웹 lint 경고 0. iOS 26.5 시뮬레이터에서 Hermes CDP 로 조작(검증용 API :3100 + 내 Metro 8082) — 섞기·부채꼴(호)·고르기·자리 잡기·한 장씩 뒤집기(역방향 회전)·AI 해석 시트·끝까지 스크롤·공유 링크(웹 URL)·iOS 공유 시트·공유 이미지(:3100 직접)·게스트 기록 저장(앱 재실행 뒤 유지)·다시 보기·메뉴 타로(결과 전 미리보기 → 이유·kcal)·자동으로 뽑기·회원 오늘의 카드 자동 저장·잠금 안내 → 기록 상세·기록 목록·딥링크 `?q=&topic=`·API 중단 시 실패 → 다시 시도. Android·동작 줄이기·삭제 확인 창은 미확인. 미커밋.
- 2026-09-05: **v2 앱 WebView 임베드 완료.** 위 "앱 WebView 임베드" 절. 홈 `TarotEntryCard`(타로 보기 / 메뉴 타로 → `/tarot?spread=menu`). shared 테스트 3, 앱·웹 typecheck green. 실기기 확인은 아직(iOS Safari WKWebView 의 WebGL·성능). 미커밋.
- 2026-09-05: **운영 배포(5d0c4c7·13b87e8).** `/tarot` 직접 진입이 dist 의 `tarot/cards/` 디렉터리 때문에 nginx `$uri/` 에 걸려 301→403 — `try_files $uri /index.html` 로 수정(deploy-friendly.md). 운영 모델은 gemma4:31b. 크롬 실측으로 메뉴 타로 전 흐름·공유·OG 확인.
- 2026-09-02: **v3a 메뉴 타로 완료.** 위 "메뉴 타로" 절. utils `tarotMenu.ts` + 테스트 9건, 스프레드 `menu`·주제 `food`(리듀서 잠금), 계약 `TarotMenuPick/Verdict`·결과 `menu`(기본 null — 구행 호환), friendly 프롬프트 v2(캐시 키 갱신)·`buildStaticMenuVerdict`(조사는 '카드'·'쪽' 뒤에만)·`toLlmBody` 병합·`normalizeTarotInput`·kcal 조회, 공유 이미지 대안 줄, 웹 `TarotMenuBox`(패널·공유 페이지·기록 상세 공용)·설정 패널·미리보기·`?spread=menu`·홈 문구. friendly 165·utils 244·웹 타로 10 green. 미커밋.
- 2026-09-02: **4차 완료.** 어드민 설정 > "사용량 한도" 탭(`/admin/settings/quotas`): 기능별 enabled·게스트 기기/IP 일일·IP 분당·전역 예산·게스트 컷 % 편집(noValidate + 한국어 검증), 날짜별 사용량(전역 진행률·컷 표시·scope 합계·상위 게스트 키/IP). 회원 기록 `/me/tarot`(커서 더 보기·행 내 2단계 삭제) + `/me/tarot/:id`(TarotReadingView·공유(readingId)·삭제 후 목록 복귀), 계정 메뉴 "내 타로 기록", 타로 설정 패널에 회원용 "내 타로 기록" 링크와 오늘의 카드 잠금 안내(오늘 daily 가 있으면 섞기 비활성 + "오늘 카드 보기"). 해석 패널은 결과가 오면 결과의 카드 메타를 진실로 쓴다(서버 잠금으로 다른 카드가 올 수 있음). 미커밋.
- 2026-09-02: **가운데 카드 호버 복귀 튐 수정.** 78장(짝수) 정중앙 두 장은 |i − 중앙| 이 같아 z 동점 → 호버했다 돌아올 때 마지막 순간 동점 판정(먼저 그린 인스턴스 승)으로 반쪽이 다시 가려졌다. 깊이 순위를 엄격 단조(`fanDepthRank`: 왼쪽 c−i, 오른쪽 i−c+0.5)로, 걸음 0.008.
- 2026-09-02: **가운데 카드 떨림 수정.** 사용자 관찰("가운데 카드를 가만히 보면 이상"). 정점 이웃 카드는 카메라 거리가 거의 같고(정중앙 두 장은 대칭이라 동일) 카드별 위상이 다른 상하 물결이 위로 간 카드를 미세하게 카메라 쪽으로 보내, 이웃이 가운데 카드 문양을 반쪽씩 번갈아 덮었다. `fanPose` 에 중앙 거리 × 0.006(카드 두께 0.0045 보다 큼) z 후퇴를 넣어 "가운데가 맨 앞" 으로 순서를 고정하고, 물결은 부채꼴 전체 동일 위상으로.
- 2026-09-02: **부채꼴 호버 개선.** 사용자 피드백("마우스오버가 어색"). 원인은 레이캐스트 기반 호버 — 들려 올라간 카드의 현재 위치를 맞히므로 포인터 밑에서 카드가 빠지면 이웃으로 바뀌고 다시 내려오는 떨림(팝콘)과, 14px 씩 겹친 부채꼴에서 어느 카드가 잡히는지 예측 불가. 정지 포즈의 화면 투영 x 최근접 판정(+히스테리시스 0.004 NDC, 세로 띠 ±0.42)으로 바꾸고, 호버 카드는 들림 0.42·전진 0.5·1.05 배·instanceColor 로 밝게, 이웃 7장은 거리 반비례로 좌우로 밀어 자리를 내준다. 클릭은 호버 중인 카드를 우선(터치는 레이캐스트 폴백).
- 2026-09-02: **3차 완료.** 공유는 서버가 만든 해석만 게시한다 — 게스트는 리딩 **입력**을 다시 보내고 서버가 캐시/LLM/정적으로 본문을 확보해 행(guestKey·shareToken)을 만들고, 회원은 readingId 로 저장 행에 토큰만 단다(재요청 시 같은 토큰, 질문 포함 플래그 `shareQuestion` 만 갱신). 토큰은 정산과 같은 7바이트 base64url. `POST /tarot/shares`(분당 10) · `GET /tarot/shares/:token`. `/tarot/s/:token` 은 friendly 가 OG(키워드·스프레드·카드명, 질문은 포함 시에만) 주입 + `image.png?format=og|story` satori 렌더(카드 webp → sharp JPEG data URI, 미생성 카드는 이름 박스, LRU 100). 웹: 해석 패널 "공유" → 시트(질문 포함 체크·링크 복사·OS 공유·세로 이미지 저장·미리보기), 공유 페이지는 2D `TarotReadingView` + "나도 타로 보기". dev 는 Vite 가 `/tarot/s/<token>/image.png` 만 friendly 로 프록시. 운영 nginx `^~ /tarot/s/` 블록을 deploy-friendly.md 에 추가. 크롬으로 시트·페이지·og·story 이미지 실측(세로 이미지는 카드 폭 분배·문단 명시 폭으로 겹침 수정). 미커밋.
- 2026-09-02: **2차 완료.** three 0.185 + R3F 9.7 + drei 10.7 + postprocessing 3.1 도입(vite `three` 벤더 청크, `/tarot` lazy). 무대: InstancedMesh 78장(드로우콜 1) + 뽑힌 카드 개별 mesh(6재질, 앞면 512 지연 로드·미생성 카드는 캔버스 placeholder), 덱 스택 → 4박자 산개 셔플 → 부채꼴(뒷면 전부 카메라 향함·roll 로 손부채 느낌·호버 들림·드래그 훑기) → 슬롯 비행 → 시간 기반 플립(역방향 roll π·발광·Sparkles 버스트) → 원소색 림 라이트. 품질 등급(high/medium: dpr·파티클·bloom) + Lite(WebGL2 없음·reduced-motion·?lite=1). 흐름 리듀서는 `seed` 기반 결정적으로 바꿔(StrictMode·미리 계산 안전) placing 진입 즉시 API 호출, useEffect 없음. 크롬 실측으로 잡은 함정 2개: ① 무대 안 useFrame 이 서로 다른 세그먼트 키로 timeline 을 리셋해 셔플이 안 끝남 → `segmentKey()` 단일화, ② three 가 InstancedMesh boundingSphere 를 첫 레이캐스트 때 한 번만 계산해 스택 상태 구 밖의 부채꼴은 클릭이 안 잡힘 → 고정 대구(radius 60). 데스크톱은 오른쪽 패널 + 카메라 시선 x 이동, 세로 폰은 바닥 시트 + 시선 y 하강·슬롯 spread 축소. 상단바·사이드바 "타로", 홈 진입 카드, Noto Serif KR 타이틀. 웹 테스트 90건(타로 4) green. 미커밋. 효과음·공유·어드민 한도 탭·회원 기록 페이지는 3·4차.
- 2026-09-02: **1차 완료.** 계약 `schemas/tarot.ts`·`schemas/usage-quota.ts` + `Routes.Tarot`/`Routes.UsageQuota`, purpose `tarot`(env `OLLAMA_TAROT_MODEL`, 어드민 AI 키 카드 자동 노출). friendly `modules/tarot`(service·prompts·static·route) + `modules/usage-quota`(service·admin route) + `plugins/usage-quota`(30초 설정 캐시, 04:40 카운터 정리) + jwt `resolveOptionalUser`. 회원 오늘의 카드 잠금은 `dailyLockKey`(userId:날짜, daily 만) unique 로. 한도 env 는 두지 않고 코드 기본값 + 어드민 DB 행으로 통일(계획의 `TAROT_*_LIMIT` 대신). shared `guestKeyStore`·`tarotApi`·`usageQuotaApi`·`useTarot*`·`useUsageQuota*`. 실모델 프로브 4건: gpt-oss:120b 4/4·p50 2.1s, gemma4:31b 4/4·p50 3.1s → 기본 gpt-oss 유지. 미커밋. 공유(3차)·어드민 한도 탭 UI(4차)는 아직.
- 2026-09-02: **0차 완료.** `@repo/utils` 에 78장 데이터·스프레드 5종(켈틱은 `available:false`)·시드 난수·셔플·뽑기·검증·이미지 경로·흐름 리듀서 추가, vitest 39건 green. 프롬프트북(스타일 A/B·뒷면·78장 장면·검수표) 작성. 빌드 스크립트는 합성 이미지로 7:12 크롭·뒷면 4방향 대칭·placeholder 한글 렌더 확인. 산출물 폴더(`apps/web/public/tarot/cards`)는 실제 이미지가 들어올 때 생성. 미커밋.
