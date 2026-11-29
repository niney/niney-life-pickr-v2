import { useMemo } from 'react';
import type { MealStorySceneType } from '@repo/api-contract';
import { Easing, useVideoConfig } from 'remotion';
import { lerp, pop, prog, useClock } from '../anim';
import { fitSize, spreadTopText } from '../layout';
// 세어 오르는 숫자는 그림체와 무관한 글이라 노선도의 것을 같이 쓴다(색만 넘긴다).
import { RouteNumber } from '../route/kit';
import { TYPE } from '../theme';
import { SPREAD, spreadTiming } from '../timeline';
import type { ChapterContext } from '../types';
import { Dish, TableGround, TableHeader, TableNote, TableSvg, Tray } from './kit';
import { DISH_COLOR, DISH_DARK, SPREAD_MAP, TABLE, dishAmount, spreadLayout, spreadScale, tagOffset } from './tableLayout';

type SpreadScene = Extract<MealStorySceneType, { type: 'spread' }>;

const INOUT = Easing.inOut(Easing.cubic);
const { tagSize, tagH } = SPREAD_MAP;
const BAND = { x: 60, w: 960, h: 52 } as const;

/**
 * 한 상(밥상) — 쟁반 위에 그릇이 차례로 놓인다(실제 상처럼 비슷한 크기). 잠깐 뒤 그릇이 값만큼 커지고 작아진다 — 그릇의 넓이가
 * 곧 그 그릇의 몫이다. 값 이름표가 붙고, 아래에 합계와 몫 띠(그릇 차례대로 한 줄을 나눈 것), 한 줄 말('가장 큰 몫은 …' — 서버가
 * 준 몫을 옮긴 것, spreadTopText). 견줄 상이 있으면 그 합계가 옆에 뜬다. 그릇 크기의 잣대는 이 편의 한 상 장면들이 같이 쓴다.
 */
export const TableSpread = ({ scene, ctx }: { scene: SpreadScene; ctx: ChapterContext }) => {
  const f = useClock();
  const { fps } = useVideoConfig();
  // 자리 계산은 장면이 바뀔 때만(프레임마다 다시 놓지 않는다). 잣대는 이 편의 한 상 장면들이 같이 쓴다 — 편에 없는 장면이면 그 장면만으로.
  const L = useMemo(() => spreadLayout(scene, spreadScale(ctx.story.scenes.includes(scene) ? ctx.story : { scenes: [scene] }, scene.unit)), [scene, ctx.story]);
  const n = scene.dishes.length;
  const t = spreadTiming(n, scene.versus !== null);
  const morph = prog(f, t.morphAt, t.morphAt + SPREAD.morph, INOUT);
  const valueIn = prog(f, t.morphAt + SPREAD.morph * 0.5, t.morphAt + SPREAD.morph);
  const top = spreadTopText(scene);
  const sayP = prog(f, t.sayAt, t.sayAt + 12);
  const versusP = t.versusAt === null ? 0 : pop(f, t.versusAt, fps, { damping: 14 });
  const tray = prog(f, 6, 20);
  const spots = scene.dishes.map((_, i) => {
    const a = L.even[i];
    const b = L.sized[i];
    return { x: L.origin.x + lerp(a?.x ?? 0, b?.x ?? 0, morph), y: L.origin.y + lerp(a?.y ?? 0, b?.y ?? 0, morph), r: lerp(a?.r ?? 0, b?.r ?? 0, morph) };
  });
  const enters = scene.dishes.map((_, i) => pop(f, t.enter(i), fps, { damping: 13 }));
  // 몫 띠 — 값의 비율대로(반올림한 몫이 아니라 값으로 나눠 띠가 꼭 찬다).
  const sum = scene.total === null ? 0 : scene.dishes.reduce((s, d) => s + (d.figure.value ?? 0), 0);
  return (
    <TableGround>
      <TableHeader ctx={ctx} title={scene.title} />
      {/* 어떤 상인지 — 지어낸 예시임을 밝히는 이름표 */}
      <div style={{ position: 'absolute', left: 0, top: L.basisTop, width: 1080, display: 'flex', justifyContent: 'center', opacity: prog(f, 10, 22) }}>
        <span style={{ padding: '6px 28px 10px', borderRadius: 999, backgroundColor: TABLE.ink, color: '#ffffff', fontSize: 36, lineHeight: 1.25, fontWeight: 700, whiteSpace: 'nowrap' }}>{scene.basis}</span>
      </div>

      <TableSvg>
        <g opacity={tray} transform={`translate(0 ${((1 - tray) * 40).toFixed(1)})`}>
          <Tray x={L.tray.x} y={L.tray.y} w={L.tray.w} h={L.tray.h} />
        </g>
        {scene.dishes.map((d, i) => {
          const e = enters[i] ?? 0;
          const s = spots[i]!;
          return e > 0 ? <Dish key={i} x={s.x} y={s.y} r={s.r * (0.55 + 0.45 * e)} kind={d.kind} highlight={d.highlight} seed={(i + 1) * 11} opacity={Math.min(1, e * 2)} /> : null;
        })}
      </TableSvg>
      <div style={{ position: 'absolute', left: L.tray.x, top: L.tray.y + 20, width: L.tray.w, textAlign: 'center', fontSize: TYPE.foot, lineHeight: '38px', fontWeight: 600, color: 'rgba(255,255,255,0.8)', opacity: morph }}>그릇이 클수록 많이 들어 있어요</div>

      {/* 이름표(그릇 아래 끝)와 값 이름표(그릇 위 끝 — 그릇이 값만큼 바뀐 뒤) */}
      {scene.dishes.map((d, i) => {
        const e = Math.min(1, (enters[i] ?? 0) * 1.6);
        const s = spots[i]!;
        return (
          <div key={i} style={{ opacity: e }}>
            <div style={{ position: 'absolute', left: s.x - (L.nameW[i] ?? 0) / 2, top: s.y + tagOffset(s.r) - tagH / 2, width: L.nameW[i], height: tagH, borderRadius: tagH / 2, backgroundColor: d.highlight ? TABLE.accent : TABLE.ink, color: '#ffffff', fontSize: tagSize, lineHeight: `${tagH - 4}px`, fontWeight: 800, letterSpacing: '-0.02em', textAlign: 'center', whiteSpace: 'nowrap' }}>
              {d.label}
            </div>
            <div
              style={{
                position: 'absolute',
                left: s.x - (L.valueW[i] ?? 0) / 2,
                top: s.y - tagOffset(s.r) - tagH / 2,
                width: L.valueW[i],
                height: tagH,
                borderRadius: tagH / 2,
                backgroundColor: TABLE.card,
                boxShadow: '0 4px 0 rgba(0,0,0,0.22)',
                color: d.figure.value === null ? TABLE.gray : TABLE.accent,
                fontSize: tagSize,
                lineHeight: `${tagH - 4}px`,
                fontWeight: 800,
                letterSpacing: '-0.02em',
                fontVariantNumeric: 'tabular-nums',
                textAlign: 'center',
                whiteSpace: 'nowrap',
                opacity: valueIn,
                transform: `scale(${(0.7 + 0.3 * valueIn).toFixed(3)})`,
              }}
            >
              {dishAmount(d.figure.value, d.figure.unit)}
            </div>
          </div>
        );
      })}

      {/* 합계 · 견줄 상 */}
      <div style={{ position: 'absolute', left: 60, top: L.blockTop, width: 960, height: 128, display: 'flex', alignItems: 'baseline', gap: 22, opacity: prog(f, t.morphAt, t.morphAt + 12) }}>
        <span style={{ fontSize: 38, fontWeight: 700, color: TABLE.soft, whiteSpace: 'nowrap' }}>한 상 모두</span>
        {scene.total === null ? (
          <span style={{ fontSize: 60, lineHeight: '128px', fontWeight: 800, color: TABLE.soft, whiteSpace: 'nowrap' }}>값 없음</span>
        ) : (
          <span style={{ lineHeight: '128px' }}>
            <RouteNumber value={scene.total} progress={morph} unit={scene.unit} size={116} color={TABLE.ink} unitEm={0.46} />
          </span>
        )}
        {scene.versus ? (
          <span style={{ marginLeft: 'auto', alignSelf: 'center', padding: '10px 26px 14px', borderRadius: 24, backgroundColor: 'rgba(255,255,255,0.62)', fontSize: 38, fontWeight: 800, color: TABLE.gray, whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums', opacity: Math.min(1, versusP * 1.6), transform: `translateX(${((1 - versusP) * 30).toFixed(1)}px)` }}>
            {scene.versus.label} {dishAmount(scene.versus.total, scene.unit)}
          </span>
        ) : null}
      </div>
      {/* 몫 띠 — 그릇 차례대로 한 줄을 나눈다 */}
      {sum > 0 ? (
        <div style={{ position: 'absolute', left: BAND.x, top: L.blockTop + 142, width: BAND.w * morph, height: BAND.h, overflow: 'hidden', borderRadius: BAND.h / 2, opacity: Math.min(1, morph * 8) }}>
          <div style={{ width: BAND.w, height: BAND.h, boxSizing: 'border-box', display: 'flex', gap: 4, border: `4px solid ${TABLE.ink}`, borderRadius: BAND.h / 2, overflow: 'hidden', backgroundColor: TABLE.ink }}>
            {scene.dishes.map((d, i) => {
              const part = (d.figure.value ?? 0) / sum;
              return (
                <div key={i} style={{ flex: `${Math.max(0.004, part)} 1 0`, minWidth: 0, backgroundColor: DISH_COLOR[d.kind ?? 'none'], display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: TYPE.foot, fontWeight: 800, color: DISH_DARK.has(d.kind ?? '') ? '#ffffff' : TABLE.ink, fontVariantNumeric: 'tabular-nums' }}>
                  {d.share !== null && part * BAND.w >= 92 ? `${d.share}%` : null}
                </div>
              );
            })}
          </div>
        </div>
      ) : null}
      {top ? (
        <div style={{ position: 'absolute', left: 60, top: L.blockTop + 218, width: 960, height: 70, display: 'flex', alignItems: 'center', fontSize: fitSize(top, 48, 960, 36), fontWeight: 800, letterSpacing: '-0.03em', whiteSpace: 'nowrap', opacity: sayP, transform: `translateY(${((1 - sayP) * 20).toFixed(1)}px)` }}>
          {top}
        </div>
      ) : null}
      <TableNote layout={L.note} p={prog(f, 20, 36)} />
    </TableGround>
  );
};
