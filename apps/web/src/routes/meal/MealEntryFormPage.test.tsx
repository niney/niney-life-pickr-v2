import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useParams, type InitialEntry } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { http, HttpResponse } from 'msw';
import type { FrequentMealItemType, MealEntryType, MealRecommendationType } from '@repo/api-contract';
import { toLocalDateKey } from '@repo/utils';
import {
  emptyMealItem,
  mealDraftInitForRepeat,
  prepareMealEntry,
  setMealDraftPrincipal,
  startMealDraftFromRecommendation,
  useAuthStore,
  useMealDraftStore,
  type MealEntryAsk,
} from '@repo/shared';
import { exifJpeg } from '~/test/fixtures/exifJpeg';
import { server } from '~/test/msw';
import { MealEditPage, MealNewPage } from './MealEntryFormPage';
import { mealEntryState } from './mealEntryStart';

// 식단 입력(웹) — 새 기록과 수정. 저장 payload(출처·추천 연결·사진·인식 원본), 사진 넣기(고르기·끌어다 놓기·
// 붙여넣기 → 올리기 → 인식, 촬영 시각 반영)와 draft 복원 대기·이어 쓰기 규칙을 고정한다.

const USER = {
  id: 'u1',
  email: 'u@x.com',
  role: 'USER',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
} as const;

const ME_URL = '/api/v1/auth/me';
const ENTRIES_URL = '/api/v1/meals';
const PRESETS_URL = '/api/v1/meals/time-presets';
const FOOD_SEARCH_URL = '/api/v1/food/search';
const FREQUENT_URL = '/api/v1/meals/items/frequent';
const PHOTOS_URL = '/api/v1/meals/photos';
const RECOGNIZE_URL = '/api/v1/meals/recognize';
const PLACE_MENUS_URL = '/api/v1/meals/place-menus';
const EXTRAS_URL = '/api/v1/meals/extras';
const RESTAURANTS_URL = '/api/v1/restaurants/public';
const SKIPS_URL = '/api/v1/meals/skips';

const placeMenu = (over: Partial<Record<string, unknown>> = {}) => ({
  menuName: '묵은지 김치찌개',
  price: 9000,
  recommend: true,
  foods: [
    { name: '김치찌개', foodId: 'f1', dishType: 'stew', mainIngredient: 'pork', cuisine: 'korean', isMain: true, kcal: 240 },
  ],
  ...over,
});

const recognizeResult = {
  dishes: [
    {
      recognitionDishId: 'd1',
      name: '된장찌개',
      candidates: [
        { name: '된장찌개', confidence: 0.6 },
        { name: '청국장', confidence: 0.3 },
      ],
      confidence: 0.6,
      isMain: true,
      portion: 'normal',
      isDrink: false,
      photoIndex: 0,
      foodId: 'f-doenjang',
      matchedName: '된장찌개',
      dishType: 'stew',
      mainIngredient: null,
      cuisine: 'korean',
      selectedCandidateRank: 0,
      catalogMatchedBy: 'food_id',
      catalogMatchScore: 1,
    },
    {
      recognitionDishId: 'd2',
      name: '공기밥',
      candidates: [],
      confidence: 0.9,
      isMain: false,
      portion: null,
      isDrink: false,
      photoIndex: 0,
      foodId: null,
      matchedName: null,
      dishType: null,
      mainIngredient: null,
      cuisine: null,
    },
  ],
  model: 'vision-test',
  promptVersion: 3,
  warning: null,
};

// 사진 올리기(장마다 tok-1, tok-2 …)·썸네일·인식 핸들러. 올린 요청 수와 인식 요청 본문을 돌려준다.
const photoHandlers = (opts: { recognize?: () => Response | Promise<Response> } = {}) => {
  const state = { uploads: 0, recognizeBodies: [] as Array<Record<string, unknown>> };
  server.use(
    http.post(PHOTOS_URL, () => {
      state.uploads += 1;
      return HttpResponse.json({
        token: `tok-${state.uploads}`,
        previewUrl: '',
        thumbUrl: '',
        width: 10,
        height: 10,
        byteSize: 100,
      });
    }),
    http.get('/api/v1/meals/photos/:token/thumb', () =>
      HttpResponse.arrayBuffer(new ArrayBuffer(8), { headers: { 'Content-Type': 'image/jpeg' } }),
    ),
    http.post(RECOGNIZE_URL, async ({ request }) => {
      state.recognizeBodies.push((await request.json()) as Record<string, unknown>);
      return opts.recognize ? opts.recognize() : HttpResponse.json(recognizeResult);
    }),
  );
  return state;
};

const photoFile = (name = 'lunch.jpg', content: BlobPart = 'jpeg') =>
  new File([content], name, { type: 'image/jpeg' });

const fileInput = () => document.querySelector('input[type="file"]') as HTMLInputElement;

const quickItem = (over: Partial<Record<string, unknown>> = {}) => ({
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
  ...over,
});

// 입구가 들고 오는 자주 먹은 음식(계약 타입).
const quickAsk = (over: Partial<Record<string, unknown>> = {}) =>
  quickItem(over) as unknown as FrequentMealItemType;

const savedEntry = (over: Partial<Record<string, unknown>> = {}) => ({
  id: 'e1',
  eatenAt: '2026-09-27T03:30:00.000Z',
  eatenDate: '2026-09-27',
  slot: 'lunch',
  mealType: 'dining_out',
  placeId: 'place-1',
  placeName: '숯토리',
  memo: '팀 점심',
  source: 'photo',
  originRecommendationId: null,
  items: [
    {
      id: 'i1',
      name: '김치찌개',
      foodId: 'f1',
      dishType: 'stew',
      mainIngredient: 'pork',
      cuisine: 'korean',
      portion: 'normal',
      servings: null,
      portionSource: 'vision_ordinal',
      isMain: true,
      confidence: 0.8,
      recognitionDishId: 'dish-1',
      selectedCandidateRank: 0,
      catalogMatchedBy: 'food_id',
      catalogMatchScore: 1,
      source: 'recognized',
      sortOrder: 0,
      kcal: 300,
      proteinG: 20,
      sodiumMg: 1500,
      nutritionFrom: null,
      nutritionBasis: 'direct',
    },
  ],
  photos: [{ token: 'a'.repeat(8), width: 40, height: 30, byteSize: 100, sortOrder: 0 }],
  recognition: null,
  photoPurgedAt: null,
  createdAt: '2026-09-27T03:40:00.000Z',
  updatedAt: '2026-09-27T03:40:00.000Z',
  ...over,
});

// 상세 자리 — 어느 기록으로 갔는지 보이게 id 를 찍는다.
const DetailProbe = () => <p>상세 화면 {useParams().id}</p>;

// path 는 주소 또는 화면 기록(state)까지 실은 위치 — 새 기록의 입구가 넘긴 판정을 싣는다(withEntry).
const renderAt = (path: InitialEntry) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/meal" element={<p>목록 화면</p>} />
          <Route path="/meal/new" element={<MealNewPage />} />
          <Route path="/meal/:id" element={<DetailProbe />} />
          <Route path="/meal/:id/edit" element={<MealEditPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );

// 입구(홈 끼니 칸·자주 먹은 음식·식당의 먹었어요·같은 메뉴로 새 기록…)를 거쳐 연 새 기록 — 입구처럼 남은 draft 를 판정해 싣는다.
const withEntry = (ask: MealEntryAsk): InitialEntry => ({
  pathname: '/meal/new',
  state: mealEntryState(prepareMealEntry(ask)),
});

// 쓰다 둔 새 기록 — 9월 28일 점심, 김치찌개.
const startLeftover = () => {
  useMealDraftStore.getState().start({
    eatenAt: '2026-09-28T03:00:00.000Z',
    eatenDate: '2026-09-28',
    slot: 'lunch',
  });
  useMealDraftStore.getState().addItem({ ...emptyMealItem(), name: '김치찌개' });
};

const foodNames = () =>
  screen.getAllByLabelText('음식 이름').map((input) => (input as HTMLInputElement).value);

describe('MealEntryFormPage', () => {
  beforeEach(async () => {
    sessionStorage.clear();
    useAuthStore.setState({ token: 't', user: { ...USER }, isGuest: false });
    await setMealDraftPrincipal('u1');
    useMealDraftStore.getState().clear();
    server.use(
      http.get(ME_URL, () => HttpResponse.json(USER)),
      http.get(PRESETS_URL, () =>
        HttpResponse.json({
          presets: [{ slot: 'breakfast', time: '08:10', fromRecords: true, sampleCount: 5 }],
        }),
      ),
      http.get(FREQUENT_URL, () => HttpResponse.json({ items: [] })),
      // 새로 열 때 기본 끼니의 재료 — 오늘 적은 기록·'안 먹음'. 기본은 둘 다 없다.
      http.get(ENTRIES_URL, () => HttpResponse.json({ items: [], nextCursor: null })),
      http.get(SKIPS_URL, () => HttpResponse.json({ skips: [] })),
      // 같이 먹은 것 — 기본은 낼 칩이 없어 묻지 않는다('같이 먹은 것' describe 가 칩을 준다).
      http.get(EXTRAS_URL, ({ request }) =>
        HttpResponse.json({
          date: new URL(request.url).searchParams.get('date'),
          known: [],
          choices: { side: [], dairy: [], fruit: [] },
        }),
      ),
      // 식당이 정해진 기록(수정 화면의 숯토리)은 그 집 메뉴를 묻는다 — 기본은 메뉴 없는 식당.
      http.get(PLACE_MENUS_URL, ({ request }) =>
        HttpResponse.json({
          placeId: new URL(request.url).searchParams.get('placeId'),
          placeName: '숯토리',
          menus: [],
        }),
      ),
    );
  });

  it('새 기록 — 카탈로그에서 고른 음식·시각·식사 방식을 사진 없이 manual 출처로 저장한다', async () => {
    let body: Record<string, unknown> | null = null;
    server.use(
      http.get(FOOD_SEARCH_URL, () =>
        HttpResponse.json({
          items: [
            {
              id: 'f1',
              name: '김치찌개',
              repName: null,
              dishType: 'stew',
              mainIngredient: 'pork',
              cuisine: 'korean',
              popularity: 10,
            },
          ],
        }),
      ),
      http.post(ENTRIES_URL, async ({ request }) => {
        body = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json(savedEntry({ id: 'new-1', source: 'manual', photos: [] }), {
          status: 201,
        });
      }),
    );
    renderAt('/meal/new');

    const save = await screen.findByRole('button', { name: '저장' });
    // 이름이 빈 첫 줄만 있으면 저장할 수 없다.
    expect(save).toBeDisabled();

    const name = screen.getByLabelText('음식 이름');
    fireEvent.focus(name);
    fireEvent.change(name, { target: { value: '김치' } });
    fireEvent.click(await screen.findByRole('option', { name: /김치찌개/ }));
    expect(name).toHaveValue('김치찌개');

    fireEvent.change(screen.getByLabelText('먹은 날짜'), { target: { value: '2026-09-20' } });
    fireEvent.change(screen.getByLabelText('먹은 시각'), { target: { value: '19:40' } });
    fireEvent.click(screen.getByRole('button', { name: '저녁' }));
    fireEvent.click(screen.getByRole('button', { name: '집밥' }));
    fireEvent.change(screen.getByLabelText('메모'), { target: { value: '  혼밥  ' } });
    fireEvent.click(save);

    await waitFor(() => expect(body).not.toBeNull());
    const sent = body as unknown as {
      eatenAt: string;
      eatenDate: string;
      slot: string;
      mealType: string;
      memo: string;
      source: string;
      originRecommendationId: string | null;
      photoTokens: string[];
      items: Array<Record<string, unknown>>;
    };
    expect(sent.eatenDate).toBe('2026-09-20');
    expect(new Date(sent.eatenAt).getHours()).toBe(19);
    expect(new Date(sent.eatenAt).getMinutes()).toBe(40);
    expect(sent.slot).toBe('dinner');
    expect(sent.mealType).toBe('home');
    expect(sent.memo).toBe('혼밥');
    expect(sent.source).toBe('manual');
    expect(sent.originRecommendationId).toBeNull();
    expect(sent.photoTokens).toEqual([]);
    expect(sent.items).toEqual([
      expect.objectContaining({
        name: '김치찌개',
        foodId: 'f1',
        dishType: 'stew',
        source: 'catalog',
        catalogMatchedBy: 'food_id',
      }),
    ]);
    // 새 기록은 방금 만든 기록의 상세로 가고 draft 는 비운다.
    expect(await screen.findByText('상세 화면 new-1')).toBeInTheDocument();
    expect(useMealDraftStore.getState().eatenDate).toBe('');
  });

  // 회귀: 고른 음식의 이름을 다른 음식으로 고치면 앞 음식의 분류가 남아, 서버가 그대로 믿고 저장했다(비빔밥이 '면·해산물').
  it('고른 음식의 이름을 고치면 연결뿐 아니라 분류도 풀어 보낸다', async () => {
    let body: Record<string, unknown> | null = null;
    server.use(
      http.get(FOOD_SEARCH_URL, () =>
        HttpResponse.json({
          items: [
            { id: 'f1', name: '김치찌개', repName: null, dishType: 'stew', mainIngredient: 'pork', cuisine: 'korean', popularity: 10 },
          ],
        }),
      ),
      http.post(ENTRIES_URL, async ({ request }) => {
        body = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json(savedEntry({ id: 'new-9', source: 'manual', photos: [] }), { status: 201 });
      }),
    );
    renderAt('/meal/new');

    const name = await screen.findByLabelText('음식 이름');
    fireEvent.focus(name);
    fireEvent.change(name, { target: { value: '김치' } });
    fireEvent.click(await screen.findByRole('option', { name: /김치찌개/ }));
    expect(name).toHaveValue('김치찌개');
    fireEvent.change(name, { target: { value: '비빔밥' } });

    fireEvent.click(screen.getByRole('button', { name: '저장' }));
    await waitFor(() => expect(body).not.toBeNull());
    expect((body as unknown as { items: unknown[] }).items).toEqual([
      expect.objectContaining({ name: '비빔밥', foodId: null, dishType: null, mainIngredient: null, cuisine: null }),
    ]);
  });

  // 회귀: 키 입력마다 자동완성 요청이 나갔다("김치찌개" 하나에 여섯 번, 절반은 한글 조합 중간 상태).
  it('자동완성 — 타이핑이 멈춘 뒤 한 번만 묻고, 조합 중인 끝 낱자모는 떼고 묻는다', async () => {
    const asked: (string | null)[] = [];
    server.use(
      http.get(FOOD_SEARCH_URL, ({ request }) => {
        asked.push(new URL(request.url).searchParams.get('q'));
        return HttpResponse.json({
          items: [
            {
              id: 'f1',
              name: '김치찌개',
              repName: null,
              dishType: 'stew',
              mainIngredient: 'pork',
              cuisine: 'korean',
              popularity: 10,
            },
          ],
        });
      }),
    );
    renderAt('/meal/new');

    const name = await screen.findByLabelText('음식 이름');
    fireEvent.focus(name);
    fireEvent.change(name, { target: { value: '김ㅊ' } });
    fireEvent.change(name, { target: { value: '김치' } });
    fireEvent.change(name, { target: { value: '김치ㅉ' } });
    expect(await screen.findByRole('option', { name: /김치찌개/ })).toBeInTheDocument();
    // 중간 입력('김ㅊ', '김치')으로는 묻지 않고, 마지막 입력('김치ㅉ')은 끝 낱자모를 뗀 '김치'로 한 번만.
    expect(asked).toEqual(['김치']);

    fireEvent.change(name, { target: { value: '김치찌' } });
    await waitFor(() => expect(asked).toEqual(['김치', '김치찌']));

    // 입력을 지우면 디바운스를 기다리지 않고 목록이 바로 닫힌다.
    fireEvent.change(name, { target: { value: '' } });
    expect(screen.queryByRole('option')).not.toBeInTheDocument();
  });

  it('빠른 추가 — 고른 끼니로 자주 먹는 음식을 받아, 누르면 빈 첫 줄을 채우고 다시 누르면 뺀다', async () => {
    const slots: (string | null)[] = [];
    let body: { items: Array<Record<string, unknown>> } | null = null;
    server.use(
      http.get(FREQUENT_URL, ({ request }) => {
        slots.push(new URL(request.url).searchParams.get('slot'));
        return HttpResponse.json({
          items: [
            quickItem({ name: '제육볶음', foodId: 'f-jeyuk', dishType: 'stir_fry', isMain: true, count: 3, from: 'history', portion: 'large' }),
            quickItem(),
          ],
        });
      }),
      http.post(ENTRIES_URL, async ({ request }) => {
        body = (await request.json()) as { items: Array<Record<string, unknown>> };
        return HttpResponse.json(savedEntry({ id: 'new-2', source: 'manual', photos: [] }), { status: 201 });
      }),
    );
    renderAt('/meal/new');

    const rice = await screen.findByRole('button', { name: '공기밥' });
    expect(slots[0]).toBe(useMealDraftStore.getState().slot);
    fireEvent.click(rice);
    // 빈 첫 줄 자리에 들어가 줄이 하나뿐이다.
    expect(screen.getAllByLabelText('음식 이름')).toHaveLength(1);
    expect(screen.getByLabelText('음식 이름')).toHaveValue('공기밥');
    expect(rice).toHaveAttribute('aria-pressed', 'true');

    fireEvent.click(screen.getByRole('button', { name: '제육볶음' }));
    expect(screen.getAllByLabelText('음식 이름')).toHaveLength(2);
    // 다시 누르면 뺀다.
    fireEvent.click(screen.getByRole('button', { name: '제육볶음' }));
    expect(screen.getAllByLabelText('음식 이름')).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: '제육볶음' }));

    fireEvent.click(screen.getByRole('button', { name: '저장' }));
    await waitFor(() => expect(body).not.toBeNull());
    expect(body!.items).toEqual([
      expect.objectContaining({ name: '공기밥', foodId: 'f-rice', isMain: false, source: 'catalog' }),
      expect.objectContaining({ name: '제육볶음', foodId: 'f-jeyuk', isMain: true, portion: 'large' }),
    ]);
  });

  // 2026-12-26 — 넓은 화면(768px~)은 음식 찾기 시트를 열지 않아 시트에만 있던 최근 끼니 통째로·내 기록 찾기·후보 열량이 없었다.
  // 시트와 같은 조회·규칙(@repo/shared useMealFoodSearch·useMealRecentMeals·addMealEntryToDraft)으로 입력 화면에 둔다.
  describe('넓은 화면 — 시트에만 있던 것', () => {
    // 내 기록 — 직접 지은 이름(음식 목록 연결 없음, 지난번 많이)과 지난번 1.5인분으로 적은 김치볶음밥.
    const mine = [
      quickItem({
        name: '엄마표 김치찌개',
        foodId: null,
        dishType: null,
        mainIngredient: null,
        cuisine: null,
        isMain: true,
        portion: 'large',
        portionSource: 'vision_ordinal',
        count: 3,
        from: 'history',
        kcal: 520,
      }),
      quickItem({
        name: '김치볶음밥',
        foodId: 'f-kbb',
        dishType: 'stir_fry',
        isMain: true,
        servings: 1.5,
        portionSource: 'user_serving',
        count: 2,
        from: 'history',
        kcal: 1050,
      }),
    ];
    const catalogFood = (over: Record<string, unknown>) => ({
      id: 'f-x',
      name: '',
      repName: null,
      dishType: null,
      mainIngredient: null,
      cuisine: 'korean',
      popularity: 5,
      servingKcal: null,
      myCount: 0,
      ...over,
    });
    const catalog = [
      catalogFood({ id: 'f-kbb', name: '김치볶음밥', dishType: 'stir_fry', servingKcal: 700, myCount: 2 }),
      catalogFood({ id: 'f-kimchi', name: '배추김치', dishType: 'kimchi', mainIngredient: 'vegetable', servingKcal: 18 }),
      // 1인분 열량을 모르는 음식 — 비워 둔다.
      catalogFood({ id: 'f1', name: '김치찌개', dishType: 'stew', mainIngredient: 'pork' }),
    ];

    it('이름 자동완성 — 내 기록(한 글자부터, 직접 지은 이름도)과 음식 목록(두 글자부터)을 묶어 열량과 함께, 내 기록을 고르면 지난번 양·인분이 따라온다', async () => {
      const asked = { mine: [] as string[], catalog: [] as string[] };
      let body: { items: Array<Record<string, unknown>> } | null = null;
      server.use(
        http.get(FREQUENT_URL, ({ request }) => {
          const q = new URL(request.url).searchParams.get('q');
          if (!q) return HttpResponse.json({ items: [] });
          asked.mine.push(q);
          return HttpResponse.json({ items: mine.filter((m) => m.name.includes(q)) });
        }),
        http.get(FOOD_SEARCH_URL, ({ request }) => {
          const q = new URL(request.url).searchParams.get('q') ?? '';
          asked.catalog.push(q);
          return HttpResponse.json({ items: catalog.filter((f) => f.name.includes(q)) });
        }),
        http.post(ENTRIES_URL, async ({ request }) => {
          body = (await request.json()) as { items: Array<Record<string, unknown>> };
          return HttpResponse.json(savedEntry({ id: 'new-3', source: 'manual', photos: [] }), { status: 201 });
        }),
      );
      renderAt('/meal/new');
      const name = await screen.findByLabelText('음식 이름');
      fireEvent.focus(name);

      // 한 글자 — 내 기록만(음식 목록은 두 글자부터). 직접 지은 이름도 뜨고, 줄마다 지난번 양과 그 양의 열량.
      fireEvent.change(name, { target: { value: '김' } });
      const mineGroup = await screen.findByRole('group', { name: '내 기록' });
      const [homemade, friedRice] = within(mineGroup).getAllByRole('option');
      expect(homemade).toHaveTextContent('엄마표 김치찌개');
      expect(homemade).toHaveTextContent('3번 · 지난번 많이');
      expect(homemade).toHaveTextContent('520kcal');
      expect(friedRice).toHaveTextContent('지난번 1.5인분');
      expect(friedRice).toHaveTextContent('1,050kcal');
      expect(asked.mine).toEqual(['김']);
      expect(asked.catalog).toEqual([]);
      expect(screen.queryByRole('group', { name: '음식 목록' })).not.toBeInTheDocument();

      // 두 글자 — 음식 목록도(1인분 열량, 모르면 비운다). 내 기록의 김치볶음밥은 음식 목록에서 다시 보이지 않는다.
      fireEvent.change(name, { target: { value: '김치' } });
      const catalogGroup = await screen.findByRole('group', { name: '음식 목록' });
      expect(asked.catalog).toEqual(['김치']);
      const [cabbage, stew] = within(catalogGroup).getAllByRole('option');
      expect(within(catalogGroup).getAllByRole('option')).toHaveLength(2);
      expect(cabbage).toHaveTextContent('배추김치');
      expect(cabbage).toHaveTextContent('김치·절임·젓갈 · 반찬으로');
      expect(cabbage).toHaveTextContent('18kcal');
      expect(stew).toHaveTextContent('김치찌개');
      expect(stew).not.toHaveTextContent('kcal');
      expect(screen.getAllByRole('option', { name: /김치볶음밥/ })).toHaveLength(1);

      // 내 기록의 직접 지은 이름 — 연결 없이 그 이름으로, 지난번 양(많이)까지.
      fireEvent.click(within(screen.getByRole('group', { name: '내 기록' })).getByRole('option', { name: /엄마표 김치찌개/ }));
      expect(name).toHaveValue('엄마표 김치찌개');
      expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: '많이' })).toHaveAttribute('aria-pressed', 'true');

      // 두 번째 줄 — 내 기록의 김치볶음밥은 지난번 1.5인분이 인분 칸에도 따라온다.
      fireEvent.click(screen.getByRole('button', { name: /음식 추가/ }));
      const second = screen.getAllByLabelText('음식 이름')[1]!;
      fireEvent.focus(second);
      fireEvent.change(second, { target: { value: '김치' } });
      fireEvent.click(
        within(await screen.findByRole('group', { name: '내 기록' })).getByRole('option', { name: /김치볶음밥/ }),
      );
      expect(second).toHaveValue('김치볶음밥');
      expect(screen.getAllByLabelText('인분 수 직접 입력')[1]).toHaveValue('1.5');

      // 세 번째 줄 — 화살표는 내 기록 다음 음식 목록으로 이어진다. 배추김치는 반찬으로(보인 열량과 같은 기준).
      fireEvent.click(screen.getByRole('button', { name: /음식 추가/ }));
      const third = screen.getAllByLabelText('음식 이름')[2]!;
      fireEvent.focus(third);
      fireEvent.change(third, { target: { value: '김치' } });
      await screen.findByRole('group', { name: '음식 목록' });
      for (let i = 0; i < 3; i += 1) fireEvent.keyDown(third, { key: 'ArrowDown' });
      const activeId = third.getAttribute('aria-activedescendant');
      expect(activeId ? document.getElementById(activeId) : null).toHaveTextContent('배추김치');
      fireEvent.keyDown(third, { key: 'Enter' });
      expect(third).toHaveValue('배추김치');

      fireEvent.click(screen.getByRole('button', { name: '저장' }));
      await waitFor(() => expect(body).not.toBeNull());
      expect(body!.items).toEqual([
        expect.objectContaining({ name: '엄마표 김치찌개', foodId: null, portion: 'large', isMain: true, source: 'manual' }),
        expect.objectContaining({
          name: '김치볶음밥',
          foodId: 'f-kbb',
          servings: 1.5,
          portionSource: 'user_serving',
          isMain: true,
          source: 'catalog',
        }),
        expect.objectContaining({
          name: '배추김치',
          foodId: 'f-kimchi',
          portion: null,
          isMain: false,
          source: 'catalog',
          catalogMatchedBy: 'food_id',
        }),
      ]);
    });

    it('빠른 추가 칩에 넣으면 붙을 열량 — 모르면 비운다', async () => {
      server.use(
        http.get(FREQUENT_URL, () =>
          HttpResponse.json({
            items: [
              quickItem({ name: '제육볶음', foodId: 'f-jeyuk', dishType: 'stir_fry', isMain: true, count: 3, from: 'history', kcal: 610 }),
              quickItem({ kcal: null }),
            ],
          }),
        ),
      );
      renderAt('/meal/new');
      expect(await screen.findByRole('button', { name: /^제육볶음/ })).toHaveTextContent('610kcal');
      expect(screen.getByRole('button', { name: '공기밥' })).not.toHaveTextContent('kcal');
    });

    it('최근 끼니 통째로 — 음식 줄 위에서 눌러 그 끼니 음식을 한 번에(그때의 양 그대로) 넣고, 이미 있는 음식은 다시 넣지 않는다', async () => {
      const food = (name: string, kcal: number | null, over: Record<string, unknown> = {}) => ({
        ...savedEntry().items[0]!,
        id: `i-${name}`,
        name,
        foodId: null,
        dishType: null,
        mainIngredient: null,
        cuisine: null,
        portion: null,
        portionSource: null,
        confidence: null,
        recognitionDishId: null,
        selectedCandidateRank: null,
        catalogMatchedBy: 'none',
        catalogMatchScore: null,
        source: 'manual',
        kcal,
        ...over,
      });
      const meal = (id: string, eatenDate: string, slot: string, items: unknown[]) =>
        savedEntry({ id, eatenDate, eatenAt: `${eatenDate}T03:00:00.000Z`, slot, photos: [], items });
      const recent = [
        meal('r1', '2026-12-25', 'dinner', [
          food('김치찌개', 450),
          food('계란말이', 150, { isMain: false, portion: 'small', portionSource: 'vision_ordinal' }),
        ]),
        // 같은 차림은 가장 최근 한 번만.
        meal('r2', '2026-12-24', 'lunch', [food('계란 말이', 140), food('김치찌개', 450)]),
        meal('r3', '2026-12-23', 'breakfast', [food('토스트', null)]),
        meal('r4', '2026-12-22', 'breakfast', [food('누룽지', 200)]),
        meal('r5', '2026-12-21', 'lunch', [food('라면', 500)]),
      ];
      server.use(
        // 오늘 적은 기록(기본 끼니 재료)은 없고, 최근 기록에만 끼니가 있다.
        http.get(ENTRIES_URL, ({ request }) =>
          HttpResponse.json({
            items: new URL(request.url).searchParams.has('from') ? [] : recent,
            nextCursor: null,
          }),
        ),
      );
      renderAt('/meal/new');
      const list = await screen.findByRole('list', { name: '최근 끼니 통째로' });
      // 음식 줄 위에 — 늘 있어 셋만(시트는 다섯).
      expect(
        list.compareDocumentPosition(screen.getByLabelText('음식 이름')) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
      const rows = within(list).getAllByRole('button');
      expect(rows).toHaveLength(3);
      expect(rows[0]).toHaveTextContent('김치찌개, 계란말이');
      expect(rows[0]).toHaveTextContent('저녁 · 2개');
      expect(rows[0]).toHaveTextContent('600kcal');
      expect(rows[1]).toHaveTextContent('토스트');
      expect(rows[1]).not.toHaveTextContent('kcal');
      expect(within(list).queryByText(/라면/)).not.toBeInTheDocument();

      fireEvent.click(rows[0]!);
      // 빈 첫 줄부터 채우고, 그때의 양·반찬 그대로.
      expect(foodNames()).toEqual(['김치찌개', '계란말이']);
      expect(useMealDraftStore.getState().items[1]).toMatchObject({ isMain: false, portion: 'small' });
      // 다시 눌러도 이미 있는 음식은 넣지 않는다(빼지도 않는다). 다른 끼니는 이어서 더한다.
      fireEvent.click(rows[0]!);
      expect(foodNames()).toEqual(['김치찌개', '계란말이']);
      fireEvent.click(rows[1]!);
      expect(foodNames()).toEqual(['김치찌개', '계란말이', '토스트']);
    });
  });

  it('평소 시각 칩은 시각과 끼니를 함께 정하고 날짜는 두고, 음식 추가로 줄을 늘린다', async () => {
    renderAt('/meal/new');
    fireEvent.change(await screen.findByLabelText('먹은 날짜'), { target: { value: '2026-09-21' } });
    fireEvent.click(screen.getByRole('button', { name: '아침 08:10' }));
    const s = useMealDraftStore.getState();
    expect(s.slot).toBe('breakfast');
    expect(s.eatenDate).toBe('2026-09-21');
    expect(new Date(s.eatenAt).getHours()).toBe(8);

    fireEvent.click(screen.getByRole('button', { name: /음식 추가/ }));
    expect(screen.getAllByLabelText('음식 이름')).toHaveLength(2);
  });

  it('추천에서 넘어온 draft 는 추천 출처와 원본 id 로 저장하고, 서버 거절은 화면에 남긴다', async () => {
    const bodies: Array<Record<string, unknown>> = [];
    server.use(
      http.post(ENTRIES_URL, async ({ request }) => {
        bodies.push((await request.json()) as Record<string, unknown>);
        return HttpResponse.json(
          { statusCode: 400, error: 'Bad Request', message: '추천 후보와 일치하는 주 음식이 없습니다.' },
          { status: 400 },
        );
      }),
    );
    startMealDraftFromRecommendation(
      {
        id: 'r1',
        targetDate: '2026-09-29',
        targetSlot: 'dinner',
        items: [
          { name: '연어초밥', foodId: 'f2', dishType: 'raw_fish', mainIngredient: 'fish', cuisine: 'japanese' },
        ],
      } as unknown as MealRecommendationType,
      '연어초밥',
      'delivery',
    );
    renderAt('/meal/new');

    expect(await screen.findByDisplayValue('연어초밥')).toBeInTheDocument();
    expect(screen.getByText(/추천에서 고른 메뉴예요/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '저장' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('추천 후보와 일치하는 주 음식이 없습니다.');
    expect(bodies[0]).toMatchObject({
      source: 'recommendation',
      originRecommendationId: 'r1',
      slot: 'dinner',
      mealType: 'delivery',
    });
    // 실패하면 입력은 그대로 남아 고쳐서 다시 저장할 수 있다.
    expect(useMealDraftStore.getState().originRecommendationId).toBe('r1');
  });

  it('탭에 쓰다 만 새 기록이 있으면 새로 열지 않고 이어 쓴다', async () => {
    useMealDraftStore.getState().start({
      eatenAt: '2026-09-28T10:00:00.000Z',
      eatenDate: '2026-09-28',
      slot: 'dinner',
      memo: '쓰던 메모',
    });
    renderAt('/meal/new');
    expect(await screen.findByLabelText('메모')).toHaveValue('쓰던 메모');
    expect(useMealDraftStore.getState().eatenDate).toBe('2026-09-28');
  });

  it('draft 복원 전에는 입력 화면을 열지 않고, /me 로 계정이 확정되면 연다', async () => {
    await setMealDraftPrincipal(null);
    useAuthStore.setState({ token: 't', user: null, isGuest: false });
    renderAt('/meal/new');
    expect(screen.getByText(/불러오는 중/)).toBeInTheDocument();
    expect(screen.queryByLabelText('음식 이름')).not.toBeInTheDocument();

    expect(await screen.findByLabelText('음식 이름')).toBeInTheDocument();
    expect(useMealDraftStore.getState().eatenDate).not.toBe('');
  });

  it('수정 — 주소로 바로 열면 서버 기록으로 채우고, 기존 사진을 그대로 담은 PATCH 뒤 상세로 간다', async () => {
    let patch: Record<string, unknown> | null = null;
    server.use(
      http.get(`${ENTRIES_URL}/e1`, () => HttpResponse.json(savedEntry())),
      http.get('/api/v1/meals/photos/:token/thumb', () =>
        HttpResponse.arrayBuffer(new ArrayBuffer(8), { headers: { 'Content-Type': 'image/jpeg' } }),
      ),
      http.patch(`${ENTRIES_URL}/e1`, async ({ request }) => {
        patch = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json(savedEntry({ memo: '팀 점심 · 수정' }));
      }),
    );
    renderAt('/meal/e1/edit');

    expect(await screen.findByDisplayValue('김치찌개')).toBeInTheDocument();
    expect(screen.getByText('숯토리')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '사진 빼기' })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('메모'), { target: { value: '팀 점심 · 수정' } });
    fireEvent.click(screen.getByRole('button', { name: '저장' }));

    await waitFor(() => expect(patch).not.toBeNull());
    // 서버는 받은 사진 목록으로 갈아끼운다 — 손대지 않은 사진도 빠짐없이 보내야 남는다.
    expect(patch).toMatchObject({ photoTokens: ['a'.repeat(8)] });
    expect(patch).not.toHaveProperty('source');
    expect(patch).not.toHaveProperty('recognition');
    expect(patch).toMatchObject({ memo: '팀 점심 · 수정', placeId: 'place-1' });
    // 인식 계보는 수정 저장에서도 빠지지 않는다.
    expect((patch as unknown as { items: unknown[] }).items[0]).toMatchObject({
      recognitionDishId: 'dish-1',
      source: 'recognized',
    });
    expect(await screen.findByText('상세 화면 e1')).toBeInTheDocument();
  });

  describe('같이 먹은 것', () => {
    const chip = (name: string, over: Partial<Record<string, unknown>> = {}) =>
      quickItem({ name, foodId: `f-${name}`, dishType: null, mainIngredient: null, ...over });
    const asked: string[] = [];
    let known: string[] = [];

    beforeEach(() => {
      asked.length = 0;
      known = [];
      server.use(
        http.get(EXTRAS_URL, ({ request }) => {
          const params = new URL(request.url).searchParams;
          asked.push(params.toString());
          return HttpResponse.json({
            date: params.get('date'),
            known,
            choices: {
              side: [chip('배추김치', { dishType: 'kimchi' }), chip('달걀후라이', { dishType: 'pancake' })],
              dairy: [chip('우유', { dishType: 'dairy', mainIngredient: 'dairy' })],
              fruit: [chip('귤', { mainIngredient: 'fruit' })],
            },
          });
        }),
      );
    });
    afterEach(() => {
      vi.useRealTimers();
    });

    // 이름만 적은 새 기록(date 를 주면 그날로).
    const startWith = (name: string, date?: string) => {
      if (date) fireEvent.change(screen.getByLabelText('먹은 날짜'), { target: { value: date } });
      fireEvent.change(screen.getByLabelText('음식 이름'), { target: { value: name } });
    };
    const box = () => screen.findByRole('region', { name: '같이 먹은 것' });
    const pressed = (name: string) => screen.getByRole('button', { name }).getAttribute('aria-pressed');

    it("지난날 국을 적으면 반찬과 그날 우유·과일을 묻고, 고른 것은 곁들임으로·'없음'은 답으로 함께 저장한다", async () => {
      let body: Record<string, unknown> | null = null;
      server.use(
        http.get(FOOD_SEARCH_URL, () => HttpResponse.json({ items: [] })),
        http.post(ENTRIES_URL, async ({ request }) => {
          body = (await request.json()) as Record<string, unknown>;
          return HttpResponse.json(savedEntry({ id: 'new-1', photos: [] }), { status: 201 });
        }),
      );
      renderAt('/meal/new');
      await screen.findByLabelText('음식 이름');
      // 음식을 적기 전에는 묻지 않는다.
      expect(asked).toEqual([]);
      expect(screen.queryByRole('region', { name: '같이 먹은 것' })).not.toBeInTheDocument();

      startWith('미역국', '2026-09-20');
      const extras = await box();
      expect(asked).toEqual(['date=2026-09-20']);
      const side = within(extras).getByRole('group', { name: '같이 먹은 반찬이 있나요?' });
      const day = within(extras).getByRole('group', { name: '이날 먹은 우유·과일이 있나요?' });
      // 두 단 화면에서는 오른쪽 단의 '언제' 바로 아래 — 음식 줄이 늘어도 밀리지 않고, 저장 줄에 가리지 않는다.
      expect(extras.closest('.meal-form-side')).not.toBeNull();
      expect(extras.previousElementSibling).toHaveTextContent('언제 먹었나요');

      fireEvent.click(within(side).getByRole('button', { name: '배추김치' }));
      expect(pressed('배추김치')).toBe('true');
      // 반찬이 들었으니 '반찬 없음'은 물을 일이 없다. 칩은 남아 더 고를 수 있다.
      expect(within(side).queryByRole('button', { name: '반찬 없음' })).not.toBeInTheDocument();
      expect(within(side).getByRole('button', { name: '달걀후라이' })).toBeInTheDocument();

      fireEvent.click(within(day).getByRole('button', { name: '우유' }));
      fireEvent.click(within(day).getByRole('button', { name: '과일은 없음' }));
      expect(pressed('과일은 없음')).toBe('true');
      fireEvent.click(screen.getByRole('button', { name: '저장' }));

      await waitFor(() => expect(body).not.toBeNull());
      const sent = body as unknown as { noExtras: string[]; items: Array<{ name: string; isMain: boolean }> };
      expect(sent.items.map((i) => [i.name, i.isMain])).toEqual([
        ['미역국', true],
        ['배추김치', false],
        ['우유', false],
      ]);
      expect(sent.noExtras).toEqual(['fruit']);
    });

    it('오늘 점심에는 반찬만 묻고(하루가 안 끝났다), 저녁으로 바꾸면 우유·과일도 묻는다 — 답하지 않아도 저장된다', async () => {
      vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 22, 18, 30) });
      let body: Record<string, unknown> | null = null;
      server.use(
        http.get(FOOD_SEARCH_URL, () => HttpResponse.json({ items: [] })),
        http.post(ENTRIES_URL, async ({ request }) => {
          body = (await request.json()) as Record<string, unknown>;
          return HttpResponse.json(savedEntry({ id: 'new-1', photos: [] }), { status: 201 });
        }),
      );
      renderAt('/meal/new');
      await screen.findByLabelText('음식 이름');
      fireEvent.click(screen.getByRole('button', { name: '점심' }));
      startWith('김치찌개');
      const extras = await box();
      expect(within(extras).getByText('같이 먹은 반찬이 있나요?')).toBeInTheDocument();
      expect(within(extras).queryByText(/우유·과일/)).not.toBeInTheDocument();

      fireEvent.click(screen.getByRole('button', { name: '저녁' }));
      expect(within(extras).getByText('오늘 먹은 우유·과일이 있나요?')).toBeInTheDocument();
      // 면 요리로 고치면 반찬은 묻지 않는다.
      startWith('짜장면');
      expect(within(extras).queryByText('같이 먹은 반찬이 있나요?')).not.toBeInTheDocument();

      fireEvent.click(screen.getByRole('button', { name: '저장' }));
      await waitFor(() => expect(body).not.toBeNull());
      expect(body).toMatchObject({ noExtras: [] });
    });

    it("그날 다른 기록으로 아는 것은 묻지 않고, 날짜를 옮기면 우유·과일에 대한 '없음'은 풀린다", async () => {
      known = ['dairy'];
      server.use(http.get(FOOD_SEARCH_URL, () => HttpResponse.json({ items: [] })));
      renderAt('/meal/new');
      await screen.findByLabelText('음식 이름');
      startWith('미역국', '2026-09-20');
      const extras = await box();
      expect(within(extras).getByText('이날 먹은 과일이 있나요?')).toBeInTheDocument();
      expect(within(extras).queryByRole('button', { name: '우유' })).not.toBeInTheDocument();
      fireEvent.click(within(extras).getByRole('button', { name: '반찬 없음' }));
      fireEvent.click(within(extras).getByRole('button', { name: '없음' }));
      expect(useMealDraftStore.getState().noExtras).toEqual(['side', 'fruit']);

      fireEvent.change(screen.getByLabelText('먹은 날짜'), { target: { value: '2026-09-19' } });
      expect(useMealDraftStore.getState().noExtras).toEqual(['side']);
      await waitFor(() => expect(asked).toContain('date=2026-09-19'));
      expect(pressed('반찬 없음')).toBe('true');
      expect(pressed('없음')).toBe('false');
    });

    it("수정 — 저장된 답이 눌린 채 열리고, 이 기록은 빼고 묻는다. 답만 바꿔도 저장에 실린다", async () => {
      let patch: Record<string, unknown> | null = null;
      const base = savedEntry();
      const manual = savedEntry({
        photos: [],
        items: [{ ...base.items[0]!, source: 'manual' }],
        noExtras: ['side', 'fruit'],
      });
      server.use(
        http.get(`${ENTRIES_URL}/e1`, () => HttpResponse.json(manual)),
        http.patch(`${ENTRIES_URL}/e1`, async ({ request }) => {
          patch = (await request.json()) as Record<string, unknown>;
          return HttpResponse.json(manual);
        }),
      );
      renderAt('/meal/e1/edit');
      const extras = await box();
      expect(asked).toEqual(['date=2026-09-27&exclude=e1']);
      expect(pressed('반찬 없음')).toBe('true');
      // 우유는 답이 없어 '없음'은 아직 눌리지 않은 상태 — 누르면 둘 다 답한 것이 된다.
      expect(pressed('없음')).toBe('false');
      fireEvent.click(within(extras).getByRole('button', { name: '반찬 없음' }));
      fireEvent.click(within(extras).getByRole('button', { name: '없음' }));
      fireEvent.click(screen.getByRole('button', { name: '저장' }));
      await waitFor(() => expect(patch).not.toBeNull());
      expect(patch).toMatchObject({ noExtras: ['dairy', 'fruit'] });
    });
  });

  // 2026-12-26 — 저장 옆 '취소'가 묻지 않고 초안을 지웠다. 같은 화면의 닫기(✕·Esc)와 같게 하고 이름도 '닫기'로 바꿨다.
  it('수정 — 저장 옆 닫기는 ✕·Esc 와 같다: 고친 것이 없으면 묻지 않고 상세로, 고쳤으면 버릴지 묻는다', async () => {
    server.use(
      http.get(`${ENTRIES_URL}/e1`, () => HttpResponse.json(savedEntry({ photos: [] }))),
    );
    const first = renderAt('/meal/e1/edit');
    const close = await screen.findByRole('button', { name: '닫기' });
    // 저장 줄에 '취소'는 없다 — 쓰던 것이 지워질 것처럼 읽혔다.
    expect(close.nextElementSibling).toHaveTextContent('저장');
    expect(screen.queryByRole('button', { name: '취소' })).not.toBeInTheDocument();
    fireEvent.click(close);
    expect(await screen.findByText('상세 화면 e1')).toBeInTheDocument();
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    first.unmount();
    // 다음 화면은 서버 기록을 받아 새로 채운다(고친 것과 견줄 원본이 먼저 와 있게).
    useMealDraftStore.getState().clear();

    renderAt('/meal/e1/edit');
    fireEvent.change(await screen.findByLabelText('메모'), { target: { value: '팀 점심 · 고치는 중' } });
    fireEvent.click(screen.getByRole('button', { name: '닫기' }));
    const ask = screen.getByRole('alertdialog', { name: '고친 내용 버리기' });
    fireEvent.click(within(ask).getByRole('button', { name: '계속 고치기' }));
    expect(screen.getByLabelText('메모')).toHaveValue('팀 점심 · 고치는 중');
    fireEvent.click(screen.getByRole('button', { name: '닫기' }));
    fireEvent.click(
      within(screen.getByRole('alertdialog', { name: '고친 내용 버리기' })).getByRole('button', { name: '버리고 닫기' }),
    );
    expect(await screen.findByText('상세 화면 e1')).toBeInTheDocument();
    expect(useMealDraftStore.getState().entryId).toBeNull();
  });

  it('새 기록 — 저장 옆 닫기는 쓰던 것을 남겨 두고 닫는다(다시 열면 그대로 이어 쓴다)', async () => {
    const first = renderAt('/meal/new');
    fireEvent.change(await screen.findByLabelText('메모'), { target: { value: '쓰던 메모' } });
    fireEvent.click(screen.getByRole('button', { name: '닫기' }));
    expect(await screen.findByText('목록 화면')).toBeInTheDocument();
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(useMealDraftStore.getState().memo).toBe('쓰던 메모');
    first.unmount();

    renderAt('/meal/new');
    expect(await screen.findByLabelText('메모')).toHaveValue('쓰던 메모');
  });

  // 2026-12-26 — 쓰다 둔 새 기록이 있을 때 입구가 그 위에 값을 말없이 얹거나(알림도 없이) 지우던 것. 앱과 같은 판정으로 연다.
  describe('입구로 열 때 쓰다 둔 새 기록', () => {
    it('끼니를 정해 왔으면(홈 저녁 칸) 쓰던 점심을 저녁으로 바꾸지 않고 알린다 — 새로 쓰기는 저녁으로 새로', async () => {
      startLeftover();
      renderAt(withEntry({ slot: 'dinner' }));
      const note = await screen.findByText(/9월 28일 점심 기록을 쓰다 둔 그대로 열었어요/);
      expect(note).toHaveTextContent('오늘 저녁은 새로 쓰기로 적어 주세요.');
      expect(foodNames()).toEqual(['김치찌개']);
      expect(useMealDraftStore.getState().slot).toBe('lunch');

      fireEvent.click(within(note).getByRole('button', { name: '새로 쓰기' }));
      await waitFor(() => expect(foodNames()).toEqual(['']));
      const draft = useMealDraftStore.getState();
      expect([draft.slot, draft.eatenDate]).toEqual(['dinner', toLocalDateKey(new Date())]);
      expect(screen.queryByText(/쓰다 둔/)).not.toBeInTheDocument();
    });

    it('자주 먹은 음식은 쓰던 기록에 얹고 알린다', async () => {
      startLeftover();
      renderAt(withEntry({ quick: quickAsk({ name: '제육볶음', foodId: 'f-jeyuk', isMain: true }), slot: 'dinner' }));
      expect(await screen.findByText(/쓰다 둔 9월 28일 점심 기록에 ‘제육볶음’도 넣었어요/)).toBeInTheDocument();
      expect(foodNames()).toEqual(['김치찌개', '제육볶음']);
      expect(useMealDraftStore.getState().slot).toBe('lunch');
    });

    it("다른 식당에서 쓰다 둔 기록은 식당을 바꾸지 않고 알린다 — 새로 쓰기는 이 식당으로 새로", async () => {
      startLeftover();
      useMealDraftStore.getState().setPlace({ placeId: 'p2', placeName: '만감' });
      renderAt(withEntry({ place: { placeId: 'p1', placeName: '미스터유' } }));
      const note = await screen.findByText(/‘만감’ 기록을 쓰다 둔 그대로 열었어요/);
      expect(note).toHaveTextContent('‘미스터유’에서 먹은 것은 새로 쓰기로 적어 주세요.');
      expect(useMealDraftStore.getState().placeId).toBe('p2');

      fireEvent.click(within(note).getByRole('button', { name: '새로 쓰기' }));
      await waitFor(() => expect(useMealDraftStore.getState().placeId).toBe('p1'));
      expect(foodNames()).toEqual(['']);
    });

    it('같은 메뉴로 새 기록·추천의 먹은 메뉴는 쓰던 기록을 지우지 않는다 — 새로 쓰기를 눌러야 고른 메뉴로', async () => {
      startLeftover();
      const repeat = mealDraftInitForRepeat(savedEntry() as unknown as MealEntryType, new Date());
      renderAt(withEntry({ init: repeat, slot: 'lunch' }));
      const note = await screen.findByText(/점심 기록을 쓰다 둔 그대로 열었어요/);
      expect(note).toHaveTextContent('고른 메뉴는 새로 쓰기로 적어 주세요.');
      expect(foodNames()).toEqual(['김치찌개']);
      expect(useMealDraftStore.getState().placeName).toBeNull();

      fireEvent.click(within(note).getByRole('button', { name: '새로 쓰기' }));
      await waitFor(() => expect(useMealDraftStore.getState().placeName).toBe('숯토리'));
      expect(useMealDraftStore.getState().slot).toBe('lunch');
      expect(useMealDraftStore.getState().memo).toBe('');
    });

    it('쓰다 둔 것이 없으면 들고 온 것으로 새로 연다(알림 없이)', async () => {
      renderAt(withEntry({ quick: quickAsk({ name: '제육볶음', isMain: true }), slot: 'lunch' }));
      await waitFor(() => expect(foodNames()).toEqual(['제육볶음']));
      expect(useMealDraftStore.getState().slot).toBe('lunch');
      expect(screen.queryByText(/쓰다 둔/)).not.toBeInTheDocument();
    });

    it('수정 — 쓰다 둔 새 기록이 있으면 말없이 덮지 않고, 쓰던 기록을 열지 지우고 고칠지 고르게 한다', async () => {
      server.use(http.get(`${ENTRIES_URL}/e1`, () => HttpResponse.json(savedEntry({ photos: [] }))));
      startLeftover();
      const first = renderAt('/meal/e1/edit');
      const box = await screen.findByRole('region', { name: '쓰다 둔 기록' });
      expect(box).toHaveTextContent('쓰다 둔 9월 28일 점심 기록(김치찌개)이 있어요.');
      expect(useMealDraftStore.getState().entryId).toBeNull();
      // 쓰던 기록 열기 — 새 기록 화면에서 그대로(이어 쓰기 알림은 붙이지 않는다).
      fireEvent.click(within(box).getByRole('button', { name: '쓰던 기록 열기' }));
      await waitFor(() => expect(foodNames()).toEqual(['김치찌개']));
      expect(screen.queryByText(/쓰다 둔/)).not.toBeInTheDocument();
      first.unmount();

      renderAt('/meal/e1/edit');
      const again = await screen.findByRole('region', { name: '쓰다 둔 기록' });
      fireEvent.click(within(again).getByRole('button', { name: '지우고 고치기' }));
      expect(await screen.findByDisplayValue('팀 점심')).toBeInTheDocument();
      expect(useMealDraftStore.getState().entryId).toBe('e1');
    });
  });

  // 2026-12-26 — '+'로 열면 시계 구간만으로 끼니를 정해 오후 3시 점심이 '간식', 밤 10시 저녁이 '야식'이 됐다.
  describe('기본 끼니·시각', () => {
    const presets = (times: Record<string, string>) =>
      http.get(PRESETS_URL, () =>
        HttpResponse.json({
          presets: Object.entries(times).map(([slot, time]) => ({ slot, time, fromRecords: true, sampleCount: 9 })),
        }),
      );
    const timeInput = () => screen.getByLabelText('먹은 시각');
    afterEach(() => {
      vi.useRealTimers();
    });

    it("'+'로 열면 오늘 빈 끼니·평소 시각으로 — 오후 3시에 점심이 비었으면 평소 점심 시각의 점심, 밤 10시 저녁이 비었으면 저녁", async () => {
      vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 26, 15, 0) });
      server.use(
        presets({ lunch: '12:40', dinner: '19:30' }),
        http.get(ENTRIES_URL, () =>
          HttpResponse.json({ items: [savedEntry({ id: 'b1', slot: 'breakfast', eatenDate: '2026-12-26' })], nextCursor: null }),
        ),
      );
      const first = renderAt('/meal/new');
      expect(await screen.findByRole('button', { name: '점심' })).toHaveAttribute('aria-pressed', 'true');
      expect(timeInput()).toHaveValue('12:40');
      first.unmount();

      // 밤 10시 — 저녁이 비었고 '안 먹음'도 아니다(평소 저녁 19:30 에서 세 시간 안).
      useMealDraftStore.getState().clear();
      vi.setSystemTime(new Date(2026, 11, 26, 22, 0));
      renderAt('/meal/new');
      expect(await screen.findByRole('button', { name: '저녁' })).toHaveAttribute('aria-pressed', 'true');
      expect(timeInput()).toHaveValue('19:30');
    });

    it("오늘 그 끼니를 적었거나 '안 먹음'이면 시계 구간 그대로", async () => {
      vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 26, 15, 0) });
      server.use(
        presets({ lunch: '12:40' }),
        http.get(SKIPS_URL, () => HttpResponse.json({ skips: [{ date: '2026-12-26', slot: 'lunch' }] })),
      );
      renderAt('/meal/new');
      expect(await screen.findByRole('button', { name: '간식' })).toHaveAttribute('aria-pressed', 'true');
      expect(timeInput()).toHaveValue('15:00');
    });

    it('끼니를 정해 왔으면 그 끼니의 평소 시각 — 손대지 않은 시각은 끼니 칩을 바꾸면 그 끼니의 평소 시각으로 함께 옮긴다', async () => {
      vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 26, 15, 0) });
      server.use(presets({ lunch: '12:40', dinner: '18:20' }));
      renderAt(withEntry({ slot: 'dinner' }));
      expect(await screen.findByRole('button', { name: '저녁' })).toHaveAttribute('aria-pressed', 'true');
      expect(timeInput()).toHaveValue('18:20');

      fireEvent.click(screen.getByRole('button', { name: '점심' }));
      expect(timeInput()).toHaveValue('12:40');
      // 지금 끼니(간식)로 바꾸면 지금.
      fireEvent.click(screen.getByRole('button', { name: '간식' }));
      expect(timeInput()).toHaveValue('15:00');
      // 날짜만 옮겨도 시각은 손대지 않은 것 — 그날 그 끼니의 평소 시각으로.
      fireEvent.change(screen.getByLabelText('먹은 날짜'), { target: { value: '2026-12-24' } });
      fireEvent.click(screen.getByRole('button', { name: '저녁' }));
      expect(timeInput()).toHaveValue('18:20');
      expect(useMealDraftStore.getState().eatenDate).toBe('2026-12-24');

      // 시각을 손으로 정하면 끼니를 바꿔도 그대로.
      fireEvent.change(timeInput(), { target: { value: '17:05' } });
      fireEvent.click(screen.getByRole('button', { name: '점심' }));
      expect(timeInput()).toHaveValue('17:05');
      expect(useMealDraftStore.getState().slot).toBe('lunch');
    });

    it('수정은 저장된 시각이라 끼니 칩을 바꿔도 시각을 옮기지 않는다', async () => {
      server.use(http.get(`${ENTRIES_URL}/e1`, () => HttpResponse.json(savedEntry({ photos: [] }))));
      renderAt('/meal/e1/edit');
      const before = await screen.findByLabelText('먹은 시각');
      const value = (before as HTMLInputElement).value;
      fireEvent.click(screen.getByRole('button', { name: '저녁' }));
      expect(timeInput()).toHaveValue(value);
      expect(useMealDraftStore.getState().slot).toBe('dinner');
    });
  });

  it('사진을 고르면 올리고 인식해 음식 줄을 채우고, 사진·인식 원본과 함께 photo 출처로 저장한다', async () => {
    const photos = photoHandlers();
    let body: Record<string, unknown> | null = null;
    server.use(
      http.post(ENTRIES_URL, async ({ request }) => {
        body = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json(savedEntry({ id: 'new-3' }), { status: 201 });
      }),
    );
    renderAt('/meal/new');
    await screen.findByLabelText('음식 이름');

    fireEvent.change(fileInput(), { target: { files: [photoFile()] } });

    expect(await screen.findByDisplayValue('된장찌개')).toBeInTheDocument();
    expect(screen.getByDisplayValue('공기밥')).toBeInTheDocument();
    // 새 기록의 빈 첫 줄은 인식이 채운 뒤 치운다.
    expect(screen.getAllByLabelText('음식 이름')).toHaveLength(2);
    expect(screen.getByText('2개 음식을 찾았어요. 확인해 주세요.')).toBeInTheDocument();
    expect(photos.recognizeBodies).toEqual([
      expect.objectContaining({ photoTokens: ['tok-1'], slot: useMealDraftStore.getState().slot }),
    ]);

    // 다른 후보를 누르면 이름을 바꾸고 몇 번째 후보인지 남긴다(카탈로그 매칭은 푼다).
    fireEvent.click(screen.getByRole('button', { name: '청국장' }));
    expect(screen.getByDisplayValue('청국장')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '저장' }));
    await waitFor(() => expect(body).not.toBeNull());
    expect(body).toMatchObject({
      source: 'photo',
      photoTokens: ['tok-1'],
      recognition: { model: 'vision-test', version: 3, dishes: [{ name: '된장찌개' }, { name: '공기밥' }] },
    });
    expect((body as unknown as { items: unknown[] }).items).toEqual([
      expect.objectContaining({
        name: '청국장',
        foodId: null,
        // 첫 후보(된장찌개)의 분류는 풀고 보낸다 — 서버가 새 이름으로 다시 붙인다.
        dishType: null,
        cuisine: null,
        source: 'recognized',
        recognitionDishId: 'd1',
        selectedCandidateRank: 1,
        catalogMatchedBy: 'none',
      }),
      expect.objectContaining({ name: '공기밥', recognitionDishId: 'd2', isMain: false }),
    ]);
    expect(await screen.findByText('상세 화면 new-3')).toBeInTheDocument();
  });

  it('사진의 촬영 시각(EXIF)으로 먹은 날짜·시각·끼니를 맞추고 알려 준다', async () => {
    photoHandlers();
    renderAt('/meal/new');
    await screen.findByLabelText('음식 이름');

    fireEvent.change(fileInput(), {
      target: { files: [photoFile('dinner.jpg', exifJpeg({ original: '2026:09:20 19:05:00' }))] },
    });

    expect(await screen.findByText('사진 찍은 시각(9월 20일 19:05)으로 먹은 시각을 맞췄어요.')).toBeInTheDocument();
    expect(screen.getByLabelText('먹은 날짜')).toHaveValue('2026-09-20');
    expect(screen.getByLabelText('먹은 시각')).toHaveValue('19:05');
    expect(useMealDraftStore.getState().slot).toBe('dinner');
    await screen.findByDisplayValue('된장찌개');
  });

  it('복사한 사진을 붙여넣거나 사진 칸에 끌어다 놓아도 올린다 — 글자 붙여넣기는 건드리지 않는다', async () => {
    const photos = photoHandlers();
    renderAt('/meal/new');
    await screen.findByLabelText('음식 이름');

    fireEvent.paste(document, { clipboardData: { files: [] } });
    expect(photos.uploads).toBe(0);

    fireEvent.paste(document, { clipboardData: { files: [photoFile('pasted.png')] } });
    await screen.findByDisplayValue('된장찌개');
    expect(photos.uploads).toBe(1);

    const dropTarget = screen.getByText('사진 추가');
    fireEvent.dragOver(dropTarget, { dataTransfer: { types: ['Files'], files: [] } });
    fireEvent.drop(dropTarget, { dataTransfer: { types: ['Files'], files: [photoFile('dropped.jpg')] } });
    await waitFor(() => expect(photos.recognizeBodies).toHaveLength(2));
    // 다시 인식은 넣은 사진 전체로 — 이전 자동 인식 항목만 바꾸니 같은 음식이 두 번 생기지 않는다.
    expect(photos.recognizeBodies[1]).toMatchObject({ photoTokens: ['tok-1', 'tok-2'] });
    await waitFor(() => expect(screen.getAllByLabelText('음식 이름')).toHaveLength(2));
    expect(useMealDraftStore.getState().photos.map((p) => p.token)).toEqual(['tok-1', 'tok-2']);
  });

  it('사진이 아닌 파일은 올리지 않고, 인식이 실패해도 사진은 남아 직접 적어 저장할 수 있다', async () => {
    const photos = photoHandlers({
      recognize: () =>
        HttpResponse.json(
          { statusCode: 429, error: 'Too Many Requests', message: '오늘 사진 인식 한도(30회)를 모두 썼습니다.' },
          { status: 429 },
        ),
    });
    let body: Record<string, unknown> | null = null;
    server.use(
      http.post(ENTRIES_URL, async ({ request }) => {
        body = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json(savedEntry({ id: 'new-4' }), { status: 201 });
      }),
    );
    renderAt('/meal/new');
    const name = await screen.findByLabelText('음식 이름');

    fireEvent.change(fileInput(), { target: { files: [new File(['%PDF'], 'menu.pdf', { type: 'application/pdf' })] } });
    expect(await screen.findByText('사진 파일만 넣을 수 있어요.')).toBeInTheDocument();
    expect(photos.uploads).toBe(0);

    fireEvent.change(fileInput(), { target: { files: [photoFile()] } });
    expect(
      await screen.findByText('오늘 사진 인식 한도(30회)를 모두 썼습니다. 직접 입력해 주세요.'),
    ).toBeInTheDocument();
    expect(screen.queryByText('사진 파일만 넣을 수 있어요.')).not.toBeInTheDocument();

    fireEvent.change(name, { target: { value: '비빔밥' } });
    fireEvent.click(screen.getByRole('button', { name: '저장' }));
    await waitFor(() => expect(body).not.toBeNull());
    expect(body).toMatchObject({ source: 'photo', photoTokens: ['tok-1'], recognition: null });
  });

  it('올리는 동안은 저장을 막고, 수정 중 그사이 닫으면 버릴지 묻고 버리면 방금 올린 사진을 지운다', async () => {
    let releaseUpload: (() => void) | null = null;
    const deleted: string[] = [];
    server.use(
      http.post(PHOTOS_URL, async () => {
        await new Promise<void>((resolve) => {
          releaseUpload = resolve;
        });
        return HttpResponse.json({ token: 'tok-late', previewUrl: '', thumbUrl: '', width: 1, height: 1, byteSize: 1 });
      }),
      http.delete(`${PHOTOS_URL}/:token`, ({ params }) => {
        deleted.push(String(params.token));
        return new HttpResponse(null, { status: 204 });
      }),
    );
    // 수정 중 — 올리는 동안 닫으면 고치는 중이라 버릴지 묻는다(2026-12-26 전엔 저장 옆 '취소'가 묻지 않고 버렸다).
    server.use(http.get(`${ENTRIES_URL}/e1`, () => HttpResponse.json(savedEntry({ photos: [] }))));
    renderAt('/meal/e1/edit');
    const save = await screen.findByRole('button', { name: '저장' });
    expect(save).toBeEnabled();

    fireEvent.change(fileInput(), { target: { files: [photoFile()] } });
    expect(await screen.findByText(/사진 올리는 중… 0\/1/)).toBeInTheDocument();
    expect(save).toBeDisabled();
    await waitFor(() => expect(releaseUpload).not.toBeNull());

    fireEvent.click(screen.getByRole('button', { name: '닫기' }));
    fireEvent.click(
      within(screen.getByRole('alertdialog', { name: '고친 내용 버리기' })).getByRole('button', { name: '버리고 닫기' }),
    );
    expect(await screen.findByText('상세 화면 e1')).toBeInTheDocument();
    releaseUpload!();
    await waitFor(() => expect(deleted).toEqual(['tok-late']));
    expect(useMealDraftStore.getState().photos).toEqual([]);
  });

  it('새 기록 — 올리는 동안 닫아도 쓰던 기록이라 올린 사진은 그 기록에 남는다', async () => {
    photoHandlers();
    let releaseUpload: (() => void) | null = null;
    const deleted: string[] = [];
    server.use(
      http.post(PHOTOS_URL, async () => {
        await new Promise<void>((resolve) => {
          releaseUpload = resolve;
        });
        return HttpResponse.json({ token: 'tok-late', previewUrl: '', thumbUrl: '', width: 1, height: 1, byteSize: 1 });
      }),
      http.delete(`${PHOTOS_URL}/:token`, ({ params }) => {
        deleted.push(String(params.token));
        return new HttpResponse(null, { status: 204 });
      }),
    );
    renderAt('/meal/new');
    await screen.findByLabelText('음식 이름');
    fireEvent.change(fileInput(), { target: { files: [photoFile()] } });
    await waitFor(() => expect(releaseUpload).not.toBeNull());
    fireEvent.click(screen.getByRole('button', { name: '닫기' }));
    expect(await screen.findByText('목록 화면')).toBeInTheDocument();
    releaseUpload!();
    await waitFor(() => expect(useMealDraftStore.getState().photos.map((p) => p.token)).toEqual(['tok-late']));
    expect(deleted).toEqual([]);
  });

  it('사진 칸 — 사진을 누르면 크게 보고, 모서리 X 는 크게 보지 않고 사진만 뺀다', async () => {
    photoHandlers();
    server.use(
      http.get(`${ENTRIES_URL}/e1`, () => HttpResponse.json(savedEntry())),
      http.get(`${PHOTOS_URL}/:token`, () =>
        HttpResponse.arrayBuffer(new ArrayBuffer(16), { headers: { 'Content-Type': 'image/jpeg' } }),
      ),
    );
    renderAt('/meal/e1/edit');

    fireEvent.click(await screen.findByRole('button', { name: '사진 1 크게 보기' }));
    const dialog = await screen.findByRole('dialog', { name: '사진 보기' });
    fireEvent.click(within(dialog).getByRole('button', { name: '닫기' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    fireEvent.click(screen.getByRole('button', { name: '사진 빼기' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '사진 1 크게 보기' })).not.toBeInTheDocument();
    expect(useMealDraftStore.getState().photos).toEqual([]);
  });

  it('수정 — 기존 사진을 빼고 새 사진을 넣으면 그 목록으로 PATCH 하고, 손본 기존 음식은 인식이 바꾸지 않는다', async () => {
    photoHandlers();
    let patch: Record<string, unknown> | null = null;
    server.use(
      http.get(`${ENTRIES_URL}/e1`, () => HttpResponse.json(savedEntry())),
      http.patch(`${ENTRIES_URL}/e1`, async ({ request }) => {
        patch = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json(savedEntry());
      }),
    );
    renderAt('/meal/e1/edit');
    expect(await screen.findByDisplayValue('김치찌개')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '사진 빼기' }));
    fireEvent.change(fileInput(), { target: { files: [photoFile()] } });
    expect(await screen.findByDisplayValue('된장찌개')).toBeInTheDocument();
    expect(screen.getByDisplayValue('김치찌개')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '저장' }));
    await waitFor(() => expect(patch).not.toBeNull());
    expect(patch).toMatchObject({ photoTokens: ['tok-1'] });
    expect((patch as unknown as { items: Array<{ name: string }> }).items.map((i) => i.name)).toEqual([
      '김치찌개',
      '된장찌개',
      '공기밥',
    ]);
  });

  it('식당을 찾아 고르면 그 집 메뉴가 뜨고, 누른 메뉴는 표준명 항목으로 들어가 메뉴명·가격과 함께 저장된다', async () => {
    const searched: (string | null)[] = [];
    let body: Record<string, unknown> | null = null;
    server.use(
      http.get(RESTAURANTS_URL, ({ request }) => {
        searched.push(new URL(request.url).searchParams.get('q'));
        return HttpResponse.json({
          items: [{ placeId: 'place-9', name: '숯토리', category: '한식', address: null, roadAddress: '서울 마포구 신촌로 1' }],
          total: 1,
        });
      }),
      http.get(PLACE_MENUS_URL, () =>
        HttpResponse.json({
          placeId: 'place-9',
          placeName: '숯토리',
          menus: [
            placeMenu(),
            placeMenu({
              menuName: '수제돈까스 + 우동',
              price: 12000,
              recommend: false,
              foods: [
                { name: '돈가스', foodId: 'f2', dishType: 'fried', mainIngredient: 'pork', cuisine: 'japanese', isMain: true, kcal: 650 },
                { name: '우동', foodId: 'f3', dishType: 'noodle', mainIngredient: 'grain', cuisine: 'japanese', isMain: true, kcal: 420 },
              ],
            }),
            placeMenu({
              menuName: '주모의 한상',
              price: null,
              recommend: false,
              foods: [{ name: '주모의 한상', foodId: null, dishType: null, mainIngredient: null, cuisine: null, isMain: true, kcal: null }],
            }),
          ],
        }),
      ),
      http.post(ENTRIES_URL, async ({ request }) => {
        body = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json(savedEntry({ id: 'new-9', source: 'manual', photos: [] }), { status: 201 });
      }),
    );
    renderAt('/meal/new');

    const search = await screen.findByRole('combobox', { name: '식당 찾기' });
    fireEvent.focus(search);
    fireEvent.change(search, { target: { value: '숯토' } });
    fireEvent.click(await screen.findByRole('option', { name: /숯토리/ }));
    expect(searched).toEqual(['숯토']);
    // 식사 방식이 비어 있었으니 외식으로.
    expect(screen.getByRole('button', { name: '외식' })).toHaveAttribute('aria-pressed', 'true');

    const menus = within(await screen.findByRole('list', { name: '숯토리 메뉴' }));
    const kimchi = menus.getByRole('button', { name: /묵은지 김치찌개/ });
    // 가격·대표·무엇으로 기록되는지·1인분 열량을 한 줄에.
    expect(kimchi).toHaveTextContent('9,000원 · 대표 · 김치찌개로 기록');
    expect(kimchi).toHaveTextContent('240kcal');
    expect(menus.getByRole('button', { name: /수제돈까스 \+ 우동/ })).toHaveTextContent('돈가스 + 우동으로 나눠 기록');
    expect(menus.getByRole('button', { name: /주모의 한상/ })).not.toHaveTextContent('기록');

    fireEvent.click(kimchi);
    // 빈 첫 줄 자리에 표준명으로 들어가고, 그 집 메뉴명·가격은 줄 아래에 남는다.
    expect(screen.getAllByLabelText('음식 이름')).toHaveLength(1);
    expect(screen.getByLabelText('음식 이름')).toHaveValue('김치찌개');
    expect(screen.getByText('묵은지 김치찌개 · 9,000원')).toBeInTheDocument();
    expect(kimchi).toHaveAttribute('aria-pressed', 'true');

    fireEvent.click(menus.getByRole('button', { name: /수제돈까스 \+ 우동/ }));
    expect(screen.getAllByLabelText('음식 이름').map((el) => (el as HTMLInputElement).value)).toEqual([
      '김치찌개',
      '돈가스',
      '우동',
    ]);

    fireEvent.click(screen.getByRole('button', { name: '저장' }));
    await waitFor(() => expect(body).not.toBeNull());
    expect(body).toMatchObject({ placeId: 'place-9', placeName: '숯토리', mealType: 'dining_out', source: 'manual' });
    expect((body as unknown as { items: unknown[] }).items).toEqual([
      expect.objectContaining({ name: '김치찌개', foodId: 'f1', source: 'catalog', menuName: '묵은지 김치찌개', menuPrice: 9000 }),
      expect.objectContaining({ name: '돈가스', foodId: 'f2', menuName: '수제돈까스 + 우동', menuPrice: 12000 }),
      // 세트의 가격은 첫 줄에만.
      expect.objectContaining({ name: '우동', foodId: 'f3', menuName: '수제돈까스 + 우동', menuPrice: null }),
    ]);
  });

  it('메뉴판 사진에서 찾은 메뉴는 등록 메뉴 아래에 나눠 보이고, 누르면 똑같이 들어간다', async () => {
    const fromPhoto = placeMenu({
      menuName: '열무냉면',
      price: 7000,
      recommend: false,
      foods: [{ name: '열무냉면', foodId: null, dishType: null, mainIngredient: null, cuisine: null, isMain: true, kcal: null }],
      fromMenuBoard: { uploadedOn: '2025-10-04' },
    });
    server.use(
      http.get(PLACE_MENUS_URL, () =>
        HttpResponse.json({ placeId: 'place-9', placeName: '숯토리', menus: [placeMenu(), fromPhoto] }),
      ),
    );
    useMealDraftStore.getState().start({
      eatenAt: new Date().toISOString(),
      eatenDate: '2026-11-26',
      slot: 'lunch',
      placeId: 'place-9',
      placeName: '숯토리',
    });
    renderAt('/meal/new');

    const list = await screen.findByRole('list', { name: '숯토리 메뉴' });
    const rows = within(list).getAllByRole('listitem').map((li) => li.textContent);
    expect(rows).toHaveLength(3);
    expect(rows[0]).toContain('묵은지 김치찌개');
    expect(rows[1]).toContain('메뉴판 사진에서 찾은 메뉴');
    expect(rows[2]).toContain('메뉴판 사진(2025.10)');
    fireEvent.click(within(list).getByRole('button', { name: /열무냉면/ }));
    expect(useMealDraftStore.getState().items).toEqual([
      expect.objectContaining({ name: '열무냉면', menuName: '열무냉면', menuPrice: 7000 }),
    ]);
  });

  it('그 집 메뉴를 못 받으면 알리고 다시 시도할 수 있다 — 식당이 지워졌으면(404) 조용히 둔다', async () => {
    let status = 500;
    server.use(
      http.get(PLACE_MENUS_URL, () =>
        status === 200
          ? HttpResponse.json({ placeId: 'place-9', placeName: '숯토리', menus: [placeMenu()] })
          : HttpResponse.json({ statusCode: status, error: 'Error', message: '실패' }, { status }),
      ),
    );
    useMealDraftStore.getState().start({
      eatenAt: new Date().toISOString(),
      eatenDate: '2026-11-26',
      slot: 'lunch',
      placeId: 'place-9',
      placeName: '숯토리',
    });
    renderAt('/meal/new');

    expect(await screen.findByText(/숯토리 메뉴를 불러오지 못했어요/)).toBeInTheDocument();
    status = 200;
    fireEvent.click(screen.getByRole('button', { name: '다시 시도' }));
    expect(await screen.findByRole('list', { name: '숯토리 메뉴' })).toBeInTheDocument();
    expect(screen.queryByText(/불러오지 못했어요/)).not.toBeInTheDocument();

    // 지워진 식당(404)은 메뉴 없는 식당처럼 아무것도 그리지 않는다.
    status = 404;
    act(() => useMealDraftStore.getState().setPlace({ placeId: 'place-gone', placeName: '없어진 집' }));
    await screen.findByText('없어진 집');
    await waitFor(() => expect(screen.queryByText(/메뉴를 불러오는 중/)).not.toBeInTheDocument());
    expect(screen.queryByText(/불러오지 못했어요/)).not.toBeInTheDocument();
  });

  describe('구성으로 풀리는 메뉴', () => {
    // 설명에 구성이 적힌 코스 — 정해진 구성 둘(조금씩)과 식사 택1.
    const course = placeMenu({
      menuName: '이 코스(2인이상)',
      price: 35000,
      recommend: false,
      foods: [
        { name: '유산슬', foodId: 'f4', dishType: 'stir_fry', mainIngredient: 'seafood', cuisine: 'chinese', isMain: true, kcal: 114, portion: 'small' },
        { name: '꽃빵', foodId: null, dishType: null, mainIngredient: null, cuisine: null, isMain: true, kcal: null, portion: 'small' },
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
    });

    const openCourse = async () => {
      server.use(
        http.get(PLACE_MENUS_URL, () =>
          HttpResponse.json({ placeId: 'place-9', placeName: '도원반점', menus: [course, placeMenu()] }),
        ),
      );
      useMealDraftStore.getState().start({
        eatenAt: new Date().toISOString(),
        eatenDate: '2026-11-14',
        slot: 'dinner',
        placeId: 'place-9',
        placeName: '도원반점',
      });
      renderAt('/meal/new');
      return screen.findByRole('button', { name: /이 코스/ });
    };
    const itemNames = () => screen.queryAllByLabelText('음식 이름').map((el) => (el as HTMLInputElement).value);

    it('고르는 묶음이 있는 메뉴는 누르면 고르는 칸이 열리고, 골라야 넣을 수 있다 — 구성은 조금씩 들어간다', async () => {
      let body: Record<string, unknown> | null = null;
      server.use(
        http.post(ENTRIES_URL, async ({ request }) => {
          body = (await request.json()) as Record<string, unknown>;
          return HttpResponse.json(savedEntry({ id: 'new-7', source: 'manual', photos: [] }), { status: 201 });
        }),
      );
      const row = await openCourse();
      // 구성과 고르는 것, 고르기에 따라 달라지는 열량 범위, 열량을 모르는 구성이 있다는 것을 한 줄에.
      expect(row).toHaveTextContent('유산슬 + 꽃빵 + (짜장면·짬뽕 중 하나) · 조금씩');
      expect(row).toHaveTextContent('열량은 3가지 중 2가지만');
      expect(row).toHaveTextContent('392~665kcal');

      fireEvent.click(row);
      expect(row).toHaveAttribute('aria-expanded', 'true');
      // 아직 아무것도 들어가지 않았다.
      expect(itemNames()).toEqual([]);
      const group = within(screen.getByRole('group', { name: '식사 고르기' }));
      const add = screen.getByRole('button', { name: '넣기' });
      expect(add).toBeDisabled();
      // 미리 골라 두지 않는다.
      expect(group.getByRole('button', { name: /짜장면/ })).toHaveAttribute('aria-pressed', 'false');
      expect(group.getByRole('button', { name: /짬뽕/ })).toHaveTextContent('278kcal');

      fireEvent.click(group.getByRole('button', { name: /짬뽕/ }));
      expect(add).toBeEnabled();
      expect(screen.getByText('3가지 · 약 392kcal (1가지는 열량 모름)')).toBeInTheDocument();
      fireEvent.click(add);

      expect(itemNames()).toEqual(['유산슬', '꽃빵', '짬뽕']);
      expect(row).toHaveAttribute('aria-pressed', 'true');
      expect(screen.queryByRole('group', { name: '식사 고르기' })).not.toBeInTheDocument();
      // 세 줄 모두 양이 '조금'.
      expect(screen.getAllByRole('button', { name: '조금' }).map((el) => el.getAttribute('aria-pressed'))).toEqual([
        'true',
        'true',
        'true',
      ]);

      // 잘못 골랐으면 그 줄에서 바꾼다 — 메뉴 연결과 양은 그대로.
      fireEvent.click(screen.getByRole('button', { name: '짜장면' }));
      expect(itemNames()).toEqual(['유산슬', '꽃빵', '짜장면']);
      expect(screen.getByRole('button', { name: '짬뽕' })).toBeInTheDocument();
      expect(row).toHaveAttribute('aria-pressed', 'true');

      fireEvent.click(screen.getByRole('button', { name: '저장' }));
      await waitFor(() => expect(body).not.toBeNull());
      expect((body as unknown as { items: unknown[] }).items).toEqual([
        expect.objectContaining({ name: '유산슬', foodId: 'f4', portion: 'small', menuName: '이 코스(2인이상)', menuPrice: 35000 }),
        expect.objectContaining({ name: '꽃빵', foodId: null, source: 'manual', portion: 'small', menuName: '이 코스(2인이상)', menuPrice: null }),
        expect.objectContaining({ name: '짜장면', foodId: 'f5', portion: 'small', menuName: '이 코스(2인이상)', menuPrice: null }),
      ]);
    });

    it("'안 먹었어요'를 고르면 정해진 구성만 들어가고, 취소하면 아무것도 들어가지 않는다", async () => {
      const row = await openCourse();
      fireEvent.click(row);
      // 고르는 칸의 취소(화면 아래의 취소와 다르다).
      fireEvent.click(within(row.closest('li')!).getByRole('button', { name: '취소' }));
      expect(row).toHaveAttribute('aria-expanded', 'false');
      expect(itemNames()).toEqual([]);

      fireEvent.click(row);
      fireEvent.click(screen.getByRole('button', { name: '안 먹었어요' }));
      expect(screen.getByText('2가지 · 약 114kcal (1가지는 열량 모름)')).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: '넣기' }));
      expect(itemNames()).toEqual(['유산슬', '꽃빵']);

      // 넣은 메뉴를 다시 누르면 구성이 한 번에 빠진다.
      fireEvent.click(row);
      expect(itemNames()).toEqual([]);
    });
  });

  it('이름을 고치면 그 집 메뉴 연결이 풀리고, 메뉴를 다시 누르면 줄이 빠진다', async () => {
    server.use(
      http.get(PLACE_MENUS_URL, () =>
        HttpResponse.json({ placeId: 'place-9', placeName: '숯토리', menus: [placeMenu()] }),
      ),
    );
    useMealDraftStore.getState().start({
      eatenAt: new Date().toISOString(),
      eatenDate: '2026-11-13',
      slot: 'lunch',
      placeId: 'place-9',
      placeName: '숯토리',
    });
    renderAt('/meal/new');

    const menu = await screen.findByRole('button', { name: /묵은지 김치찌개/ });
    fireEvent.click(menu);
    expect(screen.getByText('묵은지 김치찌개 · 9,000원')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('음식 이름'), { target: { value: '김치찌개 곱빼기' } });
    expect(screen.queryByText('묵은지 김치찌개 · 9,000원')).not.toBeInTheDocument();
    expect(menu).toHaveAttribute('aria-pressed', 'false');

    // 다시 누르면 새 줄로 들어가고, 한 번 더 누르면 그 줄만 빠진다.
    fireEvent.click(menu);
    expect(screen.getAllByLabelText('음식 이름')).toHaveLength(2);
    fireEvent.click(menu);
    expect(screen.getAllByLabelText('음식 이름').map((el) => (el as HTMLInputElement).value)).toEqual([
      '김치찌개 곱빼기',
    ]);
  });

  it('목록에 없는 식당은 이름만 적는다 — 찾으려고 누른 엔터로는 굳지 않고, 그 줄을 골라야 id 없이 저장된다', async () => {
    let body: Record<string, unknown> | null = null;
    server.use(
      http.get(RESTAURANTS_URL, () => HttpResponse.json({ items: [], total: 0 })),
      http.post(ENTRIES_URL, async ({ request }) => {
        body = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json(savedEntry({ id: 'new-8', source: 'manual', photos: [], placeId: null }), {
          status: 201,
        });
      }),
    );
    renderAt('/meal/new');

    const search = await screen.findByRole('combobox', { name: '식당 찾기' });
    fireEvent.focus(search);
    fireEvent.change(search, { target: { value: '회사 앞 백반집' } });
    const nameOnly = await screen.findByRole('option', { name: /‘회사 앞 백반집’ 이름만 적기/ });
    await waitFor(() => expect(nameOnly).toHaveTextContent('등록된 식당에서 찾지 못했어요'));
    fireEvent.keyDown(search, { key: 'Enter' });
    expect(useMealDraftStore.getState().placeName).toBeNull();

    fireEvent.click(nameOnly);
    expect(useMealDraftStore.getState()).toMatchObject({
      placeId: null,
      placeName: '회사 앞 백반집',
      mealType: 'dining_out',
    });
    // 이름만 적은 식당은 메뉴를 묻지 않는다.
    expect(screen.queryByRole('list', { name: /메뉴/ })).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('음식 이름'), { target: { value: '백반' } });
    fireEvent.click(screen.getByRole('button', { name: '저장' }));
    await waitFor(() => expect(body).not.toBeNull());
    expect(body).toMatchObject({ placeId: null, placeName: '회사 앞 백반집' });
  });

  describe('근처 식당', () => {
    // 신촌 미스터유 자리. 가까운 집(약 45m)과 범위 밖 집(약 330m — 조회 사각형에는 들지만 반경 150m 밖).
    const HERE = { lat: 37.554342, lng: 126.936812 };
    const nearbyList = [
      { placeId: 'far', name: '먼 식당', category: '한식', address: null, roadAddress: null, latitude: HERE.lat + 0.003, longitude: HERE.lng },
      { placeId: 'near', name: '미스터유', category: '맥주,호프', address: null, roadAddress: null, latitude: HERE.lat + 0.0004, longitude: HERE.lng },
      { placeId: 'nowhere', name: '좌표 없는 집', category: null, address: null, roadAddress: null, latitude: null, longitude: null },
    ];
    const original = Object.getOwnPropertyDescriptor(navigator, 'geolocation');
    const stubGeolocation = (answer: { ok: true; accuracy: number } | { ok: false; code: number }) => {
      const options: PositionOptions[] = [];
      Object.defineProperty(navigator, 'geolocation', {
        configurable: true,
        value: {
          getCurrentPosition: (
            ok: (pos: { coords: { latitude: number; longitude: number; accuracy: number } }) => void,
            fail: (err: { code: number }) => void,
            opts: PositionOptions,
          ) => {
            options.push(opts);
            queueMicrotask(() =>
              answer.ok
                ? ok({ coords: { latitude: HERE.lat, longitude: HERE.lng, accuracy: answer.accuracy } })
                : fail({ code: answer.code }),
            );
          },
        },
      });
      return options;
    };
    afterEach(() => {
      if (original) Object.defineProperty(navigator, 'geolocation', original);
      else Reflect.deleteProperty(navigator, 'geolocation');
    });

    it('누르면 정밀 측위로 가까운 등록 식당만 거리순 칩으로 내놓고, 칩을 누르면 그 식당이 된다', async () => {
      const options = stubGeolocation({ ok: true, accuracy: 20 });
      const boxes: (string | null)[] = [];
      server.use(
        http.get(RESTAURANTS_URL, ({ request }) => {
          boxes.push(new URL(request.url).searchParams.get('bbox'));
          return HttpResponse.json({ items: nearbyList, total: nearbyList.length });
        }),
      );
      renderAt('/meal/new');

      // 열었다고 위치를 묻지 않는다(권한을 이미 준 브라우저가 아니면).
      const button = await screen.findByRole('button', { name: '근처 식당' });
      expect(options).toHaveLength(0);
      fireEvent.click(button);

      const chip = await screen.findByRole('button', { name: /미스터유/ });
      expect(chip).toHaveTextContent(/4\dm/);
      expect(screen.getByText('지금 위치 근처')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /먼 식당/ })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /좌표 없는 집/ })).not.toBeInTheDocument();
      expect(options[0]).toMatchObject({ enableHighAccuracy: true });
      // 조회는 그 자리를 감싼 지도 범위(minLng,minLat,maxLng,maxLat)로.
      const [minLng, minLat, maxLng, maxLat] = boxes[0]!.split(',').map(Number) as [number, number, number, number];
      expect(minLng).toBeLessThan(HERE.lng);
      expect(maxLng).toBeGreaterThan(HERE.lng);
      expect(maxLat - minLat).toBeLessThan(0.01);

      fireEvent.click(chip);
      expect(useMealDraftStore.getState()).toMatchObject({ placeId: 'near', placeName: '미스터유', mealType: 'dining_out' });
      expect(screen.queryByRole('button', { name: '근처 식당' })).not.toBeInTheDocument();
    });

    it('위치가 가게를 가릴 만큼 정확하지 않으면 후보를 내지 않고 알리고, 권한이 꺼져 있으면 그렇다고 알린다', async () => {
      stubGeolocation({ ok: true, accuracy: 1500 });
      let asked = 0;
      server.use(
        http.get(RESTAURANTS_URL, () => {
          asked += 1;
          return HttpResponse.json({ items: nearbyList, total: nearbyList.length });
        }),
      );
      renderAt('/meal/new');
      fireEvent.click(await screen.findByRole('button', { name: '근처 식당' }));
      expect(await screen.findByText(/지금 위치가 정확하지 않아\(오차 약 1\.5km\)/)).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /미스터유/ })).not.toBeInTheDocument();
      expect(asked).toBe(0);

      stubGeolocation({ ok: false, code: 1 });
      fireEvent.click(screen.getByRole('button', { name: '근처 식당' }));
      expect(await screen.findByText(/위치 권한이 꺼져 있어요/)).toBeInTheDocument();
    });

    it('사진에 찍은 곳이 있으면 지금 위치를 묻지 않고 그 근처 식당을 내놓는다', async () => {
      const options = stubGeolocation({ ok: true, accuracy: 20 });
      photoHandlers();
      server.use(
        http.get(RESTAURANTS_URL, () => HttpResponse.json({ items: nearbyList, total: nearbyList.length })),
      );
      renderAt('/meal/new');
      await screen.findByRole('button', { name: '근처 식당' });

      fireEvent.change(fileInput(), {
        target: { files: [photoFile('lunch.jpg', exifJpeg({ original: '2026:09:20 12:30:00', gps: HERE }))] },
      });
      expect(await screen.findByText('사진 찍은 곳 근처')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /미스터유/ })).toBeInTheDocument();
      // 사진이 먹은 곳을 알려 주니 지금 위치 단추는 치운다.
      expect(screen.queryByRole('button', { name: '근처 식당' })).not.toBeInTheDocument();
      expect(options).toHaveLength(0);
    });

    it('위치를 이미 허용해 둔 브라우저면 지금 먹은 새 기록을 열 때 바로 찾아보고, 지난 기록을 고칠 때는 찾지 않는다', async () => {
      const options = stubGeolocation({ ok: true, accuracy: 20 });
      const permissions = Object.getOwnPropertyDescriptor(navigator, 'permissions');
      Object.defineProperty(navigator, 'permissions', {
        configurable: true,
        value: { query: async () => ({ state: 'granted' }) },
      });
      try {
        server.use(
          http.get(RESTAURANTS_URL, () => HttpResponse.json({ items: nearbyList, total: nearbyList.length })),
          http.get(`${ENTRIES_URL}/e1`, () => HttpResponse.json(savedEntry({ photos: [], placeId: null, placeName: null }))),
        );
        const view = renderAt('/meal/new');
        expect(await screen.findByRole('button', { name: /미스터유/ })).toBeInTheDocument();
        expect(options).toHaveLength(1);
        view.unmount();

        // 지난 끼니(9월 27일 기록)를 고치는 중 — 지금 위치는 먹은 곳이 아니다.
        useMealDraftStore.getState().clear();
        renderAt('/meal/e1/edit');
        expect(await screen.findByDisplayValue('김치찌개')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: '근처 식당' })).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: /미스터유/ })).not.toBeInTheDocument();
        expect(options).toHaveLength(1);
      } finally {
        if (permissions) Object.defineProperty(navigator, 'permissions', permissions);
        else Reflect.deleteProperty(navigator, 'permissions');
      }
    });
  });

  describe('사진에서 찾은 음식을 식당 메뉴에 잇기', () => {
    const doenjang = placeMenu({
      menuName: '차돌된장찌개',
      price: 10000,
      recommend: false,
      foods: [{ name: '된장찌개', foodId: 'f-doenjang', dishType: 'stew', mainIngredient: null, cuisine: 'korean', isMain: true, kcal: 180 }],
    });
    const cheonggukjang = placeMenu({
      menuName: '옛날 청국장',
      price: 9000,
      recommend: false,
      foods: [{ name: '청국장', foodId: 'f-cheong', dishType: 'stew', mainIngredient: null, cuisine: 'korean', isMain: true, kcal: 210 }],
    });
    const useMenus = (menus: unknown[]) =>
      server.use(
        http.get(RESTAURANTS_URL, () =>
          HttpResponse.json({ items: [{ placeId: 'place-9', name: '숯토리', category: '한식', address: null, roadAddress: null }], total: 1 }),
        ),
        http.get(PLACE_MENUS_URL, () => HttpResponse.json({ placeId: 'place-9', placeName: '숯토리', menus })),
      );
    const pickPlace = async () => {
      const search = screen.getByRole('combobox', { name: '식당 찾기' });
      fireEvent.focus(search);
      fireEvent.change(search, { target: { value: '숯토' } });
      fireEvent.click(await screen.findByRole('option', { name: /숯토리/ }));
    };

    it('사진을 먼저 넣고 식당을 고르면 — 같은 음식인 줄에 메뉴명·가격을 붙이고 다시 인식하지 않는다', async () => {
      const photos = photoHandlers();
      useMenus([doenjang, placeMenu({ menuName: '공기밥', price: 1000, recommend: false, foods: [{ name: '공기밥', foodId: 'f-rice', dishType: 'rice', mainIngredient: 'grain', cuisine: 'korean', isMain: false, kcal: 300 }] })]);
      renderAt('/meal/new');
      await screen.findByRole('combobox', { name: '식당 찾기' });
      fireEvent.change(fileInput(), { target: { files: [photoFile()] } });
      expect(await screen.findByDisplayValue('된장찌개')).toBeInTheDocument();

      await pickPlace();
      expect(await screen.findByText('사진에서 찾은 음식 2개를 이 집 메뉴에 이었어요.')).toBeInTheDocument();
      expect(screen.getByText('차돌된장찌개 · 10,000원')).toBeInTheDocument();
      expect(screen.getByText('공기밥 · 1,000원')).toBeInTheDocument();
      // 이름은 표준명 그대로, 인식 계보도 그대로 — 인식은 처음 한 번뿐이다.
      expect(useMealDraftStore.getState().items).toMatchObject([
        { name: '된장찌개', source: 'recognized', recognitionDishId: 'd1', menuName: '차돌된장찌개', menuPrice: 10000 },
        { name: '공기밥', source: 'recognized', recognitionDishId: 'd2', menuName: '공기밥', menuPrice: 1000 },
      ]);
      expect(photos.recognizeBodies).toHaveLength(1);
    });

    it('식당을 먼저 고르고 사진을 넣으면 — 1순위가 메뉴에 없을 때 다른 후보 가운데 메뉴에 있는 것으로 바꾼다', async () => {
      const photos = photoHandlers();
      useMenus([cheonggukjang]);
      useMealDraftStore.getState().start({
        eatenAt: new Date().toISOString(),
        eatenDate: '2026-11-13',
        slot: 'lunch',
        placeId: 'place-9',
        placeName: '숯토리',
      });
      renderAt('/meal/new');
      await screen.findByRole('button', { name: /옛날 청국장/ });
      fireEvent.change(fileInput(), { target: { files: [photoFile()] } });

      expect(await screen.findByText('2개 음식을 찾았어요. 1개는 숯토리 메뉴에 이었어요. 확인해 주세요.')).toBeInTheDocument();
      expect(screen.getByDisplayValue('청국장')).toBeInTheDocument();
      expect(screen.queryByDisplayValue('된장찌개')).not.toBeInTheDocument();
      expect(useMealDraftStore.getState().items[0]).toMatchObject({
        name: '청국장',
        foodId: 'f-cheong',
        recognitionDishId: 'd1',
        selectedCandidateRank: 1,
        menuName: '옛날 청국장',
        menuPrice: 9000,
      });
      // 인식 요청에는 식당이 실려 그 집 메뉴가 힌트로 간다.
      expect(photos.recognizeBodies[0]).toMatchObject({ placeId: 'place-9' });
    });

    it('찾은 음식이 그 집 메뉴와 하나도 안 맞으면 알리고, [이 집 메뉴로 다시 인식]을 눌러야 다시 인식한다', async () => {
      const photos = photoHandlers();
      useMenus([placeMenu()]);
      renderAt('/meal/new');
      await screen.findByRole('combobox', { name: '식당 찾기' });
      fireEvent.change(fileInput(), { target: { files: [photoFile()] } });
      expect(await screen.findByDisplayValue('된장찌개')).toBeInTheDocument();

      await pickPlace();
      const again = await screen.findByRole('button', { name: '이 집 메뉴로 다시 인식' });
      expect(photos.recognizeBodies).toHaveLength(1);
      expect(photos.recognizeBodies[0]).toMatchObject({ placeId: null });

      fireEvent.click(again);
      await waitFor(() => expect(photos.recognizeBodies).toHaveLength(2));
      expect(photos.recognizeBodies[1]).toMatchObject({ placeId: 'place-9' });
      await waitFor(() => expect(screen.queryByRole('button', { name: '이 집 메뉴로 다시 인식' })).not.toBeInTheDocument());
    });
  });

  it('수정 — 식당을 바꾸려다 그대로 두거나 지울 수 있고, 지우면 그 집 메뉴 연결도 풀려 저장된다', async () => {
    let patch: Record<string, unknown> | null = null;
    const entry = savedEntry({ photos: [] });
    Object.assign(entry.items[0]!, { menuName: '묵은지 김치찌개', menuPrice: 9000 });
    server.use(
      http.get(`${ENTRIES_URL}/e1`, () => HttpResponse.json(entry)),
      http.patch(`${ENTRIES_URL}/e1`, async ({ request }) => {
        patch = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json(entry);
      }),
    );
    renderAt('/meal/e1/edit');

    expect(await screen.findByText('묵은지 김치찌개 · 9,000원')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '바꾸기' }));
    expect(screen.getByRole('combobox', { name: '식당 찾기' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '그대로 두기' }));
    expect(screen.getByText('숯토리')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '지우기' }));
    expect(screen.queryByText('묵은지 김치찌개 · 9,000원')).not.toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: '식당 찾기' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '저장' }));
    await waitFor(() => expect(patch).not.toBeNull());
    expect(patch).toMatchObject({ placeId: null, placeName: null });
    expect((patch as unknown as { items: unknown[] }).items[0]).toMatchObject({
      name: '김치찌개',
      menuName: null,
      menuPrice: null,
    });
  });
});
