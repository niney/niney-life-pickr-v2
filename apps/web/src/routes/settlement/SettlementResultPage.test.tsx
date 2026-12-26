import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { http, HttpResponse } from 'msw';
import { useAuthStore } from '@repo/shared';
import { server } from '~/test/msw';
import { SettlementResultPage } from './SettlementResultPage';
import { TEST_PLACE_ID, settlementSession } from './testFixtures';

// 저장된 정산 보기의 '뒤로'·삭제 뒤 이동 — 옛 v1 상세(/restaurants/:id)가 아니라 지금 쓰는 맛집 화면(v2)의 그 식당 상세로.

const SESSION = settlementSession();
const SESSION_URL = `/api/v1/settlements/${SESSION.id}`;

const LocationProbe = () => <div data-testid="location">{useLocation().pathname}</div>;

const renderPage = () =>
  render(
    <QueryClientProvider
      client={
        new QueryClient({
          defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false } },
        })
      }
    >
      <MemoryRouter initialEntries={[`/restaurants/${TEST_PLACE_ID}/settle/${SESSION.id}`]}>
        <LocationProbe />
        <Routes>
          <Route path="/restaurants/:placeId/settle/:id" element={<SettlementResultPage />} />
          <Route path="/restaurants-v2/:placeId" element={<div>맛집 상세</div>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );

let deleted = 0;
beforeEach(() => {
  useAuthStore.setState({ token: 'test-token', user: null, isGuest: false });
  deleted = 0;
  server.use(
    http.get(SESSION_URL, () => HttpResponse.json(SESSION)),
    http.delete(SESSION_URL, () => {
      deleted += 1;
      return new HttpResponse(null, { status: 204 });
    }),
  );
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe('SettlementResultPage — 식당 상세로 돌아가기', () => {
  it('"뒤로"는 v2 상세로', async () => {
    renderPage();
    expect(await screen.findByText(/정산 결과 · 초밥천국/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '뒤로' }));
    expect(await screen.findByText('맛집 상세')).toBeInTheDocument();
    expect(screen.getByTestId('location')).toHaveTextContent(`/restaurants-v2/${TEST_PLACE_ID}`);
  });

  it('삭제 뒤에도 v2 상세로', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    renderPage();
    expect(await screen.findByText(/정산 결과 · 초밥천국/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '삭제' }));
    expect(await screen.findByText('맛집 상세')).toBeInTheDocument();
    expect(deleted).toBe(1);
    expect(screen.getByTestId('location')).toHaveTextContent(`/restaurants-v2/${TEST_PLACE_ID}`);
  });
});
