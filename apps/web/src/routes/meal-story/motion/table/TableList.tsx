import type { MealStorySceneType } from '@repo/api-contract';
import { useVideoConfig } from 'remotion';
import { pop, prog, useClock } from '../anim';
import { clamp, clipLines, fitSize, wrapText } from '../layout';
import { TYPE } from '../theme';
import { LIST } from '../timeline';
import type { ChapterContext } from '../types';
import { TableGround, TableHeader, TableNote, TableSvg } from './kit';
import { TABLE, TABLE_AREA, tableHeading, tableNoteLayout } from './tableLayout';

type ListScene = Extract<MealStorySceneType, { type: 'list' }>;

// 번호 접시의 가운데, 글의 왼쪽 끝과 너비.
const PLATE_X = 128;
const TEXT_X = 228;
const TEXT_W = TABLE_AREA.left + TABLE_AREA.width - TEXT_X;

/**
 * 목록(밥상) — 항목마다 작은 접시 하나가 식탁에 놓이고(접시 안에 번호) 제목과 설명이 뜬다. 소품 그림은 쓰지 않는다.
 * 자리 높이는 항목 수로 나누고, 낮으면 설명은 한 줄만(넘치면 말줄임표).
 */
export const TableList = ({ scene, ctx }: { scene: ListScene; ctx: ChapterContext }) => {
  const f = useClock();
  const { fps } = useVideoConfig();
  const n = scene.items.length;
  const head = tableHeading(scene.title);
  const note = tableNoteLayout(scene.note);
  const areaTop = head.bottom + 56;
  const areaH = (note.h ? note.top - 34 : TABLE_AREA.bottom) - areaTop;
  const slotH = clamp(areaH / Math.max(1, n), 140, 300);
  // 항목이 적어 자리가 남으면 목록을 조금 내려 가운데 쪽에 둔다.
  const top = areaTop + clamp((areaH - n * slotH) / 2, 0, 150);
  const titleSize = clamp(Math.round(slotH * 0.28), TYPE.body + 4, 60);
  const titleH = Math.round(titleSize * 1.24);
  const textSize = slotH >= 240 ? TYPE.body : slotH >= 200 ? 36 : TYPE.sub;
  const textLineH = Math.round(textSize * 1.38);
  const maxLines = slotH >= titleH + textLineH * 2 + 30 ? 2 : 1;
  const plateR = clamp(Math.round(slotH * 0.3), 44, 64);
  const end = LIST.first + n * LIST.beat;
  const plateY = (i: number) => top + i * slotH + slotH / 2;
  return (
    <TableGround>
      <TableHeader ctx={ctx} title={scene.title} />
      <TableSvg>
        {scene.items.map((_, i) => {
          const e = pop(f, LIST.first + i * LIST.beat, fps);
          return e > 0 ? (
            <g key={i} transform={`translate(${PLATE_X} ${plateY(i).toFixed(1)}) scale(${(0.5 + 0.5 * e).toFixed(3)})`} opacity={Math.min(1, e * 2)}>
              <circle cy={5} r={plateR} fill="rgba(74,40,6,0.3)" />
              <circle r={plateR} fill={TABLE.ceramic} />
              <circle r={plateR * 0.74} fill={TABLE.ink} />
            </g>
          ) : null;
        })}
      </TableSvg>
      {scene.items.map((item, i) => {
        const s = LIST.first + i * LIST.beat;
        const mark = prog(f, s, s + 10);
        const lines = item.text ? clipLines(wrapText(item.text, textSize, TEXT_W), maxLines) : [];
        const blockH = titleH + lines.length * textLineH;
        const titleP = prog(f, s + 4, s + 18);
        return (
          <div key={i} style={{ opacity: mark > 0 ? 1 : 0 }}>
            <div style={{ position: 'absolute', left: PLATE_X - 50, top: plateY(i) - 30, width: 100, textAlign: 'center', fontSize: 44, lineHeight: '60px', fontWeight: 800, color: '#ffffff', opacity: mark }}>{i + 1}</div>
            <div style={{ position: 'absolute', left: TEXT_X, top: plateY(i) - blockH / 2, width: TEXT_W }}>
              <div style={{ height: titleH, fontSize: fitSize(item.title, titleSize, TEXT_W, TYPE.sub), lineHeight: `${titleH}px`, fontWeight: 800, letterSpacing: '-0.04em', whiteSpace: 'nowrap', opacity: titleP, transform: `translateX(${((1 - titleP) * 30).toFixed(1)}px)` }}>
                {item.title}
              </div>
              <div style={{ opacity: prog(f, s + 18, s + 32) }}>
                {lines.map((l, k) => (
                  <div key={k} style={{ fontSize: textSize, lineHeight: `${textLineH}px`, fontWeight: 600, color: TABLE.soft, whiteSpace: 'nowrap' }}>
                    {l}
                  </div>
                ))}
              </div>
            </div>
          </div>
        );
      })}
      <TableNote layout={note} p={prog(f, end, end + 18)} />
    </TableGround>
  );
};
