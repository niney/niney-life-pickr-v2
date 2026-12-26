import { Suspense, useEffect } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { http, HttpResponse } from 'msw';
import type { MealStoryScaleFoodType, MealStoryType } from '@repo/api-contract';
import { mealStoryQuickItem, parseLpEmbedMessage, startMealEntryDraft, useAuthStore, useMealDraftStore } from '@repo/shared';
import { server } from '~/test/msw';
import { MealEntry } from '../meal/MealEntry';
import { mealEntryHandoffOf } from '../meal/mealEntryStart';
import { isLevel, readWeighing, scaleAngle } from './motion/scale/scaleLayout';
import { buildTimeline } from './motion/timeline';
import { storyViewOf, storyViewOfLook } from './storyView';

const food = (
  icon: MealStoryScaleFoodType['icon'],
  short: string,
  matchG: number,
  kcal: number,
  protein: number,
): MealStoryScaleFoodType => ({
  icon,
  id: icon,
  label: short,
  short,
  source: 'mfds-raw',
  detail: null,
  servingG: icon === 'peanut' ? 20 : 50,
  matchG,
  near: [matchG, matchG],
  values: Array.from({ length: 101 }, (_, g) => [Number(((protein * g) / matchG).toFixed(1)), Math.round((kcal * g) / matchG)]),
});
const options = [food('chicken', '닭가슴살', 24, 30, 6.7), food('peanut', '땅콩', 24, 136, 6.8)];
const story: MealStoryType = {
  slug: 'scale-test',
  status: 'draft',
  title: '단백질 저울',
  summary: '단백질을 맞춰요',
  topic: { nutrient: 'protein', direction: 'increase' },
  look: 'scale',
  publishedAt: '2026-12-27',
  reviewedAt: null,
  coverUrl: null,
  scenes: [
    { type: 'cover', title: '단백질 저울', kicker: '달걀 한 알만큼', subtitle: null, image: null },
    {
      type: 'balance',
      title: '달걀과 비교',
      basis: '달걀',
      reference: food('egg', '달걀', 50, 73, 6.7),
      options,
      note: '예시',
    },
    { type: 'outro', title: '끝', text: null, actions: ['log'] },
  ],
  recipe: null,
  sources: [],
};
const url = '/api/v1/meal-stories/scale-test';
const NewEntry = () => {
  const { state } = useLocation();
  useEffect(() => {
    const handoff = mealEntryHandoffOf(state);
    if (handoff?.opening === 'fresh') startMealEntryDraft(handoff.ask);
  }, [state]);
  return <p>새 기록 화면</p>;
};
const renderAt = (qs = '') =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={['/meal/stories/scale-test' + qs]}>
        <Suspense fallback={null}>
          <Routes>
            <Route path="/meal/new" element={<NewEntry />} />
            <Route path="/meal/*" element={<MealEntry />} />
            <Route path="/login" element={<p>로그인 화면</p>} />
          </Routes>
        </Suspense>
      </MemoryRouter>
    </QueryClientProvider>,
  );
beforeEach(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  useAuthStore.setState({ token: null, user: null, isGuest: false });
  server.use(http.get(url, () => HttpResponse.json(story)));
});
afterEach(() => {
  vi.unstubAllGlobals();
  useAuthStore.setState({ token: null, user: null, isGuest: false });
  useMealDraftStore.setState({ items: [] });
});
const click = async (name: string) => fireEvent.click(await screen.findByRole('button', { name }, { timeout: 5000 }));

describe('단백질 저울', () => {
  it('잘못된 주소에서 시작값을 복원하고 두 수치가 근접할 때만 수평이다', () => {
    expect(storyViewOf(story)).toBe('scale');
    expect(storyViewOfLook(story.look)).toBe('scale');
    expect(buildTimeline(story).chapters).toHaveLength(3);
    for (const malformed of ['bad.10.energy', 'peanut.101.weigh', 'peanut.-5.weigh', 'peanut.2.3.weigh']) {
      expect(readWeighing(options, malformed)).toMatchObject({ mode: 'weigh', grams: 14 });
    }
    expect(readWeighing(options, 'peanut.14.energy').mode).toBe('weigh');
    expect(isLevel(options[0]!, 24)).toBe(true);
    expect(scaleAngle(6.7, 6.8, true)).toBe(0);
    expect(scaleAngle(6.7, 0, false)).toBeLessThan(0);
    expect(scaleAngle(30, 136, false)).toBeGreaterThan(0);
  });

  it('저울 → 같은 분량의 땅콩 → 열량 → 단백질 → 글로 보기 후 복원', async () => {
    renderAt();
    await click('단백질 양 맞추기');
    expect(screen.getByRole('slider')).toHaveValue('24');
    await click('같은 양의 땅콩 올리기');
    expect(screen.getByText('거의 같아요')).toBeInTheDocument();
    await click('닭가슴살과 열량 비교하기');
    expect(screen.getByText('106kcal 차이')).toBeInTheDocument();
    await click('단백질로 다시 재기');
    expect(within(screen.getByRole('table')).getByText('6.8g')).toBeInTheDocument();
    await click('글로 보기');
    expect(screen.getByText('달걀과 비교')).toBeInTheDocument();
    await click('저울로 보기');
    await click('달걀로 돌아가기');
    expect(screen.getByRole('button', { name: '땅콩' })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.change(screen.getByRole('slider'), { target: { value: '0' } });
    expect(screen.getByRole('button', { name: '1그램 덜기' })).toBeDisabled();
    fireEvent.click(screen.getByText('저울에서 고른 음식 기록하기'));
    await click('로그인하고 분량 확인하기');
    expect(screen.getByText('로그인 화면')).toBeInTheDocument();
  });

  const loggedIn = () => {
    useAuthStore.setState({
      token: 'test',
      user: {
        id: 'user',
        email: 'user@x.com',
        role: 'USER',
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
      isGuest: false,
    });
    const bodies: unknown[] = [];
    server.use(
      http.get('/api/v1/meals/items/frequent', () =>
        HttpResponse.json({
          items: [
            { name: '땅콩', count: 3, from: 'history' },
            { name: '닭가슴살', count: 0, from: 'default' },
          ],
        }),
      ),
      http.post(url + '/food', async ({ request }) => {
        bodies.push(await request.json());
        return HttpResponse.json({ foodId: 'f-1', name: '땅콩 20g', servingG: 20, dishType: 'other' });
      }),
    );
    return bodies;
  };

  it('자주 기록한 음식에서 고르고 실제 먹은 양만 새 기록에 넘긴다', async () => {
    const bodies = loggedIn();
    renderAt();
    await click('땅콩 올리기');
    fireEvent.click(screen.getByText('저울에서 고른 음식 기록하기'));
    const amount = screen.getByRole('spinbutton');
    fireEvent.change(amount, { target: { value: '2' } });
    expect(screen.getByRole('button', { name: '새 기록에 넣기' })).toBeDisabled();
    fireEvent.change(amount, { target: { value: '32' } });
    await click('새 기록에 넣기');
    await waitFor(() => expect(screen.getByText('새 기록 화면')).toBeInTheDocument());
    expect(bodies).toEqual([{ balance: 'peanut' }]);
    expect(useMealDraftStore.getState().items[0]).toMatchObject({
      foodId: 'f-1',
      isMain: false,
      servings: 1.6,
      portionSource: 'user_serving',
    });
  });

  it('기록창을 닫고 저울에서 음식을 바꾸면 이전에 적은 음식과 분량이 남지 않는다', async () => {
    loggedIn();
    renderAt('?weigh=peanut.24.weigh');
    const summary = await screen.findByText('저울에서 고른 음식 기록하기');
    fireEvent.click(summary);
    fireEvent.change(screen.getByRole('spinbutton'), { target: { value: '32' } });
    fireEvent.click(summary);
    await click('닭가슴살');
    fireEvent.click(summary);
    await waitFor(() => expect(screen.getByRole('combobox')).toHaveValue('chicken'));
    expect(screen.getByRole('spinbutton')).toHaveValue(24);
  });

  it('이전 앱에는 분량을 잃을 수 있는 저울 기록 대신 일반 기록만 보인다', async () => {
    vi.stubGlobal('ReactNativeWebView', { postMessage: vi.fn() });
    renderAt();
    await screen.findByRole('slider');
    expect(screen.queryByText('저울에서 고른 음식 기록하기')).toBeNull();
    expect(screen.getByRole('button', { name: '로그인하고 먹은 메뉴 기록하기' })).toBeInTheDocument();
  });

  it('앱으로 확인한 분량을 넘기고 앱의 새 기록도 같은 인분 수로 시작한다', async () => {
    const sent: string[] = [];
    vi.stubGlobal('__LP_EMBED__', { token: 'test', guestKey: null, mealStoryGrams: true });
    vi.stubGlobal('ReactNativeWebView', { postMessage: (raw: string) => sent.push(raw) });
    const bodies = loggedIn();
    renderAt('?weigh=peanut.24.energy');
    fireEvent.click(await screen.findByText('저울에서 고른 음식 기록하기'));
    fireEvent.change(screen.getByRole('spinbutton'), { target: { value: '32' } });
    await click('새 기록에 넣기');
    const received = () => sent.map(parseLpEmbedMessage).find((msg) => msg?.type === 'meal-record');
    await waitFor(() => expect(received()).toBeDefined());
    expect(bodies).toEqual([{ balance: 'peanut' }]);
    const msg = received();
    if (msg?.type !== 'meal-record' || !msg.story) throw new Error('기록할 음식이 누락됐습니다');
    expect(mealStoryQuickItem(msg.story.food, msg.story.grams)).toMatchObject({
      foodId: 'f-1',
      isMain: false,
      servings: 1.6,
      portionSource: 'user_serving',
    });
    expect(screen.queryByText('새 기록 화면')).toBeNull();
  });
});
