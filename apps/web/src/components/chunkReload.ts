// 화면 조각(React.lazy 로 나눈 JS·CSS)을 받지 못했을 때 — 한 번만 새로고침한다(2026-12-27).
//
// 웹은 서비스 중인 apps/web/dist 에 바로 다시 빌드한다(deploy.sh build_web — vite 가 dist 를 비운다). 배포 전에 열어 둔
// 탭은 옛 index.html 이 가리키는 옛 해시 조각을 받으러 가는데, 지워졌으면 nginx 가 404 를 주고 화면이 하얗게 남았다.
// 배포 때 옛 조각을 14일 남겨 두지만(ops/web-assets-keep.sh) 그보다 오래 열어 둔 탭·보관 전 배포분은 여기서 받는다 —
// 새로고침하면 새 index.html 과 새 조각을 받으므로 한 번은 자동으로. 새로고침한 뒤 60초 안에 또 실패하면 다시 해도 같을
// 가능성이 크니(서버·네트워크 쪽) 되풀이하지 않고 화면에 단추를 띄운다(RouteErrorBoundary).
// 자동 새로고침이 입력을 날리지 않는지: 화면 안에서 따로 받는 조각은 식단 입력(초안 persist 라 남는다)·사주/타로 무대·스토리·
// 어드민뿐이고 정산·투표 입력에는 없다.

const RELOAD_AT_KEY = 'lp:chunk-reload-at';
const RELOAD_GUARD_MS = 60_000;

// 브라우저마다 다른 '조각을 못 받았다' 문구(소문자로 비교).
const CHUNK_ERROR_MESSAGES = [
  'failed to fetch dynamically imported module', // 크롬·엣지
  'importing a module script failed', // 사파리
  'error loading dynamically imported module', // 파이어폭스
  'unable to preload css', // Vite 의 CSS 미리 받기(vite:preloadError 의 payload)
];

export const isChunkLoadError = (error: unknown): boolean => {
  if (typeof error !== 'object' || error === null) return false;
  const { name, message } = error as { name?: unknown; message?: unknown };
  if (name === 'ChunkLoadError') return true;
  if (typeof message !== 'string') return false;
  const lower = message.toLowerCase();
  return CHUNK_ERROR_MESSAGES.some((m) => lower.includes(m));
};

// 이 문서에서 이미 새로고침을 걸었는지 — 페이지가 내려가는 동안 뒤따르는 오류(같은 조각의 다른 요청 등)에 '받지 못했어요'를
// 잠깐 띄우거나 새로고침을 겹쳐 걸지 않게 한다.
let reloading = false;

export const isChunkReloadPending = (): boolean => reloading;

/**
 * 조각 오류에서 새로고침을 시도한다.
 * - 'reloading': 지금 새로고침을 걸었다.
 * - 'already-reloading': 이 문서에서 이미 걸어 두었다(곧 페이지가 바뀐다).
 * - 'gave-up': 60초 안에 이미 한 번 새로고침했거나 기록할 저장소가 없다 — 사람이 누르게 둔다.
 */
export const reloadOnceForChunkError = (): 'reloading' | 'already-reloading' | 'gave-up' => {
  if (reloading) return 'already-reloading';
  const now = Date.now();
  try {
    const last = Number(window.sessionStorage.getItem(RELOAD_AT_KEY));
    if (last > 0 && Math.abs(now - last) < RELOAD_GUARD_MS) return 'gave-up';
    window.sessionStorage.setItem(RELOAD_AT_KEY, String(now));
  } catch {
    // 저장소를 못 쓰면 시각을 남기지 못해 새로고침이 끝없이 되풀이될 수 있다 — 자동으로는 하지 않는다.
    return 'gave-up';
  }
  reloading = true;
  window.location.reload();
  return 'reloading';
};

/**
 * Vite 가 조각을 미리 받다(또는 조각 자체를 받다) 실패하면 window 에 내는 'vite:preloadError' 처리 — main.tsx 가 모듈 수준에서 건다.
 * 새로고침을 걸 때만 preventDefault 해 오류를 삼킨다. 그 밖에는(이미 걸어 둠·60초 안 재실패) 오류를 그대로 흘려 lazy 화면의
 * 오류 경계가 '받는 중'이나 '새 버전을 받지 못했어요'를 그리게 한다.
 */
export const handleVitePreloadError = (event: Event): void => {
  if (reloadOnceForChunkError() === 'reloading') event.preventDefault();
};

/** 테스트용 — '이 문서에서 새로고침을 걸었다' 기억을 지운다(새로고침 뒤 새 문서를 흉내 낼 때). */
export const resetChunkReloadState = (): void => {
  reloading = false;
};
