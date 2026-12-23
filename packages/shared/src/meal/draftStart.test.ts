import { beforeEach, describe, expect, it } from 'vitest';
import type { MealEntryType } from '@repo/api-contract';
import {
  emptyMealItem,
  mealDraftInitFromEntry,
  setMealDraftLocalFileAdapter,
  useMealDraftStore,
} from '../stores/mealDraftStore.js';
import { addQuickMealItem, isMealDraftChanged, mealDraftOpening, mealPlaceOpening, mealQuickOpening } from './draftStart.js';

const store = () => useMealDraftStore.getState();
const HOUR = 60 * 60_000;

const startNew = () =>
  store().start({ eatenAt: '2026-12-22T03:30:00.000Z', eatenDate: '2026-12-22', slot: 'lunch' });
const later = () => store().updatedAt + HOUR;
const justNow = () => store().updatedAt + 1_000;

describe('mealDraftOpening — 새 기록 화면을 열 때 남아 있는 draft', () => {
  beforeEach(() => {
    setMealDraftLocalFileAdapter(null);
    store().clear();
  });

  it('처음 열었거나 수정하던 draft 가 남아 있으면 새로 연다', () => {
    expect(mealDraftOpening(store(), Date.now())).toBe('fresh');
    store().start({ entryId: 'e1', eatenDate: '2026-12-22', slot: 'lunch', memo: '고치던 것' });
    expect(mealDraftOpening(store(), later())).toBe('fresh');
  });

  it('화면만 열었다 닫은 빈 draft 는 이어 쓰지 않는다 — 다음 날 어제 날짜로 저장되지 않게', () => {
    startNew();
    expect(mealDraftOpening(store(), later())).toBe('fresh');
    expect(mealDraftOpening(store(), justNow())).toBe('fresh');
    // 이름이 빈 줄은 쓴 것이 아니다.
    store().addItem(emptyMealItem());
    expect(mealDraftOpening(store(), later())).toBe('fresh');
  });

  it('쓴 내용이 있으면 쓰다 둔 기록으로 이어서 연다', () => {
    startNew();
    store().addItem({ ...emptyMealItem(), name: '김치찌개' });
    expect(mealDraftOpening(store(), later())).toBe('leftover');
  });

  it('식당만 골라 둔 것도 쓰다 둔 기록이다', () => {
    startNew();
    store().setPlace({ placeId: 'p1', placeName: '미스터유' });
    expect(mealDraftOpening(store(), later())).toBe('leftover');
  });

  it('방금 다른 화면이 채워 넘긴 draft 는 알리지 않는다', () => {
    startNew();
    store().addItem({ ...emptyMealItem(), name: '김치찌개' });
    expect(mealDraftOpening(store(), justNow())).toBe('handed');
  });

  it('끼니를 정해 들어왔으면(알림·홈 카드) 방금 쓰던 것도 다른 끼니에 쓰다 둔 것으로 알린다', () => {
    startNew();
    store().addItem({ ...emptyMealItem(), name: '김치찌개' });
    expect(mealDraftOpening(store(), justNow(), { slotAsked: true })).toBe('leftover');
    // 이어 쓸 것이 없으면 그 끼니로 새로 연다.
    startNew();
    expect(mealDraftOpening(store(), justNow(), { slotAsked: true })).toBe('fresh');
  });
});

describe("mealPlaceOpening — '여기서 먹었어요'로 새 기록을 열 때 남아 있는 draft", () => {
  const here = { placeId: 'p1', placeName: '미스터유' };

  beforeEach(() => {
    setMealDraftLocalFileAdapter(null);
    store().clear();
  });

  it('이어 쓸 내용이 없으면 이 식당으로 새로 연다 — 열었다 닫은 빈 기록·식당만 고른 기록·수정하던 것', () => {
    expect(mealPlaceOpening(store(), here)).toBe('fresh');
    startNew();
    store().addItem(emptyMealItem());
    expect(mealPlaceOpening(store(), here)).toBe('fresh');
    store().setPlace({ placeId: 'p2', placeName: '만감' });
    expect(mealPlaceOpening(store(), here)).toBe('fresh');
    store().start({ entryId: 'e1', eatenDate: '2026-12-22', slot: 'lunch', memo: '고치던 것' });
    expect(mealPlaceOpening(store(), here)).toBe('fresh');
  });

  it('쓰다 둔 기록에 식당이 없으면 식당만 얹는다', () => {
    startNew();
    store().addItem({ ...emptyMealItem(), name: '김치찌개' });
    expect(mealPlaceOpening(store(), here)).toBe('added');
  });

  it('이 식당에서 쓰던 기록은 잇고, 다른 식당(이름만 적은 곳 포함)의 기록은 건드리지 않는다', () => {
    startNew();
    store().addItem({ ...emptyMealItem(), name: '김치찌개' });
    store().setPlace(here);
    expect(mealPlaceOpening(store(), here)).toBe('same');
    store().setPlace({ placeId: 'p2', placeName: '만감' });
    expect(mealPlaceOpening(store(), here)).toBe('other');
    store().setPlace({ placeId: null, placeName: '회사 앞 백반집' });
    expect(mealPlaceOpening(store(), here)).toBe('other');
  });
});

describe('자주 먹은 음식으로 새 기록 열기', () => {
  const quick = {
    name: '김치찌개',
    foodId: null,
    dishType: null,
    mainIngredient: null,
    cuisine: null,
    isMain: true,
    portion: null,
    servings: null,
    portionSource: null,
    count: 3,
    lastEatenDate: '2026-12-20',
    from: 'history',
  } as const;

  beforeEach(() => {
    setMealDraftLocalFileAdapter(null);
    store().clear();
  });

  it('이어 쓸 것이 없으면 새로, 쓰던 것이 있으면(방금이어도) 얹고 알린다', () => {
    expect(mealQuickOpening(store(), Date.now())).toBe('fresh');
    startNew();
    expect(mealQuickOpening(store(), later())).toBe('fresh');
    store().addItem({ ...emptyMealItem(), name: '비빔밥' });
    expect(mealQuickOpening(store(), justNow())).toBe('added');
    expect(mealQuickOpening(store(), later())).toBe('added');
  });

  it('두 번 넣어도 한 줄이다 — 칩처럼 다시 눌러 빠지지 않는다', () => {
    startNew();
    addQuickMealItem(quick);
    addQuickMealItem(quick);
    expect(store().items.map((item) => item.name)).toEqual(['김치찌개']);
  });
});

describe('isMealDraftChanged — 고치던 기록에 저장하지 않은 내용이 있는지', () => {
  const entry = {
    id: 'e1',
    originRecommendationId: null,
    eatenAt: '2026-12-22T03:30:45.000Z',
    eatenDate: '2026-12-22',
    slot: 'lunch',
    mealType: null,
    placeId: null,
    placeName: null,
    memo: null,
    photos: [],
    noExtras: [],
    items: [],
  } as unknown as MealEntryType;

  beforeEach(() => {
    setMealDraftLocalFileAdapter(null);
    store().start(mealDraftInitFromEntry(entry));
  });

  it('그대로면 아니고, 고치면 맞고, 되돌리거나 비우면(저장·취소) 다시 아니다', () => {
    expect(isMealDraftChanged(store(), entry)).toBe(false);
    store().setField('memo', '친구와');
    expect(isMealDraftChanged(store(), entry)).toBe(true);
    store().setField('memo', '');
    expect(isMealDraftChanged(store(), entry)).toBe(false);
    store().setField('slot', 'dinner');
    expect(isMealDraftChanged(store(), entry)).toBe(true);
    store().clear();
    expect(isMealDraftChanged(store(), entry)).toBe(false);
  });
});
