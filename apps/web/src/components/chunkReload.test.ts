import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  handleVitePreloadError,
  isChunkLoadError,
  reloadOnceForChunkError,
  resetChunkReloadState,
} from './chunkReload';

// 조각을 못 받았을 때 한 번만 새로고침 — 판정 문구, 60초 안 되풀이 막기, vite:preloadError 처리(새로고침할 때만 삼킨다).
// jsdom 의 location.reload 는 바꿀 수 없어(spyOn 불가) location 을 통째로 가짜로 둔다.

const RELOAD_AT_KEY = 'lp:chunk-reload-at';

const stubReload = () => {
  const reload = vi.fn();
  vi.stubGlobal('location', { ...window.location, reload });
  return reload;
};

beforeEach(() => {
  window.sessionStorage.clear();
  resetChunkReloadState();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('isChunkLoadError', () => {
  it.each([
    ['크롬', new TypeError('Failed to fetch dynamically imported module: https://ninelife.kr/assets/BusPage-Ab12.js')],
    ['사파리', new TypeError('Importing a module script failed.')],
    ['파이어폭스', new TypeError('error loading dynamically imported module: https://ninelife.kr/assets/x.js')],
    ['Vite CSS 미리 받기', new Error('Unable to preload CSS for /assets/SeaPage-Cd34.css')],
  ])('%s 문구는 조각 오류', (_, error) => {
    expect(isChunkLoadError(error)).toBe(true);
  });

  it('name 이 ChunkLoadError 면 조각 오류', () => {
    const error = new Error('Loading chunk 12 failed.');
    error.name = 'ChunkLoadError';
    expect(isChunkLoadError(error)).toBe(true);
  });

  it('그 밖의 오류·오류가 아닌 값은 아니다', () => {
    expect(isChunkLoadError(new TypeError("Cannot read properties of undefined (reading 'map')"))).toBe(false);
    expect(isChunkLoadError(new Error('Load failed'))).toBe(false);
    expect(isChunkLoadError('Failed to fetch dynamically imported module')).toBe(false);
    expect(isChunkLoadError(null)).toBe(false);
    expect(isChunkLoadError(undefined)).toBe(false);
  });
});

describe('reloadOnceForChunkError', () => {
  it('처음이면 새로고침하고 시각을 남긴다 — 같은 문서에서 또 부르면 겹쳐 걸지 않는다', () => {
    const reload = stubReload();
    const before = Date.now();
    expect(reloadOnceForChunkError()).toBe('reloading');
    expect(reload).toHaveBeenCalledTimes(1);
    expect(Number(window.sessionStorage.getItem(RELOAD_AT_KEY))).toBeGreaterThanOrEqual(before);

    expect(reloadOnceForChunkError()).toBe('already-reloading');
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('새로고침 뒤(새 문서) 60초 안에 또 나면 하지 않는다 — 60초가 지났으면 다시 한 번', () => {
    const reload = stubReload();
    window.sessionStorage.setItem(RELOAD_AT_KEY, String(Date.now() - 10_000));
    expect(reloadOnceForChunkError()).toBe('gave-up');
    expect(reload).not.toHaveBeenCalled();

    window.sessionStorage.setItem(RELOAD_AT_KEY, String(Date.now() - 61_000));
    expect(reloadOnceForChunkError()).toBe('reloading');
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('시각을 남길 저장소를 못 쓰면 자동으로는 새로고침하지 않는다(끝없는 새로고침 방지)', () => {
    const reload = stubReload();
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('SecurityError');
    });
    expect(reloadOnceForChunkError()).toBe('gave-up');
    expect(reload).not.toHaveBeenCalled();
  });
});

describe('vite:preloadError', () => {
  const fire = () => {
    const event = new Event('vite:preloadError', { cancelable: true });
    handleVitePreloadError(event);
    return event.defaultPrevented;
  };

  it('새로고침을 걸 때만 오류를 삼킨다(preventDefault) — 이미 걸었거나 60초 안 재실패면 흘려 화면 경계가 받게', () => {
    const reload = stubReload();
    expect(fire()).toBe(true);
    expect(reload).toHaveBeenCalledTimes(1);

    // 같은 문서에서 뒤따르는 실패(조각 본체 등) — 새로고침이 이미 걸려 있다.
    expect(fire()).toBe(false);
    expect(reload).toHaveBeenCalledTimes(1);

    // 새로고침한 새 문서에서 60초 안에 또 — 되풀이하지 않는다.
    resetChunkReloadState();
    expect(fire()).toBe(false);
    expect(reload).toHaveBeenCalledTimes(1);
  });
});
