import { LocateOff } from 'lucide-react';
import { TRANSIT_GEO_ERROR_TEXT, type TransitGeoError } from './transitGeo';

// 내 위치를 못 받았을 때 목록 맨 위 한 줄(2026-12-27) — 버스·지하철 공용. 예전엔 거부·시간 초과 안내가 목록 자리를
// 통째로 차지해 즐겨찾기까지 가렸고, 지도를 옮겨도 그 자리에서 찾을 길이 없었다(재검색 단추는 주변 모드에서만 뜬다).
// 지도 중심에서 찾기와 저장한 내 위치(날씨·대기와 공유 — 있을 때만)에서 찾기를 둔다. 아래 목록·즐겨찾기는 그대로 보인다.

const ACTION_CLASS =
  'inline-flex h-7 items-center rounded-md border bg-background px-2 font-medium text-foreground transition-colors hover:bg-accent hover:text-accent-foreground';

export const TransitGeoNotice = ({
  error,
  onMapCenter,
  savedLabel = null,
  onSaved,
}: {
  error: TransitGeoError;
  onMapCenter(): void;
  // 저장한 내 위치 이름(없으면 null — '저장한 내 위치에서 찾기'). 단추는 onSaved 가 있을 때만.
  savedLabel?: string | null;
  onSaved?(): void;
}) => (
  <div
    role="status"
    data-testid="transit-geo-notice"
    className="mb-2 flex flex-wrap items-center gap-x-2 gap-y-1.5 rounded-md bg-muted px-3 py-2 text-xs text-muted-foreground"
  >
    <span className="flex min-w-0 flex-1 basis-48 items-center gap-1.5">
      <LocateOff className="size-3.5 shrink-0" aria-hidden />
      {TRANSIT_GEO_ERROR_TEXT[error]}
    </span>
    <span className="flex flex-wrap gap-1.5">
      <button type="button" onClick={onMapCenter} className={ACTION_CLASS}>
        지도 중심에서 찾기
      </button>
      {onSaved && (
        <button type="button" onClick={onSaved} className={ACTION_CLASS}>
          저장한 내 위치{savedLabel ? `(${savedLabel})` : ''}에서 찾기
        </button>
      )}
    </span>
  </div>
);
