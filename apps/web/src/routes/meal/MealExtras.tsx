import { flushSync } from 'react-dom';
import {
  MEAL_EXTRAS_HINT,
  mealItemNameKey,
  useMealDraftStore,
  useMealExtraQuestions,
} from '@repo/shared';

// 같이 먹은 것 묻기(웹, 2026-12-22) — 저장하기 전에 반찬·우유·과일을 한 줄씩 묻는다. 무엇을 언제 묻는지는 앱과 같은
// @repo/shared useMealExtraQuestions 가 정한다. 칩을 누르면 곁들임으로 들어가고(빠른 추가와 같은 규칙), 안 먹었으면 '없음'.
// 물을 것이 없으면 아무것도 그리지 않는다.

// 칩을 누르면 음식 줄이 위에 생겨 칩이 그만큼 아래로 밀린다 — 이어서 누를 수 있게 밀린 만큼 화면을 옮긴다. 옆 단에 있을 때는
// 밀리지 않아 옮길 것이 없다.
const keepInPlace = (el: HTMLElement, change: () => void): void => {
  const before = el.getBoundingClientRect().top;
  flushSync(change);
  const moved = el.getBoundingClientRect().top - before;
  if (moved !== 0) (el.closest('.meal-panel-body') ?? window).scrollBy(0, moved);
};

export const MealExtras = () => {
  const questions = useMealExtraQuestions();
  const items = useMealDraftStore((s) => s.items);
  const toggleQuickItem = useMealDraftStore((s) => s.toggleQuickItem);
  const toggleNoExtras = useMealDraftStore((s) => s.toggleNoExtras);
  if (questions.length === 0) return null;
  const chosen = new Set(items.map((item) => mealItemNameKey(item.name)));
  return (
    <section className="meal-extras" aria-label="같이 먹은 것">
      {questions.map((question) => (
        <div key={question.scope} role="group" aria-label={question.title}>
          <p className="meal-extras-title">{question.title}</p>
          <div className="flex flex-wrap gap-1.5">
            {question.choices.map((choice) => (
              <button
                key={choice.name}
                type="button"
                className="meal-opt"
                aria-pressed={chosen.has(mealItemNameKey(choice.name))}
                onClick={(event) => keepInPlace(event.currentTarget, () => toggleQuickItem(choice))}
              >
                {choice.name}
              </button>
            ))}
            {question.noneLabel ? (
              <button
                type="button"
                className="meal-opt meal-opt-dashed"
                aria-pressed={question.none}
                onClick={() => toggleNoExtras(question.open)}
              >
                {question.noneLabel}
              </button>
            ) : null}
          </div>
        </div>
      ))}
      <p className="text-xs text-muted-foreground">{MEAL_EXTRAS_HINT}</p>
    </section>
  );
};
