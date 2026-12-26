import { beforeEach, describe, expect, it } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { http, HttpResponse } from 'msw';
import type { RestaurantPublicDetailType } from '@repo/api-contract';
import { useAuthStore } from '@repo/shared';
import { server } from '~/test/msw';
import { PublicRestaurantDetail } from './PublicRestaurantDetail';
import type { TabKey } from './tabs';

// 공개 식당 상세 패널 — 이번에 고친 것:
//   ① 비로그인 '정산'은 로그인 뒤 이 상세로 돌아오게 ?next= 로 지금 주소를 넘긴다
//   ② 상세·분석·질문 준비 조회 실패는 막다른 문구 대신 실패 안내 + 다시 시도('분석 없음'·'준비 안 됨'으로 잘못 안내하지 않는다)
//   ③ 질문 탭 이름은 'AI 질문'

const PLACE = 'P1';
const DETAIL_URL = `/api/v1/restaurants/public/${PLACE}`;

const detail: RestaurantPublicDetailType = {
  placeId: PLACE,
  name: '서울집',
  category: '한식',
  address: '서울 중구',
  roadAddress: '서울 중구 세종대로 1',
  phone: null,
  businessHours: null,
  rating: 4.4,
  reviewCount: 10,
  latitude: null,
  longitude: null,
  imageUrls: [],
  menus: [],
  menuGroups: [],
  blogReviews: [],
  rawSourceUrl: 'https://m.place.naver.com/restaurant/P1',
  firstCrawledAt: '2026-09-01T00:00:00.000Z',
  reviewsFirstPage: [],
  reviewCounts: { all: 0, positive: 0, negative: 0 },
  sources: { naver: null, diningcode: null, tabling: null },
  storedReviewCount: { naver: 0, diningcode: 0, tabling: 0, total: 0 },
  diningcode: null,
  tabling: null,
  store: null,
  tour: null,
};

const calls = { detail: 0, insights: 0, ready: 0 };
let detailFails = 0;
let insightsFails = 0;
let readyFails = 0;
const fail = () => HttpResponse.json({ message: 'boom' }, { status: 500 });

beforeEach(() => {
  useAuthStore.setState({ token: null, user: null, isGuest: false });
  calls.detail = 0;
  calls.insights = 0;
  calls.ready = 0;
  detailFails = 0;
  insightsFails = 0;
  readyFails = 0;
  server.use(
    // 앞의 N번은 실패, 그 뒤로는 성공 — '다시 시도'가 실제로 다시 받는지 본다.
    http.get(DETAIL_URL, () => {
      calls.detail += 1;
      return calls.detail <= detailFails ? fail() : HttpResponse.json(detail);
    }),
    http.get(`${DETAIL_URL}/insights`, () => {
      calls.insights += 1;
      return calls.insights <= insightsFails
        ? fail()
        : HttpResponse.json({
            analyzedCount: 0,
            avgSentimentScore: null,
            avgSatisfactionScore: null,
            sentimentDistribution: { positive: 0, negative: 0, neutral: 0, mixed: 0 },
            topMenus: [],
            topTips: [],
            topKeywords: [],
          });
    }),
    http.get(`${DETAIL_URL}/parking-reviews`, () =>
      HttpResponse.json({ analyzed: 0, aspect: { pos: 0, neg: 0, neu: 0 }, tips: [] }),
    ),
    http.get(`${DETAIL_URL}/category-tree`, () => HttpResponse.json({ roots: [] })),
    http.get(`/api/v1/restaurants/${PLACE}/clusters`, () => HttpResponse.json({ ready: false })),
    http.get(`/api/v1/restaurants/${PLACE}/qa/ready`, () => {
      calls.ready += 1;
      return calls.ready <= readyFails ? fail() : HttpResponse.json({ ready: true, count: 12 });
    }),
  );
});

const LocationProbe = () => {
  const loc = useLocation();
  return <div data-testid="location">{`${loc.pathname}${loc.search}`}</div>;
};

const renderDetail = (url: string, tab: TabKey = 'home') =>
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })}
    >
      <MemoryRouter initialEntries={[url]}>
        <LocationProbe />
        <Routes>
          <Route
            path="/restaurants-v2/:placeId"
            element={
              <PublicRestaurantDetail
                placeId={PLACE}
                onClose={() => {}}
                tab={tab}
                onChangeTab={() => {}}
              />
            }
          />
          <Route path="/login" element={<div>로그인 화면</div>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );

describe('PublicRestaurantDetail', () => {
  it('비로그인 정산 — 로그인 뒤 돌아올 지금 주소(목록 조건·탭 포함)를 ?next= 로 넘긴다', async () => {
    renderDetail(`/restaurants-v2/${PLACE}?bbox=1,2,3,4&tab=menu`);
    fireEvent.click(await screen.findByRole('button', { name: '정산하기' }));
    expect(await screen.findByText('로그인 화면')).toBeInTheDocument();
    const loc = new URL(screen.getByTestId('location').textContent!, 'http://x');
    expect(loc.pathname).toBe('/login');
    // LoginPage 의 safeNextPath 가 받는 이 사이트 경로('/' 로 시작, '//' 아님).
    expect(loc.searchParams.get('next')).toBe(`/restaurants-v2/${PLACE}?bbox=1,2,3,4&tab=menu`);
  });

  it('질문 탭 이름은 "AI 질문"', async () => {
    renderDetail(`/restaurants-v2/${PLACE}`);
    expect(await screen.findByRole('tab', { name: 'AI 질문' })).toBeInTheDocument();
  });

  it('상세 조회 실패 — 다시 시도로 다시 받아 그린다', async () => {
    detailFails = 1;
    renderDetail(`/restaurants-v2/${PLACE}`);
    expect(await screen.findByText('상세 정보를 불러오지 못했습니다.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '다시 시도' }));
    expect(await screen.findByRole('heading', { name: '서울집' })).toBeInTheDocument();
    expect(calls.detail).toBe(2);
  });

  it('분석 탭 — 조회 실패는 "분석 없음"이 아니라 실패 안내, 다시 시도하면 다시 받는다', async () => {
    insightsFails = 1;
    renderDetail(`/restaurants-v2/${PLACE}?tab=insights`, 'insights');
    expect(await screen.findByText('분석 정보를 불러오지 못했습니다.')).toBeInTheDocument();
    expect(screen.queryByText(/아직 분석된 리뷰가 없습니다/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '다시 시도' }));
    // 다시 받은 값은 분석 0건 — 이제야 '분석 없음' 안내.
    expect(await screen.findByText(/아직 분석된 리뷰가 없습니다/)).toBeInTheDocument();
    expect(calls.insights).toBe(2);
  });

  it('AI 질문 탭 — 준비 여부 조회 실패는 "준비 안 됨"이 아니라 실패 안내, 다시 시도하면 질문칸이 열린다', async () => {
    readyFails = 1;
    renderDetail(`/restaurants-v2/${PLACE}?tab=ask`, 'ask');
    expect(await screen.findByText('질문 준비 상태를 확인하지 못했어요.')).toBeInTheDocument();
    expect(screen.queryByText(/리뷰 분석이 준비되지 않았어요/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '다시 시도' }));
    expect(await screen.findByPlaceholderText('이 식당에 대해 물어보세요')).toBeInTheDocument();
    await waitFor(() => expect(calls.ready).toBe(2));
  });
});
