import { useId } from 'react';
import { Link } from 'react-router-dom';
import { cn } from '~/lib/utils';
import { FUN_CARDS } from './funCards';

// 홈 '재미·운세' 카드 줄(2026-12-27) — 예전 홈의 큰 안내 카드 셋(타로·사주(C)·사주(G))을 같은 배경·세리프 제목의 작은 카드로
// 한 줄에(카드 내용은 funCards). 휴대폰은 가로로 밀어 보고, sm 부터 세 칸. 제목 세리프 글꼴은 HomePage 가 받는다(loadSerifFont).

export const HomeFunCards = ({ className }: { className?: string }) => {
  const titleId = useId();
  return (
    <section aria-labelledby={titleId} className={className}>
      <h2 id={titleId} className="mb-2 px-0.5 text-xs font-medium text-muted-foreground">
        재미·운세
      </h2>
      {/* 휴대폰: 화면 끝까지 밀리는 가로 줄(-mx-4 로 본문 여백 밖까지) — sm 부터 세 칸 격자. */}
      <ul className="-mx-4 flex snap-x snap-mandatory scroll-px-4 gap-3 overflow-x-auto px-4 pb-2 sm:mx-0 sm:grid sm:grid-cols-3 sm:overflow-visible sm:px-0 sm:pb-0">
        {FUN_CARDS.map((card) => (
          <li key={card.to} className="w-60 shrink-0 snap-start sm:w-auto">
            <Link
              to={card.to}
              className={cn(
                'flex h-full flex-col gap-1.5 rounded-2xl border p-4 shadow-md transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background',
                card.surface,
              )}
            >
              <span className="flex items-center gap-2">
                <span aria-hidden className={cn('text-2xl leading-none', card.accentTone)}>
                  {card.mark}
                </span>
                <span className={cn('font-serif-kr text-base font-bold', card.titleTone)}>{card.title}</span>
                <span aria-hidden className={cn('ml-auto', card.accentTone)}>
                  →
                </span>
              </span>
              <span className={cn('text-xs leading-relaxed', card.textTone)}>
                <span className="font-semibold">{card.tagline}</span> — {card.detail}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
};
