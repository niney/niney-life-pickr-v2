import { describe, expect, it, vi } from 'vitest';
import { forwardRef, useImperativeHandle } from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { http, HttpResponse } from 'msw';
import type { AirLocationUpsertBodyType, AirStationInfoItemType } from '@repo/api-contract';
import { ApiError } from '@repo/shared';
import { formatAirMeasuredHour } from '@repo/utils';
import { server } from '~/test/msw';
import { AirNearbySection, AirStationsErrorBlock } from './AirNearbySection';

// 지도 엔진(OpenLayers)은 jsdom 에서 돌지 않는다 — 캔버스만 자리표시자로 바꾼다.
// 카메라 핸들(flyToZoomIn 등)은 no-op 으로 채워 둔다(위치/선택 effect 가 부른다).
// 여기서 검증하는 건 지도 주변의 계약: 검색 → 선택 콜백(측정소명 + 시도 옵션),
// 내 위치 → 주변 목록, 위치 미지원 안내, 활용신청 전(인증 30) 안내 분기.
// 지도에 넘어온 markers 는 렌더마다 기록해 둔다 — 참조가 바뀌면 지도가 마커를 다시 만든다.
const seenMarkers = vi.hoisted(() => [] as unknown[]);
vi.mock('~/components/restaurant/MapCanvas', () => ({
  MapCanvas: forwardRef(function MockMapCanvas(props: { markers?: unknown }, ref) {
    seenMarkers.push(props.markers);
    useImperativeHandle(ref, () => ({
      flyTo: () => {},
      flyToZoomIn: () => {},
      fitToMarkers: () => {},
      fitToCoords: () => {},
    }));
    return <div data-testid="map-canvas" />;
  }),
}));

const station = (over: Partial<AirStationInfoItemType> = {}): AirStationInfoItemType => ({
  stationName: '종로구',
  addr: '서울 종로구 종로35가길 19',
  sidoName: '서울',
  mangName: '도시대기',
  year: '1997',
  items: ['SO2', 'CO', 'O3', 'NO2', 'PM10', 'PM2.5'],
  lat: 37.572025,
  lng: 127.005028,
  ...over,
});

const renderSection = (onSelect = vi.fn(), opts: { selectedStation?: string | null } = {}) => {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  const onSaveLocation = vi.fn<(body: AirLocationUpsertBodyType) => void>();
  const utils = render(
    <QueryClientProvider client={queryClient}>
      <AirNearbySection
        stations={[station()]}
        measures={[]}
        selectedStation={opts.selectedStation ?? null}
        onSelect={onSelect}
        savedLocation={null}
        onSaveLocation={onSaveLocation}
        onClearLocation={() => {}}
      />
    </QueryClientProvider>,
  );
  return { ...utils, onSelect, onSaveLocation };
};

describe('AirNearbySection', () => {
  it('측정소명 검색 결과를 고르면 측정소명과 시도 옵션으로 선택 콜백이 불리고 입력이 비워진다', async () => {
    server.use(
      http.get('/api/v1/settings/map/public', () => HttpResponse.json({ apiKey: 'test-vworld-key' })),
      http.get('/api/v1/air/stations/search', ({ request }) => {
        const q = new URL(request.url).searchParams.get('q');
        return HttpResponse.json({
          q,
          items: [
            station({ stationName: '종로구' }),
            station({ stationName: '서석동', addr: '광주 동구 서석동', sidoName: '광주' }),
          ],
          total: 2,
          fetchedAt: '2026-08-21T05:00:00.000Z',
          stale: false,
        });
      }),
    );
    const { onSelect } = renderSection();
    const input = screen.getByLabelText('측정소 검색');
    fireEvent.change(input, { target: { value: '종로' } });
    // 디바운스(250ms) 뒤 검색 → 결과 표시.
    const result = await screen.findByRole('button', { name: /서석동/ }, { timeout: 3000 });
    fireEvent.click(result);
    // 2026-07 통합 라벨: 주소 시도 '광주' → 선택지 값 '전남광주'.
    expect(onSelect).toHaveBeenCalledWith('서석동', '전남광주');
    await waitFor(() => expect((input as HTMLInputElement).value).toBe(''));
  });

  it('위치를 얻으면 내 주변 목록(거리·측정소·현재 값·등급)을 그리고, 항목을 고르면 선택 콜백이 불린다', async () => {
    // jsdom 에는 geolocation 이 없다 — 성공 콜백을 즉시 부르는 스텁을 심는다(isSecureContext 는
    // jsdom 기본 true). 스텁은 테스트 뒤 원복.
    const original = navigator.geolocation;
    Object.defineProperty(navigator, 'geolocation', {
      configurable: true,
      value: {
        getCurrentPosition: (ok: PositionCallback) =>
          ok({ coords: { latitude: 37.57, longitude: 127.0 } } as GeolocationPosition),
      },
    });
    let nearbyUrl: string | null = null;
    server.use(
      http.get('/api/v1/settings/map/public', () => HttpResponse.json({ apiKey: 'test-vworld-key' })),
      http.get('/api/v1/air/stations/nearby', ({ request }) => {
        nearbyUrl = request.url;
        return HttpResponse.json({
          center: { lat: 37.57, lng: 127.0 },
          items: [
            {
              ...station({ stationName: '청계천로', mangName: '도로변대기', addr: '서울 종로구 청계천로' }),
              dist: 226,
              measure: {
                stationName: '청계천로', stationCode: null, sidoName: '서울', mangName: '도로변대기',
                dataTime: '2026-08-21 14:00', measuredAt: '2026-08-21T14:00:00+09:00',
                so2: 0.002, co: 0.4, o3: 0.02, no2: 0.02, pm10: 30, pm25: 21, pm10Avg24: 28, pm25Avg24: 20,
                khai: 70, khaiGrade: 2, so2Grade: 1, coGrade: 1, o3Grade: 1, no2Grade: 1,
                pm10Grade: 2, pm25Grade: 2, pm10Grade1h: 1, pm25Grade1h: 2,
                flags: { so2: null, co: null, o3: null, no2: null, pm10: null, pm25: null },
              },
            },
            { ...station({ stationName: '종로구' }), dist: 497, measure: null },
          ],
          total: 2,
          fetchedAt: '2026-08-21T05:00:00.000Z',
          stale: false,
        });
      }),
    );
    try {
      const { onSelect } = renderSection();
      fireEvent.click(screen.getByRole('button', { name: /내 위치로 찾기/ }));
      const row = await screen.findByRole('button', { name: /청계천로/ });
      // 거리·현재 PM10/PM2.5·등급 글자가 한 행에 있다.
      expect(row).toHaveTextContent('226m');
      expect(row).toHaveTextContent('30/21');
      expect(row).toHaveTextContent('보통');
      // 도로변대기 측정소는 '도로변' 배지(2026-12-27).
      expect(row).toHaveTextContent('도로변');
      // 측정값이 없는 측정소는 '측정값 없음' — 청계천로 주소에도 '종로구'가 들어 있어 거리로 고른다.
      expect(screen.getByRole('button', { name: /497m/ })).toHaveTextContent('측정값 없음');
      expect(screen.getByRole('button', { name: /497m/ })).not.toHaveTextContent('도로변');
      expect(nearbyUrl).toContain('lat=37.57');
      expect(nearbyUrl).toContain('radius=20000');
      fireEvent.click(row);
      expect(onSelect).toHaveBeenCalledWith('청계천로', '서울');
    } finally {
      Object.defineProperty(navigator, 'geolocation', { configurable: true, value: original });
    }
  });

  // 2026-12-27 — 등급은 화면 등급 규칙(통합지수 → PM2.5 → PM10, 통합지수가 아니면 'PM2.5 기준'), 측정 시각, 90분보다 오래면
  // 'n시간 전 측정'. 저장한 내 위치 기준(위치 권한 없이).
  it('내 주변 행 — 통합지수가 없으면 PM2.5 등급 + "PM2.5 기준", 측정 시각, 90분보다 오래면 "n시간 전 측정"', async () => {
    const kstAgo = (min: number) => `${new Date(Date.now() - min * 60_000 + 9 * 3_600_000).toISOString().slice(0, 19)}+09:00`;
    const freshAt = kstAgo(20);
    const m = (stationName: string, measuredAt: string, over: Record<string, unknown> = {}) => ({
      stationName, stationCode: null, sidoName: '서울', mangName: '도시대기',
      dataTime: null, measuredAt,
      so2: null, co: null, o3: null, no2: null, pm10: 52, pm25: 40, pm10Avg24: null, pm25Avg24: null,
      khai: null, khaiGrade: null, so2Grade: null, coGrade: null, o3Grade: null, no2Grade: null,
      pm10Grade: 2, pm25Grade: 3, pm10Grade1h: null, pm25Grade1h: null,
      flags: { so2: null, co: null, o3: null, no2: null, pm10: null, pm25: null },
      ...over,
    });
    server.use(
      http.get('/api/v1/settings/map/public', () => HttpResponse.json({ apiKey: 'test-vworld-key' })),
      http.get('/api/v1/air/stations/nearby', () =>
        HttpResponse.json({
          center: { lat: 37.57, lng: 127.0 },
          items: [
            { ...station({ stationName: '종로구' }), dist: 497, measure: m('종로구', freshAt) },
            { ...station({ stationName: '중구', addr: '서울 중구 덕수궁길 15' }), dist: 1800, measure: m('중구', kstAgo(150), { khaiGrade: 2 }) },
          ],
          total: 2,
          fetchedAt: '2026-08-21T05:00:00.000Z',
          stale: false,
        }),
      ),
    );
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
    render(
      <QueryClientProvider client={queryClient}>
        <AirNearbySection
          stations={[station()]}
          measures={[]}
          selectedStation={null}
          onSelect={vi.fn()}
          savedLocation={{ lat: 37.57, lng: 127.0, label: '종로구', source: 'station', updatedAt: '2026-08-21T05:00:00.000Z' }}
          onSaveLocation={vi.fn()}
          onClearLocation={() => {}}
        />
      </QueryClientProvider>,
    );
    const fresh = await screen.findByRole('button', { name: /497m/ });
    // 통합지수가 없어 PM2.5 등급(나쁨) — 출처를 붙인다. 측정 시각은 '…시 측정'.
    expect(fresh).toHaveTextContent('나쁨');
    expect(fresh).toHaveTextContent('PM2.5 기준');
    expect(fresh).toHaveTextContent(`${formatAirMeasuredHour(freshAt, Date.now())} 측정`);
    expect(fresh).not.toHaveTextContent('전 측정');
    // 통합지수가 있으면 출처 없이 그 등급, 150분 전 측정은 '2시간 전 측정'.
    const old = screen.getByRole('button', { name: /1\.8km/ });
    expect(old).toHaveTextContent('보통');
    expect(old).not.toHaveTextContent('기준');
    expect(old).toHaveTextContent('2시간 전 측정');
  });

  it("선택한 측정소가 있으면 '선택 측정소 저장' 으로 그 측정소 좌표·이름을 station 출처로 저장한다(GPS 가 아니라)", async () => {
    server.use(
      http.get('/api/v1/settings/map/public', () => HttpResponse.json({ apiKey: 'test-vworld-key' })),
    );
    const { onSaveLocation } = renderSection(vi.fn(), { selectedStation: '종로구' });
    fireEvent.click(screen.getByRole('button', { name: /선택 측정소\(종로구\) 저장/ }));
    expect(onSaveLocation).toHaveBeenCalledWith({
      lat: 37.572025,
      lng: 127.005028,
      label: '종로구',
      source: 'station',
    });
  });

  // 회귀: 위치가 없어 주변 조회가 꺼져 있으면 빈 목록 폴백([])이 렌더마다 새로 만들어져, 검색창에 한 글자 칠
  // 때마다 지도 마커(전국 650여 개)를 전부 다시 만들었다.
  it('검색창에 입력해 다시 그려져도 지도에 넘기는 마커 배열은 같은 참조다', async () => {
    server.use(
      http.get('/api/v1/settings/map/public', () => HttpResponse.json({ apiKey: 'test-vworld-key' })),
      http.get('/api/v1/air/stations/search', () =>
        HttpResponse.json({ q: '종로', items: [], total: 0, fetchedAt: '2026-08-21T05:00:00.000Z', stale: false }),
      ),
    );
    renderSection();
    await screen.findByTestId('map-canvas');
    const rendersBefore = seenMarkers.length;
    const markers = seenMarkers.at(-1);
    expect(markers).toHaveLength(1);

    const input = screen.getByLabelText('측정소 검색');
    fireEvent.change(input, { target: { value: '종' } });
    fireEvent.change(input, { target: { value: '종로' } });
    // 지도는 다시 그려졌지만(검색어 state) 마커 배열은 그대로다.
    expect(seenMarkers.length).toBeGreaterThan(rendersBefore);
    expect(seenMarkers.slice(rendersBefore).every((m) => m === markers)).toBe(true);
  });

  it('위치를 가져올 수 없는 환경(jsdom)에서는 버튼을 누르면 안내 문구가 뜨고 주변 조회는 하지 않는다', async () => {
    server.use(
      http.get('/api/v1/settings/map/public', () => HttpResponse.json({ apiKey: 'test-vworld-key' })),
    );
    renderSection();
    fireEvent.click(screen.getByRole('button', { name: /내 위치로 찾기/ }));
    expect(await screen.findByText(/위치를 가져오지 못했습니다/)).toBeInTheDocument();
    // MSW onUnhandledRequest:'error' — nearby 호출이 나갔다면 여기서 실패했을 것.
  });
});

describe('AirStationsErrorBlock', () => {
  it('인증 30(활용신청 전) 503 은 키 설정이 아니라 활용신청 안내로 분기한다', () => {
    render(
      <AirStationsErrorBlock
        error={new ApiError(503, 'Service Unavailable', '에어코리아 api 인증 실패(30: 등록되지 않은 서비스키)')}
        onRetry={() => {}}
        retrying={false}
      />,
    );
    expect(screen.getByText(/활용신청이 아직 없습니다/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /활용신청 페이지 열기/ })).toHaveAttribute(
      'href',
      'https://www.data.go.kr/data/15073877/openapi.do',
    );
  });

  it('그 외 502 는 일반 업스트림 오류 문구 + 다시 시도', () => {
    render(
      <AirStationsErrorBlock
        error={new ApiError(502, 'Bad Gateway', '에어코리아 api 게이트웨이 오류(05)')}
        onRetry={() => {}}
        retrying={false}
      />,
    );
    expect(screen.getByText(/응답하지 않습니다/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '다시 시도' })).toBeInTheDocument();
  });
});
