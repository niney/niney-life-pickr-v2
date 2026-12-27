import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { http, HttpResponse } from 'msw';
import type { BusArrivalsResultType } from '@repo/api-contract';
import {
  mealTodayTiles,
  setMealDraftPrincipal,
  useAirLocationStore,
  useAuthStore,
  useBusFavoriteStore,
  useMealDraftStore,
  useSubwayFavoriteStore,
} from '@repo/shared';
import { toLocalDateKey } from '@repo/utils';
import { server } from '~/test/msw';
import { mealEntryHandoffOf } from '~/routes/meal/mealEntryStart';
import { useTransitFavExpandStore } from '~/stores/transitFavExpandStore';
import { HomeToday } from './HomeToday';
import { homeMealSlots } from './mealSlotSummary';
import { transitFavHref } from './transitFavHref';

// 홈 '오늘' 묶음(2026-12-27) — 내 위치 날씨·대기 한 줄(저장 위치가 없으면 작은 안내), 즐겨찾는 정류장·역(있을 때만, 펼치기 전엔
// 도착 조회 0회 — 버스 화면에서 펼쳐 둔 항목도 홈에선 접힌 채로), 오늘 식단(로그인했을 때만, 식단 홈과 같은 판정).
// 대중교통·식단 칸은 따로 늦게 받는 조각이라 '없음'을 볼 때는 조각을 다 받은 뒤에 본다(flushLazyRows).

// ── 내 위치(상단바 칩 시험과 같은 모양) ──────────────────────────────────────────
// 지금에서 min 분 전의 KST 시각 — measuredAt(ISO +09:00)·원문 dataTime·기상청 기준(date/time).
const kstAgo = (min: number) => {
  const wall = new Date(Date.now() - min * 60_000 + 9 * 3_600_000).toISOString(); // KST 벽시계를 UTC 표기로
  const ymd = wall.slice(0, 10);
  const hh = wall.slice(11, 13);
  return {
    iso: `${wall.slice(0, 19)}+09:00`,
    dataTime: `${ymd} ${hh}:00`,
    date: ymd.replace(/-/g, ''),
    time: `${hh}00`,
  };
};

const measure = (stationName: string, minAgo: number, grades: { khaiGrade: number | null; pm25Grade: number | null }) => {
  const t = kstAgo(minAgo);
  return {
    stationName, stationCode: null, sidoName: '서울', mangName: '도시대기',
    dataTime: t.dataTime, measuredAt: t.iso,
    so2: 0.002, co: 0.3, o3: 0.02, no2: 0.01, pm10: 19, pm25: 16, pm10Avg24: 32, pm25Avg24: 25,
    khai: grades.khaiGrade === null ? null : 74, khaiGrade: grades.khaiGrade,
    so2Grade: 1, coGrade: 1, o3Grade: 1, no2Grade: 1,
    pm10Grade: 2, pm25Grade: grades.pm25Grade, pm10Grade1h: 1, pm25Grade1h: 2,
    flags: { so2: null, co: null, o3: null, no2: null, pm10: null, pm25: null },
  };
};

const nearby = (m: ReturnType<typeof measure>) => ({
  center: { lat: 37.57, lng: 127.0 },
  items: [
    {
      stationName: m.stationName, addr: `서울 ${m.stationName}`, sidoName: '서울', mangName: '도시대기', year: '1997',
      items: ['PM10', 'PM2.5'], lat: 37.572025, lng: 127.005028, dist: 497, measure: m,
    },
  ],
  total: 1,
  fetchedAt: '2026-08-21T05:00:00.000Z',
  stale: false,
});

const nowcast = (opts: { pop?: number; stale?: boolean; observedMinAgo?: number } = {}) => {
  const ncst = kstAgo(opts.observedMinAgo ?? 40);
  return {
    grid: { nx: 60, ny: 127 },
    ncstBase: { date: ncst.date, time: ncst.time, at: ncst.iso },
    now: { t1h: 27.3, rn1: 0, reh: 73, pty: 0, vec: 187, wsd: 0.8, uuu: 0.1, vvv: 0.8 },
    ultraBase: { date: ncst.date, time: ncst.time, at: ncst.iso },
    hours: [16, 17, 18].map((h) => ({
      fcstDate: '20260821', fcstTime: `${h}00`, at: `2026-08-21T${h}:00:00+09:00`,
      t1h: 27, rn1: { text: '강수없음', value: 0, none: true }, sky: 4, pty: 0, pop: opts.pop ?? 20,
      reh: 70, wsd: 1, vec: 180, uuu: 0, vvv: 1, lgt: 0,
    })),
    ncstFallback: false,
    ultraFallback: false,
    fetchedAt: '2026-08-21T07:05:00.000Z',
    stale: opts.stale ?? false,
  };
};

const SAVED = { lat: 37.57, lng: 127.0, label: '종로구', source: 'station' as const };
const saveGuestLocation = () => useAirLocationStore.getState().setLocation(SAVED);
const HINT = '내 위치를 정하면 날씨·대기를 여기 보여 드려요';

// ── 즐겨찾는 정류장·역 ────────────────────────────────────────────────────────
const S1 = { stId: '100000001', arsId: '01001', name: '시청앞', lat: 37.5665, lng: 126.978 };
const GANGNAM = { stationId: '1002:강남', name: '강남', lat: 37.4979, lng: 127.0276, lines: ['1002'] };
const arrivalsBody = (arsId: string): BusArrivalsResultType => ({
  arsId,
  items: [
    {
      busRouteId: '100100001',
      routeName: '141',
      routeAbbr: '141',
      direction: null,
      routeType: null,
      staOrd: 12,
      first: { vehId: '111', message: '3분후[2번째 전]' },
      second: null,
    },
  ],
  fetchedAt: '2026-10-05T00:00:00.000Z',
  stale: false,
});

// ── 식단 ──────────────────────────────────────────────────────────────────────
const mealEntry = (id: string, date: string, slot: string, name: string, kcal: number) => ({
  id,
  eatenAt: `${date}T03:10:00.000Z`,
  eatenDate: date,
  slot,
  mealType: null,
  placeId: null,
  placeName: null,
  memo: null,
  source: 'manual',
  originRecommendationId: null,
  items: [
    {
      id: `${id}-i1`,
      name,
      foodId: 'f1',
      dishType: 'stew',
      mainIngredient: 'pork',
      cuisine: 'korean',
      portion: null,
      servings: null,
      portionSource: null,
      isMain: true,
      confidence: null,
      recognitionDishId: null,
      selectedCandidateRank: null,
      catalogMatchedBy: 'food_id',
      catalogMatchScore: 1,
      source: 'manual',
      sortOrder: 0,
      kcal,
      proteinG: 20,
      sodiumMg: 800,
      nutritionFrom: null,
      nutritionBasis: 'direct',
    },
  ],
  photos: [],
  recognition: null,
  photoPurgedAt: null,
  createdAt: `${date}T03:10:00.000Z`,
  updatedAt: `${date}T03:10:00.000Z`,
});

const calls = { nowcast: 0, nearby: 0, arrivals: [] as string[], meals: 0 };

// 식단 조회 셋 — 식단 홈과 같은 조회(기록·'안 먹음'·평소 시각). 부른 횟수를 센다.
const useMealHandlers = (
  opts: { entries?: unknown[]; skips?: { date: string; slot: string }[]; presets?: { slot: string; time: string }[] } = {},
) =>
  server.use(
    http.get('/api/v1/meals', () => {
      calls.meals += 1;
      return HttpResponse.json({ items: opts.entries ?? [], nextCursor: null });
    }),
    http.get('/api/v1/meals/skips', () => {
      calls.meals += 1;
      return HttpResponse.json({ skips: opts.skips ?? [] });
    }),
    http.get('/api/v1/meals/time-presets', () => {
      calls.meals += 1;
      return HttpResponse.json({ presets: opts.presets ?? [] });
    }),
  );

// 로그인하면 서버에서 받는 것 — 저장 위치·버스·지하철 즐겨찾기.
const useSignedInHandlers = (location: (typeof SAVED & { updatedAt: string }) | null = null) =>
  server.use(
    http.get('/api/v1/air/location', () => HttpResponse.json({ location })),
    http.get('/api/v1/bus/favorites', () => HttpResponse.json({ stations: [], routes: [] })),
    http.get('/api/v1/subway/favorites', () => HttpResponse.json({ stations: [], lines: [] })),
  );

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

const LocationProbe = () => {
  const loc = useLocation();
  return <output data-testid="location">{`${loc.pathname}${loc.search}`}</output>;
};
const NewEntryProbe = () => (
  <output data-testid="handoff">{JSON.stringify(mealEntryHandoffOf(useLocation().state))}</output>
);

const renderToday = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })}>
      <MemoryRouter initialEntries={['/']}>
        <LocationProbe />
        <Routes>
          <Route path="/" element={<HomeToday />} />
          <Route path="/bus" element={<p>버스 화면</p>} />
          <Route path="/subway" element={<p>지하철 화면</p>} />
          <Route path="/meal/new" element={<NewEntryProbe />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );

// 늦게 받는 두 칸의 조각을 다 받고 그릴 때까지 — 받은 뒤 아무것도 그리지 않는 경우(즐겨찾기 없음·로그인 전)를 보려고.
const flushLazyRows = () =>
  act(async () => {
    await Promise.all([import('./HomeTransitRow'), import('./HomeMealRow')]);
    await new Promise((resolve) => setTimeout(resolve, 0));
  });

beforeEach(() => {
  window.localStorage.clear();
  useAuthStore.setState({ token: null, user: null, isGuest: false });
  useAirLocationStore.setState({ location: null });
  useBusFavoriteStore.setState({ stations: [], routes: [] });
  useSubwayFavoriteStore.setState({ stations: [], lines: [] });
  useTransitFavExpandStore.setState({ expandedKey: null });
  calls.nowcast = 0;
  calls.nearby = 0;
  calls.arrivals = [];
  calls.meals = 0;
  server.use(
    http.get('/api/v1/bus/stations/:arsId/arrivals', ({ params }) => {
      calls.arrivals.push(String(params.arsId));
      return HttpResponse.json(arrivalsBody(String(params.arsId)));
    }),
  );
});

const useLocationHandlers = (body: { nowcast: ReturnType<typeof nowcast>; nearby: ReturnType<typeof nearby> }) =>
  server.use(
    http.get('/api/v1/weather/nowcast', () => {
      calls.nowcast += 1;
      return HttpResponse.json(body.nowcast);
    }),
    http.get('/api/v1/air/stations/nearby', () => {
      calls.nearby += 1;
      return HttpResponse.json(body.nearby);
    }),
  );

describe('HomeToday — 내 위치 날씨·대기', () => {
  it('저장한 내 위치가 없으면 작은 안내 한 줄과 정하기(→ /weather) — 날씨·대기는 조회하지 않는다', async () => {
    useLocationHandlers({ nowcast: nowcast(), nearby: nearby(measure('종로구', 30, { khaiGrade: 2, pm25Grade: 2 })) });
    renderToday();
    expect(screen.getByText(HINT)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '정하기' })).toHaveAttribute('href', '/weather');
    await flushLazyRows();
    expect(calls.nowcast).toBe(0);
    expect(calls.nearby).toBe(0);
    expect(screen.queryByRole('link', { name: '날씨' })).toBeNull();
  });

  it('저장한 내 위치가 있으면 "라벨 기온 상태 · 대기 등급" 한 줄 + 날씨 ›(/weather)·대기 ›(/air)', async () => {
    useLocationHandlers({
      nowcast: nowcast({ pop: 70 }),
      nearby: nearby(measure('종로구', 30, { khaiGrade: 2, pm25Grade: 2 })),
    });
    saveGuestLocation();
    renderToday();
    expect(screen.queryByText(HINT)).toBeNull();
    expect(screen.getByText('종로구')).toBeInTheDocument();
    const weather = await screen.findByTestId('home-today-weather');
    await waitFor(() => expect(weather).toHaveTextContent('27.3°'));
    expect(weather).toHaveTextContent('흐림');
    expect(weather).not.toHaveAttribute('data-stale');
    expect(within(weather).getByRole('img', { name: '강수 예상 (최대 70%)' })).toBeInTheDocument();
    const air = screen.getByTestId('home-today-air');
    await waitFor(() => expect(air).toHaveTextContent('대기 보통'));
    // 통합지수 등급이면 출처를 따로 적지 않는다. 측정소·거리는 툴팁에.
    expect(air).not.toHaveTextContent('기준');
    expect(air).not.toHaveAttribute('data-stale');
    expect(air).toHaveAttribute('title', expect.stringContaining('종로구 측정소'));
    // 저장 위치면 두 화면 모두 그 위치로 연다(/air 는 같은 측정소 고르기) — 주소에 지점을 싣지 않는다.
    expect(screen.getByRole('link', { name: '날씨' })).toHaveAttribute('href', '/weather');
    expect(screen.getByRole('link', { name: '대기' })).toHaveAttribute('href', '/air');
  });

  it("통합지수가 없으면 '(PM2.5 기준)', 90분 넘은 측정·서버 저장본 날씨는 칩처럼 흐리게 + 'n시간 전 측정·관측'", async () => {
    useLocationHandlers({
      nowcast: nowcast({ stale: true, observedMinAgo: 200 }),
      nearby: nearby(measure('종로구', 150, { khaiGrade: null, pm25Grade: 3 })),
    });
    saveGuestLocation();
    renderToday();
    const air = await screen.findByTestId('home-today-air');
    await waitFor(() => expect(air).toHaveTextContent('대기 나쁨(PM2.5 기준)'));
    expect(air).toHaveAttribute('data-stale', 'true');
    expect(air).toHaveTextContent('2시간 전 측정');
    const weather = screen.getByTestId('home-today-weather');
    await waitFor(() => expect(weather).toHaveAttribute('data-stale', 'true'));
    expect(weather).toHaveTextContent('3시간 전 관측');
  });

  it('로그인 사용자의 저장 위치를 서버에서 받는 동안엔 정하기 안내를 띄우지 않는다', async () => {
    signIn();
    useSignedInHandlers({ ...SAVED, updatedAt: '2026-12-27T00:00:00.000Z' });
    useMealHandlers();
    useLocationHandlers({ nowcast: nowcast(), nearby: nearby(measure('종로구', 30, { khaiGrade: 1, pm25Grade: 1 })) });
    renderToday();
    expect(screen.getByText('내 위치 불러오는 중')).toBeInTheDocument();
    expect(screen.queryByText(HINT)).toBeNull();
    expect(await screen.findByText('종로구')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByTestId('home-today-air')).toHaveTextContent('대기 좋음'));
    expect(screen.queryByText(HINT)).toBeNull();
  });
});

describe('HomeToday — 즐겨찾는 정류장·역', () => {
  it('없으면 칸이 없다 — 생기면 그 자리에 보인다', async () => {
    renderToday();
    await flushLazyRows();
    expect(screen.queryByRole('heading', { name: '즐겨찾는 정류장·역' })).toBeNull();
    act(() => useBusFavoriteStore.setState({ stations: [S1], routes: [] }));
    expect(await screen.findByRole('heading', { name: '즐겨찾는 정류장·역' })).toBeInTheDocument();
  });

  it('버스·지하철 화면의 즐겨찾기 그대로 — 펼치기 전엔 도착 조회 0회, 버스 화면에서 펼쳐 둔 항목도 홈에선 접힌 채로', async () => {
    useBusFavoriteStore.setState({ stations: [S1], routes: [] });
    // 버스 화면에서 펼쳐 둔 채로 홈에 왔다 — 홈은 그 스토어를 쓰지 않는다.
    useTransitFavExpandStore.setState({ expandedKey: `bus-station:${S1.stId}` });
    renderToday();
    const row = await screen.findByRole('button', { name: /시청앞/, expanded: false });
    await flushLazyRows();
    expect(calls.arrivals).toEqual([]);
    expect(screen.queryByText('3분후[2번째 전]')).toBeNull();

    fireEvent.click(row);
    expect(row).toHaveAttribute('aria-expanded', 'true');
    expect(await screen.findByText('3분후[2번째 전]')).toBeInTheDocument();
    expect(calls.arrivals).toEqual([S1.arsId]);
    // 홈의 펼침은 홈 안에만 — 버스·지하철 화면이 나눠 쓰는 펼침은 그대로다.
    expect(useTransitFavExpandStore.getState().expandedKey).toBe(`bus-station:${S1.stId}`);
  });

  it('↗ 는 그 정류장·역 화면으로 — 버스 /bus?stId=, 지하철 /subway?stn=', async () => {
    useBusFavoriteStore.setState({ stations: [S1], routes: [] });
    useSubwayFavoriteStore.setState({ stations: [GANGNAM], lines: [] });
    const first = renderToday();
    fireEvent.click(await screen.findByRole('button', { name: '시청앞 열기' }));
    expect(await screen.findByText('버스 화면')).toBeInTheDocument();
    expect(screen.getByTestId('location')).toHaveTextContent('/bus?stId=100000001');
    first.unmount();

    renderToday();
    fireEvent.click(await screen.findByRole('button', { name: '강남 열기' }));
    expect(await screen.findByText('지하철 화면')).toBeInTheDocument();
    expect(screen.getByTestId('location')).toHaveTextContent(`/subway?stn=${encodeURIComponent('1002:강남')}`);
    expect(calls.arrivals).toEqual([]);
  });

  it('주소 규칙은 버스·지하철 화면이 서로 넘길 때와 같다', () => {
    expect(transitFavHref({ kind: 'bus-station', stId: '100000001' })).toBe('/bus?stId=100000001');
    expect(transitFavHref({ kind: 'bus-route', stId: '100000001', busRouteId: '100100001' })).toBe(
      '/bus?stId=100000001&routeId=100100001',
    );
    const stn = `/subway?stn=${encodeURIComponent('1002:강남')}`;
    expect(transitFavHref({ kind: 'subway-station', stationId: '1002:강남' })).toBe(stn);
    expect(transitFavHref({ kind: 'subway-line', stationId: '1002:강남' })).toBe(stn);
  });
});

describe('HomeToday — 오늘 식단', () => {
  // 오늘 그 시각 — 빈 끼니가 '기록하기'인지 '—'인지는 평소 시각이 지났는지로 정해서 시계를 정해 둔다(날짜는 오늘 그대로).
  const todayAt = (h: number, m = 0) => {
    const d = new Date();
    d.setHours(h, m, 0, 0);
    return d;
  };

  afterEach(async () => {
    vi.useRealTimers();
    useMealDraftStore.getState().clear();
    await setMealDraftPrincipal(null);
  });

  it('로그인 전엔 식단 칸이 없고 식단을 조회하지 않는다', async () => {
    useMealHandlers();
    renderToday();
    await flushLazyRows();
    expect(screen.queryByText('오늘 식단')).toBeNull();
    expect(calls.meals).toBe(0);
  });

  it("로그인하면 식단 홈과 같은 판정으로 한 줄 — 적은 끼니 ✓ · 평소 시각이 지난 빈 끼니 '기록하기' · 아직 '—', 식단 ›(/meal)", async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: todayAt(13) });
    const today = toLocalDateKey(new Date());
    signIn();
    useSignedInHandlers();
    useMealHandlers({ entries: [mealEntry('e1', today, 'breakfast', '토스트', 320)] });
    renderToday();
    expect(screen.getByText('오늘 식단')).toBeInTheDocument();
    const meals = await screen.findByRole('list', { name: '오늘 끼니' });
    const items = within(meals).getAllByRole('listitem');
    // 아침(적음) · 점심(12:30 지남, 비었음) · 저녁(19:00 전) — 간식은 적지 않아 없다.
    expect(items.map((li) => li.dataset.state)).toEqual(['done', 'due', 'later']);
    expect(items[0]).toHaveTextContent('아침');
    expect(items[2]).toHaveTextContent('저녁');
    expect(meals).not.toHaveTextContent('간식');
    // draft 를 이 계정 것으로 복원하기 전엔 누를 수 없다(식당 상세의 '먹었어요'와 같다).
    expect(within(meals).getByRole('button', { name: '점심 기록하기' })).toBeDisabled();
    expect(screen.getByRole('link', { name: '식단' })).toHaveAttribute('href', '/meal');
  });

  it("'안 먹음'으로 표시한 끼니는 '안 먹음'(다른 날 표시는 보지 않는다), 간식(야식 포함)은 적었을 때만", async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: todayAt(21) });
    const today = toLocalDateKey(new Date());
    signIn();
    useSignedInHandlers();
    useMealHandlers({
      entries: [mealEntry('e1', today, 'lunch', '김치찌개', 450), mealEntry('e2', today, 'late_night', '라면', 500)],
      skips: [
        { date: today, slot: 'breakfast' },
        { date: '2026-01-01', slot: 'dinner' },
      ],
    });
    renderToday();
    const meals = await screen.findByRole('list', { name: '오늘 끼니' });
    const items = within(meals).getAllByRole('listitem');
    expect(items.map((li) => li.dataset.state)).toEqual(['skipped', 'done', 'due', 'done']);
    expect(items[0]).toHaveTextContent('아침 안 먹음');
    expect(within(meals).getByRole('button', { name: '저녁 기록하기' })).toBeInTheDocument();
    expect(items[3]).toHaveTextContent('간식');
  });

  it("'점심 기록하기'는 그 끼니로 새 기록을 연다(식단 셸 밖의 입구)", async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: todayAt(13) });
    signIn();
    await setMealDraftPrincipal('u1');
    useSignedInHandlers();
    useMealHandlers();
    renderToday();
    const record = await screen.findByRole('button', { name: '점심 기록하기' });
    await waitFor(() => expect(record).toBeEnabled());
    fireEvent.click(record);
    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('/meal/new'));
    expect(JSON.parse(screen.getByTestId('handoff').textContent ?? 'null')).toMatchObject({ ask: { slot: 'lunch' } });
  });

  it('빈 끼니가 기록하기인지는 내 평소 시각을 따른다 — 같은 1시라도 점심을 1시 반에 먹는 사람에겐 아직', () => {
    const tiles = mealTodayTiles([], []);
    const one = todayAt(13);
    expect(homeMealSlots(tiles, one, {}).map((s) => s.state)).toEqual(['due', 'due', 'later']);
    expect(homeMealSlots(tiles, one, { lunch: '13:30' }).map((s) => s.state)).toEqual(['due', 'later', 'later']);
  });
});
