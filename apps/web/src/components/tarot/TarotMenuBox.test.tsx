import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import type { TarotMenuVerdictType } from '@repo/api-contract';
import { TarotMenuBox } from './TarotMenuBox';

// 메뉴 타로 결과 → 맛집으로(2026-12-27). 카드가 고른 오늘의 한 끼로 맛집 목록 검색(/restaurants-v2?q=<메뉴>)을 새 탭에
// 연다 — 해석 패널(방금 뽑은 리딩)·공유 페이지·기록 상세가 같은 상자를 쓴다.

const menu: TarotMenuVerdictType = {
  picks: [
    { menuId: 'm1', name: '순두부찌개', cuisine: '한식', dishType: '국물', kcal: 420, reason: '따뜻한 국물이 필요한 날.' },
    { menuId: 'm2', name: '쌀국수 & 짜조', cuisine: '아시안', dishType: '면', kcal: null, reason: '' },
  ],
  profile: '입맛 한 줄',
  avoid: '피할 것 한 줄',
};

describe('TarotMenuBox', () => {
  it("'이 메뉴 맛집 보기' — 첫 후보 이름으로 맛집 목록 검색을 새 탭에", () => {
    render(<TarotMenuBox menu={menu} />);
    const link = screen.getByRole('link', { name: /이 메뉴 맛집 보기/ });
    expect(link).toHaveAttribute('href', `/restaurants-v2?q=${encodeURIComponent('순두부찌개')}`);
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', expect.stringContaining('noopener'));
    // 링크는 첫 후보(오늘의 한 끼) 하나만.
    expect(screen.getAllByRole('link')).toHaveLength(1);
  });

  it('이유가 오기 전(pending)에도 후보는 확정이라 링크를 단다 — 메뉴 이름의 특수 문자는 인코딩', () => {
    render(<TarotMenuBox menu={{ ...menu, picks: [{ ...menu.picks[1]!, reason: '' }] }} pending />);
    const href = screen.getByRole('link', { name: /이 메뉴 맛집 보기/ }).getAttribute('href')!;
    expect(new URLSearchParams(href.split('?')[1]).get('q')).toBe('쌀국수 & 짜조');
    expect(screen.getByText(/AI 해석이 오면 채워져요/)).toBeInTheDocument();
  });
});
