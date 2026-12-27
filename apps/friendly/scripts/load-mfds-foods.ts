// fetch:mfds-foods 로 받은 식약처 식품영양성분DB 묶음을 mfds_foods 표에 넣는다(가공식품만, 통째로 교체).
//
// 실행: pnpm --filter friendly load:mfds-foods [--dry-run] [--dir=<묶음 폴더>]
//   --dir 이 없으면 data/open/food/mfds-api/ 에서 다 받은 묶음(meta.json complete) 중 가장 최근 것.
//   서버가 켜져 있어도 된다 — 따로 채운 표를 마지막에 바꿔 끼운다(쓰기 잠금은 그 몇 초). 식단 저장은 10분 안에 새 값을 본다.
//   --dry-run: 읽기만 하고 수·예시를 보인다.

/* eslint-disable no-console */
import { basename, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PrismaClient } from '@prisma/client';
import { latestCompleteSnapshot, readMfdsSnapshot, replaceMfdsFoods } from '../src/modules/food/mfds-food-load.js';
import { mfdsServingOf } from '../src/modules/food/mfds-food.js';

const REPO_ROOT = resolve(fileURLToPath(import.meta.url), '../../../..');
const ROOT = join(REPO_ROOT, 'data', 'open', 'food', 'mfds-api');

const args = process.argv.slice(2);
const DRY_RUN = args.includes('--dry-run');
const dirArg = args.find((a) => a.startsWith('--dir='))?.slice('--dir='.length);

const main = async (): Promise<void> => {
  const dir = dirArg ? resolve(dirArg) : latestCompleteSnapshot(ROOT);
  if (!dir) throw new Error(`다 받은 묶음이 없다: ${ROOT} (먼저 pnpm --filter friendly fetch:mfds-foods)`);
  const started = Date.now();
  const snap = readMfdsSnapshot(dir);
  if (!snap.meta.complete) throw new Error(`다 받지 않은 묶음이다: ${dir} (fetch:mfds-foods 를 다시 돌려 마저 받는다)`);
  const groups = Object.entries(snap.groups)
    .map(([g, n]) => `${g} ${n}`)
    .join(' · ');
  const servingKnown = snap.rows.filter((r) => mfdsServingOf(r) !== null).length;
  console.log(`=== 식약처 식품영양성분DB 적재 ${DRY_RUN ? '(--dry-run) ' : ''}— ${dir}`);
  console.log(`받은 행 ${snap.received}(전체 ${snap.meta.totalCount}) — ${groups}`);
  console.log(
    `적재할 가공식품 ${snap.rows.length}행(뺀 것 ${snap.skipped} — 기준량이 100g·100mL 가 아니거나 열량 없음), ` +
      `한 번 먹는 양을 정할 수 있는 행 ${servingKnown}(${Math.round((servingKnown / Math.max(snap.rows.length, 1)) * 100)}%) · ` +
      `읽기 ${((Date.now() - started) / 1000).toFixed(1)}초`,
  );
  if (snap.rows.length < snap.meta.totalCount * 0.5) {
    throw new Error('가공식품 행이 전체의 절반도 안 된다 — 받은 묶음을 확인한다');
  }
  if (DRY_RUN) {
    for (const r of snap.rows.slice(0, 5)) {
      console.log(`  ${r.name} | ${r.maker ?? '-'} | ${r.kcal}kcal/100${r.basisUnit} | 중량 ${r.packAmount ?? '-'} | 1회 ${r.refText ?? '-'}`);
    }
    return;
  }
  const prisma = new PrismaClient();
  try {
    const loadStarted = Date.now();
    const n = await replaceMfdsFoods(prisma, snap.rows, basename(dir), (done) => {
      if (done % 50_000 < 5_000) console.log(`  ${done}행…`);
    });
    console.log(`넣었다: ${n}행 (${((Date.now() - loadStarted) / 1000).toFixed(1)}초, 묶음 ${basename(dir)})`);
  } finally {
    await prisma.$disconnect();
  }
};

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
