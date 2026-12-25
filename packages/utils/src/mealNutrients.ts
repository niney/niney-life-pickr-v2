// 영양소 점검(식단 > 영양) 표시 — 앱·웹·서버 프롬프트가 같은 라벨·숫자 모양을 쓴다. 판단은 서버(friendly meal-nutrition).
// utils 는 api-contract 에 의존할 수 없어(순환 금지) 값 유니온을 다시 적는다 — 계약 MealNutrientStatus·reference.kind 와 같은 값.

export type MealNutrientStatusKey = 'low' | 'borderline' | 'ok' | 'high' | 'unknown';
// 화면 상태 — 서버 판정(status)에 두 가지를 얹는다.
//  recordGap    '양이 적어서' — 판정은 부족·조금 부족이지만 먹은 것의 구성이 아니라 먹는(기록된) 양이 적은 탓이라 빨간 '부족'으로
//               보이지 않게 한다(2026-11-07). 글자는 처음에 '기록 더 필요'였다 — 안 먹은 끼니를 '안 먹음'으로 다 표시한 사람에게는
//               빠진 기록이 없는데도 기록을 탓하는 말이라 2026-11-27 에 바꿨다(키 이름은 그대로).
//  lowTentative '기록상 부족' — 양을 채워도 모자라지만 기록 열량이 필요량의 60% 아래라(계약 tentative) 단정하지 않는다. 메인 음식만
//               적는 사람에게는 안 적은 반찬·과일·우유가 있을 수 있다(2026-12-22).
//  okTentative  '기록상 기준 안' — 그 짝. 나트륨(줄일 영양소)이 기준 안이지만 같은 까닭(계약 okTentative)으로 단정하지 않는다 — 안 적은
//               끼니·반찬이 더해지면 넘을 수 있다(2026-12-25: 통계가 '짠맛 많음' 옆에 '나트륨 기준 안'을 보였다).
export type MealNutrientDisplayKey = MealNutrientStatusKey | 'recordGap' | 'lowTentative' | 'okTentative';

export const MEAL_NUTRIENT_STATUS_LABEL: Record<MealNutrientDisplayKey, string> = {
  low: '부족',
  lowTentative: '기록상 부족',
  borderline: '조금 부족',
  recordGap: '양이 적어서',
  okTentative: '기록상 기준 안',
  ok: '충분',
  high: '많음',
  unknown: '판단 보류',
};

// 화면 정렬 — 모자란 것부터, 그다음 많음·양이 적어서·기록상 기준 안, 판단 보류는 맨 뒤.
export const MEAL_NUTRIENT_STATUS_ORDER: Record<MealNutrientDisplayKey, number> = {
  low: 0,
  lowTentative: 1,
  borderline: 2,
  high: 3,
  recordGap: 4,
  okTentative: 5,
  ok: 6,
  unknown: 7,
};

/** 점선 배지 — 판정을 그대로 믿지 말라는 표시(양 탓·기록이 적어 단정하지 않음). 웹·앱이 같은 기준을 쓴다. */
export const isTentativeNutrientDisplay = (status: MealNutrientDisplayKey): boolean =>
  status === 'recordGap' || status === 'lowTentative' || status === 'okTentative';

/**
 * 화면에 보일 상태 — 부족·조금 부족이어도 recordGap 이면 '양이 적어서', 단정할 수 없는 부족은 '기록상 부족', 단정할 수 없는
 * 나트륨 '기준 안'은 '기록상 기준 안'(색·라벨·정렬이 이 값을 따른다).
 */
export const mealNutrientDisplayStatus = (n: {
  status: MealNutrientStatusKey;
  recordGap?: boolean;
  tentative?: boolean;
  okTentative?: boolean;
}): MealNutrientDisplayKey => {
  if (n.recordGap && (n.status === 'low' || n.status === 'borderline')) return 'recordGap';
  if (n.okTentative && n.status === 'ok') return 'okTentative';
  return n.tentative && n.status === 'low' ? 'lowTentative' : n.status;
};

// '이보다 적게'인 기준(나트륨 — 만성질환위험감소섭취량)을 지킨 것은 '충분'이 아니라 '기준 안' — '나트륨이 충분하다'로 읽힌다
// (건강식단 이야기 2026-11-10, 영양 탭·통계·홈 2026-11-27).
export const MEAL_NUTRIENT_LIMIT_OK_LABEL = '기준 안';

/** 판정 글자 — 견준 기준의 종류(reference.kind)를 알면 지킨 나트륨 기준을 '기준 안'으로 쓴다. 색·정렬은 판정 그대로. */
export const mealNutrientStatusText = (status: MealNutrientDisplayKey, referenceKind?: string | null): string =>
  status === 'ok' && referenceKind === 'cdrr' ? MEAL_NUTRIENT_LIMIT_OK_LABEL : MEAL_NUTRIENT_STATUS_LABEL[status];

// 영양성분 자료 출처 — 공공데이터 이용 조건(출처 표시). 영양소 점검 화면(웹·앱)이 같은 문구를 쓴다.
export const MEAL_NUTRIENT_DATA_SOURCES =
  '영양성분 자료: 식품영양성분 데이터베이스(식품의약품안전처) · 국가표준식품성분표 10개정판(농촌진흥청 국립식량과학원)';

export const MEAL_NUTRIENT_REFERENCE_LABEL: Record<'rni' | 'ai' | 'cdrr', string> = {
  rni: '권장섭취량',
  ai: '충분섭취량',
  cdrr: '만성질환위험감소섭취량',
};

/** 영양소 양 — 100 이상은 정수(천 단위 쉼표), 10 이상은 소수 첫째, 그 아래는 둘째 자리까지. */
export const formatNutrientAmount = (v: number): string => {
  if (v >= 100) return Math.round(v).toLocaleString('en-US');
  if (v >= 10) return String(Math.round(v * 10) / 10);
  return String(Math.round(v * 100) / 100);
};

/**
 * 열량 중 비율(0~1) — 정수 %. 위 한계를 넘었는데 반올림하면 한계와 같아지는 때만 소수 첫째까지('7.3%') — '7% 미만 권장' 옆의
 * '7%' 는 지킨 것으로 읽히는데 판정은 '조금 많음'이었다(2026-12-22).
 */
export const energyShareText = (share: number, max?: number | null): string => {
  const rounded = Math.round(share * 100);
  const hidesOver = typeof max === 'number' && share > max && rounded <= Math.round(max * 100);
  return `${hidesOver ? (share * 100).toFixed(1) : rounded}%`;
};

/** 막대 폭(0~100%) — 기준 대비 150% 까지 그리고 자른다(기준선은 66.7% 위치). */
export const NUTRIENT_BAR_MAX_PERCENT = 150;
export const nutrientBarWidth = (percent: number | null): number =>
  percent === null ? 0 : (Math.max(0, Math.min(NUTRIENT_BAR_MAX_PERCENT, percent)) / NUTRIENT_BAR_MAX_PERCENT) * 100;

// 식단 설정의 성별 선택지(계약 MealSex) — null 은 '선택 안 함'(성인 기본 기준).
export const MEAL_SEX_OPTIONS: ReadonlyArray<{ value: 'male' | 'female' | null; label: string }> = [
  { value: 'female', label: '여성' },
  { value: 'male', label: '남성' },
  { value: null, label: '선택 안 함' },
];

/** 출생연도 입력 → 저장 값. 빈칸은 null(성인 기본 기준), 1900~올해 네 자리가 아니면 undefined(형식 오류). */
export const parseMealBirthYear = (raw: string, now: Date = new Date()): number | null | undefined => {
  const s = raw.trim();
  if (!s) return null;
  const year = Number(s);
  return /^\d{4}$/.test(s) && year >= 1900 && year <= now.getFullYear() ? year : undefined;
};

/** 점검 기준 문구 — "30-49세 여성 기준" / 성별·나이가 없으면 "30-49세 성인 기준". */
export const mealNutrientProfileLabel = (p: {
  sex: 'male' | 'female' | null;
  ageGroup: string;
  basis: 'user' | 'default';
}): string =>
  p.basis === 'user' && p.sex
    ? `${p.ageGroup}세 ${p.sex === 'male' ? '남성' : '여성'} 기준`
    : `${p.ageGroup}세 성인 기준`;
