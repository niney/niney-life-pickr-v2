import fp from 'fastify-plugin';
import { networkInterfaces } from 'node:os';
import { env, isDev } from '../config/env.js';
import { isInsideAddress, parseAllowedIps, plainAddress, shouldAcceptConnection } from '../lib/inside-address.js';

// 개발 서버(NODE_ENV=development)에서만 — 공인 주소로 들어오거나 공인 주소에서 오는 연결을 HTTP 를 읽기 전에 끊는다.
// HOST 기본값이 0.0.0.0 이고 개발 PC 에 공인 IP 가 직접 붙어 있어, dev API 가 인터넷에 그대로 열려 있었다(2026-11 침해 때
// 선적재된 백도어는 이 프로세스의 서버에도 실렸다). 사설망·WSL·이 PC 에서는 그대로 접속된다. 특정 주소만 열려면
// DEV_ALLOW_IPS=1.2.3.4,5.6.7.8. 운영은 nginx 뒤에 있고 이 플러그인은 아무것도 하지 않는다.
// 웹 dev 서버 쪽 같은 장치: apps/web/vite.devGuard.ts.
export default fp(
  async (app) => {
    if (!isDev) return;
    const allowed = parseAllowedIps(env.DEV_ALLOW_IPS);
    const reported = new Set<string>();
    app.server.on('connection', (socket) => {
      if (shouldAcceptConnection(socket.remoteAddress, socket.localAddress, allowed)) return;
      const from = socket.remoteAddress ? plainAddress(socket.remoteAddress) : '?';
      const to = socket.localAddress ? plainAddress(socket.localAddress) : '?';
      socket.destroy();
      // 인터넷 스캐너가 계속 두드린다 — 주소마다 한 번, 서른 곳까지만 남긴다.
      if (reported.size < 30 && !reported.has(from)) {
        reported.add(from);
        app.log.warn(`[dev-guard] 공인 주소 접속을 끊었습니다: ${from} → ${to} (열려면 DEV_ALLOW_IPS)`);
      }
    });
    app.server.once('listening', () => {
      const exposed = Object.values(networkInterfaces())
        .flatMap((list) => list ?? [])
        .filter((i) => !i.internal && !isInsideAddress(i.address))
        .map((i) => i.address);
      if (exposed.length > 0) {
        const open = allowed.size > 0 ? ` (허용: ${[...allowed].join(', ')})` : '';
        app.log.info(`[dev-guard] 공인 주소(${exposed.join(', ')})로 오는 접속은 끊습니다 — 이 PC·사설망에서만 열립니다${open}`);
      }
    });
  },
  { name: 'dev-network-guard' },
);
