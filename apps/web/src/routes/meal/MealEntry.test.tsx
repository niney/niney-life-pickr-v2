import { Suspense } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { configure, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation, type InitialEntry } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { http, HttpResponse } from 'msw';
import type { User } from '@repo/api-contract';
import { useAuthStore } from '@repo/shared';
import { server } from '~/test/msw';
import { LoginPage } from '../LoginPage';
import { MealEntry } from './MealEntry';

// 식단 들머리의 로그인 가드(2026-12-27) — 사이트의 다른 가드(App LoginRedirect)와 같은 규칙: 로그인 전 식단 주소는
// /login?next=<그 주소> 로 기록 없이 넘기고, 그 화면이 받았던 router state 를 nextState 로 실어(guard 표시와 함께) 로그인 뒤
// 그대로 돌려받는다(예전엔 next 없이 /login 이라 로그인 뒤 늘 홈). 로그인 전 건강식단(MealStoryApp)의 세 화면 밖 주소도 같다.
// 이야기의 [로그인하고 …] 단추가 붙여 보내는 ?next= 는 가드가 아니다 — 로그인하면 그 장면으로 돌아온다.
// 식단 셸(MealApp)은 화면이 무거워 가짜로 바꾼다 — 돌아온 주소와 받은 router state 를 찍는다.

// 조각(lazy)을 처음 불러오는 테스트가 바쁠 때 기본 1초를 넘기지 않게(MealStory.test.tsx 와 같은 까닭).
configure({ asyncUtilTimeout: 5000 });

vi.mock('./MealApp', async () => {
  const React = await import('react');
  const { useLocation: useLoc } = await import('react-router-dom');
  const MealAppProbe = () => {
    const location = useLoc();
    return React.createElement(
      'div',
      null,
      React.createElement('p', null, '식단 셸'),
      React.createElement('p', { 'data-testid': 'shell-where' }, `${location.pathname}${location.search}`),
      React.createElement('p', { 'data-testid': 'shell-state' }, JSON.stringify(location.state ?? null)),
    );
  };
  return { default: MealAppProbe };
});

const me: User = {
  id: 'u1',
  email: 'me@example.com',
  role: 'USER',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

// 로그인 화면 자리 — 넘어온 주소와 router state.
const LoginProbe = () => {
  const location = useLocation();
  return (
    <>
      <p data-testid="where">{`${location.pathname}${location.search}`}</p>
      <p data-testid="state">{JSON.stringify(location.state ?? null)}</p>
    </>
  );
};

const renderAt = (entries: InitialEntry[], login: 'probe' | 'page' = 'probe') =>
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false } } })}
    >
      <MemoryRouter initialEntries={entries} initialIndex={entries.length - 1}>
        <Suspense fallback={null}>
          <Routes>
            <Route path="/meal/*" element={<MealEntry />} />
            <Route path="/login" element={login === 'page' ? <LoginPage /> : <LoginProbe />} />
          </Routes>
        </Suspense>
      </MemoryRouter>
    </QueryClientProvider>,
  );

const loginWith = () => {
  fireEvent.change(screen.getByPlaceholderText('email'), { target: { value: me.email } });
  const password = screen.getByPlaceholderText(/^password/);
  fireEvent.change(password, { target: { value: 'password123' } });
  fireEvent.keyDown(password, { key: 'Enter' });
};

const stateOf = (testId: string): unknown => JSON.parse(screen.getByTestId(testId).textContent ?? 'null');

// 입력 화면으로 넘기던 것처럼 주소에 없는 router state(식단 들머리는 속을 보지 않고 그대로 나른다).
const handed = { mealEntry: { opening: 'fresh', ask: { quick: { name: '저염 토마토 스파게티' } } } };

beforeEach(() => {
  window.localStorage.clear();
  useAuthStore.setState({ token: null, user: null, isGuest: false });
  server.use(http.post('/api/v1/auth/login', () => HttpResponse.json({ token: 'tok', user: me })));
});

afterEach(() => {
  delete window.ReactNativeWebView;
  useAuthStore.setState({ token: null, user: null, isGuest: false });
});

describe('식단 들머리 — 로그인 가드', () => {
  it('로그인 전 식단 주소는 /login?next=<그 주소> 로 — 받았던 router state 를 nextState 로 싣고 가드 표시', async () => {
    renderAt([{ pathname: '/meal/records', search: '?view=week', state: handed }]);
    expect(await screen.findByTestId('where')).toHaveTextContent(`/login?next=${encodeURIComponent('/meal/records?view=week')}`);
    expect(stateOf('state')).toEqual({ guard: true, nextState: handed });
  });

  it('식단 홈(/meal)도 — 로그인 뒤 사이트 홈이 아니라 식단으로', async () => {
    renderAt(['/meal']);
    expect(await screen.findByTestId('where')).toHaveTextContent(`/login?next=${encodeURIComponent('/meal')}`);
    expect(stateOf('state')).toEqual({ guard: true, nextState: null });
  });

  it('로그인하면 그 주소로 돌아와 받았던 state 그대로 식단 셸이 뜬다', async () => {
    renderAt([{ pathname: '/meal/new', state: handed }], 'page');
    loginWith();
    expect(await screen.findByText('식단 셸')).toBeInTheDocument();
    expect(screen.getByTestId('shell-where')).toHaveTextContent('/meal/new');
    expect(stateOf('shell-state')).toEqual(handed);
  });

  it('로그인했으면 가드 없이 식단 셸 — 앱 WebView 안이어도 이야기가 아닌 식단 주소는 셸', async () => {
    useAuthStore.setState({ token: 't', user: me, isGuest: false });
    window.ReactNativeWebView = { postMessage: () => {} };
    renderAt(['/meal/records']);
    expect(await screen.findByText('식단 셸')).toBeInTheDocument();
    expect(screen.queryByTestId('where')).toBeNull();
  });
});

describe('건강식단(로그인 전) — 로그인으로 보낼 때도 돌아올 주소', () => {
  it('세 화면(목록·이야기·레시피) 밖 주소는 같은 규칙으로 로그인 — next 와 가드 표시', async () => {
    renderAt([{ pathname: '/meal/stories/sodium-test/recipe/more', state: handed }]);
    expect(await screen.findByTestId('where')).toHaveTextContent(
      `/login?next=${encodeURIComponent('/meal/stories/sodium-test/recipe/more')}`,
    );
    expect(stateOf('state')).toEqual({ guard: true, nextState: handed });
  });

  it('이야기의 [로그인하고 …]가 붙인 ?next= 는 그대로 — 로그인하면 그 장면으로(식단 셸 안의 이야기)', async () => {
    const scene = '/meal/stories/sodium-test?s=4';
    renderAt([`/login?next=${encodeURIComponent(scene)}`], 'page');
    loginWith();
    expect(await screen.findByText('식단 셸')).toBeInTheDocument();
    expect(screen.getByTestId('shell-where')).toHaveTextContent(scene);
  });
});
