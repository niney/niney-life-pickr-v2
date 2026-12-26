import { Stack, useLocalSearchParams } from 'expo-router';
import { MealStoryView } from '~/components/meal/MealStoryView';

// 건강식단 이야기 한 편 — 웹의 이야기 화면을 앱 안 WebView 로 띄운다(까닭은 MealStoryView.native).
// 헤더는 두지 않는다 — 이야기가 화면 가득이고, 나가는 단추는 이야기 안의 '← 뒤로' 하나다.
export default function MealStoryScreen() {
  const params = useLocalSearchParams<{ slug?: string | string[] }>();
  const slug = (Array.isArray(params.slug) ? params.slug[0] : params.slug) ?? '';
  return (
    <>
      <Stack.Screen options={{ headerShown: false }} />
      <MealStoryView key={slug} slug={slug} />
    </>
  );
}
