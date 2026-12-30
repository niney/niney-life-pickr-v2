import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { useMapSheets } from './useMapSheets';

const setup = (detail = false, raise = false) =>
  renderHook(({ detailOpen, raiseList }) => useMapSheets(detailOpen, { raiseList }), { initialProps: { detailOpen: detail, raiseList: raise } });

describe('useMapSheets', () => {
  it('상세가 열리면 목록은 접히고, 닫히면 보던 높이로 돌아온다', () => {
    const { result, rerender } = setup();
    act(() => result.current.setListSnap('full'));
    rerender({ detailOpen: true, raiseList: false });
    expect(result.current).toMatchObject({ listSnap: 'peek', detailSnap: 'half', listHidden: true });
    rerender({ detailOpen: false, raiseList: false });
    expect(result.current).toMatchObject({ listSnap: 'full', listHidden: false });
  });
  it('raiseList 가 켜지는 순간에만 목록을 반쯤 올린다', () => {
    const { result, rerender } = setup();
    expect(result.current.listSnap).toBe('peek');
    rerender({ detailOpen: false, raiseList: true });
    expect(result.current.listSnap).toBe('half');
    act(() => result.current.setListSnap('peek'));
    rerender({ detailOpen: false, raiseList: true });
    expect(result.current.listSnap).toBe('peek');
  });
  it('상세를 보던 중이면 상세가 닫히며 반쯤 올라온다', () => {
    const { result, rerender } = setup(true);
    rerender({ detailOpen: false, raiseList: true });
    expect(result.current).toMatchObject({ listSnap: 'half', listHidden: false });
  });
});
