import type { FrequentMealItemType, MealExtraKindType } from '@repo/api-contract';
import {
  MEAL_DAY_EXTRA_KINDS,
  MEAL_EXTRA_KINDS,
  isExtrasKnownDay,
  isMealTableFood,
  mealExtraKindOf,
  mealNoExtras,
  type MealExtraFood,
  type MealExtrasEntry,
} from '@repo/utils';
import { normalizeTerm } from '../../lib/text.js';
import { rankFrequentMealItems, type FrequentDefault, type FrequentOccurrence } from './meal-frequent.js';

// 같이 먹은 것 묻기의 서버 쪽(2026-12-22) — 칩으로 낼 음식을 고르고, 기록에 남은 '없음'이라는 답을 읽는다. 무엇이 반찬·유제품·과일인지,
// 언제 묻는지는 웹·앱과 같은 규칙(@repo/utils mealExtras). 순수 함수 — 조회는 MealService.extras.

// 밥·국·찌개에 흔히 곁들이는 반찬 — 카탈로그 표기 그대로(없는 환경에서는 이름만 나가고, 저장할 때 이름으로 다시 잇는다).
const SIDE_DEFAULTS = ['배추김치', '깍두기', '시금치나물', '콩나물무침', '달걀후라이', '멸치볶음', '김구이', '두부조림'];
const DAIRY_DEFAULTS = ['우유', '요거트'];
// 과일은 철마다 먹는 것이 달라 제철 것을 낸다(겨울에 수박을 묻지 않게).
const FRUIT_BY_SEASON = {
  winter: ['귤', '사과', '딸기', '바나나'],
  spring: ['딸기', '사과', '오렌지', '바나나'],
  summer: ['수박', '복숭아', '참외', '바나나'],
  autumn: ['사과', '배', '포도', '감'],
} as const;

const seasonOf = (date: string): keyof typeof FRUIT_BY_SEASON => {
  const month = Number(date.slice(5, 7));
  if (month >= 3 && month <= 5) return 'spring';
  if (month >= 6 && month <= 8) return 'summer';
  if (month >= 9 && month <= 11) return 'autumn';
  return 'winter';
};

/** 그 날짜에 칩으로 낼 기본 음식(종류별). */
export const mealExtraDefaultNames = (date: string): Record<MealExtraKindType, readonly string[]> => ({
  side: SIDE_DEFAULTS,
  dairy: DAIRY_DEFAULTS,
  fruit: FRUIT_BY_SEASON[seasonOf(date)],
});

// 칩 수와, 그중 내 기록에서 고르는 몫의 상한 — 두 번 넘게 곁들인 것만(한 번 먹은 것까지 내면 '소스'·잔치 음식이 칩이 된다).
const CHIPS: Record<MealExtraKindType, { limit: number; mine: number }> = {
  side: { limit: 8, mine: 4 },
  dairy: { limit: 3, mine: 2 },
  fruit: { limit: 5, mine: 2 },
};
const MIN_MINE_COUNT = 2;

// 칩은 물은 종류로 읽혀야 한다 — 카탈로그에 없어 분류가 빈 이름(요거트)은 저장해도 '반찬'으로 보여 우유를 안 마신 날이 된다.
const asExtra = (item: FrequentMealItemType, kind: MealExtraKindType): FrequentMealItemType => {
  const extra = { ...item, isMain: false };
  if (mealExtraKindOf(extra) === kind) return extra;
  if (kind === 'dairy') return { ...extra, dishType: 'dairy', mainIngredient: 'dairy' };
  return kind === 'fruit' ? { ...extra, dishType: 'other', mainIngredient: 'fruit' } : extra;
};

/** 종류별 칩 — 내가 자주 곁들인 것이 먼저, 나머지는 기본 음식. 모두 곁들임으로 들어간다. */
export const pickMealExtraChoices = (
  occurrences: readonly FrequentOccurrence[],
  defaults: Record<MealExtraKindType, readonly FrequentDefault[]>,
  now: Date,
): Record<MealExtraKindType, FrequentMealItemType[]> => {
  // 반찬은 밥상에서 먹은 것만 센다 — 치킨에 딸린 무·소스가 밥·국의 반찬으로 나오지 않게.
  const tables = new Set(occurrences.filter(isMealTableFood).map((o) => o.entryId));
  const pick = (kind: MealExtraKindType): FrequentMealItemType[] => {
    const { limit, mine } = CHIPS[kind];
    const own = occurrences.filter(
      (o) => mealExtraKindOf(o) === kind && (kind !== 'side' || tables.has(o.entryId)),
    );
    const history = rankFrequentMealItems(own, { limit: 20, now, defaults: [] })
      .filter((item) => item.count >= MIN_MINE_COUNT)
      .slice(0, mine);
    const taken = new Set(history.map((item) => normalizeTerm(item.name)));
    const rest = rankFrequentMealItems([], {
      limit: limit - history.length,
      now,
      defaults: defaults[kind].filter((d) => !taken.has(d.nameNorm)),
    });
    return [...history, ...rest].map((item) => asExtra(item, kind));
  };
  return { side: pick('side'), dairy: pick('dairy'), fruit: pick('fruit') };
};

/** 저장된 '없음' 답(noExtrasJson) — 깨졌거나 모르는 값은 버린다. */
export const parseNoExtras = (json: string | null | undefined): MealExtraKindType[] => {
  if (!json) return [];
  try {
    const value: unknown = JSON.parse(json);
    return Array.isArray(value) ? MEAL_EXTRA_KINDS.filter((kind) => value.includes(kind)) : [];
  } catch {
    return [];
  }
};

/** '없음' 답 → 저장값(답한 것이 없으면 null). */
export const noExtrasToJson = (kinds: readonly MealExtraKindType[]): string | null =>
  kinds.length > 0 ? JSON.stringify(kinds) : null;

/** 저장할 '없음' 답(JSON) — 지금 든 음식과 어긋나는 답은 뺀다(김치를 넣었으면 '반찬 없음'은 풀린다). */
export const storedNoExtras = (
  answers: readonly MealExtraKindType[],
  items: ReadonlyArray<{
    name: string;
    dishType?: string | null;
    mainIngredient?: string | null;
    isMain?: boolean;
  }>,
): string | null =>
  noExtrasToJson(
    mealNoExtras(
      answers,
      items.map((it) => ({
        name: it.name,
        dishType: it.dishType,
        mainIngredient: it.mainIngredient,
        isMain: it.isMain ?? true,
      })),
    ),
  );

type ExtrasRow = { eatenDate: string; noExtrasJson: string | null; items: readonly MealExtraFood[] };

const extrasByDate = (entries: readonly ExtrasRow[]): Map<string, MealExtrasEntry[]> => {
  const byDate = new Map<string, MealExtrasEntry[]>();
  for (const e of entries) {
    const list = byDate.get(e.eatenDate) ?? [];
    list.push({ items: e.items, noExtras: parseNoExtras(e.noExtrasJson) });
    byDate.set(e.eatenDate, list);
  }
  return byDate;
};

/** 곁들인 것까지 다 아는 날 — 영양소 점검·통계가 기록이 적은지 판단할 때 쓴다. */
export const extrasKnownDates = (entries: readonly ExtrasRow[]): Set<string> =>
  new Set([...extrasByDate(entries)].filter(([, list]) => isExtrasKnownDay(list)).map(([date]) => date));

/** 우유·과일을 '없음'이라고 답했고 그날 기록에도 없는 날 — 통계 한눈에의 '과일 안 먹은 날 N일'. */
export const noExtrasDates = (entries: readonly ExtrasRow[]): Map<MealExtraKindType, Set<string>> => {
  const days = [...extrasByDate(entries)];
  return new Map(
    MEAL_DAY_EXTRA_KINDS.map((kind) => [
      kind,
      new Set(
        days
          .filter(
            ([, list]) =>
              list.some((e) => e.noExtras.includes(kind)) &&
              !list.some((e) => e.items.some((it) => mealExtraKindOf(it) === kind)),
          )
          .map(([date]) => date),
      ),
    ]),
  );
};
