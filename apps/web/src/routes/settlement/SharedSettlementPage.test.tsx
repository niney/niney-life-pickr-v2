import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { http, HttpResponse } from 'msw';
import type { SharedSettlementSessionType } from '@repo/api-contract';
import { server } from '~/test/msw';
import { TEST_PLACE_ID, settlementSession } from './testFixtures';
import { SharedSettlementPage } from './SharedSettlementPage';

// 공유받은 정산(/s/:token) — 받은 사람이 사이트로 들어올 길(2026-12-27): 차수 식당 이름 → 가게 상세(/r/:placeId, 값이
// 있을 때만), 바닥 'Life Pickr 에서 정산하기' → 새 정산(/me/settlements/new).

const TOKEN = 'share-tok';

// 저장본(소유자 응답)에서 공유 응답 모양으로 — userId·차수 영수증 필드를 뺀다(서버와 같은 규칙).
const sharedFrom = (): SharedSettlementSessionType => {
  const first = settlementSession().rounds[0]!;
  const owner = settlementSession({
    rounds: [
      first,
      // 2차 — 식당 값이 빈 예전 자료(글자만).
      { ...first, id: 'round-2', orderIndex: 1, restaurantPlaceId: '', restaurantName: '골목 호프' },
    ],
  });
  return {
    ...(({ userId: _u, ...rest }) => rest)(owner),
    rounds: owner.rounds.map(({ receiptPreviewUrl: _p, receiptImageToken: _t, ...r }) => r),
  };
};

const renderShared = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })}>
      <MemoryRouter initialEntries={[`/s/${TOKEN}`]}>
        <Routes>
          <Route path="/s/:token" element={<SharedSettlementPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );

describe('SharedSettlementPage', () => {
  it('차수 식당 이름은 가게 상세로(값이 있을 때만), 바닥 링크는 새 정산으로', async () => {
    server.use(http.get(`/api/v1/share/settlements/${TOKEN}`, () => HttpResponse.json(sharedFrom())));

    renderShared();

    const restaurant = await screen.findByRole('link', { name: '초밥천국' });
    expect(restaurant).toHaveAttribute('href', `/r/${TEST_PLACE_ID}`);
    // 식당 값이 비면 링크 없이 이름만(차수 카드·정산표 둘 다에 이름이 있다).
    expect(screen.getAllByText(/골목 호프/).length).toBeGreaterThan(0);
    expect(screen.queryByRole('link', { name: /골목 호프/ })).toBeNull();
    expect(screen.getByRole('link', { name: /Life Pickr 에서 정산하기/ })).toHaveAttribute('href', '/me/settlements/new');
  });
});
