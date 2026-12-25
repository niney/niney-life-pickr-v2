import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import {
  MEAL_EXTRAS_REVIEW_ADD_LABEL,
  MEAL_EXTRAS_REVIEW_ALL_DONE,
  MEAL_EXTRAS_REVIEW_ERROR,
  MEAL_EXTRAS_REVIEW_HEAD,
  MEAL_EXTRAS_REVIEW_HINT,
  MEAL_EXTRAS_REVIEW_OPEN_LABEL,
  mealExtrasDoneText,
  mealExtrasRowsOf,
  mealExtrasSubmitLabel,
  useMealExtrasReview,
  useTheme,
  type Theme,
} from '@repo/shared';
import { mealDateTitle } from '@repo/utils';
import { hapticSelection } from '~/lib/haptics';
import { MealButton } from './mealUi';
import { mealFont, mealRadius } from './mealTokens';

// 지난 기록에 한꺼번에 답하기(2026-12-25) — 웹 MealExtrasReview 와 같은 구성. 판정·문구는 @repo/shared meal/extrasReview.ts,
// 체크 목록 상태는 hooks/useMealExtrasReview.ts. 생김새는 같은 섹션의 '빠진 날 정리'(MealSkip.tsx MealSkipReview)와 같다.

type Styles = ReturnType<typeof createStyles>;

// 줄 끝의 작은 글자 버튼(먹은 것 넣기·모두 해제·되돌리기).
const TextButton = ({
  label,
  onPress,
  disabled,
  accessibilityLabel,
  styles,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  accessibilityLabel?: string;
  styles: Styles;
}) => (
  <Pressable
    accessibilityRole="button"
    accessibilityLabel={accessibilityLabel}
    accessibilityState={{ disabled: !!disabled }}
    onPress={() => {
      hapticSelection();
      onPress();
    }}
    disabled={disabled}
    hitSlop={10}
    style={({ pressed }) => ({ opacity: disabled ? 0.5 : pressed ? 0.6 : 1 })}
  >
    <Text style={styles.textButton}>{label}</Text>
  </Pressable>
);

/**
 * 분석 탭 영양소 점검 — 기록이 적어 부족을 단정하지 않을 때(sparse), 점검 기간 중 반찬·우유·과일을 다 모르는 지난날을 모아
 * '없음'을 한 번에 남긴다. 모든 칸을 체크해 두고, 먹은 것은 체크를 풀어 '먹은 것 넣기'로 그 기록의 수정 화면을 연다(onAdd).
 * 보낸 뒤 '되돌리기'는 방금 남긴 답만 뺀다. 답해서 판정이 풀려도 방금 보낸 답이 있으면 남는다. 한눈에의 '지난 기록에 한꺼번에
 * 답하기'를 누르면(openSignal 이 바뀌면) 판정을 미루지 않는 기간이어도 펼친 채 보인다 — 한눈에는 기간이 달라(1달·3달) 거기서는
 * 아직 '기록상 부족'일 수 있다.
 */
export const MealExtrasReview = ({
  days,
  sparse,
  onAdd,
  openSignal = 0,
}: {
  days: number;
  sparse: boolean;
  onAdd: (entryId: string) => void;
  /** 한눈에의 링크를 누른 횟수 — 바뀌면 펼친다(0 이면 아직 누르지 않음). */
  openSignal?: number;
}) => {
  const theme = useTheme();
  const styles = useMemo(() => createStyles(theme), [theme]);
  const review = useMealExtrasReview({ days, enabled: sparse || openSignal > 0 });
  const [expanded, setExpanded] = useState(openSignal > 0);
  // 링크를 다시 누르면 다시 펼친다 — 렌더 중에 신호가 바뀐 것을 보고 맞춘다(효과로 한 박자 늦게 펼치지 않게).
  const [seenSignal, setSeenSignal] = useState(openSignal);
  if (openSignal !== seenSignal) {
    setSeenSignal(openSignal);
    setExpanded(true);
  }
  if (!review) return null;
  const { today, list, pendingDays, selected, done, busy } = review;

  return (
    <View style={styles.review}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded, disabled: pendingDays === 0 }}
        disabled={pendingDays === 0}
        onPress={() => {
          hapticSelection();
          setExpanded((v) => !v);
        }}
        hitSlop={8}
        style={styles.reviewHead}
      >
        <Text style={[styles.reviewTitle, styles.fill]}>
          {pendingDays > 0 ? `${MEAL_EXTRAS_REVIEW_HEAD} ${pendingDays}일` : MEAL_EXTRAS_REVIEW_ALL_DONE}
        </Text>
        {pendingDays > 0 ? (
          <>
            <Text style={styles.textButton}>{expanded ? '접기' : MEAL_EXTRAS_REVIEW_OPEN_LABEL}</Text>
            <MaterialCommunityIcons
              name={expanded ? 'chevron-up' : 'chevron-down'}
              size={18}
              color={theme.colors.primary}
            />
          </>
        ) : null}
      </Pressable>
      {expanded && pendingDays > 0 ? (
        <>
          <View style={styles.reviewTools}>
            <Text style={[styles.small, styles.fill]}>{MEAL_EXTRAS_REVIEW_HINT}</Text>
            <TextButton label={review.allSelected ? '모두 해제' : '모두 선택'} onPress={review.toggleAll} styles={styles} />
          </View>
          {list.map((day) => (
            <View key={day.date} style={styles.reviewDay}>
              <Text style={styles.reviewDate}>{mealDateTitle(day.date, today)}</Text>
              {mealExtrasRowsOf(day.checks).map((row) => (
                <View key={row.key} style={styles.row}>
                  <View style={styles.rowChecks}>
                    {row.checks.map((check) => {
                      const checked = review.isChecked(check);
                      return (
                        <Pressable
                          key={check.key}
                          accessibilityRole="checkbox"
                          accessibilityLabel={`${mealDateTitle(day.date, today)} ${check.label}`}
                          accessibilityState={{ checked }}
                          onPress={() => {
                            hapticSelection();
                            review.toggle(check);
                          }}
                          style={styles.check}
                        >
                          <MaterialCommunityIcons
                            name={checked ? 'checkbox-marked' : 'checkbox-blank-outline'}
                            size={22}
                            color={checked ? theme.colors.primary : theme.colors.textMuted}
                          />
                          <Text style={styles.checkText}>{check.label}</Text>
                        </Pressable>
                      );
                    })}
                    {row.checks[0]?.detail ? <Text style={styles.names}>{row.checks[0].detail}</Text> : null}
                  </View>
                  <TextButton
                    label={MEAL_EXTRAS_REVIEW_ADD_LABEL}
                    accessibilityLabel={`${mealDateTitle(day.date, today)} ${row.subject} — ${MEAL_EXTRAS_REVIEW_ADD_LABEL}`}
                    onPress={() => onAdd(row.entryId)}
                    styles={styles}
                  />
                </View>
              ))}
            </View>
          ))}
          <MealButton
            label={mealExtrasSubmitLabel(selected.length, review.selectedDays)}
            onPress={review.submit}
            loading={busy}
            disabled={selected.length === 0}
          />
        </>
      ) : null}
      {done ? (
        <View style={styles.reviewTools}>
          <Text style={[styles.small, styles.fill]}>{mealExtrasDoneText(done, review.progress)}</Text>
          <TextButton label="되돌리기" disabled={busy} onPress={review.undo} styles={styles} />
        </View>
      ) : null}
      {review.failed ? <Text style={styles.error}>{MEAL_EXTRAS_REVIEW_ERROR}</Text> : null}
    </View>
  );
};

const createStyles = (theme: Theme) =>
  StyleSheet.create({
    fill: { flex: 1 },
    small: { fontSize: mealFont.caption, lineHeight: 17, fontWeight: '400', color: theme.colors.textMuted },
    error: { fontSize: mealFont.caption, lineHeight: 17, color: theme.colors.danger },
    textButton: { fontSize: mealFont.footnote, fontWeight: '600', color: theme.colors.primary },
    review: {
      gap: 12,
      borderRadius: mealRadius.control,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: theme.colors.border,
      padding: 12,
    },
    reviewHead: { flexDirection: 'row', alignItems: 'center', gap: 4 },
    reviewTitle: { fontSize: mealFont.callout, fontWeight: '600', color: theme.colors.text },
    reviewTools: { flexDirection: 'row', alignItems: 'center', gap: 12 },
    reviewDay: { gap: 2 },
    reviewDate: { fontSize: mealFont.callout, fontWeight: '700', color: theme.colors.text },
    row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    rowChecks: { flex: 1, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 16 },
    check: { minHeight: 40, flexDirection: 'row', alignItems: 'center', gap: 8 },
    checkText: { fontSize: mealFont.callout, color: theme.colors.text },
    names: { width: '100%', marginTop: -6, paddingLeft: 30, paddingBottom: 4, fontSize: mealFont.caption, color: theme.colors.textMuted },
  });
