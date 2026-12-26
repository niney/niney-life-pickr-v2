import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { http, HttpResponse } from 'msw';
import type { RestaurantPublicDetailType } from '@repo/api-contract';
import { useReviewAskStore } from '@repo/shared';
import { server } from '~/test/msw';
import { HomeTab } from './HomeTab';

// 공개 상세 홈 탭 — 이번에 고친 세 가지를 지킨다.
//   ① 별점 0(네이버가 '별점 없음'에 주는 값)은 '★0'·'네이버 0.0' 으로 그리지 않고 다른 출처 별점으로 대신한다
//   ② 분석 조회 실패를 '아직 분석된 리뷰가 없습니다'로 잘못 안내하지 않고 실패 + 다시 시도로 나눈다
//   ③ 'AI 질문' 입구 — 누르면 질문 탭으로, 추천 질문은 바로 묻고 질문 탭으로

const detail = (over: Partial<RestaurantPublicDetailType> = {}): RestaurantPublicDetailType => ({
  placeId: 'P1',
  name: '서울집',
  category: '한식',
  address: '서울 중구',
  roadAddress: '서울 중구 세종대로 1',
  phone: null,
  businessHours: null,
  rating: 4.4,
  reviewCount: 10,
  // 좌표가 없으면 홈 탭의 주변 주차장 조회가 꺼진다(이 테스트의 관심사가 아니다).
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
  sources: {
    naver: {
      placeId: 'P1',
      rating: 4.4,
      siteReviewCount: 10,
      rawSourceUrl: 'https://m.place.naver.com/restaurant/P1',
    },
    diningcode: null,
    tabling: null,
  },
  storedReviewCount: { naver: 0, diningcode: 0, tabling: 0, total: 0 },
  diningcode: null,
  tabling: null,
  store: null,
  tour: null,
  ...over,
});

const renderTab = (props: Partial<React.ComponentProps<typeof HomeTab>> = {}) => {
  const handlers = {
    onChangeTab: vi.fn(),
    onSelectTip: vi.fn(),
    onSelectMenu: vi.fn(),
    onRetryInsights: vi.fn(),
  };
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })}
    >
      <MemoryRouter>
        <HomeTab
          detail={detail()}
          insights={undefined}
          insightsLoading={false}
          {...handlers}
          {...props}
        />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return handlers;
};

const originalAsk = useReviewAskStore.getState().ask;

beforeEach(() => {
  // 홈 탭 맨 아래 영업 정보가 주차 한 줄 요약을 조회한다(jsdom 은 IntersectionObserver 가 없어 바로 켜진다).
  server.use(
    http.get('/api/v1/restaurants/public/P1/parking-reviews', () =>
      HttpResponse.json({ analyzed: 0, aspect: { pos: 0, neg: 0, neu: 0 }, tips: [] }),
    ),
  );
});

afterEach(() => {
  useReviewAskStore.setState({ ask: originalAsk });
});

describe('HomeTab — 별점', () => {
  it('네이버 별점 0 은 별점 없음 — 다른 출처 별점을 대표로 쓰고 "네이버 0.0" 을 싣지 않는다', () => {
    renderTab({
      detail: detail({
        rating: 0,
        sources: {
          naver: {
            placeId: 'P1',
            rating: 0,
            siteReviewCount: 10,
            rawSourceUrl: 'https://m.place.naver.com/restaurant/P1',
          },
          diningcode: {
            vRid: 'v1',
            rating: 4.3,
            siteReviewCount: 5,
            rawSourceUrl: 'https://www.diningcode.com/profile.php?rid=v1',
          },
          tabling: null,
        },
      }),
    });
    expect(screen.getByText('4.3')).toBeInTheDocument();
    expect(screen.queryByText('0.0')).toBeNull();
    expect(screen.queryByText(/네이버 0/)).toBeNull();
  });

  it('모든 출처가 0 이면 별점 줄 자체를 그리지 않는다', () => {
    renderTab({
      detail: detail({
        rating: 0,
        sources: {
          naver: {
            placeId: 'P1',
            rating: 0,
            siteReviewCount: 10,
            rawSourceUrl: 'https://m.place.naver.com/restaurant/P1',
          },
          diningcode: null,
          tabling: null,
        },
      }),
    });
    expect(screen.queryByText('0.0')).toBeNull();
    // 리뷰 수 줄은 그대로 남는다.
    expect(screen.getByText('리뷰 10')).toBeInTheDocument();
  });
});

describe('HomeTab — 분석 조회 실패', () => {
  it('조회 실패는 "분석 없음"이 아니라 실패 안내 + 다시 시도', () => {
    const { onRetryInsights } = renderTab({ insightsError: true });
    expect(screen.getByText('분석 정보를 불러오지 못했습니다.')).toBeInTheDocument();
    expect(screen.queryByText('아직 분석된 리뷰가 없습니다.')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '다시 시도' }));
    expect(onRetryInsights).toHaveBeenCalledTimes(1);
  });

  it('실패가 아니고 분석이 없으면 예전처럼 "아직 분석된 리뷰가 없습니다"', () => {
    renderTab();
    expect(screen.getByText('아직 분석된 리뷰가 없습니다.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '다시 시도' })).toBeNull();
  });
});

describe('HomeTab — AI 질문 입구', () => {
  it('입구를 누르면 질문 탭으로 간다', () => {
    const { onChangeTab } = renderTab();
    fireEvent.click(screen.getByRole('button', { name: /이 가게에 대해 AI 에게 물어보기/ }));
    expect(onChangeTab).toHaveBeenCalledWith('ask');
  });

  it('추천 질문은 그 질문을 바로 묻고(가게 이름과 함께) 질문 탭으로 간다', () => {
    const ask = vi.fn(async () => undefined);
    useReviewAskStore.setState({ ask });
    const { onChangeTab } = renderTab();
    fireEvent.click(screen.getByRole('button', { name: '주차 돼요?' }));
    expect(ask).toHaveBeenCalledWith('P1', '주차 돼요?', '서울집');
    expect(onChangeTab).toHaveBeenCalledWith('ask');
  });

  it('질문 탭이 없는 화면(availableTabs 에 ask 없음)에는 입구를 그리지 않는다', () => {
    renderTab({ availableTabs: ['home', 'menu', 'reviews'] });
    expect(screen.queryByRole('button', { name: /AI 에게 물어보기/ })).toBeNull();
  });
});
