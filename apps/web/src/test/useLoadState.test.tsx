import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { useLoadState } from '@repo/shared';

// useLoadState(@repo/shared, 2026-12-27) — 일상지도·집값 주변 목록의 조회 상태. React Query 는 키가 바뀐 뒤(지도 이동)
// 새 키가 실패하면 placeholder(이전 키의 값)를 버리는데, 같은 scope(탭·필터·거래 유형) 안이면 옮기기 전 목록을 이어
// 보이고 refreshFailed 를 단다. scope 가 바뀐 뒤의 실패는 다른 목록을 보이지 않고 error.
// (shared 는 node 환경이라 훅 렌더가 필요한 이 테스트는 소비처인 web 에 둔다 — viewportQueryAbort.test 와 같은 이유.)

interface Nearby {
  at: number;
  items: string[];
}

const wrapper = ({ children }: { children: ReactNode }) => {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
};

// 주변 목록 훅과 같은 모양 — 위치·scope 가 키, 이전 값을 placeholder 로.
const setup = (fetchNearby: (at: number, scope: string) => Promise<Nearby>) =>
  renderHook(
    ({ at, scope }: { at: number; scope: string }) => {
      const q = useQuery({
        queryKey: ['nearby', scope, at],
        queryFn: () => fetchNearby(at, scope),
        placeholderData: (prev) => prev,
      });
      return useLoadState(q, scope);
    },
    { wrapper, initialProps: { at: 1, scope: 'toilet' } },
  );

describe('useLoadState', () => {
  it('지도를 옮겨 새로 받다 실패하면 옮기기 전 목록 + refreshFailed, 다시 시도가 성공하면 새 목록', async () => {
    let fail = false;
    const fetchNearby = vi.fn(async (at: number) => {
      if (fail) throw new Error('502');
      return { at, items: [`item@${at}`] };
    });
    const { result, rerender } = setup(fetchNearby);
    await waitFor(() => expect(result.current.state).toEqual({ kind: 'ready', data: { at: 1, items: ['item@1'] }, refreshFailed: false }));

    fail = true;
    rerender({ at: 2, scope: 'toilet' });
    await waitFor(() => expect(result.current.state).toMatchObject({ kind: 'ready', refreshFailed: true }));
    // React Query 는 새 키(at=2)의 값이 없지만, 옮기기 전(at=1) 목록을 이어 보인다.
    expect(result.current.state).toEqual({ kind: 'ready', data: { at: 1, items: ['item@1'] }, refreshFailed: true });

    fail = false;
    act(() => result.current.retry());
    await waitFor(() => expect(result.current.state).toEqual({ kind: 'ready', data: { at: 2, items: ['item@2'] }, refreshFailed: false }));
    expect(fetchNearby).toHaveBeenCalledTimes(3);
  });

  it('탭·필터(scope)를 바꾼 뒤의 실패는 다른 목록을 보이지 않고 error', async () => {
    const fetchNearby = vi.fn(async (at: number, scope: string) => {
      if (scope === 'cctv') throw new Error('500');
      return { at, items: [`${scope}@${at}`] };
    });
    const { result, rerender } = setup(fetchNearby);
    await waitFor(() => expect(result.current.state.kind).toBe('ready'));

    rerender({ at: 1, scope: 'cctv' });
    await waitFor(() => expect(result.current.state.kind).toBe('error'));
  });

  it('처음부터 실패하면 error(없음이 아님) → 다시 시도가 성공하면 목록, 0건도 ready', async () => {
    let fail = true;
    const fetchNearby = vi.fn(async (at: number) => {
      if (fail) throw new Error('503');
      return { at, items: [] };
    });
    const { result } = setup(fetchNearby);
    expect(result.current.state).toEqual({ kind: 'loading' });
    await waitFor(() => expect(result.current.state.kind).toBe('error'));

    fail = false;
    act(() => result.current.retry());
    await waitFor(() => expect(result.current.state).toEqual({ kind: 'ready', data: { at: 1, items: [] }, refreshFailed: false }));
  });
});
