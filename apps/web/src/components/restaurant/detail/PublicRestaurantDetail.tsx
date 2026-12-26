import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { ChevronLeft, Loader2, Receipt, X } from 'lucide-react';
import {
  ApiError,
  useAuthStore,
  useRestaurantPublic,
  useRestaurantPublicInsights,
  type RestaurantFavoritesApi,
} from '@repo/shared';
import { Button } from '~/components/ui/button';
import { BusFavoriteStar } from '~/components/bus/BusFavoriteStar';
import { cn } from '~/lib/utils';
import { MealHereButton } from '~/routes/meal/MealHereButton';
import { RetryButton } from '../RetryButton';
import { AskTab } from './AskTab';
import { HomeTab } from './HomeTab';
import { InfoTab } from './InfoTab';
import { InsightsTab } from './InsightsTab';
import { MenuTab } from './MenuTab';
import { PhotosTab } from './PhotosTab';
import { ReviewsTab } from './ReviewsTab';
import { TourTab } from './TourTab';
import { TransitTab } from './TransitTab';
import { TAB_ORDER, type TabKey } from './tabs';

interface Props {
  placeId: string;
  onClose(): void;
  // 라우트 기반 사용처(공개 /restaurants/:placeId)에서 URL ?tab= 과 sync 하기
  // 위한 controlled 모드. 미지정 시 내부 state 로 동작 (admin 사이드 패널 등).
  tab?: TabKey;
  onChangeTab?(next: TabKey): void;
  // 맛집 즐겨찾기 — 페이지가 소유한 useRestaurantFavorites 를 Outlet context/
  // props 로 내려받는다(훅 직접 호출 금지 — sync 부수효과 중복 방지). 미지정
  // 사용처(admin 발견 패널)는 별 버튼이 렌더되지 않는다.
  favoritesApi?: Pick<RestaurantFavoritesApi, 'isFavorite' | 'toggle'>;
}

// 식당 상세 패널. 헤더 + sticky 탭 바 + 활성 탭 컨텐츠. 데이터 fetch 는 여기서
// 한 번씩 (detail + insights) — 탭 전환은 컨텐츠만 바뀌고 추가 호출 없음.
//
// 탭은 uncontrolled 기본: placeId 가 바뀌면 자동으로 'home' 으로 reset.
// controlled 모드(tab/onChangeTab 주입) 일 땐 부모가 URL 동기화·reset 책임.
export const PublicRestaurantDetail = ({
  placeId,
  onClose,
  tab: tabProp,
  onChangeTab: onChangeTabProp,
  favoritesApi,
}: Props) => {
  const detail = useRestaurantPublic(placeId);
  const insights = useRestaurantPublicInsights(placeId);
  const navigate = useNavigate();
  const location = useLocation();
  const isLoggedIn = useAuthStore((s) => !!s.token);
  const [internalTab, setInternalTab] = useState<TabKey>('home');
  const tab = tabProp ?? internalTab;
  // 홈/메뉴 탭에서 클릭 → 리뷰 탭으로 넘기며 적용하는 필터. 리뷰 탭이 자체
  // sentiment/sort state 를 가지므로 탭 간 공유가 필요한 tip/menu 만 여기서
  // 보관. tip/menu 는 동시 1개만 활성 — 한쪽을 고르면 다른 쪽은 해제한다.
  const [tipFilter, setTipFilter] = useState<string | null>(null);
  const [menuFilter, setMenuFilter] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (tabProp === undefined) setInternalTab('home');
  }, [placeId, tabProp]);

  // 팁/메뉴 필터는 식당이 바뀔 때만 리셋. tabProp(URL ?tab=) 변경에 묶으면
  // controlled 모드에서 "팁/메뉴 클릭 → reviews 로 전환" 시 tabProp 이 바뀌며
  // 방금 설정한 필터를 곧장 지워버린다. placeId 에만 의존시킨다.
  useEffect(() => {
    setTipFilter(null);
    setMenuFilter(null);
  }, [placeId]);

  // 탭 변경 시 스크롤을 맨 위로.
  // - admin 패널 / xl+ 컬럼: 본문 div 가 자체 scroll → scrollRef 안에서 top
  // - 모바일 라우트: 페이지(body) 스크롤 → window 로 top
  // scrollHeight 로 자체 scroll 여부 판단해 자동 분기.
  const handleChangeTab = useCallback(
    (next: TabKey) => {
      if (onChangeTabProp) onChangeTabProp(next);
      else setInternalTab(next);
      const el = scrollRef.current;
      if (el && el.scrollHeight > el.clientHeight + 1) {
        el.scrollTo({ top: 0 });
      } else {
        window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
      }
    },
    [onChangeTabProp],
  );

  const isNotFound =
    detail.isError && detail.error instanceof ApiError && detail.error.statusCode === 404;

  return (
    <div
      role="dialog"
      aria-label="식당 상세"
      className="flex h-full flex-col bg-background animate-in slide-in-from-left-4 fade-in duration-200"
    >
      {/* 식당명 헤더 + 탭바 묶음 sticky.
          본문 div 밖, detail 루트 직계 자식이라 containing block 이 detail
          루트(overflow:visible) → 모바일은 body 스크롤 기준 자연 sticky.
          top-0 으로 통일 — PublicLayout 이 모바일 상세에서 PublicTopBar 를
          숨기므로 화면 최상단에 stick. xl+/admin 은 부모 aside 가 이미
          헤더 아래 위치라 그 안에서 top-0 이 자연스럽게 그 시작점에 stick. */}
      <div className="sticky top-0 z-10 bg-background">
        <header className="flex items-center justify-between gap-2 border-b px-3 py-2.5">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={onClose}
            className="gap-1"
            aria-label="목록으로"
          >
            <ChevronLeft className="size-4" />
            <span className="hidden sm:inline">목록</span>
          </Button>
          <div className="min-w-0 flex-1 truncate text-center text-sm font-semibold">
            {detail.data?.name ?? '식당 상세'}
          </div>
          {detail.data && favoritesApi && (
            <BusFavoriteStar
              active={favoritesApi.isFavorite(placeId)}
              label={favoritesApi.isFavorite(placeId) ? '즐겨찾기에서 제거' : '즐겨찾기에 추가'}
              onToggle={() => {
                const d = detail.data;
                if (!d) return;
                favoritesApi.toggle({
                  placeId,
                  name: d.name,
                  category: d.category,
                  address: d.roadAddress ?? d.address,
                  thumbnailUrl: d.imageUrls[0] ?? null,
                  latitude: d.latitude,
                  longitude: d.longitude,
                });
              }}
            />
          )}
          {detail.data && <MealHereButton placeId={placeId} placeName={detail.data.name} />}
          {detail.data && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="gap-1"
              onClick={() => {
                // 비로그인은 로그인 페이지로 — 로그인 뒤 홈이 아니라 이 상세(같은 탭·목록 조건)로 돌아오게 지금 주소를
                // ?next= 로 넘긴다. LoginPage(safeNextPath)는 이 사이트 경로만 받는다.
                if (!isLoggedIn) {
                  const here = `${location.pathname}${location.search}`;
                  navigate(`/login?next=${encodeURIComponent(here)}`);
                  return;
                }
                navigate(`/restaurants/${placeId}/settle/new`);
              }}
              aria-label="정산하기"
              title="이 식당에서 정산하기"
            >
              <Receipt className="size-4" />
              <span className="hidden sm:inline">정산</span>
            </Button>
          )}
          <Button type="button" variant="ghost" size="icon" onClick={onClose} aria-label="닫기">
            <X className="size-4" />
          </Button>
        </header>

        {detail.data && (
          // 탭 8개('가는 법' 합류)라 좁은 패널에서 라벨이 줄바꿈될 수 있다 —
          // nowrap + 넘치면 가로 스크롤(칩 행과 동일한 패턴).
          <nav
            role="tablist"
            aria-label="식당 정보 탭"
            className="flex overflow-x-auto border-b bg-background"
          >
            {TAB_ORDER.filter((t) => t.key !== 'tour' || detail.data.tour !== null).map((t) => {
              const active = tab === t.key;
              return (
                <button
                  key={t.key}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => handleChangeTab(t.key)}
                  className={cn(
                    'relative flex-1 shrink-0 whitespace-nowrap px-3 py-2.5 text-sm font-medium transition-colors',
                    active ? 'text-foreground' : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  {t.label}
                  <span
                    className={cn(
                      'absolute inset-x-3 bottom-0 h-0.5 rounded-t bg-primary transition-opacity',
                      active ? 'opacity-100' : 'opacity-0',
                    )}
                  />
                </button>
              );
            })}
          </nav>
        )}
      </div>

      <div ref={scrollRef} className="flex-1 overflow-y-auto">
        {detail.isLoading ? (
          <div className="flex h-48 items-center justify-center text-sm text-muted-foreground">
            <Loader2 className="mr-2 size-4 animate-spin" /> 불러오는 중…
          </div>
        ) : isNotFound ? (
          <div className="flex h-48 items-center justify-center px-6 text-center text-sm text-muted-foreground">
            요청한 식당을 찾을 수 없습니다.
          </div>
        ) : detail.isError && !detail.data ? (
          // 받아 둔 상세가 있으면 다시 받기 실패여도 그대로 보여 준다 — 실패 화면은 받은 게 없을 때만.
          <div className="flex h-48 flex-col items-center justify-center gap-2 px-6 text-center text-sm text-destructive">
            상세 정보를 불러오지 못했습니다.
            <RetryButton onRetry={() => void detail.refetch()} retrying={detail.isFetching} />
          </div>
        ) : detail.data ? (
          <ActiveTab
            tab={tab}
            placeId={placeId}
            detail={detail.data}
            insights={insights.data}
            insightsLoading={insights.isLoading}
            insightsError={insights.isError && !insights.data}
            onRetryInsights={() => void insights.refetch()}
            // 실패했을 때만 읽는다 — 평소 백그라운드 재조회마다 패널이 다시 그려지지 않게.
            insightsRetrying={insights.isError && insights.isFetching}
            onChangeTab={handleChangeTab}
            tipFilter={tipFilter}
            onSelectTip={(term) => {
              setMenuFilter(null);
              setTipFilter(term);
              handleChangeTab('reviews');
            }}
            onClearTip={() => setTipFilter(null)}
            menuFilter={menuFilter}
            onSelectMenu={(name) => {
              setTipFilter(null);
              setMenuFilter(name);
              handleChangeTab('reviews');
            }}
            onClearMenu={() => setMenuFilter(null)}
          />
        ) : null}
      </div>
    </div>
  );
};

const ActiveTab = ({
  tab,
  placeId,
  detail,
  insights,
  insightsLoading,
  insightsError,
  onRetryInsights,
  insightsRetrying,
  onChangeTab,
  tipFilter,
  onSelectTip,
  onClearTip,
  menuFilter,
  onSelectMenu,
  onClearMenu,
}: {
  tab: TabKey;
  placeId: string;
  detail: NonNullable<ReturnType<typeof useRestaurantPublic>['data']>;
  insights: ReturnType<typeof useRestaurantPublicInsights>['data'];
  insightsLoading: boolean;
  insightsError: boolean;
  onRetryInsights(): void;
  insightsRetrying: boolean;
  onChangeTab(next: TabKey): void;
  tipFilter: string | null;
  onSelectTip(term: string): void;
  onClearTip(): void;
  menuFilter: string | null;
  onSelectMenu(name: string): void;
  onClearMenu(): void;
}) => {
  switch (tab) {
    case 'home':
      return (
        <HomeTab
          detail={detail}
          insights={insights}
          insightsLoading={insightsLoading}
          insightsError={insightsError}
          onRetryInsights={onRetryInsights}
          insightsRetrying={insightsRetrying}
          onChangeTab={onChangeTab}
          onSelectTip={onSelectTip}
          onSelectMenu={onSelectMenu}
        />
      );
    case 'menu':
      return (
        <MenuTab
          placeId={placeId}
          detail={detail}
          insights={insights}
          onSelectMenu={onSelectMenu}
        />
      );
    case 'reviews':
      return (
        <ReviewsTab
          placeId={placeId}
          detail={detail}
          tip={tipFilter}
          onClearTip={onClearTip}
          menu={menuFilter}
          onClearMenu={onClearMenu}
        />
      );
    case 'insights':
      return (
        <InsightsTab
          detail={detail}
          insights={insights}
          insightsLoading={insightsLoading}
          insightsError={insightsError}
          onRetryInsights={onRetryInsights}
          insightsRetrying={insightsRetrying}
          onSelectTip={onSelectTip}
          onSelectMenu={onSelectMenu}
        />
      );
    case 'ask':
      return <AskTab placeId={placeId} restaurantName={detail.name} />;
    case 'tour':
      return <TourTab placeId={placeId} detail={detail} />;
    case 'photos':
      return <PhotosTab detail={detail} />;
    case 'info':
      return <InfoTab detail={detail} />;
    case 'transit':
      return <TransitTab detail={detail} />;
  }
};
