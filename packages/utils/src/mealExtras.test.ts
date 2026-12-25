import { describe, expect, it } from 'vitest';
import {
  areMealExtrasKnown,
  asksDayExtras,
  asksMealSides,
  isExtrasKnownDay,
  isMealTableFood,
  knownDayExtras,
  mealExtraKindOf,
  mealExtrasDaysNeeded,
  mealExtrasProgressText,
  mealNoExtras,
  mealNoExtrasText,
  type MealExtraFood,
  type MealExtrasEntry,
} from './mealExtras.js';

// 같이 먹은 것 묻기의 규칙 — 무엇이 반찬·유제품·과일인지, 언제 묻는지, 그날 곁들인 것까지 다 아는지. 서버와 웹·앱이 함께 쓴다.

const food = (name: string, over: Partial<MealExtraFood> = {}): MealExtraFood => ({ name, isMain: true, ...over });
const rice = food('공기밥', { dishType: 'rice', isMain: false });
const soup = food('미역국', { dishType: 'soup' });
const kimchi = food('배추김치', { dishType: 'kimchi', mainIngredient: 'vegetable', isMain: false });
const milk = food('우유', { dishType: 'dairy', mainIngredient: 'dairy', isMain: false });
const apple = food('사과', { dishType: 'other', mainIngredient: 'fruit', isMain: false });

describe('무엇이 어느 물음의 답인가', () => {
  it('밥·국·찌개는 반찬을 곁들이는 음식 — 분류가 없으면 이름 끝말로, 그것만으로 한 끼인 것은 뺀다', () => {
    expect([rice, soup, food('김치찌개', { dishType: 'stew' })].every(isMealTableFood)).toBe(true);
    // 목록에서 고르지 않고 친 이름은 분류가 없다.
    expect(['미역국', '김치 찌개', '공기밥', '전복죽', '갈비탕', '미역국(소고기)'].every((n) => isMealTableFood(food(n)))).toBe(true);
    expect(isMealTableFood(food('참치김밥', { dishType: 'rice' }))).toBe(false);
    expect(isMealTableFood(food('초밥'))).toBe(false);
    expect(isMealTableFood(food('크림수프', { dishType: 'soup' }))).toBe(false);
    expect(isMealTableFood(food('짜장면', { dishType: 'noodle' }))).toBe(false);
    // 분류가 있으면 이름보다 분류 — 닭볶음탕은 찜이다.
    expect(isMealTableFood(food('닭볶음탕', { dishType: 'steam' }))).toBe(false);
  });

  it('반찬 — 곁들임으로 적은 음식과, 주식으로 적었어도 김치·나물·생채. 밥·국·음료·소스는 아니다', () => {
    expect(mealExtraKindOf(kimchi)).toBe('side');
    expect(mealExtraKindOf(food('시금치나물', { dishType: 'namul' }))).toBe('side');
    expect(mealExtraKindOf(food('달걀후라이', { dishType: 'pancake', mainIngredient: 'egg', isMain: false }))).toBe('side');
    expect(mealExtraKindOf(food('오징어채', { isMain: false }))).toBe('side');
    expect(mealExtraKindOf(food('제육볶음', { dishType: 'stir_fry' }))).toBeNull();
    expect(mealExtraKindOf(rice)).toBeNull();
    expect(mealExtraKindOf(food('된장국', { isMain: false }))).toBeNull();
    expect(mealExtraKindOf(food('맥주', { dishType: 'alcohol', isMain: false }))).toBeNull();
    expect(mealExtraKindOf(food('칠리소스', { dishType: 'other', isMain: false }))).toBeNull();
  });

  it('유제품·과일 — 음식 자체가 그것일 때만. 요리에 든 치즈·과일, 주스·에이드는 치지 않는다', () => {
    expect(mealExtraKindOf(milk)).toBe('dairy');
    expect(mealExtraKindOf(food('라떼', { dishType: 'beverage', mainIngredient: 'dairy' }))).toBe('dairy');
    expect(mealExtraKindOf(food('요구르트', { dishType: 'bakery', mainIngredient: 'dairy', isMain: false }))).toBe('dairy');
    expect(mealExtraKindOf(food('크림파스타', { dishType: 'noodle', mainIngredient: 'dairy' }))).toBeNull();
    expect(mealExtraKindOf(apple)).toBe('fruit');
    expect(mealExtraKindOf(food('귤', { dishType: null, mainIngredient: 'fruit' }))).toBe('fruit');
    expect(mealExtraKindOf(food('과일샐러드', { dishType: 'salad', mainIngredient: 'fruit' }))).toBe('fruit');
    expect(mealExtraKindOf(food('자몽에이드', { dishType: 'beverage', mainIngredient: 'fruit', isMain: false }))).toBeNull();
    expect(mealExtraKindOf(food('파인애플볶음밥', { dishType: 'rice', mainIngredient: 'fruit' }))).toBeNull();
  });

  it("그 종류의 음식을 넣으면 '없음'은 풀린다", () => {
    expect(mealNoExtras(['fruit', 'side', '모르는 값'], [rice, soup])).toEqual(['side', 'fruit']);
    expect(mealNoExtras(['side', 'dairy', 'fruit'], [soup, kimchi, milk])).toEqual(['fruit']);
  });
});

describe('언제 묻는가', () => {
  it('반찬은 밥·국·찌개를 손으로 적은 끼니에만 — 사진에서 찾은 끼니는 상이 다 보인다', () => {
    expect(asksMealSides([soup, rice])).toBe(true);
    expect(asksMealSides([food('짜장면', { dishType: 'noodle' })])).toBe(false);
    expect(asksMealSides([{ ...soup, source: 'recognized' }, rice])).toBe(false);
    expect(asksMealSides([])).toBe(false);
  });

  it('우유·과일은 그날이 거의 끝났을 때 — 지난날이면 언제나, 오늘이면 저녁·야식(늦은 오후부터)이나 밤에 적을 때', () => {
    const at = (hour: number) => new Date(2026, 11, 22, hour, 30);
    const today = '2026-12-22';
    expect(asksDayExtras({ date: '2026-12-21', slot: 'breakfast', now: at(9) })).toBe(true);
    expect(asksDayExtras({ date: today, slot: 'breakfast', now: at(9) })).toBe(false);
    expect(asksDayExtras({ date: today, slot: 'lunch', now: at(18) })).toBe(false);
    expect(asksDayExtras({ date: today, slot: 'dinner', now: at(19) })).toBe(true);
    // 저녁을 낮에 미리 적거나, 자정 넘어 적은 야식(새 날이 막 시작됐다)은 아직 이르다.
    expect(asksDayExtras({ date: today, slot: 'dinner', now: at(12) })).toBe(false);
    expect(asksDayExtras({ date: today, slot: 'late_night', now: at(1) })).toBe(false);
    expect(asksDayExtras({ date: today, slot: 'lunch', now: at(22) })).toBe(true);
    expect(asksDayExtras({ date: '2026-12-23', slot: 'dinner', now: at(22) })).toBe(false);
    expect(asksDayExtras({ date: '', slot: 'dinner', now: at(22) })).toBe(false);
  });
});

describe('그날 곁들인 것까지 다 아는가', () => {
  const entry = (items: MealExtraFood[], noExtras: string[] = []): MealExtrasEntry => ({ items, noExtras });

  it('우유·과일은 그날 어느 끼니에서든 먹었거나 없음이라고 답하면 안다', () => {
    expect(knownDayExtras([entry([soup])])).toEqual([]);
    expect(knownDayExtras([entry([soup, milk]), entry([rice], ['fruit'])])).toEqual(['dairy', 'fruit']);
  });

  it('밥·국·찌개를 적은 끼니마다 반찬을, 하루에 한 번 우유·과일을 알아야 한다', () => {
    const noDay = ['dairy', 'fruit'];
    expect(isExtrasKnownDay([])).toBe(false);
    expect(isExtrasKnownDay([entry([soup, rice], ['side', ...noDay])])).toBe(true);
    expect(isExtrasKnownDay([entry([soup, rice, kimchi], noDay)])).toBe(true);
    // 두 끼 가운데 한 끼의 반찬을 모르면 아직.
    expect(isExtrasKnownDay([entry([soup], ['side', ...noDay]), entry([soup, rice])])).toBe(false);
    // 반찬을 물을 일이 없는 끼니(면·사진)는 그대로 안다.
    expect(isExtrasKnownDay([entry([food('라면', { dishType: 'noodle' })], noDay)])).toBe(true);
    expect(isExtrasKnownDay([entry([{ ...soup, source: 'recognized' }], noDay)])).toBe(true);
    expect(isExtrasKnownDay([entry([soup, kimchi, milk])])).toBe(false);
  });

  it('평균에 넣은 날의 70% 를 알면 충분하다', () => {
    expect([4, 6, 10, 13, 20].map(mealExtrasDaysNeeded)).toEqual([3, 5, 7, 10, 14]);
    expect(areMealExtrasKnown(9, 13)).toBe(false);
    expect(areMealExtrasKnown(10, 13)).toBe(true);
    expect(areMealExtrasKnown(0, 0)).toBe(false);
  });

  it('안내와 상세 한 줄', () => {
    expect(mealExtrasProgressText(0, 13)).toContain('13일 중 10일쯤');
    expect(mealExtrasProgressText(3, 13)).toContain('13일 중 3일이에요. 10일쯤 되면');
    // '진짜 부족인지 분명하게'는 단정하는 말투라 누그러뜨렸다(2026-12-25).
    expect(mealExtrasProgressText(0, 13)).toMatch(/부족인지 더 정확하게 볼 수 있어요.$/);
    expect(mealNoExtrasText(['fruit', 'dairy', 'side'])).toBe('반찬 없음 · 이날 우유·과일 없음');
    expect(mealNoExtrasText(['fruit'])).toBe('이날 과일 없음');
    expect(mealNoExtrasText([])).toBeNull();
    expect(mealNoExtrasText(undefined)).toBeNull();
  });
});
