import { useCallback } from 'react';
import {
  useLocation,
  useMatch,
  useNavigate,
  useOutletContext,
  useParams,
  useSearchParams,
} from 'react-router-dom';
import type { RestaurantFavoritesApi } from '@repo/shared';
import {
  deeperDetailNavState,
  listSearchOf,
  readDetailNavState,
} from '~/components/restaurant/detailNav';
import { PublicRestaurantDetail } from '~/components/restaurant/detail/PublicRestaurantDetail';
import { TAB_ORDER, type TabKey } from '~/components/restaurant/detail/tabs';

const TAB_KEYS = TAB_ORDER.map((t) => t.key) as TabKey[];
const isTabKey = (s: string | null): s is TabKey =>
  s !== null && (TAB_KEYS as string[]).includes(s);

// /restaurants/:placeId 라우트의 상세 outlet. URL ?tab= 으로 탭을 관리한다.
// 탭 전환은 push — 뒤로가기로 직전 탭/식당으로 돌아갈 수 있도록 history 에
// 누적된다. (사용자 요청: 뒤로가기 1회 = 직전 탭)
// /r/:placeId 는 공유/SEO 대표 URL — RestaurantsV2Page 가 리스트를 숨기고
// 지도 + 상세 레이아웃을 제공한다.
// 닫기는 기록을 쌓지 않는다(detailNav) — 목록에서 연 상세는 쌓인 만큼 뒤로, 바로 들어온 상세는 목록으로 바꿔 쓴다.
export const RestaurantDetailRoute = () => {
  const { placeId = '' } = useParams<{ placeId: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  // 즐겨찾기는 부모 페이지(RestaurantsPage/RestaurantsV2Page)가 훅을 1회 호출해
  // Outlet context 로 내려준다 — 여기서 useRestaurantFavorites 를 다시 부르지
  // 않는다(sync 부수효과 중복 방지).
  const favorites = useOutletContext<RestaurantFavoritesApi | undefined>();

  const tabRaw = searchParams.get('tab');
  const tab: TabKey = isTabKey(tabRaw) ? tabRaw : 'home';

  const handleChangeTab = useCallback(
    (next: TabKey) => {
      setSearchParams(
        (prev) => {
          const params = new URLSearchParams(prev);
          if (next === 'home') params.delete('tab');
          else params.set('tab', next);
          return params;
        },
        // 목록에서 연 상세면 쌓인 기록 수를 하나 늘려 실어 둔다 — 닫기가 그만큼 뒤로 간다.
        { state: deeperDetailNavState(location.state) },
      );
    },
    [setSearchParams, location.state],
  );

  // v2 라우트(/restaurants-v2/:placeId) 와 공유 라우트(/r/:placeId) 에서도
  // 동일하게 쓰이므로 닫기 경로를 useMatch 로 분기한다.
  const v2Match = useMatch('/restaurants-v2/:placeId');
  const shareMatch = useMatch('/r/:placeId');
  const basePath = v2Match || shareMatch ? '/restaurants-v2' : '/restaurants';

  const handleClose = useCallback(() => {
    // 리스트 영역으로. 목록에서 들어온 상세는 검색/필터 query 를 보존하되 상세 전용 tab 은 뺀다(다음 가게가 그 탭으로
    // 열리지 않게). 공유 대표 URL 은 목록 query 가 없다.
    const search = shareMatch ? '' : listSearchOf(location.search);
    const nav = readDetailNavState(location.state);
    // 목록에서 연 상세 — 쌓인 만큼 뒤로 가 목록 기록으로 돌아간다(닫은 상세가 뒤로가기로 다시 열리지 않게). 보는 동안
    // 목록 조건이 바뀌었으면 뒤로 가면 옛 조건이 돌아오므로 지금 조건의 목록으로 바꿔 쓴다.
    if (nav && nav.listSearch === search) {
      navigate(-nav.listDepth);
      return;
    }
    // 바로 들어온 상세(랭킹·즐겨찾기·공유 링크 등) — 밑에 목록 기록이 없으니 지금 기록을 목록으로 바꿔 쓴다.
    navigate({ pathname: basePath, search }, { replace: true });
  }, [navigate, basePath, shareMatch, location.search, location.state]);

  if (!placeId) return null;
  return (
    <PublicRestaurantDetail
      key={placeId}
      placeId={placeId}
      onClose={handleClose}
      tab={tab}
      onChangeTab={handleChangeTab}
      favoritesApi={favorites}
    />
  );
};
