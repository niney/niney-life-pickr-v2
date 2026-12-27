// 이 파일은 scripts/build-processed-food-seeds.ts 가 만든다 — 손으로 고치지 말고 그 스크립트를 고쳐 다시 만든다.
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
  // 음식 DB 의 프랜차이즈 업체 제공 행(그릴소시지 350g 770kcal, 조리형태 '회')을 바로잡는다.
  // 대표식품명 '소시지' 2566행 → 100g 기준이고 식품명에 (소시지|소세지|비엔나|프랑크|후랑크) 가 든 제품.
  {
    name: '소시지', rep: '소시지', products: 1826, serving: 30, servingBasis: 'ref', per100: 241,
    nutrients: { carbG: 6.19, proteinG: 13.95, fatG: 17, sugarG: 2, sodiumMg: 650 },
    dishType: 'other', mainIngredient: 'pork', override: true,
  },
  // 카탈로그에 없었다.
  // 대표식품명 '햄' 3471행 → 100g 기준이고 식품명에 (햄) 가 든 제품.
  {
    name: '햄', rep: '햄', products: 658, serving: 30, servingBasis: 'ref', per100: 225,
    nutrients: { carbG: 6, proteinG: 13.75, fatG: 15.1, sugarG: 1.67, sodiumMg: 733 },
    dishType: 'other', mainIngredient: 'pork', override: false,
  },
  // 외식 어휘 행에 값이 없었다.
  // 대표식품명 '베이컨' 189행 → 100g 기준이고 식품명에 (베이컨) 가 든 제품.
  {
    name: '베이컨', rep: '베이컨', products: 161, serving: 30, servingBasis: 'ref', per100: 265,
    nutrients: { carbG: 2, proteinG: 16, fatG: 20.12, sugarG: 1, sodiumMg: 682 },
    dishType: 'other', mainIngredient: 'pork', override: false,
  },
  // 외식 어휘 행에 값이 없었다.
  // 대표식품명 '어묵' 2904행 → 100g 기준이고 식품명에 (어묵) 가 든 제품.
  {
    name: '어묵', rep: '어묵', products: 1920, serving: 30, servingBasis: 'ref', per100: 164,
    nutrients: { carbG: 21.4, proteinG: 10.45, fatG: 3.2, sugarG: 3.4, sodiumMg: 702 },
    dishType: 'other', mainIngredient: 'fish', override: false,
  },
  // 외식 어휘 행에 값이 없었다.
  // 대표식품명 '두부' 1157행 → 100g 기준이고 식품명에 (두부) 가 든 제품.
  {
    name: '두부', rep: '두부', products: 1120, serving: 80, servingBasis: 'ref', per100: 85,
    nutrients: { carbG: 3, proteinG: 8, fatG: 4.47, sugarG: 0.3, sodiumMg: 7 },
    dishType: 'other', mainIngredient: 'tofu_bean', override: false,
  },
  // 카탈로그에 없어 이름 추정(찐빵 웹 실측 · 빵 통상 1인분 100g)으로 452kcal 가 됐다.
  // 대표식품명 '호빵/찐빵·기타 빵' 10136행 → 100g 기준이고 식품명(괄호·띄어쓰기 뺀)이 (호빵$) 인 제품. 1인분은 한 개 포장(105g 이하) 21개의 중량 중앙값.
  {
    name: '호빵', rep: '호빵/찐빵·기타 빵', products: 107, serving: 95, servingBasis: 'pack', per100: 255,
    nutrients: { carbG: 45.26, proteinG: 7.29, fatG: 5.48, sugarG: 11, sodiumMg: 306 },
    dishType: 'bakery', mainIngredient: 'grain', override: false,
  },
  // 카탈로그에 없어 비슷한 이름 '라면'(국물째 550g)의 값이 붙었다. 다른 국수(컵누들·쌀국수·우동)는 뺀다.
  // 대표식품명 '라면' 1331행 → 100g 기준이고 식품명에 (컵|사발|용기) 가 든 제품(누들|당면|쌀국수|우동|소바 는 뺀다). 1인분은 한 개 포장(500g 이하) 215개의 중량 중앙값.
  {
    name: '컵라면', rep: '라면', products: 229, serving: 100, servingBasis: 'pack', per100: 438,
    nutrients: { carbG: 64.76, proteinG: 8.18, fatG: 15.82, sugarG: 4.11, sodiumMg: 1657 },
    dishType: 'noodle', mainIngredient: 'grain', override: false,
  },
  // 카탈로그에 없어 열량이 비었다. 1인분은 어휘 portion(한 그릇 40g)이 정한다.
  // 대표식품명 '시리얼' 715행 → 100g 기준이고 식품명(괄호·띄어쓰기 뺀)이 (그래놀라$) 인 제품.
  {
    name: '그래놀라', rep: '시리얼', products: 172, serving: 30, servingBasis: 'ref', per100: 465,
    nutrients: { carbG: 58.19, proteinG: 12.5, fatG: 20, sugarG: 15, sodiumMg: 91.5 },
    dishType: 'bakery', mainIngredient: 'grain', override: false,
  },
];
