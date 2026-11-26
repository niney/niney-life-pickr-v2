import type { ReactNode } from 'react';
import { AbsoluteFill } from 'remotion';
import { prog, useClock } from '../anim';
import { FONT, amountDecimals } from '../theme';
import type { ChapterContext } from '../types';
import { ROUTE, ROUTE_AREA, ROUTE_HEAD, ROUTE_NOTE, routeHeading, routeMark, type RouteNoteLayout } from './routeLayout';

// 노선도 그림체(2026-11-26) — 원고가 look: "route" 를 고른 편의 영상. 밝은 모눈 바탕 위의 역명판(초록 띠에 머리말)과 노선:
// 끼니가 정류장이고 열차가 달린 거리가 곧 쌓인 값이다. 손글씨·종이 질감 없이 앱 글꼴 하나로 평평하게 그린다 — 종이 오리기
// (paper/)·칠판(chalk/)과 장면 시각표(timeline.ts)는 같이 쓰고 그림만 다르다. 표지·큰 숫자·따라가기·목록·마무리 다섯 장면(index.tsx).
// 색·자리 계산은 routeLayout.ts(컴포넌트 없는 파일). 글·선은 모두 프레임에서 계산한다.

export const RouteSvg = ({ children }: { children: ReactNode }) => (
  <svg width={1080} height={1920} viewBox="0 0 1080 1920" style={{ position: 'absolute', inset: 0, overflow: 'visible' }}>
    {children}
  </svg>
);

/** 바탕 한 장 — 밝은 종이색에 옅은 모눈(노선도의 격자). */
export const RouteGround = ({ children }: { children?: ReactNode }) => (
  <AbsoluteFill data-look="route" style={{ backgroundColor: ROUTE.bg, fontFamily: FONT, color: ROUTE.ink, overflow: 'hidden' }}>
    <RouteSvg>
      {Array.from({ length: 8 }, (_, i) => (
        <path key={`v${i}`} d={`M ${60 + i * 137} 0 V 1920`} stroke={ROUTE.grid} strokeWidth={3} />
      ))}
      {Array.from({ length: 14 }, (_, i) => (
        <path key={`h${i}`} d={`M 0 ${70 + i * 137} H 1080`} stroke={ROUTE.grid} strokeWidth={3} />
      ))}
    </RouteSvg>
    {children}
  </AbsoluteFill>
);

/** 주제 표식 — 역 번호처럼 동그라미 안에 짧은 이름(Na). 초록 띠 위에서는 흰 바탕(inverse). */
export const RouteBadge = ({ topic, size, inverse = false }: { topic: string | null; size: number; inverse?: boolean }) => {
  const mark = routeMark(topic);
  // 한글 두 자는 영문 두 자보다 넓다.
  const scale = /[가-힣]/.test(mark) ? (mark.length > 1 ? 0.36 : 0.5) : mark.length > 1 ? 0.44 : 0.56;
  return (
    <div
      data-deco=""
      style={{
        width: size,
        height: size,
        flex: 'none',
        borderRadius: '50%',
        backgroundColor: inverse ? '#ffffff' : ROUTE.green,
        color: inverse ? ROUTE.green : '#ffffff',
        boxShadow: inverse ? 'none' : `0 0 0 ${Math.max(4, Math.round(size * 0.06))}px ${ROUTE.ink}`,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        fontSize: Math.round(size * scale),
        lineHeight: 1,
        fontWeight: 800,
        letterSpacing: '-0.04em',
      }}
    >
      {mark}
    </div>
  );
};

/** 장면 머리 — 역명판: 초록 띠(표식 + 머리말) 아래 제목이 줄마다 떠오른다. */
export const RouteHeader = ({ ctx, title }: { ctx: ChapterContext; title: string }) => {
  const f = useClock();
  const h = routeHeading(title);
  const p = prog(f, 0, 12);
  return (
    <div
      style={{
        position: 'absolute',
        left: ROUTE_AREA.left,
        top: ROUTE_AREA.top,
        width: ROUTE_AREA.width,
        height: h.h,
        boxSizing: 'border-box',
        backgroundColor: ROUTE.card,
        border: `6px solid ${ROUTE.ink}`,
        borderRadius: 40,
        boxShadow: '0 10px 0 rgba(20,23,26,0.14)',
        overflow: 'hidden',
        opacity: p,
        transform: `translateY(${((1 - p) * -24).toFixed(1)}px)`,
      }}
    >
      <div style={{ height: ROUTE_HEAD.band - 6, backgroundColor: ROUTE.green, display: 'flex', alignItems: 'center', gap: 20, padding: '0 30px' }}>
        <RouteBadge topic={ctx.story.topic?.nutrient ?? null} size={62} inverse />
        <span style={{ color: '#ffffff', fontSize: 40, lineHeight: 1.2, fontWeight: 800, letterSpacing: '-0.02em', whiteSpace: 'nowrap' }}>{ctx.kicker}</span>
      </div>
      <div style={{ padding: `${ROUTE_HEAD.padTop - 6}px 40px 0`, fontSize: h.size, lineHeight: `${h.lineH}px`, fontWeight: 800, letterSpacing: '-0.045em' }}>
        {h.lines.map((l, i) => {
          const q = prog(f, 6 + i * 8, 20 + i * 8);
          return (
            <div key={i} style={{ whiteSpace: 'nowrap', opacity: q, transform: `translateY(${((1 - q) * 18).toFixed(1)}px)` }}>
              {l}
            </div>
          );
        })}
      </div>
    </div>
  );
};

export const RouteNote = ({ layout, p }: { layout: RouteNoteLayout; p: number }) =>
  layout.h > 0 ? (
    <div style={{ position: 'absolute', left: 60, top: layout.top, width: 960, textAlign: 'center', fontSize: ROUTE_NOTE.size, lineHeight: `${ROUTE_NOTE.lineH}px`, fontWeight: 600, color: ROUTE.gray, opacity: Math.min(1, Math.max(0, p)) }}>
      {layout.lines.map((l, i) => (
        <div key={i} style={{ whiteSpace: 'nowrap' }}>
          {l}
        </div>
      ))}
    </div>
  ) : null;

/** 숫자 — 0 에서 끝 값까지 세어 오른다(끝에서는 서버가 준 값 그대로). 단위는 작게. */
export const RouteNumber = ({ value, progress, unit, size, color = ROUTE.ink, unitEm = 0.5 }: { value: number; progress: number; unit: string; size: number; color?: string; unitEm?: number }) => {
  const decimals = amountDecimals(value, unit);
  const scale = 10 ** decimals;
  const shown = progress >= 1 ? value : Math.floor(value * Math.max(0, progress) * scale) / scale;
  return (
    <span style={{ fontSize: size, lineHeight: 1, fontWeight: 800, letterSpacing: '-0.04em', fontVariantNumeric: 'tabular-nums', color, whiteSpace: 'nowrap' }}>
      {shown.toLocaleString('ko-KR', { minimumFractionDigits: decimals, maximumFractionDigits: decimals })}
      <span style={{ fontSize: `${unitEm}em`, fontWeight: 700, letterSpacing: 0, marginLeft: '0.06em' }}>{unit}</span>
    </span>
  );
};

/** 열차(위에서 본 모습) — 앞쪽이 아래(달리는 쪽). angle 로 길의 방향에 맞춘다(svg 안에서 쓴다). */
export const RouteTrain = ({ x, y, angle = 0, scale = 1 }: { x: number; y: number; angle?: number; scale?: number }) => (
  <g transform={`translate(${x.toFixed(1)} ${y.toFixed(1)}) rotate(${angle}) scale(${scale})`}>
    <rect x={-33} y={-58} width={66} height={112} rx={26} fill="#ffffff" />
    <rect x={-28} y={-53} width={56} height={102} rx={22} fill={ROUTE.ink} />
    <rect x={-17} y={-40} width={34} height={26} rx={8} fill="#ffffff" />
    <rect x={-17} y={-6} width={34} height={22} rx={7} fill="#ffffff" opacity={0.9} />
    <circle cx={-11} cy={34} r={6} fill={ROUTE.amber} />
    <circle cx={11} cy={34} r={6} fill={ROUTE.amber} />
  </g>
);

/** 정류장 동그라미(svg 안에서 쓴다) — p 로 튀어 들어온다. */
export const RouteStation = ({ x, y, r, p, faint = false }: { x: number; y: number; r: number; p: number; faint?: boolean }) => (
  <g transform={`translate(${x.toFixed(1)} ${y.toFixed(1)}) scale(${(0.62 + 0.38 * p).toFixed(3)})`} opacity={faint ? 0.45 : 0.35 + 0.65 * Math.min(1, Math.max(0, p))}>
    <circle r={r} fill="#ffffff" stroke={ROUTE.ink} strokeWidth={Math.round(r * 0.3)} strokeDasharray={faint ? '10 9' : undefined} />
  </g>
);
