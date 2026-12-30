// 휴게소 공지 — 도로공사 실시간 안내(burstInfo/realTimeSms)의 짧은 문장에서 어느 휴게소의 무엇이 언제까지 안 되는지 읽는다.
// 순수 함수. 원천에 휴게소 코드가 없고 문장뿐이라 규칙으로 읽되, 확실하지 않으면 '이용 불가'로 단정하지 않는다(문장만 보인다).
//
// 실측(2026-12-31, 83건 중 휴게소 관련 14건):
//   "** 대천휴게소(양방향) 운영중단  11.30(월) 15:00부터 **"
//   "** (부산방향)153.7k 군위휴게소 공사 중 이용불가, 주유소 이용가능(`26.11.26~`27.01.31) **"
//   "** 고창휴게소(목포방향) 주유소 개선 공사로 인한 이용 불가(~27.2.28) **"   ← 우리 이름은 '고창고인돌'
//   "** (부산방향) 시설개선 공사로 영업중단 ( ~27년2월)/주유소,충전소 정상영업/주차장,화장실 이용불가  **"   ← 이름 없음, 좌표만
//   "** 북대전졸음쉼터(회덕방향) 임시폐쇄 …/신탄진 휴게소 이용가능 **"   ← 신탄진 공지가 아니다
//   "** 창녕졸음쉼터(34K) (양평) 남자화장실 이용 불가 **"
// 원천의 방향 칸(startEndTypeCode)은 문장과 반대인 것이 많아 쓰지 않는다. 경도는 'altitude' 칸에 온다.

import type { RestAreaNoticeType } from '@repo/api-contract';
import { haversineM } from '@repo/utils';
import { coerceStrOrNull, numOrNull } from '../../lib/narrow.js';
import type { RawRow } from './ex-api.adapter.js';
import { NOTICE_NAME_ALIAS, ROUTE_ALIAS } from './rest-area-curated.js';

export interface NoticeArea {
  id: string;
  name: string;
  toward: string | null;
  routeCode: string;
  dirs: readonly string[];
  lat: number | null;
  lng: number | null;
  // 졸음쉼터 — 같은 이름의 휴게소와 섞이지 않게 문장이 쉼터라고 할 때만 찾는다.
  shelter?: boolean;
}

// 스냅샷에 두는 꼴 — 원천 행에서 쓰는 칸만.
export interface NoticeRow {
  text: string;
  // 등록일 'YYYY-MM-DD'.
  date: string;
  routeCode: string;
  lat: number | null;
  lng: number | null;
}

const COORD_MATCH_M = 1500;
// 끝나는 날이 없는 공지는 이만큼 지나면 버린다(지우지 않은 옛 공지가 남아 있다).
const OPEN_ENDED_MAX_DAYS = 365;

const text = (v: unknown): string => (coerceStrOrNull(v) ?? '').replace(/\s+/g, ' ').trim();

export const parseNoticeRows = (rows: readonly RawRow[]): NoticeRow[] =>
  rows.flatMap((r) => {
    if (text(r['accProcessNM']) === '종료') return [];
    const body = text(r['smsText']).replace(/\*+/g, ' ').replace(/[`‘’']/g, '').replace(/\s+/g, ' ').trim();
    if (!/휴게소|쉼터|주유소|영업|주차장|충전소/.test(body)) return [];
    const m = /^(\d{4})\.(\d{2})\.(\d{2})/.exec(text(r['accDate']));
    if (!m) return [];
    const code = text(r['nosunNM']);
    return [{ text: body, date: `${m[1]}-${m[2]}-${m[3]}`, routeCode: ROUTE_ALIAS[code] ?? code, lat: numOrNull(r['latitude']), lng: numOrNull(r['altitude']) }];
  });

// ── 언제 ─────────────────────────────────────────────────────────────────────
const pad = (n: number): string => String(n).padStart(2, '0');
const lastDay = (y: number, m: number): number => new Date(Date.UTC(y, m, 0)).getUTCDate();
// 숫자 묶음 — "2027. 1. 21" · "27.2.28" · "12.31" · "27년2월" · "12월". 셋이면 연·월·일, 둘이면 앞이 12보다 클 때 연·월 아니면 월·일,
// 하나면 '월' 이 붙은 달. 연도가 없으면 등록일에서 가까운 앞날(12월에 적은 "1.31" 은 이듬해).
const DATE_CHUNK = String.raw`\d{1,4}(?:\s*[.년월]\s*\d{1,2}){0,2}`;

const toDate = (chunk: string, monthOnly: boolean, registered: string, end: boolean): string | null => {
  const nums = (chunk.match(/\d+/g) ?? []).map(Number);
  let year: number | null = null;
  let month: number;
  let day: number | null = null;
  if (nums.length === 3) [year, month, day] = nums as [number, number, number];
  else if (nums.length === 2 && nums[0]! > 12) [year, month] = nums as [number, number];
  else if (nums.length === 2) [month, day] = nums as [number, number];
  else if (nums.length === 1 && monthOnly) month = nums[0]!;
  else return null;
  if (month < 1 || month > 12) return null;
  const regYear = Number(registered.slice(0, 4));
  if (year === null) year = month < Number(registered.slice(5, 7)) - 6 ? regYear + 1 : regYear;
  else if (year < 100) year += 2000;
  // 등록한 해에서 너무 먼 연도는 날짜가 아니라 다른 숫자다.
  if (Math.abs(year - regYear) > 10) return null;
  const max = lastDay(year, month);
  const d = day ?? (end ? max : 1);
  return d >= 1 && d <= max ? `${year}-${pad(month)}-${pad(d)}` : null;
};

export const parseNoticePeriod = (body: string, registered: string): { from: string | null; until: string | null } => {
  const end = new RegExp(String.raw`~\s*(${DATE_CHUNK})\s*(월)?`).exec(body);
  const start = new RegExp(
    String.raw`(?<![\d.])(${DATE_CHUNK})\s*(월)?\s*일?\s*(?:\([월화수목금토일]\))?\s*(?:\d{1,2}(?::\d{2}|시))?\s*(?:~|부터)`,
  ).exec(body);
  return {
    from: start ? toDate(start[1]!, Boolean(start[2]), registered, false) : null,
    until: end ? toDate(end[1]!, Boolean(end[2]), registered, true) : null,
  };
};

// ── 무엇이 ───────────────────────────────────────────────────────────────────
const STOPPED = /불가|중단|폐쇄|휴업|영업\s*종료|운영\s*종료/;
// 휴게소 안의 한 시설 — 이것이 멈춘 것은 휴게소가 닫힌 것이 아니다.
const FACILITY = /주유소|충전소|충전기|화장실|정비|라운지|편의점|식당|매장|샤워|수면|세탁|약국|엘리베이터/;

export const classifyNotice = (body: string): Pick<RestAreaNoticeType, 'kind' | 'fuelOpen'> => {
  // '/' 로 나누고, ',' 는 앞쪽에 상태가 적힌 경우만 나눈다("주유소,충전소 정상영업" 은 한 덩어리).
  const clauses = body.split('/').flatMap((part) => {
    const out: string[] = [];
    let rest = part;
    for (let i = rest.indexOf(','); i >= 0; i = rest.indexOf(',', i + 1)) {
      if (!STOPPED.test(rest.slice(0, i))) continue;
      out.push(rest.slice(0, i));
      rest = rest.slice(i + 1);
      i = -1;
    }
    return [...out, rest];
  });
  const stopped = clauses.filter((c) => STOPPED.test(c));
  const fuelOpen = clauses.some((c) => /주유소/.test(c) && /가능|정상/.test(c) && !STOPPED.test(c));
  // 주차장이 막히면 들를 수 없다. '일부' 는 닫힌 것이 아니다.
  if (stopped.some((c) => !/일부/.test(c) && (!FACILITY.test(c) || /주차장/.test(c)))) return { kind: 'closed', fuelOpen };
  if (stopped.some((c) => /주유소/.test(c) && !/일부/.test(c))) return { kind: 'fuel', fuelOpen: false };
  return { kind: stopped.length > 0 ? 'part' : 'info', fuelOpen };
};

// ── 어디가 ───────────────────────────────────────────────────────────────────
interface Subject {
  areas: NoticeArea[];
  // 어느 방향인지까지 확실한지.
  sure: boolean;
}

const towardMatches = (a: NoticeArea, token: string): boolean => a.toward !== null && (a.toward === token || a.toward.includes(token) || token.includes(a.toward));

const pickByDirection = (found: NoticeArea[], body: string, near: string | null, all: readonly NoticeArea[]): Subject => {
  if (found.length <= 1) return { areas: found, sure: true };
  // 이름 바로 뒤 괄호 → 문장 속 "○○방향" 순.
  const tokens = [near, ...[...body.matchAll(/([가-힣]+)방향/g)].map((m) => m[1]!)].filter((t): t is string => Boolean(t)).map((t) => t.replace(/방향$/, ''));
  if (tokens.some((t) => t === '양' || t === '양방')) return { areas: found, sure: true };
  for (const t of tokens) {
    const exact = found.filter((a) => a.toward === t);
    const hit = exact.length > 0 ? exact : found.filter((a) => towardMatches(a, t));
    if (hit.length === 1) return { areas: hit, sure: true };
    // 이름은 달라도 같은 쪽("서울방향" 인데 이름은 "(춘천)") — 그 노선에서 같은 목적지를 쓰는 휴게소의 방향으로.
    const dir = all.find((a) => a.routeCode === found[0]!.routeCode && a.toward === t && a.dirs.length === 1)?.dirs[0];
    const sameDir = dir ? found.filter((a) => a.dirs.length === 1 && a.dirs[0] === dir) : [];
    if (sameDir.length === 1) return { areas: sameDir, sure: true };
  }
  return { areas: found, sure: false };
};

export const findNoticeAreas = (row: NoticeRow, places: readonly NoticeArea[]): Subject => {
  const none: Subject = { areas: [], sure: false };
  // 주인공은 첫 토막에 있다 — 뒤 토막의 "○○ 휴게소 이용가능" 은 안내일 뿐이다.
  const head = row.text.split('/')[0]!;
  const isShelter = /졸음\s*쉼터/.test(head) || (/쉼터/.test(head) && !/휴게소/.test(head));
  const areas = places.filter((a) => (a.shelter ?? false) === isShelter);
  const onRoute = areas.filter((a) => a.routeCode === row.routeCode);
  const byName = (word: string): NoticeArea[] => {
    const name = NOTICE_NAME_ALIAS[word] ?? word;
    for (const pool of [onRoute, areas]) {
      const exact = pool.filter((a) => a.name === name);
      if (exact.length > 0) return exact;
      // "고창" → "고창고인돌" — 그 노선 안에서 한 이름으로만 모일 때.
      const prefix = pool === onRoute && name.length >= 2 ? pool.filter((a) => a.name.startsWith(name)) : [];
      if (new Set(prefix.map((a) => a.name)).size === 1) return prefix;
    }
    return [];
  };
  if (isShelter) {
    const m = /([가-힣]{2,})\s*(?:\(([가-힣]+)\))?\s*졸음\s*쉼터\s*(?:\([^가-힣)]*\)\s*)?(?:\(([가-힣]+)\))?/.exec(head);
    const found = m ? byName(m[1]!) : [];
    if (found.length > 0) return pickByDirection(found, head, m![2] ?? m![3] ?? null, areas);
  }
  for (const m of isShelter ? [] : head.matchAll(/([가-힣]{2,})\s*(?:\(([가-힣]+)\))?\s*휴게소\s*(?:\(([가-힣]+)\))?|([가-힣]{2,})\(([가-힣]+)\)/g)) {
    const word = m[1] ?? m[4]!;
    if (word === '다음' || word.endsWith('방향')) continue;
    const found = byName(word);
    if (found.length > 0) return pickByDirection(found, head, m[2] ?? m[3] ?? m[5] ?? null, areas);
  }
  if (row.lat === null || row.lng === null || !/휴게소|쉼터|영업|주차장/.test(row.text)) return none;
  const at = { lat: row.lat, lng: row.lng };
  const near = onRoute.filter((a) => a.lat !== null && a.lng !== null && haversineM(at, { lat: a.lat, lng: a.lng }) <= COORD_MATCH_M);
  return near.length > 0 ? pickByDirection(near, head, null, areas) : none;
};

// ── 묶기 ─────────────────────────────────────────────────────────────────────
const KIND_ORDER: Record<RestAreaNoticeType['kind'], number> = { closed: 0, fuel: 1, part: 2, info: 3 };

// today = 한국 날짜 'YYYY-MM-DD'. 끝난 공지는 빼고, 아직 시작 전이면 from 을 남긴다. 결과는 휴게소 코드 → 공지(심한 것 먼저).
export const linkNotices = (
  rows: readonly NoticeRow[],
  areas: readonly NoticeArea[],
  today: string,
): { byArea: Map<string, RestAreaNoticeType[]>; unmatched: string[] } => {
  const byArea = new Map<string, RestAreaNoticeType[]>();
  const unmatched: string[] = [];
  for (const row of rows) {
    const { from, until } = parseNoticePeriod(row.text, row.date);
    if (until !== null && until < today) continue;
    if (until === null && Date.parse(today) - Date.parse(row.date) > OPEN_ENDED_MAX_DAYS * 86_400_000) continue;
    const { areas: found, sure } = findNoticeAreas(row, areas);
    if (found.length === 0) {
      if (/휴게소|쉼터/.test(row.text)) unmatched.push(row.text);
      continue;
    }
    const what = classifyNotice(row.text);
    const notice: RestAreaNoticeType = {
      // 방향을 못 가렸으면 양쪽에 문장만 — 열린 쪽을 닫혔다고 하지 않게.
      kind: sure ? what.kind : 'info',
      fuelOpen: what.fuelOpen,
      text: row.text,
      registeredAt: row.date,
      from: from !== null && from > today ? from : null,
      until,
    };
    for (const a of found) byArea.set(a.id, [...(byArea.get(a.id) ?? []), notice]);
  }
  for (const list of byArea.values()) {
    list.sort((a, b) => Number(a.from !== null) - Number(b.from !== null) || KIND_ORDER[a.kind] - KIND_ORDER[b.kind] || b.registeredAt.localeCompare(a.registeredAt));
  }
  return { byArea, unmatched };
};
