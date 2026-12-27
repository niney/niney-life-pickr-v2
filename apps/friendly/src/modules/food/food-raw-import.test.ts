import { describe, expect, it } from 'vitest';
import { normalizeTerm } from '../../lib/text.js';
import { curatedOverrideNames, curatedSeeds } from './food-curated-seeds.js';
import { normalizeMfdsRawRows, rawFileRowsToRecords } from './food-raw-import.js';

const HEADER = [`${String.fromCharCode(0xfeff)}식품코드`, '식품명', '식품대분류명', '대표식품명', '에너지(kcal)'];
const rows: string[][] = [
  ['R1', '소고기_한우(1+등급)_갈비(안창살)_생것', '육류', '소고기', '313'],
  ['R2', '소고기_한우(2등급)_갈비(안창살)_생것', '육류', '소고기', '238'],
  ['R3', '소고기_한우(1등급)_갈비(안창살)_생것', '육류', '소고기', '313'],
  ['R4', '돼지고기_목심(목심살)_생것', '육류', '돼지고기', '227'],
  ['R5', '돼지고기_삼겹살(토시살)_생것', '육류', '돼지고기', '141'],
  ['R10', '소고기_한우(1등급)_목심(목심살)_생것', '육류', '소고기', '204'],
  ['R6', '소고기_한우(1+등급)_갈비(토시살)_생것', '육류', '소고기', '269'],
  ['R7', '닭 부산물_닭발_생것', '육류', '닭 부산물', '199'],
  ['R8', '소 부산물_위_생것', '육류', '소 부산물', '61'],
  ['R9', '닭고기_가슴(껍질 제거)_생것', '육류', '닭고기', '106'],
  ['S1', '전복류_전복_육_생것_완도_6월', '어패류 및 기타 수산물', '전복류', '103'],
  ['S2', '전복류_전복_육_생것_대표_6월', '어패류 및 기타 수산물', '전복류', '86'],
  ['S3', '전복류_전복_내장_생것_대표_평균', '어패류 및 기타 수산물', '전복류', '167'],
  ['S4', '넙치(광어)_육_생것_대표_평균', '어패류 및 기타 수산물', '넙치', '110'],
  ['S5', '굴_육_생것_대표_평균', '어패류 및 기타 수산물', '굴', '58'],
  ['D1', '북어_육_말린것_대표_평균', '어패류 및 기타 수산물', '북어', '339'],
  ['D2', '오징어류_오징어_육_조미하여 말린것_대표_평균', '어패류 및 기타 수산물', '오징어류', '269'],
  ['G1', '메밀 국수_생것', '곡류', '메밀', '291'],
  ['G2', '달걀_전란_생것', '난류', '달걀', '146'],
  ['X1', '말고기_살코기_생것', '육류', '말고기', '102'],
  ['X2', '참기름_압착', '유지류', '참기름', '884'],
];

describe('normalizeMfdsRawRows', () => {
  const { seeds, report } = normalizeMfdsRawRows(rawFileRowsToRecords(HEADER, rows));
  const byName = new Map(seeds.map((s) => [s.name, s]));

  it('BOM 헤더를 읽고, 생것이 아닌 행·희귀 육류·기름은 버린다', () => {
    expect(report.fetched).toBe(rows.length);
    expect(report.dropped).toMatchObject({ not_raw: 2, raw_uncooked_staple: 1, sea_not_flesh: 1 });
    expect(byName.has('말살코기')).toBe(false);
    expect(byName.has('메밀 국수')).toBe(false);
  });

  it('육류는 동물 접두 + 부위로 이름 짓고 등급은 중앙값으로 접는다', () => {
    expect(byName.get('소안창살')).toMatchObject({ kcalPer100g: 313, servingG: null, source: 'mfds-raw' });
    // 갈비 그룹은 세부 부위(안창살·토시살) 행까지 합쳐 중앙값 — 238·269·313·313 → 291.
    expect(byName.get('소갈비')?.kcalPer100g).toBe(291);
    expect(byName.get('소안창살')?.aliases).toContain('안창살');
    // 목심 → 식당 관행 별칭.
    expect(byName.get('돼지목심')?.aliases).toEqual(expect.arrayContaining(['목살', '목등심']));
    // 겹치는 '목심' 은 우선순위 동물(소)로.
    expect(byName.get('소목심')?.aliases).toContain('목심');
  });

  it('겹치는 부위 별칭은 우선순위 동물(소)만 가져가고, 두 글자 장기명은 자동 별칭이 없다', () => {
    expect(byName.get('소토시살')?.aliases).toContain('토시살');
    expect(byName.get('돼지토시살')?.aliases ?? []).not.toContain('토시살');
    expect(byName.get('소위')?.aliases ?? []).not.toContain('위');
    // "가슴(껍질 제거)" 의 괄호는 부위가 아니다.
    expect(byName.has('닭껍질 제거')).toBe(false);
    expect(byName.has('닭가슴')).toBe(true);
  });

  it('동물명으로 시작하는 부위는 접두를 겹치지 않는다(닭닭발 ✗)', () => {
    expect(byName.has('닭발')).toBe(true);
    expect(byName.has('닭닭발')).toBe(false);
  });

  it('수산물은 종을 이름으로, 대표 행이 있으면 그 값만, 괄호는 별칭·1자 이름 허용', () => {
    expect(byName.get('전복')).toMatchObject({ kcalPer100g: 86 });
    expect(byName.get('넙치')?.aliases).toEqual(expect.arrayContaining(['광어', '광어회']));
    expect(byName.get('굴')?.aliases).toContain('생굴');
  });

  it('건어물은 말린것 행에서 만들고 조미한 것은 뺀다', () => {
    expect(byName.get('북어')).toMatchObject({ kcalPer100g: 339 });
    expect(byName.get('북어')?.aliases).toEqual(expect.arrayContaining(['먹태', '황태']));
    expect(byName.has('마른오징어')).toBe(false);
    expect(byName.get('달걀')?.kcalPer100g).toBe(146);
  });
});

describe('normalizeMfdsRawRows — 100g당 영양소(2026-11-07)', () => {
  const NUT_HEADER = ['식품코드', '식품명', '식품대분류명', '대표식품명', '에너지(kcal)', '단백질(g)', '나트륨(mg)', '칼슘(mg)', '비타민 C(mg)', '칼륨(mg)', '비타민 A(μg RAE)'];
  const nutRows: string[][] = [
    // 대표 행이 있으면 열량처럼 영양소도 대표 행만 — 다른 산지 행(비타민C 99)은 안 섞인다.
    ['S1', '굴_육_생것_대표_평균', '어패류 및 기타 수산물', '굴', '58', '9.5', '450', '80', '3', '200', ''],
    ['S2', '굴_육_생것_통영_12월', '어패류 및 기타 수산물', '굴', '70', '11', '500', '100', '99', '250', ''],
    // 대표 행이 없으면 생것 행들의 영양소별 중앙값, 빈칸은 그 영양소에서만 뺀다.
    ['F1', '바나나_생것', '과일류', '바나나', '93', '1.1', '1', '6', '10', '330', '3'],
    ['F2', '바나나_생것_수입_평균', '과일류', '바나나', '89', '1.0', '', '4', '8.7', '358', ''],
    ['F3', '바나나_생것_필리핀산', '과일류', '바나나', '95', '1.2', '0', '5', '12', '', '5'],
  ];
  const rda = new Map([['바나나|생것', { magnesiumMg: 27, zincMg: 0.15, folateUg: 20, calciumMg: 999 }]]);
  const { seeds } = normalizeMfdsRawRows(
    rawFileRowsToRecords(NUT_HEADER, nutRows, (nm) => rda.get(nm.split('_').join('|'))),
  );
  const byName = new Map(seeds.map((s) => [s.name, s]));

  it('대표 행이 있으면 그 행의 영양소만', () => {
    expect(byName.get('굴')?.nutrientsPer100g).toEqual({ calciumMg: 80, vitaminCMg: 3, potassiumMg: 200, proteinG: 9.5, sodiumMg: 450 });
  });

  it('대표 행이 없으면 영양소별 중앙값 + 보탠 값(배포본에 있는 키는 배포본이 이긴다)', () => {
    const banana = byName.get('바나나')!;
    expect(banana.kcalPer100g).toBe(93);
    expect(banana.nutrientsPer100g).toEqual({
      calciumMg: 5,
      potassiumMg: 344,
      vitaminAUg: 4,
      vitaminCMg: 10,
      proteinG: 1.1,
      sodiumMg: 0.5,
      // '바나나_생것' 한 행만 성분표와 짝이 맞아 그 값.
      magnesiumMg: 27,
      zincMg: 0.15,
      folateUg: 20,
    });
  });

  it('영양소 열이 없는 배포본이면 nutrientsPer100g 은 비운다', () => {
    const { seeds: plain } = normalizeMfdsRawRows(rawFileRowsToRecords(HEADER, rows));
    expect(plain.every((s) => s.nutrientsPer100g == null)).toBe(true);
  });

  it('100g당 탄수화물·지방·당류도 남긴다(2026-11-08) — 1인분이 없는 원재료의 탄단지·열량 구성용', () => {
    const header = ['식품코드', '식품명', '식품대분류명', '대표식품명', '에너지(kcal)', '단백질(g)', '지방(g)', '탄수화물(g)', '당류(g)'];
    const { seeds: fish } = normalizeMfdsRawRows(
      rawFileRowsToRecords(header, [['S9', '넙치_육_생것_대표_평균', '어패류 및 기타 수산물', '넙치', '137', '20', '6', '0', '']]),
    );
    // 빈 당류 칸은 뺀다(0 과 다르다 — 모름).
    expect(fish[0]?.nutrientsPer100g).toEqual({ proteinG: 20, fatG: 6, carbG: 0 });
  });
});

describe('curatedSeeds', () => {
  it('이름·별칭이 정규화 기준으로 서로 겹치지 않고, 병·잔 용량이 있으면 1인분 kcal 을 계산한다', () => {
    const seeds = curatedSeeds();
    const norms = new Map<string, string>();
    for (const s of seeds) {
      for (const n of [s.name, ...(s.aliases ?? [])]) {
        const k = normalizeTerm(n);
        expect(norms.get(k) ?? s.name, `${n} 이 ${norms.get(k)} 와 ${s.name} 에 같이 있다`).toBe(s.name);
        norms.set(k, s.name);
      }
    }
    const soju = seeds.find((s) => s.name === '소주')!;
    expect(soju).toMatchObject({ servingG: 360, kcalPer100g: 113, source: 'curated' });
    expect(soju.nutrition?.kcal).toBe(407);
    expect(soju.aliases).toContain('참이슬');
  });

  it('우유는 흰 우유 한 컵(200ml) 값으로 바로잡고, 요구르트·치즈는 열량 없이 빈 무기질 칸만 채운다', () => {
    const seeds = curatedSeeds();
    const milk = seeds.find((s) => s.name === '우유')!;
    expect(milk).toMatchObject({ servingG: 200, kcalPer100g: 67, dishType: 'dairy', mainIngredient: 'dairy' });
    // 1인분 값은 100g당 값을 한 컵으로 환산한다 — 칼슘은 100g당 118mg 그대로 둔다(영양소 점검이 먹은 양으로 곱한다).
    expect(milk.nutrition).toEqual({ kcal: 134, carbG: 9.7, proteinG: 6.2, fatG: 7.7, sodiumMg: 80, sugarG: 9.6 });
    expect(milk.nutrientsPer100g?.calciumMg).toBe(118);
    expect([...curatedOverrideNames()]).toEqual(['우유', '치킨', '닭갈비', '북엇국', '참치김밥', '칠리새우', '양념치킨', '등심돈가스', '치킨무', '소시지']);

    for (const name of ['요구르트(호상)', '요구르트(액상)', '치즈']) {
      const s = seeds.find((x) => x.name === name)!;
      expect(s.nutrition, name).toBeNull();
      expect(s.kcalPer100g, name).toBeNull();
      expect(s.servingG, name).toBeNull();
      expect(s.nutrientsPer100g?.calciumMg, name).toBeGreaterThan(0);
      // 열량이 다른 행에 붙으니 탄단지(열량 구성)는 싣지 않는다.
      expect(s.nutrientsPer100g?.carbG, name).toBeUndefined();
    }
    // 주류·음료만 영양소 점검이 0 으로 본다 — 유제품·치킨·외식 한 끼·가공식품은 그 분류가 아니다.
    expect(new Set(seeds.filter((s) => s.nutrientsPer100g).map((s) => s.sourceCategory))).toEqual(
      new Set(['유제품', '치킨', '외식 한 끼', '가공식품']),
    );
  });

  it('치킨은 프라이드 치킨(식약처 닭튀김) 1인분 300g 값으로 바로잡는다 — 레시피에서 빌린 342kcal·나트륨 290mg 이 아니다', () => {
    const chicken = curatedSeeds().find((s) => s.name === '치킨')!;
    expect(chicken).toMatchObject({ servingG: 300, kcalPer100g: 301, dishType: 'fried', mainIngredient: 'chicken' });
    expect(chicken.nutrition).toEqual({ kcal: 903, carbG: 48.8, proteinG: 65.2, fatG: 49.7, sodiumMg: 1245, sugarG: 1.5 });
    expect(chicken.nutrientsPer100g).toMatchObject({ saturatedFatG: 4.33, sodiumMg: 415 });
    expect(chicken.aliases).toEqual(['후라이드치킨', '프라이드치킨']);
  });

  it('저염 레시피 값을 빌렸거나 산출 행뿐이던 흔한 한 끼는 같은 음식의 식약처 행 값으로 바로잡는다', () => {
    const seeds = curatedSeeds();
    const serving = (name: string) => {
      const s = seeds.find((x) => x.name === name)!;
      return { g: s.servingG, kcal: s.nutrition?.kcal, sodiumMg: s.nutrition?.sodiumMg };
    };
    // 빌린 값: 닭갈비 339kcal·357mg, 북엇국 65kcal·78mg, 참치김밥 320kcal·109mg / 레시피 값: 칠리새우 193kcal·159mg.
    expect(serving('닭갈비')).toEqual({ g: 300, kcal: 558, sodiumMg: 1014 });
    expect(serving('북엇국')).toEqual({ g: 400, kcal: 112, sodiumMg: 928 });
    expect(serving('참치김밥')).toEqual({ g: 250, kcal: 435, sodiumMg: 837.5 });
    expect(serving('칠리새우')).toEqual({ g: 330, kcal: 495, sodiumMg: 877.8 });
    // 값이 없던 양념치킨은 치킨과 같은 300g, 산출 행(405kcal)이던 등심돈가스는 분석 행으로.
    expect(serving('양념치킨')).toEqual({ g: 300, kcal: 828, sodiumMg: 1209 });
    expect(serving('등심돈가스')).toEqual({ g: 200, kcal: 624, sodiumMg: 574 });
    // 분류는 운영 카탈로그의 그 행과 같게 — 있는 행은 그대로 두고, 그 이름이 없는 카탈로그에 새로 들어갈 때만 쓰인다.
    const fixed = ['닭갈비', '북엇국', '참치김밥', '칠리새우', '양념치킨', '등심돈가스'].map((name) => seeds.find((x) => x.name === name)!);
    expect(fixed.map((s) => [s.name, s.dishType, s.mainIngredient])).toEqual([
      ['닭갈비', 'grill', 'chicken'],
      ['북엇국', 'soup', 'fish'],
      ['참치김밥', 'rice', 'fish'],
      ['칠리새우', 'fried', 'seafood'],
      ['양념치킨', 'fried', 'chicken'],
      ['등심돈가스', 'fried', 'pork'],
    ]);
    for (const s of fixed) expect(s.aliases, s.name).toEqual([]);
  });

  it('가공식품은 제품 중앙값을 1회 섭취참고량으로 싣고, 소시지만 프랜차이즈 값·회 분류를 바로잡는다', () => {
    const seeds = curatedSeeds();
    const processed = seeds.filter((s) => s.sourceCategory === '가공식품');
    expect(processed.map((s) => [s.name, s.servingG])).toEqual([
      ['소시지', 30],
      ['햄', 30],
      ['베이컨', 30],
      ['어묵', 30],
      ['두부', 80],
      // 포장 제품 종류(2026-12-27) — 호빵·컵라면은 한 개 포장 중량의 중앙값, 그래놀라는 1회 섭취참고량.
      ['호빵', 95],
      ['컵라면', 100],
      ['그래놀라', 30],
    ]);
    for (const s of processed) {
      // 곁들이는 가공식품은 조리형태 '기타' — 통상 1인분 키가 없어 식단은 1회 섭취참고량, 메뉴 칼로리는 100g당으로만 보인다.
      // 포장 제품 종류는 제 종류(빵·면)이고 식단의 1인분은 어휘 portion(호빵 95g·컵라면 100g·그래놀라 40g)이 정한다.
      const kinds: Record<string, string> = { 호빵: 'bakery', 컵라면: 'noodle', 그래놀라: 'bakery' };
      expect(s.dishType, s.name).toBe(kinds[s.name] ?? 'other');
      // 1인분 열량 = 100g당 × 1회 섭취참고량. 탄단지·나트륨도 같은 환산.
      expect(s.nutrition?.kcal, s.name).toBe(Math.round((s.kcalPer100g! * s.servingG!) / 100));
      // 소수 한 자리로 둥근 값(그래놀라 27.45 → 27.5) — 반올림 경계의 부동소수 오차까지 0.05 안.
      expect(Math.abs(s.nutrition!.sodiumMg! - (s.nutrientsPer100g!.sodiumMg! * s.servingG!) / 100), s.name).toBeLessThanOrEqual(0.05 + 1e-9);
      // 적은 제품이 드문 성분(칼슘·칼륨 …)은 싣지 않는다 — 빈 칸이면 다른 출처가 채운다.
      expect(Object.keys(s.nutrientsPer100g!).sort(), s.name).toEqual(['carbG', 'fatG', 'proteinG', 'sodiumMg', 'sugarG']);
    }
    const sausage = processed.find((s) => s.name === '소시지')!;
    // 프랜차이즈 그릴소시지(350g 770kcal)였던 행 → 소시지 한 번(30g) 72kcal.
    expect(sausage.nutrition?.kcal).toBeLessThan(100);
    expect(sausage.kcalPer100g).toBeGreaterThan(200);
    expect(curatedOverrideNames().has('소시지')).toBe(true);
    for (const name of ['햄', '베이컨', '어묵', '두부']) expect(curatedOverrideNames().has(name), name).toBe(false);
  });

  it('치킨무는 값 없이 분류만 바로잡는다 — 절임·채소(튀김·닭고기가 아니다)', () => {
    const radish = curatedSeeds().find((s) => s.name === '치킨무')!;
    expect(radish).toMatchObject({ dishType: 'kimchi', mainIngredient: 'vegetable', nutrition: null, kcalPer100g: null, servingG: null });
    expect(radish.nutrientsPer100g).toBeNull();
    expect(curatedOverrideNames().has('치킨무')).toBe(true);
  });
});

describe('mergeLexiconRows', () => {
  it('DB 행을 종류별로 기본 어휘에 얹고, size 는 modifier 에도 들어가며, target 없는 alias 는 무시한다', async () => {
    const { mergeLexiconRows } = await import('./engine/lexicon-db.js');
    const src = mergeLexiconRows([
      { kind: 'alias', term: '불족', target: '족발' },
      { kind: 'alias', term: '이름없음', target: null },
      { kind: 'size', term: '왕창', target: null },
      { kind: 'synonym', term: '츄러스', target: '추로스' },
      { kind: 'set', term: '한상', target: null },
      { kind: 'unknown', term: 'x', target: null },
    ]);
    expect(src.extraAliases['족발']).toContain('불족');
    expect(Object.values(src.extraAliases).flat()).not.toContain('이름없음');
    expect(src.sizeModifiers).toContain('왕창');
    expect(src.leadingModifiers).toContain('왕창');
    expect(src.synonymPairs).toContainEqual(['츄러스', '추로스']);
    expect(src.setWords).toContain('한상');
  });
});
