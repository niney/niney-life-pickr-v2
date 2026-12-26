// 맛집 목록 ↔ 상세 이동의 기록(history) 규칙 — 목록 화면(v1·v2)과 상세 라우트(RestaurantDetailRoute)가 같이 쓴다.
//
// 닫기가 목록 주소로 새 기록을 쌓으면, 닫은 뒤 뒤로가기가 방금 닫은 상세를 다시 연다. 그래서 목록에서 연 상세는 이동마다
// (상세 열기·탭 바꾸기·다른 가게 고르기) location.state 에 '목록 기록 위에 쌓인 기록 수'를 실어 두고, 닫기는 그만큼 뒤로
// 가서 목록 기록으로 돌아간다. 랭킹·즐겨찾기·공유 링크처럼 바로 들어온 상세(state 없음)는 밑에 목록 기록이 없으니 지금
// 기록을 목록으로 바꿔 쓴다(replace).
// 이 파일은 상세 탭 묶음(detail/*)을 import 하지 않는다 — 목록 페이지 청크가 쓴다.

export interface DetailNavState {
  // 목록 기록 위에 쌓인 상세 기록 수(1 이상).
  listDepth: number;
  // 목록을 떠날 때의 목록 검색어(tab 뺀 것). 상세를 보는 동안 목록 조건(검색어·지역 재검색)이 바뀌었으면 뒤로 가는 순간
  // 옛 조건이 돌아오므로, 그때는 뒤로 가지 않고 지금 조건으로 바꿔 쓴다.
  listSearch: string;
}

export const readDetailNavState = (state: unknown): DetailNavState | null => {
  if (typeof state !== 'object' || state === null) return null;
  const { listDepth, listSearch } = state as Partial<DetailNavState>;
  return Number.isInteger(listDepth) && (listDepth as number) >= 1 && typeof listSearch === 'string'
    ? { listDepth: listDepth as number, listSearch }
    : null;
};

// 상세 전용 파라미터(tab)를 뺀 목록 검색어 — 닫기·가게 바꾸기가 다음 가게를 직전 가게의 탭으로 열지 않게.
export const listSearchOf = (search: string): string => {
  const params = new URLSearchParams(search);
  params.delete('tab');
  const rest = params.toString();
  return rest ? `?${rest}` : '';
};

// 목록 화면에서 가게를 고를 때 새 상세 기록에 실을 state. 목록에서 고르면 1, 목록에서 연 상세에서 다른 가게를 고르면
// 하나 더. 바로 들어온 상세에서 고르면 밑에 목록 기록이 없으니 싣지 않는다(닫기는 replace).
export const nextDetailNavState = (
  from: { inDetail: boolean; state: unknown },
  listSearch: string,
): DetailNavState | undefined => {
  if (!from.inDetail) return { listDepth: 1, listSearch };
  const current = readDetailNavState(from.state);
  return current ? { listDepth: current.listDepth + 1, listSearch: current.listSearch } : undefined;
};

// 같은 상세 안의 이동(탭 바꾸기 — 뒤로가기 1회 = 직전 탭)도 기록을 하나 쌓는다.
export const deeperDetailNavState = (state: unknown): DetailNavState | undefined => {
  const current = readDetailNavState(state);
  return current ? { ...current, listDepth: current.listDepth + 1 } : undefined;
};
