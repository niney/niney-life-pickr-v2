import { Link } from 'react-router-dom';
import { ChevronRight, Wind } from 'lucide-react';
import { AIR_MEASURE_OLD_MIN } from '@repo/shared';
import { airDisplayGradeBasis, airMeasureAgeMin, formatDistanceM, formatMeasureAgo } from '@repo/utils';
import { cn } from '~/lib/utils';
import { airGradeStyle } from '~/components/air/airGrade';
import { useNearbyAirPick } from '~/components/air/useNearbyAirPick';
import { airStationHref } from '~/components/placeLinkHrefs';

// 날씨 '지금' 아래 대기 한 줄(2026-12-27) — 이 화면 지점 좌표의 가까운 측정소(상단바 칩과 같은 조회·같은 고르기)와 그 화면
// 등급(@repo/utils airDisplayGrade — 통합지수 → PM2.5 → PM10)을 "가까운 측정소 ○○ 1.2km · ●보통 → 대기정보" 한 줄로 보이고
// 그 측정소의 대기정보로 잇는다(같은 탭). 칩처럼 측정이 90분보다 오래면 흐리게 + 'n시간 전 측정'.
// 쓸 측정값이 없으면(5곳 모두 값 없음·3시간 넘음) 가장 가까운 측정소로 가는 '대기정보 보기'만, 50km 안에 측정소가 없거나
// 받는 중·조회 실패면 줄을 뺀다(경고하는 자리가 아니다).

export const WeatherAirLine = ({ lat, lng }: { lat: number; lng: number }) => {
  const { pick, refMs, placeholder } = useNearbyAirPick(lat, lng);
  const { station, grade, nearest } = pick;

  if (station && grade) {
    const style = airGradeStyle(grade.grade);
    const basis = airDisplayGradeBasis(grade.source);
    const age = airMeasureAgeMin(station.measure?.measuredAt, refMs);
    const old = age !== null && age > AIR_MEASURE_OLD_MIN;
    return (
      <Link
        to={airStationHref(station)}
        data-testid="weather-air-line"
        data-stale={old ? 'true' : undefined}
        className={cn(
          'mt-4 inline-flex min-w-0 max-w-full items-center gap-2 rounded-md border px-3 py-2 text-sm transition-colors hover:bg-accent',
          (placeholder || old) && 'opacity-60',
        )}
      >
        <Wind aria-hidden className="size-4 shrink-0 text-muted-foreground" />
        <span className="min-w-0 truncate">
          <span className="text-muted-foreground">가까운 측정소 </span>
          <span className="font-medium">{station.stationName}</span>
          <span className="text-muted-foreground"> {formatDistanceM(station.dist)} · </span>
          <span aria-hidden className={cn('mr-1 inline-block size-2 rounded-full align-middle', style.dot)} />
          <span className="font-medium">{style.label}</span>
          {basis && <span className="text-muted-foreground">({basis})</span>}
          {old && <span className="text-muted-foreground"> · {formatMeasureAgo(age)} 측정</span>}
        </span>
        <span className="inline-flex shrink-0 items-center text-xs text-muted-foreground">
          대기정보
          <ChevronRight aria-hidden className="size-3.5" />
        </span>
      </Link>
    );
  }

  if (nearest) {
    return (
      <Link
        to={airStationHref(nearest)}
        data-testid="weather-air-line"
        title={`가까운 측정소 ${nearest.stationName} — 지금 쓸 측정값이 없습니다`}
        className="mt-4 inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
      >
        <Wind aria-hidden className="size-3.5" />
        대기정보 보기
        <ChevronRight aria-hidden className="size-3.5" />
      </Link>
    );
  }

  return null;
};
