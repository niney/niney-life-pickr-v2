import { describe, expect, it } from 'vitest';
import type { HousingPointType, HousingPointsResultType } from '@repo/api-contract';
import { buildHousingMarkers, formatHousingDealYmShort, formatHousingLoadedPeriod, isHousingDealOld } from './housingMarkers';

// 집값 배지의 거래일(2026-12-27) — 최근 거래·다른 조건 거래 배지의 계약일이 12개월보다 오래면 흐리게 + 짧은 연월("'24.03"),
// 최근 것은 그대로. 12개월 경계는 서버의 '최근 12개월' 집계(count12: 12개월 전 같은 날부터)와 같다. 고른 배지는 흐리지 않다.

const TODAY = '2026-12-27';

const point = (over: Partial<HousingPointType>): HousingPointType => ({
  id: 'A1',
  lat: 37.58,
  lng: 126.97,
  name: '청운현대',
  households: 60,
  latest: null,
  fallback: null,
  official: null,
  saleType: null,
  flood: null,
  ...over,
});

const pointsResult = (items: HousingPointType[]): HousingPointsResultType => ({
  mode: 'points',
  dealType: 'trade',
  band: 'all',
  items,
  cells: [],
  total: items.length,
  truncated: false,
  minPointZoom: 15,
  fetchedAt: '2026-12-20T00:00:00.000Z',
});

const svgOf = (dataUrl: string): string => decodeURIComponent(dataUrl.slice(dataUrl.indexOf(',') + 1));
const iconOf = (p: HousingPointType) => {
  const icon = buildHousingMarkers(pointsResult([p]), TODAY)[0]!.icon!;
  return { src: svgOf(icon.src), selected: svgOf(icon.selectedSrc) };
};

describe('isHousingDealOld — 12개월 경계', () => {
  it('12개월 전 같은 날부터는 최근, 그 전날부터 오래됨', () => {
    expect(isHousingDealOld('2025-12-27', TODAY)).toBe(false);
    expect(isHousingDealOld('2025-12-26', TODAY)).toBe(true);
    expect(isHousingDealOld('2026-11-30', TODAY)).toBe(false);
    expect(isHousingDealOld('2024-03-15', TODAY)).toBe(true);
  });

  it('달 끝 — 3/31 기준은 전년 3/31부터 최근, 윤년 2/29 기준은 전년 2/28(그 달 말일)부터 최근', () => {
    expect(isHousingDealOld('2025-03-31', '2026-03-31')).toBe(false);
    expect(isHousingDealOld('2025-03-30', '2026-03-31')).toBe(true);
    expect(isHousingDealOld('2027-02-28', '2028-02-29')).toBe(false);
    expect(isHousingDealOld('2027-02-27', '2028-02-29')).toBe(true);
  });

  it('짧은 연월 표기', () => {
    expect(formatHousingDealYmShort('2024-03-15')).toBe("'24.03");
    expect(formatHousingDealYmShort('이상한 값')).toBe('이상한 값');
  });
});

describe('buildHousingMarkers — 오래된 거래 배지', () => {
  it('최근 거래가 12개월보다 오래면 흐리게(반투명 묶음) + 연월, 고른 배지는 연월만', () => {
    const { src, selected } = iconOf(point({ latest: { price: 125000, rent: 0, area: 84.97, floor: 12, dealDate: '2024-03-15' } }));
    expect(src).toContain('<g opacity="0.55">');
    expect(src).toContain("12.5억 '24.03");
    expect(selected).not.toContain('opacity="0.55"');
    expect(selected).toContain("12.5억 '24.03");
  });

  it('12개월 안의 거래는 그대로(흐림·연월 없음)', () => {
    const { src, selected } = iconOf(point({ latest: { price: 125000, rent: 0, area: 84.97, floor: 12, dealDate: '2025-12-27' } }));
    expect(src).not.toContain('opacity="0.55"');
    expect(src).toContain('>12.5억<');
    expect(selected).toContain('>12.5억<');
  });

  it('다른 조건의 마지막 거래(회색 배지)도 같은 규칙', () => {
    const old = iconOf(point({ fallback: { dealType: 'jeonse', price: 31000, rent: 0, area: 59.8, floor: 5, dealDate: '2024-03-10' } }));
    expect(old.src).toContain('<g opacity="0.55">');
    expect(old.src).toContain("전세 3.1억 '24.03");
    const recent = iconOf(point({ fallback: { dealType: 'jeonse', price: 31000, rent: 0, area: 59.8, floor: 5, dealDate: '2026-10-01' } }));
    expect(recent.src).not.toContain('opacity="0.55"');
    expect(recent.src).toContain('>전세 3.1억<');
  });

  it('공시가격 배지는 거래일이 없어 그대로', () => {
    const { src } = iconOf(point({ official: { year: 2025, median: 52000, count: 60 } }));
    expect(src).not.toContain('opacity="0.55"');
    expect(src).toContain('공시 5.2억');
  });
});

describe('formatHousingLoadedPeriod — 적재 기간 표기', () => {
  it('YYYYMM 두 끝 → "2024.09~2026.08", 한쪽만 있으면 그쪽, 없으면 null', () => {
    expect(formatHousingLoadedPeriod('202409', '202608')).toBe('2024.09~2026.08');
    expect(formatHousingLoadedPeriod(null, '202608')).toBe('2026.08');
    expect(formatHousingLoadedPeriod(null, null)).toBeNull();
  });
});
