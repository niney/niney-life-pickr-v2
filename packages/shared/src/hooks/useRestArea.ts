import { useQuery } from '@tanstack/react-query';
import { restAreaApi } from '../api/rest-area.api.js';

// 휴게소 훅 — 메뉴는 하루 한 번, 유가는 몇 시간마다, 충전기 상태는 10분마다 바뀐다. 충전기 때문에 5분만 신선하게 본다.
const STALE_MS = 5 * 60_000;

// 전국 목록 — 레이어를 켠 동안만(enabled) 받는다.
export const useRestAreas = (enabled = true) =>
  useQuery({ queryKey: ['rest-area', 'list'], queryFn: () => restAreaApi.list(), enabled, staleTime: STALE_MS });

export const useRestAreaDetail = (id: string | null) =>
  useQuery({
    queryKey: ['rest-area', 'detail', id],
    queryFn: () => restAreaApi.detail(id!),
    enabled: id !== null,
    staleTime: STALE_MS,
  });
