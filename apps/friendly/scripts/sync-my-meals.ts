// 운영(ninelife.kr) 내 식단 기록 → 로컬 DB 동기화(2026-12-25). 서버에서는 읽기만 한다 — 로그인 → 내보내기 → 사진.
//
// 실행: pnpm --filter friendly sync:my-meals --dry             바뀔 것만 보여 주고 끝낸다(먼저 이것부터)
//       pnpm --filter friendly sync:my-meals                   반영
//       pnpm --filter friendly sync:my-meals --from-file data/meal-sync/<시각>-before.json --email <이메일>
//                                                              반영 전 남긴 파일로 되돌리기(서버에 접속하지 않는다)
// 선택: --email <이메일>(없으면 묻는다) · --base <주소>(기본 https://ninelife.kr, http 는 이 PC 만)
//
// - 비밀번호는 실행할 때마다 묻고 어디에도 남기지 않는다(2026-11 개발 서버 사고 뒤 정한 것). 로그아웃은 부르지 않는다 —
//   이 서버의 로그아웃은 그 계정의 모든 기기 토큰을 끊는다(auth.route.ts tokenVersion).
// - 대상은 .env 의 DATABASE_URL(지금은 data/prod.db)에서 같은 이메일의 계정. 서버에 없는 로컬 기록은 지운다(서버와 똑같게).
// - 건강식단 레시피로 적은 음식이 로컬에 없으면 만들어 잇는다(내보내기에는 음식 자체가 실리지 않는다).
// - 범위: 기록·사진·안 먹음·식단 설정. 추천 이력은 건드리지 않는다. 규칙은 src/modules/meal/meal-sync.ts.
// - 반영하기 전 그 계정의 지금 식단을 data/meal-sync/<시각>-before.json 에 남기고, 결과는 data/meal-sync/last-run.txt 에도 적는다.
// - 개발 서버가 떠 있어도 된다(한 트랜잭션, 잠금은 기다린다).

/* eslint-disable no-console */

import { existsSync } from 'node:fs';
import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { PrismaClient } from '@prisma/client';
import { MealDataExport, MealPhotoToken, Routes, type MealDataExportType } from '@repo/api-contract';
import {
  MealSyncError,
  applyMealSync,
  mealSyncHasChanges,
  planMealSync,
  snapshotLocalMeals,
  type MealSyncEntryBrief,
  type MealSyncPlan,
} from '../src/modules/meal/meal-sync.js';
import { mealStoryStore } from '../src/modules/meal-story/meal-story.instance.js';
import { mealStoryFoodTargets } from '../src/modules/meal-story/meal-story.service.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PHOTO_DIR = join(ROOT, 'data', 'meal-photos');
const OUT_DIR = join(ROOT, 'data', 'meal-sync');
const USER_AGENT = 'lifepickr-meal-sync/1';
const PHOTO_CONCURRENCY = 4;
const LIST_MAX = 15;

const SLOT_LABEL: Record<string, string> = {
  breakfast: '아침',
  lunch: '점심',
  dinner: '저녁',
  snack: '간식',
  late_night: '야식',
};

class StopError extends Error {}

interface Args {
  dry: boolean;
  email: string | null;
  base: string;
  fromFile: string | null;
}

const parseArgs = (argv: string[]): Args => {
  const args: Args = { dry: false, email: null, base: 'https://ninelife.kr', fromFile: null };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]!;
    const value = (): string => {
      const next = argv[i + 1];
      if (!next || next.startsWith('--')) throw new StopError(`${arg} 다음에 값이 필요합니다.`);
      i += 1;
      return next;
    };
    if (arg === '--dry') args.dry = true;
    else if (arg === '--email') args.email = value().trim();
    else if (arg === '--base') args.base = value().replace(/\/+$/, '');
    else if (arg === '--from-file') args.fromFile = value();
    else if (arg === '--') continue;
    else throw new StopError(`모르는 옵션: ${arg}`);
  }
  const url = new URL(args.base);
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && local)) {
    throw new StopError('--base 는 https 주소여야 합니다(http 는 이 PC 만).');
  }
  return args;
};

// ── 입력 ────────────────────────────────────────────────────────────────

// 터미널이 아니면(파이프) 줄 단위로 읽는다 — 첫 줄이 이메일(필요할 때), 다음 줄이 비밀번호.
let pipedLines: AsyncIterator<string> | null = null;
const nextPipedLine = async (): Promise<string> => {
  pipedLines ??= createInterface({ input: process.stdin })[Symbol.asyncIterator]();
  const { value, done } = await pipedLines.next();
  if (done) throw new StopError('입력이 끝났습니다 — 이메일·비밀번호를 받지 못했습니다.');
  return String(value);
};

const ask = async (question: string): Promise<string> => {
  if (!process.stdin.isTTY) return (await nextPipedLine()).trim();
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    return await new Promise<string>((done) => rl.question(question, (answer) => done(answer.trim())));
  } finally {
    rl.close();
  }
};

const askHidden = async (question: string): Promise<string> => {
  if (!process.stdin.isTTY) return nextPipedLine();
  process.stdout.write(question);
  const stdin = process.stdin;
  stdin.setRawMode(true);
  stdin.resume();
  stdin.setEncoding('utf8');
  return new Promise<string>((done, fail) => {
    let value = '';
    const finish = (): void => {
      stdin.setRawMode(false);
      stdin.pause();
      stdin.off('data', onData);
      process.stdout.write('\n');
    };
    const onData = (chunk: string): void => {
      for (const ch of chunk) {
        if (ch === '\r' || ch === '\n') {
          finish();
          done(value);
          return;
        }
        if (ch === '\u0003') {
          finish();
          fail(new StopError('취소했습니다.'));
          return;
        }
        if (ch === '\u007f' || ch === '\b') value = value.slice(0, -1);
        else value += ch;
      }
    };
    stdin.on('data', onData);
  });
};

// ── 대상 DB ─────────────────────────────────────────────────────────────

// Prisma 는 file: 상대 경로를 schema.prisma 가 있는 prisma/ 기준으로 푼다.
const targetDbPath = (): string => {
  const url = process.env.DATABASE_URL ?? '';
  if (!url.startsWith('file:')) throw new StopError('DATABASE_URL 이 SQLite 파일(file:)이 아닙니다 — 로컬 DB 에서만 돌립니다.');
  const raw = url.slice('file:'.length).split('?')[0]!;
  const path = isAbsolute(raw) || /^[A-Za-z]:[\\/]/.test(raw) ? resolve(raw) : resolve(ROOT, 'prisma', raw);
  if (process.env.NODE_ENV === 'production' || /[\\/]prisma[\\/]data[\\/]prod\.db$/.test(path)) {
    throw new StopError(`운영 서버의 DB 로 보입니다(${path}) — 이 스크립트는 로컬 사본에만 씁니다.`);
  }
  if (!existsSync(path)) throw new StopError(`DB 파일이 없습니다: ${path}`);
  return path;
};

// ── 서버 ────────────────────────────────────────────────────────────────

const request = async (url: string, init: RequestInit & { timeoutMs: number }): Promise<Response> => {
  try {
    return await fetch(url, {
      ...init,
      headers: { 'user-agent': USER_AGENT, ...(init.headers as Record<string, string>) },
      signal: AbortSignal.timeout(init.timeoutMs),
    });
  } catch (e) {
    throw new StopError(`서버에 닿지 못했습니다(${url}): ${(e as Error).message}`);
  }
};

const login = async (base: string, email: string, password: string): Promise<{ token: string; email: string }> => {
  const res = await request(`${base}${Routes.Auth.login}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, password }),
    timeoutMs: 30_000,
  });
  if (res.status === 401) throw new StopError('이메일 또는 비밀번호가 맞지 않습니다.');
  if (res.status === 429) throw new StopError('로그인 시도가 많습니다 — 잠시 뒤 다시 하세요.');
  if (!res.ok) throw new StopError(`로그인 실패(HTTP ${res.status}).`);
  const body = (await res.json()) as { token?: string; user?: { email?: string } };
  if (!body.token || !body.user?.email) throw new StopError('로그인 응답에 토큰이 없습니다.');
  return { token: body.token, email: body.user.email };
};

const fetchExport = async (base: string, token: string): Promise<MealDataExportType> => {
  const res = await request(`${base}${Routes.Meal.dataExport}`, {
    headers: { authorization: `Bearer ${token}` },
    timeoutMs: 120_000,
  });
  if (res.status === 429) throw new StopError('내보내기를 너무 자주 불렀습니다 — 잠시 뒤 다시 하세요.');
  if (!res.ok) throw new StopError(`내보내기 실패(HTTP ${res.status}).`);
  const parsed = MealDataExport.safeParse(await res.json());
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new StopError(
      `서버 내보내기 형식이 이 코드와 다릅니다(서버 판이 다를 수 있음): ${issue?.path.join('.')} ${issue?.message}`,
    );
  }
  return parsed.data;
};

const readExportFile = async (path: string): Promise<MealDataExportType> => {
  const parsed = MealDataExport.safeParse(JSON.parse(await readFile(resolve(path), 'utf8')));
  if (!parsed.success) throw new StopError(`식단 내보내기 형식의 파일이 아닙니다: ${path}`);
  return parsed.data;
};

// ── 사진 파일 ───────────────────────────────────────────────────────────

const photoPaths = (userId: string, token: string): { full: string; thumb: string } => {
  // 토큰은 uuid — 경로에 넣기 전에 다시 확인한다.
  MealPhotoToken.parse(token);
  const dir = join(PHOTO_DIR, userId);
  return { full: join(dir, `${token}.jpg`), thumb: join(dir, `${token}_t.jpg`) };
};

const missingPhotos = (userId: string, tokens: string[]): string[] =>
  tokens.filter((token) => {
    const { full, thumb } = photoPaths(userId, token);
    return !existsSync(full) || !existsSync(thumb);
  });

const downloadPhotos = async (
  base: string,
  token: string,
  userId: string,
  tokens: string[],
): Promise<{ saved: number; failed: string[] }> => {
  let saved = 0;
  const failed: string[] = [];
  const save = async (url: string, path: string): Promise<void> => {
    if (existsSync(path)) return;
    const res = await request(url, { headers: { authorization: `Bearer ${token}` }, timeoutMs: 60_000 });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    if (!(res.headers.get('content-type') ?? '').startsWith('image/')) throw new Error('이미지가 아닌 응답');
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length === 0) throw new Error('빈 파일');
    await mkdir(dirname(path), { recursive: true });
    await writeFile(`${path}.part`, buf);
    await rename(`${path}.part`, path);
  };
  const queue = [...tokens];
  const worker = async (): Promise<void> => {
    for (let next = queue.shift(); next; next = queue.shift()) {
      const paths = photoPaths(userId, next);
      try {
        await save(`${base}${Routes.Meal.photo(next)}`, paths.full);
        await save(`${base}${Routes.Meal.photoThumb(next)}`, paths.thumb);
        saved += 1;
      } catch (e) {
        failed.push(`${next} (${(e as Error).message})`);
      }
    }
  };
  await Promise.all(Array.from({ length: PHOTO_CONCURRENCY }, worker));
  return { saved, failed };
};

const removePhotoFiles = async (userId: string, tokens: string[]): Promise<number> => {
  let removed = 0;
  for (const token of tokens) {
    for (const path of Object.values(photoPaths(userId, token))) {
      try {
        await unlink(path);
        removed += 1;
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
      }
    }
  }
  return removed;
};

// ── 보고 ────────────────────────────────────────────────────────────────

const describeEntry = (entry: MealSyncEntryBrief): string => {
  const names = entry.names.slice(0, 3).join('·') + (entry.names.length > 3 ? ` 외 ${entry.names.length - 3}` : '');
  return `${entry.eatenDate} ${SLOT_LABEL[entry.slot] ?? entry.slot} ${names}`;
};

const listLines = (title: string, entries: MealSyncEntryBrief[]): string[] => {
  if (entries.length === 0) return [`  ${title} 0건`];
  const sorted = [...entries].sort((a, b) => b.eatenDate.localeCompare(a.eatenDate));
  return [
    `  ${title} ${entries.length}건`,
    ...sorted.slice(0, LIST_MAX).map((entry) => `    - ${describeEntry(entry)}`),
    ...(sorted.length > LIST_MAX ? [`    … 외 ${sorted.length - LIST_MAX}건`] : []),
  ];
};

const toBrief = (entry: MealSyncPlan['added'][number]): MealSyncEntryBrief => ({
  id: entry.id,
  eatenDate: entry.eatenDate,
  slot: entry.slot,
  names: entry.items.map((item) => item.name),
});

const planLines = (plan: MealSyncPlan, photoMissing: number): string[] => {
  const pref = { none: '서버에 저장한 설정 없음(로컬 그대로)', same: '같음', update: '서버 것으로 바꿈' }[plan.preference.action];
  return [
    '바뀔 것:',
    ...listLines('새로 생김', plan.added.map(toBrief)),
    ...listLines('고쳐짐', plan.changed.map(toBrief)),
    ...listLines('서버에 없어 지움', plan.removed),
    `  같음 ${plan.unchanged}건`,
    `  안 먹음 표시: 더함 ${plan.skips.add.length} · 지움 ${plan.skips.remove.length}`,
    `  식단 설정: ${pref}`,
    `  음식 id: 이름으로 다시 맞춤 ${plan.food.remapped}개 · 로컬 카탈로그에 없음 ${plan.food.unknown.length}종` +
      (plan.food.unknown.length > 0 ? ` (${plan.food.unknown.slice(0, 10).join(', ')})` : ''),
    ...(plan.storyFoods.length > 0
      ? [`  건강식단 음식: 로컬에 만들어 이음 ${plan.storyFoods.length}종 (${plan.storyFoods.map((f) => f.target.name).join(', ')})`]
      : []),
    `  사진 파일: 로컬에 없는 것 ${photoMissing}장 / 기록의 사진 ${plan.photoTokens.length}장` +
      (plan.droppedPhotoTokens.length > 0 ? ` · 지울 것 ${plan.droppedPhotoTokens.length}장` : ''),
  ];
};

// ── 실행 ────────────────────────────────────────────────────────────────

// 화면에 낸 줄을 그대로 data/meal-sync/last-run.txt 에도 남긴다(멈췄을 때도 그때까지의 줄과 함께).
const lines: string[] = [];
const say = (line = ''): void => {
  lines.push(line);
  console.log(line);
};
const writeReport = async (): Promise<void> => {
  await mkdir(OUT_DIR, { recursive: true });
  await writeFile(join(OUT_DIR, 'last-run.txt'), `${new Date().toISOString()}\n${lines.join('\n')}\n`);
};

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  const dbPath = targetDbPath();

  let source: MealDataExportType;
  let email: string;
  let auth: { base: string; token: string } | null = null;
  if (args.fromFile) {
    email = args.email ?? (await ask('로컬 계정 이메일: '));
    source = await readExportFile(args.fromFile);
    say(`식단 되돌리기 — ${args.fromFile} → ${dbPath}`);
  } else {
    const typed = args.email ?? (await ask(`${new URL(args.base).host} 이메일: `));
    const password = await askHidden('비밀번호(저장하지 않음): ');
    const session = await login(args.base, typed, password);
    email = session.email;
    auth = { base: args.base, token: session.token };
    source = await fetchExport(args.base, session.token);
    say(`식단 동기화 — ${args.base} → ${dbPath}`);
  }
  if (!email) throw new StopError('이메일이 비었습니다.');

  const prisma = new PrismaClient();
  try {
    const user = await prisma.user.findUnique({ where: { email }, select: { id: true } });
    if (!user) throw new StopError(`로컬 DB 에 ${email} 계정이 없습니다 — 먼저 같은 이메일로 가입해 두세요.`);
    const photoCount = source.entries.reduce((sum, entry) => sum + entry.photos.length, 0);
    say(`계정 ${email} (로컬 id ${user.id})`);
    say(
      `원본: 기록 ${source.entries.length}건 · 사진 ${photoCount}장 · 안 먹음 ${source.skips.length}칸` +
        ` · 내보낸 시각 ${source.exportedAt}`,
    );

    // 초안까지 — 관리자는 초안 레시피로도 기록한다.
    const stories = await mealStoryStore().list({ includeDrafts: true });
    const plan = await planMealSync(prisma, user.id, source, mealStoryFoodTargets(stories));
    const missing = missingPhotos(user.id, plan.photoTokens);
    for (const line of planLines(plan, missing.length)) say(line);

    if (args.dry) {
      say('');
      say('--dry 라 아무것도 바꾸지 않았습니다.');
      await writeReport();
      return;
    }

    if (mealSyncHasChanges(plan)) {
      await mkdir(OUT_DIR, { recursive: true });
      const stamp = new Date().toISOString().replace(/[:.]/g, '-');
      const backup = join(OUT_DIR, `${stamp}-before.json`);
      await writeFile(backup, JSON.stringify(await snapshotLocalMeals(prisma, user.id)));
      say('');
      say(`반영 전 로컬 식단을 남겼습니다: ${backup}`);
      await applyMealSync(prisma, plan);
      const removed = await removePhotoFiles(user.id, plan.droppedPhotoTokens);
      say(`DB 에 반영했습니다.${removed > 0 ? ` 사진 파일 ${removed}개를 지웠습니다.` : ''}`);
    } else {
      say('');
      say('DB 는 이미 서버와 같습니다.');
    }

    const stillMissing = missingPhotos(user.id, plan.photoTokens);
    if (stillMissing.length > 0) {
      if (auth) {
        const { saved, failed } = await downloadPhotos(auth.base, auth.token, user.id, stillMissing);
        say(`사진 ${saved}장을 받았습니다(원본+썸네일).${failed.length > 0 ? ` 못 받은 것 ${failed.length}장:` : ''}`);
        for (const line of failed.slice(0, LIST_MAX)) say(`    - ${line}`);
      } else {
        say(`로컬에 파일이 없는 사진 ${stillMissing.length}장 — 파일에서 되돌릴 땐 사진을 받지 않습니다.`);
      }
    }
    await writeReport();
  } finally {
    await prisma.$disconnect();
  }
}

main().catch(async (e: unknown) => {
  const message = e instanceof StopError || e instanceof MealSyncError ? e.message : (e as Error).stack ?? String(e);
  console.error(`\n멈춤: ${message}`);
  lines.push('', `멈춤: ${message}`);
  try {
    await writeReport();
  } catch {
    // 보고 파일을 못 써도 위 메시지로 충분하다.
  }
  process.exit(1);
});
