// 코드 내장 큐레이션 시드 — 공공 데이터가 비워 두는 메뉴판 단골(주류·음료·공기밥).
//
// 식약처 음식 DB(15100070)는 조리음식만, 원재료 DB(15100065)는 생재료만 있어 "소주"·"맥주"·"콜라"가
// 어디에도 없다. 가공식품 DB(15100066)는 포털 배포본이 5만 행 상한이라 주류가 1행뿐. 그래서 메뉴판에
// 흔한 것만 제조사 표기(100ml당) 기준 근사값으로 둔다. 값은 대표 제품(참이슬 후레쉬 360ml 408kcal 등)
// 이고 브랜드는 별칭으로 붙인다 — 메뉴명 "참이슬"·"500cc카스"(중량 제거 뒤 "카스")가 exact/alias 로 걸린다.
//
// servingG 는 병·잔 기준 용량(ml)이다. 판정 규칙상 servingG > 100 이어야 '1인분' 등급이 되므로
// 캔·잔 단위가 있는 것만 채우고, 나머지는 100ml당으로만 보인다.

//
// 유제품(2026-11-27)은 사정이 다르다 — 공공 데이터에 있기는 한데 값이 어긋난다. 음식 DB 의 '우유'는 가공유(딸기·초코…)가
// 섞인 대표값이라 1인분 100g·칼슘 71mg 이고(흰 우유 한 컵은 200ml·칼슘 236mg), '요구르트(호상·액상)'·'치즈'는 칼슘 열이
// 비어 있어 유제품을 기록해도 칼슘이 거의 안 올랐다(식단 통계가 '유제품 0번 → 칼슘 부족'이라고 말하는데 먹어도 그대로).
// 값은 국가표준식품성분표 10개정판(DB 10.4, 농촌진흥청)의 '우유'·'요구르트, 호상, 플레인'·'요구르트, 액상'·'치즈, 체다',
// 우유의 콜레스테롤만 같은 원본의 원재료 표준데이터(15100065). 우유는 값을 바로잡고(override), 요구르트(호상·액상)·치즈는
// 열량·1인분은 그대로 두고 빈 무기질·비타민 칸만 채운다(치즈 1인분은 외식 메뉴 열량 추정이 쓰고 있어 건드리지 않는다).

//
// 가공식품(2026-12-07)은 식약처 가공식품 DB 전체판의 제품 중앙값과 1회 섭취참고량이다 — food-processed-seeds.ts(스크립트
// build:processed-food-seeds 가 만든다). 식단에 곁들인 '소세지'가 음식 DB 의 프랜차이즈 그릴소시지(350g 770kcal)로 잡혀서
// 넣었다. 조리형태는 '기타'라 식단은 1회 섭취참고량(소시지 30g)을 쓰고 메뉴 칼로리는 100g당으로만 보인다. 바로잡는(override)
// 이름은 조리형태·주재료도 이 값으로 고친다(소시지가 '회'로 분류돼 있었다 — load-food-catalog 의 overwriteClassification).

import type { FoodDishTypeType, FoodMainIngredientType } from '@repo/api-contract';
import type { FoodSeed } from './food-import.service.js';
import type { NutrientsPer100g } from './food-nutrients.js';
import { PROCESSED_FOOD_REPS } from './food-processed-seeds.js';

interface Curated {
  name: string;
  aliases: string[];
  /** 100g(100ml)당 열량. 없으면 열량·1인분은 건드리지 않고 nutrients 의 빈 칸만 보탠다. */
  per100?: number;
  /** 병·잔 용량(ml). 없으면 100ml당만. */
  serving?: number;
  category: string;
  /** 100g(100ml)당 영양소 — serving 이 있으면 1인분 탄단지·나트륨·당류도 여기서 환산한다. */
  nutrients?: NutrientsPer100g;
  dishType?: FoodDishTypeType;
  mainIngredient?: FoodMainIngredientType;
  /** 공공 데이터가 먼저 넣어 둔 값을 이 값으로 바로잡는다 — 적재가 이 이름만 덮어쓴다(curatedOverrideNames). */
  override?: boolean;
}

// 유제품의 무기질·비타민(100g당) — 열량·탄단지 없이 빈 칸 채우기에도 쓴다.
const PLAIN_YOGURT_MICROS: NutrientsPer100g = {
  fiberG: 1, calciumMg: 136, ironMg: 0.03, magnesiumMg: 13, phosphorusMg: 105, potassiumMg: 176, zincMg: 0.5,
  vitaminAUg: 59, vitaminDUg: 0, thiaminMg: 0.021, riboflavinMg: 0.145, niacinMg: 0.148, vitaminCMg: 2.56, folateUg: 11,
};
const DRINK_YOGURT_MICROS: NutrientsPer100g = {
  fiberG: 0.6, calciumMg: 45, ironMg: 0.02, magnesiumMg: 4, phosphorusMg: 33, potassiumMg: 60, zincMg: 0.11,
  vitaminAUg: 0, vitaminDUg: 0, thiaminMg: 0.015, riboflavinMg: 0.064, niacinMg: 0.02, vitaminCMg: 0.46, folateUg: 26,
};
const CHEDDAR_MICROS: NutrientsPer100g = {
  fiberG: 0, calciumMg: 626, ironMg: 0.09, magnesiumMg: 22, phosphorusMg: 857, potassiumMg: 62, zincMg: 2.37,
  vitaminAUg: 80, vitaminDUg: 0, thiaminMg: 0.059, riboflavinMg: 0.17, niacinMg: 0.079, vitaminCMg: 0.07, folateUg: 41,
};

const PROCESSED_CATEGORY = '가공식품';

const CURATED: Curated[] = [
  // ── 주류(100ml당) ──
  { name: '소주', per100: 113, serving: 360, category: '주류', aliases: ['참이슬', '참이슬후레쉬', '참이슬오리지널', '처음처럼', '진로', '진로이즈백', '새로', '좋은데이', '대선', '한라산', '잎새주', '참소주', '시원', '맛있는참', '소주1병', '희석식소주', '참이슬후레쉬처음처럼'] },
  { name: '증류식소주', per100: 170, serving: 375, category: '주류', aliases: ['일품진로', '화요', '안동소주', '문배주', '토끼소주', '증류소주', '프리미엄소주'] },
  { name: '맥주', per100: 40, serving: 500, category: '주류', aliases: ['카스', '카스후레쉬', '테라', '켈리', '클라우드', '하이트', '오비', '오비라거', '생맥주', '병맥주', '생맥', '카스생맥주', '테라생맥주', '카스500', '테라500', '국산맥주', '라거', '맥주500cc', '드래프트'] },
  { name: '수입맥주', per100: 43, serving: 500, category: '주류', aliases: ['하이네켄', '아사히', '삿포로', '기린', '칭따오', '버드와이저', '코로나', '스텔라', '기네스', '호가든', '1664블랑', '블랑', '수제맥주', '크래프트맥주', '에일', 'IPA'] },
  { name: '막걸리', per100: 46, serving: 750, category: '주류', aliases: ['생막걸리', '장수막걸리', '지평막걸리', '느린마을', '느린마을막걸리', '탁주', '동동주', '탁배기'] },
  { name: '청하', per100: 113, serving: 300, category: '주류', aliases: ['청하1병'] },
  { name: '매화수', per100: 95, serving: 375, category: '주류', aliases: [] },
  { name: '백세주', per100: 80, serving: 375, category: '주류', aliases: [] },
  { name: '산사춘', per100: 85, serving: 375, category: '주류', aliases: [] },
  { name: '복분자주', per100: 96, serving: 375, category: '주류', aliases: ['복분자와인', '보해복분자'] },
  { name: '매실주', per100: 100, serving: 375, category: '주류', aliases: ['설중매', '매취순', '매실와인'] },
  { name: '사케', per100: 105, serving: 300, category: '주류', aliases: ['정종', '니혼슈', '준마이', '준마이슈', '다이긴조', '준마이다이긴조', '긴조', '일본청주', '청주', '사케1병', '토쿠리', '도쿠리'] },
  { name: '와인', per100: 85, serving: 150, category: '주류', aliases: ['하우스와인', '글라스와인', '레드와인', '화이트와인', '와인한잔', '잔와인', '샹그리아', '스파클링와인', '로제와인'] },
  { name: '하이볼', per100: 55, serving: 300, category: '주류', aliases: ['하이볼한잔', '얼그레이하이볼', '레몬하이볼', '유자하이볼', '산토리하이볼', '짐빔하이볼', '위스키하이볼'] },
  { name: '레몬사와', per100: 50, serving: 300, category: '주류', aliases: ['사와', '츄하이', '추하이', '유자사와', '자몽사와', '라임사와', '호로요이'] },
  { name: '유자주', per100: 90, serving: 300, category: '주류', aliases: ['유즈슈', '유자슈', '라쿠엔유즈슈', '유자술'] },
  { name: '위스키', per100: 250, serving: 45, category: '주류', aliases: ['위스키한잔', '싱글몰트', '버번', '스카치'] },
  // ── 음료(100ml당) ──
  { name: '콜라', per100: 42, serving: 250, category: '음료', aliases: ['코카콜라', '코크', '펩시', '펩시콜라', '콜라1캔', '콜라캔'] },
  { name: '제로콜라', per100: 0, serving: 250, category: '음료', aliases: ['코카콜라제로', '코크제로', '펩시제로', '제로', '콜라제로', '다이어트콜라'] },
  { name: '사이다', per100: 44, serving: 250, category: '음료', aliases: ['칠성사이다', '스프라이트', '사이다1캔', '사이다캔'] },
  { name: '제로사이다', per100: 0, serving: 250, category: '음료', aliases: ['칠성사이다제로', '스프라이트제로', '사이다제로'] },
  { name: '환타', per100: 45, serving: 250, category: '음료', aliases: ['오렌지환타', '환타오렌지', '환타파인', '오렌지음료'] },
  { name: '탄산수', per100: 0, serving: 500, category: '음료', aliases: ['스파클링워터', '페리에', '트레비', '씨그램', '탄산수1병'] },
  { name: '토닉워터', per100: 34, serving: 300, category: '음료', aliases: ['토닉', '진저에일'] },
  { name: '생수', per100: 0, serving: 500, category: '음료', aliases: ['물', '미네랄워터', '에비앙', '삼다수', '생수1병', '물1병'] },
  { name: '오렌지주스', per100: 45, serving: 250, category: '음료', aliases: ['오렌지쥬스', '오렌지100'] },
  { name: '포도주스', per100: 55, serving: 250, category: '음료', aliases: ['포도쥬스'] },
  { name: '사과주스', per100: 46, serving: 250, category: '음료', aliases: ['사과쥬스'] },
  { name: '에이드', per100: 40, serving: 400, category: '음료', aliases: ['레몬에이드', '자몽에이드', '청포도에이드', '유자에이드', '오렌지에이드', '라임에이드', '블루레몬에이드'] },
  { name: '아메리카노', per100: 2, serving: 350, category: '음료', aliases: ['아이스아메리카노', '핫아메리카노', '아아', '뜨아', '블랙커피'] },
  { name: '카페라떼', per100: 45, serving: 350, category: '음료', aliases: ['라떼', '아이스라떼', '카페라테', '라테', '아이스카페라떼'] },
  // ── 밥·기본(100g당) ──
  { name: '공기밥', per100: 166, serving: 210, category: '밥', aliases: ['공깃밥', '밥', '밥추가', '공기밥추가', '공깃밥추가', '흰밥', '흰쌀밥', '백미밥', '쌀밥한공기', '밥한공기', '즉석밥', '햇반'] },
  // ── 유제품(100g당, 국가표준식품성분표 10개정판) ──
  {
    name: '우유', per100: 67, serving: 200, category: '유제품', dishType: 'dairy', mainIngredient: 'dairy', override: true,
    aliases: ['흰우유', '우유한컵', '우유한잔'],
    nutrients: {
      proteinG: 3.09, fatG: 3.85, carbG: 4.86, sugarG: 4.81, sodiumMg: 40, saturatedFatG: 2.17, cholesterolMg: 10.13,
      fiberG: 0, calciumMg: 118, ironMg: 0.03, magnesiumMg: 10, phosphorusMg: 104, potassiumMg: 162, zincMg: 0.35,
      vitaminAUg: 55, vitaminDUg: 0, thiaminMg: 0.021, riboflavinMg: 0.145, niacinMg: 0.301, vitaminCMg: 0.79, folateUg: 5,
    },
  },
  {
    // 떠먹는 플레인 요거트 한 컵(약 100g).
    name: '요거트', per100: 86, serving: 100, category: '유제품', dishType: 'dairy', mainIngredient: 'dairy',
    aliases: ['플레인요거트', '떠먹는요거트', '떠먹는요구르트', '요플레'],
    nutrients: { proteinG: 4.53, fatG: 3.21, carbG: 9.69, sugarG: 8.51, sodiumMg: 56, saturatedFatG: 1.99, ...PLAIN_YOGURT_MICROS },
  },
  {
    // 마시는 요구르트 한 병(150ml). 외식 어휘의 '요구르트' 행이 값 없이 먼저 있으면 그 빈 칸을 채운다.
    name: '요구르트', per100: 65, serving: 150, category: '유제품', dishType: 'dairy', mainIngredient: 'dairy',
    aliases: ['마시는요구르트', '야쿠르트'],
    nutrients: { proteinG: 1.29, fatG: 0.02, carbG: 15.23, sugarG: 12.49, sodiumMg: 17, saturatedFatG: 0.02, ...DRINK_YOGURT_MICROS },
  },
  // 아래 셋은 음식 DB 행에 열량·1인분이 이미 있다 — 빈 무기질·비타민 칸만 채운다(per100 없음).
  { name: '요구르트(호상)', category: '유제품', aliases: [], nutrients: PLAIN_YOGURT_MICROS },
  { name: '요구르트(액상)', category: '유제품', aliases: [], nutrients: DRINK_YOGURT_MICROS },
  { name: '치즈', category: '유제품', aliases: [], nutrients: CHEDDAR_MICROS },
  // ── 치킨(2026-11-27) — 외식 어휘 '치킨'은 영양이 없어 이름이 '치킨'으로 끝나는 레시피(머스터드튤립치킨·삼계치킨 — 작은
  // 한 접시)의 값을 빌려 1인분 342kcal·나트륨 290mg 이었다. 가장 자주 먹는 음식이 그 값이라 식단 통계의 열량·나트륨이 적게
  // 잡히고, 추천은 치킨을 '500kcal 이하·저염' 음식으로 가점했다. 프라이드 치킨의 식약처 음식 DB 값인 '닭튀김'(1인분 300g
  // 903kcal·나트륨 1,245mg, 100g당 값도 그 행 그대로)으로 바로잡는다 — 영양 기준 음식의 동의 표(치킨 → 닭튀김)와 같은 짝이다.
  {
    name: '치킨', per100: 301, serving: 300, category: '치킨', dishType: 'fried', mainIngredient: 'chicken', override: true,
    aliases: ['후라이드치킨', '프라이드치킨'],
    nutrients: {
      proteinG: 21.73, fatG: 16.57, carbG: 16.27, sugarG: 0.5, sodiumMg: 415, saturatedFatG: 4.33, cholesterolMg: 59.31,
      fiberG: 1.5, calciumMg: 13, ironMg: 0.87, magnesiumMg: 25.46, phosphorusMg: 249, potassiumMg: 316, zincMg: 0.6,
      vitaminAUg: 11, vitaminDUg: 0.06, thiaminMg: 0.127, riboflavinMg: 0.193, niacinMg: 4.57, vitaminCMg: 5.63, folateUg: 11.2,
    },
  },
  // ── 같은 음식의 식약처 값으로(2026-11-28) — 치킨과 같은 문제가 흔한 한 끼 목록에 더 있었다. 외식 어휘·800선 행이 영양이
  // 없어 이름 끝이 같은 **저염 레시피**(식약처 조리식품 레시피 DB 는 나트륨·당 줄이기 레시피 모음이다)의 작은 한 접시 값을
  // 빌렸거나, 튀김인데 '재료량 기반 산출' 행뿐이라 흡수한 기름이 빠진 값이었다. 같은 음식이 식약처 음식 DB 에 다른 이름으로
  // (닭갈비 ↔ 닭볶음(닭갈비), 북엇국 ↔ 북어국, 칠리새우 ↔ 깐쇼새우) 또는 대표 행의 변형으로(김밥_참치, 닭튀김_양념,
  // 돈가스_돼지등심 — 카탈로그에서는 대표 행의 별칭으로 접힌다) 있어 그 행의 100g당 값·식품중량을 그대로 옮긴다. 지어낸 값은
  // 없다 — 같은 음식의 행이 없는 것(탕수육·깐풍기·닭강정은 산출 행뿐, 유린기·불고기덮밥·쌈밥·컵밥은 레시피 값)은 그대로 뒀다.
  // 값은 기준 행에서 스크립트로 뽑았다(손으로 옮겨 적지 않았다). 원본에 0 으로 적힌 철(닭튀김_양념·돈가스_돼지등심)·니아신
  // (김밥_참치)은 고기·참치에 0 일 수 없는 값이라 옮기지 않았다(모름으로 둔다).
  // 분류(조리형태·주재료)는 운영 카탈로그의 그 행과 같게 적었다 — 있는 행은 분류를 그대로 두고(빈 칸만 채운다), 그 이름이 없는
  // 개발 카탈로그에 새로 들어갈 때만 쓰인다.
  {
    // ← 카탈로그 '닭볶음(닭갈비)'(가정식 분석 300g). 빌린 값은 '토마토소스닭갈비' 339kcal·나트륨 357mg 이었다.
    name: '닭갈비', per100: 186, serving: 300, category: '외식 한 끼', dishType: 'grill', mainIngredient: 'chicken', override: true, aliases: [],
    nutrients: {
      proteinG: 13.98, fatG: 10.97, carbG: 7.93, sugarG: 0.77, sodiumMg: 338, saturatedFatG: 1.92, cholesterolMg: 49.32,
      fiberG: 1.3, calciumMg: 25, ironMg: 0.62, magnesiumMg: 25.63, phosphorusMg: 142, potassiumMg: 343, zincMg: 0.74,
      vitaminAUg: 16, vitaminDUg: 0, thiaminMg: 0.06, riboflavinMg: 0.303, niacinMg: 0.308, vitaminCMg: 0.12, folateUg: 19.88,
    },
  },
  {
    // ← 카탈로그 '북어국'(가정식 분석 400g). 빌린 값은 '사과 새우 북엇국' 65kcal·나트륨 78mg 이었다.
    name: '북엇국', per100: 28, serving: 400, category: '외식 한 끼', dishType: 'soup', mainIngredient: 'fish', override: true, aliases: [],
    nutrients: {
      proteinG: 3.89, fatG: 0.98, carbG: 0.85, sugarG: 0.13, sodiumMg: 232, saturatedFatG: 0.17, cholesterolMg: 21.61,
      fiberG: 1.1, calciumMg: 15, ironMg: 0.25, magnesiumMg: 9.02, phosphorusMg: 27, potassiumMg: 111, zincMg: 0.16,
      vitaminAUg: 2, vitaminDUg: 0, thiaminMg: 0.453, riboflavinMg: 0.045, niacinMg: 0.453, vitaminCMg: 0.23, folateUg: 14.69,
    },
  },
  {
    // ← 식약처 '김밥_참치'(D101-007450000-0001, 가정식 분석 250g — 한 줄). 빌린 값은 '새싹참치김밥' 320kcal·나트륨 109mg.
    name: '참치김밥', per100: 174, serving: 250, category: '외식 한 끼', dishType: 'rice', mainIngredient: 'fish', override: true, aliases: [],
    nutrients: {
      proteinG: 7, fatG: 7.22, carbG: 20.26, sugarG: 0.71, sodiumMg: 335, saturatedFatG: 1.4, cholesterolMg: 33.45,
      fiberG: 1.8, calciumMg: 51, ironMg: 0.72, phosphorusMg: 73, potassiumMg: 123, vitaminAUg: 66, vitaminDUg: 0,
      thiaminMg: 0.228, riboflavinMg: 0.068, vitaminCMg: 3.06,
    },
  },
  {
    // ← 카탈로그 '깐쇼새우'(외식 산출 330g) — 같은 요리의 다른 이름. 레시피 값은 193kcal·나트륨 159mg(중량 없음)이었다.
    name: '칠리새우', per100: 150, serving: 330, category: '외식 한 끼', dishType: 'fried', mainIngredient: 'seafood', override: true, aliases: [],
    nutrients: {
      proteinG: 7.9, fatG: 6.27, carbG: 14.7, sugarG: 5.3, sodiumMg: 266, saturatedFatG: 1.25, cholesterolMg: 65.29,
      fiberG: 0.8, calciumMg: 27, ironMg: 1.49, phosphorusMg: 103, potassiumMg: 113, vitaminAUg: 29, vitaminDUg: 0.13,
      thiaminMg: 0.028, riboflavinMg: 0.078, niacinMg: 1.231, vitaminCMg: 2.04, folateUg: 19.47,
    },
  },
  {
    // ← 식약처 '닭튀김_양념'(D312-549160000-0001, 외식 분석). 값이 아예 없었다. 1인분은 치킨과 같은 300g(그 행의 식품중량은 200g).
    name: '양념치킨', per100: 276, serving: 300, category: '치킨', dishType: 'fried', mainIngredient: 'chicken', override: true, aliases: [],
    nutrients: {
      proteinG: 17.75, fatG: 13.4, carbG: 21.15, sugarG: 6.25, sodiumMg: 403, saturatedFatG: 2.7, cholesterolMg: 68.9,
      fiberG: 1.1, calciumMg: 17, phosphorusMg: 190, potassiumMg: 248, vitaminAUg: 21, thiaminMg: 0.13,
      riboflavinMg: 0.155, niacinMg: 4.31, vitaminCMg: 0.1,
    },
  },
  {
    // ← 식약처 '돈가스_돼지등심'(D312-550080000-0001, 외식 분석 200g). 있던 값은 산출 행(213g 405kcal — 100g당 190kcal)이었다.
    // 같은 DB 의 '돈가스'도 산출 148kcal · 분석 280kcal 로 갈린다(카탈로그 '돈가스'는 분석 쪽).
    name: '등심돈가스', per100: 312, serving: 200, category: '외식 한 끼', dishType: 'fried', mainIngredient: 'pork', override: true, aliases: [],
    nutrients: {
      proteinG: 16.5, fatG: 18.77, carbG: 19.24, sugarG: 1.83, sodiumMg: 287, saturatedFatG: 4.56, cholesterolMg: 49.08,
      fiberG: 1, calciumMg: 18, phosphorusMg: 173, potassiumMg: 249, vitaminAUg: 7, thiaminMg: 0.455,
      riboflavinMg: 0.157, niacinMg: 4.144, vitaminCMg: 0.06,
    },
  },
  // ── 분류만 바로잡기(2026-12-25) — 값(per100·nutrients) 없이 override 하면 적재가 조리형태·주재료만 덮고 영양은 그대로 둔다.
  // 외식 어휘 '치킨무'(반찬 > 치킨무)가 이름 규칙의 '치킨'에 걸려 튀김·닭고기로 들어가, 치킨과 함께 적은 끼니가 통계에서 튀김
  // 주식 둘로 셌다. 이름 규칙(@repo/utils guessDishTypeFromName)도 고쳤지만 이미 들어간 행은 이것으로 고친다.
  { name: '치킨무', category: '반찬', dishType: 'kimchi', mainIngredient: 'vegetable', override: true, aliases: [] },
  // ── 가공식품(100g당 제품 중앙값, 1인분 = 1회 섭취참고량) — food-processed-seeds.ts ──
  ...PROCESSED_FOOD_REPS.map(
    (p): Curated => ({
      name: p.name,
      aliases: [],
      per100: p.per100,
      serving: p.serving,
      category: PROCESSED_CATEGORY,
      nutrients: p.nutrients,
      dishType: p.dishType,
      mainIngredient: p.mainIngredient,
      override: p.override,
    }),
  ),
];

const round1 = (v: number): number => Math.round(v * 10) / 10;
// 1인분 값 — 100g당 값이 있는 것만(없으면 모름).
const perServing = (per100: number | undefined, serving: number): number | null =>
  per100 === undefined ? null : round1((per100 * serving) / 100);

/** 적재가 기존 값을 덮어써야 하는 이름(override) — 나머지는 다른 출처처럼 빈 칸만 채운다. */
export const curatedOverrideNames = (): Set<string> => new Set(CURATED.filter((c) => c.override).map((c) => c.name));

export const curatedSeeds = (): FoodSeed[] =>
  CURATED.map((c) => ({
    name: c.name,
    repName: c.name,
    aliases: c.aliases,
    dishType: c.dishType ?? null,
    mainIngredient: c.mainIngredient ?? null,
    cuisine: null,
    ingredients: null,
    servingG: c.serving ?? null,
    nutrition:
      c.serving && c.per100 !== undefined
        ? {
            kcal: Math.round((c.per100 * c.serving) / 100),
            carbG: perServing(c.nutrients?.carbG, c.serving),
            proteinG: perServing(c.nutrients?.proteinG, c.serving),
            fatG: perServing(c.nutrients?.fatG, c.serving),
            sodiumMg: perServing(c.nutrients?.sodiumMg, c.serving),
            sugarG: perServing(c.nutrients?.sugarG, c.serving),
          }
        : null,
    kcalPer100g: c.per100 ?? null,
    nutrientsPer100g: c.nutrients ?? null,
    source: 'curated',
    sourceId: `curated:${c.name}`,
    sourceCategory: c.category,
    popularity: 0,
  }));

// 비타민·무기질을 같은 음식의 식약처 행에서 빌려 올 큐레이션 행(이름 → 식약처 행 이름). 공기밥은 끼니마다 곁들여
// 영양소 점검에서 빠지면 티아민·니아신 등이 실제보다 적게 잡힌다(100g당 열량도 쌀밥과 같은 166kcal).
// 주류·음료는 비타민·무기질이 거의 없어 영양소 점검이 0 으로 본다(meal-nutrition).
export const CURATED_NUTRIENTS_LIKE: Readonly<Record<string, string>> = {
  공기밥: '쌀밥',
};
