import type { MealStorySceneType, MealStorySwapTotalsType } from '@repo/api-contract';

// 냉장고 그림체(2026-12-25)의 바꿔 보기 — 고른 조합과 차이, 한 줄 말. 냉장고 화면(MealStoryFridge)과 글로 보기(MealStoryScenes)가
// 같이 쓴다. 값은 서버가 조합마다 낸 것(combos)뿐이고, 차이는 두 조합의 값을 뺀다 — 재료 하나의 몫을 따로 셈하지 않아 아래 한 그릇
// 값과 고르는 창의 차이가 늘 맞는다.

export type SwapScene = Extract<MealStorySceneType, { type: 'swap' }>;
export type SwapKey = 'kcal' | 'proteinG' | 'sodiumMg';
export type SwapTone = 'good' | 'bad' | 'same';

export const SWAP_KEYS: readonly SwapKey[] = ['kcal', 'proteinG', 'sodiumMg'];
const LABEL: Record<SwapKey, string> = { kcal: '열량', proteinG: '단백질', sodiumMg: '나트륨' };
const UNIT: Record<SwapKey, string> = { kcal: 'kcal', proteinG: 'g', sodiumMg: 'mg' };

/** 레시피 그대로의 조합 — 칸마다 0. */
export const baseKey = (scene: SwapScene): string => '0'.repeat(scene.slots.length);

/** 주소 등에서 온 조합 — 이 장면에 있는 조합이면 그대로, 아니면 레시피 그대로. */
export const validKey = (scene: SwapScene, raw: string | null | undefined): string =>
  raw && raw.length === scene.slots.length && scene.combos[raw] ? raw : baseKey(scene);

/** 칸(slot)에서 지금 고른 차례(0 = 레시피 그대로). */
export const pickAt = (key: string, slot: number): number => Number(key[slot] ?? 0);

/** 칸 하나만 바꾼 조합. */
export const keyWith = (key: string, slot: number, option: number): string =>
  `${key.slice(0, slot)}${option}${key.slice(slot + 1)}`;

export const courseFor = (scene: SwapScene, key: string): SwapScene['courses'][number] | null =>
  scene.courses.find((c) => c.pick === key) ?? null;

const round = (v: number, key: SwapKey): number => (key === 'proteinG' ? Math.round(v * 10) / 10 : Math.round(v));

/** b − a(같은 반올림). 어느 쪽이든 값을 모르면 null. */
export const swapDiff = (a: MealStorySwapTotalsType, b: MealStorySwapTotalsType, key: SwapKey): number | null => {
  const x = a[key];
  const y = b[key];
  return x === null || y === null ? null : round(y - x, key);
};

/** 좋아지는 쪽 — 열량·나트륨은 줄면, 단백질은 늘면. */
export const swapTone = (key: SwapKey, d: number | null): SwapTone =>
  d === null || d === 0 ? 'same' : (key === 'proteinG' ? d > 0 : d < 0) ? 'good' : 'bad';

const num = (v: number): string => v.toLocaleString('ko-KR');

/** '열량 −5kcal' · '단백질 그대로' · '나트륨 +345mg'(값을 모르면 '나트륨 ?'). */
export const swapDiffText = (key: SwapKey, d: number | null): string =>
  d === null ? `${LABEL[key]} ?` : d === 0 ? `${LABEL[key]} 그대로` : `${LABEL[key]} ${d > 0 ? '+' : '−'}${num(Math.abs(d))}${UNIT[key]}`;

/** '357kcal' — 값을 모르면 '?'. */
export const swapValueText = (t: MealStorySwapTotalsType, key: SwapKey): string =>
  t[key] === null ? '?' : `${num(t[key]!)}${UNIT[key]}`;

export const SWAP_LABEL = LABEL;
export const SWAP_UNIT = UNIT;

/** 한 줄 말을 고르는 기준 — 열량은 레시피 그대로의 5% 안이면 '거의 같다', 단백질은 3g 넘게, 나트륨은 1.4배부터 '짜진다'. */
export const SWAP_SAYS = { kcalSame: 0.05, proteinG: 3, sodiumRatio: 1.4 } as const;

/**
 * 고른 조합의 한 줄 말 — 레시피 그대로와 견준다. warn 은 따로 눈에 띄게 그릴 말(나트륨이 크게 늘 때).
 * 레시피 그대로면 고르기를 권하는 말.
 */
export const swapSays = (scene: SwapScene, key: string): { text: string; warn: string | null } => {
  const base = scene.combos[baseKey(scene)];
  const now = scene.combos[key];
  if (!base || !now || key === baseKey(scene)) return { text: '레시피 그대로예요. 없는 재료를 눌러 바꿔 보세요.', warn: null };
  const parts: string[] = [];
  const dk = swapDiff(base, now, 'kcal');
  if (dk !== null && base.kcal !== null) {
    parts.push(Math.abs(dk) <= base.kcal * SWAP_SAYS.kcalSame ? '열량은 거의 같아요.' : `열량이 ${num(Math.abs(dk))}kcal ${dk < 0 ? '가벼워져요' : '늘어요'}.`);
  }
  const dp = swapDiff(base, now, 'proteinG');
  if (dp !== null && Math.abs(dp) > SWAP_SAYS.proteinG) parts.push(`단백질은 ${num(Math.abs(dp))}g ${dp > 0 ? '더해져요' : '줄어요'}.`);
  const dn = swapDiff(base, now, 'sodiumMg');
  const warn =
    dn !== null && base.sodiumMg !== null && now.sodiumMg !== null && now.sodiumMg >= base.sodiumMg * SWAP_SAYS.sodiumRatio
      ? `나트륨이 ${num(dn)}mg 늘어요 — 양념은 맛을 보며 덜어 넣어요.`
      : null;
  return { text: parts.join(' '), warn };
};

/** 그림 표지(tools/meal-motion Poster)의 자석 — 앞에서부터 세 자리의 [레시피 재료, 대신 넣을 첫째 것]. 서버의 그림 표지 이름도 같은 것을 센다. */
export const posterSwaps = (scene: SwapScene | null) =>
  (scene?.slots ?? []).slice(0, 3).flatMap((s) => {
    const [base, other] = s.options;
    return base && other ? [{ base, other }] : [];
  });

/** 칸마다 지금 고른 것 — 냉장고에 그릴 이름·양·그림. */
export const chosenOption = (scene: SwapScene, key: string, slot: number): SwapScene['slots'][number]['options'][number] | null =>
  scene.slots[slot]?.options[pickAt(key, slot)] ?? null;
