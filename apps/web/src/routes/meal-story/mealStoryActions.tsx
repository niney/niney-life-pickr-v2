import { Loader2, NotebookPen, Share2, Utensils } from 'lucide-react';
import { useLocation, useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import type { MealStoryType } from '@repo/api-contract';
import { useAuthStore, useMealStoryFood } from '@repo/shared';
import { cn } from '~/lib/utils';
import { useNavigateMealEntry } from '../meal/mealEntryStart';
import { MEAL_STORY_PATH } from '../meal/mealPaths';

// 스토리 끝의 행동 — [이 레시피로 기록]은 레시피를 카탈로그 음식으로 맞춘 뒤(서버) 새 기록을 그 음식으로 채워 입력 화면으로
// 간다. 로그인 전이면 로그인 뒤 이 장면으로 돌아온다. [공유하기]는 휴대폰 공유창, 없으면 링크 복사.
// [먹은 메뉴 기록하기](레시피 없이 메뉴를 견주는 편)는 새 기록 화면으로 — 맨 위 '어디서 먹었나요'에서 식당을 고르고 그 집 메뉴에서 넣는다.
// 쓰다 둔 새 기록이 있으면 다른 식단 입구와 같은 판정으로 — 레시피 음식은 그 기록에 얹고 입력 화면이 알린다(새로 쓰기).

export const RecordRecipeButton = ({
  story,
  primary = true,
  returnTo,
  swap,
}: {
  story: MealStoryType;
  primary?: boolean;
  /** 로그인 뒤 돌아올 주소 — 없으면 지금 주소(영상은 주소의 장면이 따라가지 않아 마무리 장면 주소를 넘긴다). */
  returnTo?: string;
  /** 냉장고 바꿔 보기에서 고른 조합 — 재료를 바꿨으면 그 조합의 값·이름으로 기록한다. */
  swap?: string;
}) => {
  const swapped = !!swap && !/^0+$/.test(swap);
  const token = useAuthStore((s) => s.token);
  const navigate = useNavigate();
  const location = useLocation();
  const startEntry = useNavigateMealEntry();
  const food = useMealStoryFood();
  if (!story.recipe) return null;

  const onClick = () => {
    if (!token) {
      navigate(`/login?next=${encodeURIComponent(returnTo ?? `${location.pathname}${location.search}`)}`);
      return;
    }
    food.mutate(swapped ? { slug: story.slug, swap } : story.slug, {
      onSuccess: (f) => {
        startEntry({
          quick: {
            name: f.name,
            foodId: f.foodId,
            dishType: f.dishType,
            mainIngredient: null,
            cuisine: null,
            isMain: true,
            portion: null,
            servings: null,
            portionSource: null,
            count: 0,
            lastEatenDate: null,
            from: 'default',
          },
        });
      },
      onError: () => toast.error('기록을 준비하지 못했어요. 잠시 뒤 다시 해 주세요.'),
    });
  };

  return (
    <button
      type="button"
      className={cn('mss-btn', primary && 'mss-btn-primary')}
      onClick={onClick}
      disabled={food.isPending}
    >
      {food.isPending ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <NotebookPen className="size-4" aria-hidden />}
      {swapped
        ? token
          ? '고른 대로 기록'
          : '로그인하고 고른 대로 기록'
        : token
          ? '이 레시피로 기록'
          : '로그인하고 이 레시피로 기록'}
    </button>
  );
};

export const LogMealButton = ({
  primary = true,
  returnTo,
}: {
  primary?: boolean;
  /** 로그인 뒤 돌아올 주소 — 없으면 지금 주소. */
  returnTo?: string;
}) => {
  const token = useAuthStore((s) => s.token);
  const navigate = useNavigate();
  const location = useLocation();
  const startEntry = useNavigateMealEntry();
  const onClick = () => {
    if (!token) {
      navigate(`/login?next=${encodeURIComponent(returnTo ?? `${location.pathname}${location.search}`)}`);
      return;
    }
    startEntry();
  };
  return (
    <button type="button" className={cn('mss-btn', primary && 'mss-btn-primary')} onClick={onClick}>
      <Utensils className="size-4" aria-hidden />
      {token ? '먹은 메뉴 기록하기' : '로그인하고 먹은 메뉴 기록하기'}
    </button>
  );
};

export const ShareStoryButton = ({ story }: { story: MealStoryType }) => {
  const onClick = async () => {
    const url = `${window.location.origin}${MEAL_STORY_PATH.story(story.slug)}`;
    if (typeof navigator.share === 'function') {
      try {
        await navigator.share({ title: story.title, text: story.summary, url });
      } catch {
        // 공유창을 닫았다 — 할 일 없음.
      }
      return;
    }
    try {
      await navigator.clipboard.writeText(url);
      toast.success('링크를 복사했어요');
    } catch {
      toast.error('링크를 복사하지 못했어요');
    }
  };
  return (
    <button type="button" className="mss-btn" onClick={() => void onClick()}>
      <Share2 className="size-4" aria-hidden />
      공유하기
    </button>
  );
};
