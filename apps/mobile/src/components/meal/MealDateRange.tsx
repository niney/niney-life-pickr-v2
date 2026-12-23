import { useMemo } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { useTheme, type Theme } from '@repo/shared';
import { mealDateTitle, toLocalDateKey } from '@repo/utils';
import { loadDateTimePicker } from '~/lib/nativeDateTimePicker';
import { mealFont, mealRadius } from './mealTokens';

// 기록 목록의 기간 직접 정하기 — 시작일·끝일을 네이티브 날짜 피커로 고른다(iOS 는 누르면 달력이 뜨는 버튼, Android 는 시스템
// 대화상자). 피커가 없는 옛 빌드·Expo Web 에서는 부르는 쪽이 이 칸을 내지 않는다(loadDateTimePicker 가 null).

export interface MealDateRange {
  from: string;
  to: string;
}

// 'YYYY-MM-DD' → 그날 정오(로컬) — 자정 경계·서머타임에서도 날짜가 밀리지 않게.
const noonOf = (key: string): Date => new Date(`${key}T12:00:00`);

export const MealDateRangeFields = ({
  value,
  onChange,
}: {
  value: MealDateRange;
  onChange: (value: MealDateRange) => void;
}) => {
  const theme = useTheme();
  const styles = useMemo(() => createStyles(theme), [theme]);
  return (
    <View style={styles.row}>
      <DateField
        label="시작일"
        value={value.from}
        max={value.to}
        onPick={(from) => onChange({ ...value, from })}
        styles={styles}
      />
      <Text style={styles.tilde}>~</Text>
      <DateField
        label="끝일"
        value={value.to}
        min={value.from}
        max={toLocalDateKey(new Date())}
        onPick={(to) => onChange({ ...value, to })}
        styles={styles}
      />
    </View>
  );
};

const DateField = ({
  label,
  value,
  min,
  max,
  onPick,
  styles,
}: {
  label: string;
  value: string;
  min?: string;
  max: string;
  onPick: (key: string) => void;
  styles: ReturnType<typeof createStyles>;
}) => {
  const theme = useTheme();
  const picker = loadDateTimePicker();
  if (!picker) return null;
  const accessibilityLabel = `${label} ${mealDateTitle(value, toLocalDateKey(new Date()))}`;
  const range = { minimumDate: min ? noonOf(min) : undefined, maximumDate: noonOf(max) };
  if (Platform.OS === 'ios') {
    const NativePicker = picker.default;
    return (
      <NativePicker
        value={noonOf(value)}
        mode="date"
        display="compact"
        locale="ko-KR"
        accentColor={theme.colors.primary}
        themeVariant={theme.mode}
        {...range}
        onChange={(event, date) => {
          if (event.type === 'set' && date) onPick(toLocalDateKey(date));
        }}
        accessibilityLabel={accessibilityLabel}
        // 컴팩트 피커는 왼쪽에 빈 여백을 두고 그려진다.
        style={styles.compact}
      />
    );
  }
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      onPress={() =>
        picker.DateTimePickerAndroid.open({
          value: noonOf(value),
          mode: 'date',
          ...range,
          onChange: (event, date) => {
            if (event.type === 'set' && date) onPick(toLocalDateKey(date));
          },
        })
      }
      style={({ pressed }) => [styles.field, { opacity: pressed ? 0.7 : 1 }]}
    >
      <Text style={styles.fieldText}>{value.replaceAll('-', '. ')}</Text>
    </Pressable>
  );
};

const createStyles = (theme: Theme) =>
  StyleSheet.create({
    row: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    tilde: { fontSize: mealFont.callout, color: theme.colors.textMuted },
    compact: { marginLeft: -16 },
    field: {
      borderRadius: mealRadius.small,
      backgroundColor: theme.colors.surfaceAlt,
      paddingHorizontal: 12,
      paddingVertical: 9,
    },
    fieldText: { fontSize: mealFont.callout, color: theme.colors.text, fontVariant: ['tabular-nums'] },
  });
