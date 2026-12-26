import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { toast } from 'sonner';
import { useReviewAskStore } from '@repo/shared';
import { ReviewAskToaster } from './ReviewAskToaster';

// AI 답변 완료 토스트의 '더보기'·'다시 보기' — 옛 v1 상세(/restaurants/:id)가 아니라 지금 쓰는 맛집 화면(v2)의
// 그 가게 질문 탭으로 보낸다. 토스트는 sonner 를 모킹해 호출과 action 만 본다(AdminFoodPage 테스트와 같은 방식).

vi.mock('sonner', () => {
  const toast = Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() });
  return { toast };
});

type ToastAction = { label: string; onClick(): void };
const actionOf = (fn: unknown): ToastAction =>
  (
    vi.mocked(fn as (...args: unknown[]) => unknown).mock.calls.at(-1)?.[1] as {
      action: ToastAction;
    }
  ).action;

const LocationProbe = () => {
  const loc = useLocation();
  return <div data-testid="location">{`${loc.pathname}${loc.search}`}</div>;
};

const renderToaster = () =>
  render(
    <MemoryRouter initialEntries={['/']}>
      <LocationProbe />
      <ReviewAskToaster />
    </MemoryRouter>,
  );

const complete = (ok: boolean, seq: number) =>
  act(() => {
    useReviewAskStore.setState({
      completion: {
        seq,
        placeId: 'P1',
        restaurantName: '서울집',
        query: '주차 돼요?',
        ok,
        answer: '주차 가능해요.',
      },
    });
  });

beforeEach(() => {
  vi.mocked(toast.success).mockClear();
  vi.mocked(toast.error).mockClear();
});
afterEach(() => {
  useReviewAskStore.setState({ completion: null });
});

describe('ReviewAskToaster', () => {
  it('답변 완료 토스트의 "더보기"는 v2 상세의 AI 질문 탭으로', () => {
    renderToaster();
    complete(true, 101);
    expect(toast.success).toHaveBeenCalledTimes(1);
    const action = actionOf(toast.success);
    expect(action.label).toBe('더보기');
    act(() => action.onClick());
    expect(screen.getByTestId('location')).toHaveTextContent('/restaurants-v2/P1?tab=ask');
  });

  it('실패 토스트의 "다시 보기"도 같은 곳으로', () => {
    renderToaster();
    complete(false, 102);
    const action = actionOf(toast.error);
    act(() => action.onClick());
    expect(screen.getByTestId('location')).toHaveTextContent('/restaurants-v2/P1?tab=ask');
  });
});
