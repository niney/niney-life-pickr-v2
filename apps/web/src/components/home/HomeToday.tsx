import { lazy, Suspense, useId } from 'react';
import { Link } from 'react-router-dom';
import { MapPin, Umbrella } from 'lucide-react';
import { useAirLocation, useAuthStore, useMyLocationGlance } from '@repo/shared';
import {
  airDisplayGradeBasis,
  formatDistanceM,
  formatKmaBaseLabel,
  formatKmaTemp,
  formatMeasureAgo,
} from '@repo/utils';
import { airGradeStyle } from '~/components/air/airGrade';
import { WeatherConditionIcon } from '~/components/weather/weatherIcons';
import { cn } from '~/lib/utils';
import { TodayMealHead, TodayRow, TodayRowBoundary, TodayRowLink, TodayRowLinks } from './homeRow';

// 홈 맨 위 '오늘' 묶음(2026-12-27) — 많이 쓰는 것 셋을 카드 하나에: 내 위치 날씨·대기 한 줄, 즐겨찾는 정류장·역, 오늘 식단.
// 보일 게 없는 칸은 빠진다(즐겨찾기가 없으면 그 칸 없음, 로그인 전엔 식단 칸 없음). 내 위치 줄만은 늘 있다 — 저장 위치가 없으면
// 정하는 곳(날씨 화면의 지점 고르기·'이 지점을 내 위치로 저장')을 작게 알린다(크게 권하지 않는다).
// 홈은 첫 로드 번들에 바로 들어간다(App 이 lazy 없이 부른다). 내 위치 줄은 상단바 칩(MyLocationChip)과 같은 훅·같은 조회라 더 받는
// 코드도 요청도 거의 없고, 대중교통·식단 칸은 훅·스토어·API 가 커서 따로 늦게 받는다 — 식단 칸은 로그인했을 때만 받는다.

const HomeTransitRow = lazy(() =>
  import('./HomeTransitRow').then((m) => ({ default: m.HomeTransitRow })),
);
const HomeMealRow = lazy(() => import('./HomeMealRow').then((m) => ({ default: m.HomeMealRow })));

// 내 위치 한 줄 — '서울시청 ☀ -3° 맑음 · ● 대기 좋음' + 날씨 ›(/weather)·대기 ›(/air). 두 화면 모두 주소에 지점이 없으면 저장한
// 내 위치로 연다(/air 는 칩과 같은 측정소 고르기). 등급이 통합지수가 아니면 '(PM2.5 기준)'처럼 출처를 붙이고, 오래된 측정(90분
// 넘음)·서버 저장본 날씨는 칩처럼 흐리게 + 'n시간 전 측정·관측'. 한쪽 자료가 없으면 그쪽만 조용히 뺀다.
const LocationRow = () => {
  // 로그인 사용자의 저장 위치는 서버에서 온다 — 받는 동안 '정하기' 안내를 잠깐 띄우지 않게.
  const { isLoading: locationLoading } = useAirLocation();
  const { location, label, weather: wx, air } = useMyLocationGlance({ refetchOnWindowFocus: true });

  if (!location) {
    if (locationLoading) {
      return (
        <TodayRow>
          <MapPin aria-hidden className="size-4 shrink-0 text-muted-foreground" />
          <span aria-hidden className="h-4 w-48 animate-pulse rounded bg-muted" />
          <span className="sr-only">내 위치 불러오는 중</span>
        </TodayRow>
      );
    }
    return (
      <p className="flex flex-wrap items-center gap-x-1.5 gap-y-1 px-4 py-3 text-sm text-muted-foreground">
        <MapPin aria-hidden className="size-4 shrink-0" />
        <span>내 위치를 정하면 날씨·대기를 여기 보여 드려요</span>
        <span aria-hidden>·</span>
        <Link to="/weather" className="font-medium text-foreground underline-offset-4 hover:underline">
          정하기
        </Link>
      </p>
    );
  }

  const wxDim = !wx.loading && wx.ok && wx.stale;
  const airDim = !air.loading && air.ok && air.old;
  const grade = airGradeStyle(air.grade);
  const basis = air.gradeSource !== null ? airDisplayGradeBasis(air.gradeSource) : null;
  const station = air.station;
  const wxTitle = wx.ncstBase
    ? `${formatKmaBaseLabel(wx.ncstBase)} 관측${wxDim ? ' — 새로 받지 못한 저장본' : ''}${wx.popMax !== null ? ` · 앞 6시간 강수확률 최대 ${wx.popMax}%` : ''}`
    : undefined;
  const airTitle = station
    ? `${station.stationName} 측정소${air.roadside ? '(도로변)' : ''} · ${formatDistanceM(station.dist)}${air.measuredHour ? ` · ${air.measuredHour} 측정` : ''}`
    : undefined;

  return (
    <TodayRow>
      <span className="flex min-w-0 items-center gap-1.5 font-semibold">
        <MapPin aria-hidden className="size-4 shrink-0 text-violet-600 dark:text-violet-400" />
        <span className="truncate">{label}</span>
      </span>
      {wx.ok || air.ok ? (
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
          {wx.ok && (
            <span
              data-testid="home-today-weather"
              data-stale={wxDim ? 'true' : undefined}
              title={wxTitle}
              className={cn('inline-flex items-center gap-1', wxDim && 'opacity-60')}
            >
              {wx.loading ? (
                <span className="text-muted-foreground">날씨 …</span>
              ) : (
                <>
                  <span aria-hidden className="inline-flex">
                    <WeatherConditionIcon condition={wx.condition} hour={wx.ncstHour} className="size-4" />
                  </span>
                  <span className="font-medium tabular-nums">{formatKmaTemp(wx.tempC)}°</span>
                  <span>{wx.conditionLabel}</span>
                  {wx.wet && (
                    <Umbrella
                      role="img"
                      aria-label={`강수 예상${wx.popMax !== null ? ` (최대 ${wx.popMax}%)` : ''}`}
                      className="size-3.5 shrink-0 text-blue-600 dark:text-blue-400"
                    />
                  )}
                  {wxDim && wx.ageMin !== null && (
                    <span className="text-xs text-muted-foreground">{formatMeasureAgo(wx.ageMin)} 관측</span>
                  )}
                </>
              )}
            </span>
          )}
          {wx.ok && air.ok && (
            <span aria-hidden className="text-muted-foreground/60">
              ·
            </span>
          )}
          {air.ok && (
            <span
              data-testid="home-today-air"
              data-stale={airDim ? 'true' : undefined}
              title={airTitle}
              className={cn('inline-flex items-center gap-1.5', airDim && 'opacity-60')}
            >
              <span
                aria-hidden
                className={cn('size-2 shrink-0 rounded-full', grade.dot, air.loading && 'animate-pulse')}
              />
              <span>
                대기 {air.loading ? '…' : grade.label}
                {!air.loading && basis && <span className="text-muted-foreground">({basis})</span>}
              </span>
              {airDim && air.ageMin !== null && (
                <span className="text-xs text-muted-foreground">{formatMeasureAgo(air.ageMin)} 측정</span>
              )}
            </span>
          )}
        </span>
      ) : (
        <span className="text-muted-foreground">지금 날씨·대기를 받지 못했어요</span>
      )}
      <TodayRowLinks>
        <TodayRowLink to="/weather">날씨</TodayRowLink>
        <TodayRowLink to="/air">대기</TodayRowLink>
      </TodayRowLinks>
    </TodayRow>
  );
};

export const HomeToday = ({ className }: { className?: string }) => {
  const signedIn = useAuthStore((s) => !!s.token);
  const titleId = useId();
  return (
    <section aria-labelledby={titleId} className={className}>
      <h2 id={titleId} className="sr-only">
        오늘
      </h2>
      <div className="divide-y overflow-hidden rounded-2xl border bg-card text-card-foreground shadow-sm">
        <LocationRow />
        {/* 즐겨찾기가 있는지는 조각을 받아 봐야 안다 — 받는 동안엔 자리를 비워 둔다(없는 사람에게 빈 칸을 보이지 않게). */}
        <TodayRowBoundary>
          <Suspense fallback={null}>
            <HomeTransitRow />
          </Suspense>
        </TodayRowBoundary>
        {signedIn && (
          <TodayRowBoundary>
            <Suspense
              fallback={
                <TodayRow>
                  <TodayMealHead />
                  <span className="text-muted-foreground">불러오는 중…</span>
                </TodayRow>
              }
            >
              <HomeMealRow />
            </Suspense>
          </TodayRowBoundary>
        )}
      </div>
    </section>
  );
};
