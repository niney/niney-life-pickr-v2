import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { QueryClient } from '@tanstack/react-query';
import type { MealStoryType } from '@repo/api-contract';
import { loadStoryView } from '~/routes/meal-story/storyView';
import type * as StoryViewModule from '~/routes/meal-story/storyView';
import { matchEntryRoute, preloadEntryRoute } from './routePreload';

// 화면 코드 조각은 받지 않는다(지도·재생기까지 끌려온다) — 미리 받기가 무엇을 부르는지만 본다.
vi.mock('~/routes/RestaurantsPage', () => ({}));
vi.mock('~/routes/RestaurantsV2Page', () => ({}));
vi.mock('~/routes/RestaurantDetailRoute', () => ({}));
vi.mock('~/routes/HikingPage', () => ({}));
vi.mock('~/routes/meal/MealApp', () => ({}));
vi.mock('~/routes/meal-story/MealStoryApp', () => ({}));
vi.mock('~/routes/meal-story/storyView', async (importOriginal) => ({
  ...(await importOriginal<typeof StoryViewModule>()),
  loadStoryView: vi.fn(() => Promise.resolve()),
}));

const seaStory = {
  look: 'sea',
  scenes: [{ type: 'dive' }],
} as unknown as MealStoryType;

const fakeClient = (story: MealStoryType = seaStory) => {
  const prefetchQuery = vi.fn(() => Promise.resolve());
  const fetchQuery = vi.fn(() => Promise.resolve(story));
  return { qc: { prefetchQuery, fetchQuery } as unknown as QueryClient, prefetchQuery, fetchQuery };
};

const keysOf = (fn: ReturnType<typeof vi.fn>) =>
  fn.mock.calls.map((call) => (call as unknown as [{ queryKey: unknown }])[0].queryKey);

const at = (pathname: string, search = '') => ({ pathname, search });

describe('matchEntryRoute — 첫 진입 미리 받기를 할 주소', () => {
  it('맛집 상세: 공유 /r/:id·/restaurants-v2/:id 는 지도 화면, /restaurants/:id 는 목록 화면', () => {
    expect(matchEntryRoute('/r/2080239931')).toEqual({ kind: 'restaurant', page: 'map', placeId: '2080239931' });
    expect(matchEntryRoute('/restaurants-v2/abc/')).toEqual({ kind: 'restaurant', page: 'map', placeId: 'abc' });
    expect(matchEntryRoute('/restaurants/123')).toEqual({ kind: 'restaurant', page: 'list', placeId: '123' });
  });

  it('상세가 아닌 맛집 주소(목록·정산)는 미리 받지 않는다', () => {
    expect(matchEntryRoute('/restaurants')).toBeNull();
    expect(matchEntryRoute('/restaurants/123/settle/new')).toBeNull();
    expect(matchEntryRoute('/r/%E0%A4%A')).toBeNull();
  });

  it('등산과 건강식단 이야기(레시피 포함)', () => {
    expect(matchEntryRoute('/hiking')).toEqual({ kind: 'hiking' });
    expect(matchEntryRoute('/meal/stories/sodium-sea')).toEqual({ kind: 'story', slug: 'sodium-sea', player: true });
    expect(matchEntryRoute('/meal/stories/sodium-sea/recipe')).toEqual({ kind: 'story', slug: 'sodium-sea', player: false });
    expect(matchEntryRoute('/meal/stories')).toBeNull();
    expect(matchEntryRoute('/')).toBeNull();
  });
});

describe('preloadEntryRoute — 화면 훅과 같은 조회 키로 미리 받는다', () => {
  beforeEach(() => {
    vi.mocked(loadStoryView).mockClear();
    // 영상 재생기를 돌릴 수 있는 환경(storyView.canPlayMotion)으로.
    vi.stubGlobal('ResizeObserver', class {});
  });
  afterEach(() => vi.unstubAllGlobals());

  it('맛집 상세는 상세·인사이트·지도 키를 받는다', () => {
    const { qc, prefetchQuery, fetchQuery } = fakeClient();
    preloadEntryRoute(at('/r/2080239931'), qc, { signedIn: false });
    expect(keysOf(prefetchQuery)).toEqual([
      ['restaurant', 'public', 'detail', '2080239931'],
      ['restaurant', 'public', 'insights', '2080239931'],
      ['settings', 'map', 'public'],
    ]);
    expect(fetchQuery).not.toHaveBeenCalled();
  });

  it('등산은 산 목록과 지도 키를 받는다', () => {
    const { qc, prefetchQuery } = fakeClient();
    preloadEntryRoute(at('/hiking'), qc, { signedIn: false });
    expect(keysOf(prefetchQuery)).toEqual([
      ['hiking', 'mountains'],
      ['settings', 'map', 'public'],
    ]);
  });

  it('이야기는 응답이 오자마자 그 그림체의 화면(바다) 코드를 받기 시작한다', async () => {
    const { qc, fetchQuery } = fakeClient();
    preloadEntryRoute(at('/meal/stories/sodium-sea'), qc, { signedIn: false });
    expect(keysOf(fetchQuery)).toEqual([['meal-story', 'detail', 'sodium-sea', 'public']]);
    await vi.waitFor(() => expect(loadStoryView).toHaveBeenCalledWith('sea'));
  });

  it('글로 보기(?view=text)·레시피 화면은 움직이는 화면 코드를 받지 않는다', async () => {
    const text = fakeClient();
    preloadEntryRoute(at('/meal/stories/sodium-sea', '?view=text'), text.qc, { signedIn: false });
    const recipe = fakeClient();
    preloadEntryRoute(at('/meal/stories/sodium-sea/recipe'), recipe.qc, { signedIn: true });
    await Promise.resolve();
    await Promise.resolve();
    expect(text.fetchQuery).toHaveBeenCalledTimes(1);
    expect(recipe.fetchQuery).toHaveBeenCalledTimes(1);
    expect(loadStoryView).not.toHaveBeenCalled();
  });

  it('다른 주소는 아무것도 받지 않는다', () => {
    const { qc, prefetchQuery, fetchQuery } = fakeClient();
    preloadEntryRoute(at('/'), qc, { signedIn: false });
    preloadEntryRoute(at('/meal'), qc, { signedIn: true });
    expect(prefetchQuery).not.toHaveBeenCalled();
    expect(fetchQuery).not.toHaveBeenCalled();
  });
});
