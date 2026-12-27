import { Suspense } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { delay, http, HttpResponse } from 'msw';
import type { MealEntryType, MealStoryCreatureType, MealStoryFigureType, MealStorySceneType, MealStoryType } from '@repo/api-contract';
import { useAuthStore } from '@repo/shared';
import { server } from '~/test/msw';
import { MealEntry } from '../meal/MealEntry';
import { eatenFoods } from './mealStoryMine';
import { diveSays, diveSwapText, shareText } from './motion/layout';
import { depthY, seaFrame } from './motion/sea/seaLayout';
import { buildTimeline, diveLineup } from './motion/timeline';

// 바다 이야기(look: sea) — 스크롤해 내려가는 화면(MealStorySea + motion/sea/seaEngine)과 그 글 판(깊이 내려가기 장면). jsdom 에는
// 캔버스도 크기도 없어, 창의 크기(390×780)를 흉내 내고 그림 없이 돌린다: 엔진이 스크롤에 맞춰 옮기는 글·깊이 표시와 단추를 본다.
// 자리 계산과 그림 자체는 motion/sea/sea.test.ts.

configure({ asyncUtilTimeout: 5000 });

type Dive = Extract<MealStorySceneType, { type: 'dive' }>;
const LIST_URL = '/api/v1/meal-stories';
const VIEW = { w: 390, h: 780 };
const FRAME = seaFrame(VIEW.w, VIEW.h);

const fig = (over: Partial<MealStoryFigureType> = {}): MealStoryFigureType => ({ value: null, unit: 'mg', basis: null, detail: null, sources: [], my: null, equivalent: null, ...over });

const item = (label: string, value: number, creature: MealStoryCreatureType): Dive['items'][number] => ({
  label,
  sub: '식당 한 그릇 · 600g',
  creature,
  figure: fig({ value }),
  percent: Math.round((value / 2300) * 100),
  over: value > 2300,
});
const dive: Dive = {
  type: 'dive',
  title: '한 그릇에 든 나트륨의 깊이',
  basis: '식당·집 음식 한 그릇',
  each: '한 그릇',
  limit: { label: '하루 기준', figure: fig({ value: 2300 }) },
  items: [
    item('현미밥', 5, 'rice'),
    item('김밥', 706, 'gimbap'),
    item('비빔밥', 1044, 'bibimbap'),
    item('라면', 1557, 'ramen'),
    item('쌀국수', 1650, 'pho'),
    item('김치찌개', 1964, 'kimchijjigae'),
    item('자장면', 2392, 'jajangmyeon'),
    item('중식 우동', 3400, 'udon'),
  ],
  zones: [{ before: 5, label: '어스름한 바다', text: '국물과 면이 모여 살아요' }],
  crossAt: 6,
  swaps: [{ from: 7, to: 4, diff: 1750, percent: 76 }],
  my: 'sodium',
  census: { total: 198, over: 33 },
  note: '국물까지 다 먹었을 때예요.',
};
const story: MealStoryType = {
  slug: 'sea-test',
  status: 'published',
  title: '시험 바다',
  summary: '시험 요약',
  topic: { nutrient: 'sodium', direction: 'reduce' },
  look: 'sea',
  publishedAt: '2026-12-23',
  reviewedAt: '2026-12-23',
  coverUrl: null,
  scenes: [
    { type: 'cover', kicker: '깊이로 보는 나트륨', title: '나트륨 바다', subtitle: '음식은 나트륨만큼 깊은 곳에 살아요', image: null },
    dive,
    { type: 'list', title: '얕은 곳에서 먹는 요령', items: [{ title: '국물은 남기기', text: '남긴 만큼 덜 먹어요', icon: null }], note: null },
    { type: 'outro', title: '오늘 한 그릇은 어디쯤일까요', text: null, actions: ['log', 'stats', 'share'] },
  ],
  recipe: null,
  sources: [{ id: 'mfds-dish', label: '식약처 음식 표준데이터', url: null }],
};

const Where = () => {
  const loc = useLocation();
  return <p data-testid="where">{`${loc.pathname}${loc.search}`}</p>;
};
const renderAt = (path: string) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[path]}>
        <Suspense fallback={null}>
          <Routes>
            <Route path="/meal/new" element={<p>새 기록 화면</p>} />
            <Route path="/meal/*" element={<MealEntry />} />
            <Route path="/login" element={<p>로그인 화면</p>} />
          </Routes>
        </Suspense>
        <Where />
      </MemoryRouter>
    </QueryClientProvider>,
  );

const user = { id: 'u1', email: 'u@x.com', role: 'USER' as const, createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z' };

const sea = (name: string): HTMLElement[] => [...document.querySelectorAll<HTMLElement>(`[data-sea="${name}"]`)];
const scroller = (): HTMLElement => sea('scroller')[0]!;
const gauge = (): string => `${sea('gauge-main')[0]!.textContent} / ${sea('gauge-note')[0]!.textContent}`;
const findSea = () => waitFor(() => expect(sea('scroller')).toHaveLength(1));
/** 그 깊이가 창 가운데에 오게 스크롤한다. */
const scrollTo = (depth: number) => {
  scroller().scrollTop = depthY(FRAME, depth) - VIEW.h / 2;
};
/** translate3d 의 y. */
const yOf = (transform: string): number => Number.parseFloat(transform.split(',')[1] ?? '');
const food = (label: string): HTMLElement => sea('food').find((el) => el.querySelector('b')?.textContent === label)!;

const restore: (() => void)[] = [];
/** 바다가 창 크기를 지켜보는 횟수(띄운 횟수)와, 크기가 바뀌었다고 알리는 손잡이. */
const observers = { on: 0, off: 0, notify: () => {} };
/** 창의 크기 — jsdom 은 모두 0 이라 바다가 놓일 자리를 모른다. */
const view = { ...VIEW };
const setWindow = (name: 'ResizeObserver' | 'matchMedia', value: unknown) => {
  Object.defineProperty(window, name, { configurable: true, writable: true, value });
  restore.push(() => Reflect.deleteProperty(window, name));
};
const reduceMotion = () =>
  setWindow('matchMedia', (query: string) => ({ matches: query.includes('prefers-reduced-motion'), media: query, addEventListener: () => {}, removeEventListener: () => {} }));

beforeEach(() => {
  setWindow(
    'ResizeObserver',
    class {
      constructor(callback: () => void) {
        observers.notify = callback;
      }
      observe() {
        observers.on += 1;
      }
      unobserve() {}
      disconnect() {
        observers.off += 1;
      }
    },
  );
  observers.on = 0;
  observers.off = 0;
  Object.assign(view, VIEW);
  for (const [name, value] of [['clientWidth', () => view.w], ['clientHeight', () => view.h], ['scrollHeight', () => 30_000]] as const) {
    const spy = vi.spyOn(Element.prototype, name, 'get').mockImplementation(value);
    restore.push(() => spy.mockRestore());
  }
  // 캔버스 없음 — 물은 그러데이션으로, 생물은 그리지 않는다.
  const canvas = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  restore.push(() => canvas.mockRestore());
  useAuthStore.setState({ token: null, user: null, isGuest: false });
  server.use(http.get(`${LIST_URL}/${story.slug}`, () => HttpResponse.json(story)));
});
afterEach(() => {
  for (const fn of restore.splice(0)) fn();
});

describe('바다로 보기', () => {
  it('영상 대신 바다가 뜬다 — 내려간 만큼 깊이 표시가 바뀌고, 보이는 이름표만 제자리에 나타난다', async () => {
    renderAt(`/meal/stories/${story.slug}`);
    await findSea();
    expect(screen.getByRole('region', { name: '시험 바다' })).toBeInTheDocument();
    expect(sea('food')).toHaveLength(dive.items.length);
    // 첫 프레임이 그려져야 글이 보인다(자리는 엔진이 정한다).
    await waitFor(() => expect(sea('title')[0]!.style.visibility).toBe('visible'));
    expect(gauge()).toBe('수면 / 아래로 내려가 봐요');
    expect(food('현미밥').style.visibility).toBe('visible');
    expect(food('중식 우동').style.visibility).toBe('hidden');
    // 수면 가까이의 이름표는 밝은 물 위라 짙은 글씨, 기준을 넘는 음식은 붉은 값. 아주 작은 값은 0% 라 하지 않는다.
    expect(food('현미밥')).toHaveClass('is-shore');
    expect(food('현미밥')).toHaveTextContent('하루 기준의 1% 미만');
    expect(food('자장면')).toHaveClass('is-over');
    expect(food('김치찌개')).not.toHaveClass('is-over');

    scrollTo(706);
    await waitFor(() => expect(gauge()).toBe('706mg / 하루 기준의 31%'));
    expect(sea('gauge')[0]).not.toHaveAttribute('data-over');
    expect(food('김밥').style.visibility).toBe('visible');
    expect(food('현미밥').style.visibility).toBe('hidden');
    // 이름표는 문서의 제자리(그 깊이 바로 위)에 놓여 있다 — 옮기는 것은 브라우저의 스크롤이라 손가락에서 떨어지지 않는다.
    const spot = food('김밥').style.transform;
    expect(yOf(spot)).toBeCloseTo(depthY(FRAME, 706) - 58, 0);
    scroller().scrollTop += 40;
    await waitFor(() => expect(gauge()).not.toMatch(/^706mg/));
    expect(food('김밥').style.transform).toBe(spot);

    scrollTo(2300);
    await waitFor(() => expect(gauge()).toBe('2,300mg / 하루 기준의 100%'));
    expect(sea('limit')[0]!.style.visibility).toBe('visible');
    expect(sea('limit')[0]).toHaveTextContent('하루 기준2,300mg여기부터는 한 그릇만으로 하루 기준을 넘어요');
    // 가장 깊은 음식 아래로 내려가도 깊이는 그 음식의 값에 머문다(바닥에는 값이 없다).
    scrollTo(3560);
    await waitFor(() => expect(gauge()).toBe('3,400mg / 하루 기준의 148%'));
    expect(sea('gauge')[0]).toHaveAttribute('data-over');
    expect(sea('floor-text')[0]).toHaveTextContent('식약처가 한 그릇 무게까지 조사한 식당 음식 198가지 가운데 33가지는 한 그릇만으로 하루 기준을 넘었어요');
  });

  it('바다 안의 글은 읽기 프로그램에 숨기고 글로 보기를 알린다 — 바닥의 바꿔 보기·요령·마무리·출처는 그대로 읽힌다', async () => {
    renderAt(`/meal/stories/${story.slug}`);
    await findSea();
    expect(food('김밥').closest('[aria-hidden="true"]')).not.toBeNull();
    expect(screen.getByText(/음식마다의 값을 읽으려면 ‘글로 보기’/)).toBeInTheDocument();
    const floor = screen.getByRole('region', { name: '바닥에서' });
    expect(within(floor).getByRole('heading', { name: '얕은 곳에서 먹는 요령' })).toBeInTheDocument();
    expect(within(floor).getByText('국물은 남기기')).toBeInTheDocument();
    expect(within(floor).getByText('국물까지 다 먹었을 때예요.')).toBeInTheDocument();
    expect(within(floor).getByText('식약처 음식 표준데이터')).toBeInTheDocument();
    // 로그인 전 — 통계 단추는 없고, 기록 단추는 로그인 뒤 마무리 장면(바닥)으로 돌아올 주소를 넘긴다.
    expect(within(floor).queryByRole('link', { name: '통계에서 보기' })).not.toBeInTheDocument();
    expect(within(floor).getByRole('button', { name: '공유하기' })).toBeInTheDocument();
    fireEvent.click(within(floor).getByRole('button', { name: '로그인하고 먹은 메뉴 기록하기' }));
    expect(screen.getByTestId('where')).toHaveTextContent(`/login?next=${encodeURIComponent(`/meal/stories/${story.slug}?s=4`)}`);
  });

  it('게시본에는 초안 표시가 없고 검수일이 적힌다 — 초안(관리자에게만 온다)은 물 위에 초안이라고 띄우고 검수 전이라고 밝힌다', async () => {
    const live = renderAt(`/meal/stories/${story.slug}`);
    await findSea();
    expect(screen.queryByText('초안')).not.toBeInTheDocument();
    expect(screen.getByText('출처 · 검수 2026-12-23')).toBeInTheDocument();
    live.unmount();
    server.use(http.get(`${LIST_URL}/${story.slug}`, () => HttpResponse.json({ ...story, status: 'draft', reviewedAt: null })));
    renderAt(`/meal/stories/${story.slug}`);
    await findSea();
    expect(screen.getByText('초안')).toBeInTheDocument();
    expect(screen.getByText('출처 · 검수 전 초안')).toBeInTheDocument();
  });

  it('깊이 표시를 누르면 건너뛸 곳 — 고르면 그리로 가고 닫힌다. Esc 는 펼친 목록만 닫는다', async () => {
    reduceMotion();
    renderAt(`/meal/stories/${story.slug}?view=motion`);
    await findSea();
    const open = () => fireEvent.click(screen.getByRole('button', { name: '깊이 건너뛰기' }));
    open();
    const list = screen.getByRole('button', { name: '수면으로' }).closest('ul')!;
    expect(within(list).getAllByRole('button').map((b) => b.textContent)).toEqual(['수면으로', '하루 기준 2,300mg', '바닥으로']);
    // 초점이 깊이 표시에 있어야 Esc 가 온다 — 사파리는 단추를 눌러도 초점을 주지 않아 직접 준다.
    expect(sea('gauge')[0]).toHaveFocus();
    fireEvent.keyDown(list, { key: 'Escape' });
    expect(screen.queryByRole('button', { name: '수면으로' })).not.toBeInTheDocument();
    expect(sea('scroller')).toHaveLength(1);
    expect(sea('gauge')[0]).toHaveFocus();

    // 밖을 누르거나 키보드로 다른 단추에 가면 닫힌다. 목록 안을 누르는 것은 고르는 것이다.
    open();
    fireEvent.pointerDown(screen.getByRole('button', { name: '바닥으로' }));
    expect(screen.getByRole('button', { name: '바닥으로' })).toBeInTheDocument();
    fireEvent.pointerDown(sea('stage')[0]!);
    expect(screen.queryByRole('button', { name: '바닥으로' })).not.toBeInTheDocument();
    open();
    act(() => screen.getByRole('button', { name: '글로 보기' }).focus());
    expect(screen.queryByRole('button', { name: '바닥으로' })).not.toBeInTheDocument();

    open();
    fireEvent.click(screen.getByRole('button', { name: '하루 기준 2,300mg' }));
    expect(screen.queryByRole('button', { name: '수면으로' })).not.toBeInTheDocument();
    // 누른 단추는 사라졌다 — 초점은 바다로 가서 ↑↓·Esc 가 이어진다.
    expect(scroller()).toHaveFocus();
    // 기준선이 창 가운데보다 조금 위에 온다.
    await waitFor(() => expect(gauge()).toMatch(/^2,30\dmg \/ 하루 기준의 100%$/));
    open();
    fireEvent.click(screen.getByRole('button', { name: '수면으로' }));
    await waitFor(() => expect(gauge()).toBe('수면 / 아래로 내려가 봐요'));
    // 이야기를 떠나는 Esc 는 목록이 닫혀 있을 때.
    server.use(http.get(LIST_URL, () => HttpResponse.json({ items: [] })));
    fireEvent.keyDown(scroller(), { key: 'Escape' });
    expect(screen.getByTestId('where')).toHaveTextContent('/meal/stories');
    await waitFor(() => expect(observers.off).toBe(observers.on));
  });

  it('바닥의 바꿔 보기 — 누르면 그 음식이 사는 깊이까지 올라가 얼마나 얕아지는지 알리고, 바닥으로 돌아간다', async () => {
    reduceMotion();
    renderAt(`/meal/stories/${story.slug}?view=motion`);
    await findSea();
    fireEvent.click(screen.getByRole('button', { name: /중식 우동 대신 쌀국수/ }));
    const told = screen.getByRole('status');
    expect(told).toHaveTextContent('중식 우동 대신 쌀국수1,750mg 얕아져요');
    await waitFor(() => expect(gauge()).toMatch(/^1,65\dmg/));
    expect(food('쌀국수').style.visibility).toBe('visible');
    fireEvent.click(within(told).getByRole('button', { name: '바닥으로' }));
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(scroller()).toHaveFocus();
    await waitFor(() => expect(gauge()).toBe('3,400mg / 하루 기준의 148%'));
    // 알림은 닫기만 할 수도 있다.
    fireEvent.click(screen.getByRole('button', { name: /중식 우동 대신 쌀국수/ }));
    act(() => screen.getByRole('button', { name: '닫기' }).focus());
    fireEvent.click(screen.getByRole('button', { name: '닫기' }));
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(scroller()).toHaveFocus();
  });

  it('그림판은 창보다 크고 스크롤을 따라 문서 위를 옮겨 다닌다 — 늘 창을 덮고, 바다의 끝에서 멈춘다', async () => {
    renderAt(`/meal/stories/${story.slug}`);
    await findSea();
    const film = sea('film')[0]!;
    const covers = () => {
      const top = yOf(film.style.transform);
      return top <= scroller().scrollTop && top + Number.parseFloat(film.style.height) >= scroller().scrollTop + VIEW.h;
    };
    await waitFor(() => expect(film.style.transform).toBe('translate3d(0, 0px, 0)'));
    expect(Number.parseFloat(film.style.height)).toBeGreaterThan(VIEW.h);
    for (const depth of [706, 2300, 1044]) {
      scrollTo(depth);
      await waitFor(() => expect(yOf(film.style.transform)).toBeGreaterThan(0));
      await waitFor(() => expect(covers()).toBe(true));
    }
    // 바닥 이야기를 읽는 동안에는 바다의 끝에 놓인 채 함께 밀려 올라간다.
    scroller().scrollTop = 29_000;
    const sandEnd = Number.parseFloat(sea('body')[0]!.style.height);
    await waitFor(() => expect(yOf(film.style.transform) + Number.parseFloat(film.style.height)).toBeCloseTo(sandEnd, -1));
  });

  it('헤엄쳐 가는 길 — 동작 줄이기가 아니면 천천히 가고, 가는 길에 손을 대면 거기서 멈춘다', async () => {
    renderAt(`/meal/stories/${story.slug}`);
    await findSea();
    fireEvent.click(screen.getByRole('button', { name: '깊이 건너뛰기' }));
    fireEvent.click(screen.getByRole('button', { name: '바닥으로' }));
    await waitFor(() => expect(scroller().scrollTop).toBeGreaterThan(20));
    fireEvent.wheel(scroller());
    const stopped = scroller().scrollTop;
    await act(() => new Promise((r) => setTimeout(r, 120)));
    expect(scroller().scrollTop).toBe(stopped);
    expect(stopped).toBeLessThan(depthY(FRAME, 3400));
  });

  it('내 값이 늦게 와도 바다는 그대로 돈다 — 새로 띄우지 않고 놓인 것만 바뀌어, 헤엄치던 길이 끊기지 않는다', async () => {
    useAuthStore.setState({ token: 't', user, isGuest: false });
    server.use(
      http.get('/api/v1/meals/stats/nutrients', async () => {
        await delay(400);
        return HttpResponse.json({ status: 'ok', rows: [{ key: 'sodium', unit: 'mg', intakePerDay: 2140, percent: 93, status: 'ok', recordGap: false, reference: { kind: 'cdrr', amount: 2300 } }] });
      }),
      http.get('/api/v1/meals', async () => {
        await delay(700);
        return HttpResponse.json({ items: [{ eatenDate: '2026-12-21', items: [{ name: '부대찌개', menuName: null, kcal: 500, proteinG: 20, sodiumMg: 2505 }] }], nextCursor: null });
      }),
    );
    renderAt(`/meal/stories/${story.slug}`);
    await findSea();
    fireEvent.click(screen.getByRole('button', { name: '깊이 건너뛰기' }));
    fireEvent.click(screen.getByRole('button', { name: '바닥으로' }));
    // 가는 길에 하루 평균과 먹은 음식이 차례로 온다.
    await waitFor(() => expect(sea('mine')).toHaveLength(1));
    expect(gauge()).not.toMatch(/^3,400mg/);
    await waitFor(() => expect(sea('pin')).toHaveLength(1));
    await waitFor(() => expect(gauge()).toBe('3,400mg / 하루 기준의 148%'));
    expect(observers).toMatchObject({ on: 1, off: 0 });
  });

  it('창 크기를 바꾸면 그 자리에서 다시 그린다(다음 프레임까지 비어 있지 않게) — 보던 깊이는 그대로', async () => {
    renderAt(`/meal/stories/${story.slug}`);
    await findSea();
    scrollTo(1557);
    await waitFor(() => expect(gauge()).toBe('1,557mg / 하루 기준의 68%'));
    const before = food('라면').style.transform;
    view.w = 844;
    view.h = 336;
    act(() => observers.notify());
    // 프레임을 기다리지 않았는데 새 크기의 자리에 있다.
    expect(food('라면').style.transform).not.toBe(before);
    expect(scroller().scrollTop).toBeCloseTo(depthY(seaFrame(844, 336), 1557) - 336 / 2, 0);
    expect(gauge()).toBe('1,557mg / 하루 기준의 68%');
    // 접혀서 크기가 없는 순간에는 아무것도 바꾸지 않는다.
    const wide = food('라면').style.transform;
    view.w = 0;
    act(() => observers.notify());
    expect(food('라면').style.transform).toBe(wide);
  });

  it('물 — 그래픽 기억을 잃으면 같은 물빛의 그러데이션으로 이어 가고, 되살아나면 물을 다시 그린다', async () => {
    let drawn = 0;
    const gl = new Proxy({}, { get: (_, name) => () => (name === 'drawArrays' ? void (drawn += 1) : {}) });
    vi.mocked(HTMLCanvasElement.prototype.getContext).mockImplementation(((type: string) => (type === 'webgl' ? gl : null)) as never);
    renderAt(`/meal/stories/${story.slug}`);
    await findSea();
    const water = sea('water')[0]!;
    await waitFor(() => expect(drawn).toBeGreaterThan(0));
    expect(water.style.display).toBe('');
    expect(sea('film')[0]!.style.background).toBe('');

    fireEvent(water, new Event('webglcontextlost', { cancelable: true }));
    expect(water.style.display).toBe('none');
    await waitFor(() => expect(sea('film')[0]!.style.background).toContain('linear-gradient'));
    const lost = drawn;
    fireEvent(water, new Event('webglcontextrestored'));
    expect(water.style.display).toBe('');
    await waitFor(() => expect(drawn).toBeGreaterThan(lost));
  });

  it('생물 — 그래픽 기억을 잃었다 되살아난 캔버스(배율이 1 로 돌아간다)도 제 배율로 다시 그린다', async () => {
    reduceMotion();
    const scales: number[] = [];
    const ctx = new Proxy({} as Record<string, unknown>, {
      get: (own, name: string) => (name in own ? own[name] : (...args: number[]) => (name === 'setTransform' ? void scales.push(args[0]!) : name.startsWith('create') ? { addColorStop: () => {} } : undefined)),
      set: (own, name: string, value) => ((own[name] = value), true),
    });
    vi.mocked(HTMLCanvasElement.prototype.getContext).mockImplementation(((type: string) => (type === '2d' ? ctx : null)) as never);
    vi.stubGlobal('devicePixelRatio', 2);
    restore.push(() => vi.unstubAllGlobals());
    // 동작 줄이기면 스스로 다시 그리지 않으니, 되살아났다는 알림만으로 그려야 한다.
    renderAt(`/meal/stories/${story.slug}?view=motion`);
    await findSea();
    await waitFor(() => expect(scales.length).toBeGreaterThan(0));
    await act(() => new Promise((r) => setTimeout(r, 80)));
    const before = scales.length;
    fireEvent(sea('life')[0]!, new Event('contextrestored'));
    await waitFor(() => expect(scales.length).toBeGreaterThan(before));
    expect(new Set(scales)).toEqual(new Set([2]));
  });

  it('마무리·목록에서 돌아왔으면(?s=4) 바닥에서 시작한다', async () => {
    renderAt(`/meal/stories/${story.slug}?s=4`);
    await findSea();
    await waitFor(() => expect(gauge()).toBe('3,400mg / 하루 기준의 148%'));
  });

  it('로그인했으면 — 내 하루 평균이 제 깊이에(기준 대비·판정), 내가 먹은 음식은 그 이름표에 붙거나 제 깊이에 뜬다. 건너뛸 곳은 얕은 것부터', async () => {
    reduceMotion();
    useAuthStore.setState({ token: 't', user, isGuest: false });
    const asked: URLSearchParams[] = [];
    const eat = (eatenDate: string, name: string, sodiumMg: number | null, menuName: string | null = null) => ({ eatenDate, items: [{ name, menuName, kcal: 500, proteinG: 20, sodiumMg }] });
    server.use(
      http.get('/api/v1/meals/stats/nutrients', () =>
        HttpResponse.json({ status: 'ok', rows: [{ key: 'sodium', unit: 'mg', intakePerDay: 2140, percent: 93, status: 'ok', recordGap: false, reference: { kind: 'cdrr', amount: 2300 } }] }),
      ),
      http.get('/api/v1/meals', ({ request }) => {
        asked.push(new URL(request.url).searchParams);
        return HttpResponse.json({ items: [eat('2026-12-21', '찌개', 2505, '부대찌개'), eat('2026-12-19', '라면', 1549), eat('2026-12-18', '김밥', 700), eat('2026-12-18', '흰밥', 6)], nextCursor: null });
      }),
    );
    renderAt(`/meal/stories/${story.slug}?view=motion`);
    await findSea();
    await waitFor(() => expect(sea('mine')).toHaveLength(1));
    expect(sea('mine')[0]).toHaveTextContent('내 하루 평균2,140mg기준의 93% · 기준 안');
    // 많이 먹은 셋만 — 부대찌개는 같은 깊이에 사는 음식이 없어 따로(그 집에서 부르는 이름으로), 라면·김밥은 이름표에.
    await waitFor(() => expect(sea('pin')).toHaveLength(1));
    expect(sea('pin')[0]).toHaveTextContent('내가 먹은부대찌개2,505mg');
    expect(food('라면')).toHaveTextContent('12월 19일에 먹었어요');
    expect(food('김밥')).toHaveTextContent('12월 18일에 먹었어요');
    expect(food('현미밥')).not.toHaveTextContent('먹었어요');
    // 최근 2주의 기록만, 사진 없이.
    expect(asked).toHaveLength(1);
    expect(Object.fromEntries(asked[0]!)).toMatchObject({ limit: '100', withPhotos: '0' });
    expect(Date.parse(asked[0]!.get('to')!) - Date.parse(asked[0]!.get('from')!)).toBe(13 * 86_400_000);

    fireEvent.click(screen.getByRole('button', { name: '깊이 건너뛰기' }));
    const list = screen.getByRole('button', { name: '수면으로' }).closest('ul')!;
    expect(within(list).getAllByRole('button').map((b) => b.textContent)).toEqual(['수면으로', '내 하루 평균 2,140mg', '하루 기준 2,300mg', '내가 먹은 부대찌개', '바닥으로']);
    fireEvent.click(within(list).getByRole('button', { name: '내 하루 평균 2,140mg' }));
    await waitFor(() => expect(gauge()).toMatch(/^2,14\dmg \/ 하루 기준의 93%$/));
    expect(sea('mine')[0]!.style.visibility).toBe('visible');
    expect(screen.getByRole('link', { name: '통계에서 보기' })).toBeInTheDocument();
  });

  it('기록이 모자라거나 받지 못해도 바다는 그대로 — 잠수함만 없다', async () => {
    useAuthStore.setState({ token: 't', user, isGuest: false });
    server.use(
      http.get('/api/v1/meals/stats/nutrients', () => HttpResponse.json({ status: 'insufficient', rows: [] })),
      http.get('/api/v1/meals', () => HttpResponse.json({ message: '안 됨' }, { status: 500 })),
    );
    renderAt(`/meal/stories/${story.slug}`);
    await findSea();
    scrollTo(1557);
    await waitFor(() => expect(gauge()).toBe('1,557mg / 하루 기준의 68%'));
    expect(sea('mine')).toHaveLength(0);
    expect(sea('pin')).toHaveLength(0);
  });
});

describe('바다 이야기의 글 판', () => {
  it('동작 줄이기면 글로 보기가 기본 — 바다로 보기를 고를 수 있고, 글로 보기는 첫 장면부터', async () => {
    reduceMotion();
    renderAt(`/meal/stories/${story.slug}`);
    expect(await screen.findByRole('heading', { name: '나트륨 바다' })).toBeInTheDocument();
    expect(sea('scroller')).toHaveLength(0);
    expect(screen.queryByRole('button', { name: '영상으로 보기' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '바다로 보기' }));
    await findSea();
    expect(screen.getByTestId('where')).toHaveTextContent('view=motion');
    fireEvent.click(screen.getByRole('button', { name: '글로 보기' }));
    expect(await screen.findByText('1 / 4')).toBeInTheDocument();
    expect(screen.getByTestId('where')).toHaveTextContent(`/meal/stories/${story.slug}?s=1&view=text`);
  });

  it('깊이 내려가기 장면 — 얕은 것부터 값·기준 대비 %, 기준을 처음 넘는 자리에 선, 바꿔 보기와 센 수. 로그인 전에는 내 평균 대신 안내', async () => {
    const view = renderAt(`/meal/stories/${story.slug}?view=text&s=2`);
    expect(await screen.findByRole('heading', { name: '한 그릇에 든 나트륨의 깊이' })).toBeInTheDocument();
    expect(screen.getByText('식당·집 음식 한 그릇')).toBeInTheDocument();
    const rows = [...view.container.querySelectorAll('.mss-dive .mss-linelist > li')];
    expect(rows).toHaveLength(dive.items.length + 1);
    // 여섯 음식 다음에 선, 그 아래 둘은 기준을 넘는다.
    expect(rows[6]).toHaveTextContent('여기부터는 한 그릇만으로 하루 기준을 넘어요');
    expect(rows.map((r) => r.classList.contains('is-over'))).toEqual([false, false, false, false, false, false, false, true, true]);
    expect(rows[0]).toHaveTextContent('현미밥식당 한 그릇 · 600g5mg1% 미만');
    expect(rows[7]).toHaveTextContent('자장면식당 한 그릇 · 600g2,392mg104%');
    // 막대 — 가장 깊은 음식이 꽉 차고, 기준을 넘은 만큼은 따로 칠한다.
    const fill = (r: Element) => [...r.querySelectorAll<HTMLElement>('.mss-bar-fill')].map((b) => Math.round(Number.parseFloat(b.style.width)));
    expect(fill(rows[1]!)).toEqual([21]);
    expect(fill(rows[8]!)).toEqual([68, 32]);
    expect(screen.getByText('중식 우동 대신 쌀국수').closest('li')).toHaveTextContent('1,750mg 얕아져요');
    expect(screen.getByText(/198가지 가운데 33가지는/)).toBeInTheDocument();
    expect(screen.getByText(/로그인하면 내 식단 기록으로/)).toBeInTheDocument();
  });

  it('목록 카드 — 넘기는 장면 수 대신 내려가 보는 이야기', async () => {
    const card = (over: Record<string, unknown>) => ({ slug: story.slug, status: 'published', title: story.title, summary: story.summary, topic: story.topic, kicker: '깊이로 보는 나트륨', publishedAt: story.publishedAt, coverUrl: null, sceneCount: 4, look: 'sea', recipeFoodId: null, ...over });
    server.use(http.get(LIST_URL, () => HttpResponse.json({ items: [card({}), card({ slug: 'video', title: '영상 이야기', kicker: '영상 편', look: 'paper' })] })));
    renderAt('/meal/stories');
    expect(await screen.findByRole('link', { name: /시험 바다/ })).toHaveTextContent('깊이로 보는 나트륨 · 내려가 보는 이야기');
    expect(screen.getByRole('link', { name: /영상 이야기/ })).toHaveTextContent('영상 편 · 4장면');
  });
});

describe('바다 이야기의 말과 값', () => {
  it('말은 서버가 준 값을 옮길 뿐이다 — 기준 이름에 맞춰 조사가 바뀌고, 세지 않았으면 센 말이 없다', () => {
    expect(shareText('하루 기준', 68)).toBe('하루 기준의 68%');
    expect(shareText('하루 기준', 0)).toBe('하루 기준의 1% 미만');
    expect(shareText('하루 기준', null)).toBeNull();
    expect(diveSays({ ...dive, each: '한 컵', limit: { ...dive.limit, label: '하루 한도' }, census: null })).toEqual({ limit: '여기부터는 한 컵만으로 하루 한도를 넘어요', census: null });
    expect(diveSwapText(dive, dive.swaps[0]!)).toEqual({ title: '중식 우동 대신 쌀국수', gain: '1,750mg 얕아져요' });
  });

  it('먹은 음식 — 값이 큰 것부터 이름마다 가장 많았던 한 번. 값을 모르면 빼고, 음식마다의 값이 없는 영양소면 비어 있다', () => {
    const entry = (eatenDate: string, ...items: { name: string; menuName?: string; sodiumMg: number | null; kcal?: number }[]) =>
      ({ eatenDate, items: items.map((it) => ({ menuName: null, kcal: null, proteinG: null, ...it })) }) as unknown as Pick<MealEntryType, 'eatenDate' | 'items'>;
    const entries = [
      entry('2026-12-20', { name: '라면', sodiumMg: 1549 }, { name: '밥', sodiumMg: 5 }),
      entry('2026-12-18', { name: '라면', sodiumMg: 1800, kcal: 500 }, { name: '찌개', menuName: '부대찌개', sodiumMg: 2100 }, { name: '모르는 것', sodiumMg: null }, { name: '물', sodiumMg: 0 }),
    ];
    expect(eatenFoods(entries, 'sodium')).toEqual([
      { name: '부대찌개', value: 2100, date: '2026-12-18' },
      { name: '라면', value: 1800, date: '2026-12-18' },
      { name: '밥', value: 5, date: '2026-12-20' },
    ]);
    expect(eatenFoods(entries, 'kcal')).toEqual([{ name: '라면', value: 500, date: '2026-12-18' }]);
    expect(eatenFoods(entries, 'calcium')).toEqual([]);
  });

  it('영상 도구로 그리게 되면 줄 세우기로 — 얕은 것에서 깊은 것까지 고르게 일곱', () => {
    const lineup = diveLineup(dive);
    expect(lineup).toMatchObject({ type: 'lineup', title: dive.title, basis: dive.basis });
    expect(lineup.rows.map((r) => r.label)).toEqual(['현미밥', '김밥', '비빔밥', '쌀국수', '김치찌개', '자장면', '중식 우동']);
    expect(lineup.rows.map((r) => r.highlight)).toEqual([false, false, false, false, false, true, true]);
    expect(diveLineup({ ...dive, items: dive.items.slice(0, 3) }).rows).toHaveLength(3);
    const timeline = buildTimeline(story);
    expect(timeline.chapters).toHaveLength(4);
    expect(timeline.chapters.every((c) => c.duration > 0)).toBe(true);
  });
});
