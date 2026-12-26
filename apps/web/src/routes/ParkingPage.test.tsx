import { forwardRef, useImperativeHandle } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Outlet, Route, Routes, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { http, HttpResponse } from 'msw';
import type {
  EvNearbyResultType,
  EvStationDetailType,
  ParkingAirportsResultType,
  ParkingLotDetailType,
  ParkingLotNearbyItemType,
  ParkingLotNearbyResultType,
  ParkingStatusResultType,
} from '@repo/api-contract';
import { useAirLocationStore, useAuthStore } from '@repo/shared';
import { server } from '~/test/msw';
import { useLifeMapRecentStore } from '~/stores/lifeMapRecentStore';
import { useParkingPrefsStore } from '~/stores/parkingPrefsStore';
import { ParkingPage } from './ParkingPage';

// 주차 페이지 스모크 — 지도(OL)는 목으로 바꾸고 패널 계약을 본다: ① 탭·필터 칩·상태 푸터 + 진입 중심(서울시청) 기준 주변
// 주차장(요금 한 줄·실시간 여석) ② 행 클릭 → URL sel + 상세(오늘 운영·예상 요금·평소 혼잡도) ③ '무료만' 칩이 요청에 반영
// ④ 충전소 탭 → 목록·상세(충전기 상태) ⑤ 공항 탭 → 거리순 목록·인천 상세(터미널 묶음·초과 주차 만차)
// ⑥ 공항 거리 기준 = 내 위치(GPS) → 저장 위치 → 탭을 바꾸기 직전 지도 중심, 공항 탭에서 지도를 움직여도 순서 그대로.
// MapCanvas 목은 스스로 viewport 를 올리지 않으므로 points 요청은 나가지 않는다(뷰포트 없음 = 비활성). 지도 이동이 필요한
// 시험만 렌더마다 기록한 콜백(seenMapCallbacks 의 마지막)으로 뷰포트를 직접 올린다.

// 지도에 넘어온 overlayMarkers 는 렌더마다 기록해 둔다 — 참조가 바뀌면 지도가 오버레이를 다시 그린다.
const seenOverlays = vi.hoisted(() => [] as unknown[]);
type ViewportCb = (vp: { centerLat: number; centerLng: number; zoom: number; bbox: { minLng: number; minLat: number; maxLng: number; maxLat: number } }) => void;
const seenMapCallbacks = vi.hoisted(() => [] as { onViewportSync?: ViewportCb; onViewportChangeEnd?: ViewportCb }[]);
// 지도 이동(flyTo) 인자 — '저장한 내 위치로 가기'가 지도를 그리로 옮기는지 본다.
const seenFlyTo = vi.hoisted(() => [] as unknown[][]);
vi.mock('~/components/restaurant/MapCanvas', () => ({
  MapCanvas: forwardRef(function MockMapCanvas(props: { overlayMarkers?: unknown; onViewportSync?: ViewportCb; onViewportChangeEnd?: ViewportCb }, ref) {
    seenOverlays.push(props.overlayMarkers);
    seenMapCallbacks.push({ onViewportSync: props.onViewportSync, onViewportChangeEnd: props.onViewportChangeEnd });
    useImperativeHandle(ref, () => ({
      flyTo: (...args: unknown[]) => {
        seenFlyTo.push(args);
      },
      flyToZoomIn: () => {},
      fitToMarkers: () => {},
      fitToCoords: () => {},
    }));
    return <div data-testid="map-canvas" />;
  }),
}));

const FETCHED = '2026-09-25T07:00:00.000Z';
const status: ParkingStatusResultType = {
  lots: { loaded: true, count: 18168, bySource: { std: 17333, seoul: 835, kotsa: 0 }, geocoded: 17412, baseDate: '2026-08-19', loadedAt: FETCHED },
  ev: { loaded: true, stations: 99850, chargers: 515263, loadedAt: FETCHED, statusAt: FETCHED },
  live: { lotCount: 99, lotAt: FETCHED, airportLotCount: 44, airportAt: FETCHED },
  fetchedAt: FETCHED,
};

const hours = { wd: { open: '00:00', close: '24:00' }, sat: { open: '00:00', close: '24:00' }, hol: { open: '00:00', close: '24:00' } };
const lot = (over: Partial<ParkingLotNearbyItemType>): ParkingLotNearbyItemType => ({
  id: 'seoul:171721',
  source: 'seoul',
  name: '세종로 공영주차장(시)',
  ownership: 'public',
  lotType: 'offstreet',
  feeType: 'paid',
  roadAddr: null,
  lotAddr: '서울특별시 종로구 세종로 80-1',
  phone: '02-2290-6566',
  orgName: null,
  totalSpaces: 1260,
  hours,
  operDays: null,
  fee: { baseMin: 5, baseFee: 430, addMin: 5, addFee: 430, dayMaxFee: null, dayPassFee: null, monthlyFee: 176000 },
  satFree: true,
  holFree: false,
  payMethods: null,
  note: '시간제 주차장',
  disabledZone: null,
  lat: 37.5734,
  lng: 126.9759,
  geoSource: 'source',
  baseDate: '2026-09-25',
  live: { total: 1260, occupied: 245, available: 1015, level: 'free', updatedAt: FETCHED, fetchedAt: FETCHED },
  dist: 391,
  ...over,
});
const lotFree = lot({
  id: 'std:A',
  source: 'std',
  name: '시청 무료주차장',
  feeType: 'free',
  fee: { baseMin: null, baseFee: null, addMin: null, addFee: null, dayMaxFee: null, dayPassFee: null, monthlyFee: null },
  satFree: null,
  holFree: null,
  live: null,
  dist: 120,
});
const lotDetail: ParkingLotDetailType = {
  ...(({ dist: _d, ...rest }) => rest)(lot({})),
  pattern: {
    dow: 5,
    minSamples: 24,
    hours: Array.from({ length: 24 }, (_, hour) => ({ hour, occ: hour >= 9 && hour <= 20 ? 0.8 : null, fullRatio: hour === 12 ? 0.25 : 0, samples: hour >= 9 && hour <= 20 ? 30 : 3 })),
  },
};

const evNearby: EvNearbyResultType = {
  center: { lat: 37.5665, lng: 126.978 },
  items: [
    {
      id: 'ME1',
      name: '광화문빌딩',
      addr: '서울특별시 종로구 세종대로 149',
      addrDetail: '지하4층 주차장',
      location: null,
      lat: 37.5703,
      lng: 126.9771,
      useTime: '24시간 이용가능',
      operator: 'GS차지비',
      operatorCall: '1544-4279',
      parkingFree: true,
      limited: false,
      limitDetail: null,
      note: null,
      kind: 'G0',
      kindDetail: 'G004',
      kindLabel: '기타',
      floorType: 'B',
      floorNum: '4',
      chargerCount: 6,
      fastCount: 1,
      availableCount: 3,
      chargingCount: 2,
      level: 'available',
      dist: 420,
    },
  ],
  total: 1,
  fetchedAt: FETCHED,
  statusAt: FETCHED,
};
const evDetail: EvStationDetailType = {
  ...(({ dist: _d, ...rest }) => rest)(evNearby.items[0]!),
  statusAt: FETCHED,
  chargers: [
    { id: '01', type: '04', outputKw: 100, method: '단독', fast: true, stat: 3, statUpdatedAt: FETCHED, lastChargeEndAt: null, chargingSince: FETCHED },
    { id: '02', type: '02', outputKw: 7, method: '단독', fast: false, stat: 2, statUpdatedAt: FETCHED, lastChargeEndAt: null, chargingSince: null },
  ],
};
const airports: ParkingAirportsResultType = {
  fetchedAt: FETCHED,
  stale: false,
  airports: [
    {
      code: 'ICN',
      name: '인천국제공항',
      lat: 37.4602,
      lng: 126.4407,
      total: 1040,
      occupied: 1010,
      level: 'full',
      lots: [
        { name: 'T1 단기주차장지하1층', total: 520, occupied: 534, rate: 534 / 520, level: 'full', updatedAt: FETCHED, usualOcc: 0.9 },
        { name: 'T2 장기 주차장', total: 520, occupied: 476, rate: 476 / 520, level: 'busy', updatedAt: FETCHED, usualOcc: null },
      ],
    },
    { code: 'GMP', name: '김포국제공항', lat: 37.5586, lng: 126.7903, total: 2279, occupied: 1000, level: 'free', lots: [{ name: '국내선 제1주차장', total: 2279, occupied: 1000, rate: 1000 / 2279, level: 'free', updatedAt: FETCHED, usualOcc: null }] },
    { code: 'CJU', name: '제주국제공항', lat: 33.5111, lng: 126.493, total: null, occupied: null, level: null, lots: [] },
  ],
};

const seen = { lotNearby: [] as URL[] };
const useHandlers = () =>
  server.use(
    http.get('/api/v1/settings/map/public', () => HttpResponse.json({ provider: 'vworld', apiKey: 'test-key' })),
    http.get('/api/v1/parking/status', () => HttpResponse.json(status)),
    http.get('/api/v1/parking/lots/nearby', ({ request }) => {
      const url = new URL(request.url);
      seen.lotNearby.push(url);
      const free = url.searchParams.get('freeOnly') === '1';
      const body: ParkingLotNearbyResultType = {
        center: { lat: Number(url.searchParams.get('lat')), lng: Number(url.searchParams.get('lng')) },
        items: free ? [lotFree] : [lotFree, lot({})],
        total: free ? 1 : 2,
        fetchedAt: FETCHED,
      };
      return HttpResponse.json(body);
    }),
    http.get('/api/v1/parking/lots/:id', ({ params }) =>
      params.id === 'seoul:171721' ? HttpResponse.json(lotDetail) : HttpResponse.json({ statusCode: 404, error: 'Not Found', message: 'no' }, { status: 404 }),
    ),
    http.get('/api/v1/parking/ev/nearby', () => HttpResponse.json(evNearby)),
    http.get('/api/v1/parking/ev/:id', () => HttpResponse.json(evDetail)),
    http.get('/api/v1/parking/airports', () => HttpResponse.json(airports)),
  );

const LocationProbe = () => <div data-testid="location-search">{useLocation().search}</div>;

const renderPage = (initialUrl = '/parking') => {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[initialUrl]}>
        <LocationProbe />
        <Routes>
          <Route element={<Outlet context={{ setSubBar: () => {}, headerHeight: 56 }} />}>
            <Route path="/parking" element={<ParkingPage />} />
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
  useLifeMapRecentStore.setState({ items: [] });
  useParkingPrefsStore.setState({
    lotFilters: { publicOnly: false, freeOnly: false, liveOnly: false },
    evFilters: { fastOnly: false, freeParkingOnly: false, availableOnly: false, openOnly: false },
  });
  seen.lotNearby = [];
  seenFlyTo.length = 0;
  useHandlers();
});

describe('ParkingPage', () => {
  it('탭·필터·상태 푸터 + 진입 중심(서울시청) 기준 주변 주차장(요금·실시간 여석)', async () => {
    renderPage();
    expect(await screen.findByTestId('map-canvas')).toBeInTheDocument();
    const tabs = screen.getByTestId('parking-tabs');
    expect(within(tabs).getByRole('tab', { name: '주차장' })).toHaveAttribute('aria-selected', 'true');
    expect(within(screen.getByTestId('parking-filters')).getByRole('button', { name: '무료만' })).toHaveAttribute('aria-pressed', 'false');

    const list = screen.getByTestId('parking-lot-list');
    await waitFor(() => expect(within(list).getByText('세종로 공영주차장(시)')).toBeInTheDocument());
    expect(within(list).getByText('공영 · 노외 · 유료 · 기본 5분 430원 · 추가 5분 430원')).toBeInTheDocument();
    expect(within(list).getByText('여유 · 여석 1,015 / 1,260')).toBeInTheDocument();
    expect(within(list).getByText('공영 · 노외 · 무료')).toBeInTheDocument();
    expect(within(list).getByText('391m')).toBeInTheDocument();

    const first = seen.lotNearby[0]!;
    expect(first.searchParams.get('lat')).toBe('37.5665');
    expect(first.searchParams.get('lng')).toBe('126.978');
    expect(first.searchParams.get('radius')).toBe('1000');
    expect(first.searchParams.get('freeOnly')).toBeNull();
    await waitFor(() => expect(screen.getByTestId('parking-footer')).toHaveTextContent('주차장 18,168곳(서울 835 · 전국 표준 17,333) · 실시간 여석 99곳'));
  });

  it('행 클릭 → URL sel + 상세(오늘 운영·예상 요금·평소 혼잡도)', async () => {
    renderPage();
    const list = await screen.findByTestId('parking-lot-list');
    fireEvent.click(await within(list).findByText('세종로 공영주차장(시)'));
    await waitFor(() => expect(screen.getByTestId('location-search')).toHaveTextContent('sel=seoul%3A171721'));
    const card = await screen.findByTestId('parking-lot-detail');
    expect(within(card).getByTestId('parking-live')).toHaveTextContent('여석 1,015');
    expect(within(card).getByTestId('parking-fee-estimates')).toHaveTextContent('1시간 5,160원');
    expect(within(card).getByTestId('parking-fee-estimates')).toHaveTextContent('3시간 15,480원');
    expect(within(card).getByText('월 정기권 176,000원')).toBeInTheDocument();
    expect(within(card).getByText('토요일 무료')).toBeInTheDocument();
    expect(within(card).getByTestId('parking-pattern')).toHaveTextContent('금요일 평소 혼잡도');
    expect(within(card).getByRole('link', { name: /네이버 지도 길찾기/ })).toHaveAttribute('href', expect.stringContaining('/car'));
    fireEvent.click(within(card).getByRole('button', { name: /목록/ }));
    await waitFor(() => expect(screen.getByTestId('location-search')).not.toHaveTextContent('sel='));
  });

  it("'무료만' 칩이 주변 요청에 freeOnly=1 로 반영", async () => {
    renderPage();
    await within(await screen.findByTestId('parking-lot-list')).findByText('세종로 공영주차장(시)');
    fireEvent.click(within(screen.getByTestId('parking-filters')).getByRole('button', { name: '무료만' }));
    await waitFor(() => expect(seen.lotNearby.some((u) => u.searchParams.get('freeOnly') === '1')).toBe(true));
    await waitFor(() => expect(within(screen.getByTestId('parking-lot-list')).queryByText('세종로 공영주차장(시)')).not.toBeInTheDocument());
  });

  it('충전소 탭 — 목록(사용 가능 대수·주차료 무료) → 상세(충전기별 상태)', async () => {
    renderPage('/parking?t=ev');
    const list = await screen.findByTestId('parking-ev-list');
    await waitFor(() => expect(within(list).getByText('광화문빌딩')).toBeInTheDocument());
    expect(within(list).getByText('급속 1 · 완속 5 · GS차지비')).toBeInTheDocument();
    expect(within(list).getByText(/사용 가능 3기/)).toBeInTheDocument();
    fireEvent.click(within(list).getByText('광화문빌딩'));
    const card = await screen.findByTestId('parking-ev-detail');
    const chargers = within(card).getByTestId('parking-ev-chargers');
    expect(within(chargers).getAllByRole('listitem')).toHaveLength(2);
    expect(chargers).toHaveTextContent('급속 100kW');
    expect(chargers).toHaveTextContent('충전 중');
    expect(within(card).getByText('지하 4층')).toBeInTheDocument();
  });

  it('공항 탭 — 거리순 목록 → 인천 상세(터미널 묶음·초과 주차 만차·평소 점유율)', async () => {
    renderPage('/parking?t=airport');
    const list = await screen.findByTestId('parking-airport-list');
    await waitFor(() => expect(within(list).getByText('김포국제공항')).toBeInTheDocument());
    const names = within(list)
      .getAllByRole('button')
      .map((b) => b.textContent ?? '');
    // 서울시청 기준 — 김포가 인천보다 가깝고, 제주가 가장 멀다.
    expect(names.findIndex((t) => t.includes('김포'))).toBeLessThan(names.findIndex((t) => t.includes('인천')));
    expect(names.at(-1)).toContain('제주');
    expect(within(list).getByText('실시간 정보 없음')).toBeInTheDocument();
    fireEvent.click(within(list).getByText('인천국제공항'));
    const card = await screen.findByTestId('parking-airport-detail');
    expect(within(card).getByText('제1여객터미널')).toBeInTheDocument();
    expect(within(card).getByText('제2여객터미널')).toBeInTheDocument();
    expect(card).toHaveTextContent('534/520');
    expect(card).toHaveTextContent('103% 사용 · 평소 이 시간 90%');
  });

  // 회귀: 저장 위치를 { lat, lng } 로 매번 새로 만들어 넘겨, 페이지가 다시 그려질 때마다 지도 오버레이(내 위치 점)를
  // 다시 그렸다.
  it('저장 위치가 있을 때 페이지가 다시 그려져도 지도에 넘기는 오버레이 마커 배열은 같은 참조다', async () => {
    useAirLocationStore.getState().setLocation({ lat: 37.5665, lng: 126.978, label: '시청', source: 'place' });
    renderPage();
    await within(await screen.findByTestId('parking-lot-list')).findByText('세종로 공영주차장(시)');
    const rendersBefore = seenOverlays.length;
    const overlays = seenOverlays.at(-1);
    expect(overlays).toHaveLength(1);

    // 필터 칩 → 스토어·조회가 바뀌어 페이지가 여러 번 다시 그려진다.
    fireEvent.click(within(screen.getByTestId('parking-filters')).getByRole('button', { name: '무료만' }));
    await waitFor(() => expect(within(screen.getByTestId('parking-lot-list')).queryByText('세종로 공영주차장(시)')).not.toBeInTheDocument());
    expect(seenOverlays.length).toBeGreaterThan(rendersBefore);
    expect(seenOverlays.slice(rendersBefore).every((o) => o === overlays)).toBe(true);
  });

  // 회귀: 로그인 사용자는 저장 위치(서버 조회)가 오기 전에 서울시청으로 지도·주변을 받고, 온 뒤 옮겨 다시 받았다.
  it('로그인 사용자 — 저장 위치 응답 전에는 지도를 띄우지 않고, 온 뒤 그 좌표로 주변을 조회한다', async () => {
    let openGate: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      openGate = resolve;
    });
    let locationAsked = false;
    server.use(
      http.get('/api/v1/air/location', async () => {
        locationAsked = true;
        await gate;
        return HttpResponse.json({
          location: { lat: 35.1801, lng: 129.0754, label: '부산', source: 'place', updatedAt: FETCHED },
        });
      }),
    );
    useAuthStore.setState({ token: 't', user: null, isGuest: false });
    renderPage();
    expect(screen.getByTestId('parking-waiting-location')).toBeInTheDocument();
    await waitFor(() => expect(locationAsked).toBe(true));
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(screen.queryByTestId('map-canvas')).not.toBeInTheDocument();
    expect(seen.lotNearby).toEqual([]);

    openGate();
    expect(await screen.findByTestId('map-canvas')).toBeInTheDocument();
    await waitFor(() => expect(seen.lotNearby.length).toBeGreaterThan(0));
    // 서울시청(37.5665)으로는 한 번도 묻지 않았다.
    expect(seen.lotNearby.map((u) => u.searchParams.get('lat'))).toEqual(['35.1801']);
  });

  describe('공항 거리 기준(2026-12-27)', () => {
    // 전국 공항을 넉넉히 — 국토 가운데(36.1, 127.8)에서 재면 청주·대구가 김포·인천보다 가깝다.
    const wide: ParkingAirportsResultType = {
      ...airports,
      airports: [
        ...airports.airports,
        { code: 'CJJ', name: '청주국제공항', lat: 36.7166, lng: 127.4991, total: 900, occupied: 100, level: 'free', lots: [{ name: '제1주차장', total: 900, occupied: 100, rate: 0.11, level: 'free', updatedAt: FETCHED, usualOcc: null }] },
        { code: 'TAE', name: '대구국제공항', lat: 35.8941, lng: 128.6589, total: 700, occupied: 300, level: 'free', lots: [{ name: '주차장', total: 700, occupied: 300, rate: 0.43, level: 'free', updatedAt: FETCHED, usualOcc: null }] },
        { code: 'PUS', name: '김해국제공항', lat: 35.1795, lng: 128.9382, total: 2000, occupied: 900, level: 'free', lots: [{ name: '국내선', total: 2000, occupied: 900, rate: 0.45, level: 'free', updatedAt: FETCHED, usualOcc: null }] },
      ],
    };
    const vpAt = (lat: number, lng: number, zoom: number) => ({
      centerLat: lat,
      centerLng: lng,
      zoom,
      bbox: { minLng: lng - 0.05, minLat: lat - 0.05, maxLng: lng + 0.05, maxLat: lat + 0.05 },
    });
    // 지도 이동 흉내 — programmatic(flyTo)은 sync 만, 사용자 이동은 changeEnd 까지 올린다(MapCanvas 와 같은 순서).
    const moveMap = (lat: number, lng: number, zoom: number, user = true) =>
      act(() => {
        const map = seenMapCallbacks.at(-1);
        map?.onViewportSync?.(vpAt(lat, lng, zoom));
        if (user) map?.onViewportChangeEnd?.(vpAt(lat, lng, zoom));
      });
    // 뷰포트 디바운스(250ms)가 지나도록.
    const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 350)));
    const airportNames = (): string[] =>
      within(screen.getByTestId('parking-airport-list'))
        .getAllByRole('button')
        .map((b) => b.querySelector('.font-medium')?.textContent ?? '');

    beforeEach(() => {
      server.use(
        http.get('/api/v1/parking/airports', () => HttpResponse.json(wide)),
        http.get('/api/v1/parking/lots/points', () =>
          HttpResponse.json({ mode: 'points', items: [], cells: [], total: 0, truncated: false, minPointZoom: 13, fetchedAt: FETCHED }),
        ),
      );
    });

    it('탭을 바꾸기 직전 지도 중심(서울) 기준 — 지도가 국토 가운데로 가도, 공항 탭에서 지도를 움직여도 순서 그대로', async () => {
      renderPage();
      await within(await screen.findByTestId('parking-lot-list')).findByText('세종로 공영주차장(시)');
      // 사용자가 강남 쪽을 보고 있다가 공항 탭으로.
      moveMap(37.5172, 127.0473, 15);
      fireEvent.click(within(screen.getByTestId('parking-tabs')).getByRole('tab', { name: '공항' }));
      // 탭 전환이 지도를 국토 가운데로 옮긴다(프로그램 이동).
      moveMap(36.1, 127.8, 7, false);
      await settle();
      const list = await screen.findByTestId('parking-airport-list');
      await within(list).findByText('김포국제공항');
      const before = airportNames();
      expect(before.slice(0, 3)).toEqual(['김포국제공항', '인천국제공항', '청주국제공항']);
      expect(screen.getByTestId('parking-airport-base')).toHaveTextContent('앞서 보던 곳 기준 거리');

      // 공항 탭에서 제주 쪽으로 지도를 옮겨도 목록 순서는 그대로.
      moveMap(33.5, 126.5, 10);
      await settle();
      expect(airportNames()).toEqual(before);
    });

    it('저장한 내 위치가 있으면 그곳(부산) 기준 — 김해·대구가 먼저', async () => {
      useAirLocationStore.getState().setLocation({ lat: 35.1796, lng: 129.0756, label: '부산', source: 'place' });
      renderPage('/parking?t=airport');
      const list = await screen.findByTestId('parking-airport-list');
      await within(list).findByText('김해국제공항');
      expect(airportNames().slice(0, 2)).toEqual(['김해국제공항', '대구국제공항']);
      expect(screen.getByTestId('parking-airport-base')).toHaveTextContent('내 위치(부산) 기준 거리');
    });

    it('이번에 받은 내 위치(GPS)가 저장 위치보다 먼저 — 대구에서 내 위치를 누르면 대구 공항이 맨 위', async () => {
      useAirLocationStore.getState().setLocation({ lat: 35.1796, lng: 129.0756, label: '부산', source: 'place' });
      const original = navigator.geolocation;
      Object.defineProperty(navigator, 'geolocation', {
        configurable: true,
        value: { getCurrentPosition: (ok: PositionCallback) => ok({ coords: { latitude: 35.8714, longitude: 128.6014 } } as GeolocationPosition) },
      });
      try {
        renderPage('/parking?t=airport');
        const list = await screen.findByTestId('parking-airport-list');
        await within(list).findByText('김해국제공항');
        expect(airportNames()[0]).toBe('김해국제공항');
        fireEvent.click(screen.getByRole('button', { name: '내 위치' }));
        await waitFor(() => expect(screen.getByTestId('parking-airport-base')).toHaveTextContent('현재 위치 기준 거리'));
        expect(airportNames()[0]).toBe('대구국제공항');
      } finally {
        Object.defineProperty(navigator, 'geolocation', { configurable: true, value: original });
      }
    });

    it('저장 위치도 지도 이동도 없이 공항 탭으로 바로 들어오면 처음 연 지도 중심(서울시청) 기준', async () => {
      renderPage('/parking?t=airport');
      const list = await screen.findByTestId('parking-airport-list');
      await within(list).findByText('김포국제공항');
      expect(airportNames().slice(0, 2)).toEqual(['김포국제공항', '인천국제공항']);
      expect(screen.getByTestId('parking-airport-base')).toHaveTextContent('서울시청 기준 거리');
    });
  });

  it('로그인 사용자라도 URL 에 좌표가 있으면 저장 위치를 기다리지 않는다', async () => {
    // 응답하지 않는 저장 위치 조회 — 기다렸다면 지도가 뜨지 않는다.
    server.use(http.get('/api/v1/air/location', () => new Promise<never>(() => {})));
    useAuthStore.setState({ token: 't', user: null, isGuest: false });
    renderPage('/parking?ll=37.50000,127.03000&z=15');
    expect(await screen.findByTestId('map-canvas')).toBeInTheDocument();
    await waitFor(() => expect(seen.lotNearby.length).toBeGreaterThan(0));
    expect(seen.lotNearby[0]!.searchParams.get('lat')).toBe('37.5');
  });

  // 2026-12-27 — 내 위치를 못 받으면 '내 위치' 단추 안내에서 저장한 내 위치로 갈 수 있다(지역 이동과 같은 길: 지도 이동 + ll·z).
  it('위치 거부 → 첫 클릭에 안내, "저장한 내 위치(부산)로 가기" → 지도가 그리로·주소 ll/z', async () => {
    useAirLocationStore.getState().setLocation({ lat: 35.1796, lng: 129.0756, label: '부산', source: 'place' });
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
      seenFlyTo.length = 0;
      fireEvent.click(within(guide).getByRole('button', { name: '저장한 내 위치(부산)로 가기' }));
      expect(seenFlyTo.at(-1)?.slice(0, 3)).toEqual([35.1796, 129.0756, 15]);
      await waitFor(() => expect(screen.getByTestId('location-search')).toHaveTextContent('ll=35.17960%2C129.07560'));
      expect(screen.getByTestId('location-search')).toHaveTextContent('z=15');
      expect(screen.queryByTestId('my-location-guide')).toBeNull();
    } finally {
      Object.defineProperty(navigator, 'geolocation', { configurable: true, value: original });
    }
  });
});
