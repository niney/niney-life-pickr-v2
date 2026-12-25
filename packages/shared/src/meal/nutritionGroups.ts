import type { MealNutrientResultType } from '@repo/api-contract';
import { MEAL_NUTRIENT_STATUS_ORDER, mealNutrientDisplayStatus, type MealNutrientDisplayKey } from '@repo/utils';

// 영양 탭 — 점검 줄 묶기와 조언 카드의 글(2026-12-25). 웹(MealNutritionTab)과 앱(MealNutritionView)이 같은 묶음·같은 글을 쓴다.
//
// 기록이 적은 사람(하루 한두 끼)에게는 열다섯 줄 가운데 열셋이 '기록상 부족'·'양이 적어서'로 늘어서, 식단에 문제가 아주 많아
// 보이고 어디부터 볼지 몰랐다(휴대폰에서 점검만 2,800px). 판정의 성격으로 묶어 먼저 볼 것(넘침·모자람)만 펼쳐 두고, 양이
// 늘면 따라오는 것·충분한 것은 이름만 보이게 접는다. 줄의 판정(칩)은 그대로다 — '양이 적어서'는 '안 먹음'을 꼬박 표시하는
// 사람에게 기록 탓을 하지 않으려고 고른 글자(2026-11-27)라 바꾸지 않고, 묶음 제목이 뜻을 말한다.

export type MealNutritionGroupKey = 'focus' | 'amount' | 'fine' | 'unknown';

const GROUP_OF: Record<MealNutrientDisplayKey, MealNutritionGroupKey> = {
  high: 'focus',
  low: 'focus',
  lowTentative: 'focus',
  borderline: 'focus',
  recordGap: 'amount',
  okTentative: 'fine',
  ok: 'fine',
  unknown: 'unknown',
};

const GROUPS: ReadonlyArray<{ key: MealNutritionGroupKey; title: string; note: string | null }> = [
  { key: 'focus', title: '먼저 볼 영양소', note: null },
  {
    key: 'amount',
    title: '먹는 양이 늘면 채워지는 영양소',
    note: '먹은 것의 구성이 아니라 양이 적어 낮게 나왔어요. 끼니가 늘면 따라와요.',
  },
  { key: 'fine', title: '충분하거나 기준 안', note: null },
  { key: 'unknown', title: '판단 보류', note: null },
];

export interface MealNutritionGroup {
  key: MealNutritionGroupKey;
  title: string;
  /** 묶음을 펼쳤을 때 줄 위에 두는 한 줄 — 없으면 null. */
  note: string | null;
  rows: MealNutrientResultType[];
}

/** 점검 줄을 묶음으로 — 묶음 차례는 고정, 묶음 안은 판정 차례(같으면 서버가 준 차례). 빈 묶음은 뺀다. 처음엔 첫 묶음만 펼친다. */
export const mealNutritionGroups = (nutrients: readonly MealNutrientResultType[]): MealNutritionGroup[] => {
  const rank = (n: MealNutrientResultType): number => MEAL_NUTRIENT_STATUS_ORDER[mealNutrientDisplayStatus(n)];
  const sorted = [...nutrients].sort((a, b) => rank(a) - rank(b));
  return GROUPS.map((g) => ({ ...g, rows: sorted.filter((n) => GROUP_OF[mealNutrientDisplayStatus(n)] === g.key) })).filter(
    (g) => g.rows.length > 0,
  );
};

const NAME_LIMIT = 4;

/** 접은 묶음 머리의 이름 — '단백질·식이섬유·철·칼륨 외 3개'(괄호 덧말은 뺀다). */
export const mealNutritionGroupNames = (rows: ReadonlyArray<Pick<MealNutrientResultType, 'label'>>): string => {
  const names = rows.map((r) => r.label.replace(/\(.*\)$/, ''));
  return names.length > NAME_LIMIT
    ? `${names.slice(0, NAME_LIMIT).join('·')} 외 ${names.length - NAME_LIMIT}개`
    : names.join('·');
};

export interface MealNutrientFillRow {
  label: string;
  value: string;
}

/**
 * 채우는 법 — 모자란 줄(부족·조금 부족)을 펼치면 보이는 표: 한 끼로 · 곁들임 · 많이 든 음식. 예전엔 한 문장으로 이어
 * 붙여('한 끼로는 … · 곁들임으로는 … · 많이 든 음식: …') 줄마다 두세 줄씩 길었다. 모자라지 않으면 빈 배열.
 */
export const mealNutrientFillRows = (
  n: Pick<MealNutrientResultType, 'status' | 'foodSuggestions' | 'sideSuggestions' | 'typicalFoods'>,
): MealNutrientFillRow[] => {
  if (n.status !== 'low' && n.status !== 'borderline') return [];
  const rows: MealNutrientFillRow[] = [];
  if (n.foodSuggestions.length > 0) rows.push({ label: '한 끼로', value: n.foodSuggestions.join('·') });
  if (n.sideSuggestions.length > 0) rows.push({ label: '곁들임', value: n.sideSuggestions.join('·') });
  if (n.typicalFoods.length > 0) rows.push({ label: '많이 든 음식', value: n.typicalFoods.join(', ') });
  return rows;
};

/** 막대 읽는 법 — 줄마다 같은 막대라 목록 위에 한 번. */
export const MEAL_NUTRIENT_METER_LEGEND = '막대의 세로선이 기준(100%)이에요.';

// ── 조언 카드 ──────────────────────────────────────────────────────────────────
// 제목은 '나에게 맞는 영양제'였다(처음 요청이 비타민제 추천). 지금은 음식으로 먼저 채우는 법을 앞에 두고 기록이 적으면 영양제
// 이야기를 접어 두는 구성이라 내용에 맞게 바꿨다(2026-12-25, 사용자 결정). 서버 용도 이름(meal-supplement)은 그대로다.
export const MEAL_NUTRITION_ADVICE_TITLE = '맞춤 영양 조언';

/** 지금 점검과 판정이 달라진 지난 조언 — 흐리게 펼쳐 두면 지금 조언처럼 읽혀서 접어 둔다. */
export const MEAL_NUTRITION_ADVICE_STALE_NOTE =
  '기록이나 점검 방식이 바뀌어 지난 조언은 지금 점검과 다를 수 있어 접어 뒀어요. 위 단추로 새로 받아 보세요.';

/** 접은 지난 조언을 여는 글 — '지난 조언 보기 · 2026-12-22 · 최근 14일 기준'(날짜 모양은 화면이 정한다). */
export const mealNutritionAdviceFoldLabel = (dateText: string, days: number): string =>
  `지난 조언 보기 · ${dateText} · 최근 ${days}일 기준`;

/** 고른 기간으로 받은 조언이 아직 없을 때. */
export const mealNutritionAdviceEmptyText = (days: number): string => `최근 ${days}일로 받은 조언은 아직 없어요.`;

/**
 * 단추 하나 — 조언이 없거나 지난 조언이면 '최근 N일로 조언 받기'(같은 날·같은 기록이면 서버가 저장본을 준다), 지금 점검과
 * 같은 조언이 있으면 '다시 쓰기'(새로 쓴다 — 일일 한도 차감). 둘을 나란히 두면 어느 쪽을 눌러야 할지 몰랐다.
 */
export const mealNutritionAdviceAction = (latest: { advice: unknown; stale: boolean } | undefined): 'request' | 'rewrite' =>
  latest?.advice && !latest.stale ? 'rewrite' : 'request';

// ── 조언 본문의 차례(2026-12-25) ─────────────────────────────────────────────────
// 예전엔 영양소마다 이유·음식으로·영양제로·주의가 한 상자씩 여섯 개 이어져, 무엇부터 하면 되는지 찾으려면 긴 글을 다 읽어야
// 했다. 화면 정리만 한다(모델이 쓰는 글은 그대로): 요약 → 음식으로 채우기(영양소마다 한 줄) → 다음 끼니 추천 → 접힌 근거 →
// 접힌 영양제 → 한계 문구. 영양제는 기록이 넉넉해도 접어 둔다 — 음식으로 먼저 채우는 것이 이 조언의 방향이다.

export const MEAL_NUTRITION_ADVICE_FOOD_TITLE = '음식으로 채우기';

/** 기록이 적을 때 — 모자란 양을 계산하지 않은 까닭(영양제는 늘 접혀 있어 따로 말하지 않는다). */
export const MEAL_NUTRITION_ADVICE_SPARSE_NOTE = '기록이 적어 하루에 얼마나 모자란지는 계산하지 않았어요.';

/** 다음 끼니 추천으로 잇기 — 추천은 부족·조금 부족(기록상 부족 포함, 양이 적어서는 빼고)을 함께 본다. */
export const MEAL_NUTRITION_ADVICE_RECOMMEND_LINK = '다음 끼니 추천 보기 — 모자란 영양소를 함께 봐요';

/** 접은 근거(영양소마다 왜 골랐는지 — 숫자는 왼쪽 점검에도 있다). */
export const mealNutritionAdviceReasonsLabel = (count: number): string => `영양소별 근거 보기 (${count})`;

/** 접은 영양제 — '영양제를 고려한다면 · 비타민 D·칼슘'(넷 넘으면 '외 N개'). */
export const mealNutritionAdviceSupplementLabel = (items: ReadonlyArray<Pick<MealNutrientResultType, 'label'>>): string =>
  `영양제를 고려한다면 · ${mealNutritionGroupNames(items)}`;
