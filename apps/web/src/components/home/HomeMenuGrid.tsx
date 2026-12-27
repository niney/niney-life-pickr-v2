import { useId } from 'react';
import { Link } from 'react-router-dom';
import { useAuthStore } from '@repo/shared';
import {
  MAIN_MENU,
  menuItemHref,
  moreMenuFor,
  type SiteMenuGroup,
  type SiteMenuItem,
} from '~/components/siteMenu';
import { HOME_FUN_PATHS } from './funCards';

// 홈 전체 메뉴 격자(2026-12-27) — 상단바·드로어와 같은 설정(siteMenu)의 메인과 '더보기' 묶음을 아이콘+이름 칸으로. lg 아래
// 폭에선 메뉴가 드로어(햄버거) 안에만 있어 첫 화면에서 맛집·타로·사주 말고는 갈 곳이 보이지 않았다. 홈 자신은 빼고, 아래 카드 줄(HomeFunCards —
// 타로·사주)이 맡는 메뉴도 뺀다 — 비는 묶음('재미·운세')은 통째로. 로그인 전 '식단'은 상단바·드로어처럼 건강식단 목록으로
// (menuItemHref — guestTo). 로그인 판정도 그 둘과 같은 user 기준.
// 칸 크기는 폭마다 한 벌: 휴대폰 4칸, sm 부터 6칸(메인) = 3칸 묶음 둘을 한 줄에 — 묶음 사이 간격을 칸 간격과 같게 둬 한 격자로 읽힌다.

const MAIN_ITEMS: readonly SiteMenuItem[] = MAIN_MENU.filter((item) => item.to !== '/');
// 관리자 전용 메뉴('여행')는 관리자에게만 — 상단바·드로어와 같은 moreMenuFor.
const moreGroups = (isAdmin: boolean): SiteMenuGroup[] =>
  moreMenuFor(isAdmin)
    .map((group) => ({ ...group, items: group.items.filter((item) => !HOME_FUN_PATHS.has(item.to)) }))
    .filter((group) => group.items.length > 0);

const MenuTile = ({ item, signedIn }: { item: SiteMenuItem; signedIn: boolean }) => {
  const Icon = item.icon;
  return (
    <li>
      <Link
        to={menuItemHref(item, signedIn)}
        className="flex h-full flex-col items-center justify-center gap-1.5 rounded-xl border bg-card px-1 py-3 text-xs font-medium transition-colors hover:border-primary/40 hover:bg-accent/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <Icon aria-hidden className="size-5 text-muted-foreground" />
        <span className="whitespace-nowrap">{item.label}</span>
      </Link>
    </li>
  );
};

const MenuGroup = ({ group, signedIn }: { group: SiteMenuGroup; signedIn: boolean }) => {
  const titleId = useId();
  return (
    <div role="group" aria-labelledby={titleId}>
      <h3 id={titleId} className="mb-2 px-0.5 text-xs font-medium text-muted-foreground">
        {group.title}
      </h3>
      <ul className="grid grid-cols-4 gap-2 sm:grid-cols-3">
        {group.items.map((item) => (
          <MenuTile key={item.to} item={item} signedIn={signedIn} />
        ))}
      </ul>
    </div>
  );
};

export const HomeMenuGrid = ({ className }: { className?: string }) => {
  const signedIn = useAuthStore((s) => !!s.user);
  const isAdmin = useAuthStore((s) => s.user?.role === 'ADMIN');
  const titleId = useId();
  return (
    <nav aria-labelledby={titleId} className={className}>
      <h2 id={titleId} className="mb-3 text-lg font-bold tracking-tight">
        전체 메뉴
      </h2>
      <ul className="grid grid-cols-4 gap-2 sm:grid-cols-6">
        {MAIN_ITEMS.map((item) => (
          <MenuTile key={item.to} item={item} signedIn={signedIn} />
        ))}
      </ul>
      <div className="mt-4 grid gap-x-2 gap-y-4 sm:grid-cols-2">
        {moreGroups(isAdmin).map((group) => (
          <MenuGroup key={group.title} group={group} signedIn={signedIn} />
        ))}
      </div>
    </nav>
  );
};
