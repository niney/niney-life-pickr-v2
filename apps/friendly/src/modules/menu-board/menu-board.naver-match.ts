import { createHash } from 'node:crypto';
import { LRUCache } from 'lru-cache';
import type {
  MenuBoardItemType,
  MenuBoardMenuType,
  MenuBoardPriceCheckType,
  MenuItemType,
  NaverMenuBoardImageType,
  NaverMenuBoardReadFailureType,
  NaverPlaceDataType,
  RestaurantPublicMenuBoardType,
} from '@repo/api-contract';
import { MENU_BOARD_PROMPT_VERSION } from './menu-board.prompt.js';
import { coreName, levenshtein, normalizeName, parsePrice } from './menu-board.score.js';

// 네이버 메뉴판 사진에서 읽은 메뉴를 등록 메뉴와 짝짓는다(순수 함수 — 저장 때·자동 읽기 뒤·프리뷰가 같이 쓴다).
// 이름이 같거나(표기·크기 차이뿐), 이름이 겹치면서 가격까지 맞을 때만 같은 메뉴로 본다. 결과의 origin 이 구분값:
//   'menu-board' 등록 메뉴에 없고 사진에만 있는 메뉴 / 'registered' 등록 메뉴와 같은 메뉴(사진은 확인·가격 비교용).

// 한글 이름에 붙은 영문 병기('커플 세트 Couple SET')는 짝지을 때만 뺀다 — 등록 메뉴는 대개 한글만 적는다.
export const menuMatchName = (name: string): string =>
  /[가-힣]/.test(name)
    ? name.replace(/[A-Za-z][A-Za-z'&.\s]*[A-Za-z]/g, ' ').replace(/\s+/g, ' ').trim() || name
    : name;

export const menuBoardPriceCheck = (
  registeredPrice: string | null,
  photoPrice: string | null,
): MenuBoardPriceCheckType => {
  if (registeredPrice?.includes('~')) return 'range'; // 크기별 범위('39,000~49,000원') — 사진 쪽은 크기마다 따로라 한 값과 견줄 수 없다
  const expected = parsePrice(registeredPrice);
  const got = parsePrice(photoPrice);
  if (expected === null || got === null) return 'unknown';
  return expected === got ? 'same' : 'different';
};

// 올린 날짜 최근 순(모르면 뒤) — 같은 메뉴가 옛 가격판에도 있으면 최근 사진 것을 쓴다.
const newestFirst = (images: NaverMenuBoardImageType[]): NaverMenuBoardImageType[] =>
  images
    .map((image, index) => ({ image, index }))
    .sort(
      (a, b) =>
        (b.image.uploadedOn ?? '').localeCompare(a.image.uploadedOn ?? '') || a.index - b.index,
    )
    .map(({ image }) => image);

// 같은 입력의 짝은 다시 계산하지 않는다 — 크롤 한 번에 중간 저장(partial)·최종 저장이 같은 입력으로 짝짓는다(2026-11 검토).
// 짝짓기는 순수 함수라 입력(등록 메뉴 이름·가격, 사진 주소·올린 날·읽은 항목)의 해시를 키로 최근 몇 개만 들고 있다.
// 돌려줄 때는 항목을 복사한다(호출측이 고쳐도 기억한 값은 그대로).
const MATCH_MEMO_MAX = 16;
const matchMemo = new LRUCache<string, MenuBoardMenuType[]>({ max: MATCH_MEMO_MAX });

// undefined 와 null 을 가른다(결과 항목이 값을 그대로 옮기므로) — JSON 배열은 undefined 를 null 로 바꾼다.
const keyPart = (v: string | null | undefined): string | null => (v === undefined ? '\u0000undefined' : v);

const matchInputKey = (registered: Pick<MenuItemType, 'name' | 'price'>[], images: NaverMenuBoardImageType[]): string =>
  createHash('sha1')
    .update(
      JSON.stringify([
        registered.map((m) => [m.name, keyPart(m.price)]),
        images.map((im) => [
          im.url,
          keyPart(im.uploadedOn),
          (im.read?.items ?? []).map((it) => [it.name, keyPart(it.price), keyPart(it.description)]),
        ]),
      ]),
    )
    .digest('base64');

export const buildMenuBoardMenus = (
  registered: Pick<MenuItemType, 'name' | 'price'>[],
  images: NaverMenuBoardImageType[],
): MenuBoardMenuType[] => {
  if (!images.some((im) => (im.read?.items?.length ?? 0) > 0)) return [];
  const key = matchInputKey(registered, images);
  let menus = matchMemo.get(key);
  if (!menus) {
    menus = matchMenuBoardMenus(registered, images);
    matchMemo.set(key, menus);
  }
  return menus.map((m) => ({ ...m }));
};

// ── 짝짓기 규칙 ─────────────────────────────────────────────────────────────
// 2026-12 최근 등록 12곳(사진 41장)을 눈으로 대조해 고쳤다. 예전 규칙(채점기의 이름 유사도)은 가격을 안 봐서 두 방향으로
// 틀렸다 — '청수갈비 250g' 을 등록 메뉴 '청수갈비' 와 다르다고 하고, '버섯크림파스타'·'냉라멘' 은 끝말이 같다고 등록 메뉴
// '파스타'·'라멘' 으로 묶어 숨겼다.

// 용량·수량('250g' '1.25L' '2인분' '1마리')과 크기 낱말('대' '(中)' '(단품)') — 같은 메뉴의 크기 표시라 이름에서 뺀다.
const AMOUNT =
  /\d+(?:[.,]\d+)?\s*(?:kg|g|그램|ml|㎖|l|리터|cc|pcs?|p|ea|인분|인|人|마리|개|병|잔|호|조각)(?![a-z가-힣])/giu;
const SIZE_WORD = /(?:^|[\s(（[-])(?:특대|대|중|소|大|中|小|곱빼기|보통|[sml])(?=$|[\s)）\]])|[(（](?:단품|세트)[)）]/giu;
const DECOR = /[\p{Extended_Pictographic}\uFE0F\u200D]/gu;
const SURCHARGE = /\+\s*\d[\d,]*\s*원/gu; // '순살변경가능+4500원'
// 가게마다 달리 적는 말.
const SPELLING: readonly [RegExp, string][] = [
  [/모둠/gu, '모듬'],
  [/스윗/gu, '스위트'],
  [/까스|까츠|가츠/gu, '가스'],
  [/쥬스/gu, '주스'],
  [/소세지/gu, '소시지'],
  [/生/gu, '생'],
  [/닭도리탕/gu, '닭볶음탕'],
  [/^\s*수제\s*/u, ''],
];

interface MatchKeys {
  raw: string; // 적힌 이름 그대로(기호·띄어쓰기만 뺀 것)
  full: string; // 크기 표시를 뺀 이름
  core: string; // 괄호 속까지 뺀 이름
  lead: string; // 첫 괄호 앞 — '반반반(크리+양념)순살변경가능' 의 '반반반'
  inner: string[]; // 대괄호 속 — '고소한 한끼 [들깨 된장전골]' 의 '들깨된장전골'
  combo: boolean; // 괄호 밖에 '+' 로 이은 세트 — 낱개 메뉴와 이름이 겹쳐도 같은 메뉴가 아니다
}

const matchKeys = (name: string): MatchKeys => {
  let text = menuMatchName(name).normalize('NFKC').replace(DECOR, '').replace(SURCHARGE, '');
  for (const [from, to] of SPELLING) text = text.replace(from, to);
  const raw = normalizeName(text);
  const sized = text.replace(AMOUNT, ' ').replace(SIZE_WORD, ' ');
  const full = normalizeName(sized) || raw;
  const lead = normalizeName(sized.split(/[(（[]/u)[0] ?? '');
  return {
    raw,
    full,
    core: coreName(sized) || full,
    lead: lead.length >= 2 ? lead : '',
    inner: [...sized.matchAll(/\[([^\]]+)\]/gu)].map((m) => normalizeName(m[1]!)).filter((s) => s.length >= 3),
    combo: /\+/u.test(text.replace(/[(（[][^)）\]]*[)）\]]/gu, '')),
  };
};

// 등록 가격과 사진 가격 — 'hit' 같은 값(범위 안) / 'miss' 다른 값 / 'unknown' 어느 한쪽을 모름.
type PriceFit = 'hit' | 'miss' | 'unknown';
const priceFit = (registeredPrice: string | null | undefined, got: number | null): PriceFit => {
  if (got === null || !registeredPrice) return 'unknown';
  if (registeredPrice.includes('~')) {
    const [low, high] = registeredPrice.split('~').map((part) => parsePrice(part));
    if (low == null || high == null) return 'unknown';
    return got >= low && got <= high ? 'hit' : 'miss';
  }
  const expected = parsePrice(registeredPrice);
  return expected === null ? 'unknown' : expected === got ? 'hit' : 'miss';
};

// 같은 메뉴의 다른 크기인지 — 크기 표시(와 괄호 속 설명)를 빼면 이름이 같다.
const sameButSize = (a: MatchKeys, b: MatchKeys): boolean =>
  a.full === b.full || a.core === b.core || a.full === b.core || a.core === b.full;

const isSubsequence = (short: string, long: string): boolean => {
  let i = 0;
  for (const ch of long) if (ch === short[i]) i += 1;
  return i === short.length;
};

// 자모 단위 유사도 — '찹쌀순대'·'찹살순대', '메론'·'멜론' 같은 표기 차이는 자모 하나라 0.9 안팎이고, '치즈라볶이'·'치즈떡볶이'
// 처럼 말이 다르면 0.8 아래로 떨어진다(글자 단위로는 둘 다 한 글자 차이라 가르지 못한다).
const jamoSimilarity = (a: string, b: string): number => {
  const [ja, jb] = [Array.from(a.normalize('NFD')), Array.from(b.normalize('NFD'))];
  const longest = Math.max(ja.length, jb.length);
  return longest === 0 || Math.abs(ja.length - jb.length) / longest > 0.15 ? 0 : 1 - levenshtein(ja, jb) / longest;
};

// 이름이 겹치는 정도(같지는 않은 두 이름). 이름만으로는 다른 메뉴일 수 있어('라멘'·'냉라멘', '물냉면'·'불냉면') 가격이
// 맞을수록 느슨하게, 다를수록 엄격하게 본다. 같은 메뉴로 보지 않으면 0.
const overlap = (a: string, b: string, fit: PriceFit): number => {
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  if (short.length < 2) return 0;
  const coverage = short.length / long.length;
  const bonus = coverage * 0.1;
  if (coverage >= 0.8) {
    const similarity = jamoSimilarity(a, b);
    if (similarity >= (fit === 'hit' ? 0.85 : 0.88) && (fit === 'hit' || short.length >= 5)) return 0.75 + bonus;
  }
  // 꾸밈말은 앞에 붙는다('30년 쉐프 전통의 맛 진국 닭한마리').
  if (long.endsWith(short)) {
    const ok =
      fit === 'hit'
        ? short.length >= 3 || coverage >= 0.5
        : fit === 'unknown'
          ? short.length >= 4 && coverage >= 0.5
          : short.length >= 5 && coverage >= 0.6;
    if (ok) return 0.65 + bonus;
  }
  // 뒷말을 줄여 적기도 한다('불닭' ↔ '불닭치킨', '봉골레' ↔ '봉골레파스타').
  if (long.startsWith(short)) {
    const ok = fit === 'hit' ? coverage >= 0.4 : fit === 'unknown' && short.length >= 4 && coverage >= 0.6;
    if (ok) return 0.6 + bonus;
  }
  // 몇 글자만 끼어든 이름('소갈비 전골' ↔ '소갈비 수육전골').
  if (fit !== 'miss' && short.length >= 4 && coverage >= 0.7 && short[0] === long[0] && isSubsequence(short, long)) {
    return 0.55 + bonus;
  }
  return 0;
};

// 등록 메뉴와 읽은 항목의 짝 점수. 0 이면 같은 메뉴로 보지 않는다. vague 는 여러 메뉴에 걸치는 이름이라 이름이 겹치는
// 것만으로는 잇지 않는다는 뜻(아래 isVague).
const pairScore = (reg: MatchKeys, item: MatchKeys, fit: PriceFit, vague: boolean): number => {
  if (reg.raw === item.raw) return 1;
  if (sameButSize(reg, item)) return fit === 'hit' ? 0.97 : 0.9;
  if (reg.inner.some((s) => s === item.full || s === item.core)) return fit === 'hit' ? 0.95 : 0.88;
  if (vague || reg.combo !== item.combo) return 0;
  let best = 0;
  for (const a of new Set([reg.full, reg.core, reg.lead])) {
    for (const b of new Set([item.full, item.core, item.lead])) {
      if (!a || !b) continue;
      best = Math.max(best, a !== b ? overlap(a, b, fit) : fit === 'hit' ? 0.85 : 0);
    }
  }
  return best;
};

// 여러 메뉴에 걸치는 짧은 이름 — 상대 목록에 같은 이름은 없고, 가격까지 맞는 서로 다른 메뉴 둘 이상이 그 말로 시작하거나
// 끝난다(등록 메뉴 '파스타 8,900' ↔ 사진의 버섯크림·트러플오일파스타, 사진의 '튀김 1,500' ↔ 등록 메뉴 튀김만두·야채튀김).
const VAGUE_MAX_LENGTH = 4;
const isVague = (self: MatchKeys, others: { keys: MatchKeys; hit: boolean }[]): boolean => {
  if (self.core.length > VAGUE_MAX_LENGTH || others.some((o) => o.keys.core === self.core)) return false;
  const hits = others.filter(
    (o) => o.hit && !o.keys.combo && (o.keys.core.endsWith(self.core) || o.keys.core.startsWith(self.core)),
  );
  return new Set(hits.map((o) => o.keys.core)).size >= 2;
};

// 외국어 메뉴판 — 같은 메뉴를 영어·일본어로 다시 적은 사진. 이름에 한글이 거의 없고 가격 대부분이 한국어 메뉴와 겹친다
// (2026-12 읽은 사진 가운데 5장이 이랬고 모두 겹침 86% 이상). 와인 목록처럼 원래 외국어인 사진은 가격이 겹치지 않아 남는다.
const hasHangul = (text: string): boolean => /[가-힣]/u.test(text);
const FOREIGN_SHARE = 0.6;
const FOREIGN_PRICE_OVERLAP = 0.7;
const findTranslatedImages = (
  registered: Pick<MenuItemType, 'name' | 'price'>[],
  images: NaverMenuBoardImageType[],
): Set<string> => {
  const isForeign = (items: MenuBoardItemType[]): boolean =>
    items.length >= 1 && items.filter((it) => !hasHangul(it.name)).length / items.length >= FOREIGN_SHARE;
  const boards = images.filter((im) => im.read && isForeign(im.read.items));
  if (boards.length === 0) return new Set();
  const korean = new Set<number>();
  const add = (price: string | null | undefined): void => {
    const won = parsePrice(price);
    if (won !== null) korean.add(won);
  };
  for (const m of registered) if (hasHangul(m.name)) add(m.price);
  for (const im of images) for (const it of im.read?.items ?? []) if (hasHangul(it.name)) add(it.price);
  return new Set(
    boards
      .filter((im) => {
        const prices = im.read!.items.flatMap((it) => parsePrice(it.price) ?? []);
        return prices.length > 0 && prices.filter((p) => korean.has(p)).length / prices.length >= FOREIGN_PRICE_OVERLAP;
      })
      .map((im) => im.url),
  );
};

const matchMenuBoardMenus = (
  registered: Pick<MenuItemType, 'name' | 'price'>[],
  images: NaverMenuBoardImageType[],
): MenuBoardMenuType[] => {
  const seen = new Set<string>();
  const read: { item: MenuBoardItemType; image: NaverMenuBoardImageType }[] = [];
  for (const image of newestFirst(images)) {
    for (const item of image.read?.items ?? []) {
      const key = normalizeName(item.name);
      if (!key || seen.has(key)) continue;
      seen.add(key);
      read.push({ item, image });
    }
  }
  if (read.length === 0) return [];

  const regKeys = registered.map((m) => matchKeys(m.name));
  const itemKeys = read.map(({ item }) => matchKeys(item.name));
  const itemPrices = read.map(({ item }) => parsePrice(item.price));

  const fits = registered.map((m) => itemPrices.map((price) => priceFit(m.price, price)));
  const vagueReg = regKeys.map((reg, ri) =>
    isVague(reg, itemKeys.map((keys, ii) => ({ keys, hit: fits[ri]![ii] === 'hit' }))),
  );
  const vagueItem = itemKeys.map((item, ii) =>
    isVague(item, regKeys.map((keys, ri) => ({ keys, hit: fits[ri]![ii] === 'hit' }))),
  );

  // 1:1 짝 — 점수 높은 순. 같으면 가격이 맞는 쪽, 그다음 적힌 순서.
  const candidates: { score: number; hit: boolean; ri: number; ii: number }[] = [];
  regKeys.forEach((reg, ri) => {
    itemKeys.forEach((item, ii) => {
      const fit = fits[ri]![ii]!;
      const score = pairScore(reg, item, fit, vagueReg[ri]! || vagueItem[ii]!);
      if (score > 0) candidates.push({ score, hit: fit === 'hit', ri, ii });
    });
  });
  candidates.sort((a, b) => b.score - a.score || Number(b.hit) - Number(a.hit) || a.ri - b.ri || a.ii - b.ii);
  const itemOf = new Map<number, number>();
  const regOf = new Map<number, number>();
  for (const c of candidates) {
    if (itemOf.has(c.ri) || regOf.has(c.ii)) continue;
    itemOf.set(c.ri, c.ii);
    regOf.set(c.ii, c.ri);
  }

  // 짝을 못 찾았어도 되풀이면 그 등록 메뉴로 본다 — ① 크기만 다른 이름(등록 메뉴와 직접, 또는 이미 짝지은 다른 크기를
  // 거쳐: '마제소바 (단품)' 이 이어졌으면 '마제소바 (세트)' 도) ② 등록 메뉴 여럿을 묶어 적은 이름('냉면 8.0' ↔ 물냉면·비빔냉면
  // 8,000) ③ 가격 없이 한 번 더 적힌 이름(표지·추천 칸). 가격은 1:1 로 짝지은 것만 견준다.
  const variantOf = (ii: number): number | null => {
    const keys = itemKeys[ii]!;
    const direct = regKeys.findIndex((reg) => sameButSize(reg, keys));
    if (direct >= 0) return direct;
    for (const [pairedItem, ri] of regOf) if (sameButSize(itemKeys[pairedItem]!, keys)) return ri;
    if (vagueItem[ii]) return fits.findIndex((row, ri) => row[ii] === 'hit' && regKeys[ri]!.core.includes(keys.core));
    if (itemPrices[ii] !== null) return null;
    const repeated = regKeys.findIndex((reg, ri) => pairScore(reg, keys, 'unknown', vagueReg[ri]!) > 0);
    return repeated >= 0 ? repeated : null;
  };

  // 다른 사진에 설명만 달리 한 번 더 적힌 메뉴('모듬사리' ↔ '모듬 사리(떡볶이+만두) 4,000') — 가격까지 같으면 최근 사진 것만.
  const repeatsNewer = (ii: number): boolean => {
    const [keys, price] = [itemKeys[ii]!, itemPrices[ii]];
    if (price === null) return false;
    return itemKeys.some(
      (other, oi) =>
        oi < ii &&
        read[oi]!.image.url !== read[ii]!.image.url &&
        itemPrices[oi] === price &&
        (other.full === keys.full || other.full === keys.core || other.core === keys.full),
    );
  };

  const translated = findTranslatedImages(registered, images);
  return read.flatMap(({ item, image }, ii) => {
    const paired = regOf.get(ii);
    const ri = paired ?? variantOf(ii);
    if (ri === null && repeatsNewer(ii)) return [];
    // 번역판의 메뉴는 한국어 메뉴의 되풀이라 '사진에만 있는 메뉴' 로 내지 않는다.
    if (ri === null && translated.has(image.url) && !hasHangul(item.name)) return [];
    const reg = ri === null ? null : registered[ri]!;
    return [
      {
        name: item.name,
        price: item.price,
        description: item.description,
        origin: reg ? ('registered' as const) : ('menu-board' as const),
        registeredName: reg?.name ?? null,
        registeredPrice: reg?.price ?? null,
        priceCheck: reg && paired !== undefined ? menuBoardPriceCheck(reg.price, item.price) : null,
        imageUrl: image.url,
        uploadedOn: image.uploadedOn,
      },
    ];
  });
};

// 새로 받은 사진 목록에 직전 스냅샷의 읽기 결과·실패 기록을 주소로 이어 붙인다 — 같은 사진은 다시 읽지 않고,
// 실패 횟수도 재크롤로 지워지지 않는다.
export const carryMenuBoardReads = (
  next: NaverMenuBoardImageType[],
  previous: NaverMenuBoardImageType[] | undefined,
): NaverMenuBoardImageType[] => {
  const previousOf = new Map((previous ?? []).map((p) => [p.url, p]));
  return next.map((image) => {
    const prev = previousOf.get(image.url);
    const read = image.read ?? prev?.read;
    const failure = image.failure ?? prev?.failure;
    return read || failure ? { ...image, ...(read ? { read } : {}), ...(failure ? { failure } : {}) } : image;
  });
};

// ── 읽기 실패 기록 ──────────────────────────────────────────────────────────
// 같은 프롬프트 버전으로 이만큼 실패한 사진은 더 읽지 않는다 — 깨진 사진·모델이 못 읽는 사진을 재크롤마다 다시 보내
// LLM 비용만 쓰지 않게. 프롬프트 버전이 오르면 다시 센다(read:naver-menu-boards --retry-failed 는 무시하고 읽는다).
export const NAVER_MENU_BOARD_MAX_FAILURES = 3;

export const gaveUpMenuBoardRead = (image: NaverMenuBoardImageType): boolean =>
  image.failure !== undefined &&
  image.failure.promptVersion >= MENU_BOARD_PROMPT_VERSION &&
  image.failure.count >= NAVER_MENU_BOARD_MAX_FAILURES;

// 실패 한 번을 더한 기록 — 옛 프롬프트 버전의 기록은 1 부터 다시 센다.
export const nextMenuBoardFailure = (
  prev: NaverMenuBoardReadFailureType | undefined,
  error: string,
  at: string,
): NaverMenuBoardReadFailureType => ({
  count: prev && prev.promptVersion === MENU_BOARD_PROMPT_VERSION ? prev.count + 1 : 1,
  lastError: error,
  lastAt: at,
  promptVersion: MENU_BOARD_PROMPT_VERSION,
});

// 공개 상세용 — 메뉴판 사진과 '등록 메뉴에 없는 메뉴'만 내보낸다(사진별 읽기 원문·짝 정보는 어드민 전용).
// 사진 가격이 등록 가격과 다른 메뉴는 사진이 등록 메뉴 업데이트보다 최신일 때만(날짜를 모르면 내보내지 않는다).
// 가격은 숫자로 읽히면 숫자 문자열('17,9' → '17900'), 아니면 사진 표기 그대로.
const publicPrice = (price: string | null): string | null => {
  const won = parsePrice(price);
  if (won !== null) return String(won);
  return price && /^₩?\s*0\s*원?$/u.test(price.trim()) ? null : price; // 주문 화면의 '₩0'(선택 항목)은 가격이 아니다
};

export const toPublicMenuBoard = (
  snapshot: Pick<NaverPlaceDataType, 'menuBoardImages' | 'menuBoardMenus' | 'menuUpdatedOn'>,
): RestaurantPublicMenuBoardType | undefined => {
  const images = snapshot.menuBoardImages ?? [];
  if (images.length === 0) return undefined;
  const menus = snapshot.menuBoardMenus ?? [];
  const updatedOn = snapshot.menuUpdatedOn ?? null;
  return {
    images: images.map(({ url, uploadedOn }) => ({ url, uploadedOn })),
    addedMenus: menus
      .filter((m) => m.origin === 'menu-board')
      .map((m) => ({ name: m.name, price: publicPrice(m.price), description: m.description, uploadedOn: m.uploadedOn })),
    newerPrices: menus.flatMap((m) => {
      const price = publicPrice(m.price);
      return m.priceCheck === 'different' && m.registeredName && price && m.uploadedOn && updatedOn && m.uploadedOn > updatedOn
        ? [{ name: m.registeredName, price, uploadedOn: m.uploadedOn }]
        : [];
    }),
  };
};
