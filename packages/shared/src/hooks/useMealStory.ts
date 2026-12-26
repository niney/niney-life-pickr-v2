import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { MealStoryListResultType } from '@repo/api-contract';
import { mealStoryApi } from '../api/meal-story.api.js';
import { useAuthStore } from '../stores/authStore.js';

// 건강식단 스토리 — 원고는 배포로만 바뀌어 오래 둔다. 관리자는 초안까지 받으니 키를 나눈다(로그인·로그아웃 뒤 섞이지 않게).
const STALE = 5 * 60_000;
const LIST_KEY = ['meal-story', 'list'] as const;
const useAudience = (): 'admin' | 'public' => (useAuthStore((s) => s.user?.role) === 'ADMIN' ? 'admin' : 'public');

export const useMealStories = (enabled = true) => {
  const audience = useAudience();
  return useQuery({
    queryKey: [...LIST_KEY, audience],
    queryFn: () => mealStoryApi.list(),
    enabled,
    staleTime: STALE,
  });
};

/**
 * 이야기 한 편 조회 설정 — 화면(useMealStory)과 웹의 첫 진입 미리 받기(apps/web lib/routePreload)가 같은 캐시를 쓴다.
 * audience 는 관리자면 'admin'(초안까지), 아니면 'public' — 부팅 직후(내 정보를 받기 전)에는 화면도 'public' 으로 시작한다.
 */
export const mealStoryQuery = (slug: string, audience: 'admin' | 'public') => ({
  queryKey: ['meal-story', 'detail', slug, audience] as const,
  queryFn: () => mealStoryApi.get(slug),
  staleTime: STALE,
  retry: false,
});

export const useMealStory = (slug: string | undefined) => {
  const audience = useAudience();
  return useQuery({ ...mealStoryQuery(slug ?? '', audience), enabled: !!slug });
};

/** 레시피 그대로의 조합('000')인가 — 바꾼 재료가 없다. */
const isBaseSwap = (swap: string | undefined): boolean => !swap || /^0+$/.test(swap);

/**
 * [이 레시피로 기록] — 성공하면 부르는 쪽이 새 기록 draft 를 이 음식으로 채운다. 받은 음식 id 는 목록 캐시의 그 스토리에
 * 바로 적는다(레시피 그대로면 recipeFoodId, 바꿔 보기로 고른 조합이면 swapFoodIds) — 방금 처음 만든 음식이어도 곧 저장할 기록의
 * 상세가 이야기를 이을 수 있게. 부를 때 slug 만 주거나 { slug, swap }(바꿔 보기에서 고른 조합).
 */
export const useMealStoryFood = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: string | { slug: string; swap?: string }) => {
      const { slug, swap } = typeof input === 'string' ? { slug: input, swap: undefined } : input;
      return mealStoryApi.food(slug, isBaseSwap(swap) ? undefined : swap);
    },
    onSuccess: (food, input) => {
      const { slug, swap } = typeof input === 'string' ? { slug: input, swap: undefined } : input;
      qc.setQueriesData<MealStoryListResultType>({ queryKey: LIST_KEY }, (prev) =>
        prev
          ? {
              items: prev.items.map((s) => {
                if (s.slug !== slug) return s;
                if (isBaseSwap(swap)) return { ...s, recipeFoodId: food.foodId };
                const ids = s.swapFoodIds ?? [];
                return ids.includes(food.foodId) ? s : { ...s, swapFoodIds: [...ids, food.foodId] };
              }),
            }
          : prev,
      );
    },
  });
};
