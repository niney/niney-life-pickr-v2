import { useMemo } from 'react';
import type { MealStorySceneType } from '@repo/api-contract';
import { useVideoConfig } from 'remotion';
import { pop, prog, useClock } from '../anim';
import { boardSays, boardScaleText, fitSize, textWidth, wrapText } from '../layout';
// 세어 오르는 숫자는 그림체와 무관한 글이라 노선도의 것을 같이 쓴다(색만 넘긴다).
import { RouteNumber } from '../route/kit';
import { TYPE, amountDecimals, formatAmount } from '../theme';
import { BOARD, boardTiming } from '../timeline';
import type { ChapterContext } from '../types';
import { Block, EmptyCells, PixelBox, PixelGround, PixelHeader, PixelNote, PixelSvg } from './kit';
import { BOARD_HEAD, FALL, PIXEL, PIXEL_AREA, STACK, TILE, blockColor, boardStackLayout, boardTilesLayout, cellAt, pixelFrame, pixelHeading } from './pixelLayout';

type BoardScene = Extract<MealStorySceneType, { type: 'board' }>;
type Props = { scene: BoardScene; ctx: ChapterContext };

const { left: X, width: W } = PIXEL_AREA;
// 블록 하나가 떨어지는 시간(설계 프레임)과 거리.
const FALL_FRAMES = 12;
const FALL_DIST = 340;

const amount = (value: number | null, unit: string): string => (value === null ? '값 없음' : `${formatAmount(value, unit)}${unit}`);

/** 머리 아래 — 어떤 값인지 밝히는 잣대 이름표, 판의 잣대 한 줄('한 칸 = 1g · 50칸 = 하루 기준 50g'). */
const BoardHead = ({ scene, headBottom, f }: { scene: BoardScene; headBottom: number; f: number }) => {
  const scale = boardScaleText(scene);
  return (
    <>
      <div style={{ position: 'absolute', left: 0, top: headBottom + BOARD_HEAD.basisDy, width: 1080, display: 'flex', justifyContent: 'center', opacity: prog(f, 8, 20) }}>
        <span style={{ padding: '6px 24px 10px', backgroundColor: PIXEL.yellow, color: PIXEL.panel, fontSize: 36, lineHeight: 1.25, fontWeight: 800, whiteSpace: 'nowrap' }}>{scene.basis}</span>
      </div>
      {scale ? (
        <div style={{ position: 'absolute', left: 60, top: headBottom + BOARD_HEAD.scaleDy, width: 960, height: BOARD_HEAD.scaleH, textAlign: 'center', fontSize: fitSize(scale, 36, 940, TYPE.foot), lineHeight: `${BOARD_HEAD.scaleH}px`, fontWeight: 700, color: PIXEL.soft, whiteSpace: 'nowrap', opacity: prog(f, 14, 26) }}>
          {scale}
        </div>
      ) : null}
    </>
  );
};

/**
 * 따로 세는 판 — 항목마다 작은 판 하나(같은 크기의 판이라 채운 칸끼리 바로 견준다). 타일이 차례로 놓이며 블록이 아래 줄부터
 * 차고 값이 세어 오른다. 다 차면 한 줄 말('하루 기준의 54%' — 서버가 준 %를 옮긴 것, boardSays).
 */
const BoardTiles = ({ scene, ctx }: Props) => {
  const f = useClock();
  const { fps } = useVideoConfig();
  const head = pixelHeading(scene.title);
  const L = useMemo(() => boardTilesLayout(scene, head.bottom), [scene, head.bottom]);
  const t = boardTiming(scene.items.length, false);
  const says = boardSays(scene);
  const { cell, gap, rows } = L.board;
  const wide = L.cols === 1;
  const inner = L.tileW - TILE.pad * 2;
  // 한 줄에 하나일 때는 글이 판의 왼쪽에 놓인다.
  const sideW = wide ? inner - L.board.w - 30 : inner;
  const boardAt = (i: number) => {
    const at = L.tile(i);
    return wide ? { x: at.x + L.tileW - TILE.pad - L.board.w, y: at.y + (L.tileH - L.board.h) / 2 } : { x: at.x + TILE.pad, y: at.y + TILE.pad + TILE.name + TILE.sub + 10 };
  };
  const enters = scene.items.map((_, i) => pop(f, t.start(i), fps, { damping: 17 }));
  const fills = scene.items.map((_, i) => prog(f, t.start(i) + 6, t.landed(i)));
  return (
    <PixelGround>
      <PixelHeader ctx={ctx} title={scene.title} />
      <BoardHead scene={scene} headBottom={head.bottom} f={f} />
      <PixelSvg>
        {scene.items.map((it, i) => {
          const e = enters[i] ?? 0;
          if (e <= 0) return null;
          const at = L.tile(i);
          const b = boardAt(i);
          const over = it.percent !== null && it.percent > 100;
          const shown = Math.round(Math.min(it.cells ?? 0, scene.cells) * (fills[i] ?? 0));
          return (
            <g key={i} opacity={Math.min(1, e * 1.6)} transform={`translate(0 ${((1 - e) * 30).toFixed(1)})`}>
              <PixelBox x={at.x} y={at.y} w={L.tileW} h={L.tileH} color={over && (fills[i] ?? 0) >= 1 ? PIXEL.red : PIXEL.frame} />
              <EmptyCells x={b.x} y={b.y} cell={cell} gap={gap} rows={rows} />
              {Array.from({ length: shown }, (_, k) => {
                const { col, row } = cellAt(k);
                return <Block key={k} x={b.x + col * (cell + gap)} y={b.y + (rows - 1 - row) * (cell + gap)} size={cell} color={blockColor(i)} />;
              })}
            </g>
          );
        })}
      </PixelSvg>
      {scene.items.map((it, i) => {
        const e = Math.min(1, (enters[i] ?? 0) * 1.6);
        if (e <= 0) return null;
        const at = L.tile(i);
        const b = boardAt(i);
        const over = it.percent !== null && it.percent > 100;
        const say = says.items[i] ?? null;
        const sayP = prog(f, t.landed(i) - 4, t.landed(i) + 8);
        const valueSize = wide ? 72 : 50;
        const value =
          it.figure.value === null ? (
            <span style={{ fontSize: TYPE.sub, fontWeight: 700, color: PIXEL.soft, whiteSpace: 'nowrap' }}>값 없음</span>
          ) : (
            <RouteNumber value={it.figure.value} progress={fills[i] ?? 0} unit={it.figure.unit} size={valueSize} color={PIXEL.ink} unitEm={Math.max(0.5, TYPE.foot / valueSize)} />
          );
        const valueW = it.figure.value === null ? textWidth('값 없음', TYPE.sub) : textWidth(amount(it.figure.value, it.figure.unit), valueSize);
        const nameW = wide ? sideW : inner - valueW - 16;
        const sayText = say ? (
          <div style={{ height: TILE.says, fontSize: fitSize(say, 36, sideW, TYPE.foot), lineHeight: `${TILE.says}px`, fontWeight: 800, color: over ? PIXEL.red : PIXEL.yellow, whiteSpace: 'nowrap', opacity: sayP }}>{say}</div>
        ) : null;
        const name = <div style={{ height: TILE.name, fontSize: fitSize(it.label, 44, nameW, TYPE.sub), lineHeight: `${TILE.name}px`, fontWeight: 800, letterSpacing: '-0.03em', whiteSpace: 'nowrap' }}>{it.label}</div>;
        const sub = <div style={{ height: TILE.sub, fontSize: it.sub ? fitSize(it.sub, TYPE.sub, sideW, TYPE.foot) : TYPE.sub, lineHeight: `${TILE.sub}px`, fontWeight: 600, color: PIXEL.soft, whiteSpace: 'nowrap' }}>{it.sub}</div>;
        return wide ? (
          <div key={i} style={{ position: 'absolute', left: at.x + TILE.pad, top: at.y + (L.tileH - (TILE.name + TILE.sub + TILE.value + TILE.says)) / 2, width: sideW, opacity: e }}>
            {name}
            {sub}
            <div style={{ height: TILE.value, display: 'flex', alignItems: 'center' }}>{value}</div>
            {sayText}
          </div>
        ) : (
          <div key={i} style={{ opacity: e }}>
            <div style={{ position: 'absolute', left: at.x + TILE.pad, top: at.y + TILE.pad, width: inner }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', height: TILE.name }}>
                {name}
                {value}
              </div>
              {sub}
            </div>
            <div style={{ position: 'absolute', left: at.x + TILE.pad, top: b.y + L.board.h + 12, width: inner }}>{sayText}</div>
          </div>
        );
      })}
      <PixelNote layout={L.note} p={prog(f, t.endAt, t.endAt + 16)} />
    </PixelGround>
  );
};

/**
 * 쌓는 판 — 큰 판 하나에 항목들의 블록이 차례로 떨어져 아래 줄부터 쌓인다(블록 하나 = 한 칸). 판이 다 차면 나머지는 판 위로
 * 쌓이며 빨간 테를 두르고 판의 테두리도 빨개진다. 항목마다 이름·값과 한 줄 말('여기까지 하루 기준의 74%', 처음 넘는 항목은
 * '…에서 하루 기준을 넘었어요'), 아래 상자에 쌓인 값과 끝의 다 더한 말 — 모두 서버가 준 값을 옮긴 것이다(boardSays).
 */
const BoardStack = ({ scene, ctx }: Props) => {
  const f = useClock();
  const head = pixelHeading(scene.title);
  const L = useMemo(() => boardStackLayout(scene, head.bottom), [scene, head.bottom]);
  const n = scene.items.length;
  const t = boardTiming(n, true);
  const says = boardSays(scene);
  const { x, y, w, h, cell, gap, rows } = L.board;
  const pad = gap + 6;
  const unit = scene.limit.figure.unit;
  // 항목마다 첫 블록의 차례와 블록 수.
  const counts = scene.items.map((it) => Math.max(0, it.cells ?? 0));
  const firsts = counts.map((_, i) => counts.slice(0, i).reduce((s, c) => s + c, 0));
  const dropAt = (k: number): number => {
    const item = L.blocks[k] ?? 0;
    return t.start(item) + ((k - (firsts[item] ?? 0)) / Math.max(1, counts[item] ?? 1)) * (BOARD.drop - FALL_FRAMES);
  };
  // 판을 처음 넘는 블록이 놓이는 때 — 그때부터 테두리와 기준 이름표가 빨개진다.
  const overAt = L.blocks.length > scene.cells ? dropAt(scene.cells) + FALL_FRAMES : null;
  const alarm = overAt !== null && f >= overAt;
  // 쌓인 값 — 항목이 떨어지는 동안 그 항목까지의 합으로 세어 오른다.
  const last = scene.items[n - 1];
  const running = (): number | null => {
    if (!last || last.total === null) return null;
    let prev = 0;
    let shown = 0;
    for (let i = 0; i < n; i++) {
      const total = scene.items[i]?.total ?? null;
      if (total === null) return null;
      const p = prog(f, t.start(i), t.landed(i));
      shown = prev + (total - prev) * p;
      prev = total;
      if (p < 1) break;
    }
    const scale = 10 ** amountDecimals(last.total, unit);
    return Math.floor(shown * scale + 1e-6) / scale;
  };
  const total = running();
  const limitText = `${scene.limit.label} ${amount(scene.limit.figure.value, unit)}`;
  const limitW = textWidth(limitText, TYPE.sub) + 44;
  const bandY = y - pad - 8 - 8 - 50;
  // 이름표 양옆 점선의 길이 — 판이 이름표보다 좁으면 긋지 않는다.
  const dash = 540 - limitW / 2 - 14 - (x - pad);
  const endP = prog(f, t.endAt, t.endAt + 12);
  const totalText = total === null ? '값 없음' : amount(last?.total ?? null, unit);
  const versus = scene.limit.figure.value === null ? '' : `/ ${amount(scene.limit.figure.value, unit)}`;
  const endW = W - 40 * 2 - textWidth(totalText, 92) - textWidth(versus, 40) - 50;
  const endLines = says.end ? wrapText(says.end, 40, endW) : [];
  const endSize = endLines.length > 2 ? TYPE.sub : 40;
  const endShown = endLines.length > 2 ? wrapText(says.end ?? '', endSize, endW) : endLines;
  return (
    <PixelGround>
      <PixelHeader ctx={ctx} title={scene.title} />
      <BoardHead scene={scene} headBottom={head.bottom} f={f} />
      <PixelSvg>
        <g opacity={prog(f, 10, 22)}>
          <PixelBox x={x - pad} y={y - pad} w={w + pad * 2} h={h + pad * 2} color={alarm ? PIXEL.red : PIXEL.frame} />
          <EmptyCells x={x} y={y} cell={cell} gap={gap} rows={rows} />
          {/* 기준의 금 — 판의 위 끝. 이름표 양옆으로 점선 */}
          {dash >= 30 ? (
            <>
              <line x1={x - pad} x2={x - pad + dash} y1={bandY + 25} y2={bandY + 25} stroke={alarm ? PIXEL.red : PIXEL.frame} strokeWidth={6} strokeDasharray="18 12" />
              <line x1={x + w + pad - dash} x2={x + w + pad} y1={bandY + 25} y2={bandY + 25} stroke={alarm ? PIXEL.red : PIXEL.frame} strokeWidth={6} strokeDasharray="18 12" />
            </>
          ) : null}
        </g>
        {L.blocks.slice(0, L.drawn).map((item, k) => {
          const s = dropAt(k);
          const p = prog(f, s, s + FALL_FRAMES, FALL);
          if (p <= 0) return null;
          const at = L.spot(k);
          return <Block key={k} x={at.x} y={at.y - (1 - p) * FALL_DIST} size={cell} color={blockColor(item)} opacity={Math.min(1, p * 4)} over={k >= scene.cells} />;
        })}
      </PixelSvg>
      {/* 기준 이름표 — 판 위 끝의 띠 */}
      <div style={{ position: 'absolute', left: 0, top: bandY, width: 1080, display: 'flex', justifyContent: 'center', opacity: prog(f, 14, 26) }}>
        <span style={{ height: 50, padding: '0 22px', backgroundColor: alarm ? PIXEL.red : PIXEL.frame, color: alarm ? '#ffffff' : PIXEL.panel, fontSize: TYPE.sub, lineHeight: '48px', fontWeight: 800, whiteSpace: 'nowrap' }}>{limitText}</span>
      </div>
      {L.hidden > 0 ? (
        <div style={{ position: 'absolute', left: 0, top: L.overTop - 56, width: 1080, textAlign: 'center', fontSize: 36, lineHeight: '48px', fontWeight: 800, color: PIXEL.red, whiteSpace: 'nowrap', opacity: prog(f, t.landed(n - 1), t.landed(n - 1) + 10) }}>
          +{L.hidden.toLocaleString('ko-KR')}칸 더
        </div>
      ) : null}

      {/* 항목 이름표 — 블록이 떨어지기 시작하면 이름과 값, 다 쌓이면 한 줄 말 */}
      {scene.items.map((it, i) => {
        const enter = prog(f, t.start(i) - 4, t.start(i) + 8);
        if (enter <= 0) return null;
        const top = L.legendTop + i * L.legendRowH;
        const compact = L.legendRowH < 100;
        const say = says.items[i] ?? null;
        const valueText = amount(it.figure.value, it.figure.unit);
        const valueW = textWidth(valueText, 44);
        const labelSize = fitSize(it.label, compact ? 40 : 44, 380, TYPE.sub);
        // 옆 글의 자리 — 모자라면 글씨를 줄이고(각주 하한까지), 그래도 넘치면 말줄임표.
        const subW = W - 62 - textWidth(it.label, labelSize) - valueW - 60;
        return (
          <div key={i} style={{ position: 'absolute', left: X, top, width: W, opacity: enter }}>
            <svg data-deco="" width={44} height={44} viewBox="0 0 44 44" style={{ position: 'absolute', left: 0, top: compact ? 2 : 6 }}>
              <Block x={0} y={0} size={44} color={blockColor(i)} />
            </svg>
            <div style={{ marginLeft: 62, height: compact ? 46 : 54, display: 'flex', alignItems: 'baseline', gap: 16, whiteSpace: 'nowrap' }}>
              <span style={{ flex: 'none', fontSize: labelSize, lineHeight: `${compact ? 46 : 54}px`, fontWeight: 800, letterSpacing: '-0.03em' }}>{it.label}</span>
              {it.sub && subW >= 120 ? <span style={{ flex: '0 1 auto', minWidth: 0, fontSize: fitSize(it.sub, TYPE.sub, subW, TYPE.foot), fontWeight: 600, color: PIXEL.soft, overflow: 'hidden', textOverflow: 'ellipsis' }}>{it.sub}</span> : null}
              <span style={{ flex: 'none', marginLeft: 'auto', paddingLeft: 12, fontSize: it.figure.value === null ? TYPE.sub : 44, fontWeight: 800, color: it.figure.value === null ? PIXEL.soft : PIXEL.ink, fontVariantNumeric: 'tabular-nums' }}>{valueText}</span>
            </div>
            {say ? (
              <div style={{ marginLeft: 62, height: compact ? 40 : 46, fontSize: fitSize(say, 36, W - 62, TYPE.foot), lineHeight: `${compact ? 40 : 46}px`, fontWeight: 700, color: i === scene.crossAt ? PIXEL.red : PIXEL.soft, whiteSpace: 'nowrap', opacity: prog(f, t.landed(i) - 2, t.landed(i) + 10) }}>
                {say}
              </div>
            ) : null}
          </div>
        );
      })}

      {/* 쌓인 값과 끝의 다 더한 말 */}
      <div style={{ position: 'absolute', left: X, top: L.panelTop, width: W, height: STACK.panelH, boxSizing: 'border-box', padding: '0 40px', display: 'flex', alignItems: 'center', backgroundColor: PIXEL.panel, ...pixelFrame(alarm ? PIXEL.red : PIXEL.frame), opacity: prog(f, 16, 28) }}>
        {total === null ? (
          <span style={{ fontSize: 60, fontWeight: 800, color: PIXEL.soft, whiteSpace: 'nowrap' }}>값 없음</span>
        ) : (
          <RouteNumber value={total} progress={1} unit={unit} size={92} color={PIXEL.ink} unitEm={0.5} />
        )}
        {versus ? <span style={{ marginLeft: 16, alignSelf: 'center', paddingTop: 24, fontSize: 40, fontWeight: 700, color: PIXEL.soft, whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>{versus}</span> : null}
        {endShown.length && endP > 0 ? (
          <div style={{ marginLeft: 'auto', textAlign: 'right', fontSize: endSize, lineHeight: `${Math.round(endSize * 1.3)}px`, fontWeight: 800, letterSpacing: '-0.02em', color: scene.crossAt !== null ? PIXEL.red : PIXEL.ink, opacity: endP, transform: `translateY(${((1 - endP) * 16).toFixed(1)}px)` }}>
            {endShown.map((l, k) => (
              <div key={k} style={{ whiteSpace: 'nowrap' }}>
                {l}
              </div>
            ))}
          </div>
        ) : null}
      </div>
      <PixelNote layout={L.note} p={prog(f, 20, 36)} />
    </PixelGround>
  );
};

/** 칸 채우기(도트 블록) — 따로 세는 판(작은 판 여럿)과 쌓는 판(큰 판 하나). */
export const PixelBoard = ({ scene, ctx }: Props) => (scene.stack ? <BoardStack scene={scene} ctx={ctx} /> : <BoardTiles scene={scene} ctx={ctx} />);
