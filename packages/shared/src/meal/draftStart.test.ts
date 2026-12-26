import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MealEntryType } from '@repo/api-contract';
import {
  emptyMealItem,
  mealDraftInitFromEntry,
  setMealDraftLocalFileAdapter,
  useMealDraftStore,
} from '../stores/mealDraftStore.js';
import {
  addQuickMealItem,
  isMealDraftChanged,
  isMealDraftLeftover,
  mealDefaultSlot,
  mealDraftNeedsFresh,
  mealDraftOpening,
  mealEatenAtFor,
  mealFirstEmptySlot,
  mealLeftoverText,
  mealPlaceOpening,
  mealQuickOpening,
  mealSlotTimeReached,
  mealUsualTimes,
  prepareMealEntry,
  startMealEntryDraft,
} from './draftStart.js';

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

// 2026-12-26 — 웹 입구(홈 끼니 칸·자주 먹은 음식·식당의 먹었어요·같은 메뉴로 새 기록 등)도 앱과 같은 판정을 값을 바꾸기 전에 내린다.
describe('prepareMealEntry — 웹 입구의 판정(값을 바꾸기 전에)', () => {
  const quick = {
    name: '제육볶음',
    foodId: 'f-jeyuk',
    dishType: 'stir_fry',
    mainIngredient: 'pork',
    cuisine: 'korean',
    isMain: true,
    portion: null,
    servings: null,
    portionSource: null,
    count: 3,
    lastEatenDate: '2026-12-20',
    from: 'history',
  } as const;
  const leftover = () => {
    startNew();
    store().addItem({ ...emptyMealItem(), name: '김치찌개' });
  };

  beforeEach(() => {
    setMealDraftLocalFileAdapter(null);
    store().clear();
  });

  it('이어 쓸 것이 없으면 새로(fresh) — draft 는 건드리지 않고 입력 화면이 연다', () => {
    const before = store().draftSessionId;
    const handoff = prepareMealEntry({ slot: 'dinner' });
    expect(handoff).toEqual({ ask: { slot: 'dinner' }, opening: 'fresh', sessionId: before });
    expect(store().eatenDate).toBe('');
  });

  it('끼니·날짜를 정해 왔는데 쓰다 둔 기록이 있으면 그 끼니로 바꿔 적지 않는다(예전엔 말없이 저녁으로 옮겼다)', () => {
    leftover();
    const handoff = prepareMealEntry({ slot: 'dinner', date: '2026-12-21' });
    expect(handoff.opening).toBe('leftover');
    expect([store().slot, store().eatenDate]).toEqual(['lunch', '2026-12-22']);
  });

  it('자주 먹은 음식·레시피는 쓰다 둔 기록에 얹고(added) 같은 draft 세대를 넘긴다', () => {
    leftover();
    const session = store().draftSessionId;
    const handoff = prepareMealEntry({ quick, slot: 'dinner' });
    expect(handoff).toMatchObject({ opening: 'added', sessionId: session });
    expect(store().items.map((item) => item.name)).toEqual(['김치찌개', '제육볶음']);
    // 끼니는 쓰던 것 그대로.
    expect(store().slot).toBe('lunch');
  });

  it("식당 — 식당 없는 기록엔 얹고, 다른 식당의 기록은 식당을 바꾸지 않는다(메뉴 연결이 풀리지 않게)", () => {
    leftover();
    expect(prepareMealEntry({ place: { placeId: 'p1', placeName: '미스터유' } }).opening).toBe('added');
    expect(store().placeName).toBe('미스터유');
    expect(prepareMealEntry({ place: { placeId: 'p2', placeName: '만감' } }).opening).toBe('other');
    expect([store().placeId, store().placeName]).toEqual(['p1', '미스터유']);
  });

  it('통째로 채운 기록(같은 메뉴로 새 기록·추천)은 쓰다 둔 것이 있으면 덮지 않는다(예전엔 말없이 지웠다)', () => {
    const init = { eatenDate: '2026-12-22', slot: 'dinner' as const, memo: '' };
    expect(prepareMealEntry({ init }).opening).toBe('fresh');
    leftover();
    expect(prepareMealEntry({ init }).opening).toBe('leftover');
    expect(store().items.map((item) => item.name)).toEqual(['김치찌개']);
  });
});

describe('새 기록의 기본 끼니·시각', () => {
  const at = (h: number, m = 0) => new Date(2026, 11, 26, h, m);
  const usual = mealUsualTimes({
    presets: [
      { slot: 'breakfast', time: '07:40', fromRecords: true, sampleCount: 9 },
      { slot: 'lunch', time: '12:40', fromRecords: true, sampleCount: 9 },
      { slot: 'dinner', time: '18:20', fromRecords: true, sampleCount: 9 },
    ],
  });

  it("오후 3시에 점심이 비어 있으면 '간식'이 아니라 점심, 밤 10시에 저녁이 비어 있으면 '야식'이 아니라 저녁", () => {
    expect(mealDefaultSlot(at(15), { filled: ['breakfast'] })).toBe('lunch');
    expect(mealDefaultSlot(at(22), { filled: ['breakfast', 'lunch'] })).toBe('dinner');
    // 그 끼니를 이미 적었거나 '안 먹음'이면 시계 구간 그대로.
    expect(mealDefaultSlot(at(15), { filled: ['lunch'] })).toBe('snack');
    expect(mealDefaultSlot(at(22), { filled: ['dinner'] })).toBe('late_night');
  });

  it('정할 근거가 없으면 지금처럼 — 오늘 무엇을 적었는지 모르거나, 평소 시각에서 한참 지났다', () => {
    expect(mealDefaultSlot(at(15))).toBe('snack');
    expect(mealDefaultSlot(at(23, 30), { filled: [] })).toBe('late_night');
    expect(mealDefaultSlot(at(4, 30), { filled: [] })).toBe('late_night');
    // 시계가 이미 비어 있는 아침·점심·저녁을 가리키면 그대로.
    expect(mealDefaultSlot(at(10, 30), { filled: [] })).toBe('breakfast');
  });

  it('내 평소 시각을 따른다 — 저녁을 늘 21:40 에 먹으면 23:30 도 저녁', () => {
    const late = mealUsualTimes({ presets: [{ slot: 'dinner', time: '21:40', fromRecords: true, sampleCount: 5 }] });
    expect(mealDefaultSlot(at(23, 30), { filled: [], usual: late })).toBe('dinner');
    expect(mealEatenAtFor('dinner', at(15), undefined, usual)).toEqual(at(18, 20));
  });

  // 2026-12-26 — 웹 홈 오늘 칸의 '안 먹음'이 아직 오지 않은 끼니(아침 9시의 저녁)에도 떴다.
  it("mealSlotTimeReached — 그 끼니의 평소 시각이 되어야(같은 분 포함) 지난 끼니다. 내 평소 시각이 없으면 일반값", () => {
    // 일반값 — 아침 08:00, 점심 12:30, 저녁 19:00.
    expect(mealSlotTimeReached('breakfast', at(9))).toBe(true);
    expect(mealSlotTimeReached('dinner', at(9))).toBe(false);
    expect(mealSlotTimeReached('lunch', at(12, 29))).toBe(false);
    expect(mealSlotTimeReached('lunch', at(12, 30))).toBe(true);
    expect(mealSlotTimeReached('dinner', at(19))).toBe(true);
    // 내 평소 시각 — 저녁 18:20 이면 18:30 은 지났고, 아침 07:40 이면 07:30 은 아직.
    expect(mealSlotTimeReached('dinner', at(18, 30), usual)).toBe(true);
    expect(mealSlotTimeReached('breakfast', at(7, 30), usual)).toBe(false);
    // 받은 평소 시각에 그 끼니가 없으면 일반값으로.
    expect(mealSlotTimeReached('dinner', at(18, 30), { lunch: '11:30' })).toBe(false);
    // 시각을 읽지 못하면 막지 않는다.
    expect(mealSlotTimeReached('dinner', at(9), { dinner: '저녁' })).toBe(true);
  });

  it('지난날에 더할 끼니는 그날 아직 빈 아침·점심·저녁 가운데 첫째', () => {
    expect(mealFirstEmptySlot(['lunch'])).toBe('breakfast');
    expect(mealFirstEmptySlot(['breakfast', 'lunch', 'snack'])).toBe('dinner');
    expect(mealFirstEmptySlot(['breakfast', 'lunch', 'dinner'])).toBeUndefined();
  });

  describe('startMealEntryDraft — 입력 화면이 새로 연다', () => {
    beforeEach(() => {
      setMealDraftLocalFileAdapter(null);
      store().clear();
      vi.useFakeTimers({ toFake: ['Date'] });
    });
    afterEach(() => {
      vi.useRealTimers();
    });
    const hhmm = () => {
      const d = new Date(store().eatenAt);
      return `${d.getHours()}:${d.getMinutes()}`;
    };

    it('끼니를 정해 왔으면 그 끼니의 평소 시각(지금 끼니면 지금), 빈 음식 줄 하나', () => {
      vi.setSystemTime(at(15, 10));
      startMealEntryDraft({ slot: 'dinner' }, { usual });
      expect([store().slot, store().eatenDate, hhmm()]).toEqual(['dinner', '2026-12-26', '18:20']);
      expect(store().items.map((item) => item.name)).toEqual(['']);
      startMealEntryDraft({ slot: 'snack' }, { usual });
      expect(hhmm()).toBe('15:10');
      // 다른 날이면 그날 그 끼니의 평소 시각.
      startMealEntryDraft({ slot: 'lunch', date: '2026-12-24' }, { usual });
      expect([store().eatenDate, hhmm()]).toEqual(['2026-12-24', '12:40']);
    });

    it("끼니를 정하지 않았으면 기본 끼니 — 오후 3시 점심은 평소 점심 시각, 평소 시각이 아직 안 왔으면 지금", () => {
      vi.setSystemTime(at(15, 10));
      startMealEntryDraft({}, { filled: ['breakfast'], usual });
      expect([store().slot, hhmm()]).toEqual(['lunch', '12:40']);
      startMealEntryDraft({}, { filled: ['breakfast', 'lunch'], usual });
      expect([store().slot, hhmm()]).toEqual(['snack', '15:10']);
      // 10:50 — 아침은 적었고, 평소 점심(11:30)이 한 시간 안이다. 앞으로 올 시각으로 적지 않는다.
      vi.setSystemTime(at(10, 50));
      startMealEntryDraft({}, { filled: ['breakfast'], usual: { lunch: '11:30' } });
      expect([store().slot, hhmm()]).toEqual(['lunch', '10:50']);
    });

    it('음식·식당을 들고 왔으면 채워서, 통째로 채운 기록은 그대로 — 끼니를 함께 주면 그 끼니·평소 시각으로 옮긴다', () => {
      vi.setSystemTime(at(15, 10));
      startMealEntryDraft({ quick: { ...quickItem, name: '라면' }, slot: 'snack' });
      expect(store().items.map((item) => item.name)).toEqual(['라면']);
      startMealEntryDraft({ place: { placeId: 'p1', placeName: '미스터유' } }, { filled: [], usual });
      expect([store().placeName, store().mealType, store().items.length]).toEqual(['미스터유', 'dining_out', 1]);
      const init = { eatenAt: at(15, 10).toISOString(), eatenDate: '2026-12-26', slot: 'snack' as const, memo: '', placeName: '숯토리' };
      startMealEntryDraft({ init });
      expect([store().slot, hhmm(), store().placeName]).toEqual(['snack', '15:10', '숯토리']);
      // 같은 메뉴로 새 기록 — 원래 끼니(점심)를 따른다.
      startMealEntryDraft({ init, slot: 'lunch' }, { usual });
      expect([store().slot, hhmm(), store().placeName]).toEqual(['lunch', '12:40', '숯토리']);
    });
  });
});

describe('입력 화면이 남은 draft 를 다룰 때(웹)', () => {
  beforeEach(() => {
    setMealDraftLocalFileAdapter(null);
    store().clear();
  });

  it('주소·+ 로 열 때 — 수정하던 것·비운 것·내용 없이 한참 둔 것은 새로, 방금 연 빈 기록과 쓴 내용은 잇는다', () => {
    expect(mealDraftNeedsFresh(store(), Date.now())).toBe(true);
    startNew();
    expect(mealDraftNeedsFresh(store(), justNow())).toBe(false);
    expect(mealDraftNeedsFresh(store(), later())).toBe(true);
    store().setField('memo', '쓰던 것');
    expect(mealDraftNeedsFresh(store(), later())).toBe(false);
    store().start({ entryId: 'e1', eatenDate: '2026-12-22', slot: 'lunch' });
    expect(mealDraftNeedsFresh(store(), justNow())).toBe(true);
  });

  it('쓰다 둔 새 기록 — 내용이나 식당이 있는 새 기록만(수정하던 것은 아니다)', () => {
    expect(isMealDraftLeftover(store())).toBe(false);
    startNew();
    expect(isMealDraftLeftover(store())).toBe(false);
    store().setPlace({ placeId: 'p1', placeName: '미스터유' });
    expect(isMealDraftLeftover(store())).toBe(true);
    store().start({ entryId: 'e1', eatenDate: '2026-12-22', slot: 'lunch', memo: '고치던 것' });
    expect(isMealDraftLeftover(store())).toBe(false);
  });

  it('알리는 말 — 언제의 어느 끼니인지, 들고 온 것을 어떻게 했는지', () => {
    const d = { eatenDate: '2026-12-25', slot: 'lunch' as const, placeName: '만감' };
    const today = '2026-12-26';
    expect(mealLeftoverText(d, 'fresh', {}, today)).toBeNull();
    expect(mealLeftoverText(d, 'handed', {}, today)).toBeNull();
    expect(mealLeftoverText(d, 'leftover', {}, today)).toBe('어제 점심 기록을 쓰다 둔 그대로 열었어요.');
    expect(mealLeftoverText(d, 'leftover', { slot: 'dinner' }, today)).toBe(
      '어제 점심 기록을 쓰다 둔 그대로 열었어요. 오늘 저녁은 새로 쓰기로 적어 주세요.',
    );
    expect(mealLeftoverText(d, 'added', { quick: { ...quickItem, name: '라면' } }, today)).toBe(
      '쓰다 둔 어제 점심 기록에 ‘라면’도 넣었어요.',
    );
    expect(mealLeftoverText(d, 'other', { place: { placeId: 'p1', placeName: '미스터유' } }, today)).toBe(
      '어제 점심 ‘만감’ 기록을 쓰다 둔 그대로 열었어요. ‘미스터유’에서 먹은 것은 새로 쓰기로 적어 주세요.',
    );
    expect(mealLeftoverText(d, 'leftover', { init: {} }, today)).toBe(
      '어제 점심 기록을 쓰다 둔 그대로 열었어요. 고른 메뉴는 새로 쓰기로 적어 주세요.',
    );
  });
});

const quickItem = {
  name: '김치찌개',
  foodId: null,
  dishType: null,
  mainIngredient: null,
  cuisine: null,
  isMain: true,
  portion: null,
  servings: null,
  portionSource: null,
  count: 0,
  lastEatenDate: null,
  from: 'default',
} as const;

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
