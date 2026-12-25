import { useRef, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { MealDietGlance } from './MealDietGlance';
import { MealNutritionAdvice, MealNutritionCheck, type MealNutritionPeriod } from './MealNutritionView';
import { MealStatsDetails } from './MealStatsView';
import type { MealStatsRangeKey } from './mealStatsRange';
import { useMealFabInsets } from './mealTokens';

export type MealAnalysisFocus = 'nutrition' | 'skips';

// 분석 — 예전 '통계'·'영양' 두 탭을 한 화면의 섹션으로 합쳤다. 위에서부터 한눈에(다섯 축 판정과 그 아래 영양소) → 영양소 점검
// (채우는 법·빠진 날 정리) → 분포·자주 먹은 음식·날짜별 → 기록 상태 → 추천 반응 → 영양제 조언. 통계 기간(1주/1달/3달)과
// 영양 기간(7/14/28일)은 각자 섹션 안에서 고른다.
// 2026-12-23: '한눈에'를 기록 수 타일에서 식단 판정으로 바꿨다(웹 2026-11-27 과 같은 순서). 기록에 대한 숫자는 '기록 상태'로
// 내리고, 기록 빈도를 견주던 주간 인사이트는 뺐다 — 한 줄 결론은 한눈에가 맡는다.
//
// focus='nutrition' — 추천 카드의 '영양 보기'나 옛 ?tab=nutrition 으로 들어오면 영양소 점검을 화면 위에 둔다.
// focus='skips' — 홈의 '한 번에 정리'. 같은 자리에 두고 그 안의 '빠진 날 정리'를 펼친 채 연다.
// 위 섹션(한눈에)이 데이터를 받아 늘어나면 영양소 점검 자리도 내려가므로, 사용자가 직접 끌기 전까지는 자리가
// 바뀔 때마다 다시 맞춘다. 탭을 오갈 때마다 이 화면은 새로 그려지므로 focus 는 처음 그릴 때만 본다.
// onOpenRecommend — 조언의 '다음 끼니 추천 보기'가 같은 화면의 추천 탭으로 넘긴다(추천 카드의 '영양 보기'와 반대 방향).
// 한눈에의 '지난 기록에 한꺼번에 답하기'(2026-12-25) — 영양소 점검으로 내려가 그 안의 답하기를 펼친다(웹은 영양 탭 ?extras=open).
export const MealAnalysisView = ({
  focus = null,
  onOpenRecommend,
}: {
  focus?: MealAnalysisFocus | null;
  onOpenRecommend?: () => void;
}) => {
  const { contentBottom } = useMealFabInsets();
  const [rangeKey, setRangeKey] = useState<MealStatsRangeKey>('30');
  const [nutritionDays, setNutritionDays] = useState<MealNutritionPeriod>(14);
  // 한눈에의 '지난 기록에 한꺼번에 답하기'를 누른 횟수 — 영양소 점검의 답하기가 이것이 바뀌면 펼친다.
  const [extrasSignal, setExtrasSignal] = useState(0);
  const scrollRef = useRef<ScrollView>(null);
  const followNutrition = useRef(focus !== null);
  const nutritionY = useRef(0);

  return (
    <ScrollView
      ref={scrollRef}
      contentContainerStyle={[styles.content, { paddingBottom: contentBottom }]}
      showsVerticalScrollIndicator={false}
      onScrollBeginDrag={() => {
        followNutrition.current = false;
      }}
    >
      <MealDietGlance
        rangeKey={rangeKey}
        onChangeRange={setRangeKey}
        onOpenExtras={() => {
          setExtrasSignal((n) => n + 1);
          scrollRef.current?.scrollTo({ y: Math.max(0, nutritionY.current - 12), animated: true });
        }}
      />
      <View
        onLayout={(e) => {
          nutritionY.current = e.nativeEvent.layout.y;
          if (!followNutrition.current) return;
          // 위 여백은 섹션 사이 간격(gap 12)만큼 남긴다.
          scrollRef.current?.scrollTo({ y: Math.max(0, e.nativeEvent.layout.y - 12), animated: false });
        }}
      >
        <MealNutritionCheck
          days={nutritionDays}
          onChangeDays={setNutritionDays}
          openSkips={focus === 'skips'}
          extrasSignal={extrasSignal}
        />
      </View>
      <MealStatsDetails rangeKey={rangeKey} />
      <MealNutritionAdvice days={nutritionDays} onOpenRecommend={onOpenRecommend} />
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  content: { padding: 16, gap: 12 },
});
