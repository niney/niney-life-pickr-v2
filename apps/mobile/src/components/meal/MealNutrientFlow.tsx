import { useMemo, useState, type ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import type { MealStatsNutrientRowType } from '@repo/api-contract';
import {
  MEAL_FLOW_TOO_SHORT,
  MEAL_STATS_REFERENCE_LABEL,
  MEAL_TOP_FOODS_EMPTY,
  MEAL_TOP_FOODS_NOTE,
  describeMealFlowBar,
  mealFlowSummary,
  mealNutrientFlow,
  mealShareText,
  mealTopFoodsTitle,
  useTheme,
  type MealFlowBar,
  type MealFlowDays,
  type MealNutrientFlow,
  type Theme,
} from '@repo/shared';
import { formatNutrientAmount } from '@repo/utils';
import { hapticSelection } from '~/lib/haptics';
import { MealNutrientStoryLink } from './MealStoryLink';
import { mealFont, mealRadius } from './mealTokens';

// 영양소 하나 자세히(앱) — 한눈에의 영양소 줄을 누르면 그 아래에: 날마다(비타민·무기질과 3달은 주마다) 막대, 많이 준 음식,
// 맞는 건강식단 이야기. 막대·설명 글은 웹 통계와 같은 셈(@repo/shared meal/nutrientFlow.ts)이고 여기는 그리기와 누르기만.

export const MealNutrientFlowDetail = ({
  row,
  days,
  storyStatus,
}: {
  row: MealStatsNutrientRowType;
  days: MealFlowDays;
  /** 건강식단 이야기를 이을 판정(mealStatsStoryStatus). */
  storyStatus: string | null;
}) => {
  const theme = useTheme();
  const styles = useMemo(() => createStyles(theme), [theme]);
  const flow = mealNutrientFlow(row, days);
  return (
    <View style={styles.box}>
      {flow.bars.length === 0 ? (
        <Text style={styles.small}>{MEAL_FLOW_TOO_SHORT}</Text>
      ) : (
        // 기간을 바꾸면 고른 막대를 푼다.
        <FlowChart key={`${days.dates[0]}-${days.dates.length}`} row={row} flow={flow} styles={styles} />
      )}
      <View style={styles.foods}>
        <Text style={styles.foodsTitle}>{mealTopFoodsTitle(row.label)}</Text>
        {row.topFoods.length === 0 ? (
          <Text style={styles.small}>{MEAL_TOP_FOODS_EMPTY}</Text>
        ) : (
          <>
            {row.topFoods.map((food) => (
              <View key={food.name} style={styles.foodRow}>
                <Text style={styles.foodName} numberOfLines={1}>
                  {food.name}
                </Text>
                <Text style={styles.foodMeta}>
                  {food.count}번 · {mealShareText(food.share)}
                </Text>
              </View>
            ))}
            <Text style={styles.small}>{MEAL_TOP_FOODS_NOTE}</Text>
          </>
        )}
      </View>
      <MealNutrientStoryLink nutrient={row.key} status={storyStatus} />
    </View>
  );
};

type Styles = ReturnType<typeof createStyles>;

const PLOT_HEIGHT = 96;

const FlowChart = ({ row, flow, styles }: { row: MealStatsNutrientRowType; flow: MealNutrientFlow; styles: Styles }) => {
  const [active, setActive] = useState<number | null>(null);
  const [width, setWidth] = useState(0);
  const { bars, weekly, top, reference } = flow;
  const current = active !== null ? (bars[active] ?? null) : null;
  const hasPartial = bars.some((b) => b.state === 'partial');
  const hasUnknown = bars.some((b) => b.unknown > 0);
  const caption = current ? describeMealFlowBar(current, row.unit, weekly) : mealFlowSummary(row, flow);
  const pick = (index: number) => {
    const next = Math.min(bars.length - 1, Math.max(0, index));
    if (next === active) return;
    hapticSelection();
    setActive(next);
  };
  return (
    <View style={styles.chart}>
      <Text style={styles.small}>{weekly ? '주마다 하루 평균' : '날마다 합계'}</Text>
      {/* 한 달이면 막대 하나가 손가락보다 좁다 — 막대마다 누르게 하지 않고, 댄 자리의 막대를 고르고 옆으로 밀며 훑는다. 화면을
          위아래로 밀면 스크롤에 넘긴다(기본값). */}
      <View
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel={`${row.label} ${weekly ? '주마다' : '날마다'} 막대`}
        accessibilityValue={{ text: caption }}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={(e) =>
          pick((active ?? bars.length) + (e.nativeEvent.actionName === 'increment' ? 1 : -1))
        }
        onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
        onStartShouldSetResponder={() => true}
        onResponderGrant={(e) => width > 0 && pick(Math.floor((e.nativeEvent.locationX / width) * bars.length))}
        onResponderMove={(e) => width > 0 && pick(Math.floor((e.nativeEvent.locationX / width) * bars.length))}
        style={styles.plot}
      >
        {bars.map((b, i) => (
          <View key={b.key} style={styles.barSlot} pointerEvents="none">
            <Bar bar={b} top={top} active={active === i} dim={active !== null && active !== i} styles={styles} />
          </View>
        ))}
        {reference !== null ? (
          <View style={[styles.reference, { bottom: (reference / top) * PLOT_HEIGHT }]} pointerEvents="none" />
        ) : null}
      </View>
      <View style={styles.axis}>
        <Text style={styles.small}>{bars[0]?.label.split('~')[0]}</Text>
        <Text style={styles.small}>{bars[bars.length - 1]?.label.split('~').pop()}</Text>
      </View>
      <Text style={styles.caption} accessibilityLiveRegion="polite">
        {caption}
      </Text>
      {reference !== null || hasPartial || hasUnknown ? (
        <View style={styles.legend}>
          {reference !== null && row.reference ? (
            <LegendKey
              mark={<View style={styles.keyLine} />}
              label={`${MEAL_STATS_REFERENCE_LABEL[row.reference.kind]} ${formatNutrientAmount(reference)}${row.unit}`}
              styles={styles}
            />
          ) : null}
          {hasPartial ? (
            <LegendKey
              mark={<View style={[styles.keyBox, styles.barPartial]} />}
              label="한 끼만 기록한 날(평균에서 뺌)"
              styles={styles}
            />
          ) : null}
          {hasUnknown ? (
            <LegendKey mark={<View style={styles.unknownDot} />} label="열량 모르는 음식이 있는 날" styles={styles} />
          ) : null}
        </View>
      ) : null}
      <Text style={styles.small}>막대를 누르거나 옆으로 밀면 {weekly ? '그 주' : '그날'} 값이 보여요.</Text>
    </View>
  );
};

const Bar = ({
  bar,
  top,
  active,
  dim,
  styles,
}: {
  bar: MealFlowBar;
  top: number;
  active: boolean;
  dim: boolean;
  styles: Styles;
}) => {
  // 열량 모르는 음식만 적은 날은 값이 없다 — 그루터기라도 남겨 기록한 날임을 보인다.
  const height = bar.value !== null ? Math.max(2, (bar.value / top) * PLOT_HEIGHT) : bar.unknown > 0 ? 4 : 2;
  return (
    <>
      {bar.unknown > 0 ? <View style={styles.unknownDot} /> : null}
      <View
        style={[
          styles.bar,
          { height },
          bar.state === 'empty' ? styles.barEmpty : bar.state === 'partial' ? styles.barPartial : null,
          dim ? styles.barDim : null,
          active && bar.state === 'empty' ? styles.barActiveEmpty : null,
        ]}
      />
    </>
  );
};

const LegendKey = ({ mark, label, styles }: { mark: ReactNode; label: string; styles: Styles }) => (
  <View style={styles.key}>
    {mark}
    <Text style={styles.small}>{label}</Text>
  </View>
);

const createStyles = (theme: Theme) =>
  StyleSheet.create({
    box: { gap: 12, padding: 12, borderRadius: mealRadius.control, backgroundColor: theme.colors.surfaceAlt },
    small: { fontSize: mealFont.caption, lineHeight: 17, color: theme.colors.textMuted },
    chart: { gap: 6 },
    plot: {
      height: PLOT_HEIGHT,
      flexDirection: 'row',
      alignItems: 'flex-end',
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: theme.colors.border,
    },
    barSlot: { flex: 1, height: '100%', justifyContent: 'flex-end', alignItems: 'center', gap: 2 },
    bar: { width: '72%', maxWidth: 28, borderTopLeftRadius: 2, borderTopRightRadius: 2, backgroundColor: theme.colors.primary },
    barPartial: { backgroundColor: `${theme.colors.primary}55` },
    barEmpty: { backgroundColor: theme.colors.border },
    barActiveEmpty: { backgroundColor: theme.colors.textMuted },
    barDim: { opacity: 0.4 },
    unknownDot: { width: 4, height: 4, borderRadius: 2, backgroundColor: theme.colors.textMuted },
    reference: { position: 'absolute', left: 0, right: 0, height: 1, backgroundColor: theme.colors.text, opacity: 0.45 },
    axis: { flexDirection: 'row', justifyContent: 'space-between' },
    caption: { fontSize: mealFont.footnote, lineHeight: 19, fontWeight: '600', color: theme.colors.text },
    legend: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 12, rowGap: 2 },
    key: { flexDirection: 'row', alignItems: 'center', gap: 5 },
    keyLine: { width: 12, height: 1, backgroundColor: theme.colors.text, opacity: 0.45 },
    keyBox: { width: 9, height: 9, borderRadius: 2 },
    foods: { gap: 4 },
    foodsTitle: { fontSize: mealFont.footnote, fontWeight: '700', color: theme.colors.text },
    foodRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    foodName: { flex: 1, fontSize: mealFont.callout, lineHeight: 20, color: theme.colors.text },
    foodMeta: { fontSize: mealFont.caption, color: theme.colors.textMuted, fontVariant: ['tabular-nums'] },
  });
