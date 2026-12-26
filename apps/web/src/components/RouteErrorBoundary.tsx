import { Component, type ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { AlertTriangle, Home, Loader2, RefreshCw, RotateCcw } from 'lucide-react';
import { Button } from '~/components/ui/button';
import { cn } from '~/lib/utils';
import { isChunkLoadError, isChunkReloadPending, reloadOnceForChunkError } from './chunkReload';

// 화면 오류 경계(2026-12-27) — 예전엔 사주 3D 무대(SajuPage 의 StageErrorBoundary) 말고는 경계가 없어, 화면 하나가 던지거나
// 배포 뒤 옛 조각을 못 받으면 사이트 전체가 흰 화면이 됐다. 두 겹으로 둔다:
//   - 'page'  : PublicLayout 의 화면 자리. 상단바·메뉴는 남는다.
//   - 'screen': App 의 라우트 전체. 공유 정산·투표·로그인·정산 입력처럼 레이아웃 밖 화면과 레이아웃 자체까지.
// 보여 주는 것:
//   - 조각을 못 받은 오류(chunkReload) → 한 번만 자동 새로고침('받는 중'). 60초 안에 또 나면 '새 버전을 받지 못했어요' + 새로고침.
//   - 그 밖의 오류 → '문제가 생겨 이 화면을 그리지 못했어요' + 다시 시도(경계 초기화) + 홈으로.
// 오류 화면을 띄운 채 다른 주소로 가면(상단바 메뉴·뒤로 가기·홈으로) 오류를 걷고 새 화면을 그린다. 주소를 경계의 key 로 주지
// 않는 이유: 같은 화면 안에서 주소만 바뀌는 곳(맛집 목록 → 상세 /restaurants-v2/:placeId, 사주(G) 기록 목록 → 상세)까지 화면이
// 통째로 다시 마운트돼 지도·목록이 처음으로 돌아간다. 그래서 오류 상태일 때만 주소 변화로 푼다(react-error-boundary 의 resetKeys).

type Variant = 'page' | 'screen';
type View = 'reloading' | 'stale' | 'broken';

interface BoundaryProps {
  resetKey: string;
  variant: Variant;
  children: ReactNode;
}

interface BoundaryState {
  view: View | null;
}

class ErrorBoundary extends Component<BoundaryProps, BoundaryState> {
  override state: BoundaryState = { view: null };

  static getDerivedStateFromError(error: unknown): BoundaryState {
    // 조각 오류면 새로고침할지는 componentDidCatch 가 정한다 — 그 전까지는 '받는 중'. 이미 새로고침을 걸어 둔 문서면 어떤 오류든
    // 곧 페이지가 바뀌므로 '받는 중'(Vite 가 삼킨 조각 오류 뒤에 따라오는 '모듈이 비었다' 오류 등).
    return { view: isChunkLoadError(error) || isChunkReloadPending() ? 'reloading' : 'broken' };
  }

  override componentDidCatch(error: unknown): void {
    if (isChunkReloadPending() || !isChunkLoadError(error)) return;
    if (reloadOnceForChunkError() === 'gave-up') this.setState({ view: 'stale' });
  }

  override componentDidUpdate(prevProps: BoundaryProps, prevState: BoundaryState): void {
    // 오류 화면을 띄운 채 주소가 바뀌었으면 다시 그린다. 이번 갱신에서 막 잡힌 오류(prevState.view === null)는 그대로 둔다 —
    // 고장 난 화면으로 가는 이동이 주소를 바꾼 것이라, 바로 풀면 같은 오류를 되풀이한다.
    if (prevState.view !== null && this.state.view !== null && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ view: null });
    }
  }

  private readonly retry = (): void => {
    this.setState({ view: null });
  };

  override render(): ReactNode {
    const { view } = this.state;
    if (view === null) return this.props.children;
    return <ErrorScreen view={view} variant={this.props.variant} onRetry={this.retry} />;
  }
}

const ErrorScreen = ({ view, variant, onRetry }: { view: View; variant: Variant; onRetry: () => void }) => {
  const Wrapper = variant === 'screen' ? 'main' : 'div';
  return (
    <Wrapper
      className={cn(
        'flex justify-center px-6 text-center',
        variant === 'screen' ? 'min-h-screen items-center' : 'py-16',
      )}
    >
      {view === 'reloading' ? (
        <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" aria-hidden />새 버전을 받는 중…
        </p>
      ) : (
        <div className="flex max-w-md flex-col items-center">
          <div className="mb-3 flex size-10 items-center justify-center rounded-full bg-[var(--tonal-amber-bg)] text-[var(--tonal-amber-fg)]">
            {view === 'stale' ? <RefreshCw className="size-5" aria-hidden /> : <AlertTriangle className="size-5" aria-hidden />}
          </div>
          <h1 className="text-base font-semibold">
            {view === 'stale' ? '새 버전을 받지 못했어요' : '문제가 생겨 이 화면을 그리지 못했어요'}
          </h1>
          <p className="mt-2 text-sm text-muted-foreground">
            {view === 'stale'
              ? '사이트가 막 바뀌었거나 연결이 불안정해 이 화면을 받지 못했어요. 잠시 뒤 새로고침해 주세요.'
              : '잠시 뒤 다시 시도해 주세요. 계속 같으면 홈에서 다시 들어와 주세요.'}
          </p>
          <div className="mt-5 flex gap-2">
            {view === 'stale' ? (
              <Button size="sm" onClick={() => window.location.reload()}>
                <RefreshCw />
                새로고침
              </Button>
            ) : (
              <>
                <Button size="sm" onClick={onRetry}>
                  <RotateCcw />
                  다시 시도
                </Button>
                <Button asChild variant="outline" size="sm">
                  <Link to="/">
                    <Home />
                    홈으로
                  </Link>
                </Button>
              </>
            )}
          </div>
        </div>
      )}
    </Wrapper>
  );
};

/** 라우트 화면을 감싸는 오류 경계 — 주소가 바뀌면 오류 화면을 걷는다(위 머리 주석). Router 안에서 쓴다. */
export const RouteErrorBoundary = ({ variant, children }: { variant: Variant; children: ReactNode }) => {
  const { key } = useLocation();
  return (
    <ErrorBoundary resetKey={key} variant={variant}>
      {children}
    </ErrorBoundary>
  );
};
