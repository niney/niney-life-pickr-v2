import type { QueryClient } from '@tanstack/react-query';
import {
  hikingMountainsQuery,
  isLpEmbedded,
  mapPublicConfigQuery,
  mealStoryQuery,
  restaurantPublicInsightsQuery,
  restaurantPublicQuery,
} from '@repo/shared';
import { canPlayMotion, loadStoryView, storyViewOf, wantsMotion } from '~/routes/meal-story/storyView';

// 첫 진입 미리 받기 — 처음 연 주소가 무거운 화면이면, 그 화면의 코드 조각과 주 데이터를 엔트리가 뜨자마자 함께 받기 시작한다
// (2026-12 프론트 성능 검토). 그냥 두면 엔트리 → 화면 코드 → 화면을 그린 뒤에야 데이터 → (맛집 공유 링크는) 상세 코드까지
// 줄줄이 기다렸다. 운영은 요청 하나가 0.3초 안팎(Cloudflare 미국 거점 경유)이라 단계마다 그만큼 늦었다 — 맛집 공유 링크는 상세
// 코드가 1.8초, 등산은 산 목록이 1.5초에야 출발했다(휴대폰 조건 실측).
// 같은 import·같은 조회 설정(shared 의 xxxQuery)이라 화면이 뒤에 부를 때는 이미 받는 중인 것을 이어 쓴다. 맛집 공유 링크의 대표
// 사진은 서버가 HTML 에 미리받기로 건다(friendly restaurant-preview).
// 첫 진입만 다룬다 — 앱 안에서 옮겨 갈 때는 엔트리가 이미 떠 있고 화면 코드도 대개 받아 둔 뒤다. 주소 규칙은 App.tsx·MealApp 의
// Route 와 같게 둔다(바뀌면 여기도).

export type EntryRoute =
  | { kind: 'restaurant'; page: 'list' | 'map'; placeId: string }
  | { kind: 'hiking' }
  | { kind: 'story'; slug: string; player: boolean };

const decodeSegment = (segment: string): string | null => {
  try {
    return decodeURIComponent(segment) || null;
  } catch {
    return null;
  }
};

/** 첫 주소가 미리 받을 화면인가 — 아니면 null. */
export const matchEntryRoute = (pathname: string): EntryRoute | null => {
  const path = pathname.replace(/\/+$/, '');
  // 맛집 상세 — 공유·SEO 대표 주소 /r/:id 와 /restaurants-v2/:id 는 지도 화면(RestaurantsV2Page), /restaurants/:id 는 목록 화면.
  const restaurant = /^\/(r|restaurants|restaurants-v2)\/([^/]+)$/.exec(path);
  if (restaurant) {
    const placeId = decodeSegment(restaurant[2]!);
    return placeId ? { kind: 'restaurant', page: restaurant[1] === 'restaurants' ? 'list' : 'map', placeId } : null;
  }
  if (path === '/hiking') return { kind: 'hiking' };
  // 건강식단 이야기(공유 링크로 들어온다)와 그 레시피.
  const story = /^\/meal\/stories\/([^/]+)(\/recipe)?$/.exec(path);
  if (story) {
    const slug = decodeSegment(story[1]!);
    return slug ? { kind: 'story', slug, player: !story[2] } : null;
  }
  return null;
};

// 받다가 실패해도 조용히 — 화면이 자기 차례에 다시 받고, 오류도 거기서 보인다.
const quiet = (): undefined => undefined;

const prefersReducedMotion = (): boolean =>
  typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** main.tsx 가 API 설정(configureApi)을 마친 뒤, 첫 렌더 전에 한 번 부른다. */
export const preloadEntryRoute = (
  location: { pathname: string; search: string },
  qc: QueryClient,
  { signedIn }: { signedIn: boolean },
): void => {
  const route = matchEntryRoute(location.pathname);
  if (!route) return;
  switch (route.kind) {
    case 'restaurant':
      // 목록·지도 화면 코드와 그 안의 상세 코드(중첩 lazy — 그냥 두면 바깥 화면을 그린 뒤에야 출발한다), 상세·인사이트·지도 키.
      void (route.page === 'list' ? import('~/routes/RestaurantsPage') : import('~/routes/RestaurantsV2Page')).catch(quiet);
      void import('~/routes/RestaurantDetailRoute').catch(quiet);
      void qc.prefetchQuery(restaurantPublicQuery(route.placeId));
      void qc.prefetchQuery(restaurantPublicInsightsQuery(route.placeId));
      void qc.prefetchQuery(mapPublicConfigQuery());
      return;
    case 'hiking':
      void import('~/routes/HikingPage').catch(quiet);
      void qc.prefetchQuery(hikingMountainsQuery());
      void qc.prefetchQuery(mapPublicConfigQuery());
      return;
    case 'story': {
      // 로그인했으면 식단 셸(MealApp) 안에, 아니거나 앱 WebView 안이면 셸 없이(MealStoryApp) 뜬다(MealEntry). 셸 안에서도 이야기 화면은 MealStoryApp 조각.
      if (signedIn && !isLpEmbedded()) void import('~/routes/meal/MealApp').catch(quiet);
      void import('~/routes/meal-story/MealStoryApp').catch(quiet);
      // 부팅 직후에는 내 정보(역할)를 받기 전이라 화면(useMealStory)도 'public' 키로 시작한다 — 관리자면 받은 뒤 다시 받는다.
      const story = qc.fetchQuery(mealStoryQuery(route.slug, 'public'));
      if (!route.player) {
        void story.catch(quiet);
        return;
      }
      // 응답이 오자마자 그 이야기의 화면(영상·바다·냉장고) 코드를 받기 시작한다 — 재생기는 그림체를 모르면 기다린다(MealStoryPlayer).
      const view = new URLSearchParams(location.search).get('view');
      void story
        .then((data) => {
          if (wantsMotion({ view, reduced: prefersReducedMotion(), available: canPlayMotion() })) {
            void loadStoryView(storyViewOf(data)).catch(quiet);
          }
        })
        .catch(quiet);
      return;
    }
  }
};
