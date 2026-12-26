// 느린 SQL 문장 기록 — Prisma query 이벤트의 duration 은 SQLite 잠금 대기까지 담는다(실측: 쓰기 잠금을 2.5초 쥔
// 트랜잭션 뒤의 UPDATE 가 2,404ms). 그래서 이 시간을 넘긴 문장을 남기면 쓰기 잠금을 기다린 쪽(busy_timeout 30초에 닿은
// 쓰기)과 혼자 오래 걸린 쓰기(쥔 쪽 후보)가 기록에 보인다. 2026-12 충전기 상태 폴링이 하루 2~6번 :x0:30 에
// 'database is locked' 로 실패했는데, 그 순간 요청·기록된 작업이 없어 쥔 쪽을 못 찾았다. 값(params)은 남기지 않는다.
export const SLOW_QUERY_MS = 2_000;
const SLOW_QUERY_SQL_CHARS = 200;

export const slowQueryLog = (e: { duration: number; query: string }): { ms: number; sql: string } | null =>
  e.duration >= SLOW_QUERY_MS
    ? { ms: e.duration, sql: e.query.replace(/\s+/g, ' ').trim().slice(0, SLOW_QUERY_SQL_CHARS) }
    : null;

// 느린 트랜잭션 기록 — 위 문장 기록은 짧은 문장 여러 개로 쓰기 잠금을 오래 쥐는 트랜잭션을 못 잡는다(문장마다는 빠르다).
// prisma.$transaction 을 감싸 처음부터 끝까지 이 시간을 넘긴 것을 부른 곳과 함께 남긴다(2026-12-26 검토). 시간에는 잠금을
// 기다린 것도 들어 있어 쥔 쪽·기다린 쪽이 함께 남는다 — 시각(끝난 시각 − ms = 시작)으로 맞춰 본다.
export const SLOW_TRANSACTION_MS = 2_000;
const CALL_SITE_CHARS = 200;

export interface SlowTransactionLog {
  ms: number;
  kind: 'batch' | 'interactive';
  /** 배열로 묶은 트랜잭션의 문장 수. */
  statements?: number;
  ok: boolean;
  /** $transaction 을 부른 곳(스택 한 줄) — 운영 빌드도 이름을 줄이지 않아 함수 이름이 보인다. */
  site: string | null;
}

/** 감싼 함수 안에서 만든 스택 — 0줄 'Error', 1줄 감싼 함수, 2줄이 $transaction 을 부른 곳. */
export const transactionCallSite = (stack: string | undefined): string | null =>
  stack?.split('\n')[2]?.trim().replace(/^at /, '').slice(0, CALL_SITE_CHARS) || null;

type TransactionRunner = { $transaction: (...args: never[]) => Promise<unknown> };

export const watchTransactions = <T extends TransactionRunner>(
  client: T,
  onSlow: (log: SlowTransactionLog) => void,
  thresholdMs = SLOW_TRANSACTION_MS,
): void => {
  const original = client.$transaction as unknown as (...args: unknown[]) => Promise<unknown>;
  const watched = (...args: unknown[]): Promise<unknown> => {
    const started = Date.now();
    // 스택은 잡아만 두고 느릴 때만 글로 푼다(V8 은 .stack 을 처음 읽을 때 문자열을 만든다).
    const trace = new Error();
    const first = args[0];
    const result = original.apply(client, args);
    const settle = (ok: boolean): void => {
      const ms = Date.now() - started;
      if (ms < thresholdMs) return;
      onSlow({
        ms,
        kind: Array.isArray(first) ? 'batch' : 'interactive',
        ...(Array.isArray(first) ? { statements: first.length } : {}),
        ok,
        site: transactionCallSite(trace.stack),
      });
    };
    // 부른 쪽에는 원래 Promise 를 그대로 돌려준다(실패도 부른 쪽이 받는다 — 여기 then 은 시간만 잰다).
    result.then(
      () => settle(true),
      () => settle(false),
    );
    return result;
  };
  client.$transaction = watched as unknown as T['$transaction'];
};
