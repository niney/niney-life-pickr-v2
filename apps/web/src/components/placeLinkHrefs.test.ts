import { describe, expect, it } from 'vitest';
import { parseLatLngParam } from '@repo/utils';
import {
  WEATHER_PLACE_NAME_MAX,
  airSidoOptionOf,
  airStationHref,
  busNearHref,
  cleanWeatherPlaceName,
  coordPlaceLinks,
  subwayNearHref,
  subwayRouteToHref,
  weatherHref,
} from './placeLinkHrefs';

// 화면끼리 잇는 링크 주소(2026-12-27) — 받는 쪽 화면이 읽는 꼴 그대로인지(날씨 ll 5자리 + 그 자리 이름 n·버스/지하철 near
// 반올림·대기 sido+station·지하철 to), 좌표가 없으면 빈 목록인지.

const params = (href: string) => new URL(href, 'http://x').searchParams;

describe('placeLinkHrefs', () => {
  it('날씨 — ll 소수 5자리(날씨 화면·상단바 칩과 같은 꼴), 날씨 화면이 그대로 읽는다', () => {
    expect(weatherHref({ lat: 37.5665, lng: 126.978 })).toBe('/weather?ll=37.56650,126.97800');
    expect(weatherHref({ lat: 33.123457, lng: 126.5 })).toBe('/weather?ll=33.12346,126.50000');
    expect(parseLatLngParam(params(weatherHref({ lat: 35.1801, lng: 129.0754 })).get('ll'))).toEqual({ lat: 35.1801, lng: 129.0754 });
  });

  it('날씨 — 그 자리 이름은 n 으로(인코딩), 비면 붙이지 않는다', () => {
    const href = weatherHref({ lat: 35.1586, lng: 129.1603 }, '해운대해수욕장');
    expect(href).toBe(`/weather?ll=35.15860,129.16030&n=${encodeURIComponent('해운대해수욕장')}`);
    expect(params(href).get('n')).toBe('해운대해수욕장');
    // & · # 같은 글자도 이름 안에 그대로(주소를 끊지 않는다).
    expect(params(weatherHref({ lat: 37.5, lng: 127 }, 'A&B #1')).get('n')).toBe('A&B #1');
    expect(weatherHref({ lat: 37.5, lng: 127 }, '')).toBe('/weather?ll=37.50000,127.00000');
    expect(weatherHref({ lat: 37.5, lng: 127 }, '   ')).toBe('/weather?ll=37.50000,127.00000');
    expect(weatherHref({ lat: 37.5, lng: 127 }, null)).toBe('/weather?ll=37.50000,127.00000');
  });

  it('장소 이름 다듬기 — 숨는 문자(제어·방향 바꾸기·폭 없음)와 연속 공백을 걷고, 길면 잘라 …', () => {
    expect(cleanWeatherPlaceName('  해운대   해수욕장 ')).toBe('해운대 해수욕장');
    expect(cleanWeatherPlaceName('해운대\n해수욕장\t')).toBe('해운대 해수욕장');
    // 오른쪽→왼쪽 바꾸기(U+202E)·폭 없는 공백(U+200B)·널 문자 — 화면 글자를 뒤집거나 숨기지 못하게.
    expect(cleanWeatherPlaceName('\u202E해운대\u200B해수욕장\u0000')).toBe('해운대 해수욕장');
    expect(cleanWeatherPlaceName(null)).toBeNull();
    expect(cleanWeatherPlaceName('')).toBeNull();
    expect(cleanWeatherPlaceName('\u202E \u200B')).toBeNull();

    const long = '가'.repeat(WEATHER_PLACE_NAME_MAX + 10);
    const cut = cleanWeatherPlaceName(long)!;
    expect(Array.from(cut)).toHaveLength(WEATHER_PLACE_NAME_MAX);
    expect(cut.endsWith('…')).toBe(true);
    // 딱 맞으면 그대로.
    expect(cleanWeatherPlaceName('나'.repeat(WEATHER_PLACE_NAME_MAX))).toBe('나'.repeat(WEATHER_PLACE_NAME_MAX));
    // 이모지(대리 쌍)를 반으로 자르지 않는다.
    const emoji = cleanWeatherPlaceName('🌊'.repeat(WEATHER_PLACE_NAME_MAX + 1))!;
    expect(Array.from(emoji)).toHaveLength(WEATHER_PLACE_NAME_MAX);
    expect(() => encodeURIComponent(emoji)).not.toThrow();
    // 링크도 같은 규칙으로 자른다.
    expect(params(weatherHref({ lat: 37.5, lng: 127 }, long)).get('n')).toBe(cut);
  });

  it('버스·지하철 주변 — near 는 소수 5자리 반올림(두 화면이 서로 넘겨주는 꼴)', () => {
    expect(busNearHref({ lat: 37.4979123, lng: 127.0276456 })).toBe('/bus?near=37.49791,127.02765');
    expect(subwayNearHref({ lat: 37.5, lng: 127 })).toBe('/subway?near=37.5,127');
  });

  it('지하철 도착만 — 역 id 를 그대로(콜론·한글 인코딩)', () => {
    expect(subwayRouteToHref('1002:강남')).toBe(`/subway?to=${encodeURIComponent('1002:강남')}`);
    expect(params(subwayRouteToHref('1002:강남')).get('to')).toBe('1002:강남');
  });

  it('대기 — 측정소 시도를 선택지 값으로(통합 라벨 포함), 못 맞추면 전국', () => {
    expect(airSidoOptionOf('서울')).toBe('서울');
    // 2026-07 광주·전남 통합 — 주소 약칭 '전남'·'광주'는 선택지 '전남광주'.
    expect(airSidoOptionOf('전남')).toBe('전남광주');
    expect(airSidoOptionOf('광주')).toBe('전남광주');
    expect(airSidoOptionOf(null)).toBeNull();
    expect(airSidoOptionOf('어딘가')).toBeNull();

    const seoul = params(airStationHref({ stationName: '종로구', sidoName: '서울' }));
    expect([...seoul.keys()]).toEqual(['sido', 'station']);
    expect(seoul.get('sido')).toBe('서울');
    expect(seoul.get('station')).toBe('종로구');
    // 상단바 칩이 내던 주소와 같은 꼴(URLSearchParams 인코딩).
    expect(airStationHref({ stationName: '종로구', sidoName: '서울' })).toBe('/air?sido=%EC%84%9C%EC%9A%B8&station=%EC%A2%85%EB%A1%9C%EA%B5%AC');
    // 시도를 모르면 전국에서 찾게 — 시도를 빼면 대기 화면이 서울 목록에서 못 찾고 서울 첫 측정소로 열린다.
    expect(params(airStationHref({ stationName: '북산면', sidoName: null })).get('sido')).toBe('전국');
  });

  it('좌표 링크 — 고른 순서·기본 글자·글자 바꾸기·이름은 날씨에만, 좌표가 없으면 빈 목록', () => {
    const at = { lat: 37.5665, lng: 126.978 };
    expect(coordPlaceLinks(at, ['weather', 'bus', 'subway'])).toEqual([
      { kind: 'weather', to: '/weather?ll=37.56650,126.97800', label: '이 자리 날씨' },
      { kind: 'bus', to: '/bus?near=37.5665,126.978', label: '주변 버스' },
      { kind: 'subway', to: '/subway?near=37.5665,126.978', label: '주변 지하철' },
    ]);
    expect(coordPlaceLinks(at, ['subway', 'bus']).map((l) => l.kind)).toEqual(['subway', 'bus']);
    expect(coordPlaceLinks(at, ['weather'], { labels: { weather: '이 바다 날씨' } })[0]!.label).toBe('이 바다 날씨');
    const named = coordPlaceLinks(at, ['weather', 'bus', 'subway'], { name: '시청앞의원' });
    expect(named.map((l) => l.to)).toEqual([
      `/weather?ll=37.56650,126.97800&n=${encodeURIComponent('시청앞의원')}`,
      '/bus?near=37.5665,126.978',
      '/subway?near=37.5665,126.978',
    ]);
    expect(coordPlaceLinks({ lat: null, lng: 126.978 }, ['weather'])).toEqual([]);
    expect(coordPlaceLinks({ lat: 37.5, lng: null }, ['bus'])).toEqual([]);
    expect(coordPlaceLinks(null, ['weather'])).toEqual([]);
  });
});
