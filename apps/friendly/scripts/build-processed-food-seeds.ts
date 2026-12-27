// 가공식품 대표값 시드를 만든다 — 식약처 가공식품 DB 전체판에서 식단에 흔히 곁들이는 가공식품(소시지·햄 …)의
// 100g당 중앙값과 1회 섭취참고량을 뽑아 src/modules/food/food-processed-seeds.ts 로 적는다(그 파일은 손으로 고치지 않는다).
//
// 실행: pnpm --filter friendly build:processed-food-seeds [--file=<csv 경로>]
//   --file 이 없으면 data/open/food/mfds-processed-full.csv(build:processed-food-csv 가 만든다, git 밖).
//   만든 뒤 `load:food-catalog --source=curated` 로 카탈로그에 넣는다(큐레이션 시드에 함께 실린다).
//
// 왜(2026-12-07): 식단에 '소세지'를 적으면 카탈로그 '소시지' 행 — 식약처 음식 DB 의 프랜차이즈 업체 제공 값(봉수아피자
// 그릴소시지 350g 770kcal) — 을 그대로 써서 곁들인 소시지가 770kcal 로 잡혔다. 같은 이름의 가공식품은 제품이 수천 개라
// 그 중앙값과 식약처 표시기준의 1회 섭취참고량(소시지 30g)이 '소시지 한 번'에 가깝다.
//
// 고르는 법:
//   - 대표식품명이 그 이름이고 영양성분 기준량이 100g 인 제품 중 **식품명에도 그 말이 든 것** — 대표식품명 '햄'에는
//     훈제오리·족발이, '소시지'에는 훈제오리 슬라이스가 섞여 있다.
//   - 같은 제품이 여러 번 실린 행(식품명·제조사·열량·나트륨이 같다)은 한 번만 센다.
//   - 성분은 값을 적은 제품이 절반을 넘는 것만(열량·탄단지·당류·나트륨) — 칼슘·칼륨·비타민C 는 적은 제품이 드물고
//     강화 제품에 치우친다. 지어낸 값은 없다.
//   - 1인분은 그 대표식품명의 1회 섭취참고량(제품마다 같다). 단위가 g 이 아니거나 제품마다 다르면 멈춘다.
//   - 포장 제품 종류(2026-12-27 — 호빵·컵라면·그래놀라)는 이름 끝말로 고르고(대표식품명 '호빵/찐빵' 에는 호빵 아닌 찐빵이
//     섞인다), 한 개씩 먹는 것은 1인분을 한 개 포장 중량의 중앙값으로 한다(호빵 1회 섭취참고량 70g < 한 개 95g). 식단은
//     같은 무게를 어휘 portion(engine/lexicon.ts)으로도 정해 둔다 — 100g 이하 1인분이 종류의 통상 1인분으로 늘지 않게.

/* eslint-disable no-console */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { FoodDishTypeType, FoodMainIngredientType } from '@repo/api-contract';
import { iterateCsvRows } from '../src/lib/csv.js';

const REPO_ROOT = resolve(fileURLToPath(import.meta.url), '../../../..');
const DEFAULT_CSV = join(REPO_ROOT, 'data', 'open', 'food', 'mfds-processed-full.csv');
const OUT = resolve(fileURLToPath(import.meta.url), '../../src/modules/food/food-processed-seeds.ts');

interface Pick {
  /** 카탈로그 이름. */
  name: string;
  /** 가공식품 DB 대표식품명(여럿이면 배열). */
  rep: string | readonly string[];
  /** 식품명 조건 — nameOn 이 'base' 면 괄호·띄어쓰기를 지운 이름에 댄다(끝말 /호빵$/), 아니면 원래 이름(든 말). */
  nameRe: RegExp;
  nameOn?: 'raw' | 'base';
  /** 빼는 식품명(원래 이름에 댄다). */
  excludeRe?: RegExp;
  /** 1인분 — 'ref' 1회 섭취참고량(기본, 제품마다 같아야 한다) · 'pack' 한 개 포장 중량의 중앙값. */
  serving?: 'ref' | 'pack';
  /** 조리형태(기본 '기타'). 식단의 1인분은 serving 이 100g 이하면 어휘 portion 으로도 정해 둔다. */
  dishType?: FoodDishTypeType;
  mainIngredient: FoodMainIngredientType;
  /** 같은 이름의 공공 데이터 행이 이미 값을 갖고 있어도 이 값으로 바로잡는다. 아니면 빈 칸만 채운다. */
  override: boolean;
  /** 왜 넣었는지(생성 파일에 주석으로 남는다). */
  why: string;
}

// 조리형태는 모두 '기타'(other) — 통상 1인분 키가 없어 식단은 1회 섭취참고량을 쓰고, 메뉴 칼로리는 100g당으로만 보인다.
const PICKS: Pick[] = [
  {
    name: '소시지', rep: '소시지', nameRe: /소시지|소세지|비엔나|프랑크|후랑크/, mainIngredient: 'pork', override: true,
    why: "음식 DB 의 프랜차이즈 업체 제공 행(그릴소시지 350g 770kcal, 조리형태 '회')을 바로잡는다",
  },
  { name: '햄', rep: '햄', nameRe: /햄/, mainIngredient: 'pork', override: false, why: '카탈로그에 없었다' },
  { name: '베이컨', rep: '베이컨', nameRe: /베이컨/, mainIngredient: 'pork', override: false, why: '외식 어휘 행에 값이 없었다' },
  { name: '어묵', rep: '어묵', nameRe: /어묵/, mainIngredient: 'fish', override: false, why: '외식 어휘 행에 값이 없었다' },
  { name: '두부', rep: '두부', nameRe: /두부/, mainIngredient: 'tofu_bean', override: false, why: '외식 어휘 행에 값이 없었다' },
  // 포장 제품 종류(2026-12-27) — 식단에 흔히 적는데 카탈로그에 없던 이름.
  {
    name: '호빵', rep: ['호빵/찐빵', '기타 빵'], nameRe: /호빵$/, nameOn: 'base', serving: 'pack', dishType: 'bakery',
    mainIngredient: 'grain', override: false,
    why: "카탈로그에 없어 이름 추정(찐빵 웹 실측 · 빵 통상 1인분 100g)으로 452kcal 가 됐다",
  },
  {
    name: '컵라면', rep: '라면', nameRe: /컵|사발|용기/, excludeRe: /누들|당면|쌀국수|우동|소바/, serving: 'pack',
    dishType: 'noodle', mainIngredient: 'grain', override: false,
    why: "카탈로그에 없어 비슷한 이름 '라면'(국물째 550g)의 값이 붙었다. 다른 국수(컵누들·쌀국수·우동)는 뺀다",
  },
  {
    name: '그래놀라', rep: '시리얼', nameRe: /그래놀라$/, nameOn: 'base', dishType: 'bakery', mainIngredient: 'grain',
    override: false, why: '카탈로그에 없어 열량이 비었다. 1인분은 어휘 portion(한 그릇 40g)이 정한다',
  },
];

// 가공식품 DB 열 → 100g당 영양소 키(NutrientsPer100g). 열량은 따로.
const NUTRIENT_COLUMNS: ReadonlyArray<readonly [string, string]> = [
  ['탄수화물(g)', 'carbG'],
  ['단백질(g)', 'proteinG'],
  ['지방(g)', 'fatG'],
  ['당류(g)', 'sugarG'],
  ['식이섬유(g)', 'fiberG'],
  ['나트륨(mg)', 'sodiumMg'],
  ['칼륨(mg)', 'potassiumMg'],
  ['칼슘(mg)', 'calciumMg'],
  ['비타민 C(mg)', 'vitaminCMg'],
];
const MIN_REPORTED_SHARE = 0.5;
const MIN_PRODUCTS = 100;

const args = process.argv.slice(2);
const fileArg = args.find((a) => a.startsWith('--file='))?.slice('--file='.length);
const csvPath = resolve(fileArg ?? DEFAULT_CSV);
if (!existsSync(csvPath)) {
  console.error(`가공식품 CSV 가 없다: ${csvPath}\n  pnpm --filter friendly build:processed-food-csv 로 먼저 만든다(docs/data-sources.md).`);
  process.exit(1);
}

const PAREN = /[(（[][^)）\]]*[)）\]]/gu;
const baseName = (name: string): string => name.replace(PAREN, '').replace(/\s+/g, '');
// '120g' · '1,200g' · '250ml' · '1.8L' → 숫자(g·ml 같이 본다). 여러 양을 늘어놓은 분류 공통 문구는 null.
const amount = (v: string | undefined): number | null => {
  const m = /^\s*([\d,]+(?:\.\d+)?)\s*(g|ml|kg|l)(?:\s*\(\s*(?:g|ml)\s*\))?\s*$/i.exec(v ?? '');
  if (!m) return null;
  const n = Number(m[1]!.replace(/,/g, ''));
  return /^(kg|l)$/i.test(m[2]!) ? n * 1000 : n;
};
const repsOf = (pick: Pick): readonly string[] => (typeof pick.rep === 'string' ? [pick.rep] : pick.rep);
// 한 개 포장으로 셀 무게의 상한 — 1회 섭취참고량의 1.5배(두 개 묶음부터 빠진다), 그것을 못 읽으면 500.
const MIN_PACKS = 15;

const median = (xs: number[]): number => {
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 === 1 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
};
const round2 = (v: number): number => Math.round(v * 100) / 100;
const num = (v: string | undefined): number | null => {
  if (v === undefined || v.trim() === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

const BOM = String.fromCharCode(0xfeff);
const text = readFileSync(csvPath, 'utf8');
const rows = iterateCsvRows(text.startsWith(BOM) ? text.slice(1) : text);
const header = rows.next().value as string[];
const col = (name: string): number => {
  const i = header.indexOf(name);
  if (i < 0) throw new Error(`열이 없다: ${name}`);
  return i;
};
const C = {
  name: col('식품명'),
  rep: col('대표식품명'),
  basis: col('영양성분함량기준량'),
  kcal: col('에너지(kcal)'),
  serving: col('1회 섭취참고량'),
  weight: col('식품중량'),
  maker: col('제조사명'),
};
const nutrientCols = NUTRIENT_COLUMNS.map(([h, key]) => ({ key, i: col(h) }));
const sodiumCol = col('나트륨(mg)');

const byRep = new Map<string, Pick[]>();
for (const p of PICKS) for (const rep of repsOf(p)) byRep.set(rep, [...(byRep.get(rep) ?? []), p]);
const found = new Map<string, { total: number; products: Map<string, string[]>; servings: Set<string> }>();
for (const r of rows) {
  for (const pick of byRep.get(r[C.rep] ?? '') ?? []) {
    const slot = found.get(pick.name) ?? { total: 0, products: new Map(), servings: new Set<string>() };
    found.set(pick.name, slot);
    slot.total += 1;
    slot.servings.add(r[C.serving] ?? '');
    const name = r[C.name] ?? '';
    if (r[C.basis] !== '100g' || num(r[C.kcal]) === null) continue;
    if (!pick.nameRe.test(pick.nameOn === 'base' ? baseName(name) : name) || pick.excludeRe?.test(name)) continue;
    const key = [r[C.name], r[C.maker], r[C.kcal], r[sodiumCol]].join('|');
    if (!slot.products.has(key)) slot.products.set(key, r);
  }
}

const out: string[] = [];
for (const pick of PICKS) {
  const slot = found.get(pick.name);
  if (!slot) throw new Error(`대표식품명 '${pick.rep}' 제품이 없다`);
  const products = [...slot.products.values()];
  if (products.length < MIN_PRODUCTS) throw new Error(`'${pick.name}' 제품이 ${products.length}개뿐이다(${MIN_PRODUCTS}개 미만)`);
  const mode = pick.serving ?? 'ref';
  let serving: number;
  let servingNote: string;
  if (mode === 'pack') {
    // 한 개 포장 — 고른 제품 중 1회 섭취참고량의 1.5배(못 읽으면 500) 이하인 포장의 중량 중앙값.
    const refCounts = new Map<string, number>();
    for (const r of products) refCounts.set(r[C.serving] ?? '', (refCounts.get(r[C.serving] ?? '') ?? 0) + 1);
    const ref = amount([...refCounts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0]);
    const cap = ref !== null ? ref * 1.5 : 500;
    const packs = products.map((r) => amount(r[C.weight])).filter((v): v is number => v !== null && v > 0 && v <= cap);
    if (packs.length < MIN_PACKS) throw new Error(`'${pick.name}' 한 개 포장 제품이 ${packs.length}개뿐이다(${MIN_PACKS}개 미만)`);
    serving = Math.round(median(packs));
    servingNote = `한 개 포장(${cap}g 이하) ${packs.length}개의 중량 중앙값`;
  } else {
    if (slot.servings.size !== 1) throw new Error(`'${pick.name}' 1회 섭취참고량이 제품마다 다르다: ${[...slot.servings].join(', ')}`);
    const servingText = [...slot.servings][0]!;
    const servingMatch = /^(\d+(?:\.\d+)?)g$/.exec(servingText);
    if (!servingMatch) throw new Error(`'${pick.name}' 1회 섭취참고량이 g 이 아니다: ${servingText}`);
    serving = Number(servingMatch[1]);
    servingNote = '1회 섭취참고량';
  }
  const per100 = round2(median(products.map((r) => num(r[C.kcal])!)));
  const nutrients: string[] = [];
  const dropped: string[] = [];
  for (const { key, i } of nutrientCols) {
    const vs = products.map((r) => num(r[i])).filter((v): v is number => v !== null);
    if (vs.length / products.length > MIN_REPORTED_SHARE) nutrients.push(`${key}: ${round2(median(vs))}`);
    else dropped.push(`${key} ${vs.length}`);
  }
  console.log(
    `${pick.name}: 대표식품명 ${slot.total}행 → 식품명 걸러 ${products.length}개 제품, 1인분 ${serving}g(${servingNote}), 100g당 ${per100}kcal` +
      (dropped.length > 0 ? ` (뺀 성분 — 적은 제품 수: ${dropped.join(', ')})` : ''),
  );
  const repText = repsOf(pick).join('·');
  const nameNote =
    pick.nameOn === 'base'
      ? `식품명(괄호·띄어쓰기 뺀)이 (${pick.nameRe.source}) 인`
      : `식품명에 (${pick.nameRe.source}) 가 든`;
  out.push(
    `  // ${pick.why}.`,
    `  // 대표식품명 '${repText}' ${slot.total}행 → 100g 기준이고 ${nameNote} 제품${pick.excludeRe ? `(${pick.excludeRe.source} 는 뺀다)` : ''}.` +
      (mode === 'pack' ? ` 1인분은 ${servingNote}.` : ''),
    `  {`,
    `    name: '${pick.name}', rep: '${repText}', products: ${products.length}, serving: ${serving}, servingBasis: '${mode}', per100: ${per100},`,
    `    nutrients: { ${nutrients.join(', ')} },`,
    `    dishType: '${pick.dishType ?? 'other'}', mainIngredient: '${pick.mainIngredient}', override: ${pick.override},`,
    `  },`,
  );
}

const file = `// 이 파일은 scripts/build-processed-food-seeds.ts 가 만든다 — 손으로 고치지 말고 그 스크립트를 고쳐 다시 만든다.
// 원본: 식약처 가공식품 DB 전체판(data/open/food/mfds-processed-full.csv). 값은 제품들의 100g당 중앙값, serving 은
// 식약처 표시기준의 1회 섭취참고량(g) 또는 한 개 포장 중량의 중앙값(servingBasis). 큐레이션 시드(food-curated-seeds.ts)가
// '가공식품' 분류로 싣는다.

import type { FoodDishTypeType, FoodMainIngredientType } from '@repo/api-contract';
import type { NutrientsPer100g } from './food-nutrients.js';

export interface ProcessedFoodRep {
  name: string;
  /** 가공식품 DB 대표식품명. */
  rep: string;
  /** 중앙값을 낸 제품 수. */
  products: number;
  /** 1인분(g) — 1회 섭취참고량 또는 한 개 포장 중량의 중앙값. */
  serving: number;
  servingBasis: 'ref' | 'pack';
  /** 100g당 열량. */
  per100: number;
  nutrients: NutrientsPer100g;
  dishType: FoodDishTypeType;
  mainIngredient: FoodMainIngredientType;
  /** 같은 이름의 공공 데이터 행이 값을 갖고 있어도 이 값으로 바로잡는다(아니면 빈 칸만 채운다). */
  override: boolean;
}

export const PROCESSED_FOOD_REPS: readonly ProcessedFoodRep[] = [
${out.join('\n')}
];
`;
writeFileSync(OUT, file);
console.log(`\n→ ${OUT}`);
