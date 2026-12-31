import { useState } from 'react';
import { Search } from 'lucide-react';
import { findPantry } from '@repo/shared';
import { MEAL_MAX_RECIPE_ADDED_NAME, type MealRecipePantryItemType } from '@repo/api-contract';

// 레시피에 없는 재료 넣기(2027-01-01) — 흔한 재료를 묶음별로 펼쳐 두고 누르면 보통 넣는 양으로 들어간다. 이름으로도 찾고, 목록에
// 없으면 친 이름 그대로 넣는다(열량은 모름 — 지어내지 않는다). 여러 개를 이어서 넣게 닫을 때까지 열려 있다.

export const MealRecipeAddPanel = ({
  pantry,
  firstGroup,
  addedIds,
  full,
  large,
  onToggle,
  onClose,
}: {
  pantry: readonly MealRecipePantryItemType[];
  /** 처음 펼칠 묶음 — 뺀 재료의 '다른 재료'로 열면 그 재료가 든 묶음. */
  firstGroup: string | null;
  addedIds: ReadonlySet<string>;
  /** 더 넣을 수 없다(개수 상한). */
  full: boolean;
  large: boolean;
  onToggle: (item: { id: string | null; name: string }) => void;
  onClose: () => void;
}) => {
  const groups = [...new Set(pantry.map((i) => i.group))];
  const [group, setGroup] = useState(firstGroup ?? groups[0] ?? '');
  const [q, setQ] = useState('');
  const typed = q.trim();
  const found = findPantry(pantry, typed);
  const shown = typed ? found.items : pantry.filter((i) => i.group === group);
  const add = (item: { id: string | null; name: string }) => {
    onToggle(item);
    setQ('');
  };

  return (
    <div
      className="meal-recipe-add"
      role="group"
      aria-label="재료 넣기"
      onKeyDown={(event) => {
        // 입력 화면이 패널이면 Esc 가 패널까지 닫는다 — 여기서는 이 칸만.
        if (event.key !== 'Escape') return;
        event.stopPropagation();
        onClose();
      }}
    >
      <div className="meal-recipe-find">
        <Search className="size-4 shrink-0" aria-hidden />
        <input
          value={q}
          onChange={(event) => setQ(event.target.value)}
          onKeyDown={(event) => {
            // 한글 조합을 끝내는 엔터는 넣기가 아니다.
            if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
            event.preventDefault();
            if (!typed || full) return;
            const hit = found.exact ?? (found.items.length === 1 ? found.items[0]! : null);
            if (hit && !addedIds.has(hit.id)) add({ id: hit.id, name: hit.label });
            else if (found.items.length === 0) add({ id: null, name: typed });
          }}
          // 휴대폰은 키보드가 목록을 가려 바로 띄우지 않는다.
          autoFocus={!large}
          maxLength={MEAL_MAX_RECIPE_ADDED_NAME}
          placeholder="재료 찾기 (예: 김치)"
          aria-label="재료 찾기"
        />
        <button type="button" className="meal-recipe-reset" onClick={onClose}>
          닫기
        </button>
      </div>
      {typed ? null : (
        <div className="meal-recipe-tabs">
          {groups.map((g) => (
            <button key={g} type="button" aria-pressed={g === group} onClick={() => setGroup(g)}>
              {g}
            </button>
          ))}
        </div>
      )}
      <div className="flex flex-wrap gap-1.5">
        {shown.map((item) => {
          const on = addedIds.has(item.id);
          return (
            <button
              key={item.id}
              type="button"
              aria-pressed={on}
              title={item.detail}
              disabled={full && !on}
              onClick={() => add({ id: item.id, name: item.label })}
              className={large ? 'meal-opt' : 'meal-opt meal-opt-sm'}
            >
              {item.label}
            </button>
          );
        })}
        {typed && !found.exact ? (
          <button
            type="button"
            disabled={full}
            onClick={() => add({ id: null, name: typed })}
            className={large ? 'meal-opt meal-opt-dashed' : 'meal-opt meal-opt-sm meal-opt-dashed'}
          >
            ‘{typed}’ 그대로 넣기 (열량 모름)
          </button>
        ) : null}
      </div>
      {full ? <p className="meal-recipe-note">재료는 더 넣을 수 없어요.</p> : null}
    </div>
  );
};
