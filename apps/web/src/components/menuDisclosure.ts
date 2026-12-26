import { useRef, useState, type FocusEvent, type KeyboardEvent } from 'react';
import { useLocation } from 'react-router-dom';

// 상단바 펼침 메뉴('더보기'·계정 메뉴) 공용 동작(2026-12-27) — 외부 헤드리스 라이브러리 없이(첫 로드에 Radix 드롭다운을 싣지
// 않는다 — vite.config 의 @radix-ui 메모) 버튼 하나로 여닫는 단순 디스클로저.
//   - 바깥을 누르거나 Esc → 닫힘(Esc 면 트리거로 포커스를 돌린다). 문서 전역 이벤트라 모듈 수준에서 한 번만 걸고, 지금 열린
//     메뉴 하나에 알린다(컴포넌트마다 useEffect 로 붙였다 떼지 않는다). 다른 메뉴를 열면 앞 메뉴는 닫힌다.
//   - 주소가 바뀌면(메뉴의 링크·뒤로 가기) 닫힘 — 연 때의 주소 key 를 기억해 렌더 중에 판정한다.
//   - 포커스가 메뉴 밖으로 나가면(Tab) 닫힘. 열린 동안 ↑↓·Home·End 로 항목 사이를 옮긴다.

interface OpenMenu {
  contains: (node: Node) => boolean;
  close: (reason: 'outside' | 'escape') => void;
}

let openMenu: OpenMenu | null = null;

const registerOpenMenu = (menu: OpenMenu): void => {
  if (openMenu && openMenu !== menu) openMenu.close('outside');
  openMenu = menu;
};

const releaseOpenMenu = (menu: OpenMenu): void => {
  if (openMenu === menu) openMenu = null;
};

const dismissOpenMenu = (reason: 'outside' | 'escape'): void => {
  const menu = openMenu;
  openMenu = null;
  menu?.close(reason);
};

if (typeof document !== 'undefined') {
  document.addEventListener('mousedown', (e) => {
    if (!openMenu) return;
    if (e.target instanceof Node && openMenu.contains(e.target)) return;
    dismissOpenMenu('outside');
  });
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && openMenu) dismissOpenMenu('escape');
  });
}

/** 펼침 메뉴의 항목 모양(계정 메뉴와 같은 결). */
export const MENU_ITEM_CLASS =
  'flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-left text-sm outline-none transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:bg-accent';

const ITEM_SELECTOR = 'a[href], button:not([disabled])';
const MOVE_KEYS = new Set(['ArrowDown', 'ArrowUp', 'Home', 'End']);

/**
 * 트리거·패널에 붙일 것들. root 는 트리거와 패널을 함께 감싼 요소(onBlur·onKeyDown 도 거기), 패널은 tabIndex={-1} 로
 * 두어 패널 안 빈자리를 눌러도 포커스가 메뉴 안에 남게 한다(밖으로 나간 것으로 보지 않게).
 */
export const useMenuDisclosure = () => {
  const { key } = useLocation();
  const [openAt, setOpenAt] = useState<string | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const [handle] = useState<OpenMenu>(() => ({
    contains: (node) => rootRef.current?.contains(node) ?? false,
    close: (reason) => {
      // 패널이 그려져 있을 때만 '열려 있던' 것 — 주소 이동으로 이미 닫힌 메뉴가 Esc 에 포커스를 가져가지 않게.
      const wasOpen = panelRef.current !== null;
      setOpenAt(null);
      if (reason === 'escape' && wasOpen) triggerRef.current?.focus();
    },
  }));
  const open = openAt !== null && openAt === key;

  const close = (): void => {
    setOpenAt(null);
    releaseOpenMenu(handle);
  };
  const toggle = (): void => {
    if (open) {
      close();
      return;
    }
    setOpenAt(key);
    registerOpenMenu(handle);
  };
  const onBlur = (e: FocusEvent<HTMLElement>): void => {
    const next = e.relatedTarget;
    if (open && !(next instanceof Node && rootRef.current?.contains(next))) close();
  };
  const onKeyDown = (e: KeyboardEvent<HTMLElement>): void => {
    if (!open || !MOVE_KEYS.has(e.key)) return;
    const items = Array.from(panelRef.current?.querySelectorAll<HTMLElement>(ITEM_SELECTOR) ?? []);
    if (items.length === 0) return;
    e.preventDefault();
    const at = items.indexOf(document.activeElement as HTMLElement);
    const last = items.length - 1;
    const nextIndex =
      e.key === 'Home'
        ? 0
        : e.key === 'End'
          ? last
          : e.key === 'ArrowDown'
            ? at < 0 || at === last
              ? 0
              : at + 1
            : at <= 0
              ? last
              : at - 1;
    items[nextIndex]?.focus();
  };

  return { open, toggle, close, rootRef, triggerRef, panelRef, onBlur, onKeyDown };
};
