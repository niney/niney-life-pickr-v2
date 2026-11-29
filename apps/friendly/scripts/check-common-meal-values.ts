/* eslint-disable no-console -- 점검 결과를 터미널에 그대로 찍는 스크립트 */
// 흔한 한 끼 목록(common-meals)의 '한 끼 1인분' 값 점검 — 추천 후보와 식단 저장이 쓰는 값(mealServingNutrition) 그대로 뽑아
// 근거가 약한 것을 추린다. 읽기만 한다.
//
// 왜: 외식 어휘·800선 행은 영양이 없어 이름 끝이 같은 행의 값을 빌리는데, 그 행이 식약처 조리식품 레시피 DB(나트륨·당 줄이기
// 레시피 모음)의 작은 한 접시이면 흔한 음식이 저열량·저염으로 잡힌다 — 치킨 342kcal·나트륨 290mg, 북엇국 나트륨 78mg,
// 참치김밥 109mg 이 그랬다(2026-11-27·28). 추천은 그 값으로 건강 점수를 매기고 후보 줄에 나트륨을 적어 모델에게 준다.
// 카탈로그를 다시 적재하거나 흔한 한 끼 목록을 고친 뒤 한 번 돌려 본다.
//
// 실행: pnpm --filter friendly check:common-meal-values [--all]   (목록 이름이 후보로 쓰이는지는 check:common-meals)
//   기본은 눈여겨볼 행만(값 없음 · 레시피 값 · 빌린 값 · 튀김인데 100g당 200kcal 미만), --all 은 전부.
//   바로잡을 때는 같은 음식의 식약처 음식 DB 행을 찾아 food-curated-seeds 의 덮어쓰기 시드로 옮긴다(값을 지어내지 않는다).

import { PrismaClient } from '@prisma/client';
import { normalizeTerm } from '../src/lib/text.js';
import { loadLexicon } from '../src/modules/food/engine/index.js';
import { curatedOverrideNames } from '../src/modules/food/food-curated-seeds.js';
import { kcalPer100gOf, mealServingNutrition } from '../src/modules/food/food-serving.js';
import { COMMON_MEALS } from '../src/modules/meal-recommendation/common-meals.js';

const ALL = process.argv.includes('--all');
// 같은 식약처 DB 에서 튀김의 분석 행은 100g당 250~330kcal, 재료량으로 계산한 산출 행은 110~220kcal 이다(돈가스 280 · 148,
// 양념 닭튀김 276 · 125, 새우튀김 244 · 145) — 산출 값에는 흡수한 기름이 빠진다.
const FRIED_LOW_KCAL_PER_100G = 200;
const RECIPE_SOURCE = 'mfds-recipe';

const main = async (): Promise<void> => {
  const prisma = new PrismaClient();
  try {
    const lex = await loadLexicon(prisma);
    const names = Object.entries(COMMON_MEALS).flatMap(([group, list]) => list.map((name) => ({ group, name })));
    const rows = await prisma.foodItem.findMany({
      where: { active: true, nameNorm: { in: names.map((n) => normalizeTerm(n.name)) } },
    });
    const byNorm = new Map<string, (typeof rows)[number]>();
    for (const row of rows) if (!byNorm.has(row.nameNorm)) byNorm.set(row.nameNorm, row);
    // 큐레이션 시드가 값을 바로잡은 행은 출처가 레시피로 남아 있어도 레시피 값이 아니다.
    const corrected = curatedOverrideNames();
    const r0 = (v: number | null | undefined): string => (v === null || v === undefined ? '-' : String(Math.round(v)));

    const buckets: Record<string, string[]> = { '카탈로그에 없음': [], '값 없음': [], '레시피 값': [], '빌린 값': [], '튀김인데 100g당 열량이 낮음': [] };
    const table: string[] = [];
    for (const { group, name } of names) {
      const row = byNorm.get(normalizeTerm(name));
      if (!row) {
        buckets['카탈로그에 없음']!.push(name);
        continue;
      }
      const n = mealServingNutrition(row, { isMain: true }, lex);
      const k100 = kcalPer100gOf(row);
      const line = `${row.name} — 한 끼 ${r0(n.kcal)}kcal · 나트륨 ${r0(n.sodiumMg)}mg${row.servingG ? ` (${r0(row.servingG)}g, 100g당 ${r0(k100)}kcal)` : ''}`;
      table.push(`${group} | ${line} | ${row.source} · ${n.basis}${n.nutritionFrom ? ` ← ${n.nutritionFrom}` : ''}`);
      if (n.basis === 'missing') buckets['값 없음']!.push(row.name);
      else if (n.basis === 'donor_estimate') buckets['빌린 값']!.push(`${line} ← ${n.nutritionFrom ?? '?'}`);
      else if (row.source === RECIPE_SOURCE && !corrected.has(row.name)) buckets['레시피 값']!.push(line);
      if (row.dishType === 'fried' && k100 !== null && k100 < FRIED_LOW_KCAL_PER_100G) {
        buckets['튀김인데 100g당 열량이 낮음']!.push(line);
      }
    }

    console.log(`흔한 한 끼 ${names.length}개 — 카탈로그 행 ${table.length}개`);
    for (const [title, list] of Object.entries(buckets)) {
      console.log(`\n## ${title} — ${list.length}개`);
      if (title === '카탈로그에 없음' || title === '값 없음') console.log(list.join(', ') || '없음');
      else for (const line of list) console.log(`- ${line}`);
    }
    if (ALL) {
      console.log('\n## 전체');
      for (const line of table) console.log(line);
    }
  } finally {
    await prisma.$disconnect();
  }
};

main().catch((e: unknown) => {
  console.error(e);
  process.exitCode = 1;
});
