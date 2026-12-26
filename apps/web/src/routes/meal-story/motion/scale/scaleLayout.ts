import type { MealStoryScaleFoodType as Food, MealStorySceneType } from '@repo/api-contract';

export type BalanceScene = Extract<MealStorySceneType, { type: 'balance' }>;
export type Weighing = { food: Food; grams: number; mode: 'weigh' | 'protein' | 'energy' };

export const isLevel = (food: Food, grams: number) => grams >= food.near[0] && grams <= food.near[1];

// 손으로 고른 눈금만 주소에 둔다. 개인 기록과 입력 중인 실제 분량은 주소에 남기지 않는다.
export const readWeighing = (options: Food[], query: string | null): Weighing => {
  const [id, value, mode, extra] = (query ?? '').split('.');
  const food = options.find((f) => f.id === id);
  const grams = Number(value);
  const first = options[0]!;
  if (!food || !value || !Number.isInteger(grams) || !food.values[grams] || extra !== undefined) {
    return { food: first, grams: Math.floor(first.matchG * 0.6), mode: 'weigh' };
  }
  const comparison = first !== food && isLevel(food, grams) && (mode === 'energy' || mode === 'protein');
  return { food, grams, mode: comparison ? mode : 'weigh' };
};

export const scaleAngle = (left: number, right: number, level: boolean) =>
  level ? 0 : 10 * Math.tanh((2.05 * (right - left)) / Math.max(left, right, 1));

export const nextWeighing = (options: Food[], state: Weighing): Weighing => {
  const { mode, food, grams } = state;
  if (mode !== 'weigh') return { ...state, mode: mode === 'energy' ? 'protein' : 'energy' };
  if (!isLevel(food, grams)) return { ...state, grams: food.matchG };
  if (food !== options[0]) return { ...state, mode: 'energy' };
  const next = options[1]!;
  return { mode, food: next, grams: Math.min(grams, next.values.length - 1) };
};
