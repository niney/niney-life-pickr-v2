import { describe, expect, it } from 'vitest';
import { isInsideAddress, parseAllowedIps, plainAddress, shouldAcceptConnection } from './inside-address.js';

describe('inside-address — 개발 서버의 공인 주소 차단 규칙', () => {
  it('이 PC·사설망·링크 로컬은 안쪽', () => {
    for (const a of ['127.0.0.1', '127.8.9.10', '10.0.0.5', '172.16.0.1', '172.31.255.254', '192.168.0.10', '169.254.3.4', '100.64.0.1', '::1', 'fd12:3456::1', 'fe80::1']) {
      expect(isInsideAddress(a), a).toBe(true);
    }
  });

  it('공인 주소는 안쪽이 아니다 — 사설 대역 바로 옆도', () => {
    for (const a of ['198.51.100.7', '8.8.8.8', '172.15.255.255', '172.32.0.1', '192.169.0.1', '100.128.0.1', '11.0.0.1', '2001:4860:4860::8888']) {
      expect(isInsideAddress(a), a).toBe(false);
    }
  });

  it('IPv6 소켓으로 받은 IPv4(::ffff:)와 영역 표시(%)를 벗겨 본다', () => {
    expect(plainAddress('::ffff:192.168.0.7')).toBe('192.168.0.7');
    expect(plainAddress('::FFFF:8.8.8.8')).toBe('8.8.8.8');
    expect(plainAddress('fe80::1%eth0')).toBe('fe80::1');
    expect(isInsideAddress('::ffff:127.0.0.1')).toBe(true);
    expect(isInsideAddress('::ffff:198.51.100.7')).toBe(false);
    expect(isInsideAddress('fe80::1%12')).toBe(true);
  });

  it('주소가 없거나 주소 꼴이 아니면 안쪽이 아니다', () => {
    for (const a of [undefined, '', 'localhost', '999.1.1.1', '10.0.0.0/8']) expect(isInsideAddress(a), String(a)).toBe(false);
  });

  it('허용 목록 — 쉼표로 나누고 주소 꼴만 남긴다', () => {
    expect([...parseAllowedIps(' 1.2.3.4, ::ffff:5.6.7.8 ,nope,, 2001:db8::1 ')]).toEqual(['1.2.3.4', '5.6.7.8', '2001:db8::1']);
    expect(parseAllowedIps(undefined).size).toBe(0);
    expect(parseAllowedIps('').size).toBe(0);
  });

  it('양 끝이 모두 안쪽일 때만 받는다', () => {
    const none = new Set<string>();
    expect(shouldAcceptConnection('127.0.0.1', '127.0.0.1', none)).toBe(true);
    expect(shouldAcceptConnection('192.168.0.20', '192.168.0.2', none)).toBe(true);
    expect(shouldAcceptConnection('::ffff:172.28.80.5', '::ffff:172.28.80.1', none)).toBe(true);
    // 인터넷에서 공인 주소로 들어온 연결
    expect(shouldAcceptConnection('203.0.113.9', '198.51.100.7', none)).toBe(false);
    // 이 PC 가 자기 공인 주소로 건 연결 — 받은 쪽 주소가 공인이라 끊는다
    expect(shouldAcceptConnection('198.51.100.7', '198.51.100.7', none)).toBe(false);
    // 받은 쪽은 사설인데 보낸 쪽이 공인(포트 포워딩 뒤에 있을 때)
    expect(shouldAcceptConnection('203.0.113.9', '192.168.0.2', none)).toBe(false);
    expect(shouldAcceptConnection(undefined, '127.0.0.1', none)).toBe(false);
    expect(shouldAcceptConnection('127.0.0.1', undefined, none)).toBe(false);
  });

  it('허용 목록의 주소는 공인 주소로 들어와도 받는다', () => {
    const allowed = parseAllowedIps('203.0.113.9');
    expect(shouldAcceptConnection('203.0.113.9', '198.51.100.7', allowed)).toBe(true);
    expect(shouldAcceptConnection('::ffff:203.0.113.9', '::ffff:198.51.100.7', allowed)).toBe(true);
    expect(shouldAcceptConnection('203.0.113.10', '198.51.100.7', allowed)).toBe(false);
  });
});
