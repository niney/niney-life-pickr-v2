import { ArrowRight, MapPin, Sparkles, Star } from 'lucide-react';
import {
  positiveRating,
  type RestaurantInsightsType,
  type RestaurantPublicDetailType,
} from '@repo/api-contract';
import { useReviewAskStore } from '@repo/shared';
import { restaurantHeroThumbnailUrl } from '@repo/utils';
import { Button } from '~/components/ui/button';
import { ImgWithFallback } from '~/components/ImgWithFallback';
import { RetryButton } from '../RetryButton';
import { ASK_SUGGESTIONS, HOME_ASK_SUGGESTION_COUNT } from './askSuggestions';
import {
  AiSummary,
  MenuGrid,
  QuickActions,
  ReviewCard,
  ScoreDistributionBars,
  TablingScoreBars,
  TablingServiceBadges,
} from './shared';
import { ParkingSummaryLine } from './ParkingSection';
import { StoreInfoBadges } from './StoreInfoBadges';
import { TourSummaryBadge, TourSummaryLine } from './TourSummaryBadge';
import type { TabKey } from './tabs';
import { useInViewOnce } from './useInViewOnce';

interface Props {
  detail: RestaurantPublicDetailType;
  insights: RestaurantInsightsType | undefined;
  insightsLoading: boolean;
  // 분석 조회가 실패해 받은 값이 없는지 — '아직 분석된 리뷰가 없습니다'로 잘못 안내하지 않게 따로 받는다.
  insightsError?: boolean;
  onRetryInsights?(): void;
  insightsRetrying?: boolean;
  onChangeTab(tab: TabKey): void;
  onSelectTip(term: string): void;
  onSelectMenu(name: string): void;
  // 이 홈 탭을 품은 화면에 실제로 있는 탭. 없는 탭으로 가는 링크(예: 어드민 상세의
  // '가는 법')는 숨기거나 누를 수 없게 그린다. 미지정이면 공개 상세의 전체 탭.
  availableTabs?: readonly TabKey[];
}

const HOME_MENU_PREVIEW = 4;
const HOME_REVIEW_PREVIEW = 3;
// 히어로 썸네일은 썸네일 프록시의 상한 폭(1200px)으로 받는다 — 모바일에선 화면 폭 전체, 어드민 상세에선 900px 안팎까지
// 넓어져서 고밀도 화면에서도 흐려지지 않게. 주소는 restaurantHeroThumbnailUrl 하나로 만든다 — 공유 링크(/r/:id) HTML 이
// 같은 주소를 미리 받아 두므로(서버 restaurant-preview) 여기서 폭·인자를 따로 바꾸면 사진을 두 번 받는다.

export const HomeTab = ({
  detail,
  insights,
  insightsLoading,
  insightsError = false,
  onRetryInsights,
  insightsRetrying = false,
  onChangeTab,
  onSelectTip,
  onSelectMenu,
  availableTabs,
}: Props) => {
  const canOpen = (tab: TabKey): boolean => !availableTabs || availableTabs.includes(tab);
  const hero = detail.imageUrls[0] ?? null;
  const representativeMenus =
    detail.menuGroups?.find((group) => group.name === '대표메뉴')?.menus ?? [];
  const previewMenuSource = representativeMenus.length > 0 ? representativeMenus : detail.menus;
  const previewMenus = previewMenuSource.slice(0, HOME_MENU_PREVIEW);
  // 분석된 리뷰 우선 — 사용자에게 가장 정보량 큰 미리보기.
  // detail.reviewsFirstPage 는 방문일 최신순인 첫 페이지(10개) — 그 안에서
  // 분석된 리뷰를 위로 한 번 더 stable sort한다.
  const previewReviews = [...detail.reviewsFirstPage]
    .sort((a, b) => Number(!!b.analysis) - Number(!!a.analysis))
    .slice(0, HOME_REVIEW_PREVIEW);
  // 둘 이상의 출처가 리뷰를 가질 때만 카드에 출처 배지를 노출 — 한 출처만
  // 있는 화면에서는 시각적 노이즈.
  const src = detail.storedReviewCount;
  const showSourceBadges =
    [src.naver, src.diningcode, src.tabling].filter((c) => c > 0).length >= 2;
  // 맨 아래 "영업 정보" 가 화면에 들어온 뒤에야 주차 한 줄 요약을 조회한다(ParkingSummaryLine 의 enabled).
  const [infoRef, infoInView] = useInViewOnce<HTMLElement>();

  const heroInner = hero ? (
    <>
      {/* 상세를 열면 가장 먼저 보이는 큰 이미지 — 원본 대신 프록시 썸네일(프록시 상한 폭)로 받고,
          첫 화면이라 lazy 를 끄고 우선순위를 올린다. 프록시가 실패하면 원본으로 되돌아간다. */}
      <ImgWithFallback
        src={restaurantHeroThumbnailUrl(hero)}
        fallbackSrc={hero}
        loading="eager"
        fetchPriority="high"
        className="size-full object-cover"
      />
      {detail.imageUrls.length > 1 && (
        <span className="absolute bottom-2 right-2 rounded-md bg-background/80 px-2 py-0.5 text-[11px] tabular-nums">
          사진 {detail.imageUrls.length}장
        </span>
      )}
    </>
  ) : null;

  return (
    <div className="space-y-4">
      {hero ? (
        canOpen('photos') ? (
          <button
            type="button"
            onClick={() => onChangeTab('photos')}
            className="relative block h-56 w-full overflow-hidden bg-muted"
            aria-label="사진 전체 보기"
          >
            {heroInner}
          </button>
        ) : (
          <div className="relative h-56 w-full overflow-hidden bg-muted">{heroInner}</div>
        )
      ) : (
        <div className="flex h-32 items-center justify-center bg-muted text-xs text-muted-foreground">
          사진이 없습니다.
        </div>
      )}

      <section className="space-y-3 px-4">
        <div>
          <h2 className="text-lg font-semibold">{detail.name}</h2>
          <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
            {detail.category && <span>{detail.category}</span>}
            <StoreInfoBadges store={detail.store} />
            <TourSummaryBadge tour={detail.tour} />
          </div>
          <SourceRatingLine detail={detail} />
          <ReviewCountLine detail={detail} />
          {detail.tabling && (
            <div className="mt-1.5">
              <TablingServiceBadges flags={detail.tabling.flags} />
            </div>
          )}
        </div>
        <QuickActions detail={detail} />
      </section>

      {detail.diningcode?.scoreDetail && (
        <section className="space-y-2 border-t px-4 pt-4">
          <ScoreDistributionBars detail={detail.diningcode.scoreDetail} />
          {detail.diningcode.descTags.length > 0 && (
            <div className="flex flex-wrap gap-1 pt-1">
              {detail.diningcode.descTags.slice(0, 6).map((t) => (
                <span
                  key={t}
                  className="rounded-full bg-muted px-2 py-0.5 text-[11px] text-muted-foreground"
                >
                  #{t}
                </span>
              ))}
            </div>
          )}
        </section>
      )}

      {detail.tabling && detail.tabling.ratings.some((r) => r.points > 0) && (
        <section className="space-y-2 border-t px-4 pt-4">
          <TablingScoreBars addon={detail.tabling} />
        </section>
      )}

      {insights && insights.analyzedCount > 0 ? (
        <section className="space-y-3 border-t px-4 pt-4">
          <SectionHead
            title="AI 분석"
            actionLabel="분석 전체 보기"
            onAction={() => onChangeTab('insights')}
            disabled={!canOpen('insights')}
          />
          <AiSummary insights={insights} onSelectTip={onSelectTip} />
        </section>
      ) : insightsLoading ? (
        <section className="border-t px-4 pt-4 text-xs text-muted-foreground">
          분석 정보 불러오는 중…
        </section>
      ) : insightsError ? (
        <section className="flex items-center justify-between gap-2 border-t px-4 pt-4 text-xs text-destructive">
          분석 정보를 불러오지 못했습니다.
          {onRetryInsights && <RetryButton onRetry={onRetryInsights} retrying={insightsRetrying} />}
        </section>
      ) : (
        <section className="border-t px-4 pt-4 text-xs text-muted-foreground">
          아직 분석된 리뷰가 없습니다.
        </section>
      )}

      {canOpen('ask') && <AskEntry detail={detail} onOpen={() => onChangeTab('ask')} />}

      {detail.tour && (
        <section className="space-y-2 border-t px-4 pt-4">
          <SectionHead
            title="여행자 방문 통계"
            actionLabel="여행자 탭 보기"
            onAction={() => onChangeTab('tour')}
            disabled={!canOpen('tour')}
          />
          <TourSummaryLine tour={detail.tour} />
        </section>
      )}

      {previewMenus.length > 0 && (
        <section className="space-y-2 border-t px-4 pt-4">
          <SectionHead
            title="대표 메뉴"
            actionLabel={`메뉴 전체 보기 (${detail.menus.length})`}
            onAction={() => onChangeTab('menu')}
            disabled={detail.menus.length <= HOME_MENU_PREVIEW || !canOpen('menu')}
          />
          <MenuGrid menus={previewMenus} insights={insights} onSelectMenu={onSelectMenu} />
        </section>
      )}

      {previewReviews.length > 0 && (
        <section className="space-y-2 border-t px-4 pt-4">
          <SectionHead
            title="대표 리뷰"
            actionLabel={`리뷰 전체 보기 (${detail.reviewCounts.all})`}
            onAction={() => onChangeTab('reviews')}
            disabled={detail.reviewCounts.all <= HOME_REVIEW_PREVIEW || !canOpen('reviews')}
          />
          <ul className="divide-y divide-border">
            {previewReviews.map((r) => (
              <li key={r.id}>
                <ReviewCard r={r} showSource={showSourceBadges} />
              </li>
            ))}
          </ul>
        </section>
      )}

      <section ref={infoRef} className="space-y-2 border-t px-4 pt-4 pb-6">
        <SectionHead
          title="영업 정보"
          actionLabel="정보 전체 보기"
          onAction={() => onChangeTab('info')}
          disabled={!canOpen('info')}
        />
        <div className="space-y-1 text-sm text-muted-foreground">
          {(detail.roadAddress || detail.address) && (
            <div className="flex gap-2">
              <MapPin className="size-4 shrink-0 mt-0.5" />
              <span className="truncate">{detail.roadAddress ?? detail.address}</span>
            </div>
          )}
          <ParkingSummaryLine
            detail={detail}
            enabled={infoInView}
            onOpen={canOpen('transit') ? () => onChangeTab('transit') : undefined}
          />
        </div>
      </section>
    </div>
  );
};

// 별점 라인 — 출처가 둘 이상이면 "★ 4.4 (네이버 4.2 · 다이닝코드 4.6 ·
// 테이블링 4.8)" 처럼 대표값 + 출처별 분리값을 함께 표시. 하나면 그 값 단독.
// 0 이하는 '별점 없음'(서버가 null 로 주지만 옛 응답 캐시에도 '★0'·'네이버 0.0' 이 뜨지 않게).
const SourceRatingLine = ({ detail }: { detail: RestaurantPublicDetailType }) => {
  const entries = [
    { label: '네이버', rating: positiveRating(detail.sources.naver?.rating) },
    { label: '다이닝코드', rating: positiveRating(detail.sources.diningcode?.rating) },
    { label: '테이블링', rating: positiveRating(detail.sources.tabling?.rating) },
  ].filter((e): e is { label: string; rating: number } => e.rating !== null);
  if (entries.length === 0) return null;
  const main = positiveRating(detail.rating) ?? entries[0]!.rating;
  return (
    <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
      <span className="inline-flex items-center gap-0.5 text-amber-600 dark:text-amber-400">
        <Star className="size-3 fill-current" />
        <span className="font-medium tabular-nums">{main.toFixed(1)}</span>
      </span>
      {entries.length >= 2 && (
        <span className="text-muted-foreground">
          {entries.map((e) => `${e.label} ${e.rating.toFixed(1)}`).join(' · ')}
        </span>
      )}
    </div>
  );
};

// 리뷰수 라인 — 사이트가 보고한 카운트를 출처별로 분리해서 표시. 둘 이상이면
// "리뷰 102 · 네이버 60 · 다이닝코드 42". 하나면 그 카운트 단독.
const ReviewCountLine = ({ detail }: { detail: RestaurantPublicDetailType }) => {
  const entries = [
    { label: '네이버', count: detail.sources.naver?.siteReviewCount ?? null },
    { label: '다이닝코드', count: detail.sources.diningcode?.siteReviewCount ?? null },
    { label: '테이블링', count: detail.sources.tabling?.siteReviewCount ?? null },
  ].filter((e): e is { label: string; count: number } => e.count !== null);
  if (entries.length === 0) return null;
  const total = entries.reduce((sum, e) => sum + e.count, 0);
  return (
    <div className="mt-0.5 text-xs text-muted-foreground">
      <span>리뷰 {total.toLocaleString()}</span>
      {entries.length >= 2 && (
        <span>
          {' · '}
          {entries.map((e) => `${e.label} ${e.count.toLocaleString()}`).join(' · ')}
        </span>
      )}
    </div>
  );
};

// 'AI 질문' 탭 입구 — 탭 줄 여섯째 칸에만 있어 거의 쓰이지 않았다(10일 2건, 공개 460곳 중 459곳 질문 가능).
// 분석 바로 아래에서 탭으로 보내고, 추천 질문을 누르면 그 질문을 바로 묻고 탭으로 간다(질문 탭의 칩과 같은 동작 —
// 답은 전역 스토어가 받아 두어 탭을 옮겨도 이어진다). 준비 안 된 가게는 질문 탭이 안내한다.
const AskEntry = ({
  detail,
  onOpen,
}: {
  detail: RestaurantPublicDetailType;
  onOpen(): void;
}) => {
  const ask = useReviewAskStore((s) => s.ask);
  return (
    <section className="space-y-2 border-t px-4 pt-4">
      <button
        type="button"
        onClick={onOpen}
        className="flex w-full items-center gap-2 rounded-lg border border-primary/30 bg-primary/5 px-3 py-2.5 text-left text-sm font-medium transition-colors hover:bg-primary/10"
      >
        <Sparkles className="size-4 shrink-0 text-primary" />
        <span className="min-w-0 flex-1">이 가게에 대해 AI 에게 물어보기</span>
        <ArrowRight className="size-4 shrink-0 text-muted-foreground" />
      </button>
      <div className="flex flex-wrap gap-1.5">
        {ASK_SUGGESTIONS.slice(0, HOME_ASK_SUGGESTION_COUNT).map((q) => (
          <button
            key={q}
            type="button"
            onClick={() => {
              void ask(detail.placeId, q, detail.name);
              onOpen();
            }}
            className="rounded-full border px-2.5 py-1 text-xs text-muted-foreground hover:bg-muted"
          >
            {q}
          </button>
        ))}
      </div>
    </section>
  );
};

const SectionHead = ({
  title,
  actionLabel,
  onAction,
  disabled,
}: {
  title: string;
  actionLabel: string;
  onAction(): void;
  disabled?: boolean;
}) => (
  <div className="flex items-center justify-between">
    <h3 className="text-sm font-semibold">{title}</h3>
    {!disabled && (
      <Button
        type="button"
        variant="ghost"
        size="sm"
        onClick={onAction}
        className="-mr-2 gap-1 text-xs"
      >
        {actionLabel}
        <ArrowRight className="size-3" />
      </Button>
    )}
  </div>
);
