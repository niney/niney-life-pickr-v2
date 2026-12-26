import { useEffect, useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { isLpEmbedded, postLpEmbedMessage } from '@repo/shared';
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

/** 로그인으로 — 앱 안이면 앱의 로그인 화면, 아니면 웹 로그인 뒤 돌아올 주소를 싣고. */
export const useGoLogin = (returnTo?: string): (() => void) => {
  const navigate = useNavigate();
  const location = useLocation();
  return () => {
    if (postLpEmbedMessage({ type: 'login' })) return;
    navigate(`/login?next=${encodeURIComponent(returnTo ?? `${location.pathname}${location.search}`)}`);
  };
};

/** 지금 장면·보기를 주소에 — 바꿀 것만 넘긴다. */
export const useStoryParams = () => {
  const [params, setParams] = useSearchParams();
  const update = (change: { index?: number; view?: StoryView; swap?: string; balance?: string }) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (change.index !== undefined) next.set('s', String(change.index + 1));
        if (change.view) next.set('view', change.view);
        if (change.balance !== undefined) next.set('weigh', change.balance);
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
 * 이 사이트에서 처음 연 화면인가 — 뒤로 갈 곳이 없다. 라우터가 기록에 적는 차례(idx)로 본다: 장면을 주소에 바꿔 적어도(replace)
 * 그대로라, 바로 들어온 이야기 → 레시피 → 뒤로 온 이야기도 '처음'으로 안다(주소의 key 로 보면 그때 '앞 화면에서 왔다'가 된다).
 */
const isFirstEntry = (locationKey: string): boolean => {
  const idx = (window.history.state as { idx?: unknown } | null)?.idx;
  return typeof idx === 'number' ? idx === 0 : locationKey === 'default';
};

/** 나가는 단추가 놓인 줄의 바탕색(#rrggbb) — 앱이 상태바 자리를 같은 색으로 채운다. 알 수 없으면 undefined. */
const backBarColor = (): string | undefined => {
  let el: Element | null = document.querySelector('.msp-back');
  let color = '';
  for (; el; el = el.parentElement) {
    color = getComputedStyle(el).backgroundColor;
    if (color && color !== 'transparent' && !/^rgba\(.*, 0\)$/.test(color)) break;
  }
  if (!el) return undefined;
  // 어떤 표기(oklch·color-mix)든 한 점을 칠해 읽어 #rrggbb 로 바꾼다.
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 1;
  const ctx = canvas.getContext('2d');
  if (!ctx) return undefined;
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, 1, 1);
  const [r = 0, g = 0, b = 0] = ctx.getImageData(0, 0, 1, 1).data;
  return `#${[r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
};

/**
 * 나가기 — 앞 화면에서 왔으면 뒤로, 주소로 바로 들어왔으면(공유 링크) 건강식단 목록으로. 단추 글자도 그에 맞춘다
 * (식단 상세·입력 화면 MealSurface 와 같은 규칙 — 나가는 단추는 왼쪽 위 '← 뒤로' 하나다).
 * 레시피 화면은 바로 들어왔을 때 갈 곳이 그 이야기라 fallback 으로 넘긴다.
 * 앱 WebView 안에서는 바로 들어온 화면의 나가기가 앱 화면을 닫는 것이고, 이 단추를 그린 화면이 떴다고 앱에 알린다(그때까지는 앱이
 * 제 뒤로 단추가 있는 불러오는 화면을 덮어 둔다) — 나가는 단추를 그리는 화면은 모두 이 훅을 쓰므로 여기서 한 번에 알린다.
 */
export const useLeaveStory = (
  fallback: { to: string; label: string } = { to: MEAL_STORY_PATH.list, label: '건강식단' },
): { leave: () => void; label: string } => {
  const navigate = useNavigate();
  const location = useLocation();
  // 처음 들어온 때의 것으로 정한다 — 장면·고른 조합을 주소에 바꿔 적으면(replace) 주소의 key 가 바뀌어, 바로 들어온 공유 링크도
  // '앞 화면에서 왔다'가 되어 뒤로 가기가 이 사이트 밖으로 나갔다(2026-12-25 냉장고 화면에서 찾음).
  const [direct] = useState(() => isFirstEntry(location.key));
  useEffect(() => {
    if (isLpEmbedded()) postLpEmbedMessage({ type: 'ready', color: backBarColor() });
  }, []);
  return {
    leave: () => {
      if (!direct) navigate(-1);
      else if (!postLpEmbedMessage({ type: 'close' })) navigate(fallback.to);
    },
    label: direct && !isLpEmbedded() ? fallback.label : '뒤로',
  };
};
