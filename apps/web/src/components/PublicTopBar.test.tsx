import { beforeEach, describe, expect, it } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { http, HttpResponse } from 'msw';
import type { User } from '@repo/api-contract';
import { useAirLocationStore, useAuthStore } from '@repo/shared';
import { server } from '~/test/msw';
import { PublicTopBar } from './PublicTopBar';

// 상단바 — 왼쪽은 메인 6개(홈 · 맛집 · 식단 · 대중교통 · 일상지도 · 날씨) + '더보기 ▾'(생활·여행·야외·재미·운세 세 묶음을
// 펼친다), 오른쪽은 로그아웃이면 로그인 링크(?next=지금 주소), 로그인이면 계정 메뉴 하나(이메일 · 내 기록 · 관리자(ADMIN) ·
// 로그아웃). 폭별 숨김(md 아래선 사이드바로, 메뉴는 lg 부터)은 CSS 라 jsdom 에선 보지 않고 구조·링크·역할만 본다.

const Where = () => {
  const { pathname, search } = useLocation();
  return <div data-testid="where">{`${pathname}${search}`}</div>;
};

const renderBar = (path = '/') => {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[path]}>
        <PublicTopBar onMenuClick={() => {}} />
        <Where />
      </MemoryRouter>
    </QueryClientProvider>,
  );
};

const admin: User = {
  id: 'u1',
  email: 'admin@example.com',
  role: 'ADMIN',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

const signIn = (user: User = admin) => {
  server.use(http.get('/api/v1/air/location', () => HttpResponse.json({ location: null })));
  useAuthStore.setState({ token: 't', user, isGuest: false });
};

const moreButton = () => screen.getByRole('button', { name: '더보기' });

describe('PublicTopBar', () => {
  beforeEach(() => {
    window.localStorage.clear();
    useAuthStore.setState({ token: null, user: null, isGuest: false });
    useAirLocationStore.setState({ location: null });
  });

  it('로그아웃: 로그인 링크 + 테마 토글, 계정 메뉴 없음 · 저장 위치 없으면 칩도 없음', () => {
    renderBar();
    // 홈에선 next 를 붙이지 않는다(돌아갈 곳의 기본값).
    expect(screen.getByRole('link', { name: '로그인' })).toHaveAttribute('href', '/login');
    expect(screen.getByRole('button', { name: /모드로$/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /계정 메뉴/ })).toBeNull();
    expect(screen.queryByTestId('my-location-chip')).toBeNull();
    expect(screen.getByRole('link', { name: '일상지도' })).toHaveAttribute('href', '/life-map');
  });

  it('로그인 링크는 지금 주소를 next 로 — 로그인 뒤 이 화면으로 돌아온다', () => {
    renderBar('/travel/plan?region=jeju');
    expect(screen.getByRole('link', { name: '로그인' })).toHaveAttribute(
      'href',
      `/login?next=${encodeURIComponent('/travel/plan?region=jeju')}`,
    );
  });

  it('메인 6개 + 더보기 — 더보기 안 메뉴는 펼치기 전엔 없다', () => {
    renderBar();
    const nav = screen.getByRole('navigation', { name: '주 메뉴' });
    expect(within(nav).getAllByRole('link').map((a) => a.textContent)).toEqual([
      '홈',
      '맛집',
      '식단',
      '대중교통',
      '일상지도',
      '날씨',
    ]);
    expect(within(nav).getByRole('button', { name: '더보기' })).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByTestId('more-menu')).toBeNull();
    expect(screen.queryByRole('link', { name: '주차' })).toBeNull();
  });

  it("건강식단은 따로 두지 않는다 — '식단' 하나가 로그인 전에는 건강식단 목록으로, 로그인하면 식단 홈으로", () => {
    const { unmount } = renderBar();
    expect(screen.queryByRole('link', { name: '건강식단' })).toBeNull();
    expect(screen.getByRole('link', { name: '식단' })).toHaveAttribute('href', '/meal/stories');
    unmount();
    signIn();
    renderBar();
    expect(screen.queryByRole('link', { name: '건강식단' })).toBeNull();
    expect(screen.getByRole('link', { name: '식단' })).toHaveAttribute('href', '/meal');
  });

  it('더보기를 펼치면 세 묶음 제목과 링크 — 하나를 누르면 그리로 가고 닫히며, 더보기가 활성', () => {
    renderBar('/weather');
    fireEvent.click(moreButton());
    expect(moreButton()).toHaveAttribute('aria-expanded', 'true');
    const panel = screen.getByTestId('more-menu');
    const hrefs = (group: string) =>
      within(within(panel).getByRole('group', { name: group }))
        .getAllByRole('link')
        .map((a) => [a.textContent, a.getAttribute('href')]);
    expect(hrefs('생활')).toEqual([
      ['주차', '/parking'],
      ['대기질', '/air'],
      ['집값', '/housing'],
    ]);
    // '여행'(AI 허브 여행로그)은 관리자에게만(2026-12-27, 서면 확인 전까지).
    expect(hrefs('여행·야외')).toEqual([
      ['휴게소', '/life-map?rr=all'],
      ['등산', '/hiking'],
      ['바다', '/sea'],
    ]);
    expect(hrefs('재미·운세')).toEqual([
      ['타로', '/tarot'],
      ['사주(C)', '/saju-c'],
      ['사주(G)', '/saju-g'],
    ]);
    expect(screen.getByRole('link', { name: '날씨' })).toHaveAttribute('aria-current', 'page');
    expect(moreButton()).not.toHaveAttribute('aria-current');

    fireEvent.click(within(panel).getByRole('link', { name: '바다' }));
    expect(screen.getByTestId('where').textContent).toBe('/sea');
    expect(screen.queryByTestId('more-menu')).toBeNull();
    expect(moreButton()).toHaveAttribute('aria-expanded', 'false');
    expect(moreButton()).toHaveAttribute('aria-current', 'true');
    expect(screen.getByRole('link', { name: '날씨' })).not.toHaveAttribute('aria-current');
  });

  it('지금 화면이 더보기 안 메뉴면 처음부터 더보기가 활성 — 펼치면 그 항목도 현재 표시', () => {
    renderBar('/hiking/course/1');
    expect(moreButton()).toHaveAttribute('aria-current', 'true');
    fireEvent.click(moreButton());
    expect(within(screen.getByTestId('more-menu')).getByRole('link', { name: '등산' })).toHaveAttribute(
      'aria-current',
      'page',
    );
  });

  it("관리자에게는 더보기 '여행·야외'에 여행도 — 여행 화면에선 그 항목이 현재", () => {
    signIn();
    renderBar('/travel/plan');
    expect(moreButton()).toHaveAttribute('aria-current', 'true');
    fireEvent.click(moreButton());
    const panel = screen.getByTestId('more-menu');
    const travel = within(within(panel).getByRole('group', { name: '여행·야외' })).getAllByRole('link');
    expect(travel.map((a) => a.textContent)).toEqual(['여행', '휴게소', '등산', '바다']);
    expect(within(panel).getByRole('link', { name: '여행' })).toHaveAttribute('aria-current', 'page');
  });

  it('더보기 — Esc 로 닫히면 포커스가 더보기 단추로, 바깥을 눌러도 닫힘', () => {
    renderBar();
    fireEvent.click(moreButton());
    within(screen.getByTestId('more-menu')).getByRole('link', { name: '주차' }).focus();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByTestId('more-menu')).toBeNull();
    expect(moreButton()).toHaveFocus();

    fireEvent.click(moreButton());
    expect(screen.getByTestId('more-menu')).toBeInTheDocument();
    fireEvent.mouseDown(document.body);
    expect(screen.queryByTestId('more-menu')).toBeNull();
  });

  it('더보기 — 키보드: ↓↑·Home·End 로 항목 사이를 옮기고, 포커스가 메뉴 밖으로 나가면 닫힘', () => {
    renderBar();
    fireEvent.click(moreButton());
    moreButton().focus();
    const link = (name: string) => within(screen.getByTestId('more-menu')).getByRole('link', { name });

    fireEvent.keyDown(moreButton(), { key: 'ArrowDown' });
    expect(link('주차')).toHaveFocus();
    fireEvent.keyDown(link('주차'), { key: 'ArrowDown' });
    expect(link('대기질')).toHaveFocus();
    fireEvent.keyDown(link('대기질'), { key: 'End' });
    expect(link('사주(G)')).toHaveFocus();
    fireEvent.keyDown(link('사주(G)'), { key: 'ArrowDown' });
    expect(link('주차')).toHaveFocus();
    fireEvent.keyDown(link('주차'), { key: 'ArrowUp' });
    expect(link('사주(G)')).toHaveFocus();
    fireEvent.keyDown(link('사주(G)'), { key: 'Home' });
    expect(link('주차')).toHaveFocus();

    // 메뉴 안에서 옮겨 다닐 땐 열린 채, Tab 으로 메뉴 밖(로그인 링크)에 가면 닫힘.
    fireEvent.focusOut(link('주차'), { relatedTarget: link('집값') });
    expect(screen.getByTestId('more-menu')).toBeInTheDocument();
    fireEvent.focusOut(link('주차'), { relatedTarget: screen.getByRole('link', { name: '로그인' }) });
    expect(screen.queryByTestId('more-menu')).toBeNull();
  });

  it('로그인(ADMIN): 계정 메뉴 하나 — 열면 이메일·내 기록·관리자·로그아웃, ESC·바깥 클릭으로 닫힘', () => {
    signIn();
    renderBar();
    expect(screen.queryByRole('link', { name: '로그인' })).toBeNull();
    const trigger = screen.getByRole('button', { name: '계정 메뉴 (admin@example.com)' });
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByTestId('account-menu')).toBeNull();

    fireEvent.click(trigger);
    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    const menu = screen.getByTestId('account-menu');
    expect(menu).toHaveTextContent('admin@example.com');
    expect(
      within(within(menu).getByRole('group', { name: '내 기록' }))
        .getAllByRole('link')
        .map((a) => [a.textContent, a.getAttribute('href')]),
    ).toEqual([
      ['내 정산', '/me/settlements'],
      ['내 타로 기록', '/me/tarot'],
      ['내 사주(C) 기록', '/me/saju-c'],
      ['내 사주(G) 보관함', '/me/saju-g'],
    ]);
    expect(screen.getByRole('link', { name: '관리자' })).toHaveAttribute('href', '/admin');
    expect(screen.getByRole('button', { name: '로그아웃' })).toBeInTheDocument();

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByTestId('account-menu')).toBeNull();

    fireEvent.click(trigger);
    expect(screen.getByTestId('account-menu')).toBeInTheDocument();
    fireEvent.mouseDown(document.body);
    expect(screen.queryByTestId('account-menu')).toBeNull();
  });

  it('펼침 메뉴는 하나만 — 계정 메뉴를 열면 더보기가 닫힌다', () => {
    signIn();
    renderBar();
    fireEvent.click(moreButton());
    expect(screen.getByTestId('more-menu')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /계정 메뉴/ }));
    expect(screen.getByTestId('account-menu')).toBeInTheDocument();
    expect(screen.queryByTestId('more-menu')).toBeNull();
  });

  it('일반 사용자(USER)에겐 관리자 항목이 없다', () => {
    signIn({ ...admin, role: 'USER' });
    renderBar();
    fireEvent.click(screen.getByRole('button', { name: /계정 메뉴/ }));
    expect(screen.getByRole('link', { name: '내 정산' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: '관리자' })).toBeNull();
  });
});
