import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Dices, Star } from 'lucide-react';
import { positiveRating } from '@repo/api-contract';
import {
  computeBboxAround,
  formatBbox,
  formatDistanceM,
  haversineM,
  pickRandom,
  reviewThumbnailUrl,
  shuffle,
} from '@repo/utils';
import {
  useAuthStore,
  useRestaurantSmartPick,
  useRestaurantsPublic,
  useUserLocation,
  type RestaurantFavoritesApi,
} from '@repo/shared';
import { Button } from '~/components/ui/button';
import { Card, CardContent } from '~/components/ui/card';
import { ImgWithFallback } from '~/components/ImgWithFallback';
import { cn } from '~/lib/utils';
import { CATEGORY_CHIPS } from './PublicRestaurantList';
import { SlotMachineReel } from './SlotMachineReel';

// 홈 히어로 — "오늘 뭐 먹지?" 슬롯머신 픽.
//
// 파이프라인: 공개 목록(카테고리 필터, 최대 200)으로 후보 풀을 로드 → 후보
// placeId 전부를 공개 smart-pick 에 넘겨 서버가 분석 점수 가중 랜덤으로 선택 →
// 결과는 이미 로드된 목록 행에서 매칭해 썸네일·평점을 보강(추가 조회 없음).
// 서버가 picked:null(분석된 후보 없음)이면 클라 균등 랜덤으로 폴백하고 뱃지로
// 알린다 — 굴렸는데 아무것도 안 나오는 경험을 만들지 않는다.
//
// 슬롯 상태 전이는 전부 이벤트 핸들러(클릭/뮤테이션 콜백/transitionend)에서
// 일어난다 — useEffect 없음. 릴 리셋은 정지 직후 transition-none 커밋으로 처리.

type Phase = 'idle' | 'spinning' | 'done';

interface ReelState {
  rows: string[];
  position: number;
  animate: boolean;
}

interface PickOutcome {
  placeId: string;
  name: string;
  // 서버 가중 픽이 아니라 클라 균등 랜덤 폴백이었는지 — 결과 카드에 뱃지.
  uniform: boolean;
}

const IDLE_REEL: ReelState = { rows: ['?'], position: 0, animate: false };

// 릴에 태울 중간 행 수 — 스크롤 길이(연출 시간 동안 지나가는 이름 수).
const SPIN_ROWS = 18;

// "내 주변" 반경(km) — 공개 맛집 페이지 첫 진입 자동 검색과 동일(±1.5km).
const NEAR_ME_KM = 1.5;

export const SmartPickSection = ({
  favorites,
}: {
  // 홈이 소유한 useRestaurantFavorites — "즐겨찾기에서 뽑기" 모드용(선택).
  favorites?: RestaurantFavoritesApi;
}) => {
  const [category, setCategory] = useState<string | null>(null);
  const [fromFavorites, setFromFavorites] = useState(false);
  const [nearMe, setNearMe] = useState(false);
  // 여행자 만족 기준 — 여행로그(AI 허브 71780) 보정 만족도만 가중치로. 기본은 balanced(리뷰 AI + 여행자 점수 평균).
  // 여행로그는 관리자에게만(2026-12-27, AI 허브 서면 확인 전까지) — 서버도 관리자가 아니면 여행자 점수를 쓰지 않는다.
  const isAdmin = useAuthStore((s) => s.user?.role === 'ADMIN');
  const [travelerChoice, setTravelerMode] = useState(false);
  const travelerMode = isAdmin && travelerChoice;
  const [phase, setPhase] = useState<Phase>('idle');
  const [reel, setReel] = useState<ReelState>(IDLE_REEL);
  const [outcome, setOutcome] = useState<PickOutcome | null>(null);

  // "내 주변" — 홈 진입만으로 권한 prompt 를 띄우지 않도록 auto:false, 토글
  // 시에만 refetch. 카테고리와 조합 가능(둘 다 공개 목록 쿼리 필터).
  const userLoc = useUserLocation({ auto: false });
  const nearBbox =
    nearMe && userLoc.coords
      ? formatBbox(computeBboxAround(userLoc.coords, NEAR_ME_KM))
      : undefined;

  const listQuery = useRestaurantsPublic({
    category: category ?? undefined,
    bbox: nearBbox,
    limit: 200,
  });
  const pickMutation = useRestaurantSmartPick();

  const items = listQuery.data?.items ?? [];
  // 즐겨찾기 모드는 2개 이상일 때만 의미 — 밑돌면(별 해제 등) 자동으로 전체
  // 풀로 복귀 (렌더 중 파생, 상태 동기화 effect 불필요).
  const favoritesAvailable = (favorites?.items.length ?? 0) >= 2;
  const useFavPool = fromFavorites && favoritesAvailable;
  const pool: Array<{ placeId: string; name: string }> = useFavPool ? favorites!.items : items;
  const busy = pickMutation.isPending || phase === 'spinning';
  // 풀 준비 판정 — placeholderData 로 직전 필터의 목록이 보이는 전환 구간이나
  // "내 주변" 좌표 대기 중에는 낡은/전체 풀로 굴리지 않게 막는다.
  const poolReady =
    useFavPool || (!listQuery.isPlaceholderData && (!nearMe || nearBbox !== undefined));
  const canRoll = pool.length > 0 && !busy && poolReady;

  const rollFrom = (visibleName: string) => {
    if (!canRoll) return;
    // mutate 는 비동기 — 응답 시점의 풀이 아니라 굴린 시점의 풀로 폴백/릴을
    // 구성해야 하므로 스냅샷을 캡처한다.
    const candidates = pool.map((p) => ({ placeId: p.placeId, name: p.name }));
    setOutcome(null);
    pickMutation.mutate(
      { candidatePlaceIds: candidates.map((c) => c.placeId), strategy: travelerMode ? 'traveler' : 'balanced' },
      {
        onSuccess: (result) => {
          const picked: PickOutcome = result.picked
            ? { placeId: result.picked.placeId, name: result.picked.name, uniform: false }
            : (() => {
                const r = pickRandom(candidates);
                return { placeId: r.placeId, name: r.name, uniform: true };
              })();
          setOutcome(picked);

          if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
            setReel({ rows: [picked.name], position: 0, animate: false });
            setPhase('done');
            return;
          }
          // 스트립: [현재 보이는 행, …후보 이름 셔플, 당첨]. 첫 행이 직전 커밋의
          // 가운데 행과 같아야 transition 시작 프레임이 이어져 보인다.
          const spin = shuffle(candidates.map((c) => c.name)).slice(0, SPIN_ROWS);
          const rows = [visibleName, ...spin, picked.name];
          setReel({ rows, position: rows.length - 1, animate: true });
          setPhase('spinning');
        },
        onError: () => setPhase('idle'),
      },
    );
  };

  const onRoll = () => rollFrom(reel.rows[reel.position] ?? '?');

  const onReelSettled = () => {
    if (phase !== 'spinning' || !outcome) return;
    // 다음 굴림이 항상 position 0 에서 출발하도록 스트립을 당첨 한 칸으로 리셋
    // — animate=false 커밋이라 화면상 이동은 없다.
    setReel({ rows: [outcome.name], position: 0, animate: false });
    setPhase('done');
  };

  const resetResult = () => {
    setOutcome(null);
    setPhase('idle');
    setReel(IDLE_REEL);
  };

  const onChangeCategory = (next: string | null) => {
    if (busy || next === category) return;
    setCategory(next);
    resetResult();
  };

  const onToggleFromFavorites = () => {
    if (busy) return;
    setFromFavorites((v) => !v);
    resetResult();
  };

  const onToggleTraveler = () => {
    if (busy) return;
    setTravelerMode((v) => !v);
    resetResult();
  };

  const onToggleNearMe = () => {
    if (busy) return;
    const next = !nearMe;
    // 켜는 순간에만 위치 요청 — 이미 좌표가 있으면(직전 허용) 즉시 반영되고,
    // refetch 는 권한/신선도 갱신 겸 재시도 역할.
    if (next) userLoc.refetch();
    setNearMe(next);
    resetResult();
  };

  // 결과 카드 보강 — 공개 목록 행(평점·AI 점수 보유) 우선, 즐겨찾기 모드에선
  // 스냅샷(썸네일·카테고리만) 폴백. 풀 변경 시 outcome 을 리셋하므로 둘 다
  // 못 찾는 경우는 없지만, 방어적으로 이름만이라도 보여준다.
  const enriched = outcome ? items.find((i) => i.placeId === outcome.placeId) : undefined;
  const enrichedFav =
    outcome && favorites ? favorites.items.find((i) => i.placeId === outcome.placeId) : undefined;
  const resultThumbnail = enriched?.thumbnailUrl ?? enrichedFav?.thumbnailUrl ?? null;
  const resultCategory = enriched?.category ?? enrichedFav?.category ?? null;
  // 0 이하는 '별점 없음'(목록 카드와 같은 규칙).
  const resultRating = positiveRating(enriched?.rating);
  // 내 주변 모드에서만 거리 표시 — 목록 응답엔 dist 가 없어 클라에서 계산.
  // formatDistanceM 은 정수(m)를 가정하므로(서버 dist 계약) 반올림해 넘긴다.
  const resultDist =
    nearMe &&
    !useFavPool &&
    userLoc.coords &&
    enriched?.latitude != null &&
    enriched.longitude != null
      ? Math.round(haversineM(userLoc.coords, { lat: enriched.latitude, lng: enriched.longitude }))
      : null;

  const poolEmpty =
    !useFavPool && !listQuery.isLoading && !listQuery.isPlaceholderData && items.length === 0;

  return (
    <section className="mb-10">
      <header className="mb-4 flex flex-col gap-2">
        <h1 className="text-2xl font-bold tracking-tight">오늘 뭐 먹지? 🎰</h1>
        <p className="text-sm text-muted-foreground">
          {travelerMode
            ? '2023년 제주 여행자들이 직접 매긴 만족도(여행로그)를 가중치로 하나를 골라 드립니다.'
            : isAdmin
              ? '등록된 맛집 중에서 AI 분석 점수(만족도·긍정 비율)와 여행자 만족도를 가중치로 하나를 골라 드립니다.'
              : '등록된 맛집 중에서 AI 분석 점수(만족도·긍정 비율)를 가중치로 하나를 골라 드립니다.'}
        </p>
      </header>

      <div className="mb-3 flex flex-wrap items-center gap-1.5">
        <CategoryChip
          label="전체"
          active={!useFavPool && category === null}
          disabled={busy || useFavPool}
          onClick={() => onChangeCategory(null)}
        />
        {CATEGORY_CHIPS.map((chip) => (
          <CategoryChip
            key={chip}
            label={chip}
            active={!useFavPool && category === chip}
            disabled={busy || useFavPool}
            onClick={() => onChangeCategory(chip)}
          />
        ))}
        <CategoryChip
          label="📍 내 주변"
          active={!useFavPool && nearMe}
          disabled={busy || useFavPool}
          onClick={onToggleNearMe}
        />
        {isAdmin && (
          <CategoryChip
            label="🧭 여행자 만족 기준"
            active={travelerMode}
            disabled={busy}
            onClick={onToggleTraveler}
          />
        )}
        {favoritesAvailable && (
          <>
            <span className="mx-1 h-4 w-px bg-border" aria-hidden />
            <CategoryChip
              label={`⭐ 즐겨찾기에서 뽑기 (${favorites!.items.length})`}
              active={useFavPool}
              disabled={busy}
              onClick={onToggleFromFavorites}
            />
          </>
        )}
      </div>

      <SlotMachineReel
        rows={reel.rows}
        position={reel.position}
        animate={reel.animate}
        onSettled={onReelSettled}
      />

      <div className="mt-3 flex items-center justify-center">
        <Button size="lg" disabled={!canRoll} onClick={onRoll} className="gap-2">
          <Dices className="size-4" />
          {busy ? '고르는 중…' : phase === 'done' ? '다시 뽑기' : '골라줘!'}
        </Button>
      </div>

      <div aria-live="polite">
        {nearMe && !useFavPool && userLoc.status === 'pending' && (
          <p className="mt-3 text-center text-sm text-muted-foreground">내 위치를 확인하는 중…</p>
        )}
        {nearMe && !useFavPool && userLoc.status === 'denied' && (
          <p className="mt-3 text-center text-sm text-muted-foreground">
            위치 권한이 차단되어 있어요 — 브라우저 사이트 설정에서 허용한 뒤 다시 눌러 주세요.
          </p>
        )}
        {nearMe && !useFavPool && userLoc.status === 'unavailable' && (
          <p className="mt-3 text-center text-sm text-muted-foreground">
            이 환경에서는 위치를 사용할 수 없어요.
          </p>
        )}
        {poolEmpty && (
          <p className="mt-3 text-center text-sm text-muted-foreground">
            {nearMe
              ? category
                ? `주변 ${NEAR_ME_KM}km에 '${category}' 맛집이 없어요.`
                : `주변 ${NEAR_ME_KM}km에 등록된 맛집이 없어요.`
              : category
                ? `'${category}' 카테고리엔 아직 맛집이 없어요.`
                : '등록된 맛집이 아직 없어요.'}
          </p>
        )}
        {pickMutation.isError && phase === 'idle' && (
          <p className="mt-3 text-center text-sm text-destructive">
            {pickMutation.error instanceof Error && pickMutation.error.message
              ? pickMutation.error.message
              : '뽑기에 실패했어요. 다시 시도해 주세요.'}
          </p>
        )}
        {phase === 'done' && outcome && (
          <Link
            to={`/restaurants-v2/${outcome.placeId}`}
            className="mt-4 block rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
          >
            <Card className="border-primary/40 transition-colors hover:bg-accent/40">
              <CardContent className="flex items-center gap-4 p-4">
                <div className="size-16 shrink-0 overflow-hidden rounded-md bg-muted">
                  {resultThumbnail ? (
                    <ImgWithFallback
                      src={reviewThumbnailUrl(resultThumbnail, 160)}
                      fallbackSrc={resultThumbnail}
                      className="size-full object-cover"
                    />
                  ) : (
                    <div className="flex size-full items-center justify-center text-lg">🍜</div>
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline gap-2">
                    <span className="truncate text-base font-semibold">{outcome.name}</span>
                    {resultCategory && (
                      <span className="shrink-0 text-xs text-muted-foreground">
                        {resultCategory}
                      </span>
                    )}
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-muted-foreground">
                    {resultRating !== null && (
                      <span className="inline-flex items-center gap-0.5 text-amber-600 dark:text-amber-400">
                        <Star className="size-3 fill-current" /> {resultRating}
                      </span>
                    )}
                    {enriched && enriched.avgSatisfactionScore !== null && (
                      <span>😊 {enriched.avgSatisfactionScore.toFixed(1)}/5</span>
                    )}
                    {enriched?.tour && (
                      <span className="text-teal-700 dark:text-teal-300">
                        🧭 여행자 {enriched.tour.nTravelers}명
                        {enriched.tour.bayesScore !== null ? ` · ${enriched.tour.bayesScore.toFixed(1)}/5` : ''}
                      </span>
                    )}
                    {resultDist !== null && <span>📍 {formatDistanceM(resultDist)}</span>}
                    {outcome.uniform && (
                      <span className="rounded bg-muted px-1.5 py-0.5">
                        분석 점수가 없어 균등 랜덤으로 뽑았어요
                      </span>
                    )}
                  </div>
                </div>
                <span className="shrink-0 text-xs font-medium text-primary">상세 보기 →</span>
              </CardContent>
            </Card>
          </Link>
        )}
      </div>
    </section>
  );
};

const CategoryChip = ({
  label,
  active,
  disabled,
  onClick,
}: {
  label: string;
  active: boolean;
  disabled: boolean;
  onClick(): void;
}) => (
  <button
    type="button"
    disabled={disabled}
    onClick={onClick}
    className={cn(
      'rounded-full border px-3 py-1 text-xs font-medium transition-colors disabled:opacity-50',
      active
        ? 'border-primary bg-primary text-primary-foreground'
        : 'border-border text-muted-foreground hover:border-foreground/30 hover:text-foreground',
    )}
  >
    {label}
  </button>
);
