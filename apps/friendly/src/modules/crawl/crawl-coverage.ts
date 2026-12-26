// 업데이트 크롤의 '아는 리뷰에서 멈추기'를 믿어도 되는지 — 이 가게의 지난 크롤 기록(OperationRun, 최근 것부터)으로 판단한다.
//
// 업데이트(mode update)는 첫 리뷰 쪽이 전부 이미 있는 리뷰면 멈춘다(어댑터의 known_boundary). 그런데 지난 크롤이 중간에
// 끊겼으면(서버 재시작 server_restart·실패·취소, 또는 리뷰를 끝까지 못 받은 부분 완료) 저장된 리뷰 아래에 빈 구간이 남아,
// 업데이트는 첫 쪽만 보고 '완료'로 끝나 그 구간을 영영 채우지 않았다(2026-09-26 운영 감각 카페: 2,136건 중 40건에서 멈춤).
// 배포할 때마다 서버가 다시 켜지므로 같은 일이 되풀이될 수 있다. 빈 구간이 있을 수 있으면 이번 업데이트는 아는 리뷰에서
// 멈추지 않고 끝까지 받는다 — 저장은 이미 있는 리뷰를 건너뛰므로(persistReviewBatch) 빈 구간만 채워진다.

export interface CrawlRunOutcome {
  status: string;
  errorCode: string | null;
  meta: unknown;
}

// 리뷰를 끝까지 받은 것으로 치는 멈춤 이유 — 마지막 쪽까지(no_more), 쪽 수 상한(max_pages — 큰 가게도 업데이트가 상한까지
// 다시 돌지 않게 끝까지로 본다), 쪽 넘기기를 끈 설정(disabled).
const COVERED = new Set(['no_more', 'max_pages', 'disabled']);

const visitorStopReason = (meta: unknown): string | null => {
  if (!meta || typeof meta !== 'object') return null;
  const pagination = (meta as { visitorPagination?: unknown }).visitorPagination;
  if (!pagination || typeof pagination !== 'object') return null;
  const reason = (pagination as { reason?: unknown }).reason;
  return typeof reason === 'string' ? reason : null;
};

/** 빈 구간이 있을 수 있으면 그 까닭(작업 로그용 한 줄), 없거나 알 수 없으면 null. runs 는 끝난 기록만, 최근 것부터. */
export const crawlCoverageGap = (runs: readonly CrawlRunOutcome[]): string | null => {
  for (const run of runs) {
    if (run.status === 'failed') return `지난 수집이 실패(${run.errorCode ?? '이유 모름'})`;
    if (run.status === 'cancelled') return '지난 수집이 취소됨';
    if (run.status !== 'done') continue;
    const reason = visitorStopReason(run.meta);
    // 멈춤 이유를 남기기 전의 기록 — 지금까지처럼 믿는다.
    if (reason === null) return null;
    // 아는 리뷰에서 멈춘 업데이트는 그 아래를 보지 않았다 — 더 앞의 수집을 본다.
    if (reason === 'known_boundary') continue;
    if (COVERED.has(reason)) return null;
    return `지난 수집이 리뷰를 끝까지 받지 못함(${reason})`;
  }
  return null;
};
