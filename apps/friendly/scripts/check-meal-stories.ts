// 건강식단 스토리 점검 — 올리기 전에 돌린다. 오류가 있으면 끝 코드 1.
//
// 실행: pnpm --filter friendly check:meal-stories [--slug=<slug>]
//   형식(zod) → 가리킴(없는 식품·출처·단계·사진) → 말투(효능 단정·글에 박힌 영양 값) → 게시 조건(검수일·표지)
//   → 사진 크기 → foods.json 이 표준데이터와 같은지(data/open/food/ 가 있을 때) → 계산된 숫자 전부와 출처 목록.
// 마지막 두 목록은 사람이 원본과 맞춰 보는 용도다. 절차 전체는 docs/meal-story-authoring.md.

/* eslint-disable no-console */
import { readdir, readFile, stat } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import type { MealStoryFigureType, MealStoryType } from '@repo/api-contract';
import { checkMealStory, kickerClashWarnings, type ImageInfo } from '../src/modules/meal-story/meal-story.check.js';
import { formatAmount } from '../src/modules/meal-story/meal-story.defs.js';
import { buildMealStoryFoods, foodDbsOf, loadFoodTables, missingFoodFiles } from '../src/modules/meal-story/meal-story.foods.js';
import { MEAL_PANTRY_FILE, MealPantryScript, mealPantryDir, resolveMealPantry } from '../src/modules/meal-story/meal-pantry.js';
import { MealStoryFoodsFile, type MealStoryFoodsFileType, type MealStoryScriptType } from '../src/modules/meal-story/meal-story.script.js';
import {
  MEAL_STORY_FOODS_FILE,
  MEAL_STORY_IMAGE_DIR,
  loadMealStoryDir,
  mealStoryDir,
} from '../src/modules/meal-story/meal-story.store.js';

const REPO_ROOT = resolve(fileURLToPath(import.meta.url), '../../../..');
const ONLY = process.argv.find((a) => a.startsWith('--slug='))?.slice('--slug='.length) ?? null;

const fig = (f: MealStoryFigureType): string => {
  if (f.my) return `(내 기록 ${f.my} — 화면이 채움)`;
  const v = f.value === null ? '값 없음' : formatAmount(f.value, f.unit);
  return `${v}${f.basis ? ` · ${f.basis}` : ''}${f.detail ? ` · ${f.detail}` : ''}${f.sources.length ? ` [${f.sources.join(', ')}]` : ''}`;
};

const figureLines = (story: MealStoryType): string[] => {
  const out: string[] = [];
  story.scenes.forEach((s, i) => {
    const w = `장면 ${i + 1}`;
    if (s.type === 'stat') s.figures.forEach((f) => out.push(`${w} · ${f.label}: ${fig(f.figure)}`));
    if (s.type === 'bars') {
      s.bars.forEach((b) => {
        out.push(`${w} · ${b.label}: ${fig(b.figure)}`);
        if (b.aside) out.push(`${w} · ${b.label} 옆 ${b.aside.label}: ${fig(b.aside.figure)}`);
      });
    }
    if (s.type === 'lineup') s.rows.forEach((r) => out.push(`${w} · ${r.label}${r.sub ? `(${r.sub})` : ''}: ${fig(r.figure)}`));
    if (s.type === 'journey') {
      out.push(`${w} · ${s.limit.label}(기준): ${fig(s.limit.figure)}`);
      s.stops.forEach((st) => out.push(`${w} · ${st.label} ${st.name}${st.sub ? `(${st.sub})` : ''}: ${fig(st.figure)}`));
    }
    if (s.type === 'spread') s.dishes.forEach((d) => out.push(`${w} · ${d.label}${d.sub ? `(${d.sub})` : ''}: ${fig(d.figure)}`));
    if (s.type === 'board') {
      out.push(`${w} · ${s.limit.label}(판 전체): ${fig(s.limit.figure)}`);
      s.items.forEach((it) => out.push(`${w} · ${it.label}${it.sub ? `(${it.sub})` : ''}: ${fig(it.figure)}`));
    }
    if (s.type === 'dive') {
      out.push(`${w} · ${s.limit.label}(바다의 선): ${fig(s.limit.figure)}`);
      s.items.forEach((it) => out.push(`${w} · ${it.label}${it.sub ? `(${it.sub})` : ''}: ${fig(it.figure)}`));
    }
    if (s.type === 'nutrition') s.rows.forEach((r) => out.push(`${w} · ${r.label}: ${fig(r.figure)}`));
  });
  return out;
};

const imagesOf = async (dir: string): Promise<ImageInfo[]> => {
  let names: string[];
  try {
    names = await readdir(join(dir, MEAL_STORY_IMAGE_DIR));
  } catch {
    return [];
  }
  const out: ImageInfo[] = [];
  for (const file of names) {
    const p = join(dir, MEAL_STORY_IMAGE_DIR, file);
    const meta = await sharp(p).metadata().catch(() => null);
    out.push({ file, bytes: (await stat(p)).size, width: meta?.width ?? null, height: meta?.height ?? null });
  }
  return out;
};

// 흔한 재료 목록(content/meal-pantry) — 못 푼 재료, 레시피 재료마다 권할 것이 적혔는지, foods.json 이 표준데이터와 같은지.
const checkPantry = async (recipeFoodIds: ReadonlySet<string>): Promise<string[]> => {
  const dir = mealPantryDir();
  const script = MealPantryScript.parse(JSON.parse(await readFile(join(dir, MEAL_PANTRY_FILE), 'utf8')));
  const foodsFile = MealStoryFoodsFile.parse(JSON.parse(await readFile(join(dir, MEAL_STORY_FOODS_FILE), 'utf8')));
  const errors = [...resolveMealPantry(script, foodsFile).issues];
  for (const id of recipeFoodIds) if (!script.similar[id]) errors.push(`similar 에 레시피 재료 '${id}' 가 없다 — 권할 것이 없으면 빈 목록으로 적는다`);
  const asStory = { foods: script.foods, scenes: [], sources: [] } as unknown as MealStoryScriptType;
  const { tables } = loadFoodTables([process.cwd(), REPO_ROOT], foodDbsOf(asStory));
  if (missingFoodFiles(asStory, tables).length === 0) {
    const rebuilt = buildMealStoryFoods(asStory, tables);
    errors.push(...rebuilt.problems);
    if (JSON.stringify(rebuilt.file) !== JSON.stringify(foodsFile)) errors.push('foods.json 이 표준데이터와 다르다 — pnpm --filter friendly build:meal-stories --slug=pantry');
  }
  console.log(`\n[흔한 재료 목록] ${script.foods.length}가지`);
  for (const e of errors) console.log(`  ✗ ${e}`);
  return errors;
};

const main = async (): Promise<void> => {
  const root = mealStoryDir();
  const allSlugs = (await readdir(root, { withFileTypes: true }))
    .filter((d) => d.isDirectory() && !d.name.startsWith('.') && !d.name.startsWith('_'))
    .map((d) => d.name);
  // 머리말 겹침은 다른 편과 견줘야 안다 — --slug 로 한 편만 볼 때도 모든 편의 머리말을 읽는다(형식이 틀린 편은 아래에서 ✗).
  const kickers = new Map<string, string | null>();
  for (const s of allSlugs) {
    try {
      kickers.set(s, (await loadMealStoryDir(join(root, s))).listItem.kicker);
    } catch {
      // 못 읽은 편은 견주지 않는다.
    }
  }
  const slugs = allSlugs.filter((s) => !ONLY || s === ONLY);
  // 원고를 먼저 읽어, 점검할 편이 쓰는 표준데이터만 읽는다(가공식품 전체판은 60MB — 안 쓰는 편만 볼 때는 읽지 않는다).
  const loadedBySlug = new Map<string, Awaited<ReturnType<typeof loadMealStoryDir>> | Error>();
  for (const slug of slugs) {
    try {
      loadedBySlug.set(slug, await loadMealStoryDir(join(root, slug)));
    } catch (e) {
      loadedBySlug.set(slug, e instanceof Error ? e : new Error(String(e)));
    }
  }
  const dbs = [...new Set([...loadedBySlug.values()].flatMap((l) => (l instanceof Error ? [] : foodDbsOf(l.script))))];
  const { tables, paths } = loadFoodTables([process.cwd(), REPO_ROOT], dbs);
  const haveTables = Object.keys(paths).length > 0;
  let failed = false;

  for (const slug of slugs) {
    const dir = join(root, slug);
    console.log(`\n[${slug}]`);
    const loaded = loadedBySlug.get(slug)!;
    if (loaded instanceof Error) {
      console.log(`  ✗ ${loaded.message}`);
      failed = true;
      continue;
    }
    let foodsFile: MealStoryFoodsFileType | null;
    try {
      foodsFile = MealStoryFoodsFile.parse(JSON.parse(await readFile(join(dir, MEAL_STORY_FOODS_FILE), 'utf8')));
    } catch {
      foodsFile = null;
    }
    const result = checkMealStory(loaded, { images: await imagesOf(dir), foodsFile });
    result.warnings.push(...kickerClashWarnings(slug, kickers));
    const missing = missingFoodFiles(loaded.script, tables);
    if (missing.length > 0 && haveTables) {
      // 이 편이 쓰는 파일이 이 컴퓨터에 없다(전체판은 따로 만들어야 한다) — 맞춰 보지 못할 뿐 원고가 틀린 것은 아니다.
      result.warnings.push(`data/open/food/ 에 ${missing.join('·')} 이 없어 foods.json 을 원본과 맞춰 보지 못했다`);
    } else if (haveTables) {
      const rebuilt = buildMealStoryFoods(loaded.script, tables);
      const same = JSON.stringify(rebuilt.file) === JSON.stringify(foodsFile);
      if (!same) result.errors.push('foods.json 이 표준데이터·원고와 다르다 — pnpm --filter friendly build:meal-stories');
      for (const p of rebuilt.problems) result.errors.push(p);
    } else {
      result.warnings.push('data/open/food/ 표준데이터가 없어 foods.json 을 원본과 맞춰 보지 못했다');
    }

    console.log(`  ${loaded.script.status === 'published' ? '게시' : '초안'} · 장면 ${loaded.story.scenes.length}장 · 검수일 ${loaded.script.reviewedAt ?? '없음'}`);
    for (const e of result.errors) console.log(`  ✗ ${e}`);
    for (const w of result.warnings) console.log(`  △ ${w}`);
    console.log('  ── 계산된 숫자');
    for (const l of figureLines(loaded.story)) console.log(`    ${l}`);
    console.log('  ── 값의 출처(사람이 원본과 맞춰 본다)');
    for (const r of result.review) console.log(`    ${r}`);
    for (const s of loaded.story.sources) console.log(`    [${s.id}] ${s.label}${s.url ? ` ${s.url}` : ''}`);
    if (result.errors.length > 0) failed = true;
  }
  if (!ONLY) {
    const ids = new Set([...loadedBySlug.values()].flatMap((l) => (l instanceof Error ? [] : (l.script.recipe?.ingredients ?? []).map((i) => i.food))));
    if ((await checkPantry(ids)).length > 0) failed = true;
  }
  if (failed) {
    console.log('\n점검 실패');
    process.exitCode = 1;
  } else {
    console.log(`\n점검 통과 (${slugs.length}편)`);
  }
};

void main();
