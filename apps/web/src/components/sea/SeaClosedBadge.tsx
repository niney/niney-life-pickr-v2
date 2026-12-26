import { cn } from '~/lib/utils';

// '폐장' 배지 — 해수욕장 운영 기간이 아닌 칸(opnStatus '폐장'). 목록 행·상세 선택 칸이 같이 쓴다. 지수 색과 섞이지
// 않게 테두리만 있는 회색(지수가 있어도 나란히 단다).
export const SeaClosedBadge = ({ className }: { className?: string }) => (
  <span
    className={cn('inline-flex shrink-0 items-center rounded-full border px-1.5 py-px text-[10px] font-medium leading-4 text-muted-foreground', className)}
  >
    폐장
  </span>
);
