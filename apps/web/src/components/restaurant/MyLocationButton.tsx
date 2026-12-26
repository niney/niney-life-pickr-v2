import { useEffect, useRef, useState } from 'react';
import { Loader2, LocateFixed, MapPin, X } from 'lucide-react';
import type { UserLocationStatus } from '@repo/shared';
import { Button } from '~/components/ui/button';
import { cn } from '~/lib/utils';

// "내 위치" 버튼 — 공개 맛집 지도(PublicRestaurantsMap)·어드민 발견 지도(DiscoverMap)·주차·일상지도·집값 지도가
// 공유한다. disabled/스피너/안내 분기를 맵 본체 JSX 에서 떼어 가독성 유지.
//
// 누르면 위치를 다시 묻고(onClick = refetch), 누른 뒤 결과가 거부·시간 초과·못 찾음이면 그 자리에서 안내를 연다
// (2026-12-27 — 전엔 처음 눌러 거부되면 한 번 더 눌러야 열렸고, 시간 초과·못 찾음은 툴팁뿐이었다). 화면에 들어오며
// 자동으로 물은 결과로는 열지 않는다 — 단추를 누른 뒤에만.
// 'denied'(권한 차단)는 사용자가 브라우저 사이트 설정에서 직접 풀 수 있으므로 버튼을 비활성하지 않고, 안내에 해제 방법을
// 적는다. 누를 때마다 onClick(refetch)도 걸어 이미 설정을 풀어 둔 경우 바로 다시 받는다(설정을 푸는 즉시
// useUserLocation 의 permission 'change' 구독이 자동 반영하므로 클릭조차 안 해도 버튼은 살아난다).
// 'unavailable' 가운데 비-secure context(평문 HTTP)는 다시 물어도 소용없어 안내만 연다.
//
// 안내 자리(2026-12-27) — 누른 순간 단추가 화면 아래 반쪽이면 위로, 왼쪽 반쪽이면 왼쪽 끝을 맞춰 연다. 주차·일상지도·집값은
// 단추가 지도 우하단이라 아래로 열면 모바일 목록 시트(peek 120px, 지도보다 위 층)와 화면 끝에 가렸고, 발견 지도는 패널이
// 오른쪽이면 단추가 왼쪽 위라 오른쪽 끝에 맞추면 화면 왼쪽 밖으로 나갔다. 맛집 지도는 오른쪽 위라 지금처럼 아래·오른쪽.
//
// saved — 저장한 내 위치(날씨·대기와 공유)로 가는 동작을 화면이 줄 수 있으면 넘긴다. 위치를 못 받았을 때 안내에
// '저장한 내 위치로 가기' 단추로 둔다(주차·일상지도·집값 — 그 화면의 지역 이동과 같은 길로 옮긴다).
export interface MyLocationSavedGo {
  // 저장 위치 이름(없으면 null — '저장한 내 위치로 가기').
  label: string | null;
  onGo: () => void;
}

export const MyLocationButton = ({
  status,
  onClick,
  saved = null,
}: {
  status: UserLocationStatus;
  onClick: () => void;
  saved?: MyLocationSavedGo | null;
}) => {
  const isPending = status === 'pending';
  const isDenied = status === 'denied';
  const isUnavailable = status === 'unavailable';
  // 'timeout' — 권한은 있는데 측위가 늦은 것. 훅이 1회 재시도까지 한 뒤라 버튼은 그대로 살려 두고 다시 누르게 안내한다.
  const isTimeout = status === 'timeout';
  const failed = isDenied || isTimeout || isUnavailable;

  // 누른 뒤의 안내 — null 이면 닫힘. 열린 자리(위/아래·왼/오)는 누른 순간 단추 위치로 정한다(렌더 중 DOM 을 재지 않게
  // 이벤트에서). 결과를 기다리는 동안(pending)·위치를 받으면(granted) 안 보이고, 실패하면 보인다 — 렌더 중 파생.
  const [guide, setGuide] = useState<{ up: boolean; alignLeft: boolean } | null>(null);
  const shown = failed ? guide : null;
  const wrapRef = useRef<HTMLDivElement>(null);

  // 바깥을 누르면 안내 닫기 — document 이벤트(외부 시스템 동기화)라 useEffect 적합. 지도(OL)가 터치를 잡아도 바깥 탭이
  // 닿게 캡처 단계 pointerdown.
  const open = shown !== null;
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) setGuide(null);
    };
    document.addEventListener('pointerdown', onDown, true);
    return () => document.removeEventListener('pointerdown', onDown, true);
  }, [open]);

  // 'unavailable' 중에서도 비-secure context(평문 HTTP) 가 원인이면, 손쓸 수
  // 없는 '미지원' 이 아니라 접속 방식 문제이므로 메시지를 구체적으로 안내한다.
  // 프로덕션(HTTPS)에서는 여기 걸리지 않으니 dev/LAN 접속 때만 보인다.
  const insecure =
    isUnavailable &&
    typeof window !== 'undefined' &&
    window.isSecureContext === false;
  const title = isDenied
    ? '위치 권한이 차단됨 — 클릭하면 해제 방법을 안내해요'
    : insecure
      ? 'HTTPS 또는 localhost 로 접속해야 위치를 쓸 수 있어요'
      : isTimeout
        ? '위치 측정이 오래 걸렸어요 — 다시 시도'
        : isUnavailable
          ? '위치를 가져오지 못했어요 — 다시 시도'
          : '내 위치';

  // pending 만 비활성. unavailable 은 timeout/일시 실패도 포함하므로 재시도
  // 여지를 남긴다(disabled 면 title 툴팁도 안 뜨고 재시도도 막힘).
  const handleClick = () => {
    const r = wrapRef.current?.getBoundingClientRect();
    setGuide({
      up: r ? r.top + r.height / 2 > window.innerHeight / 2 : false,
      alignLeft: r ? r.left + r.width / 2 < window.innerWidth / 2 : false,
    });
    // insecure(HTTP)는 재시도해도 무의미하니 안내만. 그 외(denied 포함·timeout)는
    // 재시도 — denied 도 사용자가 이미 설정을 풀어뒀을 수 있어 한 번 확인.
    if (!insecure) onClick();
  };

  return (
    <div ref={wrapRef} className="relative">
      <Button
        type="button"
        variant="outline"
        size="icon"
        onClick={handleClick}
        disabled={isPending}
        title={title}
        aria-label={title}
        className="size-8 bg-background/95 shadow-sm"
      >
        {isPending ? (
          <Loader2 className="size-4 animate-spin" />
        ) : (
          <LocateFixed className="size-4" />
        )}
      </Button>

      {shown && (
        <div
          role="status"
          data-testid="my-location-guide"
          className={cn(
            'absolute z-10 w-64 max-w-[calc(100vw-1.5rem)] rounded-md border bg-background p-3 text-left text-xs shadow-md',
            shown.up ? 'bottom-full mb-2' : 'top-full mt-2',
            shown.alignLeft ? 'left-0' : 'right-0',
          )}
        >
          <div className="flex items-start gap-2">
            <p className="flex-1 font-medium text-foreground">
              {isDenied
                ? '위치 권한이 차단되어 있어요'
                : insecure
                  ? '위치를 쓸 수 없는 환경이에요'
                  : isTimeout
                    ? '위치를 찾는 데 시간이 오래 걸렸어요'
                    : '위치를 가져오지 못했어요'}
            </p>
            <button
              type="button"
              onClick={() => setGuide(null)}
              aria-label="안내 닫기"
              className="-m-1 inline-flex shrink-0 rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground"
            >
              <X className="size-3.5" />
            </button>
          </div>
          <p className="mt-1 leading-relaxed text-muted-foreground">
            {isDenied ? (
              <>
                주소창 왼쪽의 자물쇠(또는 ⓘ) 아이콘 →{' '}
                <span className="font-medium text-foreground">위치</span> →{' '}
                <span className="font-medium text-foreground">허용</span> 으로 바꾼 뒤
                다시 시도하세요. 설정을 바꾸면 자동으로 반영돼요.
              </>
            ) : insecure ? (
              <>
                평문 HTTP로 접속 중이라 브라우저가 위치를 막았어요.{' '}
                <span className="font-medium text-foreground">localhost</span> 나{' '}
                <span className="font-medium text-foreground">HTTPS</span> 로 접속하면
                쓸 수 있어요.
              </>
            ) : isTimeout ? (
              '실내이거나 신호가 약하면 오래 걸릴 수 있어요. 단추를 다시 눌러 보세요.'
            ) : (
              '기기의 위치 서비스가 꺼져 있거나 위치를 잡지 못했어요. 잠시 뒤 단추를 다시 눌러 보세요.'
            )}
          </p>
          {saved && (
            <button
              type="button"
              onClick={() => {
                setGuide(null);
                saved.onGo();
              }}
              className="mt-2 inline-flex w-full items-center justify-center gap-1 rounded-md border px-2 py-1.5 font-medium text-foreground hover:bg-accent"
            >
              <MapPin className="size-3.5 shrink-0" />
              저장한 내 위치{saved.label ? `(${saved.label})` : ''}로 가기
            </button>
          )}
        </div>
      )}
    </div>
  );
};
