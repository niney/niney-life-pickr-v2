import {
  keepPreviousData,
  notifyManager,
  queryOptions,
  useInfiniteQuery,
  useMutation,
  useQueries,
  useQuery,
  useQueryClient,
  type InfiniteData,
  type Query,
  type QueryClient,
  type QueryKey,
} from '@tanstack/react-query';
import type {
  ListMealEntriesResultType,
  MealEntryType,
  CreateMealEntryInputType,
  CreateMealNutritionAdviceInputType,
  CreateMealRecommendationInputType,
  DeleteMealPhotosInputType,
  DeleteMealDataInputType,
  MealDataBackupType,
  MealExtrasBatchInputType,
  MealRecommendationFeedbackInputType,
  MealRecommendationEventInputType,
  MealSkipType,
  MealSkipsBatchInputType,
  MealSlotType,
  RecognizeMealInputType,
  UpdateMealEntryInputType,
  UpdateMealPreferenceInputType,
} from '@repo/api-contract';
import { MEAL_RECOMMENDATIONS_DELETE_CONFIRMATION } from '@repo/api-contract';
import { mealApi, type ListMealEntriesInput, type MealPhotoUploadFile } from '../api/meal.api.js';
import { isMealDraftPrincipalCurrent, useMealDraftStore } from '../stores/mealDraftStore.js';

// 쿼리 키 루트 ['meal', ...] — 목록 ['meal','list',query], 단건 ['meal','one',id],
// 달력 ['meal','calendar',month], 통계 ['meal','stats',from,to], 선호 ['meal','preference'].
// 기록이 바뀌면 목록·달력·통계가 모두 흔들리므로 루트 하나로 무효화한다.

const KEY = ['meal'] as const;

// keepList — 다시 받지 않아도 되는 목록(캐시를 이미 고쳐 둔 것 — syncListCaches 가 고른다). 쪽으로 받은 목록
// (useInfiniteMealEntries)은 다시 받으면 쌓인 쪽 수만큼 첫 쪽부터 순서대로 왕복한다(TanStack 무한 조회의 동작) — 고쳐 쓸 수
// 있으면 다시 받지 않는다.
const invalidateEntries = (
  qc: ReturnType<typeof useQueryClient>,
  keepList: (query: Query) => boolean = () => false,
): void => {
  void qc.invalidateQueries({ queryKey: [...KEY, 'list'], predicate: (query) => !keepList(query) });
  void qc.invalidateQueries({ queryKey: [...KEY, 'calendar'] });
  void qc.invalidateQueries({ queryKey: [...KEY, 'stats'] });
  void qc.invalidateQueries({ queryKey: [...KEY, 'recommendation'] });
  void qc.invalidateQueries({ queryKey: [...KEY, 'time-presets'] });
  void qc.invalidateQueries({ queryKey: [...KEY, 'frequent'] });
  void qc.invalidateQueries({ queryKey: [...KEY, 'nutrition'] });
  // 같은 날·끼니를 기록하면 서버가 '안 먹음' 표시를 지운다.
  void qc.invalidateQueries({ queryKey: [...KEY, 'skips'] });
};

// 전체 내보내기는 사용자 동작 때만 큰 JSON 을 받도록 mutation 으로 제공한다.
export const useExportMealData = () =>
  useMutation({ mutationFn: () => mealApi.exportData() });

export const useBackupMealData = () =>
  useMutation({ mutationFn: () => mealApi.backupData() });

export const useRestoreMealData = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (archive: MealDataBackupType) => mealApi.restoreData(archive),
    onSuccess: () => {
      // append 복원으로 목록·통계·추천·선호가 모두 달라질 수 있다.
      void qc.invalidateQueries({ queryKey: KEY });
    },
  });
};

export const usePreviewMealPhotoRetention = () =>
  useMutation({ mutationFn: (before?: string) => mealApi.previewPhotoRetention(before) });

export const useDeleteRetainedMealPhotos = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: DeleteMealPhotosInputType) => mealApi.deleteRetainedPhotos(input),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: KEY });
    },
  });
};

export const useDeleteAllMealData = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: DeleteMealDataInputType) => mealApi.deleteAllData(input),
    onSuccess: () => {
      // 단건·목록·통계·추천·선호 캐시에 삭제 전 개인정보가 남지 않게 전부 제거한다.
      qc.removeQueries({ queryKey: KEY });
    },
  });
};

export const useMealEntries = (query: ListMealEntriesInput = {}, enabled = true) =>
  useQuery({
    queryKey: [...KEY, 'list', query],
    queryFn: () => mealApi.list(query),
    enabled,
    placeholderData: keepPreviousData,
  });

// 목록 화면용 cursor 누적 조회. 서버 cursor 는 구조를 해석하지 않는 opaque string 으로
// 취급하고, 응답의 nextCursor 를 다음 요청에 그대로 전달한다.
// keepPrevious: 검색어·필터가 바뀌는 동안 이전 목록을 들고 있는다 — 웹 목록은 조건이 바뀔 때마다 화면이 로딩으로
// 비면 검색 입력창까지 사라졌다. 기본은 끔(앱 목록은 조건이 바뀌면 빈 목록 + 로딩을 보여 주는 지금 동작 그대로).
export const useInfiniteMealEntries = (
  query: Omit<ListMealEntriesInput, 'cursor'> = {},
  enabled = true,
  opts: { keepPrevious?: boolean } = {},
) =>
  useInfiniteQuery({
    queryKey: [...KEY, 'list', 'infinite', query],
    queryFn: ({ pageParam }) => mealApi.list({ ...query, cursor: pageParam }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
    enabled,
    placeholderData: opts.keepPrevious ? keepPreviousData : undefined,
  });

// ── 목록 캐시 고쳐 쓰기 ──
// 목록 캐시는 두 모양 — 한 번에 받은 목록(useMealEntries: ['meal','list',query])과 쪽으로 받은 목록(useInfiniteMealEntries:
// ['meal','list','infinite',query]). 키의 마지막 칸이 조회 조건이다.
type MealListCache = ListMealEntriesResultType | InfiniteData<ListMealEntriesResultType, string | undefined>;

const listQueryOf = (key: QueryKey): ListMealEntriesInput => (key[key.length - 1] ?? {}) as ListMealEntriesInput;
const isInfiniteList = (key: QueryKey): boolean => key[1] === 'list' && key[2] === 'infinite';
/** 조건 없는 쪽 목록(기록 화면 첫 상태) — 쪽 크기(limit) 말고는 거르는 조건이 없다. */
const isUnfilteredInfiniteList = (key: QueryKey): boolean =>
  isInfiniteList(key) && Object.keys(listQueryOf(key)).every((name) => name === 'limit');

/** 목록 캐시의 기록 배열을 고친 값 — 바뀐 게 없으면 undefined(그 목록은 건드리지 않는다). 안 바뀐 쪽·기록은 같은 객체 그대로. */
const editedList = (
  data: MealListCache | undefined,
  edit: (items: MealEntryType[]) => MealEntryType[],
): MealListCache | undefined => {
  if (!data) return undefined;
  if ('pages' in data) {
    let changed = false;
    const pages = data.pages.map((page) => {
      const items = edit(page.items);
      if (items === page.items) return page;
      changed = true;
      return { ...page, items };
    });
    return changed ? { ...data, pages } : undefined;
  }
  const items = edit(data.items);
  return items === data.items ? undefined : { ...data, items };
};

/**
 * 기록 쓰기를 목록 캐시에 맞춘다 — edit 로 목록을 바로 고치고, 고친 뒤 다시 받지 않아도 되는 목록(keepable 중 아래 조건)을
 * 돌려준다(invalidateEntries 의 keepList). 2026-12-26 검토에서 고친 두 가지:
 *  - 받는 중인 목록은 멈추고 다시 받는다 — 그 응답은 서버가 이 쓰기 전에 읽은 값이라, 고친 뒤 도착하면 지운 기록이 되살아나고
 *    고친 값이 되돌아갔다. 멈추기는 고치기 전에(TanStack 은 멈출 때 받기 전 상태로 되돌린다).
 *  - 이미 무효화된 목록(다른 저장 뒤 아직 다시 받지 못한 — 화면에 없는 목록)은 다시 받게 둔다. 캐시를 고쳐 쓰면 TanStack 이
 *    무효 표시를 지우는데, 그러면 새 기록을 저장하고 곧바로 다른 기록을 고친 뒤 목록에 돌아왔을 때 방금 만든 기록이 없었다.
 * 고친 목록도 받은 시각은 그대로 둔다 — 고친 건 그 기록 하나라 목록 전체를 방금 받은 것으로 치면(TanStack 기본) staleTime
 * 동안 다시 받지 않는다. 바뀐 게 없는 목록은 아예 건드리지 않는다.
 */
const syncListCaches = (
  qc: QueryClient,
  edit?: (items: MealEntryType[]) => MealEntryType[],
  keepable: (key: QueryKey) => boolean = () => false,
): ((query: Query) => boolean) => {
  const lists = qc.getQueryCache().findAll({ queryKey: [...KEY, 'list'] });
  const kept = new Set(
    lists.filter((query) => keepable(query.queryKey) && query.state.fetchStatus === 'idle' && !query.state.isInvalidated),
  );
  void qc.cancelQueries({ queryKey: [...KEY, 'list'], predicate: (query) => query.state.fetchStatus !== 'idle' });
  if (edit) {
    notifyManager.batch(() => {
      for (const query of lists) {
        const next = editedList(query.state.data as MealListCache | undefined, edit);
        if (next !== undefined) qc.setQueryData(query.queryKey, next, { updatedAt: query.state.dataUpdatedAt });
      }
    });
  }
  return (query) => kept.has(query);
};

/** 목록에서 그 기록을 받은 값으로 바꾼다 — 목록 모양 그대로(인식 원본은 목록에 싣지 않는다). */
const replaceListEntry = (entry: MealEntryType) => (items: MealEntryType[]) => {
  const at = items.findIndex((item) => item.id === entry.id);
  if (at < 0) return items;
  const next = items.slice();
  next[at] = { ...entry, recognition: null };
  return next;
};

/**
 * 목록·달력·홈이 이미 받은 그 기록 — 상세를 열 때 '불러오는 중' 없이 먼저 그리는 데 쓴다. 사진 없이 받은 목록(withPhotos:
 * false — 건강식단 '내 기록' 등)은 뺀다: 사진이 빈 기록으로 '수정'을 시작하면 저장 때 서버가 사진을 지운다.
 */
export const findMealEntryInLists = (qc: QueryClient, id: string): MealEntryType | undefined => {
  for (const [key, data] of qc.getQueriesData<MealListCache>({ queryKey: [...KEY, 'list'] })) {
    if (!data || listQueryOf(key).withPhotos === false) continue;
    for (const page of 'pages' in data ? data.pages : [data]) {
      const hit = page.items.find((item) => item.id === id);
      if (hit) return hit;
    }
  }
  return undefined;
};

/**
 * 기록 한 건. fromLists — 목록에서 이미 받은 그 기록으로 먼저 그리고 뒤에서 상세를 받는다(웹 상세 화면). 먼저 그린 동안은
 * isPlaceholderData 가 참 — 수정처럼 그 값으로 무언가를 만드는 동작은 상세가 온 뒤에 열어야 한다(목록 값이 낡았을 수 있다).
 */
export const useMealEntry = (id: string | null | undefined, opts: { fromLists?: boolean } = {}) => {
  const qc = useQueryClient();
  return useQuery({
    queryKey: [...KEY, 'one', id],
    queryFn: () => mealApi.get(id!),
    enabled: !!id,
    placeholderData: opts.fromLists && id ? () => findMealEntryInLists(qc, id) : undefined,
  });
};

/** 기록 한 건 조회 설정 — 화면(useMealEntry)과 이벤트 안의 조회(queryClient.fetchQuery)가 같은 캐시를 쓴다. */
export const mealEntryQuery = (id: string) => ({
  queryKey: [...KEY, 'one', id] as const,
  queryFn: () => mealApi.get(id),
});

export const useMealCalendar = (month: string, enabled = true) =>
  useQuery({
    queryKey: [...KEY, 'calendar', month],
    queryFn: () => mealApi.calendar(month),
    enabled: enabled && /^\d{4}-\d{2}$/.test(month),
    placeholderData: keepPreviousData,
  });

export const useMealStats = (from: string, to: string, enabled = true) =>
  useQuery({
    queryKey: [...KEY, 'stats', from, to],
    queryFn: () => mealApi.stats(from, to),
    enabled: enabled && !!from && !!to,
    placeholderData: keepPreviousData,
  });

/** 통계의 묶음별 영양 몫 — 막대 기준(열량·나트륨)과 막대 카드가 쓴다. 기록을 저장하면 다른 식단 조회와 함께 무효화된다. */
export const useMealStatsNutrition = (from: string, to: string, enabled = true) =>
  useQuery({
    // ['meal','stats'] 아래에 둬 기록 저장·'안 먹음' 표시 때 통계와 함께 무효화된다(예전 'stats-nutrition' 키는 빠졌다).
    queryKey: [...KEY, 'stats', 'nutrition', from, to],
    queryFn: () => mealApi.statsNutrition(from, to),
    enabled: enabled && !!from && !!to,
    staleTime: 60_000,
    placeholderData: keepPreviousData,
  });

/**
 * 통계의 영양소별 하루 평균·흐름·많이 준 음식 — 영양 탭 점검과 같은 셈(두 끼 이상 기록한 날, 같은 섭취기준·판정)을
 * 고른 기간에. 통계 화면의 영양 표·막대 위 한 줄·묶음 카드의 판정이 함께 쓴다.
 */
export const useMealStatsNutrients = (from: string, to: string, enabled = true) =>
  useQuery({
    queryKey: [...KEY, 'stats', 'nutrients', from, to],
    queryFn: () => mealApi.statsNutrients(from, to),
    enabled: enabled && !!from && !!to,
    staleTime: 60_000,
    placeholderData: keepPreviousData,
  });

/** 기간의 끼니 '안 먹음' 표시 — 홈의 어제 빈 끼니 묻기·기록 목록의 표시. */
export const useMealSkips = (from: string, to: string, enabled = true) =>
  useQuery({
    queryKey: [...KEY, 'skips', from, to],
    queryFn: () => mealApi.skips(from, to),
    enabled: enabled && !!from && !!to && from <= to,
    staleTime: 60_000,
    placeholderData: keepPreviousData,
  });

// '안 먹음'을 바꾸면 평균에 넣는 날이 달라진다 — 표시 목록·통계·영양소 점검을 다시 받는다.
const invalidateSkips = (qc: ReturnType<typeof useQueryClient>): void => {
  void qc.invalidateQueries({ queryKey: [...KEY, 'skips'] });
  void qc.invalidateQueries({ queryKey: [...KEY, 'stats'] });
  void qc.invalidateQueries({ queryKey: [...KEY, 'nutrition'] });
};

export const useSetMealSkip = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (skip: MealSkipType) => mealApi.setSkip(skip),
    onSuccess: () => invalidateSkips(qc),
  });
};

export const useClearMealSkip = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (skip: MealSkipType) => mealApi.clearSkip(skip),
    onSuccess: () => invalidateSkips(qc),
  });
};

/** 여러 칸 한 번에 — '남은 끼니 모두 안 먹음'(날마다·기간 전체)과 그 되돌리기. */
export const useBatchMealSkips = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: MealSkipsBatchInputType) => mealApi.batchSkips(input),
    onSuccess: () => invalidateSkips(qc),
  });
};

export interface CreateMealEntryMutationVariables {
  input: CreateMealEntryInputType;
  /** 요청을 시작한 로그인 주체. 생략한 기존 호출자는 종전처럼 캐시를 반영한다. */
  expectedPrincipalId?: string | null;
}

export interface UpdateMealEntryMutationVariables {
  id: string;
  input: UpdateMealEntryInputType;
  expectedPrincipalId?: string | null;
}

export const shouldApplyMealMutationCache = (expectedPrincipalId?: string | null): boolean =>
  expectedPrincipalId === undefined || isMealDraftPrincipalCurrent(expectedPrincipalId);

export const useCreateMealEntry = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ input }: CreateMealEntryMutationVariables) => mealApi.create(input),
    onSuccess: (entry, variables) => {
      // 계정 전환 경계의 query clear 뒤 늦은 A mutation이 끝나도 B의 비네임스페이스
      // meal 캐시에 A 응답을 다시 쓰지 않는다.
      if (!shouldApplyMealMutationCache(variables.expectedPrincipalId)) return;
      qc.setQueryData([...KEY, 'one', entry.id], entry);
      invalidateEntries(qc, syncListCaches(qc));
    },
  });
};

export const useUpdateMealEntry = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: UpdateMealEntryMutationVariables) =>
      mealApi.update(id, input),
    onSuccess: (entry, variables) => {
      if (!shouldApplyMealMutationCache(variables.expectedPrincipalId)) return;
      applyMealEntryUpdate(qc, entry);
    },
  });
};

/** 기록 수정 응답을 캐시에 반영한다(useUpdateMealEntry — 시험이 바로 부를 수 있게 밖에 둔다). */
export const applyMealEntryUpdate = (qc: QueryClient, entry: MealEntryType): void => {
  const one = [...KEY, 'one', entry.id];
  const before = qc.getQueryData<MealEntryType>(one);
  // 받는 중인 상세도 멈춘다 — 늦게 온 고치기 전 값이 받은 값을 덮지 않게.
  void qc.cancelQueries({ queryKey: one, exact: true });
  qc.setQueryData(one, entry);
  // 목록에 있는 그 기록은 받은 값으로 바로 바꾼다 — 다시 받기를 기다리지 않고 목록이 곧바로 맞는다.
  // 먹은 시각이 그대로면 목록의 순서·날짜 묶음도 그대로라, 조건 없는 쪽 목록(기록 화면)은 다시 받지 않는다. 시각을 바꿨거나
  // 고치기 전 값을 모르면 예전처럼 다시 받는다. 거르는 조건이 있는 목록은 고친 내용(음식·메모·끼니)에 따라 들고 나야 해서 다시 받는다.
  const sameOrder = before !== undefined && before.eatenAt === entry.eatenAt && before.eatenDate === entry.eatenDate;
  const keep = syncListCaches(qc, replaceListEntry(entry), sameOrder ? isUnfilteredInfiniteList : undefined);
  invalidateEntries(qc, keep);
};

export const useDeleteMealEntry = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => mealApi.remove(id),
    onSuccess: (_r, id) => applyMealEntryDelete(qc, id),
  });
};

/** 기록 삭제를 캐시에 반영한다(useDeleteMealEntry). */
export const applyMealEntryDelete = (qc: QueryClient, id: string): void => {
  qc.removeQueries({ queryKey: [...KEY, 'one', id] });
  // 지운 기록을 빼는 건 어느 조건의 목록에서도 맞다 — 쪽으로 받은 목록은 빼기만 하고 다시 받지 않는다(다음 쪽 커서는
  // 서버가 시각·id 로 이어 가므로 빠진 기록이 있어도 그대로 이어진다).
  const keep = syncListCaches(
    qc,
    (items) => (items.some((item) => item.id === id) ? items.filter((item) => item.id !== id) : items),
    isInfiniteList,
  );
  invalidateEntries(qc, keep);
};

// 사진 업로드 — 여러 장은 화면에서 순차 호출(진행률 표시). 서버 한도는 요청당 1장·5MB.
export const useUploadMealPhoto = () =>
  useMutation({
    mutationFn: (file: MealPhotoUploadFile) => mealApi.uploadPhoto(file),
  });

/**
 * 끼니별 "내가 보통 먹는 시각". 기록이 쌓여야 바뀌는 값이라 캐시를 길게 둔다.
 * 기록을 저장하면 다른 목록들과 함께 무효화된다.
 */
export const useMealTimePresets = () =>
  useQuery({
    queryKey: [...KEY, 'time-presets'],
    queryFn: () => mealApi.timePresets(),
    staleTime: 30 * 60_000,
  });

/**
 * 수동 입력 보조 — 이름이 정해지면 "지난번엔 어떻게 먹었나"를 가져온다.
 * 이름은 사용자가 타이핑하는 중에 계속 바뀌므로 호출부에서 확정된 값만 넘긴다(빈 값이면 안 부른다).
 * 기록은 자주 안 바뀌니 캐시를 넉넉히 둔다.
 */
export const useRecentMealItem = (name: string | null | undefined) =>
  useQuery({
    queryKey: [...KEY, 'recent-item', name ?? ''],
    queryFn: () => mealApi.recentItem(name!),
    enabled: !!name && name.trim().length > 0,
    staleTime: 5 * 60_000,
  });

/**
 * 입력 화면 빠른 추가 칩 — 자주 먹은 음식(고른 끼니 우선) + 기본 목록. 끼니를 바꿔도 칩 줄이
 * 비었다가 다시 차지 않게 이전 결과를 보여 두고, 기록을 저장하면 다른 목록과 함께 무효화된다.
 */
export const useFrequentMealItems = (slot: MealSlotType | null | undefined, enabled = true, q?: string) =>
  useQuery({
    queryKey: [...KEY, 'frequent', slot ?? null, q?.trim() || null],
    queryFn: () => mealApi.frequentItems(slot ?? undefined, undefined, q?.trim() || undefined),
    enabled,
    staleTime: 5 * 60_000,
    placeholderData: keepPreviousData,
  });

/**
 * 같이 먹은 것 묻기의 재료 — 그날(date) 다른 기록으로 이미 아는 것과 칩으로 낼 음식. 날짜를 옮기는 동안 줄이 사라졌다 나오지 않게
 * 이전 결과를 보여 둔다. 입력 화면을 닫으면 버린다(gcTime 0) — 묵은 값이 남으면 같은 날 다음 끼니를 적을 때 방금 답한 물음이 잠깐
 * 다시 보인다. 못 받으면 묻지 않을 뿐이라 화면은 알리지 않는다.
 */
export const useMealExtras = (date: string, exclude?: string | null, enabled = true) =>
  useQuery({
    queryKey: [...KEY, 'extras', date, exclude ?? null],
    queryFn: () => mealApi.extras(date, exclude),
    enabled: enabled && date !== '',
    staleTime: 5 * 60_000,
    gcTime: 0,
    placeholderData: keepPreviousData,
  });

/**
 * 지난 기록에 한꺼번에 답하기(2026-12-25) — 최근 days 일에서 곁들인 것을 다 모르는 지난날. 영양소 점검과 같은 셈이라 키를
 * ['meal','nutrition'] 아래에 둔다 — 기록·'안 먹음'을 바꾸면 점검과 함께 다시 받는다.
 */
export const useMealExtrasPending = (days: number, enabled = true) =>
  useQuery({
    queryKey: [...KEY, 'nutrition', 'extras-pending', days],
    queryFn: () => mealApi.extrasPending(days),
    enabled,
    staleTime: 60_000,
  });

// '없음' 답을 바꾸면 곁들인 것까지 아는 날이 달라진다 — 점검·조언(지난 조언 판정)·답할 날·통계 한눈에, 기록 상세의 '없음' 줄,
// 입력 화면의 물음(그날 이미 아는 것).
const invalidateExtras = (qc: ReturnType<typeof useQueryClient>): void => {
  void qc.invalidateQueries({ queryKey: [...KEY, 'nutrition'] });
  void qc.invalidateQueries({ queryKey: [...KEY, 'stats'] });
  void qc.invalidateQueries({ queryKey: [...KEY, 'list'] });
  void qc.invalidateQueries({ queryKey: [...KEY, 'one'] });
  void qc.invalidateQueries({ queryKey: [...KEY, 'extras'] });
};

/** '없음' 답을 여러 기록에 한 번에 넣고 빼기 — 지난 기록에 한꺼번에 답하기와 그 되돌리기. */
export const useBatchMealExtras = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: MealExtrasBatchInputType) => mealApi.batchExtras(input),
    onSuccess: () => invalidateExtras(qc),
  });
};

// 서버가 메뉴 설명의 구성(코스·세트·택1)을 읽는 동안(pending) 다시 부르는 간격과 횟수 — 보통 10초 안팎이면 끝난다.
const PLACE_MENUS_PENDING_INTERVAL_MS = 3000;
const PLACE_MENUS_PENDING_MAX_POLLS = 12;

/**
 * 식당 메뉴에서 넣기 — 기록에 정한 식당(placeId)의 등록 메뉴. 식당 메뉴는 재크롤 때만 바뀌어 넉넉히 묵혀 둔다.
 * 식당이 지워졌으면(404) 다시 묻지 않는다. 처음 보는 식당이라 서버가 구성을 읽는 중이면 몇 초 간격으로 다시 불러
 * 코스·세트가 구성으로 풀린 목록으로 바뀐다.
 */
export const useMealPlaceMenus = (placeId: string | null | undefined) =>
  useQuery({
    ...mealPlaceMenusQuery(placeId ?? ''),
    queryKey: [...KEY, 'place-menus', placeId ?? null],
    enabled: !!placeId,
    refetchInterval: (query) =>
      query.state.data?.pending && query.state.dataUpdateCount <= PLACE_MENUS_PENDING_MAX_POLLS
        ? PLACE_MENUS_PENDING_INTERVAL_MS
        : false,
  });

/** 식당 메뉴 조회 설정 — 화면(useMealPlaceMenus)과 이벤트 안의 조회(queryClient.fetchQuery)가 같은 캐시를 쓴다. */
export const mealPlaceMenusQuery = (placeId: string) => ({
  queryKey: [...KEY, 'place-menus', placeId] as const,
  queryFn: () => mealApi.placeMenus(placeId),
  staleTime: 10 * 60_000,
  retry: false as const,
});

export const useCopyMealPhoto = () =>
  useMutation({ mutationFn: (token: string) => mealApi.copyPhoto(token) });

export const useDeleteMealPhoto = () =>
  useMutation({
    mutationFn: (token: string) => mealApi.removePhoto(token),
  });

// 사진 인식 — 실패해도 화면은 수동 입력으로 이어진다(에러를 던지되 흐름을 막지 않는다).
export const useRecognizeMeal = () =>
  useMutation({
    mutationFn: (input: RecognizeMealInputType) => mealApi.recognize(input),
  });

export const useMealPreference = () =>
  useQuery({
    queryKey: [...KEY, 'preference'],
    queryFn: mealApi.getPreference,
    staleTime: 60_000,
  });

export const useUpdateMealPreference = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: UpdateMealPreferenceInputType) => mealApi.updatePreference(input),
    onSuccess: (pref) => {
      qc.setQueryData([...KEY, 'preference'], pref);
      // 가중치가 바뀌면 캐시된 추천의 근거가 달라진다. 성별·출생연도·알레르기는 영양소 점검 기준·음식 제안을 바꾼다.
      void qc.invalidateQueries({ queryKey: [...KEY, 'recommendation'] });
      void qc.invalidateQueries({ queryKey: [...KEY, 'nutrition'] });
    },
  });
};

// 사진 URL — 서버가 JWT 를 요구해 <img src>/<Image source> 로 직접 못 쓴다. blob 을 받아
// 플랫폼별로 URL 을 만든다: 웹은 objectURL(메모리 해제 필요), RN 은 data URL(Image 가
// objectURL 을 못 읽는다).
//
// 만든 URL 은 쿼리 캐시(['meal','photo-url',token,variant])에 둔다 — 같은 사진을 그리는 화면이 다시 마운트돼도
// (탭 전환, 상세에서 뒤로, 목록 필터 변경) 다시 받지 않고 바로 그린다. 예전엔 화면마다 effect 로 받아 매번
// 회색 자리표시자부터 다시 깜빡였다. 토큰이 가리키는 사진은 바뀌지 않아 stale 이 없고, 마지막 화면이 떠난 뒤
// PHOTO_URL_GC_MS 가 지나거나 캐시가 비워지면(로그인·로그아웃·식단 전체 삭제) objectURL 을 해제한다.
const PHOTO_URL_GC_MS = 10 * 60_000;

const photoUrlKey = (token: string | null | undefined, variant: 'full' | 'thumb') =>
  [...KEY, 'photo-url', token ?? null, variant] as const;

const revokePhotoUrl = (url: unknown): void => {
  if (typeof url !== 'string' || !url.startsWith('blob:')) return;
  if (typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') URL.revokeObjectURL(url);
};

// 캐시에서 빠지는 사진 URL 을 해제한다 — QueryClient 마다 한 번만 구독(첫 사진을 받을 때).
const photoUrlCleanupBound = new WeakSet<QueryClient>();
const bindPhotoUrlCleanup = (qc: QueryClient): void => {
  if (photoUrlCleanupBound.has(qc)) return;
  photoUrlCleanupBound.add(qc);
  qc.getQueryCache().subscribe((event) => {
    if (event.type !== 'removed') return;
    const key = event.query.queryKey;
    if (key[0] === KEY[0] && key[1] === 'photo-url') revokePhotoUrl(event.query.state.data);
  });
};

const loadMealPhotoUrl = async (token: string, variant: 'full' | 'thumb'): Promise<string> => {
  const blob = await mealApi.photoBlob(token, variant);
  // RN 에는 URL.createObjectURL 이 없다(또는 Image 가 못 읽는다) → FileReader data URL.
  const canObjectUrl =
    typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function' && typeof document !== 'undefined';
  if (canObjectUrl) return URL.createObjectURL(blob);
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      if (typeof reader.result === 'string') resolve(reader.result);
      else reject(new Error('사진 변환 실패'));
    };
    reader.onerror = () => reject(new Error('사진 변환 실패'));
    reader.readAsDataURL(blob);
  });
};

const mealPhotoUrlQuery = (
  qc: QueryClient,
  token: string | null | undefined,
  variant: 'full' | 'thumb',
  enabled: boolean,
) =>
  queryOptions({
    queryKey: photoUrlKey(token, variant),
    queryFn: async () => {
      bindPhotoUrlCleanup(qc);
      const key = photoUrlKey(token, variant);
      const cache = qc.getQueryCache();
      const running = cache.find({ queryKey: key });
      const previous = qc.getQueryData<string>(key);
      const url = await loadMealPhotoUrl(token!, variant);
      // 받는 사이 이 조회가 캐시에서 빠졌으면(사진을 받는 중 로그아웃·식단 전체 삭제) 결과는 버려진다 — 캐시에
      // 들어가지 못한 URL 은 위 구독이 해제해 줄 수 없으니 만든 자리에서 해제한다.
      if (cache.find({ queryKey: key }) !== running) revokePhotoUrl(url);
      // 다시 받은 경우(['meal'] 통째 무효화) 앞서 만든 objectURL 은 더 쓰이지 않는다.
      else if (previous !== url) revokePhotoUrl(previous);
      return url;
    },
    enabled: enabled && !!token,
    staleTime: Infinity,
    gcTime: PHOTO_URL_GC_MS,
    // 실패는 바로 화면에 알린다(예전 동작 그대로) — 다시 마운트되면 그때 다시 시도한다.
    retry: false,
  });

type MealPhotoUrlState = { url: string | null; error: string | null };

const toPhotoUrlState = (
  token: string | null | undefined,
  query: { data?: string; error: unknown },
): MealPhotoUrlState => ({
  url: token ? (query.data ?? null) : null,
  error: query.error
    ? query.error instanceof Error
      ? query.error.message
      : '사진을 불러오지 못했습니다'
    : null,
});

// enabled=false 면 새로 받지 않는다(보일 때만 받는 화면용). 이미 받아 둔 URL 이 있으면 그대로 돌려준다.
export const useMealPhotoUrl = (
  token: string | null | undefined,
  opts: { variant?: 'full' | 'thumb'; enabled?: boolean } = {},
): MealPhotoUrlState => {
  const qc = useQueryClient();
  const query = useQuery(mealPhotoUrlQuery(qc, token, opts.variant ?? 'thumb', opts.enabled ?? true));
  return toPhotoUrlState(token, query);
};

/**
 * 여러 장을 한 번에 — 크게 보기처럼 장 수가 바뀌는 화면용(훅을 반복문에서 부를 수 없어서). 같은 캐시를 쓰므로
 * 썸네일 칸이 받아 둔 URL 을 그대로 돌려준다. enabled 는 장마다(보고 있는 장 근처만 받기) 줄 수 있다.
 */
export const useMealPhotoUrls = (
  tokens: readonly string[],
  opts: { variant?: 'full' | 'thumb'; enabled?: boolean | readonly boolean[] } = {},
): MealPhotoUrlState[] => {
  const qc = useQueryClient();
  const variant = opts.variant ?? 'thumb';
  const { enabled = true } = opts;
  const enabledAt = (i: number): boolean => (typeof enabled === 'boolean' ? enabled : (enabled[i] ?? false));
  const queries = useQueries({
    queries: tokens.map((token, i) => mealPhotoUrlQuery(qc, token, variant, enabledAt(i))),
  });
  return tokens.map((token, i) => toPhotoUrlState(token, queries[i] ?? { error: null }));
};

// ── 추천 ────────────────────────────────────────────────────────────────────
// 화면 진입용 컨텍스트(기록 수·최근 음식·선호·최신 추천) — 추천 탭이 처음부터 뭔가 보여준다.
export const useMealRecommendationContext = () =>
  useQuery({
    queryKey: [...KEY, 'recommendation', 'context'],
    queryFn: mealApi.recommendationContext,
  });

export const useMealRecommendations = (limit = 10) =>
  useQuery({
    queryKey: [...KEY, 'recommendation', 'list', limit],
    queryFn: () => mealApi.listRecommendations(limit),
  });

export const useCreateMealRecommendation = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateMealRecommendationInputType) => mealApi.recommend(input),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: [...KEY, 'recommendation'] });
    },
  });
};

// 추천을 지우면 목록·직전 추천(context)·통계(추천 수락률)가 바뀐다. 지운 추천에서 시작한 기록 초안이 남아 있으면
// 출처만 떼어 낸다 — 서버도 지워진 추천 출처는 일반 기록으로 저장하지만, 초안의 '추천에서 고른 메뉴' 안내가 남지 않게.
const afterRecommendationsDeleted = (
  qc: ReturnType<typeof useQueryClient>,
  deleted: 'all' | readonly string[],
): void => {
  void qc.invalidateQueries({ queryKey: [...KEY, 'recommendation'] });
  void qc.invalidateQueries({ queryKey: [...KEY, 'stats'] });
  const draft = useMealDraftStore.getState();
  const origin = draft.originRecommendationId;
  if (origin && (deleted === 'all' || deleted.includes(origin))) {
    draft.setField('originRecommendationId', null);
  }
};

export const useDeleteMealRecommendation = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => mealApi.removeRecommendation(id),
    onSuccess: (_r, id) => afterRecommendationsDeleted(qc, [id]),
  });
};

export const useDeleteAllMealRecommendations = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () =>
      mealApi.deleteAllRecommendations({ confirmation: MEAL_RECOMMENDATIONS_DELETE_CONFIRMATION }),
    onSuccess: () => afterRecommendationsDeleted(qc, 'all'),
  });
};

export const useMealRecommendationFeedback = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: MealRecommendationFeedbackInputType }) =>
      mealApi.recommendationFeedback(id, input),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: [...KEY, 'recommendation'] });
    },
  });
};

export const useMealRecommendationEvent = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: MealRecommendationEventInputType }) =>
      mealApi.recommendationEvent(id, input),
    onSuccess: (_event, { input }) => {
      // 노출·식당 열기는 추천 응답(선택·평가·후보별 평가)을 바꾸지 않는다 — 무효화하면 추천 화면에 들어오거나
      // '파는 곳'을 펼칠 때마다 context·목록을 한 번씩 더 받는다.
      if (input.kind === 'shown' || input.kind === 'restaurant_opened') return;
      void qc.invalidateQueries({ queryKey: [...KEY, 'recommendation'] });
    },
  });
};

// ── 영양소 점검·영양제 조언 ─────────────────────────────────────────────────────
// 점검은 기록·선호가 바뀌면 무효화된다(['meal','nutrition']). 조언은 LLM 이라 사용자가 눌렀을 때만 만든다 —
// 같은 날·같은 기록이면 서버가 저장본을 주므로 다시 눌러도 한도를 쓰지 않는다(force 만 새로).
// keepPrevious: 기간을 바꾸는 동안 이전 기간 결과를 들고 있는다(화면이 isPlaceholderData 로 흐리게 표시). 기본은
// 끔 — 켜지 않은 화면(앱)은 기간이 바뀌면 로딩을 보여 주는 지금 동작 그대로.
export const useMealNutrition = (days = 14, enabled = true, opts: { keepPrevious?: boolean } = {}) =>
  useQuery({
    queryKey: [...KEY, 'nutrition', 'analysis', days],
    queryFn: () => mealApi.nutrition(days),
    enabled,
    staleTime: 60_000,
    placeholderData: opts.keepPrevious ? keepPreviousData : undefined,
  });

// days: 그 기간(7·14·28일)으로 받은 조언만 — 화면이 고른 기간과 다른 조언을 지금 조언처럼 보이지 않게(2026-12-25).
// 빼면 기간과 상관없이 가장 최근 조언.
export const useLatestMealNutritionAdvice = (days?: number, enabled = true) =>
  useQuery({
    queryKey: [...KEY, 'nutrition', 'advice', days ?? 'any'],
    queryFn: () => mealApi.latestNutritionAdvice(days),
    enabled,
  });

export const useCreateMealNutritionAdvice = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: Partial<CreateMealNutritionAdviceInputType> = {}) =>
      mealApi.createNutritionAdvice(input),
    onSuccess: (advice) => {
      // 방금 만든 조언은 지금 점검 그대로라 stale 이 아니다(서버 GET 의 stale 계산을 기다리지 않는다). 그 기간의 조회와
      // 기간을 가리지 않는 조회 모두 이 조언이 가장 최근이다.
      const fresh = { advice, stale: false };
      qc.setQueryData([...KEY, 'nutrition', 'advice', advice.analysis.days], fresh);
      qc.setQueryData([...KEY, 'nutrition', 'advice', 'any'], fresh);
    },
  });
};
