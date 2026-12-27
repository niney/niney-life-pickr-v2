import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { PrismaClient } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { useSchemaDatabase, type IsolatedDatabase } from '../../test-utils/schema-db.js';
import { MFDS_API_FIELDS, toMfdsFoodRow, type MfdsFoodRow } from './mfds-food.js';
import { latestCompleteSnapshot, readMfdsSnapshot, replaceMfdsFoods } from './mfds-food-load.js';
import { MfdsFoodService } from './mfds-food.service.js';

// 받은 쪽 파일 → mfds_foods 교체 → 식단 이름으로 찾기(스키마 임시 DB).

const item = (over: Record<string, string | null>): Record<string, string | null> => ({
  FOOD_CD: 'P0',
  FOOD_NM_KR: '신라면',
  DB_GRP_NM: '가공식품',
  DB_CLASS_NM: '상용제품',
  FOOD_REF_NM: '라면',
  FOOD_CAT1_NM: '면류',
  MAKER_NM: '(주)농심',
  SERVING_SIZE: '100g',
  AMT_NUM1: '417.000',
  AMT_NUM6: '64.000',
  AMT_NUM3: '8.300',
  AMT_NUM4: '13.300',
  AMT_NUM7: '3.300',
  AMT_NUM13: '1308.000',
  Z10500: '120.000g',
  NUTRI_AMOUNT_SERVING: '생·숙면 200g, 건면 100g, 당면 30g, 유탕면(봉지)120g, 유탕면(용기)80g',
  ITEM_REPORT_NO: '19780614001',
  UPDATE_DATE: '2026-05-07',
  ...over,
});

const ITEMS = [
  item({ FOOD_CD: 'P1' }),
  item({ FOOD_CD: 'P2', MAKER_NM: '(주)농심 구미공장' }),
  // 같은 FOOD_CD 가 다음 쪽에 다시 오면 뒤의 것 하나만.
  item({ FOOD_CD: 'P2', MAKER_NM: '(주)농심 구미공장' }),
  item({ FOOD_CD: 'P3', FOOD_NM_KR: '제육볶음', MAKER_NM: '주식회사 미라클푸드', AMT_NUM1: '230', Z10500: '500g', NUTRI_AMOUNT_SERVING: '100g' }),
  item({ FOOD_CD: 'P4', FOOD_NM_KR: '제육볶음', MAKER_NM: '주식회사 오도락', AMT_NUM1: '200', Z10500: '100g', NUTRI_AMOUNT_SERVING: '' }),
  item({ FOOD_CD: 'P5', FOOD_NM_KR: '바나나맛우유', MAKER_NM: '(주)빙그레', SERVING_SIZE: '100mL', AMT_NUM1: '80', Z10500: '240mL', NUTRI_AMOUNT_SERVING: '200ml(g)' }),
  item({ FOOD_CD: 'P6', FOOD_NM_KR: '바나나맛우유', MAKER_NM: '(주)빙그레김해공장', SERVING_SIZE: '100mL', AMT_NUM1: '80', Z10500: '240mL', NUTRI_AMOUNT_SERVING: '200ml(g)' }),
  // 음식 그룹(프랜차이즈 메뉴)·기준량이 100 이 아닌 행은 들어가지 않는다.
  item({ FOOD_CD: 'D1', FOOD_NM_KR: '라면_신라면', DB_GRP_NM: '음식' }),
  item({ FOOD_CD: 'P7', FOOD_NM_KR: '이상한행', SERVING_SIZE: '1개' }),
  // 품목대표는 적재하되 제품 찾기에는 쓰지 않는다.
  item({ FOOD_CD: 'P8', FOOD_NM_KR: '팥호빵', DB_CLASS_NM: '품목대표', MAKER_NM: null, Z10500: null, NUTRI_AMOUNT_SERVING: '70g' }),
];

const writeSnapshot = (root: string, name: string, complete: boolean): string => {
  const dir = join(root, name);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'meta.json'), JSON.stringify({ totalCount: ITEMS.length, pages: 2, complete }));
  const rows = ITEMS.map((it) => MFDS_API_FIELDS.map((f) => it[f] ?? null));
  writeFileSync(join(dir, 'p0001.json.gz'), gzipSync(JSON.stringify({ page: 1, fields: MFDS_API_FIELDS, rows: rows.slice(0, 2) })));
  writeFileSync(join(dir, 'p0002.json.gz'), gzipSync(JSON.stringify({ page: 2, fields: MFDS_API_FIELDS, rows: rows.slice(2) })));
  return dir;
};

describe('mfds_foods 적재·찾기 (스키마 임시 DB)', () => {
  let db: IsolatedDatabase;
  let prisma: PrismaClient;
  let root: string;
  let rows: MfdsFoodRow[];

  beforeAll(async () => {
    db = useSchemaDatabase();
    prisma = new PrismaClient();
    root = mkdtempSync(join(tmpdir(), 'mfds-api-test-'));
  });
  afterAll(async () => {
    await prisma.$disconnect();
    db.restore();
    rmSync(root, { recursive: true, force: true });
  });

  it('다 받은 가장 최근 묶음을 고르고, 가공식품 행만 FOOD_CD 하나에 한 행으로 읽는다', () => {
    writeSnapshot(root, '20261201', true);
    const latest = writeSnapshot(root, '20261227', true);
    writeSnapshot(root, '20261228', false);
    expect(latestCompleteSnapshot(root)).toBe(latest);
    const snap = readMfdsSnapshot(latest);
    expect(snap.received).toBe(ITEMS.length);
    expect(snap.groups).toEqual({ 가공식품: ITEMS.length - 1, 음식: 1 });
    expect(snap.skipped).toBe(1);
    rows = snap.rows;
    expect(rows.map((r) => r.foodCd).sort()).toEqual(['P1', 'P2', 'P3', 'P4', 'P5', 'P6', 'P8']);
  });

  it('표를 통째로 바꾸고, 다음 적재는 이번에 없는 행을 남기지 않는다', async () => {
    expect(await replaceMfdsFoods(prisma, rows, '20261227')).toBe(7);
    expect(await prisma.mfdsFood.count()).toBe(7);
    await replaceMfdsFoods(prisma, rows.filter((r) => r.foodCd !== 'P8'), '20261228');
    expect(await prisma.mfdsFood.count()).toBe(6);
    expect(await prisma.mfdsFood.findUnique({ where: { foodCd: 'P1' } })).toMatchObject({ loadRun: '20261228', baseNorm: '신라면' });
  });

  it('제품 이름이면 그 제품 값, 흔한 음식 이름·품목대표·짧은 이름은 없다', async () => {
    const products = new MfdsFoodService(prisma);
    expect(await products.lookup('신라면')).toEqual({
      kcal: 500.4,
      proteinG: 10,
      sodiumMg: 1569.6,
      nutritionFrom: '신라면(농심) 한 포장 120g · 제품 영양정보',
      basis: 'direct',
    });
    expect(await products.lookup('바나나맛 우유')).toMatchObject({ kcal: 192, nutritionFrom: '바나나맛우유(빙그레) 한 포장 240mL · 제품 영양정보' });
    expect(await products.lookup('제육볶음')).toBeNull();
    expect(await products.lookup('라')).toBeNull();
    await replaceMfdsFoods(prisma, rows, '20261229');
    expect(await new MfdsFoodService(prisma).lookup('팥호빵')).toBeNull();
  });

  it('괄호 변형이 같은 업체면 같은 이름 한 행도 그 제품(값은 그 행), 이름을 바꾼 업체는 한 업체, 제품군은 세 가지 이상', async () => {
    const r = (code: string, name: string, maker: string, kcal: string, weight: string, ref = '') =>
      toMfdsFoodRow(item({ FOOD_CD: code, FOOD_NM_KR: name, MAKER_NM: maker, AMT_NUM1: kcal, Z10500: weight, NUTRI_AMOUNT_SERVING: ref }))!;
    await replaceMfdsFoods(
      prisma,
      [
        r('B1', '바나나맛우유', '(주)빙그레김해공장', '80', '200g'),
        r('B2', '바나나맛우유(Light)', '(주)빙그레김해공장', '43', '200g'),
        r('B3', '바나나맛우유(미국)', '(주)빙그레김해공장', '80', '200g'),
        r('V1', '빼빼로', '롯데제과주식회사', '509', '54g', '30g'),
        r('V2', '빼빼로', '롯데웰푸드(주)', '500', '54g', '30g'),
        r('K1', '꼬북칩 콘스프맛', '(주)오리온 제4청주공장', '570', '80g', '30g'),
        r('K2', '꼬북칩 초코츄러스맛', '(주)오리온 제5청주공장', '540', '80g', '30g'),
        r('K3', '꼬북칩 인절미맛', '㈜오리온', '550', '80g', '30g'),
        r('G1', '곤드레비빔밥 간장소스맛', '농업회사법인하늘농가㈜', '163', '215g'),
        r('G2', '곤드레비빔밥 소이소스맛', '농업회사법인 하늘농가(주) F2', '160', '215g'),
      ],
      'test-2',
    );
    const products = new MfdsFoodService(prisma);
    expect(await products.lookup('바나나맛우유')).toMatchObject({ kcal: 160, nutritionFrom: '바나나맛우유(빙그레) 한 포장 200g · 제품 영양정보' });
    expect(await products.lookup('빼빼로')).toMatchObject({ kcal: 270, nutritionFrom: '빼빼로(롯데) 한 포장 54g 2종 중앙값 · 제품 영양정보' });
    expect(await products.lookup('꼬북칩')).toMatchObject({ kcal: 440, nutritionFrom: '꼬북칩(오리온) 한 포장 80g 3종 중앙값 · 제품 영양정보' });
    expect(await products.lookup('곤드레 비빔밥')).toBeNull();
    await replaceMfdsFoods(prisma, rows, '20261230');
  });

  it('찾다가 오류가 나면(표가 없는 DB) 없음으로 — 식단 저장을 막지 않는다', async () => {
    const warned: string[] = [];
    const broken = {
      mfdsFood: { findMany: () => Promise.reject(new Error('no such table: mfds_foods')) },
    } as unknown as PrismaClient;
    const products = new MfdsFoodService(broken, { logger: { warn: (_obj, msg) => warned.push(msg) } });
    expect(await products.lookup('신라면')).toBeNull();
    expect(warned).toHaveLength(1);
  });

  it("업체를 붙여 적으면('농심 신라면') 그 업체 제품 중에서, 다른 업체면 없다", async () => {
    const products = new MfdsFoodService(prisma);
    expect(await products.lookup('농심 신라면')).toMatchObject({ kcal: 500.4 });
    expect(await products.lookup('오뚜기 신라면')).toBeNull();
  });
});
