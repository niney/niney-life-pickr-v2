import { Link, useLocation, useNavigate } from 'react-router-dom';
import { ArrowLeft, Home, SearchX } from 'lucide-react';
import { Button } from '~/components/ui/button';

// 없는 주소(App 의 PublicLayout 안 path="*") — 상단바·메뉴는 그대로 두고 본문만(2026-12-27). 예전엔 맞는 라우트가 없으면
// 아무것도 그리지 않아 흰 화면이었다. 이 화면은 lazy 로 나누지 않는다 — 배포 뒤 옛 조각을 못 받는 상황에서도 떠야 한다.
// '뒤로'는 이 사이트 안에서 온 앞 화면이 있을 때만(주소로 바로 들어왔으면 뒤로 가기가 사이트 밖으로 나간다 — 식단 MealSurface 와
// 같은 location.key 규칙). 그땐 '홈으로'만.
export const NotFoundPage = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const canGoBack = location.key !== 'default';
  return (
    <section className="mx-auto flex max-w-md flex-col items-center px-6 py-16 text-center">
      <div className="mb-3 flex size-10 items-center justify-center rounded-full bg-muted text-muted-foreground">
        <SearchX className="size-5" aria-hidden />
      </div>
      <h1 className="text-base font-semibold">페이지를 찾을 수 없어요</h1>
      <p className="mt-2 text-sm text-muted-foreground">
        주소가 바뀌었거나 없어진 페이지예요. 주소를 다시 확인해 주세요.
      </p>
      <div className="mt-5 flex gap-2">
        <Button asChild size="sm">
          <Link to="/">
            <Home />
            홈으로
          </Link>
        </Button>
        {canGoBack && (
          <Button variant="outline" size="sm" onClick={() => navigate(-1)}>
            <ArrowLeft />
            뒤로
          </Button>
        )}
      </div>
    </section>
  );
};
