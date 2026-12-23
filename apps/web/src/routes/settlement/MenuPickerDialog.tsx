import { Fragment, useEffect, useMemo, useState } from 'react';
import { Loader2, Search, X } from 'lucide-react';
import {
  SETTLEMENT_MENU_BOARD_NOTE,
  SETTLEMENT_MENU_BOARD_TITLE,
  searchSettlementMenus,
  settlementMenuSub,
  type SettlementMenuOption,
} from '@repo/shared';
import { Button } from '~/components/ui/button';
import { Input } from '~/components/ui/input';

interface Props {
  open: boolean;
  menus: SettlementMenuOption[];
  // 메뉴를 아직 받아오는 중 — 호출처가 모달을 연 뒤에야 조회를 시작하므로, 그동안
  // 빈 목록을 "등록된 메뉴가 없습니다" 로 읽히지 않게 로딩으로 구분한다.
  loading?: boolean;
  onPick(menu: SettlementMenuOption): void;
  onClose(): void;
}

// 식당의 등록 메뉴와 메뉴판 사진에서 찾은 메뉴 중에서 검색해 항목을 추가하는 모달. 외부
// UI 라이브러리에 Dialog 가 없어 가벼운 fixed overlay 로 구현.
export const MenuPickerDialog = ({ open, menus, loading = false, onPick, onClose }: Props) => {
  const [q, setQ] = useState('');

  useEffect(() => {
    if (!open) setQ('');
  }, [open]);

  // ESC 닫기.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const filtered = useMemo(() => searchSettlementMenus(menus, q), [menus, q]);
  // 사진 메뉴는 등록 메뉴 뒤에 이어진다 — 첫 줄 앞에 어디서 온 것인지 밝힌다.
  const firstFromPhoto = filtered.find((m) => m.menuBoard)?.key;

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="메뉴에서 추가"
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 sm:items-center"
      onClick={onClose}
    >
      <div
        className="flex max-h-[80vh] w-full max-w-md flex-col gap-3 rounded-t-lg bg-background p-4 shadow-lg sm:rounded-lg"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <h3 className="text-base font-semibold">메뉴에서 추가</h3>
          <Button type="button" variant="ghost" size="icon" onClick={onClose} aria-label="닫기">
            <X className="size-4" />
          </Button>
        </div>

        <div className="relative">
          <Search className="absolute left-2 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="메뉴 검색"
            className="pl-8"
            autoFocus
          />
        </div>

        <div className="-mx-1 flex-1 overflow-y-auto">
          {loading ? (
            <div className="flex items-center justify-center p-6 text-sm text-muted-foreground">
              <Loader2 className="mr-2 size-4 animate-spin" /> 메뉴 불러오는 중…
            </div>
          ) : filtered.length === 0 ? (
            <div className="p-6 text-center text-sm text-muted-foreground">
              {menus.length === 0
                ? '등록된 메뉴가 없습니다.'
                : '검색 결과가 없습니다.'}
            </div>
          ) : (
            <ul className="divide-y">
              {filtered.map((m) => {
                const sub = settlementMenuSub(m);
                return (
                  <Fragment key={m.key}>
                    {m.key === firstFromPhoto && (
                      <li className="bg-muted px-2 py-2 text-xs leading-relaxed text-muted-foreground">
                        <strong className="text-foreground">{SETTLEMENT_MENU_BOARD_TITLE}</strong>{' '}
                        {SETTLEMENT_MENU_BOARD_NOTE}
                      </li>
                    )}
                    <li>
                      <button
                        type="button"
                        className="flex w-full items-center justify-between gap-3 rounded px-2 py-2.5 text-left text-sm hover:bg-accent"
                        onClick={() => onPick(m)}
                      >
                        <span className="min-w-0">
                          <span className="block truncate">{m.name}</span>
                          {sub && (
                            <span className="block truncate text-xs text-muted-foreground">{sub}</span>
                          )}
                        </span>
                        {m.priceLabel && (
                          <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
                            {m.priceLabel}
                          </span>
                        )}
                      </button>
                    </li>
                  </Fragment>
                );
              })}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
};
