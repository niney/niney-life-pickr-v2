import { NavLink } from 'react-router-dom';
import { roundCoord } from '@repo/utils';
import { cn } from '~/lib/utils';

// 대중교통 서브탭 — 버스/지하철 페이지 공용. 양 페이지 루트 최상단에 슬림 행으로
// 배치되는 순수 프레젠테이션. 활성 탭은 호출 페이지가 active 로 지정한다(라우팅
// 자체는 NavLink 가, 강조는 active prop 이 담당 — 각 페이지가 자기 탭을 안다).
// near — 지금 '내 주변' 기준점(주변 모드일 때만). 상대 탭 링크에 near 로 실어 탭을 바꿔도 같은 자리의 정류장·역을
// 이어 본다(2026-12-27 — 예전엔 고정 링크라 탭을 바꾸면 '내 주변'이 사라졌다. 지도 겸표시 마커 딥링크와 같은 계약).
interface Props {
  active: 'bus' | 'subway';
  near?: { lat: number; lng: number } | null;
}

const TABS = [
  { key: 'bus', to: '/bus', label: '버스' },
  { key: 'subway', to: '/subway', label: '지하철' },
] as const;

export const TransitTabs = ({ active, near = null }: Props) => {
  const nearSearch = near ? `?near=${roundCoord(near.lat)},${roundCoord(near.lng)}` : '';
  return (
    <div className="flex h-10 shrink-0 items-stretch border-b">
      {TABS.map((t) => {
        const isActive = active === t.key;
        return (
          <NavLink
            key={t.key}
            // 지금 탭은 종전대로 처음 화면으로, 상대 탭은 지금 기준점을 들고 간다.
            to={isActive ? t.to : `${t.to}${nearSearch}`}
            className={cn(
              'relative inline-flex flex-1 items-center justify-center text-sm font-medium transition-colors sm:flex-none sm:px-8',
              isActive ? 'text-foreground' : 'text-muted-foreground hover:text-foreground',
            )}
          >
            {t.label}
            {isActive && <span className="absolute inset-x-0 bottom-0 h-0.5 bg-primary" />}
          </NavLink>
        );
      })}
    </div>
  );
};
