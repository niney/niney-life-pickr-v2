import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import type {
  MealNutrientResultType,
  MealNutritionAdviceType,
  MealNutritionAnalysisType,
} from '@repo/api-contract';
import {
  SegmentedControl,
  useCreateMealNutritionAdvice,
  useLatestMealNutritionAdvice,
  useMealNutrition,
  useTheme,
  type Theme,
} from '@repo/shared';
import {
  MEAL_NUTRIENT_DATA_SOURCES,
  MEAL_NUTRIENT_REFERENCE_LABEL,
  MEAL_NUTRIENT_STATUS_LABEL,
  MEAL_NUTRIENT_STATUS_ORDER,
  NUTRIENT_BAR_MAX_PERCENT,
  formatNutrientAmount,
  mealExtrasProgressText,
  mealNutrientDisplayStatus,
  mealNutrientProfileLabel,
  mealDateTitle,
  nutrientBarWidth,
  toLocalDateKey,
  type MealNutrientDisplayKey,
} from '@repo/utils';
import { Note, StateBlock } from '~/components/common/Cards';
import { MealButton, MealSection, MealSectionTitle } from './mealUi';
import { mealFont, mealRadius } from './mealTokens';

// 영양 — 웹 MealNutritionTab 과 같은 구성. 최근 기록의 하루 평균을 한국인 영양소 섭취기준(2020)과 견주고(서버 계산),
// 모자란 영양소를 음식·영양제(성분·형태, 제품명 없음)로 채우는 조언을 받는다. 조언은 LLM 이라 누를 때만 만들고,
// 같은 날·같은 기록이면 서버가 저장본을 준다("다시 쓰기"만 새로). 막대는 View 폭 계산으로 그린다.

const MEAL_NUTRITION_PERIODS = [7, 14, 28] as const;
export type MealNutritionPeriod = (typeof MEAL_NUTRITION_PERIODS)[number];

// '양이 적어서'(recordGap)와 '기록상 부족'(lowTentative)은 점선 배지로 잠정임을 보인다(웹과 같다).
const DASHED: ReadonlySet<MealNutrientDisplayKey> = new Set(['recordGap', 'lowTentative']);
const STATUS_COLOR: Record<MealNutrientDisplayKey, string> = {
  low: '#ef4444',
  lowTentative: '#ef4444',
  borderline: '#f59e0b',
  recordGap: '#f59e0b',
  ok: '#10b981',
  high: '#f97316',
  unknown: '#a1a1aa',
};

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
}: {
  days: MealNutritionPeriod;
  onChangeDays: (days: MealNutritionPeriod) => void;
}) => {
  const theme = useTheme();
  const styles = useMemo(() => createStyles(theme), [theme]);
  const analysis = useMealNutrition(days);

  return (
    <MealSection>
      <MealSectionTitle
        title="영양소 점검"
        sub="두 끼 이상 기록한 날의 하루 평균을 한국인 영양소 섭취기준(2020)과 견줘요."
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
        <AnalysisBody data={analysis.data} styles={styles} />
      )}
    </MealSection>
  );
};

export const MealNutritionAdvice = ({ days }: { days: MealNutritionPeriod }) => {
  const theme = useTheme();
  const styles = useMemo(() => createStyles(theme), [theme]);
  const analysis = useMealNutrition(days);
  return <AdviceCard days={days} ready={analysis.data?.status === 'ok'} styles={styles} />;
};

type Styles = ReturnType<typeof createStyles>;

const AnalysisBody = ({ data, styles }: { data: MealNutritionAnalysisType; styles: Styles }) => {
  const theme = useTheme();
  const router = useRouter();
  const [showUnknown, setShowUnknown] = useState(false);
  if (data.status === 'insufficient') {
    return <Note tone="muted">{data.insufficientReason ?? '기록이 더 쌓이면 볼 수 있어요.'}</Note>;
  }
  const sorted = [...data.nutrients].sort(
    (a, b) =>
      MEAL_NUTRIENT_STATUS_ORDER[mealNutrientDisplayStatus(a)] - MEAL_NUTRIENT_STATUS_ORDER[mealNutrientDisplayStatus(b)],
  );
  const measured = sorted.filter((n) => n.status !== 'unknown');
  const unknown = sorted.filter((n) => n.status === 'unknown');
  return (
    <View style={styles.body}>
      <Text style={styles.meta}>
        최근 {data.days}일 중 {data.analyzedDays}일 · 끼니 {data.mealCount}개 ·{' '}
        {mealNutrientProfileLabel(data.profile)}
        {data.energy.intakePerDay !== null
          ? `\n하루 평균 ${formatNutrientAmount(data.energy.intakePerDay)}kcal (필요량 ${formatNutrientAmount(data.energy.requirement)}kcal의 ${data.energy.percent}%)`
          : ''}
      </Text>
      {data.notes.map((note) => (
        <Note key={note} tone="warn">
          {note}
        </Note>
      ))}
      {/* 부족을 단정하지 않을 때 — 무엇을 하면 분명해지는지. */}
      {data.energy.sparse ? (
        <Text style={styles.small}>{mealExtrasProgressText(data.extrasKnownDays, data.analyzedDays)}</Text>
      ) : null}
      {data.profile.basis === 'default' ? (
        <Pressable accessibilityRole="link" onPress={() => router.push('/meal/settings' as never)} style={styles.linkRow}>
          <Text style={styles.linkText}>설정에서 성별·출생연도 넣기</Text>
          <MaterialCommunityIcons name="chevron-right" size={16} color={theme.colors.primary} />
        </Pressable>
      ) : null}
      {measured.map((n) => (
        <NutrientRow key={n.key} n={n} styles={styles} />
      ))}
      {/* 판단 보류(값이 없는 영양소)는 빈 막대만 늘어놓아 화면 절반을 차지했다 — 접어 두고 눌러야 편다. */}
      {unknown.length > 0 ? (
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded: showUnknown }}
          onPress={() => setShowUnknown((v) => !v)}
          style={styles.moreRow}
        >
          <Text style={styles.moreText}>
            판단 보류 {unknown.length}개 {showUnknown ? '접기' : '보기'}
          </Text>
          <MaterialCommunityIcons
            name={showUnknown ? 'chevron-up' : 'chevron-down'}
            size={18}
            color={theme.colors.textMuted}
          />
        </Pressable>
      ) : null}
      {showUnknown ? unknown.map((n) => <NutrientRow key={n.key} n={n} styles={styles} />) : null}
      <Text style={styles.small}>식단 데이터에 값이 없어 판단하지 않는 영양소: {data.notMeasured.join(', ')}</Text>
      <Text style={styles.small}>{MEAL_NUTRIENT_DATA_SOURCES}</Text>
    </View>
  );
};

const NutrientRow = ({ n, styles }: { n: MealNutrientResultType; styles: Styles }) => {
  const shown = mealNutrientDisplayStatus(n);
  const color = STATUS_COLOR[shown];
  const short = n.status === 'low' || n.status === 'borderline';
  return (
    <View style={styles.row} accessibilityLabel={`${n.label} ${MEAL_NUTRIENT_STATUS_LABEL[shown]}`}>
      <View style={styles.rowHead}>
        <Text style={styles.rowLabel}>{n.label}</Text>
        <View
          style={[
            styles.badge,
            DASHED.has(shown)
              ? { borderWidth: 1, borderStyle: 'dashed', borderColor: color }
              : { backgroundColor: `${color}22` },
          ]}
        >
          <Text style={[styles.badgeText, { color }]}>{MEAL_NUTRIENT_STATUS_LABEL[shown]}</Text>
        </View>
        <Text style={styles.rowValue}>
          {n.intakePerDay !== null ? amount(n.intakePerDay, n.unit) : '-'} / {amount(n.reference.amount, n.unit)}
          {n.percent !== null ? ` (${n.percent}%)` : ''}
        </Text>
      </View>
      <View style={styles.track}>
        <View style={[styles.fill, { width: `${nutrientBarWidth(n.percent)}%`, backgroundColor: color }]} />
        <View style={[styles.refLine, { left: `${(100 / NUTRIENT_BAR_MAX_PERCENT) * 100}%` }]} />
      </View>
      <Text style={styles.small}>
        {MEAL_NUTRIENT_REFERENCE_LABEL[n.reference.kind]} 기준
        {n.note ? ` · ${n.note}` : ''}
      </Text>
      {short && (n.foodSuggestions.length > 0 || n.sideSuggestions.length > 0 || n.typicalFoods.length > 0) ? (
        <Text style={styles.small}>
          {n.foodSuggestions.length > 0 ? `한 끼로는 ${n.foodSuggestions.join('·')} · ` : ''}
          {n.sideSuggestions.length > 0 ? `곁들임으로는 ${n.sideSuggestions.join('·')} · ` : ''}많이 든 음식:{' '}
          {n.typicalFoods.join(', ')}
        </Text>
      ) : null}
    </View>
  );
};

const AdviceCard = ({ days, ready, styles }: { days: MealNutritionPeriod; ready: boolean; styles: Styles }) => {
  const latest = useLatestMealNutritionAdvice();
  const create = useCreateMealNutritionAdvice();
  const advice = latest.data?.advice ?? null;
  // 조언 방식이 바뀌었거나 지금 점검의 판정이 조언 때와 달라졌다 — 옛 조언을 흐리게 두고 다시 받기를 권한다.
  const stale = !!advice && latest.data?.stale === true;
  const request = (force: boolean) => create.mutate({ days, force });

  return (
    <MealSection>
      <MealSectionTitle
        title="나에게 맞는 영양제"
        sub="모자란 영양소를 음식으로 먼저 채우는 법과, 영양제를 고른다면 어떤 성분·형태가 좋은지 알려 드려요. 제품은 추천하지 않아요."
      />
      <View style={styles.actionRow}>
        <MealButton
          label={`최근 ${days}일로 조언 받기`}
          onPress={() => request(false)}
          loading={create.isPending}
          disabled={!ready}
          style={styles.actionButton}
        />
        {advice ? (
          <MealButton
            label="다시 쓰기"
            variant="secondary"
            icon="refresh"
            onPress={() => request(true)}
            disabled={create.isPending || !ready}
            style={styles.actionButton}
          />
        ) : null}
      </View>
      {!ready ? (
        <Text style={styles.small}>기록이 더 쌓이면 조언을 받을 수 있어요.</Text>
      ) : create.isPending ? (
        <Text style={styles.small}>AI가 기록을 읽고 있어요. 20초쯤 걸릴 수 있어요.</Text>
      ) : null}
      {create.error ? (
        <Note tone="warn">{create.error instanceof Error ? create.error.message : '조언을 받지 못했어요.'}</Note>
      ) : null}
      {stale && !create.isPending ? (
        <Note tone="warn">기록이나 점검 방식이 바뀌어 아래 조언이 지금 점검과 다를 수 있어요. 위 단추로 새로 받아 보세요.</Note>
      ) : null}
      {latest.isLoading ? (
        <StateBlock kind="loading" />
      ) : advice ? (
        <View style={stale ? styles.dim : undefined}>
          <AdviceBody advice={advice} styles={styles} />
        </View>
      ) : null}
    </MealSection>
  );
};

const AdviceBody = ({ advice, styles }: { advice: MealNutritionAdviceType; styles: Styles }) => {
  // 기록이 적으면 영양제를 앞세우지 않는다 — 추천 칩을 빼고, 고를 때 볼 형태·주의는 음식 아래에 접어 둔다(웹과 같다).
  const sparse = advice.analysis.energy.sparse;
  const picks = sparse ? [] : advice.items.filter((i) => i.supplementTip !== null);
  return (
    <View style={styles.body}>
      <Text style={styles.small}>
        {mealDateTitle(advice.targetDate, toLocalDateKey(new Date()))} · 최근 {advice.analysis.days}일 기록 기준 · {adviceSourceLabel(advice)}
      </Text>
      <Text style={styles.summary}>{advice.summary}</Text>
      {sparse && advice.items.length > 0 ? (
        <Text style={styles.small}>
          기록이 적어 하루에 얼마나 모자란지는 계산하지 않았어요. 영양제 이야기는 음식 아래에 접어 뒀어요.
        </Text>
      ) : null}
      {picks.length > 0 ? (
        <View style={styles.pickRow}>
          <Text style={styles.small}>영양제로 채운다면</Text>
          {picks.map((i) => (
            <View key={i.nutrient} style={styles.pick}>
              <Text style={styles.pickText}>{i.label}</Text>
            </View>
          ))}
        </View>
      ) : null}
      {advice.items.map((item) => (
        <View key={item.nutrient} style={styles.item}>
          <View style={styles.rowHead}>
            <Text style={styles.itemTitle}>{item.label}</Text>
            {item.shortfallPerDay !== null && item.shortfallPerDay > 0 ? (
              <Text style={styles.small}>하루 약 {amount(item.shortfallPerDay, item.unit)} 모자람</Text>
            ) : null}
          </View>
          <Text style={styles.itemText}>{item.reason}</Text>
          <AdviceLine label="음식으로" text={item.foodTip} styles={styles} />
          {sparse && item.supplementTip ? (
            <SupplementFold tip={item.supplementTip} caution={item.caution} styles={styles} />
          ) : (
            <>
              {item.supplementTip ? <AdviceLine label="영양제로" text={item.supplementTip} styles={styles} /> : null}
              <Note tone="muted">{item.caution}</Note>
            </>
          )}
        </View>
      ))}
      <Text style={styles.small}>{advice.disclaimer}</Text>
    </View>
  );
};

const SupplementFold = ({ tip, caution, styles }: { tip: string; caution: string; styles: Styles }) => {
  const theme = useTheme();
  const [open, setOpen] = useState(false);
  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        onPress={() => setOpen((v) => !v)}
        style={styles.moreRow}
      >
        <Text style={styles.moreText}>영양제를 고른다면</Text>
        <MaterialCommunityIcons name={open ? 'chevron-up' : 'chevron-down'} size={18} color={theme.colors.textMuted} />
      </Pressable>
      {open ? (
        <>
          <Text style={styles.itemText}>{tip}</Text>
          <Note tone="muted">{caution}</Note>
        </>
      ) : null}
    </>
  );
};

const AdviceLine = ({ label, text, styles }: { label: string; text: string; styles: Styles }) => (
  <View style={styles.adviceLine}>
    <Text style={styles.adviceLabel}>{label}</Text>
    <Text style={styles.adviceText}>{text}</Text>
  </View>
);

const createStyles = (theme: Theme) =>
  StyleSheet.create({
    body: { gap: 12 },
    dim: { opacity: 0.6 },
    linkRow: { flexDirection: 'row', alignItems: 'center', gap: 2, alignSelf: 'flex-start', paddingVertical: 2 },
    linkText: { fontSize: mealFont.footnote, fontWeight: '600', color: theme.colors.primary },
    moreRow: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingVertical: 4 },
    moreText: { fontSize: mealFont.footnote, fontWeight: '600', color: theme.colors.textMuted },
    meta: { fontSize: mealFont.callout, lineHeight: 20, color: theme.colors.text },
    small: { fontSize: mealFont.caption, lineHeight: 17, color: theme.colors.textMuted },
    row: { gap: 5 },
    rowHead: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6 },
    rowLabel: { fontSize: mealFont.body, fontWeight: '600', color: theme.colors.text },
    rowValue: {
      marginLeft: 'auto',
      fontSize: mealFont.caption,
      color: theme.colors.textMuted,
      fontVariant: ['tabular-nums'],
    },
    badge: { borderRadius: mealRadius.pill, paddingHorizontal: 8, paddingVertical: 2 },
    badgeText: { fontSize: mealFont.caption, fontWeight: '600' },
    track: { height: 8, borderRadius: 4, overflow: 'hidden', backgroundColor: theme.colors.surfaceAlt },
    fill: { height: 8, borderRadius: 4 },
    refLine: { position: 'absolute', top: 0, bottom: 0, width: 1, backgroundColor: theme.colors.textMuted },
    actionRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    actionButton: { flex: 1 },
    summary: { fontSize: mealFont.body, lineHeight: 22, color: theme.colors.text },
    pickRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6 },
    pick: {
      borderRadius: mealRadius.pill,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: theme.colors.primary,
      paddingHorizontal: 10,
      paddingVertical: 3,
    },
    pickText: { fontSize: mealFont.caption, fontWeight: '600', color: theme.colors.text },
    item: {
      gap: 6,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: theme.colors.border,
      borderRadius: mealRadius.control,
      padding: 12,
    },
    itemTitle: { fontSize: mealFont.body, fontWeight: '700', color: theme.colors.text, flex: 1 },
    itemText: { fontSize: mealFont.callout, lineHeight: 20, color: theme.colors.text },
    adviceLine: { flexDirection: 'row', gap: 8 },
    adviceLabel: {
      fontSize: mealFont.caption,
      fontWeight: '700',
      color: theme.colors.primary,
      paddingTop: 2,
      width: 52,
    },
    adviceText: { flex: 1, fontSize: mealFont.callout, lineHeight: 20, color: theme.colors.textMuted },
  });
