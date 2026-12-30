import { describe, expect, it } from 'vitest';
import { classifyNotice, findNoticeAreas, linkNotices, parseNoticePeriod, parseNoticeRows, type NoticeArea } from './rest-area-notice.js';

const TODAY = '2026-12-31';
const area = (id: string, name: string, toward: string | null, routeCode: string, dirs: string[], lat = 36, lng = 127): NoticeArea => ({ id, name, toward, routeCode, dirs, lat, lng });
const AREAS: NoticeArea[] = [
  area('D1', '대천', '목포', '0150', ['fwd']),
  area('D2', '대천', '서울', '0150', ['bwd']),
  area('G1', '고창고인돌', '목포', '0150', ['fwd']),
  area('G2', '고창고인돌', '서울', '0150', ['bwd']),
  area('H', '행담도', null, '0150', ['fwd', 'bwd']),
  area('Y1', '여주', '강릉', '0500', ['fwd']),
  area('Y2', '여주', '인천', '0500', ['bwd']),
  area('N1', '군위', '부산', '0550', ['fwd']),
  area('N2', '군위', '춘천', '0550', ['bwd']),
  area('S1', '신탄진', '서울', '0010', ['bwd']),
  area('S2', '신탄진', '부산', '0010', ['fwd']),
  area('J1', '장유', '서부산', '1040', ['fwd'], 35.2, 128.79),
  area('J2', '서부산', '순천', '1040', ['bwd'], 35.2, 128.95),
];
const row = (smsText: string, over: Record<string, unknown> = {}) => ({ smsText, accDate: '2026.11.25', accProcessNM: '진행', nosunNM: '0150', latitude: null, altitude: null, ...over });
const link = (rows: Record<string, unknown>[], today = TODAY) => linkNotices(parseNoticeRows(rows), AREAS, today);
const idsOf = (smsText: string, nosunNM: string, over: Record<string, unknown> = {}) => [...link([row(smsText, { nosunNM, ...over })]).byArea.keys()].sort();

describe('언제', () => {
  it.each([
    ['운영중단 11.30(월) 15:00부터', '2026-11-25', '2026-11-30', null],
    ['이용 불가 ~ 2027. 1. 21(목)', '2026-05-31', null, '2027-01-21'],
    ['이용 불가(~27.2.28)', '2026-10-14', null, '2027-02-28'],
    ['153.7k 군위휴게소 이용불가(26.11.26~27.01.31)', '2026-11-25', '2026-11-26', '2027-01-31'],
    ['임시폐쇄 9.14(월)09시~12.31(목)18시', '2026-09-08', '2026-09-14', '2026-12-31'],
    ['영업중단 ( ~27년2월)', '2026-11-23', null, '2027-02-28'],
    ['운영 중단 12.28(월)~27년 01월01일(금)오후', '2026-12-24', '2026-12-28', '2027-01-01'],
    ['폐쇄 (2025.8월~2027.5월 31.', '2025-08-14', '2025-08-01', '2027-05-31'],
    ['폐쇄(~12월)', '2026-10-18', null, '2026-12-31'],
    ['장기차단(~1월31일)', '2026-12-10', null, '2027-01-31'],
    ['이용불가 수리완료시까지~', '2026-11-05', null, null],
    ['194k 김천휴게소 이용불가', '2026-12-30', null, null],
  ])('%s', (body, registered, from, until) => {
    expect(parseNoticePeriod(body, registered)).toEqual({ from, until });
  });
});

describe('무엇이', () => {
  it.each([
    ['대천휴게소(양방향) 운영중단', 'closed', false],
    ['여주(인천)휴게소 .주차장 폐쇄,다음휴게소 이용', 'closed', false],
    ['군위휴게소 공사 중 이용불가, 주유소 이용가능', 'closed', true],
    ['시설개선 공사로 영업중단/주유소,충전소 정상영업/주차장,화장실 이용불가', 'closed', true],
    ['고창휴게소 주유소 개선 공사로 인한 이용 불가', 'fuel', false],
    ['오수휴게소 수소충전소 이용불가', 'part', false],
    ['신탄진휴게소 화물차라운지 운영 중단', 'part', false],
    ['망향휴게소 소형주차장 일부 폐쇄', 'part', false],
    ['휴게소 확장공사 작업중 / 장기차단', 'info', false],
  ])('%s → %s', (body, kind, fuelOpen) => {
    expect(classifyNotice(body)).toEqual({ kind, fuelOpen });
  });
});

describe('어디가', () => {
  it('문장 속 방향으로 가른다 — 원천의 방향 칸은 반대로 적힌 것이 많다', () => {
    expect(idsOf('대천휴게소(양방향) 운영중단', '0150')).toEqual(['D1', 'D2']);
    expect(idsOf('고창휴게소(목포방향) 주유소 이용 불가', '0150', { startEndTypeCode: '서울방향' })).toEqual(['G1']);
    expect(idsOf('여주(인천)휴게소 .주차장 폐쇄', '0500', { startEndTypeCode: '강릉방향' })).toEqual(['Y2']);
    expect(idsOf('(부산방향)153.7k 군위휴게소 공사 중 이용불가', '0550')).toEqual(['N1']);
    expect(idsOf('신탄진(부산) 수소충전소 일시 영업중단', '0010')).toEqual(['S2']);
  });
  it('이름에 없는 도시로 적었으면 그 노선에서 같은 쪽으로 가는 휴게소로', () => {
    // 군위의 짝은 부산·춘천인데 '강릉' 처럼 다른 노선 도시면 가리지 못한다.
    expect(findNoticeAreas({ text: '(강릉방향) 군위휴게소 폐쇄', date: TODAY, routeCode: '0550', lat: null, lng: null }, AREAS)).toMatchObject({ sure: false });
    expect(idsOf('(목포방향) 대천휴게소 폐쇄', '0150')).toEqual(['D1']);
  });
  it('방향을 모르면 양쪽에 문장만 보이고 닫혔다고 하지 않는다', () => {
    const { byArea } = link([row('여주휴게소 폐쇄', { nosunNM: '0500' })]);
    expect([...byArea.keys()].sort()).toEqual(['Y1', 'Y2']);
    expect(byArea.get('Y1')![0]!.kind).toBe('info');
  });
  it('방향이 하나뿐인 통합 휴게소는 그대로', () => {
    expect(link([row('행담도휴게소 폐쇄')]).byArea.get('H')![0]!.kind).toBe('closed');
  });
  it('졸음쉼터 공지는 쉼터에 — 같은 이름의 휴게소에는 붙지 않는다', () => {
    const places: NoticeArea[] = [
      ...AREAS,
      { ...area('sN1', '북대전', '논산', '2510', ['fwd'], 36.4, 127.35), shelter: true },
      { ...area('sN2', '북대전', '회덕', '2510', ['bwd'], 36.4, 127.36), shelter: true },
      { ...area('sY', '여주', '인천', '0500', ['bwd']), shelter: true },
      { ...area('sC', '창녕', '양평', '0450', ['bwd'], 35.5, 128.5), shelter: true },
    ];
    const to = (smsText: string, nosunNM: string, over: Record<string, unknown> = {}) =>
      [...linkNotices(parseNoticeRows([row(smsText, { nosunNM, ...over })]), places, TODAY).byArea].map(([id, list]) => [id, list[0]!.kind]);
    expect(to('북대전졸음쉼터(회덕방향) 임시폐쇄 9.14(월)09시~12.31(목)18시/신탄진 휴게소 이용가능', '2510')).toEqual([['sN2', 'closed']]);
    expect(to('창녕졸음쉼터(34K) (양평) 남자화장실 이용 불가', '0450')).toEqual([['sC', 'part']]);
    expect(to('영동선 여주졸음쉼터(인천방향) 폐쇄', '0500')).toEqual([['sY', 'closed']]);
    expect(to('여주(인천)휴게소 .주차장 폐쇄', '0500')).toEqual([['Y2', 'closed']]);
    // 이름이 없으면 좌표로.
    expect(to('(양평방향) 시설물 작업 중 쉼터이용불가', '0450', { latitude: 35.501, altitude: 128.501 })).toEqual([['sC', 'closed']]);
  });
  it('졸음쉼터 공지에 곁들인 휴게소 이름에는 붙이지 않는다', () => {
    expect(idsOf('북대전졸음쉼터(회덕방향) 임시폐쇄 9.14~12.31/신탄진 휴게소 이용가능', '2510')).toEqual([]);
    expect(idsOf('여주(인천)휴게소 .주차장 폐쇄,다음휴게소 이용', '0500')).toEqual(['Y2']);
  });
  it('이름이 없으면 좌표로 — 같은 노선 1.5km 안', () => {
    const at = { latitude: 35.204094, altitude: 128.79726 };
    expect(idsOf('(부산방향) 시설개선 공사로 영업중단 (~27년2월)/주유소 정상영업', '1040', at)).toEqual(['J1']);
    expect(idsOf('(부산방향) 시설개선 공사로 영업중단', '1040', { latitude: 35.3, altitude: 128.5 })).toEqual([]);
  });
  it('어느 휴게소인지 못 찾은 공지는 알린다', () => {
    expect(link([row('없는이름휴게소 폐쇄')]).unmatched).toEqual(['없는이름휴게소 폐쇄']);
  });
});

describe('묶기', () => {
  it('끝난 것·종료된 것·끝나는 날 없이 1년 지난 것은 뺀다', () => {
    expect(link([row('대천휴게소(양방향) 폐쇄(~12.30)')]).byArea.size).toBe(0);
    expect(link([row('대천휴게소(양방향) 폐쇄(~12.31)')]).byArea.size).toBe(2);
    expect(link([row('대천휴게소(양방향) 폐쇄', { accProcessNM: '종료' })]).byArea.size).toBe(0);
    expect(link([row('대천휴게소(양방향) 폐쇄', { accDate: '2025.12.01' })]).byArea.size).toBe(0);
  });
  it('아직 시작하지 않은 것은 시작하는 날을 남기고, 심한 것·지금 것을 앞에 둔다', () => {
    const { byArea } = link([
      row('대천휴게소(양방향) 폐쇄 1.10(토)~', { accDate: '2026.12.28' }),
      row('대천휴게소(양방향) 주유소 이용 불가'),
      row('대천휴게소(양방향) 운영중단 11.30(월) 15:00부터'),
    ]);
    expect(byArea.get('D1')!.map((n) => [n.kind, n.from])).toEqual([
      ['closed', null],
      ['fuel', null],
      ['closed', '2027-01-10'],
    ]);
  });
  it('원문의 별표·따옴표는 지운다', () => {
    expect(parseNoticeRows([row('** 대천휴게소(양방향)  운영중단 (`26.11.26~`27.01.31) **')])[0]!.text).toBe('대천휴게소(양방향) 운영중단 (26.11.26~27.01.31)');
  });
});
