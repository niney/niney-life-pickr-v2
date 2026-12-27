// 식약처 식품영양성분DB정보(data.go.kr 15127578 — 음식·가공식품·원재료성 약 35만 행)를 쪽(500행)마다 받아
// data/open/food/mfds-api/<YYYYMMDD>/ 에 둔다. 다 받으면 load:mfds-foods 로 mfds_foods 표에 넣는다.
//
// 실행: pnpm --filter friendly fetch:mfds-foods [--new] [--max-minutes=25] [--concurrency=3]
//   이어 받기: 다 받지 못한 묶음(meta.json 의 complete 가 false)이 있으면 그 폴더의 빠진 쪽만 받는다. --new 면 새 묶음.
//   --max-minutes: 그 시간이 지나면 새 쪽을 더 받지 않고 끝낸다(운영 작업 30분 제한 — 다시 돌리면 이어 받는다).
//   한 번 다 받는 데 약 707번 부른다(개발계정 하루 10,000번). 쪽당 0.3~34초라 10~40분 걸린다.
//   키: DATA_GO_KR_API_KEY(.env). 키·한도 오류면 바로 멈춘다.
//
// 쪽 파일: p0001.json.gz — { page, totalCount, fields, rows }. rows 는 fields(MFDS_API_FIELDS) 순서의 배열(쓰는 열만).

/* eslint-disable no-console */
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { env } from '../src/config/env.js';
import { FoodApiAuthError, fetchMfdsFoodDbPage, MFDS_FOOD_DB_PAGE_SIZE } from '../src/modules/food/food-api.adapter.js';
import { MFDS_API_FIELDS } from '../src/modules/food/mfds-food.js';

const REPO_ROOT = resolve(fileURLToPath(import.meta.url), '../../../..');
const MFDS_API_DIR = join(REPO_ROOT, 'data', 'open', 'food', 'mfds-api');

const args = process.argv.slice(2);
const opt = (name: string): string | null => {
  const hit = args.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : null;
};
const NEW = args.includes('--new');
const MAX_MINUTES = Number(opt('max-minutes') ?? '0');
const CONCURRENCY = Math.min(Math.max(Number(opt('concurrency') ?? '3'), 1), 6);
// 한 쪽을 기다리는 시간 — 30초 넘게 걸리는 쪽이 있다.
const PAGE_TIMEOUT_MS = 120_000;
const RETRY_DELAYS_MS = [3_000, 10_000, 30_000];

interface Meta {
  startedAt: string;
  pageSize: number;
  totalCount: number;
  pages: number;
  complete: boolean;
  completedAt?: string;
}

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
const pageFile = (dir: string, page: number): string => join(dir, `p${String(page).padStart(4, '0')}.json.gz`);
const today = (): string => {
  const d = new Date(Date.now() + 9 * 3600_000);
  return d.toISOString().slice(0, 10).replace(/-/g, '');
};
const readMeta = (dir: string): Meta | null => {
  const file = join(dir, 'meta.json');
  return existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as Meta) : null;
};
const writeMeta = (dir: string, meta: Meta): void => {
  writeFileSync(join(dir, 'meta.json'), `${JSON.stringify(meta, null, 2)}\n`);
};

// 끝나지 않은 가장 최근 묶음 — 없거나 --new 면 오늘 날짜로 새로.
const pickDir = (): string => {
  if (!NEW && existsSync(MFDS_API_DIR)) {
    const open = readdirSync(MFDS_API_DIR)
      .filter((n) => /^\d{8}$/.test(n))
      .sort()
      .reverse()
      .find((n) => readMeta(join(MFDS_API_DIR, n))?.complete === false);
    if (open) return join(MFDS_API_DIR, open);
  }
  const dir = join(MFDS_API_DIR, today());
  if (existsSync(join(dir, 'meta.json')) && readMeta(dir)?.complete) {
    throw new Error(`오늘 묶음은 이미 다 받았다: ${dir} (다시 받으려면 그 폴더를 옮기거나 지운다)`);
  }
  return dir;
};

const toRow = (item: Record<string, unknown>): (string | null)[] =>
  MFDS_API_FIELDS.map((f) => {
    const v = item[f];
    return v === null || v === undefined ? null : String(v);
  });

const savePage = (dir: string, page: number, totalCount: number, items: Record<string, unknown>[]): void => {
  const body = JSON.stringify({ page, totalCount, fields: MFDS_API_FIELDS, rows: items.map(toRow) });
  const file = pageFile(dir, page);
  writeFileSync(`${file}.tmp`, gzipSync(body));
  renameSync(`${file}.tmp`, file);
};

const main = async (): Promise<void> => {
  const serviceKey = env.DATA_GO_KR_API_KEY;
  if (!serviceKey) throw new Error('DATA_GO_KR_API_KEY 가 비었다(.env)');
  const dir = pickDir();
  mkdirSync(dir, { recursive: true });
  const deadline = MAX_MINUTES > 0 ? Date.now() + MAX_MINUTES * 60_000 : Infinity;

  const call = async (page: number) =>
    fetchMfdsFoodDbPage(page, { serviceKey, signal: AbortSignal.timeout(PAGE_TIMEOUT_MS) }, MFDS_FOOD_DB_PAGE_SIZE);

  // 첫 쪽으로 전체 수를 안다(이어 받을 때도 다시 — 그사이 행 수가 바뀌었으면 알린다).
  const first = await call(1);
  const totalCount = first.totalCount ?? 0;
  if (totalCount <= 0) throw new Error('전체 행 수(totalCount)를 못 읽었다');
  const pages = Math.ceil(totalCount / MFDS_FOOD_DB_PAGE_SIZE);
  const before = readMeta(dir);
  if (before && before.totalCount !== totalCount) {
    console.warn(`⚠ 받는 사이 전체 행 수가 바뀌었다: ${before.totalCount} → ${totalCount} (적재 때 같은 FOOD_CD 는 한 번만 센다)`);
  }
  const meta: Meta = before ?? {
    startedAt: new Date().toISOString(),
    pageSize: MFDS_FOOD_DB_PAGE_SIZE,
    totalCount,
    pages,
    complete: false,
  };
  meta.totalCount = totalCount;
  meta.pages = pages;
  writeMeta(dir, meta);
  if (!existsSync(pageFile(dir, 1))) savePage(dir, 1, totalCount, first.items);

  const todo: number[] = [];
  for (let p = 1; p <= pages; p++) if (!existsSync(pageFile(dir, p))) todo.push(p);
  console.log(`=== 식약처 식품영양성분DB 받기 — ${dir}\n전체 ${totalCount}행 · ${pages}쪽, 남은 쪽 ${todo.length}개 (동시 ${CONCURRENCY})`);

  let done = 0;
  let stopped: Error | null = null;
  const failed: number[] = [];
  const startedAt = Date.now();
  const worker = async (): Promise<void> => {
    while (todo.length > 0 && !stopped && Date.now() < deadline) {
      const page = todo.shift()!;
      for (let attempt = 0; ; attempt++) {
        try {
          const res = await call(page);
          if (res.items.length === 0 && page < pages) throw new Error('빈 쪽');
          savePage(dir, page, totalCount, res.items);
          done += 1;
          if (done % 25 === 0) {
            const sec = Math.round((Date.now() - startedAt) / 1000);
            console.log(`  ${done}쪽 받음 (${sec}초, 남은 ${todo.length})`);
          }
          break;
        } catch (e) {
          if (e instanceof FoodApiAuthError) {
            stopped = e;
            break;
          }
          const wait = RETRY_DELAYS_MS[attempt];
          if (wait === undefined) {
            console.warn(`  ✗ ${page}쪽 실패: ${e instanceof Error ? e.message : String(e)}`);
            failed.push(page);
            break;
          }
          await sleep(wait);
        }
      }
    }
  };
  await Promise.all(Array.from({ length: CONCURRENCY }, () => worker()));

  if (stopped) throw stopped;
  const missing: number[] = [];
  for (let p = 1; p <= pages; p++) if (!existsSync(pageFile(dir, p))) missing.push(p);
  if (missing.length === 0) {
    meta.complete = true;
    meta.completedAt = new Date().toISOString();
    writeMeta(dir, meta);
    console.log(`\n다 받았다(${pages}쪽). 다음: pnpm --filter friendly load:mfds-foods`);
    return;
  }
  console.log(
    `\n아직 ${missing.length}쪽이 남았다${failed.length > 0 ? `(실패 ${failed.length}쪽: ${failed.slice(0, 10).join(', ')}…)` : ''}` +
      ` — 다시 돌리면 이어 받는다.`,
  );
};

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
