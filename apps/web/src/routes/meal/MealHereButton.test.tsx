import { beforeEach, describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { emptyMealItem, setMealDraftPrincipal, useAuthStore, useMealDraftStore } from '@repo/shared';
import { mealEntryHandoffOf } from './mealEntryStart';
import { MealHereButton } from './MealHereButton';

// 여기서 먹었어요(식당 상세의 식단 입구) — 비로그인은 로그인 뒤 이 식당으로 돌아오고(2026-12-26 전엔 홈으로 떨어졌다), 로그인하면
// 남은 draft 를 앱과 같은 규칙으로 판정해 새 기록 화면에 넘긴다(다른 식당의 기록은 식당을 바꾸지 않는다).

const USER = {
  id: 'u1',
  email: 'u@x.com',
  role: 'USER',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
} as const;

const Where = () => {
  const location = useLocation();
  return <output data-testid="where">{`${location.pathname}${location.search}`}</output>;
};

const NewEntryProbe = () => (
  <output data-testid="handoff">{JSON.stringify(mealEntryHandoffOf(useLocation().state))}</output>
);

const renderAt = (path: string) =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/restaurants-v2/:id" element={<MealHereButton placeId="p1" placeName="미스터유" />} />
        <Route path="/login" element={<p>로그인 화면</p>} />
        <Route path="/meal/new" element={<NewEntryProbe />} />
      </Routes>
      <Where />
    </MemoryRouter>,
  );

const handoff = () => JSON.parse(screen.getByTestId('handoff').textContent ?? 'null');
const press = () => fireEvent.click(screen.getByRole('button', { name: '여기서 먹었어요' }));

describe('여기서 먹었어요', () => {
  beforeEach(async () => {
    sessionStorage.clear();
    useAuthStore.setState({ token: 't', user: { ...USER }, isGuest: false });
    await setMealDraftPrincipal('u1');
    useMealDraftStore.getState().clear();
  });

  it('비로그인은 로그인으로 — 로그인 뒤 보던 식당(탭까지)으로 돌아오게 지금 주소를 next 로 넘긴다', async () => {
    useAuthStore.setState({ token: null, user: null, isGuest: false });
    await setMealDraftPrincipal(null);
    renderAt('/restaurants-v2/p1?tab=menu');
    press();
    expect(screen.getByText('로그인 화면')).toBeInTheDocument();
    expect(screen.getByTestId('where')).toHaveTextContent(
      `/login?next=${encodeURIComponent('/restaurants-v2/p1?tab=menu')}`,
    );
  });

  it('쓰다 둔 기록이 없으면 이 식당으로 새로 열게 넘긴다', () => {
    renderAt('/restaurants-v2/p1');
    press();
    expect(handoff()).toMatchObject({ ask: { place: { placeId: 'p1', placeName: '미스터유' } }, opening: 'fresh' });
  });

  it('쓰다 둔 기록 — 식당이 없으면 이 식당만 얹고, 다른 식당의 기록은 식당을 바꾸지 않는다(입력 화면이 알린다)', () => {
    useMealDraftStore.getState().start({ eatenAt: '2026-12-25T03:00:00.000Z', eatenDate: '2026-12-25', slot: 'lunch' });
    useMealDraftStore.getState().addItem({ ...emptyMealItem(), name: '김치찌개' });
    const first = renderAt('/restaurants-v2/p1');
    press();
    expect(handoff().opening).toBe('added');
    expect(useMealDraftStore.getState().placeName).toBe('미스터유');
    first.unmount();

    useMealDraftStore.getState().setPlace({ placeId: 'p2', placeName: '만감' });
    renderAt('/restaurants-v2/p1');
    press();
    expect(handoff().opening).toBe('other');
    expect([useMealDraftStore.getState().placeId, useMealDraftStore.getState().placeName]).toEqual(['p2', '만감']);
  });
});
