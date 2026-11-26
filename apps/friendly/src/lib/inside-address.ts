import { BlockList, isIP } from 'node:net';

// 연결의 주소가 "안쪽"(이 PC 자신·사설망·링크 로컬)인지 — 개발 서버가 공인 주소로 오가는 연결을 끊는 데 쓴다
// (plugins/dev-network-guard.ts). 웹 dev 서버 쪽 apps/web/vite.devGuard.ts 에 같은 규칙이 있다(Vite 설정은 워크스페이스
// 패키지의 TS 소스를 불러오지 못해 따로 둔다) — 한쪽을 고치면 다른 쪽도 고친다.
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
export const plainAddress = (addr: string): string => {
  const bare = addr.replace(/%.*$/, '');
  return bare.toLowerCase().startsWith('::ffff:') && isIP(bare.slice(7)) === 4 ? bare.slice(7) : bare;
};

export const isInsideAddress = (addr: string | undefined): boolean => {
  if (!addr) return false;
  const plain = plainAddress(addr);
  const family = isIP(plain);
  return family !== 0 && INSIDE.check(plain, family === 6 ? 'ipv6' : 'ipv4');
};

// 'a, b' → 주소 집합. 주소 꼴이 아닌 것은 버린다(대역 표기는 받지 않는다).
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
