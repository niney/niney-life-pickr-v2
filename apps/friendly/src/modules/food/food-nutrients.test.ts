import { describe, expect, it } from 'vitest';
import { nutrientsPer100gOf, parseNutrientsPer100g } from './food-nutrients.js';

describe('nutrientsPer100gOf', () => {
  it('같은 JSON 은 한 번만 풀어 같은 객체(얼림)를 돌려주고, 값은 parseNutrientsPer100g 와 같다', () => {
    const json = '{"calciumMg":61,"proteinG":20.5,"bogus":"x","ironMg":-1}';
    const a = nutrientsPer100gOf(json);
    expect(a).toEqual(parseNutrientsPer100g(json));
    expect(nutrientsPer100gOf(`${json}`)).toBe(a);
    expect(Object.isFrozen(a)).toBe(true);
    expect(() => {
      (a as Record<string, number>).calciumMg = 1;
    }).toThrow(TypeError);
  });

  it('비었거나 깨진 JSON 은 빈 객체', () => {
    expect(nutrientsPer100gOf(null)).toEqual({});
    expect(nutrientsPer100gOf('')).toEqual({});
    expect(nutrientsPer100gOf('{broken')).toEqual({});
    expect(nutrientsPer100gOf('[1,2]')).toEqual({});
  });
});
