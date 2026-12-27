import { lazy, Suspense } from 'react';
import { Navigate, Route, Routes, useLocation, useParams } from 'react-router-dom';
import { Loader2 } from 'lucide-react';
import { Toaster } from 'sonner';
import { useAuthStore, useCurrentUser } from '@repo/shared';
import { useThemeStore } from './stores/theme';
import { ResummarizeToaster } from './components/ResummarizeToaster';
import { ReviewAskToaster } from './components/ReviewAskToaster';
import { NotFoundPage } from './components/NotFoundPage';
import { PublicLayout } from './components/PublicLayout';
import { RouteErrorBoundary } from './components/RouteErrorBoundary';
import { LoginRedirect } from './components/LoginRedirect';
import { HomePage } from './routes/HomePage';
import { LoginPage } from './routes/LoginPage';
import { MealEntry } from './routes/meal/MealEntry';
import { legacyMealPath } from './routes/meal/mealPaths';

// 코드 스플리팅 — 공개 진입(/, /login)과 레이아웃 셸만 메인 번들에 두고, 무거운
// 라우트는 React.lazy 로 분할한다. 어드민 서브트리 16개 페이지와 OpenLayers(ol)
// 지도를 끌어오는 식당/정산 페이지가 메인 청크에서 빠져, 익명 사용자가 받는 첫
// 청크가 대폭 작아진다. RestaurantDetailRoute 의 상세 탭 묶음(PublicRestaurantDetail
// → 8개 탭 + Lightbox)도 lazy — 부모(식당 목록 페이지)의 Outlet 을 자체 Suspense 로
// 감싸 목록을 깜빡이지 않고 상세 패널만 로딩 표시한다.
const RestaurantDetailRoute = lazy(() =>
  import('./routes/RestaurantDetailRoute').then((m) => ({ default: m.RestaurantDetailRoute })),
);
const RestaurantsPage = lazy(() =>
  import('./routes/RestaurantsPage').then((m) => ({ default: m.RestaurantsPage })),
);
const RestaurantsV2Page = lazy(() =>
  import('./routes/RestaurantsV2Page').then((m) => ({ default: m.RestaurantsV2Page })),
);
const BusPage = lazy(() => import('./routes/BusPage').then((m) => ({ default: m.BusPage })));
const SubwayPage = lazy(() =>
  import('./routes/SubwayPage').then((m) => ({ default: m.SubwayPage })),
);
const AirQualityPage = lazy(() =>
  import('./routes/AirQualityPage').then((m) => ({ default: m.AirQualityPage })),
);
const WeatherPage = lazy(() =>
  import('./routes/WeatherPage').then((m) => ({ default: m.WeatherPage })),
);
const SeaPage = lazy(() => import('./routes/SeaPage').then((m) => ({ default: m.SeaPage })));
const ParkingPage = lazy(() => import('./routes/ParkingPage').then((m) => ({ default: m.ParkingPage })));
const HikingPage = lazy(() => import('./routes/HikingPage').then((m) => ({ default: m.HikingPage })));
const LifeMapPage = lazy(() =>
  import('./routes/LifeMapPage').then((m) => ({ default: m.LifeMapPage })),
);
const HousingPage = lazy(() =>
  import('./routes/HousingPage').then((m) => ({ default: m.HousingPage })),
);
// 여행로그(AI 허브 71780) 공개 인사이트·코스 추천 — 집계만, 필터는 URL 쿼리.
const TravelInsightsPage = lazy(() =>
  import('./routes/TravelInsightsPage').then((m) => ({ default: m.TravelInsightsPage })),
);
const TravelPlanPage = lazy(() =>
  import('./routes/TravelPlanPage').then((m) => ({ default: m.TravelPlanPage })),
);
const TarotPage = lazy(() => import('./routes/TarotPage').then((m) => ({ default: m.TarotPage })));
const SajuPage = lazy(() => import('./routes/SajuPage').then((m) => ({ default: m.SajuPage })));
const SajuSharedPage = lazy(() => import('./routes/SajuSharedPage').then((m) => ({ default: m.SajuSharedPage })));
const MySajuPage = lazy(() => import('./routes/saju/MySajuPage').then((m) => ({ default: m.MySajuPage })));
const MySajuReadingPage = lazy(() => import('./routes/saju/MySajuReadingPage').then((m) => ({ default: m.MySajuReadingPage })));
const TarotSharedPage = lazy(() =>
  import('./routes/TarotSharedPage').then((m) => ({ default: m.TarotSharedPage })),
);
const MyTarotPage = lazy(() => import('./routes/tarot/MyTarotPage').then((m) => ({ default: m.MyTarotPage })));
const SajuGPage = lazy(() => import('./routes/SajuGPage').then((m) => ({ default: m.SajuGPage })));
const SajuGProfilesPage = lazy(() =>
  import('./routes/SajuGProfilesPage').then((m) => ({ default: m.SajuGProfilesPage })),
);
const SajuGPairPage = lazy(() =>
  import('./routes/SajuGPairPage').then((m) => ({ default: m.SajuGPairPage })),
);
const SajuGSharedPage = lazy(() =>
  import('./routes/SajuGSharedPage').then((m) => ({ default: m.SajuGSharedPage })),
);
const SajuGHistoryPage = lazy(() =>
  import('./routes/SajuGHistoryPage').then((m) => ({ default: m.SajuGHistoryPage })),
);
const MyTarotReadingPage = lazy(() =>
  import('./routes/tarot/MyTarotReadingPage').then((m) => ({ default: m.MyTarotReadingPage })),
);
const SettlementHistoryPage = lazy(() =>
  import('./routes/settlement/SettlementHistoryPage').then((m) => ({
    default: m.SettlementHistoryPage,
  })),
);
const ContactsPage = lazy(() =>
  import('./routes/settlement/ContactsPage').then((m) => ({ default: m.ContactsPage })),
);
const SettlementNewPage = lazy(() =>
  import('./routes/settlement/SettlementNewPage').then((m) => ({ default: m.SettlementNewPage })),
);
const SettlementResultPage = lazy(() =>
  import('./routes/settlement/SettlementResultPage').then((m) => ({
    default: m.SettlementResultPage,
  })),
);
const SharedSettlementPage = lazy(() =>
  import('./routes/settlement/SharedSettlementPage').then((m) => ({
    default: m.SharedSettlementPage,
  })),
);
const VoteNewPage = lazy(() =>
  import('./routes/vote/VoteNewPage').then((m) => ({ default: m.VoteNewPage })),
);
const VotePage = lazy(() =>
  import('./routes/vote/VotePage').then((m) => ({ default: m.VotePage })),
);
// 어드민 전체를 단일 lazy 청크로 — 진입 전엔 0바이트, 진입 시 한 번에 로드.
const AdminRoutes = lazy(() => import('./routes/admin/AdminRoutes'));

// lazy 청크 로딩 폴백 — 중앙 스피너. 페이지 자체 로딩 상태(예: SharedSettlementPage)와
// 같은 모양으로 맞춰, 청크 로드 → 데이터 로드 전환 시 화면이 튀지 않게 한다.
const PageFallback = () => (
  <main className="flex min-h-screen items-center justify-center">
    <Loader2 className="size-5 animate-spin text-muted-foreground" />
  </main>
);

// 로그인이 필요한 화면의 가드는 components/LoginRedirect — /login?next=<지금 주소> + 그 화면의 router state(코스 추천 → 투표
// 만들기의 후보 preset 등)를 실어 보내 로그인 뒤 그대로 돌려준다(2026-12-27, 식단 들머리·건강식단과 같은 부품).

// 인증된 사용자만 — 비로그인은 로그인 화면으로(LoginRedirect). role 검사는 안 함.
// (정산하기는 USER 도 사용 가능)
const RequireUser = ({ children }: { children: React.ReactNode }) => {
  const token = useAuthStore((s) => s.token);
  if (!token) return <LoginRedirect />;
  return <>{children}</>;
};

// 예전 식단 주소 → 새 주소(/meal…). 북마크·열려 있던 탭이 끊기지 않게 기록을 남기지 않고 바꾼다.
const LegacyMealRedirect = () => {
  const { pathname, search } = useLocation();
  return <Navigate to={legacyMealPath(pathname, search)} replace />;
};

// 예전 정산 공유 주소(/share/settlements/:token, 2026-05-30 에 짧은 /s/:token 으로 바뀜) — 이미 퍼진 링크는 서버가 OG 를
// 붙인 index.html 을 그대로 주는데(friendly share-preview) 웹 경로가 없어 흰 화면이었다(2026-12-27). 기록 없이 새 주소로.
const LegacySettlementShareRedirect = () => {
  const { token = '' } = useParams<{ token: string }>();
  const { search, hash } = useLocation();
  return <Navigate to={{ pathname: `/s/${encodeURIComponent(token)}`, search, hash }} replace />;
};

const RequireAdmin = ({ children }: { children: React.ReactNode }) => {
  const token = useAuthStore((s) => s.token);
  const cachedUser = useAuthStore((s) => s.user);
  const me = useCurrentUser();
  const role = me.data?.role ?? cachedUser?.role;

  if (!token) return <LoginRedirect />;
  if (me.isLoading && !cachedUser)
    return (
      <main className="container">
        <p>Loading…</p>
      </main>
    );
  if (role !== 'ADMIN') return <Navigate to="/" replace />;
  return <>{children}</>;
};

export const App = () => {
  // Hydrate user (incl. role) on mount when only token was restored from
  // localStorage — keeps HomePage's admin-link gate honest after reload.
  useCurrentUser();
  // 앱 테마(.dark 클래스 토글과 동일 소스)를 토스트에도 전달 — sonner 가
  // 다크/라이트 배경·텍스트를 맞춘다.
  const themeMode = useThemeStore((s) => s.mode);

  return (
    <>
      {/* 전역 토스트 — 단건 재요약 결과 등 일시적 피드백. richColors 로
          성공/에러 색 구분, 화면 하단 중앙. theme 로 다크/라이트 동기화. */}
      <Toaster position="bottom-center" richColors closeButton theme={themeMode} />
      {/* 화면 오류 경계(바깥) — 레이아웃 밖 화면(공유 정산·투표·로그인·정산 입력)과 PublicLayout 자체까지. 조각을 못 받으면
          한 번만 새로고침, 그 밖엔 다시 시도·홈으로(components/RouteErrorBoundary). 레이아웃 안 화면은 PublicLayout 의 안쪽 경계가
          먼저 받아 상단바가 남는다. 토스트는 경계 밖에 둬 오류 화면에서도 남는다. */}
      <RouteErrorBoundary variant="screen">
        {/* 진행 중 단건 재요약을 전역에서 지켜보다 완료 시 토스트 — 탭/페이지를
            떠나도 동작하도록 App 레벨에 상주. */}
        <ResummarizeToaster />
        {/* 진행 중 공개 질문(AskTab)을 전역에서 지켜보다 완료 시 토스트 + '더보기'.
            답변이 느려 탭/페이지를 떠나도 결과를 놓치지 않게 App 레벨에 상주. */}
        <ReviewAskToaster />
        <Suspense fallback={<PageFallback />}>
          <Routes>
            <Route element={<PublicLayout />}>
              <Route path="/" element={<HomePage />} />
              <Route path="/restaurants" element={<RestaurantsPage />}>
                <Route path=":placeId" element={<RestaurantDetailRoute />} />
              </Route>
              {/* 모바일 시트 패턴 v2 — 데스크톱은 기존 3-column 동일, 모바일은 BottomSheet. */}
              <Route path="/restaurants-v2" element={<RestaurantsV2Page />}>
                <Route path=":placeId" element={<RestaurantDetailRoute />} />
              </Route>
              {/* 공유/SEO 대표 URL — 맛집 지도 화면에서 리스트만 빼고 상세부터 보여준다. */}
              <Route path="/r" element={<RestaurantsV2Page />}>
                <Route path=":placeId" element={<RestaurantDetailRoute />} />
              </Route>
              {/* 서울시 버스 정류장 검색 + 지도. 비로그인 공개 (맛집과 동일 정책). */}
              <Route path="/bus" element={<BusPage />} />
              {/* 수도권 전철 역 검색 + 지도. 버스와 '대중교통' 탭으로 묶인 공개 페이지. */}
              <Route path="/subway" element={<SubwayPage />} />
              {/* 에어코리아 대기정보(측정소·예보) — 공개 페이지, 대중교통과 같은 정책. */}
              <Route path="/air" element={<AirQualityPage />} />
              {/* 기상청 날씨(단기·중기예보) — 공개 페이지, 대기정보와 같은 정책. */}
              <Route path="/weather" element={<WeatherPage />} />
              <Route path="/sea" element={<SeaPage />} />
              {/* 일상지도(전국 CCTV·공중화장실) — 공개 페이지, OL 지도라 lazy. */}
              <Route path="/parking" element={<ParkingPage />} />
              <Route path="/life-map" element={<LifeMapPage />} />
              <Route path="/hiking" element={<HikingPage />} />
              {/* 집값(아파트 실거래가·단지) — 공개 페이지, 일상지도와 같은 지도·시트 골격이라 lazy. */}
              <Route path="/housing" element={<HousingPage />} />
              {/* 여행로그 인사이트·코스 추천 — 집계만(docs/PLAN-tour-log.md). 관리자 전용(2026-12-27) — AI 허브 서면 확인 전까지
                  공개하지 않는다(서버 /tour/public/* 도 관리자만). 비로그인은 로그인 화면, 관리자가 아니면 홈으로. */}
              <Route
                path="/travel/jeju"
                element={
                  <RequireAdmin>
                    <TravelInsightsPage />
                  </RequireAdmin>
                }
              />
              <Route
                path="/travel/plan"
                element={
                  <RequireAdmin>
                    <TravelPlanPage />
                  </RequireAdmin>
                }
              />
              {/* 타로 — 로그인 없이 공개. 3D(three) 가 무거워 lazy, ?embed=1 이면 레이아웃 크롬 없이(앱 WebView). */}
              <Route path="/tarot" element={<TarotPage />} />
              <Route path="/saju-c" element={<SajuPage />} />
              <Route path="/saju-c/s/:token" element={<SajuSharedPage />} />
              <Route
                path="/me/saju-c"
                element={
                  <RequireUser>
                    <MySajuPage />
                  </RequireUser>
                }
              />
              <Route
                path="/me/saju-c/:id"
                element={
                  <RequireUser>
                    <MySajuReadingPage />
                  </RequireUser>
                }
              />
              <Route path="/saju-g" element={<SajuGPage />} />
              <Route path="/saju-g/pair" element={<SajuGPairPage />} />
              <Route path="/me/saju-g/profiles" element={<SajuGProfilesPage />} />
              <Route path="/saju-g/s/:token" element={<SajuGSharedPage />} />
              <Route path="/me/saju-g" element={<SajuGHistoryPage />} />
              <Route path="/me/saju-g/:id" element={<SajuGHistoryPage />} />
              {/* 타로 공유 결과 — 3D 없이 2D 로. OG 는 friendly 가 같은 경로에서 주입. */}
              <Route path="/tarot/s/:token" element={<TarotSharedPage />} />
              {/* 내 타로 기록 — 회원 자동 저장분 목록·상세. 로그인 필수. */}
              <Route
                path="/me/tarot"
                element={
                  <RequireUser>
                    <MyTarotPage />
                  </RequireUser>
                }
              />
              <Route
                path="/me/tarot/:id"
                element={
                  <RequireUser>
                    <MyTarotReadingPage />
                  </RequireUser>
                }
              />
              <Route
                path="/me/settlements"
                element={
                  <RequireUser>
                    <SettlementHistoryPage />
                  </RequireUser>
                }
              />
              <Route
                path="/me/contacts"
                element={
                  <RequireUser>
                    <ContactsPage />
                  </RequireUser>
                }
              />
              {/* 없는 주소 — 상단바를 둔 채 404(예전엔 아무것도 안 그려 흰 화면). 식단(/meal/*)·어드민(/admin/*)은 자기 라우터가
                안쪽 주소를 맡으므로 여기 걸리지 않는다. */}
              <Route path="*" element={<NotFoundPage />} />
            </Route>
            <Route
              path="/restaurants/:placeId/settle/new"
              element={
                <RequireUser>
                  <SettlementNewPage />
                </RequireUser>
              }
            />
            {/* 식당 없이 독립 진입 — Step2 의 차수 카드에서 1차 식당 검색 강제. */}
            <Route
              path="/me/settlements/new"
              element={
                <RequireUser>
                  <SettlementNewPage />
                </RequireUser>
              }
            />
            <Route
              path="/restaurants/:placeId/settle/:id"
              element={
                <RequireUser>
                  <SettlementResultPage />
                </RequireUser>
              }
            />
            {/* 저장된 정산 편집 — 같은 SettlementNewPage 가 id 받으면 edit 모드. */}
            <Route
              path="/restaurants/:placeId/settle/:id/edit"
              element={
                <RequireUser>
                  <SettlementNewPage />
                </RequireUser>
              }
            />
            {/* 내 식단 — 공통 상단바 없이 전용 셸(사이드 메뉴·하단 탭)로 띄우는 하위 사이트. 로그인 필수 — 로그인 전에는 건강식단
              (/meal/stories 목록·이야기·레시피 — 공유 링크로 들어온다)만 셸 없이 열어 준다(MealEntry). 예전 주소(/me/meals?tab=…,
              /me/meals/:id…)는 새 주소로 넘긴다. */}
            <Route path="/meal/*" element={<MealEntry />} />
            <Route path="/me/meals/*" element={<LegacyMealRedirect />} />
            {/* 공유 토큰 read-only 보기 — 인증 불필요. PublicLayout 의 TopBar 도 띄우지
              않아 받는 사람이 단순히 결과만 보게 한다. 짧은 /s/:token 경로. */}
            <Route path="/s/:token" element={<SharedSettlementPage />} />
            <Route path="/share/settlements/:token" element={<LegacySettlementShareRedirect />} />
            {/* 그룹 투표 픽 — 생성은 로그인, 투표는 링크만 있으면 비로그인.
              v6 는 정적 세그먼트(new)가 :token 보다 우선 매칭이라 순서 무관. */}
            <Route
              path="/vote/new"
              element={
                <RequireUser>
                  <VoteNewPage />
                </RequireUser>
              }
            />
            <Route path="/vote/:token" element={<VotePage />} />
            <Route path="/login" element={<LoginPage />} />
            <Route
              path="/admin/*"
              element={
                <RequireAdmin>
                  <AdminRoutes />
                </RequireAdmin>
              }
            />
          </Routes>
        </Suspense>
      </RouteErrorBoundary>
    </>
  );
};
