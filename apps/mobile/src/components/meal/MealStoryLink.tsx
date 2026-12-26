import { Pressable, StyleSheet, Text, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import type {
  MealNutritionAnalysisType,
  MealStatsNutrientsResultType,
  MealStoryListItemType,
} from '@repo/api-contract';
import {
  findStoryFor,
  storyForFood,
  storyLeadFor,
  useMealHomeStory,
  useMealStories,
  useTheme,
} from '@repo/shared';
import { useOpenMealStory } from '~/lib/mealStoryRoute';
import { mealFont, mealRadius } from './mealTokens';

// 건강식단 이야기로 가는 길 — 이야기 한 편은 앱 안 WebView 화면, '모두 보기'는 앱의 목록 화면으로 간다(lib/mealStoryRoute).
// 어떤 이야기를 어떤 말로 잇는지는 웹과 같은 규칙(@repo/shared meal/storyMatch.ts · useMealHomeStory).

const draftMark = (story: MealStoryListItemType): string => (story.status === 'draft' ? ' (초안)' : '');

/** 이야기 하나로 가는 한 줄 — '줄이는 법 보기 — 국물은 남겨요'. */
export const MealStoryTextLink = ({ story, lead }: { story: MealStoryListItemType; lead: string }) => {
  const theme = useTheme();
  const openStory = useOpenMealStory();
  const label = `${lead}${draftMark(story)}`;
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={label}
      onPress={() => openStory(story.slug)}
      hitSlop={8}
      style={({ pressed }) => [styles.textLink, { opacity: pressed ? 0.6 : 1 }]}
    >
      <Text style={[styles.textLinkText, { color: theme.colors.primary }]}>{label}</Text>
      <MaterialCommunityIcons name="chevron-right" size={16} color={theme.colors.primary} />
    </Pressable>
  );
};

/** 이 영양소를 다루는 이야기 — '많음'이면 줄이는 법, '부족'이면 채우는 법. 맞는 이야기가 없으면 그리지 않는다. */
export const MealNutrientStoryLink = ({ nutrient, status }: { nutrient: string; status: string | null | undefined }) => {
  const stories = useMealStories();
  const story = findStoryFor(stories.data?.items ?? [], nutrient, status);
  const lead = storyLeadFor(status);
  return story && lead ? <MealStoryTextLink story={story} lead={`${lead} — ${story.title}`} /> : null;
};

/** 건강식단 레시피로 적은 음식이면 그 이야기 — 기록 상세의 음식 줄 아래. */
export const MealRecipeStoryLink = ({ foodId }: { foodId: string | null }) => {
  const stories = useMealStories(foodId !== null);
  const story = storyForFood(stories.data?.items ?? [], foodId);
  return story ? <MealStoryTextLink story={story} lead="건강식단 레시피 — 이야기 보기" /> : null;
};

/** 식단 홈의 건강식단 한 줄 — 내 식단에 맞는 이야기 먼저, 없으면 가장 새 이야기. */
export const MealHomeStoryCard = ({
  analysis,
  diet,
  today,
}: {
  analysis: MealNutritionAnalysisType | null;
  diet: MealStatsNutrientsResultType | null;
  today: string;
}) => {
  const theme = useTheme();
  const openStory = useOpenMealStory();
  const home = useMealHomeStory({ analysis, diet, today });
  if (!home) return null;
  const { story, tail, more, change } = home;
  const all = more > 0 ? `맞는 이야기 ${more}편 더` : '모두 보기';
  return (
    <View style={[styles.card, { backgroundColor: theme.colors.surface }]}>
      <Pressable
        accessibilityRole="link"
        accessibilityLabel={[`건강식단${tail}`, story.title, change].filter(Boolean).join(', ')}
        onPress={() => openStory(story.slug)}
        style={({ pressed }) => [styles.cardMain, { opacity: pressed ? 0.6 : 1 }]}
      >
        <MaterialCommunityIcons name="book-open-variant" size={18} color={theme.colors.primary} />
        <View style={styles.cardText}>
          <Text style={[styles.kicker, { color: theme.colors.textMuted }]} numberOfLines={1}>
            <Text style={{ color: theme.colors.primary, fontWeight: '700' }}>건강식단</Text>
            {tail}
          </Text>
          <Text style={[styles.cardTitle, { color: theme.colors.text }]} numberOfLines={2}>
            {story.title}
          </Text>
          {change ? <Text style={[styles.kicker, { color: theme.colors.textMuted }]}>{change}</Text> : null}
        </View>
      </Pressable>
      <Pressable
        accessibilityRole="link"
        accessibilityLabel={`건강식단 이야기 ${all}`}
        onPress={() => openStory()}
        hitSlop={8}
        style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1 })}
      >
        <Text style={[styles.all, { color: theme.colors.primary }]}>{all}</Text>
      </Pressable>
    </View>
  );
};

const styles = StyleSheet.create({
  textLink: { flexDirection: 'row', alignItems: 'center', gap: 2, alignSelf: 'flex-start', paddingVertical: 2 },
  textLinkText: { flexShrink: 1, fontSize: mealFont.footnote, lineHeight: 18, fontWeight: '600' },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderRadius: mealRadius.card,
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  cardMain: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10 },
  cardText: { flex: 1, gap: 2 },
  kicker: { fontSize: mealFont.caption, lineHeight: 17 },
  cardTitle: { fontSize: mealFont.callout, lineHeight: 19, fontWeight: '600' },
  all: { fontSize: mealFont.footnote, fontWeight: '700' },
});
