import { forwardRef, useCallback, useMemo } from 'react';
import { Loader2, ZoomIn } from 'lucide-react';
import { useMapConfigState, type UserLocationStatus } from '@repo/shared';
import type { LifeMapCellType, LifeMapPointsResultType } from '@repo/api-contract';
import { buildAirSavedLocationMarkerDataUrl, buildMyLocationMarkerDataUrl, type LifeMapLayer } from '@repo/utils';
import { MapKeyGate } from '~/components/map/MapKeyGate';
import { MapCanvas, type MapAreas, type MapCanvasHandle, type MapMarker, type MapViewport } from '~/components/restaurant/MapCanvas';
import { MyLocationButton, type MyLocationSavedGo } from '~/components/restaurant/MyLocationButton';
import { buildLifeMarkers, lifeCellAt, parseLifeMarkerId } from './lifeMapMarkers';
import { parseRestMarkerId } from './restAreaView';

// 일상지도 지도 뷰 — MapCanvas 한 장에 CCTV 점/셀 + 화장실·병의원·생활편의 원/핀을 한 소스로 그린다
// (화장실·병의원을 뒤에 넣어 점 위에 오게). 내 위치(파란 점)·저장 위치(보라 점)는 fit 에서
// 빠지는 오버레이. 배경(면) 레이어(범죄 통계 choropleth)는 areas 로 그대로 넘겨 맨 아래에 깐다.
// 키 관문(받는 중/미등록/실패)은 MapKeyGate — 대기·집값·등산·주차·바다 지도와 같은 판정.

const MY_LOCATION_URL = buildMyLocationMarkerDataUrl();
const SAVED_LOCATION_URL = buildAirSavedLocationMarkerDataUrl();
const MY_LOCATION_ID = 'my-location';
const SAVED_LOCATION_ID = 'saved-location';
const EMPTY_IDS: ReadonlySet<string> = new Set();

interface Props {
  cctv: LifeMapPointsResultType | undefined;
  toilet: LifeMapPointsResultType | undefined;
  hospital: LifeMapPointsResultType | undefined;
  store: LifeMapPointsResultType | undefined;
  // 고속도로 휴게소 마커(레이어가 꺼져 있으면 빈 배열).
  restMarkers: MapMarker[];
  onSelectRest: (id: string) => void;
  // 라벨을 붙일 화장실/병의원/생활편의 id(주변 목록 + 선택).
  labeledToiletIds?: ReadonlySet<string>;
  labeledHospitalIds?: ReadonlySet<string>;
  labeledStoreIds?: ReadonlySet<string>;
  selectedMarkerId: string | null;
  initialCenter: { lat: number; lng: number; zoom: number };
  myLocation: { lat: number; lng: number } | null;
  savedLocation: { lat: number; lng: number } | null;
  locationStatus: UserLocationStatus;
  onLocate: () => void;
  // 내 위치를 못 받았을 때 '내 위치' 단추 안내에 둘 '저장한 내 위치로 가기'(2026-12-27) — 저장 위치가 있을 때만.
  savedGo?: MyLocationSavedGo | null;
  loading: boolean;
  // 상단 중앙 안내(셀 모드 → 확대 안내, 절단 안내). null 이면 숨김.
  hint: string | null;
  onSelectPoint: (layer: LifeMapLayer, id: string) => void;
  onSelectCell: (layer: LifeMapLayer, cell: LifeMapCellType) => void;
  // 배경(면) 레이어 — null 이면 없음. 면 클릭은 마커가 안 맞았을 때만 온다.
  areas?: MapAreas | null;
  onAreaSelect?: (key: string) => void;
  onViewportSync: (vp: MapViewport) => void;
  onViewportChangeEnd: (vp: MapViewport) => void;
  poolKey?: string;
}

export const LifeMapView = forwardRef<MapCanvasHandle, Props>(function LifeMapView(
  {
    cctv,
    toilet,
    hospital,
    store,
    restMarkers,
    onSelectRest,
    labeledToiletIds = EMPTY_IDS,
    labeledHospitalIds = EMPTY_IDS,
    labeledStoreIds = EMPTY_IDS,
    selectedMarkerId,
    initialCenter,
    myLocation,
    savedLocation,
    locationStatus,
    onLocate,
    savedGo = null,
    loading,
    hint,
    onSelectPoint,
    onSelectCell,
    areas = null,
    onAreaSelect,
    onViewportSync,
    onViewportChangeEnd,
    poolKey = 'life',
  },
  ref,
) {
  const mapKey = useMapConfigState();

  const markers = useMemo<MapMarker[]>(
    () => [
      ...buildLifeMarkers('cctv', cctv, EMPTY_IDS),
      ...buildLifeMarkers('toilet', toilet, labeledToiletIds),
      ...buildLifeMarkers('hospital', hospital, labeledHospitalIds),
      ...buildLifeMarkers('store', store, labeledStoreIds),
      ...restMarkers,
    ],
    [cctv, toilet, hospital, store, restMarkers, labeledToiletIds, labeledHospitalIds, labeledStoreIds],
  );
  const overlayMarkers = useMemo<MapMarker[]>(() => {
    const out: MapMarker[] = [];
    if (savedLocation) {
      out.push({
        id: SAVED_LOCATION_ID,
        lat: savedLocation.lat,
        lng: savedLocation.lng,
        label: '내 위치',
        icon: { src: SAVED_LOCATION_URL, selectedSrc: SAVED_LOCATION_URL },
      });
    }
    if (myLocation) {
      out.push({ id: MY_LOCATION_ID, lat: myLocation.lat, lng: myLocation.lng, icon: { src: MY_LOCATION_URL, selectedSrc: MY_LOCATION_URL } });
    }
    return out;
  }, [myLocation, savedLocation]);

  const handleMarkerSelect = useCallback(
    (markerId: string) => {
      const restId = parseRestMarkerId(markerId);
      if (restId) {
        onSelectRest(restId);
        return;
      }
      const parsed = parseLifeMarkerId(markerId);
      if (!parsed) return;
      if (parsed.kind === 'point') {
        onSelectPoint(parsed.layer, parsed.id);
        return;
      }
      const source = parsed.layer === 'cctv' ? cctv : parsed.layer === 'toilet' ? toilet : parsed.layer === 'hospital' ? hospital : store;
      const cell = lifeCellAt(source, parsed.index);
      if (cell) onSelectCell(parsed.layer, cell);
    },
    [cctv, toilet, hospital, store, onSelectPoint, onSelectCell, onSelectRest],
  );

  return (
    <MapKeyGate map={mapKey} className="size-full bg-muted/30 p-6">
      {(apiKey, notice) => (
        <div className="relative size-full" data-testid="life-map-view">
          <MapCanvas
            ref={ref}
            apiKey={apiKey}
            poolKey={poolKey}
            markers={markers}
            overlayMarkers={overlayMarkers}
            selectedMarkerId={selectedMarkerId}
            initialCenter={initialCenter}
            onMarkerSelect={handleMarkerSelect}
            areas={areas}
            onAreaSelect={onAreaSelect}
            onViewportSync={onViewportSync}
            onViewportChangeEnd={onViewportChangeEnd}
          />
          {notice}
          {/* 상단 중앙 — 로딩 칩 / 확대 안내 칩(같은 슬롯, 로딩이 우선). */}
          {loading ? (
            <div className="absolute left-1/2 top-3 z-10 inline-flex -translate-x-1/2 items-center gap-1.5 rounded-full border bg-background/95 px-3 py-1.5 text-xs font-medium text-muted-foreground shadow-md">
              <Loader2 className="size-3.5 animate-spin" />
              불러오는 중…
            </div>
          ) : hint ? (
            <div
              className="absolute left-1/2 top-3 z-10 inline-flex max-w-[calc(100%-1.5rem)] -translate-x-1/2 items-center gap-1.5 rounded-full border bg-background/95 px-3 py-1.5 text-xs font-medium text-muted-foreground shadow-md"
              data-testid="life-map-hint"
            >
              <ZoomIn className="size-3.5 shrink-0" />
              <span className="truncate">{hint}</span>
            </div>
          ) : null}
          {/* 우하단 — 내 위치(좌하단은 MapCanvas 레이어 컨트롤). 아래 여백은 시트 inset 변수 반영. */}
          <div className="absolute bottom-[calc(0.75rem+var(--map-bottom-inset,0px))] right-3 z-10">
            <MyLocationButton status={locationStatus} onClick={onLocate} saved={savedGo} />
          </div>
        </div>
      )}
    </MapKeyGate>
  );
});
