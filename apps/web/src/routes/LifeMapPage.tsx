import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  lifeMapFiltersKey,
  useAirLocation,
  useLifeMapCrime,
  useLifeMapDetail,
  useLifeMapNearby,
  useLifeMapPoints,
  useLifeMapStatus,
  useLoadState,
  useAuthStore,
  useTourDensity,
  useUserLocation,
} from '@repo/shared';
import type { LifeCrimeRegionType, LifeMapCellType, LifeMapNearbyItemType, TourDensityCellType } from '@repo/api-contract';
import {
  LIFE_MAP_OVERLAYS,
  LIFE_MAP_POINT_MIN_ZOOM,
  TOUR_REGIONS,
  approxDistanceM,
  formatBbox,
  isInKorea,
  isLifeMapLayer,
  lifeCrimeGrade,
  nearestTourSampleRegion,
  parseLatLngParam,
  tourDensityCellKey,
  tourDensityGrade,
  tourSampleRegionAt,
  type LifeMapLayer,
  type LifeMapOverlay,
} from '@repo/utils';
import { usePublicLayout } from '~/components/PublicLayout';
import type { MapAreas, MapCanvasHandle, MapViewport } from '~/components/restaurant/MapCanvas';
import { LifeCrimeCard } from '~/components/life-map/LifeCrimeCard';
import { LifeDetailCard } from '~/components/life-map/LifeDetailCard';
import { LifeGoToBox, type LifeGoToTarget } from '~/components/life-map/LifeGoToBox';
import { LifeLayerBar } from '~/components/life-map/LifeLayerBar';
import { LifeListTabs } from '~/components/life-map/LifeListTabs';
import { LifeMapFooter } from '~/components/life-map/LifeMapFooter';
import { LifeMapView } from '~/components/life-map/LifeMapView';
import { LifeNearbyList } from '~/components/life-map/LifeNearbyList';
import { LifeTourCard } from '~/components/life-map/LifeTourCard';
import { RestAreaDetailCard } from '~/components/life-map/RestAreaDetailCard';
import { RestAreaList } from '~/components/life-map/RestAreaList';
import { RestShelterCard } from '~/components/life-map/RestShelterCard';
import { lifeCrimeAreaStyle, tourDensityAreaStyle } from '~/components/life-map/lifeMapAreas';
import { parseRestMarkerId, restMarkerId, visibleCenter } from '~/components/life-map/restAreaView';
import { useLifeListTab } from '~/components/life-map/useLifeListTab';
import { useRestAreaLayer } from '~/components/life-map/useRestAreaLayer';
import { BottomSheet } from '~/components/sheet/BottomSheet';
import { SHEET_HALF_RATIO, SHEET_PEEK_HEIGHT, sheetHalfInset, useMapSheets } from '~/components/sheet/useMapSheets';
import { buildTourDensityFeatures, tourCellKeyOf, tourCellVisitsOf } from '~/lib/tourDensityGeo';
import { useDebounced } from '~/lib/useDebounced';
import { useIsDesktopXl } from '~/lib/useMediaQuery';
import { sigunguCodeAt, sigunguCodeOf, sigunguNameOf, useSigunguGeo } from '~/lib/useSigunguGeo';
import { cn } from '~/lib/utils';
import { useLifeMapPrefsStore } from '~/stores/lifeMapPrefsStore';

// 일상지도 — 전국 CCTV·공중화장실·병의원·생활편의(상가 6종)를 한 지도에. URL 이 진실: ?ll=lat,lng&z=줌(뷰포트), ?sel=layer:id
// (선택). 레이어·필터는 persist 스토어. 진입 중심은 URL → 저장한 내 위치(날씨·대기와 공유) →
// 서울시청. 지도를 움직이면 뷰포트(bbox·줌)로 점/셀을 다시 받고, 주변 목록은 지도 중심 기준.
//
// 레이아웃은 지도 한 장(OL 인스턴스 1개) + 패널.
//   - 데스크톱(xl+): 좌 패널 400px(이동 검색 · 레이어/필터 · 주변 목록 또는 상세 · 푸터) / 우 지도.
//   - 모바일: 맛집 v2 와 같은 시트 패턴 — 상단바 subBar 에 지역 이동 검색(드롭다운형) + 레이어 토글,
//     지도는 그 아래 fixed 배경, 주변 목록은 3-snap 바텀시트(peek 은 탭·건수 머리 행만 보이고 half 부터
//     필터 칩 행과 목록), 상세는 시트 하나를 더 얹는다(useMapSheets — 진입 half, 닫히면 목록 스냅 복원).
// 분기는 CSS 이중 마운트(hidden xl:flex / xl:hidden)가 아니라 useIsDesktopXl(JS) — 지도·패널을 한 벌만
// 두고 시트는 모바일에서만 마운트한다(데스크톱에 시트가 숨어 있으면 html overflow 락이 따라온다).
// 지도 <section> 은 두 분기에서 같은 자리라 폭이 바뀌어도 OL 인스턴스를 다시 만들지 않는다.
//
// 배경(면) 레이어 — 범죄 통계(시군구 choropleth). 점 레이어와 유형이 달라 따로 다룬다: 켜면 시군구
// 경계(public/sigungu-geo.json)와 통계(/life-map/crime)를 받아 등급색으로 면을 깔고, 패널에는 내주변
// 목록과 섞이지 않는 요약 카드 하나(지도 중심 시군구 — 면을 누르면 그곳으로 고정, 지도를 움직이면
// 다시 중심 추적)를 목록 머리 아래에 둔다. 메트릭(전체·강력·절도·폭력)은 색칠과 카드 숫자를 함께 바꾼다.
// 두 번째 배경 — 여행자 밀도(AI 허브 71780 여행로그, 0.02° 격자 choropleth). 같은 areas 경로로 칸을 깔고, 칸을 누르면
// 카드가 그 칸의 방문·여행자 수와 그 안의 등록 맛집을 보여 준다(지도를 움직여도 선택은 유지 — 면 데이터가 아니라
// 칸 선택이라 중심 추적 개념이 없다). 켤 때 지도가 제주 밖이면 제주로 이동한다(표본이 제주·도서 지역뿐).
//
// 고속도로 휴게소·졸음쉼터 — 전국 한 벌을 노선·방향으로 보는 별도 레이어(useRestAreaLayer). 주소: ?rr=노선.방향(메뉴 '휴게소' 는 ?rr=all), ?sel=rest:코드.

const SEOUL = { lat: 37.5665, lng: 126.978 };
const DEFAULT_ZOOM = 15;
const NEARBY_RADIUS_M: Record<LifeMapLayer, number> = { toilet: 1000, cctv: 500, hospital: 1000, store: 1000 };
const NEARBY_LIMIT = 15;
// 주변 목록이 없을 때의 빈 배열 — 지도 라벨 메모가 렌더마다 새 배열에 흔들리지 않게 하나를 쓴다.
const NO_NEARBY: LifeMapNearbyItemType[] = [];
// 관리자가 아닌 사람에게 보일 배경 레이어 — '여행자 밀도'(여행로그)를 뺀다.
const NON_ADMIN_OVERLAYS: readonly LifeMapOverlay[] = LIFE_MAP_OVERLAYS.filter((o) => o !== 'tour');
// 뷰포트 → 조회 디바운스. 패닝 중 중간 프레임 bbox 로 요청이 연달아 나가지 않게.
const VIEWPORT_DEBOUNCE_MS = 250;

const parseZoom = (raw: string | null): number | null => {
  if (raw === null) return null;
  const z = Number(raw);
  return Number.isFinite(z) && z >= 5 && z <= 19 ? z : null;
};
const parseSel = (raw: string | null): { layer: LifeMapLayer; id: string } | null => {
  if (!raw) return null;
  const i = raw.indexOf(':');
  if (i <= 0) return null;
  const layer = raw.slice(0, i);
  const id = raw.slice(i + 1);
  return isLifeMapLayer(layer) && id.length > 0 ? { layer, id } : null;
};

interface InitialView {
  lat: number;
  lng: number;
  zoom: number;
  source: 'url' | 'saved' | 'default';
}

export const LifeMapPage = () => {
  const { setSubBar, headerHeight } = usePublicLayout();
  const isDesktop = useIsDesktopXl();
  const [searchParams, setSearchParams] = useSearchParams();
  const setParams = useCallback(
    (patch: Record<string, string | null>) => {
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          for (const [k, v] of Object.entries(patch)) {
            if (v === null || v === '') next.delete(k);
            else next.set(k, v);
          }
          return next;
        },
        { replace: true },
      );
    },
    [setSearchParams],
  );

  const layers = useLifeMapPrefsStore((s) => s.layers);
  const purposes = useLifeMapPrefsStore((s) => s.purposes);
  const toiletFilters = useLifeMapPrefsStore((s) => s.toiletFilters);
  const hospitalCategories = useLifeMapPrefsStore((s) => s.hospitalCategories);
  const toggleLayer = useLifeMapPrefsStore((s) => s.toggleLayer);
  const togglePurpose = useLifeMapPrefsStore((s) => s.togglePurpose);
  const setPurposes = useLifeMapPrefsStore((s) => s.setPurposes);
  const toggleToiletFilter = useLifeMapPrefsStore((s) => s.toggleToiletFilter);
  const toggleHospitalCategory = useLifeMapPrefsStore((s) => s.toggleHospitalCategory);
  const setHospitalCategories = useLifeMapPrefsStore((s) => s.setHospitalCategories);
  const storeKinds = useLifeMapPrefsStore((s) => s.storeKinds);
  const toggleStoreKind = useLifeMapPrefsStore((s) => s.toggleStoreKind);
  const setStoreKinds = useLifeMapPrefsStore((s) => s.setStoreKinds);
  // 배경 '여행자 밀도'(AI 허브 여행로그)는 관리자에게만(2026-12-27, 서면 확인 전까지 — 서버 /tour/public/* 도 관리자만).
  // 저장된 선택이 'tour' 여도 관리자가 아니면 끈 것으로 본다(선택 자체는 그대로 둔다).
  const isAdmin = useAuthStore((s) => s.user?.role === 'ADMIN');
  const storedOverlay = useLifeMapPrefsStore((s) => s.overlay);
  const overlay = storedOverlay === 'tour' && !isAdmin ? null : storedOverlay;
  const overlays = isAdmin ? LIFE_MAP_OVERLAYS : NON_ADMIN_OVERLAYS;
  const crimeMetric = useLifeMapPrefsStore((s) => s.crimeMetric);
  const toggleOverlay = useLifeMapPrefsStore((s) => s.toggleOverlay);
  const setCrimeMetric = useLifeMapPrefsStore((s) => s.setCrimeMetric);
  const tourDensityKind = useLifeMapPrefsStore((s) => s.tourDensityKind);
  const setTourDensityKind = useLifeMapPrefsStore((s) => s.setTourDensityKind);
  const clearPurposes = useCallback(() => setPurposes([]), [setPurposes]);
  const clearHospitalCategories = useCallback(() => setHospitalCategories([]), [setHospitalCategories]);
  const clearStoreKinds = useCallback(() => setStoreKinds([]), [setStoreKinds]);

  // 저장한 내 위치(날씨·대기정보와 공유).
  const airLocation = useAirLocation();
  const saved = airLocation.location;
  // 지도 오버레이(보라 점)용 좌표 — 인라인 객체로 넘기면 매 렌더 새 참조라 지도 뷰의 오버레이 마커 memo 가
  // 깨지고, MapCanvas 가 렌더마다(팬 한 번에 여러 번) 오버레이 소스를 비웠다 다시 채운다.
  const savedForMap = useMemo(() => (saved ? { lat: saved.lat, lng: saved.lng } : null), [saved]);

  // 진입 중심 — 마운트 1회 결정(이후엔 지도가 진실). 로그인 사용자의 저장 위치는 서버 조회라 늦게
  // 올 수 있어, URL 중심이 없고 사용자가 아직 안 움직였으면 도착 시 1회 이동한다.
  // 휴게소를 가리키는 주소(노선 rr·선택 sel=rest:…)로 들어왔는지 — 저장 위치로 날아가지 않고 휴게소 목록부터 연다.
  const [openedAtRest] = useState(() => searchParams.has('rr') || parseRestMarkerId(searchParams.get('sel')) !== null);

  const [initial] = useState<InitialView>(() => {
    const ll = parseLatLngParam(searchParams.get('ll'));
    if (ll) return { ...ll, zoom: parseZoom(searchParams.get('z')) ?? DEFAULT_ZOOM, source: 'url' };
    if (saved) return { lat: saved.lat, lng: saved.lng, zoom: DEFAULT_ZOOM, source: 'saved' };
    return { ...SEOUL, zoom: DEFAULT_ZOOM, source: 'default' };
  });
  const mapRef = useRef<MapCanvasHandle>(null);
  const userMovedRef = useRef(false);
  const flownToSavedRef = useRef(initial.source !== 'default' || openedAtRest);
  useEffect(() => {
    if (!saved || flownToSavedRef.current || userMovedRef.current) return;
    flownToSavedRef.current = true;
    mapRef.current?.flyTo(saved.lat, saved.lng, DEFAULT_ZOOM);
  }, [saved]);

  // 배경 레이어에서 면을 눌러 고른 키 — 범죄 통계는 시군구 코드(지도를 움직이면 풀려 중심 추적으로), 여행자 밀도는 칸 키(x:y).
  const [pickedCode, setPickedCode] = useState<string | null>(null);

  // 뷰포트 — 모든 변경(onViewportSync)을 받아 디바운스 후 조회 키로. 사용자 이동(onViewportChangeEnd)
  // 만 URL 에 반영한다.
  const [viewport, setViewport] = useState<MapViewport | null>(null);
  const viewportRef = useRef<MapViewport | null>(null);
  const debouncedViewport = useDebounced(viewport, VIEWPORT_DEBOUNCE_MS);
  const handleViewportSync = useCallback((vp: MapViewport) => {
    viewportRef.current = vp;
    setViewport(vp);
  }, []);
  const handleViewportChangeEnd = useCallback(
    (vp: MapViewport) => {
      userMovedRef.current = true;
      // 범죄 통계만 중심 추적으로 되돌린다 — 밀도 칸 선택은 둘러보는 동안 유지.
      if (overlay === 'crime') setPickedCode(null);
      setParams({ ll: `${vp.centerLat.toFixed(5)},${vp.centerLng.toFixed(5)}`, z: vp.zoom.toFixed(1) });
    },
    [setParams, overlay],
  );

  // 모바일은 상세 시트(half)가 아래를 덮으므로 지점이 보이는 위쪽 영역 가운데에 오게 중심을 민다.
  const flyInset = useCallback(
    () => (isDesktop ? undefined : { bottomInset: sheetHalfInset(headerHeight) }),
    [isDesktop, headerHeight],
  );
  const rest = useRestAreaLayer({
    params: searchParams,
    setParams,
    mapRef,
    userMovedRef,
    mapReady: viewport !== null,
    viewportRef,
    home: savedForMap,
    openedAtUrlView: initial.source === 'url',
    flyInset,
  });

  // 목록 탭 — 아래 '주변 목록' 의 네 탭 + 휴게소.
  const { tab: listTab, setTab: setListTab, pickTab } = useLifeListTab(openedAtRest, rest.menuOpen, rest.leaveMenu);
  const restTab = rest.on && (listTab === 'rest' || !(layers.toilet || layers.cctv || layers.hospital || layers.store));
  const bbox = debouncedViewport ? formatBbox(debouncedViewport.bbox) : null;
  const zoom = debouncedViewport?.zoom ?? null;
  // 휴게소 목록을 보는 동안 넓은 화면(노선·전국)에서는 다른 레이어의 숫자 버블을 받지도 그리지도 않는다 — 휴게소 점을 덮는다.
  const drawable = (layer: LifeMapLayer): boolean =>
    layers[layer] && !(restTab && zoom !== null && zoom < LIFE_MAP_POINT_MIN_ZOOM[layer]);
  const cctvFilters = useMemo(() => ({ purpose: purposes }), [purposes]);
  const toiletFilterParams = useMemo(() => ({ ...toiletFilters }), [toiletFilters]);
  const hospitalFilters = useMemo(() => ({ category: hospitalCategories }), [hospitalCategories]);
  const storeFilters = useMemo(() => ({ kind: storeKinds }), [storeKinds]);
  const cctvQ = useLifeMapPoints(
    drawable('cctv') && bbox && zoom !== null ? { layer: 'cctv', bbox, zoom, filters: cctvFilters } : null,
  );
  const toiletQ = useLifeMapPoints(
    drawable('toilet') && bbox && zoom !== null ? { layer: 'toilet', bbox, zoom, filters: toiletFilterParams } : null,
  );
  const hospitalQ = useLifeMapPoints(
    drawable('hospital') && bbox && zoom !== null ? { layer: 'hospital', bbox, zoom, filters: hospitalFilters } : null,
  );
  const storeQ = useLifeMapPoints(
    drawable('store') && bbox && zoom !== null ? { layer: 'store', bbox, zoom, filters: storeFilters } : null,
  );
  const statusQ = useLifeMapStatus();

  // ── 배경(면) 레이어: 범죄 통계 — 켠 동안만 통계·경계를 받는다(둘 다 정적, 세션 캐시). ──
  const crimeOn = overlay === 'crime';
  const crimeQ = useLifeMapCrime(crimeOn);
  const geoQ = useSigunguGeo(crimeOn);
  // 경계 코드 → 통계(시 단위는 하위 구 코드 전부가 같은 항목을 가리킨다).
  const regionByCode = useMemo(() => {
    const m = new Map<string, LifeCrimeRegionType>();
    for (const r of crimeQ.data?.regions ?? []) for (const c of r.codes) m.set(c, r);
    return m;
  }, [crimeQ.data]);

  // ── 배경(면) 레이어: 여행자 밀도 — 켠 동안만 격자를 받는다(정적, 종류별 캐시). 칸 → OL 면은 응답 identity 로 메모. ──
  const tourOn = overlay === 'tour';
  const densityQ = useTourDensity(tourDensityKind, tourOn);
  const densityFeatures = useMemo(
    () => (densityQ.data ? buildTourDensityFeatures(densityQ.data.cells, densityQ.data.cellDeg) : null),
    [densityQ.data],
  );
  const pickedCell = useMemo<TourDensityCellType | null>(() => {
    if (!tourOn || !pickedCode || !densityQ.data) return null;
    return densityQ.data.cells.find((c) => tourDensityCellKey(c.x, c.y) === pickedCode) ?? null;
  }, [tourOn, pickedCode, densityQ.data]);
  // 배경 토글 — 선택(시군구·칸)은 배경마다 뜻이 달라 항상 비운다. 여행자 밀도를 켰는데 지도가 표본(utils TOUR_DATASET_KEYS 세트 bbox) 밖이면 가까운 표본으로.
  const handleToggleOverlay = useCallback(
    (o: LifeMapOverlay) => {
      toggleOverlay(o);
      setPickedCode(null);
      if (o !== 'tour' || overlay === 'tour') return;
      const vp = viewportRef.current;
      const c = vp ? { lat: vp.centerLat, lng: vp.centerLng } : { lat: initial.lat, lng: initial.lng };
      if (tourSampleRegionAt(c.lat, c.lng)) return;
      const center = TOUR_REGIONS[nearestTourSampleRegion(c.lat, c.lng)].center;
      userMovedRef.current = true;
      mapRef.current?.flyTo(center.lat, center.lng, center.zoom);
      setParams({ ll: `${center.lat.toFixed(5)},${center.lng.toFixed(5)}`, z: String(center.zoom) });
    },
    [toggleOverlay, overlay, initial.lat, initial.lng, setParams],
  );

  // 주변 목록 — 탭(화장실/CCTV/병의원/생활편의), 지도 중심 기준(뷰포트 동기 전엔 진입 중심). 꺼진 레이어
  // 탭이면 켜진 쪽으로 보이되 사용자의 탭 선택은 보존.
  const activeTab: LifeMapLayer = listTab !== 'rest' && layers[listTab]
    ? listTab
    : layers.toilet
      ? 'toilet'
      : layers.cctv
        ? 'cctv'
        : layers.hospital
          ? 'hospital'
          : layers.store
            ? 'store'
            : listTab === 'rest'
              ? 'toilet'
              : listTab;
  const center = debouncedViewport
    ? { lat: debouncedViewport.centerLat, lng: debouncedViewport.centerLng }
    : { lat: initial.lat, lng: initial.lng };
  const nearbyFilters =
    activeTab === 'cctv' ? cctvFilters : activeTab === 'hospital' ? hospitalFilters : activeTab === 'store' ? storeFilters : toiletFilterParams;
  const nearbyQ = useLifeMapNearby(activeTab, center.lat, center.lng, {
    radius: NEARBY_RADIUS_M[activeTab],
    limit: NEARBY_LIMIT,
    filters: nearbyFilters,
    enabled: layers[activeTab] && !restTab,
  });
  // 목록 상태(받는 중·실패·0건·이전 값+새로 받기 실패) — 탭·필터가 같으면 같은 목록이라, 지도를 옮겨 새로 받다 실패해도
  // 옮기기 전 목록을 그대로 둔다(2026-12-27). 지도 라벨도 목록이 보이는 그 항목에 붙인다.
  const nearby = useLoadState(nearbyQ, `${activeTab}|${lifeMapFiltersKey(nearbyFilters)}`);
  const nearbyItems = !restTab && nearby.state.kind === 'ready' ? nearby.state.data.items : NO_NEARBY;

  // 선택 — URL sel. 상세는 별도 조회(점 응답엔 최소 필드뿐). 파싱 결과는 원문 키로 메모 — 파생
  // 메모(labeledToiletIds)가 매 렌더 새 객체에 흔들리지 않게.
  const selRaw = searchParams.get('sel');
  const sel = useMemo(() => parseSel(selRaw), [selRaw]);
  const detailQ = useLifeMapDetail(sel?.layer ?? null, sel?.id ?? null);
  const selectedMarkerId = sel ? `${sel.layer}:${sel.id}` : rest.selectedId ? restMarkerId(rest.selectedId) : null;
  const select = useCallback((layer: LifeMapLayer, id: string) => setParams({ sel: `${layer}:${id}` }), [setParams]);
  const clearSelection = useCallback(() => setParams({ sel: null }), [setParams]);
  const handleSelectCell = useCallback((_layer: LifeMapLayer, cell: LifeMapCellType) => {
    const current = viewportRef.current?.zoom ?? DEFAULT_ZOOM;
    mapRef.current?.flyToZoomIn(cell.lat, cell.lng, Math.floor(current) + 2);
  }, []);
  const handleListSelect = useCallback(
    (item: LifeMapNearbyItemType) => {
      select(item.layer, item.id);
      if (item.lat !== null && item.lng !== null) mapRef.current?.flyTo(item.lat, item.lng, undefined, flyInset());
    },
    [select, flyInset],
  );
  // 레이어를 켜면 목록도 휴게소로 — 동네 지도에서는 점이 거의 안 보여 켠 티가 나지 않는다.
  const { on: restOn, toggle: toggleRest } = rest;
  const handleToggleRest = useCallback(() => {
    setListTab(restOn ? 'toilet' : 'rest');
    toggleRest();
  }, [restOn, toggleRest, setListTab]);

  // URL 로 sel 을 들고 진입했을 때(마커 클릭이 아닌 경우) 상세가 오면 그 위치로 1회 이동.
  const flownSelRef = useRef<string | null>(null);
  const mapReady = viewport !== null;
  const shownDetail = sel ? detailQ.data : rest.selected;
  useEffect(() => {
    const item = shownDetail;
    // 상세가 지도보다 먼저 오면(휴대폰에서 흔하다) 지도가 뜬 뒤 옮긴다.
    if (!item || !selectedMarkerId || !mapReady || flownSelRef.current === selectedMarkerId) return;
    flownSelRef.current = selectedMarkerId;
    if (userMovedRef.current) return;
    if (item.lat !== null && item.lng !== null) mapRef.current?.flyTo(item.lat, item.lng, undefined, flyInset());
  }, [shownDetail, selectedMarkerId, mapReady, flyInset]);

  // 모바일 시트 스냅 조율 — 상세(sel)가 열리면 목록 시트 peek·숨김, 상세 시트 half.
  // 휴게소 주소·메뉴로 들어왔으면 목록을 반쯤 올려 연다 — 접힌 채로는 휴게소가 한 줄도 안 보인다.
  const sheets = useMapSheets(sel !== null || rest.selectedId !== null, { initialListSnap: openedAtRest ? 'half' : 'peek', raiseList: rest.menuOpen });

  // 지역 이동(옴니박스) — 선택한 곳으로 날아가고 URL 도 맞춘다(programmatic move 는 URL 동기 안 되므로 직접).
  const [goToOpen, setGoToOpen] = useState(false);
  const handleGo = useCallback(
    (t: LifeGoToTarget) => {
      userMovedRef.current = true;
      mapRef.current?.flyTo(t.lat, t.lng, t.zoom);
      setParams({ ll: `${t.lat.toFixed(5)},${t.lng.toFixed(5)}`, z: String(t.zoom) });
    },
    [setParams],
  );
  // 내 위치를 못 받았을 때 '내 위치' 단추 안내에 두는 '저장한 내 위치로 가기'(2026-12-27) — 지역 이동 상자의 '저장한
  // 내 위치' 줄과 같은 길(handleGo)로 옮긴다. 저장 위치가 없으면 두지 않는다.
  const savedGo = useMemo(
    () =>
      saved
        ? {
            label: saved.label,
            onGo: () =>
              handleGo({ kind: 'saved', label: saved.label ?? '내 위치', sub: '날씨·대기와 공유', lat: saved.lat, lng: saved.lng, zoom: DEFAULT_ZOOM }),
          }
        : null,
    [saved, handleGo],
  );

  // 내 위치 — 버튼으로만(auto:false). 얻으면 그곳으로 이동.
  const userLoc = useUserLocation({ auto: false });
  const myLocation = userLoc.status === 'granted' && userLoc.coords && isInKorea(userLoc.coords) ? userLoc.coords : null;
  useEffect(() => {
    if (myLocation) mapRef.current?.flyTo(myLocation.lat, myLocation.lng, DEFAULT_ZOOM);
  }, [myLocation]);

  const labeledToiletIds = useMemo(() => {
    const ids = new Set<string>();
    if (activeTab === 'toilet') for (const it of nearbyItems) ids.add(it.id);
    if (sel?.layer === 'toilet') ids.add(sel.id);
    return ids;
  }, [activeTab, nearbyItems, sel]);
  const labeledHospitalIds = useMemo(() => {
    const ids = new Set<string>();
    if (activeTab === 'hospital') for (const it of nearbyItems) ids.add(it.id);
    if (sel?.layer === 'hospital') ids.add(sel.id);
    return ids;
  }, [activeTab, nearbyItems, sel]);
  const labeledStoreIds = useMemo(() => {
    const ids = new Set<string>();
    if (activeTab === 'store') for (const it of nearbyItems) ids.add(it.id);
    if (sel?.layer === 'store') ids.add(sel.id);
    return ids;
  }, [activeTab, nearbyItems, sel]);

  // 카드가 보여 줄 시군구 — 고정한 곳이 있으면 그곳, 아니면 지도 중심(디바운스된 뷰포트, 그전엔 진입 중심).
  const features = geoQ.data?.features;
  const centerCode = useMemo(
    () => (crimeOn && features ? sigunguCodeAt(features, center.lat, center.lng) : null),
    [crimeOn, features, center.lat, center.lng],
  );
  const cardCode = pickedCode ?? centerCode;
  const cardRegion = cardCode ? (regionByCode.get(cardCode) ?? null) : null;
  // 면 스타일 — 메트릭·선택이 바뀔 때만 새 객체(MapCanvas 가 areas identity 로 다시 그린다).
  const areas = useMemo<MapAreas | null>(() => {
    if (tourOn) {
      const density = densityQ.data;
      if (!density || !densityFeatures) return null;
      return {
        features: densityFeatures,
        keyOf: tourCellKeyOf,
        styleOf: (f) => {
          const key = tourCellKeyOf(f);
          const n = tourCellVisitsOf(f);
          const selected = key === pickedCode;
          return tourDensityAreaStyle(tourDensityGrade(n, density.breaks), selected, selected ? `${n.toLocaleString('ko-KR')}건` : null);
        },
      };
    }
    const stats = crimeQ.data;
    if (!crimeOn || !features || !stats) return null;
    const breaks = stats.breaks[crimeMetric];
    // 선택 강조는 카드가 가리키는 항목(codes 전부) — 수원시를 누르면 4개 구가 함께 진해진다.
    const selectedCodes = new Set(cardRegion?.codes ?? []);
    return {
      features,
      keyOf: sigunguCodeOf,
      styleOf: (f) => {
        const code = sigunguCodeOf(f);
        const r = regionByCode.get(code);
        if (!r) return null;
        const selected = selectedCodes.has(code);
        return lifeCrimeAreaStyle(lifeCrimeGrade(r.per100k[crimeMetric], breaks), selected, selected ? sigunguNameOf(f) : null);
      },
    };
  }, [tourOn, densityQ.data, densityFeatures, pickedCode, crimeOn, features, crimeQ.data, crimeMetric, regionByCode, cardRegion]);
  const handleAreaSelect = useCallback((code: string) => setPickedCode(code), []);
  const unpinArea = useCallback(() => setPickedCode(null), []);
  const flyToPlace = useCallback((lat: number, lng: number) => mapRef.current?.flyTo(lat, lng, undefined, flyInset()), [flyInset]);
  const overlayCard = tourOn ? (
    <LifeTourCard
      data={densityQ.data}
      loading={densityQ.isLoading}
      error={densityQ.isError}
      kind={tourDensityKind}
      onKind={setTourDensityKind}
      cell={pickedCell}
      onClearCell={unpinArea}
      onFlyTo={flyToPlace}
    />
  ) : crimeOn ? (
    <LifeCrimeCard
      stats={crimeQ.data}
      loading={crimeQ.isLoading || geoQ.isLoading}
      error={crimeQ.isError || geoQ.isError}
      region={cardRegion}
      pinned={pickedCode !== null}
      onUnpin={unpinArea}
      metric={crimeMetric}
      onMetric={setCrimeMetric}
    />
  ) : null;
  const crimeFooter = crimeOn && crimeQ.data ? { year: crimeQ.data.year, populationBase: crimeQ.data.populationBase } : null;
  // 휴게소 목록·상세를 보는 중인지.
  const restView = rest.selectedId !== null || (restTab && sel === null);
  const restFooter = rest.on && rest.data ? { baseDate: rest.data.baseDate, shelterBaseDate: rest.data.shelterBaseDate } : null;
  const tourFooter = tourOn && densityQ.data ? { sampleLabel: densityQ.data.sampleLabel } : null;

  // 안내 — 켜진 레이어가 셀 모드면 "몇 이상 확대", 점이 잘렸으면 "일부만 표시".
  const hint = (() => {
    const zoomLabel = zoom !== null ? ` (지금 ${Math.floor(zoom)})` : '';
    const parts: string[] = [];
    if (layers.cctv && cctvQ.data?.mode === 'cells') parts.push(`CCTV ${LIFE_MAP_POINT_MIN_ZOOM.cctv}`);
    if (layers.toilet && toiletQ.data?.mode === 'cells') parts.push(`화장실 ${LIFE_MAP_POINT_MIN_ZOOM.toilet}`);
    if (layers.hospital && hospitalQ.data?.mode === 'cells') parts.push(`병의원 ${LIFE_MAP_POINT_MIN_ZOOM.hospital}`);
    if (layers.store && storeQ.data?.mode === 'cells') parts.push(`생활편의 ${LIFE_MAP_POINT_MIN_ZOOM.store}`);
    if (parts.length > 0) return `${parts.join(' · ')} 이상 확대하면 개별 지점이 보입니다${zoomLabel}`;
    if (
      (layers.cctv && cctvQ.data?.truncated) ||
      (layers.toilet && toiletQ.data?.truncated) ||
      (layers.hospital && hospitalQ.data?.truncated) ||
      (layers.store && storeQ.data?.truncated)
    ) {
      return '지점이 많아 일부만 표시 중 — 더 확대해 주세요';
    }
    return null;
  })();
  const mapLoading =
    cctvQ.isFetching ||
    toiletQ.isFetching ||
    hospitalQ.isFetching ||
    storeQ.isFetching ||
    rest.loading ||
    (crimeOn && (crimeQ.isLoading || geoQ.isLoading)) ||
    (tourOn && densityQ.isLoading);

  const here = rest.ahead.me ?? myLocation;
  const detailDist =
    shownDetail && here && shownDetail.lat !== null && shownDetail.lng !== null
      ? Math.round(approxDistanceM(here, { lat: shownDetail.lat, lng: shownDetail.lng }))
      : null;

  // ── 모바일 상단바 subBar — 지역 이동(드롭다운형) + 레이어 토글. 데스크톱은 등록하지 않는다. ──
  const restCount = rest.data?.items.length ?? null;
  const savedForGoTo = saved ? { lat: saved.lat, lng: saved.lng, label: saved.label } : null;
  const subBarContent = useMemo(
    () =>
      isDesktop ? null : (
        <div data-testid="life-subbar">
          <LifeGoToBox variant="bar" open={goToOpen} onOpenChange={setGoToOpen} savedLocation={savedForGoTo} onGo={handleGo} />
          <LifeLayerBar
            section="layers"
            className="border-b-0 pt-0"
            layers={layers}
            purposes={purposes}
            toiletFilters={toiletFilters}
            hospitalCategories={hospitalCategories}
            storeKinds={storeKinds}
            overlay={overlay}
            overlays={overlays}
            status={statusQ.data}
            onToggleLayer={toggleLayer}
            onTogglePurpose={togglePurpose}
            onClearPurposes={clearPurposes}
            onToggleToiletFilter={toggleToiletFilter}
            onToggleHospitalCategory={toggleHospitalCategory}
            onClearHospitalCategories={clearHospitalCategories}
            onToggleStoreKind={toggleStoreKind}
            onClearStoreKinds={clearStoreKinds}
            onToggleOverlay={handleToggleOverlay}
            restOn={restOn}
            restCount={restCount}
            onToggleRest={handleToggleRest}
          />
        </div>
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- savedForGoTo 는 saved 에서만 파생
    [isDesktop, goToOpen, saved, handleGo, layers, purposes, toiletFilters, hospitalCategories, storeKinds, overlay, overlays, statusQ.data, toggleLayer, togglePurpose, clearPurposes, toggleToiletFilter, toggleHospitalCategory, clearHospitalCategories, toggleStoreKind, clearStoreKinds, handleToggleOverlay, restOn, restCount, handleToggleRest],
  );
  useLayoutEffect(() => {
    setSubBar(subBarContent);
    return () => setSubBar(null);
  }, [setSubBar, subBarContent]);

  // ── 패널 조각(데스크톱 패널 / 모바일 시트 공용) ──
  const layerBarProps = {
    layers,
    purposes,
    toiletFilters,
    hospitalCategories,
    storeKinds,
    overlay,
    overlays,
    status: statusQ.data,
    onToggleLayer: toggleLayer,
    onTogglePurpose: togglePurpose,
    onClearPurposes: clearPurposes,
    onToggleToiletFilter: toggleToiletFilter,
    onToggleHospitalCategory: toggleHospitalCategory,
    onClearHospitalCategories: clearHospitalCategories,
    onToggleStoreKind: toggleStoreKind,
    onClearStoreKinds: clearStoreKinds,
    onToggleOverlay: handleToggleOverlay,
    restOn: rest.on,
    restCount,
    onToggleRest: handleToggleRest,
  };
  const listTabs = <LifeListTabs tab={restTab ? 'rest' : activeTab} onTab={pickTab} restOn={rest.on} />;
  const nearbyList = (filters?: React.ReactNode) => (
    <LifeNearbyList
      tab={activeTab}
      layers={layers}
      tabs={listTabs}
      load={nearby}
      radiusM={NEARBY_RADIUS_M[activeTab]}
      selectedId={sel?.layer === activeTab ? sel.id : null}
      onSelect={handleListSelect}
      filters={filters}
    />
  );
  // 휴대폰에서는 목록을 볼 때 시트가 지도 아래 절반을 덮는다.
  const restCenter = debouncedViewport && !isDesktop ? visibleCenter(debouncedViewport, SHEET_HALF_RATIO) : center;
  const restList = (filters?: React.ReactNode) => (
    <RestAreaList tabs={listTabs} rest={rest} center={restCenter} filters={filters} />
  );
  const detailContent = rest.selectedId ? (
    rest.shelter ? (
      <RestShelterCard
        item={rest.shelter}
        routeName={rest.data?.routes.find((r) => r.code === rest.shelter?.routeCode)?.name ?? null}
        distM={detailDist}
        onBack={rest.backToList}
        onFlyTo={flyToPlace}
      />
    ) : rest.area ? (
      <RestAreaDetailCard
        item={rest.area}
        distM={detailDist}
        onBack={rest.backToList}
        onFlyTo={flyToPlace}
      />
    ) : rest.selectedMissing ? (
      <DetailMissing text="고른 곳을 불러오지 못했습니다(자료가 바뀌어 빠졌을 수 있음)." onBack={rest.backToList} />
    ) : (
      <DetailLoading />
    )
  ) :
    sel && detailQ.data ? (
      <LifeDetailCard
        item={detailQ.data}
        distM={detailDist}
        onBack={clearSelection}
        onFlyTo={(lat, lng) => mapRef.current?.flyTo(lat, lng, undefined, flyInset())}
      />
    ) : sel && detailQ.isLoading ? (
      <DetailLoading />
    ) : sel && detailQ.isError ? (
      <DetailMissing text="항목을 찾을 수 없습니다(데이터가 갱신돼 빠졌을 수 있음)." onBack={clearSelection} />
    ) : null;

  return (
    <div
      className={cn('w-full', isDesktop ? 'flex flex-row' : 'relative')}
      style={isDesktop ? { height: `calc(100dvh - ${headerHeight}px)` } : undefined}
    >
      {/* 지도 — 데스크톱은 우측 flex 칸, 모바일은 헤더 아래 fixed 배경(시트가 그 위에). 두 분기에서 같은
          자리(첫 자식)라 폭이 바뀌어도 OL 인스턴스는 그대로. --map-bottom-inset: peek 시트가 덮는 높이만큼
          좌하단 레이어 컨트롤·우하단 내 위치 버튼을 올린다. */}
      <section
        className={cn(isDesktop ? 'relative order-2 min-h-0 flex-1' : 'fixed inset-x-0 bottom-0 z-0')}
        style={
          isDesktop
            ? undefined
            : ({ top: `${headerHeight}px`, '--map-bottom-inset': `${SHEET_PEEK_HEIGHT}px` } as React.CSSProperties)
        }
      >
        <LifeMapView
          ref={mapRef}
          cctv={layers.cctv ? cctvQ.data : undefined}
          toilet={layers.toilet ? toiletQ.data : undefined}
          hospital={layers.hospital ? hospitalQ.data : undefined}
          store={layers.store ? storeQ.data : undefined}
          restMarkers={rest.markers}
          onSelectRest={rest.select}
          labeledToiletIds={labeledToiletIds}
          labeledHospitalIds={labeledHospitalIds}
          labeledStoreIds={labeledStoreIds}
          selectedMarkerId={selectedMarkerId}
          initialCenter={{ lat: initial.lat, lng: initial.lng, zoom: initial.zoom }}
          myLocation={here}
          savedLocation={savedForMap}
          locationStatus={userLoc.status}
          onLocate={userLoc.refetch}
          savedGo={savedGo}
          loading={mapLoading}
          hint={hint}
          onSelectPoint={select}
          onSelectCell={handleSelectCell}
          areas={areas}
          onAreaSelect={handleAreaSelect}
          onViewportSync={handleViewportSync}
          onViewportChangeEnd={handleViewportChangeEnd}
        />
      </section>

      {isDesktop ? (
        /* ━━━ 데스크톱(xl+) — 좌 패널 400px ━━━ */
        <aside className="order-1 flex h-full w-[400px] shrink-0 flex-col border-r">
          <LifeGoToBox open={goToOpen} onOpenChange={setGoToOpen} savedLocation={savedForGoTo} onGo={handleGo} />
          {goToOpen ? null : (
            <>
              {/* 휴게소를 볼 때는 다른 레이어의 필터 줄을 접는다 — 네 줄이 패널을 다 차지해 목록이 안 보인다. */}
              <LifeLayerBar {...layerBarProps} section={restView ? 'layers' : 'all'} />
              {detailContent ?? (restTab ? restList(overlayCard) : nearbyList(overlayCard))}
            </>
          )}
          <LifeMapFooter status={statusQ.data} crime={crimeFooter} tour={tourFooter} rest={restFooter} restOnly={restView} />
        </aside>
      ) : (
        /* ━━━ 모바일 — 목록 시트 + (선택 시) 상세 시트. topOffset 은 통합 헤더 실측 높이. ━━━ */
        <>
          <BottomSheet
            snap={sheets.listSnap}
            onSnapChange={sheets.setListSnap}
            topOffset={headerHeight}
            peekHeight={SHEET_PEEK_HEIGHT}
            hidden={sheets.listHidden}
            disableScrollLock={sheets.listHidden}
            zIndex={20}
          >
            <div className="pb-4" data-testid="life-list-sheet">
              {restTab
                ? restList(overlayCard)
                : nearbyList(
                    <>
                      <LifeLayerBar section="filters" className="border-b-0 py-1" {...layerBarProps} />
                      {overlayCard}
                    </>,
                  )}
              <LifeMapFooter status={statusQ.data} crime={crimeFooter} tour={tourFooter} rest={restFooter} restOnly={restView} />
            </div>
          </BottomSheet>
          {(sel || rest.selectedId) && (
            <BottomSheet
              key={selectedMarkerId}
              snap={sheets.detailSnap}
              onSnapChange={sheets.setDetailSnap}
              topOffset={headerHeight}
              peekHeight={SHEET_PEEK_HEIGHT}
              zIndex={25}
            >
              <div className="pb-4" data-testid="life-detail-sheet">
                {detailContent}
              </div>
            </BottomSheet>
          )}
        </>
      )}
    </div>
  );
};

const DetailLoading = () => (
  <div className="flex flex-1 items-center justify-center py-8 text-sm text-muted-foreground">상세 불러오는 중…</div>
);

const DetailMissing = ({ text, onBack }: { text: string; onBack: () => void }) => (
  <div className="flex flex-1 flex-col items-center justify-center gap-2 px-4 py-8 text-center text-sm text-muted-foreground">
    {text}
    <button type="button" onClick={onBack} className="text-xs underline underline-offset-2">
      목록으로
    </button>
  </div>
);
