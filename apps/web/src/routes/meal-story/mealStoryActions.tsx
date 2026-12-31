import { Loader2, NotebookPen, Share2, Utensils } from 'lucide-react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import type { MealStoryType } from '@repo/api-contract';
import { isLpEmbedded, mealStoryQuickItem, postLpEmbedMessage, useAuthStore, useMealRecipeStart, useMealStoryFood } from '@repo/shared';
import { cn } from '~/lib/utils';
import { useNavigateMealEntry } from '../meal/mealEntryStart';
import { MEAL_PATH, MEAL_STORY_PATH } from '../meal/mealPaths';
import { useGoLogin } from './mealStoryNav';

// 스토리 끝의 행동 — [이 레시피로 기록]은 레시피를 카탈로그 음식으로 맞춘 뒤(서버) 새 기록을 그 음식으로 채워 입력 화면으로
// 간다. 냉장고에서 고른 조합은 그 음식의 '넣은 재료'로 옮겨져, 입력 화면에서 이어서 빼거나 바꾼다(MealRecipePicker). 로그인 전이면 로그인 뒤 이 장면으로 돌아온다. [공유하기]는 휴대폰 공유창, 없으면 링크 복사.
// [먹은 메뉴 기록하기](레시피 없이 메뉴를 견주는 편)는 새 기록 화면으로 — 맨 위 '어디서 먹었나요'에서 식당을 고르고 그 집 메뉴에서 넣는다.
// 쓰다 둔 새 기록이 있으면 다른 식단 입구와 같은 판정으로 — 레시피 음식은 그 기록에 얹고 입력 화면이 알린다(새로 쓰기).
// 앱 WebView 안에서는 기록·통계·로그인·공유를 앱 화면에 맡긴다(postLpEmbedMessage — 앱 밖이면 false 라 웹이 하던 대로 한다).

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
  const goLogin = useGoLogin(returnTo);
  const startEntry = useNavigateMealEntry();
  const start = useMealRecipeStart();
  const food = useMealStoryFood();
  if (!story.recipe) return null;
  const pending = start.isPending || food.isPending;
  const onError = () => toast.error('기록을 준비하지 못했어요. 잠시 뒤 다시 해 주세요.');

  const onClick = () => {
    if (!token) {
      goLogin();
      return;
    }
    const target = swapped ? { slug: story.slug, swap } : { slug: story.slug };
    // 앱 기록 화면은 아직 재료를 고르지 않는다 — 고른 조합의 값으로 만든 음식을 그대로 넘긴다.
    if (isLpEmbedded()) {
      food.mutate(target, {
        onSuccess: (f) => {
          if (!postLpEmbedMessage({ type: 'meal-record', story: { ...target, food: f } })) startEntry({ quick: mealStoryQuickItem(f) });
        },
        onError,
      });
      return;
    }
    start.mutate(target, { onSuccess: (quick) => startEntry({ quick }), onError });
  };

  return (
    <button
      type="button"
      className={cn('mss-btn', primary && 'mss-btn-primary')}
      onClick={onClick}
      disabled={pending}
    >
      {pending ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <NotebookPen className="size-4" aria-hidden />}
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
  const goLogin = useGoLogin(returnTo);
  const startEntry = useNavigateMealEntry();
  const onClick = () => {
    if (!token) {
      goLogin();
      return;
    }
    if (postLpEmbedMessage({ type: 'meal-record' })) return;
    startEntry();
  };
  return (
    <button type="button" className={cn('mss-btn', primary && 'mss-btn-primary')} onClick={onClick}>
      <Utensils className="size-4" aria-hidden />
      {token ? '먹은 메뉴 기록하기' : '로그인하고 먹은 메뉴 기록하기'}
    </button>
  );
};

/** [통계에서 보기] — onLeave 는 웹 통계로 떠나기 직전(돌아올 장면을 주소에 적는다). */
export const StoryStatsLink = ({ onLeave }: { onLeave?: () => void }) => (
  <Link
    to={MEAL_PATH.stats}
    className="mss-btn"
    onClick={(e) => {
      if (postLpEmbedMessage({ type: 'meal-stats' })) e.preventDefault();
      else onLeave?.();
    }}
  >
    통계에서 보기
  </Link>
);

export const ShareStoryButton = ({ story }: { story: MealStoryType }) => {
  const onClick = async () => {
    const url = `${window.location.origin}${MEAL_STORY_PATH.story(story.slug)}`;
    if (postLpEmbedMessage({ type: 'share', url, title: story.title })) return;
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
