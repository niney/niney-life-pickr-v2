import { describe, expect, it } from 'vitest';
import {
  extrasKnownDates,
  mealExtraDefaultNames,
  noExtrasDates,
  noExtrasToJson,
  parseNoExtras,
  pickMealExtraChoices,
} from './meal-extras.js';
import type { FrequentDefault, FrequentOccurrence } from './meal-frequent.js';

// 같이 먹은 것 묻기의 서버 쪽 — 칩으로 낼 음식 고르기와 '없음' 답 읽기(순수 함수, DB 없음). 라우트는 meal.route.test.ts.

const NOW = new Date('2026-12-22T10:00:00.000Z');
const occurrence = (entryId: string, name: string, over: Partial<FrequentOccurrence> = {}): FrequentOccurrence => ({
  entryId,
  eatenAt: new Date('2026-12-20T03:00:00.000Z'),
  eatenDate: '2026-12-20',
  slot: 'lunch',
  name,
  nameNorm: name.replace(/\s+/g, ''),
  foodId: null,
  dishType: null,
  mainIngredient: null,
  cuisine: null,
  isMain: false,
  portion: null,
  servings: null,
  portionSource: null,
  kcal: null,
  ...over,
});
const fallback = (name: string, over: Partial<FrequentDefault> = {}): FrequentDefault => ({
  name,
  nameNorm: name,
  foodId: `f-${name}`,
  dishType: null,
  mainIngredient: null,
  cuisine: null,
  kcal: 30,
  ...over,
});
const DEFAULTS = {
  side: ['배추김치', '깍두기', '시금치나물'].map((n) => fallback(n)),
  dairy: [fallback('우유', { dishType: 'dairy', mainIngredient: 'dairy' }), fallback('요거트', { foodId: null })],
  fruit: [fallback('귤', { mainIngredient: 'fruit' }), fallback('참외', { foodId: null })],
};

describe('mealExtraDefaultNames', () => {
  it('과일은 철에 맞춘다 — 겨울에 수박을 묻지 않는다', () => {
    expect(mealExtraDefaultNames('2026-12-22').fruit).toContain('귤');
    expect(mealExtraDefaultNames('2026-02-01').fruit).toContain('귤');
    expect(mealExtraDefaultNames('2026-04-01').fruit).toContain('딸기');
    expect(mealExtraDefaultNames('2026-07-15').fruit).toContain('수박');
    expect(mealExtraDefaultNames('2026-10-01').fruit).toContain('배');
    expect(mealExtraDefaultNames('2026-07-15').side).toEqual(mealExtraDefaultNames('2026-12-22').side);
  });
});

describe('pickMealExtraChoices', () => {
  it('밥상에서 두 번 넘게 곁들인 반찬이 먼저, 나머지는 기본 — 한 번뿐인 것·치킨에 딸린 것은 칩이 되지 않는다', () => {
    const rice = (entryId: string) => occurrence(entryId, '공기밥', { dishType: 'rice' });
    const choices = pickMealExtraChoices(
      [
        ...['a', 'b'].flatMap((id) => [
          rice(id),
          occurrence(id, '깍두기', { dishType: 'kimchi' }),
          // 주식으로 적었어도 김치는 반찬으로 낸다.
          occurrence(id, '오이소박이', { dishType: 'kimchi', isMain: true }),
        ]),
        occurrence('a', '멸치볶음', { dishType: 'stir_fry' }),
        ...['c', 'd'].flatMap((id) => [
          occurrence(id, '치킨', { dishType: 'fried', isMain: true }),
          occurrence(id, '치킨무', { dishType: 'kimchi' }),
        ]),
      ],
      DEFAULTS,
      NOW,
    );
    expect(choices.side.map((c) => [c.name, c.count, c.from])).toEqual([
      ['깍두기', 2, 'history'],
      ['오이소박이', 2, 'history'],
      ['배추김치', 0, 'default'],
      ['시금치나물', 0, 'default'],
    ]);
    expect(Object.values(choices).flat().every((c) => !c.isMain)).toBe(true);
  });

  it('유제품·과일은 끼니를 가리지 않고, 카탈로그에 없는 이름도 그 종류로 읽히게 분류를 붙인다', () => {
    const latte = (id: string) => occurrence(id, '카페라떼', { dishType: 'beverage', mainIngredient: 'dairy', isMain: true });
    const choices = pickMealExtraChoices([latte('a'), latte('b')], DEFAULTS, NOW);
    expect(choices.dairy).toEqual([
      expect.objectContaining({ name: '카페라떼', isMain: false, dishType: 'beverage', from: 'history' }),
      expect.objectContaining({ name: '우유', dishType: 'dairy', mainIngredient: 'dairy' }),
      expect.objectContaining({ name: '요거트', foodId: null, dishType: 'dairy', mainIngredient: 'dairy' }),
    ]);
    expect(choices.fruit).toEqual([
      expect.objectContaining({ name: '귤', dishType: null, mainIngredient: 'fruit' }),
      expect.objectContaining({ name: '참외', mainIngredient: 'fruit' }),
    ]);
  });
});

describe("'없음' 답 저장값", () => {
  it('깨졌거나 모르는 값은 버리고, 답이 없으면 null 로 둔다', () => {
    expect(parseNoExtras('["fruit","side","x"]')).toEqual(['side', 'fruit']);
    for (const bad of [null, undefined, '', '{', '"side"', '{"side":true}']) expect(parseNoExtras(bad)).toEqual([]);
    expect(noExtrasToJson([])).toBeNull();
    expect(noExtrasToJson(['side', 'fruit'])).toBe('["side","fruit"]');
  });

  it('곁들인 것까지 아는 날만 고른다 — 같은 날 기록을 함께 본다', () => {
    const table = [{ name: '미역국', dishType: 'soup', mainIngredient: null, isMain: true, source: 'manual' }];
    const noodle = [{ name: '라면', dishType: 'noodle', mainIngredient: null, isMain: true, source: 'manual' }];
    const known = extrasKnownDates([
      { eatenDate: '2026-12-20', noExtrasJson: '["side"]', items: table },
      { eatenDate: '2026-12-20', noExtrasJson: '["dairy","fruit"]', items: noodle },
      { eatenDate: '2026-12-21', noExtrasJson: '["dairy","fruit"]', items: table },
      { eatenDate: '2026-12-22', noExtrasJson: null, items: noodle },
    ]);
    expect([...known]).toEqual(['2026-12-20']);
  });

  it("우유·과일을 '없음'이라고 답한 날 — 같은 날 다른 끼니에 먹었으면 빼고, 반찬은 날마다가 아니라 세지 않는다", () => {
    const soup = [{ name: '미역국', dishType: 'soup', mainIngredient: null, isMain: true, source: 'manual' }];
    const fruit = [{ name: '귤', dishType: 'other', mainIngredient: 'fruit', isMain: false, source: 'manual' }];
    const none = noExtrasDates([
      { eatenDate: '2026-12-20', noExtrasJson: '["side","dairy","fruit"]', items: soup },
      // 점심에 '과일 없음'이라고 답하고 저녁에 귤을 먹었다.
      { eatenDate: '2026-12-21', noExtrasJson: '["dairy","fruit"]', items: soup },
      { eatenDate: '2026-12-21', noExtrasJson: null, items: fruit },
      { eatenDate: '2026-12-22', noExtrasJson: null, items: soup },
    ]);
    expect([...none].map(([kind, dates]) => [kind, [...dates]])).toEqual([
      ['dairy', ['2026-12-20', '2026-12-21']],
      ['fruit', ['2026-12-20']],
    ]);
  });
});
