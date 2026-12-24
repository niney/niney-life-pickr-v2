import { describe, expect, it } from 'vitest';
import { buildPublicSearchText, rankPublicSearch, splitSearchWords } from './restaurant-public-search.js';

const row = (over: Partial<Parameters<typeof buildPublicSearchText>[0]> = {}) =>
  buildPublicSearchText({
    name: '양천 칼국수',
    category: '칼국수,만두',
    address: '서울 양천구 목동 1',
    roadAddress: '서울 양천구 목동로 1',
    menuNames: '바지락칼국수\n돼지 국밥\n수육 전골',
    ...over,
  });
const rank = (q: string, includeMenus = true, search = row()) =>
  rankPublicSearch(search, splitSearchWords(q), includeMenus);

describe('restaurant-public-search', () => {
  it('어디서 맞았는지로 순위를 매긴다 — 이름 0, 카테고리·주소 1, 메뉴 2', () => {
    expect(rank('칼국수')).toBe(0);
    expect(rank('만두')).toBe(1);
    expect(rank('목동로')).toBe(1);
    expect(rank('바지락')).toBe(2);
    expect(rank('초밥')).toBeNull();
  });

  it('단어는 모두 맞아야 하고, 서로 다른 칸에서 맞아도 된다', () => {
    expect(rank('양천구 칼국수')).toBe(1);
    expect(rank('목동 돼지국밥')).toBe(2);
    expect(rank('강남구 칼국수')).toBeNull();
  });

  it('includeMenus 가 꺼져 있으면 메뉴에서는 찾지 않는다', () => {
    expect(rank('바지락', false)).toBeNull();
    expect(rank('칼국수', false)).toBe(0);
  });

  it('띄어쓰기가 달라도 찾되, 두 글자는 단어 경계에 걸려 엉뚱하게 맞지 않는다', () => {
    expect(rank('양천칼국수')).toBe(0);
    expect(rank('돼지국밥')).toBe(2);
    expect(rank('육전')).toBeNull();
    // 서로 다른 메뉴가 이어 붙어 맞지 않는다("…칼국수" + "돼지…").
    expect(rank('칼국수돼지')).toBeNull();
  });

  it('영문 대소문자와 자모 분리(NFD) 입력을 가리지 않는다', () => {
    const cafe = row({ name: 'Cafe 봄', category: null, address: null, roadAddress: null, menuNames: null });
    expect(rank('CAFE', true, cafe)).toBe(0);
    expect(rank('칼국수'.normalize('NFD'))).toBe(0);
    expect(rank('라떼', true, cafe)).toBeNull();
  });

  it('빈 검색어는 단어가 없다', () => {
    expect(splitSearchWords(undefined)).toEqual([]);
    expect(splitSearchWords('  ')).toEqual([]);
  });
});
