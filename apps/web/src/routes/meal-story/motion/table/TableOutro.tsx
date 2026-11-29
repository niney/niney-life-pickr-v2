import type { MealStorySceneType } from '@repo/api-contract';
import { useVideoConfig } from 'remotion';
import { pop, prog, useClock } from '../anim';
import { titleFit, wrapText } from '../layout';
import { OUTRO } from '../timeline';
import type { ChapterContext } from '../types';
import { TableGround, TableSvg } from './kit';
import { TABLE, settingKinds } from './tableLayout';
import { TableSetting } from './TableSetting';

type OutroScene = Extract<MealStorySceneType, { type: 'outro' }>;

// 상차림 그림이 끝나는 자리 — 그 아래는 웹이 진짜 단추(기록·통계·공유)를 얹는 곳이라 비워 둔다.
const ART_BOTTOM = 1234;

/** 마무리(밥상) — 흰 카드에 큰 제목과 글, 그 아래 한 상이 다시 차려진다. 아래쪽은 단추 자리로 비운다. */
export const TableOutro = ({ scene, ctx }: { scene: OutroScene; ctx: ChapterContext }) => {
  const f = useClock();
  const { fps } = useVideoConfig();
  const t = titleFit(scene.title, 840, [104, 90, 78]);
  const textLines = scene.text ? wrapText(scene.text, 44, 840) : [];
  const top = 190;
  const cardH = 36 + 62 + 12 + t.lines.length * t.lineH + (textLines.length ? 22 + textLines.length * 60 : 0) + 44;
  const p = pop(f, OUTRO.fill[0] + 2, fps, { damping: 16 });
  const artTop = top + cardH + 60;
  const artH = ART_BOTTOM - artTop;
  return (
    <TableGround>
      {/* 글이 길어 자리가 모자라면 상은 차리지 않는다(단추 자리를 침범하지 않게). */}
      {artH >= 300 ? (
        <TableSvg>
          <TableSetting x={150} y={artTop} w={780} h={Math.min(artH, 440)} kinds={settingKinds(ctx.story)} f={f} start={OUTRO.ring - 8} fps={fps} />
        </TableSvg>
      ) : null}
      <div
        style={{
          position: 'absolute',
          left: 60,
          top,
          width: 960,
          height: cardH,
          boxSizing: 'border-box',
          padding: '36px 56px 0',
          backgroundColor: TABLE.card,
          borderRadius: 50,
          boxShadow: '0 14px 0 rgba(96,56,8,0.2)',
          opacity: Math.min(1, p * 1.5),
          transform: `translateY(${((1 - p) * -50).toFixed(1)}px)`,
        }}
      >
        <div style={{ height: 62, display: 'flex', alignItems: 'center', gap: 14 }}>
          <svg data-deco="" width={46} height={46} viewBox="-23 -23 46 46">
            <circle r={22} fill={TABLE.ink} />
            <circle r={16} fill={TABLE.bg} />
          </svg>
          <span style={{ fontSize: 42, lineHeight: 1.2, fontWeight: 800, letterSpacing: '-0.02em', color: TABLE.accent, whiteSpace: 'nowrap' }}>{ctx.kicker}</span>
        </div>
        <div style={{ marginTop: 12, fontSize: t.size, lineHeight: `${t.lineH}px`, fontWeight: 800, letterSpacing: '-0.05em' }}>
          {t.lines.map((l, i) => {
            const q = prog(f, OUTRO.title + i * 8, OUTRO.title + 16 + i * 8);
            return (
              <div key={i} style={{ whiteSpace: 'nowrap', opacity: q, transform: `translateY(${((1 - q) * 22).toFixed(1)}px)` }}>
                {l}
              </div>
            );
          })}
        </div>
        {textLines.length ? (
          <div style={{ marginTop: 22, fontSize: 44, lineHeight: '60px', fontWeight: 600, color: TABLE.gray, opacity: prog(f, OUTRO.text[0], OUTRO.text[1]) }}>
            {textLines.map((l, i) => (
              <div key={i} style={{ whiteSpace: 'nowrap' }}>
                {l}
              </div>
            ))}
          </div>
        ) : null}
      </div>
    </TableGround>
  );
};
