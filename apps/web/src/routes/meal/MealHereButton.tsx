import { Utensils } from 'lucide-react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAuthStore } from '@repo/shared';
import { Button } from '~/components/ui/button';
import { useNavigateMealEntry } from './mealEntryStart';
import { useMealDraftReady } from './useMealDraftReady';

// 여기서 먹었어요 — 식당 상세에서 식단 기록으로 넘어가는 입구. 새 기록에 이 식당을 채워 입력 화면을 열면 그 집 메뉴가
// 바로 떠서 누르기만 하면 된다. 쓰다 둔 새 기록이 있으면 앱과 같은 판정으로(@repo/shared mealPlaceOpening) — 식당이 없는
// 기록에는 이 식당만 얹고, 다른 식당의 기록은 건드리지 않고 입력 화면이 알린다(새로 쓰기).
// 식당 상세는 식단 셸 밖이라 draft 복원이 끝났는지(useMealDraftReady) 보고 판정한다 — 그 전의 draft 는 이 계정 것이 아니다.
export const MealHereButton = ({ placeId, placeName }: { placeId: string; placeName: string }) => {
  const navigate = useNavigate();
  const location = useLocation();
  const startEntry = useNavigateMealEntry();
  const isLoggedIn = useAuthStore((s) => !!s.token);
  const ready = useMealDraftReady();
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      className="gap-1"
      disabled={isLoggedIn && !ready}
      onClick={() => {
        // 비로그인은 로그인 페이지로 — 로그인 뒤 이 식당으로 돌아온다(?next=, 이 사이트 안 경로만 받는다).
        if (!isLoggedIn) {
          navigate(`/login?next=${encodeURIComponent(`${location.pathname}${location.search}`)}`);
          return;
        }
        startEntry({ place: { placeId, placeName } });
      }}
      aria-label="여기서 먹었어요"
      title="여기서 먹은 것을 식단에 기록"
    >
      <Utensils className="size-4" />
      <span className="hidden sm:inline">먹었어요</span>
    </Button>
  );
};
