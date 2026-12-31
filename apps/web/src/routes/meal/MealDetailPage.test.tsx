import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { http, HttpResponse } from 'msw';
import { emptyMealItem, setMealDraftPrincipal, useAuthStore, useMealDraftStore } from '@repo/shared';
import { server } from '~/test/msw';
import { MealDetailPage } from './MealDetailPage';
import { mealEntryHandoffOf } from './mealEntryStart';

// 새 기록 화면 자리 — 입구가 넘긴 판정을 찍는다(새로 여는 것은 입력 화면이 한다).
const NewEntryProbe = () => (
  <>
    <p>새 기록 화면</p>
    <output data-testid="handoff">{JSON.stringify(mealEntryHandoffOf(useLocation().state))}</output>
  </>
);

// 식단 상세(웹) — 표시, 수정·같은 메뉴로 새 기록이 채우는 draft, 삭제 확인과 요청을 고정한다.

const ENTRY_URL = '/api/v1/meals/e1';
const STORIES_URL = '/api/v1/meal-stories';

const entry = {
  id: 'e1',
  eatenAt: '2026-09-27T03:30:00.000Z',
  eatenDate: '2026-09-27',
  slot: 'lunch',
  mealType: 'dining_out',
  placeId: 'place-1',
  placeName: '숯토리',
  memo: '팀 점심',
  source: 'manual',
  originRecommendationId: null,
  items: [
    {
      id: 'i1',
      name: '김치찌개',
      foodId: 'f1',
      dishType: 'stew',
      mainIngredient: 'pork',
      cuisine: 'korean',
      portion: 'large',
      servings: null,
      portionSource: 'vision_ordinal',
      isMain: true,
      confidence: null,
      recognitionDishId: null,
      selectedCandidateRank: null,
      catalogMatchedBy: 'food_id',
      catalogMatchScore: 1,
      source: 'catalog',
      sortOrder: 0,
      kcal: 366,
      proteinG: 24,
      sodiumMg: 1800,
      nutritionFrom: null,
      nutritionBasis: 'direct',
    },
    {
      id: 'i2',
      name: '계란말이',
      foodId: null,
      dishType: null,
      mainIngredient: null,
      cuisine: null,
      portion: null,
      servings: null,
      portionSource: null,
      isMain: false,
      confidence: null,
      recognitionDishId: null,
      selectedCandidateRank: null,
      catalogMatchedBy: 'none',
      catalogMatchScore: null,
      source: 'manual',
      sortOrder: 1,
      kcal: null,
      proteinG: null,
      sodiumMg: null,
      nutritionFrom: null,
      nutritionBasis: 'missing',
    },
  ],
  photos: [],
  recognition: null,
  photoPurgedAt: null,
  createdAt: '2026-09-27T03:40:00.000Z',
  updatedAt: '2026-09-27T03:40:00.000Z',
};

const newClient = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });

const renderDetail = (client = newClient()) =>
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/meal/e1']}>
        <Routes>
          <Route path="/meal/records" element={<p>목록 화면</p>} />
          <Route path="/meal/new" element={<NewEntryProbe />} />
          <Route path="/meal/stories/:slug" element={<p>이야기 화면</p>} />
          <Route path="/meal/:id" element={<MealDetailPage />} />
          <Route path="/meal/:id/edit" element={<p>수정 화면</p>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );

describe('MealDetailPage', () => {
  beforeEach(async () => {
    sessionStorage.clear();
    useAuthStore.setState({
      token: 't',
      user: {
        id: 'u1',
        email: 'u@x.com',
        role: 'USER',
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
      isGuest: false,
    });
    await setMealDraftPrincipal('u1');
    useMealDraftStore.getState().clear();
    // 카탈로그 음식(foodId)이 있는 항목은 건강식단 목록에서 '이 레시피의 이야기'를 찾는다 — 기본은 이야기 없음.
    server.use(
      http.get(ENTRY_URL, () => HttpResponse.json(entry)),
      http.get(STORIES_URL, () => HttpResponse.json({ items: [] })),
    );
  });

  it('음식·영양 합계와 반영 개수, 식당·메모·출처를 보여 준다', async () => {
    renderDetail();
    expect(await screen.findByText('김치찌개')).toBeInTheDocument();
    expect(screen.getByText('계란말이')).toBeInTheDocument();
    expect(screen.getByText(/약 366kcal/)).toBeInTheDocument();
    expect(screen.getByText(/2개 중 1개만 반영/)).toBeInTheDocument();
    expect(screen.getByText('공개된 영양 근거 없음')).toBeInTheDocument();
    expect(screen.getByText('숯토리')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '상세 보기' })).toHaveAttribute('href', '/restaurants-v2/place-1');
    expect(screen.getByText('팀 점심')).toBeInTheDocument();
    expect(screen.getByText(/직접 기록/)).toBeInTheDocument();
    // 답하지 않은 기록에는 아무 말도 붙이지 않는다.
    expect(screen.queryByText(/반찬 없음|이날/)).not.toBeInTheDocument();
  });

  it("같이 먹은 것에 '없음'이라고 답했으면 음식 아래에 남긴다", async () => {
    server.use(http.get(ENTRY_URL, () => HttpResponse.json({ ...entry, noExtras: ['side', 'dairy', 'fruit'] })));
    renderDetail();
    expect(await screen.findByText('반찬 없음 · 이날 우유·과일 없음')).toBeInTheDocument();
  });

  it('식당 메뉴에서 넣은 음식은 그 집 메뉴명으로 부르고, 기록 이름·가격을 아랫줄에 둔다 — 풀어 넣은 세트는 구성요소 이름으로', async () => {
    const withMenu = {
      ...entry,
      items: [
        { ...entry.items[0]!, menuName: '묵은지 김치찌개', menuPrice: 9000 },
        { ...entry.items[0]!, id: 'i3', name: '돈가스', menuName: '수제돈까스 + 우동', menuPrice: 12000 },
        { ...entry.items[0]!, id: 'i4', name: '우동', menuName: '수제돈까스 + 우동', menuPrice: null },
      ],
    };
    server.use(http.get(ENTRY_URL, () => HttpResponse.json(withMenu)));
    renderDetail();

    const row = (await screen.findByText('묵은지 김치찌개')).closest('li')!;
    expect(within(row).getByText(/^김치찌개 · 9,000원 · /)).toBeInTheDocument();
    const set = screen.getByText('돈가스').closest('li')!;
    expect(within(set).getByText(/^수제돈까스 \+ 우동 · 12,000원 · /)).toBeInTheDocument();
    expect(within(screen.getByText('우동').closest('li')!).getByText(/^수제돈까스 \+ 우동 · /)).toBeInTheDocument();
  });

  it('건강식단 레시피로 적은 음식은 그 이야기로 잇는다 — 음식 id 가 같을 때만', async () => {
    const storyItem = (over: Record<string, unknown>) => ({
      slug: 'sodium-tomato-pasta',
      status: 'published',
      title: '토마토 스파게티로 나트륨 줄이기',
      summary: '요약',
      topic: { nutrient: 'sodium', direction: 'reduce' },
      publishedAt: '2026-11-09',
      coverUrl: null,
      sceneCount: 13,
      recipeFoodId: null,
      ...over,
    });
    server.use(
      http.get(STORIES_URL, () =>
        HttpResponse.json({
          items: [
            // 아직 아무도 이 레시피로 기록하지 않은 이야기(recipeFoodId null)와 음식 id 가 다른 이야기는 잇지 않는다.
            storyItem({ slug: 'fiber-up', title: '식이섬유 채우기' }),
            storyItem({ slug: 'other', title: '다른 이야기', recipeFoodId: 'f9' }),
            storyItem({ recipeFoodId: 'f1', status: 'draft' }),
          ],
        }),
      ),
    );
    renderDetail();
    const link = await screen.findByRole('link', { name: '건강식단 레시피 — 이야기 보기 (초안)' });
    expect(link).toHaveAttribute('href', '/meal/stories/sodium-tomato-pasta');
    // 김치찌개(f1) 줄에만 — 카탈로그에 없는 계란말이 줄에는 없다.
    expect(link.closest('li')).toHaveTextContent('김치찌개');
    expect(screen.getAllByRole('link', { name: /이야기 보기/ })).toHaveLength(1);
    fireEvent.click(link);
    expect(await screen.findByText('이야기 화면')).toBeInTheDocument();
  });

  it('열량만 아는 음식(이름 추정)이 섞이면 단백질·나트륨 칸은 비우고 이유를 밝힌다', async () => {
    const [stew] = entry.items;
    server.use(
      http.get(ENTRY_URL, () =>
        HttpResponse.json({
          ...entry,
          items: [
            {
              ...stew,
              name: '닭가슴살',
              kcal: 159,
              proteinG: null,
              sodiumMg: null,
              nutritionFrom: '닭가슴 · 고기 통상 1인분 150g',
              nutritionBasis: 'donor_estimate',
            },
            { ...stew, id: 'i2', name: '쌀밥', isMain: false, sortOrder: 1, kcal: 166, proteinG: 3.4, sodiumMg: 0 },
          ],
        }),
      ),
    );
    renderDetail();
    expect(await screen.findByText('닭가슴살')).toBeInTheDocument();
    expect(screen.getByText(/약 325kcal/)).toBeInTheDocument();
    // 쌀밥 몫(3.4g)만 '단백질 합계'로 보이던 것.
    expect(screen.queryByText('3.4g')).not.toBeInTheDocument();
    expect(screen.getByText('열량만 아는 음식이 섞여 단백질·나트륨 합계는 내지 않았어요.')).toBeInTheDocument();
  });

  it('수정은 이 기록으로 draft 를 채우고 수정 화면으로 간다', async () => {
    renderDetail();
    // 수정이 맨 앞(기본 동작), 새 기록을 만드는 버튼은 이름에 '새 기록'을 담아 그 뒤에 둔다.
    await screen.findByRole('button', { name: '수정' });
    const actions = screen.getAllByRole('button').map((b) => b.textContent?.trim());
    expect(actions.indexOf('수정')).toBeLessThan(actions.indexOf('같은 메뉴로 새 기록'));
    fireEvent.click(await screen.findByRole('button', { name: /수정/ }));
    expect(await screen.findByText('수정 화면')).toBeInTheDocument();
    const s = useMealDraftStore.getState();
    expect(s.entryId).toBe('e1');
    expect(s.memo).toBe('팀 점심');
    expect(s.items.map((item) => item.name)).toEqual(['김치찌개', '계란말이']);
  });

  it('같은 메뉴로 새 기록은 사진·메모를 뺀 새 기록을 원래 끼니로 새 기록 화면에 넘긴다', async () => {
    renderDetail();
    fireEvent.click(await screen.findByRole('button', { name: /같은 메뉴로 새 기록/ }));
    expect(await screen.findByText('새 기록 화면')).toBeInTheDocument();
    const handoff = JSON.parse(screen.getByTestId('handoff').textContent ?? 'null');
    expect(handoff.opening).toBe('fresh');
    // 원래 끼니(점심)를 따른다 — 시계 구간으로 정하면 오후에 적은 점심이 '간식'이 됐다. 시각은 입력 화면이 그 끼니의 평소 시각으로.
    expect(handoff.ask.slot).toBe('lunch');
    expect(handoff.ask.init).toMatchObject({ memo: '', placeName: '숯토리', photos: [] });
    expect(handoff.ask.init.items).toHaveLength(2);
    expect(handoff.ask.init.entryId).toBeUndefined();
  });

  // 2026-12-26 — 수정·같은 메뉴로 새 기록이 쓰다 둔 새 기록을 말없이 지웠다.
  it('쓰다 둔 새 기록이 있으면 수정은 그 기록을 덮지 않고 수정 화면으로(거기서 고르게 한다), 같은 메뉴로 새 기록도 덮지 않는다', async () => {
    useMealDraftStore.getState().start({ eatenAt: '2026-09-28T03:00:00.000Z', eatenDate: '2026-09-28', slot: 'dinner' });
    useMealDraftStore.getState().addItem({ ...emptyMealItem(), name: '라면' });
    const first = renderDetail();
    fireEvent.click(await screen.findByRole('button', { name: '수정' }));
    expect(await screen.findByText('수정 화면')).toBeInTheDocument();
    expect(useMealDraftStore.getState().entryId).toBeNull();
    expect(useMealDraftStore.getState().items.map((item) => item.name)).toEqual(['라면']);
    first.unmount();

    renderDetail();
    fireEvent.click(await screen.findByRole('button', { name: /같은 메뉴로 새 기록/ }));
    expect(await screen.findByText('새 기록 화면')).toBeInTheDocument();
    expect(JSON.parse(screen.getByTestId('handoff').textContent ?? 'null').opening).toBe('leftover');
    expect(useMealDraftStore.getState().items.map((item) => item.name)).toEqual(['라면']);
  });

  it('삭제는 확인 뒤에만 요청하고, 성공하면 목록으로 가며 이 기록을 고치던 draft 도 버린다', async () => {
    let deleted = 0;
    server.use(
      http.delete(ENTRY_URL, () => {
        deleted += 1;
        return new HttpResponse(null, { status: 204 });
      }),
    );
    useMealDraftStore.getState().start({ entryId: 'e1', eatenDate: '2026-09-27', memo: '고치던 중' });
    renderDetail();
    fireEvent.click(await screen.findByRole('button', { name: /삭제/ }));
    const dialog = screen.getByRole('alertdialog', { name: '기록 삭제' });
    expect(deleted).toBe(0);

    fireEvent.click(within(dialog).getByRole('button', { name: '삭제' }));
    await waitFor(() => expect(deleted).toBe(1));
    expect(await screen.findByText('목록 화면')).toBeInTheDocument();
    expect(useMealDraftStore.getState().entryId).toBeNull();
  });

  it('없는 기록이면 찾을 수 없다고 알린다', async () => {
    server.use(
      http.get(ENTRY_URL, () =>
        HttpResponse.json(
          { statusCode: 404, error: 'Not Found', message: '기록을 찾을 수 없습니다.' },
          { status: 404 },
        ),
      ),
    );
    renderDetail();
    expect(await screen.findByText('기록을 찾을 수 없어요.')).toBeInTheDocument();
  });

  it('건강식단 레시피에서 뺀 재료·바꾼 재료를 음식 아래에 적는다', async () => {
    const recipe = { slug: 'bibim', removed: ['cucumber'], swaps: { egg: 'tofu' }, summary: '달걀 대신 두부 · 오이 뺌', servingG: 400, values: { kcal: 351 } };
    server.use(http.get(ENTRY_URL, () => HttpResponse.json({ ...entry, items: [{ ...entry.items[0], recipe }] })));
    renderDetail();
    expect(await screen.findByText('달걀 대신 두부 · 오이 뺌')).toBeInTheDocument();
  });

  describe('사진', () => {
    // jsdom 에는 objectURL 이 없다 — 받은 바이트 수로 썸네일(8)과 원본(16)을 구분하는 스텁.
    const original = { create: URL.createObjectURL, revoke: URL.revokeObjectURL };
    const tokens = ['a'.repeat(8), 'b'.repeat(8)];
    const useEntryWithPhotos = (photoTokens: string[]) =>
      server.use(
        http.get(ENTRY_URL, () =>
          HttpResponse.json({
            ...entry,
            photos: photoTokens.map((token, i) => ({ token, width: 40, height: 30, byteSize: 100, sortOrder: i })),
          }),
        ),
        http.get('/api/v1/meals/photos/:token/thumb', () =>
          HttpResponse.arrayBuffer(new ArrayBuffer(8), { headers: { 'Content-Type': 'image/jpeg' } }),
        ),
      );
    const cellSrc = () => screen.getByRole('button', { name: '사진 1 크게 보기' }).querySelector('img')?.getAttribute('src');

    beforeEach(() => {
      let made = 0;
      URL.createObjectURL = vi.fn((blob: Blob) => `blob:test/${blob.size}-${(made += 1)}`);
      URL.revokeObjectURL = vi.fn();
    });
    afterEach(() => {
      URL.createObjectURL = original.create;
      URL.revokeObjectURL = original.revoke;
      vi.unstubAllGlobals();
    });

    it('칸에 썸네일을 먼저 그리고 원본이 오면 바꾼다', async () => {
      useEntryWithPhotos(tokens.slice(0, 1));
      let release = () => {};
      const held = new Promise<void>((resolve) => (release = resolve));
      server.use(
        http.get('/api/v1/meals/photos/:token', async () => {
          await held;
          return HttpResponse.arrayBuffer(new ArrayBuffer(16), { headers: { 'Content-Type': 'image/jpeg' } });
        }),
      );
      renderDetail();
      await screen.findByRole('button', { name: '사진 1 크게 보기' });
      await waitFor(() => expect(cellSrc()).toMatch(/^blob:test\/8-/));
      release();
      await waitFor(() => expect(cellSrc()).toMatch(/^blob:test\/16-/));
    });

    it('원본을 못 받으면 썸네일이 남는다', async () => {
      useEntryWithPhotos(tokens.slice(0, 1));
      let asked = 0;
      server.use(
        http.get('/api/v1/meals/photos/:token', () => {
          asked += 1;
          return new HttpResponse(null, { status: 500 });
        }),
      );
      renderDetail();
      await screen.findByRole('button', { name: '사진 1 크게 보기' });
      await waitFor(() => expect(asked).toBe(1));
      await waitFor(() => expect(cellSrc()).toMatch(/^blob:test\/8-/));
      expect(screen.queryByText('!')).not.toBeInTheDocument();
    });

    it('목록에서 받아 둔 썸네일이 있어도, 화면 가까이 오면 원본을 받는다', async () => {
      const seen: Array<(entries: Array<{ isIntersecting: boolean }>) => void> = [];
      vi.stubGlobal(
        'IntersectionObserver',
        class {
          constructor(callback: (entries: Array<{ isIntersecting: boolean }>) => void) {
            seen.push(callback);
          }
          observe() {}
          disconnect() {}
        },
      );
      useEntryWithPhotos(tokens.slice(0, 1));
      let asked = 0;
      server.use(
        http.get('/api/v1/meals/photos/:token', () => {
          asked += 1;
          return HttpResponse.arrayBuffer(new ArrayBuffer(16), { headers: { 'Content-Type': 'image/jpeg' } });
        }),
      );
      const client = newClient();
      client.setQueryData(['meal', 'photo-url', tokens[0], 'thumb'], 'blob:test/8-list');
      renderDetail(client);
      await screen.findByRole('button', { name: '사진 1 크게 보기' });
      expect(cellSrc()).toBe('blob:test/8-list');
      expect(asked).toBe(0);
      act(() => seen.at(-1)!([{ isIntersecting: true }]));
      await waitFor(() => expect(cellSrc()).toMatch(/^blob:test\/16-/));
    });

    it('누르면 그 장부터 크게 보고, 칸이 받은 원본을 다시 받지 않고 쓰며 Esc 로 닫는다', async () => {
      const fullAsked: string[] = [];
      useEntryWithPhotos(tokens);
      server.use(
        http.get('/api/v1/meals/photos/:token', ({ params }) => {
          fullAsked.push(String(params.token));
          return HttpResponse.arrayBuffer(new ArrayBuffer(16), { headers: { 'Content-Type': 'image/jpeg' } });
        }),
      );
      renderDetail();

      fireEvent.click(await screen.findByRole('button', { name: '사진 2 크게 보기' }));
      const dialog = await screen.findByRole('dialog', { name: '사진 보기' });
      expect(within(dialog).getByText('2 / 2')).toBeInTheDocument();
      // 보고 있는 장과 옆 장의 원본을 받아 그린다.
      await waitFor(() => expect([...fullAsked].sort()).toEqual(tokens));
      await waitFor(() =>
        expect([...dialog.querySelectorAll('img')].map((img) => img.getAttribute('src'))).toEqual([
          expect.stringMatching(/^blob:test\/16-/),
          expect.stringMatching(/^blob:test\/16-/),
        ]),
      );

      fireEvent.keyDown(window, { key: 'Escape' });
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    });
  });
});
