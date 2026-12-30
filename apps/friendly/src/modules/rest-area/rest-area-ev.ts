// 휴게소 ↔ 전기차 충전소(ev_stations, 환경공단) 잇기 — 순수 함수.
// 400m 안에 마주 보는 휴게소가 붙은 쌍이 60개라 거리만으로 이으면 반대편 충전기를 준다. 충전소 이름의 방향("기흥휴게소 (부산)")을
// 먼저 보고, 방향이 없으면 가까운 쪽으로 잇는다.

import { haversineM } from '@repo/utils';

export interface EvLinkArea {
  id: string;
  name: string;
  toward: string | null;
  lat: number | null;
  lng: number | null;
}
export interface EvLinkStation {
  id: string;
  name: string;
  lat: number;
  lng: number;
}

const MAX_DIST_M = 700;

// 충전소 한 곳은 휴게소 한 곳에만. 결과는 휴게소 코드 → 충전소 id 목록.
export const linkRestAreaEv = (areas: readonly EvLinkArea[], stations: readonly EvLinkStation[]): Map<string, string[]> => {
  const located = areas.filter((a): a is EvLinkArea & { lat: number; lng: number } => a.lat !== null && a.lng !== null);
  const out = new Map<string, string[]>();
  for (const s of stations) {
    const label = s.name.replace(/\s+/g, '');
    const near = located
      .filter((a) => Math.abs(a.lat - s.lat) < 0.01 && Math.abs(a.lng - s.lng) < 0.012)
      .map((a) => ({ a, dist: haversineM(a, s) }))
      .filter((x) => x.dist <= MAX_DIST_M)
      .sort((x, y) => x.dist - y.dist);
    if (near.length === 0) continue;
    // 이름에 휴게소 이름이 든 후보가 있으면 그 안에서만(이웃 시설에 붙지 않게).
    const named = near.filter((x) => label.includes(x.a.name));
    const pool = named.length > 0 ? named : near;
    // 방향은 휴게소 이름 뒤에서만 찾는다 — '대구'가 든 이름의 휴게소에서 이름 자체를 방향으로 읽지 않게.
    const tailOf = (name: string): string => (label.includes(name) ? label.slice(label.indexOf(name) + name.length) : label);
    const toward = pool.filter((x) => x.a.toward !== null && tailOf(x.a.name).includes(x.a.toward));
    const pick = (toward.length > 0 ? toward : pool)[0]!.a;
    const list = out.get(pick.id);
    if (list) list.push(s.id);
    else out.set(pick.id, [s.id]);
  }
  return out;
};
