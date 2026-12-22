// 프랜차이즈 제공 영양정보 파일을 만든다 — 식약처 음식 DB(식품영양성분 통합, 업체가 낸 값)와 가공식품 DB 의 업체 전용 소스를
// 업체별로 묶어 src/modules/food/data/brand-foods.json.gz 로 적는다. 서버는 그 파일만 읽는다(운영에 CSV 는 필요 없다).
//
// 실행: pnpm --filter friendly build:brand-foods
//   data/open/food/mfds-nutrition.csv · mfds-processed-full.csv(git 밖). 배포본을 새로 받았을 때만 다시 돌리고 결과를 커밋한다.
//
// 왜(2026-12-22): KFC 목동점 메뉴 64개 중 9개만 열량이 나왔는데, 이미 받아 둔 이 CSV 에 징거버거·징거타워 같은 값이 있었다.
// 카탈로그 적재는 프랜차이즈 상품명을 버린다(수천 개라 다른 식당의 이름 매칭을 흐린다). 그래서 카탈로그에 넣지 않고 따로
// 두고, 식당 이름이 그 업체일 때만 찾는다(brand-food.ts).
//
// 중량: 대부분의 업체는 한 개·한 잔·한 판의 실제 중량을 적었지만, 치킨 업체 몇 곳은 모든 행이 100g 이다(자리 채우기).
// 그런 업체의 중량은 모르는 것으로 둔다(null) — 100g 을 1인분으로 쓰면 치킨 한 마리가 250kcal 가 된다.

/* eslint-disable no-console */
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { iterateCsvRows } from '../src/lib/csv.js';
import { normalizeTerm } from '../src/lib/text.js';
import { BRAND_FOODS_FILE, type BrandFoodFile, type BrandFoodTuple } from '../src/modules/food/brand-food.js';

const REPO_ROOT = resolve(fileURLToPath(import.meta.url), '../../../..');
const DIR = join(REPO_ROOT, 'data', 'open', 'food');
const OUT = resolve(fileURLToPath(import.meta.url), '../..', BRAND_FOODS_FILE);

// 모든 행이 100g 인 업체를 가르는 비율.
const PLACEHOLDER_SHARE = 0.8;
// 업체 전용 소스 — 한 번 먹게 담은 것만(업소용 대용량은 뺀다).
const SAUCE_MAX_GRAMS = 60;

type Row = Record<string, string>;
const readRows = (file: string): Row[] => {
  const rows: Row[] = [];
  let header: string[] | null = null;
  for (const cells of iterateCsvRows(readFileSync(join(DIR, file), 'utf8').replace(/^\uFEFF/, ''))) {
    if (!header) header = cells;
    else rows.push(Object.fromEntries(header.map((h, i) => [h, cells[i] ?? ''])));
  }
  return rows;
};
const num = (v: string | undefined): number | null => {
  const n = Number.parseFloat(v ?? '');
  return Number.isFinite(n) ? n : null;
};

const main = (): void => {
  const brands = new Map<string, { name: string; items: { code: string; tuple: BrandFoodTuple }[] }>();
  let date = '';
  for (const r of readRows('mfds-nutrition.csv')) {
    if (!r['식품기원명']?.includes('프랜차이즈')) continue;
    const name = r['업체명']!.trim();
    const kcal = num(r['에너지(kcal)']);
    if (!name || name === '해당없음' || kcal === null) continue;
    const cut = r['식품명']!.indexOf('_');
    const key = normalizeTerm(name);
    const brand = brands.get(key) ?? { name, items: [] };
    brands.set(key, brand);
    brand.items.push({
      code: r['식품코드']!,
      tuple: [
        r['식품명']!.slice(0, cut),
        r['식품명']!.slice(cut + 1).trim(),
        kcal,
        num(r['단백질(g)']),
        num(r['나트륨(mg)']),
        num(r['식품중량']),
      ],
    });
    if (r['데이터기준일자']! > date) date = r['데이터기준일자']!;
  }

  const total = [...brands.values()].reduce((n, b) => n + b.items.length, 0);
  let unknownWeight = 0;
  for (const brand of brands.values()) {
    // 같은 메뉴가 두 번 실리면(표기만 다른 옛 행) 코드가 큰 쪽이 나중에 등록된 것 — 읽는 쪽이 뒤의 것을 쓴다.
    brand.items.sort((a, b) => a.code.localeCompare(b.code));
    const placeholder = brand.items.filter((i) => i.tuple[5] === 100).length / brand.items.length >= PLACEHOLDER_SHARE;
    if (placeholder) {
      unknownWeight += 1;
      for (const i of brand.items) i.tuple[5] = null;
    }
  }

  let sauces = 0;
  const latin = [...brands.values()].filter((b) => /^[A-Za-z]+$/.test(b.name) || b.items.some((i) => /버거|닭튀김/.test(i.tuple[0])));
  for (const r of readRows('mfds-processed-full.csv')) {
    if (!/소스|드레싱|조미|복합/.test(`${r['대표식품명']}${r['식품중분류명']}${r['식품대분류명']}`)) continue;
    const grams = num(r['식품중량']);
    const kcal = num(r['에너지(kcal)']);
    if (grams === null || grams > SAUCE_MAX_GRAMS || kcal === null) continue;
    const brand = latin.find((b) => r['식품명']!.startsWith(b.name));
    if (!brand) continue;
    const name = r['식품명']!.slice(brand.name.length).trim();
    if (!name || brand.items.some((i) => i.tuple[0] === '소스' && i.tuple[1] === name)) continue;
    brand.items.push({ code: 'Z', tuple: ['소스', name, kcal, num(r['단백질(g)']), num(r['나트륨(mg)']), grams] });
    sauces += 1;
  }

  const file: BrandFoodFile = {
    source: '식품의약품안전처 식품영양성분 통합 자료집(외식 — 프랜차이즈 등 업체 제공 영양정보)',
    date,
    brands: [...brands.values()]
      .sort((a, b) => a.name.localeCompare(b.name, 'ko'))
      .map((b) => ({ name: b.name, items: b.items.map((i) => i.tuple) })),
  };
  // mtime 을 안 적어 같은 입력이면 같은 바이트가 나온다.
  const gz = gzipSync(JSON.stringify(file), { level: 9 });
  writeFileSync(OUT, gz);
  console.log(`업체 ${brands.size}곳 · 메뉴 ${total}개 · 전용 소스 ${sauces}개(중량 모름 ${unknownWeight}곳) → ${OUT} ${(gz.length / 1024).toFixed(0)}KB`);
};

main();
