import type { MealStorySceneType } from '@repo/api-contract';
import { Img } from 'remotion';
import { prog, useClock } from '../anim';
import { clamp, titleFit, wrapText } from '../layout';
import { COVER } from '../timeline';
import type { ChapterContext } from '../types';
import { Block, PixelGround, PixelHeap, PixelSvg } from './kit';
import { BOARD_COLS, PIXEL, PIXEL_AREA, heapBlocks, heapSpots, pixelFrame } from './pixelLayout';

type CoverScene = Extract<MealStorySceneType, { type: 'cover' }>;

// 표지의 블록 더미 — 다섯 줄짜리 판.
const HEAP = { cell: 74, gap: 10, rows: 5 } as const;
const HEAP_W = BOARD_COLS * HEAP.cell + (BOARD_COLS - 1) * HEAP.gap;
const HEAP_H = HEAP.rows * HEAP.cell + (HEAP.rows - 1) * HEAP.gap;

/**
 * 표지(도트 블록) — 계단 테두리의 글 상자에 머리말·큰 제목·부제, 그 아래 판 하나에 블록이 차례로 떨어져 쌓인다(이 편의 첫 칸
 * 채우기 장면의 항목 색 — 값을 나타내지 않는 꾸밈). 사진이 있으면 판 대신 사진을 놓는다.
 */
export const PixelCover = ({ scene, ctx }: { scene: CoverScene; ctx: ChapterContext }) => {
  const f = useClock();
  const t = titleFit(scene.title, 850, [116, 100, 86]);
  const subLines = scene.subtitle ? wrapText(scene.subtitle, 44, 850) : [];
  const cardH = 36 + 62 + 14 + t.lines.length * t.lineH + (subLines.length ? 20 + subLines.length * 60 : 0) + 44;
  const top = 160;
  const p = prog(f, 0, 12);
  const artTop = top + cardH + 84;
  const artH = clamp(1800 - artTop, 420, 880);
  const art = prog(f, COVER.sub[0] - 10, COVER.sub[0] + 6);
  const heapY = artTop + clamp((1800 - artTop - HEAP_H) / 2, 30, 380);
  return (
    <PixelGround>
      {scene.image ? (
        <div style={{ position: 'absolute', left: 120, top: artTop, width: 840, height: artH, backgroundColor: PIXEL.panel, ...pixelFrame(), opacity: art, transform: `translateY(${((1 - art) * 40).toFixed(1)}px)` }}>
          <Img src={scene.image} style={{ display: 'block', width: '100%', height: '100%', objectFit: 'cover' }} />
        </div>
      ) : (
        <PixelSvg>
          <PixelHeap x={(1080 - HEAP_W) / 2} y={heapY} cell={HEAP.cell} gap={HEAP.gap} rows={HEAP.rows} blocks={heapBlocks(ctx.story, heapSpots(HEAP.rows).length)} f={f} start={COVER.sub[0] - 6} />
        </PixelSvg>
      )}
      <div
        style={{
          position: 'absolute',
          left: PIXEL_AREA.left,
          top,
          width: PIXEL_AREA.width,
          height: cardH,
          boxSizing: 'border-box',
          padding: '36px 46px 0',
          backgroundColor: PIXEL.panel,
          ...pixelFrame(),
          opacity: p,
          transform: `translateY(${((1 - p) * -40).toFixed(1)}px)`,
        }}
      >
        <div style={{ height: 62, display: 'flex', alignItems: 'center', gap: 18, opacity: prog(f, COVER.kicker, COVER.kicker + 10) }}>
          <svg data-deco="" width={44} height={44} viewBox="0 0 44 44">
            <Block x={0} y={0} size={44} color={PIXEL.yellow} />
          </svg>
          <span style={{ fontSize: 46, lineHeight: 1.2, fontWeight: 800, letterSpacing: '-0.02em', color: PIXEL.yellow, whiteSpace: 'nowrap' }}>{scene.kicker}</span>
        </div>
        <div style={{ marginTop: 14, fontSize: t.size, lineHeight: `${t.lineH}px`, fontWeight: 800, letterSpacing: '-0.05em' }}>
          {t.lines.map((l, i) => {
            const q = prog(f, COVER.title + i * 8, COVER.title + 14 + i * 8);
            return (
              <div key={i} style={{ whiteSpace: 'nowrap', opacity: q, transform: `translateY(${((1 - q) * 20).toFixed(1)}px)` }}>
                {l}
              </div>
            );
          })}
        </div>
        {subLines.length ? (
          <div style={{ marginTop: 20, fontSize: 44, lineHeight: '60px', fontWeight: 600, color: PIXEL.soft, opacity: prog(f, COVER.sub[0], COVER.sub[1]) }}>
            {subLines.map((l, i) => (
              <div key={i} style={{ whiteSpace: 'nowrap' }}>
                {l}
              </div>
            ))}
          </div>
        ) : null}
      </div>
    </PixelGround>
  );
};
