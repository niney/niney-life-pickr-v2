import { useCallback, useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Crosshair, ExternalLink, Info, Loader2, RotateCw } from 'lucide-react';
import { useAirLocation, useSeaForecast, useUserLocation } from '@repo/shared';
import {
  SEA_ACTIVITIES,
  SEA_ACTIVITY_HINT,
  SEA_ACTIVITY_LABEL,
  SEA_INDEX_LABEL,
  formatYmdWithWeekday,
  isSeaActivity,
  relativeDayLabel,
  seaActivityHasPeriod,
  seaIndexColor,
  todayKst,
  type SeaActivity,
  type SeaIndexLevel,
} from '@repo/utils';
import { Button } from '~/components/ui/button';
import { SeaClosedBadge } from '~/components/sea/SeaClosedBadge';
import { SeaMap } from '~/components/sea/SeaMap';
import { SeaSpotDetail } from '~/components/sea/SeaSpotDetail';
import {
  SEA_NO_DATA,
  formatSeaDistance,
  isSeaAllClosed,
  isSeaSlotClosed,
  rankSeaSpots,
  seaSlotSummary,
  type SeaPeriod,
} from '~/components/sea/seaFormat';
import { cn } from '~/lib/utils';

// 바다 — 국립해양조사원 생활해양예보지수로 "이번 주 바다 어디 갈까" 를 고른다. 활동 탭(해수욕·서핑·바다낚시·
// 갯벌체험·바닷길·바다여행) × 날짜(7일) × 오전/오후를 고르면 지도 마커색과 순위 목록이 그 슬롯의 지수로 바뀌고,
// 지점을 누르면 7일 지수 띠·세부(어종·등급)·이안류·물때를 본다. 상태는 URL(?a&d&p&sel) — 공유·뒤로가기.
//
// 겨울 첫 화면(2026-12-27) — 기본 탭이 해수욕인데 비수기엔 해수욕장이 전부 폐장이라 지수가 하나도 없다. ?a= 없이
// 들어와(첫 진입) 해수욕 응답이 전부 폐장이면 바다여행을 먼저 보이고 한 줄로 알린다. 렌더 중 파생이라 주소는 그대로
// (탭을 누르면 지금처럼 ?a= 가 붙는다). 직접 해수욕을 골랐거나 ?a=beach 로 왔으면 해수욕 그대로 두고 운영 기간이
// 아니라고만 알린다.
//
// 거리 기준(2026-12-27) — 현재 위치(GPS, 단추를 눌러야 묻는다) → 저장한 내 위치(날씨·대기·주차와 공유) → 없으면 거리 없이
// 지수 순. 현재 위치가 아니면 무엇 기준인지 한 줄로 적고, 거부·시간 초과·못 찾음이면 그 사정과 '위치 다시 찾기' 단추를
// 둔다(전엔 거부해도 단추 모양이 그대로라 왜 거리가 없는지 알 수 없었다).

const LEVELS_DESC: SeaIndexLevel[] = [5, 4, 3, 2, 1];

// KST 지금 오후인지(기본 시간대 선택).
const isAfternoonKst = (now: Date = new Date()): boolean => (now.getUTCHours() + 9) % 24 >= 12;

export const SeaPage = () => {
  const [params, setParams] = useSearchParams();
  const rawActivity = params.get('a');
  // 주소로 고른 활동(탭을 눌렀거나 공유 링크) — 없으면 첫 진입.
  const chosen: SeaActivity | null = isSeaActivity(rawActivity) ? rawActivity : null;
  // 첫 화면 판정용 해수욕 예보. 활동을 골라 왔으면 그 활동 예보를 부른다 — 아래 forecastQ 와 같은 키라 요청은 하나다
  // (훅 호출 수를 고정하려고 조건부 호출 대신 키를 맞춘다).
  const entryQ = useSeaForecast(chosen ?? 'beach');
  const beachAllClosed = (chosen ?? 'beach') === 'beach' && entryQ.data !== undefined && isSeaAllClosed(entryQ.data.spots);
  const activity: SeaActivity = chosen ?? (beachAllClosed ? 'seaTrip' : 'beach');
  const forecastQ = useSeaForecast(activity);
  const userLoc = useUserLocation({ auto: false });
  const saved = useAirLocation().location;
  const today = todayKst();

  const dates = forecastQ.data?.dates ?? [];
  const rawDate = params.get('d');
  const date = rawDate && dates.includes(rawDate) ? rawDate : dates.includes(today) ? today : (dates[0] ?? today);
  const rawPeriod = params.get('p');
  const period: SeaPeriod = rawPeriod === 'am' || rawPeriod === 'pm' ? rawPeriod : isAfternoonKst() ? 'pm' : 'am';
  const hasPeriod = seaActivityHasPeriod(activity);
  const sel = params.get('sel');

  const update = useCallback(
    (patch: Record<string, string | null>) => {
      setParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          for (const [k, v] of Object.entries(patch)) {
            if (v === null) next.delete(k);
            else next.set(k, v);
          }
          return next;
        },
        { replace: true },
      );
    },
    [setParams],
  );

  const me = userLoc.coords;
  const distOrigin = me ?? saved;
  const savedName = saved ? (saved.label ? `내 위치(${saved.label})` : '저장한 내 위치') : null;
  const locFailed = userLoc.status === 'denied' || userLoc.status === 'timeout' || userLoc.status === 'unavailable';
  // 현재 위치가 아닐 때의 기준·사정 한 줄(현재 위치면 지도 파란 점이 기준이라 적지 않는다).
  const distBasis = savedName ? `거리는 ${savedName} 기준이에요` : '거리 없이 지수 순으로 보여요';
  const distNote = me
    ? null
    : userLoc.status === 'denied'
      ? `위치 권한이 꺼져 있어 ${distBasis}. 주소창 왼쪽 자물쇠(ⓘ) → 위치 → 허용으로 바꾸면 바로 반영돼요.`
      : locFailed
        ? `현재 위치를 찾지 못해 ${distBasis}.`
        : savedName
          ? `${distBasis}.`
          : null;
  const ranked = useMemo(
    () => rankSeaSpots(forecastQ.data?.spots ?? [], activity, date, period, distOrigin),
    [forecastQ.data, activity, date, period, distOrigin],
  );
  const selected = ranked.find((r) => r.spot.id === sel) ?? null;
  const fetchedLabel = forecastQ.data
    ? new Date(forecastQ.data.fetchedAt).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Seoul' })
    : null;

  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-6 sm:px-6">
      <div className="flex flex-col gap-4">
        <header className="flex flex-col gap-3">
          <div>
            <h1 className="text-2xl font-bold tracking-tight">바다</h1>
            <p className="mt-1 text-sm text-muted-foreground">
              국립해양조사원 생활해양예보지수로 이번 주 어느 바다가 좋은지 골라 보세요 — 7일 오전·오후 5단계 지수와 물때.
            </p>
          </div>
          {/* 활동 탭 */}
          <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="바다 활동">
            {SEA_ACTIVITIES.map((a) => (
              <button
                key={a}
                type="button"
                role="tab"
                aria-selected={a === activity}
                onClick={() => update({ a, sel: null })}
                className={cn(
                  'rounded-full border px-3 py-1 text-sm font-medium transition-colors',
                  a === activity ? 'border-primary bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground',
                )}
              >
                {SEA_ACTIVITY_LABEL[a]}
              </button>
            ))}
          </div>
          <p className="text-xs text-muted-foreground">{SEA_ACTIVITY_HINT[activity]}</p>
          {/* 해수욕 비수기 안내 — 첫 진입이면 바다여행을 대신 보인 까닭, 해수욕을 골랐으면 운영 기간이 아니라는 것. */}
          {beachAllClosed && (
            <p
              role="status"
              className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-md bg-sky-500/10 px-3 py-2 text-xs text-sky-800 dark:text-sky-300"
              data-testid="sea-season-notice"
            >
              <Info className="size-3.5 shrink-0" aria-hidden />
              {chosen === null ? (
                <span>해수욕장은 모두 폐장이라 바다여행 지수를 먼저 보여 드려요.</span>
              ) : (
                <>
                  <span>지금은 해수욕장 운영 기간이 아니에요 — 모든 해수욕장이 폐장이에요.</span>
                  <button
                    type="button"
                    onClick={() => update({ a: 'seaTrip', sel: null })}
                    className="font-medium underline underline-offset-2 hover:no-underline"
                  >
                    바다여행 지수 보기
                  </button>
                </>
              )}
            </p>
          )}
          {/* 날짜·시간대 */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex flex-wrap gap-1" role="group" aria-label="날짜">
              {dates.map((d) => (
                <button
                  key={d}
                  type="button"
                  aria-pressed={d === date}
                  title={formatYmdWithWeekday(d)}
                  onClick={() => update({ d })}
                  className={cn(
                    'rounded-md border px-2 py-1 text-xs tabular-nums transition-colors',
                    d === date ? 'border-foreground font-semibold text-foreground' : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  {relativeDayLabel(d, today)}
                </button>
              ))}
            </div>
            {hasPeriod && (
              <div className="inline-flex rounded-md border p-0.5" role="group" aria-label="시간대">
                {(['am', 'pm'] as const).map((p) => (
                  <button
                    key={p}
                    type="button"
                    aria-pressed={p === period}
                    onClick={() => update({ p })}
                    className={cn(
                      'rounded px-2.5 py-0.5 text-xs font-medium',
                      p === period ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground',
                    )}
                  >
                    {p === 'am' ? '오전' : '오후'}
                  </button>
                ))}
              </div>
            )}
            <Button type="button" variant="outline" size="sm" onClick={userLoc.refetch} disabled={userLoc.status === 'pending'}>
              {userLoc.status === 'pending' ? <Loader2 className="animate-spin" /> : <Crosshair />}
              {me ? '내 위치 갱신' : locFailed ? '위치 다시 찾기' : saved ? '현재 위치로' : '내 위치로 거리 보기'}
            </Button>
            {fetchedLabel && (
              <span className="ml-auto text-xs tabular-nums text-muted-foreground">
                갱신 {fetchedLabel}
                {forecastQ.data?.stale && <span className="ml-1 text-amber-600 dark:text-amber-400">(저장본)</span>}
              </span>
            )}
          </div>
          {distNote && (
            <p className="text-xs text-muted-foreground" data-testid="sea-distance-basis">
              {distNote}
            </p>
          )}
        </header>

        {/* 조회 실패 — 받아 둔 값이 없을 때만 이 상자(백그라운드 재조회 실패면 받아 둔 값을 그대로 보인다). */}
        {forecastQ.isError && !forecastQ.data ? (
          <div
            className="flex flex-col items-center gap-3 rounded-md border border-dashed px-4 py-10 text-center text-sm text-muted-foreground"
            data-testid="sea-error"
          >
            바다 예보를 불러오지 못했어요.
            <Button type="button" variant="outline" size="sm" onClick={() => void forecastQ.refetch()} disabled={forecastQ.isFetching}>
              {forecastQ.isFetching ? <Loader2 className="animate-spin" /> : <RotateCw />}
              다시 시도
            </Button>
          </div>
        ) : (
          <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_380px]">
            <SeaMap
              ranked={ranked}
              selectedId={selected?.spot.id ?? null}
              onSelect={(id) => update({ sel: id })}
              myLocation={me}
              className="h-[360px] lg:h-[600px]"
            />
            <aside className="flex min-h-0 flex-col gap-3 lg:h-[600px] lg:overflow-y-auto" aria-label="지점">
              {forecastQ.isLoading ? (
                <p className="flex items-center gap-2 py-8 text-sm text-muted-foreground">
                  <Loader2 className="size-4 animate-spin" /> 예보를 불러오는 중…
                </p>
              ) : selected ? (
                <SeaSpotDetail
                  key={selected.spot.id}
                  spot={selected.spot}
                  activity={activity}
                  dates={dates}
                  date={date}
                  period={period}
                  today={today}
                  distM={selected.distM}
                  distFrom={me ? '내 위치' : (savedName ?? '내 위치')}
                  onPick={(d, p) => update({ d, p })}
                  onBack={() => update({ sel: null })}
                />
              ) : (
                <ol className="flex flex-col divide-y rounded-md border" data-testid="sea-list">
                  {ranked.map((r, i) => {
                    const closed = isSeaSlotClosed(r.slot);
                    const summary = r.slot ? seaSlotSummary(activity, r.slot) : '';
                    return (
                      <li key={r.spot.id}>
                        <button
                          type="button"
                          onClick={() => update({ sel: r.spot.id })}
                          className="flex w-full items-start gap-2 px-3 py-2 text-left hover:bg-accent"
                        >
                          <span className="w-5 shrink-0 pt-0.5 text-right text-xs tabular-nums text-muted-foreground">{i + 1}</span>
                          <span aria-hidden className="mt-1 size-2.5 shrink-0 rounded-full" style={{ backgroundColor: seaIndexColor(r.slot?.level) }} />
                          <span className="min-w-0 flex-1">
                            <span className="flex items-baseline gap-1.5">
                              <span className="truncate text-sm font-medium">{r.spot.name}</span>
                              {/* 지수 라벨 → 없으면 폐장(배지만) 또는 '자료 없음'(아직 발표 전·그 시간대 예보 없음). */}
                              {r.slot?.label ? (
                                <span className="shrink-0 text-xs font-semibold" style={{ color: seaIndexColor(r.slot.level) }}>
                                  {r.slot.label}
                                </span>
                              ) : (
                                !closed && <span className="shrink-0 text-xs text-muted-foreground">{SEA_NO_DATA}</span>
                              )}
                              {closed && <SeaClosedBadge className="self-center" />}
                              {r.distM !== null && <span className="ml-auto shrink-0 text-xs tabular-nums text-muted-foreground">{formatSeaDistance(r.distM)}</span>}
                            </span>
                            {summary && <span className="block truncate text-xs text-muted-foreground">{summary}</span>}
                          </span>
                        </button>
                      </li>
                    );
                  })}
                  {ranked.length === 0 && <li className="px-3 py-6 text-center text-sm text-muted-foreground">예보 지점이 없습니다.</li>}
                </ol>
              )}
            </aside>
          </div>
        )}

        {/* 범례 + 출처 */}
        <footer className="flex flex-col gap-1 text-[11px] leading-relaxed text-muted-foreground" data-testid="sea-footer">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            {LEVELS_DESC.map((l) => (
              <span key={l} className="inline-flex items-center gap-1">
                <span aria-hidden className="size-2 rounded-full" style={{ backgroundColor: seaIndexColor(l) }} />
                {SEA_INDEX_LABEL[l]}
              </span>
            ))}
            <span className="inline-flex items-center gap-1">
              <span aria-hidden className="size-2 rounded-full" style={{ backgroundColor: seaIndexColor(0) }} />
              체험불가·폐장·자료 없음
            </span>
            <span>바다낚시·서핑은 어종·등급 중 가장 좋은 지수로 색칠</span>
          </div>
          <div>
            출처{' '}
            <a
              href="https://www.khoa.go.kr"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-0.5 underline-offset-2 hover:underline"
            >
              국립해양조사원 <ExternalLink className="size-3" />
            </a>{' '}
            생활해양예보지수·조석예보·이안류 지수(공공데이터포털, 공공누리 제1유형). 물때는 가장 가까운 조석 예보지점 기준이라
            실제 지점과 수십 분 차이 날 수 있습니다.
          </div>
        </footer>
      </div>
    </div>
  );
};

