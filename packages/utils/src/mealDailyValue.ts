// 식품 등의 표시기준 1일 영양성분 기준치 — 포장 식품 '영양정보' 표의 % 와 같은 기준. 한 끼의 양을 견줄 때 쓴다(하루 평균의 판정은
// 2020 한국인 영양소 섭취기준으로 따로 낸다).
export const MEAL_DAILY_VALUE = { proteinG: 55, sodiumMg: 2000 } as const;

export const mealDailyValuePercent = (key: keyof typeof MEAL_DAILY_VALUE, amount: number): number =>
  Math.round((amount / MEAL_DAILY_VALUE[key]) * 100);

export const MEAL_DAILY_VALUE_NOTE = `1일 영양성분 기준치(단백질 ${MEAL_DAILY_VALUE.proteinG}g · 나트륨 ${MEAL_DAILY_VALUE.sodiumMg.toLocaleString('ko-KR')}mg)는 포장 식품 영양정보 표와 같은 기준이에요.`;
