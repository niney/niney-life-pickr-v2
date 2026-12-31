import { z } from 'zod';
import {
  MEAL_DATA_DELETE_CONFIRMATION,
  MEAL_MAX_ITEMS_PER_ENTRY,
  MEAL_MAX_PHOTOS_PER_ENTRY,
  MEAL_MENU_NAME_MAX,
  MEAL_MENU_PRICE_MAX,
  MEAL_PHOTO_RETENTION_DELETE_CONFIRMATION,
  MEAL_RECOMMENDATIONS_DELETE_CONFIRMATION,
  MEAL_SKIPPABLE_SLOTS,
} from '../constants.js';
import { MealAllergen } from './allergen.js';
import { FoodCuisine, FoodDishType, FoodMainIngredient } from './food.js';
import { MealItemRecipe, MealRecipePick } from './meal-recipe.js';

// 식단 관리(meal) — 사용자 개인의 한 끼 기록 + 사진 인식 + 통계 + 선호 설정 + 다음 끼니 추천.
// docs/PLAN-meal.md. 전 표면 로그인 필수(공개·공유 표면 없음).
//
// 기록 행은 음식 카탈로그(FoodItem)·식당(Restaurant)에 **FK 를 걸지 않고 스냅샷**으로 가리킨다
// (카탈로그는 재적재로 갈리고 식당은 재크롤/삭제된다 — RestaurantFavorite 와 같은 원칙).

// 끼니. 시각으로 자동 추정하고 사용자가 고칠 수 있다(@repo/utils mealSlot).
export const MealSlot = z.enum(['breakfast', 'lunch', 'dinner', 'snack', 'late_night']);
export type MealSlotType = z.infer<typeof MealSlot>;

// 식사 유형 — 추천의 convenience 가중치와 후보 풀(외식이면 근처 식당 메뉴)에 쓰인다.
export const MealType = z.enum(['home', 'dining_out', 'delivery', 'convenience', 'other']);
export type MealTypeType = z.infer<typeof MealType>;

// 한 끼가 어떻게 만들어졌는지 — 통계/품질 측정용.
export const MealEntrySource = z.enum(['photo', 'manual', 'recommendation']);
export type MealEntrySourceType = z.infer<typeof MealEntrySource>;

// 음식 항목 출처. recognized=사진 인식, catalog=자동완성 선택, manual=자유 입력.
export const MealItemSource = z.enum(['recognized', 'manual', 'catalog', 'recommendation']);
export type MealItemSourceType = z.infer<typeof MealItemSource>;

// 양은 서수만 — 질량 추정은 비전 모델 신뢰도가 낮다(OmniFood-Bench MAPE 50~400%).
export const MealPortion = z.enum(['small', 'normal', 'large']);
export type MealPortionType = z.infer<typeof MealPortion>;

export const MealPortionSource = z.enum(['vision_ordinal', 'user_serving']);
export type MealPortionSourceType = z.infer<typeof MealPortionSource>;

// 영양 근거 — direct: 카탈로그 1인분(또는 운영자가 정한 1인분 중량) / donor_estimate: 같은 계열 음식에서 빌린 값 /
// typical_portion: 카탈로그 1인분이 한 끼 양이 아니라(식약처 식품중량 ≤100g) 종류별 통상 1인분 중량으로 환산한 추정 /
// missing: 공개 영양 없음. 추정 두 가지는 nutritionFrom 에 근거 문구가 있다("볶음 통상 1인분 250g").
export const MealNutritionBasis = z.enum(['direct', 'donor_estimate', 'typical_portion', 'missing']);
export type MealNutritionBasisType = z.infer<typeof MealNutritionBasis>;

// 같이 먹은 것(2026-12-22) — side 반찬(끼니마다) · dairy 우유·유제품 · fruit 과일(둘은 하루에 한 번). 규칙은 @repo/utils mealExtras.
export const MealExtraKind = z.enum(['side', 'dairy', 'fruit']);
export type MealExtraKindType = z.infer<typeof MealExtraKind>;

// 'YYYY-MM-DD' — 사용자 로컬 날짜. 달력·통계의 그룹 키(서버는 형식만 검증).
const DateString = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'YYYY-MM-DD 형식이어야 합니다');
const MonthString = z.string().regex(/^\d{4}-\d{2}$/, 'YYYY-MM 형식이어야 합니다');
// 서버가 발급한 사진 토큰(uuid v4) — 경로 조립에 그대로 쓰이므로 형식을 계약으로 묶는다.
export const MealPhotoToken = z
  .string()
  .regex(/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/);

// 기록 수 상한 — 내보내기·통계·백업이 범위 행을 읽으므로 무한 적재를 막는다(초과 생성·복원은 409).
// 하루 3~5끼 기준 10년치를 넘는 값이라 정상 사용은 닿지 않는다.
export const MEAL_MAX_ENTRIES_PER_USER = 20_000;
export const MEAL_MAX_ENTRIES_PER_DAY = 30;
// 기간 통계 최대 일수(from~to 포함). 클라이언트는 최대 90일을 묻는다.
export const MEAL_STATS_MAX_DAYS = 400;

// 사진 인식이 내린 원본 항목. 인식 API 응답과 확정 기록의 품질
// snapshot 이 같은 계약을 쓴다. 임의 JSON을 저장하지 못하게 하위 객체까지 strict.
const RecognizedDishCandidate = z
  .object({
    name: z.string().trim().min(1).max(120),
    confidence: z.number().finite().min(0).max(1),
  })
  .strict();

export const RecognizedDish = z
  .object({
    // 한 번의 인식 응답 안에서 안정적으로 유지되는 항목 id. 확정 MealItem 과 품질 집계를
    // 이름/순서 추정 없이 연결한다. 구버전 snapshot 은 이 필드가 없을 수 있다.
    recognitionDishId: z.string().trim().min(1).max(64).optional(),
    name: z.string().trim().min(1).max(120),
    // 모델이 흔들린 후보(첫 항목이 name 과 같을 수 있다) — UI 가 탭으로 바꿔 고른다.
    candidates: z.array(RecognizedDishCandidate).max(3),
    confidence: z.number().finite().min(0).max(1),
    isMain: z.boolean(),
    portion: MealPortion.nullable(),
    isDrink: z.boolean(),
    photoIndex: z
      .number()
      .int()
      .min(0)
      .max(MEAL_MAX_PHOTOS_PER_ENTRY - 1),
    // 카탈로그 매칭 스냅샷 — 못 찾으면 null.
    foodId: z.string().trim().min(1).max(64).nullable(),
    matchedName: z.string().trim().min(1).max(120).nullable(),
    dishType: FoodDishType.nullable(),
    mainIngredient: FoodMainIngredient.nullable(),
    cuisine: FoodCuisine.nullable(),
    selectedCandidateRank: z.number().int().min(0).max(2).nullable().optional(),
    catalogMatchedBy: z
      .enum(['food_id', 'normalized_name', 'alias', 'fuzzy', 'none'])
      .nullable()
      .optional(),
    catalogMatchScore: z.number().finite().min(0).max(1).nullable().optional(),
    // 식당을 알고 인식했을 때, 인식한 이름이 그 집 메뉴 목록의 메뉴와 같으면 그 메뉴(목록 표기 그대로). 화면은 이
    // 메뉴의 음식(표준명)으로 줄을 맞추고 메뉴명·가격을 잇는다.
    menuName: z.string().trim().min(1).max(MEAL_MENU_NAME_MAX).nullable().optional(),
  })
  .strict();
export type RecognizedDishType = z.infer<typeof RecognizedDish>;

const RecognitionModel = z.string().trim().min(1).max(120);
const RecognitionVersion = z.number().int().min(1).max(10_000);
const RecognitionDishes = z.array(RecognizedDish).max(MEAL_MAX_ITEMS_PER_ENTRY);

// 응답은 구버전 DB 호환을 위해 model/version null을 허용한다. 신규 POST는
// CreateMealRecognitionSnapshot으로 둘 다 필수값이며, 두 표면 모두 dishes는 완전한 항목만 허용.
export const MealRecognitionSnapshot = z
  .object({
    model: RecognitionModel.nullable(),
    version: RecognitionVersion.nullable(),
    dishes: RecognitionDishes,
  })
  .strict();
export type MealRecognitionSnapshotType = z.infer<typeof MealRecognitionSnapshot>;

const CreateMealRecognitionSnapshot = z
  .object({
    model: RecognitionModel,
    version: RecognitionVersion,
    dishes: RecognitionDishes,
  })
  .strict();

const MealPhotoTokenList = z
  .array(MealPhotoToken)
  .max(MEAL_MAX_PHOTOS_PER_ENTRY)
  .refine(
    (tokens) => new Set(tokens).size === tokens.length,
    '같은 사진 토큰을 중복해서 사용할 수 없습니다',
  );

// ── 기록 ────────────────────────────────────────────────────────────────────

export const MealPhoto = z.object({
  token: MealPhotoToken,
  width: z.number().int().nullable(),
  height: z.number().int().nullable(),
  byteSize: z.number().int(),
  sortOrder: z.number().int(),
});
export type MealPhotoType = z.infer<typeof MealPhoto>;

export const MealItem = z.object({
  id: z.string(),
  name: z.string(),
  // 카탈로그 매칭 결과 스냅샷(FK 아님). 못 찾았으면 null — 통계는 이름 정규화로 묶는다.
  foodId: z.string().nullable(),
  dishType: FoodDishType.nullable(),
  mainIngredient: FoodMainIngredient.nullable(),
  cuisine: FoodCuisine.nullable(),
  portion: MealPortion.nullable(),
  servings: z.number().positive().nullable(),
  portionSource: MealPortionSource.nullable(),
  // false = 반찬·곁들임. 빈도 통계에서 주식과 분리한다.
  isMain: z.boolean(),
  // 인식 confidence(0~1). 수동 입력은 null.
  confidence: z.number().nullable(),
  recognitionDishId: z.string().nullable(),
  selectedCandidateRank: z.number().int().nullable(),
  catalogMatchedBy: z.enum(['food_id', 'normalized_name', 'alias', 'fuzzy', 'none']).nullable(),
  catalogMatchScore: z.number().nullable(),
  source: MealItemSource,
  sortOrder: z.number().int(),
  // 저장 시점의 영양 스냅샷 — 1인분 값 × 양(portion) 배수. 카탈로그에 값이 없으면 null 이고
  // UI 는 숫자를 지어내지 않고 비워 둔다(활성 카탈로그의 62%, 대표 한식의 80%만 값이 있다).
  kcal: z.number().nullable(),
  proteinG: z.number().nullable(),
  sodiumMg: z.number().nullable(),
  // 영양을 같은 계열 음식에서 빌려왔으면 그 출처("버섯콩불고기 외 8종 중앙값"). 직접 값이면 null.
  nutritionFrom: z.string().nullable(),
  nutritionBasis: MealNutritionBasis,
  // 식당 메뉴에서 넣은 항목이면 그 집 메뉴명·가격(원) 스냅샷. name 은 통계가 묶는 표준명("김치찌개")이고 이 값이
  // 그 집에서 부르는 이름("묵은지김치찌개")이다 — 화면은 이 이름을 앞에 보여 준다. 식당 메뉴가 아니면 둘 다 null.
  menuName: z.string().nullable(),
  menuPrice: z.number().int().nullable(),
  // 건강식단 레시피에서 뺀 재료·바꾼 재료와 그대로의 1인분 값. 레시피 그대로거나 레시피 음식이 아니면 null(이 칸이 없던 내보내기도).
  recipe: MealItemRecipe.nullable().default(null),
});
export type MealItemType = z.infer<typeof MealItem>;

// 시간 입력 프리셋 — 끼니별 "내가 보통 먹는 시각".
//
// 일반값(점심 12:30)이 아니라 **내 기록의 중앙값**을 쓴다. 평균이 아닌 이유는 어쩌다 새벽에
// 먹은 한 끼가 평균을 통째로 끌고 가기 때문이고, 표본이 적으면(3건 미만) 내 값 대신 일반값을
// 쓰는 이유는 1건으로 "내 점심은 15시"라고 단정하면 오히려 방해가 되기 때문이다.
export const MealTimePreset = z.object({
  slot: MealSlot,
  // 'HH:MM'(Asia/Seoul 기준). 화면은 날짜를 건드리지 않고 시:분만 이 값으로 바꾼다.
  time: z.string(),
  // 내 기록에서 뽑았는지 — false 면 일반 기본값이다.
  fromRecords: z.boolean(),
  sampleCount: z.number().int(),
});
export type MealTimePresetType = z.infer<typeof MealTimePreset>;

export const MealTimePresetsResult = z.object({ presets: z.array(MealTimePreset) });
export type MealTimePresetsResultType = z.infer<typeof MealTimePresetsResult>;

// 수동 입력 보조 — "이 음식을 지난번에 어떻게 먹었나". 기록이 없으면 found=false.
//
// 사진은 **자동으로 붙이지 않는다**. 오늘 먹은 게 지난번과 같게 생겼을 리 없으니 자동 첨부는
// 사실과 다른 기록이 된다. 화면은 참고용으로만 보여 주고, 쓸지 말지는 사용자가 정한다.
export const RecentMealItemQuery = z.object({
  name: z.string().trim().min(1).max(60),
});
export type RecentMealItemQueryType = z.infer<typeof RecentMealItemQuery>;

export const RecentMealItemResult = z.object({
  found: z.boolean(),
  name: z.string().nullable(),
  lastEatenDate: DateString.nullable(),
  // 지난번에 먹은 양 — 비어 있는 입력을 채워 준다.
  portion: MealPortion.nullable(),
  servings: z.number().positive().nullable(),
  portionSource: MealPortionSource.nullable(),
  isMain: z.boolean().nullable(),
  dishType: FoodDishType.nullable(),
  mainIngredient: FoodMainIngredient.nullable(),
  cuisine: FoodCuisine.nullable(),
  // 그때 그 끼니의 대표 사진(있으면). 복사해서 쓰려면 photoCopy 를 부른다.
  photoToken: z.string().nullable(),
});
export type RecentMealItemResultType = z.infer<typeof RecentMealItemResult>;

// 입력 화면 빠른 추가 — 최근 90일 내가 자주 먹은 음식(끼니 우선) + 기록이 적을 때 채우는 기본 목록(공기밥·김치…).
// 누르면 그대로 항목이 되도록 카탈로그 연결·분류와 지난번 양·주식/반찬 구분을 함께 준다.
export const FrequentMealItemsQuery = z.object({
  slot: MealSlot.optional(),
  limit: z.coerce.number().int().min(1).max(20).default(12),
  // 음식 찾기 — 이름에 이 말이 든 내 기록만(최근 1년). 기본 목록도 이름이 맞는 것만.
  q: z.string().trim().min(1).max(40).optional(),
});
export type FrequentMealItemsQueryType = z.infer<typeof FrequentMealItemsQuery>;

export const FrequentMealItem = z.object({
  name: z.string(),
  foodId: z.string().nullable(),
  dishType: FoodDishType.nullable(),
  mainIngredient: FoodMainIngredient.nullable(),
  cuisine: FoodCuisine.nullable(),
  // 기록이 2번 이상이면 다수결, 1번뿐이면(기본 목록 음식은 기본값, 아니면 그 기록) 따른다.
  isMain: z.boolean(),
  portion: MealPortion.nullable(),
  servings: z.number().positive().nullable(),
  portionSource: MealPortionSource.nullable(),
  // 최근 90일 이 음식을 먹은 끼니 수. 기본 목록에서 채운 항목은 0.
  count: z.number().int().nonnegative(),
  lastEatenDate: DateString.nullable(),
  from: z.enum(['history', 'default']),
  // 넣으면 붙을 열량 — 내 기록은 지난번 그 양 그대로의 값, 기본 목록은 반찬 1인분. 모르면 null.
  kcal: z.number().nullable().optional(),
  // 지난번에 건강식단 레시피에서 재료를 빼거나 바꿨으면 그 고름 — kcal 이 그대로의 값이라 함께 싣는다.
  recipe: MealItemRecipe.nullable().optional(),
});
export type FrequentMealItemType = z.infer<typeof FrequentMealItem>;

export const FrequentMealItemsResult = z.object({ items: z.array(FrequentMealItem) });
export type FrequentMealItemsResultType = z.infer<typeof FrequentMealItemsResult>;

// 같이 먹은 것 묻기(2026-12-22) — 손으로 적은 끼니는 반찬·우유·과일이 빠지기 쉬워, 저장 전에 한 번 묻는다. 먹은 것은 누르면 항목이
// 되고, 안 먹었으면 '없음'이 기록(MealEntry.noExtras)에 남아 영양소 점검이 '안 적은 것'과 '안 먹은 것'을 가른다.
export const MealExtrasQuery = z.object({
  date: DateString,
  // 고치는 중인 기록 — 그날 이미 아는 것을 셀 때 뺀다(제 답을 '이미 앎'으로 보지 않게).
  exclude: z.string().trim().min(1).max(64).optional(),
});
export type MealExtrasQueryType = z.infer<typeof MealExtrasQuery>;

export const MealExtrasResult = z.object({
  date: DateString,
  // 그날 다른 기록으로 이미 아는 것(dairy·fruit) — 그 음식이 있거나 '없음'이라고 답했다. 다시 묻지 않는다.
  known: z.array(MealExtraKind),
  // 칩으로 낼 음식 — 내가 자주 곁들인 것이 먼저, 나머지는 흔한 것(과일은 제철). 모두 곁들임(isMain=false)으로 들어간다.
  choices: z.object({
    side: z.array(FrequentMealItem),
    dairy: z.array(FrequentMealItem),
    fruit: z.array(FrequentMealItem),
  }),
});
export type MealExtrasResultType = z.infer<typeof MealExtrasResult>;

// 지난 기록에 한꺼번에 답하기(2026-12-25) — 영양 탭이 '기록상 부족'을 단정하지 않을 때, 평균에 넣은 지난날 가운데 곁들인 것을 다
// 모르는 날을 모아 '없음'을 한 번에 남긴다. 날을 고르는 셈은 영양소 점검과 같다(오늘은 아직 끝나지 않아 뺀다).
export const MealExtrasPendingQuery = z.object({
  days: z.coerce.number().int().min(7).max(28).default(14),
});
export type MealExtrasPendingQueryType = z.infer<typeof MealExtrasPendingQuery>;

export const MealExtrasPendingMeal = z.object({
  id: z.string(),
  slot: MealSlot,
  // 끼니에 든 음식 이름(적은 차례) — 어느 끼니인지 알아보게.
  names: z.array(z.string()),
});
export type MealExtrasPendingMealType = z.infer<typeof MealExtrasPendingMeal>;

export const MealExtrasPendingDay = z.object({
  date: DateString,
  // 반찬을 모르는 끼니 — 밥·국·찌개를 손으로 적었고 반찬도 '없음' 답도 없다(먹은 시각 순).
  meals: z.array(MealExtrasPendingMeal),
  // 그날 아직 모르는 우유·과일(dairy·fruit) — 그 음식도 '없음' 답도 없다.
  dayKinds: z.array(MealExtraKind),
  // 우유·과일 답을 남길 기록 — 그날 마지막 끼니. dayKinds 가 비면 null.
  dayEntryId: z.string().nullable(),
});
export type MealExtrasPendingDayType = z.infer<typeof MealExtrasPendingDay>;

export const MealExtrasPendingResult = z.object({
  from: DateString,
  to: DateString,
  // 영양소 점검과 같은 셈 — 평균에 넣은 날, 그중 곁들인 것까지 아는 날, 알아야 하는 날(평균에 넣은 날의 70%).
  analyzedDays: z.number().int(),
  extrasKnownDays: z.number().int(),
  neededDays: z.number().int(),
  // 평균에 넣은 지난날(오늘 빼고) 가운데 곁들인 것을 다 모르는 날 — 최근 날부터.
  days: z.array(MealExtrasPendingDay),
});
export type MealExtrasPendingResultType = z.infer<typeof MealExtrasPendingResult>;

// 기록 하나에 남기거나 뺄 '없음' 답. 우유·과일(하루에 한 번)은 그날 아무 기록에 남겨도 같다 — 답할 날 목록이 dayEntryId 를 준다.
export const MealExtrasAnswer = z
  .object({
    entryId: z.string().trim().min(1).max(64),
    kinds: z.array(MealExtraKind).min(1).max(MealExtraKind.options.length),
  })
  .strict();
export type MealExtrasAnswerType = z.infer<typeof MealExtrasAnswer>;

// set 은 답을 더하고(그 종류의 음식이 든 기록에는 남지 않는다 — 음식이 이긴다), clear 는 뺀다. 각각 한 번에 최대 이만큼 기록 —
// 답할 날 목록(최대 28일)을 통째로 한 번에 보낼 수 있게 하루 기록 상한까지 담는다.
export const MEAL_EXTRAS_BATCH_MAX = 28 * MEAL_MAX_ENTRIES_PER_DAY;
export const MealExtrasBatchInput = z
  .object({
    set: z.array(MealExtrasAnswer).max(MEAL_EXTRAS_BATCH_MAX).optional(),
    clear: z.array(MealExtrasAnswer).max(MEAL_EXTRAS_BATCH_MAX).optional(),
  })
  .strict();
export type MealExtrasBatchInputType = z.infer<typeof MealExtrasBatchInput>;

export const MealExtrasBatchResult = z.object({
  // 이번에 새로 남긴 답(기록마다) — 되돌리기는 이 목록을 clear 로 보낸다(전부터 있던 답은 건드리지 않게).
  added: z.array(MealExtrasAnswer),
  // 답을 뺀 기록 수.
  cleared: z.number().int().nonnegative(),
});
export type MealExtrasBatchResultType = z.infer<typeof MealExtrasBatchResult>;

export const MealItemInput = z.object({
  name: z.string().trim().min(1).max(60),
  foodId: z.string().max(64).nullable().optional(),
  dishType: FoodDishType.nullable().optional(),
  mainIngredient: FoodMainIngredient.nullable().optional(),
  cuisine: FoodCuisine.nullable().optional(),
  portion: MealPortion.nullable().optional(),
  // 사용자가 직접 아는 경우에만 넣는 인분 수. 사진으로 g/인분을 자동 추정하지 않는다.
  servings: z.number().finite().min(0.25).max(10).nullable().optional(),
  portionSource: MealPortionSource.nullable().optional(),
  isMain: z.boolean().default(true),
  confidence: z.number().min(0).max(1).nullable().optional(),
  recognitionDishId: z.string().trim().min(1).max(64).nullable().optional(),
  selectedCandidateRank: z.number().int().min(0).max(2).nullable().optional(),
  catalogMatchedBy: z
    .enum(['food_id', 'normalized_name', 'alias', 'fuzzy', 'none'])
    .nullable()
    .optional(),
  catalogMatchScore: z.number().finite().min(0).max(1).nullable().optional(),
  source: MealItemSource.default('manual'),
  // 식당 메뉴에서 넣은 항목의 그 집 메뉴명·가격(원). 서버는 받은 값을 그대로 스냅샷으로 남긴다(식당과 대조하지 않는다).
  menuName: z.string().trim().min(1).max(MEAL_MENU_NAME_MAX).nullable().optional(),
  menuPrice: z.number().int().min(0).max(MEAL_MENU_PRICE_MAX).nullable().optional(),
  // 건강식단 레시피에서 뺀 재료·바꾼 재료 — 값은 서버가 센다. null 은 레시피 그대로(또는 레시피 음식이 아님), 보내지 않으면
  // (이 칸을 모르는 옛 앱) 고치는 기록에 남아 있던 고름을 지키고 새 기록이면 없는 것으로 본다.
  recipe: MealRecipePick.nullable().optional(),
});
export type MealItemInputType = z.infer<typeof MealItemInput>;

// ── 식당 메뉴에서 넣기 ──────────────────────────────────────────────────────
// 기록에 식당(placeId)이 정해지면 그 집 등록 메뉴를 "넣을 음식"으로 바꿔 준다. 메뉴명은 그 집 표기 그대로,
// foods 는 기록에 들어갈 항목 — 메뉴 칼로리 규칙 엔진이 카탈로그 음식으로 이은 표준명·분류·1인분 열량이다.
// 보통 하나이고, 구성이 이름에 드러난 세트("돈가스 + 우동")는 구성요소 수만큼 온다. 카탈로그로 못 이은 메뉴는
// 다듬은 메뉴명 그대로(foodId null) — 자유 입력과 같이 저장할 때 서버가 다시 맞춰 본다.
//
// 코스·세트처럼 이름만으로는 알 수 없는 메뉴는 설명에 적힌 구성을 읽어 준다("춘권샐러드 + 유산슬 + (짜장,짬뽕 택1)").
// 정해진 구성은 foods 로, 그중 하나를 고르는 묶음은 choices 로 온다 — 화면은 묶음마다 하나를 고르게 한 뒤 넣는다.
// 구성은 서버가 한 번 읽어 저장해 두는 값이라, 처음 보는 식당이면 읽는 동안 pending 이 true 다(잠시 뒤 다시 부른다).

export const MealPlaceMenusQuery = z.object({
  placeId: z.string().trim().min(1).max(64),
});
export type MealPlaceMenusQueryType = z.infer<typeof MealPlaceMenusQuery>;

export const MealPlaceMenuFood = z.object({
  name: z.string(),
  foodId: z.string().nullable(),
  dishType: FoodDishType.nullable(),
  mainIngredient: FoodMainIngredient.nullable(),
  cuisine: FoodCuisine.nullable(),
  // 김치·나물·음료는 곁들임으로 들어간다(빠른 추가·음식 찾기와 같은 기준).
  isMain: z.boolean(),
  // 넣으면 붙을 열량(저장 때와 같은 계산, portion 이 있으면 그 양만큼). 모르면 null.
  kcal: z.number().nullable(),
  // 넣을 때의 양 — 코스 구성은 여러 접시를 조금씩 먹으니 'small'. 없으면 1인분.
  portion: MealPortion.optional(),
});
export type MealPlaceMenuFoodType = z.infer<typeof MealPlaceMenuFood>;

// 그중 하나만 먹는 묶음("식사: 짜장면 / 짬뽕").
export const MealPlaceMenuChoice = z.object({
  // 묶음이 무엇인지("식사") — 메뉴에 적혀 있지 않으면 null.
  label: z.string().nullable(),
  options: z.array(MealPlaceMenuFood).min(2),
});
export type MealPlaceMenuChoiceType = z.infer<typeof MealPlaceMenuChoice>;

export const MealPlaceMenu = z.object({
  menuName: z.string(),
  // 원 단위. "가격 변동"·범위 표기처럼 한 값이 아니면 null.
  price: z.number().int().nonnegative().nullable(),
  // 그 집 대표 메뉴 표시.
  recommend: z.boolean(),
  // 넣을 음식. choices 가 없으면 하나 이상이고, 고르는 것만 있는 메뉴("냉면(물/비빔)")는 비어 있다.
  foods: z.array(MealPlaceMenuFood),
  // 고르는 묶음 — 있으면 묶음마다 하나를 골라(또는 안 먹음) foods 와 함께 넣는다.
  choices: z.array(MealPlaceMenuChoice).optional(),
  // 식당이 등록한 메뉴가 아니라 메뉴판 사진에서 AI 가 읽은 메뉴면 있다. uploadedOn 은 사진을 올린 날('YYYY-MM-DD', 모르면 null).
  fromMenuBoard: z.object({ uploadedOn: z.string().nullable() }).optional(),
});
export type MealPlaceMenuType = z.infer<typeof MealPlaceMenu>;

export const MealPlaceMenusResult = z.object({
  placeId: z.string(),
  placeName: z.string(),
  // 식당이 올린 순서 그대로(같은 이름은 한 번만). 그 뒤에 메뉴판 사진에서 찾은 메뉴(fromMenuBoard)가 이어진다.
  menus: z.array(MealPlaceMenu),
  // 메뉴 설명의 구성을 읽거나 모르는 열량을 찾는 중 — 몇 초 뒤 다시 부르면 구성으로 풀리고 열량이 채워져 온다.
  pending: z.boolean().optional(),
});
export type MealPlaceMenusResultType = z.infer<typeof MealPlaceMenusResult>;

export const MealEntry = z.object({
  id: z.string(),
  // UTC ISO. 표시·정렬은 이 값, 날짜 그룹은 eatenDate 를 쓴다(시간대 경계 오표시 방지).
  eatenAt: z.string(),
  eatenDate: DateString,
  slot: MealSlot,
  mealType: MealType.nullable(),
  placeId: z.string().nullable(),
  placeName: z.string().nullable(),
  memo: z.string().nullable(),
  source: MealEntrySource,
  // 추천에서 시작한 기록이면 원본 추천 id. 추천 이력이 정리돼도 출처 분석을 위해 스냅샷으로 남긴다.
  originRecommendationId: z.string().nullable(),
  // '같이 먹은 것'에 '없음'이라고 답한 종류 — side 는 이 끼니의 반찬, dairy·fruit 는 그날(eatenDate)의 우유·과일. 빈 목록은 답하지 않은
  // 것이지 안 먹었다는 뜻이 아니다. 그 종류의 음식이 이 기록에 있으면 서버가 뺀다.
  noExtras: z.array(MealExtraKind).optional(),
  items: z.array(MealItem),
  photos: z.array(MealPhoto),
  // 인식 원본(모델·버전·후보)을 확정 후에도 보존 — 인식 품질 측정용. 목록에선 생략(null).
  recognition: MealRecognitionSnapshot.nullable(),
  // 사진 보존 정책으로 바이너리를 정리한 시각. 텍스트 기록은 그대로 남는다.
  photoPurgedAt: z.string().datetime({ offset: true }).nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type MealEntryType = z.infer<typeof MealEntry>;

export const CreateMealEntryInput = z.object({
  eatenAt: z.string().datetime({ offset: true }),
  eatenDate: DateString,
  slot: MealSlot,
  mealType: MealType.nullable().optional(),
  placeId: z.string().max(64).nullable().optional(),
  placeName: z.string().max(120).nullable().optional(),
  memo: z.string().max(500).nullable().optional(),
  source: MealEntrySource.default('manual'),
  // 실제 추천 소유자·후보 검증은 서버가 수행한다.
  originRecommendationId: z.string().trim().min(1).max(64).nullable().optional(),
  // '같이 먹은 것'에 '없음'이라고 답한 종류(MealEntry.noExtras). 수정할 때 보내지 않으면 그대로 둔다.
  noExtras: z.array(MealExtraKind).max(MealExtraKind.options.length).optional(),
  items: z.array(MealItemInput).min(1).max(MEAL_MAX_ITEMS_PER_ENTRY),
  // 업로드로 받은 사진 토큰(순서 = 표시 순서).
  photoTokens: MealPhotoTokenList.default([]),
  // 인식 결과 원본 보존용(선택).
  recognition: CreateMealRecognitionSnapshot.nullable().optional(),
});
export type CreateMealEntryInputType = z.infer<typeof CreateMealEntryInput>;

// 수정 — items/photoTokens 를 보내면 전량 교체(부분 패치 아님. 편집 화면이 항상 전체를 들고 있다).
export const UpdateMealEntryInput = CreateMealEntryInput.partial().omit({
  recognition: true,
  // 생성 출처와 추천 원본 연결은 수정으로 바꾸지 않는다.
  source: true,
  originRecommendationId: true,
});
export type UpdateMealEntryInputType = z.infer<typeof UpdateMealEntryInput>;

const boolParam = z
  .enum(['1', '0', 'true', 'false'])
  .optional()
  .transform((v) => (v === undefined ? undefined : v === '1' || v === 'true'));

export const ListMealEntriesQuery = z.object({
  from: DateString.optional(),
  to: DateString.optional(),
  slot: MealSlot.optional(),
  mealType: MealType.optional(),
  source: MealEntrySource.optional(),
  // 음식명·장소·메모를 함께 찾는다. 서버 페이지네이션 전에 적용해야 누적 기록 검색이 된다.
  q: z.string().trim().min(1).max(80).optional(),
  // 커서 = 직전 페이지 마지막 항목의 eatenAt+id 를 담은 opaque 토큰. 클라이언트는 해석하지
  // 말고 응답의 nextCursor 를 그대로 돌려준다. 전환 전 ISO eatenAt 커서도 서버가 허용한다.
  cursor: z.string().max(512).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(30),
  // 사진 URL 이 필요 없는 목록에서 페이로드를 줄이려는 용도.
  withPhotos: boolParam,
});
export type ListMealEntriesQueryType = z.infer<typeof ListMealEntriesQuery>;

export const ListMealEntriesResult = z.object({
  items: z.array(MealEntry),
  nextCursor: z.string().nullable(),
});
export type ListMealEntriesResultType = z.infer<typeof ListMealEntriesResult>;

// 달력 — 월 단위 날짜별 요약(끼니 채움 표시).
export const MealCalendarQuery = z.object({ month: MonthString });
export type MealCalendarQueryType = z.infer<typeof MealCalendarQuery>;

export const MealCalendarResult = z.object({
  month: MonthString,
  days: z.array(
    z.object({
      date: DateString,
      count: z.number().int(),
      slots: z.array(MealSlot),
      hasPhoto: z.boolean(),
      // 그날 항목 영양 스냅샷의 열량 합(값이 있는 항목만 — 목록 카드의 "약 N kcal"과 같은 규칙). 하나도 없으면 null.
      kcal: z.number().nullable(),
    }),
  ),
});
export type MealCalendarResultType = z.infer<typeof MealCalendarResult>;

// ── 사진 ────────────────────────────────────────────────────────────────────

export const UploadMealPhotoResult = z.object({
  token: MealPhotoToken,
  // JWT 필요한 경로 — <img src> 로 직접 못 쓴다(훅이 blob 으로 받는다).
  previewUrl: z.string(),
  thumbUrl: z.string(),
  width: z.number().int().nullable(),
  height: z.number().int().nullable(),
  byteSize: z.number().int(),
});
export type UploadMealPhotoResultType = z.infer<typeof UploadMealPhotoResult>;

// ── 사진 인식 ───────────────────────────────────────────────────────────────

export const RecognizeMealInput = z.object({
  photoTokens: z.array(MealPhotoToken).min(1).max(MEAL_MAX_PHOTOS_PER_ENTRY),
  // 장소를 알면 그 식당 등록 메뉴를 힌트로 준다(영수증 추출의 menuNames 패턴).
  placeId: z.string().max(64).nullable().optional(),
  slot: MealSlot.nullable().optional(),
});
export type RecognizeMealInputType = z.infer<typeof RecognizeMealInput>;

export const RecognizeMealResult = z
  .object({
    dishes: RecognitionDishes,
    model: RecognitionModel,
    promptVersion: RecognitionVersion,
    // 인식은 됐지만 사용자 확인이 필요한 상황(빈 결과·저신뢰 다수 등).
    warning: z.string().max(500).nullable(),
  })
  .strict();
export type RecognizeMealResultType = z.infer<typeof RecognizeMealResult>;

// ── 통계 ────────────────────────────────────────────────────────────────────

export const MealStatsQuery = z.object({
  from: DateString,
  to: DateString,
});
export type MealStatsQueryType = z.infer<typeof MealStatsQuery>;

const CountBucket = z.object({ key: z.string(), label: z.string(), count: z.number().int() });

// 통계 화면의 결정적 행동 인사이트. key 는 문구가 바뀌어도 분석·접근성 테스트에서 같은
// 관찰을 식별할 수 있도록 고정한다. 의료·영양 목표가 아니라 사용자가 남긴 기록만 설명한다.
export const MealBehaviorInsight = z
  .object({
    key: z.enum([
      'getting-started',
      'weekly-activity',
      'weekly-repeat',
      'weekly-balance',
      'recommendation-follow-through',
      'weekly-pattern-sample',
    ]),
    tone: z.enum(['info', 'positive', 'attention']),
    title: z.string().min(1).max(60),
    detail: z.string().min(1).max(240),
  })
  .strict();
export type MealBehaviorInsightType = z.infer<typeof MealBehaviorInsight>;

export const MealStatsResult = z.object({
  from: DateString,
  to: DateString,
  entryCount: z.number().int(),
  itemCount: z.number().int(),
  // 기록이 있는 날 수 / 기간 일수.
  recordedDays: z.number().int(),
  totalDays: z.number().int(),
  bySlot: z.array(CountBucket),
  // 분류 분포(주식만) — 그 분류의 주식이 든 끼니 수. 한 끼에 튀김 주식이 둘(오징어튀김+치킨)이어도 한 끼다(2026-12-25 — 전에는
  // 주식 항목 수라 막대 이름 '끼니 수'와 어긋났다).
  byDishType: z.array(CountBucket),
  byMainIngredient: z.array(CountBucket),
  byCuisine: z.array(CountBucket),
  byMealType: z.array(CountBucket),
  // 자주 먹은 음식(주식 기준) — 이 기간에 두 번 이상 먹은 것만, 이름 정규화로 묶는다. count 는 그 음식을 주식으로 먹은 끼니 수
  // (같은 날 점심·저녁이면 둘 — 2026-12-25, 전에는 먹은 날 수였다).
  topFoods: z.array(
    z.object({ name: z.string(), count: z.number().int(), lastEatenDate: DateString }),
  ),
  // 같은 음식을 7일 안에 다시 먹은 비율(0~1) — "겹침" 지표.
  repeatRate: z.number(),
  // 연속 기록 일수 — 고른 기간과 상관없이 오늘(오늘 기록 전이면 어제)부터 거꾸로 센다.
  streakDays: z.number().int(),
  // 날짜별 끼니 수 — 막대 그래프용.
  byDate: z.array(z.object({ date: DateString, count: z.number().int() })),
  // 최근 7일과 그 직전 7일을 중심으로 만든 기록 기반 관찰. 표본이 적어도 시작 안내 1개를 준다.
  insights: z.array(MealBehaviorInsight).min(1).max(5),
  // 영양 집계. 값이 있는 항목만 더하므로 **실제보다 적게** 나온다 — coverage 로 그 비율을 함께
  // 내려보내 UI 가 "78% 반영"이라고 밝히게 한다. 값이 하나도 없으면 평균은 null.
  nutrition: z.object({
    avgKcalPerDay: z.number().nullable(),
    avgProteinGPerDay: z.number().nullable(),
    avgSodiumMgPerDay: z.number().nullable(),
    // 영양 값이 있는 항목 / 전체 항목(0~1).
    coverage: z.number(),
    mainItemCoverage: z.number(),
    directCoverage: z.number(),
    estimatedCoverage: z.number(),
    // 주식 기준 근거가 부족하면 평균을 null로 숨긴다.
    averageReliable: z.boolean(),
    itemsWithNutrition: z.number().int(),
    itemsDirect: z.number().int(),
    itemsEstimated: z.number().int(),
  }),
  recommendation: z.object({
    // 추천 후보를 고른 횟수 / 실제 기록까지 마친 횟수 / 평가한 횟수.
    chosenCount: z.number().int(),
    loggedCount: z.number().int(),
    ratedCount: z.number().int(),
    // loggedCount / chosenCount. 선택이 없으면 0.
    acceptanceRate: z.number().min(0).max(1),
    shownCount: z.number().int(),
    dismissedCount: z.number().int(),
    candidateRatedCount: z.number().int(),
    // 선택/노출, 실제 기록/노출. shown 이벤트가 없던 구버전 기간은 0.
    pickRate: z.number().min(0).max(1),
    loggedFromShownRate: z.number().min(0).max(1),
  }),
});
export type MealStatsResultType = z.infer<typeof MealStatsResult>;

// ── 통계 — 묶음별 영양 몫(2026-11-08) ─────────────────────────────────────────
// 조리 형태·주재료·요리 계통 묶음마다, 이 기간 내가 먹은 영양소 중 그 묶음이 채운 몫. 통계 막대를 열량·나트륨 기준으로
// 바꾸고, 막대에 올리면(누르면) 그 묶음의 영양 카드를 띄운다. 반찬도 그 묶음에 든다(몫을 다 더하면 100% — 통계 막대의
// '끼니 수'만 주식을 센다). 탄수화물·지방은 카탈로그 1인분의 열량당 비율 × 먹은 열량으로 어림한다.
export const MealGroupNutrient = z.object({
  // 'kcal'·'carb'·'protein'·'fat'·'sodium' 또는 영양소 점검 키(비타민·무기질).
  key: z.string(),
  label: z.string(),
  unit: z.string(),
  // 이 묶음이 채운 양(기간 합).
  amount: z.number(),
  // 이 기간 내가 먹은 그 영양소(값을 아는 기록) 중 이 묶음 몫, 0~1.
  share: z.number(),
});
export type MealGroupNutrientType = z.infer<typeof MealGroupNutrient>;

// 열량 구성 — 탄수화물·단백질·지방에서 온 열량의 비율(1g = 4·4·9kcal, 셋을 더하면 1). 셋을 다 아는 기록만으로 낸다 —
// 단백질은 거의 모든 기록에 있지만 탄수화물·지방은 일부라, 따로 더하면 탄수화물·지방을 모르는 묶음이 단백질 쪽으로 쏠린다.
export const MealMacroComposition = z.object({
  carb: z.number(),
  protein: z.number(),
  fat: z.number(),
  // 셋을 다 아는 기록 수.
  count: z.number().int(),
});
export type MealMacroCompositionType = z.infer<typeof MealMacroComposition>;

export const MealGroupNutrition = z.object({
  key: z.string(),
  label: z.string(),
  // 주식·반찬으로 먹은 횟수(항목 수) — 기록 수(카드 맨 아래 '기록 N개 중')와 정렬에 쓴다.
  mainCount: z.number().int(),
  sideCount: z.number().int(),
  // 이 묶음이 주식·반찬으로 든 끼니 수 — 카드 머리의 '주식 N끼'. mainMeals 는 통계 막대의 '끼니 수'와 같은 셈이다(2026-12-25).
  mainMeals: z.number().int(),
  sideMeals: z.number().int(),
  // 열량을 아는 항목 수 / 탄수화물·지방을 어림한 항목 수.
  knownCount: z.number().int(),
  macroKnownCount: z.number().int(),
  // 열량을 아는 항목 하나에 평균 열량.
  kcalPerItem: z.number().nullable(),
  // 열량·탄수화물·단백질·지방·나트륨 — 값을 아는 것만.
  nutrients: z.array(MealGroupNutrient),
  // 비타민·무기질 중 이 묶음이 열량 몫보다 크게 채운 것(최대 3, 몫이 큰 순).
  highlights: z.array(MealGroupNutrient),
  // 많이 먹은 음식(최대 4) — count 는 그 음식이 든 끼니 수(2026-12-25 전에는 항목 수).
  foods: z.array(z.object({ name: z.string(), count: z.number().int() })),
  // 이 묶음의 열량 구성 — 셋을 다 아는 기록이 없으면 null.
  composition: MealMacroComposition.nullable(),
});
export type MealGroupNutritionType = z.infer<typeof MealGroupNutrition>;

export const MealStatsNutritionResult = z.object({
  from: DateString,
  to: DateString,
  itemCount: z.number().int(),
  // 몫의 분모 — 이 기간 내가 먹은 양(값을 아는 기록 합).
  totals: z.array(MealGroupNutrient.omit({ share: true })),
  // 이 기간 내 열량 구성(내 평균) — 묶음 카드가 견준다.
  composition: MealMacroComposition.nullable(),
  byDishType: z.array(MealGroupNutrition),
  byMainIngredient: z.array(MealGroupNutrition),
  byCuisine: z.array(MealGroupNutrition),
});
export type MealStatsNutritionResultType = z.infer<typeof MealStatsNutritionResult>;

// ── 선호 설정 ───────────────────────────────────────────────────────────────

// 중요도 가중치 0~5. 키는 추천 점수 함수의 feature 이름과 1:1.
export const MealWeightKeys = [
  'variety',
  'taste',
  'balance',
  'health',
  'novelty',
  'weather',
  'convenience',
] as const;
export const MealWeights = z.object({
  // 겹침 피하기 — 최근 먹은 음식/분류 감점.
  variety: z.number().int().min(0).max(5),
  // 내 취향 — 자주 먹고 좋아요 한 음식 가점, 덜 선호 음식 감점.
  taste: z.number().int().min(0).max(5),
  // 골고루 — 주간 분류 분포가 고르게.
  balance: z.number().int().min(0).max(5),
  // 건강 — 튀김·야식·고나트륨·술 억제, 채소·단백질 가점.
  health: z.number().int().min(0).max(5),
  // 새로운 시도 — 안 먹어본 음식 포함.
  novelty: z.number().int().min(0).max(5),
  // 날씨·계절 적합.
  weather: z.number().int().min(0).max(5),
  // 간편함 — 집밥이면 조리 난이도, 외식이면 접근성.
  convenience: z.number().int().min(0).max(5),
});
export type MealWeightsType = z.infer<typeof MealWeights>;

export const MEAL_DEFAULT_WEIGHTS: MealWeightsType = {
  variety: 4,
  taste: 4,
  balance: 3,
  health: 2,
  novelty: 2,
  weather: 1,
  convenience: 2,
};

// 프리셋 — UI 슬라이더 프리필.
export const MEAL_WEIGHT_PRESETS: Record<string, { label: string; weights: MealWeightsType }> = {
  balanced: {
    label: '골고루',
    // 새로움은 낮게 — 3 이면 안 먹어 본 음식이 겹침 회피·균형 가산까지 받아 '새로운 도전'과 상위 10 이
    // 90~100% 같았다(2026-10-04 설정 점검). 골고루 = 먹던 음식 안에서도 덜 먹은 쪽.
    weights: {
      variety: 3,
      taste: 2,
      balance: 5,
      health: 2,
      novelty: 1,
      weather: 1,
      convenience: 1,
    },
  },
  taste: {
    label: '내 취향대로',
    weights: {
      variety: 2,
      taste: 5,
      balance: 2,
      health: 1,
      novelty: 1,
      weather: 1,
      convenience: 3,
    },
  },
  health: {
    label: '가볍게·건강',
    weights: {
      variety: 3,
      taste: 2,
      balance: 4,
      health: 5,
      novelty: 2,
      weather: 2,
      convenience: 2,
    },
  },
  novelty: {
    label: '새로운 도전',
    weights: {
      variety: 4,
      taste: 2,
      balance: 3,
      health: 2,
      novelty: 5,
      weather: 2,
      convenience: 1,
    },
  },
};

// 영양소 점검의 섭취기준용 성별(선택 입력).
export const MealSex = z.enum(['male', 'female']);
export type MealSexType = z.infer<typeof MealSex>;

export const MealPreference = z.object({
  weights: MealWeights,
  // 취향상 제외. 알레르기는 아래 구조화 목록으로 분리한다.
  excludedFoods: z.array(z.string()),
  allergens: z.array(MealAllergen),
  // 덜 선호 — 후보는 남기되 taste 점수를 강하게 낮춘다. 대안이 부족하면 추천될 수 있다.
  dislikedFoods: z.array(z.string()),
  likedFoods: z.array(z.string()),
  // 주로 하는 식사 유형(후보 풀 편성).
  mealTypes: z.array(MealType),
  // 기록·추천 대상 끼니.
  slots: z.array(MealSlot),
  // 영양소 점검의 섭취기준(성별·연령) — 선택. 없으면 성인 기준으로 보고 그렇다고 밝힌다.
  sex: MealSex.nullable().optional(),
  birthYear: z.number().int().nullable().optional(),
  onboarded: z.boolean(),
  updatedAt: z.string(),
});
export type MealPreferenceType = z.infer<typeof MealPreference>;

export const UpdateMealPreferenceInput = z.object({
  weights: MealWeights.optional(),
  excludedFoods: z.array(z.string().trim().min(1).max(40)).max(50).optional(),
  allergens: z.array(MealAllergen).max(MealAllergen.options.length).optional(),
  dislikedFoods: z.array(z.string().trim().min(1).max(40)).max(50).optional(),
  likedFoods: z.array(z.string().trim().min(1).max(40)).max(50).optional(),
  mealTypes: z.array(MealType).max(5).optional(),
  slots: z.array(MealSlot).min(1).max(5).optional(),
  sex: MealSex.nullable().optional(),
  birthYear: z.number().int().min(1900).max(2100).nullable().optional(),
  onboarded: z.boolean().optional(),
});
export type UpdateMealPreferenceInputType = z.infer<typeof UpdateMealPreferenceInput>;

// ── 영양소 점검·영양제 조언 ─────────────────────────────────────────────────
// 식단 기록(최근 N일)의 하루 평균 섭취를 2020 한국인 영양소 섭취기준과 견준다. 판단은 서버 코드가, 조언 문장은
// 텍스트 LLM(purpose meal-supplement)이 쓴다. 진단이 아니라 기록으로 본 추정이다.

export const MealNutrientKey = z.enum([
  'protein',
  'fiber',
  'calcium',
  'iron',
  'potassium',
  'vitaminA',
  'vitaminD',
  'thiamin',
  'riboflavin',
  'niacin',
  'vitaminC',
  'sodium',
  // 2026-11-07 — K-FIND 식품영양성분 DB 전체판(음식 DB)·국가표준식품성분표로 점검에 추가.
  'magnesium',
  'zinc',
  'folate',
]);
export type MealNutrientKeyType = z.infer<typeof MealNutrientKey>;

//  low        평균필요량(또는 충분섭취량의 70%)보다 적다 — 부족할 가능성이 높다.
//  borderline 평균필요량은 넘지만 권장섭취량(충분섭취량)보다 적다.
//  ok         권장섭취량(충분섭취량) 이상.
//  high       상한섭취량 초과(나트륨은 만성질환위험감소섭취량 초과).
//  unknown    영양 정보가 있는 기록이 적어 판단을 미룬다.
export const MealNutrientStatus = z.enum(['low', 'borderline', 'ok', 'high', 'unknown']);
export type MealNutrientStatusType = z.infer<typeof MealNutrientStatus>;

export const MealNutrientResult = z.object({
  key: MealNutrientKey,
  label: z.string(),
  unit: z.string(),
  intakePerDay: z.number().nullable(),
  // 견준 기준 — rni 권장섭취량 · ai 충분섭취량 · cdrr 만성질환위험감소섭취량(나트륨).
  reference: z.object({
    kind: z.enum(['rni', 'ai', 'cdrr']),
    amount: z.number(),
    ear: z.number().nullable(),
  }),
  upperLimit: z.number().nullable(),
  // intakePerDay ÷ reference.amount × 100.
  percent: z.number().nullable(),
  // 먹은 양 대비 기준의 배수(1 = 기준) — 지금 식단 그대로 하루 필요 열량을 채우면 기준의 몇 배인지(영양소 ÷ 그 값을 아는 기록의
  // 열량을 기준 ÷ 필요 열량과 견준다). 하루 양(percent)은 기록한 끼니 수를 따라가 식단의 구성을 못 본다 — 통계 한눈에의 축
  // 판정, 추천의 '나트륨 많음' 신호, 영양 탭 한 끼 제안이 이 값을 쓴다. 판정(status)은 그대로 하루 양 기준이다.
  // 정보가 모자라면 null, 저장된 옛 점검 스냅샷에는 없어 기본 null(2026-11-27).
  byEnergyRatio: z.number().nullable().default(null),
  // 이 영양소 값이 있는 기록의 열량 비율(0~1).
  coverage: z.number(),
  status: MealNutrientStatus,
  // 양을 채운 셈으로도 모자란지(low·borderline 이고 recordGap 이 아님) — 조언 대상.
  supplementCandidate: z.boolean(),
  // low·borderline 인데 먹는(기록된) 양이 적은 탓인지 — 화면은 '부족' 대신 '양이 적어서'로 보인다(판정 status 는 그대로,
  // 2026-11-07). 열량을 필요량만큼(최대 2배) 채우면 기준에 닿거나, 기록 열량이 필요량의 85% 아래이고 채우면 '부족' 선
  // (평균필요량·충분섭취량의 70%)은 넘는다(2026-12-22 — 전에는 채워서 기준의 91% 인 식이섬유도 31% 인 비타민 D 와 같은
  // '부족'이었다). 저장된 옛 점검 스냅샷에는 없어 기본 false.
  recordGap: z.boolean().default(false),
  // low 이고 recordGap 도 아닌데 기록 열량이 너무 적어(energy.sparse) 단정하지 않는다 — 화면은 '기록상 부족'(2026-12-22).
  tentative: z.boolean().default(false),
  // 그 짝 — 줄일 영양소(나트륨, 기준 cdrr)가 기준 안(ok)인데 기록 열량이 너무 적어(energy.sparse) 단정하지 않는다. 안 적은 끼니·반찬이
  // 더해지면 넘을 수 있어서다 — 화면은 '기록상 기준 안'(2026-12-25). 판정(status)·영양제 조언·추천은 이 값을 보지 않는다.
  // 저장된 옛 점검 스냅샷에는 없어 기본 false.
  okTentative: z.boolean().default(false),
  // 내 기록에서 이 영양소를 가장 많이 준 음식.
  topSources: z.array(z.string()),
  // 흔한 한 끼 중 열량에 비해 이 영양소가 많은 음식(1인분이 기준의 25% 이상, 알레르기·제외 음식, 짜고 무거운 음식 뺀다).
  foodSuggestions: z.array(z.string()),
  // 흔한 곁들임(과일·나물·유제품…) 중 1회 분량이 기준의 15% 이상인 것 — 비타민 C·엽산처럼 끼니 음식으로는 잘 안
  // 채워지는 영양소용. 옛 스냅샷에는 없어 기본 [].
  sideSuggestions: z.array(z.string()).default([]),
  // 이 영양소가 많은 흔한 음식(과일·유제품 포함, 일반 영양 상식).
  typicalFoods: z.array(z.string()),
  note: z.string().nullable(),
});
export type MealNutrientResultType = z.infer<typeof MealNutrientResult>;

export const MealNutritionAnalysis = z.object({
  from: DateString,
  to: DateString,
  days: z.number().int(),
  // 두 끼 이상 기록한 날 — 평균은 이 날들로만 낸다(한 끼만 적은 날이 부족해 보이지 않게).
  analyzedDays: z.number().int(),
  // 그중 반찬·우유·과일까지 아는 날(먹었거나 '없음'이라고 답함) — 이런 날이 70% 를 넘으면 기록 열량이 적어도 '안 적은 것이 있을지
  // 모른다'고 보지 않는다(energy.sparse 가 꺼진다). 옛 스냅샷에는 없어 기본 0(2026-12-22).
  extrasKnownDays: z.number().int().default(0),
  mealCount: z.number().int(),
  profile: z.object({
    sex: MealSex.nullable(),
    ageGroup: z.string(),
    basis: z.enum(['user', 'default']),
  }),
  energy: z.object({
    intakePerDay: z.number().nullable(),
    requirement: z.number(),
    percent: z.number().nullable(),
    // 기록 열량이 필요량의 60% 아래 — 누워만 있어도 쓰는 열량 수준이라 먹은 것이 다 적힌 기록으로 보기 어렵다. 부족을 단정하지
    // 않고(nutrients[].tentative) 영양제 조언도 모자란 양을 말하지 않는다. 곁들인 것까지 아는 날이 대부분이면(extrasKnownDays) 정말
    // 그만큼 먹은 것으로 보고 false 다. 옛 스냅샷에는 없어 기본 false(2026-12-22).
    sparse: z.boolean().default(false),
  }),
  // 열량 기준 영양 정보(비타민·무기질) 보유 비율(0~1).
  coverage: z.number(),
  status: z.enum(['ok', 'insufficient']),
  insufficientReason: z.string().nullable(),
  nutrients: z.array(MealNutrientResult),
  // 식단 데이터에 (거의) 없어 판단할 수 없는 영양소(비타민 B6·B12·E·K·오메가-3·요오드·셀레늄).
  notMeasured: z.array(z.string()),
  notes: z.array(z.string()),
});
export type MealNutritionAnalysisType = z.infer<typeof MealNutritionAnalysis>;

export const MealNutritionQuery = z.object({
  days: z.coerce.number().int().min(7).max(28).default(14),
});
export type MealNutritionQueryType = z.infer<typeof MealNutritionQuery>;

// ── 통계 — 영양소별 하루 평균·흐름·많이 준 음식(2026-11-08) ──────────────────────
// 고른 기간(통계의 1주·1달·3달)을 영양소 점검과 같은 셈으로 본다 — 두 끼 이상 기록한 날의 하루 평균, 같은 섭취기준·판정.
// 점검에 없는 탄수화물·당류·지방·포화지방·콜레스테롤은 카탈로그 값으로 어림하고 판정 없이 양과 열량 중 비율만 준다.
export const MealStatsNutrientKey = z.enum([
  'kcal',
  'carb',
  'sugar',
  'fat',
  'saturatedFat',
  'cholesterol',
  ...MealNutrientKey.options,
]);
export type MealStatsNutrientKeyType = z.infer<typeof MealStatsNutrientKey>;

export const MealStatsNutrientRow = z.object({
  key: MealStatsNutrientKey,
  label: z.string(),
  unit: z.string(),
  // core = 위 묶음(열량·탄수화물·당류·단백질·지방·포화지방·나트륨·콜레스테롤 — 이 차례로 온다), micro = 식이섬유·비타민·무기질.
  group: z.enum(['core', 'micro']),
  // 하위 줄 — 당류는 탄수화물, 포화지방은 지방 아래.
  parent: MealStatsNutrientKey.nullable(),
  // 두 끼 이상 기록한 날의 하루 평균 — 값을 아는 기록만 더해 실제보다 적을 수 있다(coverage 로 그 비율을 밝힌다).
  intakePerDay: z.number().nullable(),
  // 두 끼 이상 기록한 날의 기록 열량 중 이 영양소 값을 아는 비율(0~1).
  coverage: z.number(),
  // 양 기준 — eer 필요추정량(열량) · rni 권장섭취량 · ai 충분섭취량 · cdrr 만성질환위험감소섭취량(나트륨). 없으면 null.
  reference: z.object({ kind: z.enum(['eer', 'rni', 'ai', 'cdrr']), amount: z.number() }).nullable(),
  // intakePerDay ÷ reference.amount × 100.
  percent: z.number().nullable(),
  // 열량 중 이 영양소에서 온 비율(0~1, 1g = 탄수화물·단백질·당류 4kcal, 지방·포화지방 9kcal) — 기간의 모든 기록에서.
  energyShare: z.number().nullable(),
  // 에너지적정비율(2020 한국인 영양소 섭취기준) — 포화지방은 성인 7% 미만이라 max 만.
  energyRange: z.object({ min: z.number().nullable(), max: z.number().nullable() }).nullable(),
  // 영양 탭과 같은 판정(섭취기준이 있는 영양소만, 나머지는 null).
  status: MealNutrientStatus.nullable(),
  recordGap: z.boolean(),
  tentative: z.boolean(),
  // 영양 탭과 같은 '기록상 기준 안'(MealNutrientResult.okTentative). 옛 응답에는 없어 기본 false.
  okTentative: z.boolean().default(false),
  note: z.string().nullable(),
  // dates 와 같은 순서의 그날 합계 — 그날 값을 아는 기록이 없으면 null. 한 끼만 기록한 날도 값을 준다(평균에는 안 든다).
  daily: z.array(z.number().nullable()),
  // 기간의 모든 기록에서 이 영양소를 많이 준 음식(최대 5) — share 는 기간 합 중 몫, count 는 그 음식이 든 끼니 수(2026-12-25 전에는
  // 항목 수).
  topFoods: z.array(z.object({ name: z.string(), share: z.number(), count: z.number().int() })),
});
export type MealStatsNutrientRowType = z.infer<typeof MealStatsNutrientRow>;

// ── 통계 — 한눈에(2026-11-27) ───────────────────────────────────────────────────
// 영양소 줄의 판정(하루 양 ÷ 기준)은 식단이 아니라 기록한 양을 따라간다 — 같은 식단인데 하루 1.5끼를 적은 달은 나트륨이 87%
// ('충분'), 2끼를 적은 달은 141%('많음')였다. 한눈에는 **먹은 양 대비**(지금 식단 그대로 하루 필요 열량을 채우면 기준의 몇 배인지)
// 로 다섯 축을 판정하고, 축마다 영양으로 본 근거와 먹은 것으로 본 근거(끼니 단위 횟수)를 한 줄씩 붙인다. 영양소 줄의 판정은
// 그대로 두고(영양 탭과 같은 셈) 화면이 그 줄들을 이 축 아래로 묶는다.
//  salt     짠맛(나트륨)             — limit
//  fat      기름(지방·포화지방 비율)   — limit
//  produce  채소·과일(비타민 A·C·엽산·칼륨·식이섬유) — need
//  calcium  칼슘                     — need (비타민 D 는 음식만으로는 늘 낮아 판정에 넣지 않고 묶음에만 둔다)
//  protein  단백질                   — need
export const MealDietAxisKey = z.enum(['salt', 'fat', 'produce', 'calcium', 'protein']);
export type MealDietAxisKeyType = z.infer<typeof MealDietAxisKey>;

//  limit 축: ok(기준 안) · slightly_high(1~1.5배) · high(1.5배 넘음)
//  need  축: ok(충분) · slightly_low(70% 이상) · low(70% 미만)
//  unknown — 기록·정보가 모자라 판정하지 않는다.
export const MealDietVerdict = z.enum(['high', 'slightly_high', 'ok', 'slightly_low', 'low', 'unknown']);
export type MealDietVerdictType = z.infer<typeof MealDietVerdict>;

export const MealDietAxis = z.object({
  key: MealDietAxisKey,
  label: z.string(),
  // limit = 넘치면 줄일 것, need = 모자라면 채울 것.
  kind: z.enum(['limit', 'need']),
  verdict: MealDietVerdict,
  // 모자란 판정(low·slightly_low)인데 기록이 적어 단정하지 않는다 — 영양소 줄의 '기록상 부족'(tentative)과 같은 조건(2026-12-22).
  // 반찬·과일·우유를 안 적었을 수 있는 사람의 채소·과일·칼슘은 안 먹은 것인지 안 적은 것인지 모른다. 옛 응답에는 없어 기본 false.
  tentative: z.boolean().default(false),
  // 먹은 양 대비 기준의 배수(1 = 기준) — 하루 양이 이미 기준을 넘거나 채웠으면 그 배수. 판정하지 않았으면 null.
  ratio: z.number().nullable(),
  // 영양으로 본 근거 한 줄 — 두 기준을 함께 쓴다('이대로 하루 필요 열량만큼 먹으면 기준의 약 2배 · 기록한 하루 평균은 기준의 87%').
  // 같은 화면의 영양소 줄은 하루 양으로 판정해 '기준 안'이 될 수 있어서다(2026-12-25).
  nutrientNote: z.string().nullable(),
  // 먹은 것으로 본 근거 한 줄('국·찌개·면 32끼 · 라면 5끼') — 끼니 단위로 센다. 없는 것은 '0끼'가 아니라 '기록 없음'이고,
  // '없음'이라고 답한 날이 있으면 그 날 수('과일 안 먹은 날 10일').
  foodNote: z.string().nullable(),
  // 이 축 아래로 묶는 영양소 줄(rows 의 key, 보이는 차례).
  nutrients: z.array(MealStatsNutrientKey),
  // 판정을 정한 영양소 — 줄을 누르면 이 영양소의 흐름을 연다(기름은 지방·포화지방 중 더 넘친 쪽, 채소·과일은 가장 낮은 것 —
  // 2026-12-25, 전에는 묶음의 첫 줄이라 포화지방 탓인 '기름'이 지방을 열었다). 판정하지 않았으면 null.
  lead: MealStatsNutrientKey.nullable().default(null),
});
export type MealDietAxisType = z.infer<typeof MealDietAxis>;

export const MealDietSummary = z.object({
  // 한 줄 결론 — 판정하지 않았으면 null.
  headline: z.string().nullable(),
  // 기록한 날의 하루 끼니 수와 한 끼 평균 열량(기간의 모든 기록) — 기록이 없으면 null.
  mealsPerDay: z.number().nullable(),
  kcalPerMeal: z.number().nullable(),
  axes: z.array(MealDietAxis),
  // 구성은 괜찮은데 먹는(기록된) 양이 적어 하루 양이 기준에 못 미친 영양소 이름 — 끼니가 늘면 따라온다.
  lowByAmount: z.array(z.string()),
  // 먼저 하나만 — 가장 크게 어긋난 축 하나와 해볼 것 한 줄. nutrients 는 그 축을 다루는 건강식단 이야기를 찾을 차례.
  focus: z
    .object({
      axis: MealDietAxisKey,
      direction: z.enum(['reduce', 'increase']),
      text: z.string(),
      nutrients: z.array(MealStatsNutrientKey),
    })
    .nullable(),
  // 끼니 단위 횟수 — 그 종류가 하나라도 든 끼니 수(반찬 포함). 국·찌개·면 / 튀김 / 채소 반찬(나물·샐러드·김치·생채소, 단무지·피클·
  // 젓갈은 빼고) / 과일·유제품(기록할 때 묻는 '같이 먹은 것'과 같은 규칙 — 에이드·크림파스타는 아니다).
  counts: z.object({
    meals: z.number().int(),
    soupNoodle: z.number().int(),
    fried: z.number().int(),
    vegSide: z.number().int(),
    fruit: z.number().int(),
    dairy: z.number().int(),
  }),
});
export type MealDietSummaryType = z.infer<typeof MealDietSummary>;

export const MealStatsNutrientsResult = z.object({
  from: DateString,
  to: DateString,
  days: z.number().int(),
  // 두 끼 이상 기록한 날 — 하루 평균은 이 날들로만 낸다.
  analyzedDays: z.number().int(),
  // 그중 반찬·우유·과일까지 아는 날(먹었거나 '없음'이라고 답했다) — 영양소 점검과 같은 셈. 옛 응답에는 없어 기본 0(2026-12-22).
  extrasKnownDays: z.number().int().default(0),
  status: z.enum(['ok', 'insufficient']),
  insufficientReason: z.string().nullable(),
  profile: z.object({
    sex: MealSex.nullable(),
    ageGroup: z.string(),
    basis: z.enum(['user', 'default']),
  }),
  dates: z.array(DateString),
  // 날짜마다 기록한 끼니 수(dates 와 같은 순서).
  meals: z.array(z.number().int()),
  // 날짜마다 기록이 없는 끼니에 붙은 '안 먹음' 수(dates 와 같은 순서).
  skipped: z.array(z.number().int()),
  // 하루 평균에 든 날인지(dates 와 같은 순서) — 두 끼 이상 기록했거나, 한 끼 기록에 남은 끼니가 모두 '안 먹음'
  // (@repo/utils isCountedMealDay).
  counted: z.array(z.boolean()),
  // 날짜마다 열량을 모르는 음식 수(음료 제외, dates 와 같은 순서) — 그날 합계가 실제보다 적다(흐름이 그 막대를 표시한다).
  unknownKcal: z.array(z.number().int()),
  rows: z.array(MealStatsNutrientRow),
  notes: z.array(z.string()),
  // 한눈에 — 다섯 축 판정과 근거. 기록이 모자라 판정하지 않은 기간에도 축 묶음(nutrients)은 준다(verdict 'unknown').
  summary: MealDietSummary,
});
export type MealStatsNutrientsResultType = z.infer<typeof MealStatsNutrientsResult>;

// ── 끼니 '안 먹음' 표시(2026-11-08) ────────────────────────────────────────────
// 빈 칸이 '안 적음'인지 '안 먹음'인지 가린다. 영양소 점검·통계의 하루 평균은 기록과 이 표시를 함께 세어 평균에 넣을 날을
// 고른다(한 끼만 먹고 남은 끼니를 모두 '안 먹음'으로 표시한 날도 평균에 든다). 같은 날·끼니에 기록이 생기면 서버가 지운다.
export const MealSkipSlot = z.enum(MEAL_SKIPPABLE_SLOTS);
export type MealSkipSlotType = z.infer<typeof MealSkipSlot>;

export const MealSkip = z.object({ date: DateString, slot: MealSkipSlot }).strict();
export type MealSkipType = z.infer<typeof MealSkip>;

export const MealSkipsQuery = z.object({ from: DateString, to: DateString });
export type MealSkipsQueryType = z.infer<typeof MealSkipsQuery>;

export const MealSkipsResult = z.object({ skips: z.array(MealSkip) });
export type MealSkipsResultType = z.infer<typeof MealSkipsResult>;

// 여러 칸 한 번에(2026-11-09) — 영양 탭 '빠진 날 정리'의 "남은 끼니 모두 안 먹음"(기간 전체·날마다)과 그 되돌리기. set 은 표시
// (기록이 있는 칸·이미 표시된 칸은 건너뛴다 — 기록이 이긴다), clear 는 지우기. set·clear 각각 한 번에 최대 MEAL_SKIPS_BATCH_MAX 칸.
export const MEAL_SKIPS_BATCH_MAX = 100;
export const MealSkipsBatchInput = z
  .object({
    set: z.array(MealSkip).max(MEAL_SKIPS_BATCH_MAX).optional(),
    clear: z.array(MealSkip).max(MEAL_SKIPS_BATCH_MAX).optional(),
  })
  .strict();
export type MealSkipsBatchInputType = z.infer<typeof MealSkipsBatchInput>;

export const MealSkipsBatchResult = z.object({
  // 이번에 새로 표시한 칸(날짜·끼니 순) — 되돌리기는 이 목록을 clear 로 보낸다(전부터 있던 표시는 건드리지 않게).
  added: z.array(MealSkip),
  // 지운 칸 수.
  cleared: z.number().int().nonnegative(),
});
export type MealSkipsBatchResultType = z.infer<typeof MealSkipsBatchResult>;

export const MealSupplementAdviceItem = z.object({
  nutrient: MealNutrientKey,
  label: z.string(),
  // 왜 이 영양소인지(기록 근거) — LLM.
  reason: z.string(),
  // 음식으로 먼저 채우는 법 — LLM(서버가 준 추천 음식 안에서).
  foodTip: z.string(),
  // 보충제를 고른다면(성분·형태, 제품명 없음) — LLM. 음식으로만 권하는 영양소(칼륨 등)는 null.
  supplementTip: z.string().nullable(),
  unit: z.string(),
  // 하루 기준까지 모자란 양(서버 계산). 기록 열량이 너무 적으면(analysis.energy.sparse) 크게 부풀려지므로 null.
  shortfallPerDay: z.number().nullable(),
  upperLimit: z.number().nullable(),
  // 서버가 붙이는 고정 주의 문구(복약·임신·질환 등).
  caution: z.string(),
});
export type MealSupplementAdviceItemType = z.infer<typeof MealSupplementAdviceItem>;

export const MealNutritionAdvice = z.object({
  id: z.string(),
  targetDate: DateString,
  //  done        LLM 조언
  //  fallback    LLM 없음·실패 — 서버 계산만으로 쓴 조언
  //  insufficient 기록이 적어 조언하지 않음
  status: z.enum(['done', 'fallback', 'insufficient']),
  model: z.string().nullable(),
  summary: z.string(),
  items: z.array(MealSupplementAdviceItem),
  disclaimer: z.string(),
  analysis: MealNutritionAnalysis,
  createdAt: z.string(),
});
export type MealNutritionAdviceType = z.infer<typeof MealNutritionAdvice>;

export const CreateMealNutritionAdviceInput = z.object({
  days: z.number().int().min(7).max(28).default(14),
  // true 면 같은 날·같은 기록이어도 새로 만든다(일일 한도 차감).
  force: z.boolean().default(false),
});
export type CreateMealNutritionAdviceInputType = z.infer<typeof CreateMealNutritionAdviceInput>;

// 최근 조언 조회 — days 를 주면 그 기간(7·14·28일)으로 받은 조언 가운데 가장 최근 것만 본다. 화면이 기간을 7일·28일로
// 바꿔도 14일 조언이 옆에 남아 지금 점검의 조언처럼 읽혔다(2026-12-25). 없으면 기간과 상관없이 가장 최근 조언(옛 앱).
export const LatestMealNutritionAdviceQuery = z.object({
  days: z.coerce.number().int().min(7).max(28).optional(),
});
export type LatestMealNutritionAdviceQueryType = z.infer<typeof LatestMealNutritionAdviceQuery>;

export const LatestMealNutritionAdviceResult = z.object({
  advice: MealNutritionAdvice.nullable(),
  // 조언 방식(프롬프트 버전)이 바뀌었거나, 같은 기간을 지금 다시 점검하면 판정(부족·조금 부족…)이 달라진 조언 —
  // 화면은 "지금 점검과 다를 수 있어요"를 띄우고 다시 받기를 권한다. 조언이 없으면 false.
  stale: z.boolean().default(false),
});
export type LatestMealNutritionAdviceResultType = z.infer<typeof LatestMealNutritionAdviceResult>;

// ── 추천 ────────────────────────────────────────────────────────────────────

export const MealRecommendationStatus = z.enum(['done', 'fallback', 'failed']);
export type MealRecommendationStatusType = z.infer<typeof MealRecommendationStatus>;

export const CreateMealRecommendationInput = z.object({
  targetDate: DateString,
  targetSlot: MealSlot,
  mealType: MealType.nullable().optional(),
  // 사용자가 덧붙이는 한 줄(예: "가볍게", "국물 있는 걸로").
  note: z.string().max(120).nullable().optional(),
  // 날씨 반영용 좌표(선택) — 없으면 weather 가중치는 0 취급.
  lat: z.number().min(-90).max(90).nullable().optional(),
  lng: z.number().min(-180).max(180).nullable().optional(),
  // 같은 날·끼니·프로필이면 캐시된 결과를 준다. true 면 새로 호출.
  force: z.boolean().default(false),
});
export type CreateMealRecommendationInputType = z.infer<typeof CreateMealRecommendationInput>;

export const MealRecommendationItem = z.object({
  name: z.string(),
  foodId: z.string().nullable(),
  dishType: FoodDishType.nullable(),
  mainIngredient: FoodMainIngredient.nullable(),
  cuisine: FoodCuisine.nullable(),
  // 왜 이걸 골랐는지 1~2문장(LLM). 폴백은 템플릿 문장.
  reason: z.string(),
  // 근거 태그 — '2주간 안 먹음', '단백질 보충', '비 오는 날' 등.
  tags: z.array(z.string()),
  // 결정적 점수(0~1 정규화) — 정렬·디버깅 표시.
  score: z.number(),
  // 마지막으로 먹은 날(있으면).
  lastEatenDate: DateString.nullable(),
  // 주재료(레시피 출처가 있는 음식만, 최대 5개). 없으면 빈 배열.
  ingredients: z.array(z.string()),
  // 알려진 이름/재료 메타에서 찾은 best-effort 경고. 빈 배열도 안전 보장을 뜻하지 않는다.
  allergenWarnings: z.array(MealAllergen),
  allergenEvidence: z.array(z.string()),
  allergenAssessment: z.enum(['possible', 'none_known', 'unknown']),
  nutritionBasis: MealNutritionBasis,
  nutritionFrom: z.string().nullable(),
});
export type MealRecommendationItemType = z.infer<typeof MealRecommendationItem>;

const MealRecommendationRating = z.union([z.literal(-1), z.literal(1)]).nullable();

export const MealRecommendationFeedback = z.object({
  // 사용자가 고른 음식 이름(있으면).
  pickedName: z.string().nullable(),
  // 👍 1 / 👎 -1 / 미평가 null.
  rating: MealRecommendationRating,
  // "이거 먹었어요" 로 만든 기록 id.
  eatenEntryId: z.string().nullable(),
});
export type MealRecommendationFeedbackType = z.infer<typeof MealRecommendationFeedback>;

// 끼니로 못 채운 부족 영양소의 곁들임 — 서버가 영양 탭 곁들임 후보에서 정한다(LLM 이 쓰지 않는다).
export const MealRecommendationSide = z.object({
  name: z.string(),
  // 채우는 부족 영양소 이름(비타민 C·칼슘…).
  nutrients: z.array(z.string()),
});
export type MealRecommendationSideType = z.infer<typeof MealRecommendationSide>;

export const MealRecommendation = z.object({
  id: z.string(),
  targetDate: DateString,
  targetSlot: MealSlot,
  items: z.array(MealRecommendationItem),
  // 한 줄 총평.
  summary: z.string(),
  status: MealRecommendationStatus,
  model: z.string().nullable(),
  promptVersion: z.number().int(),
  // 기록이 적어 추천 근거가 약할 때의 안내(콜드 스타트 등).
  notice: z.string().nullable(),
  // "곁들이면 좋아요" 한 줄 — 최대 3개. 예전 추천·건강 중요도 0·부족 영양소가 없으면 빈 배열.
  sides: z.array(MealRecommendationSide).default([]),
  feedback: MealRecommendationFeedback.nullable(),
  // 후보별 평가는 세트 평가와 분리해 취향 학습에만 사용한다.
  candidateRatings: z.array(
    z.object({ name: z.string(), rating: z.union([z.literal(-1), z.literal(1)]) }),
  ),
  createdAt: z.string(),
});
export type MealRecommendationType = z.infer<typeof MealRecommendation>;

export const ListMealRecommendationsQuery = z.object({
  limit: z.coerce.number().int().min(1).max(50).default(20),
});
export type ListMealRecommendationsQueryType = z.infer<typeof ListMealRecommendationsQuery>;

export const ListMealRecommendationsResult = z.object({
  items: z.array(MealRecommendation),
});
export type ListMealRecommendationsResultType = z.infer<typeof ListMealRecommendationsResult>;

// 추천 이력 전체 삭제 — 확인 문구(MEAL_RECOMMENDATIONS_DELETE_CONFIRMATION)는 constants.ts.
export const DeleteMealRecommendationsInput = z
  .object({ confirmation: z.literal(MEAL_RECOMMENDATIONS_DELETE_CONFIRMATION) })
  .strict();
export type DeleteMealRecommendationsInputType = z.infer<typeof DeleteMealRecommendationsInput>;

export const DeleteMealRecommendationsResult = z.object({
  deleted: z.object({
    recommendations: z.number().int().nonnegative(),
    recommendationEvents: z.number().int().nonnegative(),
  }),
});
export type DeleteMealRecommendationsResultType = z.infer<typeof DeleteMealRecommendationsResult>;

export const MealRecommendationFeedbackInput = z.object({
  pickedName: z.string().trim().min(1).max(60).nullable().optional(),
  rating: MealRecommendationRating.optional(),
  eatenEntryId: z.string().trim().min(1).max(64).nullable().optional(),
});
export type MealRecommendationFeedbackInputType = z.infer<typeof MealRecommendationFeedbackInput>;

// 추천 반응의 불변 이벤트 원장. feedbackJson 은 최신 선택 상태를 빠르게 보여 주기 위한
// 호환 projection 이고, 행동 순서·후보별 학습 신호의 출처는 이 이벤트다.
export const MealRecommendationEventKind = z.enum([
  'shown',
  'candidate_picked',
  'set_rated',
  'candidate_rated',
  'restaurant_opened',
  'logged',
  'dismissed',
]);
export type MealRecommendationEventKindType = z.infer<typeof MealRecommendationEventKind>;

export const MealRecommendationPlatform = z.enum(['mobile', 'web', 'server']);
export type MealRecommendationPlatformType = z.infer<typeof MealRecommendationPlatform>;

export const MealRecommendationEventInput = z
  .object({
    kind: MealRecommendationEventKind,
    candidateName: z.string().trim().min(1).max(60).nullable().optional(),
    candidateFoodId: z.string().trim().min(1).max(64).nullable().optional(),
    candidateRank: z.number().int().min(0).max(20).nullable().optional(),
    rating: z
      .union([z.literal(-1), z.literal(1)])
      .nullable()
      .optional(),
    platform: MealRecommendationPlatform,
  })
  .strict()
  .superRefine((value, ctx) => {
    const candidateKinds: MealRecommendationEventKindType[] = [
      'candidate_picked',
      'candidate_rated',
      'restaurant_opened',
      'logged',
    ];
    const ratingKinds: MealRecommendationEventKindType[] = ['set_rated', 'candidate_rated'];
    if (candidateKinds.includes(value.kind) && !value.candidateName) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['candidateName'],
        message: '후보 음식이 필요합니다',
      });
    }
    if (!candidateKinds.includes(value.kind) && value.candidateName != null) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['candidateName'],
        message: '이 이벤트에는 후보 음식을 넣을 수 없습니다',
      });
    }
    if (!value.candidateName && (value.candidateFoodId != null || value.candidateRank != null)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['candidateName'],
        message: '후보 메타데이터에는 후보 음식이 필요합니다',
      });
    }
    if (ratingKinds.includes(value.kind) && value.rating == null) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['rating'],
        message: '평가 값이 필요합니다',
      });
    }
    if (!ratingKinds.includes(value.kind) && value.rating != null) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['rating'],
        message: '이 이벤트에는 평가 값을 넣을 수 없습니다',
      });
    }
  });
export type MealRecommendationEventInputType = z.infer<typeof MealRecommendationEventInput>;

export const MealRecommendationEvent = z.object({
  id: z.string(),
  recommendationId: z.string(),
  kind: MealRecommendationEventKind,
  candidateName: z.string().nullable(),
  candidateFoodId: z.string().nullable(),
  candidateRank: z.number().int().nullable(),
  rating: z.union([z.literal(-1), z.literal(1)]).nullable(),
  platform: MealRecommendationPlatform,
  rankingVersion: z.number().int(),
  createdAt: z.string().datetime({ offset: true }),
});
export type MealRecommendationEventType = z.infer<typeof MealRecommendationEvent>;

// 추천 화면 진입 시 한 번에 필요한 것 — 프로필 요약(기록 수·최근 먹은 것)과 캐시된 추천.
export const MealRecommendationContext = z.object({
  entryCount: z.number().int(),
  recentFoods: z.array(z.string()),
  preference: MealPreference,
  latest: MealRecommendation.nullable(),
});
export type MealRecommendationContextType = z.infer<typeof MealRecommendationContext>;

// ── 내 식단 데이터 내보내기·전체 삭제 ───────────────────────────────────────

// 전체 삭제·사진 정리 확인 문구(MEAL_DATA_DELETE_CONFIRMATION 등)는 constants.ts.

// 내보내기 형식은 이후 필드가 바뀌어도 소비자가 명시적으로 분기할 수 있게 이름+버전을 둔다.
export const MEAL_DATA_EXPORT_FORMAT = 'niney-life-pickr.meal-data' as const;
export const MEAL_DATA_EXPORT_VERSION = 1 as const;

export const MealDataExportPhoto = MealPhoto.extend({
  createdAt: z.string().datetime({ offset: true }),
});
export type MealDataExportPhotoType = z.infer<typeof MealDataExportPhoto>;

export const MealDataExportEntry = MealEntry.extend({
  // 일반 MealEntry 응답보다 createdAt 을 더한 사진 메타데이터. 바이너리는 포함하지 않는다.
  photos: z.array(MealDataExportPhoto),
});
export type MealDataExportEntryType = z.infer<typeof MealDataExportEntry>;

export const MealDataExportRecommendation = MealRecommendation.extend({
  // 추천 당시 사용한 요청·프로필 스냅샷도 본인 데이터이므로 함께 내보낸다.
  context: z.record(z.unknown()),
  profile: z.record(z.unknown()),
  profileHash: z.string(),
  // 추천의 최신 projection뿐 아니라 후보 선택·평가의 불변 이력도 portability 범위다.
  events: z.array(MealRecommendationEvent),
});
export type MealDataExportRecommendationType = z.infer<typeof MealDataExportRecommendation>;

export const MealDataExport = z.object({
  format: z.literal(MEAL_DATA_EXPORT_FORMAT),
  version: z.literal(MEAL_DATA_EXPORT_VERSION),
  exportedAt: z.string().datetime({ offset: true }),
  notice: z.object({
    photoBinariesIncluded: z.literal(false),
    message: z.string(),
  }),
  entries: z.array(MealDataExportEntry),
  // 아직 기록에 붙지 않은 본인 업로드도 빠뜨리지 않고 메타데이터로 알린다.
  orphanPhotos: z.array(MealDataExportPhoto),
  // 저장한 적이 없으면 null. 기본 선호를 개인 데이터인 것처럼 만들어 내보내지 않는다.
  preference: MealPreference.nullable(),
  recommendations: z.array(MealDataExportRecommendation),
  // 끼니 '안 먹음' 표시(날짜·끼니 순). 사진 포함 백업(MealDataBackup)에도 담는다(2026-11-09).
  skips: z.array(MealSkip),
});
export type MealDataExportType = z.infer<typeof MealDataExport>;

// ── 사진 보존 정책 ──────────────────────────────────────────────────────────

// before는 제외 경계다. 예: 2026-05-01이면 eatenDate가 그보다 앞선 기록의 사진과
// 같은 경계 시각(Asia/Seoul 자정)보다 오래된 고아 업로드를 대상으로 한다. 생략하면
// 본인의 모든 식단 사진을 대상으로 하되 텍스트 기록은 항상 남긴다.
export const MealPhotoRetentionQuery = z.object({ before: DateString.optional() }).strict();
export type MealPhotoRetentionQueryType = z.infer<typeof MealPhotoRetentionQuery>;

export const MealPhotoRetentionPreview = z.object({
  before: DateString.nullable(),
  entries: z.number().int().nonnegative(),
  attachedPhotos: z.number().int().nonnegative(),
  orphanPhotos: z.number().int().nonnegative(),
  totalPhotos: z.number().int().nonnegative(),
  totalBytes: z.number().int().nonnegative(),
});
export type MealPhotoRetentionPreviewType = z.infer<typeof MealPhotoRetentionPreview>;

export const DeleteMealPhotosInput = z
  .object({
    before: DateString.optional(),
    confirmation: z.literal(MEAL_PHOTO_RETENTION_DELETE_CONFIRMATION),
  })
  .strict();
export type DeleteMealPhotosInputType = z.infer<typeof DeleteMealPhotosInput>;

export const DeleteMealPhotosResult = z.object({
  before: DateString.nullable(),
  deleted: z.object({
    entriesMarked: z.number().int().nonnegative(),
    attachedPhotos: z.number().int().nonnegative(),
    orphanPhotos: z.number().int().nonnegative(),
    totalPhotos: z.number().int().nonnegative(),
    totalBytes: z.number().int().nonnegative(),
    photoFileSets: z.number().int().nonnegative(),
    // unlink 실패로 durable outbox에 남아 부팅/일일 정리에서 재시도할 파일 세트 수.
    pendingFileSets: z.number().int().nonnegative(),
  }),
});
export type DeleteMealPhotosResultType = z.infer<typeof DeleteMealPhotosResult>;

// ── 사진 포함 휴대용 백업/복원 ──────────────────────────────────────────────

// ZIP의 경로 순회·압축 폭탄 표면을 만들지 않고 앱/서버 양쪽에서 동일 Zod 계약으로
// 검증할 수 있는 JSON+base64 아카이브다. 한도는 응답 생성과 요청 파싱 전에 모두 적용한다.
export const MEAL_DATA_BACKUP_FORMAT = 'niney-life-pickr.meal-backup' as const;
export const MEAL_DATA_BACKUP_VERSION = 1 as const;
export const MEAL_DATA_BACKUP_MAX_PHOTOS = 100;
export const MEAL_DATA_BACKUP_MAX_PHOTO_BYTES = 5 * 1024 * 1024;
// 사진 합계 — 백업·복원 1건의 메모리 피크가 이 값에 비례한다(2026-10 성능 감사로 50MB → 25MB).
export const MEAL_DATA_BACKUP_MAX_TOTAL_PHOTO_BYTES = 25 * 1024 * 1024;
// 복원은 예전 한도(50MB)로 만든 백업 파일도 받아야 한다 — 새 백업만 25MB 로 줄이고 복원은 그대로 둔다. 복원 메모리는
// 서버 전역 동시 1건 제한으로 묶인다(요청 본문 상한 MEAL_DATA_BACKUP_MAX_JSON_BYTES 는 50MB 사진 기준 그대로).
export const MEAL_DATA_RESTORE_MAX_TOTAL_PHOTO_BYTES = 50 * 1024 * 1024;
export const MEAL_DATA_BACKUP_MAX_JSON_BYTES = 75 * 1024 * 1024;
export const MEAL_DATA_BACKUP_MAX_ENTRIES = 5_000;
export const MEAL_DATA_BACKUP_MAX_RECOMMENDATIONS = 1_000;
export const MEAL_DATA_BACKUP_MAX_EVENTS_PER_RECOMMENDATION = 200;
// 끼니 '안 먹음' 표시 — 하루 세 칸이라 기록 상한보다 넉넉히(약 9년 치).
export const MEAL_DATA_BACKUP_MAX_SKIPS = 10_000;

const MealDataBackupRef = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/);
// 길이만 본다 — 문자 집합은 서버가 Buffer 왕복 비교·sha256 으로 검증한다. 장당 수 MB 문자열에 정규식을 돌리면
// 직렬화·요청 검증이 이벤트 루프를 0.2초 넘게 막았다(사진 100장).
const MealDataBackupBase64 = z
  .string()
  .min(4)
  .max(Math.ceil((MEAL_DATA_BACKUP_MAX_PHOTO_BYTES * 4) / 3) + 4);

export const MealDataBackupPhoto = z
  .object({
    ref: MealDataBackupRef,
    contentType: z.literal('image/jpeg'),
    dataBase64: MealDataBackupBase64,
    sha256: z.string().regex(/^[a-f0-9]{64}$/),
    byteSize: z.number().int().min(1).max(MEAL_DATA_BACKUP_MAX_PHOTO_BYTES),
    width: z.number().int().positive().nullable(),
    height: z.number().int().positive().nullable(),
  })
  .strict();
export type MealDataBackupPhotoType = z.infer<typeof MealDataBackupPhoto>;

export const MealDataBackupItem = MealItem.omit({ id: true })
  .extend({
    name: z.string().trim().min(1).max(60),
    foodId: z.string().max(64).nullable(),
    servings: z.number().min(0.25).max(10).nullable(),
    confidence: z.number().min(0).max(1).nullable(),
    recognitionDishId: z.string().max(64).nullable(),
    selectedCandidateRank: z.number().int().min(0).max(2).nullable(),
    catalogMatchScore: z.number().min(0).max(1).nullable(),
    nutritionFrom: z.string().max(240).nullable(),
    // 식당 메뉴 스냅샷(2026-11 추가) — 그 전에 만든 백업 파일에는 없다(없으면 null 로 복원).
    menuName: z.string().trim().min(1).max(MEAL_MENU_NAME_MAX).nullable().optional(),
    menuPrice: z.number().int().min(0).max(MEAL_MENU_PRICE_MAX).nullable().optional(),
  })
  .strict();
export type MealDataBackupItemType = z.infer<typeof MealDataBackupItem>;

export const MealDataBackupEntry = MealEntry.omit({
  id: true,
  originRecommendationId: true,
  items: true,
  photos: true,
})
  .extend({
    ref: MealDataBackupRef,
    originRecommendationRef: MealDataBackupRef.nullable(),
    eatenAt: z.string().datetime({ offset: true }),
    placeId: z.string().max(64).nullable(),
    placeName: z.string().max(120).nullable(),
    memo: z.string().max(500).nullable(),
    items: z.array(MealDataBackupItem).min(1).max(MEAL_MAX_ITEMS_PER_ENTRY),
    photoRefs: z.array(MealDataBackupRef).max(MEAL_MAX_PHOTOS_PER_ENTRY),
    createdAt: z.string().datetime({ offset: true }),
    updatedAt: z.string().datetime({ offset: true }),
  })
  .strict();
export type MealDataBackupEntryType = z.infer<typeof MealDataBackupEntry>;

export const MealDataBackupRecommendationEvent = MealRecommendationEvent.omit({
  id: true,
  recommendationId: true,
})
  .extend({
    candidateName: z.string().max(60).nullable(),
    candidateFoodId: z.string().max(64).nullable(),
  })
  .strict();
export type MealDataBackupRecommendationEventType = z.infer<
  typeof MealDataBackupRecommendationEvent
>;

export const MealDataBackupRecommendation = MealDataExportRecommendation.omit({
  id: true,
  feedback: true,
  candidateRatings: true,
  events: true,
})
  .extend({
    ref: MealDataBackupRef,
    items: z
      .array(
        MealRecommendationItem.extend({
          name: z.string().trim().min(1).max(60),
          reason: z.string().max(500),
          tags: z.array(z.string().max(40)).max(20),
          ingredients: z.array(z.string().max(80)).max(50),
          allergenEvidence: z.array(z.string().max(240)).max(50),
        }).strict(),
      )
      .max(MEAL_MAX_ITEMS_PER_ENTRY),
    summary: z.string().max(2_000),
    model: z.string().max(120).nullable(),
    notice: z.string().max(1_000).nullable(),
    profileHash: z.string().max(128),
    createdAt: z.string().datetime({ offset: true }),
    feedback: z
      .object({
        pickedName: z.string().max(60).nullable(),
        rating: z.union([z.literal(-1), z.literal(1)]).nullable(),
        eatenEntryRef: MealDataBackupRef.nullable(),
      })
      .strict()
      .nullable(),
    events: z
      .array(MealDataBackupRecommendationEvent)
      .max(MEAL_DATA_BACKUP_MAX_EVENTS_PER_RECOMMENDATION),
  })
  .strict();
export type MealDataBackupRecommendationType = z.infer<typeof MealDataBackupRecommendation>;

const MealDataBackupPreference = MealPreference.extend({
  excludedFoods: z.array(z.string().max(40)).max(50),
  allergens: z.array(MealAllergen).max(MealAllergen.options.length),
  dislikedFoods: z.array(z.string().max(40)).max(50),
  likedFoods: z.array(z.string().max(40)).max(50),
  mealTypes: z.array(MealType).max(5),
  slots: z.array(MealSlot).min(1).max(5),
  updatedAt: z.string().datetime({ offset: true }),
}).strict();

export const MealDataBackup = z
  .object({
    format: z.literal(MEAL_DATA_BACKUP_FORMAT),
    version: z.literal(MEAL_DATA_BACKUP_VERSION),
    archiveId: z.string().uuid(),
    exportedAt: z.string().datetime({ offset: true }),
    notice: z
      .object({
        encoding: z.literal('json-base64'),
        orphanPhotosSkipped: z.number().int().nonnegative(),
        duplicatePolicy: z.literal('same-archive-id-is-idempotent'),
        mergePolicy: z.literal('append-records-keep-existing-preference'),
      })
      .strict(),
    entries: z.array(MealDataBackupEntry).max(MEAL_DATA_BACKUP_MAX_ENTRIES),
    photos: z.array(MealDataBackupPhoto).max(MEAL_DATA_BACKUP_MAX_PHOTOS),
    preference: MealDataBackupPreference.nullable(),
    recommendations: z
      .array(MealDataBackupRecommendation)
      .max(MEAL_DATA_BACKUP_MAX_RECOMMENDATIONS),
    // 끼니 '안 먹음' 표시(2026-11-09, 날짜·끼니 순). 이 필드가 생기기 전에 만든 백업도 그대로 복원한다(없으면 표시 없음).
    // 복원은 기록이 이긴다 — 그 날·끼니에 기록이 있으면 표시를 넣지 않고, 복원한 기록과 겹치는 기존 표시는 지운다.
    skips: z.array(MealSkip).max(MEAL_DATA_BACKUP_MAX_SKIPS).optional(),
  })
  .strict();
export type MealDataBackupType = z.infer<typeof MealDataBackup>;

export const RestoreMealDataResult = z.object({
  archiveId: z.string().uuid(),
  duplicate: z.boolean(),
  restored: z.object({
    entries: z.number().int().nonnegative(),
    items: z.number().int().nonnegative(),
    photos: z.number().int().nonnegative(),
    recommendations: z.number().int().nonnegative(),
    recommendationEvents: z.number().int().nonnegative(),
    preference: z.enum(['restored', 'kept_existing', 'none']),
  }),
});
export type RestoreMealDataResultType = z.infer<typeof RestoreMealDataResult>;

export const DeleteMealDataInput = z
  .object({ confirmation: z.literal(MEAL_DATA_DELETE_CONFIRMATION) })
  .strict();
export type DeleteMealDataInputType = z.infer<typeof DeleteMealDataInput>;

export const DeleteMealDataResult = z.object({
  deleted: z.object({
    entries: z.number().int().nonnegative(),
    items: z.number().int().nonnegative(),
    photos: z.number().int().nonnegative(),
    recommendations: z.number().int().nonnegative(),
    recommendationEvents: z.number().int().nonnegative(),
    // 영양제 조언 이력(영양소 점검 결과 스냅샷 포함).
    nutritionAdvices: z.number().int().nonnegative(),
    // 끼니 '안 먹음' 표시.
    skips: z.number().int().nonnegative(),
    dailyQuotas: z.number().int().nonnegative(),
    importLedgers: z.number().int().nonnegative(),
    preference: z.number().int().nonnegative(),
    // 원본+썸네일 한 쌍을 가진 사진 토큰 수. DB 커밋 뒤 멱등 삭제를 시도한 개수다.
    photoFileSets: z.number().int().nonnegative(),
  }),
});
export type DeleteMealDataResultType = z.infer<typeof DeleteMealDataResult>;
