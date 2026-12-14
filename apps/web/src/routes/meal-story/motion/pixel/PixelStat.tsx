import type { MealStorySceneType } from '@repo/api-contract';
import { useVideoConfig } from 'remotion';
import { pop, prog, useClock } from '../anim';
import { boardScaleText, clamp, fitSize, ownStandardText, wrapText } from '../layout';
// 세어 오르는 숫자는 그림체와 무관한 글이라 노선도의 것을 같이 쓴다(색만 넘긴다).
import { RouteNumber } from '../route/kit';
import { TYPE, formatAmount } from '../theme';
import { statTiming } from '../timeline';
import type { ChapterContext } from '../types';
import { Block, EmptyCells, PixelBox, PixelGround, PixelHeader, PixelNote, PixelSvg } from './kit';
import { BOARD_COLS, PIXEL, PIXEL_AREA, pixelFrame, pixelHeading, pixelNoteLayout, statBoard } from './pixelLayout';

type StatScene = Extract<MealStorySceneType, { type: 'stat' }>;

const { left: X, width: W } = PIXEL_AREA;
const GAP = 40;
const PAD_X = 46;
const LABEL_H = 60;
const DETAIL_H = 56;
const DETAIL_SIZE = TYPE.body;
// 숫자 아래에 곁들이는 빈 판 — 판의 높이 한도, 판 아래 잣대 한 줄의 높이, 카드와의 사이.
const BOARD_MAX_H = 470;
const BOARD_CAPTION_H = 58;
const BOARD_GAP = 62;

/**
 * 큰 숫자(도트 블록) — 숫자마다 계단 테두리의 글 상자 하나: 이름, 세어 오르는 큰 숫자, 그 아래 서버의 덧말(나이별 기준)과 다른
 * 단위로 본 값. 내 기록 값은 로그인했을 때만 — 내 기준 대비 %·환산·직전 2주 대비 변화, 판정은 네모 도장(넘으면 빨강). 글자는 다른
 * 그림체와 같은 규칙(ownStandardText)·같은 문구를 쓴다. 이 편의 칸 채우기 판이 바로 이 기준 숫자를 판으로 놓은 것이면, 숫자가
 * 오르는 동안 그 아래에 빈 판이 한 칸씩 놓인다(다음 장면부터 채울 판).
 */
export const PixelStat = ({ scene, ctx }: { scene: StatScene; ctx: ChapterContext }) => {
  const f = useClock();
  const { fps } = useVideoConfig();
  const n = Math.max(1, scene.figures.length);
  const timing = statTiming(scene.figures.length);
  const head = pixelHeading(scene.title);
  const note = pixelNoteLayout(scene.note);
  const standards = scene.figures.flatMap((x) => (!x.figure.my && x.figure.value !== null ? [x.figure.value] : []));
  const detailsOf = (fig: StatScene['figures'][number]): { text: string; color: string; bold: boolean }[] => {
    const eq = fig.figure.equivalent;
    const out: { text: string; color: string; bold: boolean }[] = [];
    if (!fig.figure.my) {
      if (eq && eq.value !== null) out.push({ text: `${eq.label} 약 ${formatAmount(eq.value, eq.unit)}${eq.unit}`, color: PIXEL.yellow, bold: true });
      if (fig.figure.detail) out.push({ text: fig.figure.detail, color: PIXEL.soft, bold: false });
    } else {
      const my = ctx.mine?.[fig.figure.my];
      if (!my) return [];
      if (my.percent !== null) {
        out.push({ text: ownStandardText(my.percent, my.standard, my.standard !== null ? `${formatAmount(my.standard, my.unit)}${my.unit}` : null, standards), color: PIXEL.ink, bold: true });
      }
      if (eq) out.push({ text: `${eq.label} 약 ${formatAmount(my.value / eq.per, eq.unit)}${eq.unit}`, color: PIXEL.yellow, bold: true });
      if (my.change) out.push({ text: my.change, color: PIXEL.soft, bold: false });
    }
    // 긴 덧말은 줄을 나눈다(보조 글 하한 아래로 줄이지 않는다).
    return out.flatMap((d) => wrapText(d.text, DETAIL_SIZE, W - PAD_X * 2).map((text) => ({ ...d, text })));
  };
  const details = scene.figures.map(detailsOf);
  const maxLines = Math.max(0, ...details.map((d) => d.length));
  const areaTop = head.bottom + 56;
  const bottom = (note.h ? note.top - 34 : PIXEL_AREA.bottom) - 8;

  // 빈 판 — 칸의 크기는 판의 줄 수가 높이 한도에 들도록. 카드 자리가 모자라면 판은 그리지 않는다.
  const boardScene = statBoard(ctx.story, scene);
  const rows = boardScene ? Math.max(1, Math.ceil(boardScene.cells / BOARD_COLS)) : 0;
  const pitch = rows ? Math.min(84, Math.floor(BOARD_MAX_H / rows)) : 0;
  const gap = pitch >= 56 ? 10 : 4;
  const cell = pitch - gap;
  const boardW = BOARD_COLS * cell + (BOARD_COLS - 1) * gap;
  const boardH = rows * cell + Math.max(0, rows - 1) * gap;
  const edge = gap + 6 + 8;
  const boardBlockH = boardH + edge * 2 + BOARD_CAPTION_H;
  const caption = boardScene ? boardScaleText(boardScene) : null;
  const withBoard = boardScene !== null && bottom - areaTop - boardBlockH - BOARD_GAP >= LABEL_H + 96 * 1.05 + maxLines * DETAIL_H + 90;
  const areaBottom = withBoard ? bottom - boardBlockH - BOARD_GAP : bottom;

  // 카드 높이 — 자리를 숫자 수로 나누되, 내용보다 훨씬 크면 내용에 맞춰 줄이고 묶음을 가운데 쪽에 둔다.
  const fullH = (areaBottom - areaTop + GAP) / n - GAP;
  const numSize = clamp(Math.round(Math.min(fullH - LABEL_H - maxLines * DETAIL_H - 76, fullH * 0.42)), 96, 210);
  const contentH = LABEL_H + numSize * 1.05 + maxLines * DETAIL_H;
  const cardH = Math.min(fullH, contentH + 110);
  const blockH = cardH + GAP;
  // 판을 곁들이면 카드와 판을 한 묶음으로 가운데 쪽에 둔다.
  const groupH = n * blockH - GAP + (withBoard ? BOARD_GAP + boardBlockH : 0);
  const stackTop = areaTop + clamp((bottom - areaTop - groupH) / 2, 0, 200);
  const padOf = (i: number, hasNumber: boolean): number =>
    Math.max(0, (cardH - (LABEL_H + (hasNumber ? numSize * 1.05 : 96) + (details[i]?.length ?? 0) * DETAIL_H)) / 2);
  const boardX = (1080 - boardW) / 2;
  const boardY = stackTop + n * blockH - GAP + BOARD_GAP + edge;
  // 빈 칸은 첫 숫자가 오르는 동안 한 칸씩 놓인다.
  const laid = prog(f, timing.start(0) + 6, timing.start(0) + 60);
  return (
    <PixelGround>
      <PixelHeader ctx={ctx} title={scene.title} />
      {withBoard && boardScene ? (
        <>
          <PixelSvg>
            <PixelBox x={boardX - edge + 8} y={boardY - edge + 8} w={boardW + (edge - 8) * 2} h={boardH + (edge - 8) * 2} opacity={prog(f, timing.start(0), timing.start(0) + 10)} />
            <EmptyCells x={boardX} y={boardY} cell={cell} gap={gap} rows={rows} shown={Math.round(boardScene.cells * laid)} />
          </PixelSvg>
          {caption ? (
            <div style={{ position: 'absolute', left: 60, top: boardY + boardH + edge + 10, width: 960, height: BOARD_CAPTION_H - 10, textAlign: 'center', fontSize: fitSize(caption, 36, 940, TYPE.foot), lineHeight: `${BOARD_CAPTION_H - 10}px`, fontWeight: 700, color: PIXEL.soft, whiteSpace: 'nowrap', opacity: prog(f, timing.start(0) + 48, timing.start(0) + 62) }}>
              {caption}
            </div>
          ) : null}
        </>
      ) : null}
      {scene.figures.map((fig, i) => {
        const start = timing.start(i);
        const enter = pop(f, start - 6, fps, { damping: 18 });
        const count = prog(f, start + 6, start + 60);
        const my = fig.figure.my ? (ctx.mine?.[fig.figure.my] ?? null) : null;
        const value = fig.figure.my ? (my?.value ?? null) : fig.figure.value;
        const unit = fig.figure.my ? (my?.unit ?? '') : fig.figure.unit;
        // 내 기록이 아닌 숫자가 비었으면(서버가 값을 못 구했다) 로그인 안내가 아니라 '값 없음'.
        const missing = !fig.figure.my ? '값 없음' : !ctx.loggedIn ? '로그인하면 내 값도 보여요' : ctx.mine === null ? null : '기록이 더 필요해요';
        const stamp = my?.statusLabel ? pop(f, start + 62, fps, { damping: 11, stiffness: 220 }) : 0;
        const stampColor = my?.over ? PIXEL.red : PIXEL.ok;
        return (
          <div
            key={i}
            style={{
              position: 'absolute',
              left: X,
              top: stackTop + i * blockH,
              width: W,
              height: cardH,
              backgroundColor: PIXEL.panel,
              ...pixelFrame(),
              opacity: Math.min(1, enter * 1.6),
              transform: `translateY(${((1 - enter) * 36).toFixed(1)}px)`,
            }}
          >
            <div style={{ position: 'absolute', left: PAD_X, right: PAD_X, top: padOf(i, value !== null) }}>
              <div style={{ height: LABEL_H, display: 'flex', alignItems: 'center', gap: 16, fontSize: 44, fontWeight: 700, color: PIXEL.soft, whiteSpace: 'nowrap' }}>
                {/* 작은 블록 표식 — 기준 숫자는 노랑, 내 값은 하늘색 */}
                <svg data-deco="" width={34} height={34} viewBox="0 0 34 34">
                  <Block x={0} y={0} size={34} color={fig.figure.my ? '#4dd6e8' : PIXEL.yellow} />
                </svg>
                {fig.label}
              </div>
              <div style={{ position: 'relative', display: 'flex', alignItems: 'center', minHeight: value !== null ? Math.round(numSize * 1.05) : 96 }}>
                {value !== null ? (
                  <RouteNumber value={value} progress={count} unit={unit} size={numSize} color={PIXEL.ink} unitEm={Math.max(0.4, TYPE.foot / numSize)} />
                ) : missing ? (
                  <span style={{ padding: '16px 30px', border: `4px dashed ${PIXEL.soft}`, fontSize: 42, lineHeight: '54px', fontWeight: 700, color: PIXEL.soft, opacity: prog(f, start + 6, start + 20) }}>{missing}</span>
                ) : null}
                {/* 판정 도장 — 이름 줄의 오른쪽 끝에 찍는다(네모 도장). */}
                {my?.statusLabel ? (
                  <span
                    style={{
                      position: 'absolute',
                      right: 8,
                      top: -LABEL_H + 2,
                      padding: '4px 26px 8px',
                      backgroundColor: PIXEL.panel,
                      ...pixelFrame(stampColor, 7),
                      color: stampColor,
                      fontSize: 60,
                      lineHeight: 1.2,
                      fontWeight: 800,
                      letterSpacing: '-0.04em',
                      whiteSpace: 'nowrap',
                      transform: `scale(${(2 - Math.min(1, stamp)).toFixed(3)})`,
                      opacity: Math.min(1, stamp * 3),
                    }}
                  >
                    {my.statusLabel}
                  </span>
                ) : null}
              </div>
              <div style={{ opacity: prog(f, start + 48, start + 62) }}>
                {details[i]!.map((d, k) => (
                  <div key={k} style={{ fontSize: DETAIL_SIZE, lineHeight: `${DETAIL_H}px`, fontWeight: d.bold ? 700 : 600, color: d.color, whiteSpace: 'nowrap' }}>
                    {d.text}
                  </div>
                ))}
              </div>
            </div>
          </div>
        );
      })}
      <PixelNote layout={note} p={prog(f, timing.noteAt, timing.ready)} />
    </PixelGround>
  );
};
