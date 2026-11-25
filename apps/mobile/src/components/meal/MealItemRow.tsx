import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import {
  mealMenuFoodPatch,
  placeMenuSwapOptions,
  useCopyMealPhoto,
  useMealDraftStore,
  useMealPlaceMenus,
  useRecentMealItem,
  useTheme,
  type MealDraftItem,
  type Theme,
} from '@repo/shared';
import { MEAL_MAX_PHOTOS_PER_ENTRY } from '@repo/api-contract';
import {
  FOOD_DISH_TYPE_LABEL,
  MEAL_PORTIONS,
  MEAL_PORTION_LABEL,
  formatMenuPrice,
  mealDateTitle,
  toLocalDateKey,
} from '@repo/utils';
import { MealPhotoThumb } from './MealPhotoThumb';
import { Chip, MealSegmented } from './mealUi';
import { mealFont, mealRadius } from './mealTokens';

// 식단 항목 한 줄 — 이름(누르면 음식 찾기 시트) + 그 집 메뉴 + 인식 후보 전환 + 주식/곁들임 + 양 + 삭제.
// 정산 Step3Edit 의 편집 리스트와 같은 결: 인식 결과를 확정하지 않고 사용자가 고쳐서 저장한다.
//
// 이름은 줄 안 입력칸이 아니라 시트에서 고친다(2026-11-08, 웹 휴대폰과 같이) — 줄 안 자동완성은 키보드에 가리고 두
// 글자부터·음식 목록만이었다. 인분 직접 입력칸은 없다(값이 있으면 표시만, 양을 누르면 지운다).
//
// 주식/곁들임과 양은 붙여 놓은 단추로 한 줄에 둔다(2026-11-26) — 칩 다섯 개는 두 줄이 돼 줄 하나가 200pt 였고,
// 식당 메뉴 줄이 더 붙으면 음식 네 개가 한 화면을 넘겼다.

const MAIN_OPTIONS = [
  { value: 'main', label: '주식' },
  { value: 'side', label: '곁들임', accessibilityLabel: '반찬·곁들임' },
] as const;
const PORTION_OPTIONS = MEAL_PORTIONS.map((portion) => ({ value: portion, label: MEAL_PORTION_LABEL[portion] }));

export const MealItemRow = ({
  item,
  onChange,
  onRemove,
  onOpenSearch,
}: {
  item: MealDraftItem;
  onChange: (patch: Partial<MealDraftItem>) => void;
  onRemove: () => void;
  /** 이름 단추 — 음식 찾기 시트를 연다(이름 있는 줄은 그 줄 바꾸기). */
  onOpenSearch: () => void;
}) => {
  const theme = useTheme();
  const styles = useMemo(() => createStyles(theme), [theme]);
  const name = item.name.trim();

  // "지난번엔 어떻게 먹었나" — 이름이 정해진 줄만(시트에서 고른 뒤).
  const recent = useRecentMealItem(name.length >= 2 ? name : null);
  const past = recent.data?.found ? recent.data : null;

  // 사진은 자동으로 붙이지 않는다 — 오늘 먹은 게 지난번과 같게 생겼을 리 없다. 사용자가 누를 때만.
  const draft = useMealDraftStore();
  const copyPhoto = useCopyMealPhoto();
  // 적용 표시는 그 이름에만 — 시트에서 다른 음식으로 바꾸면 새 이름의 '지난번'을 다시 고를 수 있다.
  const [appliedFor, setAppliedFor] = useState<string | null>(null);
  const applied = appliedFor === name;
  const photoFull = draft.photos.length >= MEAL_MAX_PHOTOS_PER_ENTRY;

  const applyPast = (): void => {
    if (!past || applied) return;
    if (past.servings && !item.servings) {
      onChange({ servings: past.servings, portion: null, portionSource: 'user_serving' });
    } else if (past.portion && !item.portion) {
      onChange({ portion: past.portion, portionSource: past.portionSource ?? 'vision_ordinal' });
    }
    if (past.photoToken && !photoFull) {
      copyPhoto.mutate(past.photoToken, {
        onSuccess: (photo) => draft.addPhoto({ token: photo.token, localUri: null }),
      });
    }
    setAppliedFor(name);
  };

  // 인식이 준 대안(후보) — 첫 후보가 현재 이름과 같으면 굳이 다시 보여주지 않는다.
  const altCandidates = item.candidates.filter((c) => c.name !== item.name).slice(0, 2);
  const lowConfidence = item.confidence !== null && item.confidence < 0.4;
  // 식당 메뉴의 고르는 묶음에서 온 줄이면 고르지 않은 선택지 — 메뉴 목록과 같은 조회(캐시)를 본다.
  const placeMenus = useMealPlaceMenus(item.menuName ? draft.placeId : null);
  const swapOptions = placeMenuSwapOptions(placeMenus.data?.menus ?? [], item);

  return (
    <View style={styles.row}>
      <View style={styles.nameRow}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={name ? `${item.name} 바꾸기` : '음식 찾기'}
          onPress={onOpenSearch}
          style={({ pressed }) => [styles.nameBtn, { opacity: pressed ? 0.6 : 1 }]}
        >
          {name ? (
            <Text style={styles.nameText} numberOfLines={2}>
              {item.name}
            </Text>
          ) : (
            <View style={styles.nameEmpty}>
              <MaterialCommunityIcons name="magnify" size={18} color={theme.colors.textMuted} />
              <Text style={styles.nameEmptyText}>음식 찾기</Text>
            </View>
          )}
          {name && item.dishType ? (
            <Text style={styles.badge}>{FOOD_DISH_TYPE_LABEL[item.dishType]}</Text>
          ) : null}
          <MaterialCommunityIcons name="chevron-right" size={18} color={theme.colors.textMuted} />
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${name || '빈'} 항목 삭제`}
          onPress={onRemove}
          hitSlop={6}
          style={styles.removeBtn}
        >
          <MaterialCommunityIcons name="trash-can-outline" size={20} color={theme.colors.textMuted} />
        </Pressable>
      </View>

      {/* 식당 메뉴에서 넣은 줄 — 위 이름은 통계가 묶는 표준명이고, 그 집에서 부르는 이름·가격은 여기 남는다.
          이름을 바꾸면 스토어(updateItem)가 연결을 풀어 이 줄이 사라진다. */}
      {item.menuName ? (
        <View style={styles.menuRow}>
          <Text style={styles.menuTag}>이 집 메뉴</Text>
          <Text style={styles.menuText} numberOfLines={2}>
            {item.menuName}
            {item.menuPrice != null ? ` · ${formatMenuPrice(item.menuPrice)}` : ''}
          </Text>
        </View>
      ) : null}

      {/* 메뉴에서 하나를 골라 넣은 줄("짜장면 / 짬뽕 택1") — 잘못 골랐으면 여기서 바꾼다. 메뉴 연결과 양은 그대로 둔다. */}
      {swapOptions.length > 0 ? (
        <View style={styles.altRow}>
          <Text style={styles.altLabel}>이걸로 바꾸기</Text>
          {swapOptions.map((option) => (
            <Chip
              key={option.name}
              label={option.name}
              onPress={() =>
                onChange({
                  ...mealMenuFoodPatch(option),
                  // 양은 이 줄에 정해 둔 그대로(손봤을 수 있다). menuName 을 실어야 연결이 풀리지 않는다.
                  portion: item.portion,
                  servings: item.servings ?? null,
                  portionSource: item.portionSource ?? null,
                  selectedCandidateRank: null,
                  menuName: item.menuName,
                  menuPrice: item.menuPrice ?? null,
                })
              }
            />
          ))}
        </View>
      ) : null}

      {past ? (
        <View style={styles.pastRow}>
          {past.photoToken ? <MealPhotoThumb token={past.photoToken} size={36} /> : null}
          <Text style={styles.pastText} numberOfLines={1}>
            지난번 {past.lastEatenDate ? mealDateTitle(past.lastEatenDate, toLocalDateKey(new Date()), { weekday: false }) : ''}
            {past.portion ? ` · ${MEAL_PORTION_LABEL[past.portion]}` : ''}
            {past.servings ? ` · ${past.servings}인분` : ''}
          </Text>
          {applied ? (
            <Text style={styles.pastDone}>{copyPhoto.isPending ? '가져오는 중…' : '적용됨'}</Text>
          ) : (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="지난번대로 채우기"
              onPress={applyPast}
              disabled={copyPhoto.isPending}
              style={styles.pastBtn}
            >
              <Text style={styles.pastBtnText}>지난번대로</Text>
            </Pressable>
          )}
        </View>
      ) : null}

      {altCandidates.length > 0 ? (
        <View style={styles.altRow}>
          <Text style={styles.altLabel}>다른 후보</Text>
          {altCandidates.map((c) => (
            <Chip
              key={c.name}
              label={c.name}
              onPress={() =>
                onChange({
                  name: c.name,
                  foodId: null,
                  // 분류는 첫 후보의 것이다 — 풀어야 서버가 새 이름으로 다시 붙인다.
                  dishType: null,
                  mainIngredient: null,
                  cuisine: null,
                  source: 'recognized',
                  selectedCandidateRank: item.candidates.findIndex((candidate) => candidate.name === c.name),
                  catalogMatchedBy: 'none',
                  catalogMatchScore: null,
                })
              }
            />
          ))}
        </View>
      ) : null}

      <View style={styles.metaRow}>
        <MealSegmented
          options={MAIN_OPTIONS}
          value={item.isMain ? 'main' : 'side'}
          onChange={(value) => onChange({ isMain: value === 'main' })}
        />
        {/* 고른 양을 다시 누르면 푼다(양을 모르면 1인분으로 본다). */}
        <MealSegmented
          options={PORTION_OPTIONS}
          value={item.portion}
          onChange={(p) =>
            onChange({
              portion: item.portion === p ? null : p,
              servings: null,
              portionSource: item.portion === p ? null : 'vision_ordinal',
            })
          }
        />
        {item.servings != null ? <Text style={styles.badge}>{item.servings}인분</Text> : null}
        {lowConfidence ? <Text style={styles.warn}>확인 필요</Text> : null}
      </View>
    </View>
  );
};

const createStyles = (theme: Theme) =>
  StyleSheet.create({
    row: {
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: theme.colors.border,
      borderRadius: mealRadius.control,
      padding: 10,
      gap: 8,
      backgroundColor: theme.colors.surface,
    },
    nameRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    nameBtn: {
      flex: 1,
      minWidth: 0,
      minHeight: 44,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      paddingHorizontal: 12,
      paddingVertical: 8,
      borderRadius: mealRadius.small,
      backgroundColor: theme.colors.surfaceAlt,
    },
    nameText: { flex: 1, fontSize: mealFont.body, fontWeight: '600', color: theme.colors.text },
    nameEmpty: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 6 },
    nameEmptyText: { fontSize: mealFont.body, color: theme.colors.textMuted },
    removeBtn: { padding: 6 },
    pastRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      paddingVertical: 4,
      paddingHorizontal: 6,
      borderRadius: mealRadius.small,
      backgroundColor: theme.colors.surfaceAlt,
    },
    pastText: { flex: 1, fontSize: mealFont.caption, color: theme.colors.textMuted },
    pastBtn: { paddingHorizontal: 8, paddingVertical: 4, borderRadius: mealRadius.small, backgroundColor: theme.colors.surface },
    pastBtnText: { fontSize: mealFont.caption, color: theme.colors.text, fontWeight: '600' },
    pastDone: { fontSize: mealFont.caption, color: theme.colors.textMuted },
    menuRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 6, paddingHorizontal: 2 },
    menuTag: {
      fontSize: mealFont.caption,
      fontWeight: '700',
      color: theme.colors.primary,
      backgroundColor: `${theme.colors.primary}1f`,
      borderRadius: mealRadius.small,
      paddingHorizontal: 6,
      paddingVertical: 2,
      overflow: 'hidden',
    },
    menuText: { flex: 1, fontSize: mealFont.footnote, lineHeight: 18, color: theme.colors.text },
    altRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6 },
    altLabel: { fontSize: mealFont.caption, color: theme.colors.textMuted, marginRight: 2 },
    metaRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
    badge: { fontSize: mealFont.caption, color: theme.colors.textMuted },
    warn: { fontSize: mealFont.caption, color: theme.colors.danger },
  });
