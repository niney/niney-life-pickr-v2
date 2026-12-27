import { forwardRef, useEffect, useImperativeHandle, useMemo, useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import {
  MemoryRouter,
  Outlet,
  Route,
  Routes,
  useLocation,
  useNavigate,
  type InitialEntry,
} from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { http, HttpResponse } from 'msw';
import { useAuthStore } from '@repo/shared';
import { computeBboxAround, formatBbox } from '@repo/utils';
import { server } from '~/test/msw';
import { RestaurantsV2Page } from './RestaurantsV2Page';

// 맛집 v2 페이지 — 지도(OL)는 목으로 바꾸고 페이지가 지키는 계약을 본다:
//   ① 데스크톱/모바일 중 보이는 쪽 한 벌만 마운트(지도 1장·목록 1벌·검색 헤더 1개)
//   ② 검색어는 디바운스 뒤 1회만 조회
//   ③ 첫 진입은 bbox 가 정해진 뒤 1회만 조회(전역 목록을 받았다 버리지 않는다) — 위치 판정이
//      늦으면 상한(800ms) 뒤 전역 목록으로 폴백, URL 에 bbox 가 있거나 공유 라우트면 즉시
//   ④ 상세 lazy 청크와 무관하게 페이지가 상세·인사이트 조회를 먼저 건다
//   ⑤ 식당을 연달아 골라도(경로가 바뀐 뒤에도) 선택 이동이 동작한다
//   ⑥ 검색어가 있으면 bbox 를 빼고 전체에서(메뉴까지) 찾고 지도를 결과에 맞춘다 — 검색 중에 직접 고른
//      지역으로만 좁히고, 검색어를 바꾸면 다시 전체, 지우면 둘러보던 지역으로
//   ⑦ 상세가 열린 가게는 목록 범위 밖이어도 지도 핀으로 끼우고 지도가 그 가게로 간다 — 상세 주소로 바로 들어오면
//      닫기 전에는 뒤늦은 내 위치로 끌려가지 않고, 닫으면 목록 지역으로 돌아온다
//   ⑧ 가게를 고를 때 목록 조건은 넘기되 tab 은 빼고, 닫기가 몇 칸 뒤로 갈지 기록 state 에 싣는다
//   ⑨ 빈 목록(지역으로 좁힌 것)엔 '전체 지역에서 보기', 조회 실패엔 '다시 시도'
// 상세 라우트는 조회를 하지 않는 스텁 — 상세 탭 자체는 이 테스트의 관심사가 아니다(닫기만 흉내 낸다).

const mapSpy = vi.hoisted(() => ({
  fitToCoords: vi.fn(),
  flyTo: vi.fn(),
  // 사용자가 지도를 옮긴 것처럼 뷰포트를 알린다.
  pan: null as ((viewport: unknown) => void) | null,
  // 지도에 그려진 핀 id — 마지막 렌더 기준.
  markerIds: [] as string[],
}));
vi.mock('~/components/restaurant/MapCanvas', () => ({
  MapCanvas: forwardRef(function MockMapCanvas(
    props: { onViewportChangeEnd?: (viewport: unknown) => void; markers: { id: string }[] },
    ref,
  ) {
    useImperativeHandle(ref, () => ({
      flyTo: mapSpy.flyTo,
      flyToZoomIn: () => {},
      fitToMarkers: () => {},
      fitToCoords: mapSpy.fitToCoords,
    }));
    const { onViewportChangeEnd, markers } = props;
    useEffect(() => {
      mapSpy.pan = onViewportChangeEnd ?? null;
    }, [onViewportChangeEnd]);
    useEffect(() => {
      mapSpy.markerIds = markers.map((m) => m.id);
    }, [markers]);
    return <div data-testid="map-canvas" />;
  }),
}));

const SEARCH_PLACEHOLDER = '식당명, 카테고리, 메뉴로 검색';
const URL_BBOX = '126.90000,37.50000,127.00000,37.60000';
const SEOUL_BBOX = formatBbox(computeBboxAround({ lat: 37.5665, lng: 126.978 }, 1.5));

const listItem = (placeId: string, name: string) => ({
  placeId,
  name,
  category: '한식',
  address: '서울 중구 1',
  roadAddress: '서울 중구 세종대로 1',
  rating: 4.5,
  reviewCount: 10,
  latitude: 37.5665,
  longitude: 126.978,
  thumbnailUrl: null,
  firstCrawledAt: '2026-09-01T00:00:00.000Z',
  totalReviews: 10,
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

const defaultList = () => ({ items: [listItem('P1', '서울집'), listItem('P2', '한강집')], total: 2 });
let listResponse: (url: URL) => { items: ReturnType<typeof listItem>[]; total: number } = defaultList;
// 목록 조회를 실패시킬 횟수(앞에서부터).
let listFailures = 0;

// 목록(서울시청 근처) 밖의 가게 — 랭킹·즐겨찾기에서 상세 주소로 바로 들어오는 경우.
const FAR = { lat: 35.1, lng: 129.0 };

const seen = { list: [] as URL[], detail: [] as string[], insights: [] as string[] };
const useHandlers = () =>
  server.use(
    http.get('/api/v1/settings/map/public', () => HttpResponse.json({ provider: 'vworld', apiKey: 'test-key' })),
    http.get('/api/v1/restaurants/public', ({ request }) => {
      seen.list.push(new URL(request.url));
      if (listFailures > 0) {
        listFailures -= 1;
        return HttpResponse.json({ message: 'boom' }, { status: 500 });
      }
      return HttpResponse.json(listResponse(new URL(request.url)));
    }),
    http.get('/api/v1/restaurants/public/:placeId/insights', ({ params }) => {
      seen.insights.push(String(params.placeId));
      return HttpResponse.json({ analyzedCount: 0 });
    }),
    http.get('/api/v1/restaurants/public/:placeId', ({ params }) => {
      const placeId = String(params.placeId);
      seen.detail.push(placeId);
      // 페이지는 상세 응답으로 지도 핀을 조립한다 — 그때 쓰는 필드만 채운다. FAR 로 시작하는 가게는 목록 밖 좌표.
      const far = placeId.startsWith('FAR');
      return HttpResponse.json({
        ...listItem(placeId, '공유집'),
        ...(far ? { name: '부산집', latitude: FAR.lat, longitude: FAR.lng } : {}),
        imageUrls: [],
        storedReviewCount: { naver: 0, diningcode: 0, tabling: 0, total: 0 },
        reviewsFirstPage: [],
        reviewCounts: { all: 0, positive: 0, negative: 0 },
      });
    }),
  );

// jsdom 에는 geolocation/permissions 가 없다(= useUserLocation 이 곧바로 'unavailable') — 필요한
// 테스트만 심고 끝나면 걷는다.
const stubNavigator = (key: 'geolocation' | 'permissions', value: unknown) => {
  Object.defineProperty(window.navigator, key, { value, configurable: true });
};

const LocationProbe = () => {
  const loc = useLocation();
  return (
    <>
      <div data-testid="location">{`${loc.pathname}${loc.search}`}</div>
      <div data-testid="location-state">{JSON.stringify(loc.state ?? null)}</div>
    </>
  );
};

// 상세 라우트 스텁 — 조회하지 않고, 닫기만 흉내 낸다(목록 주소로 바꿔 쓰기 — 실제 규칙은 RestaurantDetailRoute 테스트).
const DetailStub = () => {
  const navigate = useNavigate();
  const loc = useLocation();
  return (
    <div data-testid="detail-outlet">
      <button
        type="button"
        onClick={() => navigate({ pathname: '/restaurants-v2', search: loc.search }, { replace: true })}
      >
        상세 닫기
      </button>
    </div>
  );
};

// PublicLayout 흉내 — 페이지가 등록한 subBar 를 DOM 에 그려 준다.
const LayoutStub = () => {
  const [subBar, setSubBar] = useState<React.ReactNode>(null);
  const ctx = useMemo(() => ({ setSubBar, headerHeight: 57 }), []);
  return (
    <>
      <div data-testid="layout-subbar">{subBar}</div>
      <Outlet context={ctx} />
    </>
  );
};

const renderPage = (initial: InitialEntry) => {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[initial]}>
        <LocationProbe />
        <Routes>
          <Route element={<LayoutStub />}>
            <Route path="/restaurants-v2" element={<RestaurantsV2Page />}>
              <Route path=":placeId" element={<DetailStub />} />
            </Route>
            <Route path="/r" element={<RestaurantsV2Page />}>
              <Route path=":placeId" element={<DetailStub />} />
            </Route>
          </Route>
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
};

const sleep = (ms: number) =>
  act(async () => {
    await new Promise((r) => setTimeout(r, ms));
  });

const listBboxes = () => seen.list.map((u) => u.searchParams.get('bbox'));

beforeEach(() => {
  window.localStorage.clear();
  useAuthStore.setState({ token: null, user: null, isGuest: false });
  seen.list = [];
  seen.detail = [];
  seen.insights = [];
  listResponse = defaultList;
  listFailures = 0;
  mapSpy.fitToCoords.mockClear();
  mapSpy.flyTo.mockClear();
  mapSpy.markerIds = [];
  useHandlers();
});

afterEach(() => {
  stubNavigator('geolocation', undefined);
  stubNavigator('permissions', undefined);
});

describe('RestaurantsV2Page (데스크톱)', () => {
  it('지도·목록·검색 헤더가 한 벌만 그려지고 subBar·시트는 없다', async () => {
    renderPage(`/restaurants-v2?bbox=${URL_BBOX}`);
    expect(await screen.findAllByTestId('map-canvas')).toHaveLength(1);
    await waitFor(() => expect(screen.getAllByText('서울집')).toHaveLength(1));
    expect(screen.getAllByTestId('public-restaurant-list')).toHaveLength(1);
    expect(screen.getAllByPlaceholderText(SEARCH_PLACEHOLDER)).toHaveLength(1);
    // 모바일 전용 조각은 아예 마운트되지 않는다.
    expect(screen.getByTestId('layout-subbar')).toBeEmptyDOMElement();
    expect(document.querySelector('[data-sheet-handle]')).toBeNull();
  });

  it('URL 에 bbox 가 있으면 기다리지 않고 그 bbox 로 1회만 조회한다(자동 bbox 로 덮어쓰지 않음)', async () => {
    renderPage(`/restaurants-v2?bbox=${URL_BBOX}`);
    await waitFor(() => expect(screen.getAllByText('서울집')).toHaveLength(1));
    await sleep(50);
    expect(listBboxes()).toEqual([URL_BBOX]);
    expect(screen.getByTestId('location')).toHaveTextContent(`/restaurants-v2?bbox=${URL_BBOX}`);
  });

  it('bbox 없이 진입 — 위치가 곧 판정되면(여기선 미지원 → 서울) 전역 조회 없이 bbox 조회 1회뿐', async () => {
    renderPage('/restaurants-v2');
    // 조회 전(게이트 대기·로딩) 동안 목록은 "없음" 이 아니라 로딩으로 보인다.
    expect(screen.queryByText('조건에 맞는 식당이 없습니다.')).toBeNull();
    await waitFor(() => expect(screen.getAllByText('서울집')).toHaveLength(1));
    await sleep(50);
    expect(listBboxes()).toEqual([SEOUL_BBOX]);
  });

  it('위치 판정이 늦으면(권한 프롬프트) 800ms 까지 기다렸다 전역 목록으로 폴백하고, 판정되면 bbox 로 다시 조회한다', async () => {
    let resolvePosition: ((pos: unknown) => void) | null = null;
    stubNavigator('geolocation', {
      getCurrentPosition: (ok: (pos: unknown) => void) => {
        resolvePosition = ok;
      },
    });
    renderPage('/restaurants-v2');

    await sleep(300);
    // 상한 전 — 아직 조회하지 않았고 목록은 로딩 표시.
    expect(seen.list).toHaveLength(0);
    expect(screen.queryByText('조건에 맞는 식당이 없습니다.')).toBeNull();
    expect(screen.getByText(/불러오는 중/)).toBeInTheDocument();

    // 상한 뒤 — bbox 없는 전역 목록.
    await waitFor(() => expect(seen.list).toHaveLength(1), { timeout: 2000 });
    expect(listBboxes()).toEqual([null]);
    await waitFor(() => expect(screen.getAllByText('서울집')).toHaveLength(1));

    // 뒤늦게 위치 허용 — 그 좌표의 bbox 로 다시 조회.
    const coords = { lat: 37.5, lng: 127.0 };
    await act(async () => {
      resolvePosition?.({ coords: { latitude: coords.lat, longitude: coords.lng } });
    });
    const expected = formatBbox(computeBboxAround(coords, 1.5));
    await waitFor(() => expect(listBboxes()).toEqual([null, expected]));
  });

  it('검색어는 디바운스 — 빠르게 이어 친 중간 글자로는 조회하지 않는다', async () => {
    renderPage(`/restaurants-v2?bbox=${URL_BBOX}`);
    await waitFor(() => expect(screen.getAllByText('서울집')).toHaveLength(1));
    const input = screen.getByPlaceholderText(SEARCH_PLACEHOLDER);
    fireEvent.change(input, { target: { value: 'a' } });
    fireEvent.change(input, { target: { value: 'ab' } });
    fireEvent.change(input, { target: { value: 'abc' } });
    // 입력(URL)은 즉시 반영.
    expect(screen.getByTestId('location')).toHaveTextContent('q=abc');
    await waitFor(() => expect(seen.list.some((u) => u.searchParams.get('q') === 'abc')).toBe(true));
    expect(seen.list.map((u) => u.searchParams.get('q'))).toEqual([null, 'abc']);
  });

  describe('검색 범위', () => {
    const queries = () =>
      seen.list.map((u) => [u.searchParams.get('q'), u.searchParams.get('bbox'), u.searchParams.get('includeMenus')]);
    const type = (value: string) =>
      fireEvent.change(screen.getByPlaceholderText(SEARCH_PLACEHOLDER), { target: { value } });
    const fitCalls = () => mapSpy.fitToCoords.mock.calls.map((c) => c[0] as { lat: number; lng: number }[]);
    const PANNED = { minLng: 129, minLat: 35, maxLng: 129.1, maxLat: 35.1 };
    const pan = () => act(() => mapSpy.pan?.({ centerLng: 129.05, centerLat: 35.05, zoom: 14, bbox: PANNED }));

    it('검색어가 있으면 지역을 빼고 메뉴까지 전체에서 찾아 지도를 맞추고, 지우면 둘러보던 지역으로 돌아간다', async () => {
      listResponse = (url) =>
        url.searchParams.get('q')
          ? { items: [{ ...listItem('J1', '제주집'), latitude: 33.4, longitude: 126.5 }], total: 1 }
          : defaultList();
      renderPage(`/restaurants-v2?bbox=${URL_BBOX}`);
      expect(await screen.findByText('이 지역 2곳')).toBeInTheDocument();
      expect(mapSpy.fitToCoords).not.toHaveBeenCalled();

      type('냉면');
      expect(await screen.findByText('전체 1곳')).toBeInTheDocument();
      expect(queries()).toEqual([
        [null, URL_BBOX, null],
        ['냉면', null, 'true'],
      ]);
      await waitFor(() => expect(fitCalls()).toEqual([[{ lat: 33.4, lng: 126.5 }]]));
      // 둘러보던 지역은 URL 에 남아 있다.
      expect(screen.getByTestId('location')).toHaveTextContent(`bbox=${encodeURIComponent(URL_BBOX)}`);

      type('');
      expect(await screen.findByText('이 지역 2곳')).toBeInTheDocument();
      await waitFor(() =>
        expect(fitCalls()[1]).toEqual([
          { lat: 37.5, lng: 126.9 },
          { lat: 37.6, lng: 127.0 },
        ]),
      );
      // 결과에는 여백을 두고 맞추고, 지역으로 돌아갈 때는 보던 화면 그대로(여백 없이) 돌아간다.
      expect(mapSpy.fitToCoords.mock.calls.map((c) => c[1])).toEqual([48, 0]);
    });

    it('검색 중에 "이 지역에서 재검색" 을 누르면 그 지역으로 좁히고, 검색어를 바꾸면 다시 전체에서 찾는다', async () => {
      renderPage(`/restaurants-v2?bbox=${URL_BBOX}&q=냉면`);
      expect(await screen.findByText('전체 2곳')).toBeInTheDocument();
      pan();
      fireEvent.click(await screen.findByRole('button', { name: /이 지역에서 재검색/ }));
      expect(await screen.findByText('이 지역 2곳')).toBeInTheDocument();
      type('국밥');
      expect(await screen.findByText('전체 2곳')).toBeInTheDocument();
      await waitFor(() => expect(seen.list).toHaveLength(3));
      expect(queries()).toEqual([
        ['냉면', null, 'true'],
        ['냉면', '129.00000,35.00000,129.10000,35.10000', 'true'],
        ['국밥', null, 'true'],
      ]);
    });

    it('좁힌 검색에서 "전체 영역" 은 좁힌 것만 풀고 둘러보던 지역은 남긴다', async () => {
      renderPage(`/restaurants-v2?bbox=${URL_BBOX}&q=냉면&area=1`);
      expect(await screen.findByText('이 지역 2곳')).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: '전체 영역' }));
      expect(await screen.findByText('전체 2곳')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: '전체 영역' })).toBeNull();
      expect(screen.getByTestId('location')).toHaveTextContent('bbox=');
      expect(screen.getByTestId('location')).not.toHaveTextContent('area=');
    });

    it('옮긴 지도에서 검색하면, 옮긴 영역을 가리키던 "이 지역에서 재검색" 은 사라진다', async () => {
      renderPage(`/restaurants-v2?bbox=${URL_BBOX}`);
      await screen.findByText('이 지역 2곳');
      pan();
      expect(await screen.findByRole('button', { name: /이 지역에서 재검색/ })).toBeInTheDocument();
      type('냉면');
      await waitFor(() => expect(mapSpy.fitToCoords).toHaveBeenCalledTimes(1));
      expect(screen.queryByRole('button', { name: /이 지역에서 재검색/ })).toBeNull();
    });

    it('?q= 로 들어오면 위치를 기다리지 않고 바로 전체에서 1회 조회하고, 늦게 온 위치로 지도를 옮기지 않는다', async () => {
      let resolvePosition: ((pos: unknown) => void) | null = null;
      stubNavigator('geolocation', {
        getCurrentPosition: (ok: (pos: unknown) => void) => {
          resolvePosition = ok;
        },
      });
      renderPage('/restaurants-v2?q=냉면');
      expect(await screen.findByText('전체 2곳', {}, { timeout: 600 })).toBeInTheDocument();
      await waitFor(() => expect(mapSpy.fitToCoords).toHaveBeenCalledTimes(1));
      await act(async () => {
        resolvePosition?.({ coords: { latitude: 37.5, longitude: 127.0 } });
      });
      // 돌아갈 지역으로만 넣어 둔다.
      await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('bbox='));
      await sleep(400);
      expect(queries()).toEqual([['냉면', null, 'true']]);
      expect(mapSpy.flyTo).not.toHaveBeenCalled();
      expect(mapSpy.fitToCoords).toHaveBeenCalledTimes(1);
    });

    it('공백만 넣은 검색어는 검색으로 치지 않는다', async () => {
      renderPage(`/restaurants-v2?bbox=${URL_BBOX}`);
      await screen.findByText('이 지역 2곳');
      type('  ');
      await sleep(400);
      expect(queries()).toEqual([[null, URL_BBOX, null]]);
    });
  });

  it('80곳이 넘으면 "더 보기" 로 이어 받고, 다 받으면 버튼이 사라진다(지도는 다시 맞추지 않는다)', async () => {
    const all = Array.from({ length: 100 }, (_, i) => listItem(`N${i}`, `가게${i}`));
    listResponse = (url) => {
      const offset = Number(url.searchParams.get('offset'));
      return { items: all.slice(offset, offset + Number(url.searchParams.get('limit'))), total: all.length };
    };
    renderPage('/restaurants-v2?q=가게');
    expect(await screen.findByText('전체 100곳')).toBeInTheDocument();
    const cards = () => within(screen.getByTestId('public-restaurant-list')).getAllByRole('listitem').length;
    expect(cards()).toBe(80);
    fireEvent.click(screen.getByRole('button', { name: '더 보기' }));
    await waitFor(() => expect(cards()).toBe(100));
    expect(seen.list.map((u) => u.searchParams.get('offset'))).toEqual(['0', '80']);
    expect(screen.queryByRole('button', { name: '더 보기' })).toBeNull();
    expect(mapSpy.fitToCoords).toHaveBeenCalledTimes(1);
  });

  it('여행자 정렬은 관리자에게만 — 아니면 고를 수 없고, 주소의 sort=tourTravelers 도 최신순으로 조회한다', async () => {
    renderPage(`/restaurants-v2?bbox=${URL_BBOX}&sort=tourTravelers`);
    await screen.findByText('서울집');
    expect(seen.list.at(-1)?.searchParams.get('sort')).toBe('recent');
    const options = Array.from(screen.getByRole('combobox').querySelectorAll('option')).map((o) => o.textContent);
    expect(options).not.toContain('여행자 방문순');
    expect(options).not.toContain('여행자 만족순');
  });

  it('여행자 정렬도 고른 그대로 조회한다(관리자)', async () => {
    useAuthStore.setState({ token: 't', user: { id: 'a1', email: 'a@x.com', role: 'ADMIN', createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z' }, isGuest: false });
    renderPage(`/restaurants-v2?bbox=${URL_BBOX}`);
    await screen.findByText('서울집');
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'tourTravelers' } });
    await waitFor(() => expect(seen.list.at(-1)?.searchParams.get('sort')).toBe('tourTravelers'));
    expect(screen.getByRole('combobox')).toHaveValue('tourTravelers');
  });

  it('식당 선택 → 상세 경로로 이동하고(연달아 골라도 동작), 페이지가 상세·인사이트 조회를 먼저 건다', async () => {
    renderPage(`/restaurants-v2?bbox=${URL_BBOX}`);
    fireEvent.click(await screen.findByText('서울집'));
    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('/restaurants-v2/P1'));
    expect(screen.getAllByTestId('detail-outlet')).toHaveLength(1);
    // 상세 스텁은 조회하지 않는다 — 이 요청들은 페이지(RestaurantDetailWarmup·지도 핀)가 낸 것(같은 캐시라 한 번).
    await waitFor(() => expect(seen.detail).toEqual(['P1']));
    await waitFor(() => expect(seen.insights).toEqual(['P1']));

    // 경로가 바뀐 뒤에도 선택 콜백이 최신 navigate 를 쓴다.
    fireEvent.click(screen.getByText('한강집'));
    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('/restaurants-v2/P2'));
    await waitFor(() => expect(seen.detail).toEqual(['P1', 'P2']));
  });

  describe('가게 고르기의 기록(닫기가 몇 칸 뒤로 갈지)', () => {
    const LIST_SEARCH = `?bbox=${encodeURIComponent(URL_BBOX)}`;
    const navState = () => JSON.parse(screen.getByTestId('location-state').textContent ?? 'null');
    const locationText = () => screen.getByTestId('location').textContent;

    it('목록에서 고르면 목록 조건을 넘기고 1칸, 상세에서 다른 가게를 고르면 한 칸 더', async () => {
      renderPage(`/restaurants-v2?bbox=${URL_BBOX}`);
      fireEvent.click(await screen.findByText('서울집'));
      await waitFor(() => expect(locationText()).toBe(`/restaurants-v2/P1${LIST_SEARCH}`));
      expect(navState()).toEqual({ listDepth: 1, listSearch: LIST_SEARCH });

      fireEvent.click(screen.getByText('한강집'));
      await waitFor(() => expect(locationText()).toBe(`/restaurants-v2/P2${LIST_SEARCH}`));
      expect(navState()).toEqual({ listDepth: 2, listSearch: LIST_SEARCH });
    });

    it('다른 가게로 바꿀 때 직전 가게의 ?tab= 은 넘기지 않는다', async () => {
      renderPage({
        pathname: '/restaurants-v2/P1',
        search: `?bbox=${URL_BBOX}&tab=menu`,
        state: { listDepth: 2, listSearch: LIST_SEARCH },
      });
      fireEvent.click(await screen.findByText('한강집'));
      await waitFor(() => expect(locationText()).toBe(`/restaurants-v2/P2${LIST_SEARCH}`));
      expect(navState()).toEqual({ listDepth: 3, listSearch: LIST_SEARCH });
    });

    it('상세 주소로 바로 들어온 뒤 고른 가게는 밑에 목록 기록이 없어 state 를 싣지 않는다', async () => {
      renderPage(`/restaurants-v2/P1?bbox=${URL_BBOX}`);
      fireEvent.click(await screen.findByText('한강집'));
      await waitFor(() => expect(locationText()).toBe(`/restaurants-v2/P2${LIST_SEARCH}`));
      expect(navState()).toBeNull();
    });
  });

  describe('상세가 열린 가게의 지도 핀', () => {
    it('상세 주소로 바로 들어온 목록 밖 가게 — 핀을 끼우고 지도가 그 가게로 간다', async () => {
      renderPage(`/restaurants-v2/FAR1?bbox=${URL_BBOX}`);
      await waitFor(() =>
        expect(mapSpy.markerIds).toEqual(expect.arrayContaining(['FAR1', 'P1', 'P2'])),
      );
      await waitFor(() => expect(mapSpy.flyTo).toHaveBeenCalledWith(FAR.lat, FAR.lng));
      // 목록 카드에는 끼우지 않는다(지도 핀만).
      expect(screen.queryByText('부산집')).toBeNull();
    });

    it('목록에 이미 있는 가게는 핀을 겹쳐 끼우지 않는다', async () => {
      renderPage(`/restaurants-v2/P1?bbox=${URL_BBOX}`);
      await waitFor(() => expect(seen.detail).toEqual(['P1']));
      await waitFor(() => expect(mapSpy.markerIds).toEqual(['P1', 'P2']));
    });

    it('바로 들어온 상세를 보는 동안엔 뒤늦은 내 위치로 끌려가지 않고, 닫으면 목록 지역(내 주변)으로 돌아온다', async () => {
      let resolvePosition: ((pos: unknown) => void) | null = null;
      stubNavigator('geolocation', {
        getCurrentPosition: (ok: (pos: unknown) => void) => {
          resolvePosition = ok;
        },
      });
      renderPage('/restaurants-v2/FAR1');
      await waitFor(() => expect(mapSpy.flyTo).toHaveBeenCalledWith(FAR.lat, FAR.lng));

      const coords = { lat: 37.5, lng: 127.0 };
      await act(async () => {
        resolvePosition?.({ coords: { latitude: coords.lat, longitude: coords.lng } });
      });
      // 목록 지역은 내 주변으로 정해지지만 지도는 가게에 머문다.
      const expected = formatBbox(computeBboxAround(coords, 1.5));
      await waitFor(() =>
        expect(screen.getByTestId('location')).toHaveTextContent(`bbox=${encodeURIComponent(expected)}`),
      );
      await sleep(50);
      expect(mapSpy.flyTo).toHaveBeenCalledTimes(1);

      fireEvent.click(screen.getByRole('button', { name: '상세 닫기' }));
      await waitFor(() => expect(mapSpy.flyTo).toHaveBeenCalledTimes(2));
      const [lat, lng] = mapSpy.flyTo.mock.calls[1]!;
      expect(lat).toBeCloseTo(coords.lat, 4);
      expect(lng).toBeCloseTo(coords.lng, 4);
    });
  });

  describe('막다른 화면 대신 다음 할 일', () => {
    it('지역으로 좁힌 목록이 비면 "전체 지역에서 보기" — 지역을 풀고 전체에서 다시 찾는다', async () => {
      listResponse = (url) =>
        url.searchParams.get('bbox') ? { items: [], total: 0 } : defaultList();
      renderPage(`/restaurants-v2?bbox=${URL_BBOX}`);
      expect(await screen.findByText('조건에 맞는 식당이 없습니다.')).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: '전체 지역에서 보기' }));
      await waitFor(() => expect(screen.getAllByText('서울집')).toHaveLength(1));
      expect(screen.getByTestId('location')).not.toHaveTextContent('bbox=');
      expect(listBboxes()).toEqual([URL_BBOX, null]);
    });

    it('지역 제한 없이 빈 목록(전체 검색)에는 그 단추가 없다', async () => {
      listResponse = () => ({ items: [], total: 0 });
      renderPage('/restaurants-v2?q=없는집');
      expect(await screen.findByText('조건에 맞는 식당이 없습니다.')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: '전체 지역에서 보기' })).toBeNull();
    });

    it('목록 조회 실패 — "다시 시도"로 다시 받는다', async () => {
      listFailures = 1;
      renderPage(`/restaurants-v2?bbox=${URL_BBOX}`);
      expect(await screen.findByText('결과를 불러오지 못했습니다.')).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: '다시 시도' }));
      await waitFor(() => expect(screen.getAllByText('서울집')).toHaveLength(1));
      expect(seen.list).toHaveLength(2);
    });
  });

  it('공유 라우트(/r/:placeId)는 자동 bbox 없이 즉시 조회하고 목록 패널을 그리지 않는다', async () => {
    renderPage('/r/P9');
    expect(await screen.findAllByTestId('map-canvas')).toHaveLength(1);
    await waitFor(() => expect(seen.list).toHaveLength(1));
    await sleep(50);
    expect(listBboxes()).toEqual([null]);
    expect(screen.getByTestId('location')).toHaveTextContent('/r/P9');
    expect(screen.queryByTestId('public-restaurant-list')).toBeNull();
    expect(screen.queryByPlaceholderText(SEARCH_PLACEHOLDER)).toBeNull();
    expect(screen.getAllByTestId('detail-outlet')).toHaveLength(1);
    await waitFor(() => expect(seen.detail).toContain('P9'));
    // 공유 진입도 예전처럼 목록에 없는 가게를 지도 핀으로 끼운다.
    await waitFor(() => expect(mapSpy.markerIds).toContain('P9'));
  });
});

// useIsDesktopXl 은 matchMedia 가 없으면 데스크톱으로 보므로, 모바일은 matchMedia 를 목으로 바꿔 렌더한다.
describe('RestaurantsV2Page (모바일 시트)', () => {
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

  it('검색 헤더는 상단바 subBar 에, 목록은 시트 안에 — 지도·목록 모두 한 벌', async () => {
    renderPage(`/restaurants-v2?bbox=${URL_BBOX}`);
    expect(await screen.findAllByTestId('map-canvas')).toHaveLength(1);
    const subbar = screen.getByTestId('layout-subbar');
    expect(within(subbar).getByPlaceholderText(SEARCH_PLACEHOLDER)).toBeInTheDocument();
    expect(screen.getAllByPlaceholderText(SEARCH_PLACEHOLDER)).toHaveLength(1);
    expect(document.querySelectorAll('[data-sheet-handle]')).toHaveLength(1);
    await waitFor(() => expect(screen.getAllByText('서울집')).toHaveLength(1));
    expect(screen.getAllByTestId('public-restaurant-list')).toHaveLength(1);
    expect(listBboxes()).toEqual([URL_BBOX]);
  });

  it('식당 선택 → 상세 시트가 따로 뜨고(목록 시트는 남는다) subBar 는 비워진다', async () => {
    renderPage(`/restaurants-v2?bbox=${URL_BBOX}`);
    fireEvent.click(await screen.findByText('서울집'));
    await waitFor(() => expect(screen.getAllByTestId('detail-outlet')).toHaveLength(1));
    expect(screen.getByTestId('location')).toHaveTextContent('/restaurants-v2/P1');
    expect(document.querySelectorAll('[data-sheet-handle]')).toHaveLength(2);
    expect(screen.getByTestId('layout-subbar')).toBeEmptyDOMElement();
    // 지도는 여전히 한 장.
    expect(screen.getAllByTestId('map-canvas')).toHaveLength(1);
  });
});
