import {
  chooseRecipeSwap,
  emptyRecipePick,
  knownRecipePick,
  recipeStoryForFood,
  toggleRecipeIngredient,
  useMealRecipeParts,
  useMealStories,
  type MealDraftItem,
} from '@repo/shared';
import { mealRecipeSummary, mealRecipeTotals, mealRecipeUsed, type MealRecipePickType } from '@repo/api-contract';
import { mealPortionFactor } from '@repo/utils';
import { cn } from '~/lib/utils';

// 건강식단 레시피로 적는 음식의 재료(2026-12-31) — 레시피 재료를 모두 넣은 것으로 펼쳐 두고, 안 넣은 것을 누르면 빠진다. 대신 넣을
// 것이 원고에 적힌 재료(비빔국수의 달걀 → 두부)는 빼면 그 아래에 고를 것이 나온다. 레시피대로 먹었으면 아무것도 안 눌러도 된다.
// 보이는 열량은 서버가 저장할 값과 같은 셈이다(@repo/api-contract mealRecipeTotals × 먹은 양). 고른 것만 저장으로 보낸다.
// 새 기록·고치기가 같은 줄이라 나중에 고쳐도 같은 자리에서 고른다. 재료를 못 받으면(내려간 편) 그리지 않는다 — 고름은 그대로 남는다.

const fmt = (n: number): string => n.toLocaleString('ko-KR');

export const MealRecipePicker = ({
  item,
  large,
  onChange,
}: {
  item: MealDraftItem;
  /** 휴대폰 — 단추를 크게. */
  large: boolean;
  onChange: (recipe: MealRecipePickType | null) => void;
}) => {
  const picked = item.recipe ?? null;
  // 고른 것이 없는 줄은 레시피 음식인지부터 — 이야기 목록이 레시피 음식의 id 를 실어 온다(상세의 '이야기 보기'와 같은 판정).
  const stories = useMealStories(item.foodId !== null && picked === null);
  const slug = picked?.slug ?? recipeStoryForFood(stories.data?.items ?? [], item.foodId)?.slug ?? null;
  const { data: parts } = useMealRecipeParts(slug);
  if (!slug || !parts) return null;

  const pick = knownRecipePick(parts, picked ?? emptyRecipePick(slug));
  const { values } = mealRecipeTotals(parts, pick);
  const factor = item.servings ?? mealPortionFactor(item.portion);
  const summary = mealRecipeSummary(parts, pick);
  // 하나는 남아야 한 그릇이다.
  const last = mealRecipeUsed(parts, pick).length === 1;
  const size = large ? 'meal-ing' : 'meal-ing meal-ing-sm';

  return (
    <div className="meal-recipe" role="group" aria-label={`${parts.name} 재료`}>
      <div className="meal-recipe-head">
        <span className="meal-recipe-title">넣은 재료</span>
        <span className="meal-recipe-sum" aria-live="polite">
          {values.kcal !== undefined ? `약 ${fmt(Math.round(values.kcal * factor))}kcal` : null}
          {values.proteinG !== undefined ? ` · 단백질 ${fmt(Number((values.proteinG * factor).toFixed(1)))}g` : null}
        </span>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {parts.ingredients.map((ing) => {
          const removed = pick.removed.includes(ing.id);
          const swapped = ing.options.find((o) => o.id === pick.swaps[ing.id]);
          return (
            <button
              key={ing.id}
              type="button"
              aria-pressed={!removed}
              title={(swapped ?? ing).detail}
              disabled={last && !removed && !swapped}
              onClick={() => onChange(toggleRecipeIngredient(pick, ing.id))}
              className={cn(size, swapped && 'is-swapped')}
            >
              {swapped ? swapped.label : ing.label}
            </button>
          );
        })}
      </div>
      {parts.ingredients.map((ing) =>
        ing.options.length > 0 && (pick.removed.includes(ing.id) || pick.swaps[ing.id] !== undefined) ? (
          <div key={ing.id} className="meal-recipe-swap" role="group" aria-label={`${ing.label} 대신 넣은 것`}>
            <span>{ing.label} 대신</span>
            {ing.options.map((o) => (
              <button
                key={o.id}
                type="button"
                aria-pressed={pick.swaps[ing.id] === o.id}
                title={o.detail}
                onClick={() => onChange(chooseRecipeSwap(pick, ing.id, o.id))}
                className={large ? 'meal-opt' : 'meal-opt meal-opt-sm'}
              >
                {o.label}
              </button>
            ))}
          </div>
        ) : null,
      )}
      <p className="meal-recipe-note">
        {summary || '레시피대로예요. 안 넣은 재료가 있으면 누르세요.'}
        {summary ? (
          <button type="button" className="meal-recipe-reset" onClick={() => onChange(null)}>
            레시피대로
          </button>
        ) : null}
      </p>
    </div>
  );
};
