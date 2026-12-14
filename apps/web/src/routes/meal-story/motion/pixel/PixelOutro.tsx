import type { MealStorySceneType } from '@repo/api-contract';
import { prog, useClock } from '../anim';
import { titleFit, wrapText } from '../layout';
import { OUTRO } from '../timeline';
import type { ChapterContext } from '../types';
import { Block, PixelGround, PixelHeap, PixelSvg } from './kit';
import { BOARD_COLS, PIXEL, PIXEL_AREA, heapBlocks, heapSpots, pixelFrame } from './pixelLayout';

type OutroScene = Extract<MealStorySceneType, { type: 'outro' }>;

// 블록 더미가 끝나는 자리 — 그 아래는 웹이 진짜 단추(기록·통계·공유)를 얹는 곳이라 비워 둔다.
const ART_BOTTOM = 1234;
// 마무리의 블록 더미 — 세 줄짜리 판.
const HEAP = { cell: 60, gap: 8, rows: 3 } as const;
const HEAP_W = BOARD_COLS * HEAP.cell + (BOARD_COLS - 1) * HEAP.gap;
const HEAP_H = HEAP.rows * HEAP.cell + (HEAP.rows - 1) * HEAP.gap;
// 판의 테두리까지(안쪽 여백 + 띠).
const HEAP_EDGE = HEAP.gap + 6 + 8;

/** 마무리(도트 블록) — 글 상자에 큰 제목과 글, 그 아래 작은 판에 블록이 다시 쌓인다. 아래쪽은 단추 자리로 비운다. */
export const PixelOutro = ({ scene, ctx }: { scene: OutroScene; ctx: ChapterContext }) => {
  const f = useClock();
  const t = titleFit(scene.title, 850, [100, 88, 76]);
  const textLines = scene.text ? wrapText(scene.text, 44, 850) : [];
  const top = 190;
  const cardH = 34 + 58 + 12 + t.lines.length * t.lineH + (textLines.length ? 22 + textLines.length * 60 : 0) + 42;
  const p = prog(f, OUTRO.fill[0], OUTRO.fill[1]);
  const artTop = top + cardH + 8 + 56;
  const room = ART_BOTTOM - artTop;
  const need = HEAP_H + HEAP_EDGE * 2;
  return (
    <PixelGround>
      {/* 글이 길어 자리가 모자라면 판은 그리지 않는다(단추 자리를 침범하지 않게). */}
      {room >= need ? (
        <PixelSvg>
          <PixelHeap x={(1080 - HEAP_W) / 2} y={artTop + HEAP_EDGE + Math.min(60, (room - need) / 2)} cell={HEAP.cell} gap={HEAP.gap} rows={HEAP.rows} blocks={heapBlocks(ctx.story, heapSpots(HEAP.rows).length)} f={f} start={OUTRO.ring - 4} />
        </PixelSvg>
      ) : null}
      <div
        style={{
          position: 'absolute',
          left: PIXEL_AREA.left,
          top,
          width: PIXEL_AREA.width,
          height: cardH,
          boxSizing: 'border-box',
          padding: '34px 46px 0',
          backgroundColor: PIXEL.panel,
          ...pixelFrame(),
          opacity: p,
          transform: `translateY(${((1 - p) * -36).toFixed(1)}px)`,
        }}
      >
        <div style={{ height: 58, display: 'flex', alignItems: 'center', gap: 16 }}>
          <svg data-deco="" width={40} height={40} viewBox="0 0 40 40">
            <Block x={0} y={0} size={40} color={PIXEL.yellow} />
          </svg>
          <span style={{ fontSize: 42, lineHeight: 1.2, fontWeight: 800, letterSpacing: '-0.02em', color: PIXEL.yellow, whiteSpace: 'nowrap' }}>{ctx.kicker}</span>
        </div>
        <div style={{ marginTop: 12, fontSize: t.size, lineHeight: `${t.lineH}px`, fontWeight: 800, letterSpacing: '-0.05em' }}>
          {t.lines.map((l, i) => {
            const q = prog(f, OUTRO.title + i * 8, OUTRO.title + 14 + i * 8);
            return (
              <div key={i} style={{ whiteSpace: 'nowrap', opacity: q, transform: `translateY(${((1 - q) * 20).toFixed(1)}px)` }}>
                {l}
              </div>
            );
          })}
        </div>
        {textLines.length ? (
          <div style={{ marginTop: 22, fontSize: 44, lineHeight: '60px', fontWeight: 600, color: PIXEL.soft, opacity: prog(f, OUTRO.text[0], OUTRO.text[1]) }}>
            {textLines.map((l, i) => (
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
