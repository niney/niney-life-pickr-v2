import { describe, expect, it } from 'vitest';
import { DEFAULT_LEXICON_SOURCE, compileLexicon, mergeLexiconRows } from './engine/index.js';
import { mealServingNutrition, portionForName, type ServingCatalogRow } from './food-serving.js';

// 식단 기록의 한 끼 1인분 — 식약처 식품중량(시료·급식 1회량)을 원본 수정 없이 바로잡는 규칙.

const lex = compileLexicon(DEFAULT_LEXICON_SOURCE);

// 제육볶음 외식 행 — 식품중량 100ml 라 카탈로그 1인분이 100g 짜리다.
const jeyuk: ServingCatalogRow = {
  name: '제육볶음',
  source: 'mfds-nutrition',
  sourceCategory: '볶음류',
  dishType: 'stir_fry',
  servingG: 100,
  kcal: 151,
  kcalPer100g: 151,
  proteinG: 12.2,
  sodiumMg: 220,
  nutritionFrom: null,
};

describe('mealServingNutrition', () => {
  it('카탈로그 1인분이 기준량(100g) 이하인 주식은 종류별 통상 1인분으로 환산해 추정으로 밝힌다', () => {
    const r = mealServingNutrition(jeyuk, { isMain: true }, lex);
    expect(r.basis).toBe('typical_portion');
    expect(r.nutritionFrom).toBe('볶음 통상 1인분 250g');
    expect(r.kcal).toBeCloseTo(377.5);
    // 단백질·나트륨은 카탈로그 1인분 중량으로 100g당을 역산해 같은 중량을 곱한다.
    expect(r.proteinG).toBeCloseTo(30.5);
    expect(r.sodiumMg).toBeCloseTo(550);
  });

  it("조리형태 '기타'인 가공식품(1회 섭취참고량 30g)은 주식으로 적어도 통상 1인분으로 늘리지 않는다", () => {
    // 가공식품 대표값 시드의 소시지 — 예전 행(프랜차이즈 그릴소시지 350g 770kcal, 조리형태 '회')이면 770kcal 이었다.
    const sausage: ServingCatalogRow = {
      name: '소시지',
      source: 'mfds-nutrition',
      sourceCategory: '수·조·어·육류',
      dishType: 'other',
      servingG: 30,
      kcal: 72,
      kcalPer100g: 241,
      proteinG: 4.2,
      sodiumMg: 195,
      nutritionFrom: null,
    };
    for (const isMain of [true, false]) {
      expect(mealServingNutrition(sausage, { isMain }, lex), String(isMain)).toEqual({
        kcal: 72,
        proteinG: 4.2,
        sodiumMg: 195,
        nutritionFrom: null,
        basis: 'direct',
      });
    }
    // 조리형태가 '회'로 남아 있으면 주식일 때 회 통상 1인분으로 늘어난다 — 그래서 값과 함께 분류도 바로잡는다.
    expect(mealServingNutrition({ ...sausage, dishType: 'raw_fish' }, { isMain: true }, lex).basis).toBe('typical_portion');
  });

  it('찍어 먹는 소스는 한 종지 30g, 위스키는 한 잔 45g — 끼얹는 소스는 그대로', () => {
    const row = (over: Partial<ServingCatalogRow>): ServingCatalogRow => ({ ...jeyuk, sourceCategory: null, dishType: 'other', ...over });
    const dip = mealServingNutrition(row({ name: '칠리소스', servingG: 107, kcal: 200, kcalPer100g: 187, nutritionFrom: '소스 3종 중앙값' }), { isMain: true }, lex);
    expect(dip).toMatchObject({ basis: 'donor_estimate', nutritionFrom: '소스 3종 중앙값 · 소스 한 종지 30g' });
    expect(dip.kcal).toBeCloseTo(56.1);
    expect(mealServingNutrition(row({ name: '카레소스', servingG: 386, kcal: 525, kcalPer100g: 136 }), { isMain: true }, lex).kcal).toBe(525);
    expect(mealServingNutrition(row({ name: '위스키', dishType: 'alcohol', servingG: 100, kcal: 250, kcalPer100g: 250 }), { isMain: true }, lex).kcal).toBeCloseTo(112.5);
  });

  it('반찬은 원래 적은 양이 맞아 카탈로그 1인분을 그대로 쓴다', () => {
    const r = mealServingNutrition(jeyuk, { isMain: false }, lex);
    expect(r).toEqual({ kcal: 151, proteinG: 12.2, sodiumMg: 220, nutritionFrom: null, basis: 'direct' });
  });

  it('카탈로그 1인분이 기준량보다 크면(진짜 1인분) 그대로 쓴다', () => {
    const soup = { ...jeyuk, name: '미역국', dishType: 'soup', servingG: 400, kcal: 48, kcalPer100g: 12, proteinG: 2.6, sodiumMg: 672 };
    expect(mealServingNutrition(soup, { isMain: true }, lex)).toEqual({
      kcal: 48,
      proteinG: 2.6,
      sodiumMg: 672,
      nutritionFrom: null,
      basis: 'direct',
    });
  });

  it('운영자가 음식명으로 정한 1인분 중량이 카탈로그·통상표보다 앞서고 직접값으로 본다', () => {
    const withOverride = compileLexicon(
      mergeLexiconRows([{ kind: 'portion', term: '제육볶음', target: '300' }]),
    );
    const main = mealServingNutrition(jeyuk, { isMain: true }, withOverride);
    expect(main.basis).toBe('direct');
    expect(main.nutritionFrom).toBeNull();
    expect(main.kcal).toBeCloseTo(453);
    expect(main.sodiumMg).toBeCloseTo(660);
    // 음식 단위 지정은 반찬으로 적어도 같은 1인분이다(그 음식의 1인분을 운영자가 정했다).
    expect(mealServingNutrition(jeyuk, { isMain: false }, withOverride).kcal).toBeCloseTo(453);
    // 카탈로그 1인분이 100g 보다 커도 운영자 값이 이긴다.
    const soupLex = compileLexicon(mergeLexiconRows([{ kind: 'portion', term: '미역 국', target: '300' }]));
    const soup = { ...jeyuk, name: '미역국', dishType: 'soup', servingG: 400, kcal: 48, kcalPer100g: 12, proteinG: 2.6, sodiumMg: 672 };
    expect(mealServingNutrition(soup, { isMain: true }, soupLex).kcal).toBeCloseTo(36);
  });

  it('코드 기본 어휘의 음식명 지정 — 시리얼은 빵류 통상 100g 이 아니라 한 그릇 40g', () => {
    const cereal = { ...jeyuk, name: '시리얼', sourceCategory: '곡류, 서류 제품', dishType: 'bakery', servingG: 40, kcal: 178, kcalPer100g: 445, proteinG: 3, sodiumMg: 200 };
    const r = mealServingNutrition(cereal, { isMain: true }, lex);
    expect(r.basis).toBe('direct');
    expect(r.kcal).toBeCloseTo(178);
  });

  it('포장 제품 종류는 한 개 무게 — 삼각김밥 110g·아이스크림 100mL·호빵 95g·컵라면 100g(종류 통상 1인분으로 늘지 않는다)', () => {
    // 카탈로그 삼각김밥(음식 DB 94.5g)이 밥 통상 1인분 350g 으로 환산돼 648kcal 가 됐다.
    const samgak = { ...jeyuk, name: '삼각김밥', dishType: 'rice', servingG: 94.5, kcal: 174.8, kcalPer100g: 185, proteinG: 4, sodiumMg: 400 };
    expect(mealServingNutrition(samgak, { isMain: true }, lex)).toMatchObject({ basis: 'direct', nutritionFrom: null });
    expect(mealServingNutrition(samgak, { isMain: true }, lex).kcal).toBeCloseTo(203.5);
    const icecream = { ...jeyuk, name: '아이스크림', dishType: 'dairy', servingG: 100, kcal: 196, kcalPer100g: 196, proteinG: 4, sodiumMg: 80 };
    expect(mealServingNutrition(icecream, { isMain: true }, lex).kcal).toBeCloseTo(196);
    const bun = { ...jeyuk, name: '호빵', dishType: 'bakery', servingG: 95, kcal: 242, kcalPer100g: 255, proteinG: 7, sodiumMg: 290 };
    expect(mealServingNutrition(bun, { isMain: true }, lex).kcal).toBeCloseTo(242.25);
    const cup = { ...jeyuk, name: '컵라면', dishType: 'noodle', servingG: 100, kcal: 438, kcalPer100g: 438, proteinG: 8, sodiumMg: 1657 };
    expect(mealServingNutrition(cup, { isMain: true }, lex).kcal).toBeCloseTo(438);
  });

  it('1인분 중량 없이 100g당만 아는 주식(생재료 등)도 통상 1인분으로 열량을 채운다', () => {
    const raw: ServingCatalogRow = {
      name: '삼겹살',
      source: 'mfds-raw',
      sourceCategory: '육류',
      dishType: null,
      servingG: null,
      kcal: null,
      kcalPer100g: 331,
      proteinG: null,
      sodiumMg: null,
      nutritionFrom: null,
    };
    const r = mealServingNutrition(raw, { isMain: true }, lex);
    expect(r.basis).toBe('typical_portion');
    expect(r.nutritionFrom).toBe('고기 통상 1인분 150g');
    expect(r.kcal).toBeCloseTo(496.5);
    // 100g당 단백질·나트륨은 근거가 없어 지어내지 않는다.
    expect(r.proteinG).toBeNull();
    expect(r.sodiumMg).toBeNull();
    // 원재료는 주식·반찬 구분 없이 식품군 1회 분량을 쓴다(반찬으로 적어도 같은 양).
    expect(mealServingNutrition(raw, { isMain: false }, lex).kcal).toBeCloseTo(496.5);
  });

  // 회귀: 원재료 DB 의 과일은 100g당 값만 있어 반찬으로 적은 바나나·사과가 열량 없이 남았다.
  it('원재료 과일·달걀은 식품군 1회 분량(과일 100g·달걀 60g)으로, 해조류처럼 양을 모르는 군은 비운다', () => {
    const fruit: ServingCatalogRow = {
      name: '바나나',
      source: 'mfds-raw',
      sourceCategory: '과일류',
      dishType: null,
      servingG: null,
      kcal: null,
      kcalPer100g: 77,
      proteinG: null,
      sodiumMg: null,
      nutritionFrom: null,
    };
    const banana = mealServingNutrition(fruit, { isMain: false }, lex);
    expect(banana).toMatchObject({ basis: 'typical_portion', nutritionFrom: '과일 통상 1인분 100g' });
    expect(banana.kcal).toBeCloseTo(77);
    expect(mealServingNutrition({ ...fruit, name: '달걀', sourceCategory: '난류', kcalPer100g: 136 }, { isMain: false }, lex).kcal).toBeCloseTo(81.6);
    // 마른 김(2g)과 생미역(30g)이 한 군이라 정하지 않는다 — 어드민 음식명 지정으로만.
    expect(mealServingNutrition({ ...fruit, name: '김', sourceCategory: '해조류' }, { isMain: false }, lex).basis).toBe('missing');
    // 음식명 지정(어휘 portion)이 군 기본값보다 먼저다.
    const withApple = { ...lex, portionGrams: { ...lex.portionGrams, 사과: 200 } };
    expect(mealServingNutrition({ ...fruit, name: '사과', kcalPer100g: 52 }, { isMain: false }, withApple)).toMatchObject({
      kcal: 104,
      basis: 'direct',
    });
  });

  it('1인분 중량 없이 1인분 값만 있는 행(레시피·수기)은 그대로 쓴다', () => {
    const recipe = { ...jeyuk, name: '영양덮밥', dishType: 'rice', servingG: null, kcal: 500, kcalPer100g: null, proteinG: 20, sodiumMg: 800 };
    expect(mealServingNutrition(recipe, { isMain: true }, lex)).toMatchObject({ kcal: 500, basis: 'direct' });
  });

  it('같은 계열에서 빌린 영양은 중량 근거가 없어 손대지 않는다', () => {
    const donor = { ...jeyuk, nutritionFrom: '버섯콩불고기 외 8종 중앙값' };
    expect(mealServingNutrition(donor, { isMain: true }, lex)).toEqual({
      kcal: 151,
      proteinG: 12.2,
      sodiumMg: 220,
      nutritionFrom: '버섯콩불고기 외 8종 중앙값',
      basis: 'donor_estimate',
    });
  });

  it('카탈로그에 없거나 영양이 비면 missing', () => {
    expect(mealServingNutrition(null, { isMain: true }, lex).basis).toBe('missing');
    const empty = { ...jeyuk, servingG: null, kcal: null, kcalPer100g: null, proteinG: null, sodiumMg: null };
    expect(mealServingNutrition(empty, { isMain: true }, lex).basis).toBe('missing');
  });
});

describe('portionForName', () => {
  it('음식명 지정 중량 → 이름으로 짐작한 조리형태 → 주재료의 생재료 1회 분량 순, 모르면 null', () => {
    expect(portionForName('두부', lex)).toEqual({ grams: 80, label: '통상 1인분 80g' });
    expect(portionForName('그래놀라', lex)).toEqual({ grams: 40, label: '통상 1인분 40g' });
    expect(portionForName('우거지탕', lex)).toEqual({ grams: 500, label: '국·탕 통상 1인분 500g' });
    expect(portionForName('닭가슴살', lex)).toEqual({ grams: 150, label: '고기 통상 1인분 150g' });
    expect(portionForName('참치', lex)).toEqual({ grams: 150, label: '수산물 통상 1인분 150g' });
    expect(portionForName('상추쌈', lex)).toEqual({ grams: 70, label: '채소 통상 1인분 70g' });
    // 두부·곡물처럼 먹는 양이 크게 다른 주재료는 짐작하지 않는다.
    expect(portionForName('순두부', lex)).toEqual({ grams: 400, label: '찌개·전골 통상 1인분 400g' });
    expect(portionForName('콩비지', lex)).toBeNull();
    expect(portionForName('이상한음식', lex)).toBeNull();
  });
});
