import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import type { RestaurantPublicListItemType } from '@repo/api-contract';
import { PublicRestaurantCard } from './PublicRestaurantCard';

// 목록 카드의 별점 — 네이버가 '별점 없음'에 주는 0 은 '★0' 으로 그리지 않는다(서버가 null 로 주지만 옛 응답 캐시 방어).

const item = (rating: number | null): RestaurantPublicListItemType => ({
  placeId: 'P1',
  name: '서울집',
  category: '한식',
  address: '서울 중구 1',
  roadAddress: '서울 중구 세종대로 1',
  rating,
  reviewCount: 12,
  latitude: 37.5,
  longitude: 127,
  thumbnailUrl: null,
  firstCrawledAt: '2026-09-01T00:00:00.000Z',
  totalReviews: 12,
  summaryPending: 0,
  summaryRunning: 0,
  summaryDone: 0,
  summaryFailed: 0,
  analyzedCount: 0,
  avgSentimentScore: null,
  avgSatisfactionScore: null,
  positiveCount: 0,
  negativeCount: 0,
  neutralCount: 0,
  tour: null,
});

const renderCard = (rating: number | null) =>
  render(
    <PublicRestaurantCard
      item={item(rating)}
      selected={false}
      onSelect={() => {}}
      onZoom={() => {}}
    />,
  );

describe('PublicRestaurantCard — 별점', () => {
  it('별점이 있으면 그대로 보인다', () => {
    renderCard(4.5);
    expect(screen.getByText('4.5')).toBeInTheDocument();
  });

  it.each([0, -1, null])('별점 %s 는 그리지 않는다(리뷰 수는 그대로)', (rating) => {
    renderCard(rating);
    expect(screen.queryByText('0')).toBeNull();
    expect(screen.queryByText('-1')).toBeNull();
    expect(screen.getByText('리뷰 12')).toBeInTheDocument();
  });
});
