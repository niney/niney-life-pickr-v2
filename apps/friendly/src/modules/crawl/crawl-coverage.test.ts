import { describe, expect, it } from 'vitest';
import { crawlCoverageGap, type CrawlRunOutcome } from './crawl-coverage.js';

// 업데이트 크롤이 '아는 리뷰에서 멈추기'를 믿어도 되는지 — 지난 크롤 기록(최근 것부터)으로 판단한다(2026-12-26).
const done = (reason: string | null, mode = 'update'): CrawlRunOutcome => ({
  status: 'done',
  errorCode: null,
  meta: reason === null ? { mode } : { mode, visitorPagination: { reason, complete: reason !== 'max_pages' } },
});
const failed = (errorCode: string): CrawlRunOutcome => ({ status: 'failed', errorCode, meta: { mode: 'create' } });

describe('crawlCoverageGap', () => {
  it('지난 크롤이 끊긴 뒤의 업데이트가 아는 리뷰에서 멈췄어도 빈 구간으로 본다(운영 감각 카페 사례)', () => {
    expect(crawlCoverageGap([done('known_boundary'), failed('server_restart')])).toBe('지난 수집이 실패(server_restart)');
  });

  it('끝까지 받은 수집이 더 최근이면 믿는다 — 그 앞의 실패는 이미 메워졌다', () => {
    expect(crawlCoverageGap([done('known_boundary'), done('no_more', 'create'), failed('server_restart')])).toBeNull();
    expect(crawlCoverageGap([done('max_pages', 'recrawl')])).toBeNull();
  });

  it('취소·부분 완료(리뷰를 끝까지 못 받음)도 빈 구간으로 본다', () => {
    expect(crawlCoverageGap([{ status: 'cancelled', errorCode: 'cancelled', meta: null }])).toBe('지난 수집이 취소됨');
    expect(crawlCoverageGap([done('invalid_response', 'create')])).toBe('지난 수집이 리뷰를 끝까지 받지 못함(invalid_response)');
    expect(crawlCoverageGap([done('known_boundary'), done('click_failed')])).toBe(
      '지난 수집이 리뷰를 끝까지 받지 못함(click_failed)',
    );
  });

  it('기록이 없거나, 멈춤 이유를 남기기 전 기록이거나, 아는 리뷰에서 멈춘 업데이트뿐이면 지금처럼 믿는다', () => {
    expect(crawlCoverageGap([])).toBeNull();
    expect(crawlCoverageGap([done(null)])).toBeNull();
    expect(crawlCoverageGap([done('known_boundary'), done('known_boundary')])).toBeNull();
  });
});
