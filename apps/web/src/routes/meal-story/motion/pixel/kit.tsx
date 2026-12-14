import type { ReactNode } from 'react';
import { AbsoluteFill } from 'remotion';
import { prog, useClock } from '../anim';
import { FONT } from '../theme';
import type { ChapterContext } from '../types';
import { BOARD_COLS, FALL, PIXEL, PIXEL_AREA, PIXEL_HEAD, PIXEL_NOTE, blockColor, heapSpots, pixelFrame, pixelHeading, type PixelNoteLayout } from './pixelLayout';

// 도트 블록 그림체(2026-11-30) — 원고가 look: "pixel" 을 고른 편의 영상. 짙은 남보라 모눈 바탕에 네모 블록이 떨어져 판의 칸을
// 채운다: 블록 하나가 한 칸이고, 판을 넘으면 블록이 판 위로 쌓이며 빨간 테를 두른다. 둥근 모서리 없이 네모와 계단 모양 테두리,
// 앱 글꼴 하나로 그린다 — 종이 오리기·칠판·노선도·밥상과 장면 시각표(timeline.ts)는 같이 쓰고 그림만 다르다.
// 표지·큰 숫자·칸 채우기·목록·마무리 다섯 장면(index.tsx). 색·자리 계산은 pixelLayout.ts(컴포넌트 없는 파일).

export const PixelSvg = ({ children }: { children: ReactNode }) => (
  <svg width={1080} height={1920} viewBox="0 0 1080 1920" style={{ position: 'absolute', inset: 0, overflow: 'visible' }}>
    {children}
  </svg>
);

/** 바탕 한 장 — 짙은 남보라에 옅은 모눈(정적인 CSS 무늬 — 프레임마다 그리지 않는다). */
export const PixelGround = ({ children }: { children?: ReactNode }) => (
  <AbsoluteFill
    data-look="pixel"
    style={{
      backgroundColor: PIXEL.bg,
      backgroundImage: `linear-gradient(${PIXEL.grid} 4px, transparent 4px), linear-gradient(90deg, ${PIXEL.grid} 4px, transparent 4px)`,
      backgroundSize: '60px 60px',
      fontFamily: FONT,
      color: PIXEL.ink,
      overflow: 'hidden',
    }}
  >
    {children}
  </AbsoluteFill>
);

/** 계단 모양 테두리의 상자(svg 안에서 쓴다) — (x, y, w, h) 가 안쪽 바탕, 그 밖으로 t 만큼 띠. */
export const PixelBox = ({ x, y, w, h, color = PIXEL.frame, fill = PIXEL.panel, t = 8, opacity = 1 }: { x: number; y: number; w: number; h: number; color?: string; fill?: string; t?: number; opacity?: number }) => (
  <g opacity={opacity}>
    <rect x={x} y={y} width={w} height={h} fill={fill} />
    <rect x={x} y={y - t} width={w} height={t} fill={color} />
    <rect x={x} y={y + h} width={w} height={t} fill={color} />
    <rect x={x - t} y={y} width={t} height={h} fill={color} />
    <rect x={x + w} y={y} width={t} height={h} fill={color} />
  </g>
);

/** 장면 머리 — 계단 테두리의 글 상자: 머리말(노란 블록 표식과 함께) 아래 제목이 줄마다 나타난다. */
export const PixelHeader = ({ ctx, title }: { ctx: ChapterContext; title: string }) => {
  const f = useClock();
  const h = pixelHeading(title);
  const p = prog(f, 0, 10);
  return (
    <div
      style={{
        position: 'absolute',
        left: PIXEL_AREA.left,
        top: PIXEL_AREA.top,
        width: PIXEL_AREA.width,
        height: h.h,
        boxSizing: 'border-box',
        padding: `${PIXEL_HEAD.padTop}px 34px 0`,
        backgroundColor: PIXEL.panel,
        ...pixelFrame(),
        opacity: p,
      }}
    >
      <div style={{ height: PIXEL_HEAD.kicker, display: 'flex', alignItems: 'center', gap: 16 }}>
        <svg data-deco="" width={36} height={36} viewBox="0 0 36 36">
          <Block x={0} y={0} size={36} color={PIXEL.yellow} />
        </svg>
        <span style={{ fontSize: 38, lineHeight: 1.2, fontWeight: 800, letterSpacing: '-0.02em', color: PIXEL.yellow, whiteSpace: 'nowrap' }}>{ctx.kicker}</span>
      </div>
      <div style={{ fontSize: h.size, lineHeight: `${h.lineH}px`, fontWeight: 800, letterSpacing: '-0.045em' }}>
        {h.lines.map((l, i) => (
          <div key={i} style={{ whiteSpace: 'nowrap', opacity: f >= 6 + i * 6 ? 1 : 0 }}>
            {l}
          </div>
        ))}
      </div>
    </div>
  );
};

export const PixelNote = ({ layout, p }: { layout: PixelNoteLayout; p: number }) =>
  layout.h > 0 ? (
    <div style={{ position: 'absolute', left: 60, top: layout.top, width: 960, textAlign: 'center', fontSize: PIXEL_NOTE.size, lineHeight: `${PIXEL_NOTE.lineH}px`, fontWeight: 600, color: PIXEL.soft, opacity: Math.min(1, Math.max(0, p)) }}>
      {layout.lines.map((l, i) => (
        <div key={i} style={{ whiteSpace: 'nowrap' }}>
          {l}
        </div>
      ))}
    </div>
  ) : null;

/** 블록 하나(svg 안에서 쓴다) — 위·왼쪽은 밝게, 아래·오른쪽은 어둡게 한 네모. over = 판을 넘친 블록(빨간 테). */
export const Block = ({ x, y, size, color, opacity = 1, over = false }: { x: number; y: number; size: number; color: string; opacity?: number; over?: boolean }) => {
  const edge = Math.max(3, Math.round(size * 0.15));
  const ring = Math.max(3, Math.round(size * 0.1));
  return (
    <g transform={`translate(${x.toFixed(1)} ${y.toFixed(1)})`} opacity={opacity}>
      <rect width={size} height={size} fill={color} />
      <rect width={size} height={edge} fill="rgba(255,255,255,0.4)" />
      <rect width={edge} height={size} fill="rgba(255,255,255,0.22)" />
      <rect y={size - edge} width={size} height={edge} fill="rgba(0,0,0,0.24)" />
      <rect x={size - edge} width={edge} height={size} fill="rgba(0,0,0,0.14)" />
      {over ? <rect x={ring / 2} y={ring / 2} width={size - ring} height={size - ring} fill="none" stroke={PIXEL.red} strokeWidth={ring} /> : null}
    </g>
  );
};

/** 판의 빈 칸들(svg 안에서 쓴다) — (x, y) 가 왼쪽 위, 한 줄에 열 칸씩 rows 줄. shown 을 주면 앞에서부터(아래 줄 왼쪽부터) 그만큼만. */
export const EmptyCells = ({ x, y, cell, gap, rows, shown }: { x: number; y: number; cell: number; gap: number; rows: number; shown?: number }) => (
  <g>
    {Array.from({ length: rows * BOARD_COLS }, (_, n) => {
      if (shown !== undefined && n >= shown) return null;
      const col = n % BOARD_COLS;
      const row = Math.floor(n / BOARD_COLS);
      return <rect key={n} x={x + col * (cell + gap)} y={y + (rows - 1 - row) * (cell + gap)} width={cell} height={cell} fill={PIXEL.empty} />;
    })}
  </g>
);

/**
 * 블록 더미(svg 안에서 쓴다) — 계단 테두리의 판(rows 줄) 안에 블록이 들쭉날쭉 쌓인다. (x, y) 가 판 안쪽의 왼쪽 위.
 * blocks = 블록마다의 항목(색) — heapBlocks. f·start 를 주면 start 부터 블록이 차례로 떨어진다(안 주면 다 쌓인 모습).
 * 표지·마무리·그림 표지의 그림(값을 나타내지 않는 꾸밈).
 */
export const PixelHeap = ({ x, y, cell, gap, rows, blocks, f, start }: { x: number; y: number; cell: number; gap: number; rows: number; blocks: readonly number[]; f?: number; start?: number }) => {
  const pad = gap + 6;
  const w = BOARD_COLS * cell + (BOARD_COLS - 1) * gap;
  const h = rows * cell + (rows - 1) * gap;
  const spots = heapSpots(rows);
  const box = f === undefined || start === undefined ? 1 : prog(f, start - 8, start + 2);
  return (
    <g>
      <PixelBox x={x - pad} y={y - pad} w={w + pad * 2} h={h + pad * 2} opacity={box} />
      <g opacity={box}>
        <EmptyCells x={x} y={y} cell={cell} gap={gap} rows={rows} />
      </g>
      {spots.map((s, n) => {
        const p = f === undefined || start === undefined ? 1 : prog(f, start + n * 1.5, start + n * 1.5 + 10, FALL);
        return p > 0 ? <Block key={n} x={x + s.col * (cell + gap)} y={y + (rows - 1 - s.row) * (cell + gap) - (1 - p) * 380} size={cell} color={blockColor(blocks[n] ?? 0)} opacity={Math.min(1, p * 4)} /> : null;
      })}
    </g>
  );
};
