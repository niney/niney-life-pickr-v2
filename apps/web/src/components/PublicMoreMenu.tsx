import { useId } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { ChevronDown } from 'lucide-react';
import { cn } from '~/lib/utils';
import { MENU_ITEM_CLASS, useMenuDisclosure } from './menuDisclosure';
import { useAuthStore } from '@repo/shared';
import { isMenuItemActive, isMoreMenuActive, menuItemHref, moreMenuFor } from './siteMenu';

// 상단바(lg+) '더보기 ▾' — 메인 6개 밖의 메뉴를 세 묶음(생활·여행·야외·재미·운세)으로 펼친다(2026-12-27). 지금 화면이 이 안
// 메뉴면 '더보기'를 활성으로 보인다. 여닫기·키보드는 계정 메뉴와 같은 디스클로저(menuDisclosure).

interface Props {
  signedIn: boolean;
  /** 메인 메뉴 링크와 같은 모양(상단바가 넘긴다). */
  className: string;
}

export const PublicMoreMenu = ({ signedIn, className }: Props) => {
  const { pathname } = useLocation();
  const { open, toggle, close, rootRef, triggerRef, panelRef, onBlur, onKeyDown } = useMenuDisclosure();
  const panelId = useId();
  const active = isMoreMenuActive(pathname);
  const isAdmin = useAuthStore((s) => s.user?.role === 'ADMIN');

  return (
    <div ref={rootRef} className="relative" onBlur={onBlur} onKeyDown={onKeyDown}>
      <button
        ref={triggerRef}
        type="button"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        // 지금 화면이 이 묶음 안이라는 표시 — 메인 메뉴의 aria-current="page" 와 짝.
        aria-current={active ? 'true' : undefined}
        onClick={toggle}
        className={cn(
          className,
          'inline-flex items-center gap-0.5',
          active || open ? 'text-foreground' : 'text-muted-foreground hover:text-foreground',
        )}
      >
        더보기
        <ChevronDown
          aria-hidden
          className={cn('size-3.5 transition-transform', open && 'rotate-180')}
        />
      </button>
      {open && (
        <div
          id={panelId}
          ref={panelRef}
          tabIndex={-1}
          data-testid="more-menu"
          className="absolute left-0 top-full z-50 mt-1 grid w-max grid-cols-3 gap-1 rounded-md border bg-popover p-2 text-popover-foreground shadow-md outline-none"
        >
          {moreMenuFor(isAdmin).map((group, i) => (
            <div key={group.title} role="group" aria-labelledby={`${panelId}-g${i}`} className="min-w-32">
              <p id={`${panelId}-g${i}`} className="px-2 pb-1 pt-0.5 text-xs font-medium text-muted-foreground">
                {group.title}
              </p>
              {group.items.map((item) => {
                const itemActive = isMenuItemActive(item, pathname);
                const Icon = item.icon;
                return (
                  <Link
                    key={item.to}
                    to={menuItemHref(item, signedIn)}
                    aria-current={itemActive ? 'page' : undefined}
                    onClick={close}
                    className={cn(MENU_ITEM_CLASS, itemActive && 'bg-accent font-medium text-accent-foreground')}
                  >
                    <Icon aria-hidden className="size-4 text-muted-foreground" />
                    {item.label}
                  </Link>
                );
              })}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
