import {
  Routes,
  type MealRecipePartsType,
  type MealStoryFoodBodyType,
  type MealStoryFoodResultType,
  type MealStoryListResultType,
  type MealStoryType,
} from '@repo/api-contract';
import { apiFetch } from './client.js';

// 건강식단 스토리 — 목록·한 편은 누구나(로그인했으면 토큰이 실려 관리자는 초안도), 기록 연결은 로그인.
export const mealStoryApi = {
  list: () => apiFetch<MealStoryListResultType>(Routes.MealStory.list),
  get: (slug: string) => apiFetch<MealStoryType>(Routes.MealStory.detail(encodeURIComponent(slug))),
  /** 기록 화면이 펼쳐 놓는 재료 — 재료마다의 1인분 값과 대신 넣을 수 있는 것. */
  recipe: (slug: string) => apiFetch<MealRecipePartsType>(Routes.MealStory.recipe(encodeURIComponent(slug))),
  /** 레시피·조합 또는 저울 음식의 카탈로그 id를 받는다. 예전 조합 문자열 호출도 지원한다. */
  food: (slug: string, selection?: string | MealStoryFoodBodyType) =>
    apiFetch<MealStoryFoodResultType>(
      Routes.MealStory.food(encodeURIComponent(slug)),
      selection
        ? { method: 'POST', body: JSON.stringify(typeof selection === 'string' ? { swap: selection } : selection) }
        : { method: 'POST' },
    ),
};
