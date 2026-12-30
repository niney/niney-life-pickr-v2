import { describe, expect, it } from 'vitest';
import type { RestAreaListResultType, RestAreaShelterType, RestAreaSummaryType } from '@repo/api-contract';
import {
  REST_AHEAD_MAX_OFF_M,
  buildRestAreaMarkers,
  cheapestFuelIds,
  formatRestRoute,
  parseRestMarkerId,
  parseRestRoute,
  restAheadOf,
  restAreaRows,
  visibleCenter,
  type RestAreaRowItem,
  type RestRouteSel,
} from './restAreaView';

const area = (id: string, name: string, over: Partial<RestAreaSummaryType> = {}): RestAreaSummaryType => ({
  id,
  name,
  toward: '부산',
  kind: 'general',
  routeCode: '0010',
  dirs: ['fwd'],
  seq: 0,
  lat: 37,
  lng: 127,
  headlineMenus: [],
  menuCount: 0,
  fuels: [],
  ev: null,
  notices: [],
  crowd: null,
  ...over,
});
const shelter = (id: string, name: string, over: Partial<RestAreaShelterType> = {}): RestAreaShelterType => ({
  id,
  name,
  toward: '부산',
  routeCode: '0010',
  dirs: ['fwd'],
  seq: 0,
  lat: 37,
  lng: 127,
  lots: 13,
  toilet: true,
  addr: null,
  phone: null,
  notices: [],
  ...over,
});
const notice = (kind: 'closed' | 'fuel', fuelOpen = false) => ({ kind, fuelOpen, text: '공지', registeredAt: '2026-12-01', from: null, until: null });
const data: RestAreaListResultType = {
  items: [
    area('3', '추풍령', { seq: 2, lat: 36.2, lng: 128 }),
    area('1', '기흥', { seq: 0, lat: 37.23, lng: 127.1 }),
    area('2', '옥천만남', { toward: null, dirs: ['fwd', 'bwd'], seq: 1, lat: 36.3, lng: 127.57 }),
    area('4', '죽전', { toward: '서울', dirs: ['bwd'], seq: 0, lat: 37.33, lng: 127.1 }),
    area('5', '좌표없음', { seq: 3, lat: null, lng: null }),
    area('6', '행담도', { routeCode: '0150', toward: null, dirs: ['fwd', 'bwd'], lat: 36.94, lng: 126.8 }),
  ],
  shelters: [],
  shelterBaseDate: null,
  routes: [],
  baseDate: '2026-09-17',
  loadedAt: '2026-12-30T00:00:00.000Z',
  fuelAt: null,
  noticeAt: null,
};
const only = (sel: RestRouteSel | null) => ({ sel, shelters: true });
const names = (sel: RestRouteSel | null) => restAreaRows(data, only(sel), { lat: 37.3, lng: 127.1 }).map((r) => r.at.name);

describe('휴게소 화면 계산', () => {
  it('노선 주소를 읽고 쓴다', () => {
    expect(parseRestRoute('0010.fwd')).toEqual({ code: '0010', dir: 'fwd' });
    expect(parseRestRoute('1000')).toEqual({ code: '1000', dir: null });
    expect(parseRestRoute('0010.north')).toEqual({ code: '0010', dir: null });
    expect(parseRestRoute('abc')).toBeNull();
    expect(formatRestRoute({ code: '0010', dir: 'bwd' })).toBe('0010.bwd');
    expect(formatRestRoute(null)).toBeNull();
    expect(parseRestMarkerId('rest:000005')).toBe('000005');
    expect(parseRestMarkerId('toilet:T1')).toBeNull();
  });
  it('고른 방향으로 가는 순서 — 양방향 휴게소는 두 쪽에 다 나온다', () => {
    expect(names({ code: '0010', dir: 'fwd' })).toEqual(['기흥', '옥천만남', '추풍령', '좌표없음']);
    expect(names({ code: '0010', dir: 'bwd' })).toEqual(['옥천만남', '죽전']);
  });
  it('노선을 안 골랐으면 가까운 순 — 위치를 모르는 곳은 뺀다', () => {
    expect(names(null)).toEqual(['죽전', '기흥', '행담도', '옥천만남', '추풍령']);
  });
  it('시트에 가린 만큼 위쪽 — 보이는 부분의 중심에서 거리를 잰다', () => {
    const vp = { centerLat: 37, centerLng: 127, bbox: { minLat: 36.5, maxLat: 37.5, minLng: 126.8, maxLng: 127.2 } };
    expect(visibleCenter(vp, 0)).toEqual({ lat: 37, lng: 127 });
    // 아래 절반이 가리면 남은 위 절반의 가운데.
    expect(visibleCenter(vp, 0.5)).toEqual({ lat: 37.25, lng: 127 });
  });
  it('지도에는 고른 노선·방향만 남긴다', () => {
    expect(buildRestAreaMarkers(data, only(null))).toHaveLength(5);
    expect(buildRestAreaMarkers(data, only({ code: '0010', dir: 'fwd' })).map((m) => m.label)).toEqual(['추풍령', '기흥', '옥천만남']);
    expect(buildRestAreaMarkers(data, only(null))[1]).toMatchObject({ id: 'rest:1', label: '기흥 · 부산 방향' });
    expect(buildRestAreaMarkers(undefined, only(null))).toEqual([]);
  });
  it('운영을 멈춘 곳은 지우지 않고 다른 그림과 글자로 알린다', () => {
    const open = area('7', '군위');
    const closed = area('8', '대천', { notices: [notice('closed')] });
    const soon = area('9', '여주', { notices: [{ ...notice('closed'), from: '2099-01-01' }] });
    const m = buildRestAreaMarkers({ ...data, items: [open, closed, soon] }, only(null));
    expect(m.map((x) => x.label)).toEqual(['군위 · 부산 방향', '대천 · 부산 방향 (이용 불가)', '여주 · 부산 방향']);
    expect(m[1]!.icon!.src).not.toBe(m[0]!.icon!.src);
    expect(m[2]!.icon!.src).toBe(m[0]!.icon!.src);
  });
  it('휘발유 최저 — 50원 넘게 벌어질 때만, 지금 넣을 수 없는 곳은 뺀다', () => {
    const at = (id: string, gasoline: number | null, over: Partial<RestAreaSummaryType> = {}): RestAreaRowItem => ({
      shelter: false,
      at: area(id, id, { fuels: [{ toward: null, gasoline, diesel: null, lpg: null }], ...over }),
      distM: null,
    });
    expect([...cheapestFuelIds([at('a', 1700), at('b', 1749), at('c', 1720)])]).toEqual([]);
    expect([...cheapestFuelIds([at('a', 1700), at('b', 1750), at('c', 1700), at('d', null)])]).toEqual(['a', 'c']);
    expect([...cheapestFuelIds([at('a', 1600, { notices: [notice('fuel')] }), at('b', 1700), at('c', 1800)])]).toEqual(['b']);
    expect([...cheapestFuelIds([at('a', 1600, { notices: [notice('closed')] }), at('b', 1700), at('c', 1800)])]).toEqual(['b']);
    expect([...cheapestFuelIds([at('a', 1600, { notices: [notice('closed', true)] }), at('b', 1700)])]).toEqual(['a']);
    expect([...cheapestFuelIds([at('a', 1600)])]).toEqual([]);
  });
});

// 남북으로 곧은 노선 — 위도 37.0 에서 36.0 까지. 휴게소와 쉼터가 번갈아 있고 반대편(서울 방향)도 하나.
const line: RestAreaListResultType = {
  ...data,
  items: [area('1', '가', { seq: 0, lat: 37.0 }), area('2', '다', { seq: 2, lat: 36.6 }), area('9', '반대', { seq: 3, lat: 36.4, toward: '서울', dirs: ['bwd'] }), area('3', '마', { seq: 4, lat: 36.0 })],
  shelters: [shelter('s0000000a', '나', { seq: 1, lat: 36.8 })],
};
const fwd: RestRouteSel = { code: '0010', dir: 'fwd' };
const bwd: RestRouteSel = { code: '0010', dir: 'bwd' };
const rowsAt = (sel: RestRouteSel, lat: number, lng = 127, shelters = true) => {
  const me = { lat, lng };
  return restAreaRows(line, { sel, shelters, ahead: restAheadOf(line, sel.code, me) }, me);
};

describe('졸음쉼터', () => {
  it('가는 순서에 휴게소와 섞이고, 끄면 빠진다', () => {
    expect(restAreaRows(line, { sel: fwd, shelters: true }, { lat: 37, lng: 127 }).map((r) => [r.at.name, r.shelter])).toEqual([
      ['가', false],
      ['나', true],
      ['다', false],
      ['마', false],
    ]);
    expect(restAreaRows(line, { sel: fwd, shelters: false }, { lat: 37, lng: 127 }).map((r) => r.at.name)).toEqual(['가', '다', '마']);
  });
  it('지도에는 다른 그림으로, 이름에 졸음쉼터라고 적는다', () => {
    const m = buildRestAreaMarkers(line, only(null));
    const s = m.find((x) => x.id === 'rest:s0000000a')!;
    expect(s.label).toBe('나 졸음쉼터 · 부산 방향');
    expect(s.icon!.src).not.toBe(m[0]!.icon!.src);
  });
  it('꺼 두었어도 고른 쉼터는 지도에 남긴다', () => {
    const off = { sel: fwd, shelters: false };
    expect(buildRestAreaMarkers(line, off).map((x) => x.id)).not.toContain('rest:s0000000a');
    expect(buildRestAreaMarkers(line, off, 's0000000a').map((x) => x.id)).toContain('rest:s0000000a');
    // 켜져 있으면 두 번 그리지 않는다.
    expect(buildRestAreaMarkers(line, only(fwd), 's0000000a').filter((x) => x.id === 'rest:s0000000a')).toHaveLength(1);
  });
});

describe('앞으로 나올 곳만', () => {
  it('지나온 곳을 빼고 내 위치에서 거리를 적는다', () => {
    const rows = rowsAt(fwd, 36.7);
    expect(rows.map((r) => r.at.name)).toEqual(['다', '마']);
    expect(Math.round(rows[0]!.distM! / 1000)).toBe(11);
  });
  it('반대로 가면 반대쪽이 앞이다', () => {
    expect(rowsAt(bwd, 36.3).map((r) => r.at.name)).toEqual(['반대']);
    expect(rowsAt(bwd, 36.5)).toEqual([]);
  });
  it('첫 곳보다 앞이면 전부, 마지막을 지났으면 없음', () => {
    expect(rowsAt(fwd, 37.05)).toHaveLength(4);
    expect(rowsAt(fwd, 35.95)).toEqual([]);
  });
  it('지금 있는 곳은 남긴다', () => {
    expect(rowsAt(fwd, 36.6).map((r) => r.at.name)).toEqual(['다', '마']);
  });
  it('졸음쉼터를 꺼도 자리는 쉼터까지 이은 선으로 찾는다', () => {
    expect(rowsAt(fwd, 36.9, 127, false).map((r) => r.at.name)).toEqual(['다', '마']);
    expect(restAheadOf(line, '0010', { lat: 36.9, lng: 127 })!.pos).toBeCloseTo(0.5, 5);
  });
  it('노선에서 얼마나 벗어났는지 — 곳이 하나뿐인 노선은 가릴 수 없다', () => {
    expect(restAheadOf(line, '0010', { lat: 36.5, lng: 127.05 })!.offM).toBeLessThan(REST_AHEAD_MAX_OFF_M);
    expect(restAheadOf(line, '0010', { lat: 36.5, lng: 127.5 })!.offM).toBeGreaterThan(REST_AHEAD_MAX_OFF_M);
    expect(restAheadOf(data, '0150', { lat: 36.9, lng: 126.8 })).toBeNull();
  });
});
