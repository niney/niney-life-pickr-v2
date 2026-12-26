import { useState } from 'react';
import { keepLastLoaded, keptDataFor, loadStateOf, type KeptLoad, type LoadState } from '../query/loadState.js';

// 조회 → 화면 상태(query/loadState) + 다시 시도(2026-12-27). 일상지도·집값 주변 목록이 쓴다 — 실패를 '없습니다'로
// 보이지 않고, 지도를 옮겨 새로 받다 실패하면 옮기기 전 목록을 그대로 둔 채 '새로 받지 못했어요'를 붙인다.

/** useLoadState 가 보는 조회 결과 — React Query UseQueryResult 의 일부. */
export interface LoadQuery<T> {
  data: T | undefined;
  error: unknown;
  isError: boolean;
  isPlaceholderData: boolean;
  isFetching: boolean;
  refetch: () => Promise<unknown>;
}

export interface LoadControl<T> {
  state: LoadState<T>;
  /** 다시 받기 — '다시 시도'·'새로 받지 못했어요 · 다시 시도' 단추. */
  retry: () => void;
  /** 받는 중(단추를 잠근다). */
  retrying: boolean;
}

/** scope: 목록의 뜻을 바꾸는 것(탭·필터·거래 유형)을 이은 문자열 — 같을 때만 이전 값을 이어 보인다(KeptLoad). */
export const useLoadState = <T>(query: LoadQuery<T>, scope: string): LoadControl<T> => {
  const [kept, setKept] = useState<KeptLoad<T> | null>(null);
  const next = keepLastLoaded(kept, query, scope);
  // 새로 받은 값은 렌더 중에 기억한다(이전 렌더의 값 저장 — effect 없이, useTypewriter 와 같은 방식). 값이 바뀔 때만 부른다.
  if (next !== kept) setKept(next);
  return {
    state: loadStateOf(query, keptDataFor(next, scope)),
    retry: () => void query.refetch(),
    retrying: query.isFetching,
  };
};
