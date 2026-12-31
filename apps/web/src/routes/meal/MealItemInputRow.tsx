import { useId, useState } from 'react';
import { Search, X } from 'lucide-react';
import type { FrequentMealItemType } from '@repo/api-contract';
import {
  mealCatalogSub,
  mealItemReplacePatch,
  mealMenuFoodPatch,
  mealQuickFromCatalog,
  mealQuickSub,
  placeMenuSwapOptions,
  useMealDraftStore,
  useMealFoodSearch,
  useMealPlaceMenus,
  type MealDraftItem,
} from '@repo/shared';
import { MealRecipePicker } from './MealRecipePicker';
import { FOOD_DISH_TYPE_LABEL, MEAL_PORTIONS, MEAL_PORTION_LABEL, formatMenuPrice } from '@repo/utils';

// 식단 항목 한 줄(웹) — 이름(자동완성) + 사진 인식의 다른 후보 + 주식/반찬 + 양 + 인분 + 삭제.
// 앱 MealItemRow 와 같은 규칙이다: 목록의 음식을 고르면 foodId·분류를 함께 채워 통계가 바로
// 분류를 얻고, 이름을 손으로 고치면 그 매칭을 푼다. 목록에 없는 이름도 그대로 저장된다.
// "지난번대로"(사진 복제)는 앱에서만 한다.
//
// 휴대폰(onOpenSearch 를 주면)은 이름 입력칸 대신 '음식 찾기' 시트를 여는 단추를 두고(자동완성은 키보드에 가린다),
// 양 단추를 크게, 인분 직접 입력은 뺀다(있으면 표시만).
//
// 넓은 화면 자동완성(2026-12-26 전엔 음식 목록만 찾아 직접 지은 이름이 뜨지 않았고, 골라도 지난번 양이 따라오지 않았다) — 시트와
// 같은 찾기(@repo/shared useMealFoodSearch): 내 기록(한 글자부터 — 지난번 양과 그 양의 열량)과 음식 목록(두 글자부터 — 1인분
// 열량), 내 기록에 있는 음식은 음식 목록에서 뺀다. 고르면 시트에서 줄을 바꿀 때와 같은 값이 들어간다(mealItemReplacePatch —
// 내 기록은 지난번 양·인분·주식/반찬까지, 음식 목록은 김치·나물을 반찬으로·1인분으로 — 보인 열량이 저장될 열량이다).

// 자동완성에 보일 줄 — 내 기록 4 + 음식 목록 6. 더 좁히려면 더 친다(시트는 화면 전체라 모두 보인다).
const MINE_SHOWN = 4;
const CATALOG_SHOWN = 6;

const fmt = (n: number): string => Math.round(n).toLocaleString('ko-KR');

interface Suggestion {
  /** 고르면 넣을 값 — 빠른 추가 칩·시트와 같은 모양. */
  quick: FrequentMealItemType;
  /** "3번 · 반찬 · 지난번 많이" / "찌개 · 내 기록 3번" */
  sub: string;
  /** 넣으면 붙을 열량 — 모르면 null(지어내지 않는다). */
  kcal: number | null;
}

export const MealItemInputRow = ({
  item,
  onChange,
  onRemove,
  onOpenSearch,
  autoFocus = false,
}: {
  item: MealDraftItem;
  onChange: (patch: Partial<MealDraftItem>) => void;
  onRemove: () => void;
  /** 휴대폰 — 이름을 시트에서 고른다. */
  onOpenSearch?: () => void;
  autoFocus?: boolean;
}) => {
  const compact = onOpenSearch !== undefined;
  const listId = useId();
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [servingsText, setServingsText] = useState(item.servings == null ? '' : String(item.servings));
  // 자동완성은 넓은 화면에서 입력칸이 열려 있을 때만 묻는다(요청은 타이핑이 잠잠해진 뒤, 입력을 지우면 바로 닫힌다 — 훅).
  const searchOn = !compact && open;
  // 내 기록은 고른 끼니에 먹은 것을 앞에 둔다 — 찾는 줄만 끼니를 구독한다(끼니를 바꿔도 다른 줄은 다시 그리지 않게).
  const slot = useMealDraftStore((s) => (searchOn ? s.slot : null));
  const found = useMealFoodSearch(item.name, slot, searchOn);
  const mineShown = found.mineItems.slice(0, MINE_SHOWN);
  const suggestions: Suggestion[] = [
    ...mineShown.map((m) => ({ quick: m, sub: mealQuickSub(m), kcal: m.kcal ?? null })),
    ...found.catalogItems.slice(0, CATALOG_SHOWN).map((f) => ({
      quick: mealQuickFromCatalog(f),
      sub: mealCatalogSub(f),
      kcal: f.servingKcal ?? null,
    })),
  ];
  const lowConfidence = item.confidence !== null && item.confidence < 0.4;
  // 식당 메뉴의 고르는 묶음에서 온 줄이면 고르지 않은 선택지 — 메뉴 목록과 같은 조회(캐시)를 본다.
  const placeId = useMealDraftStore((s) => s.placeId);
  const placeMenus = useMealPlaceMenus(item.menuName ? placeId : null);
  const swapOptions = placeMenuSwapOptions(placeMenus.data?.menus ?? [], item);
  // 인식이 준 대안 — 첫 후보가 지금 이름과 같으면 다시 보여 주지 않는다(앱과 같이 둘까지).
  const altCandidates = item.candidates.filter((c) => c.name !== item.name).slice(0, 2);

  const pick = (quick: FrequentMealItemType) => {
    onChange(mealItemReplacePatch(quick));
    // 인분 칸은 따로 친 글자를 들고 있다 — 지난번 인분이 따라왔으면 그 값으로, 아니면 비운다.
    setServingsText(quick.servings == null ? '' : String(quick.servings));
    setOpen(false);
    setActive(-1);
  };

  // 화살표로 옮긴 줄이 목록 칸 밖이면 보이는 자리로 — 목록은 높이가 정해진 스크롤 칸이다.
  const moveTo = (next: number) => {
    setActive(next);
    document.getElementById(`${listId}-${next}`)?.scrollIntoView?.({ block: 'nearest' });
  };

  // 묶음(내 기록·음식 목록) — 제목은 묶음 밖에 두고 묶음이 그 제목으로 이름을 얻는다. 줄 번호는 화살표가 쓰는 하나의 차례다.
  const group = (title: string, from: number, to: number) =>
    to > from ? (
      <div role="presentation">
        <div id={`${listId}-g${from}`} role="presentation" className="meal-suggest-title">
          {title}
        </div>
        <div role="group" aria-labelledby={`${listId}-g${from}`}>
          {suggestions.slice(from, to).map((s, offset) => {
            const i = from + offset;
            return (
              <div
                key={`${i}-${s.quick.name}`}
                id={`${listId}-${i}`}
                role="option"
                aria-selected={i === active}
                onClick={() => pick(s.quick)}
                className="meal-option"
              >
                <span className="meal-option-main">
                  <span className="min-w-0 truncate">{s.quick.name}</span>
                  {s.sub ? <span className="meal-option-sub">{s.sub}</span> : null}
                </span>
                {s.kcal !== null ? <span className="meal-option-kcal">{fmt(s.kcal)}kcal</span> : null}
              </div>
            );
          })}
        </div>
      </div>
    ) : null;

  return (
    <div className="meal-item space-y-2">
      <div className="relative flex items-center gap-2">
        {compact ? (
          <button
            type="button"
            onClick={onOpenSearch}
            className="meal-item-name"
            aria-label={item.name.trim() ? `${item.name} 바꾸기` : '음식 찾기'}
          >
            {item.name.trim() ? (
              <span className="truncate">{item.name}</span>
            ) : (
              <span className="meal-item-name-empty">
                <Search className="size-4" aria-hidden />
                음식 찾기
              </span>
            )}
          </button>
        ) : (
        <input
          value={item.name}
          onChange={(event) => {
            setOpen(true);
            setActive(-1);
            // 이름을 고치면 앞서 고른 음식의 분류도 함께 푼다 — 서버는 보낸 분류를 그대로 믿어(인식·자동완성 값을 덮지 않으려고)
            // 남겨 두면 다른 음식의 분류로 저장된다(짬뽕을 골랐다가 비빔밥으로 고친 기록이 '면·해산물'로 남았다).
            onChange({
              name: event.target.value,
              foodId: null,
              dishType: null,
              mainIngredient: null,
              cuisine: null,
              catalogMatchedBy: 'none',
              catalogMatchScore: null,
              selectedCandidateRank: null,
            });
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => setOpen(false)}
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              setOpen(false);
              return;
            }
            // 한글 조합 중의 엔터·화살표는 조합을 끝내는 키다(시트·식당 찾기와 같이).
            if (suggestions.length === 0 || event.nativeEvent.isComposing) return;
            if (event.key === 'ArrowDown') {
              event.preventDefault();
              moveTo((active + 1) % suggestions.length);
            } else if (event.key === 'ArrowUp') {
              event.preventDefault();
              moveTo(active <= 0 ? suggestions.length - 1 : active - 1);
            } else if (event.key === 'Enter' && suggestions[active]) {
              event.preventDefault();
              pick(suggestions[active].quick);
            }
          }}
          autoFocus={autoFocus}
          maxLength={60}
          placeholder="음식 이름 (예: 김치찌개)"
          aria-label="음식 이름"
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={suggestions.length > 0}
          aria-controls={listId}
          aria-activedescendant={suggestions[active] ? `${listId}-${active}` : undefined}
          className="meal-input min-w-0 flex-1"
        />
        )}
        <button
          type="button"
          onClick={onRemove}
          aria-label={`${item.name.trim() || '빈'} 항목 삭제`}
          className="meal-icon-btn"
        >
          <X className="size-4" />
        </button>
        {suggestions.length > 0 ? (
          <div
            id={listId}
            role="listbox"
            aria-label="음식 후보"
            // 입력칸 blur 가 먼저 목록을 닫아 클릭이 사라지지 않게 포커스를 옮기지 않는다(묶음 제목·스크롤 막대를 눌러도).
            onMouseDown={(event) => event.preventDefault()}
            className="meal-listbox meal-suggest absolute left-0 right-10 top-full z-20 mt-1"
          >
            {group('내 기록', 0, mineShown.length)}
            {group('음식 목록', mineShown.length, suggestions.length)}
          </div>
        ) : null}
      </div>

      {/* 식당 메뉴에서 넣은 줄 — 위 이름은 통계가 묶는 표준명이고, 그 집에서 부르는 이름·가격은 여기 남는다. 이름을 고치면 풀린다. */}
      {item.menuName ? (
        <p className="meal-item-menu">
          <span className="meal-tag shrink-0">이 집 메뉴</span>
          <span>
            {item.menuName}
            {item.menuPrice != null ? ` · ${formatMenuPrice(item.menuPrice)}` : ''}
          </span>
        </p>
      ) : null}

      {/* 메뉴에서 하나를 골라 넣은 줄("짜장면 / 짬뽕 택1") — 잘못 골랐으면 여기서 바꾼다. 메뉴 연결과 양은 그대로 둔다. */}
      {swapOptions.length > 0 ? (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-xs text-muted-foreground">이걸로 바꾸기</span>
          {swapOptions.map((option) => (
            <button
              key={option.name}
              type="button"
              onClick={() =>
                onChange({
                  ...mealMenuFoodPatch(option),
                  // 양은 이 줄에 정해 둔 그대로(손봤을 수 있다).
                  portion: item.portion,
                  servings: item.servings ?? null,
                  portionSource: item.portionSource ?? null,
                  selectedCandidateRank: null,
                  menuName: item.menuName,
                  menuPrice: item.menuPrice ?? null,
                })
              }
              className="meal-opt meal-opt-sm meal-opt-dashed"
            >
              {option.name}
            </button>
          ))}
        </div>
      ) : null}

      {altCandidates.length > 0 ? (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-xs text-muted-foreground">다른 후보</span>
          {altCandidates.map((candidate) => (
            <button
              key={candidate.name}
              type="button"
              onClick={() =>
                onChange({
                  name: candidate.name,
                  foodId: null,
                  // 분류는 첫 후보의 것이다 — 풀어야 서버가 새 이름으로 다시 붙인다.
                  dishType: null,
                  mainIngredient: null,
                  cuisine: null,
                  source: 'recognized',
                  // 품질 집계가 몇 번째 후보를 골랐는지 본다.
                  selectedCandidateRank: item.candidates.findIndex((c) => c.name === candidate.name),
                  catalogMatchedBy: 'none',
                  catalogMatchScore: null,
                })
              }
              className="meal-opt meal-opt-sm meal-opt-dashed"
            >
              {candidate.name}
            </button>
          ))}
        </div>
      ) : null}

      {item.foodId !== null || item.recipe ? (
        <MealRecipePicker item={item} large={compact} onChange={(recipe) => onChange({ recipe })} />
      ) : null}

      <div className="flex flex-wrap items-center gap-1.5">
        <Chip label="주식" large={compact} selected={item.isMain} onClick={() => onChange({ isMain: true })} />
        <Chip
          label="반찬·곁들임"
          large={compact}
          selected={!item.isMain}
          onClick={() => onChange({ isMain: false })}
        />
        <span className="mx-1 h-5 w-px bg-border" aria-hidden />
        {MEAL_PORTIONS.map((portion) => (
          <Chip
            key={portion}
            label={MEAL_PORTION_LABEL[portion]}
            large={compact}
            selected={item.portion === portion}
            onClick={() => {
              setServingsText('');
              onChange({
                portion: item.portion === portion ? null : portion,
                servings: null,
                portionSource: item.portion === portion ? null : 'vision_ordinal',
              });
            }}
          />
        ))}
        {compact ? (
          item.servings != null ? <span className="meal-tag">{item.servings}인분(직접)</span> : null
        ) : (
        <input
          value={servingsText}
          onChange={(event) => {
            const value = event.target.value;
            setServingsText(value);
            const parsed = Number(value.replace(',', '.'));
            onChange({
              servings:
                value.trim() && Number.isFinite(parsed) && parsed >= 0.25 && parsed <= 10
                  ? parsed
                  : null,
              portion: value.trim() ? null : item.portion,
              portionSource: value.trim() ? 'user_serving' : item.portion ? 'vision_ordinal' : null,
            });
          }}
          onBlur={() => {
            if (item.servings == null) setServingsText('');
          }}
          inputMode="decimal"
          placeholder="인분 (선택)"
          aria-label="인분 수 직접 입력"
          className="meal-input meal-input-sm w-24"
        />
        )}
        {item.dishType ? (
          <span className="text-xs text-muted-foreground">{FOOD_DISH_TYPE_LABEL[item.dishType]}</span>
        ) : null}
        {lowConfidence ? <span className="text-xs text-destructive">확인 필요</span> : null}
      </div>
    </div>
  );
};

const Chip = ({
  label,
  selected,
  large = false,
  onClick,
}: {
  label: string;
  selected: boolean;
  large?: boolean;
  onClick: () => void;
}) => (
  <button
    type="button"
    aria-pressed={selected}
    onClick={onClick}
    className={large ? 'meal-opt' : 'meal-opt meal-opt-sm'}
  >
    {label}
  </button>
);
