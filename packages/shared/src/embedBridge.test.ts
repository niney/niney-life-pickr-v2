import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import {
  buildLpEmbedInjection,
  isLpEmbedded,
  parseLpEmbedMessage,
  postLpEmbedMessage,
  readLpEmbedInit,
} from './embedBridge.js';

// 앱 WebView 브리지 — 주입 스크립트 직렬화·메시지 파싱·환경 판정.
// shared 의 vitest 는 node 환경이라 window 를 globalThis 로 흉내 낸다(브리지는 window 전역만 쓴다).

const g = globalThis as { window?: unknown };
beforeAll(() => {
  g.window = globalThis;
});
afterAll(() => {
  delete g.window;
});

afterEach(() => {
  delete window.__LP_EMBED__;
  delete window.ReactNativeWebView;
});

describe('embedBridge', () => {
  it('주입 스크립트는 JSON 직렬화라 따옴표·태그가 코드로 새지 않는다', () => {
    const js = buildLpEmbedInjection({ token: 'a"b</script>', guestKey: 'g', theme: 'dark' });
    expect(js.startsWith('window.__LP_EMBED__ = {')).toBe(true);
    expect(js).toContain('\\"b</script>');
    expect(js.endsWith('; true;')).toBe(true);
    // 실행하면 같은 객체가 나온다.
    new Function(js)();
    expect(readLpEmbedInit()).toEqual({ token: 'a"b</script>', guestKey: 'g', theme: 'dark' });
    expect(isLpEmbedded()).toBe(true);
  });

  it('메시지 파싱 — 계약 밖은 null', () => {
    expect(parseLpEmbedMessage(JSON.stringify({ type: 'share', url: 'https://x/y', title: 't' }))).toEqual({
      type: 'share',
      url: 'https://x/y',
      title: 't',
    });
    expect(parseLpEmbedMessage(JSON.stringify({ type: 'open', url: 'https://x' }))).toEqual({ type: 'open', url: 'https://x' });
    expect(parseLpEmbedMessage(JSON.stringify({ type: 'title', title: '타로' }))).toEqual({ type: 'title', title: '타로' });
    expect(parseLpEmbedMessage(JSON.stringify({ type: 'share' }))).toBeNull();
    expect(parseLpEmbedMessage(JSON.stringify({ type: 'nope', url: 'x' }))).toBeNull();
    expect(parseLpEmbedMessage('not json')).toBeNull();
    expect(parseLpEmbedMessage('"str"')).toBeNull();
  });

  it('건강식단 이야기의 메시지 — 화면 준비·닫기·로그인·통계·기록', () => {
    const parse = (msg: unknown) => parseLpEmbedMessage(JSON.stringify(msg));
    const weigh = { slug: 'protein-balance', grams: 24, food: { foodId: 'p', name: '볶은 땅콩 20g', dishType: 'other', servingG: 20 } };
    expect(parse({ type: 'meal-record', story: weigh })).toEqual({ type: 'meal-record', story: weigh });
    for (const grams of [undefined, '24', 0, 2, 4.5, 201]) {
      expect(parse({ type: 'meal-record', story: { ...weigh, grams } })).toBeNull();
    }
    for (const type of ['ready', 'close', 'login', 'meal-stats']) expect(parse({ type, extra: 1 })).toEqual({ type });
    // 바탕색은 #rrggbb 만 — RN 이 못 읽는 색(oklch 등)이나 엉뚱한 글자는 버리고 준비됐다는 것만 받는다.
    expect(parse({ type: 'ready', color: '#0b2C47' })).toEqual({ type: 'ready', color: '#0b2C47' });
    expect(parse({ type: 'ready', color: 'oklch(1 0 0)' })).toEqual({ type: 'ready' });
    expect(parse({ type: 'meal-record' })).toEqual({ type: 'meal-record' });
    const food = { foodId: 'food-1', name: '비빔국수', dishType: 'noodle' };
    expect(parse({ type: 'meal-record', story: { slug: 'noodles', food } })).toEqual({
      type: 'meal-record',
      story: { slug: 'noodles', food },
    });
    expect(parse({ type: 'meal-record', story: { slug: 'noodles', swap: '0201', food } })).toEqual({
      type: 'meal-record',
      story: { slug: 'noodles', swap: '0201', food },
    });
    // 음식이 깨져 오면 빈 기록으로 열지 않고 버린다.
    expect(parse({ type: 'meal-record', story: { slug: 'noodles', food: { name: '비빔국수' } } })).toBeNull();
    expect(parse({ type: 'meal-record', story: null })).toBeNull();
  });

  it('앱 밖에서는 post 가 false, 브리지가 있으면 문자열로 전달', () => {
    expect(isLpEmbedded()).toBe(false);
    expect(postLpEmbedMessage({ type: 'open', url: 'https://x' })).toBe(false);
    const sent: string[] = [];
    window.ReactNativeWebView = { postMessage: (s) => sent.push(s) };
    expect(isLpEmbedded()).toBe(true);
    expect(postLpEmbedMessage({ type: 'share', url: 'https://x', title: '타로' })).toBe(true);
    expect(JSON.parse(sent[0]!)).toEqual({ type: 'share', url: 'https://x', title: '타로' });
  });
});
