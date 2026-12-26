import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  BackHandler,
  Linking,
  Platform,
  Pressable,
  Share,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useIsFocused } from '@react-navigation/native';
import { Stack, useFocusEffect, useNavigation, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';
import { useQueryClient } from '@tanstack/react-query';
import {
  buildLpEmbedInjection,
  mealStoryQuickItem,
  parseLpEmbedMessage,
  rememberMealStoryFood,
  useAuthStore,
  useGuestKeyStore,
  useTheme,
  type LpEmbedStoryFood,
} from '@repo/shared';
import { webUrl } from '~/lib/api-setup';
import { mealStoryWebUrl } from '~/lib/mealStoryRoute';
import { MealButton } from './mealUi';
import { mealFont } from './mealTokens';

// 건강식단 이야기 한 편 — 웹의 이야기 화면(/meal/stories/:slug)을 앱 안 WebView 로 띄운다. 이야기는 영상(Remotion)·바다(WebGL)·
// 냉장고처럼 그림체가 계속 늘어, 앱에 따로 그리면 새 그림체마다 앱도 새로 내야 한다. 목록은 앱 화면이다(app/meal/stories/index).
//  - 로그인·화면 모드는 로드 전에 주입한다(@repo/shared embedBridge). 토큰은 주소에 싣지 않고, 주입한 페이지가 우리 출처를
//    벗어나지 않게 밖으로 가는 이동은 모두 브라우저로 넘긴다.
//  - 웹 → 앱: 기록하기·통계·로그인·공유·닫기를 앱 화면이 맡는다.
//  - 웹이 자기 '← 뒤로'를 그렸다고 알릴 때(ready)까지는 앱의 불러오는 화면을 덮어 둔다 — 늦거나 끊겨도 나갈 길과 다시 시도가 있다.
//    페이지를 다 받았는데도 알림이 없으면(알림을 모르는 예전 웹) 앱의 '뒤로' 줄을 위에 두고 이야기를 보인다 — 웹 배포보다 앱이 먼저
//    나가도 이야기는 열린다.
//  - 웹 안에서 옮겨 간 화면(레시피)의 뒤로(밀기·Android 뒤로 키)는 웹의 앞 화면으로, 처음 화면이면 앱 화면을 닫는다.

const ORIGIN = webUrl.replace(/\/$/, '');
const isOurPage = (url: string): boolean => url === ORIGIN || url.startsWith(`${ORIGIN}/`);

/** 이만큼 지나도 웹 화면이 안 뜨면 다시 시도·브라우저로 열기를 보인다(받기는 계속한다 — 늦게라도 뜨면 걷는다). */
const SLOW_MS = 12_000;
/** 페이지를 다 받고도 이만큼 ready 가 없으면 기다리지 않고 보인다. */
const NO_READY_MS = 4_000;

/** 바탕이 어두운가 — 그 위에 놓이는 상태바 글자를 밝게 할지. */
const isDark = (hex: string): boolean => {
  const n = Number.parseInt(hex.slice(1), 16);
  return 0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255) < 140;
};

/** bare = 페이지는 떴는데 ready 가 없다 — 앱의 '뒤로' 줄을 위에 두고 보인다. 늦게라도 ready 가 오면 그 줄을 걷는다. */
type Phase = 'loading' | 'slow' | 'failed' | 'bare' | 'ready';

const BackButton = ({ onPress }: { onPress: () => void }) => {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="뒤로"
      onPress={onPress}
      hitSlop={8}
      style={({ pressed }) => [styles.back, { opacity: pressed ? 0.6 : 1 }]}
    >
      <MaterialCommunityIcons name="arrow-left" size={20} color={theme.colors.text} />
      <Text style={[styles.backText, { color: theme.colors.text }]}>뒤로</Text>
    </Pressable>
  );
};

const StoryWeb = ({ slug, onRetry, onCrash }: { slug: string; onRetry: () => void; onCrash: () => boolean }) => {
  const theme = useTheme();
  const router = useRouter();
  const navigation = useNavigation();
  const qc = useQueryClient();
  const insets = useSafeAreaInsets();
  const web = useRef<WebView>(null);
  const [phase, setPhase] = useState<Phase>('loading');
  const [loaded, setLoaded] = useState(false);
  const waiting = phase === 'loading' || phase === 'slow';
  const shown = phase === 'ready' || phase === 'bare';
  // 이야기 맨 위 줄의 바탕색(웹이 알려 준다) — 상태바·홈 막대 자리를 같은 색으로 채워 이야기가 화면 끝까지 이어져 보인다.
  const [barColor, setBarColor] = useState<string | null>(null);
  const bar = phase === 'ready' ? barColor : null;
  const focused = useIsFocused();
  // 웹 안에 돌아갈 화면이 있는가(이야기 → 레시피).
  const [canGoBack, setCanGoBack] = useState(false);
  const webBack = shown && canGoBack;
  // 처음 값으로 고정한다 — WebView 는 바뀐 값을 다시 주입하지 않는다. 로그인이 바뀌면 바깥(MealStoryView)이 새로 띄운다.
  const [injected] = useState(() =>
    buildLpEmbedInjection({
      token: useAuthStore.getState().token,
      guestKey: useGuestKeyStore.getState().guestKey,
      theme: theme.mode,
      mealStoryGrams: true,
    }),
  );
  const url = mealStoryWebUrl(slug);

  useEffect(() => {
    if (phase !== 'loading') return undefined;
    const timer = setTimeout(() => setPhase((p) => (p === 'loading' ? 'slow' : p)), SLOW_MS);
    return () => clearTimeout(timer);
  }, [phase]);

  useEffect(() => {
    if (!loaded || !waiting) return undefined;
    const timer = setTimeout(() => setPhase((p) => (p === 'loading' || p === 'slow' ? 'bare' : p)), NO_READY_MS);
    return () => clearTimeout(timer);
  }, [loaded, waiting]);

  // 이 화면이 앞에 있을 때만 — 위에 뜬 기록 화면의 뒤로 키를 가로채지 않게.
  useFocusEffect(
    useCallback(() => {
      if (Platform.OS !== 'android' || !webBack) return undefined;
      const sub = BackHandler.addEventListener('hardwareBackPress', () => {
        web.current?.goBack();
        return true;
      });
      return () => sub.remove();
    }, [webBack]),
  );

  const leave = () => {
    if (router.canGoBack()) router.back();
    else router.replace('/meal' as never);
  };

  const openRecord = (story: LpEmbedStoryFood | undefined) => {
    if (story && !story.grams) rememberMealStoryFood(qc, story, story.food.foodId);
    router.push({
      pathname: '/meal/new',
      params: story ? { quick: JSON.stringify(mealStoryQuickItem(story.food, story.grams)) } : {},
    } as never);
  };

  const onMessage = (e: WebViewMessageEvent) => {
    if (!isOurPage(e.nativeEvent.url)) return;
    const msg = parseLpEmbedMessage(e.nativeEvent.data);
    if (!msg) return;
    if (msg.type === 'ready') {
      setPhase('ready');
      setBarColor(msg.color ?? null);
      return;
    }
    // 이미 다른 화면으로 떠났으면(빠르게 두 번 누름) 또 열지 않는다.
    if (!navigation.isFocused()) return;
    switch (msg.type) {
      case 'close':
        leave();
        return;
      case 'login':
        router.push('/(auth)/login');
        return;
      case 'meal-record':
        openRecord(msg.story);
        return;
      case 'meal-stats':
        router.push('/meal?tab=stats' as never);
        return;
      case 'share':
        void Share.share(
          Platform.OS === 'ios'
            ? { url: msg.url, message: msg.title }
            : { message: msg.title ? `${msg.title}\n${msg.url}` : msg.url, title: msg.title },
        ).catch(() => {});
        return;
      default:
    }
  };

  const onShouldStart = (req: { url: string }): boolean => {
    if (isOurPage(req.url) || req.url === 'about:blank') return true;
    // 레시피의 출처 링크 — 브라우저로.
    if (/^https?:\/\//.test(req.url)) void Linking.openURL(req.url).catch(() => {});
    return false;
  };

  const onGone = () => {
    if (!onCrash()) setPhase('failed');
  };

  return (
    <View style={[styles.root, { backgroundColor: bar ?? theme.colors.bg, paddingTop: insets.top, paddingBottom: insets.bottom }]}>
      {/* 위에 다른 화면(기록·로그인)이 떠 있는 동안에는 앱의 상태바 색으로 돌려준다. */}
      {bar && focused ? <StatusBar style={isDark(bar) ? 'light' : 'dark'} /> : null}
      {/* 웹 안에 돌아갈 화면이 있으면 가장자리 밀기를 WebView 에 넘긴다 — 레시피에서 밀면 이야기로 돌아간다. */}
      <Stack.Screen options={{ gestureEnabled: !webBack }} />
      {phase === 'bare' ? <BackButton onPress={() => (webBack ? web.current?.goBack() : leave())} /> : null}
      <WebView
        ref={web}
        source={{ uri: url }}
        style={{ backgroundColor: theme.colors.bg }}
        containerStyle={styles.web}
        injectedJavaScriptBeforeContentLoaded={injected}
        onMessage={onMessage}
        onShouldStartLoadWithRequest={onShouldStart}
        onNavigationStateChange={(nav) => setCanGoBack(nav.canGoBack)}
        onLoad={() => setLoaded(true)}
        onError={() => setPhase('failed')}
        onHttpError={() => setPhase('failed')}
        onContentProcessDidTerminate={onGone}
        onRenderProcessGone={onGone}
        allowsBackForwardNavigationGestures={webBack}
        // 새 창으로 여는 링크(target=_blank)도 onShouldStart 로 오게 한다(Android).
        setSupportMultipleWindows={false}
        bounces={false}
        overScrollMode="never"
        webviewDebuggingEnabled={__DEV__}
      />
      {shown ? null : (
        <View style={[styles.cover, { backgroundColor: theme.colors.bg, paddingTop: insets.top }]}>
          <BackButton onPress={leave} />
          <View style={styles.center}>
            {phase === 'failed' ? null : <ActivityIndicator color={theme.colors.textMuted} />}
            <Text style={[styles.status, { color: theme.colors.textMuted }]}>
              {phase === 'loading'
                ? '이야기를 불러오는 중…'
                : phase === 'slow'
                  ? '불러오는 데 오래 걸리고 있어요.'
                  : '이야기를 불러오지 못했어요. 인터넷 연결을 확인해 주세요.'}
            </Text>
            {phase === 'loading' ? null : (
              <View style={styles.actions}>
                <MealButton label="다시 시도" onPress={onRetry} />
                <MealButton
                  label="브라우저로 열기"
                  variant="secondary"
                  onPress={() => void Linking.openURL(url).catch(() => {})}
                />
              </View>
            )}
          </View>
        </View>
      )}
    </View>
  );
};

export const MealStoryView = ({ slug }: { slug: string }) => {
  const token = useAuthStore((s) => s.token);
  const [attempt, setAttempt] = useState(0);
  const revived = useRef(false);
  return (
    <StoryWeb
      // 다시 시도와 로그인 변경은 WebView 를 새로 띄운다(주입 값도 새로).
      key={`${attempt}:${token ?? ''}`}
      slug={slug}
      onRetry={() => {
        revived.current = false;
        setAttempt((n) => n + 1);
      }}
      // 화면 프로세스가 죽었다(뒤에 오래 둔 사이 OS 가 거뒀거나 메모리 부족) — 한 번은 조용히 다시 띄우고, 또 죽으면 알린다.
      onCrash={() => {
        if (revived.current) return false;
        revived.current = true;
        setAttempt((n) => n + 1);
        return true;
      }}
    />
  );
};

const styles = StyleSheet.create({
  root: { flex: 1 },
  web: { flex: 1 },
  cover: { ...StyleSheet.absoluteFillObject },
  back: { flexDirection: 'row', alignItems: 'center', gap: 5, alignSelf: 'flex-start', minHeight: 44, paddingHorizontal: 12, marginTop: 8 },
  backText: { fontSize: mealFont.footnote, fontWeight: '800' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 14, padding: 24, paddingBottom: 80 },
  status: { fontSize: mealFont.callout, lineHeight: 20, textAlign: 'center' },
  actions: { alignSelf: 'stretch', maxWidth: 320, width: '100%', marginHorizontal: 'auto', gap: 8, marginTop: 4 },
});
