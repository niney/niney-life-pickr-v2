import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, renderHook, screen } from '@testing-library/react';
import type { RestaurantPublicDetailType } from '@repo/api-contract';
import { QuickActions } from '~/components/restaurant/detail/shared';
import { useNaverPlaceHref } from './useNaverPlaceHref';

// 네이버 지도 링크 — ① 넓은 화면 + 마우스면 PC 지도 ② 폭만 넓거나(태블릿) 마우스만 있으면(좁은 창)
// 저장된 모바일 주소 ③ PC 주소를 만들 수 없는 placeId·위험한 주소 처리.

const MOBILE = 'https://m.place.naver.com/restaurant/1772072886/home';
const PC = 'https://map.naver.com/p/entry/place/1772072886';
const place = { placeId: '1772072886', rawSourceUrl: MOBILE };

// 훅이 거는 두 조건을 각각 평가하는 matchMedia 목.
const mockScreen = ({ wide, mouse }: { wide: boolean; mouse: boolean }) =>
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches:
      (!query.includes('min-width: 64rem') || wide) && (!query.includes('pointer: fine') || mouse),
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));

const href = (p: Parameters<typeof useNaverPlaceHref>[0]) =>
  renderHook(() => useNaverPlaceHref(p)).result.current;

afterEach(() => vi.unstubAllGlobals());

describe('useNaverPlaceHref', () => {
  it.each([
    ['데스크톱', { wide: true, mouse: true }, PC],
    ['눕힌 태블릿', { wide: true, mouse: false }, MOBILE],
    ['데스크톱의 좁은 창', { wide: false, mouse: true }, MOBILE],
    ['휴대전화', { wide: false, mouse: false }, MOBILE],
  ])('%s', (_name, env, expected) => {
    mockScreen(env);
    expect(href(place)).toBe(expected);
  });

  it('숫자가 아닌 placeId 는 데스크톱에서도 저장된 주소', () => {
    mockScreen({ wide: true, mouse: true });
    expect(href({ ...place, placeId: 'abc' })).toBe(MOBILE);
  });

  it('네이버 출처가 없거나 http(s) 가 아니면 링크 없음', () => {
    mockScreen({ wide: false, mouse: false });
    expect(href(null)).toBeUndefined();
    expect(href({ ...place, rawSourceUrl: 'javascript:alert(1)' })).toBeUndefined();
  });

  it('상세 상단 "네이버 지도" 버튼에 걸린다', () => {
    mockScreen({ wide: true, mouse: true });
    const detail = { ...place, name: '식당', latitude: null, longitude: null, phone: null };
    render(<QuickActions detail={detail as unknown as RestaurantPublicDetailType} />);
    expect(screen.getByRole('link', { name: '네이버 지도' })).toHaveAttribute('href', PC);
  });
});
