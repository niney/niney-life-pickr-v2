// 고속도로 휴게소 — 원천(도로공사 6종 + 전국휴게소정보표준데이터)을 받아 data/rest-area/snapshot.json 으로. 서버가 하루 한 번
// 스스로 받으므로(REST_AREA_CRON) 평소엔 돌릴 일이 없다 — 결과를 눈으로 볼 때, 손질 표(rest-area-curated.ts)를 고쳤을 때 쓴다.
// 서버가 켜져 있으면 파일을 바꿔도 메모리의 것을 계속 쓴다(다음 자동 갱신이나 재기동 때 바뀐다).
//
// 실행: pnpm --filter friendly load:rest-areas [--dry-run] [--routes]
//   --dry-run  받아서 요약만 출력(파일 안 씀).  --routes  노선마다 방향·순서를 출력(손질할 곳 찾기).

import { resolve } from 'node:path';
import { fetchRestAreaRaw } from '../src/modules/rest-area/ex-api.adapter.js';
import { buildRestAreaSnapshot } from '../src/modules/rest-area/rest-area-build.js';
import { linkNotices } from '../src/modules/rest-area/rest-area-notice.js';
import { REST_AREA_SNAPSHOT_FILE, noticePlaces, readSnapshotFile, snapshotProblem, writeSnapshotFile } from '../src/modules/rest-area/rest-area.service.js';

const DRY_RUN = process.argv.includes('--dry-run');
const SHOW_ROUTES = process.argv.includes('--routes');
const n = (v: number): string => v.toLocaleString('ko-KR');
const listOr = (v: string[]): string => (v.length > 0 ? v.join(', ') : '없음');

const main = async (): Promise<void> => {
  const exKey = process.env.EX_API_KEY ?? '';
  const dataGoKrKey = process.env.DATA_GO_KR_API_KEY ?? '';
  if (!exKey || !dataGoKrKey) throw new Error('EX_API_KEY · DATA_GO_KR_API_KEY 가 필요합니다 — .env 확인.');
  const t0 = Date.now();
  const raw = await fetchRestAreaRaw({ exKey, dataGoKrKey });
  console.log(`받기 ${((Date.now() - t0) / 1000).toFixed(1)}초`);
  const { snapshot, report } = buildRestAreaSnapshot(raw, new Date());
  const c = report.coordBy;
  console.log(`휴게소 ${n(report.areas)}곳(뺀 곳 ${report.excluded}) · 노선 ${snapshot.routes.length} · 표준데이터 기준일 ${snapshot.baseDate}`);
  console.log(`졸음쉼터 ${n(report.shelters)}곳 · 방향을 못 가린 쉼터 ${listOr(report.shelterNoDir)}`);
  console.log(`좌표 ${n(report.located)}곳 — 손질 표 ${c.curated} · 표준데이터 ${c.std} · 도로공사 ${c.ex} · 없음 ${listOr(report.noCoord)}`);
  console.log(`메뉴 ${n(report.menus)}개 · 추천 메뉴를 보일 곳 ${report.headlineAreas} · 메뉴가 전부 오래된 곳 ${report.staleMenuAreas}`);
  console.log(`주유소 ${report.fuelStations}곳 · 휴게소를 못 찾은 주유소 ${listOr(report.fuelUnmatched)}`);
  console.log(`살필 곳 — 두 원천 좌표가 2km 넘게 다름: ${listOr(report.coordConflicts)} / 표준데이터에만 있음: ${listOr(report.stdUnmatched)}`);
  const { byArea, unmatched } = linkNotices(snapshot.notices, noticePlaces(snapshot), new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Seoul' }));
  console.log(`공지 ${snapshot.notices.length}건 — 휴게소를 못 찾은 공지 ${listOr(unmatched)}`);
  for (const a of noticePlaces(snapshot)) {
    for (const x of byArea.get(a.id) ?? []) console.log(`  [${x.kind}${x.from ? ` ${x.from}부터` : ''}${x.until ? ` ~${x.until}` : ''}${x.fuelOpen ? ' 주유소 가능' : ''}] ${a.name}${a.shelter ? '쉼터' : ''}(${a.toward ?? ''}) — ${x.text}`);
  }
  if (SHOW_ROUTES) {
    const seqOf = new Map([...snapshot.areas, ...snapshot.shelters].map((a) => [a.id, a.seq]));
    for (const r of snapshot.routes) {
      const on = noticePlaces(snapshot).filter((a) => a.routeCode === r.code).map((a) => ({ ...a, seq: seqOf.get(a.id)! })).sort((a, b) => a.seq - b.seq);
      console.log(`\n[${r.no ?? '-'}] ${r.name} (휴게소 ${r.count} · 쉼터 ${r.shelterCount})`);
      if (r.directions.length === 0) console.log(`  방향 없음: ${on.map((a) => `${a.shelter ? '·' : ''}${a.name}${a.toward ? `(${a.toward})` : ''}`).join(' → ')}`);
      const missed = on.filter((a) => r.directions.length > 0 && !r.directions.some((d) => a.dirs.includes(d.dir)));
      if (missed.length > 0) console.log(`  !! 고를 수 없는 방향: ${missed.map((a) => `${a.name}(${a.toward})`).join(', ')}`);
      for (const d of r.directions) {
        const names = on.filter((a) => a.dirs.includes(d.dir)).map((a) => (a.toward ? `${a.shelter ? '·' : ''}${a.name}(${a.toward})` : a.name));
        console.log(`  ${d.label}: ${(d.dir === 'fwd' ? names : names.reverse()).join(' → ')}`);
      }
    }
  }
  const path = resolve(process.cwd(), REST_AREA_SNAPSHOT_FILE);
  const problem = snapshotProblem(snapshot, await readSnapshotFile(path));
  if (problem) throw new Error(`결과가 이상해 저장하지 않았습니다 — ${problem}`);
  if (DRY_RUN) return console.log('\n--dry-run — 저장 생략.');
  await writeSnapshotFile(path, snapshot);
  console.log(`\n저장: ${path}`);
};

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : e);
  process.exitCode = 1;
});
