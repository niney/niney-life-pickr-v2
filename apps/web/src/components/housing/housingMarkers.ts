import type { HousingCellType, HousingPointType, HousingPointsResultType } from '@repo/api-contract';
import {
  HOUSING_DEAL_COLOR,
  HOUSING_DEAL_TYPE_LABEL,
  buildHousingBadgeDataUrl,
  buildHousingBadgeSvg,
  buildHousingCellDataUrl,
  buildHousingEmptyMarkerDataUrl,
  buildHousingMutedBadgeDataUrl,
  buildHousingMutedBadgeSvg,
  formatHousingDealPrice,
  formatHousingPrice,
  formatHousingUnitPriceShort,
  formatHousingYm,
  housingDateMonthsAgo,
  housingFloodLevel,
  type HousingDealType,
  type HousingFloodLevel,
} from '@repo/utils';
import type { MapMarker } from '~/components/restaurant/MapCanvas';

// 집값 마커 빌더 — 서버 응답(단지 배지/집계 셀)을 MapCanvas 마커로. 글자는 SVG 안에 새기므로 라벨은
// 쓰지 않고 전부 fixedScale(줌과 무관하게 원본 크기). 배지 이미지는 `종류|글자|유형|선택` 키로 메모
// (한 화면에 같은 가격이 여럿 — 상한을 넘으면 통째로 비운다).
//
// 단지 배지 우선순위(선택 축 = 유형×면적 구간):
//   latest(축의 최근 거래, 유형색) → fallback(다른 조건의 마지막 거래, 회색 — 유형 라벨을 붙여 "같은 유형
//   이라도 다른 면적 구간" 임을 드러낸다) → official(공시가격 중위, 점선 회색) → 임대단지 회색 '임대' 배지
//   → 회색 점(정보 없음). 임대단지(K-apt 분양형태 '임대')는 폴백·공시 배지 글자 앞에 '임대 ' 를 붙인다.
// 알약 배지는 반경 100m 침수 흔적이 있으면 왼쪽에 물방울(1~4건 연한·5건 이상 진한 — utils housingFloodLevel).
// 회색 점(정보 없음)에는 물방울 자리가 없어 싣지 않는다 — 상세 카드에서 본다.
// 오래된 거래(2026-12-27) — 최근 거래·다른 조건 거래 배지의 계약일이 12개월보다 오래면 배지를 흐리게 하고 글자 뒤에 짧은 연월
// ("'24.03")을 붙인다(최근 것은 그대로). 기간 제한 없는 마지막 거래라 몇 년 전 가격이 지금 값처럼 보였다. 12개월 경계는
// 서버의 '최근 12개월' 집계(count12)와 같다. 고른 배지(꼬리 달린 큰 배지)는 흐리게 하지 않는다 — 연월만 붙는다.

// 계약일이 기준일(todayYmd)로부터 12개월보다 오래됐나 — 12개월 전 같은 날부터는 최근(서버 count12 와 같은 경계).
export const HOUSING_OLD_DEAL_MONTHS = 12;
export const isHousingDealOld = (dealDate: string, todayYmd: string): boolean =>
  dealDate < housingDateMonthsAgo(todayYmd, HOUSING_OLD_DEAL_MONTHS);
// 'YYYY-MM-DD' → "'24.03"(배지에 붙는 짧은 연월). 형식이 다르면 원문.
export const formatHousingDealYmShort = (dealDate: string): string => {
  const m = /^(\d{4})-(\d{2})/.exec(dealDate);
  return m ? `'${m[1]!.slice(2)}.${m[2]}` : dealDate;
};
// 적재된 계약년월 범위 'YYYYMM'~'YYYYMM' → '2024.09~2026.08'(한쪽만 있으면 그쪽, 둘 다 없으면 null) — 푸터(매매·전월세)와
// 상세의 '적재된 기간(…)에 … 거래가 없습니다'가 같은 표기.
export const formatHousingLoadedPeriod = (from: string | null | undefined, to: string | null | undefined): string | null => {
  const a = formatHousingYm(from);
  const b = formatHousingYm(to);
  if (a && b) return `${a}~${b}`;
  return a ?? b ?? null;
};

const EMPTY_ICON = { src: buildHousingEmptyMarkerDataUrl(false), selectedSrc: buildHousingEmptyMarkerDataUrl(true) };
const CACHE_MAX = 5000;
const OLD_BADGE_OPACITY = 0.55;
const badgeCache = new Map<string, string>();
type BadgeKind = 'deal' | 'fallback' | 'official';
const svgDataUrl = (svg: string): string => 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
// 흐린 배지 — 지도 마커엔 투명도 속성이 없어, utils 배지 SVG 의 내용을 반투명 묶음(<g opacity>)으로 감싼다.
const dimSvg = (svg: string): string => {
  const head = svg.indexOf('>') + 1;
  const tail = svg.lastIndexOf('</svg>');
  return `${svg.slice(0, head)}<g opacity="${OLD_BADGE_OPACITY}">${svg.slice(head, tail)}</g>${svg.slice(tail)}`;
};
const badgeUrl = (
  kind: BadgeKind,
  text: string,
  dealType: HousingDealType,
  selected: boolean,
  flood: HousingFloodLevel,
  dim = false,
): string => {
  const key = `${kind}|${text}|${kind === 'deal' ? dealType : '-'}|${selected ? 1 : 0}|${flood}|${dim ? 1 : 0}`;
  let url = badgeCache.get(key);
  if (!url) {
    if (dim) {
      // 흐린 배지는 고르지 않은 배지만(고른 배지는 그대로 — badgeIcon).
      const svg =
        kind === 'deal'
          ? buildHousingBadgeSvg(text, HOUSING_DEAL_COLOR[dealType], flood)
          : buildHousingMutedBadgeSvg(text, { dashed: kind === 'official', flood });
      url = svgDataUrl(dimSvg(svg));
    } else {
      url =
        kind === 'deal'
          ? buildHousingBadgeDataUrl(text, dealType, selected, flood)
          : buildHousingMutedBadgeDataUrl(text, { dashed: kind === 'official', selected, flood });
    }
    if (badgeCache.size >= CACHE_MAX) badgeCache.clear();
    badgeCache.set(key, url);
  }
  return url;
};
// 가격을 새긴 배지·셀 알약은 마커마다 그림이 다르다 — 사전 래스터화에서 뺀다(perMarker, MapCanvas 참조).
// 회색 점(EMPTY_ICON)은 여러 단지가 같이 쓰므로 그대로 둔다. old = 12개월보다 오래된 거래 — 고르지 않은 배지만 흐리게.
const badgeIcon = (kind: BadgeKind, text: string, dealType: HousingDealType, flood: HousingFloodLevel, old = false) => ({
  src: badgeUrl(kind, text, dealType, false, flood, old),
  selectedSrc: badgeUrl(kind, text, dealType, true, flood),
  perMarker: true,
});
// 셀 알약은 단지 수 버킷(1~9/10~49/50+)별로만 크기가 달라 대표값으로 키를 줄인다.
const cellBucketCount = (count: number): number => (count < 10 ? 1 : count < 50 ? 10 : 50);
const cellCache = new Map<string, string>();
const cellUrl = (text: string, count: number, dealType: HousingDealType): string => {
  const bucket = cellBucketCount(count);
  const key = `${text}|${bucket}|${dealType}`;
  let url = cellCache.get(key);
  if (!url) {
    url = buildHousingCellDataUrl(text, bucket, dealType);
    if (cellCache.size >= CACHE_MAX) cellCache.clear();
    cellCache.set(key, url);
  }
  return url;
};

// 마커 id — 단지 `c:${id}`, 셀 `cell:${index}`(index = 응답 cells 배열 위치).
export const housingMarkerId = (id: string): string => `c:${id}`;
export type ParsedHousingMarkerId = { kind: 'complex'; id: string } | { kind: 'cell'; index: number };
export const parseHousingMarkerId = (markerId: string): ParsedHousingMarkerId | null => {
  if (markerId.startsWith('cell:')) {
    const index = Number(markerId.slice(5));
    return Number.isInteger(index) && index >= 0 ? { kind: 'cell', index } : null;
  }
  if (markerId.startsWith('c:') && markerId.length > 2) return { kind: 'complex', id: markerId.slice(2) };
  return null;
};

export const isHousingRental = (saleType: string | null | undefined): boolean => saleType === '임대';

// 오래된 거래면 배지 글자 뒤에 짧은 연월.
const withAge = (text: string, dealDate: string, old: boolean): string => (old ? `${text} ${formatHousingDealYmShort(dealDate)}` : text);

// 단지 하나의 아이콘 — 우선순위 규칙(파일 머리 주석)대로.
const complexIcon = (p: HousingPointType, dealType: HousingDealType, todayYmd: string): MapMarker['icon'] => {
  const rental = isHousingRental(p.saleType);
  const flood = housingFloodLevel(p.flood);
  if (p.latest) {
    const old = isHousingDealOld(p.latest.dealDate, todayYmd);
    return badgeIcon('deal', withAge(formatHousingDealPrice(dealType, p.latest.price, p.latest.rent), p.latest.dealDate, old), dealType, flood, old);
  }
  if (p.fallback) {
    const f = p.fallback;
    const old = isHousingDealOld(f.dealDate, todayYmd);
    return badgeIcon(
      'fallback',
      withAge(`${rental ? '임대 ' : ''}${HOUSING_DEAL_TYPE_LABEL[f.dealType]} ${formatHousingDealPrice(f.dealType, f.price, f.rent)}`, f.dealDate, old),
      dealType,
      flood,
      old,
    );
  }
  if (p.official) return badgeIcon('official', `${rental ? '임대 ' : ''}공시 ${formatHousingPrice(p.official.median)}`, dealType, flood);
  if (rental) return badgeIcon('fallback', '임대', dealType, flood);
  return EMPTY_ICON;
};

// 응답 → 마커. 셀은 그 칸 단지들의 평균 평당가 알약(거래 있는 단지가 없으면 단지 수) — 글자는 짧은 형
// ('3,251만', '/평' 생략)으로, 셀 한 칸(서버 격자 = 화면 ~128px) 안에 들어가 이웃 알약과 겹치지 않게.
// todayYmd(KST 'YYYY-MM-DD') — 오래된 거래 판정의 기준일(화면이 처음 그린 날).
export const buildHousingMarkers = (result: HousingPointsResultType | undefined, todayYmd: string): MapMarker[] => {
  if (!result) return [];
  const { dealType } = result;
  if (result.mode === 'cells') {
    return result.cells.map((c, index) => {
      const text = c.unitPrice !== null ? formatHousingUnitPriceShort(c.unitPrice) : `${c.count}단지`;
      const src = cellUrl(text, c.count, dealType);
      return { id: `cell:${index}`, lat: c.lat, lng: c.lng, icon: { src, selectedSrc: src, perMarker: true }, fixedScale: true };
    });
  }
  return result.items.map((p) => ({
    id: housingMarkerId(p.id),
    lat: p.lat,
    lng: p.lng,
    icon: complexIcon(p, dealType, todayYmd),
    fixedScale: true,
  }));
};

export const housingCellAt = (result: HousingPointsResultType | undefined, index: number): HousingCellType | null =>
  result?.mode === 'cells' ? (result.cells[index] ?? null) : null;
