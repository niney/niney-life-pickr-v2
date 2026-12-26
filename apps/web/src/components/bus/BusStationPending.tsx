import { Loader2 } from 'lucide-react';
import { Button } from '~/components/ui/button';

// 선택한 정류장(stId)을 아직 그리지 못한 자리 — 데스크톱 좌패널·모바일 상세 시트 공용(2026-12-27).
//   loading  = 검색·주변 결과를 기다리거나, 결과·즐겨찾기에 없어 서버 정류소 자료에서 되살리는 중
//   notFound = 서버 자료에도 없는 stId(없어진 정류장·잘못된 링크) — 기다려도 안 나온다
//   error    = 되살리는 조회가 실패(네트워크 등) — 다시 시도할 수 있다
// 예전엔 다른 기기에서 연 /bus?stId= 나 즐겨찾기 별을 끈 정류장이 모바일에서 '불러오는 중…'에 멈추고 데스크톱에서는
// 패널이 사라졌다(되살릴 길이 없었다).
export type BusStationPendingState = 'loading' | 'notFound' | 'error';

export const BusStationPending = ({
  state,
  onBack,
  onRetry,
}: {
  state: BusStationPendingState;
  onBack(): void;
  onRetry?(): void;
}) => (
  <div className="flex flex-col items-start gap-2 px-4 py-6 text-sm text-muted-foreground" data-testid="bus-station-pending">
    {state === 'loading' ? (
      <span className="inline-flex items-center gap-2" role="status">
        <Loader2 className="size-4 animate-spin" aria-hidden /> 정류장 정보를 불러오는 중…
      </span>
    ) : state === 'notFound' ? (
      <p role="status">이 정류장 정보를 찾지 못했어요. 없어졌거나 바뀐 정류장일 수 있어요 — 목록에서 다시 찾아 주세요.</p>
    ) : (
      <p role="status">정류장 정보를 불러오지 못했어요.</p>
    )}
    <div className="flex items-center gap-3">
      {state === 'error' && onRetry && (
        <Button type="button" variant="outline" size="sm" onClick={onRetry}>
          재시도
        </Button>
      )}
      <button type="button" onClick={onBack} className="text-xs underline underline-offset-2">
        ← 목록
      </button>
    </div>
  </div>
);
