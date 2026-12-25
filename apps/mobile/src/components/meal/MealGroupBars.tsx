import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import type {
  MealGroupNutritionType,
  MealMacroCompositionType,
  MealStatsNutrientsResultType,
  MealStatsNutritionResultType,
  MealStatsResultType,
} from '@repo/api-contract';
import {
  MEAL_BAR_METRICS,
  MEAL_MACRO_PARTS,
  SegmentedControl,
  flaggedNutrients,
  mealBarJudgment,
  mealBarRows,
  mealGroupBasisText,
  mealGroupCountText,
  mealGroupLinks,
  mealGroupMacroRows,
  mealShareText,
  useTheme,
  type MealBarMetric,
  type Theme,
} from '@repo/shared';
import { MEAL_NUTRIENT_STATUS_LABEL, type MealNutrientDisplayKey } from '@repo/utils';
import { hapticSelection } from '~/lib/haptics';
import { MealVerdictBadge } from './MealNutrientLine';
import { MEAL_NUTRIENT_COLOR } from './mealNutrientTone';
import { MealSection, MealSectionTitle } from './mealUi';
import { mealFont, mealRadius } from './mealTokens';

// 무엇을 먹었나(앱) — 조리 형태·주재료·요리 계통을 한 카드에서 바꿔 보고, 막대의 기준(끼니 수·열량·나트륨)을 고른다. 막대를
// 누르면 바로 아래에 그 묶음이 채운 영양이 펼쳐진다(웹은 옆에 뜨는 카드). 차례·문턱·글은 웹과 같은 @repo/shared
// meal/groupBars.ts.

const DIMENSIONS = [
  { value: 'dish', label: '조리 형태' },
  { value: 'ingredient', label: '주재료' },
  { value: 'cuisine', label: '요리 계통' },
] as const;
type Dimension = (typeof DIMENSIONS)[number]['value'];

const COUNTS = { dish: 'byDishType', ingredient: 'byMainIngredient', cuisine: 'byCuisine' } as const;

// 열량 구성의 세 색 — 웹 mealTheme.css 와 같은 파랑·자홍·보라(판정의 초록·빨강·주황과 겹치지 않고 색각 이상에서도 갈린다).
const MACRO_COLOR = {
  light: { carb: '#2a78d6', protein: '#e87ba4', fat: '#6250d6' },
  dark: { carb: '#3987e5', protein: '#d55181', fat: '#9085e9' },
} as const;

const fmt = (n: number): string => Math.round(n).toLocaleString('ko-KR');

export const MealGroupBars = ({
  stats,
  nutrition,
  nutritionLoading,
  nutrients,
  nutrientsLoading,
  periodLabel,
}: {
  stats: MealStatsResultType;
  /** 묶음별 영양 몫 — 오기 전이거나 앞 기간 값이면 undefined. */
  nutrition: MealStatsNutritionResultType | undefined;
  nutritionLoading: boolean;
  /** 이 기간 영양소별 하루 평균(한눈에와 같은 조회). */
  nutrients: MealStatsNutrientsResultType | undefined;
  nutrientsLoading: boolean;
  /** '최근 1달' */
  periodLabel: string;
}) => {
  const theme = useTheme();
  const styles = useMemo(() => createStyles(theme), [theme]);
  const [dimension, setDimension] = useState<Dimension>('dish');
  const [metric, setMetric] = useState<MealBarMetric>('count');
  const [openKey, setOpenKey] = useState<string | null>(null);
  const flags = useMemo(() => flaggedNutrients(nutrients?.status, nutrients?.rows), [nutrients]);

  const field = COUNTS[dimension];
  const groups = nutrition?.[field];
  const byKey = new Map((groups ?? []).map((g) => [g.key, g]));
  const { rows, max } = mealBarRows(metric, stats[field], groups);
  const waiting = metric !== 'count' && groups === undefined;

  return (
    <MealSection>
      <MealSectionTitle title="무엇을 먹었나" sub={periodLabel} />
      <View style={styles.controls}>
        <SegmentedControl
          value={dimension}
          onChange={(next) => {
            hapticSelection();
            setDimension(next);
            setOpenKey(null);
          }}
          options={DIMENSIONS.map((d) => ({ value: d.value, label: d.label }))}
        />
        <SegmentedControl
          value={metric}
          onChange={(next) => {
            hapticSelection();
            setMetric(next);
          }}
          options={MEAL_BAR_METRICS.map((m) => ({ value: m.key, label: m.label }))}
        />
      </View>
      <BarSummary metric={metric} data={nutrients} loading={nutrientsLoading} styles={styles} />
      {waiting ? (
        <Text style={styles.small}>{nutritionLoading ? '불러오는 중…' : '영양 몫을 불러오지 못했어요.'}</Text>
      ) : rows.length === 0 ? (
        <Text style={styles.small}>표시할 자료가 없어요.</Text>
      ) : (
        <View>
          {rows.map((r) => {
            const open = openKey === r.key;
            return (
              <View key={r.key}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`${r.label} ${metric === 'count' ? `${r.text}끼` : r.text}`}
                  accessibilityHint="이 묶음이 채운 영양을 펼치거나 접습니다"
                  accessibilityState={{ expanded: open }}
                  onPress={() => {
                    hapticSelection();
                    setOpenKey(open ? null : r.key);
                  }}
                  style={({ pressed }) => [styles.barRow, pressed ? styles.pressed : null]}
                >
                  <Text style={[styles.barLabel, open ? styles.strong : null]} numberOfLines={1}>
                    {r.label}
                  </Text>
                  <View style={styles.track}>
                    <View style={[styles.fill, { width: `${Math.max(2, (r.value / max) * 100)}%` }]} />
                  </View>
                  <Text style={styles.barValue}>{r.text}</Text>
                  <MaterialCommunityIcons
                    name={open ? 'chevron-up' : 'chevron-down'}
                    size={18}
                    color={theme.colors.textMuted}
                  />
                </Pressable>
                {open ? (
                  <GroupCard
                    group={byKey.get(r.key)}
                    loading={nutritionLoading}
                    flags={flags}
                    average={nutrition?.composition ?? null}
                    styles={styles}
                  />
                ) : null}
              </View>
            );
          })}
        </View>
      )}
    </MealSection>
  );
};

type Styles = ReturnType<typeof createStyles>;

// 막대 위 한 줄 — 열량·나트륨 막대는 '어디서 왔나'(다 더하면 100%)라 많은지 적은지는 하루 평균이 말한다.
const BarSummary = ({
  metric,
  data,
  loading,
  styles,
}: {
  metric: MealBarMetric;
  data: MealStatsNutrientsResultType | undefined;
  loading: boolean;
  styles: Styles;
}) => {
  if (metric === 'count') return <Text style={styles.small}>주식으로 먹은 횟수예요. 막대를 누르면 그 묶음이 채운 영양이 보여요.</Text>;
  const judgment = mealBarJudgment(metric, data);
  return (
    <View style={styles.summary}>
      {judgment ? (
        <View style={styles.summaryRow}>
          <Text style={styles.summaryText}>
            {judgment.lead} <Text style={styles.strong}>{judgment.amount}</Text> — {judgment.versus}
          </Text>
          {judgment.high ? (
            <MealVerdictBadge label={MEAL_NUTRIENT_STATUS_LABEL.high} color={MEAL_NUTRIENT_COLOR.high} />
          ) : null}
        </View>
      ) : (
        <Text style={styles.summaryText}>
          {loading
            ? '하루 평균을 불러오는 중…'
            : data
              ? '두 끼 이상 기록한 날이 없어 하루 평균은 내지 못했어요.'
              : '하루 평균을 불러오지 못했어요.'}
        </Text>
      )}
      <Text style={styles.small}>
        막대는 이 기간 먹은 {metric === 'kcal' ? '열량' : '나트륨'}이 어디서 왔는지예요(반찬 포함, 다 더하면 100%).
      </Text>
    </View>
  );
};

const GroupCard = ({
  group,
  loading,
  flags,
  average,
  styles,
}: {
  group: MealGroupNutritionType | undefined;
  loading: boolean;
  flags: ReadonlyMap<string, MealNutrientDisplayKey>;
  average: MealMacroCompositionType | null;
  styles: Styles;
}) => {
  if (!group) {
    return (
      <View style={styles.card}>
        <Text style={styles.small}>{loading ? '영양 몫을 불러오는 중…' : '이 묶음의 영양 정보가 없어요.'}</Text>
      </View>
    );
  }
  const kcal = group.nutrients.find((n) => n.key === 'kcal');
  return (
    <View style={styles.card}>
      <View style={styles.cardBlock}>
        <Text style={styles.note}>
          {mealGroupCountText(group)}
          {kcal ? (
            <>
              {' · '}열량 <Text style={styles.strong}>{fmt(kcal.amount)}kcal</Text>
              {group.kcalPerItem !== null ? `(한 번 평균 ${fmt(group.kcalPerItem)}kcal)` : ''}
            </>
          ) : (
            ' · 열량을 아는 기록이 없어요.'
          )}
        </Text>
        {group.foods.length > 0 ? (
          <Text style={styles.small}>{group.foods.map((f) => `${f.name} ${f.count}끼`).join(' · ')}</Text>
        ) : null}
      </View>
      <Composition group={group.composition} average={average} styles={styles} />
      <View style={styles.cardBlock}>
        <Text style={styles.cardTitle}>이 기간 내가 먹은 것 중 이 묶음 몫</Text>
        {mealGroupMacroRows(group).map((r) => (
          <View key={r.key} style={styles.macroRow}>
            <Text style={[styles.macroName, r.over ? styles.strong : null]}>{r.label}</Text>
            <View style={styles.macroTrack}>
              <View style={[styles.macroFill, r.over ? styles.fillStrong : null, { width: `${Math.min(100, (r.share ?? 0) * 100)}%` }]} />
            </View>
            <Text style={[styles.macroValue, r.over ? styles.strong : null]}>
              {r.share !== null ? mealShareText(r.share) : '모름'}
            </Text>
          </View>
        ))}
      </View>
      {group.highlights.length > 0 ? (
        <Text style={styles.note}>
          <Text style={styles.strong}>많이 채운 비타민·무기질</Text>{' '}
          {group.highlights.map((h) => `${h.label} ${mealShareText(h.share)}`).join(' · ')}
        </Text>
      ) : null}
      {mealGroupLinks(group, flags).map((l) => (
        <Text key={l.key} style={styles.note}>
          <Text style={[styles.strong, { color: MEAL_NUTRIENT_COLOR[l.status] }]}>
            {l.label} {MEAL_NUTRIENT_STATUS_LABEL[l.status]}
          </Text>
          (이 기간) — 이 묶음이 {mealShareText(l.share)}를 채웠어요.
        </Text>
      ))}
      <Text style={styles.small}>{mealGroupBasisText(group)}</Text>
    </View>
  );
};

// 열량 구성 — 이 묶음의 열량이 탄수화물·단백질·지방에서 얼마나 왔나를 내 평균과 위아래로 견준다. 색만으로 읽지 않게 숫자를 함께 둔다.
const Composition = ({
  group,
  average,
  styles,
}: {
  group: MealMacroCompositionType | null;
  average: MealMacroCompositionType | null;
  styles: Styles;
}) => {
  const theme = useTheme();
  const colors = MACRO_COLOR[theme.mode];
  const row = (label: string, c: MealMacroCompositionType) => (
    <View
      accessible
      accessibilityLabel={`${label} 열량 구성, ${MEAL_MACRO_PARTS.map((p) => `${p.label} ${mealShareText(c[p.key])}`).join(', ')}`}
      style={styles.compRow}
    >
      <Text style={styles.compLabel}>{label}</Text>
      <View style={styles.compBar}>
        {MEAL_MACRO_PARTS.map((p) =>
          c[p.key] > 0 ? <View key={p.key} style={{ flexGrow: c[p.key], minWidth: 2, backgroundColor: colors[p.key] }} /> : null,
        )}
      </View>
      <Text style={styles.compNums}>
        {MEAL_MACRO_PARTS.map((p) => `${p.short} ${mealShareText(c[p.key])}`).join(' · ')}
      </Text>
    </View>
  );
  return (
    <View style={styles.cardBlock}>
      <View style={styles.compHead}>
        <Text style={styles.cardTitle}>열량 구성{group ? ` · 기록 ${group.count}개` : ''}</Text>
        {group ? (
          <View style={styles.compKeys}>
            {MEAL_MACRO_PARTS.map((p) => (
              <View key={p.key} style={styles.compKey}>
                <View style={[styles.compKeyBox, { backgroundColor: colors[p.key] }]} />
                <Text style={styles.small}>{p.label}</Text>
              </View>
            ))}
          </View>
        ) : null}
      </View>
      {group ? (
        <>
          {row('이 묶음', group)}
          {average ? row('내 평균', average) : null}
        </>
      ) : (
        <Text style={styles.small}>탄수화물·지방을 아는 기록이 없어 열량 구성을 못 냈어요.</Text>
      )}
    </View>
  );
};

const createStyles = (theme: Theme) =>
  StyleSheet.create({
    controls: { gap: 8 },
    pressed: { opacity: 0.6 },
    strong: { fontWeight: '700', color: theme.colors.text },
    small: { fontSize: mealFont.caption, lineHeight: 17, color: theme.colors.textMuted },
    summary: { gap: 3 },
    summaryRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6 },
    summaryText: { flexShrink: 1, fontSize: mealFont.callout, lineHeight: 20, color: theme.colors.text },
    barRow: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 40 },
    barLabel: { width: 84, fontSize: mealFont.footnote, color: theme.colors.text },
    track: { flex: 1, height: 8, borderRadius: 4, overflow: 'hidden', backgroundColor: theme.colors.surfaceAlt },
    fill: { height: 8, borderRadius: 4, backgroundColor: theme.colors.primary },
    barValue: {
      minWidth: 34,
      textAlign: 'right',
      fontSize: mealFont.caption,
      color: theme.colors.textMuted,
      fontVariant: ['tabular-nums'],
    },
    card: {
      gap: 12,
      marginBottom: 10,
      padding: 12,
      borderRadius: mealRadius.control,
      backgroundColor: theme.colors.surfaceAlt,
    },
    cardBlock: { gap: 6 },
    cardTitle: { fontSize: mealFont.caption, fontWeight: '700', color: theme.colors.text },
    note: { fontSize: mealFont.footnote, lineHeight: 19, color: theme.colors.text },
    macroRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    macroName: { width: 60, fontSize: mealFont.caption, color: theme.colors.textMuted },
    macroTrack: { flex: 1, height: 6, borderRadius: 3, overflow: 'hidden', backgroundColor: theme.colors.border },
    macroFill: { height: 6, borderRadius: 3, backgroundColor: theme.colors.textMuted },
    fillStrong: { backgroundColor: theme.colors.text },
    macroValue: {
      minWidth: 34,
      textAlign: 'right',
      fontSize: mealFont.caption,
      color: theme.colors.textMuted,
      fontVariant: ['tabular-nums'],
    },
    compHead: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 10, rowGap: 2 },
    compKeys: { flexDirection: 'row', gap: 8 },
    compKey: { flexDirection: 'row', alignItems: 'center', gap: 4 },
    compKeyBox: { width: 8, height: 8, borderRadius: 2 },
    compRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    compLabel: { width: 44, fontSize: mealFont.caption, color: theme.colors.textMuted },
    compBar: { flex: 1, flexDirection: 'row', height: 10, gap: 1, borderRadius: 3, overflow: 'hidden' },
    compNums: { fontSize: mealFont.caption, color: theme.colors.text, fontVariant: ['tabular-nums'] },
  });
