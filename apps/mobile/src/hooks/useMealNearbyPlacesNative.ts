import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Linking, Platform } from 'react-native';
import * as Location from 'expo-location';
import { useRestaurantsPublic } from '@repo/shared';
import {
  MEAL_NEARBY_COARSE_ACCURACY_M,
  mealNearbyBbox,
  mealNearbyRadiusM,
  pickMealNearbyPlaces,
  type LatLng,
  type MealNearbyPlace,
} from '@repo/utils';

// 근처 식당 후보(앱) — 웹 useMealNearbyPlaces 의 앱 판. 사진을 찍은 곳(EXIF)이나 지금 위치로 가까운 등록 식당 몇 곳을
// 내놓는다. 고르는 것은 사용자다(한 건물에 식당이 여럿이고 위치는 틀릴 수 있어 자동으로 정하지 않는다).
//
//   - 사진 위치가 있으면 그것이 먼저다 — 지난 끼니를 나중에 적어도 먹은 곳은 사진이 안다.
//   - 권한 창은 [근처 식당]을 눌렀을 때만 띄운다. 이미 허용해 두었으면 새 기록을 열 때 묻지 않고 바로 본다.
//   - 가게를 가릴 만큼 정확해야 한다. iOS 의 '정확한 위치'를 끈 허용은 권한 응답에 드러나지 않고 큰 오차로만 보인다.
//   - 좌표는 조회(공개 맛집 목록의 지도 범위)에만 쓰고 저장하지 않는다. 기록에는 고른 식당만 남는다.
//
// useUserLocationNative 는 동네 단위(저정밀)라 쓰지 않는다. 어디까지 찾고 몇 곳을 내놓을지는 웹과 같은 셈(@repo/utils)이다.

const TIMEOUT_MS = 10_000;
// 방금 받아 둔 위치는 그대로 쓴다. 가게를 가리기엔 모자란 것(동네 단위로 받아 둔 것)이면 새로 받는다.
const LAST_KNOWN = { maxAge: 60_000, requiredAccuracy: 100 } as const;

export type MealNearbyStatus = 'idle' | 'locating' | 'ready' | 'denied' | 'unavailable' | 'coarse';

export interface MealNearbyPlaces {
  status: MealNearbyStatus;
  /** 후보를 뽑은 기준 — 사진 찍은 곳인지 지금 위치인지. 아직 없으면 null. */
  source: 'photo' | 'device' | null;
  places: MealNearbyPlace[];
  /** 식당 목록을 받는 중. */
  loading: boolean;
  /** 식당 목록을 받지 못했다 — '근처에 없다'와 가른다. */
  failed: boolean;
  /** 측위 오차(m) — 'coarse' 일 때 안내에 쓴다. */
  accuracyM: number | null;
  /** 지금 위치로 찾는다(버튼) — 목록을 못 받았으면 다시 받는다. */
  locate: () => void;
  /** 설정에서 풀어야 하는 상태면 설정을 여는 함수, 아니면 null(Expo Web 은 늘 null — openSettings 가 없다). */
  openSettings: (() => void) | null;
}

// 위치 하나 — 방금 받아 둔 것이 있으면 그것, 없으면 새로. expo-location 은 제한 시간이 없어 경주시킨다.
const readPosition = async (tries: number): Promise<Location.LocationObject | null> => {
  const last = await Location.getLastKnownPositionAsync(LAST_KNOWN).catch(() => null);
  if (last) return last;
  for (let i = 0; i < tries; i += 1) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const pos = await Promise.race([
      Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High }),
      new Promise<null>((resolve) => {
        timer = setTimeout(() => resolve(null), TIMEOUT_MS);
      }),
    ]).finally(() => clearTimeout(timer));
    if (pos) return pos;
  }
  return null;
};

export const useMealNearbyPlacesNative = (opts: {
  photoLocation: LatLng | null;
  /** 열자마자 지금 위치로 찾아볼 만한 기록인지(지금 먹은 새 기록) — 이미 허용해 두었을 때만 실제로 찾는다. */
  auto: boolean;
}): MealNearbyPlaces => {
  const [device, setDevice] = useState<(LatLng & { accuracyM: number }) | null>(null);
  const [status, setStatus] = useState<MealNearbyStatus>('idle');
  // 거부됐고 앱이 다시 물을 수도 없는 상태 — 설정에서만 풀린다.
  const [blocked, setBlocked] = useState(false);
  // 진행 중인 측위 — 새 요청·언마운트가 앞선 응답을 버린다.
  const attempt = useRef(0);
  // [설정 열기]로 나갔다 — 돌아왔을 때 풀려 있으면 이어서 찾는다.
  const awaitingSettings = useRef(false);

  // silent — 누른 적 없이 해 보는 것(허용돼 있을 때만 부른다). 권한을 묻지 않고, 안 되면 조용히 원래대로 둔다.
  const run = useCallback(async (silent: boolean) => {
    const mine = ++attempt.current;
    const settle = (next: MealNearbyStatus, position: (LatLng & { accuracyM: number }) | null = null) => {
      if (mine !== attempt.current) return;
      setDevice(position);
      setStatus(next);
    };
    try {
      let permission = await Location.getForegroundPermissionsAsync();
      if (mine !== attempt.current) return;
      setStatus('locating');
      if (!permission.granted && permission.canAskAgain && !silent) {
        permission = await Location.requestForegroundPermissionsAsync();
        if (mine !== attempt.current) return;
      }
      setBlocked(!permission.granted && !permission.canAskAgain);
      if (!permission.granted) {
        settle(silent ? 'idle' : 'denied');
        return;
      }
      const pos = await readPosition(silent ? 1 : 2);
      if (!pos) {
        settle(silent ? 'idle' : 'unavailable');
        return;
      }
      const accuracyM = pos.coords.accuracy ?? 0;
      settle(accuracyM > MEAL_NEARBY_COARSE_ACCURACY_M ? 'coarse' : 'ready', {
        lat: pos.coords.latitude,
        lng: pos.coords.longitude,
        accuracyM,
      });
    } catch {
      // 위치 서비스가 꺼져 있거나 측위가 안 되는 곳.
      settle(silent ? 'idle' : 'unavailable');
    }
  }, []);

  // 이미 위치를 허용해 두었으면 새 기록을 열 때 바로 찾아본다(처음 열 때의 값으로 한 번). 권한이 없으면 아무것도 하지 않는다.
  const [autoOnOpen] = useState(opts.auto);
  useEffect(() => {
    if (!autoOnOpen) return undefined;
    let cancelled = false;
    void Location.getForegroundPermissionsAsync()
      .then((permission) => {
        if (!cancelled && permission.granted) void run(true);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [autoOnOpen, run]);
  // 화면을 닫으면 진행 중인 측위 응답을 버린다.
  useEffect(
    () => () => {
      attempt.current += 1;
    },
    [],
  );

  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state !== 'active' || !awaitingSettings.current) return;
      awaitingSettings.current = false;
      void Location.getForegroundPermissionsAsync()
        .then((permission) => {
          if (permission.granted) void run(false);
        })
        .catch(() => undefined);
    });
    return () => sub.remove();
  }, [run]);

  const photo = opts.photoLocation;
  const origin: LatLng | null = photo ?? (status === 'ready' ? device : null);
  const radiusM = mealNearbyRadiusM(photo ? null : (device?.accuracyM ?? 0));
  const list = useRestaurantsPublic(origin ? { bbox: mealNearbyBbox(origin, radiusM), limit: 60 } : {}, {
    enabled: origin !== null,
  });
  const failed = origin !== null && list.isError && !list.isFetching;

  return {
    status: photo ? 'ready' : status,
    source: photo ? 'photo' : origin ? 'device' : null,
    places: origin && list.data && !list.isPlaceholderData && !failed ? pickMealNearbyPlaces(origin, list.data.items, radiusM) : [],
    // 앞 자리의 목록이 잠깐 남아 있는 동안(placeholder)도 받는 중이다 — '근처에 없다'나 덜 찬 후보가 스쳐 지나가지 않게.
    loading: origin !== null && list.isFetching && (!list.data || list.isPlaceholderData),
    failed,
    accuracyM: photo || !device ? null : Math.round(device.accuracyM),
    locate: () => {
      if (failed) void list.refetch();
      else void run(false);
    },
    openSettings:
      Platform.OS !== 'web' && !photo && (status === 'coarse' || (status === 'denied' && blocked))
        ? () => {
            awaitingSettings.current = true;
            Linking.openSettings().catch(() => {
              awaitingSettings.current = false;
            });
          }
        : null,
  };
};
