import { beforeEach, describe, expect, it } from 'vitest';
import type { FrequentMealItemType, MealExtraKindType, MealExtrasResultType } from '@repo/api-contract';
import { emptyMealItem, useMealDraftStore, type MealDraftItem } from '../stores/mealDraftStore.js';
import { asksMealExtras, mealDraftNoExtras, mealExtraQuestions } from './extras.js';

// 같이 먹은 것 묻기(웹·앱 공통) — 앱에는 테스트 러너가 없어 무엇을 묻고 '없음'이 어떻게 바뀌는지를 여기서 고정한다.

const chip = (name: string, over: Partial<FrequentMealItemType> = {}): FrequentMealItemType => ({
  name,
  foodId: `f-${name}`,
  dishType: null,
  mainIngredient: null,
  cuisine: null,
  isMain: false,
  portion: null,
  servings: null,
  portionSource: null,
  count: 0,
  lastEatenDate: null,
  from: 'default',
  ...over,
});
const extras = (known: MealExtraKindType[] = []): MealExtrasResultType => ({
  date: '2026-12-21',
  known,
  choices: {
    side: [chip('배추김치', { dishType: 'kimchi' }), chip('달걀후라이', { dishType: 'pancake' })],
    dairy: [chip('우유', { dishType: 'dairy', mainIngredient: 'dairy' })],
    fruit: [chip('귤', { mainIngredient: 'fruit' }), chip('사과', { dishType: 'other', mainIngredient: 'fruit' })],
  },
});
const item = (name: string, over: Partial<MealDraftItem> = {}): MealDraftItem => ({
  ...emptyMealItem(),
  clientId: name,
  name,
  ...over,
});
const NOW = new Date(2026, 11, 22, 19, 0);
const ask = (over: Partial<Parameters<typeof mealExtraQuestions>[0]> = {}) =>
  mealExtraQuestions({
    items: [item('미역국'), item('공기밥', { isMain: false })],
    noExtras: [],
    eatenDate: '2026-12-21',
    slot: 'lunch',
    now: NOW,
    extras: extras(),
    ...over,
  });

describe('mealExtraQuestions', () => {
  it('밥·국을 적은 지난날 끼니 — 반찬 한 줄, 그날 우유·과일 한 줄', () => {
    const [side, day, ...rest] = ask();
    expect(rest).toEqual([]);
    expect(side).toMatchObject({
      scope: 'meal',
      title: '같이 먹은 반찬이 있나요?',
      open: ['side'],
      noneLabel: '반찬 없음',
      none: false,
    });
    expect(side!.choices.map((c) => c.name)).toEqual(['배추김치', '달걀후라이']);
    expect(day).toMatchObject({
      scope: 'day',
      title: '이날 먹은 우유·과일이 있나요?',
      open: ['dairy', 'fruit'],
      noneLabel: '없음',
      none: false,
    });
    expect(day!.choices.map((c) => c.name)).toEqual(['우유', '귤', '사과']);
  });

  it('음식을 적기 전이나 칩을 받기 전에는 묻지 않는다', () => {
    expect(ask({ items: [emptyRow()] })).toEqual([]);
    expect(ask({ extras: undefined })).toEqual([]);
    const draft = { eatenDate: '2026-12-21', slot: 'lunch' as const, now: NOW };
    expect(asksMealExtras({ ...draft, items: [emptyRow()] })).toBe(false);
    expect(asksMealExtras({ ...draft, items: [item('짜장면', { dishType: 'noodle' })] })).toBe(true);
    // 오늘 점심의 면 요리 — 반찬도 하루 한 번도 물을 때가 아니라 칩을 받지 않는다.
    expect(asksMealExtras({ ...draft, eatenDate: '2026-12-22', items: [item('짜장면', { dishType: 'noodle' })] })).toBe(false);
  });

  it('오늘은 저녁부터 하루 한 번을 묻고, 면 요리에는 반찬을 묻지 않는다', () => {
    const today = { eatenDate: '2026-12-22' };
    expect(ask({ ...today, slot: 'lunch' }).map((q) => q.scope)).toEqual(['meal']);
    expect(ask({ ...today, slot: 'dinner' })[1]!.title).toBe('오늘 먹은 우유·과일이 있나요?');
    expect(ask({ items: [item('짜장면', { dishType: 'noodle' })] }).map((q) => q.scope)).toEqual(['day']);
  });

  it('그날 다른 기록으로 아는 것은 빼고, 다 알면 줄이 없다', () => {
    const [, day] = ask({ extras: extras(['dairy']) });
    expect(day).toMatchObject({ title: '이날 먹은 과일이 있나요?', open: ['fruit'], noneLabel: '없음' });
    expect(day!.choices.map((c) => c.name)).toEqual(['귤', '사과']);
    expect(ask({ extras: extras(['dairy', 'fruit']) }).map((q) => q.scope)).toEqual(['meal']);
  });

  it("칩으로 고르면 줄은 남고(더 고르게) '없음'은 남은 것만 묻는다", () => {
    const items = [item('미역국'), item('배추김치', { isMain: false, dishType: 'kimchi' }), item('우유', { isMain: false, dishType: 'dairy' })];
    const [side, day] = ask({ items });
    expect(side).toMatchObject({ open: [], noneLabel: null, none: false });
    expect(day).toMatchObject({ open: ['fruit'], noneLabel: '과일은 없음', none: false });
    expect(ask({ items, noExtras: ['fruit'] })[1]!.none).toBe(true);
    // 분류가 아직 없는 이름(목록에서 고르지 않고 친 '귤')도 칩과 같으면 고른 것이다.
    expect(ask({ items: [item('미역국'), item('귤')] })[1]).toMatchObject({ open: ['dairy'], noneLabel: '우유는 없음' });
  });

  it('칩에 없는 반찬·과일을 직접 적었으면 그 종류는 더 묻지 않는다', () => {
    const typed = [item('미역국'), item('오이소박이', { isMain: false, dishType: 'kimchi' }), item('한라봉', { isMain: false, mainIngredient: 'fruit' })];
    const questions = ask({ items: typed });
    expect(questions.map((q) => q.scope)).toEqual(['day']);
    expect(questions[0]).toMatchObject({ title: '이날 먹은 우유·유제품이 있나요?', open: ['dairy'] });
  });

  it("'없음'을 누르면 답한 것으로, 다시 누르면 풀린다 — 음식을 넣으면 저장할 답에서 빠진다", () => {
    const store = () => useMealDraftStore.getState();
    store().toggleNoExtras(['dairy', 'fruit']);
    store().toggleNoExtras(['side']);
    expect(store().noExtras).toEqual(['dairy', 'fruit', 'side']);
    expect(ask({ noExtras: store().noExtras }).every((q) => q.none)).toBe(true);
    store().toggleNoExtras(['side']);
    expect(store().noExtras).toEqual(['dairy', 'fruit']);
    // 하나만 답해 둔 상태에서 둘을 묻는 '없음'을 누르면 둘 다 답한 것이 된다.
    store().toggleNoExtras(['fruit']);
    store().toggleNoExtras(['dairy', 'fruit']);
    expect(store().noExtras).toEqual(['dairy', 'fruit']);

    store().toggleQuickItem(extras().choices.dairy[0]!);
    expect(mealDraftNoExtras(store())).toEqual(['fruit']);
    store().toggleQuickItem(extras().choices.dairy[0]!);
    expect(mealDraftNoExtras(store())).toEqual(['dairy', 'fruit']);
  });

  it('날짜를 옮기면 그날 우유·과일에 대한 답은 지우고 반찬은 남긴다', () => {
    const store = () => useMealDraftStore.getState();
    store().setField('eatenDate', '2026-12-21');
    store().toggleNoExtras(['side', 'dairy', 'fruit']);
    store().setField('eatenDate', '2026-12-21');
    expect(store().noExtras).toEqual(['side', 'dairy', 'fruit']);
    store().setField('eatenDate', '2026-12-20');
    expect(store().noExtras).toEqual(['side']);
  });

  beforeEach(() => {
    useMealDraftStore.getState().clear();
  });
});

function emptyRow(): MealDraftItem {
  return { ...emptyMealItem(), clientId: 'blank' };
}
