import { beforeEach, describe, expect, it } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { http, HttpResponse } from 'msw';
import { useAuthStore } from '@repo/shared';
import { server } from '~/test/msw';
import { HomePage } from './HomePage';

// 홈 맛집 랭킹 — 정렬·중립·쪽 번호를 주소에 둔다(가게 상세에 갔다가 뒤로 오면 보던 쪽 그대로). 기본값은 주소에
// 남기지 않는다. 조회 실패엔 '다시 시도'. (위쪽 '오늘 뭐 먹지'·즐겨찾기는 이 테스트의 관심사가 아니다.)

const rankingItem = (rank: number) => ({
  rank,
  placeId: `P${rank}`,
  name: `가게${rank}`,
  category: '한식',
  positiveCount: 8,
  negativeCount: 1,
  neutralCount: 1,
  totalMentions: 10,
  score: 0.8,
});

let rankingQueries: URLSearchParams[] = [];
let rankingFailures = 0;

beforeEach(() => {
  useAuthStore.setState({ token: null, user: null, isGuest: false });
  window.localStorage.clear();
  rankingQueries = [];
  rankingFailures = 0;
  server.use(
    // 홈 위쪽 '오늘 뭐 먹지?' 의 후보 풀.
    http.get('/api/v1/restaurants/public', () => HttpResponse.json({ items: [], total: 0 })),
    http.get('/api/v1/restaurants/ranking', ({ request }) => {
      const params = new URL(request.url).searchParams;
      rankingQueries.push(params);
      if (rankingFailures > 0) {
        rankingFailures -= 1;
        return HttpResponse.json({ message: 'boom' }, { status: 500 });
      }
      const offset = Number(params.get('offset'));
      return HttpResponse.json({
        items: Array.from({ length: 20 }, (_, i) => rankingItem(offset + i + 1)),
        total: 100,
      });
    }),
  );
});

const Probe = () => {
  const loc = useLocation();
  const navigate = useNavigate();
  return (
    <>
      <div data-testid="location">{`${loc.pathname}${loc.search}`}</div>
      <button type="button" onClick={() => navigate(-1)}>
        브라우저 뒤로
      </button>
    </>
  );
};

const renderHome = (url = '/') =>
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })}
    >
      <MemoryRouter initialEntries={[url]}>
        <Probe />
        <Routes>
          <Route path="/" element={<HomePage />} />
          <Route path="/restaurants-v2/:placeId" element={<div>상세</div>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );

const lastRanking = () => {
  const q = rankingQueries.at(-1)!;
  return { sort: q.get('sort'), excludeNeutral: q.get('excludeNeutral'), offset: q.get('offset') };
};

describe('HomePage — 맛집 랭킹', () => {
  it('주소의 정렬·중립·쪽으로 조회한다', async () => {
    renderHome('/?sort=negative&neutral=exclude&page=2');
    expect(await screen.findByText('가게21')).toBeInTheDocument();
    expect(lastRanking()).toEqual({ sort: 'negative', excludeNeutral: 'true', offset: '20' });
  });

  it('쪽을 넘기고 정렬을 바꾸면 주소에 남기되 기본값(긍정·중립 포함·1쪽)은 빼고, 정렬을 바꾸면 1쪽으로', async () => {
    renderHome('/?neutral=exclude');
    expect(await screen.findByText('가게1')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '다음' }));
    await waitFor(() =>
      expect(screen.getByTestId('location')).toHaveTextContent('/?neutral=exclude&page=2'),
    );
    expect(await screen.findByText('가게21')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '부정 순위' }));
    await waitFor(() =>
      expect(screen.getByTestId('location')).toHaveTextContent('/?neutral=exclude&sort=negative'),
    );
    await waitFor(() =>
      expect(lastRanking()).toEqual({ sort: 'negative', excludeNeutral: 'true', offset: '0' }),
    );

    fireEvent.click(screen.getByRole('button', { name: '긍정 순위' }));
    fireEvent.click(screen.getByRole('button', { name: '중립 포함' }));
    await waitFor(() => expect(screen.getByTestId('location').textContent).toBe('/'));
  });

  it('상세에 갔다가 뒤로 오면 보던 쪽 그대로', async () => {
    renderHome('/');
    expect(await screen.findByText('가게1')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '다음' }));
    fireEvent.click(await screen.findByText('가게21'));
    expect(await screen.findByText('상세')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '브라우저 뒤로' }));
    expect(await screen.findByText('가게21')).toBeInTheDocument();
    expect(screen.getByTestId('location')).toHaveTextContent('/?page=2');
    expect(screen.getByText('21-40 / 100')).toBeInTheDocument();
  });

  it('이상한 주소 값은 기본값으로 읽는다', async () => {
    renderHome('/?sort=weird&page=-3');
    expect(await screen.findByText('가게1')).toBeInTheDocument();
    expect(lastRanking()).toEqual({ sort: 'positive', excludeNeutral: 'false', offset: '0' });
  });

  it('조회 실패 — "다시 시도"로 다시 받는다', async () => {
    rankingFailures = 1;
    renderHome('/');
    expect(await screen.findByText('랭킹을 불러오지 못했습니다.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '다시 시도' }));
    expect(await screen.findByText('가게1')).toBeInTheDocument();
    expect(rankingQueries).toHaveLength(2);
  });
});
