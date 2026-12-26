import { Loader2, MapPin } from 'lucide-react';
import { useAuthStore, type MapConfigControl } from '@repo/shared';
import { RetryButton } from '~/components/restaurant/RetryButton';
import { cn } from '~/lib/utils';
import { RefreshFailedNotice } from './LoadFeedback';

// 지도 키 관문(2026-12-27) — 대기·등산·집값·일상지도·주차·바다 지도가 키를 받기 전·못 받았을 때 같은 안내를 쓴다. 전엔
// 화면마다 복사한 블록이 404 가 아닌 실패(배포 재시작 등)까지 '지도 키(vworld)가 설정되지 않아…'로 보였다. 판정은 shared
// useMapConfigState(mapConfigStateOf):
//   - 받는 중: '지도를 불러오는 중…'
//   - 키 미등록(404): '지도를 준비 중이에요' — 어드민 등록 안내는 관리자 계정에게만 덧붙인다(로그인 사용자의 role).
//   - 네트워크·서버 오류(자동 재시도 1회 뒤): '지도를 불러오지 못했어요' + 다시 시도
//   - 받음: children(키, 알림) — 알림은 받아 둔 키는 그대로 쓰고 새로 받기만 실패했을 때의 '새로 받지 못했어요 · 다시 시도'
//     (그 밖엔 null). 화면이 자기 지도 틀(relative) 안에 둔다 — 지도 왼쪽 위.

interface Props {
  map: MapConfigControl;
  /** 안내가 들어갈 틀 — 화면마다 지도 자리 모양이 다르다(점선 테두리 칸·옅은 바탕 전체 칸). */
  className?: string;
  children: (apiKey: string, notice: React.ReactNode) => React.ReactNode;
}

export const MapKeyGate = ({ map, className, children }: Props) => {
  const isAdmin = useAuthStore((s) => s.user?.role === 'ADMIN');
  const { state } = map;
  if (state.kind === 'ready') {
    const notice = state.refreshFailed ? (
      <RefreshFailedNotice onRetry={map.retry} retrying={map.retrying} className="absolute left-3 top-3 z-10 shadow-md" />
    ) : null;
    return <>{children(state.apiKey, notice)}</>;
  }
  return (
    <div
      role="status"
      data-testid="map-key-gate"
      data-state={state.kind}
      className={cn('flex flex-col items-center justify-center gap-2 px-4 text-center text-sm text-muted-foreground', className)}
    >
      {state.kind === 'loading' ? (
        <span className="inline-flex items-center gap-2">
          <Loader2 className="size-4 animate-spin" aria-hidden /> 지도를 불러오는 중…
        </span>
      ) : state.kind === 'missing' ? (
        <>
          <MapPin className="size-5 opacity-50" aria-hidden />
          <p>지도를 준비 중이에요.</p>
          {isAdmin && (
            <p className="text-xs">관리자 안내: 지도 키(vworld)가 등록되지 않았어요. 어드민 &gt; 설정 &gt; 지도에서 키를 등록하세요.</p>
          )}
        </>
      ) : (
        <>
          <p>지도를 불러오지 못했어요.</p>
          <RetryButton onRetry={map.retry} retrying={map.retrying} />
        </>
      )}
    </div>
  );
};
