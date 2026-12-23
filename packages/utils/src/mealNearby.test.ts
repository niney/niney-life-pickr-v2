import { describe, expect, it } from 'vitest';
import { exifGpsLocation, mealNearbyBbox, mealNearbyRadiusM, pickMealNearbyPlaces } from './mealNearby.js';

const SINCHON = { lat: 37.5543, lng: 126.9368 };
// 위도 1도 ≈ 111.2km(하버사인) — 북쪽으로 m 만큼 떨어진 식당.
const placeAt = (placeId: string, northM: number) => ({
  placeId,
  name: placeId,
  category: null,
  latitude: SINCHON.lat + northM / 111_195,
  longitude: SINCHON.lng,
});

describe('mealNearbyRadiusM', () => {
  it('사진 위치와 정확한 측위는 150m, 오차가 크면 그만큼 넓히되 500m 까지', () => {
    expect(mealNearbyRadiusM(null)).toBe(150);
    expect(mealNearbyRadiusM(0)).toBe(150);
    expect(mealNearbyRadiusM(30)).toBe(150);
    expect(mealNearbyRadiusM(120)).toBe(220);
    expect(mealNearbyRadiusM(399)).toBe(499);
    expect(mealNearbyRadiusM(900)).toBe(500);
  });
});

describe('mealNearbyBbox', () => {
  it('반경의 1.2배를 감싸는 범위를 경도,위도 순 소수 5자리로 준다', () => {
    const dLat = (150 * 1.2) / 111_320;
    const dLng = dLat / Math.cos((SINCHON.lat * Math.PI) / 180);
    expect(mealNearbyBbox(SINCHON, 150)).toBe(
      [SINCHON.lng - dLng, SINCHON.lat - dLat, SINCHON.lng + dLng, SINCHON.lat + dLat].map((v) => v.toFixed(5)).join(','),
    );
  });
});

describe('pickMealNearbyPlaces', () => {
  it('반경 안의 식당을 가까운 순으로, 거리는 정수 m 로 준다', () => {
    const places = pickMealNearbyPlaces(SINCHON, [placeAt('b', 90), placeAt('밖', 151), placeAt('a', 22.4)], 150);
    expect(places.map((p) => [p.placeId, p.distanceM])).toEqual([
      ['a', 22],
      ['b', 90],
    ]);
  });

  it('다섯 곳까지만, 좌표가 없는 식당은 뺀다', () => {
    const items = [
      { placeId: '좌표 없음', name: '좌표 없음', category: null, latitude: null, longitude: null },
      ...[70, 60, 50, 40, 30, 20, 10].map((m) => placeAt(`${m}`, m)),
    ];
    expect(pickMealNearbyPlaces(SINCHON, items, 150).map((p) => p.placeId)).toEqual(['10', '20', '30', '40', '50']);
  });
});

describe('exifGpsLocation', () => {
  const north = { GPSLatitude: 37.5, GPSLatitudeRef: 'N', GPSLongitude: 126.9, GPSLongitudeRef: 'E' };

  it('부호 없는 값(iOS)과 부호가 붙은 값(Android) 모두 Ref 로 부호를 정한다', () => {
    expect(exifGpsLocation(north)).toEqual({ lat: 37.5, lng: 126.9 });
    const southWest = { GPSLatitudeRef: 'S', GPSLongitudeRef: 'W' };
    expect(exifGpsLocation({ ...southWest, GPSLatitude: 33.9, GPSLongitude: 70.6 })).toEqual({ lat: -33.9, lng: -70.6 });
    expect(exifGpsLocation({ ...southWest, GPSLatitude: -33.9, GPSLongitude: -70.6 })).toEqual({ lat: -33.9, lng: -70.6 });
  });

  it('Ref 가 없으면 값 그대로, 글자로 온 숫자도 읽는다', () => {
    expect(exifGpsLocation({ GPSLatitude: -33.9, GPSLongitude: 151.2 })).toEqual({ lat: -33.9, lng: 151.2 });
    expect(exifGpsLocation({ GPSLatitude: '37.5', GPSLongitude: '126.9' })).toEqual({ lat: 37.5, lng: 126.9 });
  });

  it('없거나 (0, 0)이거나 범위를 벗어나면 null', () => {
    expect(exifGpsLocation(null)).toBeNull();
    expect(exifGpsLocation({})).toBeNull();
    expect(exifGpsLocation({ GPSLatitude: 37.5 })).toBeNull();
    expect(exifGpsLocation({ GPSLatitude: '', GPSLongitude: '' })).toBeNull();
    expect(exifGpsLocation({ GPSLatitude: 0, GPSLongitude: 0 })).toBeNull();
    expect(exifGpsLocation({ ...north, GPSLatitude: 95 })).toBeNull();
    expect(exifGpsLocation({ ...north, GPSLongitude: 200 })).toBeNull();
  });
});
