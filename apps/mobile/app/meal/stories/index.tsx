import { FlatList, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { Stack } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { MealStoryListItemType } from '@repo/api-contract';
import {
  MEAL_STORY_INTRO,
  mealStoryCardLabel,
  mealStoryFlag,
  mealStoryKindLabel,
  orderMealStories,
  useAuthStore,
  useMealNutrition,
  useMealStories,
  useTheme,
} from '@repo/shared';
import { StateBlock } from '~/components/common/Cards';
import { MealScalePressable } from '~/components/meal/mealUi';
import { mealFont, mealRadius } from '~/components/meal/mealTokens';
import { useOpenMealStory } from '~/lib/mealStoryRoute';
import { thumbUrl } from '~/lib/thumbUrl';

// 건강식단 목록 — 웹의 식단 안 목록(MealStoriesPage)과 같은 규칙: 내 최근 14일 판정에 맞는 이야기를 표시해 앞에 둔다.
// 식단 메뉴에는 없고 기록 탭의 건강식단 줄 '모두 보기'에서 들어온다. 이야기 한 편은 앱 안 WebView([slug])다.

const StoryCard = ({
  story,
  flag,
  onPress,
}: {
  story: MealStoryListItemType;
  flag: string | null;
  onPress: () => void;
}) => {
  const theme = useTheme();
  const meta = `${mealStoryCardLabel(story)} · ${mealStoryKindLabel(story)}${story.status === 'draft' ? ' · 초안' : ''}`;
  return (
    <MealScalePressable
      accessibilityRole="button"
      accessibilityLabel={[flag, story.title, meta, story.summary].filter(Boolean).join(', ')}
      onPress={onPress}
      style={[styles.card, { backgroundColor: theme.colors.surface }]}
    >
      {story.coverUrl ? (
        <Image source={thumbUrl(story.coverUrl, 800)} style={styles.cover} contentFit="cover" transition={150} />
      ) : (
        // 표지가 없는 편 — 웹 목록과 같이 그 편의 머리말을 큰 글로(이름은 카드 전체가 읽어 준다).
        <View style={[styles.textCover, { backgroundColor: theme.colors.text }]}>
          <Text lineBreakStrategyIOS="hangul-word" style={[styles.textCoverLabel, { color: theme.colors.surface }]}>
            {mealStoryCardLabel(story)}
          </Text>
        </View>
      )}
      <View style={styles.body}>
        {flag ? <Text style={[styles.flag, { color: theme.colors.primary }]}>{flag}</Text> : null}
        <Text style={[styles.meta, { color: theme.colors.textMuted }]}>{meta}</Text>
        <Text lineBreakStrategyIOS="hangul-word" style={[styles.title, { color: theme.colors.text }]}>{story.title}</Text>
        <Text lineBreakStrategyIOS="hangul-word" style={[styles.summary, { color: theme.colors.textMuted }]}>
          {story.summary}
        </Text>
      </View>
    </MealScalePressable>
  );
};

export default function MealStoriesScreen() {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const openStory = useOpenMealStory();
  const loggedIn = useAuthStore((s) => !!s.token && !s.isGuest);
  const stories = useMealStories();
  // 기록 탭이 이미 부른 조회(같은 키)라 보통 다시 받지 않는다. 로그인 전에는 표시 없이 새 것부터.
  const nutrition = useMealNutrition(14, loggedIn);
  const analysis = nutrition.data;
  return (
    <View style={[styles.container, { backgroundColor: theme.colors.bgGrouped }]}>
      <Stack.Screen
        options={{
          headerShown: true,
          title: '건강식단',
          headerStyle: { backgroundColor: theme.colors.bgGrouped },
        }}
      />
      <FlatList
        data={orderMealStories(stories.data?.items ?? [], analysis)}
        keyExtractor={(s) => s.slug}
        contentContainerStyle={[styles.list, { paddingBottom: insets.bottom + 24 }]}
        refreshControl={
          <RefreshControl
            refreshing={stories.isRefetching}
            onRefresh={() => void stories.refetch()}
            tintColor={theme.colors.textMuted}
          />
        }
        ListHeaderComponent={
          <Text lineBreakStrategyIOS="hangul-word" style={[styles.intro, { color: theme.colors.textMuted }]}>
            {MEAL_STORY_INTRO}
          </Text>
        }
        ListEmptyComponent={
          stories.isLoading ? (
            <StateBlock kind="loading" />
          ) : stories.error ? (
            <StateBlock kind="error" message="이야기를 불러오지 못했어요." onRetry={() => void stories.refetch()} />
          ) : (
            <StateBlock kind="empty" message="아직 올라온 이야기가 없어요." />
          )
        }
        renderItem={({ item }) => (
          <StoryCard story={item} flag={mealStoryFlag(item, analysis)} onPress={() => openStory(item.slug)} />
        )}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  list: { paddingHorizontal: 16, paddingTop: 4, gap: 12 },
  intro: { fontSize: mealFont.footnote, lineHeight: 19, paddingHorizontal: 4 },
  card: { borderRadius: mealRadius.card, overflow: 'hidden' },
  cover: { width: '100%', aspectRatio: 16 / 9 },
  textCover: { width: '100%', aspectRatio: 5 / 2, justifyContent: 'flex-end', padding: 16 },
  textCoverLabel: { fontSize: mealFont.number, lineHeight: 32, fontWeight: '800' },
  body: { padding: 16, gap: 4 },
  flag: { fontSize: mealFont.footnote, lineHeight: 18, fontWeight: '700' },
  meta: { fontSize: mealFont.caption, lineHeight: 17 },
  title: { fontSize: mealFont.headline, lineHeight: 23, fontWeight: '700' },
  summary: { fontSize: mealFont.callout, lineHeight: 20 },
});
