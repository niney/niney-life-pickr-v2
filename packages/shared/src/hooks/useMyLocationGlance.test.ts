import { describe, expect, it } from 'vitest';
import type { AirMeasureItemType, AirNearbyStationItemType } from '@repo/api-contract';
import { pickAirStation } from './useMyLocationGlance.js';

// 측정소 고르기(2026-12-27) — 상단바 칩과 /air 기본 측정소가 같은 규칙: 가까운 5곳 중 표시 등급이 있고 3시간 안에 잰
// 가장 가까운 곳, 그곳이 도로변이면 도로변이 아닌 유효 측정소가 1,000m 안쪽 차이로 있을 때 그쪽. 가장 가까운 곳을
// 쓰지 않으면 그 이름과 사정을 함께 돌려준다(화면 문구 '가장 가까운 ○○는 측정값 없음'). 전엔 1곳만 받아 그대로 썼다.

const NOW = Date.parse('2026-12-27T11:30:00+09:00');
const at = (minAgo: number): string => new Date(NOW - minAgo * 60_000 + 9 * 3_600_000).toISOString().replace('Z', '+09:00');

const measure = (stationName: string, over: Partial<AirMeasureItemType> = {}): AirMeasureItemType => ({
  stationName,
  stationCode: null,
  sidoName: '서울',
  mangName: '도시대기',
  dataTime: null,
  measuredAt: at(30),
  so2: null,
  co: null,
  o3: null,
  no2: null,
  pm10: 30,
  pm25: 20,
  pm10Avg24: null,
  pm25Avg24: null,
  khai: 70,
  khaiGrade: 2,
  so2Grade: null,
  coGrade: null,
  o3Grade: null,
  no2Grade: null,
  pm10Grade: 2,
  pm25Grade: 2,
  pm10Grade1h: null,
  pm25Grade1h: null,
  flags: { so2: null, co: null, o3: null, no2: null, pm10: null, pm25: null },
  ...over,
});

const station = (
  stationName: string,
  dist: number,
  m: AirMeasureItemType | null,
  mangName = '도시대기',
): AirNearbyStationItemType => ({
  stationName,
  addr: `서울 ${stationName}`,
  sidoName: '서울',
  mangName,
  year: null,
  items: ['PM10', 'PM2.5'],
  lat: 37.5,
  lng: 127,
  dist,
  measure: m,
});

describe('pickAirStation', () => {
  it('가장 가까운 곳에 값이 있으면 그곳 — 대신 쓴 사정 없음', () => {
    const items = [station('종로구', 500, measure('종로구')), station('중구', 1800, measure('중구'))];
    const pick = pickAirStation(items, NOW);
    expect(pick.station?.stationName).toBe('종로구');
    expect(pick.grade).toEqual({ grade: 2, source: 'khai' });
    expect(pick.nearest?.stationName).toBe('종로구');
    expect(pick.skipped).toBeNull();
  });

  it('가장 가까운 곳에 측정값이 없으면 다음 곳 + "가장 가까운 ○○는 측정값 없음"(no-value)', () => {
    const items = [station('종로구', 500, null), station('성북구', 1800, measure('성북구'))];
    const pick = pickAirStation(items, NOW);
    expect(pick.station?.stationName).toBe('성북구');
    expect(pick.skipped).toEqual({ stationName: '종로구', reason: 'no-value' });
  });

  it('측정 행은 있어도 표시 등급(통합지수·PM2.5·PM10)이 모두 없으면 값 없음과 같다', () => {
    const blank = measure('종로구', { khaiGrade: null, pm25Grade: null, pm10Grade: null });
    const pick = pickAirStation([station('종로구', 500, blank), station('성북구', 1800, measure('성북구'))], NOW);
    expect(pick.station?.stationName).toBe('성북구');
    expect(pick.skipped).toEqual({ stationName: '종로구', reason: 'no-value' });
  });

  it('통합지수가 없으면 PM2.5 등급으로 고른다(출처 pm25)', () => {
    const noKhai = measure('종로구', { khaiGrade: null, pm25Grade: 3 });
    expect(pickAirStation([station('종로구', 500, noKhai)], NOW).grade).toEqual({ grade: 3, source: 'pm25' });
  });

  it('3시간이 넘은 측정값은 쓰지 않는다(old) — 3시간 정각까지는 쓴다', () => {
    const stale = station('종로구', 500, measure('종로구', { measuredAt: at(181) }));
    const edge = station('중구', 900, measure('중구', { measuredAt: at(180) }));
    const pick = pickAirStation([stale, edge], NOW);
    expect(pick.station?.stationName).toBe('중구');
    expect(pick.skipped).toEqual({ stationName: '종로구', reason: 'old' });
    // 측정 시각이 없으면 얼마나 오래됐는지 몰라 쓰지 않는다.
    expect(pickAirStation([station('종로구', 500, measure('종로구', { measuredAt: null }))], NOW).station).toBeNull();
  });

  it('고른 곳이 도로변이면 도로변이 아닌 유효 측정소가 1,000m 안쪽 차이로 있을 때 그쪽(roadside)', () => {
    const items = [
      station('청계천로', 200, measure('청계천로', { mangName: '도로변대기' }), '도로변대기'),
      station('종로구', 1200, measure('종로구')),
    ];
    const pick = pickAirStation(items, NOW);
    expect(pick.station?.stationName).toBe('종로구');
    expect(pick.skipped).toEqual({ stationName: '청계천로', reason: 'roadside' });
  });

  it('도로변이 아닌 곳이 1,000m 보다 멀거나 값이 없으면 도로변을 그대로 쓴다', () => {
    const roadside = station('청계천로', 200, measure('청계천로'), '도로변대기');
    const far = pickAirStation([roadside, station('종로구', 1201, measure('종로구'))], NOW);
    expect(far.station?.stationName).toBe('청계천로');
    expect(far.skipped).toBeNull();
    const empty = pickAirStation([roadside, station('종로구', 600, null)], NOW);
    expect(empty.station?.stationName).toBe('청계천로');
  });

  it('가장 가까운 곳에 값이 없고 다음 유효한 곳이 도로변이면 — 양보는 그 도로변 기준 1,000m, 사정은 가장 가까운 곳 기준', () => {
    const items = [
      station('종로구', 300, null),
      station('청계천로', 800, measure('청계천로'), '도로변대기'),
      station('중구', 1700, measure('중구')),
    ];
    const pick = pickAirStation(items, NOW);
    expect(pick.station?.stationName).toBe('중구');
    expect(pick.skipped).toEqual({ stationName: '종로구', reason: 'no-value' });
  });

  it('쓸 곳이 하나도 없으면 station·grade 는 null, 가장 가까운 곳은 돌려준다(안내용)', () => {
    const pick = pickAirStation([station('종로구', 500, null), station('중구', 900, measure('중구', { measuredAt: at(300) }))], NOW);
    expect(pick.station).toBeNull();
    expect(pick.grade).toBeNull();
    expect(pick.nearest?.stationName).toBe('종로구');
    expect(pick.skipped).toBeNull();
    expect(pickAirStation([], NOW)).toEqual({ station: null, grade: null, nearest: null, skipped: null });
  });

  it('응답 순서와 상관없이 거리순으로 본다', () => {
    const pick = pickAirStation([station('중구', 1800, measure('중구')), station('종로구', 500, measure('종로구'))], NOW);
    expect(pick.station?.stationName).toBe('종로구');
  });
});
