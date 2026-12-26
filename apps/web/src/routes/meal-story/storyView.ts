import type { MealStoryType } from '@repo/api-contract';

// 이야기를 '움직이는 화면'으로 볼 때 어느 화면을 받을지 — 재생기(MealStoryPlayer)와 첫 진입 미리 받기(lib/routePreload)가 같이
// 쓴다. 이 파일은 작게 둔다: 미리 받기가 첫 로드에 함께 실리므로, 화면 코드는 아래 import() 로만 가리킨다.
// 바다 그림체(look sea)는 스크롤해 내려가는 화면(MealStorySea), 냉장고(look fridge)는 재료를 바꿔 보는 화면(MealStoryFridge),
// 그 밖의 편은 영상 재생기(MealStoryMotion — @remotion/player, gzip 190kB 안팎이라 꼭 필요할 때만 받는다).

export const loadMotion = () => import('./MealStoryMotion');
export const loadSea = () => import('./MealStorySea');
export const loadFridge = () => import('./MealStoryFridge');
export const loadScale = () => import('./MealStoryScale');

/** 스크롤해 내려가 보는 이야기인가 — 영상 재생기가 아니라 바다 화면으로 띄운다. */
export const isSea = (story: Pick<MealStoryType, 'look' | 'scenes'>): boolean =>
  story.look === 'sea' && story.scenes.some((s) => s.type === 'dive');
/** 재료를 바꿔 보는 이야기인가 — 영상 재생기가 아니라 냉장고 화면으로 띄운다. */
export const isFridge = (story: Pick<MealStoryType, 'look' | 'scenes'>): boolean =>
  story.look === 'fridge' && story.scenes.some((s) => s.type === 'swap');

export const isScale = (story: Pick<MealStoryType, 'look' | 'scenes'>): boolean =>
  story.look === 'scale' && story.scenes.some((s) => s.type === 'balance');

const players = { motion: loadMotion, sea: loadSea, fridge: loadFridge, scale: loadScale };
export type StoryView = keyof typeof players;

/** 이야기 응답(장면까지)으로 정한 화면. */
export const storyViewOf = (story: Pick<MealStoryType, 'look' | 'scenes'>): StoryView =>
  isSea(story) ? 'sea' : isFridge(story) ? 'fridge' : isScale(story) ? 'scale' : 'motion';

/** 목록에서 아는 그림체만으로 짐작한 화면 — 장면은 이야기 응답에만 있다. */
export const storyViewOfLook = (look: MealStoryType['look']): StoryView =>
  look === 'sea' || look === 'fridge' || look === 'scale' ? look : 'motion';

/** 그 화면의 코드를 받는다(같은 import 는 한 번만 받는다). */
export const loadStoryView = (view: StoryView) => players[view]();

// 영상 재생기(@remotion/player)는 ResizeObserver 로 크기를 잰다 — 없는 환경(테스트 jsdom·아주 낡은 브라우저)은 글로 본다.
export const canPlayMotion = (): boolean => typeof window !== 'undefined' && typeof window.ResizeObserver === 'function';

/**
 * 움직이는 화면으로 볼까 — 주소 ?view=motion 이면 그렇게, ?view=text 면 글로, 지정이 없으면 '동작 줄이기'를 켰을 때만 글로.
 * 영상을 돌릴 수 없는 환경(canPlayMotion)이면 늘 글로.
 */
export const wantsMotion = ({ view, reduced, available }: { view: string | null; reduced: boolean; available: boolean }): boolean =>
  available && (view === 'motion' || (view !== 'text' && !reduced));
