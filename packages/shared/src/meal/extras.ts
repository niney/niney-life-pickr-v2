import type {
  FrequentMealItemType,
  MealExtraKindType,
  MealExtrasResultType,
  MealSlotType,
} from '@repo/api-contract';
import {
  MEAL_DAY_EXTRA_KINDS,
  asksDayExtras,
  asksMealSides,
  mealExtraKindOf,
  mealNoExtras,
  toLocalDateKey,
} from '@repo/utils';
import { mealItemNameKey, type MealDraftItem } from '../stores/mealDraftStore.js';

// 같이 먹은 것 묻기(웹·앱 공통, 2026-12-22) — 기록을 저장하기 전에 반찬(밥·국·찌개를 손으로 적은 끼니마다)과 우유·과일(하루에 한 번)을
// 한 줄씩 묻는다. 칩을 누르면 곁들임으로 들어가고, 안 먹었으면 '없음'을 누른다. 답하지 않아도 저장된다. 무엇을 언제 묻는지는 @repo/utils
// mealExtras, 화면은 플랫폼마다 따로.

export interface MealExtraQuestion {
  /** meal 이 끼니의 반찬, day 그날 우유·과일. */
  scope: 'meal' | 'day';
  title: string;
  choices: FrequentMealItemType[];
  /** 아직 음식이 없는 종류 — '없음'을 누르면 이 종류에 답한 것이 된다. */
  open: MealExtraKindType[];
  /** '없음' 단추 글자 — 다 먹었으면(open 이 비면) null. */
  noneLabel: string | null;
  /** '없음'이라고 답해 두었다. */
  none: boolean;
}

/** 물음 아래 안내 — 답하면 무엇이 좋은지, 안 해도 되는지. */
export const MEAL_EXTRAS_HINT =
  '‘없음’까지 눌러 두면 영양 탭이 안 적은 것과 안 먹은 것을 구분해요. 그냥 저장해도 돼요.';

/** 저장할 '없음' 답 — 그 종류의 음식을 넣었으면 풀린다(서버도 같은 규칙으로 다시 본다). */
export const mealDraftNoExtras = (draft: {
  items: readonly MealDraftItem[];
  noExtras: readonly MealExtraKindType[];
}): MealExtraKindType[] => mealNoExtras(draft.noExtras, draft.items.filter((it) => it.name.trim().length > 0));

/** 지금 기록에서 물을 것이 있는가 — 칩을 받으러 갈지. 음식을 하나라도 적은 뒤에 묻는다. */
export const asksMealExtras = (draft: {
  items: readonly MealDraftItem[];
  eatenDate: string;
  slot: MealSlotType;
  now: Date;
}): boolean => {
  const named = draft.items.filter((it) => it.name.trim().length > 0);
  return (
    named.length > 0 &&
    (asksMealSides(named) || asksDayExtras({ date: draft.eatenDate, slot: draft.slot, now: draft.now }))
  );
};

/** 지금 기록에서 물을 것 — 반찬 한 줄, 우유·과일 한 줄. 칩에 없는 것을 직접 적었으면 그 종류는 더 묻지 않는다. */
export const mealExtraQuestions = (input: {
  items: readonly MealDraftItem[];
  noExtras: readonly MealExtraKindType[];
  eatenDate: string;
  slot: MealSlotType;
  now: Date;
  extras: MealExtrasResultType | undefined;
}): MealExtraQuestion[] => {
  const { extras, eatenDate, slot, now } = input;
  const items = input.items.filter((it) => it.name.trim().length > 0);
  if (!extras || items.length === 0) return [];

  const chipNames = (kind: MealExtraKindType): Set<string> =>
    new Set(extras.choices[kind].map((c) => mealItemNameKey(c.name)));
  const stateOf = (kind: MealExtraKindType): { has: boolean; typed: boolean } => {
    const chips = chipNames(kind);
    const own = items.filter((it) => chips.has(mealItemNameKey(it.name)) || mealExtraKindOf(it) === kind);
    return { has: own.length > 0, typed: own.some((it) => !chips.has(mealItemNameKey(it.name))) };
  };
  const answered = (kinds: readonly MealExtraKindType[]): boolean =>
    kinds.length > 0 && kinds.every((kind) => input.noExtras.includes(kind));

  const out: MealExtraQuestion[] = [];
  const side = stateOf('side');
  if (asksMealSides(items) && !side.typed && extras.choices.side.length > 0) {
    const open: MealExtraKindType[] = side.has ? [] : ['side'];
    out.push({
      scope: 'meal',
      title: '같이 먹은 반찬이 있나요?',
      choices: extras.choices.side,
      open,
      noneLabel: open.length > 0 ? '반찬 없음' : null,
      none: answered(open),
    });
  }

  if (asksDayExtras({ date: eatenDate, slot, now })) {
    const kinds = MEAL_DAY_EXTRA_KINDS.filter(
      (kind) => !extras.known.includes(kind) && !stateOf(kind).typed && extras.choices[kind].length > 0,
    );
    if (kinds.length > 0) {
      const open = kinds.filter((kind) => !stateOf(kind).has);
      const day = eatenDate === toLocalDateKey(now) ? '오늘' : '이날';
      const what = kinds.length > 1 ? '우유·과일이' : kinds[0] === 'dairy' ? '우유·유제품이' : '과일이';
      out.push({
        scope: 'day',
        title: `${day} 먹은 ${what} 있나요?`,
        choices: kinds.flatMap((kind) => extras.choices[kind]),
        open,
        // 하나를 고르고 나면 남은 하나만 묻는다 — "과일은 없음".
        noneLabel:
          open.length === 0 ? null : open.length === kinds.length ? '없음' : open[0] === 'dairy' ? '우유는 없음' : '과일은 없음',
        none: answered(open),
      });
    }
  }
  return out;
};
