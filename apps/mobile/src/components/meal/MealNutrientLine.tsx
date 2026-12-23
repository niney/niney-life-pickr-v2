import { StyleSheet, Text, View } from 'react-native';
import { useTheme, type MealStatsNutrientBar } from '@repo/shared';
import { NUTRIENT_BAR_MAX_PERCENT, nutrientBarWidth, type MealNutrientDisplayKey } from '@repo/utils';
import { MEAL_NUTRIENT_COLOR, isTentativeNutrient } from './mealNutrientTone';
import { mealFont, mealRadius } from './mealTokens';

// 영양소 한 줄 — '영양소 점검'과 '한눈에'의 축 아래 줄이 같은 부품을 쓴다: 이름 + 판정 배지 + 오른쪽 값, 그 아래 막대.

/** 판정 배지 — dashed 는 단정하지 않는 판정(기록이 적거나 양이 적어서). */
export const MealVerdictBadge = ({ label, color, dashed }: { label: string; color: string; dashed?: boolean }) => (
  <View
    style={[
      styles.badge,
      dashed ? { borderWidth: 1, borderStyle: 'dashed', borderColor: color } : { backgroundColor: `${color}22` },
    ]}
  >
    <Text style={[styles.badgeText, { color }]}>{label}</Text>
  </View>
);

export const MealNutrientLine = ({
  label,
  status,
  statusLabel,
  value,
  sub,
}: {
  label: string;
  /** 판정하지 않는 줄(열량·탄수화물·지방 등)은 null. */
  status: MealNutrientDisplayKey | null;
  statusLabel?: string;
  value: string;
  /** 하위 줄(당류·포화지방) — 이름을 조금 가볍게. */
  sub?: boolean;
}) => {
  const theme = useTheme();
  return (
    <View style={styles.head}>
      <Text style={[styles.label, { color: theme.colors.text }, sub ? styles.labelSub : null]}>{label}</Text>
      {status && statusLabel ? (
        <MealVerdictBadge label={statusLabel} color={MEAL_NUTRIENT_COLOR[status]} dashed={isTentativeNutrient(status)} />
      ) : null}
      <Text style={[styles.value, { color: theme.colors.textMuted }]}>{value}</Text>
    </View>
  );
};

/** 기준 대비 막대 — 0~150% 축, 세로선은 기준(100%). 판정이 없으면 글자색. */
export const MealNutrientMeter = ({
  percent,
  status,
}: {
  percent: number | null;
  status: MealNutrientDisplayKey | null;
}) => {
  const theme = useTheme();
  return (
    <View style={[styles.track, { backgroundColor: theme.colors.surfaceAlt }]}>
      <View
        style={[
          styles.fill,
          {
            width: `${nutrientBarWidth(percent)}%`,
            backgroundColor: status ? MEAL_NUTRIENT_COLOR[status] : theme.colors.textMuted,
          },
        ]}
      />
      <View style={[styles.refLine, { left: `${(100 / NUTRIENT_BAR_MAX_PERCENT) * 100}%`, backgroundColor: theme.colors.textMuted }]} />
    </View>
  );
};

/** 통계 영양소 줄의 막대 — 기준 대비, 또는 열량 중 비율(0~100% 축에 적정 범위를 깐 얇은 막대). */
export const MealStatsNutrientBarView = ({
  bar,
  status,
}: {
  bar: MealStatsNutrientBar | null;
  status: MealNutrientDisplayKey | null;
}) => {
  const theme = useTheme();
  if (!bar) return null;
  if (bar.kind === 'reference') return <MealNutrientMeter percent={bar.percent} status={status} />;
  return (
    <View style={[styles.range, { backgroundColor: theme.colors.surfaceAlt }]}>
      {bar.band ? (
        <View
          style={[
            styles.rangeBand,
            { left: `${bar.band.left}%`, width: `${bar.band.width}%`, backgroundColor: `${MEAL_NUTRIENT_COLOR.ok}55` },
          ]}
        />
      ) : null}
      <View style={[styles.rangeFill, { width: `${bar.fill}%`, backgroundColor: theme.colors.textMuted }]} />
    </View>
  );
};

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6 },
  label: { fontSize: mealFont.body, fontWeight: '600' },
  labelSub: { fontSize: mealFont.callout, fontWeight: '500' },
  value: { marginLeft: 'auto', fontSize: mealFont.caption, fontVariant: ['tabular-nums'] },
  badge: { borderRadius: mealRadius.pill, paddingHorizontal: 8, paddingVertical: 2 },
  badgeText: { fontSize: mealFont.caption, fontWeight: '600' },
  track: { height: 8, borderRadius: 4, overflow: 'hidden' },
  fill: { height: 8, borderRadius: 4 },
  refLine: { position: 'absolute', top: 0, bottom: 0, width: 1 },
  range: { height: 8, borderRadius: 4, overflow: 'hidden', justifyContent: 'center' },
  rangeBand: { position: 'absolute', top: 0, bottom: 0 },
  rangeFill: { height: 3, borderRadius: 2 },
});
