// 조회 결과 → 화면 상태 하나(2026-12-27) — 실패를 '없음'·'키 미설정'으로 보이지 않게. 지도 키(useSettingsMap 의
// mapConfigStateOf)와 일상지도·집값 주변 목록이 같은 규칙을 쓴다.
//   - loading: 받은 값 없이 받는 중
//   - error: 받은 값 없이 실패(네트워크·서버 오류) — 화면은 '불러오지 못했어요 + 다시 시도'
//   - ready: 값이 있다(0건 포함 — '…없습니다'는 화면이 값을 보고 고른다). refreshFailed = 이전 값은 있는데 새로 받기가
//     실패 — 화면은 이전 값을 그대로 두고 작은 '새로 받지 못했어요 · 다시 시도'를 붙인다.
// React Query 는 키가 바뀐 뒤(지도 이동) 새 키가 실패하면 placeholder(이전 키의 값)를 버린다. 그 이전 값은
// keepLastLoaded 로 따로 들고 있다가 loadStateOf 의 kept 로 넘긴다(hooks/useLoadState).

export type LoadState<T> =
  | { kind: 'loading' }
  | { kind: 'error'; error: unknown }
  | { kind: 'ready'; data: T; refreshFailed: boolean };

/** loadStateOf 가 보는 조회 결과 — React Query UseQueryResult 의 일부. */
export interface LoadQueryLike<T> {
  data: T | undefined;
  error: unknown;
  isError: boolean;
}

/** kept: 같은 목록(scope)에서 마지막으로 받은 값 — 지금 키가 실패했을 때 이전 값으로 쓴다. */
export const loadStateOf = <T>(q: LoadQueryLike<T>, kept?: T): LoadState<T> => {
  if (q.isError) {
    const data = q.data ?? kept;
    return data === undefined ? { kind: 'error', error: q.error } : { kind: 'ready', data, refreshFailed: true };
  }
  return q.data === undefined ? { kind: 'loading' } : { kind: 'ready', data: q.data, refreshFailed: false };
};

/**
 * 마지막으로 받은 값과 그 scope — scope 는 목록의 뜻을 바꾸는 것(탭·필터·거래 유형). 위치는 넣지 않는다: 지도를 옮겨
 * 새로 받다 실패하면 옮기기 전 목록을 이전 값으로 보이되, 탭·필터를 바꾼 뒤의 실패에 다른 목록을 보이지는 않는다.
 */
export interface KeptLoad<T> {
  scope: string;
  data: T;
}

/** 새로 받은 값이면 기억한다 — placeholder 는 이전 키의 값이라 새로 받은 값이 아니다. 바뀐 게 없으면 kept 그대로(같은 참조). */
export const keepLastLoaded = <T>(
  kept: KeptLoad<T> | null,
  q: { data: T | undefined; isPlaceholderData: boolean },
  scope: string,
): KeptLoad<T> | null => {
  if (q.data === undefined || q.isPlaceholderData) return kept;
  if (kept && kept.scope === scope && kept.data === q.data) return kept;
  return { scope, data: q.data };
};

/** 같은 scope 에서 받은 이전 값(없으면 undefined). */
export const keptDataFor = <T>(kept: KeptLoad<T> | null, scope: string): T | undefined =>
  kept !== null && kept.scope === scope ? kept.data : undefined;
