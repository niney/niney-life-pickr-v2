import { useCallback, useEffect, useMemo, useRef, type RefObject } from 'react';
import { useLoadState, useRestAreaDetail, useRestAreas } from '@repo/shared';
import { isRestShelterId, type LatLng } from '@repo/utils';
import type { MapCanvasHandle, MapViewport } from '~/components/restaurant/MapCanvas';
import { useLifeMapPrefsStore } from '~/stores/lifeMapPrefsStore';
import {
  REST_AHEAD_MAX_OFF_M,
  REST_ROUTE_ALL,
  buildRestAreaMarkers,
  formatRestRoute,
  parseRestMarkerId,
  parseRestRoute,
  restAheadOf,
  restAreaRows,
  restMarkerId,
  restStopCoords,
  restStops,
  type RestRouteSel,
  type RestStop,
  type RestStopFilter,
} from './restAreaView';
import { useRestAhead } from './useRestAhead';

// 일상지도의 고속도로 휴게소 레이어 — 걸어갈 거리(bbox·반경)가 전제인 점 레이어 4종과 달리 전국 한 벌을 한 번에 받아 전국 화면부터
// 점으로 찍고, 목록은 노선·방향을 골라 가는 순서대로 본다(기본 꺼짐). 주소가 진실: 고른 노선 ?rr=0010.fwd, 고른 휴게소
// ?sel=rest:코드(졸음쉼터는 rest:s…) — 레이어를 꺼 둔 사람이 그런 주소로 들어와도 보이게, 주소에 있으면 켠 것으로 친다(메뉴 '휴게소' 는 ?rr=all). 노선을 고르면
// 그 노선이 다 보이게 지도를 맞추고 ll·z 를 비운다(주소만으로 같은 화면이 다시 열리게). '앞으로 나올 곳만' 은 내 위치에 달린 것이라
// 주소에 싣지 않는다 — 보낸 사람의 위치로 걸러진 목록이 열리면 안 된다.

const ROUTE_FIT_PADDING = 48;
// 목록에서 휴게소를 고르면 이 줌으로 — 휴게소와 앞뒤 고속도로가 함께 보이는 정도.
const DETAIL_ZOOM = 14;
// '앞으로 나올 곳만' 을 켜면 내 위치와 앞의 이만큼이 보이게.
const AHEAD_FIT_STOPS = 4;
// 메뉴 '휴게소' 로 열면 가까운 휴게소 이만큼이 보이게.
const NEAR_FIT_AREAS = 4;

interface Options {
  params: URLSearchParams;
  setParams: (patch: Record<string, string | null>) => void;
  mapRef: RefObject<MapCanvasHandle | null>;
  // 사용자가 지도를 옮겼는지(페이지 공용) — 노선에 맞춘 뒤 저장 위치로 날아가지 않게 여기서도 켠다.
  userMovedRef: RefObject<boolean>;
  // 지도가 첫 화면을 그렸는지.
  mapReady: boolean;
  // 지금 지도 자리와 저장한 내 위치 — 메뉴로 열 때 어디 가까이를 보일지(저장 위치가 먼저).
  viewportRef: RefObject<MapViewport | null>;
  home: LatLng | null;
  // 주소에 지도 자리(ll)가 있어 그대로 열렸는지 — 그러면 노선에 맞추지 않는다.
  openedAtUrlView: boolean;
  flyInset: () => { bottomInset: number } | undefined;
}

export const useRestAreaLayer = ({ params, setParams, mapRef, userMovedRef, mapReady, viewportRef, home, openedAtUrlView, flyInset }: Options) => {
  const pref = useLifeMapPrefsStore((s) => s.restAreas);
  const setPref = useLifeMapPrefsStore((s) => s.setRestAreas);
  const shelters = useLifeMapPrefsStore((s) => s.restShelters);
  const setShelters = useLifeMapPrefsStore((s) => s.setRestShelters);
  const routeRaw = params.get('rr');
  const route = useMemo(() => parseRestRoute(routeRaw), [routeRaw]);
  const selectedId = parseRestMarkerId(params.get('sel'));
  const menuOpen = routeRaw === REST_ROUTE_ALL;
  const on = pref || menuOpen || route !== null || selectedId !== null;

  const query = useRestAreas(on);
  const data = query.data;
  const load = useLoadState(query, 'rest');

  // 고른 곳 — 졸음쉼터는 목록에 있는 것이 전부라 따로 받지 않는다.
  const shelterPicked = selectedId !== null && isRestShelterId(selectedId);
  const detail = useRestAreaDetail(shelterPicked ? null : selectedId);
  const shelter = shelterPicked ? (data?.shelters.find((s) => s.id === selectedId) ?? null) : null;
  const selectedMissing = shelterPicked ? !shelter && (data !== undefined || query.isError) : detail.isError;

  // 앞으로 나올 곳만 — 방향을 고른 노선에서만. 노선에서 멀면(offM) 거르지 않고 그렇다고 알린다.
  const { state: location, locate, stop: stopAhead } = useRestAhead();
  const position = useMemo(() => (data && route?.dir && location.me ? restAheadOf(data, route.code, location.me) : null), [data, route, location.me]);
  const aheadPos = position && position.offM <= REST_AHEAD_MAX_OFF_M ? position : null;
  const filter = useMemo<RestStopFilter>(() => ({ sel: route, shelters, ahead: aheadPos }), [route, shelters, aheadPos]);
  const markers = useMemo(() => (on ? buildRestAreaMarkers(data, filter, selectedId) : []), [on, data, filter, selectedId]);

  const select = useCallback((id: string) => setParams({ sel: restMarkerId(id) }), [setParams]);
  const selectFromList = useCallback(
    ({ at }: RestStop) => {
      select(at.id);
      if (at.lat !== null && at.lng !== null) mapRef.current?.flyTo(at.lat, at.lng, DETAIL_ZOOM, flyInset());
    },
    [select, mapRef, flyInset],
  );
  const fitTo = useCallback(
    (coords: LatLng[]) => {
      if (coords.length > 0) mapRef.current?.fitToCoords(coords, ROUTE_FIT_PADDING, flyInset());
    },
    [mapRef, flyInset],
  );
  // 노선 하나 전부(양방향)가 보이게.
  const fitRoute = useCallback(
    (code: string) => fitTo(data ? restStopCoords(restStops(data, { sel: { code, dir: null }, shelters })) : []),
    [data, shelters, fitTo],
  );
  const currentCode = route?.code ?? null;
  const pickRoute = useCallback(
    (next: RestRouteSel | null) => {
      if (!next?.dir) stopAhead();
      // 주소로 들어와 켜진 것처럼 보이던 사람도 여기서부터는 켠 것 — 노선을 풀었다고 레이어째 사라지지 않게.
      setPref(true);
      // 방향만 바꾸거나 노선을 풀면 보던 자리를 그대로 둔다.
      if (!next || next.code === currentCode) {
        setParams({ rr: formatRestRoute(next) });
        return;
      }
      userMovedRef.current = true;
      setParams({ rr: formatRestRoute(next), ll: null, z: null });
      fitRoute(next.code);
    },
    [currentCode, setPref, setParams, userMovedRef, fitRoute, stopAhead],
  );
  // 상세에서 목록으로 — 공유받은 휴게소 주소로 들어왔어도 휴게소 목록이 나오게 켜 둔다.
  const backToList = useCallback(() => {
    setPref(true);
    setParams({ sel: null });
  }, [setPref, setParams]);
  const startAhead = useCallback(async () => {
    const me = await locate();
    const pos = me && data && route ? restAheadOf(data, route.code, me) : null;
    if (!me || !data || !pos || pos.offM > REST_AHEAD_MAX_OFF_M) return;
    userMovedRef.current = true;
    fitTo([me, ...restStopCoords(restAreaRows(data, { sel: route, shelters, ahead: pos }, me).slice(0, AHEAD_FIT_STOPS))]);
  }, [locate, data, route, shelters, userMovedRef, fitTo]);
  // 메뉴로 연 뒤 다른 목록으로 — 주소의 all 은 거두되 레이어는 켜 둔다.
  const leaveMenu = useCallback(() => {
    setPref(true);
    setParams({ rr: null });
  }, [setPref, setParams]);
  // 켜고 끄기 — 끌 때는 주소에 남은 노선·선택도 비운다(남으면 다시 켜진 것으로 본다).
  const toggle = useCallback(() => {
    setPref(!on);
    if (!on) return;
    stopAhead();
    setParams({ rr: null, ...(selectedId ? { sel: null } : {}) });
  }, [on, selectedId, setPref, setParams, stopAhead]);

  // 노선 주소로 바로 들어왔으면 자료가 온 뒤 그 노선이 다 보이게 1회 맞춘다(지도 자리·선택이 주소에 있으면 그쪽이 먼저).
  const fittedRef = useRef(false);
  useEffect(() => {
    if (fittedRef.current || !mapReady || !data) return;
    fittedRef.current = true;
    if (currentCode && !openedAtUrlView && !selectedId && !userMovedRef.current) fitRoute(currentCode);
  }, [mapReady, data, currentCode, openedAtUrlView, selectedId, userMovedRef, fitRoute]);

  // 메뉴 '휴게소' 로 열었으면(보던 중에 눌러도) 동네 크기 지도에는 휴게소가 안 보이므로 가까운 몇 곳이 함께 보이게 맞춘다. 주소에 지도
  // 자리(ll)가 있으면 보던 화면이라 두고, 저장한 내 위치가 늦게 오면 그 둘레로 한 번 더 맞춘다.
  const menuFitRef = useRef<string | null>(null);
  const hasView = params.has('ll');
  useEffect(() => {
    if (!menuOpen) {
      menuFitRef.current = null;
      return;
    }
    const vp = viewportRef.current;
    if (!mapReady || !vp || !data || hasView || selectedId) return;
    const key = home ? `${home.lat},${home.lng}` : 'here';
    if (menuFitRef.current === key) return;
    menuFitRef.current = key;
    userMovedRef.current = true;
    const from = home ?? { lat: vp.centerLat, lng: vp.centerLng };
    fitTo([from, ...restStopCoords(restAreaRows(data, { sel: null, shelters: false }, from).slice(0, NEAR_FIT_AREAS))]);
  }, [menuOpen, mapReady, viewportRef, data, hasView, selectedId, home, userMovedRef, fitTo]);

  return {
    on,
    menuOpen,
    leaveMenu,
    route,
    filter,
    selectedId,
    data,
    load,
    loading: on && query.isLoading,
    area: detail.data,
    shelter,
    // 고른 곳의 자리(위치를 모르는 휴게소는 lat·lng 가 null).
    selected: shelter ?? detail.data ?? null,
    selectedMissing,
    markers,
    // offM = 켰는데 노선에서 너무 멀 때의 거리.
    ahead: { ...location, offM: position && !aheadPos ? position.offM : null, start: startAhead, stop: stopAhead },
    setShelters,
    select,
    selectFromList,
    backToList,
    pickRoute,
    toggle,
  };
};
export type RestAreaLayer = ReturnType<typeof useRestAreaLayer>;
