import { forwardRef, useImperativeHandle, useMemo, useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Outlet, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { http, HttpResponse } from 'msw';
import type {
  BusArrivalsResultType,
  BusNearbyResultType,
  BusPositionsResultType,
  BusRouteDetailResultType,
  BusStationSearchResultType,
} from '@repo/api-contract';
import { useAirLocationStore, useAuthStore, useBusFavoriteStore, useSubwayFavoriteStore } from '@repo/shared';
import { saveTransitViewport } from '~/components/transit/transitMapViewport';
import { server } from '~/test/msw';
import { useTransitFavExpandStore } from '~/stores/transitFavExpandStore';
import { BusPage } from './BusPage';

// 버스 페이지 — 지도(OL)는 목으로 바꾸고 레이아웃·지도 입력 계약을 본다:
//  ① 지도·패널을 한 벌만 마운트(데스크톱/모바일을 CSS 숨김으로 두 벌 두던 것을 JS 분기로)
//  ② 주변 모드에서 페이지가 리렌더돼도(도착 폴링) 마커 배열 참조가 유지되고 fitToMarkers 가 재발화하지 않는다
//  ③ 모바일 — 정류장 선택 중에는 숨은 목록 시트에 즐겨찾기 섹션을 두지 않는다(미리보기 폴링 중단)
//  ④ 도착 행 — 짧은 번호·방면·'다음 버스 따라가기'(누를 때만 위치 조회, 그 차량 따라가기·못 찾으면 한 줄)
// MapCanvas 목은 받은 markers 참조·따라가는 차량 id 와 imperative 호출(fit/fly)을 기록한다.

const mapSpy = vi.hoisted(() => ({
  fitToMarkers: vi.fn(),
  flyTo: vi.fn(),
  flyToZoomIn: vi.fn(),
  fitToCoords: vi.fn(),
  // 렌더마다 받은 markers 배열(참조 비교용).
  markers: [] as unknown[][],
  // 렌더마다 받은 followVehicleId(따라가는 차량 — 'veh-<vehId>').
  follow: [] as (string | null | undefined)[],
}));

vi.mock('~/components/restaurant/MapCanvas', () => ({
  MapCanvas: forwardRef(function MockMapCanvas(props: { markers: unknown[]; followVehicleId?: string | null }, ref) {
    useImperativeHandle(ref, () => ({
      flyTo: mapSpy.flyTo,
      flyToZoomIn: mapSpy.flyToZoomIn,
      fitToMarkers: mapSpy.fitToMarkers,
      fitToCoords: mapSpy.fitToCoords,
    }));
    mapSpy.markers.push(props.markers);
    mapSpy.follow.push(props.followVehicleId);
    return <div data-testid="map-canvas" />;
  }),
}));

const FETCHED_AT = '2026-10-05T00:00:00.000Z';
const S1 = { stId: '100000001', arsId: '01001', name: '시청앞', lat: 37.5665, lng: 126.978 };
const S2 = { stId: '100000002', arsId: '01002', name: '덕수궁', lat: 37.5658, lng: 126.9752 };

const arrivalsBody = (arsId: string, routeName: string): BusArrivalsResultType => ({
  arsId,
  items: [
    {
      busRouteId: '100100001',
      routeName,
      routeAbbr: routeName,
      direction: null,
      routeType: null,
      staOrd: 12,
      first: { vehId: '111', message: '3분후[2번째 전]' },
      second: null,
    },
  ],
  fetchedAt: FETCHED_AT,
  stale: false,
});

const seen = { search: [] as string[], searchUrls: [] as URL[], arrivals: [] as string[], byId: [] as string[] };
const useHandlers = () =>
  server.use(
    http.get('/api/v1/settings/map/public', () => HttpResponse.json({ provider: 'vworld', apiKey: 'test-key' })),
    http.get('/api/v1/bus/stations/search', ({ request }) => {
      const url = new URL(request.url);
      seen.search.push(url.searchParams.get('q') ?? '');
      seen.searchUrls.push(url);
      const body: BusStationSearchResultType = { items: [S1, S2], total: 2, fetchedAt: FETCHED_AT, source: 'cache' };
      return HttpResponse.json(body);
    }),
    // 정류장 한 곳(stId) — 서버 정류소 자료. S1·S2 만 있고 나머지는 404.
    http.get('/api/v1/bus/stations/by-id/:stId', ({ params }) => {
      const id = String(params.stId);
      seen.byId.push(id);
      const hit = [S1, S2].find((s) => s.stId === id);
      return hit
        ? HttpResponse.json(hit)
        : HttpResponse.json({ statusCode: 404, error: 'Not Found', message: '정류장 정보를 찾을 수 없습니다.' }, { status: 404 });
    }),
    http.get('/api/v1/bus/stations/nearby', () => {
      const body: BusNearbyResultType = {
        items: [
          { ...S1, dist: 40 },
          { ...S2, dist: 210 },
        ],
        total: 2,
        fetchedAt: FETCHED_AT,
        source: 'db',
      };
      return HttpResponse.json(body);
    }),
    http.get('/api/v1/bus/stations/:arsId/arrivals', ({ params }) => {
      seen.arrivals.push(String(params.arsId));
      return HttpResponse.json(arrivalsBody(String(params.arsId), '141'));
    }),
    // 상대 도메인(지하철) — 검색 크로스 섹션·주변 겸표시. 결과 없음으로 둔다.
    http.get('/api/v1/subway/stations/search', () => HttpResponse.json({ items: [], total: 0, fetchedAt: FETCHED_AT, source: 'db' })),
    http.get('/api/v1/subway/stations/nearby', () => HttpResponse.json({ items: [], total: 0, fetchedAt: FETCHED_AT, source: 'db' })),
  );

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

const renderPage = (initialUrl: string) => {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[initialUrl]}>
        <Routes>
          <Route element={<LayoutStub />}>
            <Route path="/bus" element={<BusPage />} />
          </Route>
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return queryClient;
};

// 위치 실패 흉내(2026-12-27) — 보안 연결이라 Geolocation 을 부르되 그 실패 코드(1 거부·2 못 찾음·3 시간 초과)로 바로 돌려준다.
const failGeolocation = (code: 1 | 2 | 3) => {
  Object.defineProperty(window, 'isSecureContext', { configurable: true, value: true });
  Object.defineProperty(navigator, 'geolocation', {
    configurable: true,
    value: {
      getCurrentPosition: (_ok: unknown, onError: (e: GeolocationPositionError) => void) =>
        onError({ code, message: '', PERMISSION_DENIED: 1, POSITION_UNAVAILABLE: 2, TIMEOUT: 3 } as GeolocationPositionError),
    },
  });
};

afterEach(() => {
  delete (navigator as { geolocation?: unknown }).geolocation;
  delete (window as { isSecureContext?: unknown }).isSecureContext;
});

beforeEach(() => {
  window.localStorage.clear();
  useAuthStore.setState({ token: null, user: null, isGuest: false });
  useAirLocationStore.setState({ location: null });
  useBusFavoriteStore.setState({ stations: [], routes: [] });
  useSubwayFavoriteStore.setState({ stations: [], lines: [] });
  useTransitFavExpandStore.setState({ expandedKey: null });
  seen.search = [];
  seen.searchUrls = [];
  seen.arrivals = [];
  seen.byId = [];
  mapSpy.fitToMarkers.mockClear();
  mapSpy.flyTo.mockClear();
  mapSpy.flyToZoomIn.mockClear();
  mapSpy.fitToCoords.mockClear();
  mapSpy.markers = [];
  mapSpy.follow = [];
  useHandlers();
});

describe('BusPage (데스크톱 — matchMedia 없음 = xl 이상)', () => {
  it('지도·목록·도착 패널을 한 벌만 마운트한다(시트·subBar 없음)', async () => {
    renderPage(`/bus?q=${encodeURIComponent('시청')}&stId=${S1.stId}`);
    expect(await screen.findByTestId('map-canvas')).toBeInTheDocument();
    // 정류장 선택 → 좌패널이 도착 패널로 전환. 패널도 도착 요청도 하나.
    expect(await screen.findByTestId('bus-arrival-list')).toBeInTheDocument();
    expect(screen.getAllByTestId('map-canvas')).toHaveLength(1);
    expect(screen.getAllByTestId('bus-arrival-list')).toHaveLength(1);
    expect(seen.arrivals).toEqual([S1.arsId]);
    // 모바일 전용 요소는 마운트되지 않는다.
    expect(document.querySelector('[data-sheet-handle]')).toBeNull();
    expect(screen.queryByTestId('bus-list-sheet')).toBeNull();
    // subBar 에는 내용 없는 자리표시만 — 탭·검색행은 본문에 한 벌.
    const subbar = screen.getByTestId('layout-subbar');
    expect(within(subbar).queryByRole('link')).toBeNull();
    expect(within(subbar).queryByRole('searchbox')).toBeNull();
    expect(screen.getAllByRole('link', { name: '버스' })).toHaveLength(1);
  });

  it('검색 결과 목록도 한 벌 — ← 목록 으로 돌아오면 좌패널이 목록으로', async () => {
    renderPage(`/bus?q=${encodeURIComponent('시청')}&stId=${S1.stId}`);
    const panel = await screen.findByTestId('bus-arrival-list');
    expect(panel).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /목록/ }));
    const lists = await screen.findAllByTestId('bus-station-list');
    expect(lists).toHaveLength(1);
    expect(within(lists[0]!).getByText('시청앞')).toBeInTheDocument();
    expect(screen.queryByTestId('bus-arrival-list')).toBeNull();
  });

  it('주변 모드 — 도착정보가 갱신돼 페이지가 리렌더돼도 마커 배열을 다시 만들지 않고 fitToMarkers 도 재발화하지 않는다', async () => {
    const queryClient = renderPage(`/bus?near=37.5665,126.978&stId=${S1.stId}`);
    expect(await screen.findByText('141')).toBeInTheDocument();
    // 주변 결과가 지도에 반영되면 fit 은 한 번(결과 도착).
    await waitFor(() => expect(mapSpy.fitToMarkers).toHaveBeenCalled());
    const fitCalls = mapSpy.fitToMarkers.mock.calls.length;
    const markersBefore = mapSpy.markers.at(-1);
    expect(markersBefore).toHaveLength(3); // 정류장 2 + 기준점

    // 30초 폴링 응답을 흉내 — 도착 데이터만 바뀐다.
    act(() => {
      queryClient.setQueryData(['bus', 'stations', 'arrivals', S1.arsId], arrivalsBody(S1.arsId, '6411'));
    });
    expect(await screen.findByText('6411')).toBeInTheDocument();
    expect(mapSpy.fitToMarkers.mock.calls.length).toBe(fitCalls);
    expect(mapSpy.markers.at(-1)).toBe(markersBefore);
  });

  it('정류장을 골라도(선택만 변경) 마커 배열 참조는 그대로 — 선택 강조는 지도가 따로 칠한다', async () => {
    renderPage(`/bus?q=${encodeURIComponent('시청')}`);
    const list = await screen.findByTestId('bus-station-list');
    await waitFor(() => expect(mapSpy.fitToMarkers).toHaveBeenCalled());
    const fitCalls = mapSpy.fitToMarkers.mock.calls.length;
    const markersBefore = mapSpy.markers.at(-1);
    fireEvent.click(within(list).getByText('시청앞'));
    expect(await screen.findByTestId('bus-arrival-list')).toBeInTheDocument();
    expect(mapSpy.markers.at(-1)).toBe(markersBefore);
    expect(mapSpy.fitToMarkers.mock.calls.length).toBe(fitCalls);
    // 선택 정류장으로는 한 번 이동한다.
    expect(mapSpy.flyTo).toHaveBeenCalledTimes(1);
  });
});

describe('BusPage 검색 — 입력하면 바로·서버 문구·주변 빈 결과(2026-12-27)', () => {
  const searchBox = () => screen.getByRole('searchbox', { name: '정류장 검색' });

  it('입력하면 바로 찾는다 — 입력은 즉시, 요청은 입력이 멈춘 뒤 마지막 값으로 한 번(조합 중 값은 안 보냄)', async () => {
    renderPage('/bus');
    expect(await screen.findByTestId('map-canvas')).toBeInTheDocument();
    fireEvent.change(searchBox(), { target: { value: '시청' } });
    fireEvent.change(searchBox(), { target: { value: '시청앞' } });
    expect(searchBox()).toHaveValue('시청앞');
    // 디바운스 대기 중에도 "검색 결과가 없습니다" 로 바뀌지 않고 로딩 표시가 이어진다.
    expect(screen.getByText('불러오는 중…')).toBeInTheDocument();
    expect(screen.queryByText('검색 결과가 없습니다.')).toBeNull();
    expect(seen.search).toEqual([]);

    const list = await screen.findByTestId('bus-station-list');
    expect(within(list).getByText('시청앞')).toBeInTheDocument();
    expect(seen.search).toEqual(['시청앞']);
  });

  it('검색어 확정(Enter/검색)에만 지하철 크로스를 찾는다 — 타이핑 중엔 지하철 검색 요청이 없다', async () => {
    const subwayQ: string[] = [];
    server.use(
      http.get('/api/v1/subway/stations/search', ({ request }) => {
        subwayQ.push(new URL(request.url).searchParams.get('q') ?? '');
        return HttpResponse.json({ items: [], total: 0, fetchedAt: FETCHED_AT, source: 'db' });
      }),
    );
    renderPage('/bus');
    fireEvent.change(await screen.findByRole('searchbox', { name: '정류장 검색' }), { target: { value: '시청' } });
    await screen.findByTestId('bus-station-list');
    expect(subwayQ).toEqual([]);
    fireEvent.click(screen.getByRole('button', { name: '검색' }));
    await waitFor(() => expect(subwayQ).toEqual(['시청']));
  });

  it('주변 모드에서 이름을 치기 시작하면 그 기준점을 가까운 순 기준(lat·lng)으로 넘긴다', async () => {
    renderPage('/bus?near=37.5665,126.978');
    await screen.findByTestId('bus-station-list');
    fireEvent.change(searchBox(), { target: { value: '시청' } });
    await waitFor(() => expect(seen.search).toEqual(['시청']));
    const url = seen.searchUrls.at(-1)!;
    expect(url.searchParams.get('lat')).toBe('37.5665');
    expect(url.searchParams.get('lng')).toBe('126.978');
    // 이름 검색으로 넘어갔다 — 주변 라벨이 없다.
    expect(screen.queryByText('내 주변')).toBeNull();
  });

  it('서버 자료에서 찾은 결과(db)는 갱신 시각·강제 새로고침이 없고, 서울시 API 로 보탠 결과(cache)엔 있다', async () => {
    renderPage(`/bus?q=${encodeURIComponent('시청')}`);
    await screen.findByTestId('bus-station-list');
    expect(screen.getByRole('button', { name: '강제 새로고침' })).toBeInTheDocument();
    expect(screen.getByText(/갱신/)).toBeInTheDocument();

    server.use(
      http.get('/api/v1/bus/stations/search', () =>
        HttpResponse.json({ items: [S1], total: 1, fetchedAt: FETCHED_AT, source: 'db' } satisfies BusStationSearchResultType),
      ),
    );
    fireEvent.change(searchBox(), { target: { value: '시청앞' } });
    await waitFor(() => expect(screen.getByText(/총 1개/)).toBeInTheDocument());
    expect(screen.queryByRole('button', { name: '강제 새로고침' })).toBeNull();
    expect(screen.queryByText(/갱신/)).toBeNull();
  });

  it("한도 소진(503) — 서버 문구('내일 다시')와 '내 주변으로 찾기'를 보이고, 재시도는 강제 재조회가 아니다", async () => {
    const QUOTA = '서울시 버스 API 일일 호출 한도를 소진해 요청을 처리할 수 없습니다. 내일 다시 시도해주세요.';
    server.use(
      http.get('/api/v1/bus/stations/search', ({ request }) => {
        seen.searchUrls.push(new URL(request.url));
        return HttpResponse.json({ statusCode: 503, error: 'Service Unavailable', message: QUOTA }, { status: 503 });
      }),
    );
    renderPage(`/bus?q=${encodeURIComponent('없는정류장')}`);
    expect(await screen.findByText('정류장을 불러오지 못했습니다.')).toBeInTheDocument();
    expect(screen.getByText(QUOTA)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /내 주변으로 찾기/ })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '재시도' }));
    await waitFor(() => expect(seen.searchUrls).toHaveLength(2));
    expect(seen.searchUrls.every((u) => u.searchParams.get('force') === null)).toBe(true);
  });

  it("주변이 비면 '서울 버스만 지원해요'와 '1km 로 넓히기' — 누르면 반경 1000 으로 다시 찾고, 그래도 없으면 단추가 없다", async () => {
    const radii: (string | null)[] = [];
    server.use(
      http.get('/api/v1/bus/stations/nearby', ({ request }) => {
        radii.push(new URL(request.url).searchParams.get('radius'));
        return HttpResponse.json({ items: [], total: 0, fetchedAt: FETCHED_AT, source: 'db' } satisfies BusNearbyResultType);
      }),
    );
    renderPage('/bus?near=37.2636,127.0286');
    expect(await screen.findByText('반경 500m 안에 버스 정류장이 없어요.')).toBeInTheDocument();
    expect(screen.getByText(/서울 버스만 지원해요/)).toBeInTheDocument();
    expect(radii).toEqual([null]);

    fireEvent.click(screen.getByRole('button', { name: '1km 로 넓히기' }));
    expect(await screen.findByText('반경 1km 안에 버스 정류장이 없어요.')).toBeInTheDocument();
    expect(radii).toEqual([null, '1000']);
    expect(screen.queryByRole('button', { name: /넓히기/ })).toBeNull();
  });

  it("도착정보 한도 소진(503) — '장애·복구되면 자동으로'가 아니라 서버 문구를 보인다", async () => {
    const QUOTA = '서울시 버스 API 일일 호출 한도를 소진해 요청을 처리할 수 없습니다. 내일 다시 시도해주세요.';
    server.use(
      http.get('/api/v1/bus/stations/:arsId/arrivals', () =>
        HttpResponse.json({ statusCode: 503, error: 'Service Unavailable', message: QUOTA }, { status: 503 }),
      ),
    );
    renderPage(`/bus?q=${encodeURIComponent('시청')}&stId=${S1.stId}`);
    expect(await screen.findByText('도착정보를 불러오지 못했습니다.')).toBeInTheDocument();
    expect(screen.getByText(QUOTA)).toBeInTheDocument();
    expect(screen.queryByText(/복구되면 자동으로/)).toBeNull();
  });
});

describe('BusPage 위치를 못 받을 때 — 한 줄 안내·지도 중심·저장한 내 위치, 탭을 바꿔도 내 주변(2026-12-27)', () => {
  let nearbyAt: string[] = [];
  beforeEach(() => {
    nearbyAt = [];
    server.use(
      http.get('/api/v1/bus/stations/nearby', ({ request }) => {
        const url = new URL(request.url);
        nearbyAt.push(`${url.searchParams.get('lat')},${url.searchParams.get('lng')}`);
        const body: BusNearbyResultType = { items: [{ ...S1, dist: 40 }], total: 1, fetchedAt: FETCHED_AT, source: 'db' };
        return HttpResponse.json(body);
      }),
    );
  });

  it('위치 권한이 거부돼도 즐겨찾기는 그대로 — 그 위 한 줄 안내의 지도 중심에서 찾기로 주변 정류장', async () => {
    useBusFavoriteStore.setState({ stations: [S2], routes: [] });
    failGeolocation(1);
    // 지도가 마지막으로 적어 둔 뷰포트(실제로는 지도가 첫 렌더·이동 끝마다 적는다). 모듈 값이라 뒤 시험에도 남지만, 버스
    // 지도는 이 값을 처음 중심으로만 쓴다(지도는 목 — fit 판정과 무관).
    saveTransitViewport({ lat: 37.5, lng: 127.03, zoom: 15 });
    renderPage('/bus');
    fireEvent.click(await screen.findByRole('button', { name: '내 주변 정류장' }));

    const notice = await screen.findByTestId('transit-geo-notice');
    expect(within(notice).getByText(/위치 권한이 꺼져 있어요/)).toBeInTheDocument();
    // 안내가 목록 자리를 차지하지 않는다 — 즐겨찾기가 그 아래 그대로.
    expect(screen.getByRole('heading', { name: '즐겨찾기' })).toBeInTheDocument();
    // 저장한 내 위치가 없으면 그 단추는 없다.
    expect(within(notice).queryByRole('button', { name: /저장한 내 위치/ })).toBeNull();

    fireEvent.click(within(notice).getByRole('button', { name: '지도 중심에서 찾기' }));
    const list = await screen.findByTestId('bus-station-list');
    expect(within(list).getByText('시청앞')).toBeInTheDocument();
    expect(nearbyAt).toEqual(['37.5,127.03']);
    expect(screen.getByText('내 주변')).toBeInTheDocument();
    expect(screen.queryByTestId('transit-geo-notice')).toBeNull();
  });

  it('저장한 내 위치가 있으면 그 자리에서 찾는 단추 — 시간 초과도 같은 한 줄', async () => {
    useAirLocationStore.setState({
      location: { lat: 37.55, lng: 126.92, label: '서교동', source: 'manual', updatedAt: FETCHED_AT },
    });
    failGeolocation(3);
    renderPage('/bus');
    fireEvent.click(await screen.findByRole('button', { name: '내 주변 정류장' }));

    const notice = await screen.findByTestId('transit-geo-notice');
    expect(within(notice).getByText('위치를 찾는 데 시간이 오래 걸렸어요.')).toBeInTheDocument();
    fireEvent.click(within(notice).getByRole('button', { name: '저장한 내 위치(서교동)에서 찾기' }));
    await waitFor(() => expect(nearbyAt).toEqual(['37.55,126.92']));
    expect(await screen.findByTestId('bus-station-list')).toBeInTheDocument();
  });

  it('검색 중에 실패해도 결과는 그대로 위에 한 줄 — 지도 중심에서 찾으면 검색어를 지우고 주변으로', async () => {
    failGeolocation(2);
    saveTransitViewport({ lat: 37.51, lng: 127.02, zoom: 15 });
    renderPage(`/bus?q=${encodeURIComponent('시청')}`);
    await screen.findByTestId('bus-station-list');
    fireEvent.click(screen.getByRole('button', { name: '내 주변 정류장' }));

    const notice = await screen.findByTestId('transit-geo-notice');
    expect(within(notice).getByText('지금 위치를 가져오지 못했어요.')).toBeInTheDocument();
    expect(screen.getByTestId('bus-station-list')).toBeInTheDocument();

    fireEvent.click(within(notice).getByRole('button', { name: '지도 중심에서 찾기' }));
    await waitFor(() => expect(nearbyAt).toEqual(['37.51,127.02']));
    expect(screen.getByRole('searchbox', { name: '정류장 검색' })).toHaveValue('');
  });

  it('탭을 바꿔도 내 주변 — 주변 모드면 지하철 탭 링크가 지금 기준점(near)을 들고 간다', async () => {
    renderPage('/bus?near=37.5665,126.978');
    await screen.findByTestId('bus-station-list');
    expect(screen.getByRole('link', { name: '지하철' })).toHaveAttribute('href', '/subway?near=37.5665,126.978');
    // 지금 탭은 종전대로 처음 화면.
    expect(screen.getByRole('link', { name: '버스' })).toHaveAttribute('href', '/bus');
  });

  it('주변 모드가 아니면 지하철 탭은 그냥 /subway', async () => {
    renderPage(`/bus?q=${encodeURIComponent('시청')}`);
    await screen.findByTestId('bus-station-list');
    expect(screen.getByRole('link', { name: '지하철' })).toHaveAttribute('href', '/subway');
  });
});

describe('BusPage 선택 정류장 되살리기 — 결과·즐겨찾기에 없는 stId(2026-12-27)', () => {
  it('다른 기기에서 연 /bus?stId= — 서버 정류소 자료로 정류장을 찾아 도착 패널을 띄운다', async () => {
    renderPage(`/bus?stId=${S1.stId}`);
    const list = await screen.findByTestId('bus-arrival-list');
    expect(within(list).getByText('141')).toBeInTheDocument();
    expect(screen.getByText('시청앞')).toBeInTheDocument();
    expect(seen.byId).toEqual([S1.stId]);
    expect(seen.arrivals).toEqual([S1.arsId]);
  });

  it('즐겨찾기로 연 정류장의 별을 꺼도 패널이 그대로 — 다시 조회하지 않는다', async () => {
    useBusFavoriteStore.setState({ stations: [S1], routes: [] });
    renderPage(`/bus?stId=${S1.stId}`);
    expect(await screen.findByTestId('bus-arrival-list')).toBeInTheDocument();
    const star = screen.getByRole('button', { name: '시청앞 즐겨찾기' });
    expect(star).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(star);
    await waitFor(() => expect(screen.getByRole('button', { name: '시청앞 즐겨찾기' })).toHaveAttribute('aria-pressed', 'false'));
    expect(screen.getByTestId('bus-arrival-list')).toBeInTheDocument();
    expect(seen.byId).toEqual([]);
  });

  it('서버 자료에도 없는 stId — 기다리게 두지 않고 찾지 못했다고 알린다, ← 목록 으로 돌아간다', async () => {
    renderPage('/bus?stId=999999999');
    expect(await screen.findByText(/이 정류장 정보를 찾지 못했어요/)).toBeInTheDocument();
    expect(seen.arrivals).toEqual([]);
    fireEvent.click(screen.getByRole('button', { name: /목록/ }));
    expect(await screen.findByText(/2자 이상 입력해 검색하세요/)).toBeInTheDocument();
  });
});

describe('BusPage 도착 행 — 짧은 번호·방면·다음 버스 따라가기(2026-12-27)', () => {
  const ROUTE = '200000001';
  const arrivals: BusArrivalsResultType = {
    arsId: S1.arsId,
    items: [
      {
        busRouteId: ROUTE,
        routeName: '5001(예약)용인',
        routeAbbr: '5001예',
        direction: '강남역',
        routeType: '6',
        staOrd: 5,
        first: { vehId: '111', message: '3분후[2번째 전]' },
        second: { vehId: '222', message: '15분후[8번째 전]' },
      },
      {
        busRouteId: '100100002',
        routeName: '6411',
        routeAbbr: '6411',
        direction: null,
        routeType: '4',
        staOrd: 9,
        // 운행 종료 — 따라갈 차량이 없다.
        first: { vehId: null, message: '운행종료' },
        second: null,
      },
    ],
    fetchedAt: FETCHED_AT,
    stale: false,
  };
  const positions = (vehIds: string[]): BusPositionsResultType => ({
    busRouteId: ROUTE,
    items: vehIds.map((vehId, i) => ({ vehId, plainNo: null, lat: 37.5 + i * 0.01, lng: 127.0, sectOrd: 3, stopFlag: '0' })),
    fetchedAt: FETCHED_AT,
    stale: false,
  });
  const detail: BusRouteDetailResultType = {
    busRouteId: ROUTE,
    info: { routeName: '5001예', routeType: '6', stStationName: '용인', edStationName: '강남역', lengthKm: null, termMin: null, firstBusTime: null, lastBusTime: null, corpName: null },
    path: [],
    stations: [],
    fetchedAt: FETCHED_AT,
    source: 'cache',
  };
  let positionCalls: string[] = [];
  const serve = (vehIds: string[]) => {
    positionCalls = [];
    server.use(
      http.get('/api/v1/bus/stations/:arsId/arrivals', () => HttpResponse.json(arrivals)),
      http.get('/api/v1/bus/routes/:id/positions', ({ params }) => {
        positionCalls.push(String(params.id));
        return HttpResponse.json(positions(vehIds));
      }),
      http.get('/api/v1/bus/routes/:id/detail', () => HttpResponse.json(detail)),
    );
  };

  it('행 = 짧은 번호(유형 색) + "○○ 방면", 그 아래 도착 문구 — 따라가기 단추는 첫 도착 차량이 있는 행에만, 누르기 전엔 위치 조회 없음', async () => {
    serve(['111']);
    renderPage(`/bus?q=${encodeURIComponent('시청')}&stId=${S1.stId}`);
    const list = await screen.findByTestId('bus-arrival-list');
    const num = await within(list).findByText('5001예');
    // 긴 원래 이름은 번호에 올리면(title) 보인다.
    expect(num).toHaveAttribute('title', '광역 · 5001(예약)용인');
    expect(within(list).queryByText('5001(예약)용인')).toBeNull();
    expect(within(list).getByText('강남역 방면')).toBeInTheDocument();
    expect(within(list).getByText('3분후[2번째 전]')).toBeInTheDocument();
    expect(within(list).getByText('15분후[8번째 전]')).toBeInTheDocument();
    expect(within(list).getAllByRole('button', { name: '다음 버스 따라가기' })).toHaveLength(1);
    expect(positionCalls).toEqual([]);
  });

  it("'다음 버스 따라가기' → 노선 추적을 켜고(위치 조회 1번) 지도가 그 차량(first.vehId)을 따라간다 — 알약 번호도 짧은 번호", async () => {
    serve(['222', '111']);
    renderPage(`/bus?q=${encodeURIComponent('시청')}&stId=${S1.stId}`);
    const list = await screen.findByTestId('bus-arrival-list');
    fireEvent.click(await within(list).findByRole('button', { name: '다음 버스 따라가기' }));
    await waitFor(() => expect(mapSpy.follow.at(-1)).toBe('veh-111'));
    expect(positionCalls).toEqual([ROUTE]);
    expect(within(list).getByRole('button', { name: /5001예/ })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText('5001예번 따라가는 중')).toBeInTheDocument();
    expect(screen.queryByText(/지도에서 이 버스를 찾지 못했어요/)).toBeNull();
  });

  it('누른 뒤 받은 위치 응답에 그 차량이 없으면 따라가지 않고 그 행 아래 한 줄로 알린다', async () => {
    serve(['333']);
    renderPage(`/bus?q=${encodeURIComponent('시청')}&stId=${S1.stId}`);
    const list = await screen.findByTestId('bus-arrival-list');
    fireEvent.click(await within(list).findByRole('button', { name: '다음 버스 따라가기' }));
    expect(await within(list).findByText(/지도에서 이 버스를 찾지 못했어요/)).toBeInTheDocument();
    expect(positionCalls).toEqual([ROUTE]);
    expect(mapSpy.follow.some((id) => id)).toBe(false);
  });
});

describe('BusPage (모바일 시트)', () => {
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

  it('지도는 한 벌, 탭·검색행은 subBar, 목록은 시트 — 정류장을 고르면 상세 시트에 도착 패널 하나', async () => {
    renderPage(`/bus?q=${encodeURIComponent('시청')}`);
    expect(await screen.findByTestId('map-canvas')).toBeInTheDocument();
    const subbar = screen.getByTestId('layout-subbar');
    expect(within(subbar).getByRole('link', { name: '버스' })).toBeInTheDocument();
    expect(within(subbar).getByRole('searchbox', { name: '정류장 검색' })).toBeInTheDocument();
    const sheet = screen.getByTestId('bus-list-sheet');
    const list = await within(sheet).findByTestId('bus-station-list');
    expect(screen.getAllByTestId('map-canvas')).toHaveLength(1);
    expect(screen.getAllByTestId('bus-station-list')).toHaveLength(1);

    fireEvent.click(within(list).getByText('시청앞'));
    const detail = await screen.findByTestId('bus-detail-sheet');
    expect(await within(detail).findByTestId('bus-arrival-list')).toBeInTheDocument();
    expect(screen.getAllByTestId('bus-arrival-list')).toHaveLength(1);
    expect(seen.arrivals).toEqual([S1.arsId]);
    // 선택 중엔 subBar 의 검색행이 접힌다(탭만).
    expect(within(subbar).queryByRole('searchbox', { name: '정류장 검색' })).toBeNull();
  });

  it('정류장 선택 중에는 숨은 목록 시트에 즐겨찾기 섹션이 없다 — 펼쳐 둔 항목의 도착 미리보기를 조회하지 않고, 목록으로 돌아오면 복원', async () => {
    useBusFavoriteStore.setState({ stations: [S1, S2], routes: [] });
    // S2 미리보기를 펼쳐 둔 채 S1 을 연 상태.
    useTransitFavExpandStore.setState({ expandedKey: `bus-station:${S2.stId}` });
    renderPage(`/bus?stId=${S1.stId}`);
    const detail = await screen.findByTestId('bus-detail-sheet');
    expect(await within(detail).findByTestId('bus-arrival-list')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: '즐겨찾기' })).toBeNull();
    expect(seen.arrivals).not.toContain(S2.arsId);

    fireEvent.click(within(detail).getByRole('button', { name: /목록/ }));
    expect(await screen.findByRole('heading', { name: '즐겨찾기' })).toBeInTheDocument();
    // 펼침 상태는 스토어에 남아 있어 그대로 복원 — 이제 보이는 곳에서 미리보기를 받는다.
    await waitFor(() => expect(seen.arrivals).toContain(S2.arsId));
  });

  it("다른 기기에서 연 /bus?stId= — 상세 시트가 '불러오는 중…'에 멈추지 않고 도착 패널을 띄운다", async () => {
    renderPage(`/bus?stId=${S1.stId}`);
    const detail = await screen.findByTestId('bus-detail-sheet');
    expect(await within(detail).findByTestId('bus-arrival-list')).toBeInTheDocument();
    expect(within(detail).queryByText('정류장 정보를 불러오는 중…')).toBeNull();
    expect(seen.byId).toEqual([S1.stId]);
  });
});
