import { describe, expect, it } from 'vitest';
import { REST_AREA_ROUTES, TOWARD_COORDS } from './rest-area-curated.js';
import { DROWSY_SHELTERS, buildShelterData, shelterId, shelterRouteCode } from './rest-area-shelters.js';

const row = (over: Record<string, string> = {}): Record<string, string> => ({
  졸음쉼터명: '태인',
  도로노선명: '호남선',
  도로노선번호: '25',
  도로노선방향: '순천기점 + 천안종점',
  소재지도로명주소: '',
  소재지지번주소: '전북특별자치도 정읍시 태인면 오봉리 150-3',
  위도: '35.66350643',
  경도: '126.9322504',
  주차면수: '14',
  화장실유무: 'Y',
  관리기관전화번호: '063-714-6000',
  데이터기준일자: '2026-02-25',
  ...over,
});

describe('졸음쉼터 자료 만들기', () => {
  it('종점을 가는 방향으로 읽고 노선 번호를 우리 코드로 바꾼다', () => {
    const { data, dropped } = buildShelterData([row()]);
    expect(dropped).toEqual([]);
    expect(data).toEqual({
      baseDate: '2026-02-25',
      rows: [
        {
          id: shelterId('태인', '0251', '천안'),
          name: '태인',
          toward: '천안',
          routeCode: '0251',
          lat: 35.663506,
          lng: 126.93225,
          lots: 14,
          toilet: true,
          addr: '전북특별자치도 정읍시 태인면 오봉리 150-3',
          phone: '063-714-6000',
        },
      ],
    });
  });
  it('한 번호에 길이 둘인 노선은 이름으로 가른다', () => {
    expect(shelterRouteCode('35', '통영대전선')).toBe('0351');
    expect(shelterRouteCode('35', '중부선')).toBe('0352');
    expect(shelterRouteCode('12', '광주대구선')).toBe('0122');
    expect(shelterRouteCode('10', '남해선(영암순천)')).toBe('0101');
    expect(shelterRouteCode('999', '새 노선')).toBeNull();
  });
  it('원천의 오타를 고치고, 읽지 못한 줄은 버리되 알린다', () => {
    const { data, dropped } = buildShelterData([
      row({ 졸음쉼터명: '화도 졸음쉼터', 도로노선번호: '60', 도로노선방향: '서울기점 + 양앙종점' }),
      row({ 도로노선번호: '999' }),
      row({ 도로노선방향: '' }),
      row({ 위도: '0' }),
      row({ 졸음쉼터명: '화도', 도로노선번호: '60', 도로노선방향: '서울기점 + 양양종점' }),
    ]);
    expect(data.rows.map((r) => [r.name, r.toward])).toEqual([['화도', '양양']]);
    expect(dropped).toHaveLength(4);
  });
});

describe('커밋한 졸음쉼터 자료', () => {
  const { rows, baseDate } = DROWSY_SHELTERS;
  it('겹치는 id 가 없고 모두 아는 노선·목적지다', () => {
    expect(rows.length).toBeGreaterThan(200);
    expect(baseDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(new Set(rows.map((r) => r.id)).size).toBe(rows.length);
    expect(rows.filter((r) => !/^s[0-9a-f]{8}$/.test(r.id))).toEqual([]);
    expect(rows.filter((r) => !REST_AREA_ROUTES[r.routeCode]).map((r) => r.routeCode)).toEqual([]);
    expect(rows.filter((r) => !TOWARD_COORDS[r.toward]).map((r) => r.toward)).toEqual([]);
  });
});
