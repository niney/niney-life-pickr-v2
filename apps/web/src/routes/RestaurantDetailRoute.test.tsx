import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import {
  MemoryRouter,
  Route,
  Routes,
  useLocation,
  useNavigate,
  type InitialEntry,
} from 'react-router-dom';
import type { TabKey } from '~/components/restaurant/detail/tabs';
import { RestaurantDetailRoute } from './RestaurantDetailRoute';

// 상세 라우트의 기록(history) 규칙 — 패널 본체는 이 테스트의 관심사가 아니라 닫기·탭 단추만 있는 스텁으로 바꾼다.
//   ① 목록에서 연 상세(state.listDepth)는 닫기 = 쌓인 만큼 뒤로 — 닫은 뒤 뒤로가기가 상세를 다시 열지 않는다
//   ② 탭 바꾸기는 기록을 쌓되(뒤로가기 1회 = 직전 탭) 쌓인 수를 늘려 실어 두어 닫기가 탭 기록까지 걷는다
//   ③ 바로 들어온 상세(랭킹·즐겨찾기·공유 링크)는 닫기 = 목록으로 바꿔 쓰기(replace)
//   ④ 닫기는 목록 주소에 ?tab= 을 남기지 않는다(다음 가게가 그 탭으로 열리지 않게)
//   ⑤ 상세를 보는 동안 목록 조건이 바뀌었으면 뒤로 가지 않고 지금 조건의 목록으로 바꿔 쓴다

vi.mock('~/components/restaurant/detail/PublicRestaurantDetail', () => ({
  PublicRestaurantDetail: (props: {
    tab: TabKey;
    onClose(): void;
    onChangeTab(next: TabKey): void;
  }) => (
    <div data-testid="detail">
      <span data-testid="tab">{props.tab}</span>
      <button type="button" onClick={props.onClose}>
        닫기
      </button>
      <button type="button" onClick={() => props.onChangeTab('menu')}>
        메뉴 탭
      </button>
      <button type="button" onClick={() => props.onChangeTab('reviews')}>
        리뷰 탭
      </button>
    </div>
  ),
}));

const Probe = () => {
  const loc = useLocation();
  const navigate = useNavigate();
  return (
    <>
      <div data-testid="location">{`${loc.pathname}${loc.search}`}</div>
      <button type="button" onClick={() => navigate(-1)}>
        브라우저 뒤로
      </button>
    </>
  );
};

const renderAt = (entries: InitialEntry[]) =>
  render(
    <MemoryRouter initialEntries={entries} initialIndex={entries.length - 1}>
      <Probe />
      <Routes>
        <Route path="/" element={<div>홈</div>} />
        <Route path="/restaurants-v2" element={<div>목록</div>} />
        <Route path="/restaurants-v2/:placeId" element={<RestaurantDetailRoute />} />
        <Route path="/r/:placeId" element={<RestaurantDetailRoute />} />
      </Routes>
    </MemoryRouter>,
  );

const location = () => screen.getByTestId('location').textContent;
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

describe('RestaurantDetailRoute — 닫기·탭 기록', () => {
  it('목록에서 연 상세: 탭을 두 번 바꿔도 닫기는 목록 기록으로 돌아가고, 그 뒤 뒤로가기는 상세가 아니라 앞 화면', () => {
    renderAt([
      '/',
      '/restaurants-v2?bbox=1',
      {
        pathname: '/restaurants-v2/P1',
        search: '?bbox=1',
        state: { listDepth: 1, listSearch: '?bbox=1' },
      },
    ]);
    click('메뉴 탭');
    expect(location()).toBe('/restaurants-v2/P1?bbox=1&tab=menu');
    click('리뷰 탭');
    expect(screen.getByTestId('tab')).toHaveTextContent('reviews');

    // 뒤로가기 1회 = 직전 탭(그대로 유지).
    click('브라우저 뒤로');
    expect(screen.getByTestId('tab')).toHaveTextContent('menu');

    click('닫기');
    expect(location()).toBe('/restaurants-v2?bbox=1');
    click('브라우저 뒤로');
    expect(location()).toBe('/');
  });

  it('바로 들어온 상세: 닫기는 tab 을 뺀 목록 주소로 바꿔 쓰고, 뒤로가기는 들어오기 전 화면', () => {
    renderAt(['/', '/restaurants-v2/P1?bbox=1&tab=menu']);
    click('닫기');
    expect(location()).toBe('/restaurants-v2?bbox=1');
    click('브라우저 뒤로');
    expect(location()).toBe('/');
  });

  it('상세를 보는 동안 목록 조건이 바뀌었으면(지역 재검색 등) 지금 조건의 목록으로 바꿔 쓴다', () => {
    renderAt([
      '/',
      '/restaurants-v2?bbox=1',
      // 상세를 연 뒤 '이 지역에서 재검색'으로 bbox 가 2 로 바뀐 상태 — state 의 목록 검색어는 떠날 때의 1.
      {
        pathname: '/restaurants-v2/P1',
        search: '?bbox=2',
        state: { listDepth: 1, listSearch: '?bbox=1' },
      },
    ]);
    click('닫기');
    expect(location()).toBe('/restaurants-v2?bbox=2');
    // 바꿔 쓴 것이라 뒤로가기는 상세가 아니라 떠나기 전 목록.
    click('브라우저 뒤로');
    expect(location()).toBe('/restaurants-v2?bbox=1');
  });

  it('공유 링크(/r/:id)는 목록 조건 없이 목록으로 바꿔 쓴다', () => {
    renderAt(['/', '/r/P1?tab=menu']);
    click('닫기');
    expect(location()).toBe('/restaurants-v2');
    click('브라우저 뒤로');
    expect(location()).toBe('/');
  });
});
