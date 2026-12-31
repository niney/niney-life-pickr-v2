import { Suspense } from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { http, HttpResponse } from 'msw';
import type { MealRecipePartsType, MealStoryFigureType, MealStorySceneType, MealStoryType } from '@repo/api-contract';
import { useAuthStore } from '@repo/shared';
import { server } from '~/test/msw';
import { MealEntry } from '../meal/MealEntry';
import { SWAP_SAYS, baseKey, keyWith, posterSwaps, swapDiff, swapDiffText, swapSays, swapTone, validKey } from './motion/fridge/fridgeLayout';
import { buildTimeline, swapLineup } from './motion/timeline';

// 냉장고 이야기(look: fridge) — 재료를 눌러 대신 넣을 것으로 바꿔 보는 화면(MealStoryFridge)과 그 글 판(바꿔 보기 장면).
// 값은 서버가 조합마다 낸 것(combos)뿐이다 — 화면은 고르고, 두 조합의 값을 빼서 차이를 보인다.

configure({ asyncUtilTimeout: 5000 });

type Swap = Extract<MealStorySceneType, { type: 'swap' }>;
const LIST_URL = '/api/v1/meal-stories';
const fig = (over: Partial<MealStoryFigureType> = {}): MealStoryFigureType => ({ value: null, unit: 'kcal', basis: null, detail: null, sources: [], my: null, equivalent: null, ...over });

// 곤약면 칸(그대로·양배추·국수호박) × 고추장 칸(그대로·진간장) = 여섯 조합.
const swap: Swap = {
  type: 'swap',
  title: '냉장고에 없는 건 바꿔요',
  basis: '반반 비빔국수 1인분',
  shelves: [
    {
      shelf: 'top',
      items: [
        { label: '삶은 소면', amount: '145g', item: 'somen', slot: null },
        { label: '곤약면', amount: '150g', item: 'konjac', slot: 0 },
      ],
    },
    { shelf: 'door', items: [{ label: '고추장', amount: '15g', item: 'gochujang', slot: 1 }] },
  ],
  slots: [
    {
      missing: '곤약면이 없으면',
      options: [
        { label: '곤약면', amount: '150g', item: 'konjac' },
        { label: '데친 양배추', amount: '150g', item: 'cabbage' },
        { label: '국수호박', amount: '150g', item: 'squash' },
      ],
    },
    {
      missing: '고추장이 없으면',
      options: [
        { label: '고추장', amount: '15g', item: 'gochujang' },
        { label: '진간장', amount: '1큰술 15g', item: 'soy' },
      ],
    },
  ],
  combos: {
    '00': { name: '반반 비빔국수', kcal: 357, proteinG: 14, sodiumMg: 541 },
    '10': { name: '반반 비빔국수(데친 양배추)', kcal: 375, proteinG: 15, sodiumMg: 549 },
    '20': { name: '반반 비빔국수(국수호박)', kcal: 370, proteinG: 15, sodiumMg: 540 },
    '01': { name: '반반 비빔국수(진간장)', kcal: 341, proteinG: 15, sodiumMg: 886 },
    '11': { name: '반반 비빔국수(데친 양배추·진간장)', kcal: 359, proteinG: 16, sodiumMg: 894 },
    '21': { name: '반반 비빔국수(국수호박·진간장)', kcal: 354, proteinG: 16, sodiumMg: 885 },
  },
  courses: [
    { name: '기본', say: '소면 반에 곤약면 반', pick: '00' },
    { name: '곤약면이 없을 때', say: '그릇은 데친 양배추로 채워요', pick: '10' },
  ],
  note: '대신 넣는 재료는 같은 무게로 셌어요.',
};
const story: MealStoryType = {
  slug: 'fridge-test',
  status: 'draft',
  title: '시험 냉장고',
  summary: '시험 요약',
  topic: { nutrient: 'kcal', direction: 'reduce' },
  look: 'fridge',
  publishedAt: '2026-12-25',
  reviewedAt: null,
  coverUrl: null,
  scenes: [
    { type: 'cover', kicker: '국수 열량 줄이기', title: '있는 재료로 비빔국수 열량 줄이기', subtitle: '없는 재료는 바꿔 봐요', image: null },
    swap,
    { type: 'bars', title: '흔한 것과 반반', bars: [{ label: '비빔국수', figure: fig({ value: 510 }), aside: null, highlight: false }, { label: '반반', figure: fig({ value: 357 }), aside: null, highlight: true }], fraction: null, note: null },
    { type: 'outro', title: '오늘 국수는 반반으로', text: null, actions: ['record', 'share'] },
  ],
  recipe: {
    name: '반반 비빔국수',
    servings: 1,
    dishType: 'noodle',
    ingredients: [{ label: '삶은 소면', grams: 145, note: null, food: '소면', icon: null }],
    steps: [{ text: '삶는다', tip: null, image: null }],
    nutrition: [{ key: 'kcal', label: '열량', figure: fig({ value: 357 }) }],
  },
  sources: [{ id: 'mfds-raw', label: '식약처 원재료 표준데이터', url: null }],
};

// 기록 화면이 받는 재료 — 바꿔 보기의 칸 차례(slot)로 고른 조합을 재료로 옮긴다.
const part = (id: string, kcal: number) => ({ id, label: id, detail: id, grams: 10, values: { kcal } });
const parts: MealRecipePartsType = {
  slug: 'fridge-test',
  name: '반반 비빔국수',
  ingredients: [
    { ...part('noodle', 300), options: [], similar: [], slot: null },
    { ...part('konjac', 10), options: [part('cabbage', 28), part('squash', 23)], similar: [], slot: 0 },
    { ...part('gochujang', 47), options: [part('soy', 31)], similar: [], slot: 1 },
  ],
  pantry: [],
};

const Where = () => {
  const loc = useLocation();
  return (
    <>
      <p data-testid="where">{`${loc.pathname}${loc.search}`}</p>
      <output data-testid="quick">{JSON.stringify((loc.state as { mealEntry?: { ask?: { quick?: unknown } } } | null)?.mealEntry?.ask?.quick ?? null)}</output>
    </>
  );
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

const where = (): string => screen.getByTestId('where').textContent ?? '';
const tile = (name: RegExp): HTMLElement => screen.getByText(name, { selector: '.msf-tile b' }).closest('.msf-tile') as HTMLElement;

const restore: (() => void)[] = [];
beforeEach(() => {
  // 영상·냉장고 화면은 ResizeObserver 가 있어야 고른다(없으면 글로 보기).
  Object.defineProperty(window, 'ResizeObserver', {
    configurable: true,
    writable: true,
    value: class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  });
  restore.push(() => Reflect.deleteProperty(window, 'ResizeObserver'));
  useAuthStore.setState({ token: null, user: null, isGuest: false });
  server.use(http.get(`${LIST_URL}/${story.slug}`, () => HttpResponse.json(story)));
});
afterEach(() => {
  for (const fn of restore.splice(0)) fn();
});

describe('냉장고로 보기', () => {
  it('영상 대신 냉장고가 뜬다 — 칸마다 재료, 바꿀 수 있는 재료는 단추이고 아래에 레시피 그대로의 한 그릇 값', async () => {
    renderAt(`/meal/stories/${story.slug}`);
    expect(await screen.findByRole('heading', { name: '냉장고에 없는 건 바꿔요' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: '시험 냉장고' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '있는 재료로 비빔국수 열량 줄이기', level: 1 })).toBeInTheDocument();
    // 바꿀 수 없는 재료(삶은 소면)는 단추가 아니다.
    expect(screen.queryByRole('button', { name: /삶은 소면/ })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /곤약면 150g — 눌러서 바꾸기/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /고추장 15g — 눌러서 바꾸기/ })).toBeInTheDocument();
    expect(tile(/한 그릇 열량/)).toHaveTextContent('357kcal');
    expect(tile(/^나트륨$/)).toHaveTextContent('541mg레시피 그대로');
    expect(screen.getByRole('button', { name: '기본' })).toHaveAttribute('aria-pressed', 'true');
    // 다른 장면은 글로 보기의 장면 그대로 카드로 놓인다.
    expect(screen.getByRole('heading', { name: '흔한 것과 반반' })).toBeInTheDocument();
  });

  it('재료를 누르면 고르는 창 — 지금 조합에서 바꾸면 달라지는 값, 고르면 한 그릇과 주소(?k=)가 바뀌고 초점은 그 재료로', async () => {
    renderAt(`/meal/stories/${story.slug}`);
    const konjac = await screen.findByRole('button', { name: /곤약면 150g — 눌러서 바꾸기/ });
    fireEvent.click(konjac);
    const sheet = screen.getByRole('dialog', { name: '곤약면이 없으면' });
    const cabbage = within(sheet).getByRole('button', { name: /데친 양배추/ });
    // 차이는 두 조합의 값을 뺀 것 — 열량은 늘면 나쁜 쪽, 단백질은 늘면 좋은 쪽.
    expect(cabbage).toHaveTextContent('열량 +18kcal');
    expect(within(cabbage).getByText('열량 +18kcal')).toHaveAttribute('data-tone', 'bad');
    expect(within(cabbage).getByText('단백질 +1g')).toHaveAttribute('data-tone', 'good');
    expect(within(sheet).getByRole('button', { name: /곤약면.*레시피 재료/ })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(cabbage);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(where()).toBe(`/meal/stories/${story.slug}?k=10`);
    expect(tile(/한 그릇 열량/)).toHaveTextContent('375kcal레시피보다 +18kcal');
    const changed = screen.getByRole('button', { name: /데친 양배추 150g, 곤약면 대신 — 눌러서 바꾸기/ });
    expect(changed).toHaveFocus();
    // 이름 붙인 조합이면 그 단추가 눌린다.
    expect(screen.getByRole('button', { name: '곤약면이 없을 때' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText('그릇은 데친 양배추로 채워요')).toBeInTheDocument();
  });

  it('나트륨이 크게 늘면 따로 알린다 — 고추장 대신 진간장. 조합 단추 \'기본\'은 주소의 고른 것을 지운다. Esc 는 창만 닫는다', async () => {
    renderAt(`/meal/stories/${story.slug}`);
    fireEvent.click(await screen.findByRole('button', { name: /고추장 15g — 눌러서 바꾸기/ }));
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(where()).toBe(`/meal/stories/${story.slug}`);
    fireEvent.click(screen.getByRole('button', { name: /고추장 15g — 눌러서 바꾸기/ }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: /진간장/ }));
    expect(tile(/^나트륨$/)).toHaveClass('is-hot');
    expect(screen.getByText(/나트륨이 345mg 늘어요/)).toHaveClass('msf-warn');
    expect(screen.getByText(/내가 고른 조합/)).toBeInTheDocument();
    // 주소를 바꿔도 바로 들어온 화면이라는 것은 그대로 — 나가기는 '건강식단'(뒤로 가기가 이 사이트 밖으로 나가지 않게).
    expect(screen.getByRole('button', { name: '건강식단' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '기본' }));
    expect(where()).toBe(`/meal/stories/${story.slug}`);
    expect(tile(/한 그릇 열량/)).toHaveTextContent('357kcal');
  });

  it('고른 대로 기록 — 로그인 전이면 고른 조합을 주소에 싣고 로그인으로, 로그인했으면 그 조합으로 음식을 맞춰 새 기록으로', async () => {
    renderAt(`/meal/stories/${story.slug}?k=11`);
    expect(await screen.findByText('반반 비빔국수(데친 양배추·진간장)')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '로그인하고 고른 대로 기록' }));
    expect(where()).toBe(`/login?next=${encodeURIComponent(`/meal/stories/${story.slug}?s=2&k=11`)}`);
  });

  it('로그인했으면 레시피 음식 하나로 — 고른 조합은 그 음식에 넣은 재료로 옮겨 새 기록에 넘긴다', async () => {
    useAuthStore.setState({ token: 't', user: { id: 'u1', email: 'u@x.com', role: 'USER', createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z' }, isGuest: false });
    const bodies: unknown[] = [];
    server.use(
      http.post(`${LIST_URL}/${story.slug}/food`, async ({ request }) => {
        bodies.push(request.headers.get('content-type') ? await request.json() : null);
        return HttpResponse.json({ foodId: 'f-1', name: '반반 비빔국수', dishType: 'noodle' });
      }),
      http.get(`${LIST_URL}/${story.slug}/recipe`, () => HttpResponse.json(parts)),
    );
    renderAt(`/meal/stories/${story.slug}?k=11`);
    fireEvent.click(await screen.findByRole('button', { name: '고른 대로 기록' }));
    await waitFor(() => expect(where()).toBe('/meal/new'));
    // 조합마다 음식을 만들지 않는다 — 몸 없이 레시피 음식을 받는다.
    expect(bodies).toEqual([null]);
    expect(JSON.parse(screen.getByTestId('quick').textContent ?? 'null')).toMatchObject({
      name: '반반 비빔국수',
      foodId: 'f-1',
      recipe: { slug: story.slug, removed: [], swaps: { konjac: 'cabbage', gochujang: 'soy' }, added: [] },
    });
  });

  it('글로 보기 — 재료마다 대신 넣을 것과 레시피 그대로와의 차이, 이름 붙인 조합. 위 단추로 냉장고로 돌아간다', async () => {
    renderAt(`/meal/stories/${story.slug}?view=text&s=2`);
    expect(await screen.findByText('곤약면이 없으면')).toBeInTheDocument();
    expect(screen.getByText(/레시피 그대로/).closest('p')).toHaveTextContent('레시피 그대로 357kcal · 단백질 14g · 나트륨 541mg');
    expect(screen.getByText('나트륨 +345mg')).toHaveAttribute('data-tone', 'bad');
    expect(screen.getByText(/그릇은 데친 양배추로 채워요/).closest('li')).toHaveTextContent('곤약면이 없을 때 375kcal · 단백질 15g · 나트륨 549mg');
    fireEvent.click(screen.getByRole('button', { name: '냉장고로 보기' }));
    expect(await screen.findByRole('button', { name: /곤약면 150g — 눌러서 바꾸기/ })).toBeInTheDocument();
  });
});

describe('fridgeLayout', () => {
  it('조합 키 — 칸 하나만 바꾸고, 이 장면에 없는 조합(주소에 잘못 적힌 것)은 레시피 그대로로', () => {
    expect(baseKey(swap)).toBe('00');
    expect(keyWith('00', 1, 1)).toBe('01');
    expect(validKey(swap, '21')).toBe('21');
    for (const bad of [null, '', '3', '31', '000', 'ab']) expect(validKey(swap, bad), String(bad)).toBe('00');
  });

  it('차이와 좋아지는 쪽 — 열량·나트륨은 줄면, 단백질은 늘면 좋다. 값을 모르면 ?', () => {
    expect(swapDiff(swap.combos['00']!, swap.combos['01']!, 'sodiumMg')).toBe(345);
    expect(swapTone('sodiumMg', 345)).toBe('bad');
    expect(swapTone('kcal', -16)).toBe('good');
    expect(swapTone('proteinG', 1)).toBe('good');
    expect(swapTone('proteinG', 0)).toBe('same');
    expect(swapDiffText('kcal', -16)).toBe('열량 −16kcal');
    expect(swapDiffText('proteinG', 0)).toBe('단백질 그대로');
    expect(swapDiff({ kcal: null, proteinG: 1, sodiumMg: 1 }, swap.combos['00']!, 'kcal')).toBeNull();
    expect(swapDiffText('sodiumMg', null)).toBe('나트륨 ?');
  });

  it('한 줄 말 — 열량은 5% 안이면 거의 같다, 단백질은 3g 넘게, 나트륨은 1.4배부터 따로 알린다', () => {
    expect(SWAP_SAYS).toEqual({ kcalSame: 0.05, proteinG: 3, sodiumRatio: 1.4 });
    expect(swapSays(swap, '00').warn).toBeNull();
    expect(swapSays(swap, '20')).toEqual({ text: '열량은 거의 같아요.', warn: null });
    expect(swapSays(swap, '10').text).toBe('열량이 18kcal 늘어요.');
    // −16kcal 은 357kcal 의 4.5% — '거의 같다'. 나트륨은 1.6배라 따로 알린다.
    expect(swapSays(swap, '01')).toEqual({ text: '열량은 거의 같아요.', warn: '나트륨이 345mg 늘어요 — 양념은 맛을 보며 덜어 넣어요.' });
    const protein: Swap = { ...swap, combos: { ...swap.combos, '10': { name: 'x', kcal: 357, proteinG: 21, sodiumMg: 541 } } };
    expect(swapSays(protein, '10').text).toBe('열량은 거의 같아요. 단백질은 7g 더해져요.');
  });

  it('그림 표지의 자석 — 앞에서부터 세 자리의 레시피 재료와 대신 넣을 첫째 것. 바꿔 보기가 없으면 비운다', () => {
    expect(posterSwaps(swap).map((s) => [s.base.item, s.other.item])).toEqual([
      ['konjac', 'cabbage'],
      ['gochujang', 'soy'],
    ]);
    const slot = swap.slots[0]!;
    expect(posterSwaps({ ...swap, slots: [slot, slot, slot, slot] })).toHaveLength(3);
    expect(posterSwaps(null)).toEqual([]);
  });

  it('영상 도구로 그리면 줄 세우기로 대신한다 — 레시피 그대로와 이름 붙인 조합의 열량', () => {
    const lineup = swapLineup(swap);
    expect(lineup.rows.map((r) => [r.label, r.figure.value, r.highlight])).toEqual([
      ['레시피 그대로', 357, true],
      ['곤약면이 없을 때', 375, false],
    ]);
    expect(buildTimeline(story).chapters.length).toBe(story.scenes.length);
  });
});
