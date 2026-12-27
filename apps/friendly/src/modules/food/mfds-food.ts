import { normalizeTerm } from '../../lib/text.js';
import type { MealServingNutrition } from './food-serving.js';

// 식약처 식품영양성분DB정보(data.go.kr 15127578)의 가공식품 행 — API 행 읽기, 한 번 먹는 양, 제품 이름 판정. 순수 함수.
// 받기·적재는 scripts/fetch-mfds-foods.ts · load-mfds-foods.ts, 찾기는 mfds-food.service.ts.
//
// 왜(2026-12-27): 식단에 '신라면'·'햇반'처럼 포장 제품을 적으면 카탈로그(음식 DB)에 없어 비거나 비슷한 음식('라면')의
// 값이 붙었다. 가공식품 DB 에는 제품마다 표시한 영양이 있다. 다만 같은 DB 에 '제육볶음'·'스파게티'·'돈까스' 같은
// 흔한 음식 이름의 가정간편식·건면도 수만 개라(실제 식단 이름 172개 중 122개가 제품명과 같다), 이름이 같다고 쓰면
// 스파게티가 건면 500g 1,755kcal 가 된다. 그래서 '그 제품의 이름'일 때만 쓴다 — productNutrition 의 판정.

/** 페이지 파일에 남기는 API 열(이 순서의 배열로 적는다). */
export const MFDS_API_FIELDS = [
  'FOOD_CD',
  'FOOD_NM_KR',
  'DB_GRP_NM',
  'DB_CLASS_NM',
  'FOOD_REF_NM',
  'FOOD_CAT1_NM',
  'MAKER_NM',
  'SERVING_SIZE',
  'AMT_NUM1', // 에너지(kcal)
  'AMT_NUM6', // 탄수화물(g)
  'AMT_NUM3', // 단백질(g)
  'AMT_NUM4', // 지방(g)
  'AMT_NUM7', // 당류(g)
  'AMT_NUM13', // 나트륨(mg)
  'Z10500', // 식품중량
  'NUTRI_AMOUNT_SERVING', // 1회 섭취참고량
  'ITEM_REPORT_NO', // 품목제조보고번호
  'UPDATE_DATE', // 데이터수정일자
] as const;
export type MfdsApiField = (typeof MFDS_API_FIELDS)[number];

/** mfds_foods 한 행(적재할 값). */
export interface MfdsFoodRow {
  foodCd: string;
  name: string;
  nameNorm: string;
  baseNorm: string;
  dbClass: string;
  repName: string | null;
  category: string | null;
  maker: string | null;
  basisUnit: 'g' | 'ml';
  kcal: number;
  carbG: number | null;
  proteinG: number | null;
  fatG: number | null;
  sugarG: number | null;
  sodiumMg: number | null;
  packAmount: number | null;
  refAmount: number | null;
  refText: string | null;
  reportNo: string | null;
  updatedOn: string | null;
}

/** 찾을 때 읽는 열. */
export type MfdsProductRow = Pick<
  MfdsFoodRow,
  'name' | 'maker' | 'basisUnit' | 'kcal' | 'proteinG' | 'sodiumMg' | 'packAmount' | 'refAmount'
>;

export const MFDS_PROCESSED_GROUP = '가공식품';
export const MFDS_PRODUCT_CLASS = '상용제품';

const text = (v: unknown): string | null => {
  if (v === null || v === undefined) return null;
  const s = String(v).trim();
  return s === '' || s === '-' || s === 'null' ? null : s;
};
const num = (v: unknown): number | null => {
  const s = text(v);
  if (s === null) return null;
  const n = Number(s.replace(/,/g, ''));
  return Number.isFinite(n) ? n : null;
};

// '120.000g' · '5,000.000g' · '94.50mL' · '250ml(g)' · '5g(ml)' · '1.8L' · '1kg'. 여러 양을 늘어놓은 분류 공통 문구
// ('생·숙면 200g, 건면 100g, …')나 '1식' 은 읽지 않는다.
const AMOUNT = /^([\d,]+(?:\.\d+)?)\s*(g|ml|kg|l)(?:\s*\(\s*(?:g|ml)\s*\))?$/i;
export const parseAmount = (v: unknown): { value: number; unit: 'g' | 'ml' } | null => {
  const s = text(v);
  if (s === null) return null;
  const m = AMOUNT.exec(s);
  if (!m) return null;
  let value = Number(m[1]!.replace(/,/g, ''));
  const raw = m[2]!.toLowerCase();
  if (raw === 'kg' || raw === 'l') value *= 1000;
  if (!Number.isFinite(value) || value <= 0) return null;
  return { value, unit: raw === 'g' || raw === 'kg' ? 'g' : 'ml' };
};

const PAREN = /[(（[][^)）\]]*[)）\]]/gu;
/** 이름 키 — 그대로 정규화한 것과 괄호(맛·용량 표기)를 지우고 정규화한 것. */
export const mfdsNameKeys = (name: string): { nameNorm: string; baseNorm: string } => {
  const nameNorm = normalizeTerm(name.normalize('NFKC'));
  const baseNorm = normalizeTerm(name.normalize('NFKC').replace(PAREN, ' '));
  return { nameNorm, baseNorm: baseNorm || nameNorm };
};

/**
 * API 한 행 → 적재할 행. 가공식품만, 영양성분 기준량이 100g·100mL 이고 열량이 있는 것만(나머지는 null).
 * 음식·원재료성 행은 카탈로그(음식 DB·원재료 DB)가 이미 갖고 있다.
 */
export const toMfdsFoodRow = (item: Readonly<Record<string, unknown>>): MfdsFoodRow | null => {
  if (text(item['DB_GRP_NM']) !== MFDS_PROCESSED_GROUP) return null;
  const foodCd = text(item['FOOD_CD']);
  const name = text(item['FOOD_NM_KR']);
  const dbClass = text(item['DB_CLASS_NM']);
  const basis = parseAmount(item['SERVING_SIZE']);
  const kcal = num(item['AMT_NUM1']);
  if (!foodCd || !name || !dbClass || !basis || basis.value !== 100 || kcal === null || kcal < 0) return null;
  const { nameNorm, baseNorm } = mfdsNameKeys(name);
  if (!nameNorm) return null;
  const refText = text(item['NUTRI_AMOUNT_SERVING']);
  return {
    foodCd,
    name,
    nameNorm,
    baseNorm,
    dbClass,
    repName: text(item['FOOD_REF_NM']),
    category: text(item['FOOD_CAT1_NM']),
    maker: text(item['MAKER_NM']),
    basisUnit: basis.unit,
    kcal,
    carbG: num(item['AMT_NUM6']),
    proteinG: num(item['AMT_NUM3']),
    fatG: num(item['AMT_NUM4']),
    sugarG: num(item['AMT_NUM7']),
    sodiumMg: num(item['AMT_NUM13']),
    packAmount: parseAmount(item['Z10500'])?.value ?? null,
    refAmount: parseAmount(refText)?.value ?? null,
    refText,
    reportNo: text(item['ITEM_REPORT_NO']),
    updatedOn: text(item['UPDATE_DATE']),
  };
};

// ── 한 번 먹는 양 ──────────────────────────────────────────────────────────────

// 1회 섭취참고량이 없을 때 한 포장을 한 번으로 보는 상한(라면 봉지·컵·편의점 도시락은 들고, 묶음·대용량은 빠진다).
const PACK_ONLY_MAX = 500;
// 1회 섭취참고량이 아주 작게 정해진 분류(견과 10g·햄 30g)의 한 봉·한 팩은 통째로 본다.
const SMALL_PACK_MAX = 150;

/**
 * 한 번 먹는 양(basisUnit 단위). 한 포장이 1회 섭취참고량의 3배 이하(또는 150 이하)면 한 포장(라면 한 봉 120g,
 * 우유 한 팩 200mL, 과자 한 봉 90g), 넘으면 1회 섭취참고량(과자 대용량 → 30g, 두부 한 모 → 80g). 1회 섭취참고량이
 * 숫자가 아니면 한 포장이 500 이하일 때만 한 포장.
 */
export const mfdsServingOf = (
  row: Pick<MfdsProductRow, 'packAmount' | 'refAmount'>,
): { amount: number; how: 'pack' | 'ref' } | null => {
  const pack = row.packAmount !== null && row.packAmount > 0 ? row.packAmount : null;
  const ref = row.refAmount !== null && row.refAmount > 0 ? row.refAmount : null;
  if (ref !== null) {
    if (pack !== null && pack <= Math.max(3 * ref, SMALL_PACK_MAX)) return { amount: pack, how: 'pack' };
    return { amount: ref, how: 'ref' };
  }
  if (pack !== null && pack <= PACK_ONLY_MAX) return { amount: pack, how: 'pack' };
  return null;
};

// ── 업체 ─────────────────────────────────────────────────────────────────────

const LEGAL_FORM =
  /\(\s*주\s*\)|㈜|\(\s*유\s*\)|주식회사|유한회사|유한책임회사|농업회사법인|영농조합법인|어업회사법인|합자회사|합명회사|협동조합|\b(?:co|ltd|inc|corp|llc|limited|company)\b\.?/giu;
const UNKNOWN_MAKER = new Set(['해당없음', '없음', '미상']);
// 공장·지점 이름('김해공장'·'제2공장')은 업체가 같아도 행마다 다르다 — 처음 나오는 곳부터 지운다. 바로 앞 지명 두 글자
// ('빙그레김해공장' → 빙그레)와 '제2' 같은 번호도 함께.
const SITE_WORDS = ['공장', '지점', '센터', '캠퍼스'] as const;
const stripSite = (core: string): string => {
  let cut = -1;
  for (const w of SITE_WORDS) {
    const i = core.indexOf(w);
    if (i >= 0 && (cut < 0 || i < cut)) cut = i;
  }
  if (cut < 0) return core;
  let start = cut;
  while (start > 0 && /\d/u.test(core[start - 1]!)) start -= 1;
  if (start > 0 && core[start - 1] === '제') start -= 1;
  if (start === cut && start - 2 >= 2 && /^[가-힣]{2}$/u.test(core.slice(start - 2, start))) start -= 2;
  // 지명 앞의 번호('오리온제4청주공장' → 오리온).
  let num = start;
  while (num > 0 && /\d/u.test(core[num - 1]!)) num -= 1;
  if (num < start && num > 1 && core[num - 1] === '제') start = num - 1;
  return core.slice(0, start);
};

/** 법인 표기·공장 이름을 지운 업체 이름(정규화). 모르면 null. */
export const makerCore = (maker: string | null): string | null => {
  if (!maker) return null;
  const core = stripSite(normalizeTerm(maker.normalize('NFKC').replace(LEGAL_FORM, ' ')));
  if (core.length < 2 || UNKNOWN_MAKER.has(core)) return null;
  return core;
};
// 이름을 바꾼 업체 — 같은 제품이 옛 이름·새 이름으로 함께 실려 있다(빼빼로: 롯데제과 2행·롯데웰푸드 2행).
const RENAMED_MAKER_KEYS: Record<string, string> = { 롯데웰푸: '롯데제과', 롯데푸드: '롯데제과', 에치와이: '한국야쿠' };
// 같은 업체로 볼 열쇠 — 공장 이름이 붙어 남는 경우('씨제이제일제당진천…')까지 앞 네 글자로 묶는다.
const makerKey = (maker: string | null): string | null => {
  const key = makerCore(maker)?.slice(0, 4) ?? null;
  return key === null ? null : (RENAMED_MAKER_KEYS[key] ?? key);
};

// 업체를 영문 약칭으로 적는 경우.
const MAKER_WORD_ALIASES: Record<string, string> = { cj: '씨제이' };

/** 업체 이름이 그 말과 같은 업체인지('농심' ↔ '(주)농심', '삼양' ↔ '삼양식품 주식회사 밀양공장', 'CJ' ↔ 씨제이제일제당). */
export const makerMatches = (maker: string | null, wordNorm: string): boolean => {
  const core = makerCore(maker);
  const word = MAKER_WORD_ALIASES[wordNorm] ?? wordNorm;
  if (!core || word.length < 2) return false;
  return core.startsWith(word) || word.startsWith(core);
};

// 표시용 업체 이름 — 여러 행이 같은 업체면 그 앞부분('삼양식품'), 아니면 없다.
const makerLabel = (rows: readonly MfdsProductRow[]): string | null => {
  const cores = [...new Set(rows.map((r) => makerCore(r.maker)).filter((c): c is string => c !== null))];
  if (cores.length === 0) return null;
  let prefix = cores[0]!;
  for (const c of cores.slice(1)) {
    let i = 0;
    while (i < prefix.length && i < c.length && prefix[i] === c[i]) i += 1;
    prefix = prefix.slice(0, i);
  }
  return prefix.length >= 2 && prefix.length <= 10 && /^[가-힣a-z0-9]+$/u.test(prefix) ? prefix : null;
};

// ── 제품 이름 판정·값 ─────────────────────────────────────────────────────────

// 한 업체가 이만큼을 차지해야 '그 업체의 제품 이름'으로 본다(신라면 6행 모두 농심 · 제육볶음은 17곳).
const DOMINANT_MAKER_SHARE = 0.8;

/**
 * 같은 이름의 제품 행들이 '그 제품'을 가리키는지. 흔한 음식 이름은 여러 업체가 같은 이름으로 내고(제육볶음 17곳),
 * 한 번만 실린 가정간편식(고기 김치찌개 1행)도 흔한 이름이 많다. 그래서
 *   - 한 업체가 두 행 이상으로 대부분(80%)을 차지하거나(신라면·햇반·새우깡 — 공장·용량마다 다시 실린다),
 *   - 제품 이름에 업체 이름이 들어 있거나('얼리키친그래놀라' ← 얼리키친),
 *   - 사용자가 업체를 붙여 적었을 때('농심 신라면')만 제품으로 본다.
 */
export const isProductName = (
  rows: readonly MfdsProductRow[],
  queryNorm: string,
  opts: { makerGiven?: boolean } = {},
): boolean => {
  if (rows.length === 0) return false;
  if (opts.makerGiven) return true;
  // 이름에 업체가 들었다 — 업체 이름만으로 된 제품('두부' 업체의 '두부')은 아니다.
  const brandInName = rows.some((r) => {
    const core = makerCore(r.maker);
    return core !== null && queryNorm.length > core.length && queryNorm.includes(core);
  });
  if (brandInName) return true;
  if (rows.length < 2) return false;
  const counts = new Map<string, number>();
  let known = 0;
  for (const r of rows) {
    const key = makerKey(r.maker);
    if (key === null) continue;
    known += 1;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  if (known === 0) return false;
  const top = Math.max(...counts.values());
  // 업체를 모르는 행은 세지 않되, 그런 행이 둘 이상이면 아는 업체 한 행으로는 부족하다('피자' — 업체 모름 3 + 1곳).
  return top / known >= DOMINANT_MAKER_SHARE && (top >= 2 || rows.length - known === 1);
};

// 가운데 값 — 짝수 개면 아래쪽(두 제품의 평균은 어느 제품의 값도 아니다).
const lowerMedian = (xs: readonly number[]): number | null => {
  if (xs.length === 0) return null;
  const s = [...xs].sort((a, b) => a - b);
  return s[(s.length - 1) >> 1]!;
};
const round1 = (v: number): number => Math.round(v * 10) / 10;
const amountText = (v: number, unit: 'g' | 'ml'): string => `${Math.round(v * 10) / 10}${unit === 'ml' ? 'mL' : 'g'}`;

/**
 * 제품 행들 → 한 번 먹는 양의 영양(근거 direct — 제품이 표시한 값). 그 제품 이름이 아니거나 한 번 양을 못 정하면 null.
 * 같은 제품이 여러 번 실린 행(열량·양이 같다)은 한 번만 세고, 용량·맛이 다른 행은 중앙값.
 */
export const productNutrition = (
  rows: readonly MfdsProductRow[],
  queryNorm: string,
  opts: {
    makerGiven?: boolean;
    /** 판정은 이 행들로도 본다(값은 rows 에서) — 같은 이름의 행은 하나뿐이고 괄호만 다른 행이 같은 업체일 때. */
    evidence?: readonly MfdsProductRow[];
    /** 여러 이름을 묶었을 때 보일 이름(제품군 '꼬북칩'). */
    displayName?: string;
  } = {},
): MealServingNutrition | null => {
  const sane = (r: MfdsProductRow): boolean => r.kcal >= 0 && r.kcal <= 900;
  const usable = rows.filter(sane);
  const evidence = (opts.evidence ?? []).filter(sane);
  if (!isProductName(usable, queryNorm, opts) && !(evidence.length > 0 && isProductName(evidence, queryNorm, opts))) {
    return null;
  }
  const seen = new Set<string>();
  const servings: { row: MfdsProductRow; amount: number; how: 'pack' | 'ref' }[] = [];
  for (const row of usable) {
    const s = mfdsServingOf(row);
    if (!s) continue;
    const key = `${row.kcal}|${s.amount}`;
    if (seen.has(key)) continue;
    seen.add(key);
    servings.push({ row, ...s });
  }
  if (servings.length === 0) return null;
  // 한 포장으로 정해지는 행이 있으면 그것만 — '새우깡' 한 봉(90g 465kcal)과 대용량 봉지의 1회 섭취참고량(30g 155kcal)을
  // 섞으면 어느 쪽도 아닌 값이 된다. 식단에 제품 이름을 적으면 대개 한 포장이다.
  const packs = servings.filter((s) => s.how === 'pack');
  const chosen = packs.length > 0 ? packs : servings;
  const per = (v: number | null, amount: number): number | null => (v === null ? null : (v * amount) / 100);
  const kcal = lowerMedian(chosen.map((s) => per(s.row.kcal, s.amount)!));
  const protein = lowerMedian(chosen.map((s) => per(s.row.proteinG, s.amount)).filter((v): v is number => v !== null));
  const sodium = lowerMedian(chosen.map((s) => per(s.row.sodiumMg, s.amount)).filter((v): v is number => v !== null));
  // 여러 맛·용량을 묶었으면 괄호를 지운 이름('진라면(매운맛)'·'진라면(순한맛)' → 진라면).
  const names = [...new Set(chosen.map((s) => s.row.name))];
  const name =
    names.length === 1
      ? names[0]!
      : (opts.displayName ?? names.map((n) => n.replace(PAREN, '').trim()).sort((a, b) => a.length - b.length)[0]!);
  // 업체 이름은 대표 업체의 모든 행에서('남양유업 경주공장'·'남양유업 천안신공장' → 남양유업).
  const lead = makerKey(chosen[0]!.row.maker);
  const maker = makerLabel(lead === null ? [] : [...usable, ...evidence].filter((r) => makerKey(r.maker) === lead));
  // 이름에 업체가 이미 들었으면('얼리키친그래놀라') 덧붙이지 않는다.
  const label = maker && !normalizeTerm(name).includes(maker) ? `${name}(${maker})` : name;
  const amounts = new Set(chosen.map((s) => `${s.how}|${s.amount}`));
  const only = amounts.size === 1 ? chosen[0]! : null;
  const amount = only
    ? only.how === 'pack'
      ? ` 한 포장 ${amountText(only.amount, only.row.basisUnit)}`
      : ` 1회 섭취참고량 ${amountText(only.amount, only.row.basisUnit)}`
    : '';
  const count = chosen.length > 1 ? ` ${chosen.length}종 중앙값` : '';
  return {
    kcal: kcal === null ? null : round1(kcal),
    proteinG: protein === null ? null : round1(protein),
    sodiumMg: sodium === null ? null : round1(sodium),
    nutritionFrom: `${label}${amount}${count} · 제품 영양정보`,
    basis: 'direct',
  };
};

/** '농심 신라면' → 업체 '농심' + 이름 '신라면'. 앞말이 하나뿐이거나 짧으면 null. */
export const splitMakerPrefix = (name: string): { makerNorm: string; restNorm: string } | null => {
  const parts = name.trim().split(/\s+/u);
  if (parts.length < 2) return null;
  const makerNorm = normalizeTerm(parts[0]!.replace(LEGAL_FORM, ' '));
  const restNorm = normalizeTerm(parts.slice(1).join(' '));
  if (makerNorm.length < 2 || restNorm.length < 2) return null;
  return { makerNorm, restNorm };
};
