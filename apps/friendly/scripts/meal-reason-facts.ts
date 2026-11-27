// 추천 이유의 사실 확인 — 기록과 대조할 수 있는 주장만 골라 맞는지 본다(휴리스틱). 모델 비교(probe:meal-models)와
// 처리 방식 비교(probe:meal-pipelines)가 같은 규칙으로 센다. 모델에게 채점시키지 않는다 — 전부 규칙이다.
//   ① "최근 N일/2주 동안 [조리형태]를 전혀·거의 안 드셨다" → 그 기간 주식의 실제 그 조리형태 수(전혀=0, 거의=20% 이하)
//   ② "어제 X", "X(N일 전)" → 그날 실제로 X 를 먹었는지   ③ "N%" → 프로필 분포(조리형태·주재료·계통)와 ±1
//   ④ 먹은 적 있는 음식에 "처음·먹은 적 없는·새로운 음식"

import type { HistoryItem, ScoredCandidate } from '../src/modules/meal-recommendation/meal-pattern.service.js';

export const daysAgo = (today: string, date: string): number =>
  Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${date}T00:00:00Z`)) / 86_400_000);

// 조리형태를 가리키는 말 → dishType, 그리고 이름만 봐도 그 조리형태인 음식(사람이 봐도 그 요리). 카탈로그 분류로만
// 그런 음식(떡볶이=볶음, 순대·족발=찜)만 먹었으면 "볶음·찜 요리를 안 드셨다"를 틀렸다고 하지 않고 보류한다.
const DISH_TOKENS: ReadonlyArray<{ re: RegExp; types: readonly string[]; label: string; obvious: RegExp }> = [
  { re: /국물/g, types: ['soup', 'stew'], label: '국물', obvious: /국|탕|찌개|전골/ },
  { re: /국·탕|국\/탕|국탕|탕류/g, types: ['soup'], label: '국·탕', obvious: /국|탕/ },
  { re: /찌개/g, types: ['stew'], label: '찌개·전골', obvious: /찌개|전골/ },
  { re: /볶음/g, types: ['stir_fry'], label: '볶음', obvious: /볶음/ },
  { re: /전·부침|부침|전류/g, types: ['pancake'], label: '전·부침', obvious: /전$|부침|파전|빈대떡/ },
  { re: /찜/g, types: ['steam'], label: '찜', obvious: /찜/ },
  { re: /조림/g, types: ['braise'], label: '조림', obvious: /조림/ },
  { re: /구이/g, types: ['grill'], label: '구이', obvious: /구이/ },
  { re: /튀김/g, types: ['fried'], label: '튀김', obvious: /튀김|까스|가스|커틀릿|치킨/ },
  // '김밥류·초밥류·덮밥류'처럼 앞에 글자가 붙은 'X밥류'는 밥 전체가 아니라 그 요리만 가리킨다.
  { re: /밥·죽|(?<![가-힣])밥류|죽류/g, types: ['rice'], label: '밥·죽', obvious: /밥|죽/ },
  { re: /면·만두|면 ?요리|면류|국수류/g, types: ['noodle'], label: '면·만두', obvious: /면|국수|우동|만두|라면|짜장/ },
  { re: /샐러드|무침|생채/g, types: ['salad'], label: '무침·샐러드', obvious: /샐러드|무침|생채/ },
];
// 조리형태 바로 앞(사이에 공백만)의 주재료 말 — '해산물 볶음을 안 드셨다'는 볶음 전체가 아니라 해산물 볶음 주장이다
// (제육볶음만 먹었으면 맞는 말). '해산물·볶음', '해산물과 볶음'처럼 가운뎃점·접속 조사로 이으면 따로따로 본다.
const INGREDIENT_QUALIFIER: ReadonlyArray<{ re: RegExp; ingredients: readonly string[] }> = [
  // '닭을 조림으로 드신 기록은 없어'처럼 목적격·보조사가 붙어도 그 재료의 조리형태 주장이다(두부조림만 먹었으면 맞는 말).
  { re: /(해산물|해물)(?:을|를|은|는)?\s*$/, ingredients: ['seafood', 'fish'] },
  { re: /(생선)(?:을|를|은|는)?\s*$/, ingredients: ['fish'] },
  { re: /(돼지고기|돼지)(?:을|를|은|는)?\s*$/, ingredients: ['pork'] },
  { re: /(소고기|쇠고기)(?:을|를|은|는)?\s*$/, ingredients: ['beef'] },
  { re: /(닭고기|닭)(?:을|를|은|는)?\s*$/, ingredients: ['chicken'] },
  { re: /(채소|야채)(?:을|를|은|는)?\s*$/, ingredients: ['vegetable'] },
  { re: /(두부|콩)(?:을|를|은|는)?\s*$/, ingredients: ['tofu_bean'] },
  { re: /(달걀|계란)(?:을|를|은|는)?\s*$/, ingredients: ['egg'] },
  // '고기 구이' — 고등어구이만 먹었으면 맞는 말. 돼지고기·소고기·닭고기보다 뒤에 둔다(먼저 맞는 것을 쓴다).
  { re: /(고기)(?:을|를|은|는)?\s*$/, ingredients: ['beef', 'pork', 'chicken', 'other_meat'] },
];
// 꾸미는 꼴('없었던 ○○')이 닿는 거리(글자) — '던 ' 뒤 한두 글자 안에서 시작하는 조리형태 말만.
const MODIFIER_REACH = 4;
// 이 음식의 성질(나트륨·열량·기름)이 낮다·적다 — 섭취가 드물다는 주장이 아니다.
const DISH_PROPERTY = /(나트륨|염분|열량|칼로리|지방|기름기?|당류?)[이가은는도]?\s*[\d,.]*\s*(mg|kcal|g)?(으로|로)?\s*(낮|적)/;
// '거의·자주 ~않·적었다'는 비율 주장, '전혀 ~않·기록이 없다·안 드셨다'는 0 주장.
const ALMOST = /거의|드물|적었|적어|적고|적은|부족|낮았|낮고|낮은|(자주|많이)\s*(안|드시지|먹지)/;
const ABSENT =
  /전혀\s*(안|드시지|먹지|없)|기록이 없|기록 없|없었|없어|없고|없으|안 드셨|안 드시|드시지 않(았|아|고)|먹지 않(았|아|고)|안 먹었/;
// 섭취 부재 주장이 아닌 것 — 이 음식을 꾸미는 말('먹지 않은 찜 요리'), 이 음식을 안 먹어 봤다는 말('드신 적이 없어' →
// ④ 에서 본다), 'X 이후로는·X 외에는'처럼 기간 일부·예외를 둔 말, '부담 없는'·'전혀 다른'.
const NOT_ABSENCE = /(먹지|드시지)\s*않은|안 먹은|드신 적|먹은 적|이후|외에|말고는|빼고|부담\s*없|전혀\s*다르|전혀\s*다른/;
const SAYS_NEW = /처음|먹은 적(이)? 없|드신 적(이)? 없|안 드셔 본|안 먹어 본|새로운 음식|새로운 메뉴/;

export interface Fact {
  ok: boolean;
  text: string;
  why: string;
}
export interface FactResult {
  facts: Fact[];
  /** 카탈로그 분류로만 걸리는 등 판정을 보류한 주장 수. */
  undecided: number;
}
const clauses = (reason: string): string[] =>
  reason
    // '밥·죽을 안 드셨고 구이·튀김이 몰려 있어' — '~셨고·았고·었고·않고·없고' 뒤에서도 끊는다(뒤 절의 조리형태를 부재 주장으로
    // 읽지 않게 — 2026-11-27 처리 방식 프로빙에서 맞는 문장 4개를 틀렸다고 셌다).
    .split(/[,.!?]\s*|(?<=지만)\s+|(?<=으며)\s+|(?<=이며)\s+|(?<=으니)\s+|(?<=(?:셨|았|었|않|없)고)\s+/)
    .map((c) => c.trim())
    .filter(Boolean);

export const checkFacts = (
  reason: string,
  item: ScoredCandidate | undefined,
  history: HistoryItem[],
  shares: number[],
  today: string,
): FactResult => {
  const facts: Fact[] = [];
  let undecided = 0;
  const historyNames = [...new Set(history.map((h) => h.name))].sort((a, b) => b.length - a.length);
  // 음식 이름 안의 말(고등어'구이'·해물 '덮밥'·미더덕'찜')은 조리형태 언급이 아니다.
  const names = item ? [item.name, ...historyNames] : historyNames;
  type Token = (typeof DISH_TOKENS)[number] & { ingredients?: readonly string[] };
  // side — 부재 주장의 대상은 서술어 앞에 온다('면 요리를 안 드셨고 튀김이 많아' → 'before'). 꾸미는 꼴('없었던 밥 요리',
  // '기록이 없는 찜')은 바로 뒤의 말이다('after'). 그쪽에 조리형태 말이 없으면 조리형태 주장이 아니다(null).
  const tokenNear = (clause: string, at: number, side: 'any' | 'before' | 'after' = 'any'): Token | null => {
    let best: { at: number; tok: Token } | null = null;
    let bestBefore: { at: number; tok: Token } | null = null;
    let bestAfter: { at: number; tok: Token } | null = null;
    for (const tok of DISH_TOKENS) {
      for (const m of clause.matchAll(tok.re)) {
        const insideName = names.some((n) => {
          const i = clause.indexOf(n);
          return i >= 0 && m.index! >= i && m.index! < i + n.length;
        });
        if (insideName) continue;
        const before = clause.slice(0, m.index!);
        const qualifier = INGREDIENT_QUALIFIER.find((q) => q.re.test(before));
        const qualified: Token = qualifier
          ? { ...tok, label: `${before.match(qualifier.re)![1]} ${tok.label}`, ingredients: qualifier.ingredients }
          : tok;
        if (!best || Math.abs(m.index! - at) < Math.abs(best.at - at)) best = { at: m.index!, tok: qualified };
        if (m.index! <= at && (!bestBefore || m.index! > bestBefore.at)) bestBefore = { at: m.index!, tok: qualified };
        if (m.index! > at && (!bestAfter || m.index! < bestAfter.at)) bestAfter = { at: m.index!, tok: qualified };
      }
    }
    // 꾸미는 꼴은 바로 뒤의 말만 — '없었던 밥 요리라 면과 국물 중심의…'의 국물은 꾸밈을 받지 않는다.
    if (side === 'after') return bestAfter && bestAfter.at - at <= MODIFIER_REACH ? bestAfter.tok : null;
    return (side === 'before' ? bestBefore : best)?.tok ?? null;
  };
  const windowOf = (clause: string): number =>
    /7일|일주일|이번 주/.test(clause) ? 7 : /90일|3개월/.test(clause) ? 90 : /30일|한 달/.test(clause) ? 30 : 14;
  const countIn = (tok: Token, window: number) => {
    const mains = history.filter((h) => h.isMain && daysAgo(today, h.eatenDate) >= 0 && daysAgo(today, h.eatenDate) <= window);
    const typed = mains.filter(
      (h) =>
        h.dishType &&
        tok.types.includes(h.dishType) &&
        (!tok.ingredients || (h.mainIngredient !== null && tok.ingredients.includes(h.mainIngredient))),
    );
    const obvious = typed.filter((h) => tok.obvious.test(h.name.replace(/\s+/g, '')));
    return { total: mains.length, typed, obvious };
  };

  for (const clause of clauses(reason)) {
    // ① 조리형태 부재·드묾.
    const almost = ALMOST.test(clause);
    const negMatch = clause.match(ABSENT);
    // '나트륨이 206mg으로 낮은 편이라 국물·짠 음식을 줄이는…' — 이 음식의 성질이 낮다·적다는 말이지 섭취가 드물다는 말이 아니다.
    const aboutThisDish = !negMatch && DISH_PROPERTY.test(clause);
    if ((almost || negMatch) && !NOT_ABSENCE.test(clause) && !aboutThisDish) {
      // 서술어 뒤가 '던·는'이면 뒤의 말을 꾸민다('최근 2주에 없었던 밥 요리'). '거의·드물게'만 있는 문장은 앞뒤를 가리지 않는다.
      const modifies = negMatch ? /^(던|는)/.test(clause.slice(negMatch.index! + negMatch[0].length)) : false;
      const negEnd = negMatch ? negMatch.index! + negMatch[0].length : 0;
      const tok = negMatch
        ? modifies
          ? tokenNear(clause, negEnd, 'after')
          : tokenNear(clause, negMatch.index!, 'before')
        : tokenNear(clause, clause.search(ALMOST));
      if (tok) {
        const window = windowOf(clause);
        const { total, typed, obvious } = countIn(tok, window);
        const share = total ? typed.length / total : 0;
        const obviousShare = total ? obvious.length / total : 0;
        const ate = obvious.map((h) => `${h.name}(${daysAgo(today, h.eatenDate)}일 전)`).join(', ');
        if (almost) {
          if (share <= 0.2) facts.push({ ok: true, text: clause, why: `${tok.label} ${Math.round(share * 100)}%` });
          else if (obviousShare <= 0.2) undecided += 1;
          else facts.push({ ok: false, text: clause, why: `${tok.label} 최근 ${window}일 ${Math.round(share * 100)}% — '거의 없다' 주장(${ate})` });
        } else if (obvious.length > 0) {
          facts.push({ ok: false, text: clause, why: `${tok.label} 최근 ${window}일 실제 ${obvious.length}끼 — ${ate}` });
        } else if (typed.length > 0) {
          undecided += 1;
        } else {
          facts.push({ ok: true, text: clause, why: `${tok.label} 최근 ${window}일 0끼` });
        }
      }
    }
    // ② 어제·그제·N일 전 + 음식 이름.
    const day = /어제/.test(clause) ? 1 : /그제|그저께/.test(clause) ? 2 : null;
    for (const n of historyNames) {
      if (!clause.includes(n)) continue;
      const explicit = clause.match(new RegExp(`${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*\\(?\\s*(\\d+)\\s*일\\s*전`));
      const claimed = explicit ? Number(explicit[1]) : day;
      if (claimed === null) continue;
      const eaten = history.some((h) => h.name === n && daysAgo(today, h.eatenDate) === claimed);
      facts.push({ ok: eaten, text: clause, why: `${n} ${claimed}일 전 섭취 ${eaten ? '맞음' : '기록 없음'}` });
    }
    // ③ N% — 0% 는 그 조리형태를 정말 안 먹었는지, 그 밖은 프로필 분포 수치와 ±1.
    for (const m of clause.matchAll(/(\d{1,3})\s*%/g)) {
      const n = Number(m[1]);
      if (n === 0) {
        const tok = tokenNear(clause, m.index!);
        if (!tok) continue;
        const { obvious, typed } = countIn(tok, 14);
        if (obvious.length > 0) {
          facts.push({ ok: false, text: clause, why: `${tok.label} 0% 주장 — 실제 ${obvious.map((h) => h.name).join(', ')}` });
        } else if (typed.length > 0) undecided += 1;
        else facts.push({ ok: true, text: clause, why: `${tok.label} 0%` });
        continue;
      }
      const ok = shares.some((s) => Math.abs(s - n) <= 1);
      facts.push({ ok, text: clause, why: `${n}% ${ok ? '분포에 있음' : '분포에 없는 수치'}` });
    }
  }
  // ④ 먹은 적 있는 음식을 처음이라고.
  if (item?.lastEatenDate && SAYS_NEW.test(reason)) {
    facts.push({ ok: false, text: reason, why: `${item.name} 은 ${item.lastEatenDate}에 먹었음` });
  }
  return { facts, undecided };
};
