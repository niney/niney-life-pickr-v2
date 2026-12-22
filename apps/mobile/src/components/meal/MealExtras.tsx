import { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import {
  MEAL_EXTRAS_HINT,
  mealItemNameKey,
  useMealDraftStore,
  useMealExtraQuestions,
  useTheme,
  type Theme,
} from '@repo/shared';
import { Chip, ChipRow } from './mealUi';
import { mealFont, mealRadius } from './mealTokens';

// 같이 먹은 것 묻기(앱) — 저장하기 전에 반찬(밥·국·찌개를 손으로 적었을 때)과 우유·과일(하루에 한 번)을 한 줄씩 묻는다. 무엇을
// 언제 묻는지는 웹과 같은 @repo/shared useMealExtraQuestions 가 정한다. 칩을 누르면 곁들임으로 들어가고, 안 먹었으면 '없음'.

// 음식 줄 수 — 칩이 줄을 늘리거나 줄였는지 본다(한 끼 최대 개수에 닿으면 그대로다).
const itemCount = (): number => useMealDraftStore.getState().items.length;

export const MealExtras = ({
  onItemsChange,
}: {
  /** 칩이 음식 줄을 늘리거나 줄였다 — 줄이 칩보다 위에 있어 화면이 밀린 만큼 부모가 옮긴다. */
  onItemsChange: () => void;
}) => {
  const theme = useTheme();
  const styles = useMemo(() => createStyles(theme), [theme]);
  const questions = useMealExtraQuestions();
  const items = useMealDraftStore((s) => s.items);
  const toggleQuickItem = useMealDraftStore((s) => s.toggleQuickItem);
  const toggleNoExtras = useMealDraftStore((s) => s.toggleNoExtras);
  if (questions.length === 0) return null;
  const chosen = new Set(items.map((item) => mealItemNameKey(item.name)));
  return (
    <View style={styles.box}>
      {questions.map((question) => (
        <View key={question.scope} style={styles.question}>
          <Text style={styles.title}>{question.title}</Text>
          <ChipRow>
            {question.choices.map((choice) => (
              <Chip
                key={choice.name}
                label={choice.name}
                selected={chosen.has(mealItemNameKey(choice.name))}
                onPress={() => {
                  const before = itemCount();
                  toggleQuickItem(choice);
                  if (itemCount() !== before) onItemsChange();
                }}
              />
            ))}
            {question.noneLabel ? (
              <Chip
                label={question.noneLabel}
                icon={question.none ? 'check' : undefined}
                accessibilityLabel={`${question.title} ${question.noneLabel}`}
                selected={question.none}
                onPress={() => toggleNoExtras(question.open)}
              />
            ) : null}
          </ChipRow>
        </View>
      ))}
      <Text style={styles.hint}>{MEAL_EXTRAS_HINT}</Text>
    </View>
  );
};

const createStyles = (theme: Theme) =>
  StyleSheet.create({
    box: {
      gap: 14,
      marginTop: 4,
      padding: 12,
      borderRadius: mealRadius.control,
      backgroundColor: theme.colors.surfaceAlt,
    },
    question: { gap: 8 },
    title: { fontSize: mealFont.callout, fontWeight: '700', color: theme.colors.text },
    hint: { fontSize: mealFont.caption, lineHeight: 17, color: theme.colors.textMuted },
  });
