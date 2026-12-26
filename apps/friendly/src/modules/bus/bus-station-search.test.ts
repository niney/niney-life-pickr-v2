import { describe, expect, it } from 'vitest';
import {
  MATCH_ARS_EXACT,
  MATCH_ARS_PREFIX,
  MATCH_NAME_CONTAINS,
  MATCH_NAME_EXACT,
  MATCH_NAME_PREFIX,
  arsIdMatchMode,
  busSearchKey,
  isSearchableKey,
  matchBusStation,
  nameLikePattern,
  rankBusStations,
  sortByDistance,
  type BusStationRow,
} from './bus-station-search.js';

// 서버 정류소 자료 검색의 비교·순서(2026-12-27) — DB 없이 순수 함수만 본다(SQL 거르기·업스트림 보탬은 bus.test.ts).

const row = (stId: string, arsId: string, name: string, lat = 37.5, lng = 127.0): BusStationRow => ({
  stId,
  arsId,
  name,
  lat,
  lng,
});

describe('busSearchKey · isSearchableKey', () => {
  it('공백·문장부호·영문 대소문자를 지운다 — "강남역 사거리" = "강남역사거리" = "강남역.사거리"', () => {
    expect(busSearchKey('강남역 사거리')).toBe('강남역사거리');
    expect(busSearchKey('강남역.사거리')).toBe('강남역사거리');
    expect(busSearchKey('을지로입구역·광교')).toBe('을지로입구역광교');
    expect(busSearchKey('IBK 기업은행')).toBe('ibk기업은행');
    expect(busSearchKey('23-290')).toBe('23290');
  });

  it('문장부호뿐이거나 조합 중인 낱자모가 섞이면 찾을 수 없는 키', () => {
    expect(isSearchableKey(busSearchKey('..'))).toBe(false);
    expect(isSearchableKey(busSearchKey('강ㄴ'))).toBe(false);
    expect(isSearchableKey(busSearchKey('ㅅㅊ'))).toBe(false);
    expect(isSearchableKey(busSearchKey('강남'))).toBe(true);
    expect(isSearchableKey(busSearchKey('23290'))).toBe(true);
  });
});

describe('arsIdMatchMode · nameLikePattern', () => {
  it('5자리 = 정확히, 2~4자리 = 앞자리, 그 밖은 번호가 아니다', () => {
    expect(arsIdMatchMode('23290')).toBe('exact');
    expect(arsIdMatchMode('2329')).toBe('prefix');
    expect(arsIdMatchMode('23')).toBe('prefix');
    expect(arsIdMatchMode('2')).toBeNull();
    expect(arsIdMatchMode('232901')).toBeNull();
    expect(arsIdMatchMode('2호선')).toBeNull();
  });

  it('LIKE 패턴은 글자 사이마다 % — 공백·문장부호가 낀 이름도 걸리는 상위집합', () => {
    expect(nameLikePattern('강남역')).toBe('%강%남%역%');
  });
});

describe('matchBusStation', () => {
  it('이름 — 전체나 "."로 나눈 한 이름이 같으면 일치, 그렇게 시작하면 앞 일치, 아니면 포함', () => {
    expect(matchBusStation(row('1', '22001', '강남역'), '강남역')).toBe(MATCH_NAME_EXACT);
    // '목동역.목동오거리' — 뒤 이름이 같다.
    expect(matchBusStation(row('2', '15001', '목동역.목동오거리'), '목동오거리')).toBe(MATCH_NAME_EXACT);
    expect(matchBusStation(row('3', '22002', '강남역사거리'), busSearchKey('강남역 사거리'))).toBe(MATCH_NAME_EXACT);
    expect(matchBusStation(row('4', '22003', '강남역10번출구'), '강남역')).toBe(MATCH_NAME_PREFIX);
    expect(matchBusStation(row('5', '22004', '신분당선강남역'), '강남역')).toBe(MATCH_NAME_CONTAINS);
    expect(matchBusStation(row('6', '22005', '역삼역'), '강남역')).toBeNull();
  });

  it('번호 — 5자리는 정확히 같을 때만, 2~4자리는 앞자리', () => {
    expect(matchBusStation(row('1', '23290', '역삼역'), '23290')).toBe(MATCH_ARS_EXACT);
    expect(matchBusStation(row('2', '23291', '역삼역'), '23290')).toBeNull();
    expect(matchBusStation(row('3', '23291', '역삼역'), '2329')).toBe(MATCH_ARS_PREFIX);
    expect(matchBusStation(row('4', '12329', '역삼역'), '2329')).toBeNull();
  });

  it('숫자 검색어가 이름에 들어 있으면 번호 앞자리보다 이름 쪽 등급', () => {
    expect(matchBusStation(row('1', '11901', '중계119안전센터'), '119')).toBe(MATCH_NAME_CONTAINS);
  });
});

describe('rankBusStations', () => {
  it('기준점 없음 — 번호 일치 → 이름 일치 → 앞 일치 → 포함 → 번호 앞자리, 같은 등급은 짧은 이름 → 가나다', () => {
    const rows = [
      row('a', '22010', '신분당선강남역'), // 포함
      row('b', '22011', '강남역서초현대타워앞'), // 앞 일치(긴 이름)
      row('c', '22012', '강남역'), // 일치
      row('d', '22013', '강남역5번출구'), // 앞 일치(짧은 이름)
      row('e', '22014', '역삼역'), // 안 맞음
    ];
    expect(rankBusStations(rows, '강남역', null).map((r) => r.stId)).toEqual(['c', 'd', 'b', 'a']);
  });

  it('번호를 치는 동안(앞자리) — 번호순, 이름에 그 숫자가 든 정류장이 먼저', () => {
    const rows = [row('a', '11902', '중계역'), row('b', '11901', '상계역'), row('c', '22001', '중계119안전센터')];
    expect(rankBusStations(rows, '119', null).map((r) => r.stId)).toEqual(['c', 'b', 'a']);
  });

  it('기준점 있음 — 이름 일치·앞 일치·포함 가리지 않고 가까운 순(흔한 이름의 먼 일치가 옆 정류장을 앞지르지 않게)', () => {
    const near = { lat: 37.5, lng: 127.0 };
    const rows = [
      row('far-prefix', '22020', '시장입구', 37.6, 127.0), // ~11km
      row('near-contains', '22021', '망원시장', 37.501, 127.0), // ~110m
      row('far-exact', '22022', '시장', 37.7, 127.0), // ~22km, 이름 일치
      row('mid-contains', '22023', '서울중앙시장', 37.52, 127.0), // ~2.2km
    ];
    expect(rankBusStations(rows, '시장', near).map((r) => r.stId)).toEqual([
      'near-contains',
      'mid-contains',
      'far-prefix',
      'far-exact',
    ]);
  });

  it('기준점 있어도 정류소 번호가 똑같은 정류장은 맨 앞 — 번호 앞자리 일치는 거리순에 섞인다', () => {
    const near = { lat: 37.5, lng: 127.0 };
    const rows = [row('near', '22091', '다른곳', 37.5, 127.0), row('far-exact', '22090', '먼곳', 37.7, 127.0)];
    expect(rankBusStations(rows, '22090', near).map((r) => r.stId)).toEqual(['far-exact']);
    expect(rankBusStations(rows, '2209', near).map((r) => r.stId)).toEqual(['near', 'far-exact']);
  });
});

describe('sortByDistance', () => {
  it('가까운 순, 같은 거리면 원래 순서', () => {
    const near = { lat: 37.5, lng: 127.0 };
    const rows = [row('far', '1', 'x', 37.6), row('same1', '2', 'x', 37.51), row('same2', '3', 'x', 37.51), row('near', '4', 'x', 37.5)];
    expect(sortByDistance(rows, near).map((r) => r.stId)).toEqual(['near', 'same1', 'same2', 'far']);
  });
});
