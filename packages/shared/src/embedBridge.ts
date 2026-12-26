import type { MealStoryFoodResultType } from '@repo/api-contract';

// 앱 WebView 임베드 브리지 — 웹(apps/web)이 앱(apps/mobile) WebView 안에서 열릴 때의 계약.
// 지금 앱이 WebView 로 여는 화면은 건강식단 이야기(/meal/stories/:slug)다. 타로·사주는 앱에서 네이티브 화면이다.
//
// 앱 → 웹: 페이지 로드 전에 `window.__LP_EMBED__` 를 주입한다(injectedJavaScriptBeforeContentLoaded).
//   웹은 부팅 시 이 값을 읽어 세션 토큰·게스트 키를 자기 스토어에 넣는다 — 앱에서 로그인한 회원은
//   WebView 안에서도 회원이고, 게스트 키는 앱이 보관한 값을 써서 기기 한도·오늘의 카드 잠금이 앱과
//   WebView 사이에 일치한다. URL 에 토큰을 싣지 않는다(로그·리퍼러 노출).
// 웹 → 앱: `window.ReactNativeWebView.postMessage(JSON)` — 공유 시트·외부 링크처럼 WebView 가 못
//   하는 일을 앱에 맡긴다. 앱은 type 으로 분기하고 모르는 type 은 무시한다.
// 이 파일은 웹 첫 로드에 실린다(main.tsx) — 계약의 타입만 쓰고 zod 스키마 값은 들이지 않는다.

export interface LpEmbedInit {
  token: string | null;
  guestKey: string | null;
  // 앱 화면 모드 — 웹 테마를 맞출 때 쓴다(없으면 웹 기본).
  theme?: 'light' | 'dark';
  // 저울에서 확인한 g을 새 기록의 인분 수로 바꿀 수 있는 앱이다.
  mealStoryGrams?: boolean;
}

export type LpEmbedMessage =
  // OS 공유 시트(링크). WebView 는 navigator.share 가 없거나 제한적이다.
  | { type: 'share'; url: string; title?: string }
  // 외부 브라우저로 열기(이미지 저장 등 WebView 가 다운로드를 못 하는 경우).
  | { type: 'open'; url: string }
  // 웹 문서 제목 — 앱 헤더 타이틀 동기화용(선택).
  | { type: 'title'; title: string }
  // 화면이 자기 '← 뒤로'까지 그렸다 — 앱은 그때까지 덮어 둔 불러오는 화면(앱의 뒤로 단추가 있다)을 걷는다. color 는
  // 그 단추가 놓인 줄의 바탕색(#rrggbb) — 앱이 상태바·홈 막대 자리를 같은 색으로 채운다. 화면이 바뀔 때마다 온다.
  | { type: 'ready'; color?: string }
  // 웹 안에 더 돌아갈 곳이 없는 뒤로 — 앱이 이 화면을 닫는다.
  | { type: 'close' }
  // 로그인이 필요한 일을 눌렀다 — 앱의 로그인 화면으로(WebView 안에서 로그인하면 앱은 모른다).
  | { type: 'login' }
  // 새 식단 기록 — 앱의 입력 화면으로. story 가 있으면 그 이야기의 레시피 음식을 넣은 채 연다.
  | { type: 'meal-record'; story?: LpEmbedStoryFood }
  // 식단 통계 — 앱의 분석 탭으로.
  | { type: 'meal-stats' };

/** 이야기의 레시피를 맞춘 카탈로그 음식 — swap 은 바꿔 보기에서 고른 조합(레시피 그대로면 없음). */
export interface LpEmbedStoryFood {
  slug: string;
  swap?: string;
  grams?: number;
  food: MealStoryFoodResultType;
}

declare global {
  interface Window {
    __LP_EMBED__?: LpEmbedInit;
    ReactNativeWebView?: { postMessage: (data: string) => void };
  }
}

// 웹에서: 앱 WebView 안인지.
export const isLpEmbedded = (): boolean =>
  typeof window !== 'undefined' && (!!window.__LP_EMBED__ || !!window.ReactNativeWebView);

// 웹에서: 주입값 읽기(없으면 null).
export const readLpEmbedInit = (): LpEmbedInit | null =>
  typeof window !== 'undefined' && window.__LP_EMBED__ ? window.__LP_EMBED__ : null;

// 웹에서: 앱으로 메시지. 앱 밖이면 false(호출자가 브라우저 대안을 쓴다).
export const postLpEmbedMessage = (msg: LpEmbedMessage): boolean => {
  if (typeof window === 'undefined' || !window.ReactNativeWebView) return false;
  try {
    window.ReactNativeWebView.postMessage(JSON.stringify(msg));
    return true;
  } catch {
    return false;
  }
};

// 앱에서: 주입 스크립트. 값은 JSON 으로 직렬화해 문자열 주입 시 인젝션이 없게 한다.
export const buildLpEmbedInjection = (init: LpEmbedInit): string =>
  `window.__LP_EMBED__ = ${JSON.stringify(init)}; true;`;

// 음식 종류(dishType) 값까지는 보지 않는다 — 받는 입력 화면이 계약(FrequentMealItem)으로 다시 검사한다.
const parseStoryFood = (raw: unknown): LpEmbedStoryFood | null => {
  if (!raw || typeof raw !== 'object') return null;
  const { slug, swap, food, grams } = raw as Record<string, unknown>;
  if (typeof slug !== 'string' || !food || typeof food !== 'object') return null;
  const { foodId, name, dishType, servingG } = food as Record<string, unknown>;
  if (typeof foodId !== 'string' || typeof name !== 'string' || typeof dishType !== 'string') return null;
  if (grams !== undefined || servingG !== undefined) {
    if (swap !== undefined || typeof grams !== 'number' || !Number.isInteger(grams) || typeof servingG !== 'number' ||
      ![20, 50, 100].includes(servingG) || grams < servingG / 4 || grams > servingG * 10) return null;
    return { slug, grams, food: { foodId, name, dishType: dishType as MealStoryFoodResultType['dishType'], servingG } };
  }
  return {
    slug,
    ...(typeof swap === 'string' ? { swap } : {}),
    food: { foodId, name, dishType: dishType as MealStoryFoodResultType['dishType'] },
  };
};

// 앱에서: WebView 메시지 파싱. 계약 밖이면 null.
export const parseLpEmbedMessage = (raw: string): LpEmbedMessage | null => {
  let v: unknown;
  try {
    v = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!v || typeof v !== 'object') return null;
  const o = v as Record<string, unknown>;
  if (o.type === 'share' && typeof o.url === 'string') {
    return { type: 'share', url: o.url, ...(typeof o.title === 'string' ? { title: o.title } : {}) };
  }
  if (o.type === 'open' && typeof o.url === 'string') return { type: 'open', url: o.url };
  if (o.type === 'title' && typeof o.title === 'string') return { type: 'title', title: o.title };
  if (o.type === 'ready') {
    return typeof o.color === 'string' && /^#[0-9a-f]{6}$/i.test(o.color) ? { type: 'ready', color: o.color } : { type: 'ready' };
  }
  if (o.type === 'close' || o.type === 'login' || o.type === 'meal-stats') return { type: o.type };
  if (o.type === 'meal-record') {
    if (o.story === undefined) return { type: 'meal-record' };
    const story = parseStoryFood(o.story);
    return story && { type: 'meal-record', story };
  }
  return null;
};

