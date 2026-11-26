// 개발 서버 지킴이 — vite.config.ts 가 불러 쓰는 플러그인(serve 전용, 빌드 결과에는 아무것도 넣지 않는다).
//
// 배경: 2026-11 에 밖으로 열려 있던 이 dev 서버가 Vite 원격 코드 실행 취약점(GHSA-p4f5-76q4-ffq7)으로 두 번 뚫렸다.
// vite 를 고친 판으로 올린 것과 별개로 두 겹을 더 둔다.
//   1) 공인 주소 차단 — `server.host: true` 는 그대로 두되(사설망·WSL 에서는 계속 열린다), 공인 주소로 들어오거나 공인 주소에서
//      오는 연결은 HTTP 를 읽기 전에 끊는다. 이 PC 는 공인 IP 가 랜카드에 직접 붙어 있어 host: true 가 곧 인터넷 공개였다.
//      특정 주소만 열려면 DEV_ALLOW_IPS=1.2.3.4,5.6.7.8 (apps/web/.env.local 또는 셸 환경변수).
//   2) 심어진 것 감시 — 켜 둔 동안에도 scripts/check-dev-integrity.mjs 를 주기적으로 돌리고, 이 프로세스의 서버 원형이 바꿔
//      끼워졌는지 본다(메모리에만 사는 변종은 파일에 흔적이 없다). 걸리면 브라우저에 오류 화면을 띄우고 서버를 내린다.
//
// 주소 규칙은 API 쪽 apps/friendly/src/lib/inside-address.ts 와 같다 — 한쪽을 고치면 다른 쪽도 고친다(거기에 테스트가 있다).
import { execFile } from 'node:child_process';
import { EventEmitter } from 'node:events';
import http from 'node:http';
import https from 'node:https';
import net, { BlockList, isIP, type Server as NetServer, type Socket } from 'node:net';
import { networkInterfaces } from 'node:os';
import path from 'node:path';
import tls from 'node:tls';
import { loadEnv, type Plugin, type ViteDevServer } from 'vite';

// 안쪽 주소 — 이 PC 자신, 사설망, 링크 로컬. 여기에 없으면 공인 주소로 본다.
const INSIDE = new BlockList();
INSIDE.addSubnet('127.0.0.0', 8);
INSIDE.addSubnet('10.0.0.0', 8);
INSIDE.addSubnet('172.16.0.0', 12);
INSIDE.addSubnet('192.168.0.0', 16);
INSIDE.addSubnet('169.254.0.0', 16);
INSIDE.addSubnet('100.64.0.0', 10); // 통신사 NAT 대역 — Tailscale 이 쓴다. 인터넷에서는 닿지 않는다.
INSIDE.addAddress('::1', 'ipv6');
INSIDE.addSubnet('fc00::', 7, 'ipv6');
INSIDE.addSubnet('fe80::', 10, 'ipv6');

// '::ffff:1.2.3.4'(IPv4 를 IPv6 소켓으로 받은 꼴)와 'fe80::1%eth0'(영역 표시)을 맨 주소로.
const plainAddress = (addr: string): string => {
  const bare = addr.replace(/%.*$/, '');
  return bare.toLowerCase().startsWith('::ffff:') && isIP(bare.slice(7)) === 4 ? bare.slice(7) : bare;
};

export const isInsideAddress = (addr: string | undefined): boolean => {
  if (!addr) return false;
  const plain = plainAddress(addr);
  const family = isIP(plain);
  return family !== 0 && INSIDE.check(plain, family === 6 ? 'ipv6' : 'ipv4');
};

export const parseAllowedIps = (raw: string | undefined): Set<string> =>
  new Set(
    (raw ?? '')
      .split(',')
      .map((s) => plainAddress(s.trim()))
      .filter((s) => isIP(s) !== 0),
  );

// 연결을 받을지 — 허용 목록의 주소이거나, 양 끝(보낸 쪽·받은 쪽 주소)이 모두 안쪽 주소일 때만.
export const shouldAcceptConnection = (
  remote: string | undefined,
  local: string | undefined,
  allowed: ReadonlySet<string>,
): boolean => (remote !== undefined && allowed.has(plainAddress(remote))) || (isInsideAddress(remote) && isInsideAddress(local));

const blockPublicAddresses = (server: NetServer | null, allowed: ReadonlySet<string>, warn: (msg: string) => void): void => {
  if (!server) return;
  // Vite 는 시작할 때 'Network: http://<공인 주소>:5173/' 도 찍는다 — 그 주소로는 안 열린다는 것을 함께 알린다.
  server.once('listening', () => {
    const exposed = Object.values(networkInterfaces())
      .flatMap((list) => list ?? [])
      .filter((i) => !i.internal && !isInsideAddress(i.address))
      .map((i) => i.address);
    if (exposed.length === 0) return;
    const open = allowed.size > 0 ? ` (허용: ${[...allowed].join(', ')})` : '';
    warn(`[dev-guard] 공인 주소(${exposed.join(', ')})로 오는 접속은 끊습니다 — 이 PC·사설망에서만 열립니다${open}`);
  });
  const reported = new Set<string>();
  server.on('connection', (socket: Socket) => {
    if (shouldAcceptConnection(socket.remoteAddress, socket.localAddress, allowed)) return;
    const from = socket.remoteAddress ? plainAddress(socket.remoteAddress) : '?';
    const to = socket.localAddress ? plainAddress(socket.localAddress) : '?';
    socket.destroy();
    // 인터넷 스캐너가 계속 두드린다 — 주소마다 한 번, 서른 곳까지만 알린다.
    if (reported.size < 30 && !reported.has(from)) {
      reported.add(from);
      warn(`[dev-guard] 공인 주소 접속을 끊었습니다: ${from} → ${to} (열려면 DEV_ALLOW_IPS)`);
    }
  });
};

// 이 프로세스의 서버 원형이 바꿔 끼워졌는지. 깨끗한 node 에서는 Server.prototype 이 emit 을 직접 갖지 않는다.
const RESPONSE_PROTO = http.ServerResponse.prototype;
const ORIGINAL_WRITE_HEAD = RESPONSE_PROTO.writeHead;
const ORIGINAL_END = RESPONSE_PROTO.end;
const findHooksInProcess = (): string[] => {
  const found: string[] = [];
  for (const [name, mod] of [['http', http], ['https', https], ['net', net], ['tls', tls]] as const) {
    if (Object.hasOwn(mod.Server.prototype, 'emit')) found.push(`${name}.Server.prototype.emit 이 바꿔 끼워졌다`);
  }
  if (Object.hasOwn(EventEmitter.prototype.emit, 'toString')) found.push('EventEmitter.prototype.emit 이 원래 함수인 척 꾸며졌다');
  if (RESPONSE_PROTO.writeHead !== ORIGINAL_WRITE_HEAD || RESPONSE_PROTO.end !== ORIGINAL_END) {
    found.push('http.ServerResponse 의 writeHead/end 가 바꿔 끼워졌다');
  }
  const planted = Object.keys(globalThis).filter((k) => /^_LILITH_|^_l(?:req|boot|w|v0|v00|v0p)$|^_s1a$/.test(k));
  if (planted.length > 0) found.push(`심어진 전역: ${planted.join(', ')}`);
  return found;
};

const PROCESS_CHECK_MS = 15_000;
const FILE_CHECK_MS = 2 * 60_000;

const watchForImplants = (server: ViteDevServer): void => {
  const script = path.resolve(server.config.root, '../../scripts/check-dev-integrity.mjs');
  let stopped = false;
  const stop = (lines: string[]): void => {
    if (stopped) return;
    stopped = true;
    const message = ['심어진 코드의 흔적이 있어 개발 서버를 내립니다. 다시 켜지 말고 먼저 확인하세요.', ...lines].join('\n');
    server.config.logger.error(`\n${'='.repeat(78)}\n${message}\n${'='.repeat(78)}\n`, { timestamp: true });
    // 열려 있는 탭에 오류 화면을 띄운다 — 서버가 내려간 뒤에도 화면에 남는다.
    server.ws.send({ type: 'error', err: { message, stack: '' } });
    setTimeout(() => {
      void server.close().finally(() => process.exit(1));
    }, 2000).unref();
  };
  const checkProcess = (): void => {
    const hooks = findHooksInProcess();
    if (hooks.length > 0) stop(hooks.map((h) => `  - [프로세스] ${h}`));
  };
  const checkFiles = (): void => {
    execFile(process.execPath, [script, '--quiet'], { windowsHide: true }, (err, _stdout, stderr) => {
      if (!err) return;
      // exit 1 = 점검이 문제를 찾았다. 그 밖(스크립트 없음·실행 실패)은 서버를 내릴 근거가 아니라 알리기만 한다.
      if (err.code === 1) stop(stderr.split(/\r?\n/).filter((l) => /^\s+- /.test(l)));
      else server.config.logger.warn(`[dev-guard] 점검을 돌리지 못했습니다: ${err.message}`, { timestamp: true });
    });
  };
  checkProcess();
  checkFiles();
  const timers = [setInterval(checkProcess, PROCESS_CHECK_MS), setInterval(checkFiles, FILE_CHECK_MS)];
  for (const t of timers) t.unref();
  server.httpServer?.once('close', () => timers.forEach((t) => clearInterval(t)));
};

export const devGuard = (): Plugin => {
  let allowed: ReadonlySet<string> = new Set();
  return {
    name: 'lp:dev-guard',
    apply: 'serve',
    configResolved(config) {
      const env = config.envDir === false ? process.env : loadEnv(config.mode, config.envDir, '');
      allowed = parseAllowedIps(env.DEV_ALLOW_IPS);
    },
    configureServer(server) {
      // vitest 도 이 설정으로 내부 서버를 만든다(포트를 열지 않는다) — 거기서는 아무것도 하지 않는다.
      if (process.env.VITEST || !server.httpServer) return;
      blockPublicAddresses(server.httpServer as NetServer, allowed, (msg) => server.config.logger.warn(msg, { timestamp: true }));
      watchForImplants(server);
    },
    configurePreviewServer(server) {
      blockPublicAddresses(server.httpServer as NetServer, allowed, (msg) => server.config.logger.warn(msg, { timestamp: true }));
    },
  };
};
