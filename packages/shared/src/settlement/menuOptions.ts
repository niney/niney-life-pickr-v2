import { matchDrinkKind } from '@repo/api-contract';
import type { ReceiptItemCategoryType, RestaurantPublicDetailType } from '@repo/api-contract';
import { formatMenuPrice, parseMenuPrice } from '@repo/utils';
import type { DraftItem } from '../stores/settlementDraftStore.js';

// 정산 '메뉴에서 추가' 목록(웹·앱 공통) — 등록 메뉴에 메뉴판 사진에서 찾은 메뉴를 이어 붙인다. 화면(창·시트)은 플랫폼마다
// 따로, 무엇을 어떤 순서로 보이고 고르면 어떤 항목이 되는지는 여기 하나로 둔다.

/** 사진 메뉴 묶음 위에 붙이는 말 — 정산은 금액이 전부라 가격을 확인하라고 적는다. */
export const SETTLEMENT_MENU_BOARD_TITLE = '메뉴판 사진에서 찾은 메뉴';
export const SETTLEMENT_MENU_BOARD_NOTE = '사진을 AI가 읽은 것이라 가격이 다를 수 있어요. 금액을 확인해 주세요.';

export interface SettlementMenuOption {
  /** 목록 안에서만 쓰는 키 — 같은 이름이 여러 줄일 수 있다. */
  key: string;
  name: string;
  /** 원. 시가·범위·가격 없음은 null — 고르면 금액을 직접 적는다. */
  price: number | null;
  /** 줄 오른쪽에 보이는 가격. 값으로 못 읽은 표기('시가'·'39,000~49,000원')는 적힌 그대로. */
  priceLabel: string | null;
  /** 메뉴판 사진에서 찾은 메뉴면 그 사진을 올린 날. 등록 메뉴는 null. */
  menuBoard: { uploadedOn: string | null } | null;
}

type MenuSource = Pick<RestaurantPublicDetailType, 'menus' | 'menuBoard'>;

/**
 * 고를 수 있는 메뉴 — 등록 메뉴(가게가 정한 순서) 다음에 메뉴판 사진에만 있는 메뉴. 사진 메뉴 중 값을 못 읽은 것은 뒤로
 * 보낸다: 대개 세트 구성(죽·샐러드…)이라 앞에 두면 팔리는 메뉴가 밀린다.
 */
export const settlementMenuOptions = (detail: MenuSource | null | undefined): SettlementMenuOption[] => {
  if (!detail) return [];
  const registered = detail.menus.map((menu, i) => toOption(`r${i}`, menu.name, menu.price, null));
  const fromPhotos = (detail.menuBoard?.addedMenus ?? []).map((menu, i) =>
    toOption(`b${i}`, menu.name, menu.price, { uploadedOn: menu.uploadedOn }),
  );
  return [
    ...registered,
    ...fromPhotos.filter((option) => option.price !== null),
    ...fromPhotos.filter((option) => option.price === null),
  ];
};

const toOption = (
  key: string,
  name: string,
  rawPrice: string | null,
  menuBoard: SettlementMenuOption['menuBoard'],
): SettlementMenuOption => {
  const price = parseMenuPrice(rawPrice);
  return { key, name, price, priceLabel: price === null ? rawPrice : formatMenuPrice(price), menuBoard };
};

/** 이름으로 찾기 — 띄어쓰기와 대소문자는 가리지 않는다('소 주' 로 적힌 메뉴판이 있다). 빈 검색어면 전부. */
export const searchSettlementMenus = (options: SettlementMenuOption[], query: string): SettlementMenuOption[] => {
  const term = squash(query);
  return term.length === 0 ? options : options.filter((option) => squash(option.name).includes(term));
};

const squash = (text: string): string => text.toLowerCase().replace(/\s+/g, '');

/** 이름 아래 한 줄 — 어느 사진에서 왔는지와, 금액을 직접 적어야 하는지. 덧붙일 말이 없으면 null. */
export const settlementMenuSub = (option: SettlementMenuOption): string | null => {
  const month = /^(\d{4})-(\d{2})/.exec(option.menuBoard?.uploadedOn ?? '');
  const parts = [
    month ? `${month[1]}.${month[2]} 사진` : null,
    option.price === null ? '금액은 직접 입력' : null,
  ].filter(Boolean);
  return parts.length === 0 ? null : parts.join(' · ');
};

/** 고른 메뉴 → 정산 항목 한 줄(수량 1). 값을 모르면 금액 0 — 다음 단계로 넘어가기 전에 적게 된다. */
export const settlementItemFromMenu = (option: SettlementMenuOption): Omit<DraftItem, 'clientId'> => ({
  name: option.name,
  unitPrice: option.price,
  quantity: 1,
  amount: option.price ?? 0,
  category: menuDrinkCategory(option.name) ?? 'UNCATEGORIZED',
  // 화면이 '등록 메뉴 매칭' 으로 보여 준다 — 사진 메뉴는 등록돼 있지 않으니 비운다.
  matchedMenuName: option.menuBoard ? null : option.name,
});

/**
 * 메뉴 이름만 보고 가른 술·음료. 확실하지 않으면 null — 술로 잘못 가르면 안 마신 사람이 그 음식값에서 빠진다. 영수증용
 * 사전(matchDrinkKind)은 낱말이 들어 있기만 하면 잡아서, 메뉴 이름에는 두 가지를 더 거른다: 음식과 묶인 이름
 * ('병맥주 + 만두'·'타코야끼 SET(14알+음료1잔)')과 음식 이름('막걸리술찜'·'잭다니엘 우대갈비').
 */
export const menuDrinkCategory = (
  name: string,
): Extract<ReceiptItemCategoryType, 'ALCOHOL' | 'NON_ALCOHOL'> | null => {
  if (name.includes('+') || FOOD_WORDS.test(name)) return null;
  if (NO_ALCOHOL_WORDS.test(name)) return 'NON_ALCOHOL';
  const category = matchDrinkKind([name])?.category;
  if (category === 'ALCOHOL') return NO_ALCOHOL_MARK.test(name) ? 'NON_ALCOHOL' : 'ALCOHOL';
  return category === 'NON_ALCOHOL' ? 'NON_ALCOHOL' : null;
};

const FOOD_WORDS =
  /찜|국밥|해장국|찌개|전골|파스타|스파게티|피자|치킨|만두|갈비|삼겹|스테이크|카레|볶음|구이|튀김|전병|소바|야끼|쇼콜라|케이크|안주|pcs/i;
const NO_ALCOHOL_WORDS = /논\s*알[콜코]|무\s*알[콜코]|비\s*알[콜코]/;
// '얼그레이 하이볼(논)' — 술 이름 뒤에 붙었을 때만 뜻이 있다.
const NO_ALCOHOL_MARK = /[([]\s*논\s*[)\]]/;
