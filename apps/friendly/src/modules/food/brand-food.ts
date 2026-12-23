import { guessDishTypeFromName, guessMainIngredientFromName } from '@repo/utils';
import { normalizeTerm } from '../../lib/text.js';
import type { Lexicon } from './engine/index.js';
import { portionForName, type MealServingNutrition } from './food-serving.js';

// 메뉴 이름(과 식당 이름)으로 정하는 1인분 영양 — 카탈로그 매칭보다 먼저 본다. 순수 함수(파일 읽기는 brand-food.data.ts).
//
//   1. 프랜차이즈 제공 영양정보 — 식당 이름이 그 업체일 때 메뉴명으로 찾는다('KFC 목동점'의 '징거타워' → 징거타워버거 303g 721kcal).
//      같은 이름이 없으면 같은 업체의 닮은 버거로 추정한다('칙폴레맵징거통다리' ← 징거통다리 3종 중앙값).
//   2. 버거 세트 — 버거 + 감자튀김 + 콜라. '(단품)' 이면 버거만. 박스는 곁들임이 무엇인지 몰라 비워 둔다.
//   3. 조각 수가 적힌 치킨 — 1조각 중량 × 조각 수. 예전엔 1조각과 8조각이 같은 이름('오리지널치킨')이 돼 같은 열량이었다.
//
// 식당 메뉴 목록(미리 보기)과 식단 저장이 같은 함수를 쓴다 — 넣은 뒤 숫자가 달라지지 않는다.

export const BRAND_FOODS_FILE = 'src/modules/food/data/brand-foods.json.gz';

/** [분류, 이름, 100g당 kcal, 100g당 단백질 g, 100g당 나트륨 mg, 한 개·한 잔의 중량 g(모르면 null)] */
export type BrandFoodTuple = [string, string, number, number | null, number | null, number | null];
export interface BrandFoodFile {
  source: string;
  date: string;
  brands: { name: string; items: BrandFoodTuple[] }[];
}

export type FoodClass = 'burger' | 'pizza' | 'chicken' | 'drink' | 'sauce' | 'other';

/** 메뉴 한 줄이 풀리는 음식. nutrition 이 null 이면 카탈로그 음식 이름이다(콜라) — 부르는 쪽이 평소대로 찾는다. */
export interface MenuServingFood {
  name: string;
  /** typicalG — 한 판·한 통이 아니라 이 중량(1인분)으로 줄인 값이면 있다. */
  nutrition: (MealServingNutrition & { typicalG?: number }) | null;
  kind: FoodClass;
}

interface BrandItem {
  category: string;
  name: string;
  /** 크기·온도·끝말(버거·치킨 …)을 뺀 이름. */
  key: string;
  /** 끝말까지 붙은 이름. */
  full: string;
  kind: FoodClass;
  kcal100: number;
  protein100: number | null;
  sodium100: number | null;
  grams: number | null;
  iced: boolean;
  size: string | null;
  count: number | null;
}

interface Brand {
  name: string;
  keys: string[];
  byKey: Map<string, BrandItem[]>;
  burgers: BrandItem[];
}

// 식당 이름에 쓰는 다른 표기.
const BRAND_ALIASES: Record<string, string[]> = {
  비비큐: ['bbq'],
  kfc: ['케이에프씨'],
  맥도날드: ['mcdonalds'],
  스타벅스: ['starbucks'],
  투썸플레이스: ['투썸', 'atwosomeplace'],
  파리바게뜨: ['파리바게트'],
  뚜레쥬르: ['뚜레주르'],
  메가커피: ['메가mgc커피', '메가엠지씨커피'],
  배스킨라빈스: ['베스킨라빈스'],
  교촌치킨: ['교촌'],
  굽네치킨: ['굽네'],
  이디야: ['이디야커피'],
  던킨: ['던킨도너츠'],
};
// 업체 이름 바로 뒤에 붙어도 그 업체인 말('BBQ치킨 부천점'). 그 밖에는 띄어쓰기로 끊겨야 한다 — '달콤' 이 '달콤한집' 에 걸리지 않게.
const BRAND_TAIL = /^(?:치킨|피자|커피|버거|햄버거|카페|도넛|도너츠)/u;

const kindOfCategory = (category: string): FoodClass => {
  if (/버거|또띠아/u.test(category)) return 'burger';
  if (/^피자/u.test(category)) return 'pizza';
  if (/^닭|치킨/u.test(category)) return 'chicken';
  if (category === '소스') return 'sauce';
  if (/커피|라떼|스무디|밀크티|에이드|주스|음료|뱅쇼|차$|티$/u.test(category)) return 'drink';
  return 'other';
};
// 이름 끝말이 말해 주는 종류 — 다른 종류와는 잇지 않는다('커넬오리지널시즈닝' 이 버거 '커넬 오리지널' 에 걸리지 않게).
const TAIL_KINDS: readonly [RegExp, FoodClass][] = [
  [/버거$/u, 'burger'],
  [/피자$/u, 'pizza'],
  [/치킨$/u, 'chicken'],
  [/(?:소스|시즈닝|파우더)$/u, 'sauce'],
];
const tailKind = (name: string): FoodClass | null => TAIL_KINDS.find(([re]) => re.test(name))?.[1] ?? null;
const stripTail = (name: string): string => {
  for (const [re] of TAIL_KINDS) {
    const cut = name.replace(re, '');
    if (cut !== name && cut.length >= 2) return cut;
  }
  return name;
};

const PAREN = /[(（[][^)）\]]*[)）\]]/gu;
const ICED = /아이스(?!크림)|iced/iu;
const TEMPERATURE = /아이스(?!크림)|핫\s*(?=\()|\b(?:iced|hot)\b/giu;
const SIZE = /[(（]\s*(solo|doppio|short|small|tall|regular|medium|large|grande|venti|톨|그란데|벤티|레귤러|라지|s|m|r|l)\s*[)）]/iu;
const COUNT = /(\d+)\s*(?:조각|피스|개입|개|pcs?|ea|p)(?![a-z가-힣])/iu;

const countOf = (name: string): number | null => {
  const n = Number(COUNT.exec(name)?.[1] ?? '');
  return n >= 1 && n <= 40 ? n : null;
};
const fullKey = (name: string): string =>
  normalizeTerm(name.normalize('NFKC').replace(TEMPERATURE, ' ').replace(PAREN, ' ').replace(COUNT, ' '));

const toItem = ([category, name, kcal100, protein100, sodium100, grams]: BrandFoodTuple): BrandItem => {
  const full = fullKey(name);
  return {
    category,
    name,
    key: stripTail(full),
    full,
    kind: kindOfCategory(category),
    kcal100,
    protein100,
    sodium100,
    grams,
    iced: ICED.test(name),
    size: SIZE.exec(name)?.[1]?.toLowerCase() ?? null,
    count: countOf(name),
  };
};

// ── 메뉴명 읽기 ─────────────────────────────────────────────────────────────

type MenuKind = 'single' | 'set' | 'box';
const SINGLE_MARK = /[(（]\s*단품\s*[)）]|단품$/u;
const SET_MARK = /[(（]\s*(?:세트|셋트|set)\s*[)）]|(?:세트|셋트|\sset)$/iu;
const BOX_MARK = /박스$/u;
// 여러 메뉴를 묶은 이름 — 한 음식으로 찾지 않는다('치킨&버거세트', '싱글피자N버거세트').
const COMBINED = /[&＆+×]|(?<=[가-힣])N(?=[가-힣])/u;

const readMenuName = (menuName: string): { base: string; kind: MenuKind } => {
  const text = menuName.normalize('NFKC').replace(/\[[^\]]*\]/gu, ' ').trim();
  const single = SINGLE_MARK.test(text);
  let base = text.replace(SINGLE_MARK, ' ').replace(/[(（]\s*(?:세트|셋트|set)\s*[)）]/giu, ' ').trim();
  // '스매쉬버거 세트 (프리미엄 호주산 와규패티)' — 뒤의 설명 괄호를 떼야 끝말이 보인다.
  const bare = base.replace(PAREN, ' ').replace(/\s+/gu, ' ').trim();
  const set = SET_MARK.test(text) || SET_MARK.test(bare);
  const box = BOX_MARK.test(bare);
  base = bare.replace(SET_MARK, '').replace(BOX_MARK, '').trim() || bare;
  return { base, kind: single ? 'single' : box ? 'box' : set ? 'set' : 'single' };
};

// ── 1인분 중량 ──────────────────────────────────────────────────────────────

// 한 판·한 통 전체의 중량이면 1인분이 아니다. 피자 210g 은 카탈로그 '피자' 의 1인분, 케이크·빵 100g 은 통상 1인분(빵·과자·떡).
const WHOLE_LIMITS: readonly { re: RegExp; over: number; grams: number; label: string }[] = [
  { re: /^피자/u, over: 350, grams: 210, label: '피자 1인분 210g' },
  { re: /케이크|빵|카스텔라|타르트|파이|바게트/u, over: 300, grams: 100, label: '빵·과자·떡 통상 1인분 100g' },
];

const servingOf = (
  brand: string,
  item: BrandItem,
  count: number | null,
  lex: Lexicon,
): MenuServingFood['nutrition'] => {
  const at = (grams: number, nutritionFrom: string, basis: MealServingNutrition['basis']): MealServingNutrition => ({
    kcal: (item.kcal100 * grams) / 100,
    proteinG: item.protein100 === null ? null : (item.protein100 * grams) / 100,
    sodiumMg: item.sodium100 === null ? null : (item.sodium100 * grams) / 100,
    nutritionFrom,
    basis,
  });
  if (item.grams === null) {
    const portion = portionForName(item.category, lex) ?? portionForName(item.name, lex);
    return portion && { ...at(portion.grams, `${brand} ${item.name} · ${portion.label}`, 'typical_portion'), typicalG: portion.grams };
  }
  const whole = WHOLE_LIMITS.find((w) => w.re.test(item.category) && item.grams! > w.over);
  if (whole) {
    return { ...at(whole.grams, `${brand} ${item.name} · ${whole.label}`, 'typical_portion'), typicalG: whole.grams };
  }
  const grams = count !== null && item.count !== null ? (item.grams / item.count) * count : item.grams;
  return at(grams, `${brand} 제공 영양정보 · ${item.name} ${Math.round(grams)}g`, 'direct');
};

// 버거 세트의 감자튀김 — 롯데리아 포테이토(R) 89g(100g당 309kcal). 레귤러 한 봉지 중량을 적은 버거 업체가 이곳뿐이라 다른
// 업체 세트에도 같이 쓴다. 카탈로그 '감자튀김'(한 접시 150g 468kcal)은 세트에 딸린 양이 아니다.
const SET_FRIES: MealServingNutrition = {
  kcal: (309 * 89) / 100,
  proteinG: null,
  sodiumMg: null,
  nutritionFrom: '세트 감자튀김 89g(롯데리아 레귤러)',
  basis: 'donor_estimate',
};

// 조각 수로 파는 치킨의 1조각 — 같은 자료에서 조각 수와 중량을 함께 적은 행. 텐더 2조각 70g·4조각 140g·10조각 350g,
// 윙·봉 2개 70g·4개 140g·10개 350g, 닭다리 1조각 82g(롯데리아 — 뼈 있는 조각 치킨도 이 무게로 본다). 100g당 열량은 중앙값
// (텐더 7종 244 · 윙·봉 17종 209 · 치킨 업체 8곳의 닭튀김 145종 284). 너겟·순살·치킨볼은 한 조각 중량의 근거가 없어 뺀다.
const PIECES: readonly { re: RegExp; not?: RegExp; grams: number; kcal100: number; label: string }[] = [
  { re: /텐더/u, not: /버거|랩|샐러드|샌드위치|피자/u, grams: 35, kcal100: 244, label: '텐더' },
  { re: /(?:윙|봉|날개)$/u, grams: 35, kcal100: 209, label: '윙·봉' },
  { re: /치킨|통다리|닭다리/u, not: /순살|너겟|볼$|강정|버거|피자|휠레|까스|가스|스틱|샐러드|랩$/u, grams: 82, kcal100: 284, label: '치킨' },
];

const pieceServing = (base: string, count: number): MealServingNutrition | null => {
  const name = base.replace(COUNT, ' ').replace(/\s+/gu, ' ').trim();
  const rule = PIECES.find((p) => p.re.test(name) && !p.not?.test(name));
  if (!rule) return null;
  return {
    kcal: (rule.grams * count * rule.kcal100) / 100,
    proteinG: null,
    sodiumMg: null,
    nutritionFrom: `${rule.label} 1조각 ${rule.grams}g × ${count}`,
    basis: 'donor_estimate',
  };
};

const median = (values: number[]): number => {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
};

// 닮은 버거를 찾을 때 겹쳐야 하는 끝말 길이와 메뉴명에서 차지하는 몫.
const DONOR_MIN_LENGTH = 4;
const DONOR_MIN_SHARE = 0.4;

// 업체를 몰라도 그 메뉴라고 볼 이름인가 — 끝말(치킨·피자 …)까지 같아야 한다. 업체를 알 때처럼 끝말을 떼고 찾으면 반찬 '소세지'가
// 소세지피자(641kcal), '훈제'가 훈제치킨이 됐다(2026-12-22). 피자는 토핑만 이름인 메뉴('베이컨(R)')가 있어 '피자' 라고 적었을 때만,
// 버거는 끝말을 빼고도 부르지만('빅맥'·'징거타워') 그 말만으로 다른 음식('칠리새우'·'한우불고기')이면 아니다.
const isOwnName = (item: BrandItem, full: string): boolean => {
  if (item.kind === 'pizza') return item.full === full && full.includes('피자');
  if (item.kind !== 'burger' || /버거|와퍼/u.test(full)) return item.full === full;
  return guessDishTypeFromName(full) === null && guessMainIngredientFromName(full) === null;
};

export class MenuServingResolver {
  private readonly brands: Brand[];
  private readonly placeMemo = new Map<string, Brand | null>();

  constructor(file: Pick<BrandFoodFile, 'brands'>) {
    this.brands = file.brands.map(({ name, items }) => {
      const byKey = new Map<string, BrandItem[]>();
      const parsed = items.map(toItem).filter((i) => i.key.length > 0);
      for (const item of parsed) byKey.set(item.key, [...(byKey.get(item.key) ?? []), item]);
      const own = normalizeTerm(name);
      return {
        name,
        keys: [own, ...(BRAND_ALIASES[own] ?? BRAND_ALIASES[name] ?? [])],
        byKey,
        burgers: parsed.filter((i) => i.kind === 'burger'),
      };
    });
  }

  /**
   * 메뉴 한 줄 → 넣을 음식과 1인분 영양. 이 규칙으로 정할 수 없으면 null(부르는 쪽이 카탈로그 매칭으로 간다).
   */
  resolveMenu(menuName: string, placeName: string | null, lex: Lexicon): MenuServingFood[] | null {
    return this.resolveWith(menuName, placeName ? this.brandOfPlace(placeName) : null, lex);
  }

  /**
   * 식단 항목 하나의 1인분 영양 — 식당 메뉴에서 넣었으면 그 메뉴의 구성에서, 직접 적었으면 적은 이름으로('KFC 징거버거',
   * KFC 에서 먹은 '징거타워'). 업체를 몰라도 한 업체에만 있는 이름이면('빅맥') uniqueByName 이 찾는다. 정할 수 없으면 null.
   */
  resolveItem(
    item: { name: string; menuName?: string | null; placeName?: string | null },
    lex: Lexicon,
  ): MealServingNutrition | null {
    const brand = item.placeName ? this.brandOfPlace(item.placeName) : null;
    if (item.menuName) {
      const foods = this.resolveWith(item.menuName, brand, lex);
      const own = foods?.find((f) => normalizeTerm(f.name) === normalizeTerm(item.name));
      if (own) return own.nutrition;
    }
    const direct = this.resolveWith(item.name, brand, lex);
    if (direct?.length === 1) return direct[0]!.nutrition;
    const named = this.splitBrandName(item.name);
    const foods = named && this.resolveWith(named.rest, named.brand, lex);
    return foods?.length === 1 ? foods[0]!.nutrition : null;
  }

  /** 업체를 모르는 이름 — 정확히 한 업체에만 있을 때만(isOwnName). 카탈로그로 못 찾은 이름에 쓴다. */
  uniqueByName(name: string, lex: Lexicon): MealServingNutrition | null {
    const { base, kind } = readMenuName(name);
    const full = fullKey(base);
    if (kind !== 'single' || COMBINED.test(base) || full.length < 2) return null;
    const hits = this.brands.flatMap((brand) => {
      const item = pickExact(brand, base, name, (i) => isOwnName(i, full));
      return item ? [{ brand, item }] : [];
    });
    return hits.length === 1 ? servingOf(hits[0]!.brand.name, hits[0]!.item, countOf(name), lex) : null;
  }

  private resolveWith(menuName: string, brand: Brand | null, lex: Lexicon): MenuServingFood[] | null {
    const { base, kind } = readMenuName(menuName);
    if (kind === 'box' || COMBINED.test(base)) return null;
    const count = countOf(menuName);
    const name = base.replace(COUNT, ' ').replace(/\s+/gu, ' ').trim() || base;

    const exact = brand ? pickExact(brand, base, menuName) : null;
    // 조각 수를 적었는데 업체 값이 몇 조각인지 모르면 조각 규칙으로 간다.
    if (brand && exact && (count === null || exact.count !== null)) {
      const nutrition = servingOf(brand.name, exact, count, lex);
      if (nutrition) return this.withSet({ name, nutrition, kind: exact.kind }, kind);
    }
    if (count !== null) {
      const nutrition = kind === 'single' ? pieceServing(base, count) : null;
      return nutrition && [{ name, nutrition, kind: 'chicken' }];
    }
    const donor = brand ? donorBurger(brand, base, lex) : null;
    return donor && this.withSet({ name, nutrition: donor, kind: 'burger' }, kind);
  }

  private withSet(food: MenuServingFood, kind: MenuKind): MenuServingFood[] | null {
    if (kind === 'single') return [food];
    // 세트의 나머지가 감자튀김·콜라라고 볼 수 있는 것은 버거뿐이다.
    if (food.kind !== 'burger') return null;
    return [
      food,
      { name: '감자튀김', nutrition: SET_FRIES, kind: 'other' },
      { name: '콜라', nutrition: null, kind: 'drink' },
    ];
  }

  private brandOfPlace(placeName: string): Brand | null {
    const memo = this.placeMemo.get(placeName);
    if (memo !== undefined) return memo;
    const found = this.splitBrandName(placeName)?.brand ?? null;
    if (this.placeMemo.size >= 2000) this.placeMemo.clear();
    this.placeMemo.set(placeName, found);
    return found;
  }

  // 업체 이름으로 시작하는 글 → 업체와 나머지. 가장 긴 업체 이름을 고른다('던킨도너츠' 가 '던킨' 보다 먼저).
  private splitBrandName(text: string): { brand: Brand; rest: string } | null {
    const words = text.normalize('NFKC').trim();
    let best: { brand: Brand; rest: string; length: number } | null = null;
    for (const brand of this.brands) {
      for (const key of brand.keys) {
        if (best && key.length <= best.length) continue;
        const rest = restAfter(words, key);
        if (rest !== null) best = { brand, rest, length: key.length };
      }
    }
    return best && { brand: best.brand, rest: best.rest };
  }
}

// words 가 key(정규화한 이름)로 시작하고 거기서 말이 끊기면 나머지, 아니면 null.
const restAfter = (words: string, key: string): string | null => {
  let i = 0;
  let matched = 0;
  while (i < words.length && matched < key.length) {
    const ch = normalizeTerm(words[i]!);
    if (ch) {
      if (!key.startsWith(ch, matched)) return null;
      matched += ch.length;
    }
    i += 1;
  }
  if (matched < key.length) return null;
  const rest = words.slice(i);
  return rest === '' || /^[^\p{L}\p{N}]/u.test(rest) || BRAND_TAIL.test(rest) ? rest.trim() : null;
};

const compatible = (menu: FoodClass | null, item: FoodClass): boolean => (menu === null ? item !== 'sauce' : menu === item);

// written 은 메뉴에 적힌 그대로 — base 는 괄호를 뗀 이름이라 '(Grande)'·'(ICED)' 가 없다. accept 는 후보를 더 거를 때.
const pickExact = (
  brand: Brand,
  base: string,
  written: string,
  accept: (item: BrandItem) => boolean = () => true,
): BrandItem | null => {
  const full = fullKey(base);
  const kind = tailKind(full);
  const found = (brand.byKey.get(stripTail(full)) ?? []).filter((i) => compatible(kind, i.kind) && accept(i));
  if (found.length === 0) return null;
  // 온도·크기 — 메뉴에 적힌 것을 고르고, 안 적혔으면 뜨거운 것·작은 것. 그래도 여럿이면 나중에 등록된 행(뒤의 것).
  const iced = ICED.test(written);
  const size = SIZE.exec(written)?.[1]?.toLowerCase() ?? null;
  const rank = (i: BrandItem): number =>
    (size !== null && i.size?.[0] === size[0] ? 0 : 1e6) + (i.iced === iced ? 0 : 1e5) + (i.kind === 'burger' ? 0 : (i.grams ?? 0));
  return found.reduce((best, i) => (rank(i) <= rank(best) ? i : best));
};

const donorBurger = (brand: Brand, base: string, lex: Lexicon): MealServingNutrition | null => {
  const full = fullKey(base);
  const kind = tailKind(full);
  if (kind !== null && kind !== 'burger') return null;
  const shortest = Math.max(DONOR_MIN_LENGTH, Math.ceil(full.length * DONOR_MIN_SHARE));
  for (let length = full.length; length >= shortest; length -= 1) {
    const tail = full.slice(-length);
    const hits = brand.burgers.filter((i) => i.full.endsWith(tail) || (kind === null && (i.key.endsWith(tail) || i.key.startsWith(tail))));
    if (hits.length === 0) continue;
    const servings = hits.flatMap((i) => servingOf(brand.name, i, null, lex) ?? []);
    const mid = (pick: (s: MealServingNutrition) => number | null): number | null => {
      const values = servings.flatMap((s) => pick(s) ?? []);
      return values.length > 0 ? median(values) : null;
    };
    return {
      kcal: mid((s) => s.kcal),
      proteinG: mid((s) => s.proteinG),
      sodiumMg: mid((s) => s.sodiumMg),
      nutritionFrom: hits.length === 1 ? `${brand.name} ${hits[0]!.name}` : `${brand.name} ${tail} ${hits.length}종 중앙값`,
      basis: 'donor_estimate',
    };
  }
  return null;
};
