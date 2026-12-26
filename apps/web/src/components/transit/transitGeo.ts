import { readTransitViewport } from './transitMapViewport';

// 대중교통(버스·지하철) '내 주변'의 위치 받기·실패 종류·지도 중심 — 두 탭 공용(2026-12-27). 위치를 못 받으면 목록 맨 위
// 한 줄(TransitGeoNotice)로 알리고 지도 중심·저장한 내 위치에서 찾게 한다(예전엔 안내가 목록 자리를 통째로 차지했다).

export type TransitGeoError = 'insecure' | 'denied' | 'timeout' | 'unavailable';

// 한 줄 안내 문구 — 즐겨찾기 위 한 줄에 들어가게 짧게.
export const TRANSIT_GEO_ERROR_TEXT: Record<TransitGeoError, string> = {
  insecure: '이 연결에서는 내 위치를 쓸 수 없어요(보안 연결 HTTPS 필요).',
  denied: '위치 권한이 꺼져 있어요 — 브라우저 사이트 설정에서 켤 수 있어요.',
  timeout: '위치를 찾는 데 시간이 오래 걸렸어요.',
  unavailable: '지금 위치를 가져오지 못했어요.',
};

// '내 위치' 한 번 받기 — 성공하면 좌표, 실패하면 종류(권한 거부 1 / 위치 불가 2 / 시간 초과 3). 보안 연결(HTTPS·
// localhost)이 아니면 브라우저가 Geolocation 자체를 막는다.
export const requestTransitPosition = (
  onOk: (coords: { lat: number; lng: number }) => void,
  onError: (error: TransitGeoError) => void,
): void => {
  if (!('geolocation' in navigator) || !window.isSecureContext) {
    onError('insecure');
    return;
  }
  navigator.geolocation.getCurrentPosition(
    (pos) => onOk({ lat: pos.coords.latitude, lng: pos.coords.longitude }),
    (err) =>
      onError(err.code === err.PERMISSION_DENIED ? 'denied' : err.code === err.TIMEOUT ? 'timeout' : 'unavailable'),
    { enableHighAccuracy: false, timeout: 10_000 },
  );
};

// MapCanvas 기본 중심(서울시청) — 지도가 아직 한 번도 그려지지 않았을 때(지도 키 없음 등)의 '지도 중심'.
const MAP_DEFAULT_CENTER = { lat: 37.5665, lng: 126.978 };

// 지금 지도 중심 — 두 탭이 함께 쓰는 마지막 뷰포트(지도가 첫 렌더와 이동이 끝날 때마다 적어 둔다, transitMapViewport).
// 이벤트 핸들러에서만 읽는다(렌더 값이 아니다).
export const transitMapCenter = (): { lat: number; lng: number } => {
  const vp = readTransitViewport();
  return vp ? { lat: vp.lat, lng: vp.lng } : MAP_DEFAULT_CENTER;
};
