// 공개 맛집 검색어(q) 비교 — DB 를 모르는 순수 함수. 가게마다 비교용 글자를 베이스 캐시(restaurant-public-base)에
// 한 번 만들어 두고, 요청마다 단어를 맞춰 본다.

interface SearchField {
  // 소문자로 접은 원문.
  text: string;
  // 띄어쓰기를 없앤 것 — "돼지국밥" 으로 "돼지 국밥" 을, "양천칼국수" 로 "양천 칼국수" 를 찾는다.
  compact: string;
}

export interface PublicSearchText {
  name: SearchField;
  // 카테고리·지번 주소·도로명 주소
  place: SearchField;
  menu: SearchField;
}

// 붙여 쓴 글자로도 맞춰 보는 최소 길이. 두 글자는 단어 경계에 걸려 엉뚱하게 맞는다("수육 전골" 의 "육전").
const COMPACT_MIN_LENGTH = 3;

const fold = (s: string): string => s.normalize('NFKC').toLowerCase();

// 항목 사이는 줄바꿈으로 남겨 서로 다른 메뉴·필드가 이어 붙어 맞는 일이 없게 한다.
const toField = (parts: ReadonlyArray<string | null>): SearchField => {
  const text = fold(parts.filter((p): p is string => !!p).join('\n'));
  return { text, compact: text.replace(/[^\S\n]+/g, '') };
};

export const buildPublicSearchText = (row: {
  name: string;
  category: string | null;
  address: string | null;
  roadAddress: string | null;
  menuNames: string | null;
}): PublicSearchText => ({
  name: toField([row.name]),
  place: toField([row.category, row.address, row.roadAddress]),
  menu: toField([row.menuNames]),
});

export const splitSearchWords = (q: string | undefined): string[] =>
  fold(q ?? '')
    .split(/\s+/)
    .filter(Boolean);

const has = (field: SearchField, word: string): boolean =>
  field.text.includes(word) || (word.length >= COMPACT_MIN_LENGTH && field.compact.includes(word));

// 모든 단어가 맞으면 순위(작을수록 앞), 하나라도 못 찾으면 null.
//   0 = 전부 가게 이름에서, 1 = 이름·카테고리·주소에서, 2 = 메뉴까지 봐야 맞음
export const rankPublicSearch = (
  search: PublicSearchText,
  words: readonly string[],
  includeMenus: boolean,
): 0 | 1 | 2 | null => {
  if (words.every((w) => has(search.name, w))) return 0;
  const inPlace = (w: string) => has(search.name, w) || has(search.place, w);
  if (words.every(inPlace)) return 1;
  if (includeMenus && words.every((w) => inPlace(w) || has(search.menu, w))) return 2;
  return null;
};
