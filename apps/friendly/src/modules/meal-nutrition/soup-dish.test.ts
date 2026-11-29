import { describe, expect, it } from 'vitest';
import { normalizeTerm } from '../../lib/text.js';
import { isSoupDish } from './soup-dish.js';

const soup = (name: string, dishType: string | null = null): boolean => isSoupDish({ dishType, nameNorm: normalizeTerm(name) });

describe('isSoupDish', () => {
  it('국·탕·찌개·전골 — 조리형태로, 그리고 밥·찜·면으로 분류된 것은 이름 끝으로', () => {
    expect(soup('김치찌개', 'stew')).toBe(true);
    expect(soup('미역국', 'soup')).toBe(true);
    expect(soup('돼지국밥', 'rice')).toBe(true);
    expect(soup('닭볶음탕', 'steam')).toBe(true);
    expect(soup('떡만두국', 'noodle')).toBe(true);
    expect(soup('비빔밥', 'rice')).toBe(false);
    expect(soup('제육볶음', 'stir_fry')).toBe(false);
  });

  it('면은 국물째 내는 것만 — 비빔·볶음·짜장과 국물 없는 만두·파스타는 아니다', () => {
    for (const name of ['라면', '짬뽕', '칼국수', '바지락 칼국수', '우동', '잔치국수', '쌀국수', '수제비', '냉면', '물냉면', '울면']) {
      expect(soup(name, 'noodle'), name).toBe(true);
    }
    for (const name of ['비빔냉면', '회냉면', '비빔국수', '볶음 우동', '짜장면', '쫄면', '스파게티', '군만두', '막국수', '콩국수', '라볶이']) {
      expect(soup(name, 'noodle'), name).toBe(false);
    }
    // 분류가 비어 있어도 이름으로.
    expect(soup('고추짬뽕면')).toBe(true);
  });
});
