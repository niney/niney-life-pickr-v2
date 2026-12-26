import { describe, expect, it } from 'vitest';
import { keepLastLoaded, keptDataFor, loadStateOf, type KeptLoad } from './loadState.js';

// 조회 결과 → 화면 상태의 계약(2026-12-27): 실패는 '없음'이 아니라 error(받은 값 없음) 또는 ready+refreshFailed(이전 값
// 유지)이고, 0건 성공은 ready 다. 지도를 옮겨 새 키가 실패하면 React Query 가 버린 이전 값을 같은 scope 일 때만 이어 쓴다.

const list = (n: number) => ({ items: Array.from({ length: n }, (_, i) => i), total: n });

describe('loadStateOf', () => {
  it('받은 값 없이 받는 중이면 loading', () => {
    expect(loadStateOf({ data: undefined, error: null, isError: false })).toEqual({ kind: 'loading' });
  });

  it('받은 값 없이 실패하면 error(오류를 함께) — 없음으로 보이지 않는다', () => {
    const error = new Error('500');
    expect(loadStateOf({ data: undefined, error, isError: true })).toEqual({ kind: 'error', error });
  });

  it('값이 오면 ready — 0건도 ready(없습니다는 화면이 값으로 고른다)', () => {
    const empty = list(0);
    expect(loadStateOf({ data: empty, error: null, isError: false })).toEqual({ kind: 'ready', data: empty, refreshFailed: false });
  });

  it('같은 키를 새로 받다 실패하면(값은 남아 있음) 그 값 + refreshFailed', () => {
    const data = list(2);
    expect(loadStateOf({ data, error: new Error('500'), isError: true })).toEqual({ kind: 'ready', data, refreshFailed: true });
  });

  it('새 키가 실패해 값이 사라졌어도 이전 값(kept)이 있으면 그 값 + refreshFailed', () => {
    const before = list(3);
    expect(loadStateOf({ data: undefined, error: new Error('500'), isError: true }, before)).toEqual({
      kind: 'ready',
      data: before,
      refreshFailed: true,
    });
  });

  it('받는 중에는 이전 값(kept)을 쓰지 않는다 — placeholder 가 이미 그 역할', () => {
    expect(loadStateOf({ data: undefined, error: null, isError: false }, list(1))).toEqual({ kind: 'loading' });
  });
});

describe('keepLastLoaded', () => {
  it('새로 받은 값을 scope 와 함께 기억하고, 바뀐 게 없으면 같은 참조를 돌려준다(렌더 중 setState 가 되풀이되지 않게)', () => {
    const a = list(2);
    const kept = keepLastLoaded(null, { data: a, isPlaceholderData: false }, 'toilet|');
    expect(kept).toEqual({ scope: 'toilet|', data: a });
    expect(keepLastLoaded(kept, { data: a, isPlaceholderData: false }, 'toilet|')).toBe(kept);
  });

  it('placeholder(이전 키의 값)·값 없음은 새로 받은 값이 아니라 그대로 둔다', () => {
    const kept: KeptLoad<ReturnType<typeof list>> = { scope: 'toilet|', data: list(2) };
    expect(keepLastLoaded(kept, { data: list(5), isPlaceholderData: true }, 'toilet|')).toBe(kept);
    expect(keepLastLoaded(kept, { data: undefined, isPlaceholderData: false }, 'toilet|')).toBe(kept);
  });

  it('새 값이 오면 바꾼다(같은 scope 의 다음 위치·다른 scope)', () => {
    const kept: KeptLoad<ReturnType<typeof list>> = { scope: 'toilet|', data: list(2) };
    const b = list(4);
    expect(keepLastLoaded(kept, { data: b, isPlaceholderData: false }, 'toilet|')).toEqual({ scope: 'toilet|', data: b });
    expect(keepLastLoaded(kept, { data: b, isPlaceholderData: false }, 'cctv|')).toEqual({ scope: 'cctv|', data: b });
  });
});

describe('keptDataFor', () => {
  it('scope 가 같을 때만 이전 값 — 탭·필터를 바꾼 뒤의 실패에 다른 목록을 보이지 않는다', () => {
    const kept: KeptLoad<ReturnType<typeof list>> = { scope: 'toilet|', data: list(2) };
    expect(keptDataFor(kept, 'toilet|')).toBe(kept.data);
    expect(keptDataFor(kept, 'cctv|')).toBeUndefined();
    expect(keptDataFor(null, 'toilet|')).toBeUndefined();
  });
});
