import { useMemo } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import type { FrequentMealItemType, MealEntryType, MealSkipSlotType, MealSlotType } from '@repo/api-contract';
import {
  mealTodayEnergy,
  mealTodayTiles,
  useFrequentMealItems,
  useMealEntries,
  useMealNutrition,
  useMealSkips,
  useMealStatsNutrients,
  useTheme,
  type MealTodayTile,
  type Theme,
} from '@repo/shared';
import { MEAL_SLOT_LABEL, guessMealSlot, toLocalDateKey } from '@repo/utils';
import { MealHomeStoryCard } from './MealStoryLink';
import { useMealStatsRange } from './mealStatsRange';
import { Chip, MealScalePressable, MealSection, MealSectionTitle } from './mealUi';
import { mealFont, mealRadius } from './mealTokens';

// 오늘 먹은 것(앱) — 웹 식단 홈의 '오늘'을 앱에 맞게 줄인 것. 끼니 칸 넷(아침·점심·저녁·간식)과 오늘 열량을 앱 홈의 '오늘의
// 식단' 카드와 식단 기록 탭 맨 위에서 같이 쓴다. 기록 탭에는 지금 끼니에 자주 먹은 음식(누르면 바로 기록)과 건강식단 한 줄을
// 더한다. 셈은 웹과 같은 @repo/shared meal/today.ts.

const fmt = (n: number): string => Math.round(n).toLocaleString('ko-KR');

const useTodayStyles = () => {
  const theme = useTheme();
  return useMemo(() => createStyles(theme), [theme]);
};
type Styles = ReturnType<typeof createStyles>;

/** 오늘 끼니 칸과 열량 — 채운 칸은 그 기록을, 빈 칸은 그 끼니의 새 기록을 연다. */
export const MealTodaySlots = ({
  entries,
  skips,
  requirement,
}: {
  entries: readonly MealEntryType[];
  skips: readonly MealSkipSlotType[];
  /** 하루 필요 열량 — 아직 모르면 null. */
  requirement: number | null;
}) => {
  const styles = useTodayStyles();
  const router = useRouter();
  const tiles = mealTodayTiles(entries, skips);
  const { kcal, percent } = mealTodayEnergy(entries, requirement);
  return (
    <View style={styles.wrap}>
      <View style={styles.tiles}>
        {tiles.map((tile) => (
          <SlotTile
            key={tile.slot}
            tile={tile}
            onPress={() =>
              router.push((tile.entry ? `/meal/${tile.entry.id}` : `/meal/new?slot=${tile.slot}`) as never)
            }
            styles={styles}
          />
        ))}
      </View>
      <View
        accessible
        accessibilityLabel={`오늘 ${fmt(kcal ?? 0)}kcal${requirement ? `, 하루 필요 열량 ${fmt(requirement)}kcal${percent !== null ? `의 ${percent}%` : ''}` : ''}`}
        style={styles.energy}
      >
        <View style={styles.energyRow}>
          <Text style={styles.energyText}>
            <Text style={styles.energyValue}>{fmt(kcal ?? 0)}</Text>
            {requirement ? ` / ${fmt(requirement)}kcal` : 'kcal'}
          </Text>
          {percent !== null ? <Text style={styles.energyText}>하루 필요 열량의 {percent}%</Text> : null}
        </View>
        <View style={styles.track}>
          <View style={[styles.fill, { width: `${Math.min(100, percent ?? 0)}%` }]} />
        </View>
      </View>
    </View>
  );
};

const SlotTile = ({ tile, onPress, styles }: { tile: MealTodayTile; onPress: () => void; styles: Styles }) => {
  const theme = useTheme();
  const { slot, entry, foods, kcal, skipped } = tile;
  const label = MEAL_SLOT_LABEL[slot];
  const amount = kcal !== null ? `${fmt(kcal)}kcal` : '열량 모름';
  return (
    <MealScalePressable
      accessibilityRole="button"
      accessibilityLabel={entry ? `${label}, ${foods}, ${amount}` : skipped ? `${label} 안 먹음` : `${label} 기록하기`}
      onPress={onPress}
      containerStyle={styles.tileWrap}
      style={[styles.tile, entry ? styles.tileFilled : styles.tileEmpty]}
    >
      <Text style={styles.tileLabel}>{label}</Text>
      {entry ? (
        <>
          <Text style={styles.tileFoods} numberOfLines={1}>
            {foods}
          </Text>
          <Text style={styles.tileKcal} numberOfLines={1}>
            {amount}
          </Text>
        </>
      ) : skipped ? (
        <Text style={styles.tileKcal}>안 먹음</Text>
      ) : (
        <MaterialCommunityIcons name="plus" size={20} color={theme.colors.primary} />
      )}
    </MealScalePressable>
  );
};

/** 식단 기록 탭 맨 위 — 오늘 칸·열량, 자주 먹은 음식, 건강식단 한 줄. */
export const MealTodayPanel = () => {
  const styles = useTodayStyles();
  const router = useRouter();
  const today = toLocalDateKey(new Date());
  const slot: MealSlotType = guessMealSlot(new Date());
  // 앱 홈의 '오늘의 식단'·분석 탭과 같은 조회들이라 대개 다시 받지 않는다.
  const entries = useMealEntries({ from: today, to: today, limit: 100, withPhotos: false });
  const skips = useMealSkips(today, today);
  const nutrition = useMealNutrition(14);
  const month = useMealStatsRange('30');
  const diet = useMealStatsNutrients(month.from, month.to);
  const frequent = useFrequentMealItems(slot);
  const quickItems = frequent.data?.items.slice(0, 10) ?? [];

  const record = (quick: FrequentMealItemType) =>
    router.push({ pathname: '/meal/new', params: { slot, quick: JSON.stringify(quick) } } as never);

  return (
    <View style={styles.panel}>
      <MealSection>
        <MealSectionTitle title="오늘 먹은 것" />
        <MealTodaySlots
          entries={entries.data?.items ?? []}
          skips={(skips.data?.skips ?? []).map((skip) => skip.slot)}
          requirement={nutrition.data?.energy.requirement ?? null}
        />
        {quickItems.length > 0 ? (
          <View style={styles.quick}>
            <Text style={styles.quickTitle}>{MEAL_SLOT_LABEL[slot]}에 자주 먹은 음식 — 누르면 바로 기록</Text>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              style={styles.quickScroll}
              contentContainerStyle={styles.quickRow}
            >
              {quickItems.map((item) => (
                <Chip
                  key={item.name}
                  icon="plus"
                  label={item.name}
                  accessibilityLabel={`${item.name} 기록하기`}
                  onPress={() => record(item)}
                />
              ))}
            </ScrollView>
          </View>
        ) : null}
      </MealSection>
      <MealHomeStoryCard analysis={nutrition.data ?? null} diet={diet.data ?? null} today={today} />
    </View>
  );
};

const createStyles = (theme: Theme) =>
  StyleSheet.create({
    panel: { gap: 10 },
    wrap: { gap: 12 },
    tiles: { flexDirection: 'row', gap: 8 },
    tileWrap: { flex: 1 },
    tile: {
      height: 74,
      alignItems: 'center',
      justifyContent: 'center',
      gap: 3,
      borderRadius: mealRadius.control,
      paddingHorizontal: 6,
      borderWidth: 1,
    },
    tileFilled: { backgroundColor: theme.colors.surfaceAlt, borderColor: theme.colors.surfaceAlt },
    tileEmpty: { borderStyle: 'dashed', borderColor: theme.colors.border },
    tileLabel: { fontSize: mealFont.caption, fontWeight: '600', color: theme.colors.textMuted },
    tileFoods: { fontSize: mealFont.footnote, fontWeight: '700', color: theme.colors.text },
    tileKcal: { fontSize: mealFont.caption, color: theme.colors.textMuted, fontVariant: ['tabular-nums'] },
    energy: { gap: 6 },
    energyRow: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 8 },
    energyText: { fontSize: mealFont.caption, color: theme.colors.textMuted, fontVariant: ['tabular-nums'] },
    energyValue: { fontSize: mealFont.headline, fontWeight: '700', color: theme.colors.text },
    track: { height: 8, borderRadius: 4, overflow: 'hidden', backgroundColor: theme.colors.surfaceAlt },
    fill: { height: 8, borderRadius: 4, backgroundColor: theme.colors.primary },
    quick: { gap: 8 },
    quickTitle: { fontSize: mealFont.caption, color: theme.colors.textMuted },
    // 칩 줄은 카드 끝까지 흘러가게 — 카드 안쪽 여백(16)을 되물린다.
    quickScroll: { marginHorizontal: -16 },
    quickRow: { gap: 8, paddingHorizontal: 16 },
  });
