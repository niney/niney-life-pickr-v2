import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, useLocation, useNavigate } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useAirLocationStore, useAuthStore } from '@repo/shared';
import { resetChunkReloadState } from './components/chunkReload';
import { App } from './App';

// 사이트 뼈대(2026-12-27) — 없는 주소는 상단바를 둔 404, 옛 정산 공유 주소는 새 주소로, 화면 오류는 두 겹 경계(레이아웃 안
// 화면은 상단바를 둔 채 본문 자리만, 레이아웃 밖 화면은 화면 전체로). 화면 둘은 가짜로 바꿔 끼운다:
//   - 여행 인사이트(/travel/jeju, 레이아웃 안) — 그리다 던진다.
//   - 공유 정산(/s/:token, 레이아웃 밖) — 토큰을 보여 주고, 'broken' 이면 던진다.
// 조각 오류의 '한 번만 새로고침'은 경계 자체의 시험(components/RouteErrorBoundary.test.tsx)에서 본다.

vi.mock('./routes/TravelInsightsPage', () => ({
  TravelInsightsPage: () => {
    throw new Error('여행 화면 고장');
  },
}));

vi.mock('./routes/settlement/SharedSettlementPage', async () => {
  const { useParams } = await import('react-router-dom');
  return {
    SharedSettlementPage: () => {
      const { token } = useParams();
      if (token === 'broken') throw new Error('공유 화면 고장');
      return `공유 정산 ${token}`;
    },
  };
});

const BROKEN_HEADING = '문제가 생겨 이 화면을 그리지 못했어요';

const Probe = () => {
  const { pathname, search } = useLocation();
  const navigate = useNavigate();
  return (
    <>
      <div data-testid="location">{`${pathname}${search}`}</div>
      <button type="button" onClick={() => navigate('/no-such-page')}>
        없는 주소로
      </button>
    </>
  );
};

const renderApp = (path: string) => {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[path]}>
        <App />
        <Probe />
      </MemoryRouter>
    </QueryClientProvider>,
  );
};

const currentPath = () => screen.getByTestId('location').textContent;

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
  resetChunkReloadState();
  useAuthStore.setState({ token: null, user: null, isGuest: false });
  useAirLocationStore.setState({ location: null });
  // 상단바가 높이를 재려고 붙인다(jsdom 엔 없다).
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('없는 주소', () => {
  it('상단바를 둔 채 404 — 주소로 바로 들어왔으면 홈으로만(뒤로 가기는 사이트 밖이라)', () => {
    renderApp('/no-such-page');
    expect(screen.getByRole('heading', { name: '페이지를 찾을 수 없어요' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '메뉴 열기' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '홈으로' })).toHaveAttribute('href', '/');
    expect(screen.queryByRole('button', { name: '뒤로' })).toBeNull();
  });

  it('사이트 안에서 왔으면 뒤로도 — 누르면 앞 화면으로', () => {
    renderApp('/login');
    fireEvent.click(screen.getByRole('button', { name: '없는 주소로' }));
    expect(screen.getByRole('heading', { name: '페이지를 찾을 수 없어요' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '뒤로' }));
    expect(currentPath()).toBe('/login');
    expect(screen.queryByRole('heading', { name: '페이지를 찾을 수 없어요' })).toBeNull();
  });
});

describe('옛 정산 공유 주소', () => {
  it('/share/settlements/:token 은 /s/:token 으로 넘긴다 — 쿼리는 그대로', async () => {
    renderApp('/share/settlements/tok123?from=kakao');
    expect(await screen.findByText('공유 정산 tok123')).toBeInTheDocument();
    expect(currentPath()).toBe('/s/tok123?from=kakao');
  });
});

describe('화면 오류 경계', () => {
  beforeEach(() => {
    // 경계가 잡은 오류도 React 가 console.error 로 알린다 — 시험 출력만 조용히.
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  it('레이아웃 안 화면이 던지면 상단바를 둔 채 본문 자리만 — 다른 주소로 가면 걷힌다', async () => {
    renderApp('/travel/jeju');
    expect(await screen.findByRole('heading', { name: BROKEN_HEADING })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '메뉴 열기' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '없는 주소로' }));
    expect(screen.getByRole('heading', { name: '페이지를 찾을 수 없어요' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: BROKEN_HEADING })).toBeNull();
  });

  it('레이아웃 밖 화면(공유 정산)이 던지면 바깥 경계가 화면 전체로 받는다', async () => {
    renderApp('/s/broken');
    const heading = await screen.findByRole('heading', { name: BROKEN_HEADING });
    expect(heading.closest('main')).not.toBeNull();
    expect(screen.queryByRole('button', { name: '메뉴 열기' })).toBeNull();
    expect(screen.getByRole('button', { name: '다시 시도' })).toBeInTheDocument();
  });
});
