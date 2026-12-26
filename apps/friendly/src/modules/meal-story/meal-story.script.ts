import { z } from 'zod';
import {
  FoodCuisine,
  FoodDishType,
  MEAL_STORY_IMAGE_PATTERN,
  MEAL_STORY_SLUG_PATTERN,
  MealStatsNutrientKey,
  MealStoryAction,
  MealStoryCreature,
  MealStoryDishKind,
  MealStoryFridgeItem,
  MealStoryFridgeShelf,
  MealStoryIcon,
  MealStoryLook,
  MealStoryNutrient,
  MealStoryScaleIcon,
  MealStoryStatus,
  MealStoryTopic,
} from '@repo/api-contract';

// 건강식단 스토리 원고(content/meal-stories/<slug>/story.json)와 재료 값 파일(foods.json, build:meal-stories 가 만든다)의
// 형식 — 서버·스크립트만 쓴다(웹이 받는 모양은 @repo/api-contract 의 MealStory).
//
// 원고에는 숫자를 적지 않는다. 숫자는 아래 MealStoryValueRef 로 가리킨다:
//   { kdri: 'sodium' }                         2020 한국인 영양소 섭취기준(성인 기준, 나이별 차이는 서버가 덧말로)
//   { kdri: 'fiber', sex: 'female' }           남녀 값이 다른 기준(식이섬유 30g·20g, 칼슘 800mg·700mg)은 성별을 골라 나란히 보인다
//   { food: 'spaghetti', nutrient, grams }     foods 의 100g당 값 × 그램
//   { foods: [{ food, grams }, …], nutrient }  섞은 값(예: 건면 40g + 통밀 40g) — 식품마다 100g당 값 × 그램의 합
//   { dish: 'udon', nutrient }                 식당 음식 한 그릇(음식 표준데이터의 분석한 한 그릇 — 100g당 값 × 그 무게)
//   { recipe: 'sodiumMg', part?: 'sauce' }     레시피 1인분 합계(part 를 주면 그 묶음 재료만)
//   { my: 'sodium' }                           보는 사람의 최근 2주 하루 평균(로그인했을 때만, 화면이 채운다)
//   { value, unit, source }                    출처가 있는 고정값 — sources 의 id 를 꼭 단다
// 글자 수 상한은 휴대폰 360px 화면 한 장에 들어가게 잡았다.

/** 원고가 가리킬 수 있는 섭취기준 — 서버 표(meal-story.defs 의 KDRI_KIND)와 같은 이름. */
// sugar 는 영양 탭의 표에 없다 — 섭취기준이 그램이 아니라 '첨가당은 총 에너지의 10% 이내'라 서버가 2,000kcal 로 환산한다(defs).
export const MEAL_STORY_KDRI_KEYS = ['sodium', 'potassium', 'fiber', 'calcium', 'vitaminC', 'protein', 'sugar'] as const;
export type MealStoryKdriKey = (typeof MEAL_STORY_KDRI_KEYS)[number];
/** 영양 탭과 같은 주의 문구를 붙일 수 있는 영양소. */
export const MEAL_STORY_CAUTION_KEYS = ['potassium', 'fiber', 'calcium'] as const;
export type MealStoryCautionKey = (typeof MEAL_STORY_CAUTION_KEYS)[number];

const Id = z.string().max(40).regex(MEAL_STORY_SLUG_PATTERN, '소문자·숫자·하이픈만');
const ImageName = z.string().max(60).regex(MEAL_STORY_IMAGE_PATTERN, '소문자·숫자·하이픈 + .jpg/.png/.webp');
const DateString = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'YYYY-MM-DD');
const text = (max: number) => z.string().trim().min(1).max(max);

export const MealStoryValueRef = z.union([
  z.object({ kdri: z.enum(MEAL_STORY_KDRI_KEYS), sex: z.enum(['male', 'female']).optional() }).strict(),
  z.object({ food: Id, nutrient: MealStoryNutrient, grams: z.number().positive().max(5000) }).strict(),
  z
    .object({
      foods: z
        .array(z.object({ food: Id, grams: z.number().positive().max(5000) }).strict())
        .min(2)
        .max(4),
      nutrient: MealStoryNutrient,
    })
    .strict(),
  // 한 그릇 무게는 원고가 적지 않는다 — 표준데이터의 식품중량을 그대로 쓴다(foods.json 의 servingG).
  z.object({ dish: Id, nutrient: MealStoryNutrient }).strict(),
  z.object({ recipe: MealStoryNutrient, part: Id.optional() }).strict(),
  z.object({ my: MealStatsNutrientKey }).strict(),
  z.object({ value: z.number().finite(), unit: z.enum(['mg', 'g', 'kcal', '%']), source: Id }).strict(),
]);
export type MealStoryValueRefType = z.infer<typeof MealStoryValueRef>;

const Figure = z.object({ label: text(24), value: MealStoryValueRef }).strict();

const ScaleItem = z.object({
  food: Id,
  short: text(8),
  icon: MealStoryScaleIcon,
  servingG: z.union([z.literal(20), z.literal(50), z.literal(100)]),
  dishType: FoodDishType,
}).strict();

export const MealStoryScriptScene = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('balance'),
    title: text(32),
    basis: text(48),
    note: text(90),
    reference: ScaleItem.extend({ grams: z.number().int().min(1).max(100) }),
    options: z.array(ScaleItem).min(2).max(10),
  }).strict(),
  z
    .object({
      type: z.literal('cover'),
      kicker: text(16),
      title: text(32),
      subtitle: text(70).optional(),
      image: ImageName.optional(),
    })
    .strict(),
  z
    .object({
      type: z.literal('stat'),
      title: text(32),
      figures: z.array(Figure).min(1).max(3),
      note: text(90).optional(),
    })
    .strict(),
  z
    .object({
      type: z.literal('bars'),
      title: text(32),
      bars: z
        .array(
          z
            .object({
              label: text(24),
              value: MealStoryValueRef,
              aside: MealStoryValueRef.optional(),
              highlight: z.boolean().optional(),
            })
            .strict(),
        )
        .min(2)
        .max(4),
      note: text(90).optional(),
    })
    .strict(),
  z
    .object({
      type: z.literal('lineup'),
      title: text(32),
      basis: text(24).optional(),
      rows: z
        .array(
          z
            .object({
              label: text(14),
              sub: text(16).optional(),
              value: MealStoryValueRef,
              icon: MealStoryIcon.optional(),
              highlight: z.boolean().optional(),
            })
            .strict(),
        )
        .min(4)
        .max(7),
      // 일곱 줄 아래에 놓여 자리가 좁다 — 영상에서 세 줄(약 60자)까지.
      note: text(60).optional(),
    })
    .strict(),
  // 따라가기 — 끼니(정류장) 둘~넷을 차례로 더해 가며 기준(limit)을 어디서 넘는지 보인다. 원고는 정류장마다 값을 가리키기만 하고,
  // 쌓인 값·기준 대비 %·처음 넘는 곳·'약 N배'는 서버가 낸다(resolve). 영상은 노선도(look route)만 그린다.
  z
    .object({
      type: z.literal('journey'),
      // 다른 따라가기 장면이 견줄 때 부르는 이름(그 장면의 versus.journey).
      id: Id.optional(),
      title: text(32),
      // 누구의 어떤 하루인지 — 지어낸 예시임을 밝힌다('어느 직장인의 하루 · 예시').
      basis: text(24),
      // 넘지 않으려는 기준 — 이름은 한 줄 말에 들어간다('점심에 하루 기준을 넘었어요'). 값은 섭취기준(kdri)이나 출처 있는 고정값.
      // 이름은 여덟 자까지 — 영상에서 길 왼쪽의 좁은 자리에 두 줄로 들어간다.
      limit: z.object({ label: text(8), value: MealStoryValueRef }).strict(),
      stops: z
        .array(
          z
            .object({
              // 언제('아침' — '아침까지 하루 기준의 49%').
              label: text(6),
              time: z
                .string()
                .regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'HH:MM')
                .optional(),
              // 무엇을('김밥 한 줄').
              name: text(14),
              // 옆 글('편의점 한 줄') — 양은 서버가 가리킴에서 붙인다(식품 250g · 한 그릇 400g).
              sub: text(12).optional(),
              value: MealStoryValueRef,
            })
            .strict(),
        )
        .min(2)
        .max(4),
      // 견줄 다른 하루 — 이 장면보다 앞에 있는 따라가기 장면의 id. 같은 길이 잣대로 그리고 그 하루의 끝을 흐리게 보인다.
      versus: z.object({ journey: Id, label: text(10) }).strict().optional(),
      note: text(90).optional(),
    })
    .strict(),
  // 한 상 — 한 끼 상차림의 그릇 셋~여섯이 합계에서 차지하는 몫을 보인다('한 상의 단백질은 어디서 오나'). 원고는 그릇마다 값을
  // 가리키기만 하고, 합계·그릇마다의 몫(%)·가장 큰 몫은 서버가 낸다(resolve). 영상은 밥상(look table)만 그린다.
  z
    .object({
      type: z.literal('spread'),
      // 다른 한 상 장면이 견줄 때 부르는 이름(그 장면의 versus.spread).
      id: Id.optional(),
      title: text(32),
      // 어떤 상인지 — 지어낸 예시임을 밝힌다('집밥 한 상 · 예시').
      basis: text(24),
      dishes: z
        .array(
          z
            .object({
              // 무엇을('된장찌개') — 영상의 그릇 이름표라 짧게.
              label: text(8),
              // 옆 글('한 공기') — 양은 서버가 가리킴에서 붙인다(식품 210g · 한 그릇 200g).
              sub: text(10).optional(),
              // 그릇에 담긴 것의 모습(영상의 그릇 그림).
              kind: MealStoryDishKind.optional(),
              value: MealStoryValueRef,
              // 눈에 띄게 할 그릇 — 앞 상에 새로 올린 것.
              highlight: z.boolean().optional(),
            })
            .strict(),
        )
        .min(3)
        .max(6),
      // 견줄 다른 상 — 이 장면보다 앞에 있는 한 상 장면의 id. 그 상의 합계를 함께 보인다.
      versus: z.object({ spread: Id, label: text(10) }).strict().optional(),
      note: text(90).optional(),
    })
    .strict(),
  // 칸 채우기 — 기준(limit)을 칸으로 나눈 판에 항목 둘~여섯이 몇 칸을 채우는지 센다. stack 을 켜면 한 판에 차례로 쌓아 넘치는
  // 순간을 보인다(지어낸 조합 — 잣대에 예시임을 밝힌다). 칸 수·기준 대비 %·쌓인 값은 서버가 낸다(resolve).
  // 영상은 도트 블록(look pixel)만 그린다.
  z
    .object({
      type: z.literal('board'),
      title: text(32),
      basis: text(24),
      // 판 전체가 뜻하는 기준 — 이름은 한 줄 말에 들어간다('하루 기준의 54%'). 값은 섭취기준(kdri)이나 출처 있는 고정값.
      limit: z.object({ label: text(8), value: MealStoryValueRef }).strict(),
      // 판의 칸 수 — 안 적으면 50(넣은 당 50g 이면 한 칸 1g). 한 줄에 열 칸이라 10의 배수.
      cells: z
        .number()
        .int()
        .min(10)
        .max(100)
        .refine((n) => n % 10 === 0, { message: 'cells 는 10의 배수(한 줄에 열 칸)' })
        .optional(),
      stack: z.boolean().optional(),
      items: z
        .array(
          z
            .object({
              // 무엇을('크림빵') — 영상의 판 이름표라 짧게.
              label: text(8),
              // 옆 글('한 개') — 양은 서버가 가리킴에서 붙인다(식품 100g).
              sub: text(12).optional(),
              value: MealStoryValueRef,
            })
            .strict(),
        )
        .min(2)
        .max(6),
      note: text(90).optional(),
    })
    .strict(),
  // 깊이 내려가기 — 음식 여섯~스물넷을 값만큼 깊은 곳에 놓는다('한 그릇에 든 나트륨만큼 깊은 바다'). 원고는 음식마다 값을 가리키고
  // 생물의 모습(creature)을 고르기만 한다: 놓는 차례(얕은 것부터)·기준 대비 %·처음 넘는 곳·바꿔 보기의 차이는 서버가 낸다(resolve).
  // 영상이 아니라 스크롤해 내려가는 화면이고, 바다(look sea)만 그린다.
  z
    .object({
      type: z.literal('dive'),
      title: text(32),
      // 무엇을 놓았는지('식당·집 음식 한 그릇').
      basis: text(24),
      // 음식 하나를 세는 말('한 그릇') — '여기부터는 한 그릇만으로 하루 기준을 넘어요'.
      each: text(6),
      // 넘지 않으려는 기준 — 바다에 선을 긋고 그 아래는 물빛이 어두워진다. 값은 섭취기준(kdri)이나 출처 있는 고정값.
      limit: z.object({ label: text(8), value: MealStoryValueRef }).strict(),
      items: z
        .array(
          z
            .object({
              // 구간 이름·바꿔 보기가 부르는 이름.
              id: Id,
              label: text(10),
              // 옆 글('식당 한 그릇') — 양은 서버가 가리킴에서 붙인다.
              sub: text(10).optional(),
              creature: MealStoryCreature,
              value: MealStoryValueRef,
            })
            .strict(),
        )
        .min(6)
        .max(24),
      // 구간 이름 — 어느 음식의 바로 위에 놓을지로 적는다(깊이를 숫자로 적지 않는다). 앞 음식과의 사이가 넓은 곳에.
      zones: z
        .array(z.object({ before: Id, label: text(12), text: text(40).optional() }).strict())
        .max(4)
        .optional(),
      // 바꿔 보기 — 깊은 것 대신 얕은 것. 같은 조사(식당끼리)·비슷한 종류끼리 짝짓는다.
      swaps: z
        .array(z.object({ from: Id, to: Id }).strict())
        .max(4)
        .optional(),
      // 보는 사람의 하루 평균을 같은 바다에 띄운다(로그인했을 때만).
      my: MealStatsNutrientKey.optional(),
      // 표준데이터에서 한 그릇 무게까지 조사한 식당 음식(외식(분석함량)) 모두 가운데 한 그릇이 기준을 넘는 것의 수 — build:meal-stories 가 세어 foods.json 에
      // 적는다(원고에 숫자를 적지 않는다). 음식이 모두 한 그릇(dish) 값일 때만.
      census: z.literal('eatout').optional(),
      note: text(90).optional(),
    })
    .strict(),
  // 바꿔 보기 — 레시피 재료 가운데 집에 없을 수 있는 것(slots)에 대신 넣을 것을 한두 가지 붙인다. 원고는 재료·그램·이름만 적고,
  // 조합마다의 한 그릇 값과 이름은 서버가 낸다(resolve). 냉장고(look fridge)만 그린다 — 레시피 재료를 칸(shelves)에 놓는다.
  z
    .object({
      type: z.literal('swap'),
      title: text(32),
      basis: text(24).optional(),
      // 냉장고 칸마다 놓을 레시피 재료(ingredient = 레시피 재료의 식품 id). 레시피 재료는 모두 한 번씩 놓는다(점검).
      shelves: z
        .array(
          z
            .object({
              shelf: MealStoryFridgeShelf,
              items: z
                .array(
                  z
                    .object({
                      ingredient: Id,
                      // 냉장고에 붙는 짧은 이름 — 안 적으면 재료 이름.
                      label: text(8).optional(),
                      item: MealStoryFridgeItem.optional(),
                    })
                    .strict(),
                )
                .min(1)
                .max(4),
            })
            .strict(),
        )
        .min(1)
        .max(6),
      slots: z
        .array(
          z
            .object({
              // 바꿀 레시피 재료(식품 id).
              ingredient: Id,
              // '달걀이 없으면'.
              missing: text(12),
              // 대신 넣을 것 — 양은 그램으로, 이름 옆 말('1개')은 sub. 양은 서버가 붙인다('1개 50g').
              options: z
                .array(
                  z
                    .object({
                      food: Id,
                      grams: z.number().positive().max(2000),
                      label: text(8),
                      sub: text(8).optional(),
                      item: MealStoryFridgeItem.optional(),
                    })
                    .strict(),
                )
                .min(1)
                .max(3),
            })
            .strict(),
        )
        .min(1)
        .max(5),
      // 이름 붙인 조합 — 재료 → 대신 넣을 것(food). 적지 않은 재료는 레시피 그대로.
      courses: z
        .array(z.object({ name: text(12), say: text(30).optional(), picks: z.record(Id, Id) }).strict())
        .max(5)
        .optional(),
      note: text(90).optional(),
    })
    .strict(),
  z
    .object({
      type: z.literal('list'),
      title: text(32),
      items: z
        .array(z.object({ title: text(22), text: text(70).optional(), icon: MealStoryIcon.optional() }).strict())
        .min(2)
        .max(6),
      note: text(90).optional(),
    })
    .strict(),
  z.object({ type: z.literal('ingredients'), title: text(32) }).strict(),
  z.object({ type: z.literal('step'), step: z.number().int().min(1).max(8) }).strict(),
  z
    .object({
      type: z.literal('nutrition'),
      title: text(32),
      nutrients: z.array(MealStoryNutrient).min(2).max(6),
      // 영양 탭과 같은 주의 문구(meal-nutrition.defs 의 caution)를 붙인다.
      cautions: z.array(z.enum(MEAL_STORY_CAUTION_KEYS)).max(2).optional(),
      note: text(90).optional(),
    })
    .strict(),
  z
    .object({
      type: z.literal('outro'),
      title: text(32),
      text: text(90).optional(),
      actions: z.array(MealStoryAction).min(1).max(4),
    })
    .strict(),
]);
export type MealStoryScriptSceneType = z.infer<typeof MealStoryScriptScene>;

const num = z.number().nonnegative().nullable().optional();
export const MealStoryPer100 = z
  .object({
    kcal: num,
    carbG: num,
    proteinG: num,
    fatG: num,
    sugarG: num,
    fiberG: num,
    sodiumMg: num,
    potassiumMg: num,
    calciumMg: num,
    vitaminCMg: num,
  })
  .strict();
export type MealStoryPer100Type = z.infer<typeof MealStoryPer100>;

const count = z.number().int().nonnegative().optional();
export const MealStoryPer100Counts = z
  .object({ kcal: count, carbG: count, proteinG: count, fatG: count, sugarG: count, fiberG: count, sodiumMg: count, potassiumMg: count, calciumMg: count, vitaminCMg: count })
  .strict();
export type MealStoryPer100CountsType = z.infer<typeof MealStoryPer100Counts>;

// 식약처 표준데이터 식품코드(R101-024020002-0000 · P113-206020400-0227).
const FoodCode = z.string().regex(/^[A-Z]\d{3}-\d{9}-\d{4}$/, '식품코드 형식(R101-024020002-0000)');

export const MealStoryFoodSpec = z
  .object({
    id: Id,
    label: text(30),
    // 한 식품 — raw = 원재료성 식품 표준데이터(15100065), processed = 가공식품 표준데이터(15100066),
    // dish = 음식 표준데이터(15100070)의 분석한 한 그릇(외식·가정식 — 급식·산출·간편조리세트는 빌더가 막는다).
    ref: z.object({ db: z.enum(['raw', 'processed', 'dish']), code: FoodCode }).strict().optional(),
    // 여러 제품의 중앙값 — 식품명이 all 을 모두, any 중 하나를 품고 none 은 없는 행. 분류로도 고른다: category = 식품대분류명,
    // rep = 대표식품명('라면'·'배추김치'), sub = 식품소분류명('유탕면'·'프레스햄'). 이름(all)이나 대표식품명(rep) 중 하나는 있어야 한다.
    // processed-full = 가공식품 전체판(33만 행) — processed 는 5만 행에서 잘린 조각이라 제품을 견주는 편은 전체판으로 낸다.
    // pick 을 주면 중앙값 대신 그 영양소 순으로 줄 세운 아래에서 10%째(low)·위에서 10%째(high) 값 — '같은 종류도 제품마다
    // 다르다'를 보일 때. 그 영양소만 값이 있다(다른 영양소까지 따로따로 뽑으면 어느 제품의 값도 아닌 조합이 된다).
    // weight = 포장 무게(g)로 고르기 — '한 봉짜리'(라면 100~140g). 무게를 적지 않은 제품은 빠진다.
    group: z
      .object({
        db: z.enum(['raw', 'processed', 'processed-full']),
        all: z.array(text(20)).max(4).optional(),
        any: z.array(text(20)).max(6).optional(),
        none: z.array(text(20)).max(8).optional(),
        category: text(30).optional(),
        rep: text(30).optional(),
        sub: text(30).optional(),
        weight: z
          .object({ min: z.number().positive().max(20000).optional(), max: z.number().positive().max(20000).optional() })
          .strict()
          .refine((w) => w.min !== undefined || w.max !== undefined, { message: 'weight 는 min·max 중 하나는 적는다' })
          .refine((w) => w.min === undefined || w.max === undefined || w.min <= w.max, { message: 'weight 의 min 이 max 보다 크다' })
          .optional(),
        pick: z.object({ by: MealStoryNutrient, at: z.enum(['low', 'high']) }).strict().optional(),
        min: z.number().int().min(2).max(50).optional(),
      })
      .strict()
      .refine((g) => (g.all?.length ?? 0) > 0 || !!g.rep, { message: '묶음은 이름(all)이나 대표식품명(rep) 중 하나로 고른다' })
      .optional(),
    // 표준데이터에 없는 식품 — 값과 출처를 직접 적는다(check 가 사람 확인 목록에 올린다).
    manual: z.object({ per100: MealStoryPer100, source: Id, note: text(80).optional() }).strict().optional(),
  })
  .strict()
  .refine((f) => [f.ref, f.group, f.manual].filter(Boolean).length === 1, {
    message: 'ref·group·manual 중 하나만 적는다',
  });
export type MealStoryFoodSpecType = z.infer<typeof MealStoryFoodSpec>;

export const MealStoryRecipeSpec = z
  .object({
    name: text(30),
    servings: z.number().int().min(1).max(4),
    // 카탈로그 음식으로 맞출 때의 조리형태·요리 계통([이 레시피로 기록]). 계통을 적지 않으면 'other'.
    dishType: FoodDishType,
    cuisine: FoodCuisine.optional(),
    ingredients: z
      .array(
        z
          .object({
            food: Id,
            grams: z.number().positive().max(2000),
            label: text(24),
            note: text(30).optional(),
            // 묶음(예: sauce) — { recipe, part } 가 이 묶음 재료만 더한다.
            part: Id.optional(),
            // 영상 소품 그림(재료가 냄비로 날아든다) — 없으면 첫 글자.
            icon: MealStoryIcon.optional(),
          })
          .strict(),
      )
      .min(1)
      .max(20),
    steps: z
      .array(z.object({ text: text(100), tip: text(60).optional(), image: ImageName.optional(), icon: MealStoryIcon.optional() }).strict())
      .min(1)
      .max(8),
  })
  .strict();
export type MealStoryRecipeSpecType = z.infer<typeof MealStoryRecipeSpec>;

export const MealStorySourceSpec = z
  .object({ id: Id, label: text(100), url: z.string().url().max(300).optional() })
  .strict();

export const MealStoryScript = z
  .object({
    slug: z.string().max(60).regex(MEAL_STORY_SLUG_PATTERN),
    status: MealStoryStatus,
    title: text(32),
    summary: text(90),
    topic: MealStoryTopic.strict().optional(),
    // 영상의 그림체 — 안 적으면 종이 오리기(paper). chalk(칠판 메뉴판)·route(노선도)·table(밥상)·pixel(도트 블록)·sea(바다 — 영상이
    // 아니라 스크롤해 내려가는 화면)는 레시피 장면을 못 그리고, 따라가기는 route 만, 한 상은 table 만, 칸 채우기는 pixel 만, 깊이
    // 내려가기는 sea 만 그린다(점검이 막는다 — meal-story.defs 의 MEAL_STORY_LOOK_SCENES). fridge(냉장고 — 이것도 영상이 아니다)는
    // 바꿔 보기를 그리는 유일한 그림체이고 레시피 장면도 그린다.
    look: MealStoryLook.optional(),
    publishedAt: DateString,
    reviewedAt: DateString.nullable(),
    cover: ImageName.optional(),
    // 그림 표지 — 영상의 표지를 가로 그림 한 장으로 뽑은 것(tools/meal-motion 의 npm run poster 가 만든다, 이름 poster-<해시>.jpg).
    // 목록 카드와 공유 미리보기에만 쓰고(사진 표지가 있으면 사진이 먼저), 영상의 표지 장면에는 넣지 않는다.
    poster: ImageName.optional(),
    sources: z.array(MealStorySourceSpec).max(12),
    // 바꿔 보기 편은 대신 넣을 재료만큼 늘어난다(2026-12-25 비빔국수 편 34가지).
    foods: z.array(MealStoryFoodSpec).max(40),
    recipe: MealStoryRecipeSpec.optional(),
    scenes: z.array(MealStoryScriptScene).min(3).max(14),
  })
  .strict();
export type MealStoryScriptType = z.infer<typeof MealStoryScript>;

// foods.json — build:meal-stories 가 표준데이터에서 채운 100g당 값. 손으로 고치지 않는다.
export const MealStoryFoodsFile = z
  .object({
    generatedBy: z.literal('build:meal-stories'),
    foods: z.record(
      z.string(),
      z
        .object({
          per100: MealStoryPer100,
          // 기준량(100g·100ml)
          basis: z.enum(['100g', '100ml']),
          provenance: text(240),
          source: Id,
          // 음식 표준데이터의 한 그릇 무게(g) — { dish } 가리킴이 100g당 값에 곱한다.
          servingG: z.number().positive().optional(),
          // 묶음 중앙값이면 고른 제품 수와 이름 몇 개. counts — 값을 적은 제품이 묶음보다 적은 영양소만(식이섬유는 라벨에
          // 없는 제품이 많다). 화면이 'N개 제품의 중앙값'이라고 밝힌다. pick — 중앙값이 아니라 낮은·높은 쪽 값을 뽑은 묶음.
          matched: z
            .object({
              count: z.number().int().positive(),
              names: z.array(z.string()).max(10),
              counts: MealStoryPer100Counts.optional(),
              pick: z.enum(['low', 'high']).optional(),
            })
            .strict()
            .optional(),
        })
        .strict(),
    ),
    // 깊이 내려가기의 census — 표준데이터에서 한 그릇 무게까지 조사한 식당 음식 total 가지 가운데 한 그릇의 nutrient 가 limit 을 넘는 것 over 가지.
    census: z
      .object({
        scope: z.literal('eatout'),
        nutrient: MealStoryNutrient,
        limit: z.number().positive(),
        total: z.number().int().positive(),
        over: z.number().int().nonnegative(),
      })
      .strict()
      .optional(),
  })
  .strict();
export type MealStoryFoodsFileType = z.infer<typeof MealStoryFoodsFile>;
