import { memo } from 'react';
import { Plus } from 'lucide-react';
import { MEAL_MAX_ITEMS_PER_ENTRY } from '@repo/api-contract';
import { addMealEntryToDraft, useMealDraftStore, useMealRecentMeals } from '@repo/shared';

// 최근 끼니 통째로(넓은 화면, 2026-12-26) — 휴대폰은 음식 찾기 시트에서 고르는데, 넓은 화면은 시트를 열지 않아 이 묶음이 없었다.
// 시트와 같은 후보(@repo/shared useMealRecentMeals — 같은 차림은 가장 최근 한 번만)와 같은 넣기(addMealEntryToDraft — 그때의
// 양·주식/반찬 그대로, 이미 있는 이름은 건너뛴다)를 쓴다. 누르면 넣기만 한다(다시 눌러도 빠지지 않는다 — 시트와 같다).
// 음식 줄 위에 늘 있어 시트(다섯)보다 적게 둔다. 한 끼 음식이 가득 차면 '음식 추가'처럼 감춘다.

const SHOWN = 3;

const fmt = (n: number): string => Math.round(n).toLocaleString('ko-KR');

// 입력 폼이 음식 이름 한 글자마다 다시 그려도 이 묶음은 그리지 않게 memo — 받는 값이 없고, 초안에서는 가득 찼는지만 본다.
export const MealRecentMeals = memo(function MealRecentMeals() {
  const meals = useMealRecentMeals();
  const full = useMealDraftStore((s) => s.items.length >= MEAL_MAX_ITEMS_PER_ENTRY);
  if (meals.length === 0 || full) return null;
  return (
    <div className="space-y-1.5 pb-1">
      <p className="meal-field-label">최근 끼니 통째로</p>
      <ul className="meal-menu-list" aria-label="최근 끼니 통째로">
        {meals.slice(0, SHOWN).map((meal) => (
          <li key={meal.entry.id}>
            <button type="button" className="meal-menu-row" onClick={() => addMealEntryToDraft(meal.entry)}>
              <span className="min-w-0 flex-1">
                <span className="meal-menu-name">{meal.title}</span>
                <span className="meal-menu-sub">{meal.sub}</span>
              </span>
              {meal.kcal !== null ? <span className="meal-menu-kcal">{fmt(meal.kcal)}kcal</span> : null}
              <span className="meal-menu-mark" aria-hidden>
                <Plus className="size-3.5" />
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
});
