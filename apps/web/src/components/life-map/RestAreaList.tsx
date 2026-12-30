import { Loader2, LocateFixed, PlugZap, RefreshCw } from 'lucide-react';
import type { RestAreaDirType, RestAreaShelterType, RestAreaSummaryType } from '@repo/api-contract';
import {
  REST_AREA_CLOSED_COLOR,
  REST_AREA_COLOR,
  REST_AREA_CROWD_LABEL,
  REST_AREA_KIND_LABEL,
  REST_SHELTER_COLOR,
  REST_SHELTER_LABEL,
  formatDistanceM,
  restAreaClosedNotice,
  restAreaFuelOpen,
  restAreaFuelSummary,
  restAreaTowardLabel,
  type LatLng,
} from '@repo/utils';
import { LoadFailed, RefreshFailedNotice } from '~/components/map/LoadFeedback';
import { TRANSIT_GEO_ERROR_TEXT } from '~/components/transit/transitGeo';
import { cn } from '~/lib/utils';
import { RestAreaNoticeBadge } from './RestAreaNotice';
import { cheapestFuelIds, formatRestAreaTime, noticeWhen, restAreaRows } from './restAreaView';
import type { RestAreaLayer } from './useRestAreaLayer';

// 휴게소 목록 — 노선·방향을 고르면 가는 순서대로, 고르지 않으면 지도 중심에서 가까운 순. 고속도로에서는 '가까운 곳'이 반대
// 방향일 수 있어 방향을 늘 이름 옆에 적는다. 한 줄에 추천 메뉴 · 유가 · 충전기를 보여 준다. 운영을 멈춘 곳은 목록에서 빼지 않고
// '이용 불가' 와 까닭을 적는다(왜 안 보이는지 헷갈리지 않게, 주유소만 여는 곳도 있다) — 대신 메뉴·충전기는 접는다.
// 졸음쉼터는 같은 줄에 섞되 한 줄로 작게(끌 수 있다). 방향을 골랐으면 '앞으로 나올 곳만' — 내 위치를 받아 지나온 곳을 숨긴다.

interface Props {
  tabs: React.ReactNode;
  rest: RestAreaLayer;
  center: LatLng;
  filters?: React.ReactNode;
}

export const RestAreaList = ({ tabs, rest, center, filters }: Props) => {
  const { load, route, filter, ahead, selectedId } = rest;
  const { state } = load;
  const data = state.kind === 'ready' ? state.data : undefined;
  const picked = route ? data?.routes.find((r) => r.code === route.code) : undefined;
  const aheadOnly = Boolean(filter.ahead);
  const rows = data ? restAreaRows(data, filter, (aheadOnly && ahead.me) || center) : [];
  const shelterCount = rows.filter((r) => r.shelter).length;
  const countText = [`휴게소 ${rows.length - shelterCount}`, filter.shelters && `${REST_SHELTER_LABEL} ${shelterCount}`].filter(Boolean).join(' · ');
  // 졸음쉼터를 껐으면 휴게소가 있는 노선만.
  const routes = data?.routes.filter((r) => r.count > 0 || filter.shelters || r.code === route?.code);
  const cheapest = route ? cheapestFuelIds(rows) : new Set<string>();
  const fuelAt = formatRestAreaTime(data?.fuelAt ?? null);
  const pickRoute = (code: string) => {
    const next = data?.routes.find((r) => r.code === code);
    rest.pickRoute(next ? { code, dir: next.directions[0]?.dir ?? null } : null);
  };
  // 노선을 고르지 않았을 때만 줄마다 노선 이름을 적는다.
  const routeNameOf = (code: string): string | null => (route ? null : (data?.routes.find((r) => r.code === code)?.name ?? null));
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
          {routes?.map((r) => (
            <option key={r.code} value={r.code}>
              {r.no !== null ? `${r.no} ` : ''}
              {r.name} ({r.count + (filter.shelters ? r.shelterCount : 0)})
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
                onClick={() => rest.pickRoute({ code: picked.code, dir: d.dir })}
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
      <div className="flex flex-wrap items-center gap-1.5 px-3 pt-1.5">
        <Chip on={filter.shelters} onClick={() => rest.setShelters(!filter.shelters)}>
          <span aria-hidden className="size-2 rounded-full" style={{ backgroundColor: REST_SHELTER_COLOR, opacity: filter.shelters ? 1 : 0.35 }} />
          {REST_SHELTER_LABEL}
        </Chip>
        {data && picked && route?.dir && (
          <>
            <Chip on={ahead.on} onClick={() => (ahead.on ? ahead.stop() : void ahead.start())}>
              {ahead.locating ? <Loader2 aria-hidden className="size-3 animate-spin" /> : <LocateFixed aria-hidden className="size-3" />}
              앞으로 나올 곳만
            </Chip>
            {ahead.on && !ahead.locating && (
              <button
                type="button"
                onClick={() => void ahead.start()}
                className="inline-flex h-7 items-center gap-1 rounded-full px-2 text-xs text-muted-foreground hover:text-foreground"
              >
                <RefreshCw aria-hidden className="size-3" /> 위치 다시 받기
              </button>
            )}
          </>
        )}
      </div>
      {picked && ahead.on && (
        <p className="px-3 pt-1 text-xs text-muted-foreground" role="status">
          {ahead.locating
            ? '내 위치를 확인하는 중…'
            : ahead.error
              ? `${TRANSIT_GEO_ERROR_TEXT[ahead.error]} 전체를 보여 드려요.`
              : ahead.offM !== null
                ? `지금 위치가 ${picked.name}에서 약 ${formatDistanceM(ahead.offM)} 떨어져 있어 전체를 보여 드려요.`
                : aheadOnly && rows.length === 0
                  ? '이 방향으로는 앞에 남은 곳이 없어요. 방향이 맞는지 확인해 주세요.'
                  : aheadOnly
                    ? '지나온 곳은 숨겼어요. 거리는 내 위치에서 직선으로 잰 값이에요.'
                    : null}
        </p>
      )}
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
              {route ? `${countText}${route.dir ? ' · 가는 순서' : ''}` : '지도 중심에서 가까운 순(직선거리)'}
              {fuelAt ? ` · 유가 ${fuelAt} 받음` : ''}
            </p>
            <ul className="divide-y">
              {rows.map((stop) => (
                <li key={stop.at.id}>
                  <button
                    type="button"
                    onClick={() => rest.selectFromList(stop)}
                    aria-current={selectedId === stop.at.id ? 'true' : undefined}
                    className={cn(
                      'flex w-full items-start gap-2.5 px-3 text-left transition-colors hover:bg-accent/60',
                      stop.shelter ? 'py-1.5' : 'py-2',
                      selectedId === stop.at.id && 'bg-accent',
                    )}
                  >
                    <span
                      aria-hidden
                      className={cn('mt-1.5 shrink-0 rounded-full', stop.shelter ? 'mx-0.5 size-1.5' : 'size-2.5')}
                      style={{ backgroundColor: restAreaClosedNotice(stop.at.notices) ? REST_AREA_CLOSED_COLOR : stop.shelter ? REST_SHELTER_COLOR : REST_AREA_COLOR }}
                    />
                    {stop.shelter ? (
                      // 방향을 골랐으면 다 같은 쪽이라 적지 않는다(순환선처럼 방향을 못 고르는 노선은 적는다).
                      <ShelterText shelter={stop.at} toward={route?.dir ? null : restAreaTowardLabel(stop.at.toward)} routeName={routeNameOf(stop.at.routeCode)} />
                    ) : (
                      <AreaText
                        area={stop.at}
                        cheapest={cheapest.has(stop.at.id) ? (aheadOnly ? '앞으로 휘발유 최저' : route?.dir ? '이 방향 휘발유 최저' : '이 노선 휘발유 최저') : null}
                        routeName={routeNameOf(stop.at.routeCode)}
                      />
                    )}
                    {stop.distM !== null && <span className="ml-auto shrink-0 pt-0.5 text-xs tabular-nums text-muted-foreground">{formatDistanceM(stop.distM)}</span>}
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

const Chip = ({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) => (
  <button
    type="button"
    aria-pressed={on}
    onClick={onClick}
    className={cn(
      'inline-flex h-7 shrink-0 items-center gap-1.5 rounded-full border px-2.5 text-xs transition-colors',
      on ? 'border-foreground/20 bg-foreground/5 text-foreground' : 'text-muted-foreground hover:text-foreground',
    )}
  >
    {children}
  </button>
);

const ShelterText = ({ shelter, toward, routeName }: { shelter: RestAreaShelterType; toward: string | null; routeName: string | null }) => {
  const closed = restAreaClosedNotice(shelter.notices);
  const notice = shelter.notices[0];
  const has = [shelter.lots !== null && `주차 ${shelter.lots}면`, shelter.toilet && '화장실'].filter(Boolean).join(' · ');
  return (
    <span className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-1.5 text-xs text-muted-foreground">
      <span className="text-sm text-foreground">{shelter.name}</span>
      <span>{REST_SHELTER_LABEL}</span>
      {(toward || routeName) && <span>{[toward, routeName].filter(Boolean).join(' ')}</span>}
      {!closed && has && <span className="tabular-nums">{has}</span>}
      {notice && <RestAreaNoticeBadge notice={notice} />}
      {closed && noticeWhen(closed) && <span>{noticeWhen(closed)}</span>}
    </span>
  );
};

const AreaText = ({ area, routeName, cheapest }: { area: RestAreaSummaryType; routeName: string | null; cheapest: string | null }) => {
  const toward = restAreaTowardLabel(area.toward);
  const closed = restAreaClosedNotice(area.notices);
  const fuel = restAreaFuelOpen(area.notices) ? restAreaFuelSummary(area.fuels) : null;
  const ev = closed ? null : area.ev;
  const notice = area.notices[0];
  return (
    <span className="min-w-0 flex-1">
      <span className="flex flex-wrap items-baseline gap-x-1.5">
        <span className="text-sm font-medium">{area.name}</span>
        {toward && <span className="text-xs text-foreground/80">{toward}</span>}
        {routeName && <span className="text-xs text-muted-foreground">{routeName}</span>}
        {area.kind !== 'general' && <span className="rounded border px-1 text-[10px] text-muted-foreground">{REST_AREA_KIND_LABEL[area.kind]}</span>}
        {!closed && (area.crowd === 'busy' || area.crowd === 'quiet') && (
          <span className="text-[11px] text-muted-foreground">{REST_AREA_CROWD_LABEL[area.crowd]}</span>
        )}
        {notice && <RestAreaNoticeBadge notice={notice} />}
      </span>
      {closed && <span className="block text-xs text-muted-foreground">{noticeWhen(closed) ?? closed.text}</span>}
      {!closed && area.headlineMenus.length > 0 && (
        <span className="block truncate text-xs">
          {area.headlineMenus.map((m, i) => (
            <span key={m.name}>
              {i > 0 && ' · '}
              {m.name} <span className="tabular-nums text-muted-foreground">{m.price.toLocaleString('ko-KR')}원</span>
            </span>
          ))}
        </span>
      )}
      {(fuel || ev) && (
        <span className="mt-0.5 flex flex-wrap gap-x-2 text-xs tabular-nums text-muted-foreground">
          {fuel && <span>{closed ? `주유소는 이용 가능 · ${fuel}` : fuel}</span>}
          {cheapest && <span className="font-medium text-foreground">{cheapest}</span>}
          {ev && (
            <span className="inline-flex items-center gap-0.5">
              <PlugZap aria-hidden className="size-3" /> 충전기 {ev.chargers}기 중 {ev.available}기 비어 있음
            </span>
          )}
        </span>
      )}
    </span>
  );
};
