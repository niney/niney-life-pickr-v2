import { describe, expect, it } from 'vitest';
import { linkRestAreaEv } from './rest-area-ev.js';

const areas = [
  { id: 'S', name: '안성', toward: '서울', lat: 37.0764, lng: 127.1318 },
  { id: 'B', name: '안성', toward: '부산', lat: 37.0761, lng: 127.1345 },
  { id: 'H', name: '행담도', toward: null, lat: 36.9448, lng: 126.8075 },
  { id: 'N', name: '좌표없음', toward: null, lat: null, lng: null },
];

describe('휴게소 ↔ 충전소', () => {
  it('이름에 적힌 방향이 거리보다 먼저다', () => {
    const links = linkRestAreaEv(areas, [
      // 서울 방향 휴게소 바로 옆 좌표지만 이름은 부산 방향.
      { id: 'e1', name: '안성휴게소 (부산방향) E-pit', lat: 37.0764, lng: 127.1319 },
      { id: 'e2', name: '안성(서울) 휴게소', lat: 37.0763, lng: 127.1332 },
    ]);
    expect(links.get('B')).toEqual(['e1']);
    expect(links.get('S')).toEqual(['e2']);
  });
  it('방향이 안 적혔으면 가까운 쪽, 700m 밖이면 잇지 않는다', () => {
    const links = linkRestAreaEv(areas, [
      { id: 'e3', name: '안성휴게소', lat: 37.0761, lng: 127.1344 },
      { id: 'e4', name: '행담도휴게소', lat: 36.9449, lng: 126.8076 },
      { id: 'e5', name: '안성휴게소(서울)', lat: 37.09, lng: 127.1318 },
    ]);
    expect(Object.fromEntries(links)).toEqual({ B: ['e3'], H: ['e4'] });
  });
});
