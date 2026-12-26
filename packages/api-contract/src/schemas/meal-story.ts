import { z } from 'zod';
import { FoodDishType } from './food.js';
import { MealNutrientKey, MealStatsNutrientKey } from './meal.js';

// 건강식단 스토리(2026-11-09) — 주제 하나(나트륨 줄이기 …)를 장면 여러 장으로 넘겨 보는 손수 만든 콘텐츠. 누구나 본다.
// 원고는 서버 파일(apps/friendly/content/meal-stories/<slug>/story.json)이고 숫자를 직접 적지 않는다 — 섭취기준·식품
// 100g당 값(식약처 표준데이터 코드)·레시피 합계·내 기록을 가리키면 서버가 값을 계산해 아래 응답에 넣는다.
// 만드는 절차는 docs/meal-story-authoring.md.

const DateString = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'YYYY-MM-DD 형식이어야 합니다');

export const MEAL_STORY_SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const MEAL_STORY_IMAGE_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*\.(?:jpg|jpeg|png|webp)$/;

/** 스토리가 다루는 영양 값(100g당·1인분) — 식품 표준데이터에서 늘 채워지는 것만. */
export const MealStoryNutrient = z.enum([
  'kcal',
  'carbG',
  'proteinG',
  'fatG',
  'sugarG',
  'fiberG',
  'sodiumMg',
  'potassiumMg',
  'calciumMg',
  'vitaminCMg',
]);
export type MealStoryNutrientType = z.infer<typeof MealStoryNutrient>;

/**
 * 영상 소품(종이로 오린 그림) — 목록 항목·재료·만드는 법 단계 옆에 움직이는 그림. 없으면 화면이 번호·첫 글자로 대신한다.
 * 새 이름은 웹 motion/paper 의 그림과 함께 늘린다.
 */
export const MealStoryIcon = z.enum([
  'bowl',
  'kimchi',
  'sauce',
  'can',
  'ramen',
  'shaker',
  'spoon',
  'lemon',
  'magnifier',
  'label',
  'dip',
  'noodle',
  'tomato',
  'onion',
  'garlic',
  'oil',
  'leaf',
  'cheese',
  'pot',
  'pan',
  'plate',
  'timer',
  'clock',
  // 식이섬유 편(2026-11-10) — 밥공기·버섯·당근·달걀·콩나물·콩·사과·물컵·참기름·간장·볶는 팬·비빔밥 그릇
  'rice',
  'mushroom',
  'carrot',
  'egg',
  'sprout',
  'bean',
  'apple',
  'water',
  'sesame',
  'soy',
  'stirfry',
  'bibimbap',
  // 칼슘 편(2026-11-11) — 우유·멸치·케일·두부·요거트·대파·깨·볶음밥 그릇
  'milk',
  'anchovy',
  'kale',
  'tofu',
  'yogurt',
  'scallion',
  'sesameseed',
  'friedrice',
  // 비타민 C 편(2026-11-11) — 파프리카·브로콜리·키위·귤·닭가슴살·고구마·샐러드 그릇
  'paprika',
  'broccoli',
  'kiwi',
  'tangerine',
  'chicken',
  'sweetpotato',
  'salad',
  // 면 편(2026-11-12) — 삶은 면 타래 여섯(소면·메밀국수·우동·쌀국수·당면·스파게티)·곤약면·두부면·국수호박·오이·고추장·비빔국수 그릇
  'somen',
  'soba',
  'udon',
  'ricenoodle',
  'glassnoodle',
  'spaghetti',
  'konjac',
  'tofunoodle',
  'squash',
  'cucumber',
  'gochujang',
  'bibimnoodle',
  // 외식 편(2026-11-12) — 식당 음식 한 그릇: 국물 면 여섯·밥 다섯·찌개와 탕 여섯
  'udonbowl',
  'naengmyeon',
  'jjamppong',
  'jajangmyeon',
  'kalguksu',
  'pho',
  'gukbap',
  'deopbap',
  'jajangbap',
  'gimbap',
  'hoedeopbap',
  'haejangguk',
  'chueotang',
  'budaejjigae',
  'kimchijjigae',
  'sundaeguk',
  'sundubu',
]);
export type MealStoryIconType = z.infer<typeof MealStoryIcon>;

/**
 * 한 상 장면의 그릇에 담긴 것(위에서 내려다본 모습) — 영상이 그릇 안을 이 모습으로 칠한다. 음식 하나하나의 그림이 아니라
 * 무리(밥·맑은 국·찌개·김치·나물·달걀·고기·생선·두부·그 밖의 반찬)다. 없으면 빈 접시.
 */
export const MealStoryDishKind = z.enum(['rice', 'soup', 'stew', 'kimchi', 'greens', 'egg', 'meat', 'fish', 'tofu', 'side']);
export type MealStoryDishKindType = z.infer<typeof MealStoryDishKind>;

/**
 * 깊이 내려가기 장면의 음식이 바다에서 보이는 모습(2026-12-23) — 면은 해파리(엎은 그릇이 갓, 면발이 촉수), 뚝배기는 거북이,
 * 김밥·만두·생선구이는 물고기, 피자는 가오리, 밥은 조개, 샐러드·비빔밥은 말미잘. 새 이름은 웹 motion/sea 의 그림과 함께 늘린다.
 */
export const MealStoryCreature = z.enum([
  'rice',
  'salad',
  'grilledfish',
  'steamedegg',
  'gimbap',
  'dumpling',
  'pizza',
  'bibimbap',
  'perillanoodle',
  'galbitang',
  'sundaeguk',
  'ramen',
  'pho',
  'kimchijjigae',
  'jajangmyeon',
  'kimchiramen',
  'jjamppong',
  'kimchiudon',
  'haejangguk',
  'naengmyeon',
  'udon',
]);
export type MealStoryCreatureType = z.infer<typeof MealStoryCreature>;

/**
 * 냉장고에 놓이는 재료의 그림(2026-12-25 냉장고 그림체) — 바꿔 보기 장면이 재료와 대신 넣을 것을 이 모습으로 칸에 놓는다.
 * 종이 오리기 소품(MealStoryIcon)과 따로 그린다. 새 이름은 웹 motion/fridge 의 그림과 함께 늘린다.
 */
export const MealStoryFridgeItem = z.enum([
  'somen',
  'konjac',
  'cabbage',
  'squash',
  'egg',
  'tofu',
  'chicken',
  'tuna',
  'cucumber',
  'carrot',
  'perilla',
  'lettuce',
  'gochujang',
  'soy',
  'vinegar',
  'sesameoil',
  'perillaoil',
  'sesame',
]);
export type MealStoryFridgeItemType = z.infer<typeof MealStoryFridgeItem>;

/** 냉장고의 칸 — 위 칸·가운데 칸·채소칸(서랍)·문칸(양념병). */
export const MealStoryFridgeShelf = z.enum(['top', 'middle', 'drawer', 'door']);
export type MealStoryFridgeShelfType = z.infer<typeof MealStoryFridgeShelf>;

/** 바꿔 보기의 한 그릇 값 — 열량·단백질·나트륨(레시피 영양과 같은 반올림). 값을 모르는 영양소는 null. */
export const MealStorySwapTotals = z.object({
  kcal: z.number().nullable(),
  proteinG: z.number().nullable(),
  sodiumMg: z.number().nullable(),
});
export type MealStorySwapTotalsType = z.infer<typeof MealStorySwapTotals>;

export const MealStoryStatus = z.enum(['draft', 'published']);
export type MealStoryStatusType = z.infer<typeof MealStoryStatus>;

/** 양팔저울. 음식 그림은 웹과 그림 표지가 같이 쓴다. 눈금의 인덱스는 담은 음식의 g이다. */
export const MealStoryScaleIcon = z.enum(['egg', 'chicken', 'peanut', 'chickpea', 'tofu', 'salmon', 'beef', 'milk']);
export type MealStoryScaleIconType = z.infer<typeof MealStoryScaleIcon>;
export const MealStoryScaleFood = z.object({
  id: z.string(),
  label: z.string(),
  short: z.string(),
  icon: MealStoryScaleIcon,
  source: z.string(),
  detail: z.string().nullable(),
  servingG: z.number().int().positive(),
  matchG: z.number().int().positive(),
  // 반올림 전 단백질 양으로 맞춘 범위와 표시할 [단백질 g, 열량 kcal]. 0g은 빈 접시다.
  near: z.tuple([z.number().int(), z.number().int()]),
  values: z.array(z.tuple([z.number(), z.number()])),
});
export type MealStoryScaleFoodType = z.infer<typeof MealStoryScaleFood>;

/**
 * 스토리 주제 — 영양 탭 영양소 + 열량(kcal, 2026-11-12 면 편). 열량은 '많음'·'부족' 판정이 없어(영양 탭에 줄이 없고 통계의
 * 열량 줄도 판정을 주지 않는다) 내 기록에 맞춰 잇지 않는다 — 목록, 홈의 가장 새 이야기, 기록 상세의 레시피 링크로 들어온다.
 * 당류(sugar, 2026-11-21 음료 편)도 같다 — 영양 탭에 줄이 없고 통계의 당류 줄은 열량 중 비율만 보인다.
 */
export const MealStoryTopicNutrient = z.enum([...MealNutrientKey.options, 'kcal', 'sugar']);
export type MealStoryTopicNutrientType = z.infer<typeof MealStoryTopicNutrient>;

export const MealStoryTopic = z.object({
  // 영양 탭 영양소(또는 열량) — 그 줄이 '많음'(reduce)·'부족'(increase)일 때 이 스토리를 잇는다.
  nutrient: MealStoryTopicNutrient,
  direction: z.enum(['reduce', 'increase']),
});
export type MealStoryTopicType = z.infer<typeof MealStoryTopic>;

/**
 * 같은 양을 다른 단위로 본 값(나트륨 → 소금) — 서버가 환산하고 근거를 숫자의 sources 에 넣는다.
 * 내 기록(my)은 서버가 값을 모르므로 value 는 null 이고, 화면이 내 값 ÷ per 로 같은 식을 쓴다.
 */
export const MealStoryEquivalent = z.object({
  // 무엇으로 바꿨는지(예: '소금').
  label: z.string(),
  value: z.number().nullable(),
  unit: z.string(),
  // 환산 단위 1 이 원래 단위로 얼마인지(소금 1g = 나트륨 400mg) — 환산 값 = 원래 값 ÷ per.
  per: z.number().positive(),
});
export type MealStoryEquivalentType = z.infer<typeof MealStoryEquivalent>;

/** 장면 속 숫자 하나 — 서버가 계산한 값과 그 근거. */
export const MealStoryFigure = z.object({
  // 계산한 값(단위대로 반올림). 내 기록(my)은 서버가 모르니 null — 화면이 통계(stats/nutrients)에서 채운다.
  value: z.number().nullable(),
  unit: z.string(),
  // 무엇의 값인지 짧게(예: '스파게티 건면 80g', '성인 하루', '1인분').
  basis: z.string().nullable(),
  // 덧말 — 서버가 표에서 만든 글(나이별 기준, 값을 모르는 재료 등).
  detail: z.string().nullable(),
  // 값의 출처 id(MealStory.sources).
  sources: z.array(z.string()),
  // 내 기록 값이면 통계 영양소 키.
  my: MealStatsNutrientKey.nullable(),
  // 다른 단위로 본 값 — 큰 숫자(stat) 장면의 나트륨 숫자에만(소금 몇 g). 없으면 null.
  equivalent: MealStoryEquivalent.nullable(),
});
export type MealStoryFigureType = z.infer<typeof MealStoryFigure>;

export const MealStoryIngredient = z.object({
  label: z.string(),
  grams: z.number(),
  note: z.string().nullable(),
  // 값을 가져온 식품 이름(원고 foods 의 label).
  food: z.string(),
  icon: MealStoryIcon.nullable(),
});
export type MealStoryIngredientType = z.infer<typeof MealStoryIngredient>;

export const MealStoryNutritionRow = z.object({
  key: MealStoryNutrient,
  label: z.string(),
  figure: MealStoryFigure,
});
export type MealStoryNutritionRowType = z.infer<typeof MealStoryNutritionRow>;

// record = 이 레시피로 기록 · recipe = 레시피 전체 보기 · share = 공유 · stats = 통계에서 보기 ·
// log = 먹은 메뉴 기록하기(새 기록 화면 — 식당을 고르고 그 집 메뉴에서 넣는다. 레시피 없이 메뉴를 견주는 편).
export const MealStoryAction = z.enum(['record', 'recipe', 'share', 'stats', 'log']);
export type MealStoryActionType = z.infer<typeof MealStoryAction>;

const ImageUrl = z.string().nullable();

export const MealStoryScene = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('balance'),
    title: z.string(),
    basis: z.string(),
    note: z.string(),
    reference: MealStoryScaleFood.nullable(),
    options: z.array(MealStoryScaleFood),
  }),
  z.object({
    type: z.literal('cover'),
    kicker: z.string(),
    title: z.string(),
    subtitle: z.string().nullable(),
    image: ImageUrl,
  }),
  z.object({
    type: z.literal('stat'),
    title: z.string(),
    figures: z.array(z.object({ label: z.string(), figure: MealStoryFigure })),
    note: z.string().nullable(),
  }),
  z.object({
    type: z.literal('bars'),
    title: z.string(),
    bars: z.array(
      z.object({
        label: z.string(),
        figure: MealStoryFigure,
        // 막대 옆 작은 값(예: 열량 막대 옆 단백질).
        aside: z.object({ label: z.string(), figure: MealStoryFigure }).nullable(),
        highlight: z.boolean(),
      }),
    ),
    // 막대가 둘이고 한쪽이 다른 쪽의 정수배로 말해도 될 때(서버가 두 값으로 계산 — 어림이 15% 넘게 벗어나면 null).
    // 보통은 작은 쪽에 '약 N분의 1'(bar = 작은 막대의 차례, denominator = N). 강조한 막대가 큰 쪽이면 그 막대에 '약 N배'
    // (multiple true, bar = 큰 막대의 차례 — '한 접시면 권장량의 약 2배').
    fraction: z.object({ bar: z.number().int(), denominator: z.number().int(), multiple: z.boolean() }).nullable(),
    note: z.string().nullable(),
  }),
  // 줄 세우기(2026-11-12) — 여러 가지(4~7)를 같은 잣대로 한 줄씩 견준다. 막대(bars)는 둘~넷을 크게, 이것은 여럿을 가늘게.
  z.object({
    type: z.literal('lineup'),
    title: z.string(),
    // 무엇을 같은 잣대로 쟀는지(예: '삶은 면 100g', '한 번 먹는 양') — 제목 아래 한 줄. 없으면 null.
    basis: z.string().nullable(),
    rows: z.array(
      z.object({
        label: z.string(),
        // 이름 옆 작은 글(예: '마른 면 100g', '한 봉 200g') — 줄마다 양이 다를 때.
        sub: z.string().nullable(),
        figure: MealStoryFigure,
        icon: MealStoryIcon.nullable(),
        highlight: z.boolean(),
      }),
    ),
    note: z.string().nullable(),
  }),
  // 따라가기(2026-11-26) — 끼니(정류장)를 차례로 더해 가며 기준을 어디서 넘는지 보인다. 막대·줄 세우기는 견주고, 이것은 쌓는다.
  // 지어낸 하루를 따라가는 장면이라 잣대(basis)가 예시임을 밝힌다. 영상은 노선도 그림체(look route)만 그린다.
  z.object({
    type: z.literal('journey'),
    title: z.string(),
    // 누구의 어떤 하루인지('어느 직장인의 하루 · 예시') — 제목 아래 한 줄.
    basis: z.string(),
    // 넘지 않으려는 기준(하루 기준) — 길 위에 금을 긋는다. label 은 한 줄 말에도 쓴다('점심에 하루 기준을 넘었어요').
    limit: z.object({ label: z.string(), figure: MealStoryFigure }),
    stops: z.array(
      z.object({
        // 언제('아침') — 한 줄 말에도 쓴다.
        label: z.string(),
        // 시각('08:10'). 없으면 null.
        time: z.string().nullable(),
        // 무엇을('김밥 한 줄').
        name: z.string(),
        // 옆 글('편의점 · 250g'). 없으면 null.
        sub: z.string().nullable(),
        // 이 정류장에서 더해지는 값.
        figure: MealStoryFigure,
        // 여기까지 쌓인 값 — 서버가 화면에 보이는 값(반올림한 것)들을 더한다. 여기까지 하나라도 값을 모르면 null.
        total: z.number().nullable(),
        // 쌓인 값이 기준의 몇 %인지(반올림) — 쌓인 값이나 기준을 모르면 null.
        percent: z.number().int().nullable(),
      }),
    ),
    // 쌓인 값이 기준을 처음 넘는 정류장의 차례(0부터). 끝까지 안 넘거나 값을 모르면 null.
    crossAt: z.number().int().nullable(),
    // 끝까지 쌓인 값이 기준의 '약 N배'로 말해도 될 때(N ≥ 2, 서버 어림 — 실제 비와 15% 넘게 벗어나면 null).
    multiple: z.number().int().nullable(),
    // 견줄 다른 하루(이 편의 앞선 따라가기 장면)의 합계 — 같은 길이 잣대로 그리고 그 끝을 흐리게 보인다. 없으면 null.
    versus: z.object({ label: z.string(), total: z.number() }).nullable(),
    note: z.string().nullable(),
  }),
  // 한 상(2026-11-29) — 한 끼 상차림의 그릇들이 합계에서 차지하는 몫. 막대·줄 세우기는 견주고 따라가기는 쌓고, 이것은 나눈다
  // ('한 상의 단백질은 어디서 오나'). 지어낸 상차림이라 잣대(basis)가 예시임을 밝힌다. 영상은 밥상 그림체(look table)만 그린다.
  z.object({
    type: z.literal('spread'),
    title: z.string(),
    // 어떤 상인지('집밥 한 상 · 예시') — 제목 아래 한 줄.
    basis: z.string(),
    dishes: z.array(
      z.object({
        // 무엇을('된장찌개').
        label: z.string(),
        // 옆 글('한 공기 · 210g'). 없으면 null.
        sub: z.string().nullable(),
        // 그릇에 담긴 것의 모습 — 영상의 그릇 그림. 없으면 null.
        kind: MealStoryDishKind.nullable(),
        figure: MealStoryFigure,
        // 합계에서 이 그릇의 몫(%, 반올림) — 합계를 모르면 null. 반올림이라 다 더해 100 이 아닐 수 있다.
        share: z.number().int().nullable(),
        // 눈에 띄게 할 그릇(앞 상에 새로 올린 것).
        highlight: z.boolean(),
      }),
    ),
    // 그릇들의 합 — 서버가 화면에 보이는 값(반올림한 것)들을 더한다. 하나라도 값을 모르면 null.
    total: z.number().nullable(),
    unit: z.string(),
    // 몫이 가장 큰 그릇의 차례(0부터) — 합계를 모르면 null.
    top: z.number().int().nullable(),
    // 견줄 다른 상(이 편의 앞선 한 상 장면)의 합계. 없으면 null.
    versus: z.object({ label: z.string(), total: z.number() }).nullable(),
    note: z.string().nullable(),
  }),
  // 칸 채우기(2026-11-30) — 기준(하루 기준)을 칸으로 나눈 판에 항목이 몇 칸을 채우는지 센다('간식 하나가 하루 판의 몇 칸').
  // 하나씩 따로 세거나(stack false — 항목마다 판 하나), 한 판에 차례로 쌓는다(stack true — 넘치는 순간을 보인다).
  // 영상은 도트 블록 그림체(look pixel)만 그린다.
  z.object({
    type: z.literal('board'),
    title: z.string(),
    // 무엇을 올렸는지('빵 한 개씩 · 제품들의 가운데 값') — 쌓는 판은 지어낸 조합이라 예시임을 밝힌다.
    basis: z.string(),
    // 판 전체가 뜻하는 기준(하루 기준). label 은 한 줄 말에도 쓴다.
    limit: z.object({ label: z.string(), figure: MealStoryFigure }),
    // 판의 칸 수(10의 배수 — 한 줄에 열 칸).
    cells: z.number().int(),
    // 한 칸의 양(기준 ÷ 칸 수, 기준과 같은 단위) — 기준을 모르면 null.
    cell: z.number().nullable(),
    stack: z.boolean(),
    items: z.array(
      z.object({
        label: z.string(),
        sub: z.string().nullable(),
        figure: MealStoryFigure,
        // 이 항목이 채우는 칸 수(반올림) — 쌓는 판에서는 여기까지 쌓인 칸에서 앞 항목까지를 뺀 수(합이 어긋나지 않게). 값을 모르면 null.
        cells: z.number().int().nullable(),
        // 기준의 몇 %(반올림) — 쌓는 판에서는 여기까지 쌓인 값의 %. 값이나 기준을 모르면 null.
        percent: z.number().int().nullable(),
        // 쌓는 판: 여기까지 쌓인 값(화면에 보이는 값들의 합). 따로 세는 판이거나 값을 모르면 null.
        total: z.number().nullable(),
      }),
    ),
    // 쌓는 판: 쌓인 값이 기준을 처음 넘는 항목의 차례(0부터). 안 넘거나 따로 세는 판이면 null.
    crossAt: z.number().int().nullable(),
    // 쌓는 판: 끝까지 쌓인 값이 기준의 '약 N배'로 말해도 될 때(N ≥ 2, 서버 어림). 아니면 null.
    multiple: z.number().int().nullable(),
    note: z.string().nullable(),
  }),
  // 깊이 내려가기(2026-12-23) — 음식 여럿(6~24)을 값만큼 깊은 곳에 놓는다. 다른 장면은 재생해서 보지만 이것은 보는 사람이
  // 스크롤해 내려간다: 내려간 만큼이 곧 값이다(직선 눈금). 바다 그림체(look sea)만 그리고, 글로 보기는 얕은 것부터 줄로 적는다.
  z.object({
    type: z.literal('dive'),
    title: z.string(),
    // 무엇을 놓았는지('식당·집 음식 한 그릇').
    basis: z.string(),
    // 음식 하나를 세는 말('한 그릇') — '여기부터는 한 그릇만으로 하루 기준을 넘어요'.
    each: z.string(),
    limit: z.object({ label: z.string(), figure: MealStoryFigure }),
    // 얕은 것(작은 값)부터 — 서버가 값 순으로 놓는다. 값을 모르거나 단위가 기준과 다른 음식은 빠진다(점검이 알린다).
    items: z.array(
      z.object({
        label: z.string(),
        // 옆 글('식당 한 그릇 · 900g'). 없으면 null.
        sub: z.string().nullable(),
        creature: MealStoryCreature,
        figure: MealStoryFigure,
        // 기준의 몇 %(반올림 — 아주 작은 값은 0). 기준을 모르면 null.
        percent: z.number().int().nullable(),
        // 이것 하나로 기준을 넘는다.
        over: z.boolean(),
      }),
    ),
    // 구간 이름 — before(음식의 차례)의 바로 위, 앞 음식과의 사이에 놓인다.
    zones: z.array(z.object({ before: z.number().int(), label: z.string(), text: z.string().nullable() })),
    // 이것 하나로 기준을 넘는 첫 음식의 차례. 없으면 null.
    crossAt: z.number().int().nullable(),
    // 바꿔 보기 — 깊은 것(from) 대신 얕은 것(to), diff 는 그만큼 얕아지는 값(기준과 같은 단위), percent 는 기준의 몇 %인지.
    swaps: z.array(z.object({ from: z.number().int(), to: z.number().int(), diff: z.number(), percent: z.number().int().nullable() })),
    // 보는 사람의 하루 평균을 같은 바다에 띄울 때의 통계 영양소 키(값은 화면이 통계에서 채운다). 없으면 null.
    my: MealStatsNutrientKey.nullable(),
    // 표준데이터의 분석한 식당 음식 가운데 한 그릇 무게까지 있는 것 모두(total)와 그 한 그릇이 기준을 넘는 것(over)의 수. 세지 않았으면 null.
    census: z.object({ total: z.number().int(), over: z.number().int() }).nullable(),
    note: z.string().nullable(),
  }),
  // 바꿔 보기(2026-12-25) — 레시피 재료 가운데 집에 없을 수 있는 것을 대신 넣을 것으로 바꿔 한 그릇 값이 어떻게 달라지는지 본다.
  // 견주기·쌓기·나누기·세기·내려가기에 이어 바꾸기. 냉장고 그림체(look fridge)만 그리고 영상이 아니다 — 보는 사람이 재료를 눌러 고른다.
  // 조합마다의 한 그릇 값(combos)은 서버가 미리 낸다: 화면은 고르기만 하고, 차이는 두 조합의 값을 빼서 보인다.
  z.object({
    type: z.literal('swap'),
    title: z.string(),
    // 무엇을 바꿔 보는지('반반 비빔국수 1인분'). 없으면 null.
    basis: z.string().nullable(),
    // 냉장고에 놓인 레시피 재료 — 칸마다 차례대로. slot 이 있으면 바꿀 수 있는 재료이고 그 칸의 지금 고른 것으로 그린다
    // (label·amount·item 은 레시피 그대로일 때의 것).
    shelves: z.array(
      z.object({
        shelf: MealStoryFridgeShelf,
        items: z.array(
          z.object({
            label: z.string(),
            amount: z.string().nullable(),
            item: MealStoryFridgeItem.nullable(),
            slot: z.number().int().nullable(),
          }),
        ),
      }),
    ),
    // 바꿀 수 있는 재료 — options[0] 은 레시피 그대로, 그 뒤가 대신 넣을 것.
    slots: z.array(
      z.object({
        // '달걀이 없으면'.
        missing: z.string(),
        options: z.array(
          z.object({
            label: z.string(),
            // 양('1개 50g') — 원고의 그램을 서버가 붙인다.
            amount: z.string().nullable(),
            item: MealStoryFridgeItem.nullable(),
          }),
        ),
      }),
    ),
    // 조합(칸마다 고른 차례를 이은 글 '0201') → 한 그릇 값과 기록할 이름('반반 비빔국수(닭가슴살)'). '000…' 이 레시피 그대로이고
    // 그 값은 레시피 영양과 같다.
    combos: z.record(z.string(), MealStorySwapTotals.extend({ name: z.string() })),
    // 이름 붙인 조합('달걀이 없을 때') — 위에 단추로 놓인다.
    courses: z.array(z.object({ name: z.string(), say: z.string().nullable(), pick: z.string() })),
    note: z.string().nullable(),
  }),
  z.object({
    type: z.literal('list'),
    title: z.string(),
    items: z.array(z.object({ title: z.string(), text: z.string().nullable(), icon: MealStoryIcon.nullable() })),
    note: z.string().nullable(),
  }),
  z.object({
    type: z.literal('ingredients'),
    title: z.string(),
    servings: z.number().int(),
    items: z.array(MealStoryIngredient),
  }),
  z.object({
    type: z.literal('step'),
    number: z.number().int(),
    total: z.number().int(),
    text: z.string(),
    tip: z.string().nullable(),
    image: ImageUrl,
    icon: MealStoryIcon.nullable(),
  }),
  z.object({
    type: z.literal('nutrition'),
    title: z.string(),
    servings: z.number().int(),
    rows: z.array(MealStoryNutritionRow),
    cautions: z.array(z.string()),
    note: z.string().nullable(),
  }),
  z.object({
    type: z.literal('outro'),
    title: z.string(),
    text: z.string().nullable(),
    actions: z.array(MealStoryAction),
  }),
]);
export type MealStorySceneType = z.infer<typeof MealStoryScene>;

export const MealStorySourceRef = z.object({
  id: z.string(),
  label: z.string(),
  url: z.string().nullable(),
});

/**
 * 영상의 그림체(2026-11-13) — paper = 종이 오리기(기본), chalk = 칠판 메뉴판(식당 칠판에 분필로 쓴 메뉴판 — 메뉴를 줄 세워
 * 고르는 편), route = 노선도(2026-11-26 — 밝은 바탕의 노선·역명판, 끼니를 따라가며 더하는 편), table = 밥상(2026-11-29 —
 * 위에서 내려다본 한 상, 그릇 크기가 곧 양. 한 상의 몫을 나누는 편), pixel = 도트 블록(2026-11-30 — 짙은 바탕에 네모 블록이
 * 떨어져 판의 칸을 채운다. 기준을 칸으로 세는 편). 영상으로 보기만 달라지고 글로 보기·목록은 같다.
 * sea = 바다(2026-12-23) — 영상이 아니다: 스크롤한 만큼 깊이 내려가는 화면이고 음식이 바다 생물로 제 깊이에 산다.
 * chalk·route·table·pixel·sea 는 레시피 장면(재료·만드는 법·영양정보)을 그리지 않고, 따라가기(journey)는 route 만, 한 상(spread)은
 * table 만, 칸 채우기(board)는 pixel 만, 깊이 내려가기(dive)는 sea 만 그린다.
 * fridge = 냉장고(2026-12-25) — 이것도 영상이 아니다: 장면을 차례로 내려 읽는 화면에 문 열린 냉장고가 놓이고, 없는 재료를 누르면
 * 대신 넣을 것으로 바꿔 한 그릇 값을 본다. 바꿔 보기(swap)는 fridge 만 그리고, 레시피 장면도 그린다.
 * scale = 단백질 저울. 분량을 움직여 단백질을 맞춘 다음 열량으로 바꾸는 장면(balance)을 그린다.
 */
export const MealStoryLook = z.enum(['paper', 'chalk', 'route', 'table', 'pixel', 'sea', 'fridge', 'scale']);
export type MealStoryLookType = z.infer<typeof MealStoryLook>;

export const MealStory = z.object({
  slug: z.string(),
  status: MealStoryStatus,
  title: z.string(),
  summary: z.string(),
  topic: MealStoryTopic.nullable(),
  publishedAt: DateString,
  // 검수일 — 사람이 출처·숫자를 확인한 날. 초안은 null 일 수 있다.
  reviewedAt: DateString.nullable(),
  coverUrl: z.string().nullable(),
  // 영상의 그림체 — 원고가 안 고르면 paper.
  look: MealStoryLook,
  scenes: z.array(MealStoryScene),
  recipe: z
    .object({
      name: z.string(),
      servings: z.number().int(),
      dishType: FoodDishType,
      ingredients: z.array(MealStoryIngredient),
      steps: z.array(z.object({ text: z.string(), tip: z.string().nullable(), image: ImageUrl })),
      // 1인분 영양(원고의 영양 장면과 같은 계산).
      nutrition: z.array(MealStoryNutritionRow),
    })
    .nullable(),
  sources: z.array(MealStorySourceRef),
});
export type MealStoryType = z.infer<typeof MealStory>;

export const MealStoryListItem = z.object({
  slug: z.string(),
  status: MealStoryStatus,
  title: z.string(),
  summary: z.string(),
  topic: MealStoryTopic.nullable(),
  // 그 편의 머리말(표지 장면의 kicker — '국수 열량 줄이기'). 목록 카드가 주제 이름 대신 쓴다 — 한 주제(열량 줄이기)에 편이 여럿이면
  // 주제 이름만으로는 카드가 구분되지 않는다. 표지 장면이 없는 원고는 null(화면이 주제 이름으로 대신한다).
  kicker: z.string().nullable(),
  publishedAt: DateString,
  coverUrl: z.string().nullable(),
  sceneCount: z.number().int(),
  // 그림체 — 바다(sea)는 장면을 넘기지 않고 내려가 보는 이야기라 카드가 장면 수 대신 그렇게 적는다.
  look: MealStoryLook,
  // 이 스토리 레시피를 맞춘 카탈로그 음식 id — 누군가 [이 레시피로 기록]을 누른 적이 있을 때만 있다(없으면 null).
  // 식단 기록 상세가 항목의 foodId 와 맞춰 '이 레시피 이야기 보기'를 잇는다.
  recipeFoodId: z.string().nullable(),
  // 바꿔 보기로 고른 조합대로 기록한 음식들의 id(레시피 그대로는 recipeFoodId) — 기록 상세가 같이 맞춰 본다. 서버는 늘 싣고
  // (없으면 빈 목록), 이 칸이 생기기 전의 응답·시험 자료에는 없을 수 있다.
  swapFoodIds: z.array(z.string()).optional(),
});
export type MealStoryListItemType = z.infer<typeof MealStoryListItem>;

export const MealStoryListResult = z.object({ items: z.array(MealStoryListItem) });
export type MealStoryListResultType = z.infer<typeof MealStoryListResult>;

export const MealStorySlugParams = z.object({
  slug: z.string().max(60).regex(MEAL_STORY_SLUG_PATTERN),
});

export const MealStoryImageParams = z.object({
  slug: z.string().max(60).regex(MEAL_STORY_SLUG_PATTERN),
  file: z.string().max(60).regex(MEAL_STORY_IMAGE_PATTERN),
});

/**
 * [이 레시피로 기록]의 몸 — 바꿔 보기에서 고른 조합(swap 장면의 combos 키 '0201')이면 그 조합의 값으로 음식을 맞춘다.
 * 없거나 '000…' 이면 레시피 그대로. 저울은 balance에 원고에서 정한 음식 id만 받는다.
 */
export const MealStoryFoodBody = z
  .union([
    z.object({ swap: z.string().regex(/^\d{1,8}$/).optional() }).strict(),
    z.object({ balance: z.string().max(40).regex(MEAL_STORY_SLUG_PATTERN) }).strict(),
  ])
  .nullable()
  .optional();
export type MealStoryFoodBodyType = z.infer<typeof MealStoryFoodBody>;

/** [이 레시피로 기록] — 레시피를 카탈로그 음식으로 맞춘 결과. 새 기록 화면이 이 음식으로 항목을 채운다. */
export const MealStoryFoodResult = z.object({
  foodId: z.string(),
  name: z.string(),
  dishType: FoodDishType,
  /** 저울 음식의 1인분 무게. 사용자가 먹은 양은 카탈로그에 남기지 않는다. */
  servingG: z.number().positive().optional(),
});
export type MealStoryFoodResultType = z.infer<typeof MealStoryFoodResult>;
