import { useMemo, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import type { MealSkipSlotType, MealSlotType } from '@repo/api-contract';
import {
  MEAL_SKIP_ALL_LABEL,
  MEAL_SKIP_CLEAR_ERROR,
  MEAL_SKIP_MARK_ERROR,
  mealDaySkipState,
  mealDaysBefore,
  mealOpenSkipSlots,
  mealSlotsLabel,
  useMealDaySkipActions,
  useMealSkipReview,
  useOneMealDays,
  useTheme,
  type Theme,
} from '@repo/shared';
import { MEAL_SLOT_LABEL, mealDateTitle } from '@repo/utils';
import { hapticSelection } from '~/lib/haptics';
import { Chip, ChipRow, MealButton } from './mealUi';
import { mealFont, mealRadius } from './mealTokens';

// 끼니 '안 먹음' — 한 끼만 적힌 날은 영양 평균에서 빠진다. 남은 끼니를 모두 기록하거나 '안 먹음'으로 표시하면 든다.
// 판정·상태는 웹과 같은 @repo/shared(meal/skips.ts · hooks/useMealSkipDays.ts)이고 여기는 앱 화면만 —
// 홈 오늘의 식단 카드(어제 묻기 + 지난 2주 한 줄) · 기록 목록의 날짜 묶음 아래 · 분석 탭의 '빠진 날 정리'.
// 식사 알림의 '안 먹음' 버튼은 src/lib/mealReminders.ts · app/_layout.tsx.

type Styles = ReturnType<typeof createStyles>;

const useSkipStyles = (): Styles => {
  const theme = useTheme();
  return useMemo(() => createStyles(theme), [theme]);
};

// 줄 끝의 작은 글자 버튼(취소·기록하기·모두 해제).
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

const ErrorText = ({ show, children, styles }: { show: boolean; children: ReactNode; styles: Styles }) =>
  show ? <Text style={styles.error}>{children}</Text> : null;

/** '점심 안 먹음 · 취소' — 표시한 끼니 한 칸. */
export const MealSkippedMark = ({
  slot,
  prefix = '',
  busy,
  onClear,
}: {
  slot: MealSkipSlotType;
  /** 끼니 앞에 붙는 말('오늘 '). */
  prefix?: string;
  busy: boolean;
  onClear: () => void;
}) => {
  const styles = useSkipStyles();
  return (
    <View style={styles.mark}>
      <Text style={styles.markText}>
        {prefix}
        {MEAL_SLOT_LABEL[slot]} 안 먹음
      </Text>
      <TextButton
        label="취소"
        accessibilityLabel={`${prefix}${MEAL_SLOT_LABEL[slot]} 안 먹음 취소`}
        disabled={busy}
        onPress={onClear}
        styles={styles}
      />
    </View>
  );
};

/**
 * 기록 목록의 날짜 묶음 아래 — 그날의 '안 먹음'(취소할 수 있게)과, 지난날이 한 끼만 적혀 평균에서 빠지면 남은 끼니마다 '안 먹음'.
 * 하나를 표시해도 남은 끼니가 있으면 계속 묻는다. 오늘은 아직 지나지 않은 끼니가 있어 묻지 않는다.
 */
export const MealDaySkips = ({
  date,
  past,
  meals,
  recorded,
  skips,
}: {
  date: string;
  /** 오늘보다 앞선 날인지 — 묻기는 지난날만. */
  past: boolean;
  meals: number;
  recorded: readonly MealSlotType[];
  /** 그날의 '안 먹음' 끼니. */
  skips: readonly MealSkipSlotType[];
}) => {
  const styles = useSkipStyles();
  const actions = useMealDaySkipActions(date);
  const { skipped, missing, counted } = mealDaySkipState(recorded, skips, meals);
  const ask = past && !counted && missing.length > 0;
  if (skipped.length === 0 && !ask) return null;
  return (
    <View style={styles.day}>
      {skipped.length > 0 ? (
        <View style={styles.marks}>
          {skipped.map((slot) => (
            <MealSkippedMark key={slot} slot={slot} busy={actions.busy} onClear={() => actions.clear(slot)} />
          ))}
        </View>
      ) : null}
      {ask ? (
        <>
          <Text style={styles.small}>
            {skipped.length > 0
              ? `${mealSlotsLabel(missing)}까지 기록하거나 표시하면 영양 평균에 들어가요.`
              : '한 끼만 적혀 영양 평균에서 빠져요.'}
          </Text>
          <ChipRow>
            {missing.map((slot) => (
              <Chip
                key={slot}
                label={`${MEAL_SLOT_LABEL[slot]} 안 먹음`}
                disabled={actions.busy}
                onPress={() => actions.mark(slot)}
              />
            ))}
            {missing.length >= 2 ? (
              <Chip
                label="모두 안 먹음"
                accessibilityLabel={MEAL_SKIP_ALL_LABEL}
                disabled={actions.busy}
                onPress={() => actions.markAll(missing)}
              />
            ) : null}
          </ChipRow>
        </>
      ) : null}
      <ErrorText show={actions.markFailed} styles={styles}>
        {MEAL_SKIP_MARK_ERROR}
      </ErrorText>
      <ErrorText show={actions.clearFailed} styles={styles}>
        {MEAL_SKIP_CLEAR_ERROR}
      </ErrorText>
    </View>
  );
};

// 홈 한 줄이 뜨는 기준 — 하루뿐이면 어제 묻기·기록 목록으로 충분하다.
const REVIEW_LINK_MIN_DAYS = 2;

/**
 * 홈 '오늘의 식단' 카드 아래 — 어제가 한 끼만 적혔으면 빈 끼니마다 [기록하기] [안 먹음], 지난 2주(오늘 빼고)에 그런 날이 둘
 * 이상이면 분석 탭 '빠진 날 정리'로 가는 한 줄. 이 자리에서 표시해 평균에 들면 그 사실과 취소를 남긴다(실수를 바로 고칠 곳) —
 * 홈 탭은 계속 떠 있어 날짜로 기억하고, 다음 날이 되면 사라진다.
 */
export const MealSkipNudge = ({
  today,
  onRecord,
  onOpenReview,
}: {
  today: string;
  onRecord: (date: string, slot: MealSkipSlotType) => void;
  onOpenReview: () => void;
}) => {
  const styles = useSkipStyles();
  const theme = useTheme();
  const yesterday = mealDaysBefore(today, 1);
  const days = useOneMealDays(mealDaysBefore(today, 13), yesterday);
  const [touchedDate, setTouchedDate] = useState<string | null>(null);
  const actions = useMealDaySkipActions(yesterday, () => setTouchedDate(yesterday));
  const day = days?.find((d) => d.date === yesterday) ?? null;
  const showDay = day !== null && (!day.counted || touchedDate === yesterday);
  const pending = days?.filter((d) => !d.counted).length ?? 0;
  const showLink = pending >= REVIEW_LINK_MIN_DAYS;
  if (!showDay && !showLink) return null;
  return (
    <View style={styles.nudge}>
      {showDay ? (
        <View style={styles.nudgeDay}>
          <View style={styles.nudgeText}>
            <Text style={styles.nudgeTitle}>
              {day.counted
                ? '어제도 영양 평균에 들어가요'
                : `어제 ${mealSlotsLabel(day.missing)}은 드셨나요?`}
            </Text>
            {day.counted ? null : (
              <Text style={styles.small}>{mealSlotsLabel(day.recorded)}만 적혀 있어 영양 평균에서 빠져요.</Text>
            )}
          </View>
          {mealOpenSkipSlots(day).map((slot) =>
            day.skipped.includes(slot) ? (
              <MealSkippedMark key={slot} slot={slot} busy={actions.busy} onClear={() => actions.clear(slot)} />
            ) : (
              <View key={slot} style={styles.slotRow}>
                <Text style={styles.slotLabel}>{MEAL_SLOT_LABEL[slot]}</Text>
                <Chip
                  label="기록하기"
                  accessibilityLabel={`어제 ${MEAL_SLOT_LABEL[slot]} 기록하기`}
                  onPress={() => onRecord(yesterday, slot)}
                />
                <Chip
                  label="안 먹음"
                  accessibilityLabel={`어제 ${MEAL_SLOT_LABEL[slot]} 안 먹음`}
                  disabled={actions.busy}
                  onPress={() => actions.mark(slot)}
                />
              </View>
            ),
          )}
          {day.missing.length >= 2 ? (
            <TextButton
              label={MEAL_SKIP_ALL_LABEL}
              disabled={actions.busy}
              onPress={() => actions.markAll(day.missing)}
              styles={styles}
            />
          ) : null}
          <ErrorText show={actions.markFailed} styles={styles}>
            {MEAL_SKIP_MARK_ERROR}
          </ErrorText>
          <ErrorText show={actions.clearFailed} styles={styles}>
            {MEAL_SKIP_CLEAR_ERROR}
          </ErrorText>
        </View>
      ) : null}
      {showLink ? (
        <Pressable
          accessibilityRole="link"
          accessibilityLabel={`지난 2주에 한 끼만 적힌 날 ${pending}일 한 번에 정리`}
          onPress={onOpenReview}
          style={({ pressed }) => [styles.linkRow, { opacity: pressed ? 0.6 : 1 }]}
        >
          <Text style={[styles.small, styles.fill]}>지난 2주에 한 끼만 적힌 날이 {pending}일 있어요</Text>
          <Text style={styles.textButton}>한 번에 정리</Text>
          <MaterialCommunityIcons name="chevron-right" size={16} color={theme.colors.primary} />
        </Pressable>
      ) : null}
    </View>
  );
};

/**
 * 분석 탭 영양소 점검 — 점검 기간 중 한 끼만 적혀 평균에서 빠진 지난날을 체크 목록으로 한 번에 정리한다. 고르는 것이 곧
 * 확인이라 확인창은 없고, 표시한 뒤 [되돌리기](방금 표시한 칸만). 먹은 끼니는 [기록하기]로 그날 그 끼니 기록을 연다.
 */
export const MealSkipReview = ({
  from,
  to,
  onRecord,
  defaultExpanded = false,
}: {
  /** 점검 기간 — 서버 응답의 from~to. */
  from: string;
  to: string;
  onRecord: (date: string, slot: MealSkipSlotType) => void;
  defaultExpanded?: boolean;
}) => {
  const styles = useSkipStyles();
  const theme = useTheme();
  const review = useMealSkipReview({ from, to });
  const [expanded, setExpanded] = useState(defaultExpanded);
  if (!review) return null;
  const { today, list, pendingDays, selected, lastAdded, busy } = review;
  return (
    <View style={styles.review}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded }}
        onPress={() => {
          hapticSelection();
          setExpanded((v) => !v);
        }}
        hitSlop={8}
        style={styles.reviewHead}
      >
        <Text style={[styles.reviewTitle, styles.fill]}>
          {pendingDays > 0 ? `한 끼만 적혀 평균에서 빠진 날 ${pendingDays}일` : '빠진 날을 모두 정리했어요'}
        </Text>
        <Text style={styles.textButton}>{expanded ? '접기' : '정리하기'}</Text>
        <MaterialCommunityIcons
          name={expanded ? 'chevron-up' : 'chevron-down'}
          size={18}
          color={theme.colors.primary}
        />
      </Pressable>
      {expanded ? (
        <>
          {pendingDays > 0 ? (
            <View style={styles.reviewTools}>
              <Text style={[styles.small, styles.fill]}>
                먹은 끼니는 체크를 풀고 기록해 주세요. 기억나지 않는 날은 그날 체크를 모두 풀어 두세요.
              </Text>
              <TextButton
                label={review.allSelected ? '모두 해제' : '모두 선택'}
                onPress={review.toggleAll}
                styles={styles}
              />
            </View>
          ) : null}
          {list.map((d) => (
            <View key={d.date} style={styles.reviewDay}>
              <Text style={styles.reviewDate}>
                {mealDateTitle(d.date, today)}
                <Text style={styles.small}>
                  {'  '}
                  {d.counted ? '평균에 들어가요' : `${mealSlotsLabel(d.recorded)}만 적힘`}
                </Text>
              </Text>
              {mealOpenSkipSlots(d).map((slot) => {
                const skip = { date: d.date, slot };
                const label = `${mealDateTitle(d.date, today)} ${MEAL_SLOT_LABEL[slot]}`;
                if (d.skipped.includes(slot)) {
                  return <MealSkippedMark key={slot} slot={slot} busy={busy} onClear={() => review.clear(skip)} />;
                }
                const checked = review.isChecked(skip);
                return (
                  <View key={slot} style={styles.checkRow}>
                    <Pressable
                      accessibilityRole="checkbox"
                      accessibilityLabel={`${label} 안 먹음`}
                      accessibilityState={{ checked }}
                      onPress={() => {
                        hapticSelection();
                        review.toggle(skip);
                      }}
                      style={styles.check}
                    >
                      <MaterialCommunityIcons
                        name={checked ? 'checkbox-marked' : 'checkbox-blank-outline'}
                        size={22}
                        color={checked ? theme.colors.primary : theme.colors.textMuted}
                      />
                      <Text style={styles.checkText}>{MEAL_SLOT_LABEL[slot]} 안 먹음</Text>
                    </Pressable>
                    <TextButton
                      label="기록하기"
                      accessibilityLabel={`${label} 기록하기`}
                      onPress={() => onRecord(d.date, slot)}
                      styles={styles}
                    />
                  </View>
                );
              })}
            </View>
          ))}
          {pendingDays > 0 ? (
            <MealButton
              label={`선택한 ${selected.length}칸을 ‘안 먹음’으로 표시`}
              onPress={review.submit}
              loading={busy}
              disabled={selected.length === 0}
            />
          ) : null}
          {lastAdded ? (
            <View style={styles.reviewTools}>
              <Text style={[styles.small, styles.fill]}>
                빈 끼니 {lastAdded.length}칸을 ‘안 먹음’으로 표시했어요.
              </Text>
              <TextButton label="되돌리기" disabled={busy} onPress={review.undo} styles={styles} />
            </View>
          ) : null}
          <ErrorText show={review.failed} styles={styles}>
            {MEAL_SKIP_MARK_ERROR}
          </ErrorText>
        </>
      ) : null}
    </View>
  );
};

const createStyles = (theme: Theme) =>
  StyleSheet.create({
    fill: { flex: 1 },
    small: { fontSize: mealFont.caption, lineHeight: 17, fontWeight: '400', color: theme.colors.textMuted },
    error: { fontSize: mealFont.caption, lineHeight: 17, color: theme.colors.danger },
    textButton: { fontSize: mealFont.footnote, fontWeight: '600', color: theme.colors.primary },
    mark: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 28 },
    markText: { fontSize: mealFont.footnote, color: theme.colors.textMuted },
    marks: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 20 },
    day: { gap: 8, paddingHorizontal: 4, paddingBottom: 12 },
    nudge: {
      gap: 10,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: theme.colors.border,
      paddingTop: 10,
    },
    nudgeDay: { gap: 8 },
    nudgeText: { gap: 2 },
    nudgeTitle: { fontSize: mealFont.callout, fontWeight: '700', color: theme.colors.text },
    slotRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    slotLabel: { width: 34, fontSize: mealFont.footnote, fontWeight: '600', color: theme.colors.text },
    linkRow: { flexDirection: 'row', alignItems: 'center', gap: 2, minHeight: 28 },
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
    checkRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    check: { flex: 1, minHeight: 40, flexDirection: 'row', alignItems: 'center', gap: 8 },
    checkText: { fontSize: mealFont.callout, color: theme.colors.text },
  });
