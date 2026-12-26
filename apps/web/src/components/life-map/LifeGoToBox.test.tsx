import { beforeEach, describe, expect, it } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { http, HttpResponse } from 'msw';
import { server } from '~/test/msw';
import { useLifeMapRecentStore } from '~/stores/lifeMapRecentStore';
import { LifeGoToBox } from './LifeGoToBox';

// 지역 이동 옴니박스의 원격 검색 타이밍 — 버스 정류장 검색도 이제 서버 정류소 자료에서 먼저 찾아(서울시 API 한도 안 씀)
// 지하철(로컬 DB)·주소 검색과 같은 디바운스로 보낸다(2026-12-27 — 예전엔 버스만 450ms + 조합 중 낱자모 대기).
// 실제 타이머로 본다(디바운스 250ms).

const FETCHED_AT = '2026-10-05T00:00:00.000Z';
const seen = { subway: [] as string[], bus: [] as string[] };

const useHandlers = () =>
  server.use(
    http.get('/api/v1/subway/stations/search', ({ request }) => {
      seen.subway.push(new URL(request.url).searchParams.get('q') ?? '');
      return HttpResponse.json({ items: [], total: 0, fetchedAt: FETCHED_AT, source: 'db' });
    }),
    http.get('/api/v1/bus/stations/search', ({ request }) => {
      seen.bus.push(new URL(request.url).searchParams.get('q') ?? '');
      return HttpResponse.json({ items: [], total: 0, fetchedAt: FETCHED_AT, source: 'db' });
    }),
    http.get('/api/v1/life-map/search', () => HttpResponse.json({ q: '', items: [], enabled: false, fetchedAt: FETCHED_AT })),
  );

const renderBox = () => {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <LifeGoToBox open onOpenChange={() => {}} savedLocation={null} onGo={() => {}} />
    </QueryClientProvider>,
  );
};

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

beforeEach(() => {
  window.localStorage.clear();
  useLifeMapRecentStore.setState({ items: [] });
  seen.subway = [];
  seen.bus = [];
  useHandlers();
});

describe('LifeGoToBox — 버스 정류장 검색 타이밍', () => {
  it('버스도 다른 칸과 같은 디바운스 — 타이핑 중의 중간 값은 건너뛰고 멈춘 값으로 한 번', async () => {
    renderBox();
    const input = screen.getByTestId('life-goto-input');
    fireEvent.change(input, { target: { value: '강남' } });
    fireEvent.change(input, { target: { value: '강남역' } });
    await waitFor(() => {
      expect(seen.bus).toEqual(['강남역']);
      expect(seen.subway).toEqual(['강남역']);
    });
  });

  it('잠깐 멈춘 중간 값도 지하철과 똑같이 나간다(버스만 더 기다리지 않는다)', async () => {
    renderBox();
    const input = screen.getByTestId('life-goto-input');
    fireEvent.change(input, { target: { value: '강남' } });
    await waitFor(() => {
      expect(seen.subway).toEqual(['강남']);
      expect(seen.bus).toEqual(['강남']);
    });
    // 한 번 더 멈출 만큼 기다려도 같은 값은 다시 보내지 않는다.
    await sleep(320);
    expect(seen.bus).toEqual(['강남']);
  });
});
