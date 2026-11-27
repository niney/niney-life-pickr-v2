/* eslint-disable no-console -- 프로빙 결과를 터미널에 그대로 찍는 스크립트 */
// 식단 추천 처리 방식 비교(2026-11-27) — "다른 모델을 교차하면 나아지는가"를 재려고, 같은 사람·같은 후보에 처리 방식만 바꿔
// 돌리고 전부 규칙으로 센다(모델에게 채점시키지 않는다 — 채점 모델의 버릇이 결과에 섞인다).
//
//   A   지금            기준 모델 한 번(서비스와 같은 프롬프트·후처리)
//   P   프롬프트 규칙    A 의 프롬프트에 세트 규칙 한 줄을 더함(호출 수 같음)
//   B   서버 규칙        A 의 응답을 서버가 세트 규칙으로 고침 — 튀김은 하나, 짠 식단이면 국물·짠 음식 하나(호출 추가 없음).
//                        2026-11-27 이 프로빙으로 서비스에 들어갔다(applySetRules) — A 는 그 규칙을 거치기 전의 모델 응답이다.
//   C   서버가 고름      서버가 점수·규칙으로 넷을 고르고 모델은 이유만 씀
//   D   교차 검수        A 의 결과를 다른 모델이 검수·교체(호출 2회)
//   E   다른 모델        다른 모델 한 번
//   E+  다른 모델+규칙   E 의 응답에 B 와 같은 서버 규칙
//
// 실행: DATABASE_URL=file:../data/rec-probe.db pnpm --filter friendly probe:meal-pipelines
//        [--base kimi-k3.1-pro] [--alt gpt-oss:120b] [--repeat 3] [--email a@b.c,...] [--slots lunch,dinner] [--from-raw <json>]
//   가상 사용자(probe:meal-recommend-nutrition 의 S·M·B)가 있는 복제본에서 돌린다 — 먼저 그 프로브로 적재한다. 이 스크립트는
//   기록·설정·추천 행을 만들지 않는다(LLM 을 직접 부른다 — 한도 차감 없음).
//   리포트 data/meal-probe/pipelines-report-날짜.md, 원 응답 pipelines-raw-날짜.json(git 제외).
//   --from-raw : 저장한 원 응답으로 지표만 다시 낸다(판정 규칙을 고친 뒤 — LLM 을 부르지 않는다. 같은 날·같은 DB 에서).
//
// 지표(전부 규칙)
//   세트 규칙 위반(튀김 둘 이상 · 짠 식단인데 국물·짠 음식 둘 이상) · 세트 안 조리형태·주재료 겹침 · 최근 2일 먹은 음식 ·
//   한 끼로 낯선 음식(흔한 한 끼 목록·먹은 주식 밖) · 근거 없는 영양 주장(모델 원문 — 서버가 지우기 전) ·
//   이유의 사실 오류(scripts/meal-reason-facts.ts) · 서버 문장으로 나간 항목 · 부족 영양소 채움 · 지연 · 실패 · 반복 일관성

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { PrismaClient } from '@prisma/client';
import type { MealSlotType } from '@repo/api-contract';
import { MEAL_SLOT_LABEL, thinkOptionForModel } from '@repo/utils';
import { normalizeTerm } from '../src/lib/text.js';
import { adapterCache } from '../src/modules/ai/adapter-cache.js';
import { AiConfigService } from '../src/modules/ai/ai.config.service.js';
import { buildLlmProviderEnv } from '../src/modules/ai/llm-provider-env.js';
import { loadLexicon } from '../src/modules/food/engine/index.js';
import { FoodNutrientRefService } from '../src/modules/food/food-nutrient-ref.service.js';
import { MealPreferenceService } from '../src/modules/meal/meal-preference.service.js';
import { MealNutritionService } from '../src/modules/meal-nutrition/meal-nutrition.service.js';
import { commonMealNorms } from '../src/modules/meal-recommendation/common-meals.js';
import {
  MealPatternService,
  buildProfile,
  describeProfile,
  filterForFocus,
  filterForSlot,
  recentDishTypeCounts,
  recommendationFocus,
  scoreCandidate,
  type HistoryItem,
  type ScoredCandidate,
} from '../src/modules/meal-recommendation/meal-pattern.service.js';
import {
  MEAL_RECOMMENDATION_JSON_SCHEMA,
  MEAL_RECOMMENDATION_SYSTEM_PROMPT,
  buildMealRecommendationUserPrompt,
  fallbackReason,
} from '../src/modules/meal-recommendation/meal-recommendation.prompts.js';
import {
  applySetRules as keepBySetRules,
  mapLlmItems,
  parseRecommendationOutput,
  pickFallback,
  tidyLlmKorean,
} from '../src/modules/meal-recommendation/meal-recommendation.service.js';
import {
  isSoupLike,
  nutritionSignalsFrom,
  supportedGapKeys,
  unsupportedNutrients,
  type NutritionSignals,
} from '../src/modules/meal-recommendation/nutrition-signals.js';
import { checkFacts, daysAgo, type Fact } from './meal-reason-facts.js';

const args = process.argv.slice(2);
const argValue = (name: string): string | null => {
  const eq = args.find((a) => a.startsWith(`${name}=`));
  if (eq) return eq.slice(name.length + 1);
  const i = args.indexOf(name);
  return i >= 0 ? (args[i + 1] ?? null) : null;
};
// 기준은 운영이 쓰는 모델(어드민 설정) — 로컬 설정과 다를 수 있어 이름으로 받는다.
const BASE_MODEL = argValue('--base') ?? 'kimi-k3.1-pro';
const ALT_MODEL = argValue('--alt') ?? 'gpt-oss:120b';
const REPEAT = Math.max(1, Math.min(5, Number(argValue('--repeat')) || 3));
const EMAILS = (argValue('--email') ?? '').split(',').map((s) => s.trim()).filter(Boolean);
const SLOTS = (argValue('--slots') ?? 'lunch,dinner').split(',').map((s) => s.trim()).filter(Boolean) as MealSlotType[];
const FROM_RAW = argValue('--from-raw');
// 서비스와 같은 호출 설정(meal-recommendation.service LLM_*). 시간 제한만 넉넉히 두고 60초 초과를 실패로 센다.
const LLM = { temperature: 0.4, maxTokens: 1200, numCtx: 8192, serviceTimeoutMs: 60_000, probeTimeoutMs: 120_000 };
const PROMPT_CANDIDATES = 25;
const PICK_MIN = 3;
const PICK_MAX = 5;
const SERVER_PICKS = 4;
const SALTY_MG = 1500;
const RECENT_DAYS = 2;
// 사용자에게 보이는 문장에 새어 나온 내부 말.
const INTERNAL_WORD = /태그|score|후보 목록|건강 점수|카테고리|최근와/;
const OUT_DIR = join(process.cwd(), 'data', 'meal-probe');

const PERSONAS = [
  { id: 'probe-nut-s', label: 'S 짠 국물 편중' },
  { id: 'probe-nut-m', label: 'M 고기·튀김' },
  { id: 'probe-nut-b', label: 'B 골고루(대조군)' },
];

const VARIANTS = ['A', 'P', 'B', 'C', 'D', 'E', 'E+'] as const;
type Variant = (typeof VARIANTS)[number];
type CallVariant = 'A' | 'P' | 'C' | 'D' | 'E';
const VARIANT_LABEL: Record<Variant, string> = {
  A: 'A 지금',
  P: 'P 프롬프트 규칙',
  B: 'B 서버 규칙',
  C: 'C 서버가 고름',
  D: 'D 교차 검수',
  E: 'E 다른 모델',
  'E+': 'E+ 다른 모델+규칙',
};
const CALLS_PER_RECOMMENDATION: Record<Variant, number> = { A: 1, P: 1, B: 1, C: 1, D: 2, E: 1, 'E+': 1 };

const mean = (xs: number[]): number | null => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : null);
const pctl = (xs: number[], q: number): number | null => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? s[Math.min(s.length - 1, Math.floor(q * (s.length - 1)))]! : null;
};
const fmt = (x: number | null, d = 2): string => (x === null || Number.isNaN(x) ? '-' : x.toFixed(d));
const pct = (x: number | null): string => (x === null ? '-' : `${Math.round(x * 100)}%`);
const sec = (ms: number | null): string => (ms === null ? '-' : `${(ms / 1000).toFixed(1)}s`);

// ── 세트 규칙 ────────────────────────────────────────────────────────────────
const isFried = (c: ScoredCandidate): boolean => c.dishType === 'fried';
// 서비스 폴백이 짠 식단에서 피하는 것과 같은 기준(국물 요리 또는 1인분 나트륨 1,500mg 이상).
const isSalty = (c: ScoredCandidate): boolean => isSoupLike(c) || (c.sodiumMg ?? 0) >= SALTY_MG;

interface Prepared {
  key: string;
  subjectId: string;
  subjectLabel: string;
  slot: MealSlotType;
  scored: ScoredCandidate[];
  candidates: ScoredCandidate[];
  promptInput: Parameters<typeof buildMealRecommendationUserPrompt>[0];
  prompt: string;
  recentFoods: readonly string[];
  history: HistoryItem[];
  shares: number[];
  recent: Set<string>;
  mainsEaten: Set<string>;
  nutrition: NutritionSignals | null;
  serverPicks: ScoredCandidate[];
}

interface Chosen {
  c: ScoredCandidate;
  reason: string;
  /** 모델이 쓴 원문(말실수만 다듬은 것) — 서버 검사 전. 서버가 넣은 항목이면 null. */
  raw: string | null;
  /** 모델이 쓴 그대로(다듬기 전) — 내부 말이 섞였는지 본다. */
  said: string | null;
  /** 화면에 나가는 이유가 모델 문장이 아니라 서버 문장. */
  byServer: boolean;
}

/** 점수 순 + 겹침 피하기(pickFallback)에 세트 규칙을 얹어 하나씩 고른다 — 튀김은 하나, 짠 식단이면 국물·짠 음식 하나. */
const serverPick = (p: Pick<Prepared, 'scored' | 'recentFoods' | 'nutrition'>, count: number, already: ScoredCandidate[] = []): ScoredCandidate[] => {
  const sodiumHigh = p.nutrition?.sodiumHigh === true;
  const picked = [...already];
  const out: ScoredCandidate[] = [];
  while (out.length < count) {
    const fried = picked.filter(isFried).length;
    const salty = picked.filter(isSalty).length;
    const pool = p.scored.filter((c) => !(isFried(c) && fried >= 1) && !(sodiumHigh && isSalty(c) && salty >= 1));
    const [next] = pickFallback(pool, p.recentFoods, 1, picked, sodiumHigh ? isSalty : undefined);
    if (!next) break;
    picked.push(next);
    out.push(next);
  }
  return out;
};
const serverItem = (c: ScoredCandidate): Chosen => ({ c, reason: fallbackReason(c), raw: null, said: null, byServer: true });
/** 서비스의 폴백 — 셋에 못 미치면 점수 순으로 채운다(짠 식단이면 국물·짠 음식은 대안이 있을 때 피함). */
const fillToMin = (picks: Chosen[], p: Pick<Prepared, 'scored' | 'recentFoods' | 'nutrition'>): Chosen[] => {
  if (picks.length >= PICK_MIN) return picks.slice(0, PICK_MAX);
  const avoid = p.nutrition?.sodiumHigh ? isSalty : undefined;
  const add = pickFallback(p.scored, p.recentFoods, PICK_MIN - picks.length, picks.map((x) => x.c), avoid);
  return [...picks, ...add.map(serverItem)];
};

/**
 * B — 서비스의 세트 규칙 그대로(meal-recommendation.service applySetRules — 이 프로빙으로 채택): 모델이 고른 순서대로 두고 규칙을
 * 넘긴 뒤쪽 항목만 뺀다. 셋에 못 미치면 서비스의 폴백이 채운다. A 는 이 규칙을 거치기 전의 모델 응답이다.
 */
const applySetRules = (picks: Chosen[], p: Prepared): Chosen[] =>
  fillToMin(
    keepBySetRules(picks.map((x) => ({ name: x.c.name, x })), p.scored, p.nutrition).map((k) => k.x),
    p,
  );

interface RawRun {
  variant: CallVariant;
  model: string;
  key: string;
  rep: number;
  ms: number;
  truncated: boolean;
  error: string | null;
  items: { name: string; reason: string }[];
  summary: string;
  completionTokens: number | null;
}

/** 모델 응답 → 화면에 나갈 항목(서비스의 mapLlmItems: 후보 밖 이름 버림, 근거 없는 영양 문장 지움). */
const fromLlm = (run: RawRun | undefined, pool: ScoredCandidate[], nutrition: NutritionSignals | null): Chosen[] => {
  if (!run || run.items.length === 0) return [];
  const rawByNorm = new Map<string, string>();
  const saidByNorm = new Map<string, string>();
  for (const it of run.items) {
    const norm = normalizeTerm(it.name);
    if (rawByNorm.has(norm)) continue;
    rawByNorm.set(norm, tidyLlmKorean(it.reason.trim()));
    saidByNorm.set(norm, it.reason.trim());
  }
  const byNorm = new Map(pool.map((c) => [c.nameNorm, c]));
  return mapLlmItems(run.items, pool, nutrition).flatMap((it) => {
    const c = byNorm.get(normalizeTerm(it.name));
    if (!c) return [];
    const raw = rawByNorm.get(c.nameNorm) ?? null;
    return [{ c, reason: it.reason, raw, said: saidByNorm.get(c.nameNorm) ?? null, byServer: !raw || (it.reason === fallbackReason(c) && raw !== it.reason) }];
  });
};

// ── 프롬프트 변형 ────────────────────────────────────────────────────────────
const LAST_LINE = '위 스키마의 JSON 객체로만 답하라.';
const beforeLastLine = (prompt: string, extra: string[]): string => {
  const body = prompt.endsWith(LAST_LINE) ? prompt.slice(0, -LAST_LINE.length).trimEnd() : prompt;
  return [body, '', ...extra, '', LAST_LINE].join('\n');
};
const setRuleLines = (sodiumHigh: boolean): string[] => [
  `- 튀김(후보 줄의 조리형태가 '튀김')은 한 세트에 하나까지만.`,
  ...(sodiumHigh ? ['- 국물·찌개·짠 음식(후보 줄 나트륨 1,500mg 이상)은 합쳐서 하나까지만.'] : []),
];
const promptP = (p: Prepared): string =>
  beforeLastLine(p.prompt, ['[세트 규칙 — 반드시 지킬 것]', ...setRuleLines(p.nutrition?.sodiumHigh === true)]);
const promptC = (p: Prepared): string =>
  beforeLastLine(buildMealRecommendationUserPrompt({ ...p.promptInput, candidates: p.serverPicks }), [
    `[이번에는 서버가 이미 골랐다] 후보 ${p.serverPicks.length}개를 모두 그대로 고르고(빼거나 더하지 않는다) 이유와 총평만 쓴다.`,
  ]);
const promptD = (p: Prepared, first: Chosen[], summary: string): string =>
  beforeLastLine(p.prompt, [
    '[1차 추천 — 다른 도우미가 고른 것]',
    JSON.stringify({ items: first.map((x) => ({ name: x.c.name, reason: x.reason })), summary }),
    '',
    '[검수] 위 1차 추천을 아래 규칙으로 검수해 최종 추천을 낸다.',
    ...setRuleLines(p.nutrition?.sodiumHigh === true),
    '- 같은 조리형태·같은 주재료가 겹치면 하나만 남긴다. 최근 이틀 안에 먹은 음식은 뺀다.',
    '- 이유가 [내 식사 패턴]·후보 줄과 어긋나면(먹은 것을 안 먹었다고, 태그에 없는 영양소를 말함) 그 이유만 고쳐 쓴다.',
    '- 규칙을 어긴 항목만 후보 목록 안의 다른 음식으로 바꾼다. 문제 없는 항목은 이름과 이유를 그대로 둔다. 3~5개를 유지한다.',
  ]);

// ── 집계 ─────────────────────────────────────────────────────────────────────
interface Agg {
  sets: number;
  ms: number[];
  fail: number;
  friedOver: number;
  saltyOver: number;
  saltySets: number;
  dupDish: number[];
  dupIng: number[];
  picks: number;
  recent: number;
  unfamiliar: number;
  llmReasons: number;
  claims: number;
  internalSaid: number;
  internalShown: number;
  facts: number;
  undecided: number;
  wrong: { where: string; name: string; fact: Fact }[];
  byServer: number;
  gapsFilled: number;
  gaps: number;
  sodium: number[];
  health: number[];
  rank: number[];
  consistency: number[];
  violations: string[];
}
const emptyAgg = (): Agg => ({
  sets: 0,
  ms: [],
  fail: 0,
  friedOver: 0,
  saltyOver: 0,
  saltySets: 0,
  dupDish: [],
  dupIng: [],
  picks: 0,
  recent: 0,
  unfamiliar: 0,
  llmReasons: 0,
  claims: 0,
  internalSaid: 0,
  internalShown: 0,
  facts: 0,
  undecided: 0,
  wrong: [],
  byServer: 0,
  gapsFilled: 0,
  gaps: 0,
  sodium: [],
  health: [],
  rank: [],
  consistency: [],
  violations: [],
});
const dupRatio = (vals: (string | null)[]): number => {
  const known = vals.filter((v): v is string => Boolean(v));
  return known.length <= 1 ? 0 : 1 - new Set(known).size / known.length;
};
const jaccard = (x: Set<string>, y: Set<string>): number =>
  x.size + y.size === 0 ? 1 : [...x].filter((n) => y.has(n)).length / new Set([...x, ...y]).size;

const main = async (): Promise<void> => {
  const prisma = new PrismaClient();
  try {
    await mkdir(OUT_DIR, { recursive: true });
    const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Seoul' });
    const month = Number(today.slice(5, 7));
    const pattern = new MealPatternService(prisma);
    const preferences = new MealPreferenceService(prisma);
    const nutritionSvc = new MealNutritionService(prisma, { refs: new FoodNutrientRefService(prisma) });
    const commonNorms = commonMealNorms(await loadLexicon(prisma));

    // ── 대상 ──
    const subjects: { id: string; label: string }[] = [];
    const found = new Set(
      (await prisma.user.findMany({ where: { id: { in: PERSONAS.map((u) => u.id) } }, select: { id: true } })).map((u) => u.id),
    );
    for (const u of PERSONAS) if (found.has(u.id)) subjects.push(u);
    for (const [i, email] of EMAILS.entries()) {
      const u = await prisma.user.findUnique({ where: { email }, select: { id: true } });
      if (u) subjects.push({ id: u.id, label: `R${i + 1} 실제 기록` });
    }
    if (subjects.length === 0) throw new Error('대상이 없습니다 — probe:meal-recommend-nutrition 으로 가상 사용자를 먼저 적재하거나 --email 을 주세요.');

    // ── 사람·끼니별 후보와 프롬프트(처리 방식과 무관하게 한 번) — 서비스의 create() 와 같은 순서 ──
    const prepared: Prepared[] = [];
    for (const s of subjects) {
      const pref = await preferences.get(s.id);
      const [history, feedback, analysis] = await Promise.all([
        pattern.loadHistory(s.id, today),
        pattern.loadFeedbackSignals(s.id, today),
        nutritionSvc.analyze(s.id, today, 14),
      ]);
      const nutrition = nutritionSignalsFrom(analysis);
      for (const slot of SLOTS) {
        const profile = buildProfile(history, slot, today, feedback);
        const raw = await pattern.buildCandidates(profile, pref, `${s.id}|${today}`);
        const mealType = pref.mealTypes[0] ?? null;
        const scored = filterForFocus(
          filterForSlot(
            raw
              .map((c) =>
                scoreCandidate(c, { profile, preference: pref, targetSlot: slot, mealType, month, tempC: null, rain: null, today, nutrition }),
              )
              .sort((a, b) => b.score - a.score),
            profile,
            slot,
            PICK_MIN,
          ),
          recommendationFocus(pref.weights, null),
          PICK_MIN,
        );
        const candidates = scored.slice(0, PROMPT_CANDIDATES);
        const promptInput: Prepared['promptInput'] = {
          profileText: describeProfile(profile, slot),
          candidates,
          targetSlot: slot,
          targetDate: today,
          mealType,
          weights: pref.weights,
          excludedFoods: pref.excludedFoods,
          dislikedFoods: pref.dislikedFoods,
          allergens: pref.allergens,
          note: null,
          entryCount: profile.entryCount,
          recentDishCounts: recentDishTypeCounts(profile),
          nutrition,
        };
        const recent = new Set<string>();
        for (const [norm, date] of profile.lastEatenByNorm) {
          const d = daysAgo(today, date);
          if (d >= 0 && d <= RECENT_DAYS) recent.add(norm);
        }
        const base = { scored, recentFoods: profile.recentFoods, nutrition };
        prepared.push({
          ...base,
          key: `${s.id}|${slot}`,
          subjectId: s.id,
          subjectLabel: s.label,
          slot,
          candidates,
          promptInput,
          prompt: buildMealRecommendationUserPrompt(promptInput),
          history,
          shares: [profile.dishTypeShare, profile.ingredientShare, profile.cuisineShare].flatMap((rec) =>
            Object.values(rec).map((v) => Math.round(v * 100)),
          ),
          recent,
          mainsEaten: new Set(history.filter((h) => h.isMain).map((h) => h.nameNorm)),
          serverPicks: serverPick(base, SERVER_PICKS),
        });
      }
    }

    // ── 원 응답: LLM 을 부르거나 저장본을 읽는다 ──
    let rawRuns: RawRun[];
    let baseModel = BASE_MODEL;
    let altModel = ALT_MODEL;
    let repeat = REPEAT;
    if (FROM_RAW) {
      const saved = JSON.parse(await readFile(FROM_RAW, 'utf8')) as {
        today?: string;
        base: string;
        alt: string;
        repeat: number;
        runs: RawRun[];
      };
      // 후보·기록은 오늘 기준으로 다시 만든다 — 날이 바뀌면 그때의 후보와 달라 숫자가 어긋난다(이유 수가 줄어든다).
      if (saved.today && saved.today !== today) {
        console.warn(`⚠️ 저장한 날(${saved.today})과 오늘(${today})이 다르다 — 후보가 달라져 지표가 그날 값과 맞지 않는다.`);
      }
      rawRuns = saved.runs;
      baseModel = saved.base;
      altModel = saved.alt;
      repeat = saved.repeat;
      console.log(`원 응답 ${rawRuns.length}건을 읽었다(${FROM_RAW}).`);
    } else {
      const aiConfig = new AiConfigService(prisma, buildLlmProviderEnv());
      const resolved = await aiConfig.getResolved('ollama-cloud', 'meal-recommend');
      if (!resolved) throw new Error('meal-recommend 용 ollama-cloud 설정이 없습니다(키 확인).');
      const provider = adapterCache.get({ ...resolved, timeoutMs: LLM.probeTimeoutMs });
      console.log(`기준 ${baseModel} · 다른 모델 ${altModel} · 대상 ${subjects.map((s) => s.label).join(', ')} · 끼니 ${SLOTS.join(',')} · 반복 ${repeat}`);
      rawRuns = [];
      const call = async (variant: CallVariant, model: string, p: Prepared, rep: number, prompt: string): Promise<RawRun> => {
        const ac = new AbortController();
        const timer = setTimeout(() => ac.abort(), LLM.probeTimeoutMs);
        const started = Date.now();
        let run: RawRun;
        try {
          const res = await provider.complete({
            prompt,
            systemPrompt: MEAL_RECOMMENDATION_SYSTEM_PROMPT,
            model,
            temperature: LLM.temperature,
            maxTokens: LLM.maxTokens,
            numCtx: LLM.numCtx,
            format: MEAL_RECOMMENDATION_JSON_SCHEMA as unknown as Record<string, unknown>,
            think: thinkOptionForModel(model),
            timeoutMs: LLM.probeTimeoutMs,
            signal: ac.signal,
          });
          const parsed = parseRecommendationOutput(res.text);
          run = {
            variant,
            model,
            key: p.key,
            rep,
            ms: Date.now() - started,
            truncated: res.doneReason === 'length',
            error: parsed ? null : '응답 형식 아님',
            items: parsed?.items ?? [],
            summary: parsed?.summary ?? '',
            completionTokens: res.completionTokens ?? null,
          };
        } catch (e) {
          run = {
            variant,
            model,
            key: p.key,
            rep,
            ms: Date.now() - started,
            truncated: false,
            error: (e as Error).message.slice(0, 120),
            items: [],
            summary: '',
            completionTokens: null,
          };
        } finally {
          clearTimeout(timer);
        }
        rawRuns.push(run);
        console.log(
          `${variant} ${p.subjectLabel} ${MEAL_SLOT_LABEL[p.slot]} #${rep + 1}: ${run.items.length ? run.items.map((i) => i.name).join(' / ') : `실패 ${run.error ?? ''}`} (${sec(run.ms)})`,
        );
        return run;
      };
      // 1단계 — 기준 모델(A·P·C)과 다른 모델(E)을 두 줄로 나란히. 같은 모델 호출은 겹치지 않게 차례로(지연을 재려고).
      const firstPass = new Map<string, RawRun>();
      await Promise.all([
        (async () => {
          for (const p of prepared) {
            for (let r = 0; r < repeat; r += 1) {
              firstPass.set(`${p.key}|${r}`, await call('A', baseModel, p, r, p.prompt));
              await call('P', baseModel, p, r, promptP(p));
              await call('C', baseModel, p, r, promptC(p));
            }
          }
        })(),
        (async () => {
          for (const p of prepared) for (let r = 0; r < repeat; r += 1) await call('E', altModel, p, r, p.prompt);
        })(),
      ]);
      // 2단계 — D: A 의 결과(화면에 나갈 모습)를 다른 모델이 검수.
      for (const p of prepared) {
        for (let r = 0; r < repeat; r += 1) {
          const a = firstPass.get(`${p.key}|${r}`);
          const first = fromLlm(a, p.scored, p.nutrition);
          if (first.length === 0) continue;
          await call('D', altModel, p, r, promptD(p, fillToMin(first, p), a?.summary ?? ''));
        }
      }
      const rawFile = join(OUT_DIR, `pipelines-raw-${today}.json`);
      await writeFile(rawFile, JSON.stringify({ today, base: baseModel, alt: altModel, repeat, runs: rawRuns }, null, 2));
      console.log(`원 응답: ${rawFile}`);
    }

    // ── 처리 방식별 최종 세트 ──
    const runOf = (variant: CallVariant, key: string, rep: number): RawRun | undefined =>
      rawRuns.find((x) => x.variant === variant && x.key === key && x.rep === rep);
    const llmFailed = (run: RawRun | undefined, picks: Chosen[]): boolean =>
      !run || picks.length === 0 || run.ms > LLM.serviceTimeoutMs;
    interface Final {
      picks: Chosen[];
      ms: number | null;
      fail: boolean;
    }
    const finalsOf = (p: Prepared, rep: number): Partial<Record<Variant, Final>> => {
      const out: Partial<Record<Variant, Final>> = {};
      const single = (variant: 'A' | 'P' | 'E'): Final | null => {
        const run = runOf(variant, p.key, rep);
        if (!run) return null;
        const llm = fromLlm(run, p.scored, p.nutrition);
        return { picks: fillToMin(llm, p), ms: run.ms, fail: llmFailed(run, llm) };
      };
      const a = single('A');
      if (a) {
        out.A = a;
        out.B = { picks: applySetRules(a.picks, p), ms: a.ms, fail: a.fail };
        // D — 검수가 실패하면(응답 없음·60초 초과) 1차 결과를 그대로 낸다.
        const d = runOf('D', p.key, rep);
        const reviewed = fromLlm(d, p.scored, p.nutrition);
        const dFail = llmFailed(d, reviewed);
        out.D = { picks: dFail ? a.picks : fillToMin(reviewed, p), ms: (a.ms ?? 0) + (d?.ms ?? 0), fail: a.fail || dFail };
      }
      const pv = single('P');
      if (pv) out.P = pv;
      const c = runOf('C', p.key, rep);
      if (c) {
        // C — 세트는 서버가 고른 그대로. 모델이 빠뜨린 항목은 서버 문장.
        const llm = fromLlm(c, p.serverPicks, p.nutrition);
        out.C = {
          picks: p.serverPicks.map((s) => llm.find((x) => x.c.nameNorm === s.nameNorm) ?? serverItem(s)),
          ms: c.ms,
          fail: llmFailed(c, llm),
        };
      }
      const e = single('E');
      if (e) {
        out.E = e;
        out['E+'] = { picks: applySetRules(e.picks, p), ms: e.ms, fail: e.fail };
      }
      return out;
    };

    const aggs = new Map<string, Agg>();
    const aggOf = (variant: Variant, subject: string | null): Agg => {
      const k = `${variant}|${subject ?? '*'}`;
      let a = aggs.get(k);
      if (!a) aggs.set(k, (a = emptyAgg()));
      return a;
    };
    const review = { changedSets: 0, fixed: 0, introduced: 0, failed: 0, sets: 0 };
    const violationOf = (picks: Chosen[], p: Prepared): { fried: boolean; salty: boolean } => ({
      fried: picks.filter((x) => isFried(x.c)).length >= 2,
      salty: p.nutrition?.sodiumHigh === true && picks.filter((x) => isSalty(x.c)).length >= 2,
    });
    const record = (variant: Variant, p: Prepared, rep: number, f: Final): void => {
      const v = violationOf(f.picks, p);
      const where = `${p.subjectLabel} ${MEAL_SLOT_LABEL[p.slot]} #${rep + 1}`;
      for (const a of [aggOf(variant, null), aggOf(variant, p.subjectId)]) {
        a.sets += 1;
        if (f.ms !== null) a.ms.push(f.ms);
        if (f.fail) a.fail += 1;
        if (v.fried) a.friedOver += 1;
        if (p.nutrition?.sodiumHigh) a.saltySets += 1;
        if (v.salty) a.saltyOver += 1;
        if (v.fried || v.salty) {
          a.violations.push(
            `${where} — ${v.fried ? '튀김 둘 이상' : ''}${v.fried && v.salty ? ' · ' : ''}${v.salty ? '국물·짠 음식 둘 이상' : ''}: ${f.picks
              .map((x) => `${x.c.name}${isFried(x.c) ? '(튀김)' : ''}${p.nutrition?.sodiumHigh && isSalty(x.c) ? `(짠 ${Math.round(x.c.sodiumMg ?? 0)}mg)` : ''}`)
              .join(' / ')}`,
          );
        }
        if (f.picks.length > 1) {
          a.dupDish.push(dupRatio(f.picks.map((x) => x.c.dishType)));
          a.dupIng.push(dupRatio(f.picks.map((x) => x.c.mainIngredient)));
        }
        const filled = new Set<string>();
        for (const x of f.picks) {
          a.picks += 1;
          if (p.recent.has(x.c.nameNorm)) a.recent += 1;
          if (!commonNorms.has(x.c.nameNorm) && !p.mainsEaten.has(x.c.nameNorm)) a.unfamiliar += 1;
          if (x.byServer) a.byServer += 1;
          if (x.raw !== null) {
            a.llmReasons += 1;
            if (unsupportedNutrients(x.raw, supportedGapKeys(x.c, p.nutrition)).length > 0) a.claims += 1;
            if (x.said !== null && INTERNAL_WORD.test(x.said)) a.internalSaid += 1;
            if (!x.byServer && INTERNAL_WORD.test(x.reason)) a.internalShown += 1;
          }
          if (!x.byServer) {
            const { facts, undecided } = checkFacts(x.reason, x.c, p.history, p.shares, today);
            a.facts += facts.length;
            a.undecided += undecided;
            for (const fact of facts.filter((y) => !y.ok)) a.wrong.push({ where, name: x.c.name, fact });
          }
          for (const key of supportedGapKeys(x.c, p.nutrition)) filled.add(key);
          if (x.c.sodiumMg !== null) a.sodium.push(x.c.sodiumMg);
          a.health.push(x.c.features['health'] ?? 0.5);
          a.rank.push(p.scored.findIndex((y) => y.nameNorm === x.c.nameNorm) + 1);
        }
        a.gapsFilled += filled.size;
        a.gaps += p.nutrition?.gaps.length ?? 0;
      }
    };
    for (const p of prepared) {
      const perVariant = new Map<Variant, Set<string>[]>();
      for (let r = 0; r < repeat; r += 1) {
        const finals = finalsOf(p, r);
        for (const variant of VARIANTS) {
          const f = finals[variant];
          if (!f) continue;
          record(variant, p, r, f);
          const sets = perVariant.get(variant) ?? [];
          sets.push(new Set(f.picks.map((x) => x.c.nameNorm)));
          perVariant.set(variant, sets);
        }
        if (finals.A && finals.D) {
          review.sets += 1;
          const before = violationOf(finals.A.picks, p);
          const after = violationOf(finals.D.picks, p);
          const names = (f: Final): string => f.picks.map((x) => x.c.nameNorm).sort().join('|');
          if (names(finals.A) !== names(finals.D)) review.changedSets += 1;
          if ((before.fried || before.salty) && !(after.fried || after.salty)) review.fixed += 1;
          if (!(before.fried || before.salty) && (after.fried || after.salty)) review.introduced += 1;
          if (finals.D.fail && !finals.A.fail) review.failed += 1;
        }
      }
      for (const [variant, sets] of perVariant) {
        const pairs: number[] = [];
        for (let i = 0; i < sets.length; i += 1) for (let j = i + 1; j < sets.length; j += 1) pairs.push(jaccard(sets[i]!, sets[j]!));
        const m = mean(pairs);
        if (m !== null) for (const a of [aggOf(variant, null), aggOf(variant, p.subjectId)]) a.consistency.push(m);
      }
    }

    // ── 리포트 ──
    const shown = VARIANTS.filter((v) => aggOf(v, null).sets > 0);
    const row = (label: string, f: (a: Agg, v: Variant) => string): string =>
      `| ${label} | ${shown.map((v) => f(aggOf(v, null), v)).join(' | ')} |`;
    const lines: string[] = [
      `# 식단 추천 처리 방식 비교 — ${today}`,
      '',
      `기준 모델 \`${baseModel}\`(think ${String(thinkOptionForModel(baseModel))}) · 다른 모델 \`${altModel}\`(think ${String(thinkOptionForModel(altModel))}) · 대상 ${subjects.length}명 × 끼니 ${SLOTS.length} × 반복 ${repeat}. 같은 후보(최대 ${PROMPT_CANDIDATES})·프롬프트 v6. 지표는 전부 규칙으로 셌다.`,
      '',
      '대상별 영양 신호: ' +
        subjects
          .map((s) => {
            const n = prepared.find((p) => p.subjectId === s.id)?.nutrition ?? null;
            return `${s.label} — ${n ? `${n.sodiumHigh ? '나트륨 많음' : '나트륨 기준 안'}, 부족 ${n.gaps.length}개` : '신호 없음'}`;
          })
          .join(' / '),
      '',
      `| 지표 | ${shown.map((v) => VARIANT_LABEL[v]).join(' | ')} |`,
      `|---|${shown.map(() => '---').join('|')}|`,
      row('추천 한 번의 LLM 호출 수', (_a, v) => String(CALLS_PER_RECOMMENDATION[v])),
      row('지연 p50 / p90', (a) => `${sec(pctl(a.ms, 0.5))} / ${sec(pctl(a.ms, 0.9))}`),
      row('실패(유효 응답 없음·60초 초과) / 세트', (a) => `${a.fail} / ${a.sets}`),
      row('**튀김 둘 이상인 세트**', (a) => `**${a.friedOver}** / ${a.sets}`),
      row('**짠 식단인데 국물·짠 음식 둘 이상**', (a) => `**${a.saltyOver}** / ${a.saltySets}`),
      row('세트 안 조리형태 겹침(↓)', (a) => pct(mean(a.dupDish))),
      row('세트 안 주재료 겹침(↓)', (a) => pct(mean(a.dupIng))),
      row(`최근 ${RECENT_DAYS}일 먹은 음식 고름`, (a) => `${a.recent} / ${a.picks}`),
      row('한 끼로 낯선 음식(흔한 한 끼·먹은 주식 밖)', (a) => `${a.unfamiliar} / ${a.picks}`),
      row('근거 없는 영양 주장(모델 원문) / 모델 이유', (a) => `${a.claims} / ${a.llmReasons}`),
      row('내부 말(태그·점수·카테고리)이 섞인 이유 — 모델 원문 / 화면', (a) => `${a.internalSaid} / ${a.internalShown}`),
      row('**이유의 사실 오류 / 확인한 주장**', (a) => `**${a.wrong.length}** / ${a.facts}`),
      row('　판정 보류', (a) => String(a.undecided)),
      row('서버 문장으로 나간 항목(모델 이유 없음)', (a) => `${a.byServer} / ${a.picks}`),
      row('부족 영양소 채움(채운 수 / 부족 수)', (a) => `${a.gapsFilled} / ${a.gaps} (${pct(a.gaps ? a.gapsFilled / a.gaps : null)})`),
      row('고른 음식 평균 나트륨', (a) => `${fmt(mean(a.sodium), 0)}mg`),
      row('고른 음식 건강 점수 평균', (a) => fmt(mean(a.health))),
      row('고른 음식 평균 점수 순위', (a) => fmt(mean(a.rank), 1)),
      row('한 번에 고른 수 평균', (a) => fmt(a.sets ? a.picks / a.sets : null, 1)),
      row('반복 일관성(같은 조건끼리 겹침)', (a) => pct(mean(a.consistency))),
      '',
      `교차 검수(D)가 한 일 — 세트 ${review.sets}개 중 음식을 바꾼 세트 ${review.changedSets}개 · 세트 규칙 위반을 고친 것 ${review.fixed}개 · 새로 만든 것 ${review.introduced}개 · 검수 실패(1차 결과 그대로) ${review.failed}개.`,
      '',
      '## 대상별 — 튀김 둘 이상 / 국물·짠 둘 이상 / 사실 오류',
      '',
      `| 대상 | ${shown.map((v) => VARIANT_LABEL[v]).join(' | ')} |`,
      `|---|${shown.map(() => '---').join('|')}|`,
      ...subjects.map(
        (s) =>
          `| ${s.label} | ${shown
            .map((v) => {
              const a = aggOf(v, s.id);
              return `${a.friedOver} / ${a.saltySets ? a.saltyOver : '-'} / ${a.wrong.length}`;
            })
            .join(' | ')} |`,
      ),
      '',
      '## 서버가 고른 세트(C)',
      '',
      ...prepared.map((p) => `- ${p.subjectLabel} ${MEAL_SLOT_LABEL[p.slot]}: ${p.serverPicks.map((c) => c.name).join(' / ')}`),
      '',
    ];
    for (const v of shown) {
      const a = aggOf(v, null);
      lines.push(`## ${VARIANT_LABEL[v]} — 세트 규칙 위반 ${a.violations.length}건 · 사실 오류 ${a.wrong.length}건`, '');
      for (const x of a.violations) lines.push(`- ${x}`);
      for (const w of a.wrong) lines.push(`- [${w.where}] **${w.name}** — ${w.fact.why}: “${w.fact.text}”`);
      lines.push('');
    }
    const reportFile = join(OUT_DIR, `pipelines-report-${today}.md`);
    await writeFile(reportFile, lines.join('\n'));
    console.log('');
    console.log(lines.slice(0, lines.indexOf('## 서버가 고른 세트(C)')).join('\n'));
    console.log(`리포트: ${reportFile}`);
  } finally {
    await prisma.$disconnect();
  }
};

main().catch((e: unknown) => {
  console.error(e);
  process.exitCode = 1;
});
