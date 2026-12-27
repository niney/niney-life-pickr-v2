import { Component, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Salad } from 'lucide-react';
import { cn } from '~/lib/utils';

// 홈 '오늘' 카드의 줄 부품(2026-12-27) — 첫 로드의 HomeToday 와 늦게 받는 식단 칸(HomeMealRow)이 같이 쓴다.
// 줄 = 왼쪽 머리(아이콘+이름) · 내용 · 오른쪽 '… ›' 링크. 좁으면 링크가 다음 줄 오른쪽으로 내려간다.

export const TodayRow = ({ children, className }: { children: ReactNode; className?: string }) => (
  <div className={cn('flex flex-wrap items-center gap-x-3 gap-y-1.5 px-4 py-3 text-sm', className)}>{children}</div>
);

export const TodayRowLinks = ({ children }: { children: ReactNode }) => (
  <span className="ml-auto flex shrink-0 items-center gap-3">{children}</span>
);

/** '날씨 ›' — 읽는 이름은 '날씨'(› 는 읽지 않는다). */
export const TodayRowLink = ({ to, children }: { to: string; children: ReactNode }) => (
  <Link
    to={to}
    className="whitespace-nowrap font-medium text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
  >
    {children}
    <span aria-hidden> ›</span>
  </Link>
);

/** 식단 칸의 머리 — 칸을 받는 동안(Suspense)과 그린 뒤가 같은 모양이게 여기 둔다. */
export const TodayMealHead = () => (
  <span className="flex shrink-0 items-center gap-1.5 font-semibold">
    <Salad aria-hidden className="size-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
    오늘 식단
  </span>
);

/**
 * 늦게 받는 칸(대중교통·식단)이 조각을 못 받거나 그리다 던지면 그 칸만 빠진다 — 홈 전체가 화면 오류로 바뀌지 않게.
 * 조각을 못 받았을 때의 한 번 새로고침은 main.tsx 의 vite:preloadError 처리가 그대로 한다(components/chunkReload).
 */
export class TodayRowBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }

  override render(): ReactNode {
    return this.state.failed ? null : this.props.children;
  }
}
