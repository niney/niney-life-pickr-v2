import type { MealStorySceneType } from '@repo/api-contract';
import { useVideoConfig } from 'remotion';
import { pop, prog, useClock } from '../anim';
import { clamp, clipLines, fitSize, wrapText } from '../layout';
import { TYPE } from '../theme';
import { LIST } from '../timeline';
import type { ChapterContext } from '../types';
import { Block, PixelGround, PixelHeader, PixelNote, PixelSvg } from './kit';
import { PIXEL, PIXEL_AREA, blockColor, pixelHeading, pixelNoteLayout } from './pixelLayout';

type ListScene = Extract<MealStorySceneType, { type: 'list' }>;

// 번호 블록의 왼쪽 끝, 글의 왼쪽 끝과 너비.
const BLOCK_X = PIXEL_AREA.left;
const TEXT_X = 208;
const TEXT_W = PIXEL_AREA.left + PIXEL_AREA.width - TEXT_X;

/**
 * 목록(도트 블록) — 항목마다 번호가 적힌 블록 하나가 위에서 떨어져 놓이고 제목과 설명이 뜬다. 소품 그림은 쓰지 않는다.
 * 자리 높이는 항목 수로 나누고, 낮으면 설명은 한 줄만(넘치면 말줄임표).
 */
export const PixelList = ({ scene, ctx }: { scene: ListScene; ctx: ChapterContext }) => {
  const f = useClock();
  const { fps } = useVideoConfig();
  const n = scene.items.length;
  const head = pixelHeading(scene.title);
  const note = pixelNoteLayout(scene.note);
  const areaTop = head.bottom + 64;
  const areaH = (note.h ? note.top - 34 : PIXEL_AREA.bottom) - areaTop;
  const slotH = clamp(areaH / Math.max(1, n), 140, 300);
  // 항목이 적어 자리가 남으면 목록을 조금 내려 가운데 쪽에 둔다.
  const top = areaTop + clamp((areaH - n * slotH) / 2, 0, 150);
  const titleSize = clamp(Math.round(slotH * 0.28), TYPE.body + 4, 60);
  const titleH = Math.round(titleSize * 1.24);
  const textSize = slotH >= 240 ? TYPE.body : slotH >= 200 ? 36 : TYPE.sub;
  const textLineH = Math.round(textSize * 1.38);
  const maxLines = slotH >= titleH + textLineH * 2 + 30 ? 2 : 1;
  const size = clamp(Math.round(slotH * 0.5), 84, 108);
  const end = LIST.first + n * LIST.beat;
  const midY = (i: number) => top + i * slotH + slotH / 2;
  return (
    <PixelGround>
      <PixelHeader ctx={ctx} title={scene.title} />
      <PixelSvg>
        {scene.items.map((_, i) => {
          const e = pop(f, LIST.first + i * LIST.beat, fps, { damping: 15 });
          return e > 0 ? <Block key={i} x={BLOCK_X} y={midY(i) - size / 2 - (1 - e) * 90} size={size} color={blockColor(i)} opacity={Math.min(1, e * 2.5)} /> : null;
        })}
      </PixelSvg>
      {scene.items.map((item, i) => {
        const s = LIST.first + i * LIST.beat;
        const mark = prog(f, s + 4, s + 12);
        const lines = item.text ? clipLines(wrapText(item.text, textSize, TEXT_W), maxLines) : [];
        const blockH = titleH + lines.length * textLineH;
        const titleP = prog(f, s + 4, s + 18);
        return (
          <div key={i} style={{ opacity: f >= s ? 1 : 0 }}>
            <div style={{ position: 'absolute', left: BLOCK_X, top: midY(i) - 32, width: size, textAlign: 'center', fontSize: 50, lineHeight: '64px', fontWeight: 800, color: PIXEL.panel, opacity: mark }}>{i + 1}</div>
            <div style={{ position: 'absolute', left: TEXT_X, top: midY(i) - blockH / 2, width: TEXT_W }}>
              <div style={{ height: titleH, fontSize: fitSize(item.title, titleSize, TEXT_W, TYPE.sub), lineHeight: `${titleH}px`, fontWeight: 800, letterSpacing: '-0.04em', whiteSpace: 'nowrap', opacity: titleP, transform: `translateX(${((1 - titleP) * 30).toFixed(1)}px)` }}>
                {item.title}
              </div>
              <div style={{ opacity: prog(f, s + 18, s + 32) }}>
                {lines.map((l, k) => (
                  <div key={k} style={{ fontSize: textSize, lineHeight: `${textLineH}px`, fontWeight: 600, color: PIXEL.soft, whiteSpace: 'nowrap' }}>
                    {l}
                  </div>
                ))}
              </div>
            </div>
          </div>
        );
      })}
      <PixelNote layout={note} p={prog(f, end, end + 18)} />
    </PixelGround>
  );
};
