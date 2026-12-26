import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation, useNavigate, type InitialEntry } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { http, HttpResponse } from 'msw';
import type { User } from '@repo/api-contract';
import { useAuthStore } from '@repo/shared';
import { server } from '~/test/msw';
import { LoginPage, type LoginRouteState } from './LoginPage';

// 로그인 화면 — 로그인·가입이 성공하면 ?next= 로(로그인 화면은 기록에서 바꿔치기), 가드(App LoginRedirect)가 실어 보낸
// router state 는 그대로 돌려준다. '바로 시작하기'는 가드로 왔으면 그 화면 대신 앞 화면으로(없으면 홈), 아니면 next 로.
// 가드는 기록을 바꿔치기(replace)로 넘어와 '앞 화면이 있는지'를 BrowserRouter 가 history.state.idx 에 적은 값으로 본다 —
// 여기선 MemoryRouter 라 그 값을 직접 적어 흉내 낸다.

const me: User = {
  id: 'u1',
  email: 'me@example.com',
  role: 'USER',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

// 도착 화면 — 주소와 받은 router state, 그리고 '뒤로'(기록 확인용).
const Landing = () => {
  const location = useLocation();
  const navigate = useNavigate();
  return (
    <div>
      <p data-testid="where">{`${location.pathname}${location.search}`}</p>
      <p data-testid="state">{JSON.stringify(location.state ?? null)}</p>
      <button type="button" onClick={() => navigate(-1)}>
        브라우저 뒤로
      </button>
    </div>
  );
};

const renderLogin = (entries: InitialEntry[]) => {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={entries} initialIndex={entries.length - 1}>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="*" element={<Landing />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
};

const loginAt = (search: string, state?: LoginRouteState): InitialEntry => ({ pathname: '/login', search, state });

const fillAndSubmit = () => {
  fireEvent.change(screen.getByPlaceholderText('email'), { target: { value: me.email } });
  const password = screen.getByPlaceholderText(/^password/);
  fireEvent.change(password, { target: { value: 'password123' } });
  fireEvent.keyDown(password, { key: 'Enter' });
};

const where = () => screen.getByTestId('where').textContent;

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
  useAuthStore.setState({ token: null, user: null, isGuest: false });
  server.use(
    http.post('/api/v1/auth/login', () => HttpResponse.json({ token: 'tok', user: me })),
    http.post('/api/v1/auth/register', () => HttpResponse.json({ token: 'tok', user: me }, { status: 201 })),
  );
});

afterEach(() => {
  window.history.replaceState(null, '');
});

describe('로그인·가입 성공', () => {
  it('next 로 가며 로그인 화면은 기록에서 바꿔치기 — 가드가 실어 보낸 state 를 그대로 돌려준다', async () => {
    const nextState = { presetTitle: '제주에서 뭐 먹지?' };
    renderLogin(['/before', loginAt('?next=%2Fvote%2Fnew', { guard: true, nextState })]);
    fillAndSubmit();

    expect(await screen.findByTestId('where')).toHaveTextContent('/vote/new');
    expect(JSON.parse(screen.getByTestId('state').textContent ?? 'null')).toEqual(nextState);
    expect(useAuthStore.getState().token).toBe('tok');

    fireEvent.click(screen.getByRole('button', { name: '브라우저 뒤로' }));
    expect(where()).toBe('/before');
  });

  it('가입도 같은 길 — next 로', async () => {
    renderLogin([loginAt('?next=%2Fsea%3Ftab%3Dfishing')]);
    fireEvent.click(screen.getByRole('button', { name: '회원가입' }));
    fillAndSubmit();
    expect(await screen.findByTestId('where')).toHaveTextContent('/sea?tab=fishing');
  });

  it('next 가 없거나 이 사이트 밖 주소면 홈으로', async () => {
    renderLogin([loginAt('?next=%2F%2Fevil.example%2Fx')]);
    fillAndSubmit();
    expect(await screen.findByTestId('where')).toHaveTextContent(/^\/$/);
  });

  it('실패하면 서버 문구를 그대로 — 로그인 화면에 머문다', async () => {
    server.use(
      http.post('/api/v1/auth/login', () =>
        HttpResponse.json(
          { statusCode: 401, error: 'Error', message: '이메일 또는 비밀번호가 맞지 않아요' },
          { status: 401 },
        ),
      ),
    );
    renderLogin([loginAt('?next=%2Fme%2Ftarot')]);
    fillAndSubmit();
    expect(await screen.findByRole('alert')).toHaveTextContent('이메일 또는 비밀번호가 맞지 않아요');
    expect(screen.queryByTestId('where')).toBeNull();
  });
});

describe('바로 시작하기', () => {
  const startGuest = () => fireEvent.click(screen.getByRole('button', { name: '바로 시작하기 →' }));

  it('메뉴의 로그인 링크로 왔으면(가드 아님) next 로 — 로그인 화면은 기록에서 바꿔치기', async () => {
    renderLogin(['/before', loginAt('?next=%2Fsea')]);
    startGuest();
    expect(await screen.findByTestId('where')).toHaveTextContent('/sea');
    expect(useAuthStore.getState().isGuest).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: '브라우저 뒤로' }));
    expect(where()).toBe('/before');
  });

  it('next 도 가드도 없으면 홈으로', async () => {
    renderLogin([loginAt('')]);
    startGuest();
    expect(await screen.findByTestId('where')).toHaveTextContent(/^\/$/);
  });

  it('가드로 왔으면 그 화면(로그인 없이는 다시 튕긴다) 대신 앞 화면으로', async () => {
    // 앞 화면에서 넘어온 기록 — BrowserRouter 라면 idx 1.
    window.history.replaceState({ idx: 1 }, '');
    renderLogin(['/travel/plan', loginAt('?next=%2Fvote%2Fnew', { guard: true, nextState: { presetTitle: 'x' } })]);
    startGuest();
    expect(await screen.findByTestId('where')).toHaveTextContent('/travel/plan');
  });

  it('가드로 왔는데 앞 화면이 없으면(주소로 바로 들어옴) 홈으로', async () => {
    renderLogin([loginAt('?next=%2Fme%2Ftarot', { guard: true })]);
    startGuest();
    expect(await screen.findByTestId('where')).toHaveTextContent(/^\/$/);
  });
});
