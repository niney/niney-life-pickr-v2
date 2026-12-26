import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type {
  BusArrivalItemType,
  BusNearbyItemType,
  BusPositionItemType,
  BusStationItemType,
} from '@repo/api-contract';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import {
  busRouteTypeColor,
  buildSubwayStationMarkerDataUrl,
  parseLatLngParam,
  roundCoord,
} from '@repo/utils';
import {
  ApiError,
  useAirLocation,
  useBusFavorites,
  useBusNearbyStations,
  useBusPositions,
  useBusRouteDetail,
  useBusStation,
  useBusStationArrivals,
  useBusStationSearch,
  useBusStationsRefresh,
  useSubwayFavorites,
  useSubwayNearbyStations,
} from '@repo/shared';
import { usePublicLayout } from '~/components/PublicLayout';
import { BusArrivalPanel } from '~/components/bus/BusArrivalPanel';
import { busErrorText } from '~/components/bus/busErrorText';
import { busRouteShortName } from '~/components/bus/busRouteLabel';
import {
  BusStationList,
  BusStationListBody,
  BusStationSearchBar,
} from '~/components/bus/BusStationList';
import { BusStationPending, type BusStationPendingState } from '~/components/bus/BusStationPending';
import { BusStationsMap } from '~/components/bus/BusStationsMap';
import type { MapMarker } from '~/components/restaurant/MapCanvas';
import { BottomSheet } from '~/components/sheet/BottomSheet';
import { SHEET_PEEK_HEIGHT, useMapSheets } from '~/components/sheet/useMapSheets';
import { useTransitCrossShowStore } from '~/stores/transitCrossShowStore';
import { TransitGeoNotice } from '~/components/transit/TransitGeoNotice';
import { TransitTabs } from '~/components/transit/TransitTabs';
import {
  requestTransitPosition,
  transitMapCenter,
  type TransitGeoError,
} from '~/components/transit/transitGeo';
import {
  TransitFavoritesSection,
  type TransitFavTarget,
} from '~/components/transit/TransitFavoritesSection';
import { SubwayCrossSection } from '~/components/transit/CrossSearchSection';
import { useDebounced } from '~/lib/useDebounced';
import { useIsDesktopXl } from '~/lib/useMediaQuery';
import { cn } from '~/lib/utils';

// 라이브 검색 쿼리 디바운스(2026-12-27) — 정류장 검색이 서버 정류소 자료에서 먼저 끝나(서울시 API 한도 안 씀) 지하철
// 탭처럼 입력하면 바로 찾는다. 일상지도 지역 이동 상자와 같은 250ms — 조합 단계마다 요청·지도 fit 이 나가지 않게
// 입력(qInput)은 즉시, 쿼리 값만 늦춘다.
const SEARCH_DEBOUNCE_MS = 250;

// 주변 정류장 반경(m) — 서버 기본 500·상한 1000(BusNearbyQuery). 500m 안이 비면 한 번 1km 로 넓힐 수 있다.
const NEAR_RADIUS_M = 500;
const NEAR_WIDE_RADIUS_M = 1000;

// 빈 결과의 안정 참조 — 매 렌더 새 `[]` 를 만들면 지도 items·vehicles 가 identity 만으로 바뀐 것처럼
// 보여, 페이지가 리렌더될 때마다(도착 30초·위치 15초 폴링) 마커를 전부 다시 만들고 fitToMarkers 가
// 재발화한다(지도를 옮겨도 끌려감). SubwayPage 의 EMPTY_GROUPS 와 같은 규율.
const EMPTY_STATIONS: BusStationItemType[] = [];
const EMPTY_NEAR_STATIONS: BusNearbyItemType[] = [];
const EMPTY_VEHICLES: BusPositionItemType[] = [];

// 데스크톱 subBar 자리표시 — 종전엔 CSS 로 숨긴 subBar(탭+검색행)를 데스크톱에도 등록해, 상단바가 그
// 래퍼의 구분선(1px)만큼 높았다. 탭·검색행은 이제 본문에 한 벌만 두되, 상단바 모양은 종전과 같게 내용
// 없는 자리표시를 등록한다(null 로 두면 일상지도·집값처럼 구분선이 한 줄로 얇아진다).
const DESKTOP_SUBBAR = <span hidden />;

// 겸표시(지하철역) 마커 아이콘 — 자기 정류장(파랑)과 즉시 구분되는 지하철 톤
// (청록, 환승역 이중 링). 기존 지하철 역 마커 빌더 재사용(신규 아이콘 없음).
// 겸표시는 선택 개념이 없어 selectedSrc 도 같은 URL.
const SUBWAY_OVERLAY_URL = buildSubwayStationMarkerDataUrl({ selected: false, transfer: false });
const SUBWAY_OVERLAY_TRANSFER_URL = buildSubwayStationMarkerDataUrl({
  selected: false,
  transfer: true,
});

// 서울시 버스 정류장 검색 + 지도 + 실시간 도착정보. 검색어(q)·선택 정류장(stId)·
// 선택 노선(routeId)·주변 좌표(near)를 URL 에 동기화 — 새로고침/공유 시 같은 화면
// 복원. 검색은 입력하면 바로(디바운스 — 서버 정류소 자료라 한도 안 씀, 2026-12-27), 실시간 폴링은 선택 시에만 —
// 서울시 API 일 한도 보호 정책이 클라이언트 UX 까지 관통한다.
export const BusPage = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const stId = searchParams.get('stId');
  const routeId = searchParams.get('routeId');

  // 검색 입력의 진실은 로컬 state — URL q 는 쓰기 전용 미러다(지하철 탭과 같은 이유: URL 을 input value 에 직결하면
  // 라우터 리렌더가 한글 IME 조합을 리셋한다). 초기값만 URL 에서 복원해 딥링크/새로고침을 살린다.
  const [qInput, setQInput] = useState(() => searchParams.get('q') ?? '');
  // 확정 검색어(Enter/검색 버튼) — 상대 도메인(지하철) 크로스 조회의 기준. 라이브 검색과 별개 채널이며, 마운트 시
  // URL q 가 있으면(딥링크·크로스 섹션 '모두 보기') 제출된 것으로 본다. URL 에는 넣지 않는다.
  const [submittedQ, setSubmittedQ] = useState(() => {
    const urlQ = searchParams.get('q') ?? '';
    return urlQ.trim().length >= 2 ? urlQ : '';
  });

  // 주변 모드 — near 파라미터가 유효 좌표일 때. 키워드(q)와 배타이며, URL 이
  // 유일 진실이라 새로고침/딥링크 시 Geolocation 재요청 없이 좌표로 복원된다.
  // near 형식/범위 불통과(딥링크·수동 편집 쓰레기 값)는 null → 키워드 모드.
  // 원문 문자열 키로 메모 — 매 렌더 새 좌표 객체가 지도 기준점(myLocation)으로 내려가면 마커 memo 와
  // fit effect 가 렌더마다 다시 돈다.
  const nearRaw = searchParams.get('near');
  const near = useMemo(() => parseLatLngParam(nearRaw), [nearRaw]);
  const nearMode = near !== null;

  // 모바일 시트 스냅 조율 — 정류장(stId)이 잡히면 목록 시트 peek·숨김, 도착 패널을 상세 시트 half 로.
  // 검색어/주변 모드로 진입(딥링크)했으면 목록 시트를 half 로 시작해 결과가 바로 보이게.
  // (React Compiler 메모 검증 때문에 useState 선언들보다 앞에 둔다 — 뒤에 두면 setter 들을 반응값으로 본다.)
  const { listSnap, setListSnap, detailSnap, setDetailSnap, listHidden } = useMapSheets(stId !== null, {
    initialListSnap: qInput.trim().length >= 2 || nearMode ? 'half' : 'peek',
  });

  // Geolocation 실패 종류(권한 거부/타임아웃/미지원/비보안) — 좌표를 못 얻으면 URL 을 바꾸지 않으므로 이 로컬 상태로만
  // 목록 맨 위 한 줄(TransitGeoNotice)에 알린다.
  const [geoError, setGeoError] = useState<TransitGeoError | null>(null);

  // 이름 검색의 '가까운 순' 기준점 — 주변 모드에서 이름을 치기 시작하면 그 기준점(내 위치·재검색 지점)을 넘긴다
  // (서버가 결과를 그 지점에서 가까운 순으로 늘어세운다). 입력을 비우거나 새 주변 조회를 하면 해제.
  const [searchNear, setSearchNear] = useState<{ lat: number; lng: number } | null>(null);

  // 주변 조회 반경(m) — 기본 500, 빈 결과에서 '1km 로 넓히기'를 누르면 1000. 새 지점을 명시하면(📍·재검색·검색어)
  // 기본으로 돌린다. 지도 자동 재조회는 넓힌 반경을 그대로 쓴다.
  const [nearRadius, setNearRadius] = useState(NEAR_RADIUS_M);

  // 한 번 그린 선택 정류장 — 그 정류장을 품던 출처(즐겨찾기 등)가 사라져도(별 끄기) 패널이 같은 정류장을 계속 그리게
  // 기억한다(2026-12-27). 정류소는 사실상 정적이라 같은 stId 면 그대로 쓴다.
  const [pinnedStation, setPinnedStation] = useState<BusStationItemType | null>(null);

  // 지도 자동 재조회 좌표 — 줌이 가까운 상태에서 패닝이 끝나면 지도가 알아서
  // 넘겨준다. URL(near)은 명시 액션의 몫이라 건드리지 않는다 — history 오염
  // 방지, 새로고침 시 마지막 명시 지점으로 복원. 명시 액션 시 null 로 리셋.
  const [autoNear, setAutoNear] = useState<{ lat: number; lng: number } | null>(null);

  // 도착 행 '다음 버스 따라가기' 요청(2026-12-27) — 로컬 상태(URL 미포함, 지하철 '지도에서 보기'와 같다). at = 요청
  // 시각: 매 탭을 새 요청으로 가르고(지도가 nonce 로 쓴다), 그 뒤에 받은 위치 응답에도 차량이 없으면 '찾지 못함'으로
  // 본다. found = 위치 응답에서 한 번이라도 찾았는지 — 찾은 뒤 운행을 마쳐 사라지는 건 지도가 따로 알린다.
  const [followReq, setFollowReq] = useState<{
    busRouteId: string;
    vehId: string;
    at: number;
    found: boolean;
  } | null>(null);
  // 실제 조회·기준점 마커에 쓰는 좌표 — 자동 조회가 있으면 그쪽이 우선.
  const effectiveNear = nearMode ? (autoNear ?? near) : null;

  // ── 통합 겸표시(지하철역) — 주변 모드에 상대 도메인 마커를 함께 ─────────────
  const crossShow = useTransitCrossShowStore((s) => s.show);
  // 토글 칩 노출·조회 조건 = 주변 모드 && 노선 보기(집중) 아님. 버스 따라가기는
  // 노선 추적 중에만 발생하므로 routeId === null 로 함께 커버된다.
  const crossToggleVisible = nearMode && routeId === null;
  // 주변 모드일 때만 enabled(집중 모드/키워드 모드에선 조회·표시 모두 없음). 토글
  // off 여도 조회는 해둔다 — 지하철 nearby 는 로컬 DB(쿼터 0)라 켤 때 즉시 표시.
  const crossNear = crossToggleVisible ? effectiveNear : null;
  const subwayNearby = useSubwayNearbyStations(crossNear?.lat ?? null, crossNear?.lng ?? null);
  // 표시는 토글 on 일 때만. MapCanvas 오버레이(별도 소스)라 자기 정류장 fit 을
  // 넓히지 않는다. id 는 'x-subway:' prefix — 클릭 시 지하철 탭 딥링크로 라우팅.
  const overlayMarkers = useMemo<MapMarker[] | undefined>(() => {
    if (!crossToggleVisible || !crossShow) return undefined;
    return (subwayNearby.data?.items ?? []).map((g) => {
      const transfer = g.lines.length >= 2;
      const src = transfer ? SUBWAY_OVERLAY_TRANSFER_URL : SUBWAY_OVERLAY_URL;
      return { id: `x-subway:${g.id}`, lat: g.lat, lng: g.lng, icon: { src, selectedSrc: src } };
    });
  }, [crossToggleVisible, crossShow, subwayNearby.data]);

  // 겸표시(지하철역) 클릭 → 지하철 탭 딥링크. near 는 현재 기준점 그대로 넘겨 상대
  // 탭도 주변 모드로 이어진다(12차 SubwayNearbyBusSection 의 /bus 딥링크 대칭).
  const handleOverlaySelect = useCallback(
    (id: string) => {
      const stationId = id.slice('x-subway:'.length);
      const c = effectiveNear;
      const nearQ = c ? `near=${roundCoord(c.lat)},${roundCoord(c.lng)}&` : '';
      navigate(`/subway?${nearQ}stn=${encodeURIComponent(stationId)}`);
    },
    [navigate, effectiveNear],
  );

  // 통합 헤더(TopBar+subBar) 실측 높이 — 데스크톱은 루트 높이를 viewport 잔여분으로 고정해
  // 지도/리스트가 내부 스크롤로만 동작하게 하고, 모바일은 시트의 topOffset·지도 fixed top 으로.
  const { setSubBar, headerHeight } = usePublicLayout();
  // 레이아웃 분기 — CSS 이중 마운트(hidden xl:flex / xl:hidden)가 아니라 JS(useIsDesktopXl)로 가른다.
  // 지도(OL 인스턴스·차량 tween)·패널·시트를 한 벌만 마운트하기 위함(LifeMapPage·HousingPage 와 같은 패턴).
  const isDesktop = useIsDesktopXl();

  const setParam = useCallback(
    (key: string, value: string | null) => {
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          if (value === null || value === '') next.delete(key);
          else next.set(key, value);
          return next;
        },
        { replace: true },
      );
    },
    [setSearchParams],
  );

  // 라이브 검색 — 입력(qInput)은 즉시, 실제 쿼리는 디바운스한 값으로(조합 단계마다 요청·지도 fit 이 나가지 않게).
  const searchQ = useDebounced(qInput, SEARCH_DEBOUNCE_MS);
  const search = useBusStationSearch(searchQ, searchNear);
  const refresh = useBusStationsRefresh();
  // 즐겨찾기 — 게스트/로그인 하이브리드. 로그인 직후 게스트 저장분을 서버로
  // 1회 병합하는 부수효과도 이 훅이 담당(BusPage 에서 단 한 번만 호출).
  const favorites = useBusFavorites();
  // 통합 즐겨찾기 섹션은 양 도메인을 함께 보여준다 — 지하철 즐겨찾기도 여기서
  // 읽는다(각 훅은 페이지당 1회 호출 규칙, BusPage 에선 이 한 번뿐).
  const subwayFavorites = useSubwayFavorites();
  const hasFavorites =
    favorites.stations.length > 0 ||
    favorites.routes.length > 0 ||
    subwayFavorites.stations.length > 0 ||
    subwayFavorites.lines.length > 0;

  // 소비 게이트 — 유효 검색어(2~50자, 훅 enabled 와 동일 조건)가 아닐 때는
  // 캐시에 남은 이전 응답을 마커·배너로 흘리지 않는다. 입력을 2자 밑으로 지운 순간에는 디바운스가 따라오기
  // 전이라도 바로 비운다(입력값도 함께 본다).
  const liveQ = qInput.trim();
  const trimmedQ = searchQ.trim();
  const hasQ = trimmedQ.length >= 2 && trimmedQ.length <= 50 && liveQ.length >= 2;
  const items = hasQ ? (search.data?.items ?? EMPTY_STATIONS) : EMPTY_STATIONS;
  const total = hasQ ? (search.data?.total ?? 0) : 0;
  const fetchedAt = hasQ ? (search.data?.fetchedAt ?? null) : null;
  // 응답 출처 — db(서버 정류소 자료)면 갱신 시각·강제 새로고침을 숨긴다.
  const searchSource = hasQ ? (search.data?.source ?? null) : null;
  // 서울시 API 실패로 만료 캐시를 반환한 응답 — 메타 행 경고 배지용.
  const stale = searchSource === 'stale';

  // 재검색(새 키 + placeholder 표시) 중에도 진행 표시 — placeholder 를 띄운
  // 페치는 isLoading 이 false 라 별도로 본다. 디바운스 대기 중(입력이 아직 쿼리에 반영되기 전)도 '검색 중' —
  // 그 사이 목록이 "검색 결과가 없습니다" 로 잠깐 바뀌지 않는다.
  const searching =
    (liveQ.length >= 2 && liveQ !== trimmedQ) ||
    search.isLoading ||
    (search.isFetching && search.isPlaceholderData);

  // 주변 정류장 — near(또는 자동 재조회) 좌표가 있을 때만 호출(훅 enabled 가드).
  // 좌표는 URL 에서 복원 → Geolocation 재요청 없이 딥링크 동작. 기본 반경이면 radius 를 넘기지 않는다(다른 화면의
  // 주변 조회와 같은 캐시 키).
  const nearby = useBusNearbyStations(
    effectiveNear?.lat ?? null,
    effectiveNear?.lng ?? null,
    nearRadius === NEAR_RADIUS_M ? undefined : nearRadius,
  );
  const nearItems = nearMode ? (nearby.data?.items ?? EMPTY_NEAR_STATIONS) : EMPTY_NEAR_STATIONS;
  const nearSearching =
    nearby.isLoading || (nearby.isFetching && nearby.isPlaceholderData);

  // ── 활성 소스 — 주변 모드면 nearby, 아니면 검색. 이 아래 로직(선택/지도/도착)은
  //    소스만 다를 뿐 동일하게 흐른다. ──────────────────────────────────────────
  const activeItems = nearMode ? nearItems : items;
  const activeTotal = nearMode ? (nearby.data?.total ?? 0) : total;
  const activeFetchedAt = nearMode ? (nearby.data?.fetchedAt ?? null) : fetchedAt;
  const activeLoading = nearMode ? nearSearching : searching;
  const activeError = nearMode ? nearby.isError : search.isError;
  const activeSuccess = nearMode ? nearby.isSuccess : search.isSuccess;
  const activePlaceholder = nearMode
    ? nearby.isPlaceholderData
    : search.isPlaceholderData;

  // 지도 마커 누적 — 주변 모드에서 자동 재조회로 결과가 교체될 때 이전 지점
  // 마커까지 사라지면 이동 중 화면이 간헐적으로 비어 보인다. 지도에는 이번
  // 주변 세션의 합집합을 유지하고(리스트는 현재 지점 결과만), 모드 이탈 시
  // 리셋한다. ref 는 렌더 간 누적 저장소 — useMemo 안에서만 갱신.
  const accumRef = useRef(new Map<string, BusStationItemType>());
  // 명시 액션(📍/재검색 버튼)으로 URL near 가 바뀌면 누적을 비운다 — 안 비우면
  // 직후 fitToMarkers 가 이전 지점 마커까지 포함해 크게 줌아웃된다.
  const prevNearRawRef = useRef(nearRaw);
  const mapItems = useMemo(() => {
    if (!nearMode) {
      accumRef.current = new Map();
      return items;
    }
    if (prevNearRawRef.current !== nearRaw) {
      prevNearRawRef.current = nearRaw;
      accumRef.current = new Map();
    }
    const acc = accumRef.current;
    for (const it of nearItems) acc.set(it.stId, it);
    // 무한 성장 방지 — 상한 초과 시 현재 지점 결과만 남기고 리셋.
    if (acc.size > 600) {
      accumRef.current = new Map(nearItems.map((it) => [it.stId, it]));
    }
    return [...accumRef.current.values()];
  }, [nearMode, nearRaw, nearItems, items]);

  // 선택 정류장(stId)이 확정된 결과에 없음(다른 검색어로 재검색 등) — 안내만
  // 하고 URL 은 건드리지 않는다. placeholder 표시 중에는 판정 보류.
  // 주변 모드는 지도 누적(mapItems)에 있으면 유효 — 누적 마커 클릭도 선택이다.
  const selectedMissing =
    stId !== null &&
    (nearMode || hasQ) &&
    activeSuccess &&
    !activePlaceholder &&
    !mapItems.some((it) => it.stId === stId);

  // 라이브 검색 입력 — 로컬 state 를 먼저 갱신(IME 안전한 input 진실)하고, URL q 는 그 뒤에 replace 로 미러링한다.
  // q 교체 + 이전 선택(stId/routeId) 해제를 한 번의 history 교체로(setParam 2회 호출은 함수형 updater 가 같은 렌더의
  // searchParams 를 두 번 읽어 첫 변경이 유실될 수 있다). 검색어는 주변 모드와 배타라 near 를 지운다 — 그 기준점은
  // 이름을 치기 시작한 순간 '가까운 순' 기준(searchNear)으로 넘긴다.
  const handleChangeQ = useCallback(
    (next: string) => {
      setQInput(next);
      if (next.trim() === '') {
        // 검색 모드 이탈 — 확정 검색어(크로스 섹션)·기준점도 비운다.
        setSubmittedQ('');
        setSearchNear(null);
      } else if (effectiveNear) {
        setSearchNear(effectiveNear);
      }
      setGeoError(null);
      setAutoNear(null);
      setNearRadius(NEAR_RADIUS_M);
      setSearchParams(
        (prev) => {
          const sp = new URLSearchParams(prev);
          if (next) sp.set('q', next);
          else sp.delete('q');
          sp.delete('near');
          sp.delete('stId');
          sp.delete('routeId');
          return sp;
        },
        { replace: true },
      );
      if (next.trim()) setListSnap((s) => (s === 'peek' ? 'half' : s));
    },
    [effectiveNear, setSearchParams, setListSnap],
  );

  // Enter/검색 버튼 — 지금 검색어를 확정해 지하철 크로스 조회를 띄운다(라이브 정류장 검색과는 별개 채널, 2자 미만이면
  // 크로스 게이트가 거른다 — 지하철 탭의 버스 크로스와 대칭).
  const handleSubmitQ = useCallback(() => setSubmittedQ(qInput), [qInput]);

  // 주변 모드로 — 정한 지점(내 위치·지도 중심·저장한 내 위치·'이 위치에서 재검색')에서 찾는다. 기준점이 내 위치(GPS)가
  // 아닐 수 있지만 파란 점 마커의 의미는 '조회 기준점'으로 통일한다. 검색어·이전 선택(stId/routeId)은 새 영역과 무관해
  // 함께 지운다(near↔q 배타 — 입력이 남으면 다음 타이핑 없이도 검색 잔상이 될 수 있다). 새 지점이라 반경도 기본으로.
  const enterNearAt = useCallback(
    (center: { lat: number; lng: number }) => {
      setGeoError(null);
      setAutoNear(null);
      setQInput('');
      setSubmittedQ('');
      setSearchNear(null);
      setNearRadius(NEAR_RADIUS_M);
      setSearchParams(
        (prev) => {
          const sp = new URLSearchParams(prev);
          sp.set('near', `${roundCoord(center.lat)},${roundCoord(center.lng)}`);
          sp.delete('q');
          sp.delete('stId');
          sp.delete('routeId');
          return sp;
        },
        { replace: true },
      );
      setListSnap((s) => (s === 'peek' ? 'half' : s));
    },
    [setSearchParams, setListSnap],
  );

  // '주변 정류장' 버튼 — Geolocation 으로 좌표를 얻어 near 모드로. 실패하면 목록 맨 위 한 줄 안내(TransitGeoNotice)에
  // 지도 중심·저장한 내 위치에서 찾는 단추를 둔다 — URL 은 그대로.
  const handleNearby = useCallback(() => {
    setGeoError(null);
    setAutoNear(null);
    requestTransitPosition(enterNearAt, (error) => {
      setGeoError(error);
      // 모바일 목록 시트가 내려가 있으면 그 한 줄이 안 보인다 — 반쯤 올린다.
      setListSnap((s) => (s === 'peek' ? 'half' : s));
    });
  }, [enterNearAt, setListSnap]);

  // '이 위치에서 재검색'(지도 단추) — 지도 중심으로 near 를 교체.
  const handleResearchAt = enterNearAt;

  // 위치를 못 받았을 때의 대안(2026-12-27) — 지금 지도 중심 / 저장한 내 위치(날씨·대기와 공유, 있을 때만)에서 찾는다.
  const savedLocation = useAirLocation().location;
  const handleNearMapCenter = useCallback(() => enterNearAt(transitMapCenter()), [enterNearAt]);
  const handleNearSaved = useMemo(
    () => (savedLocation ? () => enterNearAt({ lat: savedLocation.lat, lng: savedLocation.lng }) : undefined),
    [savedLocation, enterNearAt],
  );

  // 지도 자동 재조회 — 줌이 가까운 상태의 패닝 종료 시 지도에서 호출. URL 은
  // 건드리지 않고 로컬 좌표만 교체 → 리스트/마커가 새 지점 기준으로 갱신된다.
  const handleAutoResearchAt = useCallback((center: { lat: number; lng: number }) => {
    setAutoNear({ lat: roundCoord(center.lat), lng: roundCoord(center.lng) });
  }, []);

  // 주변 모드 해제 — near/geoError 제거하고 검색(키워드) 화면으로 복귀.
  const handleClearNear = useCallback(() => {
    setGeoError(null);
    setAutoNear(null);
    setNearRadius(NEAR_RADIUS_M);
    setSearchParams(
      (prev) => {
        const sp = new URLSearchParams(prev);
        sp.delete('near');
        sp.delete('stId');
        sp.delete('routeId');
        return sp;
      },
      { replace: true },
    );
  }, [setSearchParams]);

  // 추적 노선의 경유 정류소 stId 집합 — handleSelect 가 클릭 시점에 읽어(ref)
  // 정류장 전환이 '노선 위 이동'인지 판정한다. 값은 routeDetail 확정 후 아래에서
  // 갱신(MapCanvas 의 latest-value ref 패턴과 동일하게 렌더 중 대입).
  const routeStationIdsRef = useRef<Set<string>>(new Set());

  // 정류장 선택 — 다른 정류장으로 바뀌면 노선 선택(routeId)은 보통 의미가 없어
  // 해제한다. 단 새 정류장이 추적 중 노선의 경유 정류소면(노선 점 클릭 등)
  // routeId 를 유지 — 노선 위를 정류장 단위로 이어 탐색할 수 있게(도착정보에도
  // 그 노선이 있어 staOrd 윈도우가 자연 갱신).
  const handleSelect = useCallback(
    (id: string) => {
      setSearchParams(
        (prev) => {
          const sp = new URLSearchParams(prev);
          if (sp.get('stId') !== id) {
            const staysOnRoute =
              sp.get('routeId') !== null && routeStationIdsRef.current.has(id);
            if (!staysOnRoute) sp.delete('routeId');
          }
          sp.set('stId', id);
          return sp;
        },
        { replace: true },
      );
    },
    [setSearchParams],
  );

  // 즐겨찾는 버스 선택 — 정류장 + 노선을 한 번에 설정(도착 패널 + 지도 추적).
  // 즐겨찾기 섹션은 초기 화면(q/near 없음)에서만 노출되므로 q/near 는 이미 비어
  // 있다 — 별도 정리 없이 stId/routeId 만 세팅한다.
  const handleSelectFavoriteRoute = useCallback(
    (favStId: string, busRouteId: string) => {
      setFollowReq(null);
      setSearchParams(
        (prev) => {
          const sp = new URLSearchParams(prev);
          sp.set('stId', favStId);
          sp.set('routeId', busRouteId);
          return sp;
        },
        { replace: true },
      );
    },
    [setSearchParams],
  );

  // 통합 즐겨찾기 '이동' — 버스 항목은 기존 in-page 핸들러(동일 URL 계약)로
  // 재사용하고, 지하철 항목은 지하철 탭으로 navigate(stn 딥링크). 새 URL 시맨틱을
  // 만들지 않는다.
  const handleFavNavigate = useCallback(
    (t: TransitFavTarget) => {
      switch (t.kind) {
        case 'bus-station':
          handleSelect(t.stId);
          break;
        case 'bus-route':
          handleSelectFavoriteRoute(t.stId, t.busRouteId);
          break;
        case 'subway-station':
        case 'subway-line':
          navigate({
            pathname: '/subway',
            search: `?${new URLSearchParams({ stn: t.stationId })}`,
          });
          break;
      }
    },
    [handleSelect, handleSelectFavoriteRoute, navigate],
  );

  // '← 목록' — 정류장/노선 선택을 한 번에 해제해 검색 목록으로 복귀.
  const handleBack = useCallback(() => {
    setSearchParams(
      (prev) => {
        const sp = new URLSearchParams(prev);
        sp.delete('stId');
        sp.delete('routeId');
        return sp;
      },
      { replace: true },
    );
  }, [setSearchParams]);

  // 노선 행 클릭 — 재클릭 시 해제(토글). 앞서 건 '다음 버스 따라가기' 요청은 비운다 — 못 찾은 채 남은 요청이 노선을
  // 다시 켰을 때 뒤늦게 따라가기를 걸지 않게.
  const handleToggleRoute = useCallback(
    (id: string) => {
      setFollowReq(null);
      setParam('routeId', id === routeId ? null : id);
    },
    [setParam, routeId],
  );

  // '다음 버스 따라가기' — 그 노선을 추적(routeId, 이미 추적 중이면 그대로)하고 첫 도착 차량(first.vehId)을 지도가
  // 따라가게 요청한다. 위치 폴링(하루 한도)은 노선 추적이 켜질 때만 돈다 — 이 누름이 곧 사용자의 선택이다. 모바일은
  // 상세 시트를 내린다(따라가는 버스는 지도 한가운데라 반쯤 올라온 시트에 가린다).
  const handleFollowNext = useCallback(
    (item: BusArrivalItemType) => {
      const vehId = item.first?.vehId;
      if (!vehId) return;
      setFollowReq({ busRouteId: item.busRouteId, vehId, at: Date.now(), found: false });
      setParam('routeId', item.busRouteId);
      if (!isDesktop) setDetailSnap('peek');
    },
    [setParam, isDesktop, setDetailSnap],
  );

  const { mutate: refreshMutate, isPending: refreshPending } = refresh;
  const { refetch: nearbyRefetch } = nearby;
  const { refetch: searchRefetch } = search;
  // 강제 새로고침 — 메타 행 단추(서울시 API 로 보탠 결과에만 보인다). 주변 모드에는 이 단추가 없다.
  const handleForceRefresh = useCallback(() => {
    if (nearMode) return;
    const t = searchQ.trim();
    // isPending 가드 — 연타로 서울시 API 를 중복 호출하지 않는다.
    if (t.length < 2 || t.length > 50 || refreshPending) return;
    refreshMutate({ q: t, near: searchNear }, {
      // source!=='api' = 서버 60초 스로틀로 실제 재호출이 생략된 응답.
      // 웹 전용 피드백이라 shared 훅이 아닌 여기서 처리.
      onSuccess: (data) => {
        if (data.source !== 'api') toast.info('잠시 후 다시 시도해 주세요.');
      },
      onError: () => {
        toast.error('새로고침에 실패했어요. 잠시 후 다시 시도해 주세요.');
      },
    });
  }, [nearMode, searchQ, searchNear, refreshMutate, refreshPending]);

  // 실패 화면 '재시도' — 같은 조회를 다시 부른다. 예전엔 검색 재시도가 강제 재조회(force)라 한도 소진이면 같은 503 만
  // 다시 받았다 — 이제 보통 조회라 서버 자료로 찾을 수 있으면 그것으로, 쿨다운이 풀렸으면 서울시 API 로 다시 받는다.
  const handleRetry = useCallback(() => {
    if (nearMode) void nearbyRefetch();
    else void searchRefetch();
  }, [nearMode, nearbyRefetch, searchRefetch]);

  // 주변 빈 결과의 '1km 로 넓히기' — 이미 넓혔으면 단추 없음.
  const widenRadius = nearRadius < NEAR_WIDE_RADIUS_M ? NEAR_WIDE_RADIUS_M : null;
  const handleWidenNear = useCallback(() => setNearRadius(NEAR_WIDE_RADIUS_M), []);

  // 노선 보기(추적 중) — 선택 노선의 형상 + 경유 정류소 + 기본정보. 형상이
  // 정적이라 24h 캐시·폴링 없음. routeId 선택 시에만 조회.
  const routeDetail = useBusRouteDetail(routeId);
  // 카드용 노선 기본정보 — 미추적/로딩/실패면 null(패널이 카드 생략).
  const routeInfo = routeId ? (routeDetail.data?.info ?? null) : null;
  // 노선색 — 유형 코드 매핑. 형상 폴리라인과 경유지 점이 같은 색을 공유한다.
  const routeColor = routeDetail.data
    ? busRouteTypeColor(routeDetail.data.info.routeType)
    : '#6b7280';
  // 지도 폴리라인 — 점 2개 미만이면 null. 참조 안정화(memo)로 1,986점 LineString
  // 을 매 렌더 재생성하지 않는다.
  const routeLine = useMemo(() => {
    if (!routeId || !routeDetail.data || routeDetail.data.path.length < 2) return null;
    return { points: routeDetail.data.path, color: routeColor };
  }, [routeId, routeDetail.data, routeColor]);
  // 경유 정류소 — 추적 중일 때만 지도 점 마커로.
  const routeStops = routeId ? routeDetail.data?.stations : undefined;
  // handleSelect(클릭 시점)가 읽을 경유 정류소 stId 집합을 최신화.
  routeStationIdsRef.current = useMemo(
    () => new Set((routeDetail.data?.stations ?? []).map((s) => s.stId)),
    [routeDetail.data],
  );

  // 선택 정류장 실체(이 화면이 가진 것) — 현재 결과에 있으면 그것으로 도착정보 뷰로 전환한다.
  // 활성 결과(검색/주변)에 없더라도 즐겨찾기 스냅샷(정류장 또는 노선), 나아가
  // 노선 보기 경유 정류소 스냅샷에 있으면 그 값으로 복원 — 즐겨찾기/노선 점으로
  // 진입한 stId 는 검색 목록에 없기 때문. 활성 결과가 항상 먼저 이기므로 기존
  // 검색/딥링크 동작은 바뀌지 않는다. 다 없으면 null — 아래에서 기억해 둔 것·서버 자료로 되살린다.
  const localStation = useMemo<BusStationItemType | null>(() => {
    if (stId === null) return null;
    const fromActive = mapItems.find((it) => it.stId === stId);
    if (fromActive) return fromActive;
    const favStation = favorites.stations.find((s) => s.stId === stId);
    if (favStation) return favStation;
    // 노선 즐겨찾기 스냅샷도 정류장 정보를 품고 있어 폴백 소스가 된다
    // (그 정류장이 즐겨찾기에 없을 수 있음). name 은 stationName 스냅샷.
    const favRoute = favorites.routes.find((r) => r.stId === stId);
    if (favRoute) {
      return {
        stId: favRoute.stId,
        arsId: favRoute.arsId,
        name: favRoute.stationName,
        lat: favRoute.lat,
        lng: favRoute.lng,
      };
    }
    // 노선 경유지 점 클릭으로 목록에 없는 정류장 선택 시 도착 패널이 살아야 한다.
    const routeStation = routeDetail.data?.stations.find((s) => s.stId === stId);
    if (routeStation) {
      return {
        stId: routeStation.stId,
        arsId: routeStation.arsId,
        name: routeStation.name,
        lat: routeStation.lat,
        lng: routeStation.lng,
      };
    }
    return null;
  }, [stId, mapItems, favorites.stations, favorites.routes, routeDetail.data]);

  // 이 화면에 없는 stId(다른 기기에서 연 /bus?stId=·즐겨찾기 별을 끈 정류장) — 한 번 그린 정류장이면 그것을(pinned),
  // 처음 보는 것이면 서버 정류소 자료에서 찾는다(2026-12-27). 검색·주변 결과나 노선을 받는 중이면 거기서 나올 수
  // 있어 기다린다(같은 정류장을 두 번 받지 않게).
  const pinnedForStId = pinnedStation !== null && pinnedStation.stId === stId ? pinnedStation : null;
  const resolvingLocally =
    ((nearMode || hasQ) && activeLoading) || (routeId !== null && routeDetail.isLoading);
  const lookup = useBusStation(
    stId !== null && localStation === null && pinnedForStId === null && !resolvingLocally ? stId : null,
  );
  const lookupStation = lookup.data !== undefined && lookup.data.stId === stId ? lookup.data : null;
  const selectedStation = localStation ?? pinnedForStId ?? lookupStation;
  // 그린 정류장을 기억(렌더 중 상태 맞추기 — 같은 참조면 다시 넣지 않아 한 번으로 끝난다).
  if (selectedStation !== null && selectedStation !== pinnedStation) setPinnedStation(selectedStation);
  // 정류장을 아직 못 그린 까닭 — 데스크톱 좌패널·모바일 상세 시트 자리 안내. 서버 자료에도 없는 stId(404)는
  // '찾지 못함', 조회 실패는 '다시 시도', 나머지는 기다리는 중.
  const selectedPending: BusStationPendingState | null =
    stId === null || selectedStation !== null
      ? null
      : lookup.isError
        ? lookup.error instanceof ApiError && lookup.error.statusCode === 404
          ? 'notFound'
          : 'error'
        : 'loading';
  const { refetch: lookupRefetch } = lookup;
  const handleLookupRetry = useCallback(() => void lookupRefetch(), [lookupRefetch]);

  // 지도용 마커 목록 — 선택 정류장이 활성 결과에 없으면(즐겨찾기 진입) 덧대어
  // 마커 표시·센터링(BusStationsMap 의 fit/flyTo)이 동작하게 한다. 활성 결과에
  // 이미 있으면 그대로라 기존 지도 동작은 바뀌지 않는다.
  const mapItemsForMap = useMemo(() => {
    if (!selectedStation) return mapItems;
    if (mapItems.some((it) => it.stId === selectedStation.stId)) return mapItems;
    return [...mapItems, selectedStation];
  }, [mapItems, selectedStation]);

  // 도착정보 30초 폴링 — 가상정류장(arsId '0')은 훅 enabled 가 차단.
  const arrivals = useBusStationArrivals(selectedStation?.arsId ?? null);
  const arrivalItems = arrivals.data?.items ?? [];

  // 알약 라벨용 노선 표기 — 도착정보의 routeName 우선, 없으면(도착 로딩 전/
  // 운행종료 노선) 노선 상세의 routeName 폴백.
  const selectedArrival = routeId
    ? (arrivalItems.find((it) => it.busRouteId === routeId) ?? null)
    : null;
  // 노선 전체 실시간 위치 — 구간(staOrd 윈도우) 조회에서 전환. 쿼터 비용 동일
  // (1콜)하고 도착정보를 기다릴 필요가 없어 노선 선택 즉시 전 차량이 뜬다.
  const positions = useBusPositions(routeId);
  // 노선 선택 중일 때만 지도에 차량 마커 — 해제 시 즉시 제거.
  const vehicles = routeId ? (positions.data?.items ?? EMPTY_VEHICLES) : EMPTY_VEHICLES;

  // '다음 버스 따라가기' 요청의 지금 상태 — 지금 추적 중인 노선의 요청만 본다(노선을 끄거나 바꾸면 자연히 무효).
  // 지도에는 그 차량이 위치 응답에 있을 때만 요청을 내린다. 처음 찾으면 found 로 적어 두고(렌더 중 상태 조정), 누른
  // 뒤 받은 위치 응답(자리표시 아님)에도 없으면 '찾지 못함'.
  const followTarget = followReq !== null && followReq.busRouteId === routeId ? followReq : null;
  const followVehiclePresent =
    followTarget !== null && vehicles.some((v) => v.vehId === followTarget.vehId);
  if (followTarget && followVehiclePresent && !followTarget.found) {
    setFollowReq({ ...followTarget, found: true });
  }
  const followMissing =
    followTarget !== null &&
    !followTarget.found &&
    !followVehiclePresent &&
    positions.isSuccess &&
    !positions.isPlaceholderData &&
    positions.dataUpdatedAt >= followTarget.at;
  const mapFollowRequest =
    followTarget && followVehiclePresent ? { vehId: followTarget.vehId, nonce: followTarget.at } : null;

  const arrivalPanel = selectedStation ? (
    <BusArrivalPanel
      station={selectedStation}
      items={arrivalItems}
      fetchedAt={arrivals.data?.fetchedAt ?? null}
      isLoading={arrivals.isLoading}
      isFetching={arrivals.isFetching}
      isPlaceholder={arrivals.isPlaceholderData}
      isError={arrivals.isError}
      stale={arrivals.data?.stale ?? false}
      errorDetail={arrivals.isError ? busErrorText(arrivals.error, 'arrivals') : null}
      selectedRouteId={routeId}
      onToggleRoute={handleToggleRoute}
      onBack={handleBack}
      onRetry={() => void arrivals.refetch()}
      stationFavorite={favorites.isStationFavorite(selectedStation.stId)}
      onToggleStationFavorite={() =>
        favorites.toggleStation({
          stId: selectedStation.stId,
          arsId: selectedStation.arsId,
          name: selectedStation.name,
          lat: selectedStation.lat,
          lng: selectedStation.lng,
        })
      }
      isRouteFavorite={(busRouteId) =>
        favorites.isRouteFavorite(selectedStation.stId, busRouteId)
      }
      onToggleRouteFavorite={(arrival) =>
        favorites.toggleRoute({
          stId: selectedStation.stId,
          busRouteId: arrival.busRouteId,
          routeName: arrival.routeName,
          stationName: selectedStation.name,
          arsId: selectedStation.arsId,
          lat: selectedStation.lat,
          lng: selectedStation.lng,
        })
      }
      routeInfo={routeInfo}
      onFollowNext={handleFollowNext}
      followMissingRouteId={followMissing ? followTarget.busRouteId : null}
    />
  ) : null;

  // 초기 화면(검색어·주변·선택 정류장 없음)에 노출할 즐겨찾기 섹션. 0개면
  // undefined 를 넘겨 리스트 본체가 기존 빈 상태 안내를 그대로 보여준다.
  // 모바일에서 목록 시트가 상세 시트 뒤에 숨어 있는 동안(listHidden)에는 만들지 않는다 — 숨은 시트도
  // 마운트돼 있어, 섹션이 남아 있으면 펼쳐 둔 항목의 도착 미리보기가 보이지 않는 곳에서 30초 폴링을
  // 계속한다. 펼침 상태는 스토어(transitFavExpandStore)에 있어 목록으로 돌아오면 그대로 복원된다.
  // (데스크톱은 목록이 보일 때만 마운트되므로 해당 없음.)
  const favoritesSection = hasFavorites && (isDesktop || !listHidden) ? (
    <TransitFavoritesSection
      bus={favorites}
      subway={subwayFavorites}
      onNavigate={handleFavNavigate}
    />
  ) : undefined;

  // 검색 모드 결과 하단 크로스 섹션(15차) — **확정 검색어(submittedQ — Enter/검색 버튼)** 로 지하철역을 자동 크로스
  // 조회(로컬 DB, 쿼터 0). 지하철 탭의 버스 크로스와 같은 제출 게이트 — 라이브 타이핑엔 뜨지 않는다. 이 섹션 머리엔
  // 검색어가 안 보여서, 확정한 뒤 입력을 고치면 다음 확정까지 숨긴다(다른 검색어의 역이 섞여 보이지 않게). 주변/초기/
  // 선택 화면엔 미표시(검색 모드에서만 넘긴다).
  const crossSearchSection =
    !nearMode && hasQ && submittedQ.trim().length >= 2 && submittedQ.trim() === liveQ ? (
      <SubwayCrossSection q={submittedQ} />
    ) : undefined;

  // 실패 화면의 까닭 한 줄 — 검색은 서버가 보낸 '내일 다시'·'N초 뒤' 문구 등, 주변 조회는 제목만.
  const listErrorMessage = !nearMode && search.isError ? busErrorText(search.error, 'search') : null;

  // 내 위치를 못 받았을 때 목록 맨 위 한 줄 — 즐겨찾기·결과는 그 아래 그대로(2026-12-27).
  const geoNotice = geoError ? (
    <TransitGeoNotice
      error={geoError}
      onMapCenter={handleNearMapCenter}
      savedLabel={savedLocation?.label ?? null}
      onSaved={handleNearSaved}
    />
  ) : null;

  const listProps = {
    q: qInput,
    nearMode,
    nearRadius,
    geoNotice,
    items: activeItems,
    total: activeTotal,
    fetchedAt: activeFetchedAt,
    source: nearMode ? null : searchSource,
    isLoading: activeLoading,
    isError: activeError,
    errorMessage: listErrorMessage,
    selectedStId: stId,
    selectedMissing,
    // 주변 모드는 강제 새로고침 개념이 없어 refreshing 은 키워드 모드에서만.
    refreshing: refreshPending,
    // 주변 응답에는 stale 소스가 없다.
    stale: nearMode ? false : stale,
    onChangeQ: handleChangeQ,
    onSubmit: handleSubmitQ,
    onSelect: handleSelect,
    onRetry: handleRetry,
    onForceRefresh: handleForceRefresh,
    onNearby: handleNearby,
    onClearNear: handleClearNear,
    widenRadius,
    onWidenNear: handleWidenNear,
    isStationFavorite: favorites.isStationFavorite,
    onToggleStationFavorite: favorites.toggleStation,
    favoritesContent: favoritesSection,
    crossSearchContent: crossSearchSection,
  };

  // ── 모바일 상단바 subBar — 탭 + 검색행(정류장 선택 중엔 검색행을 접어 공간 회수). 데스크톱은
  // 내용 없는 자리표시만(탭은 본문 맨 위, 검색행은 좌패널 — 위 DESKTOP_SUBBAR 주석). ──
  const subBarContent = useMemo(
    () =>
      isDesktop ? DESKTOP_SUBBAR : (
        <div>
          <TransitTabs active="bus" near={effectiveNear} />
          {!(stId !== null) && (
            <BusStationSearchBar
              q={qInput}
              nearMode={nearMode}
              nearRadius={nearRadius}
              total={activeTotal}
              fetchedAt={activeFetchedAt}
              source={nearMode ? null : searchSource}
              refreshing={refreshPending}
              truncated={(nearMode || hasQ) && activeItems.length < activeTotal}
              stale={nearMode ? false : stale}
              onChangeQ={handleChangeQ}
              onSubmit={handleSubmitQ}
              onForceRefresh={handleForceRefresh}
              onNearby={handleNearby}
              onClearNear={handleClearNear}
            />
          )}
        </div>
      ),
    [isDesktop, effectiveNear, stId, qInput, nearMode, nearRadius, activeTotal, activeFetchedAt, searchSource, refreshPending, activeItems.length, hasQ, stale, handleChangeQ, handleSubmitQ, handleForceRefresh, handleNearby, handleClearNear],
  );
  useLayoutEffect(() => {
    setSubBar(subBarContent);
    return () => setSubBar(null);
  }, [setSubBar, subBarContent]);

  return (
    <div
      // 데스크톱(xl+)만 viewport 잔여 높이로 고정(내부 스크롤). 모바일은 auto — 시트가 full 로 펼쳐질 때
      // body 스크롤(주소창 minify)이 동작해야 해서 루트 높이를 묶지 않는다.
      className="flex w-full flex-col xl:h-[calc(100dvh-var(--header-h))]"
      style={{ '--header-h': `${headerHeight}px` } as React.CSSProperties}
    >
      {/* 대중교통 서브탭 — 버스/지하철 전환. 데스크톱은 여기(아래 콘텐츠가 잔여 높이를 채운다),
          모바일은 상단바 subBar 안에 같은 탭이 있다. 주변 모드면 지금 기준점을 지하철 탭으로 들고 간다. */}
      {isDesktop && <TransitTabs active="bus" near={effectiveNear} />}
      <div className={cn('min-h-0 flex-1', isDesktop && 'flex')}>
        {/* 데스크톱 (xl+) — 좌 검색 패널(400px). 정류장 선택 시 도착정보 뷰로 전환 — '← 목록'으로 복귀. 고른 정류장을
            아직 못 그렸으면(되살리는 중·찾지 못함) 목록 대신 그 안내 — 예전엔 패널이 사라지고 목록이 나왔다. */}
        {isDesktop && (
          <aside className="flex w-[400px] shrink-0 flex-col border-r">
            {arrivalPanel ??
              (selectedPending !== null ? (
                <BusStationPending state={selectedPending} onBack={handleBack} onRetry={handleLookupRetry} />
              ) : (
                <BusStationList {...listProps} />
              ))}
          </aside>
        )}
        {/* 지도 — 한 벌. 데스크톱은 패널 오른쪽 칸, 모바일은 헤더 아래 fixed 배경(시트가 그 위에). 두 분기에서
            같은 자리(둘째 자식)라 폭이 xl 경계를 넘어도 OL 인스턴스·따라가기 상태가 그대로 남는다.
            --map-bottom-inset: peek 시트가 덮는 높이만큼 지도 컨트롤을 올린다. */}
        <section
          className={isDesktop ? 'relative flex-1' : 'fixed inset-x-0 bottom-0 z-0'}
          style={
            isDesktop
              ? undefined
              : ({ top: `${headerHeight}px`, '--map-bottom-inset': `${SHEET_PEEK_HEIGHT}px` } as React.CSSProperties)
          }
        >
          <BusStationsMap
            // 지도 인스턴스 풀 키는 레이아웃별 — 탭 전환(버스↔지하철) 때 같은 레이아웃의 지도를 이어받는다.
            // (MapCanvas 는 풀 키를 마운트 수명 동안 불변으로 보므로, 마운트된 채 폭이 바뀌면 처음 키로 반납된다.)
            poolKey={isDesktop ? 'transit-desktop' : 'transit-mobile'}
            overlayMarkers={overlayMarkers}
            onOverlaySelect={handleOverlaySelect}
            crossToggleVisible={crossToggleVisible}
            items={mapItemsForMap}
            vehicles={vehicles}
            // 알약·'○번 따라가는 중'은 짧은 번호(경기·광역 rtNm 은 '5001(예약)용인'처럼 길다). 노선 상세도 짧은 번호 우선.
            vehicleLabel={selectedArrival ? busRouteShortName(selectedArrival) : (routeInfo?.routeName ?? null)}
            vehicleColor={routeColor}
            followRequest={mapFollowRequest}
            myLocation={effectiveNear}
            selectedStId={stId}
            onSelectMarker={handleSelect}
            onResearchAt={nearMode ? handleResearchAt : undefined}
            onAutoResearchAt={nearMode ? handleAutoResearchAt : undefined}
            routeLine={routeLine}
            routeStops={routeStops}
            // 노선 추적 중에는 fit 억제 — 선택 정류장이 활성결과에 없어 mapItems
            // 가 바뀌어도(경유지 점 클릭 등) 지도가 노선 전체로 줌아웃되지 않게.
            suppressFit={autoNear !== null || routeId !== null}
            loading={nearMode && nearby.isFetching}
          />
        </section>

        {/* ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
            모바일 (xl 미만) — 맛집 v2 와 같은 시트 패턴. 탭·검색행은 상단바 subBar(통합 sticky 헤더,
            위 subBarContent)로 올리고, 지도는 그 아래 fixed 배경, 목록은 3-snap 바텀시트, stId 가 잡히면
            패널을 상세 시트로 얹는다(useMapSheets). 시트는 모바일에서만 마운트한다(데스크톱에 숨어 있으면
            html overflow 락이 따라온다).
            ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━ */}
        {!isDesktop && (
          <>
            <BottomSheet
              snap={listSnap}
              onSnapChange={setListSnap}
              topOffset={headerHeight}
              peekHeight={SHEET_PEEK_HEIGHT}
              hidden={listHidden}
              disableScrollLock={listHidden}
              zIndex={20}
            >
              <div className="p-3 pb-8" data-testid="bus-list-sheet">
                <BusStationListBody
                  q={qInput}
                  nearMode={nearMode}
                  nearRadius={nearRadius}
                  geoNotice={geoNotice}
                  items={activeItems}
                  isLoading={activeLoading}
                  isError={activeError}
                  errorMessage={listErrorMessage}
                  selectedStId={stId}
                  selectedMissing={selectedMissing}
                  refreshing={refreshPending}
                  onSelect={handleSelect}
                  onRetry={handleRetry}
                  onNearby={handleNearby}
                  widenRadius={widenRadius}
                  onWidenNear={handleWidenNear}
                  isStationFavorite={favorites.isStationFavorite}
                  onToggleStationFavorite={favorites.toggleStation}
                  favoritesContent={favoritesSection}
                  crossSearchContent={crossSearchSection}
                />
              </div>
            </BottomSheet>
            {stId !== null && (
              <BottomSheet
                key={stId}
                snap={detailSnap}
                onSnapChange={setDetailSnap}
                topOffset={headerHeight}
                peekHeight={SHEET_PEEK_HEIGHT}
                zIndex={25}
              >
                <div className="pb-8" data-testid="bus-detail-sheet">
                  {arrivalPanel ?? (
                    <BusStationPending
                      state={selectedPending ?? 'loading'}
                      onBack={handleBack}
                      onRetry={handleLookupRetry}
                    />
                  )}
                </div>
              </BottomSheet>
            )}
          </>
        )}
      </div>
    </div>
  );
};
