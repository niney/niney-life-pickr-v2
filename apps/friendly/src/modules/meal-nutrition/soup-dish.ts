// 국물 요리 판정 — "국물을 남기면 나트륨이 준다"가 통하는 음식인지. 통계 한눈에의 '먼저 하나만' 문구, 영양 탭의 한 끼 제안,
// 추천의 짠 음식 판정(nutrition-signals)이 같은 답을 내도록 한곳에 둔다.
//
// 조리형태만으로는 못 가린다. 면은 '면·만두' 한 분류에 라면·짬뽕(국물째)과 비빔냉면·스파게티·군만두(국물 없음)가 함께 있고,
// 국밥은 밥, 닭볶음탕은 찜으로 분류돼 있다. 전에는 자리마다 달랐다 — 통계는 면 전체를 국물로 봐 "군만두는 국물을 남기면"이라
// 말할 수 있었고, 추천은 면을 아예 안 봐 짠 식단인 사람에게 짬뽕(1인분 나트륨 1,448mg)이 규칙 밖이었다(2026-11-28).

const SOUP_DISH_TYPES = new Set(['soup', 'stew']);
// 조리형태가 밥(국밥)·찜(닭볶음탕 등)·면(만두국·떡국)으로 분류된 국물 요리 — 이름 끝으로.
const SOUP_NAME_RE = /(국밥|탕|찌개|전골|국)$/;
// 국물째 내는 면. '냉면'은 이름이 그것뿐일 때만(물냉면) — 비빔냉면·회냉면은 아니다.
const SOUP_NOODLE_RE = /라면|라멘|짬뽕|칼국수|우동|쌀국수|수제비|울면|기스면|온면|탄탄면|물냉면|^냉면$|국수$/;
// 같은 말이 들어가도 국물이 없거나(비빔·볶음·짜장) 싱거운 국물(콩국수), 내는 방식이 갈리는 것(막국수).
const DRY_NOODLE_RE = /비빔|볶음|야끼|쟁반|짜장|막국수|콩국수/;

/** 국·탕·찌개·전골과 국물째 내는 면이면 true. nameNorm 은 정규화한 이름(normalizeTerm). */
export const isSoupDish = (c: { dishType: string | null; nameNorm: string }): boolean =>
  SOUP_DISH_TYPES.has(c.dishType ?? '') ||
  SOUP_NAME_RE.test(c.nameNorm) ||
  (SOUP_NOODLE_RE.test(c.nameNorm) && !DRY_NOODLE_RE.test(c.nameNorm));
