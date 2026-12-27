import { useState } from 'react';
import type { AirNearbyStationItemType } from '@repo/api-contract';
import {
  GLANCE_AIR_LIMIT,
  GLANCE_AIR_RADIUS_M,
  pickAirStation,
  useAirNearbyStations,
  type AirStationPick,
} from '@repo/shared';

// 한 자리(좌표)의 가까운 대기 측정소(2026-12-27) — 상단바 칩·/air 기본 측정소와 같은 조회(가까운 5곳·50km)와 같은 고르기
// (shared pickAirStation — 등급이 있고 3시간 안에 잰 가장 가까운 곳, 도로변이면 1km 안쪽 차이의 일반 측정소). 날씨 화면 '지금'
// 아래 대기 한 줄과 등산 조건 칸의 '대기 자세히'가 쓴다. 칩과 좌표가 같으면 같은 쿼리 키라 요청이 늘지 않는다.

const NO_ITEMS: AirNearbyStationItemType[] = [];

export interface NearbyAirPick {
  pick: AirStationPick;
  // 거리순 응답 그대로(이름으로 찾을 때).
  items: readonly AirNearbyStationItemType[];
  // 경과 시간의 기준 시각 — 받은 시각, 아직 없으면 처음 그린 시각.
  refMs: number;
  // 다른 좌표의 이전 응답을 잠시 보이는 중(좌표를 바꾼 직후).
  placeholder: boolean;
}

export const useNearbyAirPick = (lat: number | null, lng: number | null): NearbyAirPick => {
  const q = useAirNearbyStations(lat, lng, { limit: GLANCE_AIR_LIMIT, radius: GLANCE_AIR_RADIUS_M });
  // 렌더 중 Date.now() 를 부르지 않는다 — 받은 시각(dataUpdatedAt)이 있으면 그것, 아직 없으면 처음 그린 시각.
  const [mountedAt] = useState(() => Date.now());
  const items = q.data?.items ?? NO_ITEMS;
  const refMs = q.dataUpdatedAt > 0 ? q.dataUpdatedAt : mountedAt;
  return { pick: pickAirStation(items, refMs), items, refMs, placeholder: q.isPlaceholderData };
};
