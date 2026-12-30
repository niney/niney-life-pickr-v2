import { useCallback, useState } from 'react';
import type { LifeListTab } from './LifeListTabs';

// 목록 탭(주변 목록 4종 + 휴게소). 일상지도를 보던 중에 메뉴의 '휴게소'(?rr=all)를 눌러도 휴게소 탭으로 바뀌게 주소를 따라간다.

export const useLifeListTab = (openedAtRest: boolean, menuOpen: boolean, leaveMenu: () => void) => {
  const [tab, setTab] = useState<LifeListTab>(openedAtRest ? 'rest' : 'toilet');
  const [seenMenuOpen, setSeenMenuOpen] = useState(menuOpen);
  if (seenMenuOpen !== menuOpen) {
    setSeenMenuOpen(menuOpen);
    if (menuOpen) setTab('rest');
  }
  // 탭을 직접 고르기 — 다른 탭으로 가면 주소의 all 을 거둔다(남아 있으면 메뉴를 다시 눌러도 같은 주소라 아무 일도 없다).
  const pickTab = useCallback(
    (next: LifeListTab) => {
      setTab(next);
      if (menuOpen && next !== 'rest') leaveMenu();
    },
    [menuOpen, leaveMenu],
  );
  return { tab, setTab, pickTab };
};
