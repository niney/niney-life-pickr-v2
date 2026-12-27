import { describe, expect, it, beforeEach } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { http, HttpResponse } from 'msw';
import type { BusArrivalsResultType, BusNearbyResultType, RestaurantPublicDetailType } from '@repo/api-contract';
import { server } from '~/test/msw';
import { TransitTab } from './TransitTab';

// 맛집 상세 '가는 법' — 주변 정류장 행을 펼친 도착 목록이 짧은 번호 + "○○ 방면"을 보인다(2026-12-27). 버스 화면과 달리
// 여기엔 '다음 버스 따라가기'가 없다(지도 없음 — 버스 탭에서 보기로 넘어간다).

const FETCHED = '2026-12-27T00:00:00.000Z';
// 쓰는 필드만 채운 상세(나머지는 이 탭이 읽지 않는다).
const detail = {
  placeId: 'P1',
  latitude: 37.5665,
  longitude: 126.978,
  roadAddress: null,
  address: null,
  diningcode: null,
} as unknown as RestaurantPublicDetailType;

const nearby: BusNearbyResultType = {
  items: [{ stId: '100000001', arsId: '01001', name: '시청앞', lat: 37.5665, lng: 126.978, dist: 40 }],
  total: 1,
  fetchedAt: FETCHED,
  source: 'db',
};
const arrivals: BusArrivalsResultType = {
  arsId: '01001',
  items: [
    {
      busRouteId: '200000001',
      routeName: '5001(예약)용인',
      routeAbbr: '5001예',
      direction: '강남역',
      routeType: '6',
      staOrd: 5,
      first: { vehId: '111', message: '3분후[2번째 전]' },
      second: { vehId: '222', message: '15분후[8번째 전]' },
    },
    {
      busRouteId: '100100001',
      routeName: '141',
      routeAbbr: null,
      direction: null,
      routeType: '3',
      staOrd: 12,
      first: { vehId: '333', message: '곧 도착' },
      second: null,
    },
  ],
  fetchedAt: FETCHED,
  stale: false,
};

beforeEach(() => {
  server.use(
    http.get('/api/v1/bus/stations/nearby', () => HttpResponse.json(nearby)),
    http.get('/api/v1/bus/stations/:arsId/arrivals', () => HttpResponse.json(arrivals)),
    http.get('/api/v1/subway/stations/nearby', () => HttpResponse.json({ items: [], total: 0, fetchedAt: FETCHED, source: 'db' })),
    http.get('/api/v1/restaurants/public/P1/parking-reviews', () =>
      HttpResponse.json({ analyzed: 0, aspect: { pos: 0, neg: 0, neu: 0 }, tips: [] }),
    ),
    http.get('/api/v1/parking/lots/nearby', () =>
      HttpResponse.json({ center: { lat: 37.5665, lng: 126.978 }, items: [], total: 0, fetchedAt: FETCHED }),
    ),
  );
});

describe('TransitTab — 버스 도착', () => {
  it('정류장을 펼치면 노선마다 짧은 번호 + 방면, 그 아래 도착 문구(따라가기 단추는 없음)', async () => {
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })}>
        <MemoryRouter>
          <TransitTab detail={detail} />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    fireEvent.click(await screen.findByRole('button', { name: /시청앞/ }));
    const rows = await screen.findAllByTestId('transit-bus-arrival');
    expect(rows).toHaveLength(2);

    const first = rows[0]!;
    // 짧은 번호(긴 원래 이름은 title 로만).
    expect(within(first).getByText('5001예')).toHaveAttribute('title', '5001(예약)용인');
    expect(within(first).queryByText('5001(예약)용인')).toBeNull();
    expect(within(first).getByText('강남역 방면')).toBeInTheDocument();
    expect(first).toHaveTextContent('3분후[2번째 전] · 15분후[8번째 전]');

    // 짧은 번호가 비면 원래 이름, 방면이 없으면 방면 줄 없음.
    const second = rows[1]!;
    expect(within(second).getByText('141')).toBeInTheDocument();
    expect(second).not.toHaveTextContent('방면');

    expect(screen.queryByRole('button', { name: '다음 버스 따라가기' })).toBeNull();
  });
});

describe('TransitTab — 지하철역까지 길찾기(2026-12-27)', () => {
  it("역을 펼치면 '이 역까지 길찾기' — 그 역을 도착으로만 정한 지하철 길찾기 주소(출발은 거기서 고른다)", async () => {
    const station = {
      id: '1002:시청',
      name: '시청',
      lat: 37.5657,
      lng: 126.9769,
      lines: [{ stationId: '1002:시청', lineId: '1002', lineName: '2호선', lat: 37.5657, lng: 126.9769 }],
    };
    server.use(
      http.get('/api/v1/subway/stations/nearby', () =>
        HttpResponse.json({ items: [{ ...station, dist: 120 }], total: 1, fetchedAt: FETCHED, source: 'db' }),
      ),
      http.get('/api/v1/subway/stations/:stationId/arrivals', () =>
        HttpResponse.json({ stationId: station.id, name: '시청', lines: ['1002'], items: [], fetchedAt: FETCHED }),
      ),
    );
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })}>
        <MemoryRouter>
          <TransitTab detail={detail} />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    // 버스 정류장 '시청앞'과 섞이지 않게 지하철 칸 안에서.
    const section = screen.getByRole('heading', { name: '주변 지하철역' }).closest('section')!;
    const row = await within(section).findByRole('button', { name: /시청/ });
    // 펼치기 전엔 없다.
    expect(within(section).queryByRole('link', { name: '이 역까지 길찾기' })).toBeNull();
    fireEvent.click(row);
    expect(await within(section).findByRole('link', { name: '이 역까지 길찾기' })).toHaveAttribute(
      'href',
      `/subway?to=${encodeURIComponent('1002:시청')}`,
    );
  });
});
