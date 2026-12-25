import { useMemo, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import type {
  MealStatsNutrientKeyType,
  MealStatsNutrientRowType,
  MealStatsNutrientsResultType,
} from '@repo/api-contract';
import {
  MEAL_DIET_JUDGE_NOTE,
  MEAL_DIET_NO_NUTRIENT_NOTE,
  MEAL_DIET_NO_SUMMARY,
  MEAL_DIET_TENTATIVE_NOTE,
  MEAL_STATS_GROUP_NOTE,
  MEAL_STATS_RATIO_NOTE,
  SegmentedControl,
  comparesPreviousPeriod,
  focusStory,
  mealDietMetaText,
  mealDietVerdictLabel,
  mealPeriodComparison,
  mealStatsGroupSummary,
  mealStatsNutrientGroups,
  mealStatsNutrientView,
  mealStatsStoryStatus,
  storyLeadFor,
  useMealStatsNutrients,
  useMealStories,
  useTheme,
  type MealStatsNutrientGroup,
  type Theme,
} from '@repo/shared';
import { mealDateTitle, mealExtrasProgressText, toLocalDateKey } from '@repo/utils';
import { Note, StateBlock } from '~/components/common/Cards';
import { hapticSelection } from '~/lib/haptics';
import { MealNutrientFlowDetail } from './MealNutrientFlow';
import { MealNutrientLine, MealStatsNutrientBarView, MealVerdictBadge } from './MealNutrientLine';
import { MEAL_DIET_COLOR } from './mealNutrientTone';
import { MealStoryTextLink } from './MealStoryLink';
import { MEAL_STATS_RANGES, useMealStatsRange, type MealStatsRangeKey } from './mealStatsRange';
import { MealSection, MealSectionTitle } from './mealUi';
import { mealFont, mealRadius } from './mealTokens';

// 한눈에 — 영양소 스물한 줄을 읽기 전에 "그래서 내 식단이 어떤가"를 먼저. 한 줄 결론, 다섯 축(짠맛·기름·채소과일·칼슘·단백질)의
// 판정과 두 근거(영양으로 본 것 · 먹은 것으로 본 것), 먼저 해볼 것 하나. 판정은 서버가 먹은 양 대비로 낸다.
//
// 웹은 '한눈에'(표)와 '영양소 자세히'(같은 축으로 묶은 줄)를 두 카드로 두고 표의 줄을 누르면 아래 카드로 옮겨 간다. 휴대폰에서는
// 그 사이가 멀어, 축의 줄을 누르면 **그 자리에서** 영양소가 펼쳐지게 한 카드로 합쳤다. 축에 들지 않는 비타민·무기질과
// 열량·탄수화물은 맨 아래 접어 둔다. 글자·묶음·값 문구는 웹과 같은 것(@repo/shared meal/diet.ts).
// 영양소 줄을 누르면 그 아래에 흐름과 많이 준 음식이 펼쳐진다(MealNutrientFlow). 직전 같은 길이 기간과 뚜렷하게 달라진 줄에는
// 한 줄을 덧붙인다(1주는 견주지 않는다 — @repo/shared meal/nutrientChange.ts).
export const MealDietGlance = ({
  rangeKey,
  onChangeRange,
  onOpenExtras,
}: {
  rangeKey: MealStatsRangeKey;
  onChangeRange: (key: MealStatsRangeKey) => void;
  /** '기록상 부족' 안내의 '지난 기록에 한꺼번에 답하기' — 같은 화면 아래 영양소 점검의 답하기를 펼친다. 없으면 두지 않는다. */
  onOpenExtras?: () => void;
}) => {
  const theme = useTheme();
  const styles = useMemo(() => createStyles(theme), [theme]);
  const today = toLocalDateKey(new Date());
  const { label, days, from, to, previous } = useMealStatsRange(rangeKey);
  const { data, isLoading, isFetching, isPlaceholderData, refetch } = useMealStatsNutrients(from, to);
  const compares = comparesPreviousPeriod(days);
  const before = useMealStatsNutrients(previous.from, previous.to, compares);
  // 기간을 바꾸는 동안 남아 있는 앞 기간 값끼리 견주지 않게 — 둘 다 새로 받은 뒤에만.
  const comparable = compares && !isPlaceholderData && !before.isPlaceholderData;

  return (
    <MealSection>
      <MealSectionTitle
        title="한눈에"
        sub={`${mealDateTitle(from, today, { weekday: false })} ~ ${mealDateTitle(to, today, { weekday: false })}`}
      />
      <SegmentedControl
        value={rangeKey}
        onChange={onChangeRange}
        options={MEAL_STATS_RANGES.map((r) => ({ value: r.value, label: r.label }))}
      />
      {isLoading ? (
        <StateBlock kind="loading" />
      ) : !data ? (
        <StateBlock
          kind="error"
          message="요약을 불러오지 못했어요."
          onRetry={() => void refetch()}
          retrying={isFetching}
        />
      ) : (
        // 기간을 바꾸는 동안은 앞 기간 값이 남아 있다 — 흐리게 둬 새 기간 값으로 읽히지 않게 한다.
        <View style={isPlaceholderData ? styles.dim : undefined}>
          <GlanceBody
            data={data}
            previous={comparable ? before.data : undefined}
            rangeLabel={label}
            onOpenExtras={onOpenExtras}
            styles={styles}
          />
        </View>
      )}
    </MealSection>
  );
};

type Styles = ReturnType<typeof createStyles>;

const GlanceBody = ({
  data,
  previous,
  rangeLabel,
  onOpenExtras,
  styles,
}: {
  data: MealStatsNutrientsResultType;
  /** 직전 같은 길이 기간 — 견주지 않거나 아직이면 undefined. */
  previous: MealStatsNutrientsResultType | undefined;
  rangeLabel: string;
  onOpenExtras?: () => void;
  styles: Styles;
}) => {
  const theme = useTheme();
  // 펼친 묶음(축 key · 'others' · 'energy')과 흐름을 펼친 영양소 — 기간을 바꿔도 보던 것은 펼친 채 둔다.
  const [openKeys, setOpenKeys] = useState<ReadonlySet<string>>(() => new Set());
  const [openNutrient, setOpenNutrient] = useState<MealStatsNutrientKeyType | null>(null);
  const stories = useMealStories();
  const { summary } = data;

  if (summary.counts.meals === 0) return <StateBlock kind="empty" message="이 기간에는 기록이 없어요." />;
  // 기록이 모자라 판정하지 않은 기간 — 축을 모두 '판단 보류'로 늘어놓지 않고 까닭만 말한다.
  if (data.status !== 'ok' || summary.headline === null) {
    return (
      <View style={styles.body}>
        <Text style={styles.small}>{mealDietMetaText(data)}</Text>
        <Note tone="muted">{data.insufficientReason ?? MEAL_DIET_NO_SUMMARY}</Note>
      </View>
    );
  }

  const groups = mealStatsNutrientGroups(data, true);
  const { changes, note: compareNote } = mealPeriodComparison(data, previous, rangeLabel);
  const story = focusStory(stories.data?.items ?? [], summary.focus);
  const toggle = (key: string) => {
    hapticSelection();
    setOpenKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };
  const groupRow = (group: MealStatsNutrientGroup) => (
    <GroupRow
      key={group.key}
      group={group}
      open={openKeys.has(group.key)}
      onToggle={() => toggle(group.key)}
      renderRow={(row) => (
        <NutrientRow
          key={row.key}
          row={row}
          data={data}
          change={changes.get(row.key) ?? null}
          open={openNutrient === row.key}
          onToggle={() => {
            hapticSelection();
            setOpenNutrient((prev) => (prev === row.key ? null : row.key));
          }}
          styles={styles}
        />
      )}
      styles={styles}
    />
  );

  return (
    <View style={styles.body}>
      <View style={styles.head}>
        <Text style={styles.small}>{mealDietMetaText(data)}</Text>
        <Text style={styles.headline}>{summary.headline}</Text>
      </View>
      <View>{groups.filter((g) => g.axis).map(groupRow)}</View>
      {summary.focus ? (
        <View style={styles.focus}>
          <Text style={styles.focusTitle}>먼저 하나만</Text>
          <Text style={styles.focusText}>{summary.focus.text}</Text>
          {story ? (
            <MealStoryTextLink
              story={story}
              lead={`${storyLeadFor(summary.focus.direction === 'reduce' ? 'high' : 'low') ?? '이야기 보기'} — ${story.title}`}
            />
          ) : null}
        </View>
      ) : null}
      {/* 단정하지 않은 모자람 — 왜 그런지와, 무엇을 하면 분명해지는지. 지난 기록은 아래 영양소 점검에서 한꺼번에 답한다. */}
      {summary.axes.some((axis) => axis.tentative) ? (
        <View style={styles.tentative}>
          <Text style={styles.small}>
            <Text style={styles.strong}>기록상 부족</Text> {MEAL_DIET_TENTATIVE_NOTE}{' '}
            {mealExtrasProgressText(data.extrasKnownDays, data.analyzedDays)}
          </Text>
          {onOpenExtras ? (
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                hapticSelection();
                onOpenExtras();
              }}
              hitSlop={8}
              style={({ pressed }) => [styles.extrasLink, { opacity: pressed ? 0.6 : 1 }]}
            >
              <Text style={styles.extrasLinkText}>지난 기록에 한꺼번에 답하기</Text>
              <MaterialCommunityIcons name="chevron-down" size={15} color={theme.colors.primary} />
            </Pressable>
          ) : null}
        </View>
      ) : null}
      {summary.lowByAmount.length > 0 ? (
        <Text style={styles.small}>
          <Text style={styles.strong}>양이 적어 함께 낮은 것</Text> {summary.lowByAmount.join('·')} — 끼니가 늘면 따라와요.
        </Text>
      ) : null}
      <Text style={styles.small}>{MEAL_DIET_JUDGE_NOTE}</Text>
      <View>{groups.filter((g) => !g.axis).map(groupRow)}</View>
      {compareNote ? <Text style={styles.small}>{compareNote}</Text> : null}
    </View>
  );
};

// 묶음 하나 — 축이면 판정과 두 근거를, 축 밖이면 요약 한 줄을 보인다. 누르면 그 아래로 영양소 줄이 펼쳐진다.
const GroupRow = ({
  group,
  open,
  onToggle,
  renderRow,
  styles,
}: {
  group: MealStatsNutrientGroup;
  open: boolean;
  onToggle: () => void;
  renderRow: (row: MealStatsNutrientRowType) => ReactNode;
  styles: Styles;
}) => {
  const theme = useTheme();
  const { axis } = group;
  const verdict = axis ? mealDietVerdictLabel(axis) : null;
  const note = axis ? (axis.nutrientNote ?? MEAL_DIET_NO_NUTRIENT_NOTE) : null;
  const food = axis?.foodNote ? `먹은 것 — ${axis.foodNote}` : null;
  const summary = axis ? null : mealStatsGroupSummary(group, true);
  return (
    <View style={styles.group}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={[verdict ? `${group.label} ${verdict}` : group.label, note, food, summary].filter(Boolean).join(', ')}
        accessibilityHint="영양소를 펼치거나 접습니다"
        accessibilityState={{ expanded: open }}
        onPress={onToggle}
        style={({ pressed }) => [styles.groupHead, pressed ? styles.pressed : null]}
      >
        <View style={styles.groupTitleRow}>
          <Text style={styles.groupTitle}>{group.label}</Text>
          {axis && verdict ? (
            <MealVerdictBadge label={verdict} color={MEAL_DIET_COLOR[axis.verdict]} dashed={axis.tentative} />
          ) : null}
          {summary ? (
            <Text style={styles.groupSummary} numberOfLines={1}>
              {summary}
            </Text>
          ) : (
            <View style={styles.spacer} />
          )}
          <MaterialCommunityIcons name={open ? 'chevron-up' : 'chevron-down'} size={20} color={theme.colors.textMuted} />
        </View>
        {note ? <Text style={styles.note}>{note}</Text> : null}
        {food ? <Text style={styles.food}>{food}</Text> : null}
      </Pressable>
      {open ? (
        <View style={styles.rows}>
          {/* 묶음의 판정(먹은 양 대비)과 줄의 판정(하루 양)은 기준이 달라 어긋나 보일 수 있다 — 줄 앞에서 밝힌다. */}
          {axis && group.rows.some((r) => r.status !== null) ? (
            <Text style={styles.small}>아래 영양소는 하루에 먹은 양으로 판정해서 위 판정과 다를 수 있어요.</Text>
          ) : null}
          {group.rows.map(renderRow)}
          {MEAL_STATS_GROUP_NOTE[group.key] ? <Text style={styles.small}>{MEAL_STATS_GROUP_NOTE[group.key]}</Text> : null}
          {group.rows.some((r) => r.reference === null) ? <Text style={styles.small}>{MEAL_STATS_RATIO_NOTE}</Text> : null}
        </View>
      ) : null}
    </View>
  );
};

const NutrientRow = ({
  row,
  data,
  change,
  open,
  onToggle,
  styles,
}: {
  row: MealStatsNutrientRowType;
  data: MealStatsNutrientsResultType;
  /** 직전 기간과 뚜렷하게 달라졌으면 한 줄. */
  change: string | null;
  open: boolean;
  onToggle: () => void;
  styles: Styles;
}) => {
  const theme = useTheme();
  const view = mealStatsNutrientView(row, true);
  return (
    <View style={[styles.row, row.parent !== null ? styles.rowSub : null]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={[view.statusLabel ? `${row.label} ${view.statusLabel}` : row.label, view.value, view.note, view.meta, change]
          .filter(Boolean)
          .join(', ')}
        accessibilityHint="흐름과 많이 준 음식을 펼치거나 접습니다"
        accessibilityState={{ expanded: open }}
        onPress={onToggle}
        hitSlop={4}
        style={({ pressed }) => [styles.rowHead, pressed ? styles.pressed : null]}
      >
        <View style={styles.rowMain}>
          <MealNutrientLine
            label={row.label}
            status={view.status}
            statusLabel={view.statusLabel}
            value={view.value}
            sub={row.parent !== null}
          />
          <MealStatsNutrientBarView bar={view.bar} status={view.status} />
          {view.note ? <Text style={styles.small}>{view.note}</Text> : null}
          {view.meta ? <Text style={styles.small}>{view.meta}</Text> : null}
          {change ? <Text style={styles.change}>{change}</Text> : null}
        </View>
        <MaterialCommunityIcons name={open ? 'chevron-up' : 'chevron-down'} size={18} color={theme.colors.textMuted} />
      </Pressable>
      {open ? <MealNutrientFlowDetail row={row} days={data} storyStatus={mealStatsStoryStatus(data, row)} /> : null}
    </View>
  );
};

const createStyles = (theme: Theme) =>
  StyleSheet.create({
    body: { gap: 12 },
    dim: { opacity: 0.5 },
    pressed: { opacity: 0.6 },
    spacer: { flex: 1 },
    head: { gap: 4 },
    small: { fontSize: mealFont.caption, lineHeight: 17, color: theme.colors.textMuted },
    strong: { fontWeight: '700', color: theme.colors.text },
    tentative: { gap: 4 },
    extrasLink: { flexDirection: 'row', alignItems: 'center', gap: 2, alignSelf: 'flex-start', minHeight: 28 },
    extrasLinkText: { fontSize: mealFont.footnote, fontWeight: '600', color: theme.colors.primary },
    headline: { fontSize: mealFont.headline, lineHeight: 24, fontWeight: '700', color: theme.colors.text },
    group: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.colors.border },
    groupHead: { paddingVertical: 11, gap: 3, minHeight: 44, justifyContent: 'center' },
    groupTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    groupTitle: { fontSize: mealFont.body, fontWeight: '700', color: theme.colors.text },
    groupSummary: { flex: 1, textAlign: 'right', fontSize: mealFont.caption, color: theme.colors.textMuted },
    note: { fontSize: mealFont.footnote, lineHeight: 19, color: theme.colors.text },
    food: { fontSize: mealFont.footnote, lineHeight: 19, color: theme.colors.textMuted },
    rows: {
      gap: 12,
      marginBottom: 12,
      padding: 12,
      borderRadius: mealRadius.control,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: theme.colors.border,
    },
    row: { gap: 8 },
    rowHead: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    rowMain: { flex: 1, gap: 5 },
    change: { fontSize: mealFont.caption, lineHeight: 17, fontWeight: '600', color: theme.colors.text },
    rowSub: { paddingLeft: 12 },
    focus: {
      gap: 3,
      paddingHorizontal: 12,
      paddingVertical: 10,
      borderRadius: mealRadius.control,
      backgroundColor: theme.colors.surfaceAlt,
    },
    focusTitle: { fontSize: mealFont.footnote, fontWeight: '700', color: theme.colors.primary },
    focusText: { fontSize: mealFont.callout, lineHeight: 20, color: theme.colors.text },
  });
