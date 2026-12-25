import {
  Routes,
  type CreateMealEntryInputType,
  type CreateMealNutritionAdviceInputType,
  type CreateMealRecommendationInputType,
  type DeleteMealPhotosInputType,
  type DeleteMealPhotosResultType,
  type DeleteMealDataInputType,
  type DeleteMealDataResultType,
  type DeleteMealRecommendationsInputType,
  type DeleteMealRecommendationsResultType,
  type FrequentMealItemsResultType,
  type LatestMealNutritionAdviceResultType,
  type ListMealRecommendationsResultType,
  type MealPlaceMenusResultType,
  type MealRecommendationContextType,
  type MealRecommendationFeedbackInputType,
  type MealRecommendationEventInputType,
  type MealRecommendationEventType,
  type MealRecommendationType,
  type ListMealEntriesQueryType,
  type ListMealEntriesResultType,
  type MealCalendarResultType,
  type MealDataBackupType,
  type MealDataExportType,
  type MealEntryType,
  type MealExtrasBatchInputType,
  type MealExtrasBatchResultType,
  type MealExtrasPendingResultType,
  type MealExtrasResultType,
  type MealNutritionAdviceType,
  type MealNutritionAnalysisType,
  type MealPreferenceType,
  type MealPhotoRetentionPreviewType,
  type MealSlotType,
  type MealSkipType,
  type MealSkipsBatchInputType,
  type MealSkipsBatchResultType,
  type MealSkipsResultType,
  type MealStatsNutrientsResultType,
  type MealStatsNutritionResultType,
  type MealStatsResultType,
  type MealTimePresetsResultType,
  type RecentMealItemResultType,
  type RestoreMealDataResultType,
  type RecognizeMealInputType,
  type RecognizeMealResultType,
  type UpdateMealEntryInputType,
  type UpdateMealPreferenceInputType,
  type UploadMealPhotoResultType,
} from '@repo/api-contract';
import { apiFetch, getApiConfig } from './client.js';

// 식단 관리 API — 전부 로그인 필수. 사진 입력 자체는 앱에서만 하지만 계약은 플랫폼 구분이 없다.

// 업로드 파일 입력 — 정산 영수증과 같은 이유로 유니온이다.
// 웹은 File/Blob 을 그대로, RN 은 { uri, name, type } 을 넣어야 한다(Blob 을 넣으면 서버에
// 빈 파일이 도착한다 — "Input Buffer is empty").
export type MealPhotoUploadFile = Blob | { uri: string; name: string; type: string };

export type ListMealEntriesInput = Partial<ListMealEntriesQueryType>;

// 목록 쿼리스트링 — undefined 는 생략. 키 순서를 고정해 같은 조건이면 같은 문자열이 나온다
// (react-query 캐시 키·테스트 안정).
export const buildMealEntriesQuery = (input: ListMealEntriesInput = {}): string => {
  const params = new URLSearchParams();
  if (input.from) params.set('from', input.from);
  if (input.to) params.set('to', input.to);
  if (input.slot) params.set('slot', input.slot);
  if (input.mealType) params.set('mealType', input.mealType);
  if (input.source) params.set('source', input.source);
  if (input.q) params.set('q', input.q);
  if (input.cursor) params.set('cursor', input.cursor);
  if (input.limit !== undefined) params.set('limit', String(input.limit));
  if (input.withPhotos !== undefined) params.set('withPhotos', input.withPhotos ? '1' : '0');
  return params.toString();
};

export const mealApi = {
  // ── 데이터 관리 ──
  exportData: () => apiFetch<MealDataExportType>(Routes.Meal.dataExport),

  backupData: () => apiFetch<MealDataBackupType>(Routes.Meal.dataBackup),

  restoreData: (archive: MealDataBackupType) =>
    apiFetch<RestoreMealDataResultType>(Routes.Meal.dataRestore, {
      method: 'POST',
      body: JSON.stringify(archive),
    }),

  previewPhotoRetention: (before?: string) =>
    apiFetch<MealPhotoRetentionPreviewType>(
      `${Routes.Meal.photoRetention}${before ? `?before=${encodeURIComponent(before)}` : ''}`,
    ),

  deleteRetainedPhotos: (input: DeleteMealPhotosInputType) =>
    apiFetch<DeleteMealPhotosResultType>(Routes.Meal.photoRetention, {
      method: 'DELETE',
      body: JSON.stringify(input),
    }),

  deleteAllData: (input: DeleteMealDataInputType) =>
    apiFetch<DeleteMealDataResultType>(Routes.Meal.data, {
      method: 'DELETE',
      body: JSON.stringify(input),
    }),

  // ── 기록 ──
  list: (input: ListMealEntriesInput = {}) => {
    const qs = buildMealEntriesQuery(input);
    return apiFetch<ListMealEntriesResultType>(`${Routes.Meal.entries}${qs ? `?${qs}` : ''}`);
  },

  get: (id: string) => apiFetch<MealEntryType>(Routes.Meal.entry(id)),

  create: (input: CreateMealEntryInputType) =>
    apiFetch<MealEntryType>(Routes.Meal.entries, { method: 'POST', body: JSON.stringify(input) }),

  update: (id: string, input: UpdateMealEntryInputType) =>
    apiFetch<MealEntryType>(Routes.Meal.entry(id), { method: 'PATCH', body: JSON.stringify(input) }),

  remove: (id: string) => apiFetch<void>(Routes.Meal.entry(id), { method: 'DELETE' }),

  calendar: (month: string) =>
    apiFetch<MealCalendarResultType>(`${Routes.Meal.calendar}?month=${encodeURIComponent(month)}`),

  stats: (from: string, to: string) =>
    apiFetch<MealStatsResultType>(
      `${Routes.Meal.stats}?${new URLSearchParams({ from, to }).toString()}`,
    ),

  // 통계 — 묶음(조리 형태·주재료·요리 계통)별 영양 몫.
  statsNutrition: (from: string, to: string) =>
    apiFetch<MealStatsNutritionResultType>(
      `${Routes.Meal.statsNutrition}?${new URLSearchParams({ from, to }).toString()}`,
    ),

  // 끼니 '안 먹음' 표시 — 기간 목록·표시·지우기.
  skips: (from: string, to: string) =>
    apiFetch<MealSkipsResultType>(`${Routes.Meal.skips}?${new URLSearchParams({ from, to }).toString()}`),
  setSkip: (skip: MealSkipType) =>
    apiFetch<MealSkipType>(Routes.Meal.skips, { method: 'PUT', body: JSON.stringify(skip) }),
  clearSkip: (skip: MealSkipType) =>
    apiFetch<void>(`${Routes.Meal.skips}?${new URLSearchParams(skip).toString()}`, { method: 'DELETE' }),
  // 여러 칸 한 번에 — set 표시·clear 지우기. 새로 표시한 칸(added)을 돌려준다(되돌리기용).
  batchSkips: (input: MealSkipsBatchInputType) =>
    apiFetch<MealSkipsBatchResultType>(Routes.Meal.skipsBatch, { method: 'POST', body: JSON.stringify(input) }),

  // 통계 — 영양소별 하루 평균·날마다 흐름·많이 준 음식(영양 탭과 같은 셈을 고른 기간에).
  statsNutrients: (from: string, to: string) =>
    apiFetch<MealStatsNutrientsResultType>(
      `${Routes.Meal.statsNutrients}?${new URLSearchParams({ from, to }).toString()}`,
    ),

  // ── 사진 ──
  // 필드 이름 'file' 은 서버 req.file() 과의 약속.
  uploadPhoto: (file: MealPhotoUploadFile) => {
    const form = new FormData();
    form.append('file', file as Blob);
    return apiFetch<UploadMealPhotoResultType>(Routes.Meal.photos, { method: 'POST', body: form });
  },

  removePhoto: (token: string) => apiFetch<void>(Routes.Meal.photo(token), { method: 'DELETE' }),

  // 지난 기록의 사진을 이번 기록용으로 복제(참조 공유가 아니다 — 원본을 지워도 안 사라진다).
  copyPhoto: (token: string) =>
    apiFetch<UploadMealPhotoResultType>(Routes.Meal.photoCopy(token), { method: 'POST' }),

  // 끼니별 "내가 보통 먹는 시각" — 시간 입력 프리셋.
  timePresets: () => apiFetch<MealTimePresetsResultType>(Routes.Meal.timePresets),

  // 이 음식을 지난번에 어떻게 먹었나 — 양·분류·그때 사진. 먹은 적 없으면 found=false.
  recentItem: (name: string) =>
    apiFetch<RecentMealItemResultType>(
      `${Routes.Meal.recentItem}?${new URLSearchParams({ name }).toString()}`,
    ),

  // 입력 화면 빠른 추가 — 자주 먹은 음식(고른 끼니 우선) + 기록이 적을 때 채우는 기본 목록.
  // q 를 주면 음식 찾기의 '내 기록'(이름에 그 말이 든 최근 1년 기록 + 이름이 맞는 기본 목록).
  frequentItems: (slot?: MealSlotType, limit?: number, q?: string) => {
    const params = new URLSearchParams();
    if (slot) params.set('slot', slot);
    if (limit !== undefined) params.set('limit', String(limit));
    if (q) params.set('q', q);
    const qs = params.toString();
    return apiFetch<FrequentMealItemsResultType>(`${Routes.Meal.frequentItems}${qs ? `?${qs}` : ''}`);
  },

  // 같이 먹은 것 묻기 — 그날 이미 아는 것(우유·과일)과 칩으로 낼 음식. exclude 는 고치는 중인 기록.
  extras: (date: string, exclude?: string | null) =>
    apiFetch<MealExtrasResultType>(
      `${Routes.Meal.extras}?${new URLSearchParams({ date, ...(exclude ? { exclude } : {}) }).toString()}`,
    ),
  // 지난 기록에 한꺼번에 답하기 — 최근 days 일에서 곁들인 것을 다 모르는 지난날 / '없음' 답 넣고 빼기.
  extrasPending: (days: number) =>
    apiFetch<MealExtrasPendingResultType>(`${Routes.Meal.extrasPending}?days=${days}`),
  batchExtras: (input: MealExtrasBatchInputType) =>
    apiFetch<MealExtrasBatchResultType>(Routes.Meal.extrasBatch, { method: 'POST', body: JSON.stringify(input) }),

  // 식당 메뉴에서 넣기 — 기록에 정한 식당의 등록 메뉴를 넣을 음식(표준명·분류·1인분 열량)으로 받는다.
  placeMenus: (placeId: string) =>
    apiFetch<MealPlaceMenusResultType>(
      `${Routes.Meal.placeMenus}?${new URLSearchParams({ placeId }).toString()}`,
    ),

  // 사진은 JWT 가 필요해 <img src> 로 직접 못 쓴다 — blob 으로 받아 화면에서 URL 로 바꾼다
  // (웹은 objectURL, RN 은 data URL — useMealPhotoUrl 훅이 처리).
  photoBlob: async (token: string, variant: 'full' | 'thumb' = 'thumb'): Promise<Blob> => {
    const cfg = getApiConfig();
    const path = variant === 'thumb' ? Routes.Meal.photoThumb(token) : Routes.Meal.photo(token);
    const token$ = (await cfg.getToken?.()) ?? '';
    const res = await fetch(`${cfg.baseUrl}${path}`, {
      headers: token$ ? { Authorization: `Bearer ${token$}` } : {},
    });
    if (!res.ok) throw new Error(`사진을 불러오지 못했습니다 (${res.status})`);
    return res.blob();
  },

  // ── 인식 ──
  recognize: (input: RecognizeMealInputType) =>
    apiFetch<RecognizeMealResultType>(Routes.Meal.recognize, {
      method: 'POST',
      body: JSON.stringify(input),
    }),

  // ── 추천 ──
  // 캐시(같은 날·끼니·프로필)면 서버가 LLM 을 부르지 않고 저장된 결과를 돌려준다.
  recommend: (input: CreateMealRecommendationInputType) =>
    apiFetch<MealRecommendationType>(Routes.Meal.recommendations, {
      method: 'POST',
      body: JSON.stringify(input),
    }),

  listRecommendations: (limit?: number) =>
    apiFetch<ListMealRecommendationsResultType>(
      `${Routes.Meal.recommendations}${limit !== undefined ? `?limit=${limit}` : ''}`,
    ),

  recommendationContext: () => apiFetch<MealRecommendationContextType>(Routes.Meal.recommendationContext),

  // 추천 삭제 — 반응 이벤트도 함께 지워져 다음 추천 학습에서 빠진다. 되돌릴 수 없어 화면이 먼저 확인한다.
  removeRecommendation: (id: string) =>
    apiFetch<void>(Routes.Meal.recommendation(id), { method: 'DELETE' }),

  deleteAllRecommendations: (input: DeleteMealRecommendationsInputType) =>
    apiFetch<DeleteMealRecommendationsResultType>(Routes.Meal.recommendations, {
      method: 'DELETE',
      body: JSON.stringify(input),
    }),

  recommendationFeedback: (id: string, input: MealRecommendationFeedbackInputType) =>
    apiFetch<MealRecommendationType>(Routes.Meal.recommendationFeedback(id), {
      method: 'POST',
      body: JSON.stringify(input),
    }),

  recommendationEvent: (id: string, input: MealRecommendationEventInputType) =>
    apiFetch<MealRecommendationEventType>(Routes.Meal.recommendationEvents(id), {
      method: 'POST',
      body: JSON.stringify(input),
    }),

  // ── 영양소 점검·영양제 조언 ──
  // 점검은 LLM 없이 계산만(최근 days 일, 기본 14). 조언은 LLM 1콜이라 같은 날·같은 기록이면 서버가 저장본을 준다.
  nutrition: (days?: number) =>
    apiFetch<MealNutritionAnalysisType>(
      `${Routes.Meal.nutrition}${days !== undefined ? `?days=${days}` : ''}`,
    ),

  // days 를 주면 그 기간으로 받은 조언만(없으면 advice=null) — 빼면 기간과 상관없이 가장 최근 조언.
  latestNutritionAdvice: (days?: number) =>
    apiFetch<LatestMealNutritionAdviceResultType>(
      `${Routes.Meal.nutritionAdvice}${days !== undefined ? `?days=${days}` : ''}`,
    ),

  createNutritionAdvice: (input: Partial<CreateMealNutritionAdviceInputType> = {}) =>
    apiFetch<MealNutritionAdviceType>(Routes.Meal.nutritionAdvice, {
      method: 'POST',
      body: JSON.stringify(input),
    }),

  // ── 선호 설정 ──
  getPreference: () => apiFetch<MealPreferenceType>(Routes.Meal.preference),

  updatePreference: (input: UpdateMealPreferenceInputType) =>
    apiFetch<MealPreferenceType>(Routes.Meal.preference, {
      method: 'PUT',
      body: JSON.stringify(input),
    }),
};
