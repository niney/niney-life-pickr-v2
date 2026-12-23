import { computeBboxAround, formatBbox, haversineM, type LatLng } from './geo.js';

// 식단 '근처 식당' 후보의 셈(웹·앱 공용) — 어디까지 찾고, 무엇을 몇 곳 내놓을지. 위치를 받는 일(브라우저 · expo-location)과
// 권한은 플랫폼마다 다르지만 이 규칙은 같아야 같은 자리에서 같은 식당이 나온다.

// 사진 위치·정확한 측위의 탐색 반경. 한 블록 안쪽.
const BASE_RADIUS_M = 150;
// 오차가 크면 그만큼 넓혀 보되 이 이상은 넓히지 않는다.
const MAX_RADIUS_M = 500;
// 오차만큼 넓힐 때 덤으로 얹는 거리.
const ACCURACY_PADDING_M = 100;
const MAX_PLACES = 5;
// 조회 범위는 반경을 조금 넉넉히 감싼다(목록은 사각 범위로 받고 거리는 여기서 다시 잰다).
const BBOX_MARGIN = 1.2;

/** 오차 반경이 이보다 크면 어느 가게인지 가릴 수 없다 — 후보를 내지 않는다. */
export const MEAL_NEARBY_COARSE_ACCURACY_M = 400;

/** 새 기록을 열자마자 지금 위치로 찾아볼 만한 시간 — 먹은 시각이 지금에서 이 안쪽일 때만 지금 있는 곳이 먹은 곳이다. */
export const MEAL_NEARBY_AUTO_WINDOW_MS = 2 * 60 * 60 * 1000;

/** 찾을 반경(m). 사진에 찍힌 위치는 오차를 모르니 null 을 넘긴다. */
export const mealNearbyRadiusM = (accuracyM: number | null): number =>
  accuracyM === null
    ? BASE_RADIUS_M
    : Math.min(MAX_RADIUS_M, Math.max(BASE_RADIUS_M, accuracyM + ACCURACY_PADDING_M));

/** 공개 맛집 목록에 넘길 지도 범위. 소수 5자리(약 1m)로 잘라 조회 키가 측위 잡음마다 달라지지 않는다. */
export const mealNearbyBbox = (origin: LatLng, radiusM: number): string =>
  formatBbox(computeBboxAround(origin, (radiusM * BBOX_MARGIN) / 1000));

export interface MealNearbyPlace {
  placeId: string;
  name: string;
  category: string | null;
  /** 정수 m — 표기(formatDistanceM)는 정수를 받는다. */
  distanceM: number;
}

/** 반경 안의 등록 식당을 가까운 순으로 몇 곳. 좌표가 없는 식당은 뺀다. */
export const pickMealNearbyPlaces = (
  origin: LatLng,
  items: readonly {
    placeId: string;
    name: string;
    category: string | null;
    latitude: number | null;
    longitude: number | null;
  }[],
  radiusM: number,
): MealNearbyPlace[] =>
  items
    .flatMap((item) =>
      item.latitude === null || item.longitude === null
        ? []
        : [
            {
              placeId: item.placeId,
              name: item.name,
              category: item.category,
              distanceM: Math.round(haversineM(origin, { lat: item.latitude, lng: item.longitude })),
            },
          ],
    )
    .filter((place) => place.distanceM <= radiusM)
    .sort((a, b) => a.distanceM - b.distanceM)
    .slice(0, MAX_PLACES);

const exifNumber = (value: unknown): number | null => {
  const n = typeof value === 'number' ? value : typeof value === 'string' && value.trim() !== '' ? Number(value) : NaN;
  return Number.isFinite(n) ? n : null;
};

/**
 * 사진 고르기(expo-image-picker)가 준 EXIF 에서 찍은 곳. 두 플랫폼 모두 GPSLatitude·GPSLatitudeRef 처럼 평평한 키로 주지만
 * iOS 는 부호 없는 값, Android 는 이미 부호가 붙은 값이다 — 크기만 쓰고 부호는 Ref 로 정하면 둘 다 맞는다(Ref 가 없으면 값
 * 그대로). (0, 0)은 값을 못 얻은 카메라가 남기는 자리표시라 버린다.
 */
export const exifGpsLocation = (exif: Record<string, unknown> | null | undefined): LatLng | null => {
  if (!exif) return null;
  const read = (valueKey: string, refKey: string, negativeRef: string, limit: number): number | null => {
    const value = exifNumber(exif[valueKey]);
    if (value === null || Math.abs(value) > limit) return null;
    const ref = exif[refKey];
    if (typeof ref !== 'string' || ref.trim() === '') return value;
    return ref.trim().toUpperCase().startsWith(negativeRef) ? -Math.abs(value) : Math.abs(value);
  };
  const lat = read('GPSLatitude', 'GPSLatitudeRef', 'S', 90);
  const lng = read('GPSLongitude', 'GPSLongitudeRef', 'W', 180);
  if (lat === null || lng === null || (lat === 0 && lng === 0)) return null;
  return { lat, lng };
};
