import { useMemo, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useQueryClient } from '@tanstack/react-query';
import type {
  MealNutrientResultType,
  MealNutritionAdviceType,
  MealNutritionAnalysisType,
} from '@repo/api-contract';
import {
  MEAL_NUTRIENT_METER_LEGEND,
  MEAL_NUTRITION_ADVICE_FOOD_TITLE,
  MEAL_NUTRITION_ADVICE_RECOMMEND_LINK,
  MEAL_NUTRITION_ADVICE_SPARSE_NOTE,
  MEAL_NUTRITION_ADVICE_STALE_NOTE,
  MEAL_NUTRITION_ADVICE_TITLE,
  SegmentedControl,
  mealNutrientFillRows,
  mealNutritionAdviceAction,
  mealNutritionAdviceEmptyText,
  mealNutritionAdviceFoldLabel,
  mealNutritionAdviceReasonsLabel,
  mealNutritionAdviceSupplementLabel,
  mealDraftInitFromEntry,
  mealEntryQuery,
  mealNutritionGroupNames,
  mealNutritionGroups,
  useCreateMealNutritionAdvice,
  useLatestMealNutritionAdvice,
  useMealDraftStore,
  useMealNutrition,
  useTheme,
  type MealNutritionGroup,
  type Theme,
} from '@repo/shared';
import {
  MEAL_NUTRIENT_DATA_SOURCES,
  MEAL_NUTRIENT_REFERENCE_LABEL,
  formatNutrientAmount,
  mealExtrasProgressText,
  mealNutrientDisplayStatus,
  mealNutrientProfileLabel,
  mealNutrientStatusText,
  mealDateTitle,
  toLocalDateKey,
} from '@repo/utils';
import { Note, StateBlock } from '~/components/common/Cards';
import { MealExtrasReview } from './MealExtrasReview';
import { MealNutrientLine, MealNutrientMeter } from './MealNutrientLine';
import { MealSkipReview } from './MealSkip';
import { MealNutrientStoryLink } from './MealStoryLink';
import { MealButton, MealSection, MealSectionTitle } from './mealUi';
import { mealFont } from './mealTokens';

// 영양 — 웹 MealNutritionTab 과 같은 구성. 최근 기록의 하루 평균을 한국인 영양소 섭취기준(2020)과 견주고(서버 계산),
// 모자란 영양소를 음식·영양제(성분·형태, 제품명 없음)로 채우는 조언을 받는다. 조언은 LLM 이라 누를 때만 만들고,
// 같은 날·같은 기록이면 서버가 저장본을 준다("다시 쓰기"만 새로). 막대는 View 폭 계산으로 그린다.
// 2026-12-25(웹과 같이): 점검 줄을 판정의 성격으로 묶고(먼저 볼 것만 펼침) 줄의 덧말·채우는 법은 눌러야 펼친다. 조언은 고른
// 기간으로 받은 것만 보이고, 판정이 달라진 지난 조언은 접는다. 묶음·글은 @repo/shared meal/nutritionGroups.

const MEAL_NUTRITION_PERIODS = [7, 14, 28] as const;
export type MealNutritionPeriod = (typeof MEAL_NUTRITION_PERIODS)[number];

const amount = (v: number, unit: string) => `${formatNutrientAmount(v)}${unit}`;

const adviceSourceLabel = (advice: MealNutritionAdviceType): string =>
  advice.status === 'insufficient'
    ? '기록 부족'
    : advice.status === 'fallback'
      ? 'AI 없이 계산으로 쓴 조언'
      : advice.model
        ? 'AI 조언'
        : '계산 결과';

// 영양소 점검 — 분석 탭(MealAnalysisView)의 섹션. 기간(7/14/28일)은 분석 탭이 들고 있고
// 아래쪽 영양제 조언(MealNutritionAdvice)이 같은 기간을 본다(같은 쿼리 키라 요청은 한 번).
export const MealNutritionCheck = ({
  days,
  onChangeDays,
  openSkips = false,
  extrasSignal = 0,
}: {
  days: MealNutritionPeriod;
  onChangeDays: (days: MealNutritionPeriod) => void;
  /** '빠진 날 정리'를 펼친 채 연다(홈의 '한 번에 정리'). */
  openSkips?: boolean;
  /** 한눈에의 '지난 기록에 한꺼번에 답하기'를 누른 횟수 — 바뀌면 곁들인 것 답하기를 펼친다. */
  extrasSignal?: number;
}) => {
  const theme = useTheme();
  const styles = useMemo(() => createStyles(theme), [theme]);
  const analysis = useMealNutrition(days);

  return (
    <MealSection>
      <MealSectionTitle
        title="영양소 점검"
        sub="두 끼 이상 기록한 날의 하루 평균을 한국인 영양소 섭취기준(2020)과 견줘요. 한 끼만 먹은 날은 남은 끼니를 모두 ‘안 먹음’으로 표시하면 들어가요."
      />
      <SegmentedControl
        value={String(days)}
        onChange={(v) => onChangeDays(Number(v) as MealNutritionPeriod)}
        options={MEAL_NUTRITION_PERIODS.map((d) => ({ value: String(d), label: `최근 ${d}일` }))}
      />
      {analysis.isLoading ? (
        <StateBlock kind="loading" />
      ) : analysis.error || !analysis.data ? (
        <StateBlock
          kind="error"
          message="영양소 점검을 불러오지 못했어요."
          onRetry={() => void analysis.refetch()}
          retrying={analysis.isFetching}
        />
      ) : (
        <AnalysisBody data={analysis.data} openSkips={openSkips} extrasSignal={extrasSignal} styles={styles} />
      )}
    </MealSection>
  );
};

export const MealNutritionAdvice = ({
  days,
  onOpenRecommend,
}: {
  days: MealNutritionPeriod;
  /** '다음 끼니 추천 보기' — 같은 화면의 추천 탭으로. 없으면 그 링크를 두지 않는다. */
  onOpenRecommend?: () => void;
}) => {
  const theme = useTheme();
  const styles = useMemo(() => createStyles(theme), [theme]);
  const analysis = useMealNutrition(days);
  return (
    <AdviceCard days={days} ready={analysis.data?.status === 'ok'} onOpenRecommend={onOpenRecommend} styles={styles} />
  );
};

type Styles = ReturnType<typeof createStyles>;

const AnalysisBody = ({
  data,
  openSkips,
  extrasSignal,
  styles,
}: {
  data: MealNutritionAnalysisType;
  openSkips: boolean;
  extrasSignal: number;
  styles: Styles;
}) => {
  const theme = useTheme();
  const router = useRouter();
  const queryClient = useQueryClient();
  // 곁들인 것 답하기의 '먹은 것 넣기' — 그 기록을 받아 draft 로 옮긴 뒤 상세를 수정으로 연다(?edit=1, 상세의 '수정'과 같은
  // 시작). 못 받으면 상세만 연다.
  const openEdit = (entryId: string) => {
    void queryClient
      .fetchQuery(mealEntryQuery(entryId))
      .then((entry) => {
        useMealDraftStore.getState().start(mealDraftInitFromEntry(entry));
        router.push(`/meal/${entryId}?edit=1` as never);
      })
      .catch(() => router.push(`/meal/${entryId}` as never));
  };
  // 한 끼만 적혀 평균에서 빠진 지난날. 정리하면 '기록 부족'이 '점검'으로 바뀔 수 있다 — 두 갈래 모두 둘째 자리에 둬야
  // 이 부품이 살아남아 방금 표시한 것을 되돌릴 수 있다.
  const review = (
    <MealSkipReview
      from={data.from}
      to={data.to}
      defaultExpanded={openSkips}
      onRecord={(date, slot) => router.push(`/meal/new?slot=${slot}&date=${date}` as never)}
    />
  );
  if (data.status === 'insufficient') {
    return (
      <View style={styles.body}>
        <Note tone="muted">{data.insufficientReason ?? '기록이 더 쌓이면 볼 수 있어요.'}</Note>
        {review}
      </View>
    );
  }
  const groups = mealNutritionGroups(data.nutrients);
  return (
    <View style={styles.body}>
      <Text style={styles.meta}>
        최근 {data.days}일 중 {data.analyzedDays}일 · 끼니 {data.mealCount}개 ·{' '}
        {mealNutrientProfileLabel(data.profile)}
        {data.energy.intakePerDay !== null
          ? `\n하루 평균 ${formatNutrientAmount(data.energy.intakePerDay)}kcal (필요량 ${formatNutrientAmount(data.energy.requirement)}kcal의 ${data.energy.percent}%)`
          : ''}
      </Text>
      {review}
      {data.notes.map((note) => (
        <Note key={note} tone="warn">
          {note}
        </Note>
      ))}
      {/* 부족을 단정하지 않을 때 — 무엇을 하면 분명해지는지, 그리고 지난 기록은 여기서 바로 답한다. '먹은 것 넣기'는 그 기록의
          수정 화면으로(상세가 ?edit=1 을 보고 수정으로 연다). */}
      {data.energy.sparse ? (
        <Text style={styles.small}>{mealExtrasProgressText(data.extrasKnownDays, data.analyzedDays)}</Text>
      ) : null}
      <MealExtrasReview days={data.days} sparse={data.energy.sparse} openSignal={extrasSignal} onAdd={openEdit} />
      {data.profile.basis === 'default' ? (
        <Pressable accessibilityRole="link" onPress={() => router.push('/meal/settings' as never)} style={styles.linkRow}>
          <Text style={styles.linkText}>설정에서 성별·출생연도 넣기</Text>
          <MaterialCommunityIcons name="chevron-right" size={16} color={theme.colors.primary} />
        </Pressable>
      ) : null}
      <Text style={styles.small}>{MEAL_NUTRIENT_METER_LEGEND}</Text>
      {/* 처음엔 첫 묶음(대개 '먼저 볼 영양소')만 펼친다. 판단 보류도 맨 뒤 묶음으로 접힌다. */}
      <View>
        {groups.map((g, i) => (
          <NutrientGroup key={g.key} group={g} defaultOpen={i === 0} styles={styles} />
        ))}
      </View>
      <Text style={styles.small}>식단 데이터에 값이 없어 판단하지 않는 영양소: {data.notMeasured.join(', ')}</Text>
      <Text style={styles.small}>{MEAL_NUTRIENT_DATA_SOURCES}</Text>
    </View>
  );
};

// 판정 묶음 하나 — 머리를 누르면 펼치고 접는다. 접혀 있으면 머리에 든 영양소 이름을 보인다. 처음 펼친 묶음은 첫 줄의
// 채우는 법까지 펼쳐 둔다(웹과 같다).
const NutrientGroup = ({ group, defaultOpen, styles }: { group: MealNutritionGroup; defaultOpen: boolean; styles: Styles }) => {
  const theme = useTheme();
  const [open, setOpen] = useState(defaultOpen);
  const [openRows, setOpenRows] = useState<ReadonlySet<string>>(
    () => new Set(defaultOpen && group.rows[0] ? [group.rows[0].key] : []),
  );
  const toggleRow = (key: string) =>
    setOpenRows((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  const count = `${group.rows.length}개`;
  return (
    <View style={styles.group}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        accessibilityLabel={`${group.title} ${count}`}
        onPress={() => setOpen((v) => !v)}
        style={styles.groupHead}
      >
        <Text style={styles.groupTitle}>{group.title}</Text>
        <Text style={styles.groupSum} numberOfLines={1}>
          {open ? count : `${count} · ${mealNutritionGroupNames(group.rows)}`}
        </Text>
        <MaterialCommunityIcons name={open ? 'chevron-up' : 'chevron-down'} size={18} color={theme.colors.textMuted} />
      </Pressable>
      {open ? (
        <View style={styles.groupBody}>
          {group.note ? <Text style={styles.small}>{group.note}</Text> : null}
          {group.rows.map((n) => (
            <NutrientRow key={n.key} n={n} open={openRows.has(n.key)} onToggle={() => toggleRow(n.key)} styles={styles} />
          ))}
        </View>
      ) : null}
    </View>
  );
};

// 줄 하나 — 이름·판정·양·막대는 늘 보이고, 기준 이름·덧말·채우는 법·주로 먹은 음식은 눌러야 펼친다. 건강식단 이야기 링크는
// 접어도 보인다(맞는 이야기가 있을 때만).
const NutrientRow = ({
  n,
  open,
  onToggle,
  styles,
}: {
  n: MealNutrientResultType;
  open: boolean;
  onToggle: () => void;
  styles: Styles;
}) => {
  const theme = useTheme();
  const shown = mealNutrientDisplayStatus(n);
  // 지킨 나트륨은 '충분'이 아니라 '기준 안' — 넘지 말아야 할 기준이라 더 먹어도 된다는 말로 읽히면 안 된다(웹과 같다).
  const statusText = mealNutrientStatusText(shown, n.reference.kind);
  const fill = mealNutrientFillRows(n);
  const sources = fill.length === 0 && n.status !== 'unknown' ? n.topSources : [];
  return (
    <View style={styles.row}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        accessibilityLabel={`${n.label} ${statusText}`}
        onPress={onToggle}
        style={styles.rowPress}
      >
        <View style={styles.rowHead}>
          <View style={styles.rowLine}>
            <MealNutrientLine
              label={n.label}
              status={shown}
              statusLabel={statusText}
              value={`${n.intakePerDay !== null ? amount(n.intakePerDay, n.unit) : '-'} / ${amount(n.reference.amount, n.unit)}${n.percent !== null ? ` (${n.percent}%)` : ''}`}
            />
          </View>
          <MaterialCommunityIcons name={open ? 'chevron-up' : 'chevron-down'} size={16} color={theme.colors.textMuted} />
        </View>
        <MealNutrientMeter percent={n.percent} status={shown} />
      </Pressable>
      {open ? (
        <View style={styles.rowDetail}>
          <Text style={styles.small}>
            {MEAL_NUTRIENT_REFERENCE_LABEL[n.reference.kind]} 기준
            {n.note ? ` · ${n.note}` : ''}
          </Text>
          {fill.map((r) => (
            <View key={r.label} style={styles.fillRow}>
              <Text style={styles.fillLabel}>{r.label}</Text>
              <Text style={styles.fillValue}>{r.value}</Text>
            </View>
          ))}
          {sources.length > 0 ? <Text style={styles.small}>주로 {sources.join('·')}에서</Text> : null}
        </View>
      ) : null}
      <MealNutrientStoryLink nutrient={n.key} status={n.status} />
    </View>
  );
};

// 조언 — 고른 기간으로 받은 것만 보이고(없으면 받기 단추만), 판정이 달라진 지난 조언은 접어 둔다. 단추는 하나 — 받기 또는,
// 지금과 같은 조언이 있으면 다시 쓰기(웹과 같다).
const AdviceCard = ({
  days,
  ready,
  onOpenRecommend,
  styles,
}: {
  days: MealNutritionPeriod;
  ready: boolean;
  onOpenRecommend?: () => void;
  styles: Styles;
}) => {
  const theme = useTheme();
  const latest = useLatestMealNutritionAdvice(days);
  const create = useCreateMealNutritionAdvice();
  const advice = latest.data?.advice ?? null;
  const stale = !!advice && latest.data?.stale === true;
  const action = mealNutritionAdviceAction(latest.data);
  const [showStale, setShowStale] = useState(false);
  const request = (force: boolean) => create.mutate({ days, force });

  return (
    <MealSection>
      <MealSectionTitle
        title={MEAL_NUTRITION_ADVICE_TITLE}
        sub="모자란 영양소를 음식으로 먼저 채우는 법과, 영양제를 고른다면 어떤 성분·형태가 좋은지 알려 드려요. 제품은 추천하지 않아요."
      />
      <View style={styles.actionRow}>
        {action === 'rewrite' ? (
          <MealButton
            label="다시 쓰기"
            variant="secondary"
            icon="refresh"
            onPress={() => request(true)}
            loading={create.isPending}
            disabled={!ready}
            style={styles.actionButton}
          />
        ) : (
          <MealButton
            label={`최근 ${days}일로 조언 받기`}
            onPress={() => request(false)}
            loading={create.isPending}
            disabled={!ready}
            style={styles.actionButton}
          />
        )}
      </View>
      {!ready ? (
        <Text style={styles.small}>기록이 더 쌓이면 조언을 받을 수 있어요.</Text>
      ) : create.isPending ? (
        <Text style={styles.small}>AI가 기록을 읽고 있어요. 20초쯤 걸릴 수 있어요.</Text>
      ) : null}
      {create.error ? (
        <Note tone="warn">{create.error instanceof Error ? create.error.message : '조언을 받지 못했어요.'}</Note>
      ) : null}
      {stale && !create.isPending ? <Note tone="warn">{MEAL_NUTRITION_ADVICE_STALE_NOTE}</Note> : null}
      {latest.isLoading ? (
        <StateBlock kind="loading" />
      ) : advice && stale ? (
        <>
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded: showStale }}
            onPress={() => setShowStale((v) => !v)}
            style={styles.moreRow}
          >
            <Text style={styles.moreText}>
              {mealNutritionAdviceFoldLabel(mealDateTitle(advice.targetDate, toLocalDateKey(new Date())), advice.analysis.days)}
            </Text>
            <MaterialCommunityIcons
              name={showStale ? 'chevron-up' : 'chevron-down'}
              size={18}
              color={theme.colors.textMuted}
            />
          </Pressable>
          {showStale ? <AdviceBody advice={advice} onOpenRecommend={onOpenRecommend} styles={styles} /> : null}
        </>
      ) : advice ? (
        <AdviceBody advice={advice} onOpenRecommend={onOpenRecommend} styles={styles} />
      ) : ready && !create.isPending ? (
        <Text style={styles.small}>{mealNutritionAdviceEmptyText(days)}</Text>
      ) : null}
    </MealSection>
  );
};

// 조언 본문 — 요약 → 음식으로 채우기(영양소마다 한 줄) → 다음 끼니 추천 → 접힌 근거 → 접힌 영양제 → 한계 문구(웹과 같다,
// 2026-12-25). 주의 문구는 영양제 팁이 있으면 영양제와 함께, 없으면 음식 줄 아래.
const AdviceBody = ({
  advice,
  onOpenRecommend,
  styles,
}: {
  advice: MealNutritionAdviceType;
  onOpenRecommend?: () => void;
  styles: Styles;
}) => {
  const theme = useTheme();
  const sparse = advice.analysis.energy.sparse;
  const supplements = advice.items.filter((i) => i.supplementTip !== null);
  return (
    <View style={styles.body}>
      <Text style={styles.small}>
        {mealDateTitle(advice.targetDate, toLocalDateKey(new Date()))} · 최근 {advice.analysis.days}일 기록 기준 · {adviceSourceLabel(advice)}
      </Text>
      <Text style={styles.summary}>{advice.summary}</Text>
      {sparse && advice.items.length > 0 ? <Text style={styles.small}>{MEAL_NUTRITION_ADVICE_SPARSE_NOTE}</Text> : null}
      {advice.items.length > 0 ? (
        <View style={styles.foodBlock}>
          <Text style={styles.blockTitle}>{MEAL_NUTRITION_ADVICE_FOOD_TITLE}</Text>
          {advice.items.map((item, i) => (
            <View key={item.nutrient} style={[styles.foodRow, i > 0 && styles.foodRowLine]}>
              <View style={styles.rowHead}>
                <Text style={styles.itemTitle}>{item.label}</Text>
                {item.shortfallPerDay !== null && item.shortfallPerDay > 0 ? (
                  <Text style={styles.small}>하루 약 {amount(item.shortfallPerDay, item.unit)} 모자람</Text>
                ) : null}
              </View>
              <Text style={styles.adviceText}>{item.foodTip}</Text>
              {item.supplementTip === null ? <Text style={styles.small}>{item.caution}</Text> : null}
            </View>
          ))}
          {onOpenRecommend ? (
            <Pressable accessibilityRole="link" onPress={onOpenRecommend} style={styles.linkRow}>
              <Text style={styles.linkText}>{MEAL_NUTRITION_ADVICE_RECOMMEND_LINK}</Text>
              <MaterialCommunityIcons name="chevron-right" size={16} color={theme.colors.primary} />
            </Pressable>
          ) : null}
        </View>
      ) : null}
      {advice.items.length > 0 ? (
        <Fold label={mealNutritionAdviceReasonsLabel(advice.items.length)} styles={styles}>
          {advice.items.map((item) => (
            <Text key={item.nutrient} style={styles.itemText}>
              <Text style={styles.strong}>{item.label}</Text> {item.reason}
            </Text>
          ))}
        </Fold>
      ) : null}
      {supplements.length > 0 ? (
        <Fold label={mealNutritionAdviceSupplementLabel(supplements)} styles={styles}>
          {supplements.map((item) => (
            <View key={item.nutrient} style={styles.suppRow}>
              <Text style={styles.itemText}>
                <Text style={styles.strong}>{item.label}</Text> {item.supplementTip}
              </Text>
              <Note tone="muted">{item.caution}</Note>
            </View>
          ))}
        </Fold>
      ) : null}
      <Text style={styles.small}>{advice.disclaimer}</Text>
    </View>
  );
};

// 접는 칸 — 머리를 누르면 펼친다(근거·영양제).
const Fold = ({ label, styles, children }: { label: string; styles: Styles; children: ReactNode }) => {
  const theme = useTheme();
  const [open, setOpen] = useState(false);
  return (
    <View>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        onPress={() => setOpen((v) => !v)}
        style={styles.moreRow}
      >
        <Text style={styles.moreText}>{label}</Text>
        <MaterialCommunityIcons name={open ? 'chevron-up' : 'chevron-down'} size={18} color={theme.colors.textMuted} />
      </Pressable>
      {open ? <View style={styles.foldBody}>{children}</View> : null}
    </View>
  );
};

const createStyles = (theme: Theme) =>
  StyleSheet.create({
    body: { gap: 12 },
    group: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.colors.border },
    groupHead: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 10 },
    groupTitle: { fontSize: mealFont.body, fontWeight: '800', color: theme.colors.text },
    groupSum: { flex: 1, textAlign: 'right', fontSize: mealFont.caption, color: theme.colors.textMuted },
    groupBody: { gap: 10, paddingBottom: 10 },
    rowPress: { gap: 5, paddingVertical: 2 },
    rowLine: { flex: 1 },
    rowDetail: { gap: 4, paddingTop: 2 },
    fillRow: { flexDirection: 'row', gap: 8 },
    fillLabel: { width: 64, fontSize: mealFont.caption, fontWeight: '700', color: theme.colors.text },
    fillValue: { flex: 1, fontSize: mealFont.caption, lineHeight: 17, color: theme.colors.textMuted },
    linkRow: { flexDirection: 'row', alignItems: 'center', gap: 2, alignSelf: 'flex-start', paddingVertical: 2 },
    linkText: { fontSize: mealFont.footnote, fontWeight: '600', color: theme.colors.primary },
    moreRow: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingVertical: 4 },
    moreText: { fontSize: mealFont.footnote, fontWeight: '600', color: theme.colors.textMuted },
    meta: { fontSize: mealFont.callout, lineHeight: 20, color: theme.colors.text },
    small: { fontSize: mealFont.caption, lineHeight: 17, color: theme.colors.textMuted },
    row: { gap: 5 },
    rowHead: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6 },
    actionRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    actionButton: { flex: 1 },
    summary: { fontSize: mealFont.body, lineHeight: 22, color: theme.colors.text },
    foodBlock: { gap: 4 },
    blockTitle: { fontSize: mealFont.caption, fontWeight: '800', color: theme.colors.text },
    foodRow: { gap: 3, paddingVertical: 8 },
    foodRowLine: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.colors.border },
    foldBody: { gap: 8, paddingTop: 2, paddingBottom: 4 },
    suppRow: { gap: 4 },
    strong: { fontWeight: '700', color: theme.colors.text },
    itemTitle: { fontSize: mealFont.body, fontWeight: '700', color: theme.colors.text, flex: 1 },
    itemText: { fontSize: mealFont.callout, lineHeight: 20, color: theme.colors.text },
    adviceText: { fontSize: mealFont.callout, lineHeight: 20, color: theme.colors.textMuted },
  });
