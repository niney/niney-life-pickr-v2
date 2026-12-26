import { useState } from 'react';
import type { AirLocationItemType, AirNearbyStationItemType, WeatherBaseType } from '@repo/api-contract';
import {
  AIR_DISPLAY_GRADE_SOURCE_LABEL,
  KMA_CONDITION_LABEL,
  airDisplayGrade,
  airMeasureAgeMin,
  formatAirMeasuredHour,
  isAirRoadside,
  kmaCondition,
  latLngToKmaGrid,
  type AirDisplayGrade,
  type AirDisplayGradeSource,
  type AirGradeLevel,
  type KmaConditionKey,
} from '@repo/utils';
import { useAirLocation } from './useAirLocation.js';
import { useAirNearbyStations } from './useAirQuality.js';
import { useWeatherNowcast } from './useWeather.js';

// 저장한 내 위치 한 곳의 "한눈에" 날씨·공기 — 웹 상단바 칩(MyLocationChip)과 앱 홈 카드가 같은
// 파생값을 쓴다(문구·링크·색은 각 화면의 몫).
//   날씨: 좌표→격자 실황 기온 + 초단기 첫 시각 하늘(실황엔 하늘상태가 없다) + 앞 6시간 강수(형태가
//         있거나 확률 ≥60%) → 우산(wet). 서버가 업스트림 실패로 저장본을 주면(stale) 그 표시와 관측 뒤 지난 분.
//   대기: 가까운 측정소 5곳 중 쓸 곳 하나(pickAirStation — 등급이 있고 3시간 안에 잰 가장 가까운 곳, 도로변이면
//         1km 안쪽 차이의 일반 측정소로 양보)의 등급(@repo/utils airDisplayGrade — 통합지수 → PM2.5 → PM10)과 측정
//         시각. 쓸 곳이 없으면(업스트림 장애·오래된 값) ok=false — 화면은 그 세그먼트만 조용히 뺀다("● -" 를 남기지 않는다).
//         /air 의 기본 측정소도 같은 조회·같은 고르기를 쓴다(AirQualityPage).
// 둘 다 서버 캐시 뒤라 10분 조용한 갱신. refetchOnWindowFocus 는 상주 표시(칩·카드)에서 켠다.

export const GLANCE_RAIN_POP_THRESHOLD = 60;
export const GLANCE_AIR_RADIUS_M = 50_000;
// 가까운 순 5곳 — 가장 가까운 곳에 값이 없거나 도로변이면 다음 곳을 쓴다(2026-12-27, 전엔 1곳만 받아 그대로 썼다).
export const GLANCE_AIR_LIMIT = 5;
// 측정값이 이보다 오래면 쓰지 않는다 — 서버 저장본 상한과 같은 3시간.
export const AIR_MEASURE_MAX_AGE_MIN = 180;
// 측정이 이보다 오래면 화면이 흐리게 + 'n시간 전 측정'(정시 측정이 보통 30분 안팎에 들어온다).
export const AIR_MEASURE_OLD_MIN = 90;
// 고른 곳이 도로변이면, 도로변이 아닌 측정소가 그보다 이만큼(거리 차) 안에 있을 때 그쪽을 쓴다.
export const AIR_ROADSIDE_YIELD_M = 1_000;

// 앞선 이름(앱 홈 카드가 쓴다) — 등급 출처는 @repo/utils 의 화면 등급 규칙과 같다.
export type GlanceAirGradeSource = AirDisplayGradeSource;
export const GLANCE_AIR_GRADE_SOURCE_LABEL: Record<GlanceAirGradeSource, string> = AIR_DISPLAY_GRADE_SOURCE_LABEL;

// ── 측정소 고르기(순수) ──────────────────────────────────────────────────────
// 가장 가까운 곳을 쓰지 않은 사정 — no-value: 측정값·등급 없음 / old: 3시간 안에 잰 값 없음 / roadside: 도로변이라 양보.
export type AirPickSkipReason = 'no-value' | 'old' | 'roadside';

export interface AirStationPick {
  // 쓸 측정소 — 없으면 null(쓸 만한 값이 5곳 모두 없음).
  station: AirNearbyStationItemType | null;
  grade: AirDisplayGrade | null;
  // 응답의 가장 가까운 측정소(값 유무와 무관) — 응답이 비었으면 null.
  nearest: AirNearbyStationItemType | null;
  // station 이 가장 가까운 곳이 아니면 그 이름과 사정 — 화면 문구('가장 가까운 ○○는 측정값 없음').
  skipped: { stationName: string; reason: AirPickSkipReason } | null;
}

const roadsideOf = (s: AirNearbyStationItemType): boolean => isAirRoadside(s.mangName ?? s.measure?.mangName);

const unusableReason = (s: AirNearbyStationItemType, nowMs: number): 'no-value' | 'old' | null => {
  if (airDisplayGrade(s.measure) === null) return 'no-value';
  const age = airMeasureAgeMin(s.measure?.measuredAt, nowMs);
  return age === null || age > AIR_MEASURE_MAX_AGE_MIN ? 'old' : null;
};

/**
 * nearby 응답(거리순) → 쓸 측정소 하나. 표시 등급이 있고 measuredAt 이 3시간 안인 곳 중 가장 가까운 곳 — 그곳이 도로변이고
 * 도로변이 아닌 유효 측정소가 1,000m 안쪽 차이로 있으면 그쪽. nowMs 는 호출자가 준다(받은 시각 — 렌더 중 Date.now() 금지).
 */
export const pickAirStation = (items: readonly AirNearbyStationItemType[], nowMs: number): AirStationPick => {
  const sorted = [...items].sort((a, b) => a.dist - b.dist);
  const nearest = sorted[0] ?? null;
  const usable = sorted.filter((s) => unusableReason(s, nowMs) === null);
  const first = usable[0] ?? null;
  const station =
    first && roadsideOf(first)
      ? (usable.find((s) => !roadsideOf(s) && s.dist - first.dist <= AIR_ROADSIDE_YIELD_M) ?? first)
      : first;
  const skipped =
    station && nearest && station !== nearest
      ? { stationName: nearest.stationName, reason: unusableReason(nearest, nowMs) ?? ('roadside' as const) }
      : null;
  return { station, grade: station ? airDisplayGrade(station.measure) : null, nearest, skipped };
};

export interface MyLocationGlanceWeather {
  // 첫 로딩(아직 자료 없음).
  loading: boolean;
  // 보여줄 값이 있거나 로딩 중 — false 면 세그먼트 생략.
  ok: boolean;
  tempC: number | null;
  condition: KmaConditionKey;
  conditionLabel: string;
  // 실황 관측 시각(시) — 낮/밤 아이콘 선택용.
  ncstHour: number | null;
  ncstBase: WeatherBaseType | null;
  // 앞 6시간 강수확률 최대.
  popMax: number | null;
  wet: boolean;
  // 서버가 업스트림 실패로 저장본을 줬다(nowcast stale) — 화면은 흐리게 + 관측 뒤 지난 시간.
  stale: boolean;
  // 실황 관측(ncstBase) 뒤 지난 분 — 받은 시각 기준. 관측 시각이 없으면 null.
  ageMin: number | null;
}

export interface MyLocationGlanceAir {
  loading: boolean;
  ok: boolean;
  grade: AirGradeLevel | null;
  gradeSource: GlanceAirGradeSource | null;
  pm10: number | null;
  pm25: number | null;
  // 쓰는 측정소 — 쓸 곳이 없으면 가장 가까운 측정소('대기 자료 없음 — 가장 가까운 측정소 ○○' 안내용), 응답이 비면 null.
  station: AirNearbyStationItemType | null;
  // 가장 가까운 곳 대신 다른 곳을 쓸 때 그 사정(pickAirStation).
  skipped: AirStationPick['skipped'];
  // 쓰는 측정소가 도로변인가(양보할 곳이 없었다).
  roadside: boolean;
  // 측정 시각 — '10시'·'12/26 23시'(받은 시각과 같은 날이면 시만), 측정 뒤 지난 분, AIR_MEASURE_OLD_MIN 보다 오래됐는지.
  measuredHour: string | null;
  ageMin: number | null;
  old: boolean;
}

export interface MyLocationGlance {
  location: AirLocationItemType | null;
  // 표시 라벨 — 저장 라벨 또는 '내 위치'.
  label: string;
  weather: MyLocationGlanceWeather;
  air: MyLocationGlanceAir;
}

export const useMyLocationGlance = (opts: { refetchOnWindowFocus?: boolean } = {}): MyLocationGlance => {
  const { location } = useAirLocation();
  const grid = location ? latLngToKmaGrid(location.lat, location.lng) : null;
  const wxQ = useWeatherNowcast(grid?.nx ?? null, grid?.ny ?? null, opts);
  const airQ = useAirNearbyStations(location?.lat ?? null, location?.lng ?? null, {
    limit: GLANCE_AIR_LIMIT,
    radius: GLANCE_AIR_RADIUS_M,
    ...opts,
  });
  // 경과 시간의 기준 — 렌더 중 Date.now() 를 부르지 않는다. 받은 시각(dataUpdatedAt — 10분마다 다시 받으니 그만큼의
  // 오차)이 있으면 그것, 아직 없으면(첫 로딩·위치를 바꾼 직후) 처음 그린 시각.
  const [mountedAt] = useState(() => Date.now());

  // ── 날씨 ──
  const now = wxQ.data?.now ?? null;
  const hours = wxQ.data?.hours ?? [];
  const first = hours[0] ?? null;
  const wxLoading = wxQ.isLoading && !wxQ.data;
  const tempC = now?.t1h ?? null;
  const condition = kmaCondition(first?.sky ?? null, now?.pty ?? first?.pty ?? null);
  const pops = hours.map((h) => h.pop).filter((v): v is number => v !== null);
  const popMax = pops.length ? Math.max(...pops) : null;
  const wxRefMs = wxQ.dataUpdatedAt > 0 ? wxQ.dataUpdatedAt : mountedAt;
  const weather: MyLocationGlanceWeather = {
    loading: wxLoading,
    ok: wxLoading || tempC !== null,
    tempC,
    condition,
    conditionLabel: KMA_CONDITION_LABEL[condition],
    ncstHour: wxQ.data?.ncstBase ? Number(wxQ.data.ncstBase.time.slice(0, 2)) : null,
    ncstBase: wxQ.data?.ncstBase ?? null,
    popMax,
    wet: hours.some((h) => (h.pty ?? 0) > 0) || (popMax !== null && popMax >= GLANCE_RAIN_POP_THRESHOLD),
    stale: wxQ.data?.stale === true,
    ageMin: airMeasureAgeMin(wxQ.data?.ncstBase?.at, wxRefMs),
  };

  // ── 대기 ──
  const airRefMs = airQ.dataUpdatedAt > 0 ? airQ.dataUpdatedAt : mountedAt;
  const pick = pickAirStation(airQ.data?.items ?? [], airRefMs);
  const measure = pick.station?.measure ?? null;
  const shown = pick.station ?? pick.nearest;
  const airAge = pick.station ? airMeasureAgeMin(measure?.measuredAt, airRefMs) : null;
  const airLoading = airQ.isLoading && !airQ.data;
  const air: MyLocationGlanceAir = {
    loading: airLoading,
    ok: airLoading || pick.grade !== null,
    grade: pick.grade?.grade ?? null,
    gradeSource: pick.grade?.source ?? null,
    pm10: measure?.pm10 ?? null,
    pm25: measure?.pm25 ?? null,
    station: shown,
    skipped: pick.skipped,
    roadside: pick.station ? roadsideOf(pick.station) : false,
    measuredHour: pick.station ? formatAirMeasuredHour(measure?.measuredAt, airRefMs) : null,
    ageMin: airAge,
    old: airAge !== null && airAge > AIR_MEASURE_OLD_MIN,
  };

  return { location, label: location?.label ?? '내 위치', weather, air };
};
