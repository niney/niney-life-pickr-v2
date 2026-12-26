import { Navigate, useLocation } from 'react-router-dom';
import type { LoginRouteState } from '~/routes/LoginPage';
import { loginHref } from './siteMenu';

/**
 * 로그인이 필요한 화면의 가드 — /login?next=<지금 주소>(siteMenu loginHref)로 기록 없이 넘기고, 이 화면이 받았던 router state 를
 * nextState 로 실어 보내 LoginPage 가 로그인 뒤 그대로 돌려준다. guard 는 '바로 시작하기'가 이 화면(로그인 없이는 다시 튕긴다)
 * 대신 앞 화면으로 가게 하는 표시. 식단 들머리(routes/meal/MealEntry)와 로그인 전 건강식단(routes/meal-story/MealStoryApp)이 쓴다
 * (2026-12-27 — App 의 LoginRedirect 와 같은 규칙, 예전엔 둘 다 next 없이 /login 이라 로그인 뒤 늘 홈).
 */
export const LoginRedirect = () => {
  const location = useLocation();
  const state: LoginRouteState = { guard: true, nextState: location.state };
  return <Navigate to={loginHref(location)} replace state={state} />;
};
