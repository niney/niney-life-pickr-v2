import { Loader2, RotateCcw } from 'lucide-react';
import { RetryButton } from '~/components/restaurant/RetryButton';
import { cn } from '~/lib/utils';

// 조회 실패 표시 두 가지(2026-12-27) — shared loadStateOf 의 상태에 맞춘다. 지도 키 관문(MapKeyGate)과 일상지도·집값
// 주변 목록이 쓴다. 실패를 '없습니다'·'키 미설정'으로 보이지 않게 하는 것이 목적이라 문구에 '못했어요'를 넣는다.

/** 받은 값 없이 실패(error) — 안내 + '다시 시도'. */
export const LoadFailed = ({
  message,
  onRetry,
  retrying = false,
  className,
}: {
  message: string;
  onRetry: () => void;
  retrying?: boolean;
  className?: string;
}) => (
  <div className={cn('flex flex-col items-center justify-center gap-2 px-4 py-8 text-center text-sm text-muted-foreground', className)}>
    <p>{message}</p>
    <RetryButton onRetry={onRetry} retrying={retrying} />
  </div>
);

/** 이전 값은 그대로 두고 새로 받기만 실패(ready + refreshFailed) — 작은 '새로 받지 못했어요 · 다시 시도'. 누르면 다시 받는다. */
export const RefreshFailedNotice = ({
  onRetry,
  retrying = false,
  className,
}: {
  onRetry: () => void;
  retrying?: boolean;
  className?: string;
}) => (
  <button
    type="button"
    onClick={onRetry}
    disabled={retrying}
    className={cn(
      'inline-flex items-center gap-1 rounded-full border border-destructive/30 bg-background/95 px-2.5 py-1 text-[11px] font-medium text-destructive transition-colors hover:bg-destructive/10 disabled:opacity-70',
      className,
    )}
  >
    {retrying ? <Loader2 className="size-3 animate-spin" aria-hidden /> : <RotateCcw className="size-3" aria-hidden />}
    새로 받지 못했어요 · 다시 시도
  </button>
);
