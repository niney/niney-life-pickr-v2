import { beforeEach, describe, expect, it } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { http, HttpResponse } from 'msw';
import {
  useAirLocationStore,
  useAuthStore,
  useBusFavoriteStore,
  useSubwayFavoriteStore,
} from '@repo/shared';
import { server } from '~/test/msw';
import { useTransitFavExpandStore } from '~/stores/transitFavExpandStore';
import { HomePage } from './HomePage';

// 홈 맛집 랭킹 — 정렬·중립·쪽 번호를 주소에 둔다(가게 상세에 갔다가 뒤로 오면 보던 쪽 그대로). 기본값은 주소에
// 남기지 않는다. 조회 실패엔 '다시 시도'. (위쪽 '오늘 뭐 먹지'·즐겨찾기는 이 테스트의 관심사가 아니다.)
// 2026-12-27 개편 — 순서(오늘 → 오늘 뭐 먹지 → 전체 메뉴 → 재미·운세 → 랭킹), 전체 메뉴 격자, 재미·운세 카드 줄도 본다.
// '오늘' 묶음의 칸별 동작은 components/home/HomeToday.test.tsx.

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
  // '오늘' 묶음이 읽는 저장 위치·대중교통 즐겨찾기 — 게스트 스토어는 시험 사이에 메모리에 남는다.
  useAirLocationStore.setState({ location: null });
  useBusFavoriteStore.setState({ stations: [], routes: [] });
  useSubwayFavoriteStore.setState({ stations: [], lines: [] });
  useTransitFavExpandStore.setState({ expandedKey: null });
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

// ── 2026-12-27 개편 ──────────────────────────────────────────────────────────
const signIn = () =>
  useAuthStore.setState({
    token: 't',
    user: {
      id: 'u1',
      email: 'u@x.com',
      role: 'USER',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    },
    isGuest: false,
  });

// 로그인하면 서버에서 받는 것 — 맛집·버스·지하철 즐겨찾기, 저장 위치, '오늘' 식단 칸의 조회 셋.
const useSignedInHandlers = () =>
  server.use(
    http.get('/api/v1/restaurants/favorites', () => HttpResponse.json({ items: [] })),
    http.get('/api/v1/bus/favorites', () => HttpResponse.json({ stations: [], routes: [] })),
    http.get('/api/v1/subway/favorites', () => HttpResponse.json({ stations: [], lines: [] })),
    http.get('/api/v1/air/location', () => HttpResponse.json({ location: null })),
    http.get('/api/v1/meals', () => HttpResponse.json({ items: [], nextCursor: null })),
    http.get('/api/v1/meals/skips', () => HttpResponse.json({ skips: [] })),
    http.get('/api/v1/meals/time-presets', () => HttpResponse.json({ presets: [] })),
  );

const linksOf = (el: HTMLElement) =>
  within(el)
    .getAllByRole('link')
    .map((a) => [a.textContent, a.getAttribute('href')]);

describe('HomePage — 개편 순서(2026-12-27)', () => {
  it('오늘 → 오늘 뭐 먹지 → 전체 메뉴 → 재미·운세 → 맛집 랭킹, 예전 큰 카드는 없다', async () => {
    renderHome('/');
    expect(await screen.findByText('가게1')).toBeInTheDocument();
    const order = [
      screen.getByRole('region', { name: '오늘' }),
      screen.getByRole('heading', { name: /오늘 뭐 먹지/ }),
      screen.getByRole('navigation', { name: '전체 메뉴' }),
      screen.getByRole('region', { name: '재미·운세' }),
      screen.getByRole('heading', { name: '맛집 랭킹' }),
    ];
    for (let i = 1; i < order.length; i += 1) {
      expect(order[i - 1]!.compareDocumentPosition(order[i]!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }
    // 저장 위치가 없는 게스트 — '오늘'은 내 위치 안내 한 줄만(즐겨찾기·식단 칸 없음).
    expect(
      within(screen.getByRole('region', { name: '오늘' })).getByText('내 위치를 정하면 날씨·대기를 여기 보여 드려요'),
    ).toBeInTheDocument();
    expect(screen.queryByText('타로로 골라 보기')).toBeNull();
    expect(screen.queryByText('사주(C)로 나를 읽기')).toBeNull();
  });
});

describe('HomePage — 전체 메뉴 격자', () => {
  const menu = () => screen.getByRole('navigation', { name: '전체 메뉴' });

  it("메인(홈 빼고)과 '생활'·'여행·야외' 묶음 — '재미·운세'는 아래 카드 줄이 맡아 격자엔 없다, 로그인 전 식단은 건강식단 목록", () => {
    renderHome('/');
    const nav = menu();
    expect(linksOf(nav)).toEqual([
      ['맛집', '/restaurants-v2'],
      ['식단', '/meal/stories'],
      ['대중교통', '/bus'],
      ['일상지도', '/life-map'],
      ['날씨', '/weather'],
      ['주차', '/parking'],
      ['대기질', '/air'],
      ['집값', '/housing'],
      ['휴게소', '/life-map?rr=all'],
      ['등산', '/hiking'],
      ['바다', '/sea'],
    ]);
    expect(linksOf(within(nav).getByRole('group', { name: '생활' }))).toEqual([
      ['주차', '/parking'],
      ['대기질', '/air'],
      ['집값', '/housing'],
    ]);
    // '여행'(AI 허브 여행로그)은 관리자에게만(2026-12-27, 서면 확인 전까지).
    expect(linksOf(within(nav).getByRole('group', { name: '여행·야외' }))).toEqual([
      ['휴게소', '/life-map?rr=all'],
      ['등산', '/hiking'],
      ['바다', '/sea'],
    ]);
    expect(within(nav).queryByRole('group', { name: '재미·운세' })).toBeNull();
  });

  it("관리자에게는 '여행·야외'에 여행도", () => {
    useAuthStore.setState({
      token: 't',
      user: { id: 'a1', email: 'a@x.com', role: 'ADMIN', createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z' },
      isGuest: false,
    });
    useSignedInHandlers();
    renderHome('/');
    expect(linksOf(within(menu()).getByRole('group', { name: '여행·야외' }))).toEqual([
      ['여행', '/travel/jeju'],
      ['휴게소', '/life-map?rr=all'],
      ['등산', '/hiking'],
      ['바다', '/sea'],
    ]);
  });

  it('로그인하면 식단은 식단 홈(/meal) — 오늘 식단 칸도 생긴다', async () => {
    signIn();
    useSignedInHandlers();
    renderHome('/');
    expect(within(menu()).getByRole('link', { name: '식단' })).toHaveAttribute('href', '/meal');
    expect(await screen.findByRole('list', { name: '오늘 끼니' })).toBeInTheDocument();
  });
});

describe('HomePage — 재미·운세 카드 줄', () => {
  it('타로·사주(C)·사주(G) 작은 카드 셋 — 사주 둘은 서로 다른 점을 한 줄씩', () => {
    renderHome('/');
    const fun = screen.getByRole('region', { name: '재미·운세' });
    const links = within(fun).getAllByRole('link');
    expect(links.map((a) => a.getAttribute('href'))).toEqual(['/tarot', '/saju-c', '/saju-g']);
    expect(links[0]).toHaveTextContent('타로');
    expect(links[0]).toHaveTextContent('카드로 골라 보기 — 오늘의 카드, 세 장 리딩, 선택·메뉴 타로');
    expect(links[1]).toHaveTextContent('사주(C)');
    expect(links[1]).toHaveTextContent("묻는 사주 — 인연·재물·직업 테마, '만약에' 묻기, 궁합·택일");
    expect(links[2]).toHaveTextContent('사주(G)');
    expect(links[2]).toHaveTextContent('나를 알아가는 사주 — 오행 지도, 올해·오늘의 흐름');
  });
});
