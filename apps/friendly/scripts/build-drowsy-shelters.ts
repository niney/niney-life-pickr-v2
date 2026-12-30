// 고속도로 졸음쉼터 정적 자료 빌드 — 전국졸음쉼터표준데이터 CSV(data.go.kr 15028203, 연 1회) →
// src/modules/rest-area/data/drowsy-shelters.json(커밋). 원본은 data/open/rest-area/shelter-YYYYMMDD.csv(.gitignore).
//
// 실행: pnpm --filter friendly build:drowsy-shelters [--csv=<csv>] [--dry-run]   (기본은 가장 늦은 shelter-*.csv)

import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { basename, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readCsvRecords } from '../src/lib/csv.js';
import { buildShelterData } from '../src/modules/rest-area/rest-area-shelters.js';

const ROOT = resolve(fileURLToPath(import.meta.url), '../../../..');
const DIR = resolve(ROOT, 'data/open/rest-area');
const OUT = resolve(ROOT, 'apps/friendly/src/modules/rest-area/data/drowsy-shelters.json');
const given = process.argv.find((a) => a.startsWith('--csv='))?.slice(6);
const latest = readdirSync(DIR).filter((f) => f.startsWith('shelter-') && f.endsWith('.csv')).sort().at(-1);
const path = given ?? (latest ? resolve(DIR, latest) : null);
if (!path) throw new Error(`${DIR} 에 shelter-*.csv 가 없습니다`);

const { data, dropped } = buildShelterData(readCsvRecords(readFileSync(path)));
console.log(`${basename(path)} — 졸음쉼터 ${data.rows.length}곳 · 기준일 ${data.baseDate} · 뺀 줄 ${dropped.join(', ') || '없음'}`);
if (process.argv.includes('--dry-run')) console.log('--dry-run — 저장 생략.');
else {
  mkdirSync(dirname(OUT), { recursive: true });
  // 한 곳을 한 줄로 — 다음 해 파일로 바꿀 때 달라진 곳이 diff 에 보인다.
  writeFileSync(OUT, `{\n  "baseDate": ${JSON.stringify(data.baseDate)},\n  "rows": [\n${data.rows.map((r) => `    ${JSON.stringify(r)}`).join(',\n')}\n  ]\n}\n`);
  console.log(`저장: ${OUT}`);
}
