import { describe, expect, it } from 'vitest';
import { KeyedLock } from './keyed-lock.js';

const tick = (ms = 5): Promise<void> => new Promise((r) => setTimeout(r, ms));

describe('KeyedLock', () => {
  it('같은 키는 차례로, 다른 키는 기다리지 않는다 — 끝나면 줄을 비운다', async () => {
    const lock = new KeyedLock();
    const log: string[] = [];
    const task = (name: string, ms: number) => async () => {
      log.push(`${name} 시작`);
      await tick(ms);
      log.push(`${name} 끝`);
      return name;
    };
    const results = await Promise.all([
      lock.run('a', task('a1', 30)),
      lock.run('a', task('a2', 1)),
      lock.run('b', task('b1', 1)),
    ]);
    expect(results).toEqual(['a1', 'a2', 'b1']);
    expect(log.indexOf('a1 끝')).toBeLessThan(log.indexOf('a2 시작'));
    expect(log.indexOf('b1 끝')).toBeLessThan(log.indexOf('a1 끝'));
    expect(lock.size).toBe(0);
  });

  it('앞 일이 실패해도 다음 일은 돌고, 실패는 부른 쪽으로 간다', async () => {
    const lock = new KeyedLock();
    const failed = lock.run('a', async () => {
      throw new Error('x');
    });
    const next = lock.run('a', async () => 'ok');
    await expect(failed).rejects.toThrow('x');
    await expect(next).resolves.toBe('ok');
  });
});
