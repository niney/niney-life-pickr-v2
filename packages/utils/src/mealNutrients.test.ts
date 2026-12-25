import { describe, expect, it } from 'vitest';
import {
  MEAL_NUTRIENT_STATUS_LABEL,
  energyShareText,
  MEAL_NUTRIENT_STATUS_ORDER,
  formatNutrientAmount,
  isTentativeNutrientDisplay,
  mealNutrientDisplayStatus,
  mealNutrientProfileLabel,
  mealNutrientStatusText,
  nutrientBarWidth,
  parseMealBirthYear,
} from './mealNutrients.js';

describe('formatNutrientAmount', () => {
  it('크기에 따라 자릿수를 줄인다', () => {
    expect(formatNutrientAmount(3610.4)).toBe('3,610');
    expect(formatNutrientAmount(12.34)).toBe('12.3');
    expect(formatNutrientAmount(0.456)).toBe('0.46');
    expect(formatNutrientAmount(0)).toBe('0');
  });
});

describe('nutrientBarWidth', () => {
  it('기준 150% 에서 자르고, 모르면 0', () => {
    expect(nutrientBarWidth(null)).toBe(0);
    expect(nutrientBarWidth(75)).toBe(50);
    expect(nutrientBarWidth(300)).toBe(100);
  });
});

describe('parseMealBirthYear', () => {
  const now = new Date('2026-10-04T00:00:00Z');
  it('빈칸은 null, 1900~올해 네 자리는 숫자, 그 외는 형식 오류(undefined)', () => {
    expect(parseMealBirthYear('', now)).toBeNull();
    expect(parseMealBirthYear(' 1990 ', now)).toBe(1990);
    expect(parseMealBirthYear('19', now)).toBeUndefined();
    expect(parseMealBirthYear('1899', now)).toBeUndefined();
    expect(parseMealBirthYear('2027', now)).toBeUndefined();
  });
});

describe('mealNutrientProfileLabel', () => {
  it('사용자 기준이면 성별, 아니면 성인 기준', () => {
    expect(mealNutrientProfileLabel({ sex: 'female', ageGroup: '30-49', basis: 'user' })).toBe(
      '30-49세 여성 기준',
    );
    expect(mealNutrientProfileLabel({ sex: null, ageGroup: '30-49', basis: 'default' })).toBe(
      '30-49세 성인 기준',
    );
  });
});

describe('energyShareText', () => {
  it('정수 % — 한계를 넘었는데 반올림하면 한계와 같아 보일 때만 소수 첫째까지', () => {
    expect(energyShareText(0.073, 0.07)).toBe('7.3%');
    expect(energyShareText(0.304, 0.3)).toBe('30.4%');
    expect(energyShareText(0.082, 0.07)).toBe('8%');
    // 한계 아래면 그대로, 한계를 모르면 정수.
    expect(energyShareText(0.068, 0.07)).toBe('7%');
    expect(energyShareText(0.07, 0.07)).toBe('7%');
    expect(energyShareText(0.538)).toBe('54%');
    expect(energyShareText(0.073, null)).toBe('7%');
  });
});

describe('mealNutrientDisplayStatus', () => {
  it('부족·조금 부족이어도 양을 채우면 닿는 영양소(recordGap)는 양이 적어서 — 정렬은 진짜 부족·많음 다음', () => {
    expect(mealNutrientDisplayStatus({ status: 'low', recordGap: true })).toBe('recordGap');
    expect(mealNutrientDisplayStatus({ status: 'borderline', recordGap: true })).toBe('recordGap');
    expect(mealNutrientDisplayStatus({ status: 'low', recordGap: false })).toBe('low');
    // 옛 응답(필드 없음)·판정이 부족이 아니면 그대로.
    expect(mealNutrientDisplayStatus({ status: 'low' })).toBe('low');
    expect(mealNutrientDisplayStatus({ status: 'ok', recordGap: true })).toBe('ok');
    expect(MEAL_NUTRIENT_STATUS_LABEL.recordGap).toBe('양이 적어서');
    expect(MEAL_NUTRIENT_STATUS_ORDER.high).toBeLessThan(MEAL_NUTRIENT_STATUS_ORDER.recordGap);
    expect(MEAL_NUTRIENT_STATUS_ORDER.recordGap).toBeLessThan(MEAL_NUTRIENT_STATUS_ORDER.ok);
  });

  it("기록이 적어 단정하지 않는 부족(tentative)은 '기록상 부족' — 양 탓이면 '양이 적어서'가 먼저, 부족이 아니면 그대로", () => {
    expect(mealNutrientDisplayStatus({ status: 'low', recordGap: false, tentative: true })).toBe('lowTentative');
    expect(mealNutrientDisplayStatus({ status: 'low', recordGap: true, tentative: true })).toBe('recordGap');
    expect(mealNutrientDisplayStatus({ status: 'high', tentative: true })).toBe('high');
    expect(mealNutrientStatusText('lowTentative', 'rni')).toBe('기록상 부족');
    expect(MEAL_NUTRIENT_STATUS_ORDER.lowTentative).toBeLessThan(MEAL_NUTRIENT_STATUS_ORDER.recordGap);
  });

  it("판정 글자 — '이보다 적게'인 기준(나트륨)을 지킨 것은 충분이 아니라 기준 안", () => {
    expect(mealNutrientStatusText('ok', 'cdrr')).toBe('기준 안');
    expect(mealNutrientStatusText('ok', 'rni')).toBe('충분');
    expect(mealNutrientStatusText('high', 'cdrr')).toBe('많음');
    // 기준의 종류를 모르면 판정 글자 그대로.
    expect(mealNutrientStatusText('ok')).toBe('충분');
    expect(mealNutrientStatusText('recordGap', 'rni')).toBe('양이 적어서');
  });

  it("기록이 적어 단정하지 않는 나트륨 기준 안(okTentative)은 '기록상 기준 안' — 넘은 것·옛 응답은 그대로, 점선 배지", () => {
    expect(mealNutrientDisplayStatus({ status: 'ok', okTentative: true })).toBe('okTentative');
    expect(mealNutrientStatusText('okTentative', 'cdrr')).toBe('기록상 기준 안');
    expect(mealNutrientDisplayStatus({ status: 'high', okTentative: true })).toBe('high');
    expect(mealNutrientDisplayStatus({ status: 'ok', okTentative: false })).toBe('ok');
    expect(mealNutrientDisplayStatus({ status: 'ok' })).toBe('ok');
    // 정렬은 '기준 안' 바로 앞(확실히 지킨 것보다 먼저 본다).
    expect(MEAL_NUTRIENT_STATUS_ORDER.recordGap).toBeLessThan(MEAL_NUTRIENT_STATUS_ORDER.okTentative);
    expect(MEAL_NUTRIENT_STATUS_ORDER.okTentative).toBeLessThan(MEAL_NUTRIENT_STATUS_ORDER.ok);
    expect(['recordGap', 'lowTentative', 'okTentative'].every((k) => isTentativeNutrientDisplay(k as 'recordGap'))).toBe(true);
    expect(['low', 'high', 'ok', 'borderline', 'unknown'].some((k) => isTentativeNutrientDisplay(k as 'low'))).toBe(false);
  });
});
