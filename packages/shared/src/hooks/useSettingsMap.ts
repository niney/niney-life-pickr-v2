import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  MapProviderIdType,
  MapProviderPublicConfigType,
  UpdateMapProviderInputType,
} from '@repo/api-contract';
import { ApiError } from '../api/client.js';
import { settingsMapApi } from '../api/settings-map.api.js';
import { loadStateOf, type LoadQueryLike } from '../query/loadState.js';

export const useMapProviders = () =>
  useQuery({
    queryKey: ['settings', 'map', 'providers'],
    queryFn: settingsMapApi.list,
  });

export const useUpdateMapProvider = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      id,
      input,
    }: {
      id: MapProviderIdType;
      input: UpdateMapProviderInputType;
    }) => settingsMapApi.update(id, input),
    onSuccess: (_, vars) => {
      qc.invalidateQueries({ queryKey: ['settings', 'map', 'providers'] });
      // 키가 바뀌었을 수 있으니 secret 캐시도 무효화 — VWorldMap 이 이걸로
      // SDK init URL 을 만들기 때문에 stale 키로 init 되면 도메인 화이트리스트
      // 검증이 실패한다.
      qc.invalidateQueries({ queryKey: ['settings', 'map', 'secret', vars.id] });
    },
  });
};

export const useDeleteMapProvider = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: MapProviderIdType) => settingsMapApi.remove(id),
    onSuccess: (_, id) => {
      qc.invalidateQueries({ queryKey: ['settings', 'map', 'providers'] });
      qc.invalidateQueries({ queryKey: ['settings', 'map', 'secret', id] });
    },
  });
};

// 평문 키 fetch. enabled 로 호출 시점 제어 — 키가 등록되지 않은 환경에서
// 매 페이지 로드마다 secret 엔드포인트를 때리지 않게 호출자가 hasApiKey
// 를 먼저 본 뒤 enabled=true 로 호출하는 패턴.
export const useMapProviderSecret = (id: MapProviderIdType, enabled = true) =>
  useQuery({
    queryKey: ['settings', 'map', 'secret', id],
    queryFn: () => settingsMapApi.getSecret(id),
    enabled,
    // 키는 자주 바뀌지 않으니 한 번 받아서 세션 동안 유지.
    staleTime: Infinity,
    gcTime: Infinity,
  });

// 공개 맛집 지도 페이지가 vworld WMTS 호출에 쓸 키. 키 미등록이면 404 — 호출
// 자가 query.error 의 ApiError.statusCode 로 분기해 placeholder 노출(웹의 생활정보 지도는 아래 useMapConfigState).

/** 키 미등록(404)인가 — 정상 상태라 다시 묻지 않고 '준비 중'으로 보인다. */
export const isMapKeyMissingError = (error: unknown): boolean => error instanceof ApiError && error.statusCode === 404;

/**
 * 지도 공개 키를 다시 물을지(2026-12-27) — 네트워크·서버 오류(배포 재시작 등)는 한 번 더 묻고, 404(키 미등록)를 비롯한
 * 4xx 는 다시 물어도 답이 같아 묻지 않는다(웹 기본 retry 와 같은 규칙). 전엔 retry false 라 한 번 실패하면 그 화면에 있는
 * 동안 다시 받지 않았다.
 */
export const shouldRetryMapPublicConfig = (failureCount: number, error: unknown): boolean =>
  failureCount < 1 && !(error instanceof ApiError && error.statusCode >= 400 && error.statusCode < 500);

/** 지도 공개 키 조회 설정 — 화면(useMapPublicConfig)과 웹의 첫 진입 미리 받기(apps/web lib/routePreload)가 같은 캐시를 쓴다. */
export const mapPublicConfigQuery = () => ({
  queryKey: ['settings', 'map', 'public'] as const,
  queryFn: settingsMapApi.publicConfig,
  staleTime: Infinity,
  gcTime: Infinity,
  retry: shouldRetryMapPublicConfig,
});

export const useMapPublicConfig = (enabled = true) => useQuery({ ...mapPublicConfigQuery(), enabled });

/**
 * 지도 키 상태(2026-12-27) — 웹의 생활정보 지도(대기·등산·집값·일상지도·주차·바다)가 같은 판정으로 안내를 고른다.
 * 전엔 화면마다 `keyMissing || !apiKey` 라 404 가 아닌 실패(배포 재시작 등)도 '키가 설정되지 않아…'로 보였다.
 *   - missing: 키 미등록(404, 또는 200 인데 키가 비었음) — '지도를 준비 중이에요'
 *   - error: 네트워크·서버 오류(자동 재시도 1회 뒤) — '지도를 불러오지 못했어요' + 다시 시도
 *   - ready: refreshFailed = 받아 둔 키는 그대로 쓰는데 새로 받기만 실패
 */
export type MapConfigState =
  | { kind: 'loading' }
  | { kind: 'missing' }
  | { kind: 'error' }
  | { kind: 'ready'; apiKey: string; refreshFailed: boolean };

export const mapConfigStateOf = (q: LoadQueryLike<MapProviderPublicConfigType>): MapConfigState => {
  const s = loadStateOf(q);
  if (s.kind === 'loading') return s;
  if (s.kind === 'error') return isMapKeyMissingError(s.error) ? { kind: 'missing' } : { kind: 'error' };
  return s.data.apiKey ? { kind: 'ready', apiKey: s.data.apiKey, refreshFailed: s.refreshFailed } : { kind: 'missing' };
};

export interface MapConfigControl {
  state: MapConfigState;
  /** ready 일 때의 키(그 밖엔 null) — 키로 만드는 오버레이·키가 오면 다시 맞추는 카메라가 본다. */
  apiKey: string | null;
  /** 다시 받기 — '다시 시도'·'새로 받지 못했어요 · 다시 시도' 단추. */
  retry: () => void;
  /** 받는 중(단추를 잠근다). */
  retrying: boolean;
}

export const useMapConfigState = (enabled = true): MapConfigControl => {
  const q = useMapPublicConfig(enabled);
  const state = mapConfigStateOf(q);
  return {
    state,
    apiKey: state.kind === 'ready' ? state.apiKey : null,
    retry: () => void q.refetch(),
    retrying: q.isFetching,
  };
};
