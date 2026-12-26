import { beforeEach, describe, expect, it } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { http, HttpResponse } from 'msw';
import type { LifeMapItemType, LifeMapLayerStatusType, LifeMapStatusResultType } from '@repo/api-contract';
import { useLifeMapStatus } from '@repo/shared';
import { server } from '~/test/msw';
import { LifeDetailCard } from './LifeDetailCard';

// 일상지도 상세의 기준일 줄(2026-12-27) — 화장실·CCTV 는 항목의 데이터기준일자, 병의원·생활편의는 항목에 없어 레이어 기준일
// (/life-map/status — 푸터와 같은 조회·캐시)을 같은 모양의 줄로. 기준일을 모르면(미적재·조회 실패) 줄을 빼고 지어내지 않는다.

const STATUS_URL = '/api/v1/life-map/status';

const layer = (l: LifeMapLayerStatusType['layer'], baseDate: string | null): LifeMapLayerStatusType => ({
  layer: l,
  loaded: baseDate !== null,
  count: baseDate !== null ? 100 : 0,
  geocoded: null,
  baseDate,
  loadedAt: baseDate !== null ? '2026-12-26T10:00:00.000Z' : null,
});
const statusOf = (dates: Partial<Record<LifeMapLayerStatusType['layer'], string | null>>): LifeMapStatusResultType => ({
  layers: [
    layer('cctv', dates.cctv ?? null),
    layer('toilet', dates.toilet ?? null),
    layer('hospital', dates.hospital ?? null),
    layer('store', dates.store ?? null),
  ],
  fetchedAt: '2026-12-27T00:00:00.000Z',
});

const hospital: LifeMapItemType = {
  layer: 'hospital',
  id: 'JDQ4MTYy',
  lat: 37.5665,
  lng: 126.978,
  name: '시청앞의원',
  kindName: '의원',
  category: '의원',
  sidoName: '서울',
  sgguName: '중구',
  emdongName: '태평로1가',
  postNo: '04524',
  addr: '서울특별시 중구 세종대로 110',
  phone: null,
  url: null,
  openedDate: '2010-03-02',
  doctorCount: 2,
  geoSource: 'api',
};

const store: LifeMapItemType = {
  layer: 'store',
  id: 'MA0101202209A0000001',
  lat: 37.5666,
  lng: 126.9781,
  name: '시청약국',
  branch: null,
  kind: 'pharmacy',
  sclsName: '약국',
  ksicName: null,
  sggName: '중구',
  umdName: '태평로1가',
  roadAddr: '서울특별시 중구 세종대로 110',
  lotAddr: null,
  bldName: null,
  floor: '1',
};

const cctv: LifeMapItemType = {
  layer: 'cctv',
  id: 'C-1',
  lat: 37.5665,
  lng: 126.978,
  purpose: '생활방범',
  orgCode: '3000000',
  orgName: '서울 중구청',
  roadAddr: '서울특별시 중구 세종대로 110',
  lotAddr: null,
  cameraCount: 2,
  pixels: 200,
  direction: null,
  keepDays: 30,
  installedYm: '201312',
  phone: null,
  baseDate: '2026-07-30',
};

let asked = 0;
const serveStatus = (status: LifeMapStatusResultType) =>
  server.use(
    http.get(STATUS_URL, () => {
      asked += 1;
      return HttpResponse.json(status);
    }),
  );

// 페이지(LifeMapPage)처럼 상태를 먼저 조회해 두는 자리 — 푸터가 받는 그 조회다.
const PageStatus = () => {
  useLifeMapStatus();
  return null;
};

const renderCard = (item: LifeMapItemType, { withPage = false } = {}) => {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return render(
    <QueryClientProvider client={queryClient}>
      {withPage && <PageStatus />}
      <LifeDetailCard item={item} distM={null} onBack={() => {}} onFlyTo={() => {}} />
    </QueryClientProvider>,
  );
};

// 상세의 '기준일' 줄 값(없으면 null).
const baseDateRow = (): string | null => {
  const label = within(screen.getByTestId('life-detail')).queryByText('기준일');
  return label?.nextElementSibling?.textContent ?? null;
};

beforeEach(() => {
  asked = 0;
});

describe('LifeDetailCard — 기준일 줄', () => {
  it('병의원 — 항목에 없는 기준일을 레이어 기준일로 같은 모양의 줄에', async () => {
    serveStatus(statusOf({ hospital: '2026-12-26', store: '2026-09-30' }));
    renderCard(hospital);
    expect(screen.getByRole('heading', { name: '시청앞의원' })).toBeInTheDocument();
    await waitFor(() => expect(baseDateRow()).toBe('2026-12-26'));
  });

  it('생활편의 — 상가 자료의 기준일(분기 파일)', async () => {
    serveStatus(statusOf({ hospital: '2026-12-26', store: '2026-09-30' }));
    renderCard(store);
    await waitFor(() => expect(baseDateRow()).toBe('2026-09-30'));
  });

  it('기준일을 모르면 줄을 빼고 지어내지 않는다 — 레이어 기준일이 비었거나 상태 조회가 실패', async () => {
    serveStatus(statusOf({ hospital: null, store: '2026-09-30' }));
    const first = renderCard(hospital);
    await waitFor(() => expect(asked).toBe(1));
    expect(screen.getByText('총의사수')).toBeInTheDocument();
    expect(baseDateRow()).toBeNull();
    first.unmount();

    server.use(
      http.get(STATUS_URL, () => {
        asked += 1;
        return HttpResponse.json({ statusCode: 500, error: 'Internal Server Error', message: 'boom' }, { status: 500 });
      }),
    );
    renderCard(store);
    expect(screen.getByText('업소번호')).toBeInTheDocument();
    // 실패 응답을 받은 뒤에도 줄이 없다.
    await waitFor(() => expect(asked).toBe(2));
    expect(baseDateRow()).toBeNull();
  });

  it('요청이 늘지 않는다 — 페이지(푸터)가 이미 받은 상태 조회를 함께 쓴다', async () => {
    serveStatus(statusOf({ hospital: '2026-12-26', store: '2026-09-30' }));
    renderCard(store, { withPage: true });
    await waitFor(() => expect(baseDateRow()).toBe('2026-09-30'));
    expect(asked).toBe(1);
  });

  it('CCTV(화장실도 같다)는 레이어 값이 아니라 항목 자신의 기준일 그대로', async () => {
    serveStatus(statusOf({ cctv: '2026-08-31' }));
    renderCard(cctv);
    await waitFor(() => expect(asked).toBe(1));
    expect(baseDateRow()).toBe('2026-07-30');
  });
});
