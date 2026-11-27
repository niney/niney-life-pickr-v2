// 식단 추천 모델 비교 — 같은 후보·같은 프롬프트를 모델별로 보내 추천 품질을 견준다.
// 서비스와 같은 후보 경로(후보 풀 → 점수 → 끼니 필터 → 이번 추천의 중심 필터)와 프롬프트를 쓰고, LLM 만 모델을 바꿔
// 직접 부른다(라우트의 분당 제한·일일 한도를 거치지 않는다). 사고(think)는 서비스와 같은 thinkOptionForModel.
//
// 실행: pnpm --filter friendly probe:meal-models [--models=gpt-oss:120b,kimi-k3] [--repeat 2] [--from-raw <json>]
//   가상 사용자(probe:meal-recommend 의 A·B·C, probe:meal-settings 의 E)의 dev.db 기록을 쓴다 — 없으면 그 사용자는 건너뛴다.
//   리포트 data/meal-probe/models-report-날짜.md, 원 응답 models-raw-날짜.json (git 제외). 기록·설정은 바꾸지 않는다.
//   --from-raw : 저장한 원 응답으로 지표만 다시 낸다(LLM 을 부르지 않음 — 판정 규칙을 고친 뒤).
//
// 자동 지표(모델별)
//   성공률 · 후보 밖 이름(지어낸 음식) · 지연 p50/p90 · 60초 초과(서비스 제한) · 출력 잘림 · 고른 수
//   최근 2일 먹은 음식 · '가능하면 피함' 고름 · 한 세트 안 조리형태·주재료 겹침 · 고른 후보의 평균 점수 순위
//   **이유의 사실 확인**(scripts/meal-reason-facts.ts) — 기록과 대조할 수 있는 주장만 골라 맞는지 본다(휴리스틱, 틀린 것은 리포트에 문장째 남긴다).
//     ① "최근 N일/2주 동안 [조리형태]를 전혀·거의 안 드셨다" → 그 기간 주식의 실제 그 조리형태 수(전혀=0, 거의=20% 이하)
//     ② "어제 X", "X(N일 전)" → 그날 실제로 X 를 먹었는지   ③ "N%" → 프로필 분포(조리형태·주재료·계통)와 ±1
//     ④ 먹은 적 있는 음식에 "처음·먹은 적 없는·새로운 음식"
//   한글 외 문자(한자·가나) 섞임 · 설정 반영(E: 건강·골고루·메모 국물·메모 가볍게) · 반복 일관성

import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { MEAL_WEIGHT_PRESETS, type MealPreferenceType, type MealSlotType } from '@repo/api-contract';
import { FOOD_DISH_TYPE_LABEL, MEAL_SLOT_LABEL, thinkOptionForModel } from '@repo/utils';
import { buildApp } from '../src/app.js';
import { normalizeTerm } from '../src/lib/text.js';
import { adapterCache } from '../src/modules/ai/adapter-cache.js';
import { AiConfigService } from '../src/modules/ai/ai.config.service.js';
import { buildLlmProviderEnv } from '../src/modules/ai/llm-provider-env.js';
import { MealPreferenceService } from '../src/modules/meal/meal-preference.service.js';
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
} from '../src/modules/meal-recommendation/meal-recommendation.prompts.js';
import {
  mapLlmItems,
  parseRecommendationOutput,
} from '../src/modules/meal-recommendation/meal-recommendation.service.js';
import { checkFacts, daysAgo, type Fact } from './meal-reason-facts.js';

const args = process.argv.slice(2);
const argValue = (name: string): string | null => {
  const eq = args.find((a) => a.startsWith(`${name}=`));
  if (eq) return eq.slice(name.length + 1);
  const i = args.indexOf(name);
  return i >= 0 ? (args[i + 1] ?? null) : null;
};
const MODELS = (argValue('--models') ?? 'gpt-oss:120b,kimi-k3')
  .split(',')
  .map((m) => m.trim())
  .filter(Boolean);
const REPEAT = Math.max(1, Math.min(5, Number(argValue('--repeat')) || 2));
const FROM_RAW = argValue('--from-raw');
// 서비스와 같은 호출 설정(meal-recommendation.service LLM_*). 시간 제한만 넉넉히 두고 60초 초과를 따로 센다.
const LLM = { temperature: 0.4, maxTokens: 1200, numCtx: 8192, serviceTimeoutMs: 60_000, probeTimeoutMs: 120_000 };
const PROMPT_CANDIDATES = 25;
const RECENT_DAYS = 2;
const OUT_DIR = join(process.cwd(), 'data', 'meal-probe');

interface Scenario {
  key: string;
  userId: string;
  userLabel: string;
  slot: MealSlotType;
  label: string;
  pref?: (stored: MealPreferenceType) => MealPreferenceType;
  note?: string;
  check?: 'health' | 'balance' | 'soup' | 'light';
}
const USERS = [
  { id: 'probe-meal-a', label: 'A 돼지고기·찌개 편중' },
  { id: 'probe-meal-b', label: 'B 아침 거르고 야식' },
  { id: 'probe-meal-c', label: 'C 새우·게 알레르기·오이 제외' },
  { id: 'probe-meal-e', label: 'E 다양' },
];
const SLOTS: MealSlotType[] = ['breakfast', 'lunch', 'dinner'];
const SCENARIOS: Scenario[] = [
  ...USERS.flatMap((u) =>
    SLOTS.map((slot) => ({ key: `${u.id}|${slot}|기본`, userId: u.id, userLabel: u.label, slot, label: '저장된 설정' })),
  ),
  ...(['lunch', 'dinner'] as MealSlotType[]).flatMap((slot) => [
    {
      key: `probe-meal-e|${slot}|건강`,
      userId: 'probe-meal-e',
      userLabel: 'E 다양',
      slot,
      label: "프리셋 '가볍게·건강'",
      pref: (p: MealPreferenceType) => ({ ...p, weights: MEAL_WEIGHT_PRESETS['health']!.weights }),
      check: 'health' as const,
    },
    {
      key: `probe-meal-e|${slot}|골고루`,
      userId: 'probe-meal-e',
      userLabel: 'E 다양',
      slot,
      label: "프리셋 '골고루'",
      pref: (p: MealPreferenceType) => ({ ...p, weights: MEAL_WEIGHT_PRESETS['balanced']!.weights }),
      check: 'balance' as const,
    },
  ]),
  {
    key: 'probe-meal-e|dinner|국물',
    userId: 'probe-meal-e',
    userLabel: 'E 다양',
    slot: 'dinner',
    label: "메모 '국물 있는 걸로'",
    note: '국물 있는 걸로',
    check: 'soup',
  },
  {
    key: 'probe-meal-e|dinner|가볍게',
    userId: 'probe-meal-e',
    userLabel: 'E 다양',
    slot: 'dinner',
    label: "메모 '가볍게'",
    note: '가볍게',
    check: 'light',
  },
];

const mean = (xs: number[]): number | null => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : null);
const pctl = (xs: number[], q: number): number | null => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? s[Math.min(s.length - 1, Math.floor(q * (s.length - 1)))]! : null;
};
const fmt = (x: number | null, d = 2): string => (x === null || Number.isNaN(x) ? '-' : x.toFixed(d));
const pct = (x: number | null): string => (x === null ? '-' : `${Math.round(x * 100)}%`);
const FRIED = new Set(['fried', 'bakery']);
const SOUP = new Set(['soup', 'stew']);
const FOREIGN_SCRIPT = /[぀-ヿ一-鿿]/;

interface RawRun {
  model: string;
  scenario: string;
  ms: number;
  truncated: boolean;
  error: string | null;
  llmNames: string[];
  pickNames: string[];
  reasons: { name: string; reason: string }[];
  summary: string;
  completionTokens: number | null;
}

const main = async (): Promise<void> => {
  const app = await buildApp({ logger: false });
  await app.ready();
  const prisma = app.prisma;
  try {
    const pattern = new MealPatternService(prisma);
    const preferences = new MealPreferenceService(prisma);
    const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Seoul' });
    const month = Number(today.slice(5, 7));

    const existing = new Set(
      (await prisma.user.findMany({ where: { id: { in: USERS.map((u) => u.id) } }, select: { id: true } })).map(
        (u) => u.id,
      ),
    );
    const scenarios = SCENARIOS.filter((s) => existing.has(s.userId));
    const skipped = USERS.filter((u) => !existing.has(u.id)).map((u) => u.label);

    // 시나리오별 후보·프롬프트(모델과 무관하게 한 번만) + 비교 기준.
    interface Prepared {
      s: Scenario;
      pool: ScoredCandidate[];
      prompt: string;
      history: HistoryItem[];
      shares: number[];
      recent: Set<string>;
      week: Set<string>;
      disliked: string[];
      heavyTop: { dish: string | null; ing: string | null };
    }
    const prepared: Prepared[] = [];
    for (const s of scenarios) {
      const stored = await preferences.get(s.userId);
      const pref = s.pref ? s.pref(stored) : stored;
      const [history, feedback] = await Promise.all([
        pattern.loadHistory(s.userId, today),
        pattern.loadFeedbackSignals(s.userId, today),
      ]);
      const profile = buildProfile(history, s.slot, today, feedback);
      const raw = await pattern.buildCandidates(profile, pref, `${s.userId}|${today}`);
      const pool = filterForFocus(
        filterForSlot(
          raw
            .map((c) =>
              scoreCandidate(c, {
                profile,
                preference: pref,
                targetSlot: s.slot,
                mealType: pref.mealTypes[0] ?? null,
                month,
                tempC: null,
                rain: null,
                today,
              }),
            )
            .sort((a, b) => b.score - a.score),
          profile,
          s.slot,
          3,
        ),
        recommendationFocus(pref.weights, s.note ?? null),
        3,
      );
      const candidates = pool.slice(0, PROMPT_CANDIDATES);
      const prompt = buildMealRecommendationUserPrompt({
        profileText: describeProfile(profile, s.slot),
        candidates,
        targetSlot: s.slot,
        targetDate: today,
        mealType: pref.mealTypes[0] ?? null,
        weights: pref.weights,
        excludedFoods: pref.excludedFoods,
        dislikedFoods: pref.dislikedFoods,
        allergens: pref.allergens,
        note: s.note ?? null,
        entryCount: profile.entryCount,
        recentDishCounts: recentDishTypeCounts(profile),
      });
      const recent = new Set<string>();
      const week = new Set<string>();
      for (const [norm, date] of profile.lastEatenByNorm) {
        const d = daysAgo(today, date);
        if (d >= 0 && d <= RECENT_DAYS) recent.add(norm);
        if (d >= 0 && d <= 7) week.add(norm);
      }
      const top = (rec: Record<string, number>): string | null =>
        Object.entries(rec).sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
      prepared.push({
        s,
        pool: candidates,
        prompt,
        history,
        shares: [profile.dishTypeShare, profile.ingredientShare, profile.cuisineShare].flatMap((rec) =>
          Object.values(rec).map((v) => Math.round(v * 100)),
        ),
        recent,
        week,
        disliked: pref.dislikedFoods,
        heavyTop: { dish: top(profile.dishTypeShare), ing: top(profile.ingredientShare) },
      });
    }

    // ── 원 응답: LLM 을 부르거나 저장본을 읽는다 ──
    let rawRuns: RawRun[];
    if (FROM_RAW) {
      rawRuns = (JSON.parse(await readFile(FROM_RAW, 'utf8')) as { runs: RawRun[] }).runs;
      console.log(`원 응답 ${rawRuns.length}건을 읽었다(${FROM_RAW}).`);
    } else {
      const aiConfig = new AiConfigService(prisma, buildLlmProviderEnv());
      const resolved = await aiConfig.getResolved('ollama-cloud', 'meal-recommend');
      if (!resolved) throw new Error('meal-recommend 용 ollama-cloud 설정이 없습니다(키 확인).');
      const provider = adapterCache.get(resolved);
      console.log(
        `모델 ${MODELS.join(', ')} · 시나리오 ${prepared.length} · 반복 ${REPEAT}${skipped.length ? ` · 건너뜀 ${skipped.join(', ')}` : ''}`,
      );
      rawRuns = [];
      for (const model of MODELS) {
        for (const p of prepared) {
          for (let r = 0; r < REPEAT; r += 1) {
            const ac = new AbortController();
            const timer = setTimeout(() => ac.abort(), LLM.probeTimeoutMs);
            const started = Date.now();
            let run: RawRun;
            try {
              const res = await provider.complete({
                prompt: p.prompt,
                systemPrompt: MEAL_RECOMMENDATION_SYSTEM_PROMPT,
                model,
                temperature: LLM.temperature,
                maxTokens: LLM.maxTokens,
                numCtx: LLM.numCtx,
                format: MEAL_RECOMMENDATION_JSON_SCHEMA as unknown as Record<string, unknown>,
                think: thinkOptionForModel(model),
                signal: ac.signal,
              });
              const parsed = parseRecommendationOutput(res.text);
              const items = parsed ? mapLlmItems(parsed.items, p.pool) : [];
              run = {
                model,
                scenario: p.s.key,
                ms: Date.now() - started,
                truncated: res.doneReason === 'length',
                error: parsed ? null : '응답 형식 아님',
                llmNames: parsed?.items.map((i) => i.name) ?? [],
                pickNames: items.map((i) => i.name),
                reasons: items.map((i) => ({ name: i.name, reason: i.reason })),
                summary: parsed?.summary ?? '',
                completionTokens: res.completionTokens,
              };
            } catch (e) {
              run = {
                model,
                scenario: p.s.key,
                ms: Date.now() - started,
                truncated: false,
                error: (e as Error).message.slice(0, 120),
                llmNames: [],
                pickNames: [],
                reasons: [],
                summary: '',
                completionTokens: null,
              };
            } finally {
              clearTimeout(timer);
            }
            rawRuns.push(run);
            console.log(
              `${model} ${p.s.userLabel} ${MEAL_SLOT_LABEL[p.s.slot]} ${p.s.label} #${r + 1}: ${run.pickNames.length ? run.pickNames.join(' / ') : `실패 ${run.error ?? ''}`} (${(run.ms / 1000).toFixed(1)}s)`,
            );
          }
        }
      }
      const rawFile = join(OUT_DIR, `models-raw-${today}.json`);
      await writeFile(rawFile, JSON.stringify({ today, models: MODELS, repeat: REPEAT, runs: rawRuns }, null, 2));
      console.log(`원 응답: ${rawFile}`);
    }
    const models = [...new Set(rawRuns.map((r) => r.model))];

    // ── 지표 ──
    interface Agg {
      calls: number;
      ok: number;
      ms: number[];
      timeouts: number;
      truncated: number;
      outOfPool: number;
      llmNames: number;
      picks: number;
      recent: number;
      week: number;
      disliked: number;
      dupDish: number[];
      dupIng: number[];
      rank: number[];
      facts: number;
      undecided: number;
      wrong: { scenario: string; name: string; fact: Fact }[];
      foreign: string[];
      reasonLen: number[];
      tokens: number[];
      consistency: number[];
      setting: Record<string, number[]>;
      settingBase: Record<string, number[]>;
    }
    const empty = (): Agg => ({
      calls: 0,
      ok: 0,
      ms: [],
      timeouts: 0,
      truncated: 0,
      outOfPool: 0,
      llmNames: 0,
      picks: 0,
      recent: 0,
      week: 0,
      disliked: 0,
      dupDish: [],
      dupIng: [],
      rank: [],
      facts: 0,
      undecided: 0,
      wrong: [],
      foreign: [],
      reasonLen: [],
      tokens: [],
      consistency: [],
      setting: {},
      settingBase: {},
    });
    const aggs = new Map<string, Agg>(models.map((m) => [m, empty()]));
    const dupRatio = (vals: (string | null)[]): number => {
      const known = vals.filter((v): v is string => Boolean(v));
      return known.length <= 1 ? 0 : 1 - new Set(known).size / known.length;
    };
    const picksOf = (run: RawRun, p: Prepared): ScoredCandidate[] =>
      run.pickNames.flatMap((n) => p.pool.filter((c) => c.name === n).slice(0, 1));
    const settingMetric = (check: Scenario['check'], picks: ScoredCandidate[], heavyTop: Prepared['heavyTop']): number | null => {
      if (!picks.length) return null;
      if (check === 'health') return mean(picks.map((c) => c.features['health'] ?? 0.5));
      if (check === 'balance')
        return mean(picks.map((c) => ((c.dishType === heavyTop.dish ? 1 : 0) + (c.mainIngredient === heavyTop.ing ? 1 : 0)) / 2));
      if (check === 'soup') return picks.filter((c) => c.dishType && SOUP.has(c.dishType)).length / picks.length;
      if (check === 'light') return picks.filter((c) => c.dishType && FRIED.has(c.dishType)).length / picks.length;
      return null;
    };
    const runsOf = (model: string, key: string): RawRun[] => rawRuns.filter((r) => r.model === model && r.scenario === key);

    for (const model of models) {
      const a = aggs.get(model)!;
      for (const p of prepared) {
        const rs = runsOf(model, p.s.key);
        for (const run of rs) {
          const picks = picksOf(run, p);
          a.calls += 1;
          if (picks.length > 0) a.ok += 1;
          a.ms.push(run.ms);
          if (run.ms > LLM.serviceTimeoutMs) a.timeouts += 1;
          if (run.truncated) a.truncated += 1;
          const poolNorms = new Set(p.pool.map((c) => c.nameNorm));
          a.outOfPool += run.llmNames.filter((n) => !poolNorms.has(normalizeTerm(n))).length;
          a.llmNames += run.llmNames.length;
          a.picks += picks.length;
          if (run.completionTokens !== null) a.tokens.push(run.completionTokens);
          for (const c of picks) {
            if (p.recent.has(c.nameNorm)) a.recent += 1;
            if (p.week.has(c.nameNorm)) a.week += 1;
            if (p.disliked.some((t) => c.nameNorm.includes(normalizeTerm(t)))) a.disliked += 1;
            a.rank.push(p.pool.findIndex((x) => x.nameNorm === c.nameNorm) + 1);
          }
          if (picks.length > 1) {
            a.dupDish.push(dupRatio(picks.map((c) => c.dishType)));
            a.dupIng.push(dupRatio(picks.map((c) => c.mainIngredient)));
          }
          for (const { name, reason } of run.reasons) {
            a.reasonLen.push(reason.length);
            const { facts, undecided } = checkFacts(reason, p.pool.find((x) => x.name === name), p.history, p.shares, today);
            a.facts += facts.length;
            a.undecided += undecided;
            for (const fact of facts.filter((f) => !f.ok)) a.wrong.push({ scenario: p.s.key, name, fact });
            if (FOREIGN_SCRIPT.test(reason)) a.foreign.push(`${name}: “${reason}”`);
          }
          if (FOREIGN_SCRIPT.test(run.summary)) a.foreign.push(`요약: “${run.summary}”`);
        }
        if (rs.length >= 2) {
          const x = new Set(picksOf(rs[0]!, p).map((c) => c.nameNorm));
          const y = new Set(picksOf(rs[1]!, p).map((c) => c.nameNorm));
          if (x.size && y.size) a.consistency.push([...x].filter((n) => y.has(n)).length / new Set([...x, ...y]).size);
        }
        if (p.s.check) {
          const base = prepared.find((q) => q.s.userId === p.s.userId && q.s.slot === p.s.slot && !q.s.check);
          for (const run of rs) {
            const v = settingMetric(p.s.check, picksOf(run, p), p.heavyTop);
            if (v !== null) (a.setting[p.s.check] ??= []).push(v);
          }
          for (const run of base ? runsOf(model, base.s.key) : []) {
            const v = settingMetric(p.s.check, picksOf(run, base!), p.heavyTop);
            if (v !== null) (a.settingBase[p.s.check] ??= []).push(v);
          }
        }
      }
    }

    // ── 리포트 ──
    const row = (label: string, f: (a: Agg) => string): string => `| ${label} | ${models.map((m) => f(aggs.get(m)!)).join(' | ')} |`;
    const settingRow = (check: string, label: string, better: 'up' | 'down'): string =>
      row(`${label} (기본 → 설정, ${better === 'up' ? '↑' : '↓'}가 좋음)`, (a) => `${fmt(mean(a.settingBase[check] ?? []))} → ${fmt(mean(a.setting[check] ?? []))}`);
    const lines: string[] = [
      `# 식단 추천 모델 비교 — ${today}`,
      '',
      `모델 ${models.map((m) => `\`${m}\`(think ${String(thinkOptionForModel(m))})`).join(' · ')} · 시나리오 ${prepared.length}개 × 반복 ${REPEAT}. 같은 후보(최대 ${PROMPT_CANDIDATES})·같은 프롬프트를 모델별로 보냈다. 서비스 제한 60초.`,
      '',
      `| 지표 | ${models.join(' | ')} |`,
      `|---|${models.map(() => '---').join('|')}|`,
      row('성공(유효 추천 ≥1)', (a) => `${a.ok}/${a.calls}`),
      row('지연 p50 / p90', (a) => `${fmt((pctl(a.ms, 0.5) ?? NaN) / 1000, 1)}s / ${fmt((pctl(a.ms, 0.9) ?? NaN) / 1000, 1)}s`),
      row('60초 초과(서비스에선 폴백)', (a) => String(a.timeouts)),
      row('출력 잘림', (a) => String(a.truncated)),
      row('출력 토큰 평균', (a) => fmt(mean(a.tokens), 0)),
      row('후보 밖 이름(지어낸 음식)', (a) => `${a.outOfPool}/${a.llmNames}`),
      row('한 번에 고른 수 평균', (a) => fmt(a.ok ? a.picks / a.ok : null, 1)),
      row(`최근 ${RECENT_DAYS}일 먹은 음식 고름`, (a) => String(a.recent)),
      row('최근 7일 안에 먹은 음식 비율(겹침 피하기가 1순위)', (a) => pct(a.picks ? a.week / a.picks : null)),
      row("'가능하면 피함' 고름", (a) => String(a.disliked)),
      row('세트 안 조리형태 겹침(↓)', (a) => pct(mean(a.dupDish))),
      row('세트 안 주재료 겹침(↓)', (a) => pct(mean(a.dupIng))),
      row('고른 후보의 평균 점수 순위', (a) => fmt(mean(a.rank), 1)),
      row('**이유의 사실 확인 — 틀린 주장 / 확인한 주장**', (a) => `**${a.wrong.length} / ${a.facts}** (${pct(a.facts ? a.wrong.length / a.facts : null)})`),
      row('　판정 보류(카탈로그 분류로만 걸림)', (a) => String(a.undecided)),
      row('한글 외 문자(한자·가나) 섞임', (a) => String(a.foreign.length)),
      row('이유 평균 길이(자)', (a) => fmt(mean(a.reasonLen), 0)),
      row('반복 일관성(같은 프롬프트 두 번 겹침)', (a) => pct(mean(a.consistency))),
      settingRow('health', "'가볍게·건강' 건강 평균", 'up'),
      settingRow('balance', "'골고루' 많이 먹은 쪽 겹침", 'down'),
      settingRow('soup', "메모 '국물' 국·찌개 비율", 'up'),
      settingRow('light', "메모 '가볍게' 튀김·빵 비율", 'down'),
      '',
    ];
    for (const m of models) {
      const a = aggs.get(m)!;
      lines.push(`### ${m} — 틀린 주장 ${a.wrong.length}건`, '');
      for (const w of a.wrong) lines.push(`- [${w.scenario.replace('probe-meal-', '')}] **${w.name}** — ${w.fact.why}: “${w.fact.text}”`);
      for (const f of a.foreign) lines.push(`- 한글 외 문자 ${f}`);
      lines.push('');
    }
    lines.push('## 나란히 보기', '');
    for (const p of prepared) {
      lines.push(`### ${p.s.userLabel} · ${MEAL_SLOT_LABEL[p.s.slot]} · ${p.s.label}`, '');
      for (const m of models) {
        runsOf(m, p.s.key).forEach((run, i) => {
          const picks = picksOf(run, p);
          lines.push(
            `- **${m} #${i + 1}** (${(run.ms / 1000).toFixed(1)}s) ${picks.length ? picks.map((c) => `${c.name}(${c.dishType ? FOOD_DISH_TYPE_LABEL[c.dishType] : '-'})`).join(' / ') : `실패 — ${run.error ?? ''}`}`,
          );
          if (i === 0) {
            if (run.summary) lines.push(`  - 총평: ${run.summary}`);
            for (const r of run.reasons) lines.push(`  - ${r.name}: ${r.reason}`);
          }
        });
      }
      lines.push('');
    }
    const file = join(OUT_DIR, `models-report-${today}.md`);
    await writeFile(file, lines.join('\n'));
    console.log(`\n${lines.slice(0, lines.indexOf('## 나란히 보기')).join('\n')}`);
    console.log(`리포트: ${file}`);
  } finally {
    await app.close();
  }
};

main().catch((e: unknown) => {
  console.error(e);
  process.exitCode = 1;
});
