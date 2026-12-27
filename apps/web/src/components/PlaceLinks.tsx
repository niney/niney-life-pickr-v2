import { Link } from 'react-router-dom';
import { Bus, CloudSun, TrainFront, Wind, type LucideIcon } from 'lucide-react';
import { cn } from '~/lib/utils';
import type { PlaceLink, PlaceLinkKind } from './placeLinkHrefs';

// 그 자리의 날씨·대기·버스·지하철로 가는 작은 링크 줄(2026-12-27) — 상세 카드·조건 칸에 알약 모양으로 놓는다. 주소는
// placeLinkHrefs.ts 가 만들고 여기는 그리기만 한다(링크가 없으면 아무것도 그리지 않는다). 같은 탭 이동(react-router Link).
// 아이콘은 사이트 메뉴(siteMenu)와 같은 것 — 날씨 CloudSun · 대기질 Wind · 대중교통 Bus, 지하철은 가는 법 탭의 TrainFront.

const ICON: Record<PlaceLinkKind, LucideIcon> = {
  weather: CloudSun,
  air: Wind,
  bus: Bus,
  subway: TrainFront,
};

interface Props {
  links: readonly PlaceLink[];
  // 묶음 이름(스크린리더·시험) — 기본 '이 자리 바로가기'.
  label?: string;
  className?: string;
}

export const PlaceLinks = ({ links, label = '이 자리 바로가기', className }: Props) => {
  if (links.length === 0) return null;
  return (
    <div role="group" aria-label={label} className={cn('flex flex-wrap items-center gap-1.5', className)} data-testid="place-links">
      {links.map((l) => {
        const Icon = ICON[l.kind];
        return (
          <Link
            key={`${l.kind}:${l.to}`}
            to={l.to}
            data-testid={`place-link-${l.kind}`}
            className="inline-flex h-7 items-center gap-1 rounded-full border px-2.5 text-xs text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
          >
            <Icon aria-hidden className="size-3.5 shrink-0" />
            {l.label}
          </Link>
        );
      })}
    </div>
  );
};
