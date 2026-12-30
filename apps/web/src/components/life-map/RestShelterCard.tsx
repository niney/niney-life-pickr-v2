import { ArrowLeft, Crosshair } from 'lucide-react';
import type { RestAreaShelterType } from '@repo/api-contract';
import { REST_AREA_CLOSED_COLOR, REST_SHELTER_COLOR, formatDistanceM, restAreaClosedNotice, restAreaTowardLabel } from '@repo/utils';
import { PlaceLinks } from '~/components/PlaceLinks';
import { coordPlaceLinks } from '~/components/placeLinkHrefs';
import { Button } from '~/components/ui/button';
import { PhoneLink, Row } from './LifeDetailCard';
import { RestAreaNoticeList } from './RestAreaNotice';
import { restShelterTitle } from './restAreaView';

// 졸음쉼터 상세 — 원천에 주차면·화장실·주소뿐이라 목록에 온 값으로 바로 그린다(따로 받지 않는다). 화장실이 막힌 곳은 도로공사
// 공지로 안다. 전화는 쉼터가 아니라 그 구간을 맡은 도로공사 지역본부다.

interface Props {
  item: RestAreaShelterType;
  routeName: string | null;
  distM: number | null;
  onBack: () => void;
  onFlyTo: (lat: number, lng: number) => void;
}

export const RestShelterCard = ({ item, routeName, distM, onBack, onFlyTo }: Props) => (
  <div className="flex min-h-0 flex-1 flex-col" data-testid="rest-shelter-detail">
    <div className="border-b px-2 py-1.5">
      <div className="flex items-center gap-1">
        <Button variant="ghost" size="sm" onClick={onBack} className="h-7 gap-1 px-2 text-xs">
          <ArrowLeft className="size-3.5" /> 목록
        </Button>
        <Button variant="ghost" size="sm" onClick={() => onFlyTo(item.lat, item.lng)} className="ml-auto h-7 gap-1 px-2 text-xs">
          <Crosshair className="size-3.5" /> 지도 중심으로
        </Button>
      </div>
      <PlaceLinks links={coordPlaceLinks(item, ['weather'], { name: restShelterTitle(item) })} className="mt-1 px-1 pb-0.5" />
    </div>
    <div className="min-h-0 flex-1 overflow-y-auto px-3 py-3">
      <div className="flex items-start gap-2">
        <span
          aria-hidden
          className="mt-1.5 size-3 shrink-0 rounded-full"
          style={{ backgroundColor: restAreaClosedNotice(item.notices) ? REST_AREA_CLOSED_COLOR : REST_SHELTER_COLOR }}
        />
        <div className="min-w-0">
          <h2 className="text-base font-semibold leading-tight">{restShelterTitle(item)}</h2>
          <p className="text-xs text-muted-foreground">
            {[routeName, restAreaTowardLabel(item.toward), distM !== null && `내 위치에서 ${formatDistanceM(distM)}(직선)`].filter(Boolean).join(' · ')}
          </p>
        </div>
      </div>
      <RestAreaNoticeList notices={item.notices} />
      <p className="mt-3 text-sm">잠깐 쉬어 가는 곳입니다. 식당과 주유소는 없습니다.</p>
      <dl className="mt-3 divide-y border-t">
        {item.lots !== null && <Row label="주차">{item.lots}면</Row>}
        <Row label="화장실">{item.toilet ? '있음' : '없음'}</Row>
        {item.addr && <Row label="주소">{item.addr}</Row>}
        {item.phone && (
          <Row label="전화">
            <PhoneLink phone={item.phone} />
            <span className="block text-xs text-muted-foreground">이 구간을 맡은 도로공사 지역본부</span>
          </Row>
        )}
      </dl>
    </div>
  </div>
);
