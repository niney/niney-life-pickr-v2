import { describe, expect, it } from 'vitest';
import { isVegetableSide } from './vegetable-side.js';

const is = (name: string, dishType: string | null, mainIngredient: string | null = 'vegetable') =>
  isVegetableSide({ name, dishType, mainIngredient });

describe('isVegetableSide', () => {
  it('나물·생채·김치·샐러드와 생채소를 센다', () => {
    expect([is('시금치나물', 'namul'), is('오이무침', 'salad'), is('배추김치', 'kimchi'), is('깻잎장아찌', 'kimchi')]).toEqual([true, true, true, true]);
    expect([is('상추쌈', 'other'), is('양배추', 'other'), is('닭가슴살 샐러드', 'salad', 'chicken')]).toEqual([true, true, true]);
  });

  it('곁들임 절임·젓갈·장류와 해물 무침은 세지 않는다', () => {
    for (const name of ['단무지', '쌈무', '치킨무', '오이피클', '할라피뇨']) expect(is(name, 'kimchi')).toBe(false);
    expect([is('젓갈', 'kimchi'), is('명란젓', 'kimchi', 'seafood'), is('오징어무침', 'salad', 'seafood')]).toEqual([false, false, false]);
    expect([is('쌈장', 'other'), is('마늘 소스', 'other')]).toEqual([false, false]);
  });

  it('요리에 든 채소와 분류를 모르는 것은 세지 않는다', () => {
    expect([is('잡채', 'stir_fry'), is('가지 튀김', 'fried'), is('비빔밥', 'rice'), is('채소', null)]).toEqual([false, false, false, false]);
  });
});
