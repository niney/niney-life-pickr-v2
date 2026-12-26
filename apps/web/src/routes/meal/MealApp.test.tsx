import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { http, HttpResponse } from 'msw';
import { emptyMealItem, setMealDraftPrincipal, useAuthStore, useMealDraftStore } from '@repo/shared';
import { toLocalDateKey } from '@repo/utils';
import { server } from '~/test/msw';
import { mealEntryHandoffOf } from './mealEntryStart';
import {
  MEAL_SECTION_PATHS,
  legacyMealPath,
  mealNutritionPath,
  mealPanelKindOf,
  nearestNutritionPeriod,
  nutritionPeriodOf,
} from './mealPaths';
import { MealHomePage } from './MealHomePage';
import { MealPageHeader } from './MealPageHeader';
import { MealShell } from './MealShell';

// 식단 하위 사이트(2026-11-08 리뉴얼) — 예전 주소 넘기기, 홈에서 새 기록 시작, 홈 대시보드, 셸의 하단 탭 규칙.

const ENTRIES_URL = '/api/v1/meals';
const CALENDAR_URL = '/api/v1/meals/calendar';
const STATS_URL = '/api/v1/meals/stats';
const NUTRITION_URL = '/api/v1/meals/nutrition';
const STATS_NUTRIENTS_URL = '/api/v1/meals/stats/nutrients';
const CONTEXT_URL = '/api/v1/meals/recommendations/context';
const FREQUENT_URL = '/api/v1/meals/items/frequent';
const SKIPS_URL = '/api/v1/meals/skips';
const SKIPS_BATCH_URL = '/api/v1/meals/skips/batch';
const STORIES_URL = '/api/v1/meal-stories';
const PRESETS_URL = '/api/v1/meals/time-presets';

// 새 기록 화면 자리 — 입구가 넘긴 판정(남은 draft 를 값을 바꾸기 전에 본 것)을 찍는다. 새로 여는 것은 입력 화면이 한다.
const NewEntryProbe = () => {
  const handoff = mealEntryHandoffOf(useLocation().state);
  return (
    <>
      <p>새 기록 화면</p>
      <output data-testid="handoff">{JSON.stringify(handoff)}</output>
    </>
  );
};
const handoff = () => JSON.parse(screen.getByTestId('handoff').textContent ?? 'null');

const signIn = () =>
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

describe('legacyMealPath — 예전 /me/meals 주소', () => {
  it('탭은 구역 주소로, 나머지 쿼리는 그대로, 입력·상세·수정은 같은 뒷부분으로 넘긴다', () => {
    expect(legacyMealPath('/me/meals', '')).toBe('/meal');
    expect(legacyMealPath('/me/meals/', '?tab=list')).toBe('/meal/records');
    expect(legacyMealPath('/me/meals', '?tab=calendar')).toBe('/meal/calendar');
    expect(legacyMealPath('/me/meals', '?tab=recommend')).toBe('/meal/recommend');
    expect(legacyMealPath('/me/meals', '?tab=preference&from=push')).toBe(
      '/meal/settings?from=push',
    );
    expect(legacyMealPath('/me/meals', '?tab=모름')).toBe('/meal');
    expect(legacyMealPath('/me/meals/new', '?slot=dinner')).toBe('/meal/new?slot=dinner');
    expect(legacyMealPath('/me/meals/e1', '')).toBe('/meal/e1');
    expect(legacyMealPath('/me/meals/e1/edit', '')).toBe('/meal/e1/edit');
  });
});

describe('건강식단 목록 주소(/meal/stories)', () => {
  it('식단의 한 구역이다 — 기록 상세 패널로 열지 않고(stories 는 기록 id 가 아니다) 하단 탭이 보인다', () => {
    expect(mealPanelKindOf('/meal/stories')).toBeNull();
    expect(MEAL_SECTION_PATHS.has('/meal/stories')).toBe(true);
    // 기록 상세는 그대로.
    expect(mealPanelKindOf('/meal/e1')).toBe('detail');
  });
});

describe('영양 탭 주소의 기간(?days=)', () => {
  it('다른 화면의 기간에 가장 가까운 영양 탭 기간으로 — 홈 30일·통계 1달·3달은 28일, 1주는 7일', () => {
    expect([7, 14, 30, 90].map(nearestNutritionPeriod)).toEqual([7, 14, 28, 28]);
    expect(mealNutritionPath(30)).toBe('/meal/nutrition?days=28');
    expect(mealNutritionPath(7, { extras: true })).toBe('/meal/nutrition?days=7&extras=open');
    expect(['28', '7', '30', null].map(nutritionPeriodOf)).toEqual([28, 7, null, null]);
  });
});

describe('MealHomePage — 식단 홈', () => {
  const today = toLocalDateKey(new Date());
  const nutrient = (over: Record<string, unknown>) => ({
    key: 'calcium',
    label: '칼슘',
    unit: 'mg',
    intakePerDay: 268,
    reference: { kind: 'rni', amount: 700, ear: 550 },
    upperLimit: 2500,
    percent: 38,
    coverage: 1,
    status: 'low',
    supplementCandidate: true,
    recordGap: false,
    topSources: [],
    foodSuggestions: [],
    sideSuggestions: [],
    typicalFoods: [],
    note: null,
    ...over,
  });
  // 최근 30일 식단의 한눈에(통계 영양소 응답) — 영양정보 라벨·한 줄 결론·건강식단 한 줄이 쓴다. 기본은 '먼저 하나만' 없이.
  const dietAxis = (key: string, label: string, kind: 'limit' | 'need', verdict: string, ratio: number | null) => ({
    key,
    label,
    kind,
    verdict,
    ratio,
    nutrientNote: null,
    foodNote: null,
    nutrients: [],
  });
  const diet = (summary: Record<string, unknown> = {}, over: Record<string, unknown> = {}) => ({
    from: today,
    to: today,
    days: 30,
    analyzedDays: 20,
    status: 'ok',
    insufficientReason: null,
    profile: { sex: null, ageGroup: '30-49', basis: 'default' },
    dates: [],
    meals: [],
    skipped: [],
    counted: [],
    unknownKcal: [],
    rows: [
      {
        key: 'kcal',
        label: '열량',
        unit: 'kcal',
        group: 'core',
        parent: null,
        intakePerDay: 1123,
        coverage: 1,
        reference: { kind: 'eer', amount: 2500 },
        percent: 45,
        energyShare: null,
        energyRange: null,
        status: null,
        recordGap: false,
        note: null,
        daily: [],
        topFoods: [],
      },
    ],
    notes: [],
    summary: {
      headline: '먹는 양에 비해 짠 편이고, 채소·과일·칼슘 쪽이 모자라요.',
      mealsPerDay: 1.5,
      kcalPerMeal: 757,
      axes: [
        dietAxis('salt', '짠맛', 'limit', 'high', 2.05),
        dietAxis('fat', '기름', 'limit', 'slightly_high', 1.31),
        dietAxis('produce', '채소·과일', 'need', 'low', 0.64),
        dietAxis('calcium', '칼슘', 'need', 'low', 0.59),
        dietAxis('protein', '단백질', 'need', 'ok', 1.92),
      ],
      lowByAmount: [],
      focus: null,
      counts: { meals: 43, soupNoodle: 32, fried: 8, vegSide: 2, fruit: 0, dairy: 0 },
      ...summary,
    },
    ...over,
  });
  // 통계 영양소 조회는 둘이다 — 끝이 오늘이면 최근 30일 식단, 아니면 건강식단 한 줄이 묻는 직전 2주.
  const isDietQuery = (request: Request) => new URL(request.url).searchParams.get('to') === today;

  beforeEach(async () => {
    signIn();
    await setMealDraftPrincipal('u1');
    useMealDraftStore.getState().clear();
    server.use(
      http.get(STATS_NUTRIENTS_URL, () => HttpResponse.json(diet())),
      http.get(STORIES_URL, () => HttpResponse.json({ items: [] })),
      // 오늘 '안 먹음'·평소 시각 — 오늘 칸과 새 기록의 기본 끼니·시각이 쓴다. 기본은 표시 없음.
      http.get(SKIPS_URL, () => HttpResponse.json({ skips: [] })),
      http.get(PRESETS_URL, () => HttpResponse.json({ presets: [] })),
      http.get(ENTRIES_URL, () =>
        HttpResponse.json({
          items: [
            {
              id: 'e1',
              eatenAt: `${today}T03:10:00.000Z`,
              eatenDate: today,
              slot: 'lunch',
              mealType: null,
              placeId: null,
              placeName: null,
              memo: null,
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
                  portion: null,
                  servings: null,
                  portionSource: null,
                  isMain: true,
                  confidence: null,
                  recognitionDishId: null,
                  selectedCandidateRank: null,
                  catalogMatchedBy: 'food_id',
                  catalogMatchScore: 1,
                  source: 'manual',
                  sortOrder: 0,
                  kcal: 450,
                  proteinG: 20,
                  sodiumMg: 1800,
                  nutritionFrom: null,
                  nutritionBasis: 'direct',
                },
              ],
              photos: [],
              recognition: null,
              photoPurgedAt: null,
              createdAt: `${today}T03:10:00.000Z`,
              updatedAt: `${today}T03:10:00.000Z`,
            },
          ],
          nextCursor: null,
        }),
      ),
      http.get(NUTRITION_URL, () =>
        HttpResponse.json({
          from: today,
          to: today,
          days: 14,
          analyzedDays: 9,
          mealCount: 20,
          profile: { sex: null, ageGroup: '30-49', basis: 'default' },
          energy: { intakePerDay: 1446, requirement: 1900, percent: 76 },
          coverage: 1,
          status: 'ok',
          insufficientReason: null,
          nutrients: [
            nutrient({
              key: 'sodium',
              label: '나트륨',
              unit: 'mg',
              intakePerDay: 3343,
              percent: 145,
              status: 'high',
            }),
            nutrient({}),
            nutrient({
              key: 'protein',
              label: '단백질',
              unit: 'g',
              intakePerDay: 70,
              percent: 127,
              status: 'ok',
            }),
          ],
          notMeasured: [],
          notes: [],
        }),
      ),
      http.get(CONTEXT_URL, () =>
        HttpResponse.json({
          entryCount: 20,
          recentFoods: [],
          preference: null,
          latest: {
            id: 'r1',
            targetDate: today,
            targetSlot: 'dinner',
            items: [{ name: '삼치구이', reason: '구이를 2주간 안 드셨어요.', tags: [] }],
            summary: '',
            status: 'done',
            model: null,
            promptVersion: 6,
            notice: null,
            sides: [{ name: '파프리카', nutrients: ['비타민 C'] }],
            feedback: null,
            candidateRatings: [],
            createdAt: `${today}T09:00:00.000Z`,
          },
        }),
      ),
      http.get(CALENDAR_URL, ({ request }) =>
        HttpResponse.json({
          month: new URL(request.url).searchParams.get('month'),
          days: [{ date: today, count: 1, slots: ['lunch'], hasPhoto: false, kcal: 450 }],
        }),
      ),
      http.get(STATS_URL, () =>
        HttpResponse.json({
          streakDays: 3,
          insights: [
            {
              key: 'record_frequency',
              tone: 'info',
              title: '최근 기록 빈도가 늘었어요',
              detail: '최근 7일은 12끼를 기록했어요.',
            },
          ],
        }),
      ),
      http.get(FREQUENT_URL, () =>
        HttpResponse.json({
          items: [
            {
              name: '제육볶음',
              foodId: 'f2',
              dishType: 'stir_fry',
              mainIngredient: 'pork',
              cuisine: 'korean',
              isMain: true,
              portion: null,
              servings: null,
              portionSource: null,
              count: 4,
              lastEatenDate: '2026-11-01',
              from: 'history',
            },
          ],
        }),
      ),
    );
  });
  afterEach(() => useMealDraftStore.getState().clear());

  const renderHome = () =>
    render(
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      >
        <MemoryRouter initialEntries={['/meal']}>
          <Routes>
            <Route path="/meal" element={<MealHomePage />} />
            <Route path="/meal/new" element={<NewEntryProbe />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );

  it('오늘 끼니·열량, 다음 끼니 추천과 곁들임, 영양정보 라벨(다섯 축), 최근 7일, 한 줄 결론, 자주 먹은 음식을 보인다', async () => {
    renderHome();
    expect(screen.getByRole('heading', { level: 1 }).textContent).toMatch(/^\d+월 \d+일 .요일$/);
    expect(await screen.findByText('김치찌개')).toBeInTheDocument();
    expect(screen.getByText('450kcal')).toBeInTheDocument();
    expect(screen.getByRole('progressbar', { name: '하루 필요 열량 대비' })).toHaveAttribute(
      'aria-valuenow',
      '24',
    );

    expect(await screen.findByText('삼치구이')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '저녁 추천' })).toBeInTheDocument();
    expect(screen.getByText(/파프리카\(비타민 C\)/)).toBeInTheDocument();

    // 영양정보 라벨 — 최근 30일 식단의 다섯 축(먹은 양 대비 비율 + 판정 글자). 영양소를 '부족' 순으로 늘어놓지 않는다.
    const label = (await screen.findByRole('heading', { name: '영양정보' })).closest('section')!;
    expect(await within(label).findByText('짠맛')).toBeInTheDocument();
    expect(label).toHaveTextContent('최근 30일 하루 평균1,123 kcal');
    expect([...label.querySelectorAll('.meal-label-row')].map((el) => el.textContent)).toEqual([
      '짠맛205%많음',
      '기름131%조금 많음',
      '채소·과일64%부족',
      '칼슘59%부족',
      '단백질192%충분',
    ]);
    expect(within(label).getByText('많음')).toHaveClass('meal-over');
    expect(within(label).getByText('충분')).toHaveClass('meal-ok');
    expect(within(label).getByText('기록 20일 기준')).toBeInTheDocument();
    expect(within(label).getByText('하루 1.5끼 · 한 끼 757kcal')).toBeInTheDocument();
    expect(within(label).getByRole('link', { name: '통계 자세히' })).toHaveAttribute('href', '/meal/stats');
    // 영양 탭을 최근 30일에 가장 가까운 28일로 연다(기본 14일로 열려 숫자·판정이 달라 보였다).
    expect(within(label).getByRole('link', { name: '영양 자세히' })).toHaveAttribute('href', '/meal/nutrition?days=28');

    // 한 줄 결론 — 통계 한눈에와 같은 문장. 기록 빈도의 주간 비교(예전 '식사 습관')는 보이지 않는다.
    const headline = (await screen.findByRole('heading', { name: '최근 30일 식사' })).closest('section')!;
    expect(within(headline).getByText('먹는 양에 비해 짠 편이고, 채소·과일·칼슘 쪽이 모자라요.')).toBeInTheDocument();
    expect(within(headline).getByRole('link', { name: '통계 보기' })).toHaveAttribute('href', '/meal/stats');
    expect(screen.queryByText('최근 기록 빈도가 늘었어요')).not.toBeInTheDocument();
    expect(screen.getByText('3일')).toBeInTheDocument();
    // 기록이 있으면 시작 안내는 없다.
    expect(screen.queryByRole('heading', { name: '식단 시작하기' })).not.toBeInTheDocument();
    expect(await screen.findByRole('button', { name: '제육볶음' })).toBeInTheDocument();
  });

  it('영양정보 라벨 — 기록이 모자라 판정하지 않은 기간은 까닭만, 정보가 모자란 축은 판단 보류', async () => {
    server.use(
      http.get(STATS_NUTRIENTS_URL, () =>
        HttpResponse.json(
          diet({}, { status: 'insufficient', insufficientReason: '최근 30일 중 두 끼 이상 기록한 날이 2일이에요.' }),
        ),
      ),
    );
    const first = renderHome();
    const label = (await screen.findByRole('heading', { name: '영양정보' })).closest('section')!;
    expect(await within(label).findByText('최근 30일 중 두 끼 이상 기록한 날이 2일이에요.')).toBeInTheDocument();
    expect(label.querySelector('.meal-label-row')).toBeNull();
    // 판정이 없으면 한 줄 결론 자리도 없다.
    expect(screen.queryByRole('heading', { name: '최근 30일 식사' })).not.toBeInTheDocument();
    first.unmount();

    server.use(
      http.get(STATS_NUTRIENTS_URL, () =>
        HttpResponse.json(
          diet({
            axes: [dietAxis('salt', '짠맛', 'limit', 'ok', 0.9), dietAxis('calcium', '칼슘', 'need', 'unknown', null)],
            headline: '먹은 것의 구성이 고른 편이에요.',
            focus: { axis: 'salt', direction: 'reduce', text: '국물을 남기면 가장 크게 줄어요.', nutrients: ['sodium'] },
          }),
        ),
      ),
    );
    renderHome();
    const again = (await screen.findByRole('heading', { name: '영양정보' })).closest('section')!;
    await within(again).findByText('짠맛');
    // 줄일 축을 지킨 것은 '충분'이 아니라 '기준 안'.
    expect([...again.querySelectorAll('.meal-label-row')].map((el) => el.textContent)).toEqual(['짠맛90%기준 안', '칼슘—판단 보류']);
    // 한 줄 결론 아래 먼저 해볼 것 하나.
    const headline = (await screen.findByRole('heading', { name: '최근 30일 식사' })).closest('section')!;
    expect(within(headline).getByText('국물을 남기면 가장 크게 줄어요.')).toBeInTheDocument();
  });

  describe('건강식단 한 줄', () => {
    const storyItem = (over: Record<string, unknown>) => ({
      slug: 'sodium-tomato-pasta',
      status: 'published',
      title: '토마토 스파게티로 나트륨 줄이기',
      summary: '요약',
      topic: { nutrient: 'sodium', direction: 'reduce' },
      publishedAt: '2026-01-05',
      coverUrl: null,
      sceneCount: 13,
      recipeFoodId: null,
      ...over,
    });
    const proteinStory = storyItem({ slug: 'protein-up', title: '단백질 채우는 한 끼', topic: { nutrient: 'protein', direction: 'increase' }, publishedAt: today });
    // 두 주(14일)를 모두 적은 날짜 — ago 일 전에 끝난다. 날마다 값은 평균에서 ±4% 만 출렁인다(달라진 것이 우연이 아니게).
    const twoWeeks = (ago: number) => ({
      dates: Array.from({ length: 14 }, (_, i) => {
        const d = new Date();
        d.setDate(d.getDate() - ago - (13 - i));
        return toLocalDateKey(d);
      }),
      counted: Array.from({ length: 14 }, () => true),
    });
    const steady = (mean: number) => Array.from({ length: 14 }, (_, i) => mean * (i % 2 ? 1.04 : 0.96));
    // 내 판정에 맞는 이야기를 이을 때만 직전 2주를 묻는다 — 기본은 기록이 모자라 견줄 수 없는 응답.
    const previous = (rows: unknown[], status = 'ok') => ({ status, days: 14, analyzedDays: 14, ...twoWeeks(14), rows });
    const asked: string[] = [];
    // 직전 2주 응답만 갈아 끼운다 — 최근 30일 식단 조회(끝이 오늘)는 기본 응답 그대로.
    const withPrevious = (
      respond: () => Record<string, unknown>,
      dietResponse: () => Record<string, unknown> = () => diet(),
    ) =>
      http.get(STATS_NUTRIENTS_URL, ({ request }) => {
        if (isDietQuery(request)) return HttpResponse.json(dietResponse());
        asked.push(new URL(request.url).search);
        return HttpResponse.json(respond());
      });
    beforeEach(() => {
      asked.length = 0;
      server.use(withPrevious(() => previous([], 'insufficient')));
    });

    it('이야기가 없으면 자리도 없다', async () => {
      renderHome();
      expect(await screen.findByRole('heading', { name: '영양정보' })).toBeInTheDocument();
      expect(screen.queryByRole('region', { name: '건강식단' })).not.toBeInTheDocument();
    });

    it('내 14일 판정에 맞는 이야기를 먼저 — 나트륨이 많음이면 더 새 이야기가 있어도 나트륨 줄이기, 모두 보기는 식단 안 목록으로', async () => {
      // 서버 차례는 새 것 먼저(단백질 이야기가 더 새 것) — 단백질은 충분이라 맞지 않는다.
      server.use(http.get(STORIES_URL, () => HttpResponse.json({ items: [proteinStory, storyItem({})] })));
      renderHome();
      const line = await screen.findByRole('region', { name: '건강식단' });
      const main = await within(line).findByRole('link', { name: /토마토 스파게티로 나트륨 줄이기/ });
      expect(main).toHaveAttribute('href', '/meal/stories/sodium-tomato-pasta');
      expect(main).toHaveTextContent('건강식단 · 나트륨 많음');
      expect(within(line).getByRole('link', { name: '모두 보기' })).toHaveAttribute('href', '/meal/stories');
    });

    it('내 판정에 맞는 이야기가 여럿이면 첫째를 보이고 나머지는 몇 편인지 알려 목록으로 잇는다', async () => {
      // 나트륨 많음 + 칼슘 부족(기본 응답) — 판정 차례는 많음이 먼저다. 단백질 이야기는 맞지 않아 세지 않는다.
      const calciumStory = storyItem({ slug: 'calcium-up', title: '칼슘 채우는 한 끼', topic: { nutrient: 'calcium', direction: 'increase' } });
      server.use(http.get(STORIES_URL, () => HttpResponse.json({ items: [calciumStory, proteinStory, storyItem({})] })));
      renderHome();
      const line = await screen.findByRole('region', { name: '건강식단' });
      const main = await within(line).findByRole('link', { name: /토마토 스파게티로 나트륨 줄이기/ });
      expect(main).toHaveTextContent('건강식단 · 나트륨 많음');
      expect(within(line).getByRole('link', { name: '맞는 이야기 1편 더' })).toHaveAttribute('href', '/meal/stories');
      expect(within(line).queryByRole('link', { name: '모두 보기' })).not.toBeInTheDocument();
    });

    it('맞는 이야기가 없으면 가장 새 이야기 — 게시 30일 안이면 새 이야기', async () => {
      server.use(http.get(STORIES_URL, () => HttpResponse.json({ items: [proteinStory] })));
      renderHome();
      const line = await screen.findByRole('region', { name: '건강식단' });
      const main = within(line).getByRole('link', { name: /단백질 채우는 한 끼/ });
      expect(main).toHaveAttribute('href', '/meal/stories/protein-up');
      expect(main).toHaveTextContent('건강식단 새 이야기');
      expect(within(line).queryByText(/초안/)).not.toBeInTheDocument();
      // 이을 판정이 없으면 직전 2주도 묻지 않는다(홈이 늘 부르는 요청을 늘리지 않는다).
      expect(asked).toEqual([]);
    });

    it('내 판정에 맞는 이야기에는 그 영양소가 직전 2주보다 얼마나 달라졌는지도 — 날마다의 출렁임보다 크게 달라졌고 직전 기간도 판정이 나왔고 기록량이 비슷할 때만', async () => {
      const sodium = (intakePerDay: number, daily = steady(intakePerDay)) => ({
        key: 'sodium',
        unit: 'mg',
        intakePerDay,
        coverage: 1,
        status: 'high',
        recordGap: false,
        daily,
      });
      const prevSodium = sodium(2800);
      const prevKcal = (intakePerDay: number) => ({
        key: 'kcal',
        unit: 'kcal',
        intakePerDay,
        coverage: 1,
        status: null,
        recordGap: false,
        daily: steady(intakePerDay),
      });
      // 최근 2주의 날마다 값은 최근 30일 식단 응답에서 꺼낸다(점검에는 없다).
      const recent = (daily = steady(3343)) => () => diet({}, { ...twoWeeks(0), rows: [sodium(3343, daily)] });
      server.use(
        http.get(STORIES_URL, () => HttpResponse.json({ items: [storyItem({})] })),
        // 지금 3,343mg(많음)·하루 1,446kcal — 직전 2주는 2,800mg·1,500kcal(기록량이 비슷하다).
        withPrevious(() => previous([prevKcal(1500), prevSodium]), recent()),
      );
      const first = renderHome();
      const line = await screen.findByRole('region', { name: '건강식단' });
      expect(await within(line).findByText('직전 2주보다 하루 543mg(19%) 늘었어요')).toBeInTheDocument();
      first.unmount();
      // 직전 2주에 기록이 모자라면 견주지 않는다.
      server.use(withPrevious(() => previous([prevKcal(1500), prevSodium], 'insufficient'), recent()));
      const second = renderHome();
      const again = await screen.findByRole('region', { name: '건강식단' });
      await within(again).findByRole('link', { name: /토마토 스파게티로 나트륨 줄이기/ });
      expect(within(again).queryByText(/직전 2주보다/)).not.toBeInTheDocument();
      second.unmount();
      // 기록량이 다르면(직전 2주의 하루 열량이 훨씬 적다 — 덜 적었다) 견주지 않는다.
      const got = vi.fn();
      server.use(
        withPrevious(() => {
          got();
          return previous([prevKcal(1000), prevSodium]);
        }, recent()),
      );
      const third = renderHome();
      const less = await screen.findByRole('region', { name: '건강식단' });
      await within(less).findByRole('link', { name: /토마토 스파게티로 나트륨 줄이기/ });
      await vi.waitFor(() => expect(got).toHaveBeenCalled());
      expect(within(less).queryByText(/직전 2주보다/)).not.toBeInTheDocument();
      third.unmount();
      // 날마다 크게 출렁이면(하루는 6,500mg, 하루는 186mg) 평균이 19% 달라도 우연과 가릴 수 없다.
      got.mockClear();
      server.use(
        withPrevious(() => {
          got();
          return previous([prevKcal(1500), prevSodium]);
        }, recent(Array.from({ length: 14 }, (_, i) => (i % 2 ? 6500 : 186)))),
      );
      renderHome();
      const wild = await screen.findByRole('region', { name: '건강식단' });
      await within(wild).findByRole('link', { name: /토마토 스파게티로 나트륨 줄이기/ });
      await vi.waitFor(() => expect(got).toHaveBeenCalled());
      expect(within(wild).queryByText(/직전 2주보다/)).not.toBeInTheDocument();
    });

    it("최근 30일 식단의 '먼저 하나만'이 이야기를 먼저 고른다 — 14일 줄의 판정이 기준 안이어도 먹은 양에 비해 짠 식단이면 나트륨 줄이기", async () => {
      const calciumStory = storyItem({ slug: 'calcium-up', title: '칼슘 채우는 한 끼', topic: { nutrient: 'calcium', direction: 'increase' } });
      const focus = { axis: 'salt', direction: 'reduce', text: '국물을 남기면 가장 크게 줄어요.', nutrients: ['sodium'] };
      server.use(
        // 최근 14일 — 나트륨은 하루 양으로는 기준 안(줄의 판정으로는 나트륨 이야기가 안 이어진다), 칼슘은 부족.
        http.get(NUTRITION_URL, () =>
          HttpResponse.json({
            from: today,
            to: today,
            days: 14,
            analyzedDays: 9,
            mealCount: 14,
            profile: { sex: null, ageGroup: '30-49', basis: 'default' },
            energy: { intakePerDay: 1200, requirement: 2500, percent: 48 },
            coverage: 1,
            status: 'ok',
            insufficientReason: null,
            nutrients: [
              nutrient({
                key: 'sodium',
                label: '나트륨',
                unit: 'mg',
                intakePerDay: 2000,
                percent: 87,
                status: 'ok',
                reference: { kind: 'cdrr', amount: 2300, ear: null },
              }),
              nutrient({}),
            ],
            notMeasured: [],
            notes: [],
          }),
        ),
        // 서버 차례는 칼슘 이야기가 먼저 — 그래도 '먼저 하나만'(짠맛)의 이야기가 이 줄에 온다.
        http.get(STORIES_URL, () => HttpResponse.json({ items: [calciumStory, storyItem({})] })),
        withPrevious(
          () => previous([], 'insufficient'),
          () => diet({ focus }),
        ),
      );
      renderHome();
      const line = await screen.findByRole('region', { name: '건강식단' });
      const main = await within(line).findByRole('link', { name: /토마토 스파게티로 나트륨 줄이기/ });
      expect(main).toHaveAttribute('href', '/meal/stories/sodium-tomato-pasta');
      // 왜 이 이야기인지는 축의 판정으로 — 줄의 '나트륨 기준 안'이 아니라 '짠맛 많음'.
      expect(main).toHaveTextContent('건강식단 · 짠맛 많음');
      // 14일 줄의 판정에 맞는 칼슘 이야기는 그다음.
      expect(within(line).getByRole('link', { name: '맞는 이야기 1편 더' })).toHaveAttribute('href', '/meal/stories');
    });

    it('초안뿐이어도(관리자에게만 온다) 들어가는 길이 있다 — 받은 대로 보이고 초안이라고 표시한다', async () => {
      // 메뉴 항목이 없어 홈의 이 줄이 유일한 입구다 — 게시 전 첫 편(초안)에서 이 줄이 안 떠 들어갈 길이 없었다.
      server.use(http.get(STORIES_URL, () => HttpResponse.json({ items: [storyItem({ status: 'draft', publishedAt: today })] })));
      renderHome();
      const line = await screen.findByRole('region', { name: '건강식단' });
      const main = await within(line).findByRole('link', { name: /토마토 스파게티로 나트륨 줄이기/ });
      expect(main).toHaveAttribute('href', '/meal/stories/sodium-tomato-pasta');
      expect(main).toHaveTextContent('건강식단 · 나트륨 많음 · 초안');
      expect(within(line).getByRole('link', { name: '모두 보기' })).toHaveAttribute('href', '/meal/stories');
    });

    it('오래된 이야기뿐이어도 자리는 남는다(예전엔 게시 30일이 지나면 사라졌다)', async () => {
      server.use(http.get(STORIES_URL, () => HttpResponse.json({ items: [storyItem({ slug: 'old', title: '오래된 칼륨 이야기', topic: { nutrient: 'potassium', direction: 'increase' } })] })));
      renderHome();
      const line = await screen.findByRole('region', { name: '건강식단' });
      const main = within(line).getByRole('link', { name: /오래된 칼륨 이야기/ });
      expect(main).toHaveTextContent(/^건강식단오래된 칼륨 이야기/);
      expect(main).not.toHaveTextContent('새 이야기');
    });
  });

  it('최근 기록이 없으면 시작 안내 — 첫 기록·성별·출생연도(넣었으면 표시만)·추천', async () => {
    server.use(
      http.get(CONTEXT_URL, () =>
        HttpResponse.json({
          entryCount: 0,
          recentFoods: [],
          preference: { sex: 'female', birthYear: 1990 },
          latest: null,
        }),
      ),
    );
    renderHome();
    const guide = (await screen.findByRole('heading', { name: '식단 시작하기' })).closest('section')!;
    expect(within(guide).getAllByRole('listitem')).toHaveLength(3);
    expect(within(guide).getByText('넣었어요')).toBeInTheDocument();
    expect(within(guide).queryByRole('link', { name: '설정' })).not.toBeInTheDocument();
    expect(within(guide).getByRole('link', { name: '추천' })).toHaveAttribute('href', '/meal/recommend');
    fireEvent.click(within(guide).getByRole('button', { name: '기록하기' }));
    expect(await screen.findByText('새 기록 화면')).toBeInTheDocument();
  });

  it('빈 끼니 칸을 누르면 그 끼니로 새 기록을 시작한다', async () => {
    renderHome();
    await screen.findByText('김치찌개');
    const dinner = screen.getByText('저녁', { selector: '.meal-slot-label' }).closest('button')!;
    fireEvent.click(dinner);
    expect(await screen.findByText('새 기록 화면')).toBeInTheDocument();
    // 이어 쓸 것이 없어 새로 — 입력 화면이 저녁(그 끼니의 평소 시각)으로 연다.
    expect(handoff()).toMatchObject({ ask: { slot: 'dinner' }, opening: 'fresh' });
  });

  it('자주 먹은 음식을 누르면 그 음식을 넣은 새 기록을 시작한다', async () => {
    renderHome();
    fireEvent.click(await screen.findByRole('button', { name: '제육볶음' }));
    expect(await screen.findByText('새 기록 화면')).toBeInTheDocument();
    expect(handoff()).toMatchObject({ ask: { quick: { name: '제육볶음' } }, opening: 'fresh' });
  });

  // 2026-12-26 — 예전엔 끼니 칸이 쓰다 둔 기록의 끼니를 말없이 바꾸고(이어 쓰기 알림도 안 떴다), 자주 먹은 음식은 말없이 얹었다.
  it('쓰다 둔 새 기록이 있으면 끼니 칸은 그 기록을 바꾸지 않고(입력 화면이 알린다), 자주 먹은 음식은 그 위에 얹는다', async () => {
    useMealDraftStore.getState().start({ eatenAt: '2026-11-01T03:00:00.000Z', eatenDate: '2026-11-01', slot: 'lunch' });
    useMealDraftStore.getState().addItem({ ...emptyMealItem(), name: '비빔밥' });
    const first = renderHome();
    await screen.findByText('김치찌개');
    fireEvent.click(screen.getByText('저녁', { selector: '.meal-slot-label' }).closest('button')!);
    expect(await screen.findByText('새 기록 화면')).toBeInTheDocument();
    expect(handoff()).toMatchObject({ ask: { slot: 'dinner' }, opening: 'leftover' });
    const draft = useMealDraftStore.getState();
    expect([draft.slot, draft.eatenDate, draft.items.map((i) => i.name)]).toEqual(['lunch', '2026-11-01', ['비빔밥']]);
    first.unmount();

    renderHome();
    fireEvent.click(await screen.findByRole('button', { name: '제육볶음' }));
    expect(await screen.findByText('새 기록 화면')).toBeInTheDocument();
    expect(handoff()).toMatchObject({ opening: 'added', sessionId: useMealDraftStore.getState().draftSessionId });
    expect(useMealDraftStore.getState().items.map((i) => i.name)).toEqual(['비빔밥', '제육볶음']);
    expect(useMealDraftStore.getState().slot).toBe('lunch');
  });

  // 2026-12-26 — 웹 홈은 오늘 '안 먹음'을 무시했다(앱은 반영).
  describe("오늘 칸의 '안 먹음'", () => {
    const todayTiles = () => screen.getByRole('region', { name: '오늘 먹은 것' });
    // 오늘 그 시각 — '안 먹음'은 그 끼니의 평소 시각이 지난 칸에만 있어 시계를 정해 둔다(날짜는 오늘 그대로).
    const todayAt = (h: number, m = 0) => {
      const d = new Date();
      d.setHours(h, m, 0, 0);
      return d;
    };
    // 기본은 밤 9시 — 아침·점심·저녁의 평소 시각(일반값)이 모두 지났다.
    beforeEach(() => {
      vi.useFakeTimers({ toFake: ['Date'], now: todayAt(21) });
    });
    afterEach(() => {
      vi.useRealTimers();
    });
    const withTodaySkips = (initial: { date: string; slot: string }[]) => {
      let skips = [...initial];
      const calls: string[] = [];
      server.use(
        http.get(SKIPS_URL, () => HttpResponse.json({ skips })),
        http.put(SKIPS_URL, async ({ request }) => {
          const body = (await request.json()) as { date: string; slot: string };
          calls.push(`PUT ${body.date} ${body.slot}`);
          skips = [...skips, body];
          return HttpResponse.json(body);
        }),
        http.delete(SKIPS_URL, ({ request }) => {
          const q = new URL(request.url).searchParams;
          calls.push(`DELETE ${q.get('date')} ${q.get('slot')}`);
          skips = skips.filter((s) => !(s.date === q.get('date') && s.slot === q.get('slot')));
          return new HttpResponse(null, { status: 204 });
        }),
      );
      return calls;
    };

    it("표시한 끼니는 칸에 '안 먹음 · 취소', 빈 아침·점심·저녁 칸은 '안 먹음'으로 표시할 수 있다(간식 칸은 아니다)", async () => {
      const calls = withTodaySkips([{ date: today, slot: 'breakfast' }]);
      renderHome();
      await screen.findByText('김치찌개');
      const tiles = todayTiles();
      const undo = await within(tiles).findByRole('button', { name: '아침 안 먹음 취소' });
      expect(undo.closest('.meal-slot')).toHaveTextContent('아침안 먹음취소');
      // 기록이 있는 점심·표시한 아침에는 '안 먹음' 단추가 없고, 간식 칸은 표시하지 않는다.
      expect(within(tiles).queryByRole('button', { name: '점심 안 먹음' })).not.toBeInTheDocument();
      expect(within(tiles).queryByRole('button', { name: '아침 안 먹음' })).not.toBeInTheDocument();
      expect(within(tiles).queryByRole('button', { name: '간식 안 먹음' })).not.toBeInTheDocument();

      fireEvent.click(within(tiles).getByRole('button', { name: '저녁 안 먹음' }));
      expect(await within(tiles).findByRole('button', { name: '저녁 안 먹음 취소' })).toBeInTheDocument();
      fireEvent.click(within(tiles).getByRole('button', { name: '아침 안 먹음 취소' }));
      expect(await within(tiles).findByRole('button', { name: '아침 안 먹음' })).toBeInTheDocument();
      expect(calls).toEqual([`PUT ${today} dinner`, `DELETE ${today} breakfast`]);
    });

    it('다른 날의 표시는 오늘 칸에 보이지 않고, 빈 칸을 누르면 그 끼니로 새 기록', async () => {
      withTodaySkips([{ date: '2026-01-01', slot: 'dinner' }]);
      renderHome();
      await screen.findByText('김치찌개');
      const tiles = todayTiles();
      expect(await within(tiles).findByRole('button', { name: '저녁 안 먹음' })).toBeInTheDocument();
      fireEvent.click(within(tiles).getByText('아침', { selector: '.meal-slot-label' }).closest('button')!);
      await waitFor(() => expect(handoff()).toMatchObject({ ask: { slot: 'breakfast' } }));
    });

    // 2026-12-26 — 아침 9시에도 저녁 칸에 '안 먹음'이 있었다(앞으로 먹을 끼니를 안 먹었다고 표시할 수 있었다).
    it("아직 오지 않은 끼니에는 '안 먹음'을 두지 않는다 — 평소 시각(내 것, 없으면 일반값)이 되면 보이고, 표시한 칸의 취소는 시각과 상관없다", async () => {
      // 아침 9시, 오늘 적은 기록 없음 — 아침(08:00)은 지났고 점심(12:30)은 아직이다. 저녁은 미리 표시해 뒀다.
      vi.setSystemTime(todayAt(9));
      withTodaySkips([{ date: today, slot: 'dinner' }]);
      server.use(http.get(ENTRIES_URL, () => HttpResponse.json({ items: [], nextCursor: null })));
      const morning = renderHome();
      const tiles = todayTiles();
      expect(await within(tiles).findByRole('button', { name: '아침 안 먹음' })).toBeInTheDocument();
      expect(within(tiles).queryByRole('button', { name: '점심 안 먹음' })).not.toBeInTheDocument();
      // 아직 오지 않은 점심 칸도 기록하기는 그대로다.
      expect(within(tiles).getByText('점심', { selector: '.meal-slot-label' }).closest('button')).toHaveTextContent('기록하기');
      expect(within(tiles).getByRole('button', { name: '저녁 안 먹음 취소' })).toBeInTheDocument();
      morning.unmount();

      // 저녁 7시 정각 — 일반값(19:00)과 같으면 지난 것이다.
      vi.setSystemTime(todayAt(19));
      withTodaySkips([]);
      const evening = renderHome();
      expect(await within(todayTiles()).findByRole('button', { name: '저녁 안 먹음' })).toBeInTheDocument();
      evening.unmount();

      // 내 평소 저녁이 19:30 이면 7시 정각은 아직이다 — 평소 시각을 받기 전에는 일반값으로 먼저 띄우지도 않는다.
      let releasePresets: () => void = () => undefined;
      const presetsGate = new Promise<void>((resolve) => {
        releasePresets = resolve;
      });
      server.use(
        http.get(PRESETS_URL, async () => {
          await presetsGate;
          return HttpResponse.json({ presets: [{ slot: 'dinner', time: '19:30', fromRecords: true, sampleCount: 9 }] });
        }),
      );
      renderHome();
      // 다른 조회(추천)는 왔는데 평소 시각은 아직 — 지난 아침 칸에도 '안 먹음'을 띄우지 않는다.
      await screen.findByRole('heading', { name: '저녁 추천' });
      expect(within(todayTiles()).queryByRole('button', { name: '아침 안 먹음' })).not.toBeInTheDocument();
      releasePresets();
      expect(await within(todayTiles()).findByRole('button', { name: '아침 안 먹음' })).toBeInTheDocument();
      expect(within(todayTiles()).queryByRole('button', { name: '저녁 안 먹음' })).not.toBeInTheDocument();
    });
  });

  // 어제가 한 끼만 적혀 영양 평균에서 빠지면 빈 끼니를 묻는다(달력의 끼니 칸으로 알아낸다).
  const yesterday = (() => {
    const d = new Date();
    d.setDate(d.getDate() - 1);
    return toLocalDateKey(d);
  })();
  const withYesterdayLunch = (handlers: Parameters<typeof server.use> = []) =>
    server.use(
      http.get(CALENDAR_URL, ({ request }) =>
        HttpResponse.json({
          month: new URL(request.url).searchParams.get('month'),
          days: [
            { date: yesterday, count: 1, slots: ['lunch'], hasPhoto: false, kcal: 600 },
            { date: today, count: 1, slots: ['lunch'], hasPhoto: false, kcal: 450 },
          ],
        }),
      ),
      ...handlers,
    );

  it("어제가 한 끼만 적혀 있으면 빈 끼니마다 기록하기·안 먹음 — 기록하기는 어제 그 끼니로 시작한다", async () => {
    withYesterdayLunch([http.get(SKIPS_URL, () => HttpResponse.json({ skips: [] }))]);
    renderHome();
    const nudge = await screen.findByRole('region', { name: '어제 빈 끼니' });
    expect(nudge).toHaveTextContent('어제는 점심만 적혀 있어 영양 평균에서 빠져요.');
    const rows = within(nudge).getAllByRole('listitem').map((li) => li.textContent);
    expect(rows).toEqual(['아침기록하기안 먹음', '저녁기록하기안 먹음']);
    // 한 끼만 적힌 날이 어제 하루뿐이면 '한 번에 정리' 줄은 띄우지 않는다(위 묻기로 충분).
    expect(screen.queryByRole('link', { name: '한 번에 정리' })).not.toBeInTheDocument();
    fireEvent.click(within(within(nudge).getAllByRole('listitem')[1]!).getByRole('button', { name: '기록하기' }));
    expect(await screen.findByText('새 기록 화면')).toBeInTheDocument();
    // 입력 화면이 어제 저녁(그 끼니의 평소 시각)으로 연다.
    expect(handoff()).toMatchObject({ ask: { slot: 'dinner', date: yesterday }, opening: 'fresh' });
  });

  it('지난 2주에 한 끼만 적혀 평균에서 빠진 날이 둘 이상이면 영양 탭 정리(펼친 채)로 가는 한 줄을 띄운다', async () => {
    const daysAgo = (n: number) => {
      const d = new Date();
      d.setDate(d.getDate() - n);
      return toLocalDateKey(d);
    };
    server.use(
      http.get(CALENDAR_URL, ({ request }) =>
        HttpResponse.json({
          month: new URL(request.url).searchParams.get('month'),
          days: [
            { date: daysAgo(2), count: 1, slots: ['lunch'], hasPhoto: false, kcal: 600 },
            { date: daysAgo(4), count: 1, slots: ['dinner'], hasPhoto: false, kcal: 700 },
            { date: daysAgo(9), count: 1, slots: ['lunch'], hasPhoto: false, kcal: 500 },
            { date: today, count: 1, slots: ['lunch'], hasPhoto: false, kcal: 450 },
          ],
        }),
      ),
      // 9일 전은 남은 끼니가 모두 '안 먹음'이라 이미 평균에 든다.
      http.get(SKIPS_URL, () =>
        HttpResponse.json({
          skips: [
            { date: daysAgo(9), slot: 'breakfast' },
            { date: daysAgo(9), slot: 'dinner' },
          ],
        }),
      ),
    );
    renderHome();
    const link = await screen.findByRole('link', { name: '한 번에 정리' });
    expect(link).toHaveAttribute('href', '/meal/nutrition?skips=open');
    expect(link.closest('p')).toHaveTextContent('지난 2주에 한 끼만 적혀 영양 평균에서 빠진 날이 2일 있어요.');
  });

  it('안 먹음은 하나만 눌러선 평균에 들지 않아 남은 끼니를 계속 묻고, 다 채우면 알린 뒤 취소할 수 있게 남긴다', async () => {
    let skips: { date: string; slot: string }[] = [];
    const calls: string[] = [];
    withYesterdayLunch([
      http.get(SKIPS_URL, () => HttpResponse.json({ skips })),
      http.put(SKIPS_URL, async ({ request }) => {
        const body = (await request.json()) as { date: string; slot: string };
        calls.push(`PUT ${body.date} ${body.slot}`);
        skips = [...skips, body];
        return HttpResponse.json(body);
      }),
      http.delete(SKIPS_URL, ({ request }) => {
        const q = new URL(request.url).searchParams;
        calls.push(`DELETE ${q.get('date')} ${q.get('slot')}`);
        skips = skips.filter((s) => !(s.date === q.get('date') && s.slot === q.get('slot')));
        return new HttpResponse(null, { status: 204 });
      }),
    ]);
    renderHome();
    const nudge = await screen.findByRole('region', { name: '어제 빈 끼니' });
    const rowsOf = () => within(nudge).getAllByRole('listitem').map((li) => li.textContent);
    // 저녁만 표시 — 아침을 몰라 아직 빠진다.
    fireEvent.click(within(within(nudge).getAllByRole('listitem')[1]!).getByRole('button', { name: '안 먹음' }));
    expect(await within(nudge).findByRole('button', { name: '저녁 안 먹음 취소' })).toBeInTheDocument();
    expect(nudge).toHaveTextContent('어제는 점심만 적혀 있어 영양 평균에서 빠져요.');
    expect(rowsOf()).toEqual(['아침기록하기안 먹음', '저녁안 먹음취소']);
    // 아침까지 표시하면 평균에 든다 — 알리고, 고칠 수 있게 표시를 남긴다.
    fireEvent.click(within(within(nudge).getAllByRole('listitem')[0]!).getByRole('button', { name: '안 먹음' }));
    expect(await within(nudge).findByText('어제도 영양 평균에 들어가요.')).toBeInTheDocument();
    expect(rowsOf()).toEqual(['아침안 먹음취소', '저녁안 먹음취소']);
    expect(calls).toEqual([`PUT ${yesterday} dinner`, `PUT ${yesterday} breakfast`]);
    // 하나를 취소하면 다시 묻는다.
    fireEvent.click(within(nudge).getByRole('button', { name: '저녁 안 먹음 취소' }));
    expect(await within(nudge).findByText('어제는 점심만 적혀 있어 영양 평균에서 빠져요.')).toBeInTheDocument();
    expect(rowsOf()).toEqual(['아침안 먹음취소', '저녁기록하기안 먹음']);
    expect(calls).toEqual([`PUT ${yesterday} dinner`, `PUT ${yesterday} breakfast`, `DELETE ${yesterday} dinner`]);
  });

  it('남은 끼니가 둘 이상이면 [남은 끼니 모두 안 먹음] 한 번으로 다 채워 평균에 넣는다', async () => {
    let skips: { date: string; slot: string }[] = [];
    const posted: unknown[] = [];
    withYesterdayLunch([
      http.get(SKIPS_URL, () => HttpResponse.json({ skips })),
      http.post(SKIPS_BATCH_URL, async ({ request }) => {
        const body = (await request.json()) as { set?: { date: string; slot: string }[] };
        posted.push(body);
        skips = [...skips, ...(body.set ?? [])];
        return HttpResponse.json({ added: body.set ?? [], cleared: 0 });
      }),
    ]);
    renderHome();
    const nudge = await screen.findByRole('region', { name: '어제 빈 끼니' });
    fireEvent.click(within(nudge).getByRole('button', { name: '남은 끼니 모두 안 먹음' }));
    expect(await within(nudge).findByText('어제도 영양 평균에 들어가요.')).toBeInTheDocument();
    expect(posted).toEqual([
      {
        set: [
          { date: yesterday, slot: 'breakfast' },
          { date: yesterday, slot: 'dinner' },
        ],
      },
    ]);
    expect(within(nudge).getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      '아침안 먹음취소',
      '저녁안 먹음취소',
    ]);
    // 다 채운 뒤엔 '모두' 단추가 없다.
    expect(within(nudge).queryByRole('button', { name: '남은 끼니 모두 안 먹음' })).not.toBeInTheDocument();
  });

  it('어제 표시해 둔 끼니가 하나뿐이면 다시 열어도 남은 끼니를 묻는다', async () => {
    withYesterdayLunch([http.get(SKIPS_URL, () => HttpResponse.json({ skips: [{ date: yesterday, slot: 'breakfast' }] }))]);
    renderHome();
    const nudge = await screen.findByRole('region', { name: '어제 빈 끼니' });
    expect(within(nudge).getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      '아침안 먹음취소',
      '저녁기록하기안 먹음',
    ]);
  });
});

describe('MealShell — 셸', () => {
  beforeEach(signIn);

  const renderShell = (path: string) =>
    render(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route element={<MealShell />}>
              <Route
                path="/meal/records"
                element={<MealPageHeader title="기록" group="records" />}
              />
              <Route path="/meal/new" element={<p>입력</p>} />
            </Route>
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );

  it('구역 화면엔 하단 탭(기록 탭은 목록·달력에서 켜짐)과 휴대폰 묶음 전환을, 입력 화면엔 하단 탭을 두지 않는다', () => {
    renderShell('/meal/records');
    const navs = screen.getAllByRole('navigation', { name: '식단' });
    expect(navs).toHaveLength(2); // 사이드 메뉴 + 하단 탭
    const tabbar = navs[1]!;
    expect(within(tabbar).getByRole('link', { name: '기록' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    expect(within(tabbar).getByRole('link', { name: '기록하기' })).toHaveAttribute(
      'href',
      '/meal/new',
    );
    const sub = screen.getByRole('navigation', { name: '기록 보기' });
    expect(within(sub).getByRole('link', { name: '달력' })).toHaveAttribute(
      'href',
      '/meal/calendar',
    );
  });

  it('입력 화면에서는 하단 탭을 숨긴다', () => {
    renderShell('/meal/new');
    expect(screen.getByText('입력')).toBeInTheDocument();
    expect(screen.getAllByRole('navigation', { name: '식단' })).toHaveLength(1);
  });
});
