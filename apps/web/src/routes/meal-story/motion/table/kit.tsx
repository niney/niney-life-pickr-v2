import type { ReactNode } from 'react';
import type { MealStoryDishKindType } from '@repo/api-contract';
import { AbsoluteFill } from 'remotion';
import { prog, rand, useClock } from '../anim';
import { FONT } from '../theme';
import type { ChapterContext } from '../types';
import { DISH_COLOR, TABLE, TABLE_AREA, TABLE_HEAD, TABLE_NOTE, tableHeading, type TableNoteLayout } from './tableLayout';

// 밥상 그림체(2026-11-29) — 원고가 look: "table" 을 고른 편의 영상. 겨자색 식탁보 위의 짙은 나무 쟁반과 흰 그릇을 위에서 내려다본다:
// 그릇의 넓이가 곧 그 그릇의 값이다(한 상의 몫을 나누는 편). 선이 없는 평평한 면과 앱 글꼴 하나로 그린다 — 종이 오리기(paper/)·
// 칠판(chalk/)·노선도(route/)와 장면 시각표(timeline.ts)는 같이 쓰고 그림만 다르다. 표지·큰 숫자·한 상·목록·마무리 다섯 장면(index.tsx).
// 색·자리 계산은 tableLayout.ts(컴포넌트 없는 파일). 글·면은 모두 프레임에서 계산한다.

export const TableSvg = ({ children }: { children: ReactNode }) => (
  <svg width={1080} height={1920} viewBox="0 0 1080 1920" style={{ position: 'absolute', inset: 0, overflow: 'visible' }}>
    {children}
  </svg>
);

/** 바탕 한 장 — 겨자색 식탁보에 옅은 빗금 결. */
export const TableGround = ({ children }: { children?: ReactNode }) => (
  <AbsoluteFill data-look="table" style={{ backgroundColor: TABLE.bg, fontFamily: FONT, color: TABLE.ink, overflow: 'hidden' }}>
    <TableSvg>
      {Array.from({ length: 26 }, (_, i) => (
        <path key={i} d={`M ${-960 + i * 120} 1920 L ${960 + i * 120} 0`} stroke={TABLE.weave} strokeWidth={5} />
      ))}
    </TableSvg>
    {children}
  </AbsoluteFill>
);

/** 장면 머리 — 식탁 위에 놓인 흰 카드: 머리말(작은 그릇 표식과 함께) 아래 제목이 줄마다 떠오른다. */
export const TableHeader = ({ ctx, title }: { ctx: ChapterContext; title: string }) => {
  const f = useClock();
  const h = tableHeading(title);
  const p = prog(f, 0, 12);
  return (
    <div
      style={{
        position: 'absolute',
        left: TABLE_AREA.left,
        top: TABLE_AREA.top,
        width: TABLE_AREA.width,
        height: h.h,
        boxSizing: 'border-box',
        padding: `${TABLE_HEAD.padTop}px 44px 0`,
        backgroundColor: TABLE.card,
        borderRadius: 36,
        boxShadow: '0 12px 0 rgba(96,56,8,0.2)',
        opacity: p,
        transform: `translateY(${((1 - p) * -24).toFixed(1)}px)`,
      }}
    >
      <div style={{ height: TABLE_HEAD.kicker, display: 'flex', alignItems: 'center', gap: 14 }}>
        <svg data-deco="" width={44} height={44} viewBox="-22 -22 44 44">
          <circle r={21} fill={TABLE.ink} />
          <circle r={15} fill={TABLE.bg} />
        </svg>
        <span style={{ fontSize: 38, lineHeight: 1.2, fontWeight: 800, letterSpacing: '-0.02em', color: TABLE.accent, whiteSpace: 'nowrap' }}>{ctx.kicker}</span>
      </div>
      <div style={{ fontSize: h.size, lineHeight: `${h.lineH}px`, fontWeight: 800, letterSpacing: '-0.045em' }}>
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

export const TableNote = ({ layout, p }: { layout: TableNoteLayout; p: number }) =>
  layout.h > 0 ? (
    <div style={{ position: 'absolute', left: 60, top: layout.top, width: 960, textAlign: 'center', fontSize: TABLE_NOTE.size, lineHeight: `${TABLE_NOTE.lineH}px`, fontWeight: 600, color: TABLE.soft, opacity: Math.min(1, Math.max(0, p)) }}>
      {layout.lines.map((l, i) => (
        <div key={i} style={{ whiteSpace: 'nowrap' }}>
          {l}
        </div>
      ))}
    </div>
  ) : null;

/** 쟁반(상) — 짙은 나무, 가장자리 턱(svg 안에서 쓴다). */
export const Tray = ({ x, y, w, h }: { x: number; y: number; w: number; h: number }) => (
  <g>
    <rect x={x} y={y + 16} width={w} height={h} rx={72} fill="rgba(74,40,6,0.28)" />
    <rect x={x} y={y} width={w} height={h} rx={72} fill={TABLE.trayRim} />
    <rect x={x + 14} y={y + 14} width={w - 28} height={h - 28} rx={60} fill={TABLE.tray} />
  </g>
);

/** 그릇 안에 흩어 놓는 자리(가운데 0, 담긴 것의 반지름 c 안쪽) — 같은 씨앗이면 늘 같은 자리. */
const scatter = (n: number, seed: number, c: number, reach = 0.76): { x: number; y: number; a: number }[] =>
  Array.from({ length: n }, (_, i) => {
    const angle = rand(seed + i * 3.7) * Math.PI * 2;
    const dist = Math.sqrt(rand(seed + i * 5.3 + 1)) * c * reach;
    return { x: Math.cos(angle) * dist, y: Math.sin(angle) * dist, a: rand(seed + i * 7.1 + 2) * 180 };
  });

/** 그릇에 담긴 것(위에서 본 모습) — 무리마다 색과 무늬. c = 담긴 것의 반지름. */
const DishFill = ({ kind, c, seed }: { kind: MealStoryDishKindType; c: number; seed: number }) => {
  switch (kind) {
    case 'rice':
      return (
        <>
          {scatter(18, seed, c).map((s, i) => (
            <rect key={i} x={s.x - c * 0.09} y={s.y - c * 0.035} width={c * 0.18} height={c * 0.07} rx={c * 0.035} fill="#e3d9c0" transform={`rotate(${s.a.toFixed(0)} ${s.x.toFixed(1)} ${s.y.toFixed(1)})`} />
          ))}
        </>
      );
    case 'soup':
      return (
        <>
          <circle r={c * 0.62} fill="rgba(255,255,255,0.22)" />
          {scatter(5, seed, c, 0.6).map((s, i) => (
            <circle key={i} cx={s.x} cy={s.y} r={c * 0.075} fill="#5d9c4f" />
          ))}
        </>
      );
    case 'stew':
      return (
        <>
          {scatter(4, seed, c, 0.56).map((s, i) => (
            <rect key={i} x={s.x - c * 0.16} y={s.y - c * 0.16} width={c * 0.32} height={c * 0.32} rx={c * 0.05} fill="#f7efdc" transform={`rotate(${s.a.toFixed(0)} ${s.x.toFixed(1)} ${s.y.toFixed(1)})`} />
          ))}
          {scatter(6, seed + 40, c).map((s, i) => (
            <circle key={i} cx={s.x} cy={s.y} r={c * 0.06} fill={i % 2 ? '#5d9c4f' : '#8f2716'} />
          ))}
        </>
      );
    case 'kimchi':
      return (
        <>
          {scatter(7, seed, c, 0.6).map((s, i) => (
            <rect key={i} x={s.x - c * 0.26} y={s.y - c * 0.07} width={c * 0.52} height={c * 0.14} rx={c * 0.07} fill={i % 3 === 0 ? '#a92c1b' : '#ee8a6c'} transform={`rotate(${s.a.toFixed(0)} ${s.x.toFixed(1)} ${s.y.toFixed(1)})`} />
          ))}
        </>
      );
    case 'greens':
      return (
        <>
          {scatter(10, seed, c, 0.62).map((s, i) => (
            <rect key={i} x={s.x - c * 0.28} y={s.y - c * 0.04} width={c * 0.56} height={c * 0.08} rx={c * 0.04} fill={i % 2 ? '#2f6b36' : '#86c783'} transform={`rotate(${s.a.toFixed(0)} ${s.x.toFixed(1)} ${s.y.toFixed(1)})`} />
          ))}
        </>
      );
    case 'egg':
      return (
        <>
          <circle r={c * 0.66} fill="#f9e08c" />
          {scatter(8, seed, c, 0.62).map((s, i) => (
            <circle key={i} cx={s.x} cy={s.y} r={c * 0.05} fill={i % 3 === 0 ? '#e0792e' : '#5d9c4f'} />
          ))}
        </>
      );
    case 'meat':
      return (
        <>
          {scatter(7, seed, c, 0.6).map((s, i) => (
            <ellipse key={i} cx={s.x} cy={s.y} rx={c * 0.24} ry={c * 0.13} fill={i % 2 ? '#6f3a22' : '#a35c36'} transform={`rotate(${s.a.toFixed(0)} ${s.x.toFixed(1)} ${s.y.toFixed(1)})`} />
          ))}
          {scatter(9, seed + 40, c).map((s, i) => (
            <circle key={i} cx={s.x} cy={s.y} r={c * 0.035} fill="#f1dfb2" />
          ))}
        </>
      );
    case 'fish':
      return (
        <g transform="rotate(-18)">
          <ellipse rx={c * 0.62} ry={c * 0.26} fill="#51657c" />
          <path d={`M ${c * 0.5} 0 L ${c * 0.86} ${-c * 0.24} L ${c * 0.86} ${c * 0.24} Z`} fill="#51657c" />
          {[-0.3, -0.05, 0.2].map((t) => (
            <path key={t} d={`M ${c * t} ${-c * 0.18} L ${c * (t + 0.1)} ${c * 0.18}`} stroke="#2d3b4b" strokeWidth={c * 0.05} strokeLinecap="round" />
          ))}
          <circle cx={-c * 0.42} cy={-c * 0.04} r={c * 0.04} fill="#fffdf8" />
        </g>
      );
    case 'tofu':
      return (
        <>
          {scatter(4, seed, c, 0.5).map((s, i) => (
            <rect key={i} x={s.x - c * 0.2} y={s.y - c * 0.2} width={c * 0.4} height={c * 0.4} rx={c * 0.05} fill="#fffaf0" stroke="#d9cdb0" strokeWidth={c * 0.03} transform={`rotate(${s.a.toFixed(0)} ${s.x.toFixed(1)} ${s.y.toFixed(1)})`} />
          ))}
          {scatter(6, seed + 40, c, 0.6).map((s, i) => (
            <circle key={i} cx={s.x} cy={s.y} r={c * 0.045} fill={i % 2 ? '#5d9c4f' : '#b5371f'} />
          ))}
        </>
      );
    case 'side':
      return (
        <>
          {scatter(11, seed, c, 0.62).map((s, i) => (
            <rect key={i} x={s.x - c * 0.2} y={s.y - c * 0.055} width={c * 0.4} height={c * 0.11} rx={c * 0.04} fill={i % 3 === 0 ? '#b58a4f' : '#f4dfb0'} transform={`rotate(${s.a.toFixed(0)} ${s.x.toFixed(1)} ${s.y.toFixed(1)})`} />
          ))}
        </>
      );
  }
};

/**
 * 그릇 하나(위에서 본 모습, svg 안에서 쓴다) — 그림자, 흰 사기 그릇, 담긴 것. 생선은 접시에 놓인다(담긴 것의 바탕이 접시색).
 * highlight 면 그릇 둘레에 강조 띠(새로 올린 그릇).
 */
export const Dish = ({ x, y, r, kind, highlight = false, seed = 1, opacity = 1 }: { x: number; y: number; r: number; kind: MealStoryDishKindType | null; highlight?: boolean; seed?: number; opacity?: number }) => {
  const c = r * 0.8;
  return (
    <g transform={`translate(${x.toFixed(1)} ${y.toFixed(1)})`} opacity={opacity}>
      <circle cy={Math.max(5, r * 0.07)} r={r} fill="rgba(0,0,0,0.3)" />
      {highlight ? <circle r={r + 11} fill="none" stroke={TABLE.accent} strokeWidth={10} /> : null}
      <circle r={r} fill={TABLE.ceramic} />
      <circle r={r * 0.92} fill="none" stroke="rgba(42,29,18,0.09)" strokeWidth={Math.max(2, r * 0.025)} />
      <circle r={c} fill={kind === 'fish' ? '#f3efe4' : DISH_COLOR[kind ?? 'none']} />
      {kind ? <DishFill kind={kind} c={c} seed={seed} /> : null}
    </g>
  );
};

/** 수저 한 벌(위에서 본 모습, svg 안에서 쓴다) — 숟가락과 젓가락. (x, y) 가 위 끝 가운데, h 가 길이. */
export const Cutlery = ({ x, y, h, opacity = 1 }: { x: number; y: number; h: number; opacity?: number }) => (
  <g transform={`translate(${x.toFixed(1)} ${y.toFixed(1)})`} opacity={opacity}>
    <g transform="translate(0 8)" fill="rgba(74,40,6,0.26)">
      <ellipse cx={-30} cy={h * 0.14} rx={22} ry={h * 0.14} />
      <rect x={-36} y={h * 0.24} width={12} height={h * 0.76} rx={6} />
      <rect x={8} y={0} width={10} height={h} rx={5} />
      <rect x={32} y={0} width={10} height={h} rx={5} />
    </g>
    <ellipse cx={-30} cy={h * 0.14} rx={22} ry={h * 0.14} fill="#d9dde2" />
    <rect x={-36} y={h * 0.24} width={12} height={h * 0.76} rx={6} fill="#d9dde2" />
    <rect x={8} y={0} width={10} height={h} rx={5} fill="#d9dde2" />
    <rect x={32} y={0} width={10} height={h} rx={5} fill="#d9dde2" />
  </g>
);
