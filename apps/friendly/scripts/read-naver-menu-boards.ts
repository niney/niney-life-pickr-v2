// 네이버 맛집 메뉴판 사진 일괄 읽기 — 크롤 직후 자동 읽기(crawl.service)와 같은 리더로, 이미 크롤된 가게의 안 읽었거나
// 옛 프롬프트 버전으로 읽은 메뉴판 사진을 읽어 스냅샷에 붙이고 등록 메뉴와 짝(menuBoardMenus, 구분값 origin)을 만든다.
// 사진 목록(menuBoardImages)이 없는 옛 스냅샷은 먼저 backfill:naver-menus 로 받는다.
//
// 실행: pnpm --filter friendly read:naver-menu-boards [-- --place=a,b] [--limit=N] [--retry-failed] [--rematch]
//   (기본) 다시 읽을 메뉴판 사진이 있는 네이버 가게 전부, 최근 크롤 순. 한 가게씩 차례로(동시 호출 없음).
//   지금 프롬프트로 NAVER_MENU_BOARD_MAX_FAILURES 번 실패한 사진은 건너뛴다 — --retry-failed 면 그 사진도 다시 읽는다.
//   --rematch  사진을 읽지 않고(모델 호출 0건) 저장된 읽기 결과로 등록 메뉴와의 짝만 다시 계산한다 — 짝짓기 규칙을 고친 뒤 한 번.

import { PrismaClient } from '@prisma/client';
import { AiConfigService } from '../src/modules/ai/ai.config.service.js';
import { buildLlmProviderEnv } from '../src/modules/ai/llm-provider-env.js';
import { NaverMenuBoardReader } from '../src/modules/menu-board/menu-board.naver.js';
import { MENU_BOARD_PROMPT_VERSION } from '../src/modules/menu-board/menu-board.prompt.js';
import { MenuBoardService } from '../src/modules/menu-board/menu-board.service.js';
import { RestaurantService } from '../src/modules/restaurant/restaurant.service.js';

const arg = (name: string): string | null => {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : null;
};
const PLACES = arg('place')?.split(',').map((s) => s.trim()).filter(Boolean) ?? null;
const LIMIT = Number(arg('limit') ?? '0') || null;
const RETRY_FAILED = process.argv.includes('--retry-failed');
const REMATCH = process.argv.includes('--rematch');

const prisma = new PrismaClient();

const rematch = async (restaurants: RestaurantService): Promise<void> => {
  const rows = await prisma.restaurant.findMany({
    where: { source: 'naver', placeId: PLACES ? { in: PLACES } : { not: null } },
    select: { placeId: true, name: true },
    orderBy: { lastCrawledAt: 'desc' },
    ...(LIMIT ? { take: LIMIT } : {}),
  });
  let changed = 0;
  let before = 0;
  let after = 0;
  for (const row of rows) {
    const result = await restaurants.rematchNaverMenuBoards(row.placeId!);
    if (!result) continue;
    before += result.before;
    after += result.after;
    if (!result.changed) continue;
    changed += 1;
    console.log(`${row.placeId} ${row.name} — 사진에만 있는 메뉴 ${result.before} → ${result.after}개`);
  }
  console.log(`\n[결과] 가게 ${rows.length}곳 중 ${changed}곳 갱신 · 사진에만 있는 메뉴 ${before} → ${after}개`);
};

const main = async (): Promise<void> => {
  const restaurants = new RestaurantService(prisma);
  if (REMATCH) return rematch(restaurants);
  const reader = new NaverMenuBoardReader(
    restaurants,
    new MenuBoardService(new AiConfigService(prisma, buildLlmProviderEnv())),
  );
  const pending = await restaurants.findNaverMenuBoardPending({ retryFailed: RETRY_FAILED });
  // --place 로 고른 가게는 읽을 사진이 없어도 결과 줄을 보인다.
  const targets = (
    PLACES
      ? PLACES.map((placeId) => pending.find((p) => p.placeId === placeId) ?? { placeId, name: '', pending: 0 })
      : pending
  ).slice(0, LIMIT ?? undefined);
  console.log(
    `=== 메뉴판 사진 읽기(프롬프트 v${MENU_BOARD_PROMPT_VERSION}) — 대상 ${targets.length}곳 · 읽을 사진 ${targets.reduce((n, t) => n + t.pending, 0)}장 ===`,
  );

  let read = 0;
  let failed = 0;
  for (const [index, t] of targets.entries()) {
    const startedAt = Date.now();
    const summary = await reader.readPending(t.placeId, { retryFailed: RETRY_FAILED });
    const head = `[${index + 1}/${targets.length}] ${t.placeId} ${t.name}`;
    if (!summary) {
      console.log(`${head} — 사진 목록 없음(backfill:naver-menus 먼저)`);
      continue;
    }
    if (summary.noProvider) {
      console.log(`${head} — 메뉴판 읽기 모델·키가 없어 멈춤`);
      break;
    }
    read += summary.read;
    failed += summary.failed.length;
    console.log(
      `${head} — 읽음 ${summary.read}장(전체 ${summary.total}, 이미 ${summary.alreadyRead}) · 사진에만 있는 메뉴 ${summary.added}개` +
        `${summary.failed.length ? ` · 실패 ${summary.failed.length}장 (${summary.failed[0]!.error})` : ''}` +
        `${summary.gaveUp ? ` · 실패가 쌓여 건너뛰는 사진 ${summary.gaveUp}장` : ''} · ${((Date.now() - startedAt) / 1000).toFixed(1)}초`,
    );
  }
  console.log(`\n[결과] 읽음 ${read}장 · 실패 ${failed}장`);
};

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
