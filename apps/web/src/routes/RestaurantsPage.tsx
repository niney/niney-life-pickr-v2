import { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { Outlet, useLocation, useMatch, useNavigate, useSearchParams } from 'react-router-dom';
import { List, MapIcon } from 'lucide-react';
import type { RestaurantPublicListItemType } from '@repo/api-contract';
import { useAuthStore, useRestaurantFavorites, useRestaurantsPublicPages } from '@repo/shared';
import { isRestaurantSortKey, PublicRestaurantList } from '~/components/restaurant/PublicRestaurantList';
import { RestaurantDetailWarmup } from '~/components/restaurant/RestaurantDetailWarmup';
import { listSearchOf, nextDetailNavState } from '~/components/restaurant/detailNav';
import { toFavoriteItem } from '~/components/restaurant/favoriteSnapshot';
import { PublicRestaurantsMap } from '~/components/restaurant/PublicRestaurantsMap';
import { Button } from '~/components/ui/button';
import { cn } from '~/lib/utils';
import { usePanelSide } from '~/stores/panelPrefsStore';
import { useDebounced } from '~/lib/useDebounced';

type MobileView = 'list' | 'map';

// 목록 응답 전의 고정 빈 배열 — `?? []` 는 렌더마다 새 배열이라 지도의 markers 메모가 매번 깨진다.
const NO_ITEMS: RestaurantPublicListItemType[] = [];

// 공개 맛집 페이지(layout). 네이버 지도 패턴: 좌측 결과 리스트 + 우측 풀-뷰포트
// 지도. xl(>=1280) 이상에서 양쪽 동시 노출, 그 미만에서는 [목록/지도] 탭 토글.
//
// 상세는 nested route(/restaurants/:placeId)의 Outlet 으로 들어온다 —
// - xl+ : list 와 map 사이에 별도 column.
// - xl- : list/map 을 통째로 hidden 처리하고 outlet 만 페이지 흐름으로 표시
//   (body 스크롤 = 모바일 브라우저 주소창 자동 minify + 모달 패턴 없음).
export const RestaurantsPage = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const q = searchParams.get('q') ?? '';
  // 입력은 q(URL)로 즉시 반영하되 리스트 쿼리엔 디바운스된 값을 넘겨, 타이핑마다
  // limit=80 리스트 API 를 재요청하지 않게 한다(입력 반응성은 그대로).
  const debouncedQ = useDebounced(q.trim(), 300);
  const category = searchParams.get('category');
  const sortRaw = searchParams.get('sort');
  const isAdmin = useAuthStore((s) => s.user?.role === 'ADMIN');
  const sort = isRestaurantSortKey(sortRaw, isAdmin) ? sortRaw : 'recent';
  const bbox = searchParams.get('bbox');

  // 상세 활성 여부는 nested route path 로 판단 (URL 의 단일 source-of-truth).
  const detailMatch = useMatch('/restaurants/:placeId');
  const placeId = detailMatch?.params.placeId ?? null;
  // BrowserRouter 의 useNavigate 는 pathname 이 바뀔 때마다 새 함수를 돌려준다(상대 경로 해석용
  // 클로저). 그대로 콜백 deps 에 두면 식당을 고를 때마다 handleSelectItem 이 새 참조가 되어 카드
  // 80장의 memo 가 전부 깨진다 — favoritesRef 와 같은 방식으로 최신 함수만 ref 에 담아 둔다.
  const navigate = useNavigate();
  const location = useLocation();
  const navigateRef = useRef(navigate);
  // 지금 주소(검색어·기록 state)도 같은 이유로 ref — 가게를 고를 때 목록 조건을 넘기고 기록 수를 센다(detailNav).
  const currentLocation = {
    search: location.search,
    state: location.state as unknown,
    inDetail: placeId !== null,
  };
  const locationRef = useRef(currentLocation);
  useEffect(() => {
    navigateRef.current = navigate;
    locationRef.current = currentLocation;
  });

  const setParam = useCallback(
    (key: string, value: string | null) => {
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          if (value === null || value === '') next.delete(key);
          else next.set(key, value);
          return next;
        },
        { replace: true },
      );
    },
    [setSearchParams],
  );

  const list = useRestaurantsPublicPages({
    q: debouncedQ || undefined,
    includeMenus: debouncedQ !== '',
    category: category ?? undefined,
    sort,
    bbox: bbox ?? undefined,
    limit: 80,
  });
  const items = list.data?.items ?? NO_ITEMS;
  const total = list.data?.total ?? 0;

  // 맛집 즐겨찾기 — 페이지당 1회 호출 원칙(RestaurantsV2Page 와 동일 구조).
  // 상세(Outlet)엔 context 로, 카드엔 ref 경유 안정 콜백으로 내려 memo 보존.
  const favorites = useRestaurantFavorites();
  const favoritesRef = useRef(favorites);
  useEffect(() => {
    favoritesRef.current = favorites;
  });
  const handleToggleFavorite = useCallback((item: RestaurantPublicListItemType) => {
    favoritesRef.current.toggle(toFavoriteItem(item));
  }, []);

  // 더블클릭 = 해당 식당으로 지도 확대. 매번 새 객체라 같은 식당 재더블클릭도
  // PublicRestaurantsMap 의 effect 를 재실행시킨다.
  const [zoomFocus, setZoomFocus] = useState<{ placeId: string } | null>(null);
  const handleZoomItem = useCallback((id: string) => setZoomFocus({ placeId: id }), []);

  // 모바일 토글 — xl 미만 list/map 전환. placeId 있을 땐 outlet 이 화면을
  // 차지하므로 토글 자체가 숨김.
  const [mobileView, setMobileView] = useState<MobileView>('map');
  // 데스크톱 좌/우 패널 토글 — 사용자별 선호 저장. xl 미만에선 의미 없음.
  const [panelSide, togglePanelSide] = usePanelSide('public.restaurants');

  const handleSelectItem = useCallback((id: string) => {
    // 식당 선택 = path 전환 (push) — 식당 간 뒤로가기 가능, tab query 는
    // 초기화(home — 상세 전용 tab 은 뺀다). 기존 list 검색/필터 query 는 보존. state 는 닫기가 몇 칸 뒤로 갈지.
    const from = locationRef.current;
    const search = listSearchOf(from.search);
    navigateRef.current(
      { pathname: `/restaurants/${id}`, search },
      { state: nextDetailNavState(from, search) },
    );
    setMobileView('list');
  }, []);

  const handleResearch = useCallback((b: string) => setParam('bbox', b), [setParam]);
  const handleClearArea = useCallback(() => setParam('bbox', null), [setParam]);

  // 모바일에서 상세가 열려있으면 list/map/토글을 모두 숨겨 outlet 만 노출.
  // body 스크롤이 자연 발생해 주소창 minify 가 동작한다.
  const mobileHasDetail = placeId !== null;

  return (
    <div className="relative w-full">
      <div className={cn('relative flex w-full', panelSide === 'right' && 'xl:flex-row-reverse')}>
        <aside
          className={cn(
            'relative w-full bg-background',
            // xl+: sticky 컬럼 — 헤더(56px) 아래 고정, aside 자체가 스크롤 컨테이너.
            'xl:sticky xl:top-14 xl:h-[calc(100dvh-3.5rem)] xl:w-[400px] xl:shrink-0 xl:overflow-y-auto',
            // 패널이 좌측이면 우측 모서리에 border-r, 우측이면 좌측 모서리.
            panelSide === 'left' ? 'border-r xl:border-r' : 'xl:border-l',
            // 모바일: 상세 열림 → 무조건 숨김. 그 외엔 mobileView==='list' 일 때만.
            mobileHasDetail
              ? 'hidden xl:block'
              : mobileView === 'list'
                ? 'block'
                : 'hidden xl:block',
          )}
        >
          <PublicRestaurantList
            items={items}
            total={total}
            areaLimited={bbox !== null}
            isLoading={list.isLoading}
            isError={list.isError}
            q={q}
            category={category}
            sort={sort}
            selectedPlaceId={placeId}
            onChangeQ={(next) => setParam('q', next)}
            onChangeCategory={(next) => setParam('category', next)}
            onChangeSort={(next) => setParam('sort', next === 'recent' ? null : next)}
            onSelectItem={handleSelectItem}
            onZoomItem={handleZoomItem}
            onLoadMore={
              list.hasNextPage && !list.isPlaceholderData ? () => void list.fetchNextPage() : undefined
            }
            isLoadingMore={list.isFetchingNextPage}
            panelSide={panelSide}
            onTogglePanelSide={togglePanelSide}
            isFavorite={favorites.isFavorite}
            onToggleFavorite={handleToggleFavorite}
            // 빈 목록·실패의 다음 할 일(v2 와 같은 규칙) — 지역으로 좁혔을 때만 '전체 지역에서 보기'.
            onClearArea={bbox !== null ? handleClearArea : undefined}
            onRetry={() => void list.refetch()}
            isRetrying={list.isError && list.isFetching}
          />
        </aside>

        {/* 상세 outlet.
            - xl+ : list 와 map 사이 sticky 컬럼.
            - xl- : 페이지 흐름의 일부 (자체 height 없음 → body 스크롤). */}
        {placeId && (
          <aside
            className={cn(
              'w-full bg-background',
              // xl+: sticky 별도 컬럼.
              'xl:sticky xl:top-14 xl:h-[calc(100dvh-3.5rem)] xl:w-[440px] xl:shrink-0 xl:overflow-hidden',
              panelSide === 'left' ? 'xl:border-r' : 'xl:border-l',
            )}
          >
            {/* 상세 탭 묶음은 lazy — 목록은 그대로 두고 이 패널만 로딩 표시.
                청크를 받는 동안 상세·인사이트 조회는 Warmup 이 먼저 걸어 둔다. */}
            <RestaurantDetailWarmup placeId={placeId} />
            <Suspense fallback={<div className="p-6 text-sm text-muted-foreground">Loading…</div>}>
              <Outlet context={favorites} />
            </Suspense>
          </aside>
        )}

        <section
          className={cn(
            'relative flex-1',
            // xl+: sticky 풀뷰포트 고정.
            'xl:sticky xl:top-14 xl:h-[calc(100dvh-3.5rem)]',
            // 모바일: 상세 열림 → 숨김. 그 외 map 모드일 때 fixed 풀스크린.
            mobileHasDetail
              ? 'hidden xl:block'
              : mobileView === 'map'
                ? 'fixed inset-x-0 bottom-0 top-14 z-10 xl:relative xl:inset-auto xl:bottom-auto'
                : 'hidden xl:block',
          )}
        >
          <PublicRestaurantsMap
            items={items}
            selectedPlaceId={placeId}
            zoomFocus={zoomFocus}
            appliedBbox={bbox}
            onSelectMarker={handleSelectItem}
            onResearchInArea={handleResearch}
            onClearArea={handleClearArea}
          />
        </section>
      </div>

      {/* 모바일 토글 — xl 미만 + 상세 미열림에서만 노출. fixed 로 스크롤과 무관하게
          항상 표시, map 모드 fixed 지도(z-10) 위에 떠야 하므로 z-40. */}
      {!mobileHasDetail && (
        <div className="fixed bottom-4 left-1/2 z-40 flex -translate-x-1/2 overflow-hidden rounded-full border bg-background/95 shadow-md xl:hidden">
          <Button
            type="button"
            variant={mobileView === 'list' ? 'default' : 'ghost'}
            size="sm"
            onClick={() => setMobileView('list')}
            className="rounded-none gap-1.5"
          >
            <List className="size-3.5" />
            목록 ({total})
          </Button>
          <Button
            type="button"
            variant={mobileView === 'map' ? 'default' : 'ghost'}
            size="sm"
            onClick={() => setMobileView('map')}
            className="rounded-none gap-1.5"
          >
            <MapIcon className="size-3.5" />
            지도
          </Button>
        </div>
      )}
    </div>
  );
};
