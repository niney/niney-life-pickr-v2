import { describe, expect, it } from 'vitest';
import {
  isProductName,
  makerCore,
  makerMatches,
  mfdsNameKeys,
  mfdsServingOf,
  parseAmount,
  productNutrition,
  splitMakerPrefix,
  toMfdsFoodRow,
  type MfdsProductRow,
} from './mfds-food.js';

// 식약처 식품영양성분DB 가공식품 — API 행 읽기·한 번 먹는 양·'그 제품의 이름' 판정. 값은 2026-12-27 실호출·전체판에서 본
// 실제 행을 줄인 것(신라면 농심 6행, 제육볶음 17곳, 새우깡 90g·180g, 바나나맛우유 업체 모름 1행).

const row = (over: Partial<MfdsProductRow> = {}): MfdsProductRow => ({
  name: '신라면',
  maker: '(주)농심',
  basisUnit: 'g',
  kcal: 417,
  proteinG: 8.3,
  sodiumMg: 1308,
  packAmount: 120,
  refAmount: null,
  ...over,
});

describe('parseAmount', () => {
  it('API·전체판의 양 표기를 읽는다', () => {
    expect(parseAmount('120.000g')).toEqual({ value: 120, unit: 'g' });
    expect(parseAmount('5,000.000g')).toEqual({ value: 5000, unit: 'g' });
    expect(parseAmount('94.50mL')).toEqual({ value: 94.5, unit: 'ml' });
    expect(parseAmount('250ml(g)')).toEqual({ value: 250, unit: 'ml' });
    expect(parseAmount('5g(ml)')).toEqual({ value: 5, unit: 'g' });
    expect(parseAmount('1.8L')).toEqual({ value: 1800, unit: 'ml' });
    expect(parseAmount('1kg')).toEqual({ value: 1000, unit: 'g' });
  });

  it('여러 양을 늘어놓은 분류 공통 문구·숫자 없는 문구·빈 값은 읽지 않는다', () => {
    expect(parseAmount('생·숙면 200g, 건면 100g, 당면 30g, 유탕면(봉지)120g, 유탕면(용기)80g')).toBeNull();
    expect(parseAmount('1식')).toBeNull();
    expect(parseAmount('')).toBeNull();
    expect(parseAmount(null)).toBeNull();
    expect(parseAmount('0g')).toBeNull();
  });
});

describe('toMfdsFoodRow', () => {
  const item = {
    FOOD_CD: 'P108-001000100-0001',
    FOOD_NM_KR: '신라면(멀티)',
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
    AMT_NUM13: '1,308.000',
    Z10500: '120.000g',
    NUTRI_AMOUNT_SERVING: '생·숙면 200g, 건면 100g',
    ITEM_REPORT_NO: '19780614001',
    UPDATE_DATE: '2026-05-07',
  };

  it('가공식품 행을 적재할 값으로 — 이름 키는 괄호까지 지운 것도', () => {
    expect(toMfdsFoodRow(item)).toEqual({
      foodCd: 'P108-001000100-0001',
      name: '신라면(멀티)',
      nameNorm: '신라면멀티',
      baseNorm: '신라면',
      dbClass: '상용제품',
      repName: '라면',
      category: '면류',
      maker: '(주)농심',
      basisUnit: 'g',
      kcal: 417,
      carbG: 64,
      proteinG: 8.3,
      fatG: 13.3,
      sugarG: 3.3,
      sodiumMg: 1308,
      packAmount: 120,
      refAmount: null,
      refText: '생·숙면 200g, 건면 100g',
      reportNo: '19780614001',
      updatedOn: '2026-05-07',
    });
  });

  it('음식·원재료성 행, 기준량이 100 이 아니거나 열량이 없는 행은 뺀다', () => {
    expect(toMfdsFoodRow({ ...item, DB_GRP_NM: '음식' })).toBeNull();
    expect(toMfdsFoodRow({ ...item, SERVING_SIZE: '1회' })).toBeNull();
    expect(toMfdsFoodRow({ ...item, AMT_NUM1: '' })).toBeNull();
    expect(toMfdsFoodRow({ ...item, FOOD_NM_KR: '  ' })).toBeNull();
  });

  it('이름 키 — 전각·공백·괄호', () => {
    expect(mfdsNameKeys('바나나맛 우유（240ml）')).toEqual({ nameNorm: '바나나맛우유240ml', baseNorm: '바나나맛우유' });
  });
});

describe('mfdsServingOf — 한 번 먹는 양', () => {
  it('한 포장이 1회 섭취참고량의 3배 이하면 한 포장, 넘으면 1회 섭취참고량', () => {
    expect(mfdsServingOf({ packAmount: 90, refAmount: 30 })).toEqual({ amount: 90, how: 'pack' });
    expect(mfdsServingOf({ packAmount: 180, refAmount: 30 })).toEqual({ amount: 30, how: 'ref' });
    expect(mfdsServingOf({ packAmount: 1800, refAmount: 200 })).toEqual({ amount: 200, how: 'ref' });
  });

  it('1회 섭취참고량이 아주 작은 분류도 150 이하 한 봉은 통째로(맛밤 80g · 견과 10g)', () => {
    expect(mfdsServingOf({ packAmount: 80, refAmount: 10 })).toEqual({ amount: 80, how: 'pack' });
  });

  it('1회 섭취참고량을 못 읽으면 500 이하 한 포장만', () => {
    expect(mfdsServingOf({ packAmount: 120, refAmount: null })).toEqual({ amount: 120, how: 'pack' });
    expect(mfdsServingOf({ packAmount: 700, refAmount: null })).toBeNull();
    expect(mfdsServingOf({ packAmount: null, refAmount: 70 })).toEqual({ amount: 70, how: 'ref' });
    expect(mfdsServingOf({ packAmount: null, refAmount: null })).toBeNull();
  });
});

describe('업체 이름', () => {
  it('법인 표기·공장 이름을 지운다', () => {
    expect(makerCore('삼양식품 주식회사 밀양공장')).toBe('삼양식품');
    expect(makerCore('삼양식품(주)익산공장')).toBe('삼양식품');
    expect(makerCore('(주)빙그레김해공장')).toBe('빙그레');
    expect(makerCore('(주)달구지푸드 2공장')).toBe('달구지푸드');
    expect(makerCore('㈜농심')).toBe('농심');
    expect(makerCore('해당없음')).toBeNull();
    expect(makerCore(null)).toBeNull();
  });

  it('업체를 붙여 적은 이름', () => {
    expect(splitMakerPrefix('농심 신라면')).toEqual({ makerNorm: '농심', restNorm: '신라면' });
    expect(splitMakerPrefix('신라면')).toBeNull();
    expect(makerMatches('(주)농심', '농심')).toBe(true);
    expect(makerMatches('삼양식품 주식회사 밀양공장', '삼양')).toBe(true);
    expect(makerMatches('(주)오뚜기', '농심')).toBe(false);
    expect(makerMatches('씨제이제일제당(주)', 'cj')).toBe(true);
  });
});

describe('productNutrition — 그 제품의 이름일 때만', () => {
  it('한 업체가 여러 번 실은 이름(신라면 6행)은 그 제품 — 같은 값은 한 번만 센다', () => {
    const rows = Array.from({ length: 6 }, () => row());
    expect(productNutrition(rows, '신라면')).toEqual({
      kcal: 500.4,
      proteinG: 10,
      sodiumMg: 1569.6,
      nutritionFrom: '신라면(농심) 한 포장 120g · 제품 영양정보',
      basis: 'direct',
    });
  });

  it('여러 업체가 같은 이름으로 내는 흔한 음식(제육볶음)·한 번만 실린 이름은 제품으로 보지 않는다', () => {
    const generic = [
      row({ name: '제육볶음', maker: '주식회사 미라클푸드' }),
      row({ name: '제육볶음', maker: '주식회사 오도락' }),
      row({ name: '제육볶음', maker: '바다원 제2공장' }),
    ];
    expect(productNutrition(generic, '제육볶음')).toBeNull();
    expect(productNutrition([row({ name: '고기 김치찌개', maker: '(주)신세계푸드음성공장' })], '고기김치찌개')).toBeNull();
  });

  it('업체 이름이 든 제품 이름은 한 행이어도 그 제품, 업체 이름만인 이름은 아니다', () => {
    const granola = row({ name: '얼리키친그래놀라(오리지널)', maker: '주식회사얼리키친', kcal: 510, packAmount: 200, refAmount: 30 });
    expect(productNutrition([granola], '얼리키친그래놀라')).toMatchObject({
      kcal: 153,
      nutritionFrom: '얼리키친그래놀라(오리지널) 1회 섭취참고량 30g · 제품 영양정보',
    });
    expect(isProductName([row({ name: '두부', maker: '두부' })], '두부')).toBe(false);
  });

  it('업체를 모르는 행이 하나 섞여도 그 업체 제품, 업체 모르는 행이 여럿이면 아니다', () => {
    const banana = [
      row({ name: '바나나맛우유', maker: '(주)빙그레김해공장', basisUnit: 'ml', kcal: 80, packAmount: 200, refAmount: 200 }),
      row({ name: '바나나맛우유', maker: '해당없음', basisUnit: 'ml', kcal: 90, packAmount: null, refAmount: 200 }),
    ];
    expect(productNutrition(banana, '바나나맛우유')).toMatchObject({
      kcal: 160,
      nutritionFrom: '바나나맛우유(빙그레) 한 포장 200mL · 제품 영양정보',
    });
    const pizza = [
      row({ name: '피자', maker: '해당없음' }),
      row({ name: '피자', maker: '해당없음' }),
      row({ name: '피자', maker: null }),
      row({ name: '피자', maker: 'PT YUPI INDO JELLY GUM' }),
    ];
    expect(isProductName(pizza, '피자')).toBe(false);
  });

  it('한 포장으로 정해지는 행이 있으면 그것만 — 새우깡 한 봉과 대용량의 1회 양을 섞지 않는다', () => {
    const shrimp = [
      row({ name: '새우깡', kcal: 517, packAmount: 90, refAmount: 30 }),
      row({ name: '새우깡', kcal: 517, packAmount: 90, refAmount: 30 }),
      row({ name: '새우깡', kcal: 515, packAmount: 180, refAmount: 30 }),
    ];
    expect(productNutrition(shrimp, '새우깡')).toMatchObject({
      kcal: 465.3,
      nutritionFrom: '새우깡(농심) 한 포장 90g · 제품 영양정보',
    });
  });

  it('용량이 다른 한 포장이 여럿이면 아래쪽 가운데 값(있는 제품의 값)', () => {
    const cola = [
      row({ name: '콜라', maker: '코카콜라음료(주)', basisUnit: 'ml', kcal: 43, packAmount: 300, refAmount: 200 }),
      row({ name: '콜라', maker: '코카콜라음료주식회사', basisUnit: 'ml', kcal: 43, packAmount: 500, refAmount: 200 }),
    ];
    expect(productNutrition(cola, '콜라')).toMatchObject({ kcal: 129, nutritionFrom: '콜라(코카콜라음료) 2종 중앙값 · 제품 영양정보' });
  });

  it('여러 맛을 묶으면 괄호를 지운 이름, 업체 이름은 그 업체의 모든 행에서(지명이 남지 않게)', () => {
    const jin = [
      row({ name: '진라면(매운맛)', maker: '오뚜기라면(주)' }),
      row({ name: '진라면(순한맛)', maker: '오뚜기라면(주)', kcal: 420 }),
    ];
    expect(productNutrition(jin, '진라면')?.nutritionFrom).toBe('진라면(오뚜기라면) 한 포장 120g 2종 중앙값 · 제품 영양정보');
    const milk = [
      row({ name: '우유', maker: '남양유업(주)경주공장', basisUnit: 'ml', kcal: 60, packAmount: null, refAmount: 200 }),
      row({ name: '우유', maker: '남양유업주식회사천안신공장', basisUnit: 'ml', kcal: 60, packAmount: 1000, refAmount: 200 }),
    ];
    expect(productNutrition(milk, '우유')?.nutritionFrom).toBe('우유(남양유업) 1회 섭취참고량 200mL · 제품 영양정보');
  });

  it('업체를 붙여 적었으면(농심 신라면) 한 행이어도 그 제품, 한 번 양을 못 정하면 없다', () => {
    expect(productNutrition([row()], '신라면', { makerGiven: true })).toMatchObject({ kcal: 500.4 });
    expect(productNutrition([row(), row()], '신라면')?.basis).toBe('direct');
    expect(productNutrition([row({ packAmount: 700 }), row({ packAmount: 700 })], '신라면')).toBeNull();
    expect(productNutrition([], '신라면')).toBeNull();
  });
});
