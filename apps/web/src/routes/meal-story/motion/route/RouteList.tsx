import type { MealStorySceneType } from '@repo/api-contract';
import { useVideoConfig } from 'remotion';
import { pop, prog, useClock } from '../anim';
import { clamp, clipLines, fitSize, wrapText } from '../layout';
import { TYPE } from '../theme';
import { LIST } from '../timeline';
import type { ChapterContext } from '../types';
import { RouteGround, RouteHeader, RouteNote, RouteStation, RouteSvg } from './kit';
import { ROUTE, ROUTE_AREA, routeHeading, routeNoteLayout } from './routeLayout';

type ListScene = Extract<MealStorySceneType, { type: 'list' }>;

// 정류장(번호 동그라미)의 가운데, 글의 왼쪽 끝과 너비.
const RING_X = 124;
const TEXT_X = 212;
const TEXT_W = ROUTE_AREA.left + ROUTE_AREA.width - TEXT_X;

/**
 * 목록(노선도) — 항목이 한 노선의 정류장이다. 번호 동그라미가 차례로 튀어 들어오고 초록 길이 거기까지 내려오면 제목과 설명이
 * 뜬다. 소품 그림은 쓰지 않는다(평평한 노선도에는 색종이 소품이 어울리지 않는다). 자리 높이는 항목 수로 나누고, 낮으면 설명은
 * 한 줄만(넘치면 말줄임표).
 */
export const RouteList = ({ scene, ctx }: { scene: ListScene; ctx: ChapterContext }) => {
  const f = useClock();
  const { fps } = useVideoConfig();
  const n = scene.items.length;
  const head = routeHeading(scene.title);
  const note = routeNoteLayout(scene.note);
  const areaTop = head.bottom + 56;
  const areaH = (note.h ? note.top - 34 : ROUTE_AREA.bottom) - areaTop;
  const slotH = clamp(areaH / Math.max(1, n), 140, 300);
  // 항목이 적어 자리가 남으면 목록을 조금 내려 가운데 쪽에 둔다.
  const top = areaTop + clamp((areaH - n * slotH) / 2, 0, 150);
  const titleSize = clamp(Math.round(slotH * 0.28), TYPE.body + 4, 60);
  const titleH = Math.round(titleSize * 1.24);
  const textSize = slotH >= 240 ? TYPE.body : slotH >= 200 ? 36 : TYPE.sub;
  const textLineH = Math.round(textSize * 1.38);
  const maxLines = slotH >= titleH + textLineH * 2 + 30 ? 2 : 1;
  const end = LIST.first + n * LIST.beat;
  const ringY = (i: number) => top + i * slotH + slotH / 2;
  // 초록 길 — 지금까지 나온 정류장까지 내려온다(다음 정류장으로 달려가는 동안 이어 자란다).
  const reached = scene.items.reduce((y, _, i) => {
    const s = LIST.first + i * LIST.beat;
    return i === 0 ? ringY(0) : y + (ringY(i) - ringY(i - 1)) * prog(f, s - 26, s);
  }, ringY(0));
  return (
    <RouteGround>
      <RouteHeader ctx={ctx} title={scene.title} />
      <RouteSvg>
        <path d={`M ${RING_X} ${ringY(0).toFixed(1)} V ${ringY(n - 1).toFixed(1)}`} stroke={ROUTE.track} strokeWidth={26} strokeLinecap="round" opacity={prog(f, LIST.first - 20, LIST.first - 6)} />
        {f >= LIST.first ? <path d={`M ${RING_X} ${ringY(0).toFixed(1)} V ${reached.toFixed(1)}`} stroke={ROUTE.green} strokeWidth={26} strokeLinecap="round" /> : null}
        {scene.items.map((_, i) => (
          <RouteStation key={i} x={RING_X} y={ringY(i)} r={40} p={pop(f, LIST.first + i * LIST.beat, fps)} />
        ))}
      </RouteSvg>
      {scene.items.map((item, i) => {
        const s = LIST.first + i * LIST.beat;
        const mark = prog(f, s, s + 10);
        const lines = item.text ? clipLines(wrapText(item.text, textSize, TEXT_W), maxLines) : [];
        const blockH = titleH + lines.length * textLineH;
        const titleP = prog(f, s + 4, s + 18);
        return (
          <div key={i} style={{ opacity: mark > 0 ? 1 : 0 }}>
            <div style={{ position: 'absolute', left: RING_X - 40, top: ringY(i) - 30, width: 80, textAlign: 'center', fontSize: 46, lineHeight: '60px', fontWeight: 800, letterSpacing: '-0.03em', color: ROUTE.ink, opacity: mark }}>{i + 1}</div>
            <div style={{ position: 'absolute', left: TEXT_X, top: ringY(i) - blockH / 2, width: TEXT_W }}>
              <div style={{ height: titleH, fontSize: fitSize(item.title, titleSize, TEXT_W, TYPE.sub), lineHeight: `${titleH}px`, fontWeight: 800, letterSpacing: '-0.04em', whiteSpace: 'nowrap', opacity: titleP, transform: `translateX(${((1 - titleP) * 30).toFixed(1)}px)` }}>
                {item.title}
              </div>
              <div style={{ opacity: prog(f, s + 18, s + 32) }}>
                {lines.map((l, k) => (
                  <div key={k} style={{ fontSize: textSize, lineHeight: `${textLineH}px`, fontWeight: 600, color: ROUTE.gray, whiteSpace: 'nowrap' }}>
                    {l}
                  </div>
                ))}
              </div>
            </div>
          </div>
        );
      })}
      <RouteNote layout={note} p={prog(f, end, end + 18)} />
    </RouteGround>
  );
};
