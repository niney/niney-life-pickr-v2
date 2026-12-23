// 채소 반찬 판정 — 통계 한눈에의 '채소 반찬 N끼'. 나물·생채·샐러드·김치와 생채소(상추쌈·오이)를 센다.
//
// 분류만으로는 못 가린다. '김치·절임'에 단무지·쌈무·피클과 젓갈이, '생채·무침'에 오징어무침이, 채소 '기타'에 쌈장·고추장이 함께 있다.
// 전에는 분류만 봐서 단무지 세 번이 '채소 반찬 3끼'였다(실제 한 달 4끼 중 3끼 — 2026-12-22).

const SIDE_DISH_TYPES = new Set(['namul', 'salad', 'kimchi', 'other']);
// 곁들여 몇 쪽 먹는 절임, 젓갈, 찍거나 끼얹는 것.
const NOT_VEGETABLE_NAME = /단무지|치킨무|쌈무|무쌈|무절임|피클|할라피뇨|락교|생강|젓|(장|소스|드레싱|양념|가루)$/;

export const isVegetableSide = (food: { name: string; dishType: string | null; mainIngredient: string | null }): boolean => {
  const name = food.name.replace(/\s+/g, '');
  if (!SIDE_DISH_TYPES.has(food.dishType ?? '') || NOT_VEGETABLE_NAME.test(name)) return false;
  // 닭가슴살 샐러드·과일 샐러드처럼 주재료가 채소가 아니어도 샐러드에는 채소가 든다.
  return food.mainIngredient === 'vegetable' || /샐러드/.test(name);
};
