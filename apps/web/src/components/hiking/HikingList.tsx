import { useRef, useState } from 'react';
import { ExternalLink, Loader2, LocateFixed, PanelLeftOpen, PanelRightOpen, Search, Sparkles, XCircle } from 'lucide-react';
import { Routes } from '@repo/api-contract';
import { HIKING_REGION_GROUPS, formatHikingEle, formatHikingLength, type HikingRegionGroup } from '@repo/utils';
import { Input } from '~/components/ui/input';
import { cn } from '~/lib/utils';
import type { PanelSide } from '~/stores/panelPrefsStore';
import { HIKING_LIST_PAGE, formatHikingDistance, type HikingSort, type RankedMountain } from './hikingFormat';

// 등산 산 목록 — 맛집 목록과 같은 틀. 머리(검색·추천 토글·권역 칩·개수·정렬)는 데스크톱이면 목록 칸 위, 모바일이면 상단바
// subBar 에 들어가고, 본문(산 행 또는 추천)과 푸터(기준 시점·출처)는 목록 칸·목록 시트 안에 들어간다.

const SORT_OPTIONS: { value: HikingSort; label: string }[] = [
  { value: 'near', label: '가까운순' },
  { value: 'name', label: '이름순' },
  { value: 'height', label: '높은순' },
];

// 가까운순 기준(2026-12-27) — me 현재 위치(GPS) · saved 저장한 내 위치(날씨·대기·주차와 공유 — 현재 위치를 아직 못
// 받았거나 못 받음) · seoul 서울 시청(둘 다 없음). 위치 권한이 꺼져 있는지는 따로(locationDenied) — 기준이 무엇이든
// 다시 시도 단추는 남긴다(전엔 거부면 단추를 숨겨 다시 물을 길이 없었다).
export type HikingNearBasis = 'me' | 'saved' | 'seoul';

interface HeaderProps {
  q: string;
  group: HikingRegionGroup | null;
  sort: HikingSort;
  count: number;
  locating: boolean;
  nearBasis: HikingNearBasis;
  // nearBasis 가 saved 일 때 보일 이름 — '내 위치(종로구)', 이름이 없으면 '저장한 내 위치'.
  savedName: string | null;
  locationDenied: boolean;
  onUseMyLocation: () => void;
  onChangeQ: (q: string) => void;
  onChangeGroup: (g: HikingRegionGroup | null) => void;
  onChangeSort: (s: HikingSort) => void;
  // '추천' 모드(4차) — 켜면 검색·권역·정렬 대신 추천 입력·목록.
  recommend: boolean;
  onToggleRecommend: () => void;
  // 데스크톱만 — 패널 좌/우 바꾸기.
  panelSide?: PanelSide;
  onTogglePanelSide?: () => void;
}

const PanelToggle = ({ panelSide, onToggle }: { panelSide: PanelSide; onToggle: () => void }) => (
  <button
    type="button"
    onClick={onToggle}
    aria-label={`패널을 ${panelSide === 'right' ? '왼쪽' : '오른쪽'}으로`}
    title={`패널을 ${panelSide === 'right' ? '왼쪽' : '오른쪽'}으로`}
    className="inline-flex size-9 shrink-0 items-center justify-center rounded-md border text-muted-foreground hover:bg-accent"
  >
    {panelSide === 'right' ? <PanelLeftOpen className="size-4" /> : <PanelRightOpen className="size-4" />}
  </button>
);

const RecommendToggle = ({ on, onToggle }: { on: boolean; onToggle: () => void }) => (
  <button
    type="button"
    onClick={onToggle}
    aria-pressed={on}
    title={on ? '추천을 끄고 산 목록으로' : '오늘 어느 산 — 추천'}
    className={cn(
      'inline-flex h-9 shrink-0 items-center gap-1 rounded-md border px-2.5 text-sm',
      on ? 'border-primary bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-accent hover:text-foreground',
    )}
  >
    <Sparkles className="size-4" /> 추천
  </button>
);

export const HikingListHeader = ({
  q,
  group,
  sort,
  count,
  locating,
  nearBasis,
  savedName,
  locationDenied,
  onUseMyLocation,
  onChangeQ,
  onChangeGroup,
  onChangeSort,
  recommend,
  onToggleRecommend,
  panelSide,
  onTogglePanelSide,
}: HeaderProps) => {
  // 한글 IME — 입력은 로컬 draft 로 바로 보이고, 조합 중에는 URL 을 바꾸지 않는다(맛집 목록과 같은 이유: 조합 중 URL →
  // 다시 그리기가 미완성 글자를 덮어 "ㅅ사산" 이 된다). 조합이 끝나면 한 번에 반영.
  const composingRef = useRef(false);
  const [draft, setDraft] = useState(q);
  // 권한이 꺼진 채 '다시 시도'를 누르면 브라우저는 다시 묻지 않고 그대로 거부라, 푸는 법을 한 줄 보인다.
  const [deniedHelp, setDeniedHelp] = useState(false);

  if (recommend) {
    return (
      <div className="flex items-center gap-2 p-3">
        <span className="flex-1 text-sm font-semibold">오늘 어느 산</span>
        <RecommendToggle on onToggle={onToggleRecommend} />
        {panelSide && onTogglePanelSide && <PanelToggle panelSide={panelSide} onToggle={onTogglePanelSide} />}
      </div>
    );
  }

  // 가까운순 거리 기준 — 현재 위치면 따로 적지 않는다(찾는 중에도). 저장한 내 위치·서울 시청이면 무엇 기준인지 적고,
  // 권한이 꺼져 있으면 그것도 덧붙인다.
  const showBasis = sort === 'near' && !locating && nearBasis !== 'me';
  const basisText = `${nearBasis === 'saved' ? (savedName ?? '저장한 내 위치') : '서울 시청'} 기준${locationDenied ? '(위치 권한 꺼짐)' : ''}`;

  return (
    <div className="space-y-2.5 p-3">
      <div className="flex items-center gap-2">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            type="search"
            aria-label="산 검색"
            placeholder="산·봉우리 이름·지역·국립공원 검색"
            className="pl-9 pr-9"
            value={draft}
            onChange={(e) => {
              const next = e.target.value;
              setDraft(next);
              if (!composingRef.current) onChangeQ(next);
            }}
            onCompositionStart={() => {
              composingRef.current = true;
            }}
            onCompositionEnd={(e) => {
              composingRef.current = false;
              const next = e.currentTarget.value;
              setDraft(next);
              onChangeQ(next);
            }}
          />
          {draft && (
            <button
              type="button"
              onClick={() => {
                setDraft('');
                onChangeQ('');
              }}
              aria-label="검색어 지우기"
              className="absolute right-2.5 top-1/2 inline-flex size-5 -translate-y-1/2 items-center justify-center rounded-full text-muted-foreground hover:bg-accent"
            >
              <XCircle className="size-4" />
            </button>
          )}
        </div>
        <RecommendToggle on={false} onToggle={onToggleRecommend} />
        {panelSide && onTogglePanelSide && <PanelToggle panelSide={panelSide} onToggle={onTogglePanelSide} />}
      </div>

      {/* 모바일은 가로 한 줄 스와이프, md+ 는 줄바꿈(맛집 카테고리 칩과 같다). */}
      <div
        className="-mx-3 flex gap-1.5 overflow-x-auto whitespace-nowrap px-3 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden md:mx-0 md:flex-wrap md:overflow-visible md:px-0"
        role="group"
        aria-label="권역"
      >
        {[{ key: null, label: '전체' }, ...HIKING_REGION_GROUPS].map((g) => (
          <button
            key={g.key ?? 'all'}
            type="button"
            aria-pressed={group === g.key}
            onClick={() => onChangeGroup(g.key)}
            className={cn(
              'shrink-0 rounded-full border px-2.5 py-1 text-xs transition-colors',
              group === g.key
                ? 'border-primary bg-primary text-primary-foreground'
                : 'border-border text-muted-foreground hover:border-foreground/40 hover:text-foreground',
            )}
          >
            {g.label}
          </button>
        ))}
      </div>

      <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
        <span className="flex min-w-0 items-center gap-1.5">
          <span className="shrink-0 tabular-nums">{count.toLocaleString('ko-KR')}개 산</span>
          {showBasis && (
            <span className="flex min-w-0 items-center gap-1" data-testid="hiking-near-basis">
              <span className="truncate" title={basisText}>
                · {basisText}
              </span>
              <button
                type="button"
                onClick={() => {
                  if (locationDenied) setDeniedHelp(true);
                  onUseMyLocation();
                }}
                className="inline-flex shrink-0 items-center gap-0.5 text-primary hover:underline"
              >
                <LocateFixed className="size-3" /> {locationDenied ? '다시 시도' : nearBasis === 'saved' ? '현재 위치로' : '내 위치로'}
              </button>
            </span>
          )}
        </span>
        <label className="inline-flex items-center gap-1.5">
          {locating && <Loader2 className="size-3.5 animate-spin" aria-label="내 위치 찾는 중" />}
          정렬
          <select
            value={sort}
            onChange={(e) => onChangeSort(e.target.value as HikingSort)}
            aria-label="정렬"
            className="h-7 rounded border bg-background px-1.5 text-xs"
          >
            {SORT_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </label>
      </div>
      {showBasis && locationDenied && deniedHelp && (
        <p className="text-[11px] leading-relaxed text-muted-foreground" data-testid="hiking-location-help">
          위치 권한이 꺼져 있어요 — 주소창 왼쪽 자물쇠(ⓘ) → 위치 → 허용으로 바꾸면 바로 현재 위치 기준으로 바뀌어요.
        </p>
      )}
    </div>
  );
};

interface ListProps {
  ranked: RankedMountain[];
  isLoading: boolean;
  selectedId: string | null;
  onSelect: (id: string) => void;
}

// 2천 곳 남짓이라 HIKING_LIST_PAGE 개씩 그리고 '더 보기'로 늘린다. 검색·권역·정렬이 바뀌면 부모가 key 를 바꿔 처음으로.
export const HikingMountainList = ({ ranked, isLoading, selectedId, onSelect }: ListProps) => {
  const [limit, setLimit] = useState(HIKING_LIST_PAGE);
  if (isLoading) {
    return (
      <p className="flex items-center gap-2 px-3 py-8 text-sm text-muted-foreground">
        <Loader2 className="size-4 animate-spin" /> 산 목록을 불러오는 중…
      </p>
    );
  }
  const shown = ranked.slice(0, limit);
  const rest = ranked.length - shown.length;
  return (
    <ol className="flex flex-col divide-y" data-testid="hiking-list">
      {shown.map(({ mountain: m, distM }) => (
        <li key={m.id}>
          <button
            type="button"
            onClick={() => onSelect(m.id)}
            aria-current={m.id === selectedId ? 'true' : undefined}
            className={cn('flex w-full items-center gap-3 px-3 py-2 text-left hover:bg-accent', m.id === selectedId && 'bg-accent')}
          >
            {m.images[0] !== undefined ? (
              <img src={Routes.Hiking.image(m.id, m.images[0])} alt="" loading="lazy" className="size-12 shrink-0 rounded bg-muted object-cover" />
            ) : (
              <span aria-hidden className="size-12 shrink-0 rounded bg-muted" />
            )}
            <span className="min-w-0 flex-1">
              <span className="flex items-baseline gap-1.5">
                <span className="truncate text-sm font-medium">{m.name}</span>
                {m.kind === 'top100' && (
                  <span className="shrink-0 rounded bg-emerald-500/10 px-1 text-[10px] font-medium text-emerald-700 dark:text-emerald-300">100대 명산</span>
                )}
                {m.heightM !== null && <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{formatHikingEle(m.heightM)}</span>}
                {distM !== null && <span className="ml-auto shrink-0 text-xs tabular-nums text-muted-foreground">{formatHikingDistance(distM)}</span>}
              </span>
              <span className="block truncate text-xs text-muted-foreground">{m.area}</span>
              <span className="block text-xs tabular-nums text-muted-foreground">
                코스 {m.courseCount}개
                {m.minLengthM !== null && m.maxLengthM !== null && ` · ${formatHikingLength(m.minLengthM)}~${formatHikingLength(m.maxLengthM)}`}
              </span>
            </span>
          </button>
        </li>
      ))}
      {rest > 0 && (
        <li>
          <button
            type="button"
            onClick={() => setLimit((n) => n + HIKING_LIST_PAGE)}
            className="w-full px-3 py-3 text-center text-sm text-primary hover:bg-accent"
            data-testid="hiking-list-more"
          >
            더 보기 ({rest.toLocaleString('ko-KR')}곳 더)
          </button>
        </li>
      )}
      {ranked.length === 0 && <li className="px-3 py-6 text-center text-sm text-muted-foreground">조건에 맞는 산이 없습니다.</li>}
    </ol>
  );
};

export const HikingFooter = () => (
  <footer className="flex flex-col gap-1 px-3 py-3 text-[11px] leading-relaxed text-muted-foreground" data-testid="hiking-footer">
    <div>
      코스·지점은 100대 명산 2022년 1월·전국 주요 봉우리 2022년 11월·국립공원 공식 코스 2024년 2월 기준 자료입니다. 입산통제·탐방로 폐쇄·공사는 반영되지 않으니 산행 전
      국립공원·지자체 안내를 확인하세요.
    </div>
    <div>
      출처{' '}
      <a href="https://www.data.go.kr/data/15098177/fileData.do" target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 underline-offset-2 hover:underline">
        한국등산트레킹지원센터 <ExternalLink className="size-3" />
      </a>{' '}
      100대명산 GPX·봉우리·갈림길·교통 정보,{' '}
      <a href="https://www.data.go.kr/data/15108086/fileData.do" target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 underline-offset-2 hover:underline">
        전국 주요 봉우리 코스 <ExternalLink className="size-3" />
      </a>
      , 국립공원 공식 코스·경계·탐방지원센터·대피소는{' '}
      <a href="https://www.safetydata.go.kr" target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 underline-offset-2 hover:underline">
        행정안전부 산행안전지도 <ExternalLink className="size-3" />
      </a>
      (국립공원공단), 지도 배경 등산로 선은 산림청 등산로(브이월드),{' '}
      <a href="https://www.forest.go.kr" target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 underline-offset-2 hover:underline">
        산림청 <ExternalLink className="size-3" />
      </a>{' '}
      명산등산로·산정보(공공데이터포털). 고도 기록이 없는 국립공원 코스의 지형 고도는 AWS Terrain Tiles — SRTM data courtesy of the U.S.
      Geological Survey.
    </div>
  </footer>
);
