import { describe, expect, it } from 'vitest';
import { SLOW_QUERY_MS, slowQueryLog, transactionCallSite, watchTransactions, type SlowTransactionLog } from './slow-query.js';

describe('slowQueryLog', () => {
  it('상한 미만은 남기지 않고, 넘으면 시간과 한 줄로 접은 SQL(200자)만 — 값은 없다', () => {
    expect(slowQueryLog({ duration: SLOW_QUERY_MS - 1, query: 'SELECT 1' })).toBeNull();
    const long = `UPDATE "ev_chargers"\n  SET "stat" = v.column3\n  FROM (VALUES ${'(?, ?), '.repeat(100)})`;
    const out = slowQueryLog({ duration: 30_004, query: long });
    expect(out?.ms).toBe(30_004);
    expect(out?.sql.startsWith('UPDATE "ev_chargers" SET "stat" = v.column3 FROM (VALUES')).toBe(true);
    expect(out?.sql).toHaveLength(200);
    expect(out?.sql).not.toContain('\n');
  });
});

describe('watchTransactions', () => {
  const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
  // Prisma 클라이언트 대신 — 걸리는 시간·실패를 정하고, this 로 부른 횟수를 센다(감싼 뒤에도 this 가 클라이언트인지).
  const fakeClient = (ms: number, fail = false) => ({
    calls: 0,
    async $transaction(this: { calls: number }, arg: unknown): Promise<unknown> {
      this.calls += 1;
      await sleep(ms);
      if (fail) throw new Error('database is locked');
      return Array.isArray(arg) ? arg.map(() => 1) : 'done';
    },
  });

  it('빠른 트랜잭션은 남기지 않고 결과를 그대로 돌려준다', async () => {
    const client = fakeClient(0);
    const logs: SlowTransactionLog[] = [];
    watchTransactions(client, (log) => logs.push(log), 50);
    await expect(client.$transaction(['a', 'b'])).resolves.toEqual([1, 1]);
    await sleep(0);
    expect(client.calls).toBe(1);
    expect(logs).toEqual([]);
  });

  it('오래 걸린 배열 트랜잭션은 시간·문장 수·부른 곳을 남긴다', async () => {
    const client = fakeClient(40);
    const logs: SlowTransactionLog[] = [];
    watchTransactions(client, (log) => logs.push(log), 20);
    await client.$transaction(['a', 'b', 'c']);
    await sleep(0);
    expect(logs).toHaveLength(1);
    expect(logs[0]).toMatchObject({ kind: 'batch', statements: 3, ok: true });
    expect(logs[0]!.ms).toBeGreaterThanOrEqual(20);
    // 부른 곳 — 이 시험 파일의 줄(감싼 함수 자신이 아니라).
    expect(logs[0]!.site).toContain('slow-query.test.ts');
  });

  it('실패한 트랜잭션도 남기고, 실패는 부른 쪽이 그대로 받는다', async () => {
    const client = fakeClient(40, true);
    const logs: SlowTransactionLog[] = [];
    watchTransactions(client, (log) => logs.push(log), 20);
    await expect(client.$transaction(async () => 'body')).rejects.toThrow('database is locked');
    await sleep(0);
    expect(logs).toHaveLength(1);
    expect(logs[0]).toMatchObject({ kind: 'interactive', ok: false });
    expect(logs[0]).not.toHaveProperty('statements');
  });

  it('스택 2줄째(부른 곳)만 뽑는다', () => {
    const stack = ['Error', '    at watched (/app/dist/index.js:10:5)', '    at EvStatusPoller.pollOnce (/app/dist/index.js:99:7)'].join('\n');
    expect(transactionCallSite(stack)).toBe('EvStatusPoller.pollOnce (/app/dist/index.js:99:7)');
    expect(transactionCallSite('Error')).toBeNull();
    expect(transactionCallSite(undefined)).toBeNull();
  });
});
