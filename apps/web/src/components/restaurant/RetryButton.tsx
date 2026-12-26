import { Loader2, RotateCcw } from 'lucide-react';
import { Button } from '~/components/ui/button';

// 조회 실패 안내 옆의 '다시 시도' — 맛집 목록·상세·랭킹·분석·질문 탭이 실패 문구만 남기고 막다른 화면이 되지 않게
// 같은 모양으로 둔다(대기정보 화면의 실패 안내와 같은 단추). 다시 받는 동안은 눌리지 않는다.
export const RetryButton = ({
  onRetry,
  retrying = false,
}: {
  onRetry(): void;
  retrying?: boolean;
}) => (
  <Button
    type="button"
    variant="outline"
    size="sm"
    className="gap-1"
    disabled={retrying}
    onClick={onRetry}
  >
    {retrying ? <Loader2 className="size-3.5 animate-spin" /> : <RotateCcw className="size-3.5" />}
    다시 시도
  </Button>
);
