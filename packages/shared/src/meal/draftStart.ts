import type {
  MealEntryType,
  MealExtraKindType,
  MealSlotType,
  MealTimePresetsResultType,
} from '@repo/api-contract';
import {
  MEAL_SLOT_DEFAULT_TIME,
  MEAL_SLOT_LABEL,
  guessMealSlot,
  mealDateLabel,
  parseTimeOfDay,
  toLocalDateKey,
} from '@repo/utils';
import {
  emptyMealItem,
  mealDraftInitFromEntry,
  mealItemNameKey,
  useMealDraftStore,
  type MealDraftInit,
  type MealDraftItem,
  type MealQuickItem,
  type MealDraftPhoto,
} from '../stores/mealDraftStore.js';
import { mealDraftNoExtras } from './extras.js';
import { recipePickOf } from './recipePick.js';

// 새 기록 시작 — 입력 화면 밖(식단 홈의 빈 끼니 칸·자주 먹은 음식·식당의 '먹었어요' 등)에서 끼니·음식을 정해 들고 들어간다.
// 2026-12-23: 웹(routes/meal)에서 옮겼다 — 앱 입력 화면이 '쓰다 둔 기록'과 '고친 내용' 판정을 같이 쓴다.
// 2026-12-26: 웹 입구도 앱과 같은 판정(mealDraftOpening·mealQuickOpening·mealPlaceOpening)을 값을 바꾸기 전에 내린다
// (prepareMealEntry). 예전엔 쓰다 둔 새 기록 위에 끼니·날짜·음식·식당을 말없이 얹어(얹은 탓에 '이어 쓰기' 알림도 안 떴다)
// 어제 기록에 오늘 음식이 섞였고, 다른 입구(같은 메뉴로 새 기록·추천)는 말없이 지웠다. 새로 여는 것은 입력 화면이
// 오늘 빈 끼니·평소 시각을 받아 한다(startMealEntryDraft).

/** 끼니별 평소 시각('HH:MM') — 서버 프리셋(내 기록의 중앙값, 표본이 모자라면 일반값). */
export type MealUsualTimes = Partial<Record<MealSlotType, string>>;

export const mealUsualTimes = (
  presets: MealTimePresetsResultType | null | undefined,
): MealUsualTimes | undefined =>
  presets ? Object.fromEntries(presets.presets.map((preset) => [preset.slot, preset.time])) : undefined;

// 지금 끼니면 지금 시각, 다른 끼니면 그 끼니의 보통 시각(저녁 칸을 오후 3시에 눌러도 19:00 으로). 다른 날(홈의 어제 빈 끼니)이면
// 그 날 그 끼니의 보통 시각. usual 을 주면 일반값 대신 내 평소 시각을 쓴다(웹 — 앱은 일반값 그대로).
export const mealEatenAtFor = (slot: MealSlotType, now: Date, date?: string, usual?: MealUsualTimes): Date => {
  const sameDay = !date || date === toLocalDateKey(now);
  if (sameDay && slot === guessMealSlot(now)) return now;
  let at = new Date(now);
  if (!sameDay) {
    const [y = 1970, m = 1, d = 1] = date.split('-').map(Number);
    at = new Date(y, m - 1, d, 12, 0, 0, 0);
  }
  const minutes = parseTimeOfDay(usual?.[slot] ?? MEAL_SLOT_DEFAULT_TIME[slot]);
  if (minutes === null) return at;
  at.setHours(Math.floor(minutes / 60), minutes % 60, 0, 0);
  return at;
};

/**
 * 오늘 그 끼니의 평소 시각이 되었는가(같은 분이면 된 것) — 아직 오지 않은 끼니(아침 9시의 저녁)에 '안 먹음'을 묻지 않는다(웹 홈 오늘
 * 칸). 평소 시각은 내 것(usual), 없으면 일반값. 시각을 읽지 못하면 막지 않는다.
 */
export const mealSlotTimeReached = (slot: MealSlotType, now: Date, usual?: MealUsualTimes): boolean => {
  const at = parseTimeOfDay(usual?.[slot] ?? MEAL_SLOT_DEFAULT_TIME[slot]);
  return at === null || at <= now.getHours() * 60 + now.getMinutes();
};

const MAIN_SLOTS = ['breakfast', 'lunch', 'dinner'] as const satisfies readonly MealSlotType[];
// 평소 시각에서 이만큼 지났어도 그 끼니를 적는 것으로 본다 — 오후 3시의 늦은 점심, 밤 10시의 늦은 저녁(19시 기준 3시간).
const LATE_MEAL_MIN = 180;
// 평소 시각보다 이만큼 이르면 그 끼니로 본다 — 이른 점심·저녁.
const EARLY_MEAL_MIN = 60;

/**
 * 끼니를 정하지 않고 연 새 기록('+')의 기본 끼니 — 시계 구간만 보면 오후 3시 점심이 '간식', 밤 10시 저녁이 '야식'이 됐다.
 * 시계가 아침·점심·저녁을 가리키고 그 끼니가 오늘 비어 있으면 그대로. 아니면 오늘 비어 있는 아침·점심·저녁 가운데 평소 시각이
 * 지금의 1시간 뒤 ~ 3시간 전에 드는 가장 늦은 끼니. 그런 끼니가 없거나 오늘 무엇을 적었는지 모르면(filled 없음) 시계 구간.
 */
export const mealDefaultSlot = (
  now: Date,
  opts: {
    /** 오늘 기록했거나 '안 먹음'으로 표시한 끼니. */
    filled?: readonly MealSlotType[];
    usual?: MealUsualTimes;
  } = {},
): MealSlotType => {
  const clock = guessMealSlot(now);
  const { filled, usual } = opts;
  if (!filled) return clock;
  if ((MAIN_SLOTS as readonly MealSlotType[]).includes(clock) && !filled.includes(clock)) return clock;
  const minutes = now.getHours() * 60 + now.getMinutes();
  let best: MealSlotType | null = null;
  let bestAt = -1;
  for (const slot of MAIN_SLOTS) {
    if (filled.includes(slot)) continue;
    const at = parseTimeOfDay(usual?.[slot] ?? MEAL_SLOT_DEFAULT_TIME[slot]);
    if (at === null) continue;
    const late = minutes - at;
    if (late > LATE_MEAL_MIN || late < -EARLY_MEAL_MIN) continue;
    if (at > bestAt) {
      best = slot;
      bestAt = at;
    }
  }
  return best ?? clock;
};

/** 그날 아직 빈 아침·점심·저녁 가운데 첫째(지난날에 기록을 더할 때의 끼니) — 셋 다 찼으면 undefined. */
export const mealFirstEmptySlot = (filled: readonly MealSlotType[]): MealSlotType | undefined =>
  MAIN_SLOTS.find((slot) => !filled.includes(slot));

/** 자주 먹은 음식을 draft 에 넣는다 — 같은 음식이 이미 있으면 그대로 둔다(칩과 달리 다시 눌러도 빠지지 않는다). */
export const addQuickMealItem = (quick: MealQuickItem): void => {
  const store = useMealDraftStore.getState();
  const key = mealItemNameKey(quick.name);
  const existing = store.items.find((item) => mealItemNameKey(item.name) === key);
  if (!existing) store.toggleQuickItem(quick);
  // 이미 넣어 둔 레시피 음식이면 줄은 그대로 두고 방금 고른 재료만 옮긴다.
  else if (quick.recipe && existing.foodId === quick.foodId) store.updateItem(existing.clientId, { recipe: recipePickOf(quick.recipe) });
};

type MealDraftSnapshot = ReturnType<typeof useMealDraftStore.getState>;

const hasDraftContent = (d: MealDraftSnapshot): boolean =>
  d.items.some((item) => item.name.trim().length > 0) ||
  d.photos.length > 0 ||
  d.pendingPhotos.length > 0 ||
  d.memo.trim().length > 0;

// 방금 다른 화면이 채워 넘긴 draft 와 쓰다 둔 draft 를 가르는 시간 — 넘겨 주는 쪽은 누르는 순간 채운다.
const STALE_DRAFT_MS = 30_000;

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

/** 쓰다 둔 새 기록이 남아 있는가(내용이나 식당이 있다) — 다른 기록을 고치러 들어가면 덮이니 먼저 묻는다(웹 수정 화면). */
export const isMealDraftLeftover = (d: MealDraftSnapshot): boolean =>
  mealDraftOpening(d, 0, { slotAsked: true }) === 'leftover';

// ── 웹 입구 ──────────────────────────────────────────────────────────────────

/** 새 기록을 여는 입구가 들고 오는 것 — 모두 선택. */
export interface MealEntryAsk {
  /** 끼니를 정해 들어왔다(홈 끼니 칸·어제 빈 끼니·빠진 날·자주 먹은 음식). */
  slot?: MealSlotType;
  /** 그날로('YYYY-MM-DD' — 어제 빈 끼니·빠진 날·달력의 이 날 기록하기). 없으면 오늘. */
  date?: string;
  /** 이 음식을 넣어(자주 먹은 음식·건강식단 레시피). */
  quick?: MealQuickItem;
  /** 이 식당으로(식당 상세의 '먹었어요'). */
  place?: { placeId: string; placeName: string };
  /** 통째로 채운 새 기록(같은 메뉴로 새 기록·추천의 먹은 메뉴). slot 을 함께 주면 그 끼니·평소 시각으로 옮긴다. */
  init?: MealDraftInit;
}

export type MealEntryOpening = MealDraftOpening | MealQuickOpening | MealPlaceOpening;

/** 입구가 입력 화면에 넘기는 것 — 무엇을 들고 왔고, 남은 draft 를 어떻게 판정했는지(그 draft 세대와 함께). */
export interface MealEntryHandoff {
  ask: MealEntryAsk;
  opening: MealEntryOpening;
  /** 판정한(얹은 뒤의) draft 세대 — 입력 화면은 이 draft 가 그대로일 때만 판정대로 연다·알린다. */
  sessionId: string;
}

/** 입구별 판정 — 앱 입력 화면(MealEntryEditor)과 같은 규칙. 통째로 채운 기록은 쓰다 둔 것이 있으면 덮지 않는다. */
export const mealEntryOpening = (d: MealDraftSnapshot, ask: MealEntryAsk, now: number): MealEntryOpening => {
  if (ask.place) return mealPlaceOpening(d, ask.place);
  if (ask.quick) return mealQuickOpening(d, now);
  return mealDraftOpening(d, now, {
    slotAsked: ask.slot !== undefined || ask.date !== undefined || ask.init !== undefined,
  });
};

/**
 * 웹 입구 — 남은 draft 를 값을 바꾸기 전에 판정하고, 쓰다 둔 기록에 얹을 수 있는 것(음식·식당)만 지금 얹는다. 새로 여는 것
 * (fresh)은 입력 화면이 오늘 빈 끼니·평소 시각을 받아 한다(startMealEntryDraft). 돌려준 값을 입력 화면에 넘긴다.
 */
export const prepareMealEntry = (ask: MealEntryAsk = {}, now: number = Date.now()): MealEntryHandoff => {
  const draft = useMealDraftStore.getState();
  const opening = mealEntryOpening(draft, ask, now);
  if (opening === 'added') {
    if (ask.place) draft.setPlace(ask.place);
    else if (ask.quick) addQuickMealItem(ask.quick);
  }
  return { ask, opening, sessionId: useMealDraftStore.getState().draftSessionId };
};

/** 새로 열 때 기본값을 정하는 재료 — 없으면 시계 구간·일반 시각. */
export interface MealDraftDefaults {
  now?: Date;
  /** 오늘 기록했거나 '안 먹음'으로 표시한 끼니 — 모르면 비워 둔다. */
  filled?: readonly MealSlotType[];
  usual?: MealUsualTimes;
}

/**
 * 입구가 들고 온 것으로 새 draft 를 연다(이어 쓸 것이 없을 때·'새로 쓰기'). 끼니를 정해 왔으면 그 끼니의 평소 시각(지금 끼니면
 * 지금), 아니면 기본 끼니(mealDefaultSlot)로 — 다른 끼니로 골랐는데 그 평소 시각이 아직 오지 않았으면 지금으로(적는 것은 먹은
 * 뒤다). 음식을 들고 오지 않았으면 빈 음식 줄 하나를 둔다.
 */
export const startMealEntryDraft = (ask: MealEntryAsk = {}, ctx: MealDraftDefaults = {}): void => {
  const now = ctx.now ?? new Date();
  const store = useMealDraftStore.getState();
  if (ask.init) {
    // 같은 메뉴로 새 기록은 원래 끼니를 따른다(시계 구간으로 정하면 오후에 적은 점심이 간식이 됐다).
    const at = ask.slot ? mealEatenAtFor(ask.slot, now, ask.date, ctx.usual) : null;
    store.start(
      at && ask.slot
        ? { ...ask.init, slot: ask.slot, eatenAt: at.toISOString(), eatenDate: toLocalDateKey(at) }
        : ask.init,
    );
    return;
  }
  const otherDay = ask.date !== undefined && ask.date !== toLocalDateKey(now);
  const slot = ask.slot ?? (otherDay ? guessMealSlot(now) : mealDefaultSlot(now, ctx));
  let at = mealEatenAtFor(slot, now, ask.date, ctx.usual);
  if (ask.slot === undefined && !otherDay && at > now) at = now;
  store.start({ eatenAt: at.toISOString(), eatenDate: toLocalDateKey(at), slot });
  if (ask.place) useMealDraftStore.getState().setPlace(ask.place);
  if (ask.quick) addQuickMealItem(ask.quick);
  else useMealDraftStore.getState().addItem(emptyMealItem());
};

/**
 * 입구를 거치지 않고(주소·'+') 새 기록 화면을 열 때 새로 열어야 하는가(웹) — 이어 쓸 새 기록이 없거나(처음·수정하던 것), 내용 없이
 * 한참 둔 것(점심에 열었다 닫은 빈 기록을 저녁에 이으면 끼니·시각이 점심 그대로다). 방금 연 빈 기록은 잇는다 — 화면 폭이 바뀌어
 * 다시 그릴 때 고른 끼니·시각을 잃지 않게.
 */
export const mealDraftNeedsFresh = (d: MealDraftSnapshot, now: number): boolean =>
  d.entryId !== null ||
  d.eatenDate === '' ||
  (mealDraftOpening(d, now) === 'fresh' && now - d.updatedAt > STALE_DRAFT_MS);

/**
 * 이어서 연 기록을 알리는 말(웹 — 앱 MealEntryEditor 와 같은 말) — 언제의 어느 끼니인지('어제 점심'), 입구가 들고 온 것을 어떻게
 * 했는지까지. 알릴 것이 없는 열림(새로·방금 넘겨받음)이면 null.
 */
export const mealLeftoverText = (
  d: { eatenDate: string; slot: MealSlotType; placeName: string | null },
  opening: MealEntryOpening,
  ask: MealEntryAsk,
  today: string,
): string | null => {
  if (opening === 'fresh' || opening === 'handed') return null;
  const when = `${mealDateLabel(d.eatenDate, today)} ${MEAL_SLOT_LABEL[d.slot]}`;
  if (opening === 'added') {
    return ask.quick
      ? `쓰다 둔 ${when} 기록에 ‘${ask.quick.name}’도 넣었어요.`
      : `쓰다 둔 ${when} 기록에 이 식당을 넣었어요.`;
  }
  if (opening === 'other') {
    return `${when} ‘${d.placeName}’ 기록을 쓰다 둔 그대로 열었어요. ‘${ask.place?.placeName}’에서 먹은 것은 새로 쓰기로 적어 주세요.`;
  }
  const kept = `${when} 기록을 쓰다 둔 그대로 열었어요.`;
  if (ask.init) return `${kept} 고른 메뉴는 새로 쓰기로 적어 주세요.`;
  // 끼니를 정해 왔는데 다른 끼니·다른 날의 기록이 남아 있었다 — 그 끼니는 새로 써야 한다고 말한다.
  if (ask.slot && (ask.slot !== d.slot || (ask.date ?? today) !== d.eatenDate)) {
    return `${kept} ${mealDateLabel(ask.date ?? today, today)} ${MEAL_SLOT_LABEL[ask.slot]}은 새로 쓰기로 적어 주세요.`;
  }
  return kept;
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
