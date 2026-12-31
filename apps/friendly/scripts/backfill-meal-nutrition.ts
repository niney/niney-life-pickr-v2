// 이미 저장된 식단 항목에 영양 스냅샷을 채운다. 항목 저장 시점에는 서버가 자동으로 붙이지만,
// (1) 영양 컬럼이 생기기 전에 저장된 기록과 (2) 카탈로그 영양이 나중에 보강된 음식은 비어 있다.
// 카탈로그 적재(load:food-catalog --backfill-nutrition) 뒤에 한 번 돌리면 된다.
//
// 실행: pnpm --filter friendly backfill:meal-nutrition [--dry-run] [--refresh] [--name=치킨,우유] [--estimate]
//   --refresh: 이미 값이 있는 항목도 카탈로그·어휘 현재 값으로 다시 계산한다(카탈로그 영양을 고쳤거나,
//              1인분 중량 규칙·어드민 "1인분 기준 중량" 어휘를 바꾼 뒤). 이름 추정으로 채운 항목(카탈로그 행에 값이 없어
//              다른 음식 기준으로 추정 — '소세지' ← 소시지)은 식단 저장과 같은 이름 추정을 다시 한다(캐시만, 묻지 않는다).
//   --name: 그 이름의 항목만 본다(쉼표로 여럿). 카탈로그의 한 음식 값을 바로잡은 뒤 그 음식의 기록만 다시 계산할 때
//           --refresh 와 함께 쓴다 — --refresh 만 쓰면 모든 사람의 모든 기록이 지금 카탈로그 값으로 바뀐다.
//   --estimate: 카탈로그로도 못 채운 이름을 식단 저장과 같은 이름 추정(규칙 → LLM 매칭 → 웹 실측)으로 채운다.
//               아직 안 물어본 이름은 LLM·웹에 묻는다(--dry-run 이면 묻지 않고 캐시로 채울 수 있는 것만 보인다).
//   --products: 포장 제품 값(식약처 가공식품 DB, load:mfds-foods)이 붙는 항목만 다시 계산한다 — 제품 표를 처음 넣었거나
//               다시 넣은 뒤. 다른 항목은 건드리지 않는다.
//
// 계산은 저장 경로(MealService)와 같다 — 프랜차이즈 제공 영양정보·조각 수 규칙(brand-food)을 먼저 보고, 없으면 mealServingNutrition 을 쓴다
// (카탈로그가 이름을 모르면 포장 제품 값이 먼저) — 주식의 카탈로그 1인분이 기준량(100g)
// 이하이면 종류별 통상 1인분으로 환산하고, 양은 사용자가 적은 인분 수 → 서수(조금·보통·많이) 순으로 곱한다.

import { PrismaClient } from '@prisma/client';
import { mealPortionFactor } from '@repo/utils';
import { env } from '../src/config/env.js';
import { AiConfigService } from '../src/modules/ai/ai.config.service.js';
import { buildLlmProviderEnv } from '../src/modules/ai/llm-provider-env.js';
import { FoodService } from '../src/modules/food/food.service.js';
import { getMenuServingResolver } from '../src/modules/food/brand-food.data.js';
import { mealServingNutrition } from '../src/modules/food/food-serving.js';
import { FoodWebEstimateService } from '../src/modules/food/food-web-estimate.service.js';
import { MenuLlmMatchService } from '../src/modules/food/menu-llm-match.service.js';
import { MenuNutritionResolver } from '../src/modules/food/menu-nutrition.js';
import { MfdsFoodService } from '../src/modules/food/mfds-food.service.js';
import { MealNutritionEstimator } from '../src/modules/meal/meal-nutrition-estimate.js';

const DRY_RUN = process.argv.includes('--dry-run');
// 스냅샷은 원래 안 바꾸는 게 원칙이다(과거 기록이 흔들리면 안 된다). --refresh 는 카탈로그 쪽
// 값이나 1인분 규칙이 틀렸던 걸 바로잡은 뒤에만 쓰는 명시적 재계산이다.
const REFRESH = process.argv.includes('--refresh');
const ESTIMATE = process.argv.includes('--estimate');
const PRODUCTS = process.argv.includes('--products');
const NAMES = (process.argv.find((a) => a.startsWith('--name='))?.slice('--name='.length) ?? '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);
const prisma = new PrismaClient();

const round = (v: number | null, digits: number): number | null =>
  v === null ? null : Number(v.toFixed(digits));

const main = async (): Promise<void> => {
  console.log(`=== 식단 항목 영양 보강 ${DRY_RUN ? '(--dry-run)' : ''}${REFRESH ? ' (--refresh)' : ''}${PRODUCTS ? ' (--products)' : ''}${NAMES.length > 0 ? ` (이름: ${NAMES.join('·')})` : ''} ===`);
  const food = new FoodService(prisma);
  const lexicon = await food.servingLexicon();
  const products = new MfdsFoodService(prisma);
  const items = await prisma.mealItem.findMany({
    // 레시피에서 재료를 빼거나 바꾼 항목은 고른 대로 센 값이라 카탈로그 값으로 덮지 않는다.
    where: { recipeJson: null, ...(REFRESH || PRODUCTS ? {} : { kcal: null }), ...(NAMES.length > 0 ? { name: { in: NAMES } } : {}) },
    select: {
      id: true,
      name: true,
      foodId: true,
      portion: true,
      servings: true,
      isMain: true,
      kcal: true,
      proteinG: true,
      sodiumMg: true,
      nutritionFrom: true,
      nutritionBasis: true,
      catalogMatchedBy: true,
      menuName: true,
      entry: { select: { placeName: true } },
    },
  });
  console.log(`${REFRESH || PRODUCTS ? '재계산 대상' : '영양이 빈 항목'} ${items.length}건`);

  // 이름 추정(--refresh 의 추정 항목용) — 처음 필요할 때 만든다. lookup 은 캐시만 읽는다(LLM·웹에 묻지 않는다).
  let estimator: MealNutritionEstimator | null = null;
  const estimatorFor = (): MealNutritionEstimator => (estimator ??= buildEstimator(food));

  let changed = 0;
  // 카탈로그로 채운 항목 — --dry-run 이면 실제로 쓰지 않아 아래 이름 추정이 이들을 빈 항목으로 다시 세지 않게 뺀다.
  const filledByCatalog = new Set<string>();
  for (const item of items) {
    // 저장 당시 매칭된 행을 우선 보고, 없으면(삭제·비활성) 이름으로 다시 찾는다.
    const row = (item.foodId ? await food.getServingRow(item.foodId) : null) ?? (await food.matchFood(item.name));
    const serving = getMenuServingResolver();
    const served = serving.resolveItem(
      { name: item.name, menuName: item.menuName, placeName: item.entry.placeName },
      lexicon,
    );
    let n = served ?? mealServingNutrition(row, { isMain: item.isMain }, lexicon);
    // 포장 제품 — 저장 경로와 같은 조건(카탈로그가 그 이름의 영양을 모르고, 식당 메뉴·업체 값·사용자가 고른 음식이 아닐 때).
    let product = false;
    if (!served && item.catalogMatchedBy !== 'food_id' && !item.menuName) {
      const named = await food.matchFood(item.name);
      const knows =
        named !== null &&
        named.matchedBy !== 'fuzzy' &&
        mealServingNutrition(named, { isMain: item.isMain }, lexicon).basis !== 'missing';
      const hit = knows ? null : await products.lookup(item.name);
      if (hit) {
        n = hit;
        product = true;
      }
    }
    if (PRODUCTS && !product) continue;
    if (n.basis === 'missing') n = serving.uniqueByName(item.name, lexicon) ?? n;
    // 이름 추정으로 채운 항목 — 기준 음식의 카탈로그 값이 바뀌었을 수 있다(소시지 770 → 72kcal, 2026-12-07).
    if (n.basis === 'missing' && REFRESH && item.nutritionBasis === 'donor_estimate') {
      const { estimate } = await estimatorFor().lookup(item.name, item.isMain);
      if (estimate) n = estimate;
    }
    // 카탈로그에도 근거가 없으면 기존 스냅샷을 지우지 않는다(카탈로그 행이 사라진 경우 등).
    if (n.basis === 'missing') continue;

    const f = item.servings ?? mealPortionFactor(item.portion);
    const next = {
      kcal: round(n.kcal === null ? null : n.kcal * f, 0),
      proteinG: round(n.proteinG === null ? null : n.proteinG * f, 1),
      sodiumMg: round(n.sodiumMg === null ? null : n.sodiumMg * f, 0),
      nutritionFrom: n.nutritionFrom,
      nutritionBasis: n.basis,
    };
    const same =
      next.kcal === item.kcal &&
      next.proteinG === item.proteinG &&
      next.sodiumMg === item.sodiumMg &&
      next.nutritionFrom === item.nutritionFrom &&
      next.nutritionBasis === item.nutritionBasis;
    if (same) continue;

    if (!DRY_RUN) await prisma.mealItem.update({ where: { id: item.id }, data: next });
    changed += 1;
    filledByCatalog.add(item.id);
    const before = item.kcal === null ? '' : `${Math.round(item.kcal)} → `;
    // 제품·업체가 표시한 값(근거 direct)은 '추정'이 아니다.
    const note = next.nutritionFrom ? `, ${next.nutritionFrom}${next.nutritionBasis === 'direct' ? '' : ' 기준 추정'}` : '';
    console.log(`  ${item.name}${item.isMain ? '' : '(반찬)'} ← ${row?.name ?? '?'} (${before}${next.kcal ?? '?'}kcal${note})`);
  }
  console.log(`\n${DRY_RUN ? '바뀔' : '바꾼'} 항목 ${changed} / ${items.length}건. 나머지는 그대로이거나 카탈로그에 영양이 없다.`);
  if (ESTIMATE) await estimateMissing(food, filledByCatalog);
  await prisma.$disconnect();
};

// 식단 저장과 같은 이름 추정(규칙 → LLM 매칭 캐시 → 웹 실측 캐시).
const buildEstimator = (food: FoodService): MealNutritionEstimator =>
  new MealNutritionEstimator({
    prisma,
    food,
    resolver: new MenuNutritionResolver(prisma),
    llm: new MenuLlmMatchService(prisma, new AiConfigService(prisma, buildLlmProviderEnv()), {
      model: env.OLLAMA_MENU_MATCH_MODEL,
    }),
    web: new FoodWebEstimateService(prisma),
  });

// 카탈로그로도 빈 이름 — 식단 저장과 같은 이름 추정. 묻는 건 이름당 LLM 한 번·웹 한 번(캐시는 맛집 메뉴와 같이 쓴다).
const estimateMissing = async (food: FoodService, filledByCatalog: ReadonlySet<string>): Promise<void> => {
  const missing = (
    await prisma.mealItem.findMany({
      where: { nutritionBasis: 'missing' },
      select: { id: true, name: true },
    })
  ).filter((m) => !filledByCatalog.has(m.id));
  const names = [...new Set(missing.map((m) => m.name.trim()))];
  console.log(`\n=== 이름 추정 — 열량이 빈 이름 ${names.length}개 ===`);
  if (names.length === 0) return;
  const estimator = buildEstimator(food);
  if (!DRY_RUN) await estimator.ask(names);
  for (const name of names) {
    const { estimate, askable } = await estimator.lookup(name, true);
    const what = estimate
      ? `약 ${Math.round(estimate.kcal ?? 0)}kcal(주식 1인분) ← ${estimate.nutritionFrom} 기준 추정`
      : askable
        ? '아직 안 물어봄'
        : '못 찾음';
    console.log(`  ${name}: ${what}`);
  }
  if (DRY_RUN) return;
  const filled = await estimator.fillMissingItems(names);
  console.log(`채운 항목 ${filled} / ${missing.length}건.`);
};

void main();
