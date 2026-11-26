import type { MealStorySceneType } from '@repo/api-contract';
import { Easing, useVideoConfig } from 'remotion';
import { pop, prog, useClock } from '../anim';
import { wrapText } from '../layout';
import { OUTRO } from '../timeline';
import type { ChapterContext } from '../types';
import { RouteBadge, RouteGround, RouteStation, RouteSvg, RouteTrain } from './kit';
import { ROUTE, routeTitle } from './routeLayout';

type OutroScene = Extract<MealStorySceneType, { type: 'outro' }>;

const OUT = Easing.out(Easing.cubic);
// 노선 그림이 끝나는 자리 — 그 아래는 웹이 진짜 단추(기록·통계·공유)를 얹는 곳이라 비워 둔다.
const ART_BOTTOM = 1234;

/** 마무리(노선도) — 역명판에 큰 제목과 글, 그 아래 열차가 종점에 들어와 선다. 아래쪽은 단추 자리로 비운다. */
export const RouteOutro = ({ scene, ctx }: { scene: OutroScene; ctx: ChapterContext }) => {
  const f = useClock();
  const { fps } = useVideoConfig();
  const t = routeTitle(scene.title, 840, [104, 90, 78]);
  const textLines = scene.text ? wrapText(scene.text, 44, 840) : [];
  const top = 210;
  const plateH = 96 + 46 + t.lines.length * t.lineH + (textLines.length ? 26 + textLines.length * 60 : 0) + 50;
  const p = pop(f, OUTRO.fill[0] + 2, fps, { damping: 16 });
  const ry = top + plateH + 150;
  const run = prog(f, OUTRO.ring, OUTRO.ring + 56, OUT);
  const tx = 150 + run * (900 - 150);
  const art = prog(f, OUTRO.ring - 8, OUTRO.ring + 6);
  return (
    <RouteGround>
      <div
        style={{
          position: 'absolute',
          left: 60,
          top,
          width: 960,
          height: plateH,
          boxSizing: 'border-box',
          backgroundColor: ROUTE.card,
          border: `7px solid ${ROUTE.ink}`,
          borderRadius: 50,
          boxShadow: '0 14px 0 rgba(20,23,26,0.14)',
          overflow: 'hidden',
          opacity: Math.min(1, p * 1.5),
          transform: `translateY(${((1 - p) * -50).toFixed(1)}px)`,
        }}
      >
        <div style={{ height: 96, backgroundColor: ROUTE.green, display: 'flex', alignItems: 'center', gap: 20, padding: '0 34px' }}>
          <RouteBadge topic={ctx.story.topic?.nutrient ?? null} size={64} inverse />
          <span style={{ color: '#ffffff', fontSize: 42, lineHeight: 1.2, fontWeight: 800, letterSpacing: '-0.02em', whiteSpace: 'nowrap' }}>{ctx.kicker}</span>
        </div>
        <div style={{ marginTop: 40, padding: '0 50px', fontSize: t.size, lineHeight: `${t.lineH}px`, fontWeight: 800, letterSpacing: '-0.05em' }}>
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
          <div style={{ marginTop: 26, padding: '0 50px', fontSize: 44, lineHeight: '60px', fontWeight: 600, color: ROUTE.gray, opacity: prog(f, OUTRO.text[0], OUTRO.text[1]) }}>
            {textLines.map((l, i) => (
              <div key={i} style={{ whiteSpace: 'nowrap' }}>
                {l}
              </div>
            ))}
          </div>
        ) : null}
      </div>
      {/* 글이 길어 자리가 모자라면 노선은 그리지 않는다(단추 자리를 침범하지 않게). */}
      {ry + 90 <= ART_BOTTOM ? (
        <RouteSvg>
          <g opacity={art}>
            <path d={`M 120 ${ry} H 960`} stroke={ROUTE.track} strokeWidth={30} strokeLinecap="round" />
            {tx > 120 ? <path d={`M 120 ${ry} H ${tx.toFixed(1)}`} stroke={ROUTE.green} strokeWidth={30} strokeLinecap="round" /> : null}
            {[330, 560].map((x) => (
              <RouteStation key={x} x={x} y={ry} r={22} p={1} />
            ))}
            <RouteStation x={900} y={ry} r={34} p={0.4 + 0.6 * pop(f, OUTRO.ring + 50, fps)} />
            <RouteTrain x={tx} y={ry} angle={-90} />
          </g>
        </RouteSvg>
      ) : null}
    </RouteGround>
  );
};
