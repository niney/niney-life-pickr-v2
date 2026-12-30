import { describe, expect, it } from 'vitest';
import { REST_AREA_LOTS, buildRestAreaLots } from './rest-area-lots.js';

const parking = [
  { 휴게소명: '기흥(부산)', 합계: '433', 대형: '68', 소형: '344', 장애인: '21' },
  { 휴게소명: '남한강(통합)', 합계: '100', 대형: '10', 소형: '85', 장애인: '5' },
  { 휴게소명: '익산미륵사지(순천)', 합계: '200', 대형: '20', 소형: '175', 장애인: '5' },
  { 휴게소명: '합이틀린(서울)', 합계: '100', 대형: '1', 소형: '2', 장애인: '3' },
];
const traffic = [
  { 휴게소명: '기흥(부산)', '1일 이용객수(17년)': '11207', '1일 차량 통행량(24년)': '10,214' },
  { 휴게소명: '여산(순천)', '1일 이용객수(17년)': '', '1일 차량 통행량(24년)': '2000' },
  { 휴게소명: '목감(서울)', '1일 이용객수(17년)': '', '1일 차량 통행량(24년)': '500' },
];

describe('휴게소 주차면·하루 차량', () => {
  it('이름을 맞추고, 합이 틀린 행은 뺀다', () => {
    const { lots, report } = buildRestAreaLots(parking, traffic, { parkingBase: '2026-07-31', surveyed: '2024-10' });
    expect(lots.rows).toEqual({
      '기흥(부산)': { total: 433, large: 68, small: 344, disabled: 21, daily: 10214 },
      남한강: { total: 100, large: 10, small: 85, disabled: 5, daily: null },
      '익산미륵사지(순천)': { total: 200, large: 20, small: 175, disabled: 5, daily: 2000 },
    });
    expect(report).toEqual({ badSum: ['합이틀린(서울)'], trafficOnly: ['목감(서울)'], withDaily: 2 });
  });
  it('커밋한 자료 — 200곳이 넘고 모두 합이 맞는다', () => {
    const rows = Object.values(REST_AREA_LOTS.rows);
    expect(rows.length).toBeGreaterThan(200);
    expect(rows.filter((r) => r.large + r.small + r.disabled !== r.total)).toEqual([]);
    expect(REST_AREA_LOTS.quietTo).toBeLessThan(REST_AREA_LOTS.busyFrom);
  });
});
