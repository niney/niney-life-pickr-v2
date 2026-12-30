import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { User } from '@repo/api-contract';
import { useAuthStore } from '@repo/shared';
import { PublicSidebar } from './PublicSidebar';

// 드로어(lg 아래) — 상단바와 같은 메뉴 설정: 메인 6개 위에, 더보기 세 묶음을 같은 제목(생활·여행·야외·재미·운세)으로.
// 로그인 사용자에겐 메뉴 끝에 '내 기록' 묶음(계정 메뉴와 같은 목록). 하단엔 계정(로그인 링크 또는 이메일·관리자·로그아웃)과
// 테마 토글 — 상단바가 md 아래 폭에서 둘을 내려놓는 자리다(md+ 숨김은 CSS 라 여기선 안 본다).

const renderSidebar = (onClose = () => {}, path = '/') => {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[path]}>
        <PublicSidebar open onClose={onClose} />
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

const groupLinks = (name: string) =>
  within(screen.getByRole('group', { name }))
    .getAllByRole('link')
    .map((a) => a.textContent);

describe('PublicSidebar', () => {
  beforeEach(() => {
    useAuthStore.setState({ token: null, user: null, isGuest: false });
  });

  it('로그아웃: 하단에 로그인 링크 + 테마 토글, 메뉴는 그대로 · 내 기록 없음', () => {
    renderSidebar();
    const account = screen.getByTestId('sidebar-account');
    expect(within(account).getByRole('link', { name: '로그인' })).toHaveAttribute('href', '/login');
    expect(within(account).getByRole('button', { name: /모드로$/ })).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: '내 기록' })).toBeNull();
    expect(screen.queryByRole('link', { name: '내 정산' })).toBeNull();
    expect(screen.getByRole('link', { name: '일상지도' })).toHaveAttribute('href', '/life-map');
    expect(screen.getByRole('link', { name: '대기질' })).toHaveAttribute('href', '/air');
  });

  it('로그인 링크는 지금 주소를 next 로', () => {
    renderSidebar(() => {}, '/hiking?mountain=42');
    expect(within(screen.getByTestId('sidebar-account')).getByRole('link', { name: '로그인' })).toHaveAttribute(
      'href',
      `/login?next=${encodeURIComponent('/hiking?mountain=42')}`,
    );
  });

  it('메뉴 — 메인 6개 뒤에 상단바 더보기와 같은 세 묶음 제목', () => {
    renderSidebar();
    const nav = screen.getByRole('navigation', { name: '전체 메뉴' });
    expect(
      within(nav)
        .getAllByRole('link')
        .slice(0, 6)
        .map((a) => a.textContent),
    ).toEqual(['홈', '맛집', '식단', '대중교통', '일상지도', '날씨']);
    expect(groupLinks('생활')).toEqual(['주차', '대기질', '집값']);
    // '여행'(AI 허브 여행로그)은 관리자에게만(2026-12-27, 서면 확인 전까지).
    expect(groupLinks('여행·야외')).toEqual(['휴게소', '등산', '바다']);
    expect(groupLinks('재미·운세')).toEqual(['타로', '사주(C)', '사주(G)']);
  });

  it("관리자에게는 '여행·야외'에 여행도", () => {
    useAuthStore.setState({ token: 't', user: admin, isGuest: false });
    renderSidebar();
    expect(groupLinks('여행·야외')).toEqual(['여행', '휴게소', '등산', '바다']);
  });

  it('지금 화면의 메뉴를 현재로 표시 — 대중교통은 /bus·/subway 둘 다', () => {
    renderSidebar(() => {}, '/subway');
    expect(screen.getByRole('link', { name: '대중교통' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('link', { name: '홈' })).not.toHaveAttribute('aria-current');
  });

  it('로그인(ADMIN): 메뉴 끝 내 기록(정산·타로·사주 C·G) + 하단 이메일·관리자·로그아웃 — 항목을 누르면 드로어를 닫는다', () => {
    const onClose = vi.fn();
    useAuthStore.setState({ token: 't', user: admin, isGuest: false });
    renderSidebar(onClose);
    expect(groupLinks('내 기록')).toEqual(['내 정산', '내 타로 기록', '내 사주(C) 기록', '내 사주(G) 보관함']);
    expect(screen.getByRole('link', { name: '내 타로 기록' })).toHaveAttribute('href', '/me/tarot');

    const account = screen.getByTestId('sidebar-account');
    expect(account).toHaveTextContent('admin@example.com');
    expect(within(account).queryByRole('link', { name: '로그인' })).toBeNull();
    expect(within(account).getByRole('link', { name: '관리자' })).toHaveAttribute('href', '/admin');
    expect(within(account).getByRole('button', { name: '로그아웃' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('link', { name: '내 정산' }));
    expect(onClose).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('link', { name: '바다' }));
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it("건강식단은 따로 두지 않는다 — '식단' 하나가 로그인 전에는 건강식단 목록으로, 로그인하면 식단 홈으로", () => {
    const { unmount } = renderSidebar();
    expect(screen.queryByRole('link', { name: '건강식단' })).toBeNull();
    expect(screen.getByRole('link', { name: '식단' })).toHaveAttribute('href', '/meal/stories');
    unmount();
    useAuthStore.setState({ token: 't', user: { ...admin, role: 'USER' }, isGuest: false });
    renderSidebar();
    expect(screen.queryByRole('link', { name: '건강식단' })).toBeNull();
    expect(screen.getByRole('link', { name: '식단' })).toHaveAttribute('href', '/meal');
  });

  it('일반 사용자(USER)에겐 관리자 항목이 없다', () => {
    useAuthStore.setState({ token: 't', user: { ...admin, role: 'USER' }, isGuest: false });
    renderSidebar();
    const account = screen.getByTestId('sidebar-account');
    expect(screen.getByRole('link', { name: '내 정산' })).toBeInTheDocument();
    expect(within(account).queryByRole('link', { name: '관리자' })).toBeNull();
  });

  it('닫혀 있으면 inert — 화면 밖으로 밀어 둔 메뉴가 Tab 순서에 끼지 않게', () => {
    const queryClient = new QueryClient();
    const { container } = render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter>
          <PublicSidebar open={false} onClose={() => {}} />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    expect(container.querySelector('aside')).toHaveAttribute('inert');
  });
});
