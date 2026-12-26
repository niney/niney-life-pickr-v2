import { Loader2, LocateFixed, RefreshCcw, Search, X } from 'lucide-react';
import type {
  BusFavoriteStationItemType,
  BusStationItemType,
  BusStationSearchResultType,
} from '@repo/api-contract';
import { formatDistanceM, formatRelativeMin } from '@repo/utils';
import { Badge } from '~/components/ui/badge';
import { Button } from '~/components/ui/button';
import { Input } from '~/components/ui/input';
import { cn } from '~/lib/utils';
import { BusFavoriteStar } from './BusFavoriteStar';

// 주변 모드 정류장 행 — 검색 결과(BusStationItemType)에 서버가 계산한 거리(m)를
// 덧댄 형태. 키워드 모드 항목은 dist 가 없어(undefined) 배지를 생략한다.
export type BusStationRow = BusStationItemType & { dist?: number };

// 반경 표기 — 500m / 1km(주변 반경은 서버 상한 1000m 라 km 는 정수로 떨어진다).
const radiusLabel = (m: number): string => (m >= 1000 ? `${m / 1000}km` : `${m}m`);

// ─────────────────────────────────────────────────────────────────────────────
// BusStationSearchBar — 라이브 검색 인풋 + '검색' 버튼 + '주변 정류장' 버튼 + 메타 행.
// 정류장 검색이 서버 정류소 자료에서 먼저 끝나(서울시 API 한도 안 씀) 지하철처럼 입력하면 바로 찾는다(2026-12-27 —
// 디바운스·IME 안전은 호출부의 로컬 state 가 맡는다). '검색' 버튼/Enter 는 이 검색어를 '확정'해 상대 도메인(지하철)
// 크로스 조회를 띄우는 채널이다(지하철 검색바와 대칭). 모바일 레이아웃에서는 상단바 subBar 로 단독 사용.
// ─────────────────────────────────────────────────────────────────────────────

export interface BusStationSearchBarProps {
  // 입력값 — 호출부의 로컬 state(URL q 는 쓰기 전용 미러).
  q: string;
  // 주변 모드 여부 — true 면 메타 행이 '내 주변' 라벨 + 반경/총수/갱신으로 바뀌고
  // 강제 새로고침 대신 모드 해제(X) 버튼을 노출한다.
  nearMode: boolean;
  // 주변 조회 반경(m) — 메타 행 표기용.
  nearRadius: number;
  total: number;
  fetchedAt: string | null;
  // 검색 응답의 출처 — db(서버 정류소 자료)면 '갱신 N분 전'·강제 새로고침이 뜻이 없어 숨긴다.
  source: BusStationSearchResultType['source'] | null;
  refreshing: boolean;
  // items.length < total — 서버가 100건으로 절단했음을 알린다.
  truncated: boolean;
  // 응답 source==='stale' — 서울시 API 실패로 만료 캐시를 표시 중.
  stale: boolean;
  onChangeQ(next: string): void;
  // Enter/검색 버튼 — 이 검색어를 확정해 지하철 크로스 조회를 띄운다(라이브 검색과 별개 채널).
  onSubmit(): void;
  onForceRefresh(): void;
  // 주변 정류장 버튼 클릭 — Geolocation 요청은 상위(BusPage)에서.
  onNearby(): void;
  // 주변 모드 해제 — near 파라미터 제거.
  onClearNear(): void;
}

export const BusStationSearchBar = ({
  q,
  nearMode,
  nearRadius,
  total,
  fetchedAt,
  source,
  refreshing,
  truncated,
  stale,
  onChangeQ,
  onSubmit,
  onForceRefresh,
  onNearby,
  onClearNear,
}: BusStationSearchBarProps) => {
  const hasQ = q.trim().length >= 2;

  return (
    <div className="space-y-2 p-3">
      {/* 라이브 검색(onChange) + Enter/검색 버튼으로 크로스 조회 확정. form 제출형 — Android 가상 키보드
          '검색' 키는 keydown 이 아니라 submit 이벤트로 들어오므로 form 으로 받아야 동작한다. */}
      <form
        className="flex items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          onSubmit();
        }}
      >
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            type="search"
            placeholder="정류장 이름·번호로 검색 (2자 이상)"
            className="pl-9"
            aria-label="정류장 검색"
            maxLength={50}
            value={q}
            onChange={(e) => onChangeQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== 'Enter') return;
              // 한글 조합 확정용 Enter 는 form 제출로 새지 않게 차단.
              // keyCode 229 는 isComposing 이 false 로 오는 일부 IME 의
              // keydown (Step1Participants 와 동일 가드).
              if (e.nativeEvent.isComposing || e.keyCode === 229) e.preventDefault();
            }}
          />
        </div>
        <Button type="submit" size="sm">
          검색
        </Button>
        {/* 주변 정류장 — 클릭 시 상위가 Geolocation 을 요청해 near 모드로 전환. */}
        <Button
          type="button"
          size="sm"
          variant={nearMode ? 'default' : 'outline'}
          onClick={onNearby}
          aria-label="내 주변 정류장"
          title="내 주변 정류장 찾기"
        >
          <LocateFixed className="size-4" />
        </Button>
      </form>

      {/* 키워드 모드 메타 — 총수. 서울시 API 로 보탠 결과(키워드 30일 기억)만 갱신 시각·강제 새로고침을 단다 —
          서버 정류소 자료(db)에서 찾은 결과는 새로 받을 것이 없다. */}
      {!nearMode && hasQ && fetchedAt && (
        <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
          <span className="flex min-w-0 flex-wrap items-center gap-1.5 tabular-nums">
            총 {total}개{source !== 'db' && <> · 갱신 {formatRelativeMin(fetchedAt)}</>}
            {truncated && <span title="서버가 100건으로 절단했습니다">· 일부만 표시</span>}
            {stale && (
              <Badge variant="amber" title="서울시 API 오류 — 저장된 결과를 표시 중입니다">
                서울시 API 오류 · 저장된 결과
              </Badge>
            )}
          </span>
          {source !== 'db' && (
            <button
              type="button"
              onClick={onForceRefresh}
              disabled={refreshing}
              aria-label="강제 새로고침"
              title="서울시 API 에서 다시 가져오기"
              className="inline-flex size-6 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-accent-foreground disabled:pointer-events-none disabled:opacity-50"
            >
              <RefreshCcw className={cn('size-3.5', refreshing && 'animate-spin')} />
            </button>
          )}
        </div>
      )}

      {/* 주변 모드 메타 — '내 주변' 라벨 + 반경/총수/갱신 + 모드 해제(X). */}
      {nearMode && (
        <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
          <span className="flex min-w-0 flex-wrap items-center gap-1.5 tabular-nums">
            <Badge variant="secondary" className="gap-1">
              <LocateFixed className="size-3" /> 내 주변
            </Badge>
            {fetchedAt && (
              <>
                반경 {radiusLabel(nearRadius)} · 총 {total}개 · 갱신 {formatRelativeMin(fetchedAt)}
                {truncated && <span title="서버가 100건으로 절단했습니다">· 일부만 표시</span>}
              </>
            )}
          </span>
          <button
            type="button"
            onClick={onClearNear}
            aria-label="주변 모드 해제"
            title="주변 모드 해제"
            className="inline-flex size-6 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-accent-foreground"
          >
            <X className="size-3.5" />
          </button>
        </div>
      )}

    </div>
  );
};

// ─────────────────────────────────────────────────────────────────────────────
// BusStationListBody — 상태 분기 + 정류장 행 ul. 헤더와 분리 export — 모바일
// 레이아웃이 지도 아래 별도 영역에 본체만 넣고, 차기 바텀시트 승격도 대비.
// ─────────────────────────────────────────────────────────────────────────────

export interface BusStationListBodyProps {
  q: string;
  items: BusStationRow[];
  // 주변 모드 — q 길이 힌트 대신 거리 배지·주변 전용 문구를 쓴다.
  nearMode: boolean;
  // 주변 조회 반경(m) — 빈 결과 문구용.
  nearRadius: number;
  // 내 위치를 못 받았을 때의 한 줄 안내(TransitGeoNotice — 호출부가 만든다). 목록 맨 위에 얹고 아래 내용(즐겨찾기·
  // 결과)은 그대로 보인다(2026-12-27 — 예전엔 안내가 목록 자리를 통째로 차지했다).
  geoNotice?: React.ReactNode;
  isLoading: boolean;
  isError: boolean;
  // 실패의 까닭 한 줄(busErrorText — 서버가 보낸 '내일 다시'·'N초 뒤' 문구 등). 없으면 제목만.
  errorMessage?: string | null;
  selectedStId: string | null;
  // 선택 stId 가 확정 결과에 없음 — 리스트 상단 안내만, URL 정리는 안 함.
  selectedMissing: boolean;
  // 강제 새로고침 진행 중 — 재시도 버튼 연타 차단.
  refreshing: boolean;
  onSelect(stId: string): void;
  // 에러 시 재시도 — 같은 검색을 다시 부른다(강제 재조회가 아니다: 한도 소진이면 같은 503 만 다시 온다).
  onRetry(): void;
  // 검색 실패 화면의 '내 주변으로 찾기' — 이름 검색이 막혀도 정류소 자료로 주변을 찾게 한다.
  onNearby?(): void;
  // 주변 빈 결과에서 반경을 넓히는 단추 — 넓힐 반경(m)과 핸들러. 이미 상한이면 호출부가 넘기지 않는다.
  widenRadius?: number | null;
  onWidenNear?(): void;
  // 즐겨찾기 — 행 별 토글. 미지정이면 별을 렌더하지 않는다(공개 페이지에서도
  // 접근 가능하지만 통합 지점을 좁게 유지).
  isStationFavorite?(stId: string): boolean;
  onToggleStationFavorite?(item: BusFavoriteStationItemType): void;
  // 초기 화면(검색어 없음)일 때 기본 안내 대신 렌더할 즐겨찾기 섹션. 즐겨찾기
  // 0개면 호출부가 undefined 를 넘겨 기존 빈 상태(안내)를 그대로 보여준다.
  favoritesContent?: React.ReactNode;
  // 검색 결과 하단에 붙일 상대 도메인 크로스 섹션(15차). 호출부가 검색 모드에서만
  // 넘긴다 — 결과 있음/없음(빈 상태) 분기에서 리스트 뒤에 렌더한다.
  crossSearchContent?: React.ReactNode;
}

export const BusStationListBody = ({ geoNotice, ...props }: BusStationListBodyProps) => (
  <>
    {geoNotice}
    <BusStationListContent {...props} />
  </>
);

const BusStationListContent = ({
  q,
  items,
  nearMode,
  nearRadius,
  isLoading,
  isError,
  errorMessage = null,
  selectedStId,
  selectedMissing,
  refreshing,
  onSelect,
  onRetry,
  onNearby,
  widenRadius = null,
  onWidenNear,
  isStationFavorite,
  onToggleStationFavorite,
  favoritesContent,
  crossSearchContent,
}: Omit<BusStationListBodyProps, 'geoNotice'>) => {
  const trimmed = q.trim();
  // q 길이 힌트는 키워드 모드에서만 — 주변 모드는 검색어 없이 좌표로 조회한다.
  if (!nearMode) {
    if (trimmed.length < 2) {
      // 초기 화면 — 즐겨찾기가 있으면 섹션을, 없으면 기존 안내를 보여준다.
      return favoritesContent ?? <Hint>정류장 이름이나 번호를 2자 이상 입력해 검색하세요.</Hint>;
    }
    // 인풋 maxLength 로는 못 막는 URL 직접 진입 케이스 — 서버 제약(50자) 안내.
    if (trimmed.length > 50) {
      return <Hint>검색어는 50자 이하로 입력하세요.</Hint>;
    }
  }
  if (isLoading && items.length === 0) {
    return (
      <div className="flex h-32 items-center justify-center text-sm text-muted-foreground">
        <Loader2 className="mr-2 size-4 animate-spin" /> 불러오는 중…
      </div>
    );
  }
  if (isError) {
    return (
      <div className="flex min-h-32 flex-col items-center justify-center gap-2 px-2 py-4 text-center text-sm">
        <p className="text-destructive">
          {nearMode ? '주변 정류장을 불러오지 못했습니다.' : '정류장을 불러오지 못했습니다.'}
        </p>
        {errorMessage && <p className="text-xs text-muted-foreground">{errorMessage}</p>}
        <div className="flex flex-wrap items-center justify-center gap-2">
          <Button type="button" variant="outline" size="sm" disabled={refreshing} onClick={onRetry}>
            재시도
          </Button>
          {/* 이름 검색이 막혀도(서울시 API 한도·장애) 주변 정류장은 서버 정류소 자료로 찾는다. */}
          {!nearMode && onNearby && (
            <Button type="button" variant="outline" size="sm" onClick={onNearby}>
              <LocateFixed className="size-3.5" /> 내 주변으로 찾기
            </Button>
          )}
        </div>
      </div>
    );
  }
  if (items.length === 0) {
    if (nearMode) {
      // 주변 조회는 서울시 정류소 자료뿐이라 서울 밖에서는 늘 비어 있다 — 까닭을 밝히고, 반경을 한 번 넓힐 수 있게.
      return (
        <div className="flex min-h-32 flex-col items-center justify-center gap-2 rounded-md border border-dashed px-4 py-4 text-center text-sm text-muted-foreground">
          <p>반경 {radiusLabel(nearRadius)} 안에 버스 정류장이 없어요.</p>
          <p className="text-xs">서울 버스만 지원해요 — 서울 밖에서는 정류장이 나오지 않아요.</p>
          {widenRadius !== null && onWidenNear && (
            <Button type="button" variant="outline" size="sm" onClick={onWidenNear}>
              {radiusLabel(widenRadius)} 로 넓히기
            </Button>
          )}
        </div>
      );
    }
    return (
      <>
        <Hint>검색 결과가 없습니다.</Hint>
        {crossSearchContent}
      </>
    );
  }
  return (
    <>
      {selectedMissing && (
        <p className="mb-2 rounded-md bg-muted px-3 py-2 text-xs text-muted-foreground">
          선택한 정류장이 현재 결과에 없습니다.
        </p>
      )}
      {/* 재검색 중에는 이전 결과(placeholder)를 디밍해 진행 중임을 표시. */}
      <ul
        className={cn(
          'flex flex-col gap-0.5',
          isLoading && 'pointer-events-none opacity-50',
        )}
        data-testid="bus-station-list"
      >
        {items.map((it) => {
          const selected = it.stId === selectedStId;
          return (
            // 행 버튼과 별을 형제로 둔다 — 버튼 중첩(무효 HTML) 회피.
            <li key={it.stId} className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => onSelect(it.stId)}
                aria-current={selected ? 'true' : undefined}
                className={cn(
                  'flex min-w-0 flex-1 items-center justify-between gap-2 rounded-md px-3 py-2.5 text-left text-sm transition-colors',
                  selected
                    ? 'bg-accent text-accent-foreground'
                    : 'hover:bg-accent/50',
                )}
              >
                <span className="truncate font-medium">{it.name}</span>
                <span className="flex shrink-0 items-center gap-1.5">
                  {/* 주변 모드 — 서버가 준 거리 배지(파란 톤). */}
                  {it.dist !== undefined && (
                    <Badge variant="default" className="tabular-nums">
                      {formatDistanceM(it.dist)}
                    </Badge>
                  )}
                  {/* arsId '0' = 가상정류장(표지판 번호 없음) — 배지 숨김. */}
                  {it.arsId !== '0' && (
                    <Badge variant="secondary" className="tabular-nums">
                      {it.arsId}
                    </Badge>
                  )}
                </span>
              </button>
              {isStationFavorite && onToggleStationFavorite && (
                <BusFavoriteStar
                  active={isStationFavorite(it.stId)}
                  onToggle={() =>
                    onToggleStationFavorite({
                      stId: it.stId,
                      arsId: it.arsId,
                      name: it.name,
                      lat: it.lat,
                      lng: it.lng,
                    })
                  }
                  label={`${it.name} 즐겨찾기`}
                />
              )}
            </li>
          );
        })}
      </ul>
      {crossSearchContent}
    </>
  );
};

const Hint = ({ children }: { children: React.ReactNode }) => (
  <div className="flex h-32 items-center justify-center rounded-md border border-dashed px-4 text-center text-sm text-muted-foreground">
    {children}
  </div>
);

// ─────────────────────────────────────────────────────────────────────────────
// BusStationList — 데스크톱 좌측 패널용 컴포지션 (검색바 고정 + 본체 스크롤).
// ─────────────────────────────────────────────────────────────────────────────

type Props = Omit<BusStationSearchBarProps, 'truncated'> &
  Omit<BusStationListBodyProps, 'refreshing'> & { items: BusStationRow[] };

export const BusStationList = (props: Props) => (
  <div className="flex min-h-0 flex-1 flex-col">
    <div className="border-b">
      <BusStationSearchBar {...props} truncated={props.items.length < props.total} />
    </div>
    <div className="min-h-0 flex-1 overflow-y-auto p-3">
      <BusStationListBody {...props} />
    </div>
  </div>
);
