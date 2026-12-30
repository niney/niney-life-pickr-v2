import { Loader2, PlugZap } from 'lucide-react';
import type { LoadControl } from '@repo/shared';
import type { RestAreaDirType, RestAreaListResultType, RestAreaSummaryType } from '@repo/api-contract';
import { REST_AREA_COLOR, REST_AREA_KIND_LABEL, formatDistanceM, restAreaFuelSummary, restAreaTowardLabel, type LatLng } from '@repo/utils';
import { LoadFailed, RefreshFailedNotice } from '~/components/map/LoadFeedback';
import { cn } from '~/lib/utils';
import { formatRestAreaTime, restAreaRows, type RestRouteSel } from './restAreaView';

// 휴게소 목록 — 노선·방향을 고르면 가는 순서대로, 고르지 않으면 지도 중심에서 가까운 순. 고속도로에서는 '가까운 곳'이 반대
// 방향일 수 있어 방향을 늘 이름 옆에 적는다. 한 줄에 추천 메뉴 · 유가 · 충전기를 보여 준다.

interface Props {
  tabs: React.ReactNode;
  load: LoadControl<RestAreaListResultType>;
  route: RestRouteSel | null;
  onRoute: (sel: RestRouteSel | null) => void;
  center: LatLng;
  selectedId: string | null;
  onSelect: (area: RestAreaSummaryType) => void;
  filters?: React.ReactNode;
}

export const RestAreaList = ({ tabs, load, route, onRoute, center, selectedId, onSelect, filters }: Props) => {
  const { state } = load;
  const data = state.kind === 'ready' ? state.data : undefined;
  const picked = route ? data?.routes.find((r) => r.code === route.code) : undefined;
  const rows = data ? restAreaRows(data, route, center) : [];
  const fuelAt = formatRestAreaTime(data?.fuelAt ?? null);
  const pickRoute = (code: string) => {
    const next = data?.routes.find((r) => r.code === code);
    onRoute(next ? { code, dir: next.directions[0]?.dir ?? null } : null);
  };
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="overflow-x-auto px-3 pt-2 [scrollbar-width:none]">{tabs}</div>
      <div className="flex flex-wrap items-center gap-1.5 px-3 pt-2">
        <select
          aria-label="노선"
          value={picked?.code ?? ''}
          disabled={!data}
          onChange={(e) => pickRoute(e.target.value)}
          className="h-8 min-w-0 flex-1 rounded-md border bg-background px-2 text-sm"
        >
          <option value="">노선 고르기 — 가까운 순</option>
          {data?.routes.map((r) => (
            <option key={r.code} value={r.code}>
              {r.no !== null ? `${r.no} ` : ''}
              {r.name} ({r.count})
            </option>
          ))}
        </select>
        {picked && picked.directions.length > 0 && (
          <div className="flex gap-1" role="group" aria-label="방향">
            {picked.directions.map((d: { dir: RestAreaDirType; label: string }) => (
              <button
                key={d.dir}
                type="button"
                aria-pressed={route?.dir === d.dir}
                onClick={() => onRoute({ code: picked.code, dir: d.dir })}
                className={cn(
                  'h-8 shrink-0 rounded-full border px-3 text-xs transition-colors',
                  route?.dir === d.dir ? 'border-primary bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground',
                )}
              >
                {d.label}
              </button>
            ))}
          </div>
        )}
      </div>
      {filters}

      <div className="min-h-0 flex-1 overflow-y-auto pt-1" data-testid="rest-area-list">
        {state.kind === 'loading' ? (
          <p className="flex items-center justify-center gap-2 px-4 py-8 text-sm text-muted-foreground">
            <Loader2 className="size-4 animate-spin" /> 휴게소를 불러오는 중…
          </p>
        ) : state.kind === 'error' ? (
          <LoadFailed message="휴게소를 불러오지 못했어요." onRetry={load.retry} retrying={load.retrying} />
        ) : (
          <>
            {state.refreshFailed && (
              <div className="px-3 pt-1">
                <RefreshFailedNotice onRetry={load.retry} retrying={load.retrying} />
              </div>
            )}
            <p className="px-3 py-1 text-[11px] text-muted-foreground">
              {route ? `${rows.length}곳 · 가는 순서` : '지도 중심에서 가까운 순(직선거리)'}
              {fuelAt ? ` · 유가 ${fuelAt} 받음` : ''}
            </p>
            <ul className="divide-y">
              {rows.map(({ area, distM }) => (
                <li key={area.id}>
                  <button
                    type="button"
                    onClick={() => onSelect(area)}
                    aria-current={selectedId === area.id ? 'true' : undefined}
                    className={cn(
                      'flex w-full items-start gap-2.5 px-3 py-2 text-left transition-colors hover:bg-accent/60',
                      selectedId === area.id && 'bg-accent',
                    )}
                  >
                    <span aria-hidden className="mt-1.5 size-2.5 shrink-0 rounded-full" style={{ backgroundColor: REST_AREA_COLOR }} />
                    <AreaText area={area} routeName={route ? null : (data?.routes.find((r) => r.code === area.routeCode)?.name ?? null)} />
                    {distM !== null && <span className="ml-auto shrink-0 pt-0.5 text-xs tabular-nums text-muted-foreground">{formatDistanceM(distM)}</span>}
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </div>
  );
};

const AreaText = ({ area, routeName }: { area: RestAreaSummaryType; routeName: string | null }) => {
  const toward = restAreaTowardLabel(area.toward);
  const fuel = restAreaFuelSummary(area.fuels);
  return (
    <span className="min-w-0 flex-1">
      <span className="flex flex-wrap items-baseline gap-x-1.5">
        <span className="text-sm font-medium">{area.name}</span>
        {toward && <span className="text-xs text-foreground/80">{toward}</span>}
        {routeName && <span className="text-xs text-muted-foreground">{routeName}</span>}
        {area.kind !== 'general' && <span className="rounded border px-1 text-[10px] text-muted-foreground">{REST_AREA_KIND_LABEL[area.kind]}</span>}
      </span>
      {area.headlineMenus.length > 0 && (
        <span className="block truncate text-xs">
          {area.headlineMenus.map((m, i) => (
            <span key={m.name}>
              {i > 0 && ' · '}
              {m.name} <span className="tabular-nums text-muted-foreground">{m.price.toLocaleString('ko-KR')}원</span>
            </span>
          ))}
        </span>
      )}
      {(fuel || area.ev) && (
        <span className="mt-0.5 flex flex-wrap gap-x-2 text-xs tabular-nums text-muted-foreground">
          {fuel && <span>{fuel}</span>}
          {area.ev && (
            <span className="inline-flex items-center gap-0.5">
              <PlugZap aria-hidden className="size-3" /> 충전기 {area.ev.chargers}기 중 {area.ev.available}기 비어 있음
            </span>
          )}
        </span>
      )}
    </span>
  );
};
