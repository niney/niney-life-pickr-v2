import {
  Building2,
  Bus,
  CloudSun,
  Coffee,
  Compass,
  Footprints,
  Home,
  MapPinned,
  Mountain,
  Receipt,
  Salad,
  Sparkles,
  SquareParking,
  UtensilsCrossed,
  Waves,
  Wind,
  type LucideIcon,
} from 'lucide-react';

// 사이트 메뉴 설정 한 곳(2026-12-27) — 상단바(PublicTopBar: 메인 + '더보기' 펼침), 드로어(PublicSidebar: 같은 묶음 제목),
// 계정 메뉴(AccountMenu)와 드로어의 '내 기록'이 모두 여기서 읽는다. 예전엔 상단바·드로어에 같은 15개 배열이 두 벌이었고
// (드로어엔 '내 타로 기록'이 빠져 있었다), 상단바가 15개를 한 줄에 늘어놓아 폭 1024·1100px 에서 1,148px 로 넘쳐 가로로
// 스크롤되고 '로그인'이 화면 밖으로 밀렸다(운영 실측 — 1180px 부터 정상).

export interface SiteMenuItem {
  to: string;
  label: string;
  icon: LucideIcon;
  /** 정확히 이 주소일 때만 활성(홈). */
  end?: boolean;
  /** 한 메뉴가 여러 경로를 대표할 때 활성 판정 경로들('대중교통' = /bus·/subway). 없으면 to 와 그 아래 주소. */
  match?: string[];
  /** 로그인 전에 갈 곳 — '식단'은 로그인 전에는 건강식단 목록(식단의 공개 얼굴)으로 간다. */
  guestTo?: string;
  /** 관리자에게만 보인다 — '여행'(AI 허브 여행로그 — 서면 확인 전까지, 2026-12-27). 메뉴 묶음은 moreMenuFor 로 거른다. */
  adminOnly?: boolean;
}

export interface SiteMenuGroup {
  title: string;
  items: SiteMenuItem[];
}

/** 메인 — 상단바(lg+)에 늘 보이는 것. 이 순서대로 그린다. */
export const MAIN_MENU: SiteMenuItem[] = [
  { to: '/', label: '홈', icon: Home, end: true },
  { to: '/restaurants-v2', label: '맛집', icon: UtensilsCrossed },
  // 건강식단은 따로 두지 않는다(2026-11-10) — 식단 안에서 맥락으로 보이고, 로그인 전에는 '식단'이 건강식단 목록으로 간다.
  { to: '/meal', label: '식단', icon: Salad, guestTo: '/meal/stories', match: ['/meal'] },
  { to: '/bus', label: '대중교통', icon: Bus, match: ['/bus', '/subway'] },
  { to: '/life-map', label: '일상지도', icon: MapPinned },
  { to: '/weather', label: '날씨', icon: CloudSun },
];

/** 더보기 — 상단바에선 '더보기 ▾' 펼침 메뉴, 드로어에선 묶음 제목 아래. */
export const MORE_MENU: SiteMenuGroup[] = [
  {
    title: '생활',
    items: [
      { to: '/parking', label: '주차', icon: SquareParking },
      { to: '/air', label: '대기질', icon: Wind },
      { to: '/housing', label: '집값', icon: Building2 },
    ],
  },
  {
    title: '여행·야외',
    items: [
      { to: '/travel/jeju', label: '여행', icon: Footprints, match: ['/travel'], adminOnly: true },
      // 일상지도의 휴게소 목록(노선 안 고름, restAreaView REST_ROUTE_ALL) — 레이어가 기본 꺼짐이라 여기 없으면 있는 줄 모른다.
      { to: '/life-map?rr=all', label: '휴게소', icon: Coffee },
      { to: '/hiking', label: '등산', icon: Mountain },
      { to: '/sea', label: '바다', icon: Waves },
    ],
  },
  {
    title: '재미·운세',
    items: [
      { to: '/tarot', label: '타로', icon: Sparkles },
      { to: '/saju-c', label: '사주(C)', icon: Compass },
      { to: '/saju-g', label: '사주(G)', icon: Sparkles },
    ],
  },
];

/** 내 기록 — 로그인 사용자에게만. 상단바 계정 메뉴(md+)와 드로어(md 아래)가 같이 쓴다. */
export const MY_RECORDS: SiteMenuGroup = {
  title: '내 기록',
  items: [
    { to: '/me/settlements', label: '내 정산', icon: Receipt },
    { to: '/me/tarot', label: '내 타로 기록', icon: Sparkles },
    { to: '/me/saju-c', label: '내 사주(C) 기록', icon: Compass },
    { to: '/me/saju-g', label: '내 사주(G) 보관함', icon: Sparkles },
  ],
};

/** 그 사람에게 보일 '더보기' 묶음 — 관리자 전용 메뉴를 빼고, 비는 묶음은 통째로. 상단바 더보기·드로어·홈 메뉴 격자가 같이 쓴다. */
export const moreMenuFor = (isAdmin: boolean): SiteMenuGroup[] =>
  isAdmin
    ? MORE_MENU
    : MORE_MENU.map((group) => ({ ...group, items: group.items.filter((item) => !item.adminOnly) })).filter(
        (group) => group.items.length > 0,
      );

const isUnder = (pathname: string, base: string): boolean =>
  pathname === base || pathname.startsWith(`${base}/`);

export const isMenuItemActive = (item: SiteMenuItem, pathname: string): boolean =>
  item.end ? pathname === item.to : (item.match ?? [item.to]).some((base) => isUnder(pathname, base));

/** 지금 화면이 '더보기' 안 메뉴인지 — 상단바의 '더보기'를 활성으로 보인다. */
export const isMoreMenuActive = (pathname: string): boolean =>
  MORE_MENU.some((group) => group.items.some((item) => isMenuItemActive(item, pathname)));

export const menuItemHref = (item: SiteMenuItem, signedIn: boolean): string =>
  signedIn ? item.to : (item.guestTo ?? item.to);

/**
 * 로그인 화면 주소 — 로그인 뒤 지금 주소로 돌아오게 ?next= 를 붙인다(LoginPage 가 이 사이트 안 경로만 받는다). 로그인 화면
 * 자신에선 새로 붙이지 않고(지금 주소 그대로), 홈(돌아갈 곳의 기본값)에선 생략한다. 메뉴의 '로그인' 링크와 로그인이 필요한
 * 화면의 가드(App LoginRedirect)가 쓴다.
 */
export const loginHref = ({ pathname, search }: { pathname: string; search: string }): string => {
  const here = `${pathname}${search}`;
  if (pathname === '/login') return here; // 이미 로그인 화면 — 붙은 next 를 그대로 둔다.
  return here === '/' ? '/login' : `/login?next=${encodeURIComponent(here)}`;
};
