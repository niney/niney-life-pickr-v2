import { useNavigate } from 'react-router-dom';
import { prepareMealEntry, type MealEntryAsk, type MealEntryHandoff } from '@repo/shared';
import { useMealOpen } from './mealPanel';
import { MEAL_PATH } from './mealPaths';

// 새 기록을 여는 입구(2026-12-26) — 홈 끼니 칸·어제 빈 끼니·빠진 날·달력과 기록 목록의 '이 날 기록하기'·자주 먹은 음식·사진
// 놓기·추천의 먹은 메뉴·같은 메뉴로 새 기록·식당의 '먹었어요'·건강식단. 남은 draft 를 값을 바꾸기 전에 앱과 같은 규칙으로
// 판정하고(@repo/shared prepareMealEntry) 그 판정을 화면 기록(location state)에 실어 입력 화면에 넘긴다 — 입력 화면이 판정대로
// 새로 열거나, 쓰다 둔 것을 그대로 열고 알린다(새로 쓰기). 화면 기록에 실어 새로고침·화면 폭이 바뀌어 다시 그려도 같은 판정이다.

interface MealEntryLocationState {
  mealEntry?: MealEntryHandoff;
}

/** 화면 기록에 실린 입구 판정 — 주소로 바로 열었거나 '+'로 열었으면 null. */
export const mealEntryHandoffOf = (state: unknown): MealEntryHandoff | null => {
  const handoff = (state as MealEntryLocationState | null)?.mealEntry;
  return handoff && typeof handoff.sessionId === 'string' && typeof handoff.opening === 'string' ? handoff : null;
};

/** 입력 화면에 넘길 화면 기록 값. */
export const mealEntryState = (handoff: MealEntryHandoff): MealEntryLocationState => ({ mealEntry: handoff });

/** 식단 셸 안의 입구 — 데스크톱은 패널, 좁은 화면은 전환과 함께. */
export const useOpenMealEntry = (): ((ask?: MealEntryAsk) => void) => {
  const open = useMealOpen();
  return (ask = {}) => open(MEAL_PATH.new, { state: { ...mealEntryState(prepareMealEntry(ask)) } });
};

/** 식단 셸 밖의 입구(식당 상세·건강식단) — 화면을 바꾼다. */
export const useNavigateMealEntry = (): ((ask?: MealEntryAsk) => void) => {
  const navigate = useNavigate();
  return (ask = {}) => navigate(MEAL_PATH.new, { state: mealEntryState(prepareMealEntry(ask)) });
};
