import { useCallback, useRef, useState } from 'react';
import { acquirePosition } from '@repo/shared';
import type { LatLng } from '@repo/utils';
import type { TransitGeoError } from '~/components/transit/transitGeo';

// 휴게소 목록의 '앞으로 나올 곳만' 에 쓸 내 위치 — 지도 '내 위치' 단추(useUserLocation)와 따로 둔다: 그쪽은 받으면 지도를 동네
// 크기로 옮기고 5분 전 위치도 쓰는데, 고속도로에서는 5분이면 8km 를 가고 지도는 앞쪽 노선을 보여야 한다. 단추를 눌렀을 때만
// 받고(진입만으로 권한 창을 띄우지 않는다) 어디에도 저장하지 않는다. 달리는 동안 스스로 따라가지는 않는다 — 다시 받기 단추로.

const MAX_AGE_MS = 30_000;

export interface RestAheadLocation {
  on: boolean;
  locating: boolean;
  me: LatLng | null;
  error: TransitGeoError | null;
}
const OFF: RestAheadLocation = { on: false, locating: false, me: null, error: null };

export const useRestAhead = () => {
  const [state, setState] = useState<RestAheadLocation>(OFF);
  // 기다리는 사이 끄거나 다시 누르면 앞선 요청의 결과를 버린다.
  const attemptRef = useRef(0);

  const stop = useCallback(() => {
    attemptRef.current += 1;
    setState(OFF);
  }, []);
  // 받은 위치를 돌려준다(못 받았거나 그 사이 취소됐으면 null).
  const locate = useCallback(async (): Promise<LatLng | null> => {
    attemptRef.current += 1;
    const mine = attemptRef.current;
    if (!('geolocation' in navigator) || window.isSecureContext === false) {
      setState({ on: true, locating: false, me: null, error: 'insecure' });
      return null;
    }
    setState((prev) => ({ on: true, locating: true, me: prev.me, error: null }));
    const r = await acquirePosition({ timeout: 10_000, maxTries: 2, highAccuracy: true, maxAgeMs: MAX_AGE_MS, isCancelled: () => mine !== attemptRef.current });
    if (!r || mine !== attemptRef.current) return null;
    // 새로 못 받으면 옛 위치도 버린다 — 지나온 곳을 앞에 있다고 하지 않게.
    setState(r.status === 'granted' ? { on: true, locating: false, me: r.coords, error: null } : { on: true, locating: false, me: null, error: r.status });
    return r.status === 'granted' ? r.coords : null;
  }, []);

  return { state, locate, stop };
};
