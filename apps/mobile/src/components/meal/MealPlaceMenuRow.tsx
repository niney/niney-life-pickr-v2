import { useMemo, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import type { MealPlaceMenuType } from '@repo/api-contract';
import { placeMenuKcalLabel, placeMenuSub, useTheme, type Theme } from '@repo/shared';
import { mealFont, mealRadius } from './mealTokens';

// 식당 메뉴 한 줄(앱) — 입력 화면의 메뉴 미리보기(MealPlaceMenus)와 음식 찾기 시트의 메뉴 묶음이 같이 쓴다.
// 메뉴명 / 아랫줄(가격 · 대표 · 무엇으로 기록되는지) / 열량 / 넣었으면 ✓, 아니면 +, 골라야 하면 펼침 표시.
// 표시 값은 웹과 같은 @repo/shared placeMenuSub·placeMenuKcalLabel.
//
// 웹은 아랫줄을 한 줄로 자르는데 코스는 구성이 거기 적혀 있어 휴대폰 폭에선 "춘권샐러드 + 유…"로 끊겼다 — 두 줄까지
// 보인다. 고르기에 따라 달라지는 열량("1,147~1,420kcal")은 길어서 오른쪽 대신 아랫줄 밑에 둔다.

export const MealPlaceMenuRow = ({
  menu,
  on,
  mustChoose = false,
  expanded = false,
  first = false,
  onPress,
  children,
}: {
  menu: MealPlaceMenuType;
  /** 이미 넣은 메뉴. */
  on: boolean;
  /** 넣기 전에 골라야 하는 메뉴(고르는 묶음이 있다) — 누르면 고르는 칸이 열린다. */
  mustChoose?: boolean;
  /** 고르는 칸이 열려 있다. */
  expanded?: boolean;
  /** 묶음의 첫 줄 — 위 구분선을 긋지 않는다. */
  first?: boolean;
  onPress: () => void;
  /** 줄 아래에 펼치는 내용(고르는 칸). */
  children?: ReactNode;
}) => {
  const theme = useTheme();
  const styles = useMemo(() => createStyles(theme), [theme]);
  const sub = placeMenuSub(menu);
  const kcal = placeMenuKcalLabel(menu);
  const kcalIsRange = kcal !== null && kcal.includes('~');
  return (
    <View style={first ? null : styles.divider}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={[menu.menuName, sub, kcal].filter(Boolean).join(', ')}
        accessibilityState={mustChoose ? { expanded } : { selected: on }}
        onPress={onPress}
        style={({ pressed }) => [
          styles.row,
          pressed || expanded ? { backgroundColor: theme.colors.surfaceAlt } : null,
        ]}
      >
        <View style={styles.body}>
          <Text style={styles.name} numberOfLines={2}>
            {menu.menuName}
          </Text>
          {sub ? (
            <Text style={styles.sub} numberOfLines={2}>
              {sub}
            </Text>
          ) : null}
          {kcalIsRange ? <Text style={styles.kcalBelow}>{kcal}</Text> : null}
        </View>
        {kcal !== null && !kcalIsRange ? <Text style={styles.kcal}>{kcal}</Text> : null}
        <View
          style={[
            styles.mark,
            on
              ? { backgroundColor: theme.colors.primary, borderColor: theme.colors.primary }
              : { borderColor: theme.colors.border },
          ]}
        >
          <MaterialCommunityIcons
            name={on ? 'check' : mustChoose ? (expanded ? 'chevron-up' : 'chevron-down') : 'plus'}
            size={16}
            color={on ? theme.colors.primaryText : theme.colors.primary}
          />
        </View>
      </Pressable>
      {children}
    </View>
  );
};

/** 메뉴판 사진에서 찾은 메뉴는 등록 메뉴 뒤에 이어 온다 — 첫 줄 위에 둬 나눈다. */
export const MealMenuBoardNote = () => {
  const theme = useTheme();
  return (
    <Text
      style={[
        noteStyles.note,
        { color: theme.colors.textMuted, backgroundColor: theme.colors.surfaceAlt, borderTopColor: theme.colors.border },
      ]}
    >
      <Text style={{ fontWeight: '700', color: theme.colors.text }}>메뉴판 사진에서 찾은 메뉴</Text> 사진을 AI가 읽은 것이라
      이름·가격이 다를 수 있어요.
    </Text>
  );
};

const noteStyles = StyleSheet.create({
  note: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 14,
    paddingVertical: 8,
    fontSize: mealFont.caption,
    lineHeight: 17,
  },
});

const createStyles = (theme: Theme) =>
  StyleSheet.create({
    divider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.colors.border },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      minHeight: 56,
      paddingHorizontal: 14,
      paddingVertical: 10,
    },
    body: { flex: 1, minWidth: 0, gap: 2 },
    name: { fontSize: mealFont.body, fontWeight: '600', color: theme.colors.text },
    sub: { fontSize: mealFont.caption, lineHeight: 17, color: theme.colors.textMuted },
    kcal: { fontSize: mealFont.footnote, color: theme.colors.textMuted, fontVariant: ['tabular-nums'] },
    kcalBelow: { fontSize: mealFont.caption, color: theme.colors.textMuted, fontVariant: ['tabular-nums'] },
    mark: {
      width: 30,
      height: 30,
      borderRadius: mealRadius.pill,
      borderWidth: 1,
      alignItems: 'center',
      justifyContent: 'center',
    },
  });
