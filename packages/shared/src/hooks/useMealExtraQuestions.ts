import { asksMealExtras, mealExtraQuestions, type MealExtraQuestion } from '../meal/extras.js';
import { useMealDraftStore } from '../stores/mealDraftStore.js';
import { useMealExtras } from './useMeal.js';

/** 쓰는 중인 기록에서 물을 '같이 먹은 것' — 웹·앱 입력 화면 공통. 물을 것이 있을 때만 칩을 받는다. */
export const useMealExtraQuestions = (): MealExtraQuestion[] => {
  const items = useMealDraftStore((s) => s.items);
  const noExtras = useMealDraftStore((s) => s.noExtras);
  const eatenDate = useMealDraftStore((s) => s.eatenDate);
  const slot = useMealDraftStore((s) => s.slot);
  const entryId = useMealDraftStore((s) => s.entryId);
  const now = new Date();
  const extras = useMealExtras(eatenDate, entryId, asksMealExtras({ items, eatenDate, slot, now }));
  return mealExtraQuestions({ items, noExtras, eatenDate, slot, now, extras: extras.data });
};
