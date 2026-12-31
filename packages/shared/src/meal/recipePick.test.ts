import { beforeEach, describe, expect, it } from 'vitest';
import type { MealRecipePartsType, MealRecipePickType, MealStoryFoodResultType } from '@repo/api-contract';
import { mealStoryQuickItem } from '../hooks/useMealStory.js';
import { useMealDraftStore } from '../stores/mealDraftStore.js';
import { addQuickMealItem } from './draftStart.js';
import { chooseRecipeSwap, emptyRecipePick, findPantry, knownRecipePick, recipePickOf, recipePickOfSwap, setRecipeAddedPortion, toggleRecipeAdded, toggleRecipeIngredient } from './recipePick.js';

const part = (id: string) => ({ id, label: id, detail: id, grams: 1, values: {} });
const parts: MealRecipePartsType = {
  slug: 's',
  name: '국수',
  ingredients: [
    { ...part('egg'), options: [part('tofu'), part('tuna')], similar: [], slot: 1 },
    { ...part('konjac'), options: [part('cabbage')], similar: [], slot: 0 },
    { ...part('lettuce'), options: [], similar: [], slot: null },
  ],
  pantry: [
    { ...part('kimchi'), label: '배추김치', group: '채소', aliases: ['김치'] },
    { ...part('radish-kimchi'), label: '열무김치', group: '채소', aliases: [] },
    { ...part('hen-egg'), label: '달걀', group: '고기', aliases: ['계란'] },
  ],
};

describe('레시피 재료 고르기', () => {
  it('누르면 빼고, 바꾼 것·뺀 것은 레시피대로 되돌린다 — 다 되돌리면 고름이 없다', () => {
    const removed = toggleRecipeIngredient(emptyRecipePick('s'), 'egg')!;
    expect(removed).toEqual({ slug: 's', removed: ['egg'], swaps: {}, added: [] });
    const swapped = chooseRecipeSwap(removed, 'egg', 'tofu')!;
    expect(swapped).toEqual({ slug: 's', removed: [], swaps: { egg: 'tofu' }, added: [] });
    expect(chooseRecipeSwap(swapped, 'egg', 'tuna')!.swaps).toEqual({ egg: 'tuna' });
    expect(chooseRecipeSwap(swapped, 'egg', 'tofu')).toEqual(removed);
    expect(toggleRecipeIngredient(swapped, 'egg')).toBeNull();
    expect(toggleRecipeIngredient(removed, 'egg')).toBeNull();
  });

  it('냉장고 조합 — 칸 차례로 재료를 찾는다, 레시피 그대로면 고름이 없다', () => {
    expect(recipePickOfSwap(parts, '12')).toEqual({ slug: 's', removed: [], swaps: { egg: 'tuna', konjac: 'cabbage' }, added: [] });
    expect(recipePickOfSwap(parts, '00')).toBeNull();
  });

  it('원고에서 사라진 재료는 떼고 이어서 고른다', () => {
    expect(knownRecipePick(parts, { slug: 's', removed: ['gone', 'lettuce'], swaps: { egg: 'gone', konjac: 'cabbage', lettuce: 'x' }, added: [] })).toEqual({
      slug: 's',
      removed: ['lettuce'],
      swaps: { konjac: 'cabbage' },
      added: [],
    });
  });

  it('넣은 재료 — 보통 양으로 넣고, 다시 누르면 뺀다. 목록에서 사라진 것은 떼고 이름만 적은 것은 남긴다', () => {
    const one = toggleRecipeAdded(emptyRecipePick('s'), { id: 'kimchi', name: '배추김치' })!;
    expect(one.added).toEqual([{ id: 'kimchi', name: '배추김치', portion: 'normal' }]);
    expect(setRecipeAddedPortion(one, 'kimchi', 'small').added[0]!.portion).toBe('small');
    expect(toggleRecipeAdded(one, { id: 'kimchi', name: '배추김치' })).toBeNull();
    const typed = toggleRecipeAdded({ ...one, added: [{ id: 'gone', name: '사라진 것', portion: 'normal' }] }, { id: null, name: '들깨가루' })!;
    expect(knownRecipePick(parts, typed).added).toEqual([{ id: null, name: '들깨가루', portion: 'normal' }]);
    // 이 칸이 생기기 전에 쓰다 둔 초안.
    expect(recipePickOf({ slug: 's', removed: ['egg'], swaps: {} } as unknown as MealRecipePickType)!.added).toEqual([]);
  });

  it('재료 찾기 — 이름·다른 이름으로, 그 말로 시작하는 것 먼저. 다른 이름이 똑같으면 그것으로 본다', () => {
    expect(findPantry(parts.pantry, '김치')).toMatchObject({ items: [{ id: 'kimchi' }, { id: 'radish-kimchi' }], exact: { id: 'kimchi' } });
    expect(findPantry(parts.pantry, ' 계란 ').exact?.id).toBe('hen-egg');
    expect(findPantry(parts.pantry, '열무').exact).toBeNull();
    expect(findPantry(parts.pantry, '들깨가루')).toEqual({ items: [], exact: null });
    expect(findPantry(parts.pantry, '  ').items).toEqual([]);
  });

  describe('기록 초안', () => {
    const food: MealStoryFoodResultType = { foodId: 'f', name: '국수', dishType: 'noodle' };
    const pick = { slug: 's', removed: ['egg'], swaps: {}, added: [] };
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
