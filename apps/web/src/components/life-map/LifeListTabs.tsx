import { LIFE_MAP_LAYER_LABEL, REST_AREA_LABEL, type LifeMapLayer } from '@repo/utils';
import { cn } from '~/lib/utils';

// 목록 머리의 탭 — 주변 목록 4종 + (레이어를 켰을 때만) 휴게소. 주변 목록과 휴게소 목록이 같은 줄을 쓴다.

export type LifeListTab = LifeMapLayer | 'rest';

interface Props {
  tab: LifeListTab;
  onTab: (tab: LifeListTab) => void;
  restOn: boolean;
}

export const LifeListTabs = ({ tab, onTab, restOn }: Props) => (
  <div className="inline-flex shrink-0 whitespace-nowrap rounded-md border p-0.5" role="tablist" aria-label="주변 목록">
    {(['toilet', 'cctv', 'hospital', 'store', ...(restOn ? (['rest'] as const) : [])] as const).map((l) => (
      <button
        key={l}
        type="button"
        role="tab"
        aria-selected={tab === l}
        onClick={() => onTab(l)}
        className={cn(
          'rounded px-2.5 py-1 text-xs font-medium transition-colors',
          tab === l ? 'bg-foreground text-background' : 'text-muted-foreground hover:text-foreground',
        )}
      >
        {l === 'rest' ? REST_AREA_LABEL : LIFE_MAP_LAYER_LABEL[l]}
      </button>
    ))}
  </div>
);
