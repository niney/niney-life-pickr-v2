# CLAUDE.md

Claude Code를 위한 프로젝트 가이드.

## 프로젝트 개요

**niney-life-pickr-v2** — 선택을 대신 골라주는 서비스 (웹 + 앱 + API 모노레포).

기술 스택 전체 명세는 [TECH_STACK.md](TECH_STACK.md).

## 용어

문서·커밋·대화에서 다음 용어를 일관되게 쓴다 ("모바일"과 "앱"의 모호함 제거).

| 호칭 | 가리킴 | 코드 위치 |
|---|---|---|
| **웹** | Vite + React 19 SPA (공개 페이지 + 어드민) | `apps/web` |
| **앱** | Expo + RN 앱 전체 | `apps/mobile` |
| **iOS앱** / **Android앱** | 앱의 네이티브 빌드 | `apps/mobile` (분기 파일 없음 — RN 공통) |
| **Expo Web** | 앱의 RN-Web 출력 (`expo start --web`) | `apps/mobile` |
| **모바일** | **웹**의 작은 화면 / 반응형 레이아웃 | `apps/web` 반응형 CSS |
| **모바일 단말** | 휴대전화로 **웹** 접속 | — |

- 식별자(슬러그·디렉터리·스크립트)는 그대로: `apps/mobile`, `dev:mobile`, 위키 `mobile` 토픽.
- 한국어 본문에서 "모바일"이라는 단어는 **웹의 반응형**만 지칭. 앱을 가리킬 땐 항상 "앱".
- 커밋 스코프: `(web)`/`(mobile)` 기존 유지 — 디렉터리 슬러그 기준이므로 변경 없음.

## 핵심 규칙

### 1. 공유 스키마는 `@repo/api-contract`에 추가

FE/BE 모두 사용하는 타입/검증 로직은 반드시 `packages/api-contract/src/schemas/`에
**zod 스키마**로 정의한다. 그 뒤 `src/index.ts`에서 re-export.

- friendly: `fastify-type-provider-zod`가 자동 검증 + OpenAPI 생성
- 웹/앱: `@repo/shared`의 API 함수가 동일 타입으로 호출
- FE 가 **값으로** 쓰는 상수(한도·헤더 이름·확인 문구)와 순수 함수는 스키마 파일이 아니라 zod 없는 모듈
  (`src/constants.ts`, `src/*.aggregates.ts`·`settlement.*.ts`)에 두고 스키마가 거기서 가져다 쓴다. 스키마 파일의
  값을 웹 엔트리 경로가 import 하면 zod 와 스키마가 첫 로드에 실린다(`apps/web/vite.config.ts` 의 첫 로드 가드가 경고).

### 2. 공유 FE 로직은 `@repo/shared`에

- API 클라이언트 (`src/api/`)
- React Query 훅 (`src/hooks/`)
- Zustand 스토어 (`src/stores/`)

플랫폼별 UI는 각각 `apps/web`, `apps/mobile`에.

### 3. 패키지 import 경로

- `@repo/api-contract` — 스키마/타입
- `@repo/shared` — FE 공통
- `@repo/utils` — 순수 유틸
- 앱 내부: `~/*` 별칭 사용

### 4. Fastify 모듈 구조

`apps/friendly/src/modules/<domain>/`
- `*.route.ts` — HTTP 레이어 (autoload)
- `*.service.ts` — 비즈니스 로직
- `*.test.ts` — Vitest (`app.inject()` 사용)

### 5. DB

- SQLite (`apps/friendly/data/dev.db`)
- Prisma ORM
- 스키마 변경: `pnpm --filter friendly db:migrate`

### 6. 외부 API 문서 (`docs/api/`)

다른 프로젝트가 참고하는 공개·로그인 API 문서(어드민 제외). 비-어드민 라우트를 추가·변경하면:
- 라우트 `schema` 에 한국어 `summary`(필요하면 `description`)를 단다. 선택 인증(`resolveOptionalUser`)이면
  `security: OPTIONAL_BEARER`(`plugins/swagger.ts`).
- `pnpm --filter friendly export:openapi` 로 `docs/api/openapi.json`·`endpoints.md` 재생성. 공통 규칙은 `docs/api/README.md`(수기).
- `src/plugins/` 에 `*.test.ts` 두지 말 것 — autoload·tsup 이 플러그인으로 로드한다(앱 연결 테스트는 `src/app.*.test.ts`).

## 안 되는 것

- **Docker 추가하지 말 것** (SQLite라 불필요)
- **Redis 사용 금지** (단일 인스턴스 + lru-cache로 충분)
- **패키지 간 순환 의존 금지** (shared → api-contract ✅, 반대는 ❌)
- **`packages/*` 에 부작용 전용 모듈 금지** — 세 패키지는 `sideEffects: false` 라, import 만으로 뭔가를
  등록·구독하는 모듈은 번들러가 지운다(웹이 배럴로 import 해도 쓰는 모듈만 실리게 하려는 선언).

## 명령어

```bash
pnpm dev              # 전체 dev
pnpm dev:api          # friendly만
pnpm dev:web          # 웹만
pnpm dev:mobile       # 앱만 (Expo Dev Tools, 인터랙티브 키)
pnpm dev:ios          # 앱 iOS 시뮬레이터 직행
pnpm dev:android      # 앱 Android 에뮬레이터 직행
pnpm typecheck        # 전체 타입체크
pnpm test             # 전체 테스트
pnpm --filter <name>  # 특정 워크스페이스만
```

건강식단 스토리(손수 만드는 콘텐츠) 원고 쓰기·점검 절차는 [docs/meal-story-authoring.md](docs/meal-story-authoring.md)
(`pnpm --filter friendly build:meal-stories` · `check:meal-stories`). 영상(MP4) 렌더는 `tools/meal-motion` — pnpm 워크스페이스
밖(npm, 자기 lockfile)이라 `pnpm install` 과 무관하다.

앱 iOS 링크 오류(`Undefined symbol: facebook::react::...getDebug*` 등)는 prebuilt RN 아티팩트가
Release 로 깔려서다 — 해결은 [docs/mobile-ios-build.md](docs/mobile-ios-build.md). `pod install`
할 때마다 재발한다.

## 개발 서버 보안

2026-11 에 밖으로 열려 있던 웹 dev 서버가 Vite 원격 코드 실행 취약점(GHSA-p4f5-76q4-ffq7)으로 두 번 뚫렸다
(`node_modules/vite` 실행 파일에 백도어, 셸 설정에 `NODE_OPTIONS` 선적재, SSH 키). 그 뒤로 세 겹을 둔다.

- **vite 는 8.1.7 이상** — 그 아래로 내리지 않는다.
- **공인 주소 차단** — 웹(`apps/web/vite.devGuard.ts`)과 API(`apps/friendly/src/plugins/dev-network-guard.ts`, dev 전용)가
  공인 주소로 오가는 연결을 끊는다. 이 PC·사설망·WSL 에서는 그대로 열린다. 밖의 특정 주소만 열려면
  `DEV_ALLOW_IPS=1.2.3.4`(웹은 `apps/web/.env.local`, API 는 `apps/friendly/.env`). 두 곳의 주소 규칙은 같게 유지한다.
- **심어진 것 점검** — `node scripts/check-dev-integrity.mjs` 가 웹·API `dev` 스크립트 앞에서 돌고, 웹 dev 서버는 켜 둔
  동안에도 2분마다 돌려 걸리면 브라우저에 오류를 띄우고 스스로 내려간다. vite 를 올리면 서버를 끈 채 설치한 직후
  `node scripts/check-dev-integrity.mjs --update` 로 기준(`scripts/dev-integrity.baseline.json`)을 다시 적어 함께 커밋한다.
- 점검이 실패하면 서버를 켜지 않는다. vite 파일은 pnpm 저장소와 하드링크라 다시 설치만 해서는 오염된 파일이 돌아온다 —
  저장소 쪽 파일까지 지우고 다시 받거나, 설치 때 해시와 대조해 되돌린다.
