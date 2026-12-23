import { useState } from 'react';
import type {
  PublicDiningcodeScoreDetailType,
  PublicTablingAddonType,
  PublicVisitorReviewType,
  RestaurantInsightsType,
  RestaurantMenuKcalItemType,
  RestaurantPublicDetailType,
  ReviewAnalysisMenuType,
} from '@repo/api-contract';
import { formatWonPrice, reviewThumbnailUrl } from '@repo/utils';
import {
  ExternalLink,
  Lightbulb,
  Loader2,
  Navigation,
  Phone,
  Share2,
  Sparkles,
} from 'lucide-react';
import { toast } from 'sonner';
import { Badge } from '~/components/ui/badge';
import { Button } from '~/components/ui/button';
import { ImgWithFallback } from '~/components/ImgWithFallback';
import { cn } from '~/lib/utils';
import { useNaverPlaceHref } from '~/lib/useNaverPlaceHref';
import { Lightbox } from '~/components/Lightbox';

// 패널 탭들에서 공유하는 시각 요소. 데이터 fetch 는 root 에서, 여기는 순수
// 표시용.

export const QuickActions = ({ detail }: { detail: RestaurantPublicDetailType }) => {
  const naverPlaceHref = useNaverPlaceHref(detail);
  const naverLink = `https://map.naver.com/p/search/${encodeURIComponent(detail.name)}`;
  const dirLink =
    detail.latitude !== null && detail.longitude !== null
      ? `https://map.naver.com/p/directions/-/${detail.longitude},${detail.latitude},${encodeURIComponent(detail.name)}/-/transit?c=15`
      : naverLink;
  const shareUrl = `${window.location.origin}/r/${encodeURIComponent(detail.placeId)}`;

  const handleShare = async () => {
    try {
      if (navigator.share) {
        await navigator.share({ title: detail.name, url: shareUrl });
        return;
      }
      await navigator.clipboard.writeText(shareUrl);
      toast.success('공유 링크를 복사했어요');
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      try {
        await navigator.clipboard.writeText(shareUrl);
        toast.success('공유 링크를 복사했어요');
      } catch {
        toast.error('공유 링크를 복사하지 못했어요');
      }
    }
  };
  return (
    <div className="flex flex-wrap gap-2">
      <a href={dirLink} target="_blank" rel="noreferrer">
        <Button type="button" size="sm" className="gap-1">
          <Navigation className="size-3.5" />
          길찾기
        </Button>
      </a>
      <a href={naverPlaceHref} target="_blank" rel="noreferrer">
        <Button type="button" size="sm" variant="outline" className="gap-1">
          <ExternalLink className="size-3.5" />
          네이버 지도
        </Button>
      </a>
      {detail.phone && (
        <a href={`tel:${detail.phone}`}>
          <Button type="button" size="sm" variant="outline" className="gap-1">
            <Phone className="size-3.5" />
            전화
          </Button>
        </a>
      )}
      <Button
        type="button"
        size="sm"
        variant="outline"
        className="gap-1"
        onClick={handleShare}
        title="공유"
        aria-label="공유"
      >
        <Share2 className="size-3.5" />
        공유
      </Button>
    </div>
  );
};

export const AiSummary = ({
  insights,
  onSelectTip,
}: {
  insights: RestaurantInsightsType;
  // 주어지면 방문 팁을 클릭 가능한 버튼으로 렌더해 리뷰 필터로 연결한다.
  // (홈 탭에서만 주입 — 인사이트 탭은 정적 목록 유지.)
  onSelectTip?: (term: string) => void;
}) => {
  const dist = insights.sentimentDistribution;
  const total = dist.positive + dist.negative + dist.neutral + dist.mixed;
  const pct = (n: number) => (total > 0 ? (n / total) * 100 : 0);
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-3">
        <Stat
          label="평균 만족도"
          value={
            insights.avgSatisfactionScore !== null
              ? `${insights.avgSatisfactionScore.toFixed(1)} / 5`
              : '—'
          }
        />
        <Stat
          label="평균 감정 점수"
          value={insights.avgSentimentScore !== null ? insights.avgSentimentScore.toFixed(2) : '—'}
          hint="-1(부정) ~ +1(긍정)"
        />
      </div>

      {total > 0 && (
        <div>
          <div className="flex h-2 w-full overflow-hidden rounded-full bg-muted">
            <div className="bg-emerald-500" style={{ width: `${pct(dist.positive)}%` }} />
            <div className="bg-zinc-400" style={{ width: `${pct(dist.neutral)}%` }} />
            <div className="bg-amber-400" style={{ width: `${pct(dist.mixed)}%` }} />
            <div className="bg-rose-500" style={{ width: `${pct(dist.negative)}%` }} />
          </div>
          <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-muted-foreground">
            <span className="text-emerald-600 dark:text-emerald-400">긍정 {dist.positive}</span>
            <span>중립 {dist.neutral}</span>
            <span className="text-amber-600 dark:text-amber-400">혼합 {dist.mixed}</span>
            <span className="text-rose-600 dark:text-rose-400">부정 {dist.negative}</span>
            <span>· 총 {total}</span>
          </div>
        </div>
      )}

      {insights.topKeywords.length > 0 && (
        <div className="space-y-1">
          <div className="text-xs text-muted-foreground">자주 언급되는 키워드</div>
          <div className="flex flex-wrap gap-1.5">
            {insights.topKeywords.slice(0, 12).map((k) => (
              <Badge key={k.term} variant="secondary" className="text-[11px]">
                {k.term} ·{k.count}
              </Badge>
            ))}
          </div>
        </div>
      )}

      {insights.topTips.length > 0 && (
        <div className="space-y-1">
          <div className="text-xs text-muted-foreground">방문 팁</div>
          {onSelectTip ? (
            <ul className="space-y-0.5 text-xs">
              {insights.topTips.slice(0, 8).map((t) => (
                <li key={t.term}>
                  <button
                    type="button"
                    onClick={() => onSelectTip(t.term)}
                    className="inline text-left underline-offset-2 hover:text-foreground hover:underline"
                    title={`"${t.term}" 팁이 달린 리뷰 보기`}
                  >
                    · {t.term}
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <ul className="space-y-0.5 text-xs">
              {insights.topTips.slice(0, 8).map((t) => (
                <li key={t.term}>· {t.term}</li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
};

const Stat = ({ label, value, hint }: { label: string; value: string; hint?: string }) => (
  <div className="rounded-md border bg-muted/30 p-2.5">
    <div className="text-[11px] text-muted-foreground">{label}</div>
    <div className="text-lg font-semibold tabular-nums">{value}</div>
    {hint && <div className="text-[10px] text-muted-foreground">{hint}</div>}
  </div>
);

// 메뉴 칼로리 칩 문구 — 1인분이면 "1인분 약 244kcal", 아니면 "100g당 약 467kcal".
const KCAL_BASIS_LABEL: Record<RestaurantMenuKcalItemType['basis'], string> = {
  per_serving: '1인분',
  per_100g: '100g당',
  per_100ml: '100ml당',
  components: '구성',
};

const MenuKcalChip = ({ item }: { item: RestaurantMenuKcalItemType }) => {
  const basis = KCAL_BASIS_LABEL[item.basis];
  if (item.basis === 'components') {
    // "문어+소라+새우장" 세트 — 구성요소별로. 분량을 모르니 합계는 전부 1인분일 때만.
    const parts = item.parts ?? [];
    const lines = parts.map((p) => `${p.name}: ${KCAL_BASIS_LABEL[p.basis]} 약 ${p.kcal.toLocaleString('ko-KR')}kcal (${p.foodName})`);
    const missing = (item.partsTotal ?? parts.length) - parts.length;
    const title = [
      item.partsEstimated ? '구성은 메뉴명으로 AI 가 추정했습니다 — 실제 구성과 다를 수 있습니다' : null,
      ...lines,
      missing > 0 ? `그 외 ${missing}개 구성은 판정하지 못했습니다` : null,
      '식약처 식품영양성분 DB 추정치',
    ]
      .filter(Boolean)
      .join('\n');
    const prefix = item.partsEstimated ? 'AI 추정 구성' : '구성';
    return (
      <span
        className="inline-flex items-center rounded bg-violet-500/10 px-1.5 py-0.5 text-[10px] font-medium tabular-nums text-violet-700 dark:text-violet-400"
        title={title}
      >
        {item.kcal !== null
          ? `${item.partsEstimated ? 'AI 추정 ' : ''}세트 약 ${item.kcal.toLocaleString('ko-KR')}kcal`
          : `${prefix} ${parts.length}${missing > 0 ? `/${item.partsTotal}` : ''}개 칼로리`}
      </span>
    );
  }
  const kcalText = (item.kcal ?? 0).toLocaleString('ko-KR');
  // 100g당 항목은 숫자 하나만 보여 준다: 메뉴명 중량이 있으면 그 양("150g 약 461kcal", 가정 없음), 없으면 기준
  // 중량 환산("1인분 약 1,095kcal (500g)"). 100g당 값과 기준 중량은 툴팁으로. 기준 환산은 추정이라 테두리 칩.
  const portion = item.basis !== 'per_serving' ? item.portion : undefined;
  const stated = portion?.basis === 'stated' ? portion : undefined;
  const typical = portion?.basis === 'typical' ? portion : undefined;
  const fmt = (n: number): string => n.toLocaleString('ko-KR');
  const label = stated
    ? `${stated.grams}${stated.unit ?? 'g'} 약 ${fmt(stated.kcal)}kcal`
    : typical
      ? `1인분 약 ${fmt(typical.kcal)}kcal (${typical.grams}${typical.unit ?? 'g'})`
      : // 업체 제공 값은 메뉴에 적힌 양 전체(한 개·N조각)라 '1인분'을 붙이지 않는다.
        item.matchedBy === 'brand'
        ? `약 ${kcalText}kcal`
        : `${basis} 약 ${kcalText}kcal`;
  const portionNote = stated
    ? ` · 100g당 ${kcalText}kcal`
    : typical
      ? ` · 1인분 기준 중량 ${typical.grams}${typical.unit ?? 'g'} 으로 환산 · 100g당 ${kcalText}kcal`
      : '';
  const reference = item.nutritionFrom
    ? `${item.foodName} (${item.nutritionFrom} 기준 추정)`
    : item.foodName;
  const shape = typical
    ? 'border border-current/40 bg-transparent'
    : item.matchedBy === 'web'
      ? 'bg-sky-500/10'
      : 'bg-amber-500/10';
  const tone =
    item.matchedBy === 'web' ? 'text-sky-700 dark:text-sky-400' : 'text-amber-700 dark:text-amber-400';
  if (item.matchedBy === 'brand') {
    return (
      <span
        className={`inline-flex items-center rounded px-1.5 py-0.5 text-[10px] font-medium tabular-nums ${shape} ${tone}`}
        title={item.nutritionFrom ? `${item.nutritionFrom} 기준 추정치` : item.foodName}
      >
        {label}
      </span>
    );
  }
  if (item.matchedBy === 'web') {
    // 카탈로그 밖 음식 — 웹 실측 집계. 출처가 다르니 문구·색을 구분한다.
    return (
      <span
        className={`inline-flex items-center rounded px-1.5 py-0.5 text-[10px] font-medium tabular-nums ${shape} ${tone}`}
        title={`${item.foodName} · ${item.nutritionFrom ?? '웹 실측'} 기준 추정치${portionNote}`}
      >
        웹 추정 {label}
      </span>
    );
  }
  const how = item.matchedBy === 'llm' ? 'AI 가 연결한 음식' : '기준';
  return (
    <span
      className={`inline-flex items-center rounded px-1.5 py-0.5 text-[10px] font-medium tabular-nums ${shape} ${tone}`}
      title={`${reference} ${how} · 식약처 식품영양성분 DB 추정치${portionNote}`}
    >
      {label}
    </span>
  );
};

export const MenuGrid = ({
  menus,
  insights,
  // 메뉴명 → 칼로리 판정. 없는 이름은 칩을 그리지 않는다(애매한 메뉴는 서버가 이미 뺐다).
  kcalByName,
  // 주어지면 멘션 통계가 있는 메뉴를 클릭 가능하게 렌더해 리뷰 필터로 연결.
  // 멘션 없는(stats 없는) 메뉴는 클릭해도 결과가 비므로 정적 카드로 둔다.
  onSelectMenu,
  // 메뉴명 → 등록 가격과 다른 메뉴판 사진 가격(사진이 등록 메뉴 업데이트보다 최신일 때만 서버가 준다).
  boardPriceByName,
}: {
  menus: RestaurantPublicDetailType['menus'];
  insights: RestaurantInsightsType | undefined;
  kcalByName?: ReadonlyMap<string, RestaurantMenuKcalItemType>;
  onSelectMenu?(name: string): void;
  boardPriceByName?: ReadonlyMap<string, { price: string; uploadedOn: string }>;
}) => {
  const mentionByName = new Map<string, { positive: number; negative: number; count: number }>();
  if (insights) {
    for (const m of insights.topMenus) mentionByName.set(m.name, m);
  }
  const [lightbox, setLightbox] = useState<{ images: string[]; index: number } | null>(null);
  return (
    <div>
      <ul className="divide-y divide-border">
        {menus.map((m, idx) => {
          const stats = mentionByName.get(m.name);
          const kcal = kcalByName?.get(m.name);
          const boardPrice = boardPriceByName?.get(m.name);
          const clickable = !!onSelectMenu && !!stats;
          const text = (
            <>
              <div className="flex items-baseline justify-between gap-2">
                <span className="truncate text-sm font-medium">{m.name}</span>
                {m.recommend && (
                  <Badge variant="secondary" className="text-[10px]">
                    추천
                  </Badge>
                )}
              </div>
              {(m.price || kcal) && (
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs tabular-nums text-muted-foreground">
                  {m.price && <span>{formatWonPrice(m.price)}</span>}
                  {kcal && <MenuKcalChip item={kcal} />}
                </div>
              )}
              {boardPrice && (
                <div
                  className="text-[11px] tabular-nums text-amber-700 dark:text-amber-400"
                  title="가게가 올린 메뉴판 사진의 가격 — 등록 메뉴보다 최근 사진이에요"
                >
                  메뉴판 사진 {formatWonPrice(boardPrice.price)} · {boardPrice.uploadedOn}
                </div>
              )}
              {m.description && (
                <div className="line-clamp-2 text-xs text-muted-foreground">{m.description}</div>
              )}
              {stats && (
                <div className="mt-1 text-[11px] tabular-nums text-muted-foreground">
                  <span className="text-emerald-600 dark:text-emerald-400">+{stats.positive}</span>
                  <span className="mx-1">/</span>
                  <span className="text-rose-600 dark:text-rose-400">-{stats.negative}</span>
                  <span className="ml-1">· {stats.count}회 언급</span>
                </div>
              )}
            </>
          );
          // 카드 전체가 아니라 영역을 둘로 나눈다: 썸네일=사진 확대(라이트박스),
          // 텍스트 영역=리뷰 필터. 한 카드에서 두 동작이 겹치지 않게.
          return (
            <li key={`${m.name}-${idx}`} className="flex gap-2 py-2.5">
              {m.imageUrls[0] && (
                <button
                  type="button"
                  onClick={() => setLightbox({ images: m.imageUrls, index: 0 })}
                  className="relative size-14 shrink-0 overflow-hidden rounded"
                  aria-label={`"${m.name}" 메뉴 사진 크게 보기`}
                >
                  {/* 원본(1,000~3,000px, 최대 2MB 급)을 56px 칸에 그대로 그리면 스크롤마다
                      디코딩이 터져 버벅인다 — 프록시로 112px(2x)까지 줄여 받는다. */}
                  <ImgWithFallback
                    src={reviewThumbnailUrl(m.imageUrls[0], 112)}
                    fallbackSrc={m.imageUrls[0]}
                    width={56}
                    height={56}
                    className="size-14 rounded object-cover transition-opacity hover:opacity-90"
                  />
                  {m.imageUrls.length > 1 && (
                    <span className="absolute bottom-0.5 right-0.5 rounded bg-black/60 px-1 text-[9px] font-medium tabular-nums text-white">
                      {m.imageUrls.length}
                    </span>
                  )}
                </button>
              )}
              {clickable ? (
                <button
                  type="button"
                  onClick={() => onSelectMenu!(m.name)}
                  className="min-w-0 flex-1 rounded text-left transition-colors hover:bg-primary/5"
                  aria-label={`"${m.name}" 메뉴가 언급된 리뷰 보기`}
                >
                  {text}
                </button>
              ) : (
                <div className="min-w-0 flex-1">{text}</div>
              )}
            </li>
          );
        })}
      </ul>
      {lightbox && (
        <Lightbox
          images={lightbox.images}
          index={lightbox.index}
          onChangeIndex={(i) => setLightbox((p) => (p ? { ...p, index: i } : p))}
          onClose={() => setLightbox(null)}
        />
      )}
    </div>
  );
};

type ReviewSentimentKey = 'positive' | 'neutral' | 'negative' | 'mixed';

const SENTIMENT_LABEL: Record<ReviewSentimentKey, string> = {
  positive: '긍정',
  neutral: '중립',
  negative: '부정',
  mixed: '혼합',
};

// 만족도 칩 — sentiment 색 도트(원형 마커) + 환산 점수. 카드 좌측 컬러바를
// 대체하는 시그널 — 도트만으로 sentiment 즉시 식별, 점수로 정도 확인.
// aria-label 에 텍스트 라벨까지 실어 스크린리더 친화. 어드민 리뷰 행도 같이 쓴다.
export const SatisfactionChip = ({
  sentiment,
  score,
}: {
  sentiment: ReviewSentimentKey;
  score: number;
}) => (
  <span
    aria-label={`${SENTIMENT_LABEL[sentiment]} ${score}점`}
    className={cn(
      'inline-flex shrink-0 items-center gap-1 rounded-full px-1.5 py-0.5 text-[11px] font-medium leading-none',
      sentiment === 'positive' &&
        'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-200',
      sentiment === 'negative' &&
        'bg-rose-100 text-rose-800 dark:bg-rose-900/40 dark:text-rose-200',
      sentiment === 'mixed' &&
        'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200',
      sentiment === 'neutral' && 'bg-muted text-muted-foreground',
    )}
  >
    <span
      aria-hidden
      className={cn(
        'size-2 rounded-full',
        sentiment === 'positive' && 'bg-emerald-500',
        sentiment === 'negative' && 'bg-rose-500',
        sentiment === 'mixed' && 'bg-amber-500',
        sentiment === 'neutral' && 'bg-muted-foreground/50',
      )}
    />
    <span className="tabular-nums">{score}</span>
  </span>
);

// 다이닝코드 scoreDetail 의 5점 만점 카테고리별 분포 바.
// 홈 탭의 별점 영역과 정보 탭 모두에서 사용 — 컴팩트 표시.
// 모든 값이 null/0 이면 컴포넌트 자체가 null 반환.
export const ScoreDistributionBars = ({
  detail,
  showHeader = true,
}: {
  detail: PublicDiningcodeScoreDetailType;
  showHeader?: boolean;
}) => {
  const items: Array<{ label: string; value: number | null }> = [
    { label: '맛', value: detail.taste },
    { label: '서비스', value: detail.service },
    { label: '가격', value: detail.price },
    { label: '청결', value: detail.clean },
  ];
  const visible = items.filter((it) => it.value !== null && it.value > 0);
  if (visible.length === 0) return null;
  return (
    <div className="space-y-2">
      {showHeader && (
        <div className="flex items-baseline justify-between text-xs">
          <span className="font-semibold text-foreground">다이닝코드 점수 분포</span>
          {detail.reviewTotal > 0 && (
            <span className="text-muted-foreground tabular-nums">
              리뷰 {detail.reviewTotal.toLocaleString()}
            </span>
          )}
        </div>
      )}
      <ul className="space-y-1">
        {visible.map((it) => (
          <li key={it.label} className="flex items-center gap-2 text-xs">
            <span className="w-12 text-muted-foreground">{it.label}</span>
            <div className="relative h-2 flex-1 overflow-hidden rounded bg-muted">
              <div
                className="absolute inset-y-0 left-0 bg-primary/70"
                style={{
                  width: `${Math.min(100, ((it.value ?? 0) / 5) * 100)}%`,
                }}
              />
            </div>
            <span className="w-8 text-right font-medium tabular-nums">
              {(it.value ?? 0).toFixed(1)}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
};

// 출처 배지 — 여러 출처가 섞인 리스트에서 한 줄로 출처 식별. 카드 또는 행의
// 헤더에 작게 배치. 단일 출처만 있을 때 호출자가 표시 여부를 결정.
const SOURCE_BADGE_STYLE: Record<'naver' | 'diningcode' | 'tabling', string> = {
  naver: 'bg-[var(--tonal-green-bg)] text-[var(--tonal-green-fg)]',
  diningcode: 'bg-[var(--tonal-violet-bg)] text-[var(--tonal-violet-fg)]',
  tabling: 'bg-[var(--tonal-blue-bg)] text-[var(--tonal-blue-fg)]',
};
const SOURCE_BADGE_LABEL: Record<'naver' | 'diningcode' | 'tabling', string> = {
  naver: '네이버',
  diningcode: '다이닝코드',
  tabling: '테이블링',
};
export const SourceBadge = ({
  source,
}: {
  source: 'naver' | 'diningcode' | 'tabling';
}) => (
  <span
    className={cn(
      'inline-flex shrink-0 items-center rounded-full px-1.5 py-0 text-[10px] font-medium leading-4',
      SOURCE_BADGE_STYLE[source],
    )}
  >
    {SOURCE_BADGE_LABEL[source]}
  </span>
);

// 테이블링 서비스 가용 배지 — 예약/웨이팅 등 켜진 플래그만 나열. 전부
// 꺼져 있으면 null. 헤더(홈 탭)와 정보 탭에서 공유.
const TABLING_FLAG_LABELS: Array<{
  key: keyof PublicTablingAddonType['flags'];
  label: string;
}> = [
  { key: 'useReservation', label: '예약' },
  { key: 'useWaiting', label: '웨이팅' },
  { key: 'useRemoteWaiting', label: '원격 웨이팅' },
  { key: 'useTakeOut', label: '포장' },
  { key: 'useOnSiteOrder', label: '현장주문' },
];
export const TablingServiceBadges = ({
  flags,
}: {
  flags: PublicTablingAddonType['flags'];
}) => {
  const active = TABLING_FLAG_LABELS.filter((f) => flags[f.key]);
  if (active.length === 0) return null;
  return (
    <div className="flex flex-wrap items-center gap-1">
      {active.map((f) => (
        <span
          key={f.key}
          title={`테이블링에서 ${f.label} 이용 가능`}
          className="inline-flex shrink-0 items-center rounded-full bg-[var(--tonal-blue-bg)] px-1.5 py-0.5 text-[10px] font-medium leading-4 text-[var(--tonal-blue-fg)]"
        >
          {f.label}
        </span>
      ))}
    </div>
  );
};

// 테이블링 4축 항목 평점(맛/분위기/서비스/청결) 분포 바 — DC 의
// ScoreDistributionBars 와 같은 시각 언어. 점수가 전부 0/없으면 null.
export const TablingScoreBars = ({ addon }: { addon: PublicTablingAddonType }) => {
  const visible = addon.ratings.filter((r) => r.points > 0);
  if (visible.length === 0) return null;
  return (
    <div className="space-y-2">
      <div className="flex items-baseline justify-between text-xs">
        <span className="font-semibold text-foreground">테이블링 점수 분포</span>
        {addon.favoriteCount !== null && addon.favoriteCount > 0 && (
          <span className="text-muted-foreground tabular-nums">
            즐겨찾기 {addon.favoriteCount.toLocaleString()}
          </span>
        )}
      </div>
      <ul className="space-y-1">
        {visible.map((r) => (
          <li key={r.category} className="flex items-center gap-2 text-xs">
            <span className="w-12 text-muted-foreground">{r.category}</span>
            <div className="relative h-2 flex-1 overflow-hidden rounded bg-muted">
              <div
                className="absolute inset-y-0 left-0 bg-primary/70"
                style={{ width: `${Math.min(100, (r.points / 5) * 100)}%` }}
              />
            </div>
            <span className="w-8 text-right font-medium tabular-nums">
              {r.points.toFixed(1)}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
};

// 리뷰 분석의 언급 메뉴·팁·키워드 — 공개 ReviewCard 와 어드민 리뷰 행이 같은 모양으로 그린다.
export const ReviewAnalysisDetails = ({
  menus,
  tips,
  keywords,
}: {
  menus: ReviewAnalysisMenuType[];
  tips: string[];
  keywords: string[];
}) => (
  <>
    {/* 언급 메뉴 — 각 메뉴별 sentiment 색 좌측 stripe + 메뉴명 + traits.
        여러 메뉴가 있어도 한 메뉴당 한 줄이라 시각적으로 가장 무거운 시그널
        (행 자체) 으로 도드라진다. neutral 은 muted, positive/negative 는
        색 stripe. */}
    {menus.length > 0 && (
      <ul className="mt-2 space-y-1">
        {menus.map((m, i) => (
          <li
            key={`${m.name}-${i}`}
            className={cn(
              'border-l-2 pl-2 text-xs',
              m.sentiment === 'positive'
                ? 'border-emerald-500'
                : m.sentiment === 'negative'
                  ? 'border-rose-500'
                  : 'border-muted-foreground/30',
            )}
          >
            <span className="font-semibold text-foreground">{m.name}</span>
            {m.traits.length > 0 && (
              <span className="ml-1.5 text-muted-foreground">{m.traits.join(' · ')}</span>
            )}
          </li>
        ))}
      </ul>
    )}
    {/* 팁 — 짧은 노하우/조언. 조용한 quote 톤(muted 박스 + 💡). 메뉴와
        시각 무게가 겹치지 않도록 의도적으로 차분하게. */}
    {tips.length > 0 && (
      <ul className="mt-2 space-y-1 rounded-md bg-muted/40 p-2">
        {tips.map((t, i) => (
          <li key={i} className="flex items-start gap-1.5 text-xs text-muted-foreground">
            <Lightbulb className="mt-0.5 size-3 shrink-0 text-amber-500" />
            <span>{t}</span>
          </li>
        ))}
      </ul>
    )}
    {keywords.length > 0 && (
      <div className="mt-1.5 flex flex-wrap gap-1">
        {keywords.slice(0, 8).map((k) => (
          <span
            key={k}
            className="rounded-full bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground"
          >
            {k}
          </span>
        ))}
      </div>
    )}
  </>
);

export const ReviewCard = ({
  r,
  showSource = false,
  canResummarize = false,
  isResummarizing = false,
  onResummarize,
}: {
  r: PublicVisitorReviewType;
  // 머지 응답이 두 출처를 모두 가질 때만 true — 한 출처만 있는 경우엔 배지가
  // 시각적 노이즈가 되므로 호출자가 숨긴다.
  showSource?: boolean;
  // 어드민 전용 — true 면 AI 요약 자리에 "재요약" 버튼을 노출한다.
  canResummarize?: boolean;
  // 이 리뷰가 재요약 큐에 올라가 결과를 기다리는 중.
  isResummarizing?: boolean;
  // 재요약 버튼 클릭 — 호출자가 모델 선택 팝업을 연다.
  onResummarize?(): void;
}) => {
  // 이미지 lightbox 인덱스. null 이면 닫힘. 카드별 독립 상태라 다른 리뷰
  // 카드의 lightbox 와 간섭하지 않는다.
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  const authorLabel = r.authorName ?? '익명';
  return (
    // 테두리 없는 평면 행 — 항목 사이는 부모 ul 의 divide-y 로 구분. sentiment
    // 시각화는 헤더의 SatisfactionChip (컬러 도트 + 점수) 한 곳으로 집중.
    <div className="py-3">
      <div className="flex items-baseline justify-between gap-2 text-xs text-muted-foreground">
        <div className="flex items-center gap-1.5">
          {showSource && <SourceBadge source={r.source} />}
          {/* 테이블링 리뷰는 예약/웨이팅 실사용자만 작성 가능 — 신뢰 시그널이라
              출처 배지와 무관하게 항상 노출. */}
          {r.source === 'tabling' && (
            <span
              title="테이블링 예약/웨이팅 방문자만 작성할 수 있는 리뷰"
              className="inline-flex shrink-0 items-center rounded-full border border-[var(--tonal-blue-fg)]/30 px-1.5 py-0 text-[10px] font-medium leading-4 text-[var(--tonal-blue-fg)]"
            >
              방문 인증
            </span>
          )}
          <span>{authorLabel}</span>
          {/* 만족도 칩 — 이모지 + LLM 환산 별점(1~5). sentiment 색을 칩 배경에도
              실어 카드 좌측 컬러바와 짝이 맞게. 모바일 0.1초 스캔용. */}
          {r.analysis && (
            <SatisfactionChip
              sentiment={r.analysis.sentiment}
              score={r.analysis.satisfactionScore}
            />
          )}
        </div>
        <span>{r.visitedAt ?? r.fetchedAt.slice(0, 10)}</span>
      </div>
      {/* AI 요약(추천) 자리 — 어드민에겐 같은 줄에 "재요약" 버튼을 붙여
          다른 모델로 이 리뷰만 1회성 재요약하게 한다. */}
      {(r.analysis || canResummarize) && (
        <div className="mt-1 flex items-start justify-between gap-2">
          {r.analysis ? (
            <div className="text-sm font-medium">{r.analysis.text}</div>
          ) : (
            <div className="text-xs italic text-muted-foreground">AI 요약 없음</div>
          )}
          {canResummarize && (
            <button
              type="button"
              onClick={onResummarize}
              disabled={isResummarizing}
              title="다른 모델로 이 리뷰만 다시 요약"
              className="inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] text-muted-foreground transition-colors hover:bg-accent disabled:opacity-60"
            >
              {isResummarizing ? (
                <Loader2 className="size-3 animate-spin" />
              ) : (
                <Sparkles className="size-3" />
              )}
              {isResummarizing ? '재요약 중' : '재요약'}
            </button>
          )}
        </div>
      )}
      <div className="mt-1 whitespace-pre-line text-xs text-muted-foreground">{r.body}</div>
      {r.imageUrls.length > 0 && (
        // 사진만 부모 패딩(px-4=16)을 음수 마진으로 뚫어 화면 좌우 끝까지(full-bleed).
        // 첫·마지막은 px-4 로 콘텐츠와 정렬. snap-x + snap-start 로 한 장씩 정렬.
        // iOS pull-to-refresh 와 가로 스크롤 충돌 방지: overscroll-x-contain.
        <div
          className={cn(
            '-mx-4 mt-2 flex gap-1.5 overflow-x-auto overscroll-x-contain px-4',
            'snap-x snap-mandatory',
            '[scrollbar-width:none] [&::-webkit-scrollbar]:hidden',
          )}
        >
          {r.imageUrls.map((u, i) => (
            <button
              key={i}
              type="button"
              onClick={() => setLightboxIndex(i)}
              aria-label={`${authorLabel} 리뷰 ${i + 1}번 사진 크게 보기`}
              // 사진은 높이만 고정(h-56)이고 폭은 원본 비율을 따른다. 받기 전엔 비율을 몰라 폭이 0 이
              // 되는데, 그러면 한 리뷰의 사진이 전부 화면 안에 겹쳐 있는 셈이라 lazy 가 듣지 않고 한꺼번에
              // 받는다. `aspect-ratio: auto 4/3` 은 받기 전에만 4:3 으로 자리를 잡고, 받은 뒤엔 원본 비율을
              // 쓴다(최종 모양은 그대로). 실패 placeholder(div)엔 걸지 않게 img 에만 건다.
              className="shrink-0 snap-start overflow-hidden rounded bg-muted [&>img]:[aspect-ratio:auto_4/3]"
            >
              <ImgWithFallback
                src={reviewThumbnailUrl(u, 480)}
                fallbackSrc={u}
                className="h-56 w-auto object-cover transition-transform active:scale-95 sm:h-64"
              />
            </button>
          ))}
        </div>
      )}
      {r.analysis && (
        <ReviewAnalysisDetails
          menus={r.analysis.menus}
          tips={r.analysis.tips}
          keywords={r.analysis.keywords}
        />
      )}
      {lightboxIndex !== null && r.imageUrls.length > 0 && (
        <Lightbox
          images={r.imageUrls}
          index={lightboxIndex}
          onChangeIndex={setLightboxIndex}
          onClose={() => setLightboxIndex(null)}
        />
      )}
    </div>
  );
};
