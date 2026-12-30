import { Routes, type RestAreaDetailType, type RestAreaListResultType } from '@repo/api-contract';
import { apiFetch } from './client.js';

// 고속도로 휴게소 — friendly 공개 라우트(토큰 불필요). 목록은 전국 요약 한 벌, 메뉴·시설은 상세에서.
export const restAreaApi = {
  list: () => apiFetch<RestAreaListResultType>(Routes.RestArea.list),
  detail: (id: string) => apiFetch<RestAreaDetailType>(Routes.RestArea.detail(id)),
};
