import { useCallback, useEffect, useMemo, useRef, type RefObject } from 'react';
import type { RestAreaSummaryType } from '@repo/api-contract';
import { useLoadState, useRestAreaDetail, useRestAreas } from '@repo/shared';
import type { MapCanvasHandle } from '~/components/restaurant/MapCanvas';
import { useLifeMapPrefsStore } from '~/stores/lifeMapPrefsStore';
import { buildRestAreaMarkers, formatRestRoute, parseRestMarkerId, parseRestRoute, restAreaCoords, restMarkerId, type RestRouteSel } from './restAreaView';

// 일상지도의 고속도로 휴게소 레이어 — 걸어갈 거리(bbox·반경)가 전제인 점 레이어 4종과 달리 전국 한 벌을 한 번에 받아 전국 화면부터
// 점으로 찍고, 목록은 노선·방향을 골라 가는 순서대로 본다(기본 꺼짐). 주소가 진실: 고른 노선 ?rr=0010.fwd, 고른 휴게소
// ?sel=rest:코드 — 레이어를 꺼 둔 사람이 그런 주소로 들어와도 보이게, 주소에 있으면 켠 것으로 친다. 노선을 고르면 그 노선이 다 보이게
// 지도를 맞추고 ll·z 를 비운다(주소만으로 같은 화면이 다시 열리게).

const ROUTE_FIT_PADDING = 48;
// 목록에서 휴게소를 고르면 이 줌으로 — 휴게소와 앞뒤 고속도로가 함께 보이는 정도.
const DETAIL_ZOOM = 14;

interface Options {
  params: URLSearchParams;
  setParams: (patch: Record<string, string | null>) => void;
  mapRef: RefObject<MapCanvasHandle | null>;
  // 사용자가 지도를 옮겼는지(페이지 공용) — 노선에 맞춘 뒤 저장 위치로 날아가지 않게 여기서도 켠다.
  userMovedRef: RefObject<boolean>;
  // 지도가 첫 화면을 그렸는지.
  mapReady: boolean;
  // 주소에 지도 자리(ll)가 있어 그대로 열렸는지 — 그러면 노선에 맞추지 않는다.
  openedAtUrlView: boolean;
  flyInset: () => { bottomInset: number } | undefined;
}

export const useRestAreaLayer = ({ params, setParams, mapRef, userMovedRef, mapReady, openedAtUrlView, flyInset }: Options) => {
  const pref = useLifeMapPrefsStore((s) => s.restAreas);
  const setPref = useLifeMapPrefsStore((s) => s.setRestAreas);
  const routeRaw = params.get('rr');
  const route = useMemo(() => parseRestRoute(routeRaw), [routeRaw]);
  const selectedId = parseRestMarkerId(params.get('sel'));
  const on = pref || route !== null || selectedId !== null;

  const query = useRestAreas(on);
  const data = query.data;
  const load = useLoadState(query, 'rest');
  const detail = useRestAreaDetail(selectedId);
  const markers = useMemo(() => (on ? buildRestAreaMarkers(data, route) : []), [on, data, route]);

  const select = useCallback((id: string) => setParams({ sel: restMarkerId(id) }), [setParams]);
  const selectFromList = useCallback(
    (area: RestAreaSummaryType) => {
      select(area.id);
      if (area.lat !== null && area.lng !== null) mapRef.current?.flyTo(area.lat, area.lng, DETAIL_ZOOM, flyInset());
    },
    [select, mapRef, flyInset],
  );
  const fitRoute = useCallback(
    (code: string) => {
      const coords = data ? restAreaCoords(data, code) : [];
      if (coords.length > 0) mapRef.current?.fitToCoords(coords, ROUTE_FIT_PADDING, flyInset());
    },
    [data, mapRef, flyInset],
  );
  const currentCode = route?.code ?? null;
  const pickRoute = useCallback(
    (next: RestRouteSel | null) => {
      // 방향만 바꾸거나 노선을 풀면 보던 자리를 그대로 둔다.
      if (!next || next.code === currentCode) {
        setParams({ rr: formatRestRoute(next) });
        return;
      }
      userMovedRef.current = true;
      setParams({ rr: formatRestRoute(next), ll: null, z: null });
      fitRoute(next.code);
    },
    [currentCode, setParams, userMovedRef, fitRoute],
  );
  // 켜고 끄기 — 끌 때는 주소에 남은 노선·선택도 비운다(남으면 다시 켜진 것으로 본다).
  const toggle = useCallback(() => {
    setPref(!on);
    if (on) setParams({ rr: null, ...(selectedId ? { sel: null } : {}) });
  }, [on, selectedId, setPref, setParams]);

  // 노선 주소로 바로 들어왔으면 자료가 온 뒤 그 노선이 다 보이게 1회 맞춘다(지도 자리·선택이 주소에 있으면 그쪽이 먼저).
  const fittedRef = useRef(false);
  useEffect(() => {
    if (fittedRef.current || !mapReady || !data) return;
    fittedRef.current = true;
    if (currentCode && !openedAtUrlView && !selectedId && !userMovedRef.current) fitRoute(currentCode);
  }, [mapReady, data, currentCode, openedAtUrlView, selectedId, userMovedRef, fitRoute]);

  return { on, route, selectedId, data, load, loading: on && query.isLoading, detail, markers, select, selectFromList, pickRoute, toggle };
};
