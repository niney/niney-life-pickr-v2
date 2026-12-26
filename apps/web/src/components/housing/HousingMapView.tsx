import { forwardRef, useCallback, useMemo, useState } from 'react';
import { Loader2, ZoomIn } from 'lucide-react';
import { useMapConfigState, type UserLocationStatus } from '@repo/shared';
import type { HousingCellType, HousingPointsResultType } from '@repo/api-contract';
import { buildAirSavedLocationMarkerDataUrl, buildMyLocationMarkerDataUrl, todayKst, type HousingDealType } from '@repo/utils';
import { MapKeyGate } from '~/components/map/MapKeyGate';
import { MapCanvas, type MapCanvasHandle, type MapMarker, type MapViewport } from '~/components/restaurant/MapCanvas';
import { MyLocationButton, type MyLocationSavedGo } from '~/components/restaurant/MyLocationButton';
import { buildHousingMarkers, housingCellAt, parseHousingMarkerId } from './housingMarkers';

// 집값 지도 뷰 — MapCanvas 한 장에 단지 가격 배지(또는 저줌 평당가 셀)를 한 소스로 그린다. 내 위치
// (파란 점)·저장 위치(보라 점)는 fit 에서 빠지는 오버레이. 키 관문(받는 중/미등록/실패)은 MapKeyGate —
// 일상지도·대기·등산·주차·바다 지도와 같은 판정.

const MY_LOCATION_URL = buildMyLocationMarkerDataUrl();
const SAVED_LOCATION_URL = buildAirSavedLocationMarkerDataUrl();
const MY_LOCATION_ID = 'my-location';
const SAVED_LOCATION_ID = 'saved-location';

interface Props {
  data: HousingPointsResultType | undefined;
  dealType: HousingDealType;
  selectedComplexId: string | null;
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
  onSelectComplex: (id: string) => void;
  onSelectCell: (cell: HousingCellType) => void;
  onViewportSync: (vp: MapViewport) => void;
  onViewportChangeEnd: (vp: MapViewport) => void;
  poolKey?: string;
}

export const HousingMapView = forwardRef<MapCanvasHandle, Props>(function HousingMapView(
  {
    data,
    selectedComplexId,
    initialCenter,
    myLocation,
    savedLocation,
    locationStatus,
    onLocate,
    savedGo = null,
    loading,
    hint,
    onSelectComplex,
    onSelectCell,
    onViewportSync,
    onViewportChangeEnd,
    poolKey = 'housing',
  },
  ref,
) {
  const mapKey = useMapConfigState();

  // 오래된 거래(12개월 넘음) 배지 판정의 기준일 — 렌더 중 날짜를 새로 읽지 않게 처음 그린 날(KST)을 잡아 둔다.
  const [todayYmd] = useState(() => todayKst());
  const markers = useMemo<MapMarker[]>(() => buildHousingMarkers(data, todayYmd), [data, todayYmd]);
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
      const parsed = parseHousingMarkerId(markerId);
      if (!parsed) return;
      if (parsed.kind === 'complex') {
        onSelectComplex(parsed.id);
        return;
      }
      const cell = housingCellAt(data, parsed.index);
      if (cell) onSelectCell(cell);
    },
    [data, onSelectComplex, onSelectCell],
  );

  return (
    <MapKeyGate map={mapKey} className="size-full bg-muted/30 p-6">
      {(apiKey, notice) => (
        <div className="relative size-full" data-testid="housing-map-view">
          <MapCanvas
            ref={ref}
            apiKey={apiKey}
            poolKey={poolKey}
            markers={markers}
            overlayMarkers={overlayMarkers}
            selectedMarkerId={selectedComplexId ? `c:${selectedComplexId}` : null}
            initialCenter={initialCenter}
            onMarkerSelect={handleMarkerSelect}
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
              data-testid="housing-map-hint"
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
