import { forwardRef, useImperativeHandle, useMemo, useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Outlet, Route, Routes, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { http, HttpResponse } from 'msw';
import type {
  HousingComplexDetailType,
  HousingNearbyItemType,
  HousingNearbyResultType,
  HousingSearchResultType,
  HousingStatusResultType,
  HousingTradeType,
  HousingTradesResultType,
} from '@repo/api-contract';
import { useAirLocationStore, useAuthStore } from '@repo/shared';
import { server } from '~/test/msw';
import { useHousingPrefsStore } from '~/stores/housingPrefsStore';
import { useLifeMapRecentStore } from '~/stores/lifeMapRecentStore';
import { HousingPage } from './HousingPage';

// 집값 페이지 스모크 — 지도(OL)는 목으로 바꾸고 패널 쪽 계약을 본다: ① 유형 탭·면적 칩·상태 푸터 +
// 진입 중심(서울시청) 기준 주변 단지 목록(배지 가격 문자열) ② 행 클릭 → URL sel + 상세(통계 표·거래
// 목록·더 보기) ③ 전세 탭·면적 칩이 주변 요청 축에 반영 ④ 지역 이동의 '아파트 단지' 섹션 → 이동 + sel
// ⑤ 저장한 내 위치가 진입 중심 ⑥ 모바일 시트.
// MapCanvas 목은 viewport 를 올리지 않으므로 points 요청은 나가지 않는다(뷰포트 없음 = 비활성).
// onViewportSync 는 렌더마다 기록한다(마지막 것이 지금 지도) — 지도를 옮긴 상황(주변 목록 새로 받기 실패)을 테스트가 직접 올린다.

type ViewportSync = (vp: { centerLat: number; centerLng: number; zoom: number; bbox: Record<string, number> }) => void;
// flyTo — 지도 이동 인자('저장한 내 위치로 가기'가 지도를 그리로 옮기는지).
const mapProbe = vi.hoisted(() => ({ viewportSyncs: [] as ViewportSync[], flyTo: [] as unknown[][] }));

vi.mock('~/components/restaurant/MapCanvas', () => ({
  MapCanvas: forwardRef(function MockMapCanvas(props: { onViewportSync?: ViewportSync }, ref) {
    useImperativeHandle(ref, () => ({
      flyTo: (...args: unknown[]) => {
        mapProbe.flyTo.push(args);
      },
      flyToZoomIn: () => {},
      fitToMarkers: () => {},
      fitToCoords: () => {},
    }));
    if (props.onViewportSync) mapProbe.viewportSyncs.push(props.onViewportSync);
    return <div data-testid="map-canvas" />;
  }),
}));

const status: HousingStatusResultType = {
  complexes: { loaded: true, count: 45920, geocoded: 44078, baseDate: '2025-09-18', loadedAt: '2026-08-30T10:00:00.000Z' },
  trades: { loaded: true, count: 1200000, fromYm: '202409', toYm: '202608', loadedAt: '2026-08-30T11:00:00.000Z' },
  rents: { loaded: true, count: 2500000, fromYm: '202409', toYm: '202608', loadedAt: '2026-08-30T11:00:00.000Z' },
  statsAt: '2026-08-30T11:05:00.000Z',
  officialPrices: { loaded: true, year: 2025, complexes: 40000, loadedAt: '2026-08-30T11:30:00.000Z' },
  kapt: { loaded: true, matched: 18000, loadedAt: '2026-08-30T11:40:00.000Z' },
  buildings: { fetched: 12000, total: 45920, loadedAt: '2026-08-30T11:50:00.000Z' },
  fetchedAt: '2026-08-30T12:00:00.000Z',
};

const latestTrade = { price: 125000, rent: 0, area: 84.97, floor: 12, dealDate: '2025-07-21' };
const latestJeonse = { price: 35000, rent: 0, area: 84.97, floor: 5, dealDate: '2025-07-31' };
const officialA = { year: 2025, median: 52000, count: 60 };
const complexA = (over: Partial<HousingNearbyItemType> = {}): HousingNearbyItemType => ({
  id: 'A1',
  name: '청운현대',
  kind: 'apt',
  addr: '서울특별시 종로구 청운동 56-45',
  lat: 37.5875,
  lng: 126.9689,
  households: 60,
  dongCount: 4,
  approvedDate: '2000-10-02',
  latest: latestTrade,
  count12: 3,
  fallback: null,
  official: officialA,
  saleType: '분양',
  dist: 120,
  ...over,
});
// 축 거래도 폴백도 공시가격도 없는 단지 — '거래 없음'.
const complexB: HousingNearbyItemType = {
  id: 'B2',
  name: '신현아파트',
  kind: 'apt',
  addr: '서울특별시 종로구 신교동 6-11',
  lat: 37.5851,
  lng: 126.9702,
  households: 10,
  dongCount: 1,
  approvedDate: '2002-03-18',
  latest: null,
  count12: 0,
  fallback: null,
  official: null,
  saleType: null,
  dist: 340,
};
// 축(매매)엔 없고 다른 조건(전세)의 마지막 거래만 있는 단지 — 회색 '전세 3.1억'.
const complexC: HousingNearbyItemType = {
  id: 'C3',
  name: '옥인빌라트',
  kind: 'apt',
  addr: '서울특별시 종로구 옥인동 56',
  lat: 37.584,
  lng: 126.966,
  households: 9,
  dongCount: 1,
  approvedDate: '2005-09-02',
  latest: null,
  count12: 0,
  fallback: { dealType: 'jeonse', price: 31000, rent: 0, area: 59.8, floor: 5, dealDate: '2024-03-10' },
  official: null,
  saleType: null,
  dist: 520,
};
// 거래는 없고 공시가격만 있는 임대단지 — '공시 5.2억' + 임대 태그.
const complexD: HousingNearbyItemType = {
  id: 'D4',
  name: '청운임대',
  kind: 'apt',
  addr: '서울특별시 종로구 청운동 1',
  lat: 37.589,
  lng: 126.967,
  households: 400,
  dongCount: 5,
  approvedDate: '2010-01-01',
  latest: null,
  count12: 0,
  fallback: null,
  official: { year: 2025, median: 52000, count: 400 },
  saleType: '임대',
  dist: 700,
};
const detail: HousingComplexDetailType = {
  id: 'A1',
  name: '청운현대',
  altNames: ['청운현대(아)104동'],
  kind: 'apt',
  addr: '서울특별시 종로구 청운동 56-45',
  sido: '서울특별시',
  sgg: '종로구',
  umd: '청운동',
  pnu: '1111010100100560045',
  households: 60,
  dongCount: 4,
  approvedDate: '2000-10-02',
  lat: 37.5875,
  lng: 126.9689,
  geoSource: 'parcel',
  source: 'reb',
  stats: {
    trade: [
      { band: 'b2', latest: latestTrade, count12: 3, count: 10, unitPrice12: 1573 },
      { band: 'all', latest: latestTrade, count12: 3, count: 10, unitPrice12: 1573 },
    ],
    jeonse: [{ band: 'all', latest: latestJeonse, count12: 1, count: 4, unitPrice12: 412 }],
    monthly: [],
  },
  officialPrices: [
    { band: 'b2', year: 2025, count: 60, median: 52000, min: 41000, max: 63000, avgArea: 84.9 },
    { band: 'all', year: 2025, count: 60, median: 52000, min: 41000, max: 63000, avgArea: 84.9 },
  ],
  kaptCode: 'A10012345',
  saleType: '분양',
  heating: '개별난방',
  elevatorCount: 4,
  roadAddr: '서울특별시 종로구 자하문로36길 16-14',
  parkingCount: 54,
  floorsMax: 15,
  structure: '철근콘크리트구조',
  baseDate: '2025-09-18',
  infra: { radiusM: 500, baseDate: '2026-06-30', counts: { convenience: 3, mart: 1, cafe: 12, food: 40, academy: 6, hospital: 5, pharmacy: 2 } },
  flood: {
    radiusM: 100,
    total: 12,
    maxDepthM: 0.5,
    events: [
      { year: 2025, month: null, count: 1, maxDepthM: null },
      { year: 2022, month: 8, count: 9, maxDepthM: 0.5 },
      { year: 2010, month: 9, count: 2, maxDepthM: 0.3 },
    ],
    fromYear: 2010,
    toYear: 2025,
  },
};
const trade = (id: string, dealDate: string, price: number, over: Partial<HousingTradeType> = {}): HousingTradeType => ({
  id,
  dealType: 'trade',
  dealDate,
  area: 84.97,
  floor: 12,
  price,
  rent: 0,
  buildYear: 2000,
  dealingGbn: '중개거래',
  canceled: false,
  canceledDate: null,
  rgstDate: '25.10.24',
  aptDong: '104',
  buyerGbn: '개인',
  slerGbn: '개인',
  contractType: null,
  useRRRight: null,
  contractTerm: null,
  preDeposit: null,
  preRent: null,
  ...over,
});
const TRADES = [trade('T1', '2025-07-21', 125000), trade('T2', '2025-03-02', 118000, { dealingGbn: '직거래' }), trade('T3', '2024-11-15', 110000)];

const seen = { nearby: [] as URL[], complex: [] as string[], trades: [] as URL[], search: [] as string[] };
const useHandlers = () =>
  server.use(
    http.get('/api/v1/settings/map/public', () => HttpResponse.json({ provider: 'vworld', apiKey: 'test-key' })),
    // 지역 이동 — 지하철/버스/주소·장소는 결과 없음(주소·장소는 서버 키 없음 enabled=false).
    http.get('/api/v1/subway/stations/search', () => HttpResponse.json({ items: [], total: 0, fetchedAt: status.fetchedAt, source: 'db' })),
    http.get('/api/v1/bus/stations/search', () => HttpResponse.json({ items: [], total: 0, fetchedAt: status.fetchedAt, source: 'cache' })),
    http.get('/api/v1/life-map/search', () => HttpResponse.json({ q: '', items: [], enabled: false, fetchedAt: status.fetchedAt })),
    http.get('/api/v1/housing/status', () => HttpResponse.json(status)),
    http.get('/api/v1/housing/nearby', ({ request }) => {
      const url = new URL(request.url);
      seen.nearby.push(url);
      const dealType = url.searchParams.get('dealType');
      const body: HousingNearbyResultType = {
        center: { lat: Number(url.searchParams.get('lat')), lng: Number(url.searchParams.get('lng')) },
        dealType: dealType === 'jeonse' ? 'jeonse' : dealType === 'monthly' ? 'monthly' : 'trade',
        band: 'all',
        items: dealType === 'jeonse' ? [complexA({ latest: latestJeonse, count12: 1 })] : [complexA(), complexB, complexC, complexD],
        total: dealType === 'jeonse' ? 1 : 4,
        fetchedAt: status.fetchedAt,
      };
      return HttpResponse.json(body);
    }),
    http.get('/api/v1/housing/search', ({ request }) => {
      const q = new URL(request.url).searchParams.get('q') ?? '';
      seen.search.push(q);
      const body: HousingSearchResultType = {
        q,
        items: q.includes('래미안')
          ? [{ id: 'R9', name: '래미안퍼스티지', addr: '서울특별시 서초구 반포동 18-1', lat: 37.5047, lng: 127.0043, households: 2444 }]
          : [],
        fetchedAt: status.fetchedAt,
      };
      return HttpResponse.json(body);
    }),
    http.get('/api/v1/housing/complexes/:id/trades', ({ request, params }) => {
      const url = new URL(request.url);
      seen.trades.push(url);
      const offset = Number(url.searchParams.get('offset') ?? '0');
      const limit = Number(url.searchParams.get('limit') ?? '30');
      // 첫 페이지는 일부러 2건만 — '더 보기' 가 나오도록(total 3).
      const page = offset === 0 ? TRADES.slice(0, Math.min(2, limit)) : TRADES.slice(offset, offset + limit);
      const body: HousingTradesResultType = {
        complexId: String(params.id),
        dealType: (url.searchParams.get('dealType') as HousingTradesResultType['dealType']) ?? 'trade',
        band: (url.searchParams.get('band') as HousingTradesResultType['band']) ?? 'all',
        items: page,
        total: TRADES.length,
        fetchedAt: status.fetchedAt,
      };
      return HttpResponse.json(body);
    }),
    http.get('/api/v1/housing/complexes/:id', ({ params }) => {
      seen.complex.push(String(params.id));
      if (params.id === 'A1') return HttpResponse.json(detail);
      if (params.id === 'R9') {
        return HttpResponse.json({ ...detail, id: 'R9', name: '래미안퍼스티지', addr: '서울특별시 서초구 반포동 18-1', lat: 37.5047, lng: 127.0043 } satisfies HousingComplexDetailType);
      }
      return HttpResponse.json({ statusCode: 404, error: 'Not Found', message: 'no' }, { status: 404 });
    }),
  );

// 현재 URL 검색 문자열을 DOM 에 노출 — 이동 후 ll/z/sel 갱신 검증용.
const LocationProbe = () => <div data-testid="location-search">{useLocation().search}</div>;

const renderPage = (initialUrl = '/housing') => {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[initialUrl]}>
        <LocationProbe />
        <Routes>
          <Route element={<Outlet context={{ setSubBar: () => {}, headerHeight: 56 }} />}>
            <Route path="/housing" element={<HousingPage />} />
          </Route>
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
};

beforeEach(() => {
  window.localStorage.clear();
  useAuthStore.setState({ token: null, user: null, isGuest: false });
  useAirLocationStore.setState({ location: null });
  useHousingPrefsStore.setState({ dealType: 'trade', band: 'all' });
  useLifeMapRecentStore.setState({ items: [] });
  seen.nearby = [];
  seen.complex = [];
  seen.trades = [];
  seen.search = [];
  mapProbe.viewportSyncs = [];
  mapProbe.flyTo = [];
  useHandlers();
});

describe('HousingPage', () => {
  it('유형 탭·면적 칩·상태 푸터 + 진입 중심(서울시청) 기준 주변 단지 목록', async () => {
    renderPage();
    expect(await screen.findByTestId('map-canvas')).toBeInTheDocument();
    const tabs = screen.getByTestId('housing-deal-tabs');
    expect(within(tabs).getByRole('tab', { name: '매매' })).toHaveAttribute('aria-selected', 'true');
    expect(within(tabs).getByRole('tab', { name: '전세' })).toHaveAttribute('aria-selected', 'false');
    const bands = screen.getByTestId('housing-band-filters');
    expect(within(bands).getByRole('button', { name: '전체 면적' })).toHaveAttribute('aria-pressed', 'true');

    const list = screen.getByTestId('housing-nearby-list');
    await waitFor(() => expect(within(list).getByText('청운현대')).toBeInTheDocument());
    expect(within(list).getByText('12.5억')).toBeInTheDocument();
    expect(within(list).getByText(/84\.97㎡ · 12층 · 25\.07\.21/)).toBeInTheDocument();
    expect(within(list).getByText('60세대 · 2000년 · 청운동 56-45')).toBeInTheDocument();
    expect(within(list).getByText('12개월 3건')).toBeInTheDocument();
    expect(within(list).getByText('신현아파트')).toBeInTheDocument();
    expect(within(list).getByText('거래 없음')).toBeInTheDocument();
    expect(within(list).getByText('120m')).toBeInTheDocument();

    // 주변 요청은 진입 중심(서울시청)·매매·전체 면적·반경 1km.
    const first = seen.nearby[0]!;
    expect(first.searchParams.get('lat')).toBe('37.5665');
    expect(first.searchParams.get('lng')).toBe('126.978');
    expect(first.searchParams.get('radius')).toBe('1000');
    expect(first.searchParams.get('dealType')).toBe('trade');
    expect(first.searchParams.get('band')).toBe('all');

    await waitFor(() => expect(screen.getByTestId('housing-footer')).toHaveTextContent('단지 45,920개(좌표 96%)'));
    expect(screen.getByTestId('housing-footer')).toHaveTextContent('매매 1,200,000건(2024.09~2026.08)');
    expect(screen.getByTestId('housing-footer')).toHaveTextContent('전월세 2,500,000건');
    // 보강 상태 줄 — 공시가격 연도(단지 수)·K-apt 매칭·건축물대장 조회 수.
    expect(screen.getByTestId('housing-footer')).toHaveTextContent('공시가격 2025(40,000단지)');
    expect(screen.getByTestId('housing-footer')).toHaveTextContent('단지정보 K-apt 18,000');
    expect(screen.getByTestId('housing-footer')).toHaveTextContent('건축물대장 12,000/45,920');
  });

  it('축에 거래 없는 단지 — 다른 조건의 마지막 거래(회색 유형 라벨) → 공시가격 → 거래 없음, 임대 태그', async () => {
    renderPage();
    const list = screen.getByTestId('housing-nearby-list');
    // 폴백: 매매 축인데 전세 마지막 거래를 유형 라벨과 함께.
    await waitFor(() => expect(within(list).getByText('전세 3.1억')).toBeInTheDocument());
    expect(within(list).getByText(/59\.8㎡ · 5층 · 24\.03\.10 · 선택 조건 거래 없음/)).toBeInTheDocument();
    // 공시가격만 있는 임대단지.
    expect(within(list).getByText('공시 5.2억')).toBeInTheDocument();
    expect(within(list).getByText(/2025 공시가격 중위 · 거래 없음/)).toBeInTheDocument();
    const rentalRow = within(list).getByText('청운임대').closest('li')!;
    expect(within(rentalRow).getByText('임대')).toBeInTheDocument();
    // 분양 단지엔 임대 태그가 없고, 아무것도 없는 단지는 '거래 없음'.
    expect(within(within(list).getByText('청운현대').closest('li')!).queryByText('임대')).toBeNull();
    expect(within(within(list).getByText('신현아파트').closest('li')!).getByText('거래 없음')).toBeInTheDocument();
  });

  // 2026-12-27 — 거래가 없다는 말에 그 기간을, 푸터엔 전월세 기간도(매매만 있었다).
  it('상세 — 이 유형에 거래가 없으면 "적재된 기간(2024.09~2026.08)에 월세 거래가 없습니다", 푸터에 전월세 기간', async () => {
    renderPage();
    await waitFor(() => expect(screen.getByTestId('housing-footer')).toHaveTextContent('전월세 2,500,000건(2024.09~2026.08)'));
    expect(screen.getByTestId('housing-footer')).toHaveTextContent('매매 1,200,000건(2024.09~2026.08)');
    const list = screen.getByTestId('housing-nearby-list');
    fireEvent.click(await within(list).findByText('청운현대'));
    const detailEl = await screen.findByTestId('housing-detail');
    // 매매는 통계 표, 월세는 통계가 없다 → 기간을 넣은 안내.
    expect(within(detailEl).getByTestId('housing-detail-stats')).toBeInTheDocument();
    fireEvent.click(within(within(detailEl).getByTestId('housing-detail-tabs')).getByRole('tab', { name: '월세' }));
    expect(within(detailEl).getByTestId('housing-detail-no-deals')).toHaveTextContent('적재된 기간(2024.09~2026.08)에 월세 거래가 없습니다.');
  });

  it('상세 — 보강 속성(분양형태·난방·승강기·주차 세대당·최고층·구조)·도로명주소·공시가격 표', async () => {
    renderPage();
    const list = screen.getByTestId('housing-nearby-list');
    fireEvent.click(await within(list).findByText('청운현대'));
    const detailEl = await screen.findByTestId('housing-detail');
    expect(within(detailEl).getByTestId('housing-detail-facts')).toHaveTextContent(
      '분양형태 분양 · 개별난방 · 승강기 4대 · 주차 54대 (세대당 0.9대) · 최고 15층 · 철근콘크리트구조',
    );
    expect(within(detailEl).getByText('서울특별시 종로구 자하문로36길 16-14')).toBeInTheDocument();
    expect(within(detailEl).queryByText('임대단지')).toBeNull();
    // 생활 인프라 — 반경·상가 기준일 + 7칩(순서 고정), 병의원 출처 안내.
    const infra = within(detailEl).getByTestId('housing-infra');
    expect(infra).toHaveTextContent('생활 인프라 · 반경 500m · 상가 2026-06-30 기준');
    const chips = within(infra).getAllByRole('listitem').map((li) => li.textContent?.replace(/\s+/g, ' ').trim());
    expect(chips).toEqual(['편의점 3', '마트·슈퍼 1', '카페 12', '음식점 40', '학원 6', '병의원 5', '약국 2']);
    expect(within(detailEl).getByText(/심평원 병원정보 기준 개수/)).toBeInTheDocument();
    // 침수 흔적 — 반경·출처 연도 + 총 건수·최대 침수심(cm) + 사건 연월 칩(최신 순, 월 없는 연도는 연도만).
    const flood = within(detailEl).getByTestId('housing-flood');
    expect(flood).toHaveTextContent('침수 흔적 · 반경 100m · 서울시 침수흔적도 2010~2025');
    expect(flood).toHaveTextContent('12건 · 최대 침수심 50cm');
    const floodChips = within(flood).getAllByRole('listitem').map((li) => li.textContent?.replace(/\s+/g, ' ').trim());
    expect(floodChips).toEqual(['2025년 1건', '2022년 8월 9건 · 50cm', '2010년 9월 2건 · 30cm']);
    expect(within(detailEl).getByText(/기록이 없다고 침수 위험이 없다는 뜻은 아닙니다/)).toBeInTheDocument();

    const prices = within(detailEl).getByTestId('housing-official-prices');
    expect(prices).toHaveTextContent('2025 공시가격');
    const rows = within(prices).getAllByRole('row');
    // 'all' 행이 먼저(전체), 그 다음 60~85㎡.
    expect(rows[1]).toHaveTextContent('전체');
    expect(rows[1]).toHaveTextContent('5.2억');
    expect(rows[1]).toHaveTextContent('4.1억~6.3억');
    expect(rows[1]).toHaveTextContent('60호');
    expect(rows[1]).toHaveTextContent('84.9㎡');
    expect(rows[2]).toHaveTextContent('60~85㎡');
    expect(within(detailEl).getByText(/공시가격은 매년 1월 1일 기준/)).toBeInTheDocument();
  });

  it('행 클릭 → URL sel + 상세(통계 표·거래 목록·더 보기) + ← 목록', async () => {
    renderPage();
    const list = screen.getByTestId('housing-nearby-list');
    fireEvent.click(await within(list).findByText('청운현대'));
    const detailEl = await screen.findByTestId('housing-detail');
    await waitFor(() => expect(seen.complex).toContain('A1'));
    expect(screen.getByTestId('location-search').textContent).toContain('sel=A1');
    expect(within(detailEl).getByRole('heading', { name: '청운현대' })).toBeInTheDocument();
    expect(within(detailEl).getByText(/아파트 · 60세대 · 4개동 · 2000년 사용승인/)).toBeInTheDocument();
    expect(within(detailEl).getByText('다른 이름: 청운현대(아)104동')).toBeInTheDocument();
    // 출퇴근 길(2026-12-27) — 단지 좌표로 주변 버스·지하철(같은 탭).
    const commute = within(detailEl).getByRole('group', { name: '출퇴근 길' });
    expect(within(commute).getAllByRole('link').map((a) => [a.textContent, a.getAttribute('href')])).toEqual([
      ['주변 버스', '/bus?near=37.5875,126.9689'],
      ['주변 지하철', '/subway?near=37.5875,126.9689'],
    ]);

    // 통계 표 — '전체' 행이 먼저, 평당가 1573만/㎡ → 5,200만/평.
    const stats = within(detailEl).getByTestId('housing-detail-stats');
    const rows = within(stats).getAllByRole('row');
    expect(rows[1]).toHaveTextContent('전체');
    expect(rows[1]).toHaveTextContent('12.5억');
    expect(rows[1]).toHaveTextContent('3건');
    expect(rows[1]).toHaveTextContent('5,200만/평');
    expect(rows[2]).toHaveTextContent('60~85㎡');

    // 거래 목록 — 첫 페이지 2건 + '더 보기 (1건 남음)' → 클릭하면 offset=2 로 나머지.
    const trades = within(detailEl).getByTestId('housing-trades');
    await waitFor(() => expect(within(trades).getByText('25.07.21')).toBeInTheDocument());
    expect(within(trades).getByText('25.03.02')).toBeInTheDocument();
    expect(within(trades).getByText('직거래')).toBeInTheDocument();
    expect(seen.trades[0]!.searchParams.get('dealType')).toBe('trade');
    expect(seen.trades[0]!.searchParams.get('band')).toBe('all');
    const more = within(trades).getByRole('button', { name: /더 보기 \(1건 남음\)/ });
    fireEvent.click(more);
    await waitFor(() => expect(seen.trades.some((u) => u.searchParams.get('offset') === '2')).toBe(true));
    await waitFor(() => expect(within(trades).getByText('24.11.15')).toBeInTheDocument());
    expect(within(trades).queryByRole('button', { name: /더 보기/ })).toBeNull();

    // 상세 안 전세 탭 — 전역 축은 그대로(주변 요청은 안 바뀐다), 통계는 전세 것.
    fireEvent.click(within(within(detailEl).getByTestId('housing-detail-tabs')).getByRole('tab', { name: '전세' }));
    await waitFor(() => expect(within(detailEl).getByTestId('housing-detail-stats')).toHaveTextContent('3.5억'));
    expect(useHousingPrefsStore.getState().dealType).toBe('trade');

    fireEvent.click(within(detailEl).getByRole('button', { name: /목록/ }));
    await waitFor(() => expect(screen.queryByTestId('housing-detail')).not.toBeInTheDocument());
    expect(screen.getByTestId('housing-nearby-list')).toBeInTheDocument();
    expect(screen.getByTestId('location-search').textContent).not.toContain('sel=');
  });

  it('전세 탭 + 60~85㎡ 칩 → 주변 요청이 dealType=jeonse·band=b2 로 바뀌고 스토어에 남는다', async () => {
    renderPage();
    const list = screen.getByTestId('housing-nearby-list');
    await within(list).findByText('청운현대');
    fireEvent.click(within(screen.getByTestId('housing-deal-tabs')).getByRole('tab', { name: '전세' }));
    await waitFor(() => expect(seen.nearby.some((u) => u.searchParams.get('dealType') === 'jeonse')).toBe(true));
    await waitFor(() => expect(within(list).getByText('3.5억')).toBeInTheDocument());
    expect(useHousingPrefsStore.getState().dealType).toBe('jeonse');

    fireEvent.click(within(screen.getByTestId('housing-band-filters')).getByRole('button', { name: '60~85㎡' }));
    await waitFor(() =>
      expect(seen.nearby.some((u) => u.searchParams.get('dealType') === 'jeonse' && u.searchParams.get('band') === 'b2')).toBe(true),
    );
    expect(useHousingPrefsStore.getState().band).toBe('b2');
    expect(within(screen.getByTestId('housing-band-filters')).getByRole('button', { name: '60~85㎡' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('지역 이동 — "래미안" 입력 시 아파트 단지 섹션, 선택하면 URL ll/z=16 + sel + 최근 기록', async () => {
    renderPage();
    const input = screen.getByTestId('life-goto-input');
    fireEvent.focus(input);
    await screen.findByTestId('life-goto-chips');
    fireEvent.change(input, { target: { value: '래미안' } });
    const results = screen.getByTestId('life-goto-results');
    const row = await within(results).findByRole('option', { name: /래미안퍼스티지/ });
    expect(within(results).getByText('아파트 단지')).toBeInTheDocument();
    expect(within(results).getByText('서울특별시 서초구 반포동 18-1 · 2,444세대')).toBeInTheDocument();
    await waitFor(() => expect(seen.search).toContain('래미안'));

    fireEvent.click(row);
    await waitFor(() => expect(screen.getByTestId('location-search').textContent).toContain('sel=R9'));
    expect(screen.getByTestId('location-search').textContent).toMatch(/ll=37\.50470%2C127\.00430/);
    expect(screen.getByTestId('location-search').textContent).toContain('z=16');
    expect(useLifeMapRecentStore.getState().items[0]).toMatchObject({ label: '래미안퍼스티지', zoom: 16 });
    // 이동과 함께 상세가 열린다.
    const detailEl = await screen.findByTestId('housing-detail');
    expect(within(detailEl).getByRole('heading', { name: '래미안퍼스티지' })).toBeInTheDocument();
  });

  it('저장한 내 위치(대기·날씨·일상지도와 공유)가 진입 중심', async () => {
    useAirLocationStore.setState({
      location: { lat: 35.1796, lng: 129.0756, label: '부산 연제구', source: 'place', updatedAt: '2026-08-21T00:00:00.000Z' },
    });
    renderPage();
    await waitFor(() => expect(seen.nearby.length).toBeGreaterThan(0));
    expect(seen.nearby[0]!.searchParams.get('lat')).toBe('35.1796');
    expect(seen.nearby[0]!.searchParams.get('lng')).toBe('129.0756');
  });

  // 2026-12-27 — 내 위치를 못 받으면 '내 위치' 단추 안내에서 저장한 내 위치로 갈 수 있다(지역 이동과 같은 길: 지도 이동 + ll·z,
  // 단지 선택은 하지 않는다).
  it('위치 거부 → 첫 클릭에 안내, "저장한 내 위치(부산 연제구)로 가기" → 지도가 그리로·주소 ll/z(sel 없음)', async () => {
    useAirLocationStore.setState({
      location: { lat: 35.1796, lng: 129.0756, label: '부산 연제구', source: 'place', updatedAt: '2026-08-21T00:00:00.000Z' },
    });
    const original = navigator.geolocation;
    Object.defineProperty(navigator, 'geolocation', {
      configurable: true,
      value: { getCurrentPosition: (_ok: PositionCallback, err: PositionErrorCallback) => err({ code: 1 } as GeolocationPositionError) },
    });
    try {
      renderPage();
      expect(await screen.findByTestId('map-canvas')).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: '내 위치' }));
      const guide = await screen.findByTestId('my-location-guide');
      expect(guide).toHaveTextContent('위치 권한이 차단되어 있어요');
      mapProbe.flyTo = [];
      fireEvent.click(within(guide).getByRole('button', { name: '저장한 내 위치(부산 연제구)로 가기' }));
      expect(mapProbe.flyTo.at(-1)?.slice(0, 3)).toEqual([35.1796, 129.0756, 15]);
      await waitFor(() => expect(screen.getByTestId('location-search')).toHaveTextContent('ll=35.17960%2C129.07560'));
      expect(screen.getByTestId('location-search')).toHaveTextContent('z=15');
      expect(screen.getByTestId('location-search').textContent).not.toContain('sel=');
      expect(screen.queryByTestId('my-location-guide')).toBeNull();
    } finally {
      Object.defineProperty(navigator, 'geolocation', { configurable: true, value: original });
    }
  });
});

// ── 주변 단지 조회 상태(2026-12-27) — 실패를 '없습니다'로 보이지 않는다 ─────────────────────────────────
// 일상지도 주변 목록과 같은 규칙(shared useLoadState): 받은 값 없이 실패 → '불러오지 못했어요' + 다시 시도, 0건 성공 →
// '…없습니다', 지도를 옮겨 새로 받다 실패 → 옮기기 전 목록 그대로 + '새로 받지 못했어요 · 다시 시도'.

const nearbyBody = (items: HousingNearbyItemType[]): HousingNearbyResultType => ({
  center: { lat: 37.5665, lng: 126.978 },
  dealType: 'trade',
  band: 'all',
  items,
  total: items.length,
  fetchedAt: status.fetchedAt,
});
const badGateway = () => HttpResponse.json({ statusCode: 502, error: 'Bad Gateway', message: 'restarting' }, { status: 502 });
// 광화문 쪽(시청에서 북쪽 약 400m)으로 옮긴 뷰포트.
const MOVED = { centerLat: 37.5702, centerLng: 126.9768, zoom: 15, bbox: { minLng: 126.97, minLat: 37.566, maxLng: 126.984, maxLat: 37.574 } };

describe('HousingPage — 주변 단지 조회 상태', () => {
  it('조회 실패는 "없습니다"가 아니라 "불러오지 못했어요" + 다시 시도 → 누르면 다시 받아 목록', async () => {
    let fail = true;
    server.use(http.get('/api/v1/housing/nearby', () => (fail ? badGateway() : HttpResponse.json(nearbyBody([complexA()])))));
    renderPage();
    const list = screen.getByTestId('housing-nearby-list');
    expect(await within(list).findByText('주변 단지를 불러오지 못했어요.')).toBeInTheDocument();
    expect(within(list).queryByText(/없습니다/)).toBeNull();

    fail = false;
    fireEvent.click(within(list).getByRole('button', { name: '다시 시도' }));
    expect(await within(list).findByText('청운현대')).toBeInTheDocument();
  });

  it('조회 성공·0건이면 "…없습니다"(다시 시도 없음)', async () => {
    server.use(http.get('/api/v1/housing/nearby', () => HttpResponse.json(nearbyBody([]))));
    renderPage();
    const list = screen.getByTestId('housing-nearby-list');
    await waitFor(() => expect(list).toHaveTextContent('지도 중심 1.0km 안에 아파트 단지가 없습니다. 지도를 옮겨 보세요.'));
    expect(within(list).queryByRole('button', { name: '다시 시도' })).toBeNull();
  });

  it('지도를 옮겨 새로 받다 실패하면 옮기기 전 목록 + "새로 받지 못했어요 · 다시 시도" → 누르면 옮긴 곳 목록', async () => {
    let fail = false;
    server.use(
      // 뷰포트가 생기면 배지도 받는다 — 이 테스트는 목록만 보므로 빈 배지.
      http.get('/api/v1/housing/points', () =>
        HttpResponse.json({
          mode: 'points',
          dealType: 'trade',
          band: 'all',
          items: [],
          cells: [],
          total: 0,
          truncated: false,
          minPointZoom: 15,
          fetchedAt: status.fetchedAt,
        }),
      ),
      http.get('/api/v1/housing/nearby', ({ request }) => {
        if (fail) return badGateway();
        const moved = Number(new URL(request.url).searchParams.get('lat')) > 37.569;
        return HttpResponse.json(nearbyBody([moved ? complexB : complexA()]));
      }),
    );
    renderPage();
    const list = screen.getByTestId('housing-nearby-list');
    expect(await within(list).findByText('청운현대')).toBeInTheDocument();
    await waitFor(() => expect(mapProbe.viewportSyncs.length).toBeGreaterThan(0));

    fail = true;
    act(() => mapProbe.viewportSyncs.at(-1)!(MOVED));
    const notice = await within(list).findByRole('button', { name: /새로 받지 못했어요 · 다시 시도/ });
    expect(within(list).getByText('청운현대')).toBeInTheDocument();
    expect(within(list).queryByText(/없습니다/)).toBeNull();

    fail = false;
    fireEvent.click(notice);
    expect(await within(list).findByText('신현아파트')).toBeInTheDocument();
    expect(within(list).queryByText('청운현대')).toBeNull();
    expect(within(list).queryByRole('button', { name: /새로 받지 못했어요/ })).toBeNull();
  });
});

// ── 모바일(xl 미만) — 시트 패턴 ────────────────────────────────────────────────────────────────
// useIsDesktopXl 은 matchMedia 가 없으면 데스크톱으로 보므로, 모바일은 matchMedia 를 목으로 바꿔 렌더한다.
// 상단바 subBar 는 PublicLayout 흉내(LayoutStub)가 받아 DOM 에 그린다.

const LayoutStub = () => {
  const [subBar, setSubBar] = useState<React.ReactNode>(null);
  const ctx = useMemo(() => ({ setSubBar, headerHeight: 148 }), []);
  return (
    <>
      <div data-testid="layout-subbar">{subBar}</div>
      <Outlet context={ctx} />
    </>
  );
};

const renderMobile = (initialUrl = '/housing') => {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[initialUrl]}>
        <LocationProbe />
        <Routes>
          <Route element={<LayoutStub />}>
            <Route path="/housing" element={<HousingPage />} />
          </Route>
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
};

describe('HousingPage (모바일 시트)', () => {
  const originalMatchMedia = window.matchMedia;
  beforeEach(() => {
    window.matchMedia = ((query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      dispatchEvent: () => false,
    })) as unknown as typeof window.matchMedia;
  });
  afterEach(() => {
    window.matchMedia = originalMatchMedia;
  });

  it('상단바 subBar 에 지역 이동 + 유형 탭, 목록 시트에 면적 칩·주변 목록·푸터', async () => {
    renderMobile();
    expect(await screen.findByTestId('map-canvas')).toBeInTheDocument();
    const subbar = screen.getByTestId('layout-subbar');
    expect(within(subbar).getByTestId('life-goto-input')).toHaveAttribute('placeholder', '단지명·지역·역·주소로 이동');
    expect(within(subbar).getByTestId('housing-deal-tabs')).toBeInTheDocument();
    // 면적 칩 행은 헤더가 아니라 시트 안(목록 머리 행 아래).
    expect(within(subbar).queryByTestId('housing-band-filters')).toBeNull();

    expect(document.querySelector('[data-sheet-handle]')).not.toBeNull();
    const sheet = screen.getByTestId('housing-list-sheet');
    expect(within(sheet).getByTestId('housing-band-filters')).toBeInTheDocument();
    const list = within(sheet).getByTestId('housing-nearby-list');
    await waitFor(() => expect(within(list).getByText('청운현대')).toBeInTheDocument());
    await waitFor(() => expect(within(sheet).getByTestId('housing-footer')).toHaveTextContent('단지 45,920개'));
    expect(screen.queryByTestId('housing-detail-sheet')).toBeNull();
  });

  it('행 클릭 → 상세 시트가 따로 뜨고(목록 시트는 남아 있음) ← 목록 으로 닫힌다', async () => {
    renderMobile();
    const list = screen.getByTestId('housing-nearby-list');
    fireEvent.click(await within(list).findByText('청운현대'));
    const detailSheet = await screen.findByTestId('housing-detail-sheet');
    const detailEl = await within(detailSheet).findByTestId('housing-detail');
    expect(within(detailEl).getByRole('heading', { name: '청운현대' })).toBeInTheDocument();
    expect(screen.getByTestId('housing-list-sheet')).toBeInTheDocument();
    expect(screen.getByTestId('location-search').textContent).toContain('sel=A1');
    fireEvent.click(within(detailEl).getByRole('button', { name: /목록/ }));
    await waitFor(() => expect(screen.queryByTestId('housing-detail-sheet')).toBeNull());
    expect(screen.getByTestId('housing-nearby-list')).toBeInTheDocument();
  });
});
