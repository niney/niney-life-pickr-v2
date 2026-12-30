import { forwardRef, useImperativeHandle } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { act } from 'react';
import { MemoryRouter, Outlet, Route, Routes, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { http, HttpResponse } from 'msw';
import type { RestAreaDetailType, RestAreaListResultType, RestAreaSummaryType } from '@repo/api-contract';
import { useAirLocationStore, useAuthStore } from '@repo/shared';
import { server } from '~/test/msw';
import { useLifeMapPrefsStore } from '~/stores/lifeMapPrefsStore';
import { LifeMapPage } from './LifeMapPage';

// 일상지도 휴게소 레이어 — 지도는 목. ① 꺼져 있으면 받지 않고, 켜면 목록·탭·칩·출처 ② 노선·방향 → 가는 순서 + 주소 + 지도 맞춤
// ③ 고르면 상세(메뉴·유가·충전·시설) ④ 주소로 바로 들어오기 ⑤ 오래된 메뉴 ⑥ 끄면 주소도 비운다.

type Marker = { id: string };
type Sync = (vp: { centerLat: number; centerLng: number; zoom: number; bbox: Record<string, number> }) => void;
const probe = vi.hoisted(() => ({ markers: [] as { id: string }[], sync: null as unknown, fit: [] as unknown[][], flyTo: [] as unknown[][], select: null as unknown }));
vi.mock('~/components/restaurant/MapCanvas', () => ({
  MapCanvas: forwardRef(function MockMapCanvas(props: { markers: Marker[]; onViewportSync?: Sync; onMarkerSelect?: (id: string) => void }, ref) {
    useImperativeHandle(ref, () => ({
      flyTo: (...a: unknown[]) => probe.flyTo.push(a),
      flyToZoomIn: () => {},
      fitToMarkers: () => {},
      fitToCoords: (...a: unknown[]) => probe.fit.push(a),
    }));
    probe.markers = props.markers;
    probe.sync = props.onViewportSync;
    probe.select = props.onMarkerSelect;
    return <div data-testid="map-canvas" />;
  }),
}));

const area = (id: string, name: string, over: Partial<RestAreaSummaryType> = {}): RestAreaSummaryType => ({
  id,
  name,
  toward: '부산',
  kind: 'general',
  routeCode: '0010',
  dirs: ['fwd'],
  seq: 0,
  lat: 37,
  lng: 127,
  headlineMenus: [],
  menuCount: 1,
  fuels: [],
  ev: null,
  notices: [],
  crowd: null,
  ...over,
});
const giheung = area('000005', '기흥', {
  seq: 1,
  lat: 37.2351,
  lng: 127.1046,
  headlineMenus: [{ name: '수제등심돈가스', price: 12000 }],
  fuels: [{ toward: '부산', gasoline: 1770, diesel: 1771, lpg: null }],
  ev: { chargers: 10, fast: 8, available: 4, statusAt: '2026-12-30T08:50:00.000Z' },
});
const list: RestAreaListResultType = {
  items: [
    area('000099', '추풍령', { seq: 2, lat: 36.2, lng: 128 }),
    giheung,
    area('000003', '죽전', { toward: '서울', dirs: ['bwd'], lat: 37.33, lng: 127.104 }),
    area('000454', '가평', { toward: '서울', routeCode: '0600', dirs: ['bwd'], lat: 37.7, lng: 127.54 }),
  ],
  routes: [
    { code: '0010', no: 1, name: '경부선', count: 3, directions: [{ dir: 'fwd', label: '부산 방향' }, { dir: 'bwd', label: '서울 방향' }] },
    { code: '0600', no: 60, name: '서울양양선', count: 1, directions: [{ dir: 'bwd', label: '서울 방향' }] },
  ],
  baseDate: '2026-09-17',
  loadedAt: '2026-12-29T19:20:00.000Z',
  fuelAt: '2026-12-30T08:50:00.000Z',
  noticeAt: '2026-12-30T09:05:00.000Z',
};
const menu = (name: string, price: number | null, recommended = false) => ({ name, price, desc: null, recommended, best: false, premium: false, season: null });
const detail: RestAreaDetailType = {
  ...giheung,
  routeName: '경부선',
  addr: '경기 용인시 기흥구 공세로 173',
  phone: '031-286-5001',
  parking: { total: 500, small: 400, large: 90, disabled: 10 },
  traffic: { daily: 10214, perLot: 20.4, surveyed: '2024-10' },
  crowd: 'normal',
  menus: [menu('수제등심돈가스', 12000, true), ...Array.from({ length: 7 }, (_, i) => menu(`메뉴${i}`, 7000 + i))],
  menuUpdatedAt: '2026-06-19',
  menuStale: false,
  facilities: [
    { code: '04', desc: null, hours: null, asOf: '2026-09-17', stale: false },
    { code: '01', desc: null, hours: null, asOf: '2016-03-10', stale: true },
  ],
  brands: [{ name: '할리스커피', hours: '06:00~19:00' }],
  evStations: [{ id: 'E1', name: '기흥휴게소 (부산)', operator: '환경부', chargers: 10, fast: 8, available: 4 }],
  baseDate: '2026-09-17',
  fuelAt: list.fuelAt,
  noticeAt: list.noticeAt,
};
const stale: RestAreaDetailType = { ...detail, ...list.items[3]!, routeName: '서울양양선', menus: [menu('국밥', null)], menuStale: true, menuUpdatedAt: '2016-07-19' };

let listCalls = 0;
beforeEach(() => {
  window.localStorage.clear();
  useAuthStore.setState({ token: null, user: null, isGuest: false });
  useAirLocationStore.setState({ location: null });
  useLifeMapPrefsStore.setState({ layers: { cctv: true, toilet: true, hospital: true, store: true }, restAreas: false, overlay: null });
  Object.assign(probe, { markers: [], sync: null, fit: [], flyTo: [], select: null });
  listCalls = 0;
  server.use(
    http.get('/api/v1/settings/map/public', () => HttpResponse.json({ provider: 'vworld', apiKey: 'test-key' })),
    http.get('/api/v1/life-map/status', () => HttpResponse.json({ layers: [], fetchedAt: '2026-12-30T00:00:00.000Z' })),
    http.get('/api/v1/life-map/points', () => HttpResponse.json({ statusCode: 503, error: '', message: '' }, { status: 503 })),
    http.get('/api/v1/life-map/nearby', () => HttpResponse.json({ layer: 'toilet', center: { lat: 0, lng: 0 }, items: [], total: 0, fetchedAt: '2026-12-30T00:00:00.000Z' })),
    http.get('/api/v1/rest-areas', () => {
      listCalls += 1;
      return HttpResponse.json(list);
    }),
    http.get('/api/v1/rest-areas/:id', ({ params }) =>
      params.id === '000005' ? HttpResponse.json(detail) : params.id === '000454' ? HttpResponse.json(stale) : HttpResponse.json({ statusCode: 404, error: 'Not Found', message: 'no' }, { status: 404 }),
    ),
  );
});

const Probe = () => <div data-testid="search">{decodeURIComponent(useLocation().search)}</div>;
const renderPage = (url = '/life-map') =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })}>
      <MemoryRouter initialEntries={[url]}>
        <Probe />
        <Routes>
          <Route element={<Outlet context={{ setSubBar: () => {}, headerHeight: 56 }} />}>
            <Route path="/life-map" element={<LifeMapPage />} />
          </Route>
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
const rowNames = () => within(screen.getByTestId('rest-area-list')).getAllByRole('button').map((b) => b.textContent ?? '');
const restMarkerIds = () => probe.markers.filter((m) => m.id.startsWith('rest:')).map((m) => m.id);

describe('LifeMapPage — 휴게소', () => {
  it('기본은 꺼짐(받지 않음), 켜면 가까운 순 목록·점·출처', async () => {
    renderPage();
    await screen.findByTestId('map-canvas');
    expect(screen.queryByRole('tab', { name: '휴게소' })).not.toBeInTheDocument();
    expect(listCalls).toBe(0);

    fireEvent.click(screen.getByTestId('life-layer-rest'));
    expect(await screen.findByRole('tab', { name: '휴게소' })).toHaveAttribute('aria-selected', 'true');
    await waitFor(() => expect(rowNames()).toHaveLength(4));
    // 서울시청 기준 — 죽전 → 기흥 순이 아니라 실제 거리순.
    expect(rowNames()[0]).toContain('죽전서울 방향경부선');
    const row = rowNames().find((t) => t.startsWith('기흥'))!;
    expect(row).toContain('수제등심돈가스 12,000원');
    expect(row).toContain('휘발유 1,770원 · 경유 1,771원');
    expect(row).toContain('충전기 10기 중 4기 비어 있음');
    await waitFor(() => expect(restMarkerIds()).toHaveLength(4));
    expect(screen.getByTestId('life-map-footer-rest')).toHaveTextContent('기준 2026-09-17');
    // 다른 레이어의 필터 줄·출처는 접히고, 다른 탭으로 가면 돌아온다.
    expect(screen.queryByTestId('life-purpose-filters')).not.toBeInTheDocument();
    expect(screen.getByTestId('life-map-footer')).not.toHaveTextContent('숫자 버블');
    fireEvent.click(screen.getByRole('tab', { name: '공중화장실' }));
    expect(screen.getByTestId('life-purpose-filters')).toBeInTheDocument();
    expect(screen.getByTestId('life-map-footer')).toHaveTextContent('숫자 버블');
  });

  it('노선을 고르면 가는 순서대로 보이고, 방향을 바꾸면 그쪽만', async () => {
    renderPage('/life-map?ll=37.5,127&z=12');
    await screen.findByTestId('map-canvas');
    fireEvent.click(screen.getByTestId('life-layer-rest'));
    await waitFor(() => expect(rowNames()).toHaveLength(4));
    fireEvent.change(screen.getByRole('combobox', { name: '노선' }), { target: { value: '0010' } });
    expect(rowNames().map((t) => t.slice(0, 2))).toEqual(['기흥', '추풍']);
    expect(screen.getByTestId('search')).toHaveTextContent('?rr=0010.fwd');
    expect(probe.fit).toHaveLength(1);
    expect(probe.fit[0]![0]).toHaveLength(3);
    expect(restMarkerIds()).toEqual(['rest:000099', 'rest:000005']);

    fireEvent.click(screen.getByRole('button', { name: '서울 방향' }));
    expect(rowNames().map((t) => t.slice(0, 2))).toEqual(['죽전']);
    expect(screen.getByTestId('search')).toHaveTextContent('?rr=0010.bwd');
    expect(probe.fit).toHaveLength(1);
  });

  it('고르면 상세 — 메뉴는 6개까지 보이고 펼치면 전부, 오래된 시설은 연도', async () => {
    renderPage('/life-map?rr=0010.fwd');
    await waitFor(() => expect(rowNames()).toHaveLength(2));
    fireEvent.click(within(screen.getByTestId('rest-area-list')).getAllByRole('button')[0]!);
    const card = await screen.findByTestId('rest-area-detail');
    expect(within(card).getByRole('heading', { name: '기흥휴게소' })).toBeInTheDocument();
    expect(card).toHaveTextContent('경부선 · 부산 방향');
    expect(within(card).queryByText('메뉴6')).not.toBeInTheDocument();
    fireEvent.click(within(card).getByRole('button', { name: '메뉴 8개 모두 보기' }));
    expect(within(card).getByText('메뉴6')).toBeInTheDocument();
    expect(card).toHaveTextContent('10기 중 4기 비어 있음 · 급속 8기');
    expect(card).toHaveTextContent('수면실 (2016년 등록)');
    expect(card).toHaveTextContent('500면소형 400 · 대형 90 · 장애인 10');
    expect(card).toHaveTextContent('하루 차량 10,214대(주차 한 면에 20.4대) · 2024년 10월 평일 하루 조사, 실시간 아님');
    expect(within(card).queryByTestId('rest-area-notices')).not.toBeInTheDocument();
    expect(within(card).getByRole('link', { name: /031-286-5001/ })).toHaveAttribute('href', 'tel:0312865001');
    expect(screen.getByTestId('search')).toHaveTextContent('sel=rest:000005');
    expect(probe.flyTo.at(-1)!.slice(0, 2)).toEqual([37.2351, 127.1046]);
    fireEvent.click(within(card).getByRole('button', { name: /목록/ }));
    await waitFor(() => expect(rowNames()).toHaveLength(2));
  });

  it('노선 주소로 바로 들어오면 꺼 둔 사람에게도 보이고, 지도가 뜬 뒤 노선에 한 번 맞춘다', async () => {
    renderPage('/life-map?rr=0010.bwd');
    await waitFor(() => expect(rowNames().map((t) => t.slice(0, 2))).toEqual(['죽전']));
    expect(useLifeMapPrefsStore.getState().restAreas).toBe(false);
    expect(probe.fit).toHaveLength(0);
    act(() => (probe.sync as Sync)({ centerLat: 37.5, centerLng: 127, zoom: 12, bbox: { minLng: 126.9, minLat: 37.4, maxLng: 127.1, maxLat: 37.6 } }));
    await waitFor(() => expect(probe.fit).toHaveLength(1));
  });

  it('넓은 화면에서 휴게소 목록을 보는 동안은 다른 레이어의 버블을 받지 않는다', async () => {
    const points: string[] = [];
    server.use(
      http.get('/api/v1/life-map/points', ({ request }) => {
        points.push(new URL(request.url).searchParams.get('layer')!);
        return HttpResponse.json({ statusCode: 503, error: '', message: '' }, { status: 503 });
      }),
    );
    renderPage('/life-map?rr=0010.fwd');
    await waitFor(() => expect(rowNames()).toHaveLength(2));
    act(() => (probe.sync as Sync)({ centerLat: 36.3, centerLng: 127.8, zoom: 7.5, bbox: { minLng: 125, minLat: 34, maxLng: 130, maxLat: 38 } }));
    await waitFor(() => expect(probe.fit).toHaveLength(1));
    await new Promise((r) => setTimeout(r, 400));
    expect(points).toEqual([]);
    fireEvent.click(screen.getByRole('tab', { name: 'CCTV' }));
    await waitFor(() => expect(new Set(points)).toEqual(new Set(['cctv', 'toilet', 'hospital', 'store'])));
  });

  it('선택 주소로 들어오면 지도가 뜬 뒤 그 자리로 옮긴다', async () => {
    renderPage('/life-map?sel=rest:000005');
    await screen.findByTestId('rest-area-detail');
    expect(probe.flyTo).toHaveLength(0);
    act(() => (probe.sync as Sync)({ centerLat: 37.5, centerLng: 127, zoom: 15, bbox: { minLng: 126.9, minLat: 37.4, maxLng: 127.1, maxLat: 37.6 } }));
    await waitFor(() => expect(probe.flyTo.at(-1)?.slice(0, 2)).toEqual([37.2351, 127.1046]));
  });

  it('메뉴가 전부 오래됐으면 등록 연도를 알리고 가격은 없다', async () => {
    renderPage('/life-map?sel=rest:000454');
    const card = await screen.findByTestId('rest-area-detail');
    expect(card).toHaveTextContent('2016년에 등록된 뒤 바뀌지 않아 가격은 보여 드리지 않습니다');
    expect(card).toHaveTextContent('국밥');
  });

  it('지도의 점을 눌러도 상세가 열리고, 레이어를 끄면 주소의 노선·선택도 비운다', async () => {
    renderPage('/life-map?rr=0010.fwd');
    await waitFor(() => expect(restMarkerIds()).toHaveLength(2));
    act(() => (probe.select as (id: string) => void)('rest:000005'));
    await screen.findByTestId('rest-area-detail');
    fireEvent.click(screen.getByTestId('life-layer-rest'));
    await waitFor(() => expect(screen.getByTestId('search')).toHaveTextContent(/^$/));
    expect(screen.queryByTestId('rest-area-detail')).not.toBeInTheDocument();
    expect(restMarkerIds()).toEqual([]);
    expect(screen.getByTestId('life-nearby-list')).toBeInTheDocument();
  });

  it('운영을 멈춘 휴게소 — 목록에 남기되 까닭을 적고 메뉴를 접는다, 상세에는 원문', async () => {
    const closed = { kind: 'closed' as const, fuelOpen: true, text: '(부산방향) 기흥휴게소 공사 중 이용불가, 주유소 이용가능(~99.01.31)', registeredAt: '2026-11-25', from: null, until: '2099-01-31' };
    server.use(
      http.get('/api/v1/rest-areas', () => HttpResponse.json({ ...list, items: list.items.map((a) => (a.id === '000005' ? { ...a, notices: [closed] } : a)) })),
      http.get('/api/v1/rest-areas/:id', () => HttpResponse.json({ ...detail, notices: [closed] })),
    );
    renderPage('/life-map?rr=0010.fwd');
    await waitFor(() => expect(rowNames()).toHaveLength(2));
    const row = rowNames()[0]!;
    expect(row).toContain('이용 불가');
    expect(row).toContain('2099년 1월 31일까지');
    expect(row).toContain('주유소는 이용 가능 · 휘발유 1,770원');
    expect(row).not.toContain('수제등심돈가스');
    expect(row).not.toContain('충전기');
    fireEvent.click(within(screen.getByTestId('rest-area-list')).getAllByRole('button')[0]!);
    const box = await screen.findByTestId('rest-area-notices');
    expect(box).toHaveTextContent('이용 불가· 2099년 1월 31일까지· 주유소는 이용 가능');
    expect(box).toHaveTextContent('도로공사 안내(');
    expect(box).toHaveTextContent('기흥휴게소 공사 중 이용불가');
  });

  it('못 받으면 다시 시도할 수 있다', async () => {
    server.use(http.get('/api/v1/rest-areas', () => HttpResponse.json({ statusCode: 503, error: 'Service Unavailable', message: '아직' }, { status: 503 }), { once: true }));
    renderPage('/life-map?rr=0010.fwd');
    expect(await screen.findByText('휴게소를 불러오지 못했어요.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /다시 시도/ }));
    await waitFor(() => expect(rowNames()).toHaveLength(2));
  });
});
