import { describe, expect, it } from 'vitest';
import { ApiError } from '../api/client.js';
import { mapConfigStateOf, mapPublicConfigQuery, shouldRetryMapPublicConfig } from './useSettingsMap.js';

// 지도 키 상태 판정(2026-12-27) — 404 만 '키 미등록'(준비 중)이고, 네트워크·서버 오류는 '불러오지 못했어요'(다시 시도)다.
// 전엔 화면들이 `keyMissing || !apiKey` 라 배포 재시작 같은 실패도 '키가 설정되지 않아…'로 보였다.

const config = (apiKey: string) => ({ provider: 'vworld' as const, apiKey });
const notFound = new ApiError(404, 'Not Found', '지도 키 없음');
const serverError = new ApiError(500, 'Internal Server Error', 'boom');

describe('mapConfigStateOf', () => {
  it('받는 중이면 loading', () => {
    expect(mapConfigStateOf({ data: undefined, error: null, isError: false })).toEqual({ kind: 'loading' });
  });

  it('404 는 missing(키 미등록)', () => {
    expect(mapConfigStateOf({ data: undefined, error: notFound, isError: true })).toEqual({ kind: 'missing' });
  });

  it('500·네트워크 오류는 error — 키 미등록으로 보이지 않는다', () => {
    expect(mapConfigStateOf({ data: undefined, error: serverError, isError: true })).toEqual({ kind: 'error' });
    expect(mapConfigStateOf({ data: undefined, error: new TypeError('Failed to fetch'), isError: true })).toEqual({ kind: 'error' });
  });

  it('키가 오면 ready', () => {
    expect(mapConfigStateOf({ data: config('k1'), error: null, isError: false })).toEqual({ kind: 'ready', apiKey: 'k1', refreshFailed: false });
  });

  it('200 인데 키가 비었으면 미등록과 같다', () => {
    expect(mapConfigStateOf({ data: config(''), error: null, isError: false })).toEqual({ kind: 'missing' });
  });

  it('받아 둔 키가 있는데 새로 받기만 실패하면 그 키 + refreshFailed', () => {
    expect(mapConfigStateOf({ data: config('k1'), error: serverError, isError: true })).toEqual({
      kind: 'ready',
      apiKey: 'k1',
      refreshFailed: true,
    });
  });
});

describe('shouldRetryMapPublicConfig', () => {
  it('네트워크·서버 오류는 한 번만 다시 묻는다', () => {
    expect(shouldRetryMapPublicConfig(0, serverError)).toBe(true);
    expect(shouldRetryMapPublicConfig(0, new TypeError('Failed to fetch'))).toBe(true);
    expect(shouldRetryMapPublicConfig(1, serverError)).toBe(false);
  });

  it('404(키 미등록) 등 4xx 는 다시 묻지 않는다', () => {
    expect(shouldRetryMapPublicConfig(0, notFound)).toBe(false);
    expect(shouldRetryMapPublicConfig(0, new ApiError(403, 'Forbidden', 'no'))).toBe(false);
  });

  it('조회 설정이 이 규칙을 쓴다(화면·첫 진입 미리 받기 공용)', () => {
    expect(mapPublicConfigQuery().retry).toBe(shouldRetryMapPublicConfig);
  });
});
