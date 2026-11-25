import { useEffect, useMemo, useState } from 'react';
import { Keyboard, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useRestaurantsPublic, useTheme, type Theme } from '@repo/shared';
import { hapticSelection } from '~/lib/haptics';
import { Chip } from './mealUi';
import { mealFont, mealRadius } from './mealTokens';

// 식당 찾기(앱) — 검색칸과 결과 목록. 시트를 띄우지 않고 '어디서 먹었나요' 구역 안에서 찾는다(웹 휴대폰과 같이):
// 단추 → 시트 → 고르기 → 닫힘보다 한 단계 적고, 입력 화면에 시트가 늘지 않는다. 결과는 검색칸 아래로 펼친다
// (아래 구역을 밀어낸다) — 칸 위에 띄우면 뒤 구역에 가리기 쉽다. 써 보고 불편하면 이 컴포넌트를 시트로 감싸기만 하면 된다.
//
// 결과는 다섯 곳까지: 화면 맨 위 구역이라도 키보드가 뜨면 검색칸 아래로 다섯 줄 남짓만 보인다. 여덟 곳을 다 펼치면
// 맨 끝의 '이름만 적기' 줄이 키보드에 가린다.

const SEARCH_DEBOUNCE_MS = 250;
// 끝에 붙은 낱자모는 한글 조합 중간 상태("숯ㅌ")라 뗀다(음식 이름 찾기와 같은 이유).
const TRAILING_JAMO = /[ㄱ-ㆎ]+$/;
const MAX_RESULTS = 5;
// CreateMealEntryInput.placeName · 공개 맛집 검색어 한도.
const PLACE_NAME_MAX = 120;

// 값이 delay 동안 안정된 뒤에야 바뀐다 — 타이머(외부 시스템)와 맞추는 일이라 effect.
const useDebouncedValue = <T,>(value: T, delayMs: number): T => {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delayMs);
    return () => clearTimeout(timer);
  }, [value, delayMs]);
  return debounced;
};

export interface MealPlacePick {
  /** 목록에 없는 곳을 이름만 적으면 null. */
  placeId: string | null;
  placeName: string;
}

export const MealPlaceSearch = ({
  autoFocus = false,
  locked = false,
  onPick,
  onCancel,
}: {
  autoFocus?: boolean;
  /** 사진을 올리거나 인식하는 중 — 그 사이 식당이 바뀌면 다른 식당의 힌트로 인식한 결과가 돌아온다. */
  locked?: boolean;
  onPick: (place: MealPlacePick) => void;
  /** 식당을 바꾸러 열었을 때 — 고르지 않고 닫는다(원래 식당 그대로). */
  onCancel?: () => void;
}) => {
  const theme = useTheme();
  const styles = useMemo(() => createStyles(theme), [theme]);
  const [q, setQ] = useState('');
  const typed = q.trim();
  const term = useDebouncedValue(q, SEARCH_DEBOUNCE_MS).replace(TRAILING_JAMO, '').trim();
  // 입력을 지우면 디바운스를 기다리지 않고 바로 닫히게 지금 입력도 함께 본다.
  const searchable = term.length > 0 && typed.length > 0;
  const list = useRestaurantsPublic(
    { q: term || undefined, limit: MAX_RESULTS },
    { enabled: searchable && !locked },
  );
  const places = searchable ? (list.data?.items ?? []) : [];
  const notFound = searchable && places.length === 0 && !list.isFetching;

  const pick = (place: MealPlacePick) => {
    hapticSelection();
    setQ('');
    Keyboard.dismiss();
    onPick(place);
  };

  return (
    <View style={styles.wrap}>
      <View style={styles.searchRow}>
        <View style={[styles.searchBox, locked ? styles.locked : null]}>
          <MaterialCommunityIcons name="magnify" size={18} color={theme.colors.textMuted} />
          <TextInput
            value={q}
            onChangeText={setQ}
            // 키보드 '검색' 키는 찾은 식당이 하나뿐일 때만 그 식당을 고른다. 이름만 적기는 그 줄을 눌러야 한다
            // (찾으려고 누른 것이 등록 안 된 이름으로 남지 않게 — 웹의 엔터와 같은 규칙).
            onSubmitEditing={() => {
              const only = places.length === 1 ? places[0] : undefined;
              if (only) pick({ placeId: only.placeId, placeName: only.name });
            }}
            submitBehavior="submit"
            autoFocus={autoFocus}
            editable={!locked}
            maxLength={PLACE_NAME_MAX}
            returnKeyType="search"
            autoCorrect={false}
            autoCapitalize="none"
            placeholder="식당 이름·주소로 찾기"
            placeholderTextColor={theme.colors.textMuted}
            style={styles.searchInput}
            accessibilityLabel="식당 찾기"
          />
          {q ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="지우기"
              hitSlop={10}
              onPress={() => setQ('')}
            >
              <MaterialCommunityIcons name="close-circle" size={18} color={theme.colors.textMuted} />
            </Pressable>
          ) : null}
        </View>
        {onCancel ? <Chip label="그대로 두기" onPress={onCancel} /> : null}
      </View>

      {typed && !locked ? (
        <View style={styles.list} accessibilityLabel="식당 목록">
          {places.map((p, index) => {
            const sub = [p.category, p.roadAddress || p.address].filter(Boolean).join(' · ');
            return (
              <Pressable
                key={p.placeId}
                accessibilityRole="button"
                accessibilityLabel={[p.name, sub].filter(Boolean).join(', ')}
                onPress={() => pick({ placeId: p.placeId, placeName: p.name })}
                style={({ pressed }) => [
                  styles.option,
                  index === 0 ? styles.optionFirst : null,
                  pressed ? { backgroundColor: theme.colors.surfaceAlt } : null,
                ]}
              >
                <Text style={styles.optionName} numberOfLines={1}>
                  {p.name}
                </Text>
                {sub ? (
                  <Text style={styles.optionSub} numberOfLines={1}>
                    {sub}
                  </Text>
                ) : null}
              </Pressable>
            );
          })}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${typed} 이름만 적기`}
            onPress={() => pick({ placeId: null, placeName: typed })}
            style={({ pressed }) => [
              styles.option,
              places.length === 0 ? styles.optionFirst : null,
              pressed ? { backgroundColor: theme.colors.surfaceAlt } : null,
            ]}
          >
            <Text style={styles.optionPlain} numberOfLines={1}>
              ‘{typed}’ 이름만 적기
            </Text>
            <Text style={styles.optionSub} numberOfLines={1}>
              {notFound
                ? '등록된 식당에서 찾지 못했어요 — 이름만 남겨요'
                : '목록에 없는 곳이면 이름만 남겨요'}
            </Text>
          </Pressable>
        </View>
      ) : null}
    </View>
  );
};

const createStyles = (theme: Theme) =>
  StyleSheet.create({
    wrap: { gap: 8 },
    searchRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    searchBox: {
      flex: 1,
      minWidth: 0,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      paddingHorizontal: 12,
      borderRadius: mealRadius.control,
      backgroundColor: theme.colors.surfaceAlt,
    },
    locked: { opacity: 0.5 },
    searchInput: {
      flex: 1,
      minWidth: 0,
      minHeight: 44,
      paddingVertical: 10,
      fontSize: mealFont.body,
      color: theme.colors.text,
    },
    list: {
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: theme.colors.border,
      borderRadius: mealRadius.control,
      overflow: 'hidden',
    },
    option: {
      minHeight: 52,
      justifyContent: 'center',
      gap: 2,
      paddingHorizontal: 12,
      paddingVertical: 8,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: theme.colors.border,
    },
    optionFirst: { borderTopWidth: 0 },
    optionName: { fontSize: mealFont.body, fontWeight: '700', color: theme.colors.text },
    optionPlain: { fontSize: mealFont.body, color: theme.colors.text },
    optionSub: { fontSize: mealFont.caption, color: theme.colors.textMuted },
  });
