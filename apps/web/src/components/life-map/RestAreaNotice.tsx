import { TriangleAlert } from 'lucide-react';
import type { RestAreaNoticeType } from '@repo/api-contract';
import { REST_AREA_NOTICE_LABEL, formatRestAreaDate } from '@repo/utils';
import { cn } from '~/lib/utils';
import { kstToday, noticeWhen } from './restAreaView';

// 휴게소 공지(운영 중단·공사) — 목록의 배지와 상세의 상자. 서버가 도로공사 안내 문장을 규칙으로 읽은 것이라 상세에는 원문을 늘 함께
// 보인다. 색만으로 뜻을 전하지 않게 글자로 적는다.

const labelOf = (n: RestAreaNoticeType): string => `${REST_AREA_NOTICE_LABEL[n.kind]}${n.from ? ' 예정' : ''}`;
const strong = (n: RestAreaNoticeType): boolean => n.kind === 'closed' && n.from === null;

export const RestAreaNoticeBadge = ({ notice }: { notice: RestAreaNoticeType }) => (
  <span
    className={cn(
      'rounded px-1.5 py-px text-[11px] font-medium',
      strong(notice) ? 'bg-destructive text-destructive-foreground' : 'border border-destructive/40 text-destructive',
      notice.kind === 'info' && 'border-border text-muted-foreground',
    )}
  >
    {labelOf(notice)}
  </span>
);

export const RestAreaNoticeList = ({ notices }: { notices: readonly RestAreaNoticeType[] }) => {
  if (notices.length === 0) return null;
  const today = kstToday();
  return (
    <ul className="mt-3 space-y-2" aria-label="공지" data-testid="rest-area-notices">
      {notices.map((n) => (
        <li
          key={`${n.registeredAt}|${n.text}`}
          className={cn('rounded-md border px-3 py-2 text-sm', strong(n) ? 'border-destructive/50 bg-destructive/10' : 'bg-muted/40')}
        >
          <p className="flex flex-wrap items-center gap-x-1.5 font-medium">
            <TriangleAlert aria-hidden className={cn('size-4 shrink-0', n.kind === 'info' ? 'text-muted-foreground' : 'text-destructive')} />
            {labelOf(n)}
            {noticeWhen(n) && <span className="font-normal">· {noticeWhen(n)}</span>}
            {n.kind === 'closed' && n.fuelOpen && <span className="font-normal">· 주유소는 이용 가능</span>}
          </p>
          <p className="mt-0.5 break-words text-xs text-muted-foreground">
            도로공사 안내({formatRestAreaDate(n.registeredAt, today)}) “{n.text}”
          </p>
        </li>
      ))}
    </ul>
  );
};
