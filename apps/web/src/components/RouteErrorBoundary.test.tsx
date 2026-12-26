import { lazy, Suspense, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { reloadOnceForChunkError, resetChunkReloadState } from './chunkReload';
import { RouteErrorBoundary } from './RouteErrorBoundary';

// 화면 오류 경계 — 조각을 못 받으면 한 번만 자동 새로고침(60초 안 두 번째엔 단추), 그 밖의 오류는 다시 시도·홈으로,
// 오류 화면에서 다른 주소로 가면 걷힌다. 조각 실패는 실제 lazy 처럼 import 가 브라우저 문구로 거부되는 것으로 흉내 낸다.
// jsdom 의 location.reload 는 바꿀 수 없어 location 을 통째로 가짜로 둔다.

const RELOAD_AT_KEY = 'lp:chunk-reload-at';

const chunkError = () =>
  new TypeError('Failed to fetch dynamically imported module: http://localhost/assets/WeatherPage-Ab12Cd.js');

const stubReload = () => {
  const reload = vi.fn();
  vi.stubGlobal('location', { ...window.location, reload });
  return reload;
};

const Probe = () => {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  return (
    <>
      <div data-testid="location">{pathname}</div>
      <button type="button" onClick={() => navigate('/b')}>
        다른 화면으로
      </button>
    </>
  );
};

// 경계 밖에 Probe(주소·이동) — PublicLayout 의 상단바 메뉴처럼 오류 화면이 떠도 남는다.
const renderAt = (screenA: ReactNode) =>
  render(
    <MemoryRouter initialEntries={['/a']}>
      <Probe />
      <RouteErrorBoundary variant="page">
        <Suspense fallback={<p>불러오는 중</p>}>
          <Routes>
            <Route path="/" element={<p>홈 화면</p>} />
            <Route path="/a" element={screenA} />
            <Route path="/b" element={<p>B 화면</p>} />
          </Routes>
        </Suspense>
      </RouteErrorBoundary>
    </MemoryRouter>,
  );

beforeEach(() => {
  window.sessionStorage.clear();
  resetChunkReloadState();
  // 경계가 잡은 오류도 React 가 console.error 로 알린다 — 시험 출력만 조용히.
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('RouteErrorBoundary — 조각을 못 받은 오류', () => {
  it('처음이면 한 번만 자동 새로고침하고 받는 중을 보인다', async () => {
    const reload = stubReload();
    const Broken = lazy(() => Promise.reject(chunkError()));
    renderAt(<Broken />);

    expect(await screen.findByRole('status')).toHaveTextContent('새 버전을 받는 중…');
    expect(reload).toHaveBeenCalledTimes(1);
    expect(Number(window.sessionStorage.getItem(RELOAD_AT_KEY))).toBeGreaterThan(0);
    expect(screen.queryByRole('heading')).toBeNull();
  });

  it('새로고침 뒤 60초 안에 또 못 받으면 되풀이하지 않고 단추 — 누르면 새로고침', async () => {
    const reload = stubReload();
    // 방금 자동 새로고침해 새로 뜬 문서.
    window.sessionStorage.setItem(RELOAD_AT_KEY, String(Date.now() - 5_000));
    const Broken = lazy(() => Promise.reject(chunkError()));
    renderAt(<Broken />);

    expect(await screen.findByRole('heading', { name: '새 버전을 받지 못했어요' })).toBeInTheDocument();
    expect(reload).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: '다시 시도' })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: '새로고침' }));
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('지난 자동 새로고침이 60초보다 오래전이면 다시 한 번 자동으로', async () => {
    const reload = stubReload();
    window.sessionStorage.setItem(RELOAD_AT_KEY, String(Date.now() - 61_000));
    const Broken = lazy(() => Promise.reject(chunkError()));
    renderAt(<Broken />);

    expect(await screen.findByRole('status')).toHaveTextContent('새 버전을 받는 중…');
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('이미 새로고침을 걸어 둔 문서면 어떤 오류든 받는 중으로 둔다(내려가는 동안 오류 화면을 깜빡이지 않게)', () => {
    const reload = stubReload();
    expect(reloadOnceForChunkError()).toBe('reloading');
    const Throws = () => {
      throw new TypeError("Cannot read properties of undefined (reading 'WeatherPage')");
    };
    renderAt(<Throws />);

    expect(screen.getByRole('status')).toHaveTextContent('새 버전을 받는 중…');
    expect(screen.queryByRole('heading')).toBeNull();
    expect(reload).toHaveBeenCalledTimes(1);
  });
});

describe('RouteErrorBoundary — 그 밖의 오류', () => {
  it('다시 시도는 경계를 초기화해 화면을 다시 그린다 · 홈으로 링크 · 자동 새로고침 없음', () => {
    const reload = stubReload();
    let broken = true;
    const Flaky = () => {
      if (broken) throw new Error('boom');
      return <p>다시 그린 화면</p>;
    };
    renderAt(<Flaky />);

    expect(screen.getByRole('heading', { name: '문제가 생겨 이 화면을 그리지 못했어요' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '홈으로' })).toHaveAttribute('href', '/');
    expect(reload).not.toHaveBeenCalled();

    broken = false;
    fireEvent.click(screen.getByRole('button', { name: '다시 시도' }));
    expect(screen.getByText('다시 그린 화면')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: '문제가 생겨 이 화면을 그리지 못했어요' })).toBeNull();
  });

  it('오류 화면에서 다른 주소로 가면(메뉴·홈으로) 오류를 걷고 그 화면을 그린다', () => {
    stubReload();
    const AlwaysBroken = () => {
      throw new Error('boom');
    };
    renderAt(<AlwaysBroken />);
    expect(screen.getByRole('heading', { name: '문제가 생겨 이 화면을 그리지 못했어요' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '다른 화면으로' }));
    expect(screen.getByTestId('location').textContent).toBe('/b');
    expect(screen.getByText('B 화면')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: '문제가 생겨 이 화면을 그리지 못했어요' })).toBeNull();
  });

  it('홈으로를 누르면 홈 화면으로 — 경계도 풀린다', () => {
    stubReload();
    const AlwaysBroken = () => {
      throw new Error('boom');
    };
    renderAt(<AlwaysBroken />);
    fireEvent.click(screen.getByRole('link', { name: '홈으로' }));
    expect(screen.getByTestId('location').textContent).toBe('/');
    expect(screen.getByText('홈 화면')).toBeInTheDocument();
  });
});
