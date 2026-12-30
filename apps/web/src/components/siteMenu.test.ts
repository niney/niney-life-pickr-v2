import { describe, expect, it } from 'vitest';
import { REST_ROUTE_ALL } from './life-map/restAreaView';
import {
  isMenuItemActive,
  isMoreMenuActive,
  loginHref,
  MAIN_MENU,
  menuItemHref,
  MORE_MENU,
  MY_RECORDS,
  type SiteMenuItem,
} from './siteMenu';

// 사이트 메뉴 설정 한 곳 — 메인 6개·더보기 세 묶음·내 기록, 활성 판정, 로그인 전 갈 곳, 로그인 링크의 next.

const byLabel = (label: string): SiteMenuItem => {
  const item = [...MAIN_MENU, ...MORE_MENU.flatMap((g) => g.items)].find((i) => i.label === label);
  if (!item) throw new Error(`메뉴 없음: ${label}`);
  return item;
};

describe('메뉴 구성', () => {
  it('메인 6개 — 홈 · 맛집 · 식단 · 대중교통 · 일상지도 · 날씨 순서', () => {
    expect(MAIN_MENU.map((i) => i.label)).toEqual(['홈', '맛집', '식단', '대중교통', '일상지도', '날씨']);
  });

  it('더보기 세 묶음 — 생활(주차·대기질·집값) / 여행·야외(여행·휴게소·등산·바다) / 재미·운세(타로·사주(C)·사주(G))', () => {
    expect(MORE_MENU.map((g) => [g.title, g.items.map((i) => i.label)])).toEqual([
      ['생활', ['주차', '대기질', '집값']],
      ['여행·야외', ['여행', '휴게소', '등산', '바다']],
      ['재미·운세', ['타로', '사주(C)', '사주(G)']],
    ]);
  });

  it('예전 15개 메뉴와 휴게소가 메인·더보기에 빠짐없이 한 번씩', () => {
    const all = [...MAIN_MENU, ...MORE_MENU.flatMap((g) => g.items)].map((i) => i.to);
    expect(new Set(all).size).toBe(all.length);
    expect([...all].sort()).toEqual(
      [
        '/', '/restaurants-v2', '/bus', '/parking', '/life-map', '/life-map?rr=all', '/hiking', '/housing', '/travel/jeju',
        '/weather', '/sea', '/air', '/tarot', '/saju-c', '/saju-g', '/meal',
      ].sort(),
    );
  });

  it('내 기록 — 정산·타로·사주(C)·사주(G)', () => {
    expect(MY_RECORDS.title).toBe('내 기록');
    expect(MY_RECORDS.items.map((i) => [i.label, i.to])).toEqual([
      ['내 정산', '/me/settlements'],
      ['내 타로 기록', '/me/tarot'],
      ['내 사주(C) 기록', '/me/saju-c'],
      ['내 사주(G) 보관함', '/me/saju-g'],
    ]);
  });
});

describe('활성 판정', () => {
  it('홈은 정확히 / 에서만, 나머지는 그 주소와 아래 주소', () => {
    expect(isMenuItemActive(byLabel('홈'), '/')).toBe(true);
    expect(isMenuItemActive(byLabel('홈'), '/weather')).toBe(false);
    expect(isMenuItemActive(byLabel('맛집'), '/restaurants-v2/123')).toBe(true);
    expect(isMenuItemActive(byLabel('맛집'), '/restaurants-v2x')).toBe(false);
  });

  it('한 메뉴가 여러 경로를 대표 — 대중교통(/bus·/subway), 여행(/travel), 식단(/meal)', () => {
    expect(isMenuItemActive(byLabel('대중교통'), '/subway')).toBe(true);
    expect(isMenuItemActive(byLabel('대중교통'), '/bus')).toBe(true);
    expect(isMenuItemActive(byLabel('여행'), '/travel/plan')).toBe(true);
    expect(isMenuItemActive(byLabel('식단'), '/meal/stories')).toBe(true);
  });

  it('휴게소 목록은 일상지도 안이라 일상지도가 활성이다', () => {
    expect(byLabel('휴게소').to).toBe(`/life-map?rr=${REST_ROUTE_ALL}`);
    expect(isMenuItemActive(byLabel('일상지도'), '/life-map')).toBe(true);
    expect(isMoreMenuActive('/life-map')).toBe(false);
  });

  it("더보기 — 지금 화면이 그 안 메뉴일 때만", () => {
    expect(isMoreMenuActive('/parking')).toBe(true);
    expect(isMoreMenuActive('/travel/plan')).toBe(true);
    expect(isMoreMenuActive('/saju-g/pair')).toBe(true);
    expect(isMoreMenuActive('/weather')).toBe(false);
    expect(isMoreMenuActive('/')).toBe(false);
    expect(isMoreMenuActive('/me/tarot')).toBe(false);
  });
});

describe('링크', () => {
  it("'식단'은 로그인 전에는 건강식단 목록으로, 로그인하면 식단 홈으로", () => {
    expect(menuItemHref(byLabel('식단'), false)).toBe('/meal/stories');
    expect(menuItemHref(byLabel('식단'), true)).toBe('/meal');
    expect(menuItemHref(byLabel('주차'), false)).toBe('/parking');
  });

  it('로그인 링크는 지금 주소를 next 로 — 로그인 화면에선 새로 붙이지 않고 홈에선 생략', () => {
    expect(loginHref({ pathname: '/travel/plan', search: '?region=jeju' })).toBe(
      `/login?next=${encodeURIComponent('/travel/plan?region=jeju')}`,
    );
    expect(loginHref({ pathname: '/me/tarot', search: '' })).toBe('/login?next=%2Fme%2Ftarot');
    expect(loginHref({ pathname: '/', search: '?tab=rank' })).toBe(`/login?next=${encodeURIComponent('/?tab=rank')}`);
    expect(loginHref({ pathname: '/', search: '' })).toBe('/login');
    expect(loginHref({ pathname: '/login', search: '?next=%2Fsea' })).toBe('/login?next=%2Fsea');
  });
});
