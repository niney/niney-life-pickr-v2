import { lazy } from 'react';
import { useLocation } from 'react-router-dom';
import { isLpEmbedded, useAuthStore } from '@repo/shared';
import { LoginRedirect } from '~/components/LoginRedirect';
import { MEAL_STORY_PATH } from './mealPaths';

// 식단(/meal/*) 들머리 — 로그인했으면 식단 하위 사이트(전용 셸과 화면들을 한 덩어리로 늦게 부른다 — 어드민과 같은 방식).
// 건강식단(목록·이야기·레시피)도 그 안에 뜬다 — 사이드 메뉴가 남아 식단을 떠나지 않는다.
// 로그인 전에는 건강식단(/meal/stories…)만 셸 없이 열어 준다 — 식단의 공개 얼굴이고(사이트 메뉴 '식단'이 로그인 전에는 목록으로
// 온다) 이야기는 공유 링크로 들어온다. 그 밖의 식단 주소는 로그인으로(2026-11-10: 건강식단을 별도 메뉴·별도 화면으로 두지 않는다)
// — 사이트의 다른 로그인 가드와 같게 /login?next=<그 주소> 로, 받았던 router state 도 실어서(로그인 뒤 그 화면으로, 2026-12-27).
// 앱 WebView 안의 이야기는 로그인했어도 셸 없이 띄운다 — 앱에는 제 식단 화면이 있어 웹의 식단 메뉴가 뜻이 없고, 셸 코드를 받지
// 않아 그만큼 빨리 뜬다(lib/routePreload 도 같게).

const MealApp = lazy(() => import('./MealApp'));
const MealStoryApp = lazy(() => import('../meal-story/MealStoryApp'));

export const MealEntry = () => {
  const token = useAuthStore((s) => s.token);
  const { pathname } = useLocation();
  const path = pathname.replace(/\/+$/, '');
  const story = path === MEAL_STORY_PATH.list || path.startsWith(`${MEAL_STORY_PATH.list}/`);
  if (token && !(story && isLpEmbedded())) return <MealApp />;
  if (story) return <MealStoryApp />;
  return <LoginRedirect />;
};
