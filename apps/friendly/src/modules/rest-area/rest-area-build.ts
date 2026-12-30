// 휴게소 원천 8종 → 화면이 쓰는 한 벌(snapshot). 순수 함수 — 네트워크·DB·시계 없음(now 는 인자).
//
// 중심은 도로공사 휴게시설 목록(hiwaySvarInfoList)의 6자리 코드. 표준데이터(15025446)는 이름이 그대로 맞아 이름으로,
// 메뉴·시설·브랜드·위치는 코드로 잇는다. 주차면은 연간 파일(rest-area-lots)을 쓴다 — 시설 목록에도 소형·대형·장애인 칸이 있지만
// 견줄 수 있는 204곳 중 170곳이 틀렸다(기흥(부산) 장애인 454면, 실제 21면). 좌표는 손질 표 → 표준데이터 → 위치 API 순(rest-area-curated 의 원천 오류 참고).

import type { RestAreaDirType, RestAreaFuelType, RestAreaKindType, RestAreaMenuType, RestAreaFacilityType, RestAreaBrandType, RestAreaMenuBriefType, RestAreaRouteType, RestAreaCrowdType, RestAreaDetailType } from '@repo/api-contract';
import { REST_AREA_FACILITIES, REST_AREA_STALE_YEARS, restAreaFacilityLabel, restAreaTowardLabel } from '@repo/utils';
import { coerceStrOrNull, intOrNull, numOrNull } from '../../lib/narrow.js';
import type { RawRow, RestAreaRaw } from './ex-api.adapter.js';
import { parseNoticeRows, type NoticeRow } from './rest-area-notice.js';
import { REST_AREA_LOTS, type RestAreaLots } from './rest-area-lots.js';
import { DROWSY_SHELTERS, type ShelterData, type ShelterRow } from './rest-area-shelters.js';
import {
  CURATED_FUEL_TO_REST,
  CURATED_REST_AREAS,
  EXCLUDED_REST_AREAS,
  REST_AREA_ROUTES,
  RING_ROUTES,
  ROUTE_ALIAS,
  TOWARD_COORDS,
} from './rest-area-curated.js';

export interface RestAreaRecord {
  id: string;
  name: string;
  toward: string | null;
  kind: RestAreaKindType;
  routeCode: string;
  dirs: RestAreaDirType[];
  seq: number;
  lat: number | null;
  lng: number | null;
  addr: string | null;
  phone: string | null;
  parking: RestAreaDetailType['parking'];
  traffic: RestAreaDetailType['traffic'];
  crowd: RestAreaCrowdType | null;
  headlineMenus: RestAreaMenuBriefType[];
  menus: RestAreaMenuType[];
  menuUpdatedAt: string | null;
  menuStale: boolean;
  facilities: RestAreaFacilityType[];
  brands: RestAreaBrandType[];
}

// 꼴이 바뀌면 올린다 — 옛 파일은 읽어서 쓰되 서버가 켜지자마자 새로 받는다(rest-area.service).
export const SNAPSHOT_VERSION = 3;

export interface ShelterRecord extends ShelterRow {
  dirs: RestAreaDirType[];
  seq: number;
}

export interface RestAreaSnapshot {
  version: number;
  loadedAt: string;
  baseDate: string | null;
  areas: RestAreaRecord[];
  // 휴게소와 같은 줄에서 순서(seq)를 매긴다.
  shelters: ShelterRecord[];
  routes: RestAreaRouteType[];
  // 휴게소 코드 → 주유소 값. 유가만 자주 새로 받는다.
  fuels: Record<string, RestAreaFuelType[]>;
  fuelAt: string | null;
  // 주유소 코드 → { 휴게소 코드, 방향 } — 유가만 새로 받을 때 다시 잇지 않게.
  fuelLinks: Record<string, { restId: string; toward: string | null }>;
  // 공지는 끝나는 날이 있어 읽을 때 그날 기준으로 잇는다 — 여기에는 원천 문장만.
  notices: NoticeRow[];
  noticeAt: string | null;
}

const text = (v: unknown): string | null => coerceStrOrNull(v)?.replace(/\s+/g, ' ').trim() || null;
const upper0 = (v: unknown): number | null => {
  const n = intOrNull(v);
  return n !== null && n > 0 ? n : null;
};

// "기흥(부산)휴게소" → { base:'기흥', toward:'부산' }. (상)/(하) 는 상행/하행.
export const parseRestAreaName = (raw: string): { base: string; toward: string | null } => {
  const s = raw.replace(/\s+/g, '').replace(/휴게소$/, '');
  const m = /^(.*?)\(([^)]+)\)/.exec(s);
  if (!m) return { base: s, toward: null };
  const t = m[2]!;
  return { base: m[1]!, toward: t === '상' ? '상행' : t === '하' ? '하행' : t };
};
const nameKey = (raw: string): string => raw.replace(/\s+/g, '').replace(/(휴게소|주유소|충전소)/g, '');

// 원천 날짜 표기 셋 — '2026-06-19' / '16/03/10'(YY/MM/DD) / '07/12/2024 17:21:31.'(MM/DD/YYYY).
export const parseRestAreaDate = (v: unknown): string | null => {
  const s = text(v);
  if (!s) return null;
  let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = /^(\d{2})\/(\d{2})\/(\d{4})/.exec(s);
  if (m) return `${m[3]}-${m[1]}-${m[2]}`;
  m = /^(\d{2})\/(\d{2})\/(\d{2})$/.exec(s);
  return m ? `20${m[1]}-${m[2]}-${m[3]}` : null;
};

// 하루 종일(00:00~24:00 등)이거나 모르면 null.
const hoursOf = (s: unknown, e: unknown): string | null => {
  const from = text(s);
  const to = text(e);
  if (!from || !to || !/^\d{2}:\d{2}$/.test(from) || !/^\d{2}:\d{2}$/.test(to)) return null;
  if (from === to || (from === '00:00' && (to === '24:00' || to === '23:59'))) return null;
  return `${from}~${to}`;
};

const cutoffOf = (now: Date): string => {
  const d = new Date(now);
  d.setUTCFullYear(d.getUTCFullYear() - REST_AREA_STALE_YEARS);
  return d.toISOString().slice(0, 10);
};

const groupBy = (rows: RawRow[], key: string): Map<string, RawRow[]> => {
  const out = new Map<string, RawRow[]>();
  for (const r of rows) {
    const k = text(r[key]);
    if (!k) continue;
    const list = out.get(k);
    if (list) list.push(r);
    else out.set(k, [r]);
  }
  return out;
};

// ── 메뉴 ─────────────────────────────────────────────────────────────────────
const cleanMenuName = (raw: string): string => raw.replace(/^[★☆\s]+|[★☆\s]+$/g, '').replace(/_/g, ' ').replace(/\s+/g, ' ').trim();
// 한 끼가 아닌 것 — 목록 한 줄에 '추천 메뉴'로 올리지 않는다(상세에는 그대로 있다).
const NOT_HEADLINE = /공기밥|추가|옹알|영유아|유아|알뜰간식|실속|할인묶음|ex-?\s*라면|아메리카노|커피|라떼|음료|자율식당/i;
const HEADLINE_MIN_PRICE = 5000;
const HEADLINE_MAX = 2;

export const buildMenus = (
  rows: RawRow[],
  cutoff: string,
): Pick<RestAreaRecord, 'menus' | 'headlineMenus' | 'menuUpdatedAt' | 'menuStale'> => {
  type Row = RestAreaMenuType & { at: string | null; order: number };
  // 같은 이름은 최근에 고친 것 하나로(원천에 같은 메뉴가 두 번 든 곳이 있다). 추천 표시는 합치지 않는다.
  const byName = new Map<string, Row>();
  rows.forEach((r, order) => {
    const raw = text(r['foodNm']);
    const name = raw ? cleanMenuName(raw) : '';
    if (!name) return;
    const season = text(r['seasonMenu'])?.toLowerCase();
    const row: Row = {
      name,
      price: upper0(r['foodCost']),
      desc: text(r['etc']),
      recommended: r['recommendyn'] === 'Y',
      best: r['bestfoodyn'] === 'Y',
      premium: r['premiumyn'] === 'Y',
      season: season === 's' ? 'summer' : season === 'w' ? 'winter' : null,
      at: parseRestAreaDate(r['lastDtime']),
      order,
    };
    const key = name.replace(/\s/g, '');
    const prev = byName.get(key);
    if (!prev || (row.at ?? '') > (prev.at ?? '')) byName.set(key, row);
  });
  const all = [...byName.values()];
  const isFresh = (m: Row): boolean => m.at !== null && m.at >= cutoff;
  const fresh = all.filter(isFresh);
  // 새로 고친 메뉴가 하나라도 있으면 오래된 줄은 내려간 메뉴로 보고 뺀다. 전부 오래됐으면 이름만(가격 없이) 남긴다.
  const menuStale = all.length > 0 && fresh.length === 0;
  const kept = menuStale ? all : fresh;
  const weight = (m: Row): number => (m.recommended ? 4 : 0) + (m.best ? 2 : 0) + (m.premium ? 1 : 0);
  const cheap = (m: Row): number => (m.price !== null && m.price < HEADLINE_MIN_PRICE ? 1 : 0);
  kept.sort((a, b) => weight(b) - weight(a) || cheap(a) - cheap(b) || a.order - b.order);
  const headlineMenus = menuStale
    ? []
    : kept
        .filter((m) => (m.recommended || m.best) && m.price !== null && m.price >= HEADLINE_MIN_PRICE && !NOT_HEADLINE.test(m.name))
        .slice(0, HEADLINE_MAX)
        .map((m) => ({ name: m.name, price: m.price! }));
  return {
    menus: kept.map(({ at: _at, order: _order, ...m }) => ({ ...m, price: menuStale ? null : m.price })),
    headlineMenus,
    menuUpdatedAt: kept.reduce<string | null>((acc, m) => (m.at !== null && (acc === null || m.at > acc) ? m.at : acc), null),
    menuStale,
  };
};

// ── 시설 ─────────────────────────────────────────────────────────────────────
// 표준데이터의 있음/없음 칸 → 시설 코드. 이 다섯은 표준데이터(반기 갱신)가 도로공사 등록값(2016년이 많다)보다 새것이라 이긴다.
const STD_FACILITY: readonly (readonly [string, string])[] = [
  ['nrsgYn', '04'],
  ['parmacyYn', '05'],
  ['shltrYn', '07'],
  ['busTrnsitYn', '11'],
  ['crrpwrkYn', '09'],
];

export const buildFacilities = (convRows: RawRow[], std: RawRow | null, stdDate: string | null, cutoff: string): RestAreaFacilityType[] => {
  const out = new Map<string, RestAreaFacilityType>();
  for (const r of convRows) {
    const code = text(r['psCode']);
    if (!code || restAreaFacilityLabel(code) === null) continue;
    const asOf = parseRestAreaDate(r['redDtime']);
    const prev = out.get(code);
    if (prev && (prev.asOf ?? '') >= (asOf ?? '')) continue;
    out.set(code, {
      code,
      desc: text(r['psDesc']),
      hours: hoursOf(r['stime'], r['etime']),
      asOf,
      stale: asOf === null || asOf < cutoff,
    });
  }
  if (std) {
    for (const [col, code] of STD_FACILITY) {
      const yn = text(std[col]);
      if (yn === 'N') out.delete(code);
      if (yn === 'Y') {
        const prev = out.get(code);
        // 있다는 사실은 표준데이터 날짜로, 설명·시간은 등록값이 새것일 때만 곁들인다.
        out.set(code, {
          code,
          desc: prev && !prev.stale ? prev.desc : null,
          hours: prev && !prev.stale ? prev.hours : null,
          asOf: stdDate,
          stale: false,
        });
      }
    }
  }
  return REST_AREA_FACILITIES.flatMap((f) => out.get(f.code) ?? []);
};

export const buildBrands = (rows: RawRow[], cutoff: string): RestAreaBrandType[] => {
  const out = new Map<string, RestAreaBrandType>();
  for (const r of rows) {
    // "드롭탑(커피전문점)" → "드롭탑"
    const name = text(r['brdName'])?.replace(/\(.*\)$/, '').trim();
    const asOf = parseRestAreaDate(r['redDtime']);
    if (!name || name === '기타' || asOf === null || asOf < cutoff) continue;
    out.set(name, { name, hours: hoursOf(r['stime'], r['etime']) });
  }
  return [...out.values()];
};

// ── 유가 ─────────────────────────────────────────────────────────────────────
// '1,685원' → 1685, 'X' → null. 있을 수 없는 값(300원 미만·5,000원 초과)은 버린다.
export const parseFuelPrice = (v: unknown): number | null => {
  const digits = (coerceStrOrNull(v) ?? '').replace(/\D/g, '');
  const n = digits ? Number(digits) : NaN;
  return Number.isFinite(n) && n >= 300 && n <= 5000 ? n : null;
};

export const linkFuelStations = (
  fuelRows: RawRow[],
  areas: readonly { id: string; name: string; toward: string | null }[],
): { links: RestAreaSnapshot['fuelLinks']; unmatched: string[] } => {
  const byKey = new Map(areas.map((a) => [`${a.name}|${a.toward ?? ''}`, a.id]));
  const ids = new Set(areas.map((a) => a.id));
  const links: RestAreaSnapshot['fuelLinks'] = {};
  const unmatched: string[] = [];
  for (const r of fuelRows) {
    const code = text(r['serviceAreaCode2']);
    const raw = text(r['serviceAreaName']);
    if (!code || !raw) continue;
    const { base, toward } = parseRestAreaName(nameKey(raw));
    const curated = CURATED_FUEL_TO_REST[code];
    const restId = (curated && ids.has(curated) ? curated : undefined) ?? byKey.get(`${base}|${toward ?? ''}`) ?? byKey.get(`${base}|`);
    if (restId) links[code] = { restId, toward };
    else unmatched.push(raw);
  }
  return { links, unmatched };
};

export const buildFuels = (fuelRows: RawRow[], links: RestAreaSnapshot['fuelLinks']): Record<string, RestAreaFuelType[]> => {
  const out: Record<string, RestAreaFuelType[]> = {};
  for (const r of fuelRows) {
    const link = links[text(r['serviceAreaCode2']) ?? ''];
    if (!link) continue;
    const fuel = {
      toward: link.toward,
      gasoline: parseFuelPrice(r['gasolinePrice']),
      diesel: parseFuelPrice(r['diselPrice']),
      lpg: parseFuelPrice(r['lpgPrice']),
    };
    if (fuel.gasoline === null && fuel.diesel === null && fuel.lpg === null) continue;
    (out[link.restId] ??= []).push(fuel);
  }
  return out;
};

// ── 노선 안 순서와 방향 ──────────────────────────────────────────────────────
interface RoutePoint {
  id: string;
  name: string;
  toward: string | null;
  lat: number | null;
  lng: number | null;
  towardAt: readonly [number, number] | null;
  // 원천의 상행/하행 — 목적지를 모르거나 짝끼리 같은 방향으로 나올 때만 쓴다.
  updown: 'up' | 'down' | null;
  // 졸음쉼터 — 방향 이름("부산 방향")은 그쪽에 이름을 줄 휴게소가 하나도 없을 때만 쉼터의 목적지로 짓는다.
  shelter?: boolean;
}

export interface RouteLayout {
  placed: Map<string, { dirs: RestAreaDirType[]; seq: number }>;
  directions: { dir: RestAreaDirType; label: string }[];
}

// 노선 축 = 휴게소들이 가장 길게 늘어선 방향(주성분). 순서는 그 축에 내린 위치, 방향은 이름의 목적지가 축의 어느 쪽인지로
// 정한다 — 원천 상행/하행은 자료끼리 반대인 노선이 많다(남해·중부내륙·대구포항). 고속도로가 크게 굽지 않아 직선 축으로 충분하고,
// 순환선(ring)만 가운데에서 본 각도로 — 북쪽에서 시계 방향.
export const layoutRoute = (points: readonly RoutePoint[], ring = false): RouteLayout => {
  const located = points.filter((p): p is RoutePoint & { lat: number; lng: number } => p.lat !== null && p.lng !== null);
  const lat0 = located.reduce((a, p) => a + p.lat, 0) / Math.max(1, located.length);
  const lng0 = located.reduce((a, p) => a + p.lng, 0) / Math.max(1, located.length);
  const k = Math.cos((lat0 * Math.PI) / 180);
  const xy = (lat: number, lng: number): [number, number] => [(lng - lng0) * k, lat - lat0];

  let sxx = 0;
  let syy = 0;
  let sxy = 0;
  const add = (lat: number, lng: number): void => {
    const [x, y] = xy(lat, lng);
    sxx += x * x;
    syy += y * y;
    sxy += x * y;
  };
  for (const p of located) add(p.lat, p.lng);
  // 한 쌍뿐인 노선은 마주 보는 두 점이라 축이 길을 가로지른다 — 목적지도 함께 넣어 길 방향을 잡는다.
  const spread = Math.sqrt(sxx + syy);
  if (spread < 0.05) for (const p of points) if (p.towardAt) add(p.towardAt[0], p.towardAt[1]);
  const angle = 0.5 * Math.atan2(2 * sxy, sxx - syy);
  let ax = Math.cos(angle);
  let ay = Math.sin(angle);
  // fwd = 남쪽, 동서로 누운 노선이면 동쪽.
  if (Math.abs(ay) >= Math.abs(ax) ? ay > 0 : ax < 0) {
    ax = -ax;
    ay = -ay;
  }
  const along = (lat: number, lng: number): number => {
    const [x, y] = xy(lat, lng);
    return x * ax + y * ay;
  };

  const posOf = new Map<string, number>(located.map((p) => [p.id, along(p.lat, p.lng)]));
  // 좌표 없는 곳은 같은 이름의 맞은편 자리, 그것도 없으면 맨 끝.
  for (const p of points) {
    if (posOf.has(p.id)) continue;
    const twin = located.find((q) => q.name === p.name);
    posOf.set(p.id, twin ? posOf.get(twin.id)! : Number.POSITIVE_INFINITY);
  }

  const dirOf = new Map<string, RestAreaDirType>();
  const reach = new Map<string, number>();
  for (const p of points) {
    if (!p.toward || !p.towardAt) continue;
    const from = posOf.get(p.id)!;
    const gap = along(p.towardAt[0], p.towardAt[1]) - (Number.isFinite(from) ? from : 0);
    dirOf.set(p.id, gap >= 0 ? 'fwd' : 'bwd');
    reach.set(p.id, Math.abs(gap));
  }
  // 하행이 이 노선에서 어느 쪽인지 — 목적지로 정해진 곳들의 다수결. 모르면 하행 = fwd.
  let vote = 0;
  for (const p of points) {
    const d = dirOf.get(p.id);
    if (!d || !p.updown) continue;
    vote += (p.updown === 'down') === (d === 'fwd') ? 1 : -1;
  }
  const byUpdown = (u: 'up' | 'down'): RestAreaDirType => ((u === 'down') === vote >= 0 ? 'fwd' : 'bwd');
  const flip = (d: RestAreaDirType): RestAreaDirType => (d === 'fwd' ? 'bwd' : 'fwd');
  for (const p of points) {
    if (!p.toward || dirOf.has(p.id)) continue;
    const twin = points.find((q) => q.id !== p.id && q.name === p.name && dirOf.has(q.id));
    const d = twin ? flip(dirOf.get(twin.id)!) : p.updown ? byUpdown(p.updown) : null;
    if (d) dirOf.set(p.id, d);
  }
  // 마주 보는 짝이 같은 방향으로 나오면(목적지 둘이 다 북쪽인 오산) 목적지가 축에서 더 먼 쪽을 믿고 나머지를 뒤집는다.
  // 단, 원천의 상행/하행이 서로 다르면 그쪽을 따른다.
  for (const p of points) {
    const twin = points.find((q) => q.id > p.id && q.name === p.name && dirOf.has(q.id));
    if (!twin || dirOf.get(p.id) !== dirOf.get(twin.id)) continue;
    if (p.updown && twin.updown && p.updown !== twin.updown) {
      dirOf.set(p.id, byUpdown(p.updown));
      dirOf.set(twin.id, byUpdown(twin.updown));
    } else {
      const loser = (reach.get(p.id) ?? 0) >= (reach.get(twin.id) ?? 0) ? twin : p;
      dirOf.set(loser.id, flip(dirOf.get(loser.id)!));
    }
  }

  if (ring) {
    for (const p of located) {
      const [x, y] = xy(p.lat, p.lng);
      posOf.set(p.id, (Math.atan2(x, y) + 2 * Math.PI) % (2 * Math.PI));
    }
  }
  const ordered = [...points].sort((a, b) => posOf.get(a.id)! - posOf.get(b.id)! || a.id.localeCompare(b.id));
  const placed = new Map<string, { dirs: RestAreaDirType[]; seq: number }>();
  ordered.forEach((p, seq) => {
    const d = dirOf.get(p.id);
    placed.set(p.id, { dirs: d ? [d] : ['fwd', 'bwd'], seq });
  });
  if (ring) return { placed, directions: [] };

  // 방향 이름 — 그쪽 휴게소 이름에 가장 많이 적힌 목적지. 둘째가 거의 비슷하면 함께("청주·당진 방향").
  const directions = (['fwd', 'bwd'] as const).flatMap((dir) => {
    const inDir = points.filter((p) => placed.get(p.id)!.dirs.includes(dir));
    if (inDir.length === 0) return [];
    const named = inDir.filter((p) => p.toward && dirOf.get(p.id) === dir);
    const areas = named.filter((p) => !p.shelter);
    const count = new Map<string, number>();
    for (const p of areas.length > 0 ? areas : named) if (p.toward) count.set(p.toward, (count.get(p.toward) ?? 0) + 1);
    const all = [...count.entries()].sort((a, b) => b[1] - a[1]);
    // '상행'·'하행' 은 목적지가 아니다 — 도시 이름이 하나라도 있으면 뺀다.
    const cities = all.filter(([t]) => t !== '상행' && t !== '하행');
    const top = cities.length > 0 ? cities : all;
    if (top.length === 0) return [];
    const names = top.filter(([, n], i) => i === 0 || (i === 1 && n >= top[0]![1] * 0.6)).map(([t]) => t);
    return [{ dir, label: restAreaTowardLabel(names.join('·'))! }];
  });
  // 순환선은 양쪽 이름이 같아진다("일산 방향" 둘) — 고를 뜻이 없으니 방향을 두지 않는다.
  const ambiguous = directions.length === 2 && directions[0]!.label === directions[1]!.label;
  return { placed, directions: ambiguous ? [] : directions };
};

// ── 전체 ─────────────────────────────────────────────────────────────────────
export interface BuildReport {
  areas: number;
  shelters: number;
  // 방향을 가리지 못한 쉼터 — TOWARD_COORDS 에 목적지를 더해야 한다.
  shelterNoDir: string[];
  located: number;
  coordBy: Record<'curated' | 'std' | 'ex' | 'none', number>;
  noCoord: string[];
  // 표준데이터와 위치 API 가 2km 넘게 다른 곳(손질 표에 없는 새 오류를 알아채려고).
  coordConflicts: string[];
  stdUnmatched: string[];
  menus: number;
  staleMenuAreas: number;
  headlineAreas: number;
  fuelStations: number;
  fuelUnmatched: string[];
  excluded: number;
}

const inKorea = (lat: number | null, lng: number | null): boolean =>
  lat !== null && lng !== null && lat >= 33 && lat <= 39 && lng >= 124 && lng <= 132;
const STD_KIND: Record<string, RestAreaKindType> = { 일반휴게소: 'general', 화물차휴게소: 'truck', 간이휴게소: 'simple' };
// 휴게시설 목록의 '휴게소' 에는 졸음쉼터·쉼터·주차장도 섞여 있다.
const NOT_REST_AREA = /졸음|행복드림|쉼터|주차장/;

// 주차면·하루 차량 — 나눈 값은 합이 합계와 맞을 때만(표준데이터가 먼저 새것이 되면 합계만 남는다).
const buildLots = (std: RawRow | null, row: RestAreaLots['rows'][string] | undefined, lots: RestAreaLots): Pick<RestAreaRecord, 'parking' | 'traffic' | 'crowd'> => {
  const total = (std ? upper0(std['prkplceCo']) : null) ?? row?.total ?? null;
  const split = row && row.large + row.small + row.disabled === total ? row : null;
  const daily = row?.daily ?? null;
  const perLot = daily !== null && total !== null ? Math.round((daily / total) * 10) / 10 : null;
  return {
    parking: { total, small: split?.small ?? null, large: split?.large ?? null, disabled: split?.disabled ?? null },
    traffic: daily !== null && perLot !== null ? { daily, perLot, surveyed: lots.surveyed } : null,
    crowd: perLot === null ? null : perLot >= lots.busyFrom ? 'busy' : perLot <= lots.quietTo ? 'quiet' : 'normal',
  };
};

export const buildRestAreaSnapshot = (raw: RestAreaRaw, now: Date, lots: RestAreaLots = REST_AREA_LOTS, shelterData: ShelterData = DROWSY_SHELTERS): { snapshot: RestAreaSnapshot; report: BuildReport } => {
  const cutoff = cutoffOf(now);
  const stdByName = new Map(raw.std.flatMap((r) => (text(r['entrpsNm']) ? [[nameKey(text(r['entrpsNm'])!), r] as const] : [])));
  const locById = new Map(raw.locations.flatMap((r) => (text(r['stdRestCd']) ? [[text(r['stdRestCd'])!, r] as const] : [])));
  const foods = groupBy(raw.foods, 'stdRestCd');
  const convs = groupBy(raw.convs, 'stdRestCd');
  const brands = groupBy(raw.brands, 'stdRestCd');
  const baseDate = raw.std.reduce<string | null>((acc, r) => {
    const d = parseRestAreaDate(r['referenceDate']);
    return d && (acc === null || d > acc) ? d : acc;
  }, null);

  const report: BuildReport = {
    areas: 0,
    shelters: 0,
    shelterNoDir: [],
    located: 0,
    coordBy: { curated: 0, std: 0, ex: 0, none: 0 },
    noCoord: [],
    coordConflicts: [],
    stdUnmatched: [],
    menus: 0,
    staleMenuAreas: 0,
    headlineAreas: 0,
    fuelStations: 0,
    fuelUnmatched: [],
    excluded: 0,
  };

  const usedStd = new Set<string>();
  const drafts: { rec: RestAreaRecord; point: RoutePoint; sourceRouteName: string | null }[] = [];
  for (const m of raw.facilities) {
    const id = text(m['svarCd']);
    const rawName = text(m['svarNm']);
    if (!id || !rawName || text(m['svarGsstClssNm']) !== '휴게소' || NOT_REST_AREA.test(rawName)) continue;
    if (EXCLUDED_REST_AREAS[id]) {
      report.excluded += 1;
      continue;
    }
    const key = nameKey(rawName);
    const std = stdByName.get(key) ?? null;
    if (std) usedStd.add(key);
    const curated = CURATED_REST_AREAS[id];
    const loc = locById.get(id);
    const stdAt = std ? { lat: numOrNull(std['latitude']), lng: numOrNull(std['longitude']) } : null;
    const exAt = loc ? { lat: numOrNull(loc['yValue']), lng: numOrNull(loc['xValue']) } : null;
    const stdOk = stdAt !== null && inKorea(stdAt.lat, stdAt.lng);
    const exOk = exAt !== null && inKorea(exAt.lat, exAt.lng);
    if (!curated && stdOk && exOk && Math.hypot(stdAt.lat! - exAt.lat!, (stdAt.lng! - exAt.lng!) * 0.8) > 0.018) report.coordConflicts.push(rawName);
    const by = curated ? 'curated' : stdOk ? 'std' : exOk ? 'ex' : 'none';
    const at = curated ?? (stdOk ? stdAt : exOk ? exAt : null);
    report.coordBy[by] += 1;
    if (!at) report.noCoord.push(rawName);

    const { base, toward } = parseRestAreaName(rawName);
    const srcRoute = curated?.routeCode ?? text(m['routeCd']) ?? '';
    const routeCode = ROUTE_ALIAS[srcRoute] ?? srcRoute;
    const menu = buildMenus(foods.get(id) ?? [], cutoff);
    const updown = text(m['gudClssNm']);
    drafts.push({
      rec: {
        id,
        name: base,
        toward,
        kind: curated?.kind ?? (std ? STD_KIND[text(std['restAreaType']) ?? ''] : undefined) ?? (menu.menus.length > 0 ? 'general' : 'temporary'),
        routeCode,
        dirs: ['fwd', 'bwd'],
        seq: 0,
        lat: at?.lat ?? null,
        lng: at?.lng ?? null,
        addr: text(m['svarAddr']),
        phone: text(std?.['phoneNumber']) ?? formatPhone(text(m['rprsTelNo'])),
        ...buildLots(std, lots.rows[toward ? `${base}(${toward})` : base], lots),
        ...menu,
        facilities: buildFacilities(convs.get(id) ?? [], std, std ? parseRestAreaDate(std['referenceDate']) : null, cutoff),
        brands: buildBrands(brands.get(id) ?? [], cutoff),
      },
      point: {
        id,
        name: base,
        toward,
        lat: at?.lat ?? null,
        lng: at?.lng ?? null,
        towardAt: curated?.towardAt ?? (toward ? (TOWARD_COORDS[toward] ?? null) : null),
        updown: updown === '상행' ? 'up' : updown === '하행' ? 'down' : null,
      },
      sourceRouteName: text(m['routeNm']),
    });
  }

  const routes: RestAreaRouteType[] = [];
  const shelters: ShelterRecord[] = [];
  const codes = new Set([...drafts.map((d) => d.rec.routeCode), ...shelterData.rows.map((r) => r.routeCode)]);
  for (const code of codes) {
    const list = drafts.filter((d) => d.rec.routeCode === code);
    const stops = shelterData.rows.filter((r) => r.routeCode === code);
    const layout = layoutRoute([
      ...list.map((d) => d.point),
      // 이름 앞에 표시를 붙인다 — 같은 노선의 '옥천' 휴게소와 '옥천' 쉼터를 마주 보는 짝으로 보지 않게.
      ...stops.map((r) => ({
        id: r.id,
        name: `쉼터 ${r.name}`,
        toward: r.toward,
        lat: r.lat,
        lng: r.lng,
        towardAt: TOWARD_COORDS[r.toward] ?? null,
        updown: null,
        shelter: true,
      })),
    ], RING_ROUTES.has(code));
    for (const d of list) Object.assign(d.rec, layout.placed.get(d.rec.id)!);
    for (const r of stops) shelters.push({ ...r, ...layout.placed.get(r.id)! });
    const known = REST_AREA_ROUTES[code];
    routes.push({
      code,
      no: known?.[0] ?? null,
      name: known?.[1] ?? list.find((d) => d.sourceRouteName)?.sourceRouteName ?? '기타 노선',
      count: list.length,
      shelterCount: stops.length,
      directions: layout.directions,
    });
  }
  routes.sort((a, b) => (a.no ?? 9999) - (b.no ?? 9999) || a.code.localeCompare(b.code));

  const areas = drafts.map((d) => d.rec);
  const { links, unmatched } = linkFuelStations(raw.fuels, areas);
  const fuels = buildFuels(raw.fuels, links);

  report.areas = areas.length;
  report.shelters = shelters.length;
  report.shelterNoDir = shelters.filter((r) => r.dirs.length !== 1).map((r) => `${r.name}(${r.toward})`);
  report.located = areas.filter((a) => a.lat !== null).length;
  report.stdUnmatched = [...stdByName.keys()].filter((k) => !usedStd.has(k));
  report.menus = areas.reduce((acc, a) => acc + a.menus.length, 0);
  report.staleMenuAreas = areas.filter((a) => a.menuStale).length;
  report.headlineAreas = areas.filter((a) => a.headlineMenus.length > 0).length;
  report.fuelStations = Object.values(fuels).reduce((acc, f) => acc + f.length, 0);
  report.fuelUnmatched = unmatched;
  return {
    snapshot: {
      version: SNAPSHOT_VERSION,
      loadedAt: now.toISOString(),
      baseDate,
      areas,
      shelters,
      routes,
      fuels,
      fuelAt: now.toISOString(),
      fuelLinks: links,
      notices: parseNoticeRows(raw.notices),
      noticeAt: now.toISOString(),
    },
    report,
  };
};

// '0639201122' → '063-920-1122'. 이미 '-' 가 있거나 모르는 꼴이면 그대로.
export function formatPhone(v: string | null): string | null {
  if (!v || !/^\d+$/.test(v)) return v;
  const m = /^(02|0\d{2})(\d{3,4})(\d{4})$/.exec(v);
  return m ? `${m[1]}-${m[2]}-${m[3]}` : v;
}
