import type {
  FrequentMealItemType,
  MealEntryType,
  MealExtraKindType,
  MealSlotType,
} from '@repo/api-contract';
import { MEAL_SLOT_DEFAULT_TIME, guessMealSlot, parseTimeOfDay, toLocalDateKey } from '@repo/utils';
import {
  emptyMealItem,
  mealDraftInitFromEntry,
  mealItemNameKey,
  useMealDraftStore,
  type MealDraftItem,
  type MealDraftPhoto,
} from '../stores/mealDraftStore.js';
import { mealDraftNoExtras } from './extras.js';

// 새 기록 시작 — 입력 화면 밖(식단 홈의 빈 끼니 칸·자주 먹은 음식)에서 끼니·음식을 정해 들고 들어간다.
// 입력 화면이 이 draft 를 그대로 이어 쓴다(쓰다 만 새 기록이 있으면 그 위에 얹는다 — 입력 화면과 같은 규칙).
// 2026-12-23: 웹(routes/meal)에서 옮겼다 — 앱 입력 화면이 '쓰다 둔 기록'과 '고친 내용' 판정을 같이 쓴다.

// 지금 끼니면 지금 시각, 다른 끼니면 그 끼니의 보통 시각(저녁 칸을 오후 3시에 눌러도 19:00 으로). 다른 날(홈의 어제 빈 끼니)이면
// 그 날 그 끼니의 보통 시각.
export const mealEatenAtFor = (slot: MealSlotType, now: Date, date?: string): Date => {
  const sameDay = !date || date === toLocalDateKey(now);
  if (sameDay && slot === guessMealSlot(now)) return now;
  let at = new Date(now);
  if (!sameDay) {
    const [y = 1970, m = 1, d = 1] = date.split('-').map(Number);
    at = new Date(y, m - 1, d, 12, 0, 0, 0);
  }
  const minutes = parseTimeOfDay(MEAL_SLOT_DEFAULT_TIME[slot]);
  if (minutes === null) return at;
  at.setHours(Math.floor(minutes / 60), minutes % 60, 0, 0);
  return at;
};

/** 자주 먹은 음식을 draft 에 넣는다 — 같은 음식이 이미 있으면 그대로 둔다(칩과 달리 다시 눌러도 빠지지 않는다). */
export const addQuickMealItem = (quick: FrequentMealItemType): void => {
  const store = useMealDraftStore.getState();
  const key = mealItemNameKey(quick.name);
  if (!store.items.some((item) => mealItemNameKey(item.name) === key)) store.toggleQuickItem(quick);
};

/** 새 기록 draft 를 준비한다 — 끼니(선택)·음식(선택)·날짜(선택, 'YYYY-MM-DD' — 없으면 오늘). 이동은 호출하는 쪽이 한다. */
export const prepareMealEntry = (
  opts: { slot?: MealSlotType; quick?: FrequentMealItemType; date?: string } = {},
): void => {
  const store = useMealDraftStore.getState();
  const inProgress = store.entryId === null && store.eatenDate !== '';
  const now = new Date();
  if (!inProgress) {
    const slot = opts.slot ?? guessMealSlot(now);
    const at = mealEatenAtFor(slot, now, opts.date);
    store.start({ eatenAt: at.toISOString(), eatenDate: toLocalDateKey(at), slot });
    if (!opts.quick) useMealDraftStore.getState().addItem(emptyMealItem());
  } else {
    if (opts.slot && store.slot !== opts.slot) store.setField('slot', opts.slot);
    // 쓰다 둔 새 기록이 다른 날이면 고른 날로 옮긴다(끼니를 옮기는 것과 같은 규칙).
    if (opts.date && store.eatenDate !== opts.date) {
      const at = mealEatenAtFor(opts.slot ?? store.slot, now, opts.date);
      store.setField('eatenAt', at.toISOString());
      store.setField('eatenDate', opts.date);
    }
  }
  if (opts.quick) addQuickMealItem(opts.quick);
};

/** 지금 시각의 빈 새 기록으로 연다(빈 음식 줄 하나). */
export const startFreshMealDraft = (now: Date): void => {
  useMealDraftStore
    .getState()
    .start({
      eatenAt: now.toISOString(),
      eatenDate: toLocalDateKey(now),
      slot: guessMealSlot(now),
    });
  useMealDraftStore.getState().addItem(emptyMealItem());
};

type MealDraftSnapshot = ReturnType<typeof useMealDraftStore.getState>;

const hasDraftContent = (d: MealDraftSnapshot): boolean =>
  d.items.some((item) => item.name.trim().length > 0) ||
  d.photos.length > 0 ||
  d.pendingPhotos.length > 0 ||
  d.memo.trim().length > 0;

// 방금 다른 화면이 채워 넘긴 draft 와 쓰다 둔 draft 를 가르는 시간 — 넘겨 주는 쪽은 누르는 순간 채운다.
const STALE_DRAFT_MS = 30_000;

/** 한참 전에 쓰다 둔 새 기록인가 — 새 기록을 열 때 '이어서 열었다'고 알릴지. */
export const isMealDraftStale = (d: MealDraftSnapshot, now: number): boolean =>
  d.entryId === null &&
  d.eatenDate !== '' &&
  now - d.updatedAt > STALE_DRAFT_MS &&
  hasDraftContent(d);

/**
 * 새 기록 화면을 열 때 남아 있는 draft 를 어떻게 할지(앱).
 * - fresh: 이어 쓸 것이 없다(비었거나 수정하던 것) — 지금 시각으로 새로 연다.
 * - handed: 방금 다른 화면이 채워 넘겼다(먹은 메뉴 기록·같은 메뉴로 새 기록) — 그대로 쓴다.
 * - leftover: 쓰다 둔 기록이다 — 그대로 열되 알리고, 새로 쓸 길을 준다.
 */
export type MealDraftOpening = 'fresh' | 'handed' | 'leftover';

/**
 * 앱의 draft 는 앱을 껐다 켜도 남는다. 그래서 화면만 열었다 닫은 빈 draft 를 이어 쓰면 다음 날 연 새 기록이 어제 날짜로
 * 저장된다 — 이어 쓸 내용(음식·사진·메모·식당)이 있을 때만 잇는다. 끼니를 정해 들어왔으면(식사 알림·오늘 식단 카드) 남은 내용은
 * 넘겨받은 것이 아니라 다른 끼니에 쓰다 둔 것이다. 그 끼니로 바꿔 적지 않고 쓰다 둔 것이라고 알린다.
 */
export const mealDraftOpening = (
  d: MealDraftSnapshot,
  now: number,
  opts: { slotAsked?: boolean } = {},
): MealDraftOpening => {
  if (d.entryId !== null || d.eatenDate === '') return 'fresh';
  if (!hasDraftContent(d) && d.placeName === null) return 'fresh';
  return opts.slotAsked || now - d.updatedAt > STALE_DRAFT_MS ? 'leftover' : 'handed';
};

/**
 * 자주 먹은 음식을 눌러 새 기록 화면을 열 때(앱 식단 홈) 남아 있는 draft 를 어떻게 할지 — 이어 쓸 것이 없으면 새 기록에 그 음식을
 * 넣고(fresh), 쓰다 둔 것이 있으면 그 위에 얹고 알린다(added). 앱의 draft 는 며칠 뒤에도 남아 있어, 말없이 얹으면 어제 기록에
 * 오늘 음식이 섞인다.
 */
export type MealQuickOpening = 'fresh' | 'added';

export const mealQuickOpening = (d: MealDraftSnapshot, now: number): MealQuickOpening =>
  mealDraftOpening(d, now) === 'fresh' ? 'fresh' : 'added';

/**
 * 식당을 정해 새 기록 화면을 열 때(앱 맛집 상세의 '여기서 먹었어요') 남아 있는 draft 를 어떻게 할지.
 * - fresh: 이어 쓸 내용이 없다 — 지금 시각의 새 기록에 이 식당을 채운다. 식당만 골라 둔 것도 내용이 아니다(방금 다른 식당에서
 *   눌렀다가 되돌아 나온 자리다).
 * - added: 쓰다 둔 기록에 식당이 아직 없다 — 그 위에 식당만 얹고 알린다(사진부터 넣고 식당을 찾으러 온 길).
 * - same: 이 식당에서 쓰다 둔 기록이다 — 그대로 잇고 알린다.
 * - other: 다른 식당에서 쓰다 둔 기록이다 — 식당을 바꾸면 그 집 메뉴 연결까지 풀리니 건드리지 않고, 새로 쓸 길을 준다.
 */
export type MealPlaceOpening = 'fresh' | 'added' | 'same' | 'other';

export const mealPlaceOpening = (
  d: MealDraftSnapshot,
  place: { placeId: string; placeName: string },
): MealPlaceOpening => {
  if (d.entryId !== null || d.eatenDate === '' || !hasDraftContent(d)) return 'fresh';
  if (d.placeName === null) return 'added';
  return d.placeId === place.placeId ? 'same' : 'other';
};

interface DraftFields {
  eatenAt?: string;
  eatenDate?: string;
  slot?: MealSlotType;
  mealType?: string | null;
  placeId?: string | null;
  placeName?: string | null;
  memo?: string;
  photos?: MealDraftPhoto[];
  items?: MealDraftItem[];
  noExtras?: MealExtraKindType[];
}

// 저장에 실리는 값만 — 분 단위 시각(시각 입력은 초를 0 으로 맞춘다), 이름 있는 음식의 이름·연결·양·주식 여부.
const signature = (d: DraftFields): string =>
  JSON.stringify([
    d.eatenDate ?? '',
    d.eatenAt ? Math.floor(new Date(d.eatenAt).getTime() / 60_000) : null,
    d.slot ?? null,
    d.mealType ?? null,
    d.placeId ?? null,
    d.placeName ?? null,
    (d.memo ?? '').trim(),
    (d.photos ?? []).map((photo) => photo.token),
    (d.items ?? [])
      .filter((item) => item.name.trim().length > 0)
      .map((item) => [
        item.name.trim(),
        item.foodId,
        item.portion,
        item.servings ?? null,
        item.isMain,
      ]),
    // '같이 먹은 것'의 '없음' — 저장에 실리는 답만(누른 차례는 상관없다).
    mealDraftNoExtras({ items: d.items ?? [], noExtras: d.noExtras ?? [] }),
  ]);

/** 고치던 기록에 저장하지 않은 내용이 있는가(서버 기록과 비교). */
export const isMealDraftChanged = (d: MealDraftSnapshot, entry: MealEntryType): boolean => {
  if (d.entryId !== entry.id) return false;
  if (d.pendingPhotos.length > 0) return true;
  return signature(d) !== signature(mealDraftInitFromEntry(entry) as DraftFields);
};
