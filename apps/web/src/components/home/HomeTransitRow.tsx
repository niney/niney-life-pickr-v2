import { useNavigate } from 'react-router-dom';
import { useBusFavorites, useSubwayFavorites } from '@repo/shared';
import { TransitFavoritesSection } from '~/components/transit/TransitFavoritesSection';
import { transitFavHref } from './transitFavHref';

// 홈 '오늘'의 즐겨찾는 정류장·역(2026-12-27) — HomeToday 가 따로 늦게 받는 조각(두 즐겨찾기 훅·스토어·도착 조회가 첫 로드에
// 실리지 않게). 버스·지하철 화면의 즐겨찾기 섹션을 그대로 쓴다: 줄을 누르면 펼쳐 도착 미리보기, ↗ 는 그 정류장·역 화면, ★ 는 해제.
// 즐겨찾기가 없으면 칸째 빠진다. 펼침은 홈 안에만 둔다(localExpand) — 홈에 들어올 때마다 접힌 채로 시작해, 누르기 전에는 도착
// 조회(서울시 실시간 한도)를 하나도 쓰지 않는다(버스 화면에서 펼쳐 둔 항목이 홈에서 저절로 조회되지 않게).
// 두 즐겨찾기 훅은 '페이지당 한 번'(로그인 직후 게스트 저장분 병합) — 홈에서는 여기서만 부른다.

export const HomeTransitRow = () => {
  const navigate = useNavigate();
  const bus = useBusFavorites();
  const subway = useSubwayFavorites();
  const count = bus.stations.length + bus.routes.length + subway.stations.length + subway.lines.length;
  if (count === 0) return null;
  return (
    <div className="px-3 pb-2 pt-3">
      <TransitFavoritesSection
        bus={bus}
        subway={subway}
        onNavigate={(target) => navigate(transitFavHref(target))}
        title="즐겨찾는 정류장·역"
        localExpand
      />
    </div>
  );
};
