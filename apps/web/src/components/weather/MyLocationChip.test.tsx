import { beforeEach, describe, expect, it } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { http, HttpResponse } from 'msw';
import { useAirLocationStore, useAuthStore } from '@repo/shared';
import { formatAirMeasuredHour } from '@repo/utils';
import { server } from '~/test/msw';
import { MyLocationChip } from './MyLocationChip';

// 상단바 "내 위치" 통합 칩 — 저장 위치(게스트 store)가 있으면 알약 하나에 [📍라벨 ☁기온 상태 ☂]
// (→ /weather) · [●등급 PM2.5](→ /air), 없으면 아무것도. 한쪽 자료가 없으면 그 세그먼트만 빠진다.
// 폭별 단계 노출(<sm 라벨·소수점 숨김, lg+ 상태·PM2.5)은 CSS 라 jsdom 에선 안 보고 내용만 본다.
// 측정 시각(2026-12-27) — 툴팁에 "○○ 측정소 · 거리 · H시 측정"(대신 쓴 곳이면 사정), 90분보다 오래된 측정은 대기 칸을
// 흐리게 + 'n시간 전 측정', 날씨 저장본(stale)은 날씨 칸을 흐리게 + 'n시간 전 관측'. 칩이 받은 시각 기준이라 자료의
// 시각은 지금(Date.now())에서 거꾸로 만든다.

const renderChip = () => {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <MyLocationChip />
      </MemoryRouter>
    </QueryClientProvider>,
  );
};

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

const measure = (stationName: string, minAgo: number, mangName = '도시대기') => {
  const t = kstAgo(minAgo);
  return {
    stationName, stationCode: null, sidoName: '서울', mangName,
    dataTime: t.dataTime, measuredAt: t.iso,
    so2: 0.002, co: 0.3, o3: 0.02, no2: 0.01, pm10: 19, pm25: 16, pm10Avg24: 32, pm25Avg24: 25,
    khai: 74, khaiGrade: 2, so2Grade: 1, coGrade: 1, o3Grade: 1, no2Grade: 1,
    pm10Grade: 2, pm25Grade: 2, pm10Grade1h: 1, pm25Grade1h: 2,
    flags: { so2: null, co: null, o3: null, no2: null, pm10: null, pm25: null },
  };
};

const stationItem = (stationName: string, dist: number, m: ReturnType<typeof measure> | null, mangName = '도시대기') => ({
  stationName, addr: `서울 ${stationName}`, sidoName: '서울', mangName, year: '1997',
  items: ['PM10', 'PM2.5'], lat: 37.572025, lng: 127.005028, dist, measure: m,
});

const nearbyOf = (items: ReturnType<typeof stationItem>[]) => ({
  center: { lat: 37.57, lng: 127.0 },
  items,
  total: items.length,
  // 측정소 목록(24h) 시각·저장본 표시 — 칩은 쓰지 않는다(측정 시각은 측정값마다).
  fetchedAt: '2026-08-21T05:00:00.000Z',
  stale: false,
});

// 30분 전에 잰 종로구 — 흐리지 않은 보통.
const nearby = () => nearbyOf([stationItem('종로구', 497, measure('종로구', 30))]);

const nowcast = (pop: number, opts: { stale?: boolean; observedMinAgo?: number } = {}) => {
  const ncst = kstAgo(opts.observedMinAgo ?? 40);
  return {
    grid: { nx: 60, ny: 127 },
    ncstBase: { date: ncst.date, time: ncst.time, at: ncst.iso },
    now: { t1h: 27.3, rn1: 0, reh: 73, pty: 0, vec: 187, wsd: 0.8, uuu: 0.1, vvv: 0.8 },
    ultraBase: { date: ncst.date, time: ncst.time, at: ncst.iso },
    hours: [16, 17, 18].map((h) => ({
      fcstDate: '20260821', fcstTime: `${h}00`, at: `2026-08-21T${h}:00:00+09:00`,
      t1h: 27, rn1: { text: '강수없음', value: 0, none: true }, sky: 4, pty: 0, pop, reh: 70, wsd: 1, vec: 180, uuu: 0, vvv: 1, lgt: 0,
    })),
    ncstFallback: false,
    ultraFallback: false,
    fetchedAt: '2026-08-21T07:05:00.000Z',
    stale: opts.stale ?? false,
  };
};

// 칩이 툴팁에 쓰는 측정 시각 표기('10시', 자정을 넘기면 '12/26 23시') — 자정 근처에 돌려도 흔들리지 않게 같은 규칙으로.
const hourOf = (iso: string): string => formatAirMeasuredHour(iso, Date.now()) ?? '';
const hourAgo = (min: number): string => hourOf(kstAgo(min).iso);

const saveGuest = () =>
  useAirLocationStore.getState().setLocation({ lat: 37.57, lng: 127.0, label: '종로구', source: 'station' });

describe('MyLocationChip', () => {
  beforeEach(() => {
    window.localStorage.clear();
    useAuthStore.setState({ token: null, user: null, isGuest: false });
    useAirLocationStore.setState({ location: null });
  });

  it('저장한 위치가 없으면 아무것도 그리지 않는다', () => {
    renderChip();
    expect(screen.queryByTestId('my-location-chip')).toBeNull();
  });

  it('알약 하나에 라벨 한 번 + 날씨(격자 60,127 실황·흐림·우산) → /weather, 대기(등급·PM2.5) → /air, 툴팁에 측정소·거리·측정 시각', async () => {
    let nowcastUrl: string | null = null;
    let nearbyUrl: string | null = null;
    const fixture = nearby();
    server.use(
      http.get('/api/v1/air/stations/nearby', ({ request }) => {
        nearbyUrl = request.url;
        return HttpResponse.json(fixture);
      }),
      http.get('/api/v1/weather/nowcast', ({ request }) => {
        nowcastUrl = request.url;
        return HttpResponse.json(nowcast(70));
      }),
    );
    saveGuest();
    renderChip();
    const chip = await screen.findByTestId('my-location-chip');
    const weather = screen.getByTestId('weather-location-chip');
    await waitFor(() => expect(weather).toHaveTextContent('27.3°'));
    // <sm 컴팩트 표기(정수)도 같은 링크 안에 — CSS 로 폭별 하나만 보인다.
    expect(weather).toHaveTextContent('27°');
    expect(weather).toHaveTextContent('종로구');
    expect(weather).toHaveTextContent('흐림');
    expect(weather).toHaveAttribute('href', '/weather?ll=37.57000,127.00000');
    expect(weather).not.toHaveAttribute('data-stale');
    expect(screen.getByRole('img', { name: /강수 예상 \(최대 70%\)/ })).toBeInTheDocument();
    expect(nowcastUrl).toContain('nx=60');
    expect(nowcastUrl).toContain('ny=127');
    const air = await screen.findByTestId('air-location-chip');
    await waitFor(() => expect(air).toHaveTextContent('보통'));
    expect(air).toHaveTextContent('PM2.5 16');
    // 위치 이름은 앞에 한 번만 — 대기 세그먼트엔 측정소명을 반복하지 않는다(툴팁에만). 글자도 늘리지 않는다.
    expect(air).not.toHaveTextContent('종로구');
    expect(air).not.toHaveTextContent('측정');
    expect(air).not.toHaveAttribute('data-stale');
    expect(air).toHaveAttribute('href', '/air?sido=%EC%84%9C%EC%9A%B8&station=%EC%A2%85%EB%A1%9C%EA%B5%AC');
    // 가까운 5곳을 받아 그중 쓸 곳을 고른다(반경 50km).
    expect(nearbyUrl).toContain('limit=5');
    expect(nearbyUrl).toContain('radius=50000');
    const title = chip.getAttribute('title') ?? '';
    expect(title).toMatch(/^내 위치\(종로구\) · 날씨 27\.3℃ 흐림/);
    expect(title).toContain('대기 보통(통합지수)');
    expect(title).toContain(`종로구 측정소 · 497m · ${hourOf(fixture.items[0]!.measure!.measuredAt)} 측정`);
    expect(title).not.toContain('가장 가까운');
  });

  it('가장 가까운 측정소에 값이 없으면 다음 곳을 쓰고 툴팁에 "가장 가까운 ○○는 측정값 없음" — 링크도 그 측정소로', async () => {
    server.use(
      http.get('/api/v1/air/stations/nearby', () =>
        HttpResponse.json(nearbyOf([stationItem('종로구', 497, null), stationItem('성북구', 1800, measure('성북구', 20))])),
      ),
      http.get('/api/v1/weather/nowcast', () => HttpResponse.json(nowcast(20))),
    );
    saveGuest();
    renderChip();
    const air = await screen.findByTestId('air-location-chip');
    await waitFor(() => expect(air).toHaveTextContent('보통'));
    expect(air).toHaveAttribute('href', '/air?sido=%EC%84%9C%EC%9A%B8&station=%EC%84%B1%EB%B6%81%EA%B5%AC');
    const title = screen.getByTestId('my-location-chip').getAttribute('title') ?? '';
    expect(title).toContain(`성북구 측정소 · 1.8km · ${hourAgo(20)} 측정 · 가장 가까운 종로구는 측정값 없음`);
  });

  it('도로변 측정소가 가장 가까워도 1km 안쪽 차이의 일반 측정소를 쓰고 그 사정을 적는다', async () => {
    server.use(
      http.get('/api/v1/air/stations/nearby', () =>
        HttpResponse.json(
          nearbyOf([
            stationItem('청계천로', 226, measure('청계천로', 20, '도로변대기'), '도로변대기'),
            stationItem('종로구', 497, measure('종로구', 20)),
          ]),
        ),
      ),
      http.get('/api/v1/weather/nowcast', () => HttpResponse.json(nowcast(20))),
    );
    saveGuest();
    renderChip();
    await waitFor(() => expect(screen.getByTestId('air-location-chip')).toHaveTextContent('보통'));
    const title = screen.getByTestId('my-location-chip').getAttribute('title') ?? '';
    expect(title).toContain('종로구 측정소 · 497m');
    expect(title).toContain('가장 가까운 청계천로는 도로변 측정소');
  });

  it('측정이 90분보다 오래면 대기 칸을 흐리게 + 툴팁 "n시간 전 측정" — 90분 안이면 그대로', async () => {
    server.use(
      http.get('/api/v1/air/stations/nearby', () => HttpResponse.json(nearbyOf([stationItem('종로구', 497, measure('종로구', 130))]))),
      http.get('/api/v1/weather/nowcast', () => HttpResponse.json(nowcast(20))),
    );
    saveGuest();
    const first = renderChip();
    const air = await screen.findByTestId('air-location-chip');
    await waitFor(() => expect(air).toHaveAttribute('data-stale', 'true'));
    expect(air.className).toContain('opacity-60');
    // 글자는 그대로(등급만) — 오래된 사정은 툴팁에.
    expect(air).toHaveTextContent('보통');
    expect(screen.getByTestId('my-location-chip').getAttribute('title')).toContain(`종로구 측정소 · 497m · 2시간 전 측정(${hourAgo(130)})`);
    // 날씨는 저장본이 아니라 그대로.
    expect(screen.getByTestId('weather-location-chip')).not.toHaveAttribute('data-stale');
    first.unmount();

    server.use(http.get('/api/v1/air/stations/nearby', () => HttpResponse.json(nearbyOf([stationItem('종로구', 497, measure('종로구', 80))]))));
    renderChip();
    const fresh = await screen.findByTestId('air-location-chip');
    await waitFor(() => expect(fresh).toHaveTextContent('보통'));
    expect(fresh).not.toHaveAttribute('data-stale');
    expect(fresh.className).not.toContain('opacity-60');
  });

  it('3시간 넘은 측정값뿐이면 대기 세그먼트가 빠지고 툴팁엔 가장 가까운 측정소만', async () => {
    server.use(
      http.get('/api/v1/air/stations/nearby', () => HttpResponse.json(nearbyOf([stationItem('종로구', 497, measure('종로구', 200))]))),
      http.get('/api/v1/weather/nowcast', () => HttpResponse.json(nowcast(20))),
    );
    saveGuest();
    renderChip();
    await waitFor(() => expect(screen.getByTestId('weather-location-chip')).toHaveTextContent('27.3°'));
    await waitFor(() => expect(screen.getByTestId('my-location-chip').getAttribute('title')).toContain('대기 자료 없음 — 가장 가까운 측정소 종로구 497m'));
    expect(screen.queryByTestId('air-location-chip')).toBeNull();
  });

  it('날씨를 저장본으로 받으면(stale) 날씨 칸을 흐리게 + 툴팁 "n시간 전 관측"', async () => {
    server.use(
      http.get('/api/v1/air/stations/nearby', () => HttpResponse.json(nearby())),
      http.get('/api/v1/weather/nowcast', () => HttpResponse.json(nowcast(20, { stale: true, observedMinAgo: 190 }))),
    );
    saveGuest();
    renderChip();
    const weather = await screen.findByTestId('weather-location-chip');
    await waitFor(() => expect(weather).toHaveAttribute('data-stale', 'true'));
    expect(weather.className).toContain('opacity-60');
    expect(weather).toHaveTextContent('27.3°');
    expect(screen.getByTestId('my-location-chip').getAttribute('title')).toContain('3시간 전 관측 — ');
    expect(screen.getByTestId('my-location-chip').getAttribute('title')).toContain('새로 받지 못한 저장본');
    // 대기는 30분 전 측정이라 그대로.
    await waitFor(() => expect(screen.getByTestId('air-location-chip')).toHaveTextContent('보통'));
    expect(screen.getByTestId('air-location-chip')).not.toHaveAttribute('data-stale');
  });

  it('강수확률이 낮으면 우산 없음 · 실황이 없으면 날씨 수치만 빠지고 라벨·대기는 남는다 · 측정소가 없으면 대기 세그먼트가 빠진다', async () => {
    server.use(
      http.get('/api/v1/air/stations/nearby', () => HttpResponse.json(nearby())),
      http.get('/api/v1/weather/nowcast', () => HttpResponse.json(nowcast(20))),
    );
    saveGuest();
    const first = renderChip();
    await waitFor(() => expect(screen.getByTestId('weather-location-chip')).toHaveTextContent('27.3°'));
    expect(screen.queryByRole('img', { name: /강수 예상/ })).toBeNull();
    first.unmount();

    server.use(http.get('/api/v1/weather/nowcast', () => HttpResponse.json({ ...nowcast(20), now: null, ncstBase: null })));
    const second = renderChip();
    await waitFor(() => expect(screen.getByTestId('air-location-chip')).toHaveTextContent('보통'));
    const weather = screen.getByTestId('weather-location-chip');
    await waitFor(() => expect(weather).not.toHaveTextContent('…'));
    expect(weather).toHaveTextContent('종로구');
    expect(weather).not.toHaveTextContent('°');
    second.unmount();

    server.use(http.get('/api/v1/air/stations/nearby', () => HttpResponse.json(nearbyOf([]))));
    renderChip();
    await waitFor(() => expect(screen.queryByTestId('air-location-chip')).toBeNull());
    expect(screen.getByTestId('my-location-chip')).toBeInTheDocument();
  });

  it('측정소는 있어도 측정값이 없으면(업스트림 장애) 대기 세그먼트가 빠진다 — "● -" 를 남기지 않는다', async () => {
    server.use(
      http.get('/api/v1/air/stations/nearby', () => HttpResponse.json(nearbyOf([stationItem('종로구', 497, null)]))),
      http.get('/api/v1/weather/nowcast', () => HttpResponse.json(nowcast(20))),
    );
    saveGuest();
    renderChip();
    const weather = await screen.findByTestId('weather-location-chip');
    await waitFor(() => expect(weather).toHaveTextContent('27.3°'));
    await waitFor(() => expect(screen.queryByTestId('air-location-chip')).toBeNull());
    const chip = screen.getByTestId('my-location-chip');
    expect(chip).not.toHaveTextContent('-');
    // 툴팁엔 사정을 적어 둔다(가장 가까운 측정소는 알려주되 등급은 없음).
    expect(chip.getAttribute('title')).toContain('대기 자료 없음 — 가장 가까운 측정소 종로구 497m');
  });
});
