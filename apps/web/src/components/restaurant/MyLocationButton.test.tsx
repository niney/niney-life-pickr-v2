import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import type { UserLocationStatus } from '@repo/shared';
import { MyLocationButton } from './MyLocationButton';

// "내 위치" 버튼(맛집·발견·주차·일상지도·집값 지도 공용) — 안내(2026-12-27): ① 누른 뒤 결과가 거부·시간 초과·못 찾음이면
// 두 번째 클릭 없이 바로 연다(기다리는 동안·받으면 안 보임, 누르지 않은 실패로는 안 연다) ② 저장한 내 위치로 가는 동작을
// 받으면 안내에 단추 ③ 자리는 누른 순간 단추 위치로 — 화면 아래 반쪽이면 위로(지도 우하단 단추가 모바일 아래 시트에
// 가리지 않게), 왼쪽 반쪽이면 왼쪽 끝 맞춤 ④ 바깥·닫기로 닫힘 ⑤ 평문 HTTP 는 다시 묻지 않고 안내만.
// jsdom 화면은 1024×768 — 단추 자리는 getBoundingClientRect 를 바꿔 흉내 낸다.

const rect = (left: number, top: number): DOMRect =>
  ({ left, top, right: left + 32, bottom: top + 32, width: 32, height: 32, x: left, y: top, toJSON: () => ({}) }) as DOMRect;

const renderButton = (status: UserLocationStatus, extra: { saved?: { label: string | null; onGo: () => void } } = {}) => {
  const onClick = vi.fn();
  const view = render(<MyLocationButton status={status} onClick={onClick} {...extra} />);
  const rerender = (next: UserLocationStatus) => view.rerender(<MyLocationButton status={next} onClick={onClick} {...extra} />);
  return { onClick, rerender };
};

afterEach(() => {
  vi.restoreAllMocks();
});

describe('MyLocationButton', () => {
  it('처음 누른 결과가 거부면 두 번째 클릭 없이 바로 해제 방법 안내 — 기다리는 동안은 안 보이고, 저장 위치 동작이 없으면 가기 단추도 없다', () => {
    const { onClick, rerender } = renderButton('idle');
    fireEvent.click(screen.getByRole('button', { name: '내 위치' }));
    expect(onClick).toHaveBeenCalledTimes(1);
    rerender('pending');
    expect(screen.queryByTestId('my-location-guide')).toBeNull();
    rerender('denied');
    const guide = screen.getByTestId('my-location-guide');
    expect(guide).toHaveTextContent('위치 권한이 차단되어 있어요');
    expect(guide).toHaveTextContent('자물쇠');
    expect(within(guide).queryByRole('button', { name: /저장한 내 위치/ })).toBeNull();
    // 다시 눌러도(설정을 풀었는지 확인) 안내는 그대로.
    fireEvent.click(screen.getByRole('button', { name: /위치 권한이 차단됨/ }));
    expect(onClick).toHaveBeenCalledTimes(2);
    expect(screen.getByTestId('my-location-guide')).toBeInTheDocument();
  });

  it('누르지 않은 실패(화면에 들어오며 자동으로 물은 결과)로는 열지 않고, 받으면(granted) 닫힌다', () => {
    const { rerender } = renderButton('denied');
    expect(screen.queryByTestId('my-location-guide')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /위치 권한이 차단됨/ }));
    expect(screen.getByTestId('my-location-guide')).toBeInTheDocument();
    rerender('granted');
    expect(screen.queryByTestId('my-location-guide')).toBeNull();
  });

  it('시간 초과 — 첫 클릭에 안내 + 저장한 내 위치로 가기(누르면 그리로 가고 닫힘)', () => {
    const onGo = vi.fn();
    const { onClick } = renderButton('timeout', { saved: { label: '종로구', onGo } });
    fireEvent.click(screen.getByRole('button', { name: /위치 측정이 오래 걸렸어요/ }));
    expect(onClick).toHaveBeenCalledTimes(1);
    const guide = screen.getByTestId('my-location-guide');
    expect(guide).toHaveTextContent('위치를 찾는 데 시간이 오래 걸렸어요');
    fireEvent.click(within(guide).getByRole('button', { name: '저장한 내 위치(종로구)로 가기' }));
    expect(onGo).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('my-location-guide')).toBeNull();
  });

  it('못 찾음(unavailable)도 안내 — 저장 위치 이름이 없으면 "저장한 내 위치로 가기"', () => {
    renderButton('unavailable', { saved: { label: null, onGo: () => {} } });
    fireEvent.click(screen.getByRole('button', { name: /위치를 가져오지 못했어요/ }));
    const guide = screen.getByTestId('my-location-guide');
    expect(guide).toHaveTextContent('위치를 가져오지 못했어요');
    expect(within(guide).getByRole('button', { name: '저장한 내 위치로 가기' })).toBeInTheDocument();
  });

  it('안내 자리 — 화면 아래 반쪽·오른쪽(주차·일상지도·집값 지도 우하단)이면 위로·오른쪽 끝, 위쪽·왼쪽(발견 지도 패널 오른쪽)이면 아래로·왼쪽 끝', () => {
    const spy = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(rect(980, 600));
    const first = render(<MyLocationButton status="denied" onClick={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: /위치 권한이 차단됨/ }));
    let guide = screen.getByTestId('my-location-guide');
    expect(guide.className).toContain('bottom-full');
    expect(guide.className).not.toContain('top-full');
    expect(guide.className).toContain('right-0');
    first.unmount();

    spy.mockReturnValue(rect(12, 70));
    render(<MyLocationButton status="denied" onClick={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: /위치 권한이 차단됨/ }));
    guide = screen.getByTestId('my-location-guide');
    expect(guide.className).toContain('top-full');
    expect(guide.className).not.toContain('bottom-full');
    expect(guide.className).toContain('left-0');
  });

  it('바깥을 누르거나 닫기 단추로 닫힌다', () => {
    renderButton('timeout');
    const button = screen.getByRole('button', { name: /위치 측정이 오래 걸렸어요/ });
    fireEvent.click(button);
    // 안을 누르는 건 닫지 않는다.
    fireEvent.pointerDown(screen.getByTestId('my-location-guide'));
    expect(screen.getByTestId('my-location-guide')).toBeInTheDocument();
    fireEvent.pointerDown(document.body);
    expect(screen.queryByTestId('my-location-guide')).toBeNull();
    fireEvent.click(button);
    fireEvent.click(within(screen.getByTestId('my-location-guide')).getByRole('button', { name: '안내 닫기' }));
    expect(screen.queryByTestId('my-location-guide')).toBeNull();
  });

  it('평문 HTTP(비-secure) — 다시 묻지 않고 접속 방법 안내만', () => {
    const original = Object.getOwnPropertyDescriptor(window, 'isSecureContext');
    Object.defineProperty(window, 'isSecureContext', { configurable: true, value: false });
    try {
      const { onClick } = renderButton('unavailable');
      fireEvent.click(screen.getByRole('button', { name: /HTTPS 또는 localhost/ }));
      expect(onClick).not.toHaveBeenCalled();
      expect(screen.getByTestId('my-location-guide')).toHaveTextContent('위치를 쓸 수 없는 환경이에요');
    } finally {
      if (original) Object.defineProperty(window, 'isSecureContext', original);
      else delete (window as { isSecureContext?: boolean }).isSecureContext;
    }
  });
});
