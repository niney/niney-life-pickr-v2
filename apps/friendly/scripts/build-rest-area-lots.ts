// 휴게소 주차면·하루 차량 정적 자료 빌드 — 도로공사 연간 CSV 두 개(data.go.kr 15043716 주차장 현황 · 15118977 이용객 및 교통량) →
// src/modules/rest-area/data/rest-area-lots.json(커밋). 원본은 data/open/rest-area/ 에 둔다(.gitignore, docs/data-sources.md).
//
// 실행: pnpm --filter friendly build:rest-area-lots --surveyed=2024-10 [--parking=<csv>] [--traffic=<csv>] [--dry-run]
//   --surveyed  하루 차량을 조사한 때(교통량 파일의 열 이름 '(24년)' 과 10월). 파일마다 바뀌므로 꼭 적는다.
//   --parking   기본 data/open/rest-area/parking-YYYYMMDD.csv 중 가장 늦은 것(기준일은 파일 이름에서).
//   --traffic   기본 data/open/rest-area/traffic-*.csv 중 가장 늦은 것.

import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { basename, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { iterateCsvRows } from '../src/lib/csv.js';
import { buildRestAreaLots } from '../src/modules/rest-area/rest-area-lots.js';

const ROOT = resolve(fileURLToPath(import.meta.url), '../../../..');
const DIR = resolve(ROOT, 'data/open/rest-area');
const OUT = resolve(ROOT, 'apps/friendly/src/modules/rest-area/data/rest-area-lots.json');
const opt = (name: string): string | undefined => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const latest = (prefix: string): string => {
  const file = readdirSync(DIR).filter((f) => f.startsWith(prefix) && f.endsWith('.csv')).sort().at(-1);
  if (!file) throw new Error(`${DIR} 에 ${prefix}*.csv 가 없습니다`);
  return resolve(DIR, file);
};

// UTF-8 이면 그대로, 아니면 CP949.
const readCsv = (path: string): Record<string, string>[] => {
  const buf = readFileSync(path);
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(buf);
  } catch {
    text = new TextDecoder('euc-kr').decode(buf);
  }
  const [head, ...rows] = [...iterateCsvRows(text)];
  if (!head) throw new Error(`${path} 가 비었습니다`);
  return rows.map((r) => Object.fromEntries(head.map((k, i) => [k.trim(), (r[i] ?? '').trim()])));
};

const parkingPath = opt('parking') ?? latest('parking-');
const trafficPath = opt('traffic') ?? latest('traffic-');
const surveyed = opt('surveyed') ?? '';
const base = /(\d{4})(\d{2})(\d{2})\.csv$/.exec(basename(parkingPath));
if (!base) throw new Error('주차장 파일 이름에 기준일(YYYYMMDD)이 있어야 합니다');
if (!/^\d{4}-\d{2}$/.test(surveyed)) throw new Error('--surveyed=YYYY-MM 을 적어 주세요(교통량을 조사한 때)');

const { lots, report } = buildRestAreaLots(readCsv(parkingPath), readCsv(trafficPath), {
  parkingBase: `${base[1]}-${base[2]}-${base[3]}`,
  surveyed,
});
console.log(`${basename(parkingPath)} · ${basename(trafficPath)}`);
console.log(`휴게소 ${Object.keys(lots.rows).length}곳(차량 값 ${report.withDaily}) · 한 면당 하루 차량 ${lots.busyFrom} 이상 붐빔 · ${lots.quietTo} 이하 여유`);
console.log(`합이 안 맞아 뺀 곳: ${report.badSum.join(', ') || '없음'} / 주차장 파일에 없는 곳: ${report.trafficOnly.join(', ') || '없음'}`);
if (process.argv.includes('--dry-run')) console.log('--dry-run — 저장 생략.');
else {
  mkdirSync(dirname(OUT), { recursive: true });
  // 한 곳을 한 줄로 — 다음 해 파일로 바꿀 때 달라진 곳이 diff 에 보인다.
  const { rows, ...meta } = lots;
  const lines = Object.keys(rows).sort((a, b) => a.localeCompare(b, 'ko')).map((k) => `    ${JSON.stringify(k)}: ${JSON.stringify(rows[k])}`);
  writeFileSync(OUT, `${JSON.stringify(meta, null, 2).replace(/\n}$/, '')},\n  "rows": {\n${lines.join(',\n')}\n  }\n}\n`);
  console.log(`저장: ${OUT}`);
}
