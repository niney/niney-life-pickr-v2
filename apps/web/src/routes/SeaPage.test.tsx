import { forwardRef, useImperativeHandle } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { http, HttpResponse } from 'msw';
import type { SeaForecastResultType, SeaSlotType, SeaSpotType, SeaTideResultType } from '@repo/api-contract';
import { useAirLocationStore, useAuthStore } from '@repo/shared';
import { todayKst } from '@repo/utils';
import { server } from '~/test/msw';
import { isSeaAllClosed, rankSeaSpots, seaSlotFor, seaSlotSummary, seaSlotText } from '~/components/sea/seaFormat';
import { SeaPage } from './SeaPage';

// 바다 페이지 스모크 — 지도(OL)는 목. ① 해수욕 기본 탭: 지수 높은 순 목록·요약·범례 ② 행 클릭 → URL sel + 상세
// (선택 슬롯 라벨·이안류·물때) ③ 바다낚시 탭 전환 → activity=fishing 요청·어종 칩 ④ URL d·p 로 날짜·오후 슬롯
// ⑤ 겨울 첫 화면 — 해수욕이 전부 폐장이면 첫 진입만 바다여행 + 안내, ?a=beach 는 해수욕 그대로 ⑥ 폐장·조회 실패·
// 미발표(자료 없음) 구분. 그리고 seaFormat 순수 함수(슬롯 고르기·순위·요약·전부 폐장).

vi.mock('~/components/restaurant/MapCanvas', () => ({
  MapCanvas: forwardRef(function MockMapCanvas(_props, ref) {
    useImperativeHandle(ref, () => ({ flyTo: () => {}, flyToZoomIn: () => {}, fitToMarkers: () => {}, fitToCoords: () => {} }));
    return <div data-testid="map-canvas" />;
  }),
}));

const TODAY = todayKst();
const addDays = (ymd: string, n: number): string => {
  const d = new Date(`${ymd}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const TOMORROW = addDays(TODAY, 1);
const D3 = addDays(TODAY, 3);

const slot = (over: Partial<SeaSlotType>): SeaSlotType => ({
  date: TODAY,
  period: 'am',
  variants: [],
  level: 3,
  label: '보통',
  waveM: null,
  wavePeriodS: null,
  waterTempC: null,
  airTempC: null,
  windMs: null,
  currentMs: null,
  tidePhase: null,
  weather: null,
  openStatus: null,
  timeFrom: null,
  timeTo: null,
  ...over,
});
const both = (date: string, am: Partial<SeaSlotType>, pm: Partial<SeaSlotType>): SeaSlotType[] => [
  slot({ date, period: 'am', ...am }),
  slot({ date, period: 'pm', ...pm }),
];

const daecheon: SeaSpotType = {
  id: '대천해수욕장',
  name: '대천해수욕장',
  lat: 36.30555,
  lng: 126.51601,
  slots: [
    ...both(TODAY, { level: 3, label: '보통', waveM: 0.5, waterTempC: 22.9, openStatus: '폐장' }, { level: 4, label: '좋음', waveM: 0.3 }),
    ...both(TOMORROW, { level: 2, label: '나쁨' }, { level: 1, label: '매우나쁨' }),
    // D+3 이후는 원문 '일'(하루 한 번) — period null.
    slot({ date: D3, period: null, level: 4, label: '좋음', waveM: 0.3 }),
  ],
  rip: { code: 'DAECHON', level: 1, label: '관심', observedAt: `${TODAY} 11:55`, waveM: 0.1 },
};
const haeundae: SeaSpotType = {
  id: '해운대해수욕장',
  name: '해운대해수욕장',
  lat: 35.1586,
  lng: 129.1603,
  slots: [...both(TODAY, { level: 5, label: '매우좋음', waveM: 0.2, waterTempC: 24.1, windMs: 2.5 }, { level: 2, label: '나쁨' }), ...both(TOMORROW, {}, {})],
  rip: null,
};
const beach: SeaForecastResultType = {
  activity: 'beach',
  dates: [TODAY, TOMORROW, D3],
  spots: [daecheon, haeundae],
  fetchedAt: `${TODAY}T03:00:00.000Z`,
  stale: false,
};
const fishing: SeaForecastResultType = {
  activity: 'fishing',
  dates: [TODAY],
  spots: [
    {
      id: '가거도',
      name: '가거도',
      lat: 34.07,
      lng: 125.08,
      slots: both(
        TODAY,
        {
          level: 5,
          label: '매우좋음',
          tidePhase: '중조기',
          variants: [
            { name: '감성돔', level: 3, label: '보통' },
            { name: '농어', level: 5, label: '매우좋음' },
          ],
        },
        { level: 4, label: '좋음', variants: [{ name: '감성돔', level: 4, label: '좋음' }] },
      ),
      rip: null,
    },
  ],
  fetchedAt: `${TODAY}T03:00:00.000Z`,
  stale: false,
};
// 겨울 해수욕 — 운영 응답(2026-12-27)처럼 모든 칸이 지수 없음 + '폐장'.
const closedSlots = (date: string): SeaSlotType[] => both(date, { level: null, label: null, waveM: 0.1, openStatus: '폐장' }, { level: null, label: null, openStatus: '폐장' });
const winterBeach: SeaForecastResultType = {
  ...beach,
  spots: [
    { ...daecheon, slots: [...closedSlots(TODAY), ...closedSlots(TOMORROW)], rip: null },
    { ...haeundae, slots: [...closedSlots(TODAY), ...closedSlots(TOMORROW)] },
  ],
};
const seaTrip: SeaForecastResultType = {
  activity: 'seaTrip',
  dates: [TODAY, TOMORROW],
  spots: [
    { id: '태안', name: '태안', lat: 36.75, lng: 126.3, slots: both(TODAY, { level: 3, label: '보통', tidePhase: '조금' }, { level: 4, label: '좋음' }), rip: null },
    { id: '남해', name: '남해', lat: 34.8, lng: 127.9, slots: both(TODAY, { level: 5, label: '매우좋음' }, { level: 2, label: '나쁨' }), rip: null },
  ],
  fetchedAt: `${TODAY}T03:00:00.000Z`,
  stale: false,
};

const tide: SeaTideResultType = {
  station: { code: 'SO_1261', name: '무창포항', lat: 36.25, lng: 126.53, distM: 6372 },
  date: TODAY,
  extremes: [
    { time: '02:33', kind: 'high', levelCm: 636 },
    { time: '09:08', kind: 'low', levelCm: 131 },
  ],
  fetchedAt: `${TODAY}T03:00:00.000Z`,
  stale: false,
};

let requested: string[] = [];
beforeEach(() => {
  requested = [];
  // 저장한 내 위치는 게스트 store(로그인 아님 — 서버 조회 없음). 테스트마다 비운다.
  useAuthStore.setState({ token: null, user: null, isGuest: false });
  useAirLocationStore.setState({ location: null });
  server.use(
    http.get('/api/v1/settings/map/public', () => HttpResponse.json({ provider: 'vworld', apiKey: 'test-key' })),
    http.get('/api/v1/sea/forecast', ({ request }) => {
      const a = new URL(request.url).searchParams.get('activity') ?? '';
      requested.push(a);
      return HttpResponse.json(a === 'fishing' ? fishing : beach);
    }),
    http.get('/api/v1/sea/tide', () => HttpResponse.json(tide)),
  );
});

const LocationProbe = () => <div data-testid="location-search">{useLocation().search}</div>;
const renderPage = (url = '/sea?p=am') => {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[url]}>
        <LocationProbe />
        <Routes>
          <Route path="/sea" element={<SeaPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
};
const rows = (): string[] =>
  within(screen.getByTestId('sea-list'))
    .getAllByRole('listitem')
    .map((li) => li.textContent?.replace(/\s+/g, ' ').trim() ?? '');

describe('SeaPage', () => {
  it('해수욕 기본 — 오전 지수 높은 순 목록·요약·범례', async () => {
    renderPage();
    expect(screen.getByRole('tab', { name: '해수욕' })).toHaveAttribute('aria-selected', 'true');
    await waitFor(() => expect(rows()).toHaveLength(2));
    expect(rows()[0]).toContain('해운대해수욕장매우좋음');
    expect(rows()[0]).toContain('파고 0.2m · 수온 24.1℃ · 바람 2.5m/s');
    expect(rows()[1]).toContain('대천해수욕장보통');
    expect(rows()[1]).toContain('폐장');
    expect(screen.getByRole('button', { name: '오늘' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('sea-footer')).toHaveTextContent('국립해양조사원');
    expect(requested).toEqual(['beach']);
  });

  it('행 클릭 → URL sel + 상세(선택 슬롯·이안류·물때), 목록으로', async () => {
    renderPage();
    await waitFor(() => expect(rows()).toHaveLength(2));
    fireEvent.click(within(screen.getByTestId('sea-list')).getByText('대천해수욕장'));
    const detail = await screen.findByTestId('sea-detail');
    expect(screen.getByTestId('location-search')).toHaveTextContent('sel=%EB%8C%80%EC%B2%9C');
    // 이름 아래 '이 바다 날씨'(2026-12-27) — 지점 좌표의 날씨 화면으로, 제목은 지점 이름(n).
    expect(within(detail).getByRole('link', { name: /이 바다 날씨/ })).toHaveAttribute(
      'href',
      `/weather?ll=36.30555,126.51601&n=${encodeURIComponent('대천해수욕장')}`,
    );
    expect(within(detail).getByTestId('sea-detail-slot')).toHaveTextContent('보통');
    expect(within(detail).getByTestId('sea-detail-rip')).toHaveTextContent('이안류관심11:55 관측');
    const tideEl = within(detail).getByTestId('sea-detail-tide');
    await waitFor(() => expect(tideEl).toHaveTextContent('무창포항 기준(6.4km)'));
    expect(tideEl).toHaveTextContent('만조02:33636cm');
    expect(tideEl).toHaveTextContent('간조09:08131cm');
    // 7일 띠 — 내일 오후 칸을 누르면 URL d·p 가 바뀌고 선택 슬롯이 매우나쁨.
    fireEvent.click(within(detail).getByRole('button', { name: new RegExp(`오후 매우나쁨`) }));
    await waitFor(() => expect(within(screen.getByTestId('sea-detail')).getByTestId('sea-detail-slot')).toHaveTextContent('매우나쁨'));
    expect(screen.getByTestId('location-search')).toHaveTextContent(`d=${TOMORROW}`);
    // 하루 예보(D+3)는 한 칸 — 누르면 선택 슬롯 제목이 '하루'.
    fireEvent.click(within(screen.getByTestId('sea-detail')).getByRole('button', { name: / 하루 좋음$/ }));
    await waitFor(() => expect(within(screen.getByTestId('sea-detail')).getByTestId('sea-detail-slot')).toHaveTextContent('하루좋음'));
    fireEvent.click(within(screen.getByTestId('sea-detail')).getByRole('button', { name: /목록/ }));
    expect(await screen.findByTestId('sea-list')).toBeInTheDocument();
  });

  it('바다낚시 탭 — activity=fishing 요청, 상세에 어종별 지수 칩', async () => {
    renderPage();
    await waitFor(() => expect(rows()).toHaveLength(2));
    fireEvent.click(screen.getByRole('tab', { name: '바다낚시' }));
    await waitFor(() => expect(rows()).toHaveLength(1));
    expect(requested).toContain('fishing');
    fireEvent.click(within(screen.getByTestId('sea-list')).getByText('가거도'));
    const chips = within(await screen.findByRole('list', { name: '어종별 지수' })).getAllByRole('listitem').map((li) => li.textContent?.replace(/\s+/g, ' ').trim());
    expect(chips).toEqual(['감성돔 보통', '농어 매우좋음']);
  });

  it('URL d·p — 오후 슬롯으로 순위가 바뀐다', async () => {
    renderPage(`/sea?d=${TODAY}&p=pm`);
    await waitFor(() => expect(rows()).toHaveLength(2));
    expect(rows()[0]).toContain('대천해수욕장좋음');
    expect(screen.getByRole('button', { name: '오후' })).toHaveAttribute('aria-pressed', 'true');
  });

  // 활동별 응답을 바꿔 끼운다(요청한 활동은 requested 에 남긴다).
  const serveForecast = (by: Partial<Record<string, SeaForecastResultType>>) =>
    server.use(
      http.get('/api/v1/sea/forecast', ({ request }) => {
        const a = new URL(request.url).searchParams.get('activity') ?? '';
        requested.push(a);
        const body = by[a];
        return body ? HttpResponse.json(body) : HttpResponse.json({ statusCode: 500, error: 'x', message: 'x' }, { status: 500 });
      }),
    );

  it('겨울 첫 진입 — 해수욕이 전부 폐장이면 주소를 바꾸지 않고 바다여행 지수 + 안내 한 줄', async () => {
    serveForecast({ beach: winterBeach, seaTrip });
    renderPage('/sea?p=am');
    await waitFor(() => expect(rows()).toEqual([expect.stringContaining('남해매우좋음'), expect.stringContaining('태안보통')]));
    expect(screen.getByRole('tab', { name: '바다여행' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByTestId('sea-season-notice')).toHaveTextContent('해수욕장은 모두 폐장이라 바다여행 지수를 먼저 보여 드려요');
    // 렌더 중 판정이라 주소에 ?a= 를 쓰지 않는다.
    expect(screen.getByTestId('location-search').textContent).not.toContain('a=');
    expect(requested).toEqual(['beach', 'seaTrip']);

    // 탭을 직접 누르면 지금처럼 ?a= 가 붙고, 해수욕은 해수욕 그대로(운영 기간이 아니라는 안내).
    fireEvent.click(screen.getByRole('tab', { name: '해수욕' }));
    await waitFor(() => expect(screen.getByTestId('location-search')).toHaveTextContent('a=beach'));
    await waitFor(() => expect(rows()).toHaveLength(2));
    expect(screen.getByTestId('sea-season-notice')).toHaveTextContent('지금은 해수욕장 운영 기간이 아니에요');
  });

  it('?a=beach(직접 고름·공유 링크) — 전부 폐장이어도 해수욕 그대로, 행마다 폐장 배지(자료 없음 아님), 바다여행으로 가는 단추', async () => {
    serveForecast({ beach: winterBeach, seaTrip });
    renderPage('/sea?a=beach&p=am');
    await waitFor(() => expect(rows()).toHaveLength(2));
    expect(screen.getByRole('tab', { name: '해수욕' })).toHaveAttribute('aria-selected', 'true');
    for (const r of rows()) {
      expect(r).toContain('폐장');
      expect(r).not.toContain('자료 없음');
    }
    // 폐장은 요약 끝 글자로 다시 붙이지 않는다(배지 하나).
    expect(rows()[0]!.match(/폐장/g)).toHaveLength(1);
    const notice = screen.getByTestId('sea-season-notice');
    expect(notice).toHaveTextContent('지금은 해수욕장 운영 기간이 아니에요');
    expect(requested).toEqual(['beach']);

    fireEvent.click(within(notice).getByRole('button', { name: '바다여행 지수 보기' }));
    await waitFor(() => expect(screen.getByTestId('location-search')).toHaveTextContent('a=seaTrip'));
    await waitFor(() => expect(rows()[0]).toContain('남해'));
    expect(screen.queryByTestId('sea-season-notice')).not.toBeInTheDocument();
  });

  it('폐장 지점은 지수가 높아도 열린 곳 뒤, 지수가 아직 없는 칸은 "자료 없음"', async () => {
    const mixed: SeaForecastResultType = {
      ...beach,
      spots: [
        // 폐장인데 매우좋음 — 그래도 맨 뒤.
        { ...haeundae, slots: both(TODAY, { level: 5, label: '매우좋음', openStatus: '폐장' }, {}) },
        // 개장했지만 지수 미발표.
        { ...daecheon, slots: both(TODAY, { level: null, label: null, waveM: 0.4, openStatus: '개장' }, {}) },
        { id: '경포해수욕장', name: '경포해수욕장', lat: 37.8, lng: 128.9, slots: both(TODAY, { level: 2, label: '나쁨', openStatus: '개장' }, {}), rip: null },
      ],
    };
    serveForecast({ beach: mixed });
    renderPage('/sea?a=beach&p=am');
    await waitFor(() => expect(rows()).toHaveLength(3));
    const r = rows();
    expect(r[0]).toContain('경포해수욕장나쁨');
    expect(r[1]).toContain('대천해수욕장자료 없음');
    expect(r[1]).not.toContain('폐장');
    expect(r[2]).toContain('해운대해수욕장매우좋음폐장');
    // 전부 폐장이 아니면 안내도 없다.
    expect(screen.queryByTestId('sea-season-notice')).not.toBeInTheDocument();
  });

  it('조회 실패 — "불러오지 못했어요" + 다시 시도로 다시 받는다(폐장·자료 없음과 다른 상자)', async () => {
    let fail = true;
    server.use(
      http.get('/api/v1/sea/forecast', () =>
        fail ? HttpResponse.json({ statusCode: 502, error: 'Bad Gateway', message: 'upstream' }, { status: 502 }) : HttpResponse.json(beach),
      ),
    );
    renderPage('/sea?a=beach&p=am');
    const box = await screen.findByTestId('sea-error');
    expect(box).toHaveTextContent('바다 예보를 불러오지 못했어요');
    expect(screen.queryByTestId('sea-list')).not.toBeInTheDocument();
    fail = false;
    fireEvent.click(within(box).getByRole('button', { name: /다시 시도/ }));
    await waitFor(() => expect(rows()).toHaveLength(2));
    expect(screen.queryByTestId('sea-error')).not.toBeInTheDocument();
  });

  it('첫 진입에 해수욕 조회가 실패하면 바다여행으로 넘기지 않고 실패 상자를 보인다', async () => {
    serveForecast({ seaTrip });
    renderPage('/sea?p=am');
    expect(await screen.findByTestId('sea-error')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: '해수욕' })).toHaveAttribute('aria-selected', 'true');
    expect(requested).toEqual(['beach']);
  });

  // ── 거리 기준(2026-12-27) — 현재 위치 → 저장한 내 위치 → 없으면 거리 없이 지수 순, 무엇 기준인지·못 받은 사정을 적는다.
  // 같은 지수(좋음) 두 곳 — 이름순이면 가덕도가 앞, 강릉에서 가까운 순이면 낙산이 앞.
  describe('거리 기준', () => {
    const tie = (name: string, lat: number, lng: number): SeaSpotType => ({
      id: name,
      name,
      lat,
      lng,
      slots: both(TODAY, { level: 4, label: '좋음' }, { level: 4, label: '좋음' }),
      rip: null,
    });
    const tieTrip: SeaForecastResultType = { ...seaTrip, dates: [TODAY], spots: [tie('가덕도', 35.05, 128.83), tie('낙산', 38.12, 128.63)] };
    const saveGangneung = () => useAirLocationStore.getState().setLocation({ lat: 37.75, lng: 128.9, label: '강릉', source: 'place' });
    const originalGeo = navigator.geolocation;
    const denyLocation = () =>
      Object.defineProperty(navigator, 'geolocation', {
        configurable: true,
        value: { getCurrentPosition: (_ok: PositionCallback, err: PositionErrorCallback) => err({ code: 1 } as GeolocationPositionError) },
      });
    afterEach(() => {
      Object.defineProperty(navigator, 'geolocation', { configurable: true, value: originalGeo });
    });

    it('저장한 내 위치가 있으면 묻기 전에도 그 기준 거리 — "거리는 내 위치(강릉) 기준", 같은 지수면 가까운 곳 먼저, 상세도 "내 위치(강릉)에서"', async () => {
      serveForecast({ seaTrip: tieTrip });
      saveGangneung();
      renderPage('/sea?a=seaTrip&p=am');
      await waitFor(() => expect(rows()).toHaveLength(2));
      expect(rows()[0]).toContain('낙산');
      expect(rows()[0]).toMatch(/\d+km/);
      expect(screen.getByTestId('sea-distance-basis')).toHaveTextContent('거리는 내 위치(강릉) 기준이에요.');
      expect(screen.getByRole('button', { name: '현재 위치로' })).toBeInTheDocument();
      fireEvent.click(within(screen.getByTestId('sea-list')).getByText('낙산'));
      expect(await screen.findByTestId('sea-detail-distance')).toHaveTextContent(/^내 위치\(강릉\)에서 \d+km$/);
    });

    it('거부 → 저장한 내 위치 기준 그대로 + 권한이 꺼진 사정·푸는 법, 단추는 "위치 다시 찾기"', async () => {
      serveForecast({ seaTrip: tieTrip });
      saveGangneung();
      denyLocation();
      renderPage('/sea?a=seaTrip&p=am');
      await waitFor(() => expect(rows()).toHaveLength(2));
      fireEvent.click(screen.getByRole('button', { name: '현재 위치로' }));
      await waitFor(() =>
        expect(screen.getByTestId('sea-distance-basis')).toHaveTextContent('위치 권한이 꺼져 있어 거리는 내 위치(강릉) 기준이에요.'),
      );
      expect(screen.getByTestId('sea-distance-basis')).toHaveTextContent('주소창 왼쪽 자물쇠(ⓘ) → 위치 → 허용');
      expect(screen.getByRole('button', { name: '위치 다시 찾기' })).toBeInTheDocument();
      expect(rows()[0]).toContain('낙산');
    });

    it('저장 위치 없음 — 묻기 전엔 기준 줄 없이 지금처럼, 거부하면 "거리 없이 지수 순"이라고 밝히고 위치 다시 찾기', async () => {
      serveForecast({ seaTrip: tieTrip });
      denyLocation();
      renderPage('/sea?a=seaTrip&p=am');
      await waitFor(() => expect(rows()).toHaveLength(2));
      expect(screen.queryByTestId('sea-distance-basis')).toBeNull();
      expect(rows()[0]).toContain('가덕도');
      fireEvent.click(screen.getByRole('button', { name: '내 위치로 거리 보기' }));
      await waitFor(() =>
        expect(screen.getByTestId('sea-distance-basis')).toHaveTextContent('위치 권한이 꺼져 있어 거리 없이 지수 순으로 보여요.'),
      );
      expect(screen.getByRole('button', { name: '위치 다시 찾기' })).toBeInTheDocument();
      expect(rows()[0]).toContain('가덕도');
      expect(rows()[0]).not.toMatch(/\d+km/);
    });

    it('못 찾음(거부 아님, jsdom 은 위치 미지원) — "현재 위치를 찾지 못해 …"', async () => {
      serveForecast({ seaTrip: tieTrip });
      saveGangneung();
      renderPage('/sea?a=seaTrip&p=am');
      await waitFor(() => expect(rows()).toHaveLength(2));
      fireEvent.click(screen.getByRole('button', { name: '현재 위치로' }));
      await waitFor(() => expect(screen.getByTestId('sea-distance-basis')).toHaveTextContent('현재 위치를 찾지 못해 거리는 내 위치(강릉) 기준이에요.'));
      expect(screen.getByTestId('sea-distance-basis')).not.toHaveTextContent('자물쇠');
    });
  });
});

describe('seaFormat', () => {
  it('슬롯 고르기 — 오전/오후 없는 활동은 그날 첫 슬롯', () => {
    expect(seaSlotFor(daecheon, 'beach', TODAY, 'pm')?.label).toBe('좋음');
    const mud: SeaSpotType = { ...daecheon, slots: [slot({ period: null, label: '좋음', level: 4 })] };
    expect(seaSlotFor(mud, 'mudflat', TODAY, 'pm')?.label).toBe('좋음');
    expect(seaSlotFor(daecheon, 'beach', '2000-01-01', 'am')).toBeNull();
  });
  it('순위 — 지수 → 거리 → 이름, 요약은 갯벌 체험 시각 먼저', () => {
    const r = rankSeaSpots([daecheon, haeundae], 'beach', TODAY, 'pm', { lat: 36.3, lng: 126.5 });
    expect(r.map((x) => x.spot.name)).toEqual(['대천해수욕장', '해운대해수욕장']);
    expect(r[0]!.distM).toBeLessThan(2000);
    expect(seaSlotSummary('mudflat', slot({ period: null, timeFrom: '09:00', timeTo: '11:40', airTempC: 24.5, weather: '맑음' }))).toBe(
      '체험 09:00~11:40 · 기온 24.5℃ · 맑음',
    );
  });
  it('전부 폐장 판정 — 칸이 모두 폐장일 때만(칸이 없으면 아님), 칸 이름은 라벨 → 폐장 → 자료 없음', () => {
    expect(isSeaAllClosed(winterBeach.spots)).toBe(true);
    expect(isSeaAllClosed(beach.spots)).toBe(false);
    expect(isSeaAllClosed([])).toBe(false);
    expect(isSeaAllClosed([{ ...daecheon, slots: [] }])).toBe(false);
    expect(seaSlotText(slot({ label: '좋음', openStatus: '폐장' }))).toBe('좋음');
    expect(seaSlotText(slot({ label: null, level: null, openStatus: '폐장' }))).toBe('폐장');
    expect(seaSlotText(slot({ label: null, level: null }))).toBe('자료 없음');
    expect(seaSlotText(null)).toBe('자료 없음');
    // 폐장은 요약에서 빼고(배지가 따로), 개장은 그대로.
    expect(seaSlotSummary('beach', slot({ waveM: 0.5, openStatus: '폐장' }))).toBe('파고 0.5m');
    expect(seaSlotSummary('beach', slot({ waveM: 0.5, openStatus: '개장' }))).toBe('파고 0.5m · 개장');
  });
});
