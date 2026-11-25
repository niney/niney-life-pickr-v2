import { useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import type { MealPlaceMenuType } from '@repo/api-contract';
import { mealMenuFoods, useTheme, type MealMenuPicks, type Theme } from '@repo/shared';
import { Chip, ChipRow, MealButton } from './mealUi';
import { mealFont } from './mealTokens';

// 고르는 묶음이 있는 메뉴(앱) — 코스의 "식사: 짜장면 / 짬뽕"처럼 그중 하나만 먹는 것을 넣기 전에 고르게 한다.
// 미리 골라 두지 않는다(틀린 기본값이 그대로 기록된다) — 묶음마다 하나를 고르거나 '안 먹었어요'를 눌러야 [넣기]가
// 켜진다. 정해진 구성은 위에 한 줄로 보여 주고, 고르는 대로 합계 열량이 정해진다. 웹 MealPlaceMenuChooser 와 같은 규칙.

const fmt = (n: number): string => Math.round(n).toLocaleString('ko-KR');

export const MealPlaceMenuChooser = ({
  menu,
  onAdd,
  onCancel,
}: {
  menu: MealPlaceMenuType;
  onAdd: (picks: MealMenuPicks) => void;
  onCancel: () => void;
}) => {
  const theme = useTheme();
  const styles = useMemo(() => createStyles(theme), [theme]);
  const groups = menu.choices ?? [];
  // undefined = 아직 안 고름, null = 안 먹었어요.
  const [picks, setPicks] = useState<(number | null | undefined)[]>(() => groups.map(() => undefined));
  const decided = picks.every((pick) => pick !== undefined);
  const chosen = picks.map((pick) => pick ?? null);
  const foods = mealMenuFoods(menu, chosen);
  const kcal = foods.reduce((sum, food) => sum + (food.kcal ?? 0), 0);
  const unknown = foods.filter((food) => food.kcal === null).length;
  const small = menu.foods.some((food) => food.portion === 'small');
  const pick = (group: number, value: number | null) =>
    setPicks((before) => before.map((p, i) => (i === group ? value : p)));

  const summary = !decided
    ? '고르면 넣을 수 있어요.'
    : foods.length === 0
      ? '넣을 음식이 없어요.'
      : `${foods.length}가지 · ${unknown === foods.length ? '열량 모름' : `약 ${fmt(kcal)}kcal`}${
          unknown > 0 && unknown < foods.length ? ` (${unknown}가지는 열량 모름)` : ''
        }`;

  return (
    <View style={styles.wrap}>
      {menu.foods.length > 0 ? (
        <Text style={styles.fixed}>
          <Text style={styles.fixedLabel}>함께 나오는 음식 </Text>
          {menu.foods.map((food) => food.name).join(' · ')}
          {small ? ' — 조금씩 먹은 것으로 넣어요' : ''}
        </Text>
      ) : null}
      {groups.map((group, gi) => {
        const title = group.label ? `${group.label} 고르기` : '하나 고르기';
        return (
          <View key={gi} style={styles.group} accessibilityLabel={title}>
            <Text style={styles.groupTitle}>{title}</Text>
            <ChipRow>
              {group.options.map((option, oi) => (
                <Chip
                  key={option.name}
                  large
                  label={option.kcal !== null ? `${option.name} ${fmt(option.kcal)}kcal` : option.name}
                  selected={picks[gi] === oi}
                  onPress={() => pick(gi, oi)}
                />
              ))}
              <Chip large label="안 먹었어요" selected={picks[gi] === null} onPress={() => pick(gi, null)} />
            </ChipRow>
          </View>
        );
      })}
      <View style={styles.actions}>
        <MealButton
          label="넣기"
          onPress={() => onAdd(chosen)}
          disabled={!decided || foods.length === 0}
          style={styles.addBtn}
        />
        <MealButton label="취소" variant="secondary" onPress={onCancel} />
        <Text style={styles.summary} accessibilityLiveRegion="polite">
          {summary}
        </Text>
      </View>
    </View>
  );
};

const createStyles = (theme: Theme) =>
  StyleSheet.create({
    wrap: {
      gap: 12,
      paddingHorizontal: 14,
      paddingTop: 10,
      paddingBottom: 14,
      backgroundColor: theme.colors.surfaceAlt,
    },
    fixed: { fontSize: mealFont.footnote, lineHeight: 19, color: theme.colors.textMuted },
    fixedLabel: { fontWeight: '700', color: theme.colors.text },
    group: { gap: 8 },
    groupTitle: { fontSize: mealFont.footnote, fontWeight: '600', color: theme.colors.textMuted },
    actions: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
    addBtn: { minWidth: 84 },
    summary: { flexShrink: 1, fontSize: mealFont.caption, lineHeight: 17, color: theme.colors.textMuted },
  });
