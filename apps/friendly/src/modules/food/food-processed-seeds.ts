// 이 파일은 scripts/build-processed-food-seeds.ts 가 만든다 — 손으로 고치지 말고 그 스크립트를 고쳐 다시 만든다.
// 원본: 식약처 가공식품 DB 전체판(data/open/food/mfds-processed-full.csv). 값은 제품들의 100g당 중앙값, serving 은
// 식약처 표시기준의 1회 섭취참고량(g). 큐레이션 시드(food-curated-seeds.ts)가 '가공식품' 분류로 싣는다.

import type { FoodDishTypeType, FoodMainIngredientType } from '@repo/api-contract';
import type { NutrientsPer100g } from './food-nutrients.js';

export interface ProcessedFoodRep {
  name: string;
  /** 가공식품 DB 대표식품명. */
  rep: string;
  /** 중앙값을 낸 제품 수. */
  products: number;
  /** 1회 섭취참고량(g). */
  serving: number;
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
    name: '소시지', rep: '소시지', products: 1826, serving: 30, per100: 241,
    nutrients: { carbG: 6.19, proteinG: 13.95, fatG: 17, sugarG: 2, sodiumMg: 650 },
    dishType: 'other', mainIngredient: 'pork', override: true,
  },
  // 카탈로그에 없었다.
  // 대표식품명 '햄' 3471행 → 100g 기준이고 식품명에 (햄) 가 든 제품.
  {
    name: '햄', rep: '햄', products: 658, serving: 30, per100: 225,
    nutrients: { carbG: 6, proteinG: 13.75, fatG: 15.1, sugarG: 1.67, sodiumMg: 733 },
    dishType: 'other', mainIngredient: 'pork', override: false,
  },
  // 외식 어휘 행에 값이 없었다.
  // 대표식품명 '베이컨' 189행 → 100g 기준이고 식품명에 (베이컨) 가 든 제품.
  {
    name: '베이컨', rep: '베이컨', products: 161, serving: 30, per100: 265,
    nutrients: { carbG: 2, proteinG: 16, fatG: 20.12, sugarG: 1, sodiumMg: 682 },
    dishType: 'other', mainIngredient: 'pork', override: false,
  },
  // 외식 어휘 행에 값이 없었다.
  // 대표식품명 '어묵' 2904행 → 100g 기준이고 식품명에 (어묵) 가 든 제품.
  {
    name: '어묵', rep: '어묵', products: 1920, serving: 30, per100: 164,
    nutrients: { carbG: 21.4, proteinG: 10.45, fatG: 3.2, sugarG: 3.4, sodiumMg: 702 },
    dishType: 'other', mainIngredient: 'fish', override: false,
  },
  // 외식 어휘 행에 값이 없었다.
  // 대표식품명 '두부' 1157행 → 100g 기준이고 식품명에 (두부) 가 든 제품.
  {
    name: '두부', rep: '두부', products: 1120, serving: 80, per100: 85,
    nutrients: { carbG: 3, proteinG: 8, fatG: 4.47, sugarG: 0.3, sodiumMg: 7 },
    dishType: 'other', mainIngredient: 'tofu_bean', override: false,
  },
];
