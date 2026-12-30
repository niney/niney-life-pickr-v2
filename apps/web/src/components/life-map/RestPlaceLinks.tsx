import { Car, ExternalLink } from 'lucide-react';
import { PlaceLinks } from '~/components/PlaceLinks';
import { naverCarDirections } from '~/components/parking/parkingFormat';
import { coordPlaceLinks } from '~/components/placeLinkHrefs';

// 휴게소·졸음쉼터 상세의 바로가기 줄 — 그 자리 날씨와 네이버 지도 자동차 길찾기(주차 상세와 같은 링크). 지금 들를 수 없는 곳에는
// 길찾기를 두지 않는다.

interface Props {
  item: { lat: number | null; lng: number | null };
  // '기흥휴게소' — 날씨 화면 제목과 길찾기 도착지 이름.
  name: string;
  directions: boolean;
}

export const RestPlaceLinks = ({ item, name, directions }: Props) => {
  if (item.lat === null || item.lng === null) return null;
  return (
    <div className="mt-1 flex flex-wrap items-center gap-1.5 px-1 pb-0.5">
      <PlaceLinks links={coordPlaceLinks(item, ['weather'], { name })} />
      {directions && (
        <a
          href={naverCarDirections(item.lat, item.lng, name)}
          target="_blank"
          rel="noreferrer"
          className="inline-flex h-7 items-center gap-1 rounded-full border px-2.5 text-xs text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
        >
          <Car aria-hidden className="size-3.5 shrink-0" />
          네이버 길찾기
          <ExternalLink aria-hidden className="size-3 shrink-0" />
        </a>
      )}
    </div>
  );
};
