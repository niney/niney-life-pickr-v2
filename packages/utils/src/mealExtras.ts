import { toLocalDateKey, type MealSlot } from './mealSlot.js';

// 같이 먹은 것 묻기(2026-12-22) — 손으로 적은 끼니는 밥·국만 적히고 곁들인 것이 빠지기 쉽다(실제 계정: 사진으로 남긴 끼니는 53% 에
// 반찬이 있는데 손으로 적은 끼니는 6%, 과일·우유는 97끼에 한 번도 없었다). 그러면 영양소가 모자라게 나와도 안 먹은 것인지 안 적은
// 것인지 알 수 없다. 기록할 때 한 번 묻고, 먹은 것은 음식으로, 안 먹은 것은 '없음'이라는 답(MealEntry.noExtras)으로 남긴다.
//
// 반찬은 끼니마다 — 밥·국·찌개를 손으로 적었을 때만. 우유·과일은 하루에 한 번 — 그날이 거의 끝났을 때(일찍 물으면 '없음'이라고 답한
// 뒤에 먹은 것이 빠진다). 서버(이미 아는 것·영양소 점검)와 웹·앱(무엇을 물을지)이 같은 규칙을 쓰도록 여기 둔다.

// @repo/api-contract 의 MealExtraKind 와 같은 순서여야 한다(friendly 테스트가 검증).
export const MEAL_EXTRA_KINDS = ['side', 'dairy', 'fruit'] as const;
export type MealExtraKind = (typeof MEAL_EXTRA_KINDS)[number];

/** 끼니가 아니라 하루에 한 번 묻는 것. */
export const MEAL_DAY_EXTRA_KINDS: readonly MealExtraKind[] = ['dairy', 'fruit'];

export const MEAL_EXTRA_LABEL: Record<MealExtraKind, string> = {
  side: '반찬',
  dairy: '우유',
  fruit: '과일',
};

export interface MealExtraFood {
  name: string;
  dishType?: string | null;
  mainIngredient?: string | null;
  isMain: boolean;
  source?: string | null;
}

/** 한 끼 — 든 음식과 '없음'이라고 답한 종류. */
export interface MealExtrasEntry {
  items: readonly MealExtraFood[];
  noExtras: readonly string[];
}

// 반찬을 곁들이는 상 — 밥·죽, 국·탕, 찌개·전골. 음식 목록에서 고르지 않고 친 이름은 분류가 없어 끝말로 본다.
const TABLE_DISH = new Set(['rice', 'soup', 'stew']);
const TABLE_NAME = /(밥|죽|국|탕|찌개|전골)$/;
// 밥·국으로 분류되지만 그것만으로 한 끼인 것.
const NO_SIDE_NAME = /김밥|주먹밥|초밥|스프|수프/;

/** 반찬을 곁들이는 음식(밥·국·찌개)인가. */
export const isMealTableFood = (food: MealExtraFood): boolean => {
  const name = food.name.replace(/\s+/g, '').replace(/\(.*\)$/, '');
  if (NO_SIDE_NAME.test(name)) return false;
  return food.dishType ? TABLE_DISH.has(food.dishType) : TABLE_NAME.test(name);
};

// 음식 자체가 유제품·과일일 수 있는 분류 — 치즈돈가스·크림파스타·파인애플볶음밥처럼 요리에 든 것은 먹은 것으로 치지 않는다.
const PLAIN_DISH = new Set(['other', 'bakery', 'salad', 'dairy', 'beverage']);
// 주식으로 적었어도 반찬인 분류.
const SIDE_DISH = new Set(['kimchi', 'namul', 'salad']);
// 곁들임으로 적었어도 반찬은 아닌 분류.
const NOT_SIDE_DISH = new Set(['rice', 'noodle', 'soup', 'stew', 'bakery', 'dairy', 'beverage', 'alcohol']);
const NOT_SIDE_NAME = /(소스|드레싱)$/;

/** 이 음식이 어느 물음의 답인가 — 반찬·유제품·과일, 아니면 null. */
export const mealExtraKindOf = (food: MealExtraFood): MealExtraKind | null => {
  const dish = food.dishType || null;
  if (dish === null || PLAIN_DISH.has(dish)) {
    if (dish === 'dairy' || food.mainIngredient === 'dairy') return 'dairy';
    // 주스·에이드·유자차는 과일로 치지 않는다.
    if (food.mainIngredient === 'fruit' && dish !== 'beverage') return 'fruit';
  }
  if (dish !== null && SIDE_DISH.has(dish)) return 'side';
  if (food.isMain || isMealTableFood(food) || NOT_SIDE_NAME.test(food.name.trim())) return null;
  return dish !== null && NOT_SIDE_DISH.has(dish) ? null : 'side';
};

/** '없음'이라는 답 가운데 지금 든 음식과 어긋나지 않는 것 — 그 종류의 음식을 넣으면 '없음'은 풀린다. */
export const mealNoExtras = (answers: readonly string[], items: readonly MealExtraFood[]): MealExtraKind[] =>
  MEAL_EXTRA_KINDS.filter((kind) => answers.includes(kind) && !items.some((it) => mealExtraKindOf(it) === kind));

/** 기록 상세에 남기는 한 줄 — "반찬 없음 · 이날 우유·과일 없음". 답한 것이 없으면 null. */
export const mealNoExtrasText = (answers: readonly string[] | undefined): string | null => {
  const day = MEAL_DAY_EXTRA_KINDS.filter((kind) => answers?.includes(kind)).map((kind) => MEAL_EXTRA_LABEL[kind]);
  const parts = [
    ...(answers?.includes('side') ? [`${MEAL_EXTRA_LABEL.side} 없음`] : []),
    ...(day.length > 0 ? [`이날 ${day.join('·')} 없음`] : []),
  ];
  return parts.length > 0 ? parts.join(' · ') : null;
};

/** 이 끼니의 반찬을 물을 일인가 — 밥·국·찌개를 손으로 적었을 때만. 사진에서 찾은 끼니는 상에 오른 것이 사진에 다 보인다. */
export const asksMealSides = (items: readonly MealExtraFood[]): boolean =>
  items.some(isMealTableFood) && !items.some((it) => it.source === 'recognized');

// 오늘 기록이면 이 시각부터 — 저녁·야식은 늦은 오후부터, 다른 끼니는 밤부터.
const DAY_EXTRAS_FROM_HOUR = 16;
const DAY_EXTRAS_LATE_HOUR = 21;

/** 그날 우유·과일을 물을 때인가 — 지난날이거나, 오늘이면 저녁·야식을 적을 때(또는 밤에 적을 때). */
export const asksDayExtras = (opts: { date: string; slot: MealSlot; now: Date }): boolean => {
  const today = toLocalDateKey(opts.now);
  if (opts.date !== today) return opts.date !== '' && opts.date < today;
  const hour = opts.now.getHours();
  const evening = opts.slot === 'dinner' || opts.slot === 'late_night';
  return hour >= DAY_EXTRAS_LATE_HOUR || (evening && hour >= DAY_EXTRAS_FROM_HOUR);
};

/** 그날 기록들로 이미 아는 것(우유·과일) — 그 음식이 있거나 '없음'이라고 답했다. */
export const knownDayExtras = (entries: readonly MealExtrasEntry[]): MealExtraKind[] =>
  MEAL_DAY_EXTRA_KINDS.filter((kind) =>
    entries.some((e) => e.noExtras.includes(kind) || e.items.some((it) => mealExtraKindOf(it) === kind)),
  );

/** 이 끼니의 반찬을 아는가 — 물을 일이 아니거나, 반찬이 들었거나, '반찬 없음'이라고 답했다. */
export const isMealSideKnown = (entry: MealExtrasEntry): boolean =>
  !asksMealSides(entry.items) ||
  entry.noExtras.includes('side') ||
  entry.items.some((it) => mealExtraKindOf(it) === 'side');

/** 그날 곁들인 것까지 다 아는가 — 밥·국·찌개를 적은 끼니마다 반찬을, 하루에 한 번 우유·과일을 안다. */
export const isExtrasKnownDay = (entries: readonly MealExtrasEntry[]): boolean =>
  entries.length > 0 &&
  entries.every(isMealSideKnown) &&
  knownDayExtras(entries).length === MEAL_DAY_EXTRA_KINDS.length;

/**
 * 평균에 넣은 날 가운데 이만큼을 알면 '안 적은 것이 있을지 모른다'고 의심하지 않는다 — 나머지 30% 의 날에 우유를 한 컵씩 마셨어도
 * 하루 평균 칼슘은 60mg 쯤만 오른다(실제 계정은 평균필요량까지 300mg 넘게 모자랐다).
 */
export const MEAL_EXTRAS_KNOWN_RATIO = 0.7;

/** 평균에 넣은 날이 days 일 때, 곁들인 것까지 알아야 하는 날 수. */
export const mealExtrasDaysNeeded = (days: number): number => Math.ceil(days * MEAL_EXTRAS_KNOWN_RATIO - 1e-9);

/** 곁들인 것까지 아는 날이 충분한가. */
export const areMealExtrasKnown = (knownDays: number, days: number): boolean =>
  days > 0 && knownDays >= mealExtrasDaysNeeded(days);

/** 기록이 적어 부족을 단정하지 않을 때, 무엇을 하면 분명해지는지 — 영양소 점검 안내 아래 한 줄(웹·앱). */
export const mealExtrasProgressText = (knownDays: number, days: number): string =>
  knownDays > 0
    ? `반찬·우유·과일까지 답한 날은 ${days}일 중 ${knownDays}일이에요. ${mealExtrasDaysNeeded(days)}일쯤 되면 부족인지 더 정확하게 볼 수 있어요.`
    : `식단을 적을 때 반찬·우유·과일을 묻는 칸에 답해 주세요(안 먹었으면 ‘없음’). ${days}일 중 ${mealExtrasDaysNeeded(days)}일쯤 답하면 부족인지 더 정확하게 볼 수 있어요.`;
