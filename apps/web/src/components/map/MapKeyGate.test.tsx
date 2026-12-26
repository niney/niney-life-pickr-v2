import { beforeEach, describe, expect, it } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { http, HttpResponse } from 'msw';
import { useAuthStore, useMapConfigState } from '@repo/shared';
import { server } from '~/test/msw';
import { MapKeyGate } from './MapKeyGate';

// 지도 키 관문(2026-12-27) — 대기·등산·집값·일상지도·주차·바다 지도 공용. 404 만 '준비 중'(관리자에게만 등록 안내),
// 네트워크·서버 오류는 한 번 더 묻고도 실패하면 '불러오지 못했어요 + 다시 시도', 받아 둔 키가 있는데 새로 받기만 실패하면
// 지도는 그대로 두고 '새로 받지 못했어요 · 다시 시도'. 전엔 실패가 모두 '키(vworld)가 설정되지 않아…'였다.

const PUBLIC = '/api/v1/settings/map/public';
const admin = {
  id: 'u1',
  email: 'admin@example.com',
  role: 'ADMIN' as const,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

let calls = 0;
type Reply = 'ok' | 'missing' | 'down' | 'offline';
let reply: Reply = 'ok';
const useConfigHandler = () =>
  server.use(
    http.get(PUBLIC, () => {
      calls += 1;
      if (reply === 'missing') return HttpResponse.json({ statusCode: 404, error: 'Not Found', message: '지도 키 없음' }, { status: 404 });
      if (reply === 'down') return HttpResponse.json({ statusCode: 502, error: 'Bad Gateway', message: 'restarting' }, { status: 502 });
      if (reply === 'offline') return HttpResponse.error();
      return HttpResponse.json({ provider: 'vworld', apiKey: 'test-key' });
    }),
  );

const Host = () => {
  const map = useMapConfigState();
  return (
    <MapKeyGate map={map} className="h-40">
      {(apiKey, notice) => (
        <div className="relative" data-testid="map">
          map:{apiKey}
          {notice}
        </div>
      )}
    </MapKeyGate>
  );
};

const renderGate = () => {
  // 조회 설정의 retry(서버 오류 1회)가 기본값 retry:false 를 이긴다 — 재시도 대기만 0 으로.
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, retryDelay: 0 } } });
  return {
    queryClient,
    ...render(
      <QueryClientProvider client={queryClient}>
        <Host />
      </QueryClientProvider>,
    ),
  };
};

beforeEach(() => {
  calls = 0;
  reply = 'ok';
  useAuthStore.setState({ token: null, user: null, isGuest: false });
  useConfigHandler();
});

describe('MapKeyGate', () => {
  it('받는 중엔 안내, 키가 오면 지도(children 에 키)', async () => {
    renderGate();
    expect(screen.getByTestId('map-key-gate')).toHaveAttribute('data-state', 'loading');
    expect(screen.getByText(/지도를 불러오는 중/)).toBeInTheDocument();
    expect(await screen.findByText('map:test-key')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /새로 받지 못했어요/ })).toBeNull();
  });

  it('404(키 미등록)는 "준비 중" — 다시 묻지 않고, 일반 사용자에겐 어드민 안내를 보이지 않는다', async () => {
    reply = 'missing';
    renderGate();
    expect(await screen.findByText('지도를 준비 중이에요.')).toBeInTheDocument();
    expect(screen.getByTestId('map-key-gate')).toHaveAttribute('data-state', 'missing');
    expect(screen.queryByText(/어드민 > 설정 > 지도/)).toBeNull();
    expect(screen.queryByRole('button', { name: '다시 시도' })).toBeNull();
    expect(calls).toBe(1);
  });

  it('404 — 관리자 계정이면 등록 안내를 덧붙인다', async () => {
    useAuthStore.setState({ token: 't', user: admin, isGuest: false });
    reply = 'missing';
    renderGate();
    expect(await screen.findByText('지도를 준비 중이에요.')).toBeInTheDocument();
    expect(screen.getByText(/어드민 > 설정 > 지도에서 키를 등록하세요/)).toBeInTheDocument();
  });

  it('서버 오류(502)는 한 번 더 묻고도 실패하면 "불러오지 못했어요" + 다시 시도 → 누르면 다시 받아 지도가 뜬다', async () => {
    reply = 'down';
    renderGate();
    expect(await screen.findByText('지도를 불러오지 못했어요.')).toBeInTheDocument();
    // 키 미설정 문구로 보이지 않는다.
    expect(screen.queryByText(/준비 중/)).toBeNull();
    expect(screen.queryByText(/설정되지 않아/)).toBeNull();
    expect(calls).toBe(2); // 첫 요청 + 자동 재시도 1회

    reply = 'ok';
    fireEvent.click(screen.getByRole('button', { name: '다시 시도' }));
    expect(await screen.findByText('map:test-key')).toBeInTheDocument();
    expect(calls).toBe(3);
  });

  it('네트워크 오류도 "불러오지 못했어요"(키 미설정 아님)', async () => {
    reply = 'offline';
    renderGate();
    expect(await screen.findByText('지도를 불러오지 못했어요.')).toBeInTheDocument();
    expect(screen.getByTestId('map-key-gate')).toHaveAttribute('data-state', 'error');
  });

  it('받아 둔 키가 있는데 새로 받기만 실패하면 지도는 그대로 + "새로 받지 못했어요 · 다시 시도" → 누르면 다시 받고 사라진다', async () => {
    const { queryClient } = renderGate();
    expect(await screen.findByText('map:test-key')).toBeInTheDocument();

    reply = 'down';
    await act(async () => {
      await queryClient.refetchQueries({ queryKey: ['settings', 'map', 'public'] });
    });
    const notice = await screen.findByRole('button', { name: /새로 받지 못했어요 · 다시 시도/ });
    expect(screen.getByText('map:test-key')).toBeInTheDocument();

    reply = 'ok';
    const before = calls;
    fireEvent.click(notice);
    await waitFor(() => expect(screen.queryByRole('button', { name: /새로 받지 못했어요/ })).toBeNull());
    expect(calls).toBe(before + 1);
    expect(screen.getByText('map:test-key')).toBeInTheDocument();
  });
});
