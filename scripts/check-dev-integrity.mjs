#!/usr/bin/env node
// 개발 서버를 켜기 전에(그리고 켜 둔 동안) "심어진 것"이 없는지 본다.
//
// 배경: 2026-11 에 밖으로 열려 있던 Vite dev 서버가 원격 코드 실행 취약점(GHSA-p4f5-76q4-ffq7)으로 두 번 뚫렸다.
// node_modules/vite 의 실행 파일 끝에 백도어 한 줄이 붙었고, 두 번째에는 셸 설정에 NODE_OPTIONS 선적재와 SSH 키까지 심겼다.
// 파일 수정 시각은 위조돼 있어 눈으로는 안 보였다. 같은 일이 다시 생기면 서버가 뜨기 전에 멈추고 무엇이 바뀌었는지 말해 준다.
//
//   node scripts/check-dev-integrity.mjs            점검 — 문제가 있으면 exit 1
//   node scripts/check-dev-integrity.mjs --quiet    문제가 있을 때만 출력(dev 스크립트·apps/web/vite.devGuard.ts 가 쓴다)
//   node scripts/check-dev-integrity.mjs --update   vite 를 올린 직후, 기준(scripts/dev-integrity.baseline.json)을 다시 적는다
//
// 보는 곳
//   1) vite 의 bin·dist 파일이 기준 해시와 같은가, 알려진 표식이 없는가
//   2) 이 프로세스에 먼저 실린 것 — NODE_OPTIONS 의 선적재, 바꿔 끼워진 서버 emit, 심어진 전역
//   3) 심어진 파일(재주입용 원본, 2단계 파일)
//   4) 셸 설정에서 NODE_OPTIONS 선적재를 거는 줄
//   5) authorized_keys 의 알려진 공격자 키
//
// 바깥 패키지를 쓰지 않는다 — 믿을 수 있는지 보려는 node_modules 를 이 파일이 불러오면 안 된다.
import { createHash } from 'node:crypto';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import tls from 'node:tls';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BASELINE_FILE = path.join(ROOT, 'scripts', 'dev-integrity.baseline.json');
const HOME = os.homedir();
const UPDATE = process.argv.includes('--update');
const QUIET = process.argv.includes('--quiet');

// 침해 때 실제로 붙어 있던 문자열들. 기준 해시가 주된 판정이고, 이건 기준이 없을 때도 잡으려는 보조다.
const MARKERS = ['_LILITH_', '_lilith_', 'GHOST_OK', '672e9988', 'kKeepAliveState', '.node_init.cjs'];
// 침해 보고서에 실린 공격자 SSH 공개키(2026-11-21 에 이 PC 의 authorized_keys 에 들어가 있었다).
const KNOWN_BAD_KEYS = ['AAAAC3NzaC1lZDI1NTE5AAAAIPGfgb9OgwNn9P736FRhvFEVFAt0waxe+cbAIj7Ami6t'];
// 심어졌던 파일들. '/tmp/…' 는 윈도우에서 node 프로세스가 돌던 드라이브의 \tmp 가 된다(2026-11-26 에는 D:\tmp 에 생겼다) —
// 그래서 저장소·홈·지금 폴더의 드라이브를 모두 본다.
const DRIVE_ROOTS = [...new Set([ROOT, HOME, process.cwd()].map((p) => path.parse(p).root))];
const PLANTED_FILES = [
  ['재주입용 원본', path.join(HOME, '.config', 'configstore', '.node_init.cjs')],
  ['재주입용 원본', '/usr/lib/.node_init.cjs'],
  ...[...DRIVE_ROOTS.map((r) => path.join(r, 'tmp')), os.tmpdir()].flatMap((dir) =>
    ['.ls1a', '.ls1b', '.ls1c'].map((name) => ['2단계 파일', path.join(dir, name)]),
  ),
];
const SHELL_RC = [
  '.bashrc',
  '.bash_profile',
  '.bash_login',
  '.profile',
  '.zshrc',
  '.zshenv',
  '.zprofile',
  '.config/fish/config.fish',
  'Documents/PowerShell/profile.ps1',
  'Documents/PowerShell/Microsoft.PowerShell_profile.ps1',
  'Documents/WindowsPowerShell/profile.ps1',
  'Documents/WindowsPowerShell/Microsoft.PowerShell_profile.ps1',
];
const AUTHORIZED_KEYS = [path.join(HOME, '.ssh', 'authorized_keys'), 'C:/ProgramData/ssh/administrators_authorized_keys'];
const PRELOAD_FLAG = /(?:^|\s)(?:--require|-r|--import|--loader|--experimental-loader)(?:=|\s+)("[^"]*"|'[^']*'|\S+)/g;

const problems = [];
const notes = [];
const readText = (file) => {
  try {
    return fs.statSync(file).size < 1024 * 1024 ? fs.readFileSync(file, 'utf8') : null;
  } catch {
    return null;
  }
};

// ── 1) vite ──────────────────────────────────────────────────────────────────────────────
// 웹이 실제로 불러오는 vite — 끌어올린 설치(node-linker=hoisted)면 뿌리, 아니면 apps/web 아래.
const viteDir = [path.join(ROOT, 'apps', 'web', 'node_modules', 'vite'), path.join(ROOT, 'node_modules', 'vite')].find((d) =>
  fs.existsSync(path.join(d, 'package.json')),
);
const hashViteFiles = (dir) => {
  const files = {};
  const marked = [];
  const walk = (sub) => {
    for (const e of fs.readdirSync(path.join(dir, sub), { withFileTypes: true })) {
      const rel = `${sub}/${e.name}`;
      if (e.isDirectory()) walk(rel);
      else if (e.isFile()) {
        const buf = fs.readFileSync(path.join(dir, rel));
        files[rel] = createHash('sha256').update(buf).digest('hex');
        if (MARKERS.some((m) => buf.includes(m))) marked.push(rel);
      }
    }
  };
  for (const top of ['bin', 'dist']) if (fs.existsSync(path.join(dir, top))) walk(top);
  return { files, marked };
};

let viteSummary = 'vite 없음';
let viteNow = null;
if (!viteDir) {
  notes.push('vite 가 깔려 있지 않다(pnpm install 전) — vite 점검은 건너뜀');
} else {
  const version = JSON.parse(fs.readFileSync(path.join(viteDir, 'package.json'), 'utf8')).version;
  const { files, marked } = hashViteFiles(viteDir);
  viteNow = { version, files };
  viteSummary = `vite ${version} · 파일 ${Object.keys(files).length}개`;
  const where = path.relative(ROOT, viteDir).replace(/\\/g, '/');
  if (marked.length) problems.push(`[vite] 심어진 코드의 표식이 있다: ${marked.map((f) => `${where}/${f}`).join(', ')}`);
  if (!UPDATE) {
    let baseline = null;
    try {
      baseline = JSON.parse(fs.readFileSync(BASELINE_FILE, 'utf8')).vite;
    } catch {
      // 아래에서 '기준 없음' 으로 알린다.
    }
    if (!baseline || baseline.version !== version) {
      problems.push(
        `[vite] 깔린 판(${version})이 기준(${baseline?.version ?? '없음'})과 다르다. 잠금 파일을 받아 온 뒤라면 \`pnpm install\` 을 다시 하고, ` +
          'vite 를 일부러 올린 것이면 서버를 끈 채 깨끗이 설치한 직후 `node scripts/check-dev-integrity.mjs --update` 로 기준을 다시 적는다.',
      );
    } else {
      const changed = Object.keys(baseline.files).filter((f) => files[f] !== undefined && files[f] !== baseline.files[f]);
      const missing = Object.keys(baseline.files).filter((f) => files[f] === undefined);
      const extra = Object.keys(files).filter((f) => baseline.files[f] === undefined);
      if (changed.length) problems.push(`[vite] 설치 때와 내용이 다른 파일: ${changed.map((f) => `${where}/${f}`).join(', ')}`);
      if (missing.length) problems.push(`[vite] 없어진 파일: ${missing.map((f) => `${where}/${f}`).join(', ')}`);
      if (extra.length) problems.push(`[vite] 새로 생긴 파일: ${extra.map((f) => `${where}/${f}`).join(', ')}`);
    }
  }
}

// ── 2) 이 프로세스에 먼저 실린 것 ──────────────────────────────────────────────────────────
// 깨끗한 node 에서는 Server.prototype 이 emit 을 직접 갖지 않고(EventEmitter 에서 물려받는다) emit 에 toString 도 없다.
for (const [name, mod] of [['http', http], ['https', https], ['net', net], ['tls', tls]]) {
  if (Object.hasOwn(mod.Server.prototype, 'emit')) problems.push(`[프로세스] ${name}.Server.prototype.emit 이 바꿔 끼워져 있다 — 요청을 가로채는 코드가 먼저 실렸다`);
}
if (Object.hasOwn(EventEmitter.prototype.emit, 'toString')) problems.push('[프로세스] EventEmitter.prototype.emit 이 원래 함수인 척 꾸며져 있다(toString 덮어씀)');
const planted = Object.keys(globalThis).filter((k) => /^_LILITH_|^_l(?:req|boot|w|v0|v00|v0p)$|^_s1a$/.test(k));
if (planted.length) problems.push(`[프로세스] 심어진 전역이 있다: ${planted.join(', ')}`);
for (const m of (process.env.NODE_OPTIONS ?? '').matchAll(PRELOAD_FLAG)) {
  const target = m[1].replace(/^["']|["']$/g, '');
  if (/\.node_init|configstore/i.test(target)) problems.push(`[프로세스] NODE_OPTIONS 가 심어진 파일을 먼저 싣는다: ${target}`);
  else notes.push(`NODE_OPTIONS 가 다른 모듈을 먼저 싣는다: ${target} (IDE 디버거가 아니면 확인할 것)`);
}

// ── 3) 심어진 파일 ───────────────────────────────────────────────────────────────────────
for (const [what, f] of PLANTED_FILES) if (fs.existsSync(f)) problems.push(`[파일] ${what}이 있다: ${f}`);

// ── 4) 셸 설정 ───────────────────────────────────────────────────────────────────────────
for (const rel of SHELL_RC) {
  const file = path.join(HOME, rel);
  const text = readText(file);
  if (text === null) continue;
  text.split(/\r?\n/).forEach((line, i) => {
    const preload = /NODE_OPTIONS/.test(line) && /--require|--import|--loader|(?:^|[\s"'=])-r\s/.test(line);
    if (preload || line.includes('.node_init')) problems.push(`[셸 설정] ${file}:${i + 1} 이 node 에 다른 파일을 먼저 싣게 한다`);
  });
}

// ── 5) SSH 키 ────────────────────────────────────────────────────────────────────────────
for (const file of AUTHORIZED_KEYS) {
  const text = readText(file);
  if (text !== null && KNOWN_BAD_KEYS.some((k) => text.includes(k))) problems.push(`[SSH] ${file} 에 알려진 공격자 키가 있다`);
}

// ── 결과 ─────────────────────────────────────────────────────────────────────────────────
if (UPDATE) {
  if (problems.length || !viteNow) {
    console.error('기준을 적지 않았다 — 먼저 아래를 해결해야 한다.');
    for (const p of problems) console.error(`  - ${p}`);
    if (!viteNow) console.error('  - vite 가 깔려 있지 않다');
    process.exit(1);
  }
  fs.writeFileSync(BASELINE_FILE, `${JSON.stringify({ vite: viteNow }, null, 2)}\n`);
  console.log(`기준을 적었다: ${path.relative(ROOT, BASELINE_FILE).replace(/\\/g, '/')} (${viteSummary})`);
  process.exit(0);
}

if (problems.length) {
  const bar = '='.repeat(78);
  console.error(`\n${bar}\n  개발 환경 점검 실패 — 서버를 켜지 말 것 (scripts/check-dev-integrity.mjs)\n${bar}`);
  for (const p of problems) console.error(`  - ${p}`);
  console.error(
    [
      '',
      '  누군가 이 PC 에서 코드를 실행했을 수 있다. 서버를 모두 끄고 무엇이 바뀌었는지부터 확인한다.',
      '  vite 파일이 다르면 pnpm 저장소의 같은 파일(하드링크)도 함께 바뀐 것이라, 다시 설치만 해서는 돌아오지 않는다.',
      '  절차와 지난 사고 기록: CLAUDE.md 의 "개발 서버 보안".',
      `${bar}\n`,
    ].join('\n'),
  );
  process.exit(1);
}
if (!QUIET) {
  console.log(`개발 환경 점검: 이상 없음 (${viteSummary})`);
  for (const n of notes) console.log(`  참고: ${n}`);
}
