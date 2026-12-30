import { describe, expect, it } from 'vitest';
import type { RestAreaRaw } from './ex-api.adapter.js';
import {
  buildFacilities,
  buildMenus,
  buildRestAreaSnapshot,
  formatPhone,
  layoutRoute,
  parseFuelPrice,
  parseRestAreaDate,
  parseRestAreaName,
} from './rest-area-build.js';
import { TOWARD_COORDS } from './rest-area-curated.js';

const NOW = new Date('2026-12-30T00:00:00Z');
const CUTOFF = '2023-12-30';

const point = (id: string, name: string, toward: string | null, lat: number, lng: number, updown: 'up' | 'down' | null = null) => ({
  id,
  name,
  toward,
  lat,
  lng,
  towardAt: toward ? (TOWARD_COORDS[toward] ?? null) : null,
  updown,
});

describe('이름·날짜·값 읽기', () => {
  it('이름에서 방향을 떼어 낸다', () => {
    expect(parseRestAreaName('기흥(부산)휴게소')).toEqual({ base: '기흥', toward: '부산' });
    expect(parseRestAreaName('내린천휴게소')).toEqual({ base: '내린천', toward: null });
    expect(parseRestAreaName('양북임시(상)휴게소')).toEqual({ base: '양북임시', toward: '상행' });
  });
  it('원천의 날짜 표기 세 가지를 하나로', () => {
    expect(parseRestAreaDate('2026-06-19')).toBe('2026-06-19');
    expect(parseRestAreaDate('16/03/10')).toBe('2016-03-10');
    expect(parseRestAreaDate('07/12/2024 17:21:31.')).toBe('2024-07-12');
    expect(parseRestAreaDate('')).toBeNull();
  });
  it('유가 — 없음(X)·엉뚱한 값은 null', () => {
    expect(parseFuelPrice('1,685원')).toBe(1685);
    expect(parseFuelPrice('X')).toBeNull();
    expect(parseFuelPrice('16원')).toBeNull();
  });
  it('전화번호에 줄표를 넣는다', () => {
    expect(formatPhone('0639201122')).toBe('063-920-1122');
    expect(formatPhone('02-578-3372')).toBe('02-578-3372');
  });
});

describe('메뉴', () => {
  const food = (foodNm: string, foodCost: string, lastDtime: string, flags: Record<string, string> = {}) => ({ foodNm, foodCost, lastDtime, seasonMenu: '4', ...flags });

  it('추천·인기를 앞에 두고, 한 끼가 아닌 추천은 목록 한 줄에 올리지 않는다', () => {
    const out = buildMenus(
      [
        food('공기밥', '1000', '2026-01-01', { recommendyn: 'Y' }),
        food('떡볶이', '6000', '2026-01-01'),
        food('★옛날돈까스☆', '11500', '2025-01-20', { recommendyn: 'Y' }),
        food('국밥', '9500', '2026-04-06', { recommendyn: 'Y', bestfoodyn: 'Y' }),
      ],
      CUTOFF,
    );
    expect(out.menus.map((m) => m.name)).toEqual(['국밥', '옛날돈까스', '공기밥', '떡볶이']);
    expect(out.headlineMenus).toEqual([
      { name: '국밥', price: 9500 },
      { name: '옛날돈까스', price: 11500 },
    ]);
    expect(out.menuUpdatedAt).toBe('2026-04-06');
    expect(out.menuStale).toBe(false);
  });
  it('새 메뉴가 있으면 3년 넘은 줄은 빼고, 같은 이름은 최근 것만', () => {
    const out = buildMenus([food('우동', '5000', '2016-05-01'), food('우동', '7000', '2026-05-01'), food('옛 메뉴', '4000', '2017-01-01')], CUTOFF);
    expect(out.menus.map((m) => [m.name, m.price])).toEqual([['우동', 7000]]);
  });
  it('전부 오래됐으면 이름만 남기고 가격은 주지 않는다', () => {
    const out = buildMenus([food('국밥', '6000', '2016-07-19', { recommendyn: 'Y' })], CUTOFF);
    expect(out).toMatchObject({ menuStale: true, headlineMenus: [], menuUpdatedAt: '2016-07-19' });
    expect(out.menus).toMatchObject([{ name: '국밥', price: null }]);
  });
});

describe('편의시설', () => {
  const conv = [
    { psCode: '04', psDesc: '수유쇼파', stime: '00:00', etime: '24:00', redDtime: '16/03/10' },
    { psCode: '05', psDesc: '약국', stime: '09:00', etime: '18:00', redDtime: '16/03/10' },
    { psCode: '02', psDesc: '2층', stime: '06:00', etime: '22:00', redDtime: '25/05/01' },
    { psCode: '01', psDesc: null, stime: '00:00', etime: '24:00', redDtime: '16/03/10' },
  ];
  it('표준데이터의 있음·없음이 오래된 등록값을 이긴다', () => {
    const out = buildFacilities(conv, { nrsgYn: 'Y', parmacyYn: 'N', shltrYn: 'N', busTrnsitYn: 'N', crrpwrkYn: 'N' }, '2026-09-17', CUTOFF);
    expect(out.map((f) => f.code)).toEqual(['04', '02', '01']);
    expect(out[0]).toEqual({ code: '04', desc: null, hours: null, asOf: '2026-09-17', stale: false });
    expect(out[1]).toMatchObject({ desc: '2층', hours: '06:00~22:00', stale: false });
    expect(out[2]).toMatchObject({ asOf: '2016-03-10', stale: true });
  });
  it('표준데이터가 없는 곳은 등록값을 연도와 함께 그대로', () => {
    expect(buildFacilities(conv, null, null, CUTOFF).map((f) => [f.code, f.stale])).toEqual([
      ['04', true],
      ['02', false],
      ['01', true],
      ['05', true],
    ]);
  });
});

describe('노선 순서와 방향', () => {
  it('목적지로 방향을 정한다 — 원천 상행/하행이 거꾸로여도(남해선)', () => {
    const { placed, directions } = layoutRoute([
      point('1', '섬진강', '순천', 34.98, 127.75, 'up'),
      point('2', '섬진강', '부산', 34.981, 127.751, 'down'),
      point('3', '함안', '순천', 35.294, 128.344, 'up'),
      point('4', '함안', '부산', 35.294, 128.347, 'down'),
      point('5', '진영', '부산', 35.3, 128.7, 'down'),
    ]);
    expect(directions).toEqual([
      { dir: 'fwd', label: '부산 방향' },
      { dir: 'bwd', label: '순천 방향' },
    ]);
    const fwd = [...placed].filter(([, v]) => v.dirs.includes('fwd')).sort((a, b) => a[1].seq - b[1].seq);
    expect(fwd.map(([id]) => id)).toEqual(['2', '4', '5']);
  });
  it('방향이 없는 통합 휴게소는 양쪽 다', () => {
    const { placed } = layoutRoute([point('1', '화성', '목포', 37.14, 126.88), point('2', '행담도', null, 36.94, 126.81), point('3', '서산', '서울', 36.7, 126.6)]);
    expect(placed.get('2')).toEqual({ dirs: ['fwd', 'bwd'], seq: 1 });
  });
  it('마주 보는 두 곳의 목적지가 다 북쪽이면(오산) 상행/하행으로 가른다', () => {
    const { placed } = layoutRoute([point('1', '오산', '봉담', 37.179, 127.0374, 'up'), point('2', '오산', '동탄', 37.1764, 127.0389, 'down')]);
    expect(placed.get('1')!.dirs).toEqual(['bwd']);
    expect(placed.get('2')!.dirs).toEqual(['fwd']);
  });
  it('양쪽 이름이 같아지는 순환선은 방향을 두지 않는다', () => {
    const { directions } = layoutRoute([point('1', '의왕', '일산', 37.39, 127.02, 'up'), point('2', '양주', '일산', 37.68, 126.92, 'up'), point('3', '구리', '일산', 37.6, 127.13, 'up')]);
    expect(directions.length).not.toBe(2);
  });
});

describe('졸음쉼터를 함께 세우기', () => {
  const shelter = (id: string, name: string, toward: string, lat: number, lng: number) => ({ ...point(id, name, toward, lat, lng), shelter: true });
  it('방향 이름은 휴게소의 목적지로, 그쪽에 휴게소가 없으면 쉼터의 목적지로', () => {
    const { directions } = layoutRoute([
      point('1', '기흥', '부산', 37.2, 127.1),
      shelter('s1', '쉼터 오산', '대구', 37.1, 127.1),
      shelter('s2', '쉼터 남사', '대구', 37.0, 127.1),
      shelter('s3', '쉼터 입장', '서울', 36.9, 127.1),
    ]);
    expect(directions).toEqual([
      { dir: 'fwd', label: '부산 방향' },
      { dir: 'bwd', label: '서울 방향' },
    ]);
  });
  it('순환선은 북쪽에서 시계 방향으로 늘어놓고 방향을 두지 않는다', () => {
    const { placed, directions } = layoutRoute(
      [
        point('w', '김포', '일산', 37.59, 126.77),
        point('e', '구리', '일산', 37.6, 127.13),
        shelter('s', '쉼터 청계', '판교', 37.39, 127.02),
        point('n', '양주', '일산', 37.75, 126.97),
      ],
      true,
    );
    expect(directions).toEqual([]);
    expect([...placed].sort((a, b) => a[1].seq - b[1].seq).map(([id]) => id)).toEqual(['e', 's', 'w', 'n']);
  });
});

describe('전체 묶기', () => {
  const master = (svarCd: string, svarNm: string, extra: Record<string, unknown> = {}) => ({
    svarCd,
    svarNm,
    svarGsstClssNm: '휴게소',
    routeCd: '0010',
    routeNm: '경부선',
    gudClssNm: '하행',
    cocrPrkgTrcn: '100',
    fscarPrkgTrcn: '0',
    dspnPrkgTrcn: '6',
    rprsTelNo: '0312865001',
    ...extra,
  });
  const raw: RestAreaRaw = {
    facilities: [
      master('000005', '기흥(부산)휴게소'),
      master('000003', '죽전(서울)휴게소', { gudClssNm: '상행' }),
      // 손질 표가 경기 광주·광주원주선으로 바로잡는 곳.
      master('000491', '광주(광주)휴게소', { routeCd: '0550', routeNm: '중앙선', gudClssNm: '상행' }),
      // 손질 표에도 없고 위치 자료도 없는 새 휴게소.
      master('999999', '새로생긴(부산)휴게소'),
      // 휴게소가 아닌 것·일부러 뺀 곳.
      master('000900', '오산졸음쉼터(서울)'),
      master('000408', '기흥복합휴게소'),
      master('000006', '기흥(부산)주유소', { svarGsstClssNm: '주유소' }),
    ],
    std: [
      { entrpsNm: '기흥(부산)', latitude: '37.2351', longitude: '127.1046', restAreaType: '일반휴게소', prkplceCo: '500', nrsgYn: 'Y', phoneNumber: '031-286-5001', referenceDate: '2026-09-17' },
    ],
    locations: [{ stdRestCd: '000003', xValue: '127.104397', yValue: '37.332583' }],
    foods: [{ stdRestCd: '000005', foodNm: '돈가스', foodCost: '12000', recommendyn: 'Y', lastDtime: '2026-06-19' }],
    convs: [],
    brands: [
      { stdRestCd: '000005', brdName: '드롭탑(커피전문점)', stime: '08:00', etime: '20:00', redDtime: '25/11/07' },
      { stdRestCd: '000005', brdName: '옛날가게', stime: '08:00', etime: '20:00', redDtime: '16/03/10' },
    ],
    fuels: [
      { serviceAreaCode2: '000006', serviceAreaName: '기흥(부산)주유소', gasolinePrice: '1,770원', diselPrice: '1,771원', lpgPrice: 'X' },
      { serviceAreaCode2: '000507', serviceAreaName: '성남(구리)주유소', gasolinePrice: '1,700원', diselPrice: '1,600원', lpgPrice: 'X' },
    ],
    notices: [],
  };
  const lots = {
    parkingBase: '2026-07-31',
    surveyed: '2024-10',
    busyFrom: 20,
    quietTo: 10,
    rows: {
      '기흥(부산)': { total: 500, large: 80, small: 400, disabled: 20, daily: 10000 },
      '죽전(서울)': { total: 200, large: 50, small: 140, disabled: 10, daily: null },
    },
  };
  const { snapshot, report } = buildRestAreaSnapshot(raw, NOW, lots);
  const byId = (id: string) => snapshot.areas.find((a) => a.id === id)!;

  it('휴게소만 남기고 좌표는 손질 표 → 표준데이터 → 도로공사 순', () => {
    expect(snapshot.areas.map((a) => a.id)).toEqual(['000005', '000003', '000491', '999999']);
    expect(byId('000005')).toMatchObject({ lat: 37.2351, kind: 'general', parking: { total: 500, small: 400, large: 80, disabled: 20 }, phone: '031-286-5001' });
    expect(byId('000003')).toMatchObject({ lat: 37.332583, phone: '031-286-5001' });
    expect(byId('999999')).toMatchObject({ lat: null, lng: null, kind: 'temporary' });
    expect(report).toMatchObject({ excluded: 1, noCoord: ['새로생긴(부산)휴게소'], coordBy: { curated: 1, std: 1, ex: 1, none: 1 } });
  });
  it('주차면은 연간 파일로 — 합계가 표준데이터와 다르면 나눈 값은 주지 않고, 파일에 없으면 모른다고 한다', () => {
    expect(byId('000003').parking).toEqual({ total: 200, small: 140, large: 50, disabled: 10 });
    expect(byId('999999').parking).toEqual({ total: null, small: null, large: null, disabled: null });
    const std = [{ ...raw.std[0]!, prkplceCo: '520' }];
    const changed = buildRestAreaSnapshot({ ...raw, std }, NOW, lots).snapshot.areas.find((a) => a.id === '000005')!;
    expect(changed.parking).toEqual({ total: 520, small: null, large: null, disabled: null });
  });
  it('붐비는 정도는 한 면당 하루 차량으로, 조사하지 않은 곳은 비운다', () => {
    expect(byId('000005')).toMatchObject({ traffic: { daily: 10000, perLot: 20, surveyed: '2024-10' }, crowd: 'busy' });
    expect(byId('000003')).toMatchObject({ traffic: null, crowd: null });
  });
  it('경기 광주 휴게소는 광주원주선이고 서쪽으로 간다', () => {
    expect(byId('000491').routeCode).toBe('0520');
    expect(byId('000491').dirs).toEqual(['bwd']);
  });
  it('유가를 휴게소에 잇고, 이을 곳이 없는 주유소는 알린다', () => {
    expect(snapshot.fuels).toEqual({ '000005': [{ toward: '부산', gasoline: 1770, diesel: 1771, lpg: null }] });
    expect(report.fuelUnmatched).toEqual(['성남(구리)주유소']);
  });
  it('브랜드는 최근 3년 것만', () => {
    expect(byId('000005').brands).toEqual([{ name: '드롭탑', hours: '08:00~20:00' }]);
  });
});
