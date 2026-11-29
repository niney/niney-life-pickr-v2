import type { MealStorySceneType } from '@repo/api-contract';
import { Img, useVideoConfig } from 'remotion';
import { pop, prog, useClock } from '../anim';
import { clamp, titleFit, wrapText } from '../layout';
import { COVER } from '../timeline';
import type { ChapterContext } from '../types';
import { TableGround, TableSvg } from './kit';
import { TABLE, settingKinds } from './tableLayout';
import { TableSetting } from './TableSetting';

type CoverScene = Extract<MealStorySceneType, { type: 'cover' }>;

/**
 * 표지(밥상) — 식탁 위의 큰 흰 카드에 머리말·큰 제목·부제, 그 아래 차려지는 한 상: 이 편의 첫 한 상 장면의 그릇들이 쟁반 위에
 * 차례로 놓이고 수저가 놓인다(실제 상처럼 비슷한 크기 — 값만큼 바뀌는 것은 한 상 장면에서). 사진이 있으면 상 대신 사진을 놓는다.
 */
export const TableCover = ({ scene, ctx }: { scene: CoverScene; ctx: ChapterContext }) => {
  const f = useClock();
  const { fps } = useVideoConfig();
  const t = titleFit(scene.title, 840, [118, 102, 88]);
  const subLines = scene.subtitle ? wrapText(scene.subtitle, 44, 840) : [];
  const cardH = 40 + 66 + 14 + t.lines.length * t.lineH + (subLines.length ? 20 + subLines.length * 60 : 0) + 46;
  const top = 150;
  const p = pop(f, 2, fps, { damping: 16 });
  const artTop = top + cardH + 76;
  const artH = clamp(1800 - artTop, 420, 880);
  const art = prog(f, COVER.sub[0] - 10, COVER.sub[0] + 6);
  return (
    <TableGround>
      {scene.image ? (
        <div style={{ position: 'absolute', left: 120, top: artTop, width: 840, height: artH, boxSizing: 'border-box', padding: 22, backgroundColor: TABLE.card, borderRadius: 48, boxShadow: '0 14px 0 rgba(96,56,8,0.2)', opacity: art, transform: `translateY(${((1 - art) * 50).toFixed(1)}px)` }}>
          <Img src={scene.image} style={{ display: 'block', width: '100%', height: '100%', objectFit: 'cover', borderRadius: 30 }} />
        </div>
      ) : (
        <TableSvg>
          <TableSetting x={60} y={artTop} w={960} h={artH} kinds={settingKinds(ctx.story)} f={f} start={COVER.sub[0] - 10} fps={fps} />
        </TableSvg>
      )}
      <div
        style={{
          position: 'absolute',
          left: 60,
          top,
          width: 960,
          height: cardH,
          boxSizing: 'border-box',
          padding: '40px 56px 0',
          backgroundColor: TABLE.card,
          borderRadius: 52,
          boxShadow: '0 16px 0 rgba(96,56,8,0.2)',
          opacity: Math.min(1, p * 1.5),
          transform: `translateY(${((1 - p) * -60).toFixed(1)}px)`,
        }}
      >
        <div style={{ height: 66, display: 'flex', alignItems: 'center', gap: 16, opacity: prog(f, COVER.kicker, COVER.kicker + 10) }}>
          <svg data-deco="" width={52} height={52} viewBox="-26 -26 52 52">
            <circle r={25} fill={TABLE.ink} />
            <circle r={18} fill={TABLE.bg} />
          </svg>
          <span style={{ fontSize: 46, lineHeight: 1.2, fontWeight: 800, letterSpacing: '-0.02em', color: TABLE.accent, whiteSpace: 'nowrap' }}>{scene.kicker}</span>
        </div>
        <div style={{ marginTop: 14, fontSize: t.size, lineHeight: `${t.lineH}px`, fontWeight: 800, letterSpacing: '-0.05em' }}>
          {t.lines.map((l, i) => {
            const q = prog(f, COVER.title + i * 8, COVER.title + 16 + i * 8);
            return (
              <div key={i} style={{ whiteSpace: 'nowrap', opacity: q, transform: `translateY(${((1 - q) * 24).toFixed(1)}px)` }}>
                {l}
              </div>
            );
          })}
        </div>
        {subLines.length ? (
          <div style={{ marginTop: 20, fontSize: 44, lineHeight: '60px', fontWeight: 600, color: TABLE.gray, opacity: prog(f, COVER.sub[0], COVER.sub[1]) }}>
            {subLines.map((l, i) => (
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
