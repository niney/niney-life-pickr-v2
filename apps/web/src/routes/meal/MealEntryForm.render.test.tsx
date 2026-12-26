import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { http, HttpResponse } from 'msw';
import { setMealDraftPrincipal, useAuthStore, useMealDraftStore } from '@repo/shared';
import { server } from '~/test/msw';
import type * as RowModule from './MealItemInputRow';
import { MealNewPage } from './MealEntryFormPage';

// 입력 폼이 키 하나에 다시 그리는 범위 — 2026-12 성능 검토에서 폼이 초안 스토어를 통째로 구독해 메모·이름 한 글자마다 모든 음식
// 줄을 다시 그리던 것을 고쳤다. 줄(MealItemInputRow)이 그려진 횟수를 줄마다 세어, 고친 범위가 다시 넓어지지 않게 지킨다.

const renders = vi.hoisted(() => new Map<string, number>());

vi.mock('./MealItemInputRow', async (importOriginal) => {
  const actual = await importOriginal<typeof RowModule>();
  const Counted = (props: ComponentProps<typeof actual.MealItemInputRow>) => {
    renders.set(props.item.clientId, (renders.get(props.item.clientId) ?? 0) + 1);
    return <actual.MealItemInputRow {...props} />;
  };
  return { ...actual, MealItemInputRow: Counted };
});

const USER = {
  id: 'u1',
  email: 'u@x.com',
  role: 'USER',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
} as const;

const total = () => [...renders.values()].reduce((sum, n) => sum + n, 0);

describe('입력 폼 — 바뀐 칸만 다시 그린다', () => {
  beforeEach(async () => {
    sessionStorage.clear();
    useAuthStore.setState({ token: 't', user: { ...USER }, isGuest: false });
    await setMealDraftPrincipal('u1');
    useMealDraftStore.getState().clear();
    server.use(
      http.get('/api/v1/auth/me', () => HttpResponse.json(USER)),
      http.get('/api/v1/meals/time-presets', () => HttpResponse.json({ presets: [] })),
      http.get('/api/v1/meals/items/frequent', () => HttpResponse.json({ items: [] })),
      // 새 기록의 기본 끼니 재료 — 오늘 적은 기록·'안 먹음'.
      http.get('/api/v1/meals', () => HttpResponse.json({ items: [], nextCursor: null })),
      http.get('/api/v1/meals/skips', () => HttpResponse.json({ skips: [] })),
      http.get('/api/v1/meals/extras', ({ request }) =>
        HttpResponse.json({
          date: new URL(request.url).searchParams.get('date'),
          known: [],
          choices: { side: [], dairy: [], fruit: [] },
        }),
      ),
      http.get('/api/v1/food/search', () => HttpResponse.json({ items: [] })),
    );
  });

  it('메모를 치거나 끼니를 바꿔도 음식 줄은 다시 그리지 않고, 이름을 고치면 그 줄만 다시 그린다', async () => {
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={['/meal/new']}>
          <Routes>
            <Route path="/meal/new" element={<MealNewPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );
    const memo = await screen.findByLabelText('메모');
    fireEvent.click(screen.getByRole('button', { name: /음식 추가/ }));
    fireEvent.click(screen.getByRole('button', { name: /음식 추가/ }));
    expect(screen.getAllByLabelText('음식 이름')).toHaveLength(3);
    // 새 기록의 끼니는 지금 시각으로 정해진다 — 아래에서 '저녁'을 눌러 실제로 바뀌게 아침에서 시작한다.
    act(() => useMealDraftStore.getState().setField('slot', 'breakfast'));

    renders.clear();
    for (const text of ['팀', '팀 점', '팀 점심']) fireEvent.change(memo, { target: { value: text } });
    fireEvent.click(screen.getByRole('button', { name: '저녁' }));
    expect(useMealDraftStore.getState().memo).toBe('팀 점심');
    expect(useMealDraftStore.getState().slot).toBe('dinner');
    expect(total()).toBe(0);

    const [first, second, third] = useMealDraftStore.getState().items.map((item) => item.clientId);
    fireEvent.change(screen.getAllByLabelText('음식 이름')[0]!, { target: { value: '김치찌개' } });
    expect(renders.get(first!) ?? 0).toBeGreaterThan(0);
    expect(renders.get(second!) ?? 0).toBe(0);
    expect(renders.get(third!) ?? 0).toBe(0);
  });
});
