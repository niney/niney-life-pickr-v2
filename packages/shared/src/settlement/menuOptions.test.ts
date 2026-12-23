import { describe, expect, it } from 'vitest';
import type { MenuItemType, RestaurantPublicDetailType } from '@repo/api-contract';
import {
  menuDrinkCategory,
  searchSettlementMenus,
  settlementItemFromMenu,
  settlementMenuOptions,
  settlementMenuSub,
} from './menuOptions.js';

const menu = (name: string, price: string | null): MenuItemType => ({
  name,
  price,
  description: null,
  recommend: null,
  imageUrls: [],
});

const detail = (
  menus: MenuItemType[],
  photos: { name: string; price: string | null; uploadedOn?: string | null }[] = [],
): Pick<RestaurantPublicDetailType, 'menus' | 'menuBoard'> => ({
  menus,
  menuBoard: {
    images: [],
    addedMenus: photos.map((p) => ({ description: null, uploadedOn: '2026-10-19', ...p })),
    newerPrices: [],
  },
});

describe('settlementMenuOptions', () => {
  it('등록 메뉴 다음에 사진 메뉴를 잇고, 사진 메뉴 중 값을 모르는 것은 뒤로 보낸다', () => {
    const options = settlementMenuOptions(
      detail([menu('부산오뎅탕', '19000')], [
        { name: '죽', price: null },
        { name: '해물라면', price: '10000' },
        { name: '산낙지', price: '시가' },
        { name: '참이슬', price: '5000' },
      ]),
    );
    expect(options.map((o) => [o.name, o.priceLabel, o.menuBoard?.uploadedOn])).toEqual([
      ['부산오뎅탕', '19,000원', undefined],
      ['해물라면', '10,000원', '2026-10-19'],
      ['참이슬', '5,000원', '2026-10-19'],
      ['죽', null, '2026-10-19'],
      ['산낙지', '시가', '2026-10-19'],
    ]);
    expect(new Set(options.map((o) => o.key)).size).toBe(options.length);
  });

  it('메뉴판 사진이 없거나 아직 못 받았으면 있는 것만', () => {
    expect(settlementMenuOptions(undefined)).toEqual([]);
    expect(settlementMenuOptions({ menus: [menu('국밥', '9,000원')] }).map((o) => o.name)).toEqual(['국밥']);
  });

  it('찾기는 띄어쓰기와 대소문자를 가리지 않는다', () => {
    const options = settlementMenuOptions(detail([menu('소 주', '5000'), menu('ICE라떼', '4000')]));
    expect(searchSettlementMenus(options, '소주').map((o) => o.name)).toEqual(['소 주']);
    expect(searchSettlementMenus(options, 'ice').map((o) => o.name)).toEqual(['ICE라떼']);
    expect(searchSettlementMenus(options, '  ')).toHaveLength(2);
  });

  it('아랫줄은 사진을 올린 달과 금액을 적어야 하는지', () => {
    const [registered, priced, unpriced, undated] = settlementMenuOptions(
      detail([menu('국밥', '9000')], [
        { name: '참이슬', price: '5000' },
        { name: '산낙지', price: '시가', uploadedOn: '2025-03-02' },
        { name: '죽', price: null, uploadedOn: null },
      ]),
    );
    expect(settlementMenuSub(registered!)).toBeNull();
    expect(settlementMenuSub(priced!)).toBe('2026.10 사진');
    expect(settlementMenuSub(unpriced!)).toBe('2025.03 사진 · 금액은 직접 입력');
    expect(settlementMenuSub(undated!)).toBe('금액은 직접 입력');
  });
});

describe('settlementItemFromMenu', () => {
  const pick = (name: string, price: string | null) =>
    settlementItemFromMenu(settlementMenuOptions(detail([menu(name, price)]))[0]!);

  it('가격이 있으면 수량 1 의 금액까지 채운다', () => {
    expect(pick('부산오뎅탕', '19,000원')).toEqual({
      name: '부산오뎅탕',
      unitPrice: 19_000,
      quantity: 1,
      amount: 19_000,
      category: 'UNCATEGORIZED',
      matchedMenuName: '부산오뎅탕',
    });
  });

  it('사진 메뉴는 등록 메뉴와 이어진 것으로 적지 않는다', () => {
    const [option] = settlementMenuOptions(detail([], [{ name: '참이슬', price: '5000' }]));
    expect(settlementItemFromMenu(option!)).toMatchObject({ name: '참이슬', amount: 5_000, matchedMenuName: null });
  });

  it('범위 가격은 이어 붙이지 않고 금액을 비운다', () => {
    expect(pick('화덕족발', '39,000~49,000원')).toMatchObject({ unitPrice: null, amount: 0 });
    expect(pick('산낙지', '시가')).toMatchObject({ unitPrice: null, amount: 0 });
  });

  it('술과 음료는 분류까지 붙인다', () => {
    expect(pick('참이슬', '5000').category).toBe('ALCOHOL');
    expect(pick('제로콜라 355ml', '2000').category).toBe('NON_ALCOHOL');
  });
});

// 실제 식당 메뉴에서 고른 이름들.
describe('menuDrinkCategory', () => {
  it.each(['소주/맥주', '[상쾌한] 생맥주', '짐빔 하이볼', '화요 25% Set', '하우스 와인 (레드/화이트)', '아유 카페 로컬 수제 라거'])(
    '술: %s',
    (name) => expect(menuDrinkCategory(name)).toBe('ALCOHOL'),
  );

  it.each([
    '사이다/콜라',
    '코카콜라 제로 355ml',
    '[팝콘엔] 콜라',
    '아메리카노(ICE)',
    '얼그레이 하이볼(논)',
    '패션후르츠하이볼(무알콜0%)',
    '카스제로 (논알콜)',
  ])('음료: %s', (name) => expect(menuDrinkCategory(name)).toBe('NON_ALCOHOL'));

  it.each([
    '아스파라거스',
    '갸또쇼콜라',
    '홍가리비 막걸리술찜',
    '잭다니엘 우대갈비 찜',
    '삿포로 카레 뼈 해장국',
    '소주, 와인에 굿 냄비크림파스타',
    '기린 병맥주 + 마라만두',
    '[1인]타코야끼 SET(14알+음료1잔)',
    '치즈오븐스파게티 + 코카콜라(M)',
  ])('가르지 않음: %s', (name) => expect(menuDrinkCategory(name)).toBeNull());
});
