import { useEffect, useState } from 'react';
import {
  MEAL_MAX_ITEMS_PER_ENTRY,
  type FrequentMealItemType,
  type MealEntryType,
  type MealPlaceMenuType,
  type MealSlotType,
} from '@repo/api-contract';
import { toLocalDateKey } from '@repo/utils';
import {
  emptyMealItem,
  mealItemNameKey,
  mealMenuFoodPatch,
  mealMenuFoods,
  useMealDraftStore,
  type MealMenuPicks,
} from '../stores/mealDraftStore.js';
import {
  MEAL_FOOD_CATALOG_MIN_CHARS,
  MEAL_FOOD_SEARCH_DEBOUNCE_MS,
  addMealEntryToDraft,
  mealFoodSearchTerm,
  mealItemReplacePatch,
  mealQuickFromTyped,
  pickRecentMeals,
  splitMealFoodResults,
  type MealFoodSheetMode,
  type MealRecentMealOption,
} from '../meal/foodSearch.js';
import { MEAL_PLACE_MENUS_BEFORE_SEARCH, placeMenuMatches } from '../meal/placeMenu.js';
import { useFoodSearch } from './useFood.js';
import { useFrequentMealItems, useMealEntries, useMealPlaceMenus } from './useMeal.js';

// 음식 찾기 시트의 상태·조회·넣고 빼기(웹 휴대폰 MealFoodSheet·앱 MealFoodSheet 공통).
// 치기 전엔 이 끼니에 자주 먹은 음식·최근 끼니 통째로, 치는 중엔 '그대로 넣기' → 내 기록(한 글자부터) →
// 음식 목록(두 글자부터). 'add' 는 누를 때마다 넣고 빼며 넣은 개수를 센다(시트는 '완료'로 닫는다). 'replace' 는
// 고르는 즉시 그 줄을 바꾼다 — 결과가 'replaced' 면 시트를 닫는다.
//
// 기록에 등록 식당이 정해져 있으면 그 집 메뉴가 맨 위 묶음으로 온다(menus) — 치기 전엔 15개까지, 치는 중엔 그 말이 든
// 메뉴만. 메뉴를 넣고 빼는 규칙(pickMenu)도 여기 둔다: 화면 파일에 두면 웹·앱이 따로 놀고, 앱에는 테스트가 없다.
//
// 2026-12-26: 이름 찾기(useMealFoodSearch)와 최근 끼니(useMealRecentMeals)를 따로 꺼냈다 — 웹 넓은 화면 입력은 시트를 열지 않고
// 입력칸 자동완성·음식 줄 위 묶음으로 같은 조회를 쓴다(좁은 화면과 같은 규칙).

// 값이 delay 동안 안정된 뒤에야 바뀐다 — 타이머(외부 시스템)와 맞추는 일이라 effect.
const useDebouncedValue = <T>(value: T, delayMs: number): T => {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delayMs);
    return () => clearTimeout(timer);
  }, [value, delayMs]);
  return debounced;
};

/** 최근 끼니 통째로의 재료 — 최근 기록 몇 건. */
const RECENT_ENTRIES_LIMIT = 12;

/**
 * 음식 이름으로 찾기 — 내 기록(한 글자부터 — 직접 지은 이름도, 지난번 양과 그 양의 열량)과 음식 목록(두 글자부터 — 1인분 열량).
 * 내 기록에 있는 음식은 음식 목록에서 뺀다(splitMealFoodResults). 요청은 타이핑이 잠잠해진 뒤에, 끝의 낱자모는 떼고 묻는다.
 * enabled 를 끄면 묻지 않고 결과도 비운다(웹 넓은 화면 — 입력칸이 닫혀 있을 때). slot — 내 기록은 이 끼니에 먹은 것을 앞에.
 */
export const useMealFoodSearch = (q: string, slot: MealSlotType | null, enabled = true) => {
  const term = mealFoodSearchTerm(useDebouncedValue(q, MEAL_FOOD_SEARCH_DEBOUNCE_MS));
  const typed = q.trim();
  const searching = enabled && typed.length > 0 && term.length > 0;
  const catalogEnabled = searching && term.length >= MEAL_FOOD_CATALOG_MIN_CHARS;
  const mine = useFrequentMealItems(slot, searching, searching ? term : undefined);
  const catalog = useFoodSearch(term, { limit: 12, enabled: catalogEnabled });
  const mineItems = searching ? (mine.data?.items ?? []) : [];
  // 두 글자 밑으로 줄면 지난 목록(keepPreviousData)이 남는다 — 보이지 않는 목록으로 '그대로 넣기'를 감추지 않게.
  const catalogFound = catalogEnabled ? (catalog.data?.items ?? []) : [];
  const split = splitMealFoodResults(mineItems, catalogFound, typed);
  return {
    typed,
    term,
    searching,
    mineItems,
    /** 음식 목록 — 내 기록과 겹치는 것은 뺐다. */
    catalogItems: split.catalog,
    /** 음식 목록을 찾는 중인가(두 글자부터). */
    catalogEnabled,
    catalogFetching: catalog.isFetching,
    /** 음식 목록이 찾은 게 모두 내 기록에 이미 있다. */
    catalogCoveredByMine: catalogFound.length > 0 && split.catalog.length === 0,
    /** 친 이름과 같은 줄이 내 기록·음식 목록에 있다. */
    exactKnown: split.exactKnown,
    /** 친 이름과 같은 줄을 넣을 항목으로(내 기록 먼저 — 지난번 양이 따라온다). */
    exact: split.exact,
  };
};

/**
 * 최근 끼니 통째로의 후보 — 최근 기록에서 같은 차림은 가장 최근 한 번만(pickRecentMeals). 넣기는 addMealEntryToDraft.
 * enabled 를 꺼도 받아 둔 것이 있으면 그대로 돌려준다(시트 — 치는 동안은 다시 묻지 않는다).
 */
export const useMealRecentMeals = (enabled = true): MealRecentMealOption[] => {
  const recent = useMealEntries({ limit: RECENT_ENTRIES_LIMIT }, enabled);
  return pickRecentMeals(recent.data?.items ?? [], toLocalDateKey(new Date()));
};

/** 'already' — 이미 넣은 이름(엔터로 넣기), 'full' — 한 끼 최대 개수에 닿아 넣지 못했다. */
export type MealFoodPickResult = 'added' | 'removed' | 'replaced' | 'already' | 'full';

/** 시트 맨 위의 식당 메뉴 묶음. 식당이 없거나 메뉴가 없으면 items 가 비어 있다. */
export interface MealFoodSheetMenus {
  /** "숯토리 메뉴" */
  title: string;
  /** 지금 보여 줄 메뉴. */
  items: MealPlaceMenuType[];
  /** 보여 주지 않은 메뉴 수(치기 전 15개 제한) — "메뉴가 N개 더 있어요". */
  more: number;
  /** 서버가 코스·세트 구성이나 열량을 찾는 중이다(곧 목록이 바뀐다). */
  pending: boolean;
}

// 이름이 있는 줄 수 — 빈 줄을 채워 넣으면 줄 수는 그대로라 이름 있는 줄로 넣은 개수를 센다.
const namedItemCount = (): number =>
  useMealDraftStore.getState().items.filter((it) => it.name.trim().length > 0).length;

export const useMealFoodSheet = (mode: MealFoodSheetMode, slot: MealSlotType) => {
  const items = useMealDraftStore((s) => s.items);
  const placeId = useMealDraftStore((s) => s.placeId);
  const placeName = useMealDraftStore((s) => s.placeName);
  const toggleQuickItem = useMealDraftStore((s) => s.toggleQuickItem);
  const toggleMenuItem = useMealDraftStore((s) => s.toggleMenuItem);
  const updateItem = useMealDraftStore((s) => s.updateItem);
  const addItem = useMealDraftStore((s) => s.addItem);
  // 줄을 바꾸러 열면 그 줄 이름으로 시작한다 — 고칠 이름과 그 검색 결과가 바로 보인다.
  const [q, setQuery] = useState(() =>
    mode.kind === 'replace' ? (items.find((it) => it.clientId === mode.clientId)?.name ?? '') : '',
  );
  const [added, setAdded] = useState(0);
  // 메뉴 하나만 보이는 채로 열었는지(openMenu) — 검색칸에 치기 시작하면 푼다.
  const [onlyMenu, setOnlyMenu] = useState<string | null>(() =>
    mode.kind === 'add' ? (mode.openMenu ?? null) : null,
  );
  // 고르는 칸이 열린 메뉴(코스의 "짜장면 / 짬뽕"처럼 넣기 전에 골라야 하는 메뉴).
  const [choosing, setChoosing] = useState<string | null>(() =>
    mode.kind === 'add' ? (mode.openMenu ?? null) : null,
  );
  const setQ = (next: string): void => {
    setQuery(next);
    if (next.trim()) setOnlyMenu(null);
  };
  // 내 기록·음식 목록 찾기 — 웹 넓은 화면의 입력칸 자동완성과 같은 조회·정리.
  const found = useMealFoodSearch(q, slot);
  const { term, typed, searching, exact } = found;

  const frequent = useFrequentMealItems(slot);
  const recentMeals = useMealRecentMeals(mode.kind === 'add' && !searching);
  const placeMenus = useMealPlaceMenus(placeId);

  const chosen = new Set(
    items.filter((it) => it.name.trim()).map((it) => mealItemNameKey(it.name)),
  );
  const isIn = (name: string): boolean => chosen.has(mealItemNameKey(name));
  // 스토어(toggleQuickItem)와 같은 기준 — 줄 수가 한도면 더 넣지 않는다.
  const full = items.length >= MEAL_MAX_ITEMS_PER_ENTRY;

  // 식당 메뉴 — 치는 중엔 그 말이 든 메뉴만, 치기 전엔 앞의 15개(allMenus 로 열면 전부).
  const allMenus = placeMenus.data?.menus ?? [];
  const matchedMenus = onlyMenu
    ? allMenus.filter((menu) => menu.menuName === onlyMenu)
    : searching
      ? allMenus.filter((menu) => placeMenuMatches(menu, term))
      : allMenus;
  const showAllMenus = searching || onlyMenu !== null || (mode.kind === 'add' && mode.allMenus === true);
  const shownMenus = showAllMenus ? matchedMenus : matchedMenus.slice(0, MEAL_PLACE_MENUS_BEFORE_SEARCH);
  const chosenMenus = new Set(items.flatMap((it) => (it.menuName ? [it.menuName] : [])));
  const isMenuIn = (menu: MealPlaceMenuType): boolean => chosenMenus.has(menu.menuName);
  // 넣기 전에 골라야 하는 메뉴 — 누르면 고르는 칸이 열린다. 넣은 메뉴는 다시 누르면 빠진다(줄을 바꾸는 중이면
  // 넣은 메뉴라도 다시 고른다).
  const menuMustChoose = (menu: MealPlaceMenuType): boolean =>
    (menu.choices?.length ?? 0) > 0 && (mode.kind === 'replace' || !isMenuIn(menu));
  const typedKey = mealItemNameKey(typed);
  // 친 이름과 메뉴명이 같은 메뉴 — '그대로 넣기'를 감추고, 엔터·완료 키가 이 메뉴를 고른 것으로 넣는다.
  const exactMenu =
    typedKey.length > 0
      ? allMenus.find((menu) => mealItemNameKey(menu.menuName) === typedKey)
      : undefined;

  // 스토어를 바꾸고, 이름 있는 줄 수가 달라진 만큼 넣은 개수에 더한다. 메뉴도 이 셈으로 센다 — 세트는 구성요소만큼
  // 늘고, 이미 있는 줄에 메뉴만 이으면 그대로다. 따로 세면 메뉴로 넣은 음식을 다른 줄에서 눌러 뺀 뒤에도 개수가 남는다.
  const countChange = (change: () => void): number => {
    const before = namedItemCount();
    change();
    const delta = namedItemCount() - before;
    setAdded((n) => Math.max(0, n + delta));
    return delta;
  };

  const pick = (quick: FrequentMealItemType): MealFoodPickResult => {
    if (mode.kind === 'replace') {
      updateItem(mode.clientId, mealItemReplacePatch(quick));
      return 'replaced';
    }
    const delta = countChange(() => toggleQuickItem(quick));
    return delta > 0 ? 'added' : delta < 0 ? 'removed' : 'full';
  };

  // 식당 메뉴를 고른다. 고르는 묶음이 있는 메뉴는 picks(묶음마다 고른 번호)를 준다.
  // 'replace' — 그 줄을 메뉴의 첫 음식으로 바꾸고, 세트의 나머지 구성요소는 새 줄로 잇는다(가격은 첫 줄에만).
  // 넣을 음식이 없으면(고르는 것만 있는 메뉴에서 '안 먹었어요') null.
  const pickMenu = (menu: MealPlaceMenuType, picks?: MealMenuPicks): MealFoodPickResult | null => {
    setChoosing(null);
    if (mode.kind === 'replace') {
      const [first, ...rest] = mealMenuFoods(menu, picks);
      if (!first) return null;
      updateItem(mode.clientId, {
        ...mealMenuFoodPatch(first),
        selectedCandidateRank: null,
        menuName: menu.menuName,
        menuPrice: menu.price,
      });
      for (const food of rest) {
        addItem({
          ...emptyMealItem(),
          ...mealMenuFoodPatch(food),
          menuName: menu.menuName,
          menuPrice: null,
        });
      }
      return 'replaced';
    }
    const wasIn = isMenuIn(menu);
    countChange(() => toggleMenuItem(menu, picks));
    if (wasIn) return 'removed';
    const nowIn = useMealDraftStore.getState().items.some((it) => it.menuName === menu.menuName);
    return nowIn ? 'added' : 'full';
  };

  // 엔터·키보드 완료 키 — 친 이름으로 넣고 검색칸을 비워 다음 음식을 바로 친다. 이미 넣은 이름이면 빼지 않는다
  // (줄을 누르는 것과 달리 '넣기'만 한다). 같은 이름이 그 집 메뉴·내 기록·음식 목록에 있으면 그 줄을 고른 것으로
  // 넣는다 — 친 이름 그대로면 연결·지난번 양이 빠지고 '김치'도 주식으로 들어갔다. 결과가 아직 안 왔으면(빨리 치고
  // 누름) 친 이름 그대로 넣는다(저장할 때 서버가 이름으로 음식 목록에 잇는다).
  const submitTyped = (): MealFoodPickResult | null => {
    if (!typed) return null;
    if (exactMenu) {
      // 골라야 하는 메뉴면 넣지 않고 고르는 칸을 연다(검색어는 그대로 — 그 메뉴가 보이는 채로).
      if (menuMustChoose(exactMenu)) {
        setChoosing(exactMenu.menuName);
        return null;
      }
      if (mode.kind === 'add' && isMenuIn(exactMenu)) {
        setQ('');
        return 'already';
      }
      const result = pickMenu(exactMenu);
      if (mode.kind === 'add') setQ('');
      return result;
    }
    if (mode.kind === 'add' && isIn(typed)) {
      setQ('');
      return 'already';
    }
    const result = pick(exact ?? mealQuickFromTyped(typed));
    if (mode.kind === 'add') setQ('');
    return result;
  };

  // 최근 끼니 통째로 — 그 끼니 음식을 모두 넣는다. 이미 있는 이름은 건너뛴다(한 끼 안의 같은 이름도 한 번만 —
  // 두 번 토글하면 넣었다가 도로 뺀다). 넣는 규칙은 웹 넓은 화면의 최근 끼니와 같은 addMealEntryToDraft.
  const addMeal = (entry: MealEntryType): number => {
    const delta = addMealEntryToDraft(entry);
    setAdded((n) => n + delta);
    return delta;
  };

  const menus: MealFoodSheetMenus = {
    title: `${placeMenus.data?.placeName ?? placeName ?? '식당'} 메뉴`,
    items: shownMenus,
    more: matchedMenus.length - shownMenus.length,
    pending: placeMenus.data?.pending === true,
  };

  return {
    q,
    setQ,
    typed,
    term,
    searching,
    /** 이번에 열고 넣은 개수('add'). */
    added,
    /** 한 끼 최대 개수에 닿았다. */
    full,
    frequentItems: frequent.data?.items ?? [],
    mineItems: found.mineItems,
    catalogItems: found.catalogItems,
    /** 음식 목록을 찾는 중인가(두 글자부터). */
    catalogEnabled: found.catalogEnabled,
    catalogFetching: found.catalogFetching,
    /** 음식 목록이 찾은 게 모두 내 기록에 이미 있다 — '찾지 못했어요' 대신 음식 목록 묶음을 감춘다. */
    catalogCoveredByMine: found.catalogCoveredByMine,
    /** 친 이름과 같은 줄이 그 집 메뉴·내 기록·음식 목록에 있다 — '그대로 넣기'를 감춘다. */
    exactKnown: found.exactKnown || exactMenu !== undefined,
    recentMeals: mode.kind === 'add' ? recentMeals : [],
    /** 맨 위 식당 메뉴 묶음. */
    menus,
    /** 메뉴 하나만 보이는 채로 열었다(openMenu) — 화면은 다른 묶음을 그리지 않는다. */
    menuOnly: onlyMenu !== null,
    isMenuIn,
    menuMustChoose,
    /** 고르는 칸이 열린 메뉴명. */
    choosing,
    setChoosing,
    isIn,
    pick,
    pickMenu,
    submitTyped,
    addMeal,
  };
};
