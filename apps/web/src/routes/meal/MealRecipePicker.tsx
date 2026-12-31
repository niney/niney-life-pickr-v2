import { useState } from 'react';
import { Plus, X } from 'lucide-react';
import {
  chooseRecipeSwap,
  emptyRecipePick,
  knownRecipePick,
  recipePickOf,
  recipeStoryForFood,
  setRecipeAddedPortion,
  toggleRecipeAdded,
  toggleRecipeIngredient,
  useMealRecipeParts,
  useMealStories,
  type MealDraftItem,
} from '@repo/shared';
import {
  MEAL_MAX_RECIPE_ADDED,
  MEAL_RECIPE_PORTION_FACTOR,
  mealRecipeAddedKey,
  mealRecipeSummary,
  mealRecipeTotals,
  mealRecipeUsed,
  type MealRecipePickType,
} from '@repo/api-contract';
import { MEAL_PORTIONS, MEAL_PORTION_LABEL, mealPortionFactor } from '@repo/utils';
import { cn } from '~/lib/utils';
import { MealRecipeAddPanel } from './MealRecipeAddPanel';

// 건강식단 레시피로 적는 음식의 재료(2026-12-31) — 레시피 재료를 모두 넣은 것으로 펼쳐 두고, 안 넣은 것을 누르면 빠진다. 빼면 그 아래에
// 대신 넣었을 만한 것이 나온다(원고에 적힌 대신 넣을 것, 그 뒤로 흔한 재료). 레시피에 없는 것은 [재료 넣기]로 더한다(2027-01-01).
// 레시피대로 먹었으면 아무것도 안 눌러도 된다.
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
  const picked = recipePickOf(item.recipe);
  // 고른 것이 없는 줄은 레시피 음식인지부터 — 이야기 목록이 레시피 음식의 id 를 실어 온다(상세의 '이야기 보기'와 같은 판정).
  const stories = useMealStories(item.foodId !== null && picked === null);
  const slug = picked?.slug ?? recipeStoryForFood(stories.data?.items ?? [], item.foodId)?.slug ?? null;
  const { data: parts } = useMealRecipeParts(slug);
  // 재료 넣기 칸 — 처음 펼칠 묶음까지(null 이면 첫 묶음).
  const [adding, setAdding] = useState<{ group: string | null } | null>(null);
  if (!slug || !parts) return null;

  const pick = knownRecipePick(parts, picked ?? emptyRecipePick(slug));
  const { values } = mealRecipeTotals(parts, pick);
  const factor = item.servings ?? mealPortionFactor(item.portion);
  const summary = mealRecipeSummary(parts, pick);
  const pantry = new Map(parts.pantry.map((i) => [i.id, i]));
  const addedIds = new Set(pick.added.flatMap((a) => (a.id === null ? [] : [a.id])));
  const full = pick.added.length >= MEAL_MAX_RECIPE_ADDED;
  // 하나는 남아야 한 그릇이다.
  const last = mealRecipeUsed(parts, pick).length === 1;
  const size = large ? 'meal-ing' : 'meal-ing meal-ing-sm';
  const option = large ? 'meal-opt' : 'meal-opt meal-opt-sm';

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
        <button
          type="button"
          aria-expanded={adding !== null}
          onClick={() => setAdding(adding ? null : { group: null })}
          className={cn(size, 'meal-ing-add')}
        >
          <Plus className="size-3.5" aria-hidden />
          재료 넣기
        </button>
      </div>

      {parts.ingredients.map((ing) => {
        const similar = ing.similar.flatMap((id) => pantry.get(id) ?? []);
        const changed = pick.removed.includes(ing.id) || pick.swaps[ing.id] !== undefined;
        if (!changed || ing.options.length + similar.length === 0) return null;
        return (
          <div key={ing.id} className="meal-recipe-swap" role="group" aria-label={`${ing.label} 대신 넣은 것`}>
            <span>{ing.label} 대신</span>
            {ing.options.map((o) => (
              <button
                key={o.id}
                type="button"
                aria-pressed={pick.swaps[ing.id] === o.id}
                title={o.detail}
                onClick={() => onChange(chooseRecipeSwap(pick, ing.id, o.id))}
                className={option}
              >
                {o.label}
              </button>
            ))}
            {similar.map((s) => (
              <button
                key={s.id}
                type="button"
                aria-pressed={addedIds.has(s.id)}
                title={s.detail}
                disabled={full && !addedIds.has(s.id)}
                onClick={() => onChange(toggleRecipeAdded(pick, { id: s.id, name: s.label }))}
                className={option}
              >
                {s.label}
              </button>
            ))}
            <button type="button" className="meal-recipe-reset" onClick={() => setAdding({ group: similar[0]?.group ?? null })}>
              다른 재료
            </button>
          </div>
        );
      })}

      {/* 넣은 것 목록보다 위 — 넣을 때마다 줄이 늘어 고르던 단추가 손가락 아래에서 밀리지 않게. */}
      {adding ? (
        <MealRecipeAddPanel
          // 다른 묶음으로 열면(뺀 재료의 '다른 재료') 그 묶음부터 다시.
          key={adding.group ?? ''}
          pantry={parts.pantry}
          firstGroup={adding.group}
          addedIds={addedIds}
          full={full}
          large={large}
          onToggle={(added) => onChange(toggleRecipeAdded(pick, added))}
          onClose={() => setAdding(null)}
        />
      ) : null}

      {pick.added.length > 0 ? (
        <ul className="meal-recipe-added" aria-label="더 넣은 재료">
          {pick.added.map((a) => {
            const key = mealRecipeAddedKey(a);
            const known = a.id === null ? undefined : pantry.get(a.id);
            const name = known?.label ?? a.name;
            const amount = !known
              ? '열량 모름'
              : a.portion === 'normal'
                ? known.detail.slice(known.label.length + 1)
                : `약 ${Math.round(known.grams * MEAL_RECIPE_PORTION_FACTOR[a.portion])}g`;
            return (
              <li key={key}>
                <span className="meal-recipe-added-name">
                  {name} <small>{amount}</small>
                </span>
                {known
                  ? MEAL_PORTIONS.map((portion) => (
                      <button
                        key={portion}
                        type="button"
                        aria-pressed={a.portion === portion}
                        aria-label={`${name} ${MEAL_PORTION_LABEL[portion]}`}
                        onClick={() => onChange(setRecipeAddedPortion(pick, key, portion))}
                        className={cn(option, 'meal-recipe-portion')}
                      >
                        {MEAL_PORTION_LABEL[portion]}
                      </button>
                    ))
                  : null}
                <button type="button" className="meal-recipe-x" aria-label={`${name} 빼기`} onClick={() => onChange(toggleRecipeAdded(pick, a))}>
                  <X className="size-4" aria-hidden />
                </button>
              </li>
            );
          })}
        </ul>
      ) : null}

      <p className="meal-recipe-note">
        {summary || '레시피대로예요. 안 넣은 재료는 누르면 빠지고, 더 넣은 것은 재료 넣기로 더해요.'}
        {summary ? (
          <button type="button" className="meal-recipe-reset" onClick={() => onChange(null)}>
            레시피대로
          </button>
        ) : null}
      </p>
    </div>
  );
};
