import { useEffect, useId } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { LogIn, LogOut, ShieldCheck, X } from 'lucide-react';
import { useAuthStore, useLogout } from '@repo/shared';
import { ThemeToggle } from '~/components/ThemeToggle';
import {
  isMenuItemActive,
  loginHref,
  MAIN_MENU,
  menuItemHref,
  moreMenuFor,
  MY_RECORDS,
  type SiteMenuGroup,
  type SiteMenuItem,
} from '~/components/siteMenu';
import { cn } from '~/lib/utils';

const ROW = 'flex items-center gap-3 rounded-md px-3 py-2 text-sm font-medium transition-colors';
const ROW_ACTIVE = 'bg-primary text-primary-foreground';
const ROW_IDLE = 'text-muted-foreground hover:bg-accent hover:text-accent-foreground';

interface Props {
  open: boolean;
  onClose: () => void;
}

interface RowProps {
  item: SiteMenuItem;
  signedIn: boolean;
  pathname: string;
  onClose: () => void;
}

const MenuRow = ({ item, signedIn, pathname, onClose }: RowProps) => {
  const active = isMenuItemActive(item, pathname);
  const Icon = item.icon;
  return (
    <Link
      to={menuItemHref(item, signedIn)}
      aria-current={active ? 'page' : undefined}
      onClick={onClose}
      className={cn(ROW, active ? ROW_ACTIVE : ROW_IDLE)}
    >
      <Icon aria-hidden className="size-4" />
      {item.label}
    </Link>
  );
};

// 묶음 — 상단바 '더보기'와 같은 제목(생활·여행·야외·재미·운세)과 내 기록.
const MenuGroup = ({ group, className, ...row }: Omit<RowProps, 'item'> & { group: SiteMenuGroup; className?: string }) => {
  const titleId = useId();
  return (
    <div role="group" aria-labelledby={titleId} className={cn('flex flex-col gap-1 pt-3', className)}>
      <p id={titleId} className="px-3 pb-0.5 text-xs font-medium text-muted-foreground">
        {group.title}
      </p>
      {group.items.map((item) => (
        <MenuRow key={item.to} item={item} {...row} />
      ))}
    </div>
  );
};

// 모바일·태블릿(lg 미만) 드로어 — 상단바의 메뉴가 lg 부터 가로로 펼쳐지므로 그 아래 폭에서 메뉴를 맡는다. 메뉴는 상단바와
// 같은 설정(siteMenu): 메인 6개 위에, 더보기 세 묶음을 같은 제목으로. 하단엔 계정·테마: 상단바가 md 아래 폭에선 둘을
// 내려놓기 때문(PublicTopBar 폭 예산 메모) — md+ 에선 상단바에 있으니 여기선 숨겨 중복 노출을 피한다. 로그인 사용자의
// '내 기록'(계정 메뉴와 같은 목록)도 md 아래에서만, 하단 대신 메뉴 끝 묶음으로 둔다 — 하단은 스크롤되지 않아 네 줄이
// 더해지면 가로 모드처럼 낮은 화면에서 메뉴 자리가 거의 남지 않는다.
export const PublicSidebar = ({ open, onClose }: Props) => {
  const location = useLocation();
  const { pathname } = location;
  const user = useAuthStore((s) => s.user);
  const logout = useLogout();
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const row = { signedIn: !!user, pathname, onClose };

  return (
    <div className={cn('lg:hidden', !open && 'pointer-events-none')}>
      <div
        className={cn(
          'fixed inset-0 z-40 bg-black/40 transition-opacity',
          open ? 'opacity-100' : 'opacity-0',
        )}
        onClick={onClose}
      />
      {/* 닫혀 있을 땐 inert — 화면 밖으로 밀어 둔 메뉴가 Tab 순서·읽기 순서에 끼지 않게. */}
      <aside
        inert={!open}
        className={cn(
          'fixed inset-y-0 left-0 z-50 flex w-64 flex-col border-r bg-card transition-transform',
          open ? 'translate-x-0' : '-translate-x-full',
        )}
      >
        <div className="flex h-14 shrink-0 items-center justify-between border-b px-4">
          <span className="text-base font-semibold">🎲 Life Pickr</span>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex size-8 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-accent-foreground"
            aria-label="닫기"
          >
            <X className="size-4" />
          </button>
        </div>
        {/* 가로 모드 등 낮은 화면에서도 하단 계정 영역이 밀려나지 않게 메뉴만 스크롤. */}
        <nav aria-label="전체 메뉴" className="flex flex-1 flex-col gap-1 overflow-y-auto px-3 py-4">
          {MAIN_MENU.map((item) => (
            <MenuRow key={item.to} item={item} {...row} />
          ))}
          {moreMenuFor(user?.role === 'ADMIN').map((group) => (
            <MenuGroup key={group.title} group={group} {...row} />
          ))}
          {user && <MenuGroup group={MY_RECORDS} className="md:hidden" {...row} />}
        </nav>
        <div className="shrink-0 border-t px-3 py-3 md:hidden" data-testid="sidebar-account">
          {user ? (
            <>
              <p className="truncate px-3 pb-1 text-xs text-muted-foreground" title={user.email}>
                {user.email}
              </p>
              {user.role === 'ADMIN' && (
                <Link to="/admin" onClick={onClose} className={cn(ROW, ROW_IDLE)}>
                  <ShieldCheck className="size-4" />
                  관리자
                </Link>
              )}
              <button
                type="button"
                onClick={() => {
                  onClose();
                  logout.mutate();
                }}
                className={cn(ROW, ROW_IDLE, 'w-full')}
              >
                <LogOut className="size-4" />
                로그아웃
              </button>
            </>
          ) : (
            // 로그인 뒤 지금 화면으로 돌아오게 ?next=(siteMenu loginHref).
            <Link to={loginHref(location)} onClick={onClose} className={cn(ROW, ROW_IDLE)}>
              <LogIn className="size-4" />
              로그인
            </Link>
          )}
          <div className="mt-1 flex items-center justify-between px-3 py-1 text-sm text-muted-foreground">
            <span>테마</span>
            <ThemeToggle />
          </div>
        </div>
      </aside>
    </div>
  );
};
