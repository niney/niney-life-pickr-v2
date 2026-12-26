import { useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import {
  Button,
  Divider,
  ErrorBanner,
  Input,
  Screen,
  SegmentedControl,
  setMealDraftPrincipal,
  Stack,
  Text,
  useAuthStore,
  useLogin,
  useRegister,
} from '@repo/shared';

type Mode = 'login' | 'register';

const modeOptions = [
  { value: 'login' as const, label: '로그인' },
  { value: 'register' as const, label: '회원가입' },
];

/**
 * 로그인 화면으로 넘어올 때의 router state(2026-12-27). 로그인이 필요한 화면의 가드(App 의 LoginRedirect — RequireUser·
 * RequireAdmin)가 채운다. 메뉴의 '로그인' 링크는 state 없이 ?next= 만 붙인다.
 * - guard: 그 화면에서 튕겨 왔다 — '바로 시작하기'는 그 화면 대신(로그인 없이는 다시 튕긴다) 앞 화면으로.
 * - nextState: 그 화면이 받았던 router state — 로그인 뒤 그 화면으로 돌려줄 때 그대로 넘긴다(코스 추천 → 투표 만들기의
 *   후보 preset 처럼 주소에 없는 것).
 */
export interface LoginRouteState {
  guard?: boolean;
  nextState?: unknown;
}

// 로그인 뒤 돌아갈 곳(?next=) — 이 사이트 안 경로만('//'·'/\' 로 시작하는 다른 사이트 주소는 버린다). 메뉴의 '로그인'
// 링크·로그인이 필요한 화면의 가드(components/siteMenu loginHref)와 건강식단 스토리의 [이 레시피로 기록]·내 평균이 쓴다.
const safeNextPath = (next: string | null): string | null =>
  next && next.startsWith('/') && !next.startsWith('//') && !next.startsWith('/\\') ? next : null;

// 이 탭에서 앞 화면(이 사이트 안)이 있는지 — BrowserRouter 가 history.state.idx 에 몇 번째 기록인지 적는다. 가드는 기록을
// 바꿔치기(replace)로 넘어오므로 location.key 로는 주소로 바로 들어온 경우와 구분되지 않는다.
const hasPreviousEntry = (): boolean => {
  const state = window.history.state as { idx?: unknown } | null;
  return typeof state?.idx === 'number' && state.idx > 0;
};

export const LoginPage = () => {
  const [mode, setMode] = useState<Mode>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const login = useLogin();
  const register = useRegister();
  const enterGuest = useAuthStore((s) => s.enterGuest);
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const next = safeNextPath(params.get('next'));
  const routeState = useLocation().state as LoginRouteState | null;

  const mutation = mode === 'login' ? login : register;

  // 로그인·가입 모두 — 돌아갈 곳으로, 로그인 화면은 기록에서 바꿔치기(뒤로 가기가 로그인 화면으로 오지 않게).
  const submit = () => {
    mutation.mutate(
      { email, password },
      { onSuccess: () => navigate(next ?? '/', { replace: true, state: routeState?.nextState }) },
    );
  };

  const onGuest = () => {
    void setMealDraftPrincipal(null).then(() => {
      enterGuest();
      if (!routeState?.guard) navigate(next ?? '/', { replace: true });
      else if (hasPreviousEntry()) navigate(-1);
      else navigate('/', { replace: true });
    });
  };

  return (
    <Screen>
      <Stack gap="md" align="center">
        <Text variant="display" align="center">🎲</Text>
        <Text variant="h1" align="center">Life Pickr</Text>
        <Text variant="body" color="textMuted" align="center">
          고민될 땐, 대신 골라드릴게요
        </Text>
      </Stack>

      <Button variant="primary" size="lg" fullWidth onPress={onGuest}>
        바로 시작하기 →
      </Button>

      <Divider label="또는" />

      <SegmentedControl value={mode} options={modeOptions} onChange={setMode} />

      <Stack gap="md">
        <Input
          value={email}
          onChangeText={setEmail}
          placeholder="email"
          type="email"
        />
        <Input
          value={password}
          onChangeText={setPassword}
          placeholder={mode === 'register' ? 'password (8자 이상)' : 'password'}
          type="password"
          onSubmit={submit}
        />
        {mutation.isError && <ErrorBanner message={mutation.error.message} />}
        <Button
          variant="secondary"
          fullWidth
          loading={mutation.isPending}
          onPress={submit}
        >
          {mode === 'login' ? '로그인' : '가입하기'}
        </Button>
      </Stack>
    </Screen>
  );
};
