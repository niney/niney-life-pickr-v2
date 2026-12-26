import { useId } from 'react';
import { Link } from 'react-router-dom';
import { ChevronDown, CircleUserRound, LogOut, ShieldCheck } from 'lucide-react';
import { buttonVariants } from '~/components/ui/button';
import { cn } from '~/lib/utils';
import { MENU_ITEM_CLASS, useMenuDisclosure } from './menuDisclosure';
import { MY_RECORDS } from './siteMenu';

// 상단바 계정 메뉴(md+) — 로그인 사용자의 이메일·내 기록·관리자·로그아웃을 버튼 하나로 접는다.
// 이메일 + 버튼 2~3개를 가로로 늘어놓으면 lg(1024) 폭에서 NAV·내 위치 칩과 겹쳐 넘쳤다
// (PublicTopBar 의 폭 예산 메모). 외부 헤드리스 라이브러리 없이 바깥 클릭·ESC·항목 선택·주소 이동으로 닫는 단순
// 디스클로저 — '더보기'와 같은 동작(menuDisclosure). 내 기록 목록은 드로어와 같은 설정(siteMenu MY_RECORDS).
// 이메일은 xl+ 에서만 트리거에 같이 보이고, 그 아래 폭에선 패널 머리에만 둔다.

interface Props {
  email: string;
  isAdmin: boolean;
  onLogout: () => void;
}

export const AccountMenu = ({ email, isAdmin, onLogout }: Props) => {
  const { open, toggle, close, rootRef, triggerRef, panelRef, onBlur, onKeyDown } = useMenuDisclosure();
  const panelId = useId();

  return (
    <div ref={rootRef} className="relative" onBlur={onBlur} onKeyDown={onKeyDown}>
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="true"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        aria-label={`계정 메뉴 (${email})`}
        onClick={toggle}
        className={cn(buttonVariants({ variant: 'ghost', size: 'sm' }), 'gap-1.5 px-2')}
      >
        <CircleUserRound className="size-4" />
        <span className="hidden max-w-[12rem] truncate text-muted-foreground xl:inline">{email}</span>
        <ChevronDown
          className={cn('size-3.5 text-muted-foreground transition-transform', open && 'rotate-180')}
        />
      </button>
      {open && (
        <div
          id={panelId}
          ref={panelRef}
          tabIndex={-1}
          data-testid="account-menu"
          className="absolute right-0 top-full z-50 mt-1 w-60 rounded-md border bg-popover p-1 text-popover-foreground shadow-md outline-none"
        >
          <p className="truncate px-2 py-1.5 text-xs text-muted-foreground" title={email}>
            {email}
          </p>
          <div role="group" aria-labelledby={`${panelId}-records`}>
            <p id={`${panelId}-records`} className="px-2 pb-0.5 pt-1 text-xs font-medium text-muted-foreground">
              {MY_RECORDS.title}
            </p>
            {MY_RECORDS.items.map((item) => {
              const Icon = item.icon;
              return (
                <Link key={item.to} to={item.to} onClick={close} className={MENU_ITEM_CLASS}>
                  <Icon aria-hidden className="size-4 text-muted-foreground" />
                  {item.label}
                </Link>
              );
            })}
          </div>
          {isAdmin && (
            <Link to="/admin" onClick={close} className={MENU_ITEM_CLASS}>
              <ShieldCheck className="size-4 text-muted-foreground" />
              관리자
            </Link>
          )}
          <div className="my-1 h-px bg-border" role="separator" />
          <button
            type="button"
            onClick={() => {
              close();
              onLogout();
            }}
            className={MENU_ITEM_CLASS}
          >
            <LogOut className="size-4 text-muted-foreground" />
            로그아웃
          </button>
        </div>
      )}
    </div>
  );
};
