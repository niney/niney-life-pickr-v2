import { describe, expect, it } from 'vitest';
import {
  isMealSkippableSlot,
  mealDaySkipState,
  mealDaysBefore,
  mealOpenSkipSlots,
  mealSkipsByDate,
  mealSlotsLabel,
} from './skips.js';

describe('mealDaySkipState', () => {
  it('한 끼만 적힌 날은 남은 끼니를 모두 표시해야 평균에 든다', () => {
    expect(mealDaySkipState(['lunch'], [], 1)).toEqual({
      skipped: [],
      missing: ['breakfast', 'dinner'],
      counted: false,
    });
    expect(mealDaySkipState(['lunch'], ['breakfast'], 1)).toEqual({
      skipped: ['breakfast'],
      missing: ['dinner'],
      counted: false,
    });
    expect(mealDaySkipState(['lunch'], ['breakfast', 'dinner'], 1)).toEqual({
      skipped: ['breakfast', 'dinner'],
      missing: [],
      counted: true,
    });
  });

  it('같은 끼니에 기록이 있으면 표시보다 기록이 이긴다', () => {
    expect(mealDaySkipState(['lunch', 'dinner'], ['dinner'], 2)).toEqual({
      skipped: [],
      missing: ['breakfast'],
      counted: true,
    });
  });

  it('기록이 없는 날은 모두 표시해도 평균에 넣지 않는다', () => {
    expect(mealDaySkipState([], ['breakfast', 'lunch', 'dinner'], 0).counted).toBe(false);
  });
});

describe('끼니·날짜 도우미', () => {
  it('표시한 끼니와 빈 끼니를 아침·점심·저녁 차례로 섞는다', () => {
    expect(mealOpenSkipSlots({ skipped: ['dinner'], missing: ['breakfast'] })).toEqual(['breakfast', 'dinner']);
  });

  it('간식·야식은 표시할 수 없다', () => {
    expect(isMealSkippableSlot('dinner')).toBe(true);
    expect(isMealSkippableSlot('snack')).toBe(false);
    expect(isMealSkippableSlot('late_night')).toBe(false);
  });

  it('달·해를 넘겨 날짜를 뺀다', () => {
    expect(mealDaysBefore('2026-03-01', 1)).toBe('2026-02-28');
    expect(mealDaysBefore('2026-01-05', 13)).toBe('2025-12-23');
  });

  it('날짜별로 묶고, 라벨은 같은 끼니를 한 번만 부른다', () => {
    const by = mealSkipsByDate([
      { date: '2026-12-21', slot: 'breakfast' },
      { date: '2026-12-21', slot: 'dinner' },
      { date: '2026-12-22', slot: 'lunch' },
    ]);
    expect(by.get('2026-12-21')).toEqual(['breakfast', 'dinner']);
    expect(by.get('2026-12-20')).toBeUndefined();
    expect(mealSlotsLabel(['lunch', 'lunch', 'dinner'])).toBe('점심·저녁');
  });
});
