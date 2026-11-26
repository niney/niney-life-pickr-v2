import type { MealStorySceneType } from '@repo/api-contract';
import { Easing, Img, useVideoConfig } from 'remotion';
import { pop, prog, useClock } from '../anim';
import { clamp, wrapText } from '../layout';
import { COVER } from '../timeline';
import type { ChapterContext } from '../types';
import { RouteBadge, RouteGround, RouteStation, RouteSvg, RouteTrain } from './kit';
import { ROUTE, routeTitle } from './routeLayout';

type CoverScene = Extract<MealStorySceneType, { type: 'cover' }>;

const INOUT = Easing.inOut(Easing.cubic);
// 표지 아래 작은 노선의 양 끝.
const LINE = { x0: 130, x1: 950 } as const;

/**
 * 표지(노선도) — 큰 역명판: 초록 띠의 머리말, 주제 표식, 큰 제목, 아래 줄에는 앞뒤 역처럼 첫 끼니와 마지막 끼니. 그 밑에 부제와
 * 작은 노선 — 이 편의 첫 따라가기 장면을 가로로 줄인 것(정류장 자리 = 쌓인 값, 기준을 지나면 빨강)을 열차가 한 번 달린다.
 * 따라가기가 없는 편이거나 정류장이 너무 붙으면 고르게 놓은 꾸밈 노선. 사진이 있으면 노선 대신 사진을 건다.
 */
export const RouteCover = ({ scene, ctx }: { scene: CoverScene; ctx: ChapterContext }) => {
  const f = useClock();
  const { fps } = useVideoConfig();
  const journey = ctx.story.scenes.find((s): s is Extract<MealStorySceneType, { type: 'journey' }> => s.type === 'journey') ?? null;
  const labels = journey ? journey.stops.map((s) => s.label) : [];
  const t = routeTitle(scene.title, 840, [122, 104, 88]);
  const strip = labels.length >= 2;
  const plateH = 116 + 44 + 120 + 26 + t.lines.length * t.lineH + 40 + (strip ? 108 : 0);
  const top = scene.image ? 130 : 340;
  const p = pop(f, 2, fps, { damping: 16 });
  const subLines = scene.subtitle ? wrapText(scene.subtitle, 46, 880) : [];
  const subTop = top + plateH + 50;
  const subBottom = subTop + subLines.length * 62;

  // 작은 노선 — 쌓인 값을 아는 따라가기가 있으면 그 비율대로, 아니면 셋을 고르게.
  const limit = journey && !journey.limit.figure.my ? journey.limit.figure.value : null;
  const totals = journey ? journey.stops.map((s) => s.total) : [];
  const end = totals[totals.length - 1] ?? null;
  const span = LINE.x1 - LINE.x0;
  const scaled = journey !== null && limit !== null && end !== null && end > 0 && totals.every((v) => v !== null) ? totals.map((v) => LINE.x0 + ((v ?? 0) / end) * span) : null;
  // 정류장 이름이 서로 겹칠 만큼 붙으면(또는 출발과 붙으면) 비율을 버리고 고르게 놓는다.
  const usable = scaled !== null && scaled.every((x, i) => x - (i === 0 ? LINE.x0 : (scaled[i - 1] ?? 0)) >= 150);
  const count = journey ? labels.length : 3;
  const stops: number[] = usable && scaled ? scaled : Array.from({ length: count }, (_, i) => LINE.x0 + ((i + 1) / count) * span);
  const limitX = usable && limit !== null && end !== null && limit < end ? LINE.x0 + (limit / end) * span : null;
  const ry = subBottom + 190;
  const run = prog(f, COVER.sub[0], COVER.end - 14, INOUT);
  const tx = LINE.x0 + run * span;
  const art = prog(f, COVER.sub[0] - 10, COVER.sub[0] + 6);
  const photoTop = subBottom + 60;
  const photoH = clamp(1790 - photoTop, 320, 640);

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
          border: `8px solid ${ROUTE.ink}`,
          borderRadius: 56,
          boxShadow: '0 16px 0 rgba(20,23,26,0.14)',
          overflow: 'hidden',
          opacity: Math.min(1, p * 1.5),
          transform: `translateY(${((1 - p) * -60).toFixed(1)}px)`,
        }}
      >
        <div style={{ height: 108, backgroundColor: ROUTE.green, display: 'flex', alignItems: 'center', padding: '0 40px', color: '#ffffff', fontSize: 48, lineHeight: 1.2, fontWeight: 800, letterSpacing: '-0.02em', whiteSpace: 'nowrap', opacity: prog(f, COVER.kicker, COVER.kicker + 10) }}>
          {scene.kicker}
        </div>
        <div style={{ display: 'flex', justifyContent: 'center', marginTop: 44 }}>
          <RouteBadge topic={ctx.story.topic?.nutrient ?? null} size={120} />
        </div>
        <div style={{ marginTop: 26, textAlign: 'center', fontSize: t.size, lineHeight: `${t.lineH}px`, fontWeight: 800, letterSpacing: '-0.05em' }}>
          {t.lines.map((l, i) => {
            const q = prog(f, COVER.title + i * 8, COVER.title + 16 + i * 8);
            return (
              <div key={i} style={{ whiteSpace: 'nowrap', opacity: q, transform: `translateY(${((1 - q) * 24).toFixed(1)}px)` }}>
                {l}
              </div>
            );
          })}
        </div>
        {strip ? (
          <div style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 100, borderTop: `6px solid ${ROUTE.ink}`, display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0 40px', fontSize: 42, fontWeight: 800, color: ROUTE.gray, whiteSpace: 'nowrap' }}>
            <span>◀ {labels[0]}</span>
            <span style={{ color: ROUTE.ink }}>{labels.slice(1, -1).join(' · ')}</span>
            <span>{labels[labels.length - 1]} ▶</span>
          </div>
        ) : null}
      </div>

      <div style={{ position: 'absolute', left: 100, top: subTop, width: 880, textAlign: 'center', fontSize: 46, lineHeight: '62px', fontWeight: 600, color: ROUTE.gray, opacity: prog(f, COVER.sub[0], COVER.sub[1]) }}>
        {subLines.map((l, i) => (
          <div key={i} style={{ whiteSpace: 'nowrap' }}>
            {l}
          </div>
        ))}
      </div>

      {scene.image ? (
        <div style={{ position: 'absolute', left: 150, top: photoTop, width: 780, height: photoH, boxSizing: 'border-box', border: `8px solid ${ROUTE.ink}`, borderRadius: 44, overflow: 'hidden', boxShadow: '0 14px 0 rgba(20,23,26,0.14)', opacity: art, transform: `translateY(${((1 - art) * 50).toFixed(1)}px)` }}>
          <Img src={scene.image} style={{ display: 'block', width: '100%', height: '100%', objectFit: 'cover' }} />
        </div>
      ) : (
        <>
          <RouteSvg>
            <g opacity={art}>
              <path d={`M ${LINE.x0} ${ry} H ${LINE.x1}`} stroke={ROUTE.track} strokeWidth={30} strokeLinecap="round" />
              {tx > LINE.x0 ? <path d={`M ${LINE.x0} ${ry} H ${(limitX === null ? tx : Math.min(tx, limitX)).toFixed(1)}`} stroke={ROUTE.green} strokeWidth={30} strokeLinecap="round" /> : null}
              {limitX !== null && tx > limitX ? <path d={`M ${limitX.toFixed(1)} ${ry} H ${tx.toFixed(1)}`} stroke={ROUTE.red} strokeWidth={30} strokeLinecap="round" /> : null}
              {limitX !== null ? <path d={`M ${limitX.toFixed(1)} ${ry - 66} V ${ry + 66}`} stroke={ROUTE.red} strokeWidth={5} strokeDasharray="6 14" strokeLinecap="round" /> : null}
              <circle cx={LINE.x0} cy={ry} r={20} fill="#ffffff" stroke={ROUTE.ink} strokeWidth={8} />
              {stops.map((x, i) => (
                <RouteStation key={i} x={x} y={ry} r={28} p={1} />
              ))}
              <RouteTrain x={tx} y={ry} angle={-90} />
            </g>
          </RouteSvg>
          {limitX !== null && journey ? (
            <div style={{ position: 'absolute', left: limitX - 200, top: ry - 126, width: 400, textAlign: 'center', fontSize: 38, lineHeight: '48px', fontWeight: 800, color: ROUTE.red, whiteSpace: 'nowrap', opacity: art }}>{journey.limit.label}</div>
          ) : null}
          {journey
            ? stops.map((x, i) => (
                <div key={i} style={{ position: 'absolute', left: x - 110, top: ry + 54, width: 220, textAlign: 'center', fontSize: 44, lineHeight: '56px', fontWeight: 800, whiteSpace: 'nowrap', opacity: art }}>
                  {labels[i]}
                </div>
              ))
            : null}
        </>
      )}
    </RouteGround>
  );
};
