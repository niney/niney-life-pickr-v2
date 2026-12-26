import type { PrismaClient } from '@prisma/client';
import { describe, expect, it, vi } from 'vitest';
import { EvStatusPoller, mergeEvStatusRows, type EvStatusRow } from './ev-status.service.js';

const row = (statId: string, chgerId: string, stat: number, statUpdDt: string | null): EvStatusRow => ({
  statId,
  chgerId,
  stat,
  statUpdDt,
  lastTedt: null,
  nowTsdt: null,
});

describe('mergeEvStatusRows', () => {
  it('같은 충전기는 상태 갱신일시가 늦은 쪽(같으면 이번 회차), 다른 충전기는 모두 남긴다', () => {
    const older = [row('A', '01', 3, '20261226003000'), row('B', '01', 2, '20261226003000')];
    const newer = [row('A', '01', 2, '20261226004000'), row('B', '01', 9, '20261226002000'), row('C', '01', 3, null)];
    const merged = mergeEvStatusRows(older, newer);
    const by = new Map(merged.map((r) => [`${r.statId}|${r.chgerId}`, r.stat]));
    expect(by).toEqual(
      new Map([
        ['A|01', 2], // 이번 회차가 더 늦다
        ['B|01', 2], // 지난 회차가 더 늦다 — 늦게 온 옛 상태로 덮지 않는다
        ['C|01', 3],
      ]),
    );
    expect(mergeEvStatusRows([row('A', '01', 3, 'x')], [row('A', '01', 2, 'x')])[0]!.stat).toBe(2);
  });

  it('상한을 넘으면 갱신일시가 늦은 것부터 남긴다', () => {
    const older = [row('A', '01', 2, '20261226000000'), row('B', '01', 2, '20261226010000')];
    const merged = mergeEvStatusRows(older, [row('C', '01', 2, '20261226020000')], 2);
    expect(merged.map((r) => r.statId).sort()).toEqual(['B', 'C']);
  });
});

describe('EvStatusPoller — 쓰기 실패 이월', () => {
  const page = (items: Array<Record<string, string>>) => async (): Promise<Response> =>
    new Response(JSON.stringify({ resultCode: '00', totalCount: items.length, items: { item: items } }));

  it('쓰기에서 실패한 회차의 변경을 다음 회차에 합쳐 다시 쓰고, 실패 기록에 단계·문장·대기 시간을 남긴다', async () => {
    const locked = Object.assign(new Error('Raw query failed. Code: `5`. Message: `database is locked`'), {
      code: 'P2010',
      meta: { code: '5', message: 'database is locked' },
    });
    const executeRaw = vi.fn().mockRejectedValueOnce(locked).mockResolvedValue(1);
    const prisma = { evStation: { count: async () => 3 }, $executeRaw: executeRaw } as unknown as PrismaClient;
    const log = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
    let fetchImpl = page([{ statId: 'ME1', chgerId: '01', stat: '3', statUpdDt: '20261226003000' }]);
    const poller = new EvStatusPoller({
      prisma,
      log,
      cron: '',
      serviceKey: 'k',
      fetchImpl: (...args) => fetchImpl(...(args as [])),
      now: () => new Date('2026-12-26T00:30:00+09:00'),
    });

    expect(await poller.pollOnce()).toBeNull();
    expect(log.warn).toHaveBeenCalledTimes(1);
    const [fields, msg] = log.warn.mock.calls[0]!;
    expect(msg).toBe('[parking] 충전기 상태 폴링 실패');
    expect(fields).toMatchObject({ phase: 'write', code: 'P2010', step: 1, steps: 2, rows: 1, carried: 0, carryNext: 1 });
    expect(typeof fields.stepMs).toBe('number');

    // 다음 회차에는 ME1 이 다시 오지 않는다(period=10) — 이월분과 합쳐 둘 다 쓴다.
    fetchImpl = page([{ statId: 'ME2', chgerId: '01', stat: '2', statUpdDt: '20261226004000' }]);
    expect(await poller.pollOnce()).toEqual({ rows: 2, stations: 2 });
    expect(log.info).toHaveBeenCalledWith(
      { carried: 1, rows: 2, stations: 2 },
      '[parking] 충전기 상태 — 지난 회차에 못 쓴 변경을 함께 반영',
    );

    // 반영한 뒤에는 이월분이 비워진다.
    fetchImpl = page([]);
    expect(await poller.pollOnce()).toEqual({ rows: 0, stations: 0 });
  });

  it('받기에서 실패하면 지난 이월분을 그대로 둔다', async () => {
    const executeRaw = vi
      .fn()
      .mockRejectedValueOnce(Object.assign(new Error('locked'), { code: 'P2010' }))
      .mockResolvedValue(1);
    const prisma = { evStation: { count: async () => 3 }, $executeRaw: executeRaw } as unknown as PrismaClient;
    const log = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
    let fail = false;
    const ok = page([{ statId: 'ME1', chgerId: '01', stat: '3', statUpdDt: '20261226003000' }]);
    const poller = new EvStatusPoller({
      prisma,
      log,
      cron: '',
      serviceKey: 'k',
      fetchImpl: async () => {
        if (fail) throw new Error('network down');
        return ok();
      },
    });
    expect(await poller.pollOnce()).toBeNull(); // 쓰기 실패 → ME1 이월
    fail = true;
    expect(await poller.pollOnce()).toBeNull(); // 받기 실패 — 이월분 유지
    expect(log.warn.mock.calls[1]![0]).toMatchObject({ phase: 'fetch', carried: 1, carryNext: 1 });
    fail = false;
    expect(await poller.pollOnce()).toEqual({ rows: 1, stations: 1 });
  });
});
