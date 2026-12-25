import { useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { MEAL_STORY_PATH } from '../meal/mealPaths';

// 스토리 재생기 공통 — 글로 보기(장면 넘기기)와 영상으로 보기(@remotion/player)가 같은 손짓·주소 규칙을 쓴다.
//   오른쪽 누르기·왼쪽으로 밀기 = 다음, 왼쪽 30% 누르기·오른쪽으로 밀기 = 이전.
//   주소 ?s=N(1부터) = 지금 장면, ?view=text|motion = 고른 보기(없으면 '동작 줄이기'가 아니면 영상), ?k=0201 = 냉장고 바꿔 보기에서
//   고른 조합(로그인하고 돌아와도 고른 대로). 기록을 쌓지 않는다.

/** 식단 셸 안의 넓은 화면이면 재생기 카드 옆에 이야기 옆 칸(장면 차례·단추)을 둔다 — 영상·글 보기가 같은 조건을 쓴다. */
export const STORY_ASIDE_QUERY = '(min-width: 64rem)';

export const SWIPE_PX = 48;
export const TAP_PX = 10;
export const PREV_ZONE = 0.3;

export const isInteractive = (target: EventTarget | null): boolean =>
  target instanceof Element && !!target.closest('a, button, summary, input, select, textarea, label');

// 처음 그릴 때 한 번 — 키보드(←·→)를 바로 받게. 함수가 늘 같아 다시 그려도 다시 부르지 않는다.
export const focusOnMount = (el: HTMLElement | null): void => {
  el?.focus({ preventScroll: true });
};

/** 주소 ?s= → 장면 번호(0부터). 숫자가 아니면 첫 장면, 범위를 넘으면 끝 장면. */
export const sceneIndexFrom = (raw: string | null, total: number): number => {
  const n = Number.parseInt(raw ?? '1', 10);
  return Number.isFinite(n) ? Math.min(Math.max(n, 1), total) - 1 : 0;
};

export type StoryView = 'text' | 'motion';

/** 지금 장면·보기를 주소에 — 바꿀 것만 넘긴다. */
export const useStoryParams = () => {
  const [params, setParams] = useSearchParams();
  const update = (change: { index?: number; view?: StoryView; swap?: string }) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (change.index !== undefined) next.set('s', String(change.index + 1));
        if (change.view) next.set('view', change.view);
        if (change.swap !== undefined) {
          if (/^0*$/.test(change.swap)) next.delete('k');
          else next.set('k', change.swap);
        }
        return next;
      },
      { replace: true },
    );
  return { params, update };
};

/**
 * 나가기 — 앞 화면에서 왔으면 뒤로, 주소로 바로 들어왔으면(공유 링크) 건강식단 목록으로. 단추 글자도 그에 맞춘다
 * (식단 상세·입력 화면 MealSurface 와 같은 규칙 — 나가는 단추는 왼쪽 위 '← 뒤로' 하나다).
 * 레시피 화면은 바로 들어왔을 때 갈 곳이 그 이야기라 fallback 으로 넘긴다.
 */
export const useLeaveStory = (
  fallback: { to: string; label: string } = { to: MEAL_STORY_PATH.list, label: '건강식단' },
): { leave: () => void; label: string } => {
  const navigate = useNavigate();
  const location = useLocation();
  // 처음 들어온 때의 것으로 정한다 — 장면·고른 조합을 주소에 바꿔 적으면(replace) 주소의 key 가 바뀌어, 바로 들어온 공유 링크도
  // '앞 화면에서 왔다'가 되어 뒤로 가기가 이 사이트 밖으로 나갔다(2026-12-25 냉장고 화면에서 찾음).
  const [direct] = useState(() => location.key === 'default');
  return {
    leave: () => {
      if (direct) navigate(fallback.to);
      else navigate(-1);
    },
    label: direct ? fallback.label : '뒤로',
  };
};
