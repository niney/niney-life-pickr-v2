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
