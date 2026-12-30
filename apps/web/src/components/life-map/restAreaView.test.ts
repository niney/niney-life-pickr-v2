import { describe, expect, it } from 'vitest';
import type { RestAreaListResultType, RestAreaSummaryType } from '@repo/api-contract';
import { buildRestAreaMarkers, cheapestFuelIds, formatRestRoute, parseRestMarkerId, parseRestRoute, restAreaRows } from './restAreaView';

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
  routes: [],
  baseDate: '2026-09-17',
  loadedAt: '2026-12-30T00:00:00.000Z',
  fuelAt: null,
  noticeAt: null,
};
const names = (sel: Parameters<typeof restAreaRows>[1]) => restAreaRows(data, sel, { lat: 37.3, lng: 127.1 }).map((r) => r.area.name);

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
  it('지도에는 고른 노선·방향만 남긴다', () => {
    expect(buildRestAreaMarkers(data, null)).toHaveLength(5);
    expect(buildRestAreaMarkers(data, { code: '0010', dir: 'fwd' }).map((m) => m.label)).toEqual(['추풍령', '기흥', '옥천만남']);
    expect(buildRestAreaMarkers(data, null)[1]).toMatchObject({ id: 'rest:1', label: '기흥 · 부산 방향' });
    expect(buildRestAreaMarkers(undefined, null)).toEqual([]);
  });
  it('운영을 멈춘 곳은 지우지 않고 다른 그림과 글자로 알린다', () => {
    const open = area('7', '군위');
    const closed = area('8', '대천', { notices: [notice('closed')] });
    const soon = area('9', '여주', { notices: [{ ...notice('closed'), from: '2099-01-01' }] });
    const m = buildRestAreaMarkers({ ...data, items: [open, closed, soon] }, null);
    expect(m.map((x) => x.label)).toEqual(['군위 · 부산 방향', '대천 · 부산 방향 (이용 불가)', '여주 · 부산 방향']);
    expect(m[1]!.icon!.src).not.toBe(m[0]!.icon!.src);
    expect(m[2]!.icon!.src).toBe(m[0]!.icon!.src);
  });
  it('휘발유 최저 — 50원 넘게 벌어질 때만, 지금 넣을 수 없는 곳은 뺀다', () => {
    const at = (id: string, gasoline: number | null, over: Partial<RestAreaSummaryType> = {}) => ({
      area: area(id, id, { fuels: [{ toward: null, gasoline, diesel: null, lpg: null }], ...over }),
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
