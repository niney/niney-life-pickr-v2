import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { http, HttpResponse } from 'msw';
import { setMealDraftPrincipal, useAuthStore, useMealDraftStore } from '@repo/shared';
import { server } from '~/test/msw';
import { MealNewPage } from './MealEntryFormPage';

// 휴대폰 음식 찾기 시트(2026-11-08 리뉴얼 3단계) — 입력칸 대신 시트에서 고른다. 치기 전엔 자주 먹은 음식·최근 끼니
// 통째로, 치는 중엔 '그대로 넣기' → 내 기록 → 음식 목록(1인분 열량). 이름 있는 줄은 그 줄만 바꾼다.

const USER = {
  id: 'u1',
  email: 'u@x.com',
  role: 'USER',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
} as const;

const quick = (over: Record<string, unknown>) => ({
  name: '공기밥',
  foodId: 'f-rice',
  dishType: 'rice',
  mainIngredient: 'grain',
  cuisine: 'korean',
  isMain: false,
  portion: null,
  servings: null,
  portionSource: null,
  count: 0,
  lastEatenDate: null,
  from: 'default',
  kcal: 300,
  ...over,
});

const entryItem = (id: string, name: string, kcal: number) => ({
  id,
  name,
  foodId: null,
  dishType: null,
  mainIngredient: null,
  cuisine: null,
  portion: null,
  servings: null,
  portionSource: null,
  isMain: true,
  confidence: null,
  recognitionDishId: null,
  selectedCandidateRank: null,
  catalogMatchedBy: 'none',
  catalogMatchScore: null,
  source: 'manual',
  sortOrder: 0,
  kcal,
  proteinG: null,
  sodiumMg: null,
  nutritionFrom: null,
  nutritionBasis: 'direct',
});

const recentEntry = {
  id: 'e1',
  eatenAt: '2026-11-07T10:00:00.000Z',
  eatenDate: '2026-11-07',
  slot: 'dinner',
  mealType: null,
  placeId: null,
  placeName: null,
  memo: null,
  source: 'manual',
  originRecommendationId: null,
  items: [entryItem('i1', '김치찌개', 450), entryItem('i2', '계란말이', 150)],
  photos: [],
  recognition: null,
  photoPurgedAt: null,
  createdAt: '2026-11-07T10:00:00.000Z',
  updatedAt: '2026-11-07T10:00:00.000Z',
};

const original = window.matchMedia;
const asPhone = () => {
  window.matchMedia = ((query: string) => ({
    matches: /max-width:\s*47\.99rem/.test(query),
    media: query,
    onchange: null,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    addListener: () => undefined,
    removeListener: () => undefined,
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
};

const renderNew = () =>
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <MemoryRouter initialEntries={['/meal/new']}>
        <Routes>
          <Route path="/meal/new" element={<MealNewPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );

const sheet = () => screen.getByRole('dialog', { name: /음식 (찾기|바꾸기)/ });
const names = () => useMealDraftStore.getState().items.map((i) => i.name);

describe('음식 찾기 시트 — 휴대폰', () => {
  const asked: { frequent: (string | null)[]; search: (string | null)[] } = {
    frequent: [],
    search: [],
  };

  beforeEach(async () => {
    asPhone();
    asked.frequent = [];
    asked.search = [];
    sessionStorage.clear();
    useAuthStore.setState({ token: 't', user: { ...USER }, isGuest: false });
    await setMealDraftPrincipal('u1');
    useMealDraftStore.getState().clear();
    server.use(
      http.get('/api/v1/auth/me', () => HttpResponse.json(USER)),
      http.get('/api/v1/meals/time-presets', () => HttpResponse.json({ presets: [] })),
      // 새 기록의 기본 끼니 재료 — 오늘 '안 먹음'(오늘 적은 기록은 아래 기록 목록 대역이 받는다).
      http.get('/api/v1/meals/skips', () => HttpResponse.json({ skips: [] })),
      http.get('/api/v1/meals/items/frequent', ({ request }) => {
        const q = new URL(request.url).searchParams.get('q');
        asked.frequent.push(q);
        if (q)
          return HttpResponse.json({
            items: q.includes('김치')
              ? [
                  quick({
                    name: '김치볶음밥',
                    foodId: 'f-kbb',
                    dishType: 'stir_fry',
                    isMain: true,
                    count: 3,
                    from: 'history',
                    portion: 'large',
                    kcal: 720,
                  }),
                ]
              : [],
          });
        return HttpResponse.json({
          items: [
            quick({
              name: '제육볶음',
              foodId: 'f-jeyuk',
              dishType: 'stir_fry',
              isMain: true,
              count: 4,
              from: 'history',
              kcal: 610,
            }),
            quick({}),
          ],
        });
      }),
      http.get('/api/v1/food/search', ({ request }) => {
        asked.search.push(new URL(request.url).searchParams.get('q'));
        return HttpResponse.json({
          items: [
            {
              id: 'f-kbb',
              name: '김치볶음밥',
              repName: null,
              dishType: 'stir_fry',
              mainIngredient: null,
              cuisine: 'korean',
              popularity: 9,
              servingKcal: 700,
              myCount: 3,
            },
            {
              id: 'f-kimchi',
              name: '배추김치',
              repName: null,
              dishType: 'kimchi',
              mainIngredient: 'vegetable',
              cuisine: 'korean',
              popularity: 8,
              servingKcal: 18,
              myCount: 0,
            },
          ],
        });
      }),
      http.get('/api/v1/meals', () =>
        HttpResponse.json({ items: [recentEntry], nextCursor: null }),
      ),
      http.get('/api/v1/meals/extras', ({ request }) =>
        HttpResponse.json({
          date: new URL(request.url).searchParams.get('date'),
          known: ['dairy', 'fruit'],
          choices: { side: [quick({ name: '배추김치', foodId: 'f-kimchi', dishType: 'kimchi' })], dairy: [], fruit: [] },
        }),
      ),
    );
  });
  afterEach(() => {
    window.matchMedia = original;
    useMealDraftStore.getState().clear();
  });

  it('시트에서 국을 넣고 닫으면 음식 줄 바로 아래에서 같이 먹은 반찬을 묻는다', async () => {
    renderNew();
    fireEvent.click(await screen.findByRole('button', { name: '음식 찾기' }));
    const panel = sheet();
    fireEvent.change(within(panel).getByLabelText('음식 찾기'), { target: { value: '미역국' } });
    fireEvent.click(await within(panel).findByRole('button', { name: /'미역국' 그대로 넣기/ }));
    fireEvent.click(within(panel).getByRole('button', { name: /완료/ }));

    const extras = await screen.findByRole('region', { name: '같이 먹은 것' });
    // 저장 줄이 늘 화면 아래에 있어 맨 끝(어떻게 먹었나요 아래)에 두면 못 보고 저장한다.
    expect(extras.closest('.meal-form-main')).not.toBeNull();
    fireEvent.click(within(extras).getByRole('button', { name: '배추김치' }));
    expect(names()).toEqual(['미역국', '배추김치']);
    expect(useMealDraftStore.getState().items[1]).toMatchObject({ isMain: false, foodId: 'f-kimchi' });
  });

  it('빈 줄은 이름 입력칸 대신 음식 찾기 — 자주 먹은 음식은 빈 줄을 채우고, 최근 끼니는 통째로 넣는다', async () => {
    renderNew();
    // 휴대폰 입력 화면은 그대로다 — 빠른 추가 칩에 열량을 붙이지 않는다(넓은 화면만, 휴대폰은 시트가 보인다).
    expect(await screen.findByRole('button', { name: '제육볶음' })).not.toHaveTextContent('kcal');
    fireEvent.click(await screen.findByRole('button', { name: '음식 찾기' }));
    expect(screen.queryByLabelText('음식 이름')).not.toBeInTheDocument();

    const panel = sheet();
    fireEvent.click(await within(panel).findByRole('button', { name: /제육볶음/ }));
    expect(names()).toEqual(['제육볶음']);
    expect(within(panel).getByRole('button', { name: /제육볶음/ })).toHaveAttribute(
      'aria-pressed',
      'true',
    );

    fireEvent.click(await within(panel).findByRole('button', { name: /김치찌개, 계란말이/ }));
    expect(names()).toEqual(['제육볶음', '김치찌개', '계란말이']);
    fireEvent.click(within(panel).getByRole('button', { name: '3개 · 완료' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: '김치찌개 바꾸기' })).toBeInTheDocument();
    // 최근 끼니 통째로는 시트에만 — 넓은 화면처럼 음식 줄 위에 두지 않는다(받아 둔 최근 기록이 있어도).
    expect(screen.queryByRole('list', { name: '최근 끼니 통째로' })).not.toBeInTheDocument();
  });

  it('치면 그대로 넣기·내 기록(한 글자부터)·음식 목록(두 글자부터, 1인분 열량) — 김치는 반찬으로, 엔터는 친 이름 그대로', async () => {
    renderNew();
    fireEvent.click(await screen.findByRole('button', { name: '음식 찾기' }));
    const input = within(sheet()).getByLabelText('음식 찾기');

    fireEvent.change(input, { target: { value: '김치' } });
    expect(await within(sheet()).findByText('내 기록')).toBeInTheDocument();
    expect(within(sheet()).getByRole('button', { name: /'김치' 그대로 넣기/ })).toBeInTheDocument();
    // 내 기록의 김치볶음밥은 음식 목록에서 다시 보이지 않는다.
    const catalogRow = await within(sheet()).findByRole('button', { name: /배추김치/ });
    expect(catalogRow).toHaveTextContent('18kcal');
    expect(within(sheet()).getAllByRole('button', { name: /김치볶음밥/ })).toHaveLength(1);
    expect(asked.frequent).toContain('김치');
    expect(asked.search).toContain('김치');

    fireEvent.click(catalogRow);
    const kimchi = useMealDraftStore.getState().items.find((i) => i.name === '배추김치')!;
    expect(kimchi).toMatchObject({
      foodId: 'f-kimchi',
      isMain: false,
      source: 'catalog',
      catalogMatchedBy: 'food_id',
    });

    fireEvent.change(input, { target: { value: '엄마표 김치' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(names()).toEqual(['배추김치', '엄마표 김치']);
    expect(useMealDraftStore.getState().items[1]).toMatchObject({
      foodId: null,
      source: 'manual',
      isMain: true,
    });
    // 넣고 나면 검색칸을 비워 다음 음식을 바로 친다.
    expect(input).toHaveValue('');
  });

  it('엔터 — 친 이름과 같은 줄이 내 기록·음식 목록에 있으면 그 줄을 고른 것으로 넣는다', async () => {
    renderNew();
    fireEvent.click(await screen.findByRole('button', { name: '음식 찾기' }));
    const input = within(sheet()).getByLabelText('음식 찾기');

    // 음식 목록의 배추김치 — 목록 줄을 누른 것처럼 반찬으로, 연결까지(친 이름 그대로면 연결 없는 주식이었다).
    fireEvent.change(input, { target: { value: '배추김치' } });
    await within(sheet()).findByRole('button', { name: /^배추김치/ });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(useMealDraftStore.getState().items.find((i) => i.name === '배추김치')).toMatchObject({
      foodId: 'f-kimchi',
      isMain: false,
      source: 'catalog',
    });
    expect(input).toHaveValue('');

    // 내 기록의 김치볶음밥 — 지난번 양까지 따라온다.
    fireEvent.change(input, { target: { value: '김치볶음밥' } });
    await within(sheet()).findByRole('button', { name: /^김치볶음밥/ });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(useMealDraftStore.getState().items.find((i) => i.name === '김치볶음밥')).toMatchObject({
      foodId: 'f-kbb',
      portion: 'large',
      source: 'catalog',
    });
  });

  it('한 끼 안의 같은 이름은 한 번만 넣고, 엔터로 이미 넣은 이름은 빼지 않는다', async () => {
    server.use(
      http.get('/api/v1/meals', () =>
        HttpResponse.json({
          items: [
            {
              ...recentEntry,
              id: 'e2',
              items: [
                entryItem('i1', '공기밥', 300),
                entryItem('i2', '공기밥', 300),
                entryItem('i3', '된장찌개', 200),
              ],
            },
          ],
          nextCursor: null,
        }),
      ),
    );
    renderNew();
    fireEvent.click(await screen.findByRole('button', { name: '음식 찾기' }));
    // 같은 이름을 두 번 토글하면 넣었다가 도로 뺐다.
    fireEvent.click(
      await within(sheet()).findByRole('button', { name: /공기밥, 공기밥, 된장찌개/ }),
    );
    expect(names()).toEqual(['공기밥', '된장찌개']);

    const input = within(sheet()).getByLabelText('음식 찾기');
    fireEvent.change(input, { target: { value: '공기밥' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(names()).toEqual(['공기밥', '된장찌개']);
    expect(input).toHaveValue('');
    expect(within(sheet()).getByRole('button', { name: '2개 · 완료' })).toBeInTheDocument();
  });

  it('음식 목록이 찾은 게 모두 내 기록에 있으면 "찾지 못했어요" 대신 음식 목록 묶음을 감춘다', async () => {
    server.use(
      http.get('/api/v1/food/search', ({ request }) => {
        asked.search.push(new URL(request.url).searchParams.get('q'));
        return HttpResponse.json({
          items: [
            {
              id: 'f-kbb',
              name: '김치볶음밥',
              repName: null,
              dishType: 'stir_fry',
              mainIngredient: null,
              cuisine: 'korean',
              popularity: 9,
              servingKcal: 700,
              myCount: 3,
            },
          ],
        });
      }),
    );
    renderNew();
    fireEvent.click(await screen.findByRole('button', { name: '음식 찾기' }));
    fireEvent.change(within(sheet()).getByLabelText('음식 찾기'), { target: { value: '김치' } });
    expect(await within(sheet()).findByText('내 기록')).toBeInTheDocument();
    await waitFor(() => expect(asked.search).toContain('김치'));
    await waitFor(() => expect(within(sheet()).queryByText('찾는 중…')).not.toBeInTheDocument());
    expect(within(sheet()).queryByText('음식 목록')).not.toBeInTheDocument();
    expect(within(sheet()).queryByText('목록에서 찾지 못했어요.')).not.toBeInTheDocument();
  });

  it('이름 있는 줄은 그 줄만 바꾸고 닫는다', async () => {
    renderNew();
    fireEvent.click(await screen.findByRole('button', { name: '음식 찾기' }));
    fireEvent.change(within(sheet()).getByLabelText('음식 찾기'), { target: { value: '라면' } });
    fireEvent.keyDown(within(sheet()).getByLabelText('음식 찾기'), { key: 'Enter' });
    fireEvent.click(within(sheet()).getByRole('button', { name: /완료/ }));

    fireEvent.click(screen.getByRole('button', { name: '라면 바꾸기' }));
    expect(within(sheet()).getByLabelText('음식 찾기')).toHaveValue('라면');
    // 옛 이름이 통째로 골라져 있다 — 치면 바로 덮어쓴다.
    const replaceInput = within(sheet()).getByLabelText<HTMLInputElement>('음식 찾기');
    expect([replaceInput.selectionStart, replaceInput.selectionEnd]).toEqual([0, 2]);
    fireEvent.change(within(sheet()).getByLabelText('음식 찾기'), {
      target: { value: '김치볶음밥' },
    });
    // 내 기록 줄(이름으로 시작) — 디바운스 동안 보이는 '그대로 넣기' 줄이 아니라.
    await within(sheet()).findByText('내 기록');
    fireEvent.click(within(sheet()).getByRole('button', { name: /^김치볶음밥/ }));

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(names()).toEqual(['김치볶음밥']);
    // 내 기록에서 골랐다 — 지난번 양까지 따라온다.
    expect(useMealDraftStore.getState().items[0]).toMatchObject({
      foodId: 'f-kbb',
      portion: 'large',
      source: 'catalog',
    });
  });

  it('식당이 정해져 있으면 그 집 메뉴가 맨 위에 — 누르면 표준명 줄에 메뉴명·가격이 붙고, 줄을 바꿀 때도 따라간다', async () => {
    server.use(
      http.get('/api/v1/meals/place-menus', () =>
        HttpResponse.json({
          placeId: 'place-9',
          placeName: '숯토리',
          menus: [
            {
              menuName: '묵은지 김치찌개',
              price: 9000,
              recommend: true,
              foods: [
                { name: '김치찌개', foodId: 'f1', dishType: 'stew', mainIngredient: 'pork', cuisine: 'korean', isMain: true, kcal: 240 },
              ],
            },
            {
              menuName: '특곰탕',
              price: 15000,
              recommend: false,
              foods: [
                { name: '곰탕', foodId: 'f2', dishType: 'soup', mainIngredient: 'beef', cuisine: 'korean', isMain: true, kcal: 330 },
              ],
            },
          ],
        }),
      ),
    );
    useMealDraftStore.getState().start({
      eatenAt: new Date().toISOString(),
      eatenDate: '2026-11-13',
      slot: 'lunch',
      placeId: 'place-9',
      placeName: '숯토리',
    });
    useMealDraftStore.getState().addItem({
      name: '',
      foodId: null,
      dishType: null,
      mainIngredient: null,
      cuisine: null,
      portion: null,
      isMain: true,
      confidence: null,
      source: 'manual',
      candidates: [],
    });
    renderNew();

    fireEvent.click(await screen.findByRole('button', { name: '음식 찾기' }));
    const group = await within(sheet()).findByRole('heading', { name: '숯토리 메뉴' });
    // 자주 먹은 음식보다 위에 온다.
    expect(
      group.compareDocumentPosition(within(sheet()).getByRole('heading', { name: /자주 먹은 음식/ })) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    const kimchi = within(sheet()).getByRole('button', { name: /묵은지 김치찌개/ });
    expect(kimchi).toHaveTextContent('9,000원 · 대표 · 김치찌개로 기록');
    expect(kimchi).toHaveTextContent('240kcal');
    fireEvent.click(kimchi);
    expect(kimchi).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(within(sheet()).getByRole('button', { name: /1개 · 완료/ }));
    expect(useMealDraftStore.getState().items).toMatchObject([
      { name: '김치찌개', foodId: 'f1', menuName: '묵은지 김치찌개', menuPrice: 9000 },
    ]);

    // 그 줄을 다른 메뉴로 바꾸면 메뉴명·가격도 그 메뉴 것으로 — 치는 중엔 그 말이 든 메뉴만 보인다.
    fireEvent.click(screen.getByRole('button', { name: '김치찌개 바꾸기' }));
    fireEvent.change(within(sheet()).getByLabelText('음식 찾기'), { target: { value: '곰탕' } });
    const gomtang = await within(sheet()).findByRole('button', { name: /특곰탕/ });
    expect(within(sheet()).queryByRole('button', { name: /묵은지 김치찌개/ })).not.toBeInTheDocument();
    fireEvent.click(gomtang);
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(useMealDraftStore.getState().items).toMatchObject([
      { name: '곰탕', foodId: 'f2', source: 'catalog', menuName: '특곰탕', menuPrice: 15000 },
    ]);
  });

  it('엔터 — 친 이름이 그 집 메뉴명과 같으면 그 메뉴를 고른 것으로 넣는다(연결 없는 수동 항목이 되지 않게)', async () => {
    server.use(
      http.get('/api/v1/meals/place-menus', () =>
        HttpResponse.json({
          placeId: 'place-9',
          placeName: '숯토리',
          menus: [
            {
              menuName: '묵은지 김치찌개',
              price: 9000,
              recommend: true,
              foods: [
                { name: '김치찌개', foodId: 'f1', dishType: 'stew', mainIngredient: 'pork', cuisine: 'korean', isMain: true, kcal: 240 },
              ],
            },
          ],
        }),
      ),
    );
    useMealDraftStore.getState().start({
      eatenAt: new Date().toISOString(),
      eatenDate: '2026-11-13',
      slot: 'lunch',
      placeId: 'place-9',
      placeName: '숯토리',
    });
    renderNew();

    fireEvent.click(await screen.findByRole('button', { name: '음식 추가' }));
    const input = within(sheet()).getByLabelText('음식 찾기');
    await within(sheet()).findByRole('heading', { name: '숯토리 메뉴' });
    // 띄어쓰기가 달라도 같은 메뉴로 본다 — '그대로 넣기' 줄은 뜨지 않는다.
    fireEvent.change(input, { target: { value: '묵은지김치찌개' } });
    await waitFor(() =>
      expect(within(sheet()).queryByRole('button', { name: /그대로 넣기/ })).not.toBeInTheDocument(),
    );
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(useMealDraftStore.getState().items).toMatchObject([
      { name: '김치찌개', foodId: 'f1', menuName: '묵은지 김치찌개', menuPrice: 9000 },
    ]);
    expect(input).toHaveValue('');
    expect(within(sheet()).getByRole('button', { name: /1개 · 완료/ })).toBeInTheDocument();
  });

  it('고르는 묶음이 있는 메뉴는 줄 아래에서 고른 뒤 넣는다 — 줄을 바꿀 때도 고른 것으로 바뀐다', async () => {
    server.use(
      http.get('/api/v1/meals/place-menus', () =>
        HttpResponse.json({
          placeId: 'place-9',
          placeName: '도원반점',
          menus: [
            {
              menuName: '이 코스(2인이상)',
              price: 35000,
              recommend: false,
              foods: [
                { name: '유산슬', foodId: 'f4', dishType: 'stir_fry', mainIngredient: 'seafood', cuisine: 'chinese', isMain: true, kcal: 114, portion: 'small' },
              ],
              choices: [
                {
                  label: '식사',
                  options: [
                    { name: '짜장면', foodId: 'f5', dishType: 'noodle', mainIngredient: 'grain', cuisine: 'chinese', isMain: true, kcal: 551, portion: 'small' },
                    { name: '짬뽕', foodId: 'f6', dishType: 'noodle', mainIngredient: 'seafood', cuisine: 'chinese', isMain: true, kcal: 278, portion: 'small' },
                  ],
                },
              ],
            },
            {
              menuName: '후식 냉면(물/비빔)',
              price: 6000,
              recommend: false,
              foods: [],
              choices: [
                {
                  label: null,
                  options: [
                    { name: '물냉면', foodId: 'f7', dishType: 'noodle', mainIngredient: 'grain', cuisine: 'korean', isMain: true, kcal: 480 },
                    { name: '비빔냉면', foodId: 'f8', dishType: 'noodle', mainIngredient: 'grain', cuisine: 'korean', isMain: true, kcal: 560 },
                  ],
                },
              ],
            },
          ],
        }),
      ),
    );
    useMealDraftStore.getState().start({
      eatenAt: new Date().toISOString(),
      eatenDate: '2026-11-14',
      slot: 'dinner',
      placeId: 'place-9',
      placeName: '도원반점',
    });
    useMealDraftStore.getState().addItem({
      name: '',
      foodId: null,
      dishType: null,
      mainIngredient: null,
      cuisine: null,
      portion: null,
      isMain: true,
      confidence: null,
      source: 'manual',
      candidates: [],
    });
    renderNew();

    fireEvent.click(await screen.findByRole('button', { name: '음식 찾기' }));
    const course = await within(sheet()).findByRole('button', { name: /이 코스/ });
    expect(course).toHaveTextContent('392~665kcal');
    fireEvent.click(course);
    expect(course).toHaveAttribute('aria-expanded', 'true');
    expect(useMealDraftStore.getState().items.filter((it) => it.name)).toEqual([]);
    const add = within(sheet()).getByRole('button', { name: '넣기' });
    expect(add).toBeDisabled();
    // 메뉴 줄 이름에도 선택지가 적혀 있으니 고르는 칸 안에서 찾는다.
    fireEvent.click(
      within(within(sheet()).getByRole('group', { name: '식사 고르기' })).getByRole('button', { name: /짜장면/ }),
    );
    fireEvent.click(add);
    // 코스는 두 줄로 풀려 들어가니 넣은 개수도 줄 수(2)로 센다.
    expect(course).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(within(sheet()).getByRole('button', { name: /2개 · 완료/ }));
    expect(useMealDraftStore.getState().items).toMatchObject([
      { name: '유산슬', portion: 'small', menuName: '이 코스(2인이상)', menuPrice: 35000 },
      { name: '짜장면', portion: 'small', menuName: '이 코스(2인이상)', menuPrice: null },
    ]);

    // 짜장면 줄을 냉면 메뉴로 바꾼다 — 고르는 것만 있는 메뉴라 고른 하나로 바뀐다.
    fireEvent.click(screen.getByRole('button', { name: '짜장면 바꾸기' }));
    fireEvent.change(within(sheet()).getByLabelText('음식 찾기'), { target: { value: '냉면' } });
    fireEvent.click(await within(sheet()).findByRole('button', { name: /후식 냉면/ }));
    fireEvent.click(
      within(within(sheet()).getByRole('group', { name: '하나 고르기' })).getByRole('button', { name: /비빔냉면/ }),
    );
    fireEvent.click(within(sheet()).getByRole('button', { name: '넣기' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(useMealDraftStore.getState().items).toMatchObject([
      { name: '유산슬', menuName: '이 코스(2인이상)' },
      { name: '비빔냉면', foodId: 'f8', portion: null, menuName: '후식 냉면(물/비빔)', menuPrice: 6000 },
    ]);
  });
});
