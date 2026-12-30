// 고속도로 졸음쉼터 — 전국졸음쉼터표준데이터(data.go.kr 15028203, 연 1회)를 묶은 것(data/drowsy-shelters.json, 커밋하는 정적 자료).
// 253곳 전부 고속도로다. 방향은 "순천기점 + 천안종점" 의 종점이 가는 쪽. 화장실은 전부 Y 라 뜻이 거의 없다 — 막힌 곳은 도로공사
// 공지(rest-area-notice)로 안다. 새 파일이 나오면 pnpm --filter friendly build:drowsy-shelters.

import { createHash } from 'node:crypto';
import sheltersJson from './data/drowsy-shelters.json' with { type: 'json' };

export interface ShelterRow {
  id: string;
  name: string;
  toward: string;
  routeCode: string;
  lat: number;
  lng: number;
  lots: number | null;
  toilet: boolean;
  addr: string | null;
  phone: string | null;
}
export interface ShelterData {
  baseDate: string;
  rows: ShelterRow[];
}
export const DROWSY_SHELTERS: ShelterData = sheltersJson;

// 원천의 노선 번호+이름 → 도로공사 노선 코드(rest-area-curated REST_AREA_ROUTES). 이름 표기가 휴게소 자료와 달라 번호로 잇고,
// 한 번호에 길이 둘인 것만 이름으로 가른다.
const BY_NUMBER: Readonly<Record<string, string>> = {
  1: '0010',
  15: '0150',
  16: '0160',
  25: '0251',
  30: '0300',
  320: '0300', // 당진청주선 — 서산영덕선의 앞부분
  37: '0370',
  40: '0400',
  45: '0450',
  50: '0500',
  55: '0550',
  60: '0600',
  65: '0650',
  654: '0650', // 포항영덕선 — 동해선에 이어진 길
  100: '1000',
  102: '1020',
  151: '1510',
  201: '7001',
  251: '2510',
  253: '2530',
  290: '0290',
  291: '0290',
  300: '3000',
  600: '6000',
  700: '7000',
  4000: '4000',
};
export const shelterRouteCode = (no: string, name: string): string | null => {
  if (no === '10') return name.includes('영암') ? '0101' : '0100';
  if (no === '12') return name.includes('무안') ? '0121' : '0122';
  if (no === '20') return name.includes('포항') ? '0207' : '0205';
  if (no === '35') return name.includes('통영') ? '0351' : '0352';
  return BY_NUMBER[no] ?? null;
};
// 종점 표기 다듬기 — '양앙' 은 원천의 오타.
const TOWARD_FIX: Readonly<Record<string, string>> = { 광주광역시: '광주', 양앙: '양양' };

// 원천에 식별자가 없다 — 이름·노선·방향은 253곳이 모두 달라 그것으로 만든다(해마다 다시 만들어도 같은 곳은 같은 값).
export const shelterId = (name: string, routeCode: string, toward: string): string =>
  `s${createHash('sha256').update(`${name}|${routeCode}|${toward}`).digest('hex').slice(0, 8)}`;

export const buildShelterData = (csv: readonly Record<string, string>[]): { data: ShelterData; dropped: string[] } => {
  const dropped: string[] = [];
  const rows = new Map<string, ShelterRow>();
  let baseDate = '';
  for (const r of csv) {
    const name = (r['졸음쉼터명'] ?? '').replace(/\s+/g, '').replace(/졸음쉼터$/, '');
    const end = /\+\s*(.+?)\s*종점/.exec(r['도로노선방향'] ?? '')?.[1] ?? '';
    const toward = TOWARD_FIX[end] ?? end;
    const routeCode = shelterRouteCode(r['도로노선번호'] ?? '', r['도로노선명'] ?? '');
    const lat = Number(r['위도']);
    const lng = Number(r['경도']);
    if (!name || !toward || !routeCode || !(lat >= 33 && lat <= 39 && lng >= 124 && lng <= 132)) {
      dropped.push(`${name || '(이름 없음)'} ${r['도로노선번호'] ?? ''}${r['도로노선명'] ?? ''} ${r['도로노선방향'] ?? ''}`);
      continue;
    }
    const lots = Number(r['주차면수']);
    const id = shelterId(name, routeCode, toward);
    if (rows.has(id)) {
      dropped.push(`${name}(${toward}) 겹침`);
      continue;
    }
    if ((r['데이터기준일자'] ?? '') > baseDate) baseDate = r['데이터기준일자']!;
    rows.set(id, {
      id,
      name,
      toward,
      routeCode,
      lat: Math.round(lat * 1e6) / 1e6,
      lng: Math.round(lng * 1e6) / 1e6,
      lots: Number.isInteger(lots) && lots > 0 ? lots : null,
      toilet: r['화장실유무'] === 'Y',
      addr: r['소재지도로명주소'] || r['소재지지번주소'] || null,
      phone: r['관리기관전화번호'] || null,
    });
  }
  return { data: { baseDate, rows: [...rows.values()].sort((a, b) => a.routeCode.localeCompare(b.routeCode) || a.name.localeCompare(b.name, 'ko') || a.toward.localeCompare(b.toward, 'ko')) }, dropped };
};
