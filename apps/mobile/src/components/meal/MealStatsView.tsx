import { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useMealStats, useMealStatsNutrients, useMealStatsNutrition, useTheme, type Theme } from '@repo/shared';
import { mealDateLabel, mealDateTitle, toLocalDateKey } from '@repo/utils';
import { StateBlock } from '~/components/common/Cards';
import { MealGroupBars } from './MealGroupBars';
import { useMealStatsRange, type MealStatsRangeKey } from './mealStatsRange';
import { MealSection, MealSectionTitle, StatTile } from './mealUi';
import { mealFont } from './mealTokens';

// 통계 — 분석 탭(MealAnalysisView)의 아래쪽 섹션들. 기간(1주/1달/3달)은 분석 탭이 들고 있고 맨 위 '한눈에'(MealDietGlance)와
// 같은 기간을 본다. 차트 라이브러리를 쓰지 않는 리포 관례대로 View 폭 계산 막대로만 그린다.

// 분포·자주 먹은 음식·날짜별 끼니 수 → 기록 상태 → 추천 반응.
export const MealStatsDetails = ({ rangeKey }: { rangeKey: MealStatsRangeKey }) => {
  const theme = useTheme();
  const styles = useMemo(() => createStyles(theme), [theme]);
  const today = toLocalDateKey(new Date());
  const { label, from, to } = useMealStatsRange(rangeKey);
  const { data, isLoading, isFetching, refetch } = useMealStats(from, to);
  // 묶음 막대의 열량·나트륨 기준과 묶음 카드. 하루 평균은 한눈에와 같은 조회라 다시 받지 않는다.
  const nutrition = useMealStatsNutrition(from, to);
  const nutrients = useMealStatsNutrients(from, to);
  // '한눈에'와 다른 조회라 따로 실패할 수 있다 — 섹션이 말없이 사라지지 않게 여기서도 상태를 그린다.
  if (!data) {
    return (
      <MealSection>
        <MealSectionTitle title="무엇을 먹었나" />
        {isLoading ? (
          <StateBlock kind="loading" />
        ) : (
          <StateBlock
            kind="error"
            message="통계를 불러오지 못했습니다."
            onRetry={() => void refetch()}
            retrying={isFetching}
          />
        )}
      </MealSection>
    );
  }

  const periodSub = `최근 ${label}`;
  const maxDay = Math.max(1, ...data.byDate.map((d) => d.count));

  return (
    <>
      {/* 기록이 없는 기간이라는 말은 맨 위 '한눈에'가 한다. */}
      {data.entryCount === 0 ? null : (
        <>
          <MealGroupBars
            stats={data}
            // 기간을 바꾸는 동안 남아 있는 앞 기간 값은 쓰지 않는다 — 새 기간의 막대에 앞 기간의 몫이 붙는다.
            nutrition={nutrition.isPlaceholderData ? undefined : nutrition.data}
            nutritionLoading={nutrition.isFetching}
            nutrients={nutrients.isPlaceholderData ? undefined : nutrients.data}
            nutrientsLoading={nutrients.isFetching}
            periodLabel={periodSub}
          />

          <MealSection>
            <MealSectionTitle title="자주 먹은 음식" sub={`같은 이름끼리 묶었어요 · ${periodSub}`} />
            {data.topFoods.length === 0 ? (
              <Text style={styles.muted}>아직 반복된 음식이 없어요.</Text>
            ) : (
              data.topFoods.map((f) => (
                <View key={f.name} style={styles.topRow}>
                  <Text style={styles.topName} numberOfLines={1}>
                    {f.name}
                  </Text>
                  <Text style={styles.topMeta}>
                    {f.count}회 · 마지막 {mealDateLabel(f.lastEatenDate, today)}
                  </Text>
                </View>
              ))
            )}
          </MealSection>

          <MealSection>
            <MealSectionTitle title="날짜별 끼니 수" sub={periodSub} />
            <View style={styles.dayBars}>
              {data.byDate.map((d) => (
                <View key={d.date} style={styles.dayBarCol}>
                  <View
                    style={[
                      styles.dayBar,
                      {
                        height: Math.max(2, (d.count / maxDay) * 48),
                        backgroundColor: d.count > 0 ? theme.colors.primary : theme.colors.surfaceAlt,
                      },
                    ]}
                  />
                </View>
              ))}
            </View>
            <View style={styles.dayAxis}>
              <Text style={styles.muted}>
                {data.byDate[0] ? mealDateTitle(data.byDate[0].date, today, { weekday: false }) : ''}
              </Text>
              <Text style={styles.muted}>
                {data.byDate.length > 0
                  ? mealDateTitle(data.byDate[data.byDate.length - 1]!.date, today, { weekday: false })
                  : ''}
              </Text>
            </View>
          </MealSection>
        </>
      )}

      {/* 먹은 내용이 아니라 기록에 대한 숫자라 아래에 둔다(예전엔 맨 위 '한눈에'였다). */}
      <MealSection>
        <MealSectionTitle title="기록 상태" sub={periodSub} />
        <View style={styles.tiles}>
          <StatTile
            icon="silverware-fork-knife"
            label="기록"
            value={`${data.entryCount}끼`}
            sub={`${data.recordedDays}/${data.totalDays}일`}
          />
          <StatTile icon="fire" label="연속" value={`${data.streakDays}일`} sub="기록한 날" />
          <StatTile icon="repeat" label="겹침" value={`${Math.round(data.repeatRate * 100)}%`} sub="7일 내 재등장" />
          {data.nutrition.avgKcalPerDay !== null ? (
            <StatTile
              icon="fire-circle"
              label="하루 평균"
              value={`${Math.round(data.nutrition.avgKcalPerDay).toLocaleString('ko-KR')}kcal`}
              sub={`주식 ${Math.round(data.nutrition.mainItemCoverage * 100)}% · 직접 ${Math.round(data.nutrition.directCoverage * 100)}%`}
            />
          ) : null}
        </View>
        {!data.nutrition.averageReliable && data.entryCount > 0 ? (
          <Text style={styles.coverageNote}>
            주식 영양 근거가 {Math.round(data.nutrition.mainItemCoverage * 100)}%뿐이라 하루 평균은 숨겼어요.
          </Text>
        ) : null}
        {data.nutrition.avgKcalPerDay !== null && data.nutrition.coverage < 1 ? (
          <Text style={styles.coverageNote}>
            직접값 {data.nutrition.itemsDirect}개, 추정값(유사 음식·통상 1인분) {data.nutrition.itemsEstimated}개만 반영한
            값이라 실제와 다를 수 있어요.
          </Text>
        ) : null}
      </MealSection>

      <MealSection>
        <MealSectionTitle title="추천 반응" sub={`선택한 추천이 실제 기록으로 이어졌는지 · ${periodSub}`} />
        <View style={styles.tiles}>
          <StatTile
            icon="cursor-pointer"
            label="선택"
            value={`${data.recommendation.chosenCount}건`}
            sub={`노출 ${data.recommendation.shownCount}건 · ${Math.round(data.recommendation.pickRate * 100)}%`}
          />
          <StatTile icon="check-circle" label="기록 완료" value={`${data.recommendation.loggedCount}건`} />
          <StatTile
            icon="thumb-up"
            label="평가"
            value={`${data.recommendation.ratedCount}건`}
            sub={`후보별 ${data.recommendation.candidateRatedCount}건`}
          />
          <StatTile
            icon="chart-line"
            label="추천 수락률"
            value={`${Math.round(data.recommendation.acceptanceRate * 100)}%`}
            sub="선택 대비 기록"
          />
        </View>
      </MealSection>
    </>
  );
};

const createStyles = (theme: Theme) =>
  StyleSheet.create({
    tiles: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
    coverageNote: { fontSize: mealFont.caption, color: theme.colors.textMuted, lineHeight: 17 },
    muted: { fontSize: mealFont.caption, color: theme.colors.textMuted },
    topRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 4 },
    topName: { flex: 1, fontSize: mealFont.body, color: theme.colors.text },
    topMeta: { fontSize: mealFont.caption, color: theme.colors.textMuted },
    dayBars: { flexDirection: 'row', alignItems: 'flex-end', gap: 2, height: 52 },
    dayBarCol: { flex: 1, alignItems: 'center', justifyContent: 'flex-end' },
    dayBar: { width: '100%', borderRadius: 2 },
    dayAxis: { flexDirection: 'row', justifyContent: 'space-between' },
  });
