import { describe, expect, it } from 'vitest';
import { SLOW_QUERY_MS, slowQueryLog } from './slow-query.js';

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
