// 식단 관리(meal) 순수 유틸 — 끼니 추정·라벨·날짜 키. 서버(기록 검증·통계)와 웹·앱(입력 폼·
// 표시)이 같은 규칙을 쓰도록 한 곳에 둔다. 키 목록은 @repo/api-contract 의 MealSlot /
// MealType / MealPortion / MealItemSource enum 과 **같은 순서**여야 한다(friendly 테스트가 검증).

export const MEAL_SLOTS = ['breakfast', 'lunch', 'dinner', 'snack', 'late_night'] as const;
export type MealSlot = (typeof MEAL_SLOTS)[number];

export const MEAL_SLOT_LABEL: Record<MealSlot, string> = {
  breakfast: '아침',
  lunch: '점심',
  dinner: '저녁',
  snack: '간식',
  late_night: '야식',
};

// 하루 안에서의 표시 순서(끼니별 묶음 정렬).
export const MEAL_SLOT_ORDER: Record<MealSlot, number> = {
  breakfast: 0,
  lunch: 1,
  dinner: 2,
  snack: 3,
  late_night: 4,
};

// 하루 평균에 넣는 날(2026-11-08, 11-09 고침) — 영양소 점검·통계(서버)와 '안 먹음' 묻기(웹)가 같은 규칙을 쓴다. 두 끼 이상
// 기록한 날, 또는 한 끼만 기록하고 남은 끼니(아침·점심·저녁 중 기록이 없는 칸)를 모두 '안 먹음'으로 표시한 날 — 그날 먹은
// 전부를 안다. 한 끼만 적은 날은 나머지를 안 적었을 공산이 커 빼고, '안 먹음'이 하나뿐이어도 뺀다(아침을 늘 거르는 사람이
// 아침만 표시하면 먹고 안 적은 저녁이 빠진 채 평균에 들어 '부족'이 거짓으로 나온다). 기록이 없는 날은 '안 먹음'만으로는 넣지
// 않는다(먹은 것을 하나도 모른다). '안 먹음'이 없으면 예전 규칙(두 끼 이상 기록한 날)과 같다. 한 끼가 간식·야식이면 아침·
// 점심·저녁 중 두 칸만 표시해도 드는 근사가 남는다(드물고, 두 끼 이상 규칙도 간식을 한 끼로 센다).
export const MEAL_COUNTED_DAY_MIN = 2;
// 아침·점심·저녁 — '안 먹음'으로 표시할 수 있는 끼니 수(@repo/api-contract MEAL_SKIPPABLE_SLOTS).
const MEAL_MAIN_SLOT_COUNT = 3;
export const isCountedMealDay = (meals: number, skipped: number): boolean =>
  meals >= MEAL_COUNTED_DAY_MIN || (meals > 0 && meals + skipped >= MEAL_MAIN_SLOT_COUNT);

export const MEAL_TYPES = ['home', 'dining_out', 'delivery', 'convenience', 'other'] as const;
export type MealType = (typeof MEAL_TYPES)[number];

export const MEAL_TYPE_LABEL: Record<MealType, string> = {
  home: '집밥',
  dining_out: '외식',
  delivery: '배달',
  convenience: '편의점·간편식',
  other: '기타',
};

export const MEAL_PORTIONS = ['small', 'normal', 'large'] as const;
export type MealPortion = (typeof MEAL_PORTIONS)[number];

// 끼니별 일반 기본 시각(HH:MM) — 사용자 기록이 적을 때의 폴백.
// 기록이 쌓이면 서버가 **그 사람의 중앙값**으로 바꿔서 내려준다.
export const MEAL_SLOT_DEFAULT_TIME: Record<MealSlot, string> = {
  breakfast: '08:00',
  lunch: '12:30',
  dinner: '19:00',
  snack: '15:30',
  late_night: '21:30',
};

/** 'HH:MM' → 자정 기준 분. 형식이 틀리면 null. */
export const parseTimeOfDay = (hhmm: string): number | null => {
  const m = /^(\d{1,2}):?(\d{2})$/.exec(hhmm.trim());
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 23 || min > 59) return null;
  return h * 60 + min;
};

/** 자정 기준 분 → 'HH:MM'. 24시를 넘으면 되감는다(야식 중앙값이 25:10 로 나오는 경우). */
export const formatTimeOfDay = (minutes: number): string => {
  const m = ((Math.round(minutes) % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
};

// 눈대중 양 → 1인분 배수. 비전 모델의 그램 추정은 오차가 커서(MAPE 50~400%) 서수 3단계만 받고,
// 영양 환산은 이 배수로만 한다 — 정밀값인 척하지 않기 위한 의도적 단순화다.
export const MEAL_PORTION_FACTOR: Record<MealPortion, number> = {
  small: 0.6,
  normal: 1,
  large: 1.5,
};

/** 양이 없으면 1인분(1.0)으로 본다. */
export const mealPortionFactor = (portion: string | null | undefined): number =>
  (portion && MEAL_PORTION_FACTOR[portion as MealPortion]) || 1;

export const MEAL_PORTION_LABEL: Record<MealPortion, string> = {
  small: '조금',
  normal: '보통',
  large: '많이',
};

/**
 * 기록 항목을 화면에서 부르는 이름(항목 순서 그대로). 식당 메뉴에서 넣었으면 그 집 메뉴명("묵은지 김치찌개"), 아니면 이름.
 * 이름(name)은 통계가 묶는 표준명이라 그대로 두고 화면만 그 집 표기를 앞세운다. 세트를 구성요소로 풀어 넣어 한 끼에 같은
 * 메뉴명이 여러 줄이면 구성요소 이름을 쓴다(같은 말이 줄줄이 나오지 않게).
 */
export const mealItemLabels = (items: readonly { name: string; menuName?: string | null }[]): string[] => {
  const count = new Map<string, number>();
  for (const item of items) {
    if (item.menuName) count.set(item.menuName, (count.get(item.menuName) ?? 0) + 1);
  }
  return items.map((item) => (item.menuName && count.get(item.menuName) === 1 ? item.menuName : item.name));
};

/** 식당 메뉴 가격 표기 — 9000 → "9,000원". */
export const formatMenuPrice = (price: number): string => `${price.toLocaleString('ko-KR')}원`;

/**
 * 식당이 적은 가격 표기 → 원. "9,000원"·"9000"만 값으로 보고 "가격 변동"·"무료"·범위("16,000~31,000원")는 null.
 * 숫자만 긁어모으면 범위가 1600031000 이 된다(정산에서 실제로 그랬다).
 */
export const parseMenuPrice = (raw: string | null | undefined): number | null => {
  if (!raw) return null;
  const digits = raw.replace(/[,\s]/g, '').replace(/원$/, '');
  return /^\d{1,9}$/.test(digits) ? Number(digits) : null;
};

export const MEAL_ITEM_SOURCES = ['recognized', 'manual', 'catalog', 'recommendation'] as const;
export type MealItemSource = (typeof MEAL_ITEM_SOURCES)[number];

export const isMealSlot = (v: unknown): v is MealSlot =>
  typeof v === 'string' && (MEAL_SLOTS as readonly string[]).includes(v);
export const isMealType = (v: unknown): v is MealType =>
  typeof v === 'string' && (MEAL_TYPES as readonly string[]).includes(v);

// 시각(0~23) → 끼니 추정. 05–10 아침 / 11–14 점심 / 17–21 저녁 / 22–04 야식 / 그 외(15–16) 간식.
export const guessMealSlotFromHour = (hour: number): MealSlot => {
  const h = ((Math.floor(hour) % 24) + 24) % 24;
  if (h >= 5 && h <= 10) return 'breakfast';
  if (h >= 11 && h <= 14) return 'lunch';
  if (h >= 17 && h <= 21) return 'dinner';
  if (h >= 22 || h <= 4) return 'late_night';
  return 'snack';
};

export const guessMealSlot = (date: Date): MealSlot => guessMealSlotFromHour(date.getHours());

// 로컬 'YYYY-MM-DD' — 기록의 eatenDate. UTC 로 변환하면 자정 근처 기록이 하루 밀리므로
// 반드시 로컬 컴포넌트로 만든다.
export const toLocalDateKey = (date: Date): string => {
  const y = date.getFullYear();
  const m = `${date.getMonth() + 1}`.padStart(2, '0');
  const d = `${date.getDate()}`.padStart(2, '0');
  return `${y}-${m}-${d}`;
};

export const toLocalMonthKey = (date: Date): string => toLocalDateKey(date).slice(0, 7);

// 'YYYY-MM-DD' 를 로컬 자정 Date 로(달력 계산용). 잘못된 형식이면 null.
export const parseLocalDateKey = (key: string): Date | null => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key);
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return Number.isNaN(d.getTime()) ? null : d;
};

// from~to(포함) 날짜 키 배열. 역순이면 빈 배열. 상한(기본 400일)으로 폭주 방지.
export const dateKeyRange = (from: string, to: string, maxDays = 400): string[] => {
  const start = parseLocalDateKey(from);
  const end = parseLocalDateKey(to);
  if (!start || !end || start > end) return [];
  const out: string[] = [];
  const cur = new Date(start);
  while (cur <= end && out.length < maxDays) {
    out.push(toLocalDateKey(cur));
    cur.setDate(cur.getDate() + 1);
  }
  return out;
};

// 'YYYY-MM' → 그 달의 [첫날, 마지막날] 키. 잘못된 형식이면 null.
export const monthRange = (month: string): { from: string; to: string } | null => {
  const m = /^(\d{4})-(\d{2})$/.exec(month);
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  if (mo < 1 || mo > 12) return null;
  const first = new Date(y, mo - 1, 1);
  const last = new Date(y, mo, 0);
  return { from: toLocalDateKey(first), to: toLocalDateKey(last) };
};

// 두 날짜 키의 일수 차(b - a). 잘못된 형식이면 null.
export const daysBetween = (a: string, b: string): number | null => {
  const da = parseLocalDateKey(a);
  const db = parseLocalDateKey(b);
  if (!da || !db) return null;
  return Math.round((db.getTime() - da.getTime()) / 86_400_000);
};

// 상대 날짜 라벨 — '오늘'/'어제'/'3일 전'/'8월 14일'.
export const mealDateLabel = (dateKey: string, today: string): string => {
  const diff = daysBetween(dateKey, today);
  if (diff === null) return dateKey;
  if (diff === 0) return '오늘';
  if (diff === 1) return '어제';
  if (diff === 2) return '그저께';
  if (diff > 0 && diff <= 6) return `${diff}일 전`;
  const d = parseLocalDateKey(dateKey);
  if (!d) return dateKey;
  return `${d.getMonth() + 1}월 ${d.getDate()}일`;
};

const WEEKDAY_KO = ['일', '월', '화', '수', '목', '금', '토'] as const;

// 화면에 보이는 날짜 — '10월 25일 (일)'. 올해가 아니면 연도를 앞에 붙인다('2025년 12월 3일 (수)').
// 'YYYY-MM-DD' 를 그대로 보이던 자리(달력 선택일·통계 기간·입력 시각 등)에 쓴다.
export const mealDateTitle = (
  dateKey: string,
  today: string,
  { weekday = true }: { weekday?: boolean } = {},
): string => {
  const d = parseLocalDateKey(dateKey);
  if (!d) return dateKey;
  const year = today.slice(0, 4) === dateKey.slice(0, 4) ? '' : `${d.getFullYear()}년 `;
  const day = `${year}${d.getMonth() + 1}월 ${d.getDate()}일`;
  return weekday ? `${day} (${WEEKDAY_KO[d.getDay()]})` : day;
};
