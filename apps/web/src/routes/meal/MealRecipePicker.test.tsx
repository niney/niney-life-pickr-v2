import { beforeEach, describe, expect, it } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { http, HttpResponse } from 'msw';
import type { MealRecipePartsType } from '@repo/api-contract';
import { draftItemToInput, emptyMealItem, setMealDraftPrincipal, useAuthStore, useMealDraftStore } from '@repo/shared';
import { server } from '~/test/msw';
import { MealItemInputRow } from './MealItemInputRow';

// 건강식단 레시피의 재료 고르기 — 안 넣은 것을 누르면 빠지고, 대신 넣을 것이 있으면 그 아래에서 고른다. 보인 열량·저장으로 보내는 고름.

const part = (id: string, label: string, kcal: number, proteinG: number) => ({ id, label, detail: `${label} 10g`, grams: 10, values: { kcal, proteinG } });
const parts: MealRecipePartsType = {
  slug: 'bibim',
  name: '반반 비빔국수',
  ingredients: [
    { ...part('noodle', '소면', 200, 5), options: [], similar: [], slot: null },
    { ...part('egg', '달걀', 73, 7), options: [part('tofu', '두부', 74, 8), part('tuna', '참치', 60, 12)], similar: [], slot: 0 },
    { ...part('cucumber', '오이', 7, 1), options: [], similar: ['cabbage'], slot: null },
  ],
  pantry: [
    { ...part('kimchi', '배추김치', 20, 1), detail: '배추김치 1/3컵 50g', grams: 50, group: '김치·채소', aliases: ['김치'] },
    { ...part('cabbage', '양배추', 15, 1), detail: '양배추 한 줌 50g', grams: 50, group: '김치·채소', aliases: [] },
    { ...part('cheese', '슬라이스 치즈', 67, 3), detail: '슬라이스 치즈 1장 20g', grams: 20, group: '햄·치즈', aliases: [] },
  ],
};
const listItem = { slug: 'bibim', status: 'draft', title: '국수', summary: '', topic: null, kicker: null, publishedAt: '2026-12-25', coverUrl: null, sceneCount: 1, look: 'fridge', recipeFoodId: 'food-1', swapFoodIds: ['food-old'] };

const Row = () => {
  const item = useMealDraftStore((s) => s.items[0]);
  const updateItem = useMealDraftStore((s) => s.updateItem);
  return item ? <MealItemInputRow item={item} onChange={(patch) => updateItem(item.clientId, patch)} onRemove={() => undefined} /> : null;
};
const renderRow = (over: Partial<Parameters<ReturnType<typeof useMealDraftStore.getState>['addItem']>[0]> = {}) => {
  useMealDraftStore.getState().addItem({ ...emptyMealItem(), name: '반반 비빔국수', foodId: 'food-1', source: 'catalog', ...over });
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <Row />
    </QueryClientProvider>,
  );
};
const box = () => screen.findByRole('group', { name: '반반 비빔국수 재료' });
const chip = (name: string) => within(screen.getByRole('group', { name: '반반 비빔국수 재료' })).getByRole('button', { name });
const sent = () => draftItemToInput(useMealDraftStore.getState().items[0]!).recipe;

describe('MealRecipePicker', () => {
  beforeEach(async () => {
    sessionStorage.clear();
    useAuthStore.setState({
      token: 't',
      user: { id: 'u1', email: 'u@x.com', role: 'ADMIN', createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z' },
      isGuest: false,
    });
    await setMealDraftPrincipal('u1');
    useMealDraftStore.getState().clear();
    server.use(
      http.get('/api/v1/meal-stories', () => HttpResponse.json({ items: [listItem] })),
      http.get('/api/v1/meal-stories/bibim/recipe', () => HttpResponse.json(parts)),
    );
  });

  it('레시피 음식이면 재료를 모두 넣은 것으로 펼치고, 누른 재료를 빼 열량을 다시 센다', async () => {
    renderRow();
    expect(await box()).toHaveTextContent('약 280kcal · 단백질 13g');
    expect(chip('오이')).toHaveAttribute('aria-pressed', 'true');
    expect(sent()).toBeNull();
    fireEvent.click(chip('오이'));
    expect(chip('오이')).toHaveAttribute('aria-pressed', 'false');
    expect(await box()).toHaveTextContent('약 273kcal · 단백질 12g');
    expect(await box()).toHaveTextContent('오이 뺌');
    expect(sent()).toEqual({ slug: 'bibim', removed: ['cucumber'], swaps: {}, added: [] });
    // 다시 누르면 레시피 그대로 — 고름을 보내지 않는다.
    fireEvent.click(chip('오이'));
    expect(sent()).toBeNull();
  });

  it('대신 넣을 것이 있는 재료 — 빼면 고를 것이 나오고, 고르면 그 재료로 바뀐다. 레시피대로로 한 번에 되돌린다', async () => {
    renderRow();
    await box();
    expect(screen.queryByRole('group', { name: '달걀 대신 넣은 것' })).not.toBeInTheDocument();
    fireEvent.click(chip('달걀'));
    const swap = screen.getByRole('group', { name: '달걀 대신 넣은 것' });
    fireEvent.click(within(swap).getByRole('button', { name: '두부' }));
    expect(sent()).toEqual({ slug: 'bibim', removed: [], swaps: { egg: 'tofu' }, added: [] });
    expect(await box()).toHaveTextContent('달걀 대신 두부');
    expect(await box()).toHaveTextContent('약 281kcal');
    // 고른 것을 다시 누르면 안 넣은 것으로.
    fireEvent.click(within(swap).getByRole('button', { name: '두부' }));
    expect(sent()).toEqual({ slug: 'bibim', removed: ['egg'], swaps: {}, added: [] });
    fireEvent.click(screen.getByRole('button', { name: '레시피대로' }));
    expect(sent()).toBeNull();
  });

  it('재료 넣기 — 묶음에서 골라 보통 양으로 넣고, 조금·많이로 바꾸고, 이름으로도 찾는다', async () => {
    renderRow();
    await box();
    fireEvent.click(screen.getByRole('button', { name: '재료 넣기' }));
    const panel = screen.getByRole('group', { name: '재료 넣기' });
    fireEvent.click(within(panel).getByRole('button', { name: '햄·치즈' }));
    fireEvent.click(within(panel).getByRole('button', { name: '슬라이스 치즈' }));
    expect(await box()).toHaveTextContent('약 347kcal');
    const added = screen.getByRole('list', { name: '더 넣은 재료' });
    expect(added).toHaveTextContent('슬라이스 치즈 1장 20g');
    fireEvent.click(within(added).getByRole('button', { name: '슬라이스 치즈 많이' }));
    expect(added).toHaveTextContent('약 30g');
    expect(await box()).toHaveTextContent('약 381kcal');
    // 다른 이름으로 찾아 엔터 — 넣고 나면 찾던 말을 비워 이어서 넣는다.
    const find = within(panel).getByRole('textbox', { name: '재료 찾기' });
    fireEvent.change(find, { target: { value: '김치' } });
    fireEvent.keyDown(find, { key: 'Enter' });
    expect(find).toHaveValue('');
    expect(sent()).toEqual({
      slug: 'bibim',
      removed: [],
      swaps: {},
      added: [
        { id: 'cheese', name: '슬라이스 치즈', portion: 'large' },
        { id: 'kimchi', name: '배추김치', portion: 'normal' },
      ],
    });
    expect(await box()).toHaveTextContent('슬라이스 치즈(많이)·배추김치 넣음');
    fireEvent.click(within(added).getByRole('button', { name: '슬라이스 치즈 빼기' }));
    fireEvent.click(within(added).getByRole('button', { name: '배추김치 빼기' }));
    expect(sent()).toBeNull();
  });

  it('목록에 없는 재료는 친 이름 그대로 — 열량은 모름으로 두고 합계에 넣지 않는다. Esc 는 이 칸만 닫는다', async () => {
    renderRow();
    await box();
    fireEvent.click(screen.getByRole('button', { name: '재료 넣기' }));
    const find = screen.getByRole('textbox', { name: '재료 찾기' });
    fireEvent.change(find, { target: { value: '들깨가루' } });
    fireEvent.click(screen.getByRole('button', { name: /그대로 넣기 \(열량 모름\)/ }));
    expect(await box()).toHaveTextContent('약 280kcal');
    expect(screen.getByRole('list', { name: '더 넣은 재료' })).toHaveTextContent('들깨가루 열량 모름');
    expect(sent()?.added).toEqual([{ id: null, name: '들깨가루', portion: 'normal' }]);
    let escaped = false;
    const onKey = () => (escaped = true);
    window.addEventListener('keydown', onKey);
    fireEvent.keyDown(find, { key: 'Escape' });
    window.removeEventListener('keydown', onKey);
    expect(screen.queryByRole('textbox', { name: '재료 찾기' })).not.toBeInTheDocument();
    expect(escaped).toBe(false);
  });

  it('뺀 재료 아래에 비슷한 흔한 재료를 권하고, 다른 재료는 그 묶음부터 펼친다', async () => {
    renderRow();
    await box();
    fireEvent.click(chip('오이'));
    const row = screen.getByRole('group', { name: '오이 대신 넣은 것' });
    fireEvent.click(within(row).getByRole('button', { name: '양배추' }));
    expect(await box()).toHaveTextContent('오이 뺌 · 양배추 넣음');
    expect(within(row).getByRole('button', { name: '양배추' })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(within(row).getByRole('button', { name: '다른 재료' }));
    expect(within(screen.getByRole('group', { name: '재료 넣기' })).getByRole('button', { name: '김치·채소' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('먹은 양을 곱해 보이고, 마지막 하나는 뺄 수 없다', async () => {
    renderRow({ servings: 0.5, recipe: { slug: 'bibim', removed: ['egg'], swaps: {}, added: [] } });
    expect(await box()).toHaveTextContent('약 104kcal · 단백질 3g');
    fireEvent.click(chip('오이'));
    expect(chip('소면')).toBeDisabled();
  });

  it('이름을 바꾸면 고름도 풀린다 — 다른 음식의 재료가 아니다', async () => {
    renderRow({ recipe: { slug: 'bibim', removed: ['egg'], swaps: {}, added: [] } });
    await box();
    fireEvent.change(screen.getByRole('combobox', { name: '음식 이름' }), { target: { value: '비빔국수' } });
    await waitFor(() => expect(screen.queryByRole('group', { name: '반반 비빔국수 재료' })).not.toBeInTheDocument());
    expect(sent()).toBeNull();
  });

  it('조합마다 만들던 예전 음식·레시피가 아닌 음식에는 나오지 않는다', async () => {
    renderRow({ name: '반반 비빔국수(두부)', foodId: 'food-old' });
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(screen.queryByText('넣은 재료')).not.toBeInTheDocument();
  });
});
