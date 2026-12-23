import { useMediaQuery } from './useMediaQuery';
import { safeExternalHref } from './utils';

// 넓은 화면 + 마우스 — 폭만 보면 눕힌 태블릿이 데스크톱으로 잡힌다.
const DESKTOP_QUERY = '(min-width: 64rem) and (pointer: fine)';

// "네이버 지도" 링크 주소. 저장된 rawSourceUrl 은 크롤러가 쓰는 모바일 페이지(m.place.naver.com)라
// 데스크톱에서만 PC 지도로 바꾼다. PC 주소로 통일하지 않는 이유: 휴대전화로 열면 네이버가 앱 연결
// 페이지로 넘긴다. rawSourceUrl 자체는 재크롤·앱도 쓰므로 그대로 둔다.
export const useNaverPlaceHref = (
  place: { placeId: string; rawSourceUrl: string } | null,
): string | undefined => {
  const isDesktop = useMediaQuery(DESKTOP_QUERY);
  if (!place) return undefined;
  if (isDesktop && /^\d+$/.test(place.placeId)) {
    return `https://map.naver.com/p/entry/place/${place.placeId}`;
  }
  return safeExternalHref(place.rawSourceUrl);
};
