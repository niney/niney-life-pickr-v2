import { Linking, Platform } from 'react-native';
import { useRouter } from 'expo-router';
import { webUrl } from './api-setup';
import { hapticSelection } from './haptics';

/** 이야기 한 편의 웹 주소 — 앱 안 WebView 가 여는 주소이자 '브라우저로 열기'의 주소. */
export const mealStoryWebUrl = (slug: string): string =>
  `${webUrl.replace(/\/$/, '')}/meal/stories/${encodeURIComponent(slug)}`;

/**
 * 건강식단으로 가는 길 — slug 가 없으면 목록. 이야기 한 편은 앱 안 WebView 화면(app/meal/stories/[slug])으로 간다.
 * Expo Web 은 react-native-webview 가 없어 이야기를 새 창으로 연다(목록은 앱과 같은 화면).
 */
export const useOpenMealStory = (): ((slug?: string) => void) => {
  const router = useRouter();
  return (slug) => {
    hapticSelection();
    if (slug === undefined) router.push('/meal/stories' as never);
    else if (Platform.OS === 'web') void Linking.openURL(mealStoryWebUrl(slug)).catch(() => {});
    else router.push(`/meal/stories/${encodeURIComponent(slug)}` as never);
  };
};
