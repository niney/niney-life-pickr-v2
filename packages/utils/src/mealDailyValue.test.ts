import { describe, expect, it } from 'vitest';
import { MEAL_DAILY_VALUE_NOTE, mealDailyValuePercent } from './mealDailyValue.js';

describe('1일 영양성분 기준치', () => {
  it('포장 식품 영양정보 표와 같은 비율', () => {
    expect(mealDailyValuePercent('proteinG', 22)).toBe(40);
    expect(mealDailyValuePercent('sodiumMg', 2600)).toBe(130);
    expect(MEAL_DAILY_VALUE_NOTE).toContain('단백질 55g · 나트륨 2,000mg');
  });
});
