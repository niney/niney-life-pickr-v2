import { beforeEach, describe, expect, it } from 'vitest';
import type { MealRecipePartsType, MealStoryFoodResultType } from '@repo/api-contract';
import { mealStoryQuickItem } from '../hooks/useMealStory.js';
import { useMealDraftStore } from '../stores/mealDraftStore.js';
import { addQuickMealItem } from './draftStart.js';
import { chooseRecipeSwap, emptyRecipePick, knownRecipePick, recipePickOfSwap, toggleRecipeIngredient } from './recipePick.js';

const part = (id: string) => ({ id, label: id, detail: id, grams: 1, values: {} });
const parts: MealRecipePartsType = {
  slug: 's',
  name: '국수',
  ingredients: [
    { ...part('egg'), options: [part('tofu'), part('tuna')], slot: 1 },
    { ...part('konjac'), options: [part('cabbage')], slot: 0 },
    { ...part('lettuce'), options: [], slot: null },
  ],
};

describe('레시피 재료 고르기', () => {
  it('누르면 빼고, 바꾼 것·뺀 것은 레시피대로 되돌린다 — 다 되돌리면 고름이 없다', () => {
    const removed = toggleRecipeIngredient(emptyRecipePick('s'), 'egg')!;
    expect(removed).toEqual({ slug: 's', removed: ['egg'], swaps: {} });
    const swapped = chooseRecipeSwap(removed, 'egg', 'tofu')!;
    expect(swapped).toEqual({ slug: 's', removed: [], swaps: { egg: 'tofu' } });
    expect(chooseRecipeSwap(swapped, 'egg', 'tuna')!.swaps).toEqual({ egg: 'tuna' });
    expect(chooseRecipeSwap(swapped, 'egg', 'tofu')).toEqual(removed);
    expect(toggleRecipeIngredient(swapped, 'egg')).toBeNull();
    expect(toggleRecipeIngredient(removed, 'egg')).toBeNull();
  });

  it('냉장고 조합 — 칸 차례로 재료를 찾는다, 레시피 그대로면 고름이 없다', () => {
    expect(recipePickOfSwap(parts, '12')).toEqual({ slug: 's', removed: [], swaps: { egg: 'tuna', konjac: 'cabbage' } });
    expect(recipePickOfSwap(parts, '00')).toBeNull();
  });

  it('원고에서 사라진 재료는 떼고 이어서 고른다', () => {
    expect(knownRecipePick(parts, { slug: 's', removed: ['gone', 'lettuce'], swaps: { egg: 'gone', konjac: 'cabbage', lettuce: 'x' } })).toEqual({
      slug: 's',
      removed: ['lettuce'],
      swaps: { konjac: 'cabbage' },
    });
  });

  describe('기록 초안', () => {
    const food: MealStoryFoodResultType = { foodId: 'f', name: '국수', dishType: 'noodle' };
    const pick = { slug: 's', removed: ['egg'], swaps: {} };
    beforeEach(() => void useMealDraftStore.getState().clear());

    it('이미 넣어 둔 레시피 음식이면 줄을 늘리지 않고 방금 고른 재료만 옮긴다', () => {
      addQuickMealItem(mealStoryQuickItem(food));
      addQuickMealItem(mealStoryQuickItem(food, undefined, pick));
      expect(useMealDraftStore.getState().items).toMatchObject([{ name: '국수', recipe: pick }]);
      // 고름 없이 다시 와도 고른 것은 남는다.
      addQuickMealItem(mealStoryQuickItem(food));
      expect(useMealDraftStore.getState().items).toMatchObject([{ recipe: pick }]);
    });

    it('다른 음식으로 바뀌면 고름을 지우고, 양만 바꾸면 남긴다', () => {
      addQuickMealItem(mealStoryQuickItem(food, undefined, pick));
      const id = useMealDraftStore.getState().items[0]!.clientId;
      useMealDraftStore.getState().updateItem(id, { portion: 'small' });
      expect(useMealDraftStore.getState().items[0]!.recipe).toEqual(pick);
      useMealDraftStore.getState().updateItem(id, { foodId: 'other' });
      expect(useMealDraftStore.getState().items[0]!.recipe).toBeNull();
    });
  });
});
