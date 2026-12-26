import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
  type InfiniteData,
  type QueryClient,
} from '@tanstack/react-query';
import type {
  CrawlLogLevelType,
  PublicVisitorReviewType,
  RestaurantDetailType,
  RestaurantListQueryType,
  RestaurantListResultType,
  RestaurantPublicListQueryType,
  RestaurantPublicListResultType,
  RestaurantPublicReviewsResultType,
  RestaurantPublicSmartPickInputType,
  RestaurantPublicReviewSentimentType,
  RestaurantPublicReviewSortType,
  RestaurantRankingQueryType,
  RestaurantSourceSummaryType,
  RestaurantSummaryLogEventType,
  RestaurantSummaryProgressType,
  RestaurantSummaryReviewEventType,
  RestaurantSummarySnapshotEventType,
} from '@repo/api-contract';
import { recomputeCanonicalAggregates } from '@repo/api-contract';
import { ApiError } from '../api/client.js';
import { restaurantApi } from '../api/restaurant.api.js';
import { summarySseManager } from './summarySseManager.js';
import { useResummarizeStore, type ResummarizeInFlight } from '../stores/resummarizeStore.js';

const isNotFound = (e: unknown): boolean => e instanceof ApiError && e.statusCode === 404;

// SSE summary snapshot 이 도착했을 때 어드민 list (`['restaurant', 'list']`)
// 와 공개 list (`['restaurant', 'public', 'list', ...]`) 양쪽 캐시의 해당 행을
// 갱신한다. 공개 list 의 queryKey 는 URL 파라미터마다 달라 여러 인스턴스가
// 동시에 살아 있을 수 있어 setQueriesData 로 prefix 매칭.
//
// 두 list 의 갱신 전략이 다르다:
//   - 어드민 list: 행마다 sources[] 분리 카운트가 있으므로 한 source 만 새 값
//     으로 교체하고 recomputeCanonicalAggregates 로 합산 재계산. prev 불필요.
//   - 공개 list: 행은 placeId 키 1개에 두 출처의 합산 카운트만 들고 있다 (서버
//     머지 결과). 한 source 의 새 값으로 통째 덮어쓰면 다른 source 의 카운트가
//     0 으로 빠지므로, prev snapshot 과 비교해 변경된 source 의 delta 만 합산
//     행에 가감한다. 첫 catch-up snapshot 은 prev=null → delta=0 → 덮어쓰지 않음.
const patchSummaryInListCaches = (
  qc: QueryClient,
  snap: RestaurantSummarySnapshotEventType,
  prev: RestaurantSummarySnapshotEventType | null,
): void => {
  // 어드민 list 가 페이징되면서 queryKey 가 ['restaurant','list', page, pageSize,
  // sort] 처럼 가변이라 prefix 매칭(setQueriesData)으로 모든 페이지 캐시를 갱신.
  qc.setQueriesData<RestaurantListResultType | undefined>(
    { queryKey: ['restaurant', 'list'] },
    (prevCache) => {
      if (!prevCache) return prevCache;
      const items = prevCache.items.map((item) => {
        if (item.canonicalId !== snap.canonicalId) return item;
        const idx = item.sources.findIndex((s) => s.restaurantId === snap.restaurantId);
        if (idx === -1) return item;
        const updatedSource: RestaurantSourceSummaryType = {
          ...item.sources[idx]!,
          totalReviews: snap.totalReviews,
          summaryPending: snap.pending,
          summaryRunning: snap.running,
          summaryDone: snap.done,
          summaryFailed: snap.failed,
        };
        const sources = item.sources.map((s, i) => (i === idx ? updatedSource : s));
        return { ...item, sources, ...recomputeCanonicalAggregates(sources) };
      });
      return { ...prevCache, items };
    },
  );
  // 공개 list 는 placeId 가 key — DC source 이벤트(placeId=null)는 공개 list
  // 행에 직접 매칭 안 됨. 단 그런 이벤트도 합산 카운트의 변경분(예: DC 쪽 done
  // +1)을 같은 canonical 의 Naver placeId 행에 반영해야 라이브가 정확.
  const targetPlaceId = snap.placeId ?? prev?.placeId ?? null;
  // prev/snap 모두 placeId 가 없으면 어느 행에 적용할지 알 수 없음 — skip.
  // (DC source 의 첫 catch-up 이 이 케이스. 다음 이벤트부터는 prev 가 채워져
  // 정상 delta 적용.)
  const dTotal = snap.totalReviews - (prev?.totalReviews ?? snap.totalReviews);
  const dPending = snap.pending - (prev?.pending ?? snap.pending);
  const dRunning = snap.running - (prev?.running ?? snap.running);
  const dDone = snap.done - (prev?.done ?? snap.done);
  const dFailed = snap.failed - (prev?.failed ?? snap.failed);
  const allZero = dTotal === 0 && dPending === 0 && dRunning === 0 && dDone === 0 && dFailed === 0;
  if (allZero) return;
  // delta 적용은 같은 canonical 의 어떤 placeId 행에 해야 한다. 공개 list 는
  // Naver placeId 만 노출하므로 그 placeId 를 알아야 함. snap.placeId 가 있으면
  // 그것을, 없으면 prev.placeId (DC 이벤트는 placeId=null 이지만 prev 는 같은
  // canonical 의 같은 source 라 둘 다 null 일 수밖에 없음). 그래서 DC 이벤트로
  // 공개 list 를 갱신하려면 canonicalId → placeId 역매핑이 필요하지만 — 본
  // hook 시점에는 알 수 없으므로 우선 patch 안 함 (재진입/staleTime 만료 시
  // 정상 fetch 로 합산값 갱신). Naver 이벤트만 안전하게 라이브 갱신한다.
  if (targetPlaceId === null) return;
  const placeId = targetPlaceId;
  const patchPage = (page: RestaurantPublicListResultType): RestaurantPublicListResultType => ({
    ...page,
    items: page.items.map((item) =>
      item.placeId === placeId
        ? {
            ...item,
            totalReviews: Math.max(0, item.totalReviews + dTotal),
            summaryPending: Math.max(0, item.summaryPending + dPending),
            summaryRunning: Math.max(0, item.summaryRunning + dRunning),
            summaryDone: Math.max(0, item.summaryDone + dDone),
            summaryFailed: Math.max(0, item.summaryFailed + dFailed),
          }
        : item,
    ),
  });
  // 같은 prefix 아래에 한 번에 받는 목록(useRestaurantsPublic)과 이어 받는 목록(useRestaurantsPublicPages)이
  // 함께 있다 — 모양이 달라 나눠 고친다.
  qc.setQueriesData<
    RestaurantPublicListResultType | InfiniteData<RestaurantPublicListResultType> | undefined
  >({ queryKey: ['restaurant', 'public', 'list'] }, (prevCache) => {
    if (!prevCache) return prevCache;
    if ('pages' in prevCache) return { ...prevCache, pages: prevCache.pages.map(patchPage) };
    return patchPage(prevCache);
  });
};

// Crawled-restaurant list. Query is mostly static — invalidate from the
// restaurants page after a crawl completes (or after recrawl/update kicks
// off, since the row stays present but counts change).
//
// 검색/페이징 — queryKey 에 q/limit/offset/sort 가 들어가서 조합마다 다른 캐시
// 인스턴스. 같은 검색어 안에서 페이지/정렬만 바뀔 때는 placeholderData 로 전환
// 깜빡임을 막되, 검색어가 바뀌면 이전 검색 결과를 잠깐 보여주지 않는다. SSE
// patch 는 모든 인스턴스를 prefix 매칭으로 갱신 (patchSummaryInListCaches 참고).
export const useRestaurantList = (query: Partial<RestaurantListQueryType> = {}) => {
  const q = query.q?.trim() ?? '';
  return useQuery({
    queryKey: [
      'restaurant',
      'list',
      q,
      query.limit ?? 25,
      query.offset ?? 0,
      query.sort ?? 'recent',
    ],
    queryFn: () => restaurantApi.list(query),
    placeholderData: (prev, previousQuery) => (previousQuery?.queryKey[2] === q ? prev : undefined),
  });
};

// 어드민 홈 대시보드 지역 통계. 서버 60s TTL 과 맞춰 staleTime 30s — 대시보드를
// 자주 드나들어도 분당 두 번 정도만 fetch.
export const useRegionStats = () =>
  useQuery({
    queryKey: ['restaurant', 'region-stats'],
    queryFn: () => restaurantApi.regionStats(),
    staleTime: 30_000,
  });

// 공개 랭킹 — 비로그인/게스트도 호출. 토글 변경 시 깜빡임 방지를 위해
// placeholderData 로 이전 결과 유지. 서버 60s TTL 과 정렬을 맞춰 staleTime
// 30s — 토글이 자주 바뀌어도 분당 두 번 정도만 fetch.
export const useRestaurantRanking = (query: Partial<RestaurantRankingQueryType> = {}) =>
  useQuery({
    queryKey: [
      'restaurant',
      'ranking',
      query.sort ?? 'positive',
      !!query.excludeNeutral,
      query.minMentions ?? 5,
      query.limit ?? 20,
      query.offset ?? 0,
    ],
    queryFn: () => restaurantApi.ranking(query),
    placeholderData: (prev) => prev,
    staleTime: 30_000,
  });

// 공개 맛집 지도 페이지가 호출하는 리스트. URL 동기화 패턴이라 query 가 자주
// 갱신되는데, queryKey 에 모든 필드를 깔아두면 불필요한 리페치가 잦다 — 의미
// 있는 필드만 키에 넣어 디바운스/탭 전환에 견디게 한다. placeholderData 로 깜
// 빡임 방지.
// `alwaysRefetchOnMount` 는 어드민 발견 페이지처럼 재진입마다 최신 데이터를
// 강제로 받아야 하는 호출처를 위한 옵트인. 기본은 30s staleTime 캐시 그대로 —
// 공개 맛집 페이지는 토글/스크롤이 잦아 캐시 우선이 맞다.
// `enabled` 는 닫힌 다이얼로그·빈 검색어처럼 결과를 안 쓰는 동안 조회를 막는 옵트아웃(기본 켬). 이 목록은
// 서버에서 가장 무거운 공개 경로라, 안 보이는 화면이 부르지 않게 호출처가 직접 끈다.
export const useRestaurantsPublic = (
  query: Partial<RestaurantPublicListQueryType> = {},
  options: { alwaysRefetchOnMount?: boolean; enabled?: boolean } = {},
) =>
  useQuery({
    queryKey: [
      'restaurant',
      'public',
      'list',
      query.q ?? '',
      query.category ?? '',
      query.bbox ?? '',
      query.sort ?? 'recent',
      query.limit ?? 60,
      query.offset ?? 0,
      query.includeMenus ?? false,
    ],
    queryFn: () => restaurantApi.publicList(query),
    enabled: options.enabled ?? true,
    placeholderData: (prev) => prev,
    staleTime: 30_000,
    refetchOnMount: options.alwaysRefetchOnMount ? 'always' : true,
  });

// 이어 받은 페이지를 목록 하나로 편다. 받는 사이 목록이 바뀌면 같은 가게가 두 페이지에 걸릴 수 있어 걸러 낸다.
// 모듈 함수라 참조가 고정이고, 데이터가 그대로면 react-query 가 결과를 재사용한다(카드 memo 유지).
const flattenPublicPages = (
  data: InfiniteData<RestaurantPublicListResultType, number>,
): RestaurantPublicListResultType => {
  const byId = new Map<string, RestaurantPublicListResultType['items'][number]>();
  for (const page of data.pages) {
    for (const item of page.items) if (!byId.has(item.placeId)) byId.set(item.placeId, item);
  }
  return { items: [...byId.values()], total: data.pages[data.pages.length - 1]?.total ?? 0 };
};

// useRestaurantsPublic 과 같은 목록을 limit 씩 이어 받는다(웹 맛집 화면의 "더 보기"). data 는 펼친
// { items, total } 이라 한 번에 받는 훅과 똑같이 읽는다.
export const useRestaurantsPublicPages = (
  query: Partial<Omit<RestaurantPublicListQueryType, 'offset'>> = {},
  options: { enabled?: boolean } = {},
) => {
  const limit = query.limit ?? 60;
  return useInfiniteQuery({
    queryKey: [
      'restaurant',
      'public',
      'list',
      'pages',
      query.q ?? '',
      query.category ?? '',
      query.bbox ?? '',
      query.sort ?? 'recent',
      limit,
      query.includeMenus ?? false,
    ],
    initialPageParam: 0,
    queryFn: ({ pageParam }) => restaurantApi.publicList({ ...query, limit, offset: pageParam }),
    getNextPageParam: (lastPage, _pages, lastOffset) => {
      const next = lastOffset + lastPage.items.length;
      return lastPage.items.length > 0 && next < lastPage.total ? next : undefined;
    },
    select: flattenPublicPages,
    enabled: options.enabled ?? true,
    placeholderData: (prev) => prev,
    staleTime: 30_000,
  });
};

export interface RestaurantMapFit {
  coords: { lat: number; lng: number }[];
  // coords 가 둘러보던 지도 화면의 두 귀퉁이인지. 그때는 여백 없이 맞춰야 보던 화면 그대로 돌아간다 —
  // 시트·검색 카드가 가리는 만큼 빼고 맞추면 돌아갈 때마다 멀어진다.
  isRegion: boolean;
}

interface RestaurantMapFitState {
  key: string | null;
  fit: RestaurantMapFit | null;
}

const bboxCorners = (bbox: string): { lat: number; lng: number }[] => {
  const [minLng, minLat, maxLng, maxLat] = bbox.split(',').map(Number) as [number, number, number, number];
  return [
    { lat: minLat, lng: minLng },
    { lat: maxLat, lng: maxLng },
  ];
};

// 맛집 지도를 어디에 맞출지(웹·앱 공용). 전체에서 찾은 결과는 보던 지역 밖에 있을 수 있어, 검색 결과가 도착하면
// 결과가 다 보이게 한 번 맞추고 검색을 지우면 둘러보던 지역으로 되돌린다. 돌려준 객체가 바뀔 때만 지도를 움직이면 된다.
//   - searchKey: 전체 검색 중이면 그 검색을 가리키는 키, 아니면 null. 같은 키에서는 다시 맞추지 않는다
//     (정렬을 바꾸거나 더 받아도 사용자가 옮긴 지도를 건드리지 않는다).
//   - ready: items 가 searchKey 의 결과인지(직전 검색 결과를 보여 주는 동안은 false).
//   - returnBbox: 검색이 끝났을 때 돌아갈 지역. 지도에서 고른 지역으로 좁힌 경우처럼 움직이면 안 될 때는 null.
export const useRestaurantMapFit = ({
  searchKey,
  ready,
  items,
  returnBbox,
}: {
  searchKey: string | null;
  ready: boolean;
  items: readonly { latitude: number | null; longitude: number | null }[];
  returnBbox: string | null;
}): RestaurantMapFit | null => {
  const [state, setState] = useState<RestaurantMapFitState>({ key: null, fit: null });
  let next = state;
  if (searchKey === null) {
    if (state.key !== null) next = { key: null, fit: returnBbox ? { coords: bboxCorners(returnBbox), isRegion: true } : null };
  } else if (ready && state.key !== searchKey) {
    const coords = items.flatMap((it) =>
      it.latitude !== null && it.longitude !== null ? [{ lat: it.latitude, lng: it.longitude }] : [],
    );
    next = { key: searchKey, fit: coords.length > 0 ? { coords, isRegion: false } : null };
  }
  // 렌더 중 파생 — effect 로 미루면 새 결과가 옛 지도 위치에 한 번 그려진 뒤 움직인다.
  if (next !== state) setState(next);
  return next.fit;
};

// 공개 식당 상세. placeId 가 null/빈 문자열이면 비활성화 — 패널 닫힘 상태.
/** 공개 상세 조회 설정 — 화면(useRestaurantPublic)과 웹의 첫 진입 미리 받기(apps/web lib/routePreload)가 같은 캐시를 쓴다. */
export const restaurantPublicQuery = (placeId: string | null) => ({
  queryKey: ['restaurant', 'public', 'detail', placeId] as const,
  queryFn: () => {
    if (!placeId) throw new Error('placeId required');
    return restaurantApi.publicByPlaceId(placeId);
  },
  staleTime: 60_000,
});

export const useRestaurantPublic = (placeId: string | null) =>
  useQuery({ ...restaurantPublicQuery(placeId), enabled: !!placeId });

// 공개 가중 랜덤 픽 — 사용자 트리거(굴리기 버튼) 액션이라 mutation. 매 굴림이
// 새 랜덤이어야 하므로 캐싱하지 않는다.
export const useRestaurantSmartPick = () =>
  useMutation({
    mutationFn: (input: Partial<RestaurantPublicSmartPickInputType>) =>
      restaurantApi.publicSmartPick(input),
  });

// 공개 식당 방문자 리뷰 페이지네이션. detail 응답엔 reviewsFirstPage(10) 만
// 동봉되므로 ReviewsTab 진입 후 추가 페이지를 lazy 로 가져온다. 첫 페이지는
// detail.reviewsFirstPage 를 initialData 로 seed — sentiment='all', sort='recent'
// 일 때만 (detail 동봉 페이로드의 필터 상태와 일치). 다른 chip 으로 시작하면
// seed 무효, 첫 페이지부터 fetch.
//
// `keepPrevious` 는 옵트인 — 같은 식당 안에서 필터·정렬만 바뀌어 새 키를 받는 동안 직전 목록을
// placeholder 로 남긴다(목록이 로딩 문구로 통째 갈아 끼워지며 스크롤이 튀지 않게). 화면은
// `isPlaceholderData` 로 흐리게 그린다. 기본은 끔 — 그런 표시가 없는 화면(앱)은 로딩 표시를 그대로 쓴다.
const REVIEWS_PAGE_SIZE = 10;

export const useRestaurantPublicReviews = (
  placeId: string | null,
  filters: {
    sentiment: RestaurantPublicReviewSentimentType;
    sort: RestaurantPublicReviewSortType;
    // 방문 팁 필터. 지정 시 그 팁이 달린 리뷰만. seed(첫 페이지 동봉본)는
    // 필터 없는 기본 상태에만 유효하므로 tip 이 있으면 seed 무효.
    tip?: string;
    // 메뉴 필터. 지정 시 그 메뉴를 언급한 리뷰만 (서버 canonical 그룹핑).
    // tip 과 마찬가지로 seed 무효 — 단, 호출처에서 tip/menu 는 동시 1개만 설정.
    menu?: string;
  },
  seed?: { items: PublicVisitorReviewType[]; total: number },
  options: { keepPrevious?: boolean } = {},
) => {
  const canSeed =
    !!seed &&
    filters.sentiment === 'all' &&
    filters.sort === 'recent' &&
    !filters.tip &&
    !filters.menu;
  return useInfiniteQuery<
    RestaurantPublicReviewsResultType,
    Error,
    { pages: RestaurantPublicReviewsResultType[]; pageParams: number[] },
    readonly unknown[],
    number
  >({
    queryKey: [
      'restaurant',
      'public',
      'reviews',
      placeId,
      filters.sentiment,
      filters.sort,
      filters.tip ?? null,
      filters.menu ?? null,
    ] as const,
    initialPageParam: 0,
    queryFn: ({ pageParam }) => {
      if (!placeId) throw new Error('placeId required');
      return restaurantApi.publicReviews(placeId, {
        offset: pageParam,
        limit: REVIEWS_PAGE_SIZE,
        sentiment: filters.sentiment,
        sort: filters.sort,
        tip: filters.tip,
        menu: filters.menu,
      });
    },
    getNextPageParam: (lastPage, _all, lastPageParam) => {
      const nextOffset = (lastPageParam ?? 0) + lastPage.items.length;
      return nextOffset < lastPage.total ? nextOffset : undefined;
    },
    enabled: !!placeId,
    staleTime: 60_000,
    initialData: canSeed
      ? {
          pages: [{ items: seed!.items, total: seed!.total }],
          pageParams: [0],
        }
      : undefined,
    // 직전 키가 같은 식당(queryKey[3])일 때만 — 다른 식당의 리뷰를 잠깐이라도 보여주지 않는다.
    placeholderData: options.keepPrevious
      ? (prev, previousQuery) => (previousQuery?.queryKey[3] === placeId ? prev : undefined)
      : undefined,
  });
};

/** 공개 인사이트 조회 설정 — restaurantPublicQuery 와 같은 이유로 따로 둔다. */
export const restaurantPublicInsightsQuery = (placeId: string | null) => ({
  queryKey: ['restaurant', 'public', 'insights', placeId] as const,
  queryFn: () => {
    if (!placeId) throw new Error('placeId required');
    return restaurantApi.publicInsights(placeId);
  },
  staleTime: 60_000,
});

export const useRestaurantPublicInsights = (placeId: string | null) =>
  useQuery({ ...restaurantPublicInsightsQuery(placeId), enabled: !!placeId });

// "여행자" 탭 — 여행로그 집계. placeId null 이면 비활성(탭이 닫혀 있거나 매칭 없음). 재적재 때만 바뀌는 값이라 5분.
export const useRestaurantPublicTourStats = (placeId: string | null) =>
  useQuery({
    queryKey: ['restaurant', 'public', 'tour-stats', placeId],
    queryFn: () => {
      if (!placeId) throw new Error('placeId required');
      return restaurantApi.publicTourStats(placeId);
    },
    enabled: !!placeId,
    staleTime: 5 * 60_000,
    retry: false,
  });

// 메뉴 탭 칼로리 — 탭이 열릴 때만(enabled) 조회. 메뉴판 사진 메뉴는 등록 뒤에 읽혀 붙으므로
// 상세와 같은 60초로 잡는다(서버는 메뉴명이 그대로면 기억한 답을 준다). 실패해도 메뉴 탭은 그대로 그려야 하니 소비처는 data 만 본다.
export const useRestaurantPublicMenuNutrition = (placeId: string | null, enabled = true) =>
  useQuery({
    queryKey: ['restaurant', 'public', 'menu-nutrition', placeId],
    queryFn: () => {
      if (!placeId) throw new Error('placeId required');
      return restaurantApi.publicMenuNutrition(placeId);
    },
    enabled: enabled && !!placeId,
    staleTime: 60_000,
    retry: 1,
    // 서버가 규칙 밖 메뉴명을 LLM 으로 판정 중이면(llmPending) 3초마다 다시 읽어 'llm' 항목을 채운다.
    // 판정이 끝나면 서버가 false 를 주므로 폴링은 스스로 멈춘다(상한 10회 ≈ 30초).
    refetchInterval: (query) =>
      query.state.data?.llmPending && query.state.dataUpdateCount < 10 ? 3_000 : false,
  });

// 분석 탭의 메뉴 카테고리 트리. 전역 머지가 닿은 식당만 roots 가 채워진다.
export const useRestaurantPublicCategoryTree = (placeId: string | null) =>
  useQuery({
    queryKey: ['restaurant', 'public', 'category-tree', placeId],
    queryFn: () => {
      if (!placeId) throw new Error('placeId required');
      return restaurantApi.publicCategoryTree(placeId);
    },
    enabled: !!placeId,
    staleTime: 60_000,
  });

// `placeId` may be null when the user hasn't started a crawl yet — keeps
// callers from having to gate the hook conditionally. Returns 404s as
// `data: undefined` (the restaurant simply isn't crawled yet) rather than
// surfacing the ApiError.
export const useRestaurantByPlaceId = (placeId: string | null) =>
  useQuery({
    queryKey: ['restaurant', placeId],
    queryFn: async () => {
      if (!placeId) return null;
      try {
        return await restaurantApi.getByPlaceId(placeId);
      } catch (e) {
        if (isNotFound(e)) return null;
        throw e;
      }
    },
    enabled: !!placeId,
  });

// Live summary progress over SSE. One persistent connection per placeId;
// the server pushes a new snapshot every time a row's status flips. No
// client-side polling — when the queue is idle the connection just sits
// there with 15s heartbeats. Pass null to detach.
//
// Returns `data` shaped like the polling hook used to so call sites don't
// have to change. `data` is null until the first snapshot arrives.
// Passive subscription for many placeIds at once — used by the list page so
// every visible row's badges stay live, not just the ones with an active
// crawl panel mounted. Side-effect only; the singleton SSE manager keeps
// this to a single underlying connection regardless of count.
// 어드민 발견(공개 list 기반) 화면용 — 공개 list 는 Naver 전용이라 placeId 만
// 있다. canonical-기반 hook 과 별개 (kind: 'place' 로 구독).
export const useRestaurantListSummaryEventsByPlaceIds = (placeIds: string[]): void => {
  const qc = useQueryClient();
  const key = placeIds.join(',');
  useEffect(() => {
    if (placeIds.length === 0) return undefined;
    const unsubs = placeIds.map((placeId) =>
      summarySseManager.subscribe(
        { kind: 'place', placeId },
        {
          onSnapshot: (snap, prev) => {
            patchSummaryInListCaches(qc, snap, prev);
          },
          onReview: () => {
            // 리스트는 review 본문 무관 — snapshot bump 가 카운트 갱신 처리.
          },
        },
      ),
    );
    return () => {
      for (const u of unsubs) u();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, qc]);
};

// 리스트 화면용 — 표시 중인 canonical 들의 SSE 구독. DC source 도 같이 풀려
// 들어와 라이브 진행 배지가 모든 출처에서 갱신.
export const useRestaurantListSummaryEvents = (canonicalIds: string[]): void => {
  const qc = useQueryClient();
  // 안정 키 — items[] 가 같은 canonicalId 들로 refetch 될 때 effect 가 다시
  // 돌지 않게.
  const key = canonicalIds.join(',');
  useEffect(() => {
    if (canonicalIds.length === 0) return undefined;
    const unsubs = canonicalIds.map((canonicalId) =>
      summarySseManager.subscribe(
        { kind: 'canonical', canonicalId },
        {
          onSnapshot: (snap, prev) => {
            patchSummaryInListCaches(qc, snap, prev);
          },
          onReview: () => {
            // 리스트는 per-review 본문을 렌더하지 않음 — 다음 snapshot bump 가
            // 카운트 배지 갱신을 처리.
          },
        },
      ),
    );
    return () => {
      for (const u of unsubs) u();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, qc]);
};

// 디테일 페이지 — placeId 단일 구독 (Naver 전용 라우트). 서버는 같은 SSE 로
// 처리하므로 DC 행은 이 hook 으로는 안 오지만 onReview 이벤트가 canonical
// 기반이라 같은 canonical 의 DC review 가 와도 placeId 가 다르면 patch 안 함.
//
// onLog 콜백을 넘기면 잡 단계별 로그도 같은 connection 으로 수신. 어드민 패널
// 의 "로그" 탭이 요약 단계 로그를 누적하기 위한 통로. 미지정 시 log 이벤트는
// drop 된다.
export const useRestaurantSummaryEvents = (
  placeId: string | null,
  opts?: { onLog?: (ev: RestaurantSummaryLogEventType) => void },
): { data: RestaurantSummaryProgressType | null } => {
  const [data, setData] = useState<RestaurantSummaryProgressType | null>(null);
  const qc = useQueryClient();
  // onLog 콜백은 상위에서 매 렌더마다 새로 생성될 수 있어 ref 로 안정화. 그래야
  // useEffect 의존성에서 빼고도 최신 콜백을 호출 가능.
  const onLogRef = useRef(opts?.onLog);
  useEffect(() => {
    onLogRef.current = opts?.onLog;
  }, [opts?.onLog]);

  useEffect(() => {
    setData(null);
    if (!placeId) return undefined;
    return summarySseManager.subscribe(
      { kind: 'place', placeId },
      {
        onSnapshot: (snap, prev) => {
          setData(snap);
          // 리스트 캐시도 같이 갱신 — 디테일에서 진행이 발생하면 리스트 행 배지도
          // 함께 stale 해소.
          patchSummaryInListCaches(qc, snap, prev);
        },
        onReview: (ev) => {
          // 자신의 placeId 가 아닌 review (=같은 canonical 의 다른 source) 는 무시.
          if (ev.placeId !== placeId) return;
          // Per-row patch — merge the new summary directly into the detail
          // cache. Without this we'd have to invalidate the whole detail query
          // (which carries every review body) every time one summary lands.
          qc.setQueryData<RestaurantDetailType | null>(['restaurant', placeId], (prev) => {
            if (!prev) return prev;
            const reviews = prev.reviews.map((r) =>
              r.id === ev.reviewId
                ? {
                    ...r,
                    summary: {
                      status: ev.status,
                      text: ev.text,
                      model: ev.model,
                      errorCode: ev.errorCode,
                      errorMessage: ev.errorMessage,
                      startedAt: r.summary?.startedAt ?? null,
                      finishedAt: ev.finishedAt,
                      sentiment: ev.sentiment,
                      sentimentScore: ev.sentimentScore,
                      satisfactionScore: ev.satisfactionScore,
                      menus: ev.menus,
                      tips: ev.tips,
                      keywords: ev.keywords,
                    },
                  }
                : r,
            );
            return { ...prev, reviews };
          });
        },
        onLog: (ev) => {
          if (ev.placeId !== placeId) return;
          onLogRef.current?.(ev);
        },
      },
    );
  }, [placeId, qc]);

  return { data };
};

// 실패/구버전 요약을 LLM 큐에 다시 밀어 넣는다. 백엔드 reanalyze API 는
// status='failed' + status='done' AND analysisVersion<현재 만 골라 큐잉하므로
// 멱등 — 같은 버튼을 여러 번 눌러도 진행 중(pending/running)인 행은 건드리지
// 않는다. SSE 가 결과를 라이브로 흘려주므로 별도 invalidate 는 불필요.
export const useReanalyzeRestaurant = () =>
  useMutation({
    mutationFn: (placeId: string) => restaurantApi.reanalyze(placeId),
  });

// 이 가게의 진행 중인 요약 작업 중지. queued/pending 행이 'cancelled' 로
// 마킹되고 chain 이 끊긴다. 진행 중인 청크는 끝까지 흘러간다.
export const useCancelSummary = () =>
  useMutation({
    mutationFn: (placeId: string) => restaurantApi.cancelSummary(placeId),
  });

// 직전에 중지된(cancelled) 행만 다시 큐잉. UI 가 SSE 로 새 'queued' 카운트
// 와 곧 이어지는 진행 전환을 받아 갱신하므로 별도 invalidate 불필요.
export const useResumeSummary = () =>
  useMutation({
    mutationFn: (placeId: string) => restaurantApi.resumeSummary(placeId),
  });

// 어드민이 단건 리뷰를 고른 모델로 다시 요약(공개 상세 리뷰 탭·어드민 상세 리뷰 탭).
// 모델은 1회성 — 전역 defaultModel 은 안 바뀐다.
//
// 트리거(POST 큐잉)와 완료 처리(SSE 수신 → 토스트/캐시 갱신)를 분리한다:
//   - 이 훅(리뷰 탭에 마운트): store 에 in-flight 추가 + POST. 버튼 잠금은
//     전역 store 에서 읽어 화면 재마운트에도 유지.
//   - useResummarizeWatcher(App 에 1개 상주): store 의 구독 키(canonical 또는
//     placeId)로 SSE 를 받아 완료를 처리. 그래서 사용자가 탭/페이지를 떠나도
//     토스트가 정상적으로 뜬다.
// canonicalId 를 아는 화면(어드민 상세)은 넘겨 주면 처음부터 canonical 로 구독한다.
// 모르는 화면(공개 리뷰 탭)은 POST 응답의 canonicalId 로 watcher 구독을 옮긴다 —
// 다이닝코드·테이블링 리뷰의 완료 이벤트는 placeId 구독으로는 오지 않는다.
export const useResummarizeReview = (placeId: string | null, canonicalId: string | null = null) => {
  const add = useResummarizeStore((s) => s.add);
  const setCanonical = useResummarizeStore((s) => s.setCanonical);
  const remove = useResummarizeStore((s) => s.remove);
  const items = useResummarizeStore((s) => s.items);

  const mutation = useMutation({
    mutationFn: ({ reviewId, model }: { reviewId: string; model: string }) =>
      restaurantApi.resummarizeReview(reviewId, model),
    onSuccess: (result, { reviewId }) => {
      if (result.canonicalId) setCanonical(reviewId, result.canonicalId);
    },
    // POST 가 큐잉 실패하면 in-flight 에서 제거 — 잠금/대기 해제.
    onError: (_e, { reviewId }) => remove(reviewId),
  });

  // 이 place 의 진행 중 reviewId 들 — 카드가 스피너/비활성 표시에 사용.
  const pending = useMemo(() => {
    const set = new Set<string>();
    for (const it of Object.values(items)) {
      if (it.placeId === placeId) set.add(it.reviewId);
    }
    return set as ReadonlySet<string>;
  }, [items, placeId]);

  return {
    // prevSentiment: 재요약 직전 sentiment — 완료 토스트의 "부정 → 긍정" 델타용.
    resummarize: (reviewId: string, model: string, prevSentiment: string | null) => {
      if (!placeId) return;
      add({ reviewId, placeId, canonicalId, prevSentiment, model });
      mutation.mutate({ reviewId, model });
    },
    pending,
  };
};

// 앱 전역에 1개만 마운트(App). in-flight 재요약의 구독 키(canonicalId 를 알면
// canonical, 아니면 placeId)로 SSE 를 받아 완료('review' done/failed) 시:
//   1) onResult 콜백 호출 — 호출자가 토스트로 결과 표시
//   2) 공개 캐시 invalidate(invalidateRestaurantDetailCaches) → 보이는 화면이면 갱신.
//      어드민 상세는 자기 SSE 가 행 단위로 병합하므로 stale 표시만 한다(전량 재조회 X).
//   3) store 에서 제거 → 버튼 잠금 해제
// ReviewsTab 과 독립이라 사용자가 어디로 이동해도 동작한다.
export const useResummarizeWatcher = (opts: {
  onResult: (ev: RestaurantSummaryReviewEventType, inFlight: ResummarizeInFlight) => void;
}): void => {
  const qc = useQueryClient();
  const items = useResummarizeStore((s) => s.items);
  const onResultRef = useRef(opts.onResult);
  useEffect(() => {
    onResultRef.current = opts.onResult;
  }, [opts.onResult]);

  // 구독해야 할 distinct 키들. 안정 문자열로 묶어 집합이 바뀔 때만 재구독.
  const channelIds = Array.from(
    new Set(
      Object.values(items).map((it) =>
        it.canonicalId ? `canonical:${it.canonicalId}` : `place:${it.placeId}`,
      ),
    ),
  ).sort();
  const key = channelIds.join(',');

  useEffect(() => {
    if (channelIds.length === 0) return undefined;
    const unsubs = channelIds.map((id) =>
      summarySseManager.subscribe(
        id.startsWith('canonical:')
          ? { kind: 'canonical', canonicalId: id.slice('canonical:'.length) }
          : { kind: 'place', placeId: id.slice('place:'.length) },
        {
          onSnapshot: () => {
            // 카운트 스냅샷은 무관 — 무시.
          },
          onReview: (ev) => {
            // store 의 최신 상태를 직접 읽어 stale 클로저 회피. place·canonical 구독이
            // 같은 이벤트를 두 번 받아도 첫 처리에서 제거되므로 한 번만 처리된다.
            const inFlight = useResummarizeStore.getState().items[ev.reviewId];
            if (!inFlight) return; // 우리가 트리거한 게 아니면 무시.
            onResultRef.current(ev, inFlight);
            invalidateRestaurantDetailCaches(qc, inFlight.placeId);
            void qc.invalidateQueries({
              queryKey: ['restaurant', inFlight.placeId],
              exact: true,
              refetchType: 'none',
            });
            useResummarizeStore.getState().remove(ev.reviewId);
          },
        },
      ),
    );
    return () => {
      for (const u of unsubs) u();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, qc]);
};

// 식당 하나의 리뷰·요약이 바뀌었을 때(크롤 종료·요약 완료·재요약·재수집) 공개
// 상세 쪽 캐시를 한꺼번에 무효화한다. 공개 키는 ['restaurant','public',<종류>,
// placeId] 로 흩어져 있어 prefix 한 번으로 안 잡힌다. 활성 쿼리만 다시 받고 나머지는
// stale 표시만 되므로 넉넉히 넣어도 비용이 작다. 어드민 상세(['restaurant',
// placeId])는 호출자가 판단한다(리뷰 전량이라 무겁다).
const invalidateRestaurantDetailCaches = (qc: QueryClient, placeId: string): void => {
  for (const kind of ['detail', 'insights', 'reviews', 'category-tree', 'menu-nutrition']) {
    void qc.invalidateQueries({ queryKey: ['restaurant', 'public', kind, placeId] });
  }
  void qc.invalidateQueries({ queryKey: ['restaurant', 'review-match', placeId] });
  void qc.invalidateQueries({ queryKey: ['review-clusters', placeId] });
  void qc.invalidateQueries({ queryKey: ['review-qa', 'ready', placeId] });
  void qc.invalidateQueries({ queryKey: ['parking', 'restaurant-reviews', placeId] });
};

// 앱 쪽에서 쓰는 형태 — QueryClient 를 패키지 경계 너머로 넘기지 않도록(웹과 shared 가
// @tanstack/query-core 타입을 각자 해석한다) shared 의 useQueryClient 로 묶어 돌려준다.
export const useInvalidateRestaurantDetailCaches = (): ((placeId: string) => void) => {
  const qc = useQueryClient();
  return useCallback((placeId: string) => invalidateRestaurantDetailCaches(qc, placeId), [qc]);
};

// 어드민 상세 리뷰 탭의 팁·메뉴 필터 — 걸린 리뷰 id 집합(서버가 공개 리뷰 목록과
// 같은 규칙으로 매칭). 둘 다 비면 비활성.
export const useRestaurantReviewMatch = (
  placeId: string | null,
  filter: { tip: string | null; menu: string | null },
) =>
  useQuery({
    queryKey: ['restaurant', 'review-match', placeId, filter.tip, filter.menu],
    queryFn: () =>
      restaurantApi.reviewMatch(placeId!, {
        tip: filter.tip ?? undefined,
        menu: filter.menu ?? undefined,
      }),
    enabled: !!placeId && !!(filter.tip || filter.menu),
    staleTime: 60_000,
  });

// 출처별 snapshot 들을 가게 단위 진행 하나로 합친다 — 최근 완료는 출처 무관 최신순 5건.
const sumSummaryProgress = (
  snaps: Iterable<RestaurantSummarySnapshotEventType>,
): RestaurantSummaryProgressType | null => {
  let total: RestaurantSummaryProgressType | null = null;
  for (const s of snaps) {
    total = total ?? {
      totalReviews: 0,
      queued: 0,
      pending: 0,
      running: 0,
      done: 0,
      failed: 0,
      cancelled: 0,
      recentDone: [],
    };
    total.totalReviews += s.totalReviews;
    total.queued += s.queued;
    total.pending += s.pending;
    total.running += s.running;
    total.done += s.done;
    total.failed += s.failed;
    total.cancelled += s.cancelled;
    total.recentDone.push(...s.recentDone);
  }
  if (total) {
    total.recentDone = total.recentDone
      .sort((a, b) => (b.finishedAt ?? '').localeCompare(a.finishedAt ?? ''))
      .slice(0, 5);
  }
  return total;
};

// 어드민 상세 — 같은 가게(canonical)의 모든 출처 요약 진행을 한 구독으로 받는다.
//   - progress: 출처별 snapshot 의 합(요약 진행 카드·실패 배지용). 첫 snapshot 전엔 null.
//   - 리뷰 완료 이벤트는 출처와 무관하게 어드민 상세 캐시에 행 단위로 병합.
//   - snapshot 카운트는 상세 캐시의 sources[] 도 갱신(헤더 출처 칩).
//   - 요약이 모두 끝나는 순간(in-flight 합 >0 → 0) 공개 캐시를 한 번 무효화해 공개
//     탭(홈·분석·메뉴)이 새 집계를 읽게 한다 — 건마다 무효화하면 상세 재조회가 폭주한다.
export const useRestaurantCanonicalSummaryEvents = (
  target: { placeId: string; canonicalId: string } | null,
): { progress: RestaurantSummaryProgressType | null } => {
  const qc = useQueryClient();
  // 구독 대상이 바뀌면 이전 가게의 snapshot 이 섞이지 않게 canonicalId 로 태깅하고,
  // 렌더 중에 대상과 다른 태그는 버린다(effect 안에서 초기화하지 않는다).
  const [state, setState] = useState<{
    canonicalId: string;
    bySource: ReadonlyMap<string, RestaurantSummarySnapshotEventType>;
  } | null>(null);
  const placeId = target?.placeId ?? null;
  const canonicalId = target?.canonicalId ?? null;

  useEffect(() => {
    if (!placeId || !canonicalId) return undefined;
    const inFlightBySource = new Map<string, number>();
    const inFlightSum = () => [...inFlightBySource.values()].reduce((a, b) => a + b, 0);
    return summarySseManager.subscribe(
      { kind: 'canonical', canonicalId },
      {
        onSnapshot: (snap, prev) => {
          setState((cur) => {
            const base = cur && cur.canonicalId === canonicalId ? cur.bySource : new Map();
            const bySource = new Map(base);
            bySource.set(snap.restaurantId, snap);
            return { canonicalId, bySource };
          });
          patchSummaryInListCaches(qc, snap, prev);
          qc.setQueryData<RestaurantDetailType | null>(['restaurant', placeId], (detail) => {
            if (!detail) return detail;
            const idx = detail.sources.findIndex((s) => s.restaurantId === snap.restaurantId);
            if (idx === -1) return detail;
            const cur = detail.sources[idx]!;
            const next = {
              ...cur,
              totalReviews: snap.totalReviews,
              // 서버 집계와 같은 의미 — queued 는 pending 버킷.
              summaryPending: snap.queued + snap.pending,
              summaryRunning: snap.running,
              summaryDone: snap.done,
              summaryFailed: snap.failed,
            };
            if (
              next.totalReviews === cur.totalReviews &&
              next.summaryPending === cur.summaryPending &&
              next.summaryRunning === cur.summaryRunning &&
              next.summaryDone === cur.summaryDone &&
              next.summaryFailed === cur.summaryFailed
            ) {
              return detail;
            }
            return { ...detail, sources: detail.sources.map((s, i) => (i === idx ? next : s)) };
          });
          const before = inFlightSum();
          inFlightBySource.set(snap.restaurantId, snap.queued + snap.pending + snap.running);
          if (before > 0 && inFlightSum() === 0) invalidateRestaurantDetailCaches(qc, placeId);
        },
        onReview: (ev) => {
          // 행 단위 병합 — 리뷰 본문 전량을 다시 받지 않는다. 목록에 없는 리뷰(크롤이
          // 막 적재해 아직 상세에 안 들어온 행)는 무시하고 종료 시 재조회에 맡긴다.
          qc.setQueryData<RestaurantDetailType | null>(['restaurant', placeId], (detail) => {
            if (!detail || !detail.reviews.some((r) => r.id === ev.reviewId)) return detail;
            const reviews = detail.reviews.map((r) =>
              r.id === ev.reviewId
                ? {
                    ...r,
                    summary: {
                      status: ev.status,
                      text: ev.text,
                      model: ev.model,
                      errorCode: ev.errorCode,
                      errorMessage: ev.errorMessage,
                      startedAt: r.summary?.startedAt ?? null,
                      finishedAt: ev.finishedAt,
                      sentiment: ev.sentiment,
                      sentimentScore: ev.sentimentScore,
                      satisfactionScore: ev.satisfactionScore,
                      menus: ev.menus,
                      tips: ev.tips,
                      keywords: ev.keywords,
                    },
                  }
                : r,
            );
            return { ...detail, reviews };
          });
        },
      },
    );
  }, [placeId, canonicalId, qc]);

  const bySource = state && state.canonicalId === canonicalId ? state.bySource : null;
  const progress = useMemo(() => (bySource ? sumSummaryProgress(bySource.values()) : null), [bySource]);
  return { progress };
};

// placeId 단위 크롤 로그 — 상세 페이지 "크롤 로그" 아코디언 전용. 한 가게의
// 누적 잡 로그를 cursor pagination 으로. 아코디언이 닫혀 있으면 enabled=false
// 로 fetch 안 함.
export interface UseRestaurantCrawlLogsArgs {
  placeId: string | null;
  level?: CrawlLogLevelType | null;
  stage?: string | null;
  pageSize?: number;
  enabled?: boolean;
}

export const useRestaurantCrawlLogs = ({
  placeId,
  level = null,
  stage = null,
  pageSize = 100,
  enabled = true,
}: UseRestaurantCrawlLogsArgs) =>
  useInfiniteQuery({
    queryKey: ['restaurant', 'crawl-logs', placeId, level, stage, pageSize],
    enabled: enabled && !!placeId,
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) =>
      restaurantApi.crawlLogs({
        placeId: placeId as string,
        cursor: pageParam ?? null,
        limit: pageSize,
        level: level ?? null,
        stage: stage ?? null,
      }),
    getNextPageParam: (last) => last.nextCursor,
  });

// Hard-delete a restaurant by placeId. On success the list query is
// invalidated and the cached detail/summary entries for that placeId are
// removed so the row vanishes immediately.
export const useDeleteRestaurant = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (placeId: string) => restaurantApi.delete(placeId),
    onSuccess: (_data, placeId) => {
      qc.invalidateQueries({ queryKey: ['restaurant', 'list'] });
      qc.invalidateQueries({ queryKey: ['restaurant', 'public', 'list'] });
      qc.removeQueries({ queryKey: ['restaurant', placeId] });
    },
  });
};
