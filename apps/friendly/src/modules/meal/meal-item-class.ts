import { guessCuisineFromName, guessDishTypeFromName, guessMainIngredientFromName } from '@repo/utils';

// 통계가 쓰는 음식 분류 — 저장된 분류가 먼저, 비었으면 이름으로 짐작한다('고추장찌개' → 찌개·전골). 식당 메뉴 이름처럼 카탈로그에 없는
// 음식은 분류 없이 저장돼, 이름만 봐도 아는 것이 '미분류'로 남고 '국·찌개·면 N끼' 같은 횟수에서도 빠졌다(실제 한 달: 미분류 주식 7개
// 중 6개가 이름으로 풀린다 — 2026-12-22). 저장값은 바꾸지 않는다 — 이름 규칙이 나아지면 지난 기록도 함께 나아지게 읽을 때 채운다.

interface ClassifiedItem {
  name: string;
  dishType: string | null;
  mainIngredient?: string | null;
  cuisine?: string | null;
}

export const mealItemClass = (
  item: ClassifiedItem,
): { dishType: string | null; mainIngredient: string | null; cuisine: string | null } => ({
  dishType: item.dishType ?? guessDishTypeFromName(item.name),
  mainIngredient: item.mainIngredient ?? guessMainIngredientFromName(item.name),
  cuisine: item.cuisine ?? guessCuisineFromName(item.name),
});
