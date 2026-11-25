import type { ComponentProps, ReactNode } from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
  type PressableProps,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useTheme } from '@repo/shared';
import { hapticLight, hapticSelection } from '~/lib/haptics';
import { mealFont, mealRadius } from './mealTokens';

// 식단 화면 공용 조각 — 섹션 카드, 누름 피드백·버튼, 선택 칩, 아이콘 버튼, 값 타일, 가로 막대.
// 테마 토큰만 쓰고 라이브러리는 들이지 않는다. 차트 라이브러리를 쓰지 않는 리포 관례상
// 분포 표시는 View 폭 계산 막대로 그린다.
//
// 화면 바탕은 theme.colors.bgGrouped(라이트는 연회색)이고, 그 위에 흰 MealSection 을 올려 칸을 나눈다.
// 테두리 대신 바탕색 차이로 칸을 나눠야 앱(iOS 그룹 목록)처럼 보인다. 글자·모서리 값은 mealTokens.ts.

export type MealIconName = ComponentProps<typeof MaterialCommunityIcons>['name'];

// 섹션 카드 — 흰 바탕·둥근 모서리, 테두리 없음.
export const MealSection = ({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) => {
  const theme = useTheme();
  return <View style={[styles.section, { backgroundColor: theme.colors.surface }, style]}>{children}</View>;
};

// 누름 피드백 — 누르는 동안 살짝(0.97) 줄었다가 놓으면 돌아온다. 투명도만 바뀌던 카드·버튼에 쓴다.
// 바깥 Animated.View 가 크기 변화만, 안쪽 Pressable 이 모양(배경·여백·모서리·함수 style)을 맡는다 —
// 애니메이티드 Pressable 은 함수 style 을 받지 못한다. 자리 잡기(flex·position·margin)는 containerStyle 로.
// 값은 .set()/.get() 으로만 다룬다(.value 대입은 React Compiler 가 컴포넌트 컴파일을 포기한다).
export const MealScalePressable = ({
  containerStyle,
  scaleTo = 0.97,
  onPressIn,
  onPressOut,
  ...rest
}: PressableProps & { containerStyle?: StyleProp<ViewStyle>; scaleTo?: number }) => {
  const scale = useSharedValue(1);
  const animatedStyle = useAnimatedStyle(() => ({ transform: [{ scale: scale.get() }] }));
  return (
    <Animated.View style={[containerStyle, animatedStyle]}>
      <Pressable
        {...rest}
        onPressIn={(e) => {
          scale.set(withTiming(scaleTo, { duration: 90 }));
          onPressIn?.(e);
        }}
        onPressOut={(e) => {
          scale.set(withTiming(1, { duration: 160 }));
          onPressOut?.(e);
        }}
      />
    </Animated.View>
  );
};

// 버튼 — 주 동작은 primary(주황 채움), 나머지는 secondary(테두리). 높이·모서리·글자를 한 벌로 맞춘다.
// 예전엔 같은 줄에 채운 사각 버튼과 알약 칩이 섞여 있었다(추천받기 · 다시 추천).
export const MealButton = ({
  label,
  onPress,
  variant = 'primary',
  icon,
  loading,
  disabled,
  selected,
  accessibilityLabel,
  style,
}: {
  label: string;
  onPress: () => void;
  variant?: 'primary' | 'secondary' | 'danger';
  icon?: MealIconName;
  loading?: boolean;
  disabled?: boolean;
  // 고르는 버튼(추천 후보 '이 메뉴 선택' 등)의 선택 상태 — 스크린리더에 알린다.
  selected?: boolean;
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
}) => {
  const theme = useTheme();
  const primary = variant === 'primary';
  const color = primary
    ? theme.colors.primaryText
    : variant === 'danger'
      ? theme.colors.danger
      : theme.colors.text;
  const inactive = !!disabled || !!loading;
  return (
    <MealScalePressable
      containerStyle={style}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled: inactive, busy: !!loading, selected }}
      onPress={() => {
        if (primary) hapticLight();
        onPress();
      }}
      disabled={inactive}
      style={({ pressed }) => [
        styles.button,
        primary
          ? { backgroundColor: theme.colors.primary }
          : {
              borderWidth: StyleSheet.hairlineWidth,
              borderColor: variant === 'danger' ? theme.colors.danger : theme.colors.border,
            },
        { opacity: disabled ? 0.5 : pressed ? 0.85 : 1 },
      ]}
    >
      {loading ? (
        <ActivityIndicator size="small" color={color} />
      ) : (
        <>
          {icon ? <MaterialCommunityIcons name={icon} size={18} color={color} /> : null}
          <Text style={[styles.buttonText, { color }]} numberOfLines={1}>
            {label}
          </Text>
        </>
      )}
    </MealScalePressable>
  );
};

export const MealSectionTitle = ({
  title,
  sub,
  right,
}: {
  title: string;
  sub?: string | null;
  right?: ReactNode;
}) => {
  const theme = useTheme();
  return (
    <View style={styles.titleRow}>
      <View style={styles.titleText}>
        <Text style={[styles.title, { color: theme.colors.text }]}>{title}</Text>
        {sub ? (
          <Text style={[styles.sub, { color: theme.colors.textMuted }]} numberOfLines={3}>
            {sub}
          </Text>
        ) : null}
      </View>
      {right}
    </View>
  );
};

export const Chip = ({
  label,
  selected,
  onPress,
  tone = 'default',
  disabled,
  icon,
  trailingIcon,
  accessibilityLabel,
  large = false,
}: {
  label?: string;
  selected?: boolean;
  onPress?: () => void;
  tone?: 'default' | 'danger';
  disabled?: boolean;
  icon?: MealIconName;
  trailingIcon?: MealIconName;
  accessibilityLabel?: string;
  /** 손가락으로 자주 누르는 자리(식단 항목의 주식/반찬·양) — 키운 칩. */
  large?: boolean;
}) => {
  const theme = useTheme();
  const danger = tone === 'danger';
  const color = selected ? theme.colors.primaryText : danger ? theme.colors.danger : theme.colors.text;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ selected: !!selected, disabled: !!disabled }}
      onPress={
        onPress
          ? () => {
              hapticSelection();
              onPress();
            }
          : undefined
      }
      disabled={disabled || !onPress}
      style={({ pressed }) => [
        styles.chip,
        large ? styles.chipLarge : null,
        {
          borderColor: selected ? theme.colors.primary : theme.colors.border,
          backgroundColor: selected ? theme.colors.primary : 'transparent',
          opacity: disabled ? 0.5 : pressed ? 0.7 : 1,
        },
      ]}
    >
      {icon ? <MaterialCommunityIcons name={icon} size={15} color={color} /> : null}
      {label ? <Text style={[styles.chipText, large ? styles.chipTextLarge : null, { color }]}>{label}</Text> : null}
      {trailingIcon ? <MaterialCommunityIcons name={trailingIcon} size={15} color={color} /> : null}
    </Pressable>
  );
};

// 붙여 놓은 선택 단추 — 둘셋 중 하나를 고르는 자리(식단 항목의 주식/곁들임·양)를 한 줄에 담는다. 칩 다섯 개는
// 휴대폰 폭에 두 줄이 됐다. onChange 는 누른 값을 그대로 준다 — 고른 것을 다시 눌러 푸는 일은 호출부가 정한다.
export const MealSegmented = <T extends string>({
  options,
  value,
  onChange,
}: {
  options: readonly { value: T; label: string; accessibilityLabel?: string }[];
  value: T | null;
  onChange: (value: T) => void;
}) => {
  const theme = useTheme();
  return (
    <View style={[styles.segmented, { borderColor: theme.colors.border }]}>
      {options.map((option, index) => {
        const selected = option.value === value;
        return (
          <Pressable
            key={option.value}
            accessibilityRole="button"
            accessibilityLabel={option.accessibilityLabel ?? option.label}
            accessibilityState={{ selected }}
            onPress={() => {
              hapticSelection();
              onChange(option.value);
            }}
            style={({ pressed }) => [
              styles.segment,
              index > 0 ? { borderLeftWidth: StyleSheet.hairlineWidth, borderLeftColor: theme.colors.border } : null,
              { backgroundColor: selected ? theme.colors.primary : 'transparent', opacity: pressed ? 0.7 : 1 },
            ]}
          >
            <Text
              style={[
                styles.segmentText,
                { color: selected ? theme.colors.primaryText : theme.colors.text },
              ]}
              numberOfLines={1}
            >
              {option.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
};

export const ChipRow = ({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) => (
  <View style={[styles.chipRow, style]}>{children}</View>
);

export const FieldLabel = ({ children }: { children: ReactNode }) => {
  const theme = useTheme();
  return <Text style={[styles.fieldLabel, { color: theme.colors.textMuted }]}>{children}</Text>;
};

// 둥근 아이콘 버튼 — 달력 월 이동·필터 열기 등. badge 가 있으면 오른쪽 위에 숫자를 단다.
// 회색 바탕 위에선 흰 버튼(onSurface=false), 흰 섹션 안에선 회색 버튼(onSurface)으로 둔다.
export const MealIconButton = ({
  icon,
  onPress,
  accessibilityLabel,
  active,
  badge,
  size = 40,
  onSurface,
}: {
  icon: MealIconName;
  onPress: () => void;
  accessibilityLabel: string;
  active?: boolean;
  badge?: number;
  size?: number;
  onSurface?: boolean;
}) => {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ selected: !!active }}
      onPress={() => {
        hapticSelection();
        onPress();
      }}
      hitSlop={4}
      style={({ pressed }) => [
        styles.iconButton,
        {
          width: size,
          height: size,
          backgroundColor: active
            ? theme.colors.primary
            : onSurface
              ? theme.colors.surfaceAlt
              : theme.colors.surface,
          opacity: pressed ? 0.7 : 1,
        },
      ]}
    >
      <MaterialCommunityIcons
        name={icon}
        size={Math.round(size * 0.5)}
        color={active ? theme.colors.primaryText : theme.colors.text}
      />
      {badge ? (
        <View
          style={[
            styles.badge,
            {
              backgroundColor: theme.colors.danger,
              borderColor: onSurface ? theme.colors.surface : theme.colors.bgGrouped,
            },
          ]}
        >
          <Text style={styles.badgeText}>{badge}</Text>
        </View>
      ) : null}
    </Pressable>
  );
};

// 값 타일 — 아이콘 + 라벨 + 큰 값(+보조). 섹션 안에서 회색 바탕으로 칸을 나눈다(테두리 없음).
export const StatTile = ({
  icon,
  label,
  value,
  sub,
  style,
}: {
  icon: MealIconName;
  label: string;
  value: string;
  sub?: string | null;
  style?: StyleProp<ViewStyle>;
}) => {
  const theme = useTheme();
  return (
    <View style={[styles.tile, { backgroundColor: theme.colors.surfaceAlt }, style]}>
      <View style={styles.tileLabelRow}>
        <MaterialCommunityIcons name={icon} size={14} color={theme.colors.textMuted} />
        <Text style={[styles.tileLabel, { color: theme.colors.textMuted }]}>{label}</Text>
      </View>
      <Text style={[styles.tileValue, { color: theme.colors.text }]} numberOfLines={1} adjustsFontSizeToFit>
        {value}
      </Text>
      {sub ? (
        <Text style={[styles.tileLabel, { color: theme.colors.textMuted }]} numberOfLines={1}>
          {sub}
        </Text>
      ) : null}
    </View>
  );
};

// 0~max 스텝퍼 — − 숫자 + 와 그 아래 칸 막대. 스크린리더에는 조절 가능한 값(adjustable)으로 읽힌다.
export const MealStepper = ({
  value,
  min = 0,
  max,
  onChange,
  accessibilityLabel,
}: {
  value: number;
  min?: number;
  max: number;
  onChange: (value: number) => void;
  accessibilityLabel: string;
}) => {
  const theme = useTheme();
  const set = (next: number) => {
    const clamped = Math.min(max, Math.max(min, next));
    if (clamped === value) return;
    hapticSelection();
    onChange(clamped);
  };
  const stepButton = (delta: -1 | 1) => {
    const disabled = delta < 0 ? value <= min : value >= max;
    return (
      <Pressable
        accessible={false}
        onPress={() => set(value + delta)}
        disabled={disabled}
        hitSlop={4}
        style={({ pressed }) => [styles.stepButton, { opacity: disabled ? 0.3 : pressed ? 0.5 : 1 }]}
      >
        <MaterialCommunityIcons name={delta < 0 ? 'minus' : 'plus'} size={18} color={theme.colors.text} />
      </Pressable>
    );
  };
  return (
    <View
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel={accessibilityLabel}
      accessibilityValue={{ min, max, now: value }}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={(e) => set(value + (e.nativeEvent.actionName === 'increment' ? 1 : -1))}
      style={[styles.stepper, { backgroundColor: theme.colors.surfaceAlt }]}
    >
      {stepButton(-1)}
      <Text style={[styles.stepValue, { color: theme.colors.text }]}>{value}</Text>
      {stepButton(1)}
    </View>
  );
};

// 칸 막대 — value 칸까지 채운다(스텝퍼 값을 눈으로 비교하기 쉽게).
export const MealLevelBar = ({ value, max }: { value: number; max: number }) => {
  const theme = useTheme();
  return (
    <View style={styles.levelBar}>
      {Array.from({ length: max }, (_, i) => (
        <View
          key={i}
          style={[
            styles.levelCell,
            { backgroundColor: i < value ? theme.colors.primary : theme.colors.surfaceAlt },
          ]}
        />
      ))}
    </View>
  );
};

// 가로 막대 — 분포 표시. value/max 비율로 폭을 잡고 라벨·수치를 양옆에 둔다.
export const BarRow = ({
  label,
  value,
  max,
  suffix,
}: {
  label: string;
  value: number;
  max: number;
  suffix?: string;
}) => {
  const theme = useTheme();
  const ratio = max > 0 ? Math.max(0.02, value / max) : 0;
  return (
    <View style={styles.barRow}>
      <Text style={[styles.barLabel, { color: theme.colors.text }]} numberOfLines={1}>
        {label}
      </Text>
      <View style={[styles.barTrack, { backgroundColor: theme.colors.surfaceAlt }]}>
        <View style={[styles.barFill, { backgroundColor: theme.colors.primary, width: `${ratio * 100}%` }]} />
      </View>
      <Text style={[styles.barValue, { color: theme.colors.textMuted }]}>
        {value}
        {suffix ?? ''}
      </Text>
    </View>
  );
};

const styles = StyleSheet.create({
  section: { borderRadius: mealRadius.card, padding: 16, gap: 12 },
  titleRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  titleText: { flex: 1, gap: 3 },
  title: { fontSize: mealFont.headline, lineHeight: 22, fontWeight: '700' },
  sub: { fontSize: mealFont.footnote, lineHeight: 18 },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: mealRadius.pill,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  chipText: { fontSize: mealFont.footnote, fontWeight: '500' },
  chipLarge: { minHeight: 40, paddingHorizontal: 15, paddingVertical: 9, justifyContent: 'center' },
  chipTextLarge: { fontSize: mealFont.callout },
  button: {
    minHeight: 46,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    borderRadius: mealRadius.control,
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  buttonText: { fontSize: mealFont.body, fontWeight: '700' },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  segmented: {
    flexDirection: 'row',
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: mealRadius.control,
    overflow: 'hidden',
  },
  segment: { minWidth: 50, minHeight: 38, paddingHorizontal: 12, alignItems: 'center', justifyContent: 'center' },
  segmentText: { fontSize: mealFont.callout, fontWeight: '500' },
  fieldLabel: { fontSize: mealFont.footnote, fontWeight: '600' },
  iconButton: { borderRadius: mealRadius.pill, alignItems: 'center', justifyContent: 'center' },
  badge: {
    position: 'absolute',
    top: -3,
    right: -3,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    borderWidth: 2,
    paddingHorizontal: 3,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: { color: '#fff', fontSize: mealFont.caption, lineHeight: 14, fontWeight: '700' },
  tile: { flex: 1, minWidth: '45%', borderRadius: mealRadius.control, padding: 12, gap: 2 },
  tileLabelRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  tileLabel: { fontSize: mealFont.caption },
  tileValue: { fontSize: mealFont.number, lineHeight: 30, fontWeight: '700', fontVariant: ['tabular-nums'] },
  stepper: { flexDirection: 'row', alignItems: 'center', borderRadius: mealRadius.pill, padding: 2 },
  stepButton: { width: 36, height: 32, alignItems: 'center', justifyContent: 'center' },
  stepValue: {
    minWidth: 20,
    textAlign: 'center',
    fontSize: mealFont.body,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  levelBar: { flexDirection: 'row', gap: 3 },
  levelCell: { flex: 1, height: 4, borderRadius: 2 },
  barRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  barLabel: { width: 84, fontSize: mealFont.caption },
  barTrack: { flex: 1, height: 8, borderRadius: 4, overflow: 'hidden' },
  barFill: { height: 8, borderRadius: 4 },
  barValue: { width: 38, fontSize: mealFont.caption, textAlign: 'right' },
});
