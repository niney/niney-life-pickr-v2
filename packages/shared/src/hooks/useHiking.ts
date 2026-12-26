import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { hikingApi, type HikingRecommendParams } from '../api/hiking.api.js';

// 등산 훅 — 적재본(GPX·산림청)은 배포 때만 바뀌고 서버도 1시간 공개 캐시를 단다. 한 번 받으면 세션 동안 다시 받을
// 이유가 거의 없어 길게(1시간) 둔다. 산·코스를 넘겨 보다 되돌아오면 캐시로 바로 뜬다.

const STALE_MS = 60 * 60_000;

/** 산 목록 조회 설정 — 화면(useHikingMountains)과 웹의 첫 진입 미리 받기(apps/web lib/routePreload)가 같은 캐시를 쓴다. */
export const hikingMountainsQuery = () => ({
  queryKey: ['hiking', 'mountains'] as const,
  queryFn: () => hikingApi.mountains(),
  staleTime: STALE_MS,
});

export const useHikingMountains = () => useQuery(hikingMountainsQuery());

// id 가 없으면 비활성.
export const useHikingMountain = (id: string | null) =>
  useQuery({
    queryKey: ['hiking', 'mountain', id],
    queryFn: () => hikingApi.mountain(id!),
    enabled: id !== null,
    staleTime: STALE_MS,
  });

export const useHikingCourse = (id: string | null) =>
  useQuery({
    queryKey: ['hiking', 'course', id],
    queryFn: () => hikingApi.course(id!),
    enabled: id !== null,
    staleTime: STALE_MS,
  });

// 오늘의 조건 — 서버가 단기예보 발표·산불 3시간·대기 매시로 캐시해 두므로 10분이면 충분하다. 날짜·출발 시각은 받은 3일치를
// 화면이 접는다(@repo/utils hikingConditions) — 바꿔도 다시 받지 않는다.
const CONDITIONS_STALE_MS = 10 * 60_000;

export const useHikingConditions = (courseId: string | null) =>
  useQuery({
    queryKey: ['hiking', 'conditions', courseId],
    queryFn: () => hikingApi.conditions(courseId!),
    enabled: courseId !== null,
    staleTime: CONDITIONS_STALE_MS,
  });

// 코스 주변(정류장·주차·화장실·하산 후 맛집) — 로컬 DB 라 적재본처럼 길게.
export const useHikingAround = (courseId: string | null) =>
  useQuery({
    queryKey: ['hiking', 'around', courseId],
    queryFn: () => hikingApi.around(courseId!),
    enabled: courseId !== null,
    staleTime: STALE_MS,
  });

// 추천 — 입력이 바뀔 때마다 1콜(params 가 null 이면 비활성, 예: 내 위치를 찾는 중). 입력을 되돌리면 캐시로 바로.
export const useHikingRecommend = (params: HikingRecommendParams | null) =>
  useQuery({
    queryKey: ['hiking', 'recommend', params],
    queryFn: () => hikingApi.recommend(params!),
    enabled: params !== null,
    staleTime: CONDITIONS_STALE_MS,
    placeholderData: keepPreviousData,
  });
