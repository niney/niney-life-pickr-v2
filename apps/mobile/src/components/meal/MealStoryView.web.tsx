import { Linking, StyleSheet, Text, View } from 'react-native';
import { useTheme } from '@repo/shared';
import { mealStoryWebUrl } from '~/lib/mealStoryRoute';
import { MealButton } from './mealUi';
import { mealFont } from './mealTokens';

// Expo Web 용 이야기 화면 — react-native-webview 가 web 을 지원하지 않고 웹 서버가 다른 출처의 iframe 도 막는다. 링크는 새 창으로
// 바로 열리므로(mealStoryRoute) 여기는 주소로 곧장 들어왔을 때만 보인다.
export const MealStoryView = ({ slug }: { slug: string }) => {
  const theme = useTheme();
  return (
    <View style={[styles.center, { backgroundColor: theme.colors.bg }]}>
      <Text style={[styles.text, { color: theme.colors.text }]}>이야기는 새 창에서 열려요.</Text>
      <MealButton label="이야기 열기" onPress={() => void Linking.openURL(mealStoryWebUrl(slug)).catch(() => {})} />
    </View>
  );
};

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 16, padding: 24 },
  text: { fontSize: mealFont.body },
});
