import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import type { FrequentMealItemType, MealStoryFoodResultType, MealStoryListResultType } from '@repo/api-contract';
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
  return useQuery({
    ...mealStoryQuery(slug ?? '', audience),
    enabled: !!slug,
    // 내 정보가 늦게 와 관리자인 것을 알게 되면 키가 바뀐다 — 다시 받는 동안 보던 같은 이야기를 그대로 둔다(재생기가 처음부터 다시
    // 뜨지 않게). 주소로 바로 들어온 관리자와 앱 안 WebView(늘 바로 들어온다)가 그렇다.
    placeholderData: (prev, prevQuery) => (prevQuery?.queryKey[2] === slug ? prev : undefined),
  });
};

/** 레시피 그대로의 조합('000')인가 — 바꾼 재료가 없다. */
const isBaseSwap = (swap: string | undefined): boolean => !swap || /^0+$/.test(swap);

/** 레시피를 맞춘 음식을 새 기록에 넣을 항목으로 — 웹의 새 기록 draft 와 앱의 기록 화면(quick)이 같은 모양을 쓴다. */
export const mealStoryQuickItem = (food: MealStoryFoodResultType): FrequentMealItemType => ({
  name: food.name,
  foodId: food.foodId,
  dishType: food.dishType,
  mainIngredient: null,
  cuisine: null,
  isMain: true,
  portion: null,
  servings: null,
  portionSource: null,
  count: 0,
  lastEatenDate: null,
  from: 'default',
});

/**
 * 받은 음식 id 를 목록 캐시의 그 스토리에 적는다(레시피 그대로면 recipeFoodId, 바꿔 보기로 고른 조합이면 swapFoodIds) — 방금 처음
 * 만든 음식이어도 곧 저장할 기록의 상세가 이야기를 이을 수 있게. 앱은 WebView 안의 웹이 받은 음식을 이걸로 제 목록에 적는다.
 */
export const rememberMealStoryFood = (
  qc: QueryClient,
  { slug, swap }: { slug: string; swap?: string },
  foodId: string,
): void => {
  qc.setQueriesData<MealStoryListResultType>({ queryKey: LIST_KEY }, (prev) =>
    prev
      ? {
          items: prev.items.map((s) => {
            if (s.slug !== slug) return s;
            if (isBaseSwap(swap)) return { ...s, recipeFoodId: foodId };
            const ids = s.swapFoodIds ?? [];
            return ids.includes(foodId) ? s : { ...s, swapFoodIds: [...ids, foodId] };
          }),
        }
      : prev,
  );
};

/**
 * [이 레시피로 기록] — 성공하면 부르는 쪽이 새 기록을 이 음식으로 채운다(mealStoryQuickItem). 부를 때 slug 만 주거나
 * { slug, swap }(바꿔 보기에서 고른 조합).
 */
export const useMealStoryFood = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: string | { slug: string; swap?: string }) => {
      const { slug, swap } = typeof input === 'string' ? { slug: input, swap: undefined } : input;
      return mealStoryApi.food(slug, isBaseSwap(swap) ? undefined : swap);
    },
    onSuccess: (food, input) => {
      rememberMealStoryFood(qc, typeof input === 'string' ? { slug: input } : input, food.foodId);
    },
  });
};
