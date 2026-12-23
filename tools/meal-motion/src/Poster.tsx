import { useCallback } from 'react';
import { AbsoluteFill } from 'remotion';
import { CHALK, wobble } from '../../../apps/web/src/routes/meal-story/motion/chalk/chalkLayout';
import { ChalkArt, ChalkGrain, ChalkStar, ChalkTag } from '../../../apps/web/src/routes/meal-story/motion/chalk/kit';
import { titleLines, wrapText } from '../../../apps/web/src/routes/meal-story/motion/layout';
import { Icon } from '../../../apps/web/src/routes/meal-story/motion/paper/Icon';
import { Grain, Note, Paper, Patterns } from '../../../apps/web/src/routes/meal-story/motion/paper/kit';
import { paperPalette } from '../../../apps/web/src/routes/meal-story/motion/paper/palette';
import { tornRect } from '../../../apps/web/src/routes/meal-story/motion/paper/torn';
import { Block, PixelGround, PixelHeap } from '../../../apps/web/src/routes/meal-story/motion/pixel/kit';
import { BOARD_COLS, PIXEL, heapBlocks, heapSpots, pixelFrame } from '../../../apps/web/src/routes/meal-story/motion/pixel/pixelLayout';
import { RouteBadge, RouteStation, RouteTrain } from '../../../apps/web/src/routes/meal-story/motion/route/kit';
import { ROUTE } from '../../../apps/web/src/routes/meal-story/motion/route/routeLayout';
import { createBrush } from '../../../apps/web/src/routes/meal-story/motion/sea/seaBrush';
import { drawCreature } from '../../../apps/web/src/routes/meal-story/motion/sea/seaCreatures';
import { LIMIT_DEPTH, posterFoods } from '../../../apps/web/src/routes/meal-story/motion/sea/seaLayout';
import { createWater, waterColor } from '../../../apps/web/src/routes/meal-story/motion/sea/seaWater';
import { TABLE, settingKinds } from '../../../apps/web/src/routes/meal-story/motion/table/tableLayout';
import { TableSetting } from '../../../apps/web/src/routes/meal-story/motion/table/TableSetting';
import { coverIcons } from '../../../apps/web/src/routes/meal-story/motion/storyProps';
import type { StoryVideoProps } from '../../../apps/web/src/routes/meal-story/motion/StoryVideo';
import { FONT, HAND, formatAmount } from '../../../apps/web/src/routes/meal-story/motion/theme';

// 그림 표지 — 영상의 표지를 가로 한 장(1200×630, 공유 미리보기 비율)으로 그린다. 사진 표지가 없는 편의 목록 카드와 공유
// 미리보기에 쓴다(원고 poster). 움직임 없이 끝 상태만. 만드는 법: npm run poster -- out/<slug>.json
// 목록 카드는 4:3 으로 가운데를 잘라 보이니 글과 그림은 가운데 840 폭(x 180~1020) 안에 둔다 — 바깥은 테두리·바탕만.
// 그림을 바꾸면 서버 meal-story.defs 의 POSTER_VERSION 을 올린다(모든 편의 그림 표지를 다시 만들게 된다).
export const POSTER = { w: 1200, h: 630 } as const;

/** 제목이 세 줄 안에 드는 가장 큰 글씨. */
const fitTitle = (title: string, width: number, sizes: readonly number[]) => {
  for (const size of sizes) {
    const lines = titleLines(title, size, width);
    if (lines.length <= 3) return { size, lines: lines.map((l) => l.join(' ')) };
  }
  const size = sizes[sizes.length - 1]!;
  return { size, lines: titleLines(title, size, width).map((l) => l.join(' ')) };
};

const ChalkPoster = ({ kicker, title, topic }: { kicker: string; title: string; topic: string | null }) => {
  const t = fitTitle(title, 500, [80, 72, 64, 56]);
  const lineH = Math.round(t.size * 1.12);
  const top = 190;
  const bottom = top + t.lines.length * lineH;
  const wave = Array.from({ length: 7 }, (_, i) => `${i === 0 ? 'M' : 'L'} ${232 + i * 50} ${bottom + 22 + (i % 2 ? -8 : 8)}`).join(' ');
  return (
    <AbsoluteFill style={{ backgroundColor: CHALK.wood, fontFamily: FONT, color: CHALK.white, overflow: 'hidden' }}>
      <svg width={POSTER.w} height={POSTER.h} viewBox={`0 0 ${POSTER.w} ${POSTER.h}`} style={{ position: 'absolute', inset: 0 }}>
        <defs>
          <radialGradient id="poster-dust">
            <stop offset="0" stopColor="#ffffff" stopOpacity={0.085} />
            <stop offset="1" stopColor="#ffffff" stopOpacity={0} />
          </radialGradient>
        </defs>
        <rect x={7} y={7} width={POSTER.w - 14} height={POSTER.h - 14} fill="none" stroke={CHALK.woodDeep} strokeWidth={2} opacity={0.5} />
        <rect x={16} y={16} width={POSTER.w - 32} height={POSTER.h - 32} rx={8} fill={CHALK.woodDeep} />
        <rect x={24} y={24} width={POSTER.w - 48} height={POSTER.h - 48} rx={6} fill={CHALK.board} />
        <path d="M 120 380 L 1080 320" stroke="#ffffff" strokeOpacity={0.022} strokeWidth={130} strokeLinecap="round" />
        <ellipse cx={360} cy={220} rx={420} ry={200} fill="url(#poster-dust)" />
        <ellipse cx={880} cy={430} rx={380} ry={220} fill="url(#poster-dust)" />
        {/* 안쪽 테두리 */}
        {[wobble(58, 58, 1142, 56, 11), wobble(1142, 56, 1144, 548, 13), wobble(1144, 548, 56, 550, 15), wobble(56, 550, 58, 58, 17)].map((d, i) => (
          <path key={i} d={d} stroke={CHALK.dim} strokeWidth={4} fill="none" strokeLinecap="round" />
        ))}
        <ChalkStar x={716} y={112} color={CHALK.pink} p={1} />
        <ChalkStar x={980} y={150} color={CHALK.yellow} p={1} />
        <path d={wave} stroke={CHALK.yellow} strokeWidth={6} fill="none" strokeLinecap="round" strokeLinejoin="round" />
        {/* 김 나는 그릇(당류 편은 컵) — 영상 표지의 그림을 줄여서 */}
        <g transform="translate(850 384) scale(0.46) translate(-540 -1440)">
          <ChalkArt f={30} p={1} topic={topic} salt />
        </g>
      </svg>
      <ChalkTag text={kicker} x={224} y={90} p={1} />
      <div style={{ position: 'absolute', left: 228, top, width: 560, fontFamily: HAND, fontWeight: 700, fontSize: t.size, lineHeight: `${lineH}px`, letterSpacing: '-0.05em' }}>
        {t.lines.map((l, i) => (
          <div key={i} style={{ whiteSpace: 'nowrap' }}>
            {l}
          </div>
        ))}
      </div>
      <ChalkGrain style={{ left: 24, top: 24, width: POSTER.w - 48, height: POSTER.h - 48 }} />
      {/* 분필 받침 */}
      <svg width={POSTER.w} height={POSTER.h} viewBox={`0 0 ${POSTER.w} ${POSTER.h}`} style={{ position: 'absolute', inset: 0 }}>
        <rect x={24} y={572} width={POSTER.w - 48} height={20} fill={CHALK.wood} />
        <rect x={24} y={592} width={POSTER.w - 48} height={8} fill={CHALK.woodDeep} />
        <rect x={210} y={560} width={64} height={12} rx={4} fill={CHALK.white} />
        <rect x={284} y={560} width={48} height={12} rx={4} fill={CHALK.yellow} transform="rotate(-4 308 566)" />
        <rect x={342} y={560} width={38} height={12} rx={4} fill={CHALK.pink} />
        <rect x={870} y={542} width={104} height={15} rx={4} fill={CHALK.woodDeep} />
        <rect x={870} y={556} width={104} height={16} rx={3} fill="#3a3f47" />
      </svg>
    </AbsoluteFill>
  );
};

const PaperPoster = ({ story, kicker, title }: { story: StoryVideoProps['story']; kicker: string; title: string }) => {
  const pal = paperPalette(story.topic?.nutrient ?? null, false);
  const t = fitTitle(title, 470, [76, 66, 58, 50]);
  const lineH = Math.round(t.size * 1.1);
  const cardTop = 128;
  const cardH = 76 + t.lines.length * lineH + 36;
  const icons = coverIcons(story);
  // 식탁 위 소품 — 표지 식탁과 같은 차례(왼쪽·가운데·오른쪽).
  const spots = [
    { x: 772, y: 500, s: 0.54 },
    { x: 880, y: 532, s: 0.62 },
    { x: 972, y: 498, s: 0.46 },
  ] as const;
  return (
    <AbsoluteFill style={{ backgroundColor: pal.stage, fontFamily: FONT, color: pal.ink, overflow: 'hidden' }}>
      <svg width={POSTER.w} height={POSTER.h} viewBox={`0 0 ${POSTER.w} ${POSTER.h}`} style={{ position: 'absolute', inset: 0 }}>
        <Patterns idp="poster" pal={pal} />
        <rect width={POSTER.w} height={POSTER.h} fill="url(#poster-stripes)" />
        <Paper d={tornRect(-12, 452, POSTER.w + 24, 200, { seed: 13, amp: 3.5, step: 9 })} fill="url(#poster-gingham)" lift={1} />
        <g transform={`rotate(-1.5 440 ${cardTop + cardH / 2})`}>
          <Paper d={tornRect(190, cardTop, 520, cardH, { seed: 17, amp: 3.4, step: 8 })} fill={pal.paper} lift={1.6} />
        </g>
        <Note x={206} y={cardTop - 44} text={kicker} size={38} fill={pal.stage} color="#ffffff" font={HAND} weight={700} angle={-4} seed={27} anchor="start" tracking={-0.06} lift={1.2} />
        {icons.map((icon, i) =>
          icon ? (
            <g key={i} transform={`translate(${spots[i]!.x} ${spots[i]!.y}) scale(${spots[i]!.s})`}>
              <Icon icon={icon} fallback="" pal={pal} f={30} v={0} />
            </g>
          ) : null,
        )}
      </svg>
      <div
        style={{
          position: 'absolute',
          left: 226,
          top: cardTop + 48,
          width: 480,
          fontFamily: HAND,
          fontWeight: 700,
          fontSize: t.size,
          lineHeight: `${lineH}px`,
          letterSpacing: '-0.07em',
          transform: 'rotate(-1.5deg)',
          transformOrigin: '220px 0',
        }}
      >
        {t.lines.map((l, i) => (
          <div key={i} style={{ whiteSpace: 'nowrap' }}>
            {l}
          </div>
        ))}
      </div>
      <Grain />
    </AbsoluteFill>
  );
};

// 노선도 — 왼쪽에 역명판(초록 띠의 머리말·표식·제목, 아래 줄에 첫 끼니와 마지막 끼니), 오른쪽에 세로 노선: 이 편의 첫 따라가기
// 장면을 줄인 것(정류장 자리 = 쌓인 값, 기준을 지나면 빨강). 따라가기가 없거나 정류장이 붙으면 고르게 놓은 꾸밈 노선.
const RoutePoster = ({ story, kicker, title }: { story: StoryVideoProps['story']; kicker: string; title: string }) => {
  const journey = story.scenes.find((s): s is Extract<StoryVideoProps['story']['scenes'][number], { type: 'journey' }> => s.type === 'journey') ?? null;
  const labels = journey ? journey.stops.map((s) => s.label) : [];
  const strip = labels.length >= 2;
  const t = fitTitle(title, 470, [80, 70, 62, 54]);
  const lineH = Math.round(t.size * 1.16);
  const plate = { x: 190, y: 78, w: 560, h: 474 };
  const titleTop = plate.y + 84 + Math.max(0, (plate.h - 84 - (strip ? 76 : 0) - t.lines.length * lineH) / 2) - 6;
  // 세로 노선 — 위에서 아래로.
  const line = { x: 880, y0: 120, y1: 500 };
  const span = line.y1 - line.y0;
  const limit = journey && !journey.limit.figure.my ? journey.limit.figure.value : null;
  const totals = journey ? journey.stops.map((s) => s.total) : [];
  const end = totals[totals.length - 1] ?? null;
  const scaled = journey !== null && limit !== null && end !== null && end > 0 && totals.every((v) => v !== null) ? totals.map((v) => line.y0 + ((v ?? 0) / end) * span) : null;
  const usable = scaled !== null && scaled.every((y, i) => y - (i === 0 ? line.y0 : (scaled[i - 1] ?? 0)) >= 64);
  const count = journey ? labels.length : 3;
  const stops: number[] = usable && scaled ? scaled : Array.from({ length: count }, (_, i) => line.y0 + ((i + 1) / count) * span);
  const limitY = usable && limit !== null && end !== null && limit < end ? line.y0 + (limit / end) * span : null;
  const limitLines = journey ? wrapText(journey.limit.label, 26, 86) : [];
  return (
    <AbsoluteFill style={{ backgroundColor: ROUTE.bg, fontFamily: FONT, color: ROUTE.ink, overflow: 'hidden' }}>
      <svg width={POSTER.w} height={POSTER.h} viewBox={`0 0 ${POSTER.w} ${POSTER.h}`} style={{ position: 'absolute', inset: 0 }}>
        {Array.from({ length: 10 }, (_, i) => (
          <path key={`v${i}`} d={`M ${50 + i * 122} 0 V ${POSTER.h}`} stroke={ROUTE.grid} strokeWidth={3} />
        ))}
        {Array.from({ length: 6 }, (_, i) => (
          <path key={`h${i}`} d={`M 0 ${40 + i * 122} H ${POSTER.w}`} stroke={ROUTE.grid} strokeWidth={3} />
        ))}
        {limitY !== null ? <rect x={790} y={limitY} width={240} height={POSTER.h - limitY} fill={ROUTE.zone} /> : null}
        <path d={`M ${line.x} ${line.y0} V ${line.y1}`} stroke={limitY === null ? ROUTE.green : ROUTE.red} strokeWidth={22} strokeLinecap="round" />
        {limitY !== null ? <path d={`M ${line.x} ${line.y0} V ${limitY}`} stroke={ROUTE.green} strokeWidth={22} strokeLinecap="round" /> : null}
        {limitY !== null ? <path d={`M 796 ${limitY} H 1024`} stroke={ROUTE.red} strokeWidth={4} strokeDasharray="5 12" strokeLinecap="round" /> : null}
        <circle cx={line.x} cy={line.y0} r={15} fill="#ffffff" stroke={ROUTE.ink} strokeWidth={6} />
        {stops.map((y, i) => (
          <RouteStation key={i} x={line.x} y={y} r={21} p={1} />
        ))}
        <RouteTrain x={line.x} y={line.y1} scale={0.74} />
      </svg>
      {journey
        ? stops.map((y, i) => (
            <div key={i} style={{ position: 'absolute', left: line.x + 44, top: y - 24, fontSize: 34, lineHeight: '48px', fontWeight: 800, whiteSpace: 'nowrap' }}>
              {labels[i]}
            </div>
          ))
        : null}
      {/* 기준 이름 — 금 바로 위, 길 왼쪽(좁은 자리라 낱말마다 줄을 바꾼다) */}
      {limitY !== null && journey ? (
        <div style={{ position: 'absolute', left: 770, top: limitY - 8 - limitLines.length * 30, width: 86, textAlign: 'right', fontSize: 26, lineHeight: '30px', fontWeight: 800, color: ROUTE.red }}>
          {limitLines.map((l, i) => (
            <div key={i} style={{ whiteSpace: 'nowrap' }}>
              {l}
            </div>
          ))}
        </div>
      ) : null}
      <div
        style={{
          position: 'absolute',
          left: plate.x,
          top: plate.y,
          width: plate.w,
          height: plate.h,
          boxSizing: 'border-box',
          backgroundColor: ROUTE.card,
          border: `7px solid ${ROUTE.ink}`,
          borderRadius: 44,
          boxShadow: '0 12px 0 rgba(20,23,26,0.14)',
          overflow: 'hidden',
        }}
      >
        <div style={{ height: 78, backgroundColor: ROUTE.green, display: 'flex', alignItems: 'center', gap: 16, padding: '0 26px' }}>
          <RouteBadge topic={story.topic?.nutrient ?? null} size={50} inverse />
          <span style={{ color: '#ffffff', fontSize: 36, lineHeight: 1.2, fontWeight: 800, letterSpacing: '-0.02em', whiteSpace: 'nowrap' }}>{kicker}</span>
        </div>
        {strip ? (
          <div style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 70, borderTop: `5px solid ${ROUTE.ink}`, display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0 30px', fontSize: 32, fontWeight: 800, color: ROUTE.gray, whiteSpace: 'nowrap' }}>
            <span>◀ {labels[0]}</span>
            <span style={{ color: ROUTE.ink }}>{labels.slice(1, -1).join(' · ')}</span>
            <span>{labels[labels.length - 1]} ▶</span>
          </div>
        ) : null}
      </div>
      <div style={{ position: 'absolute', left: plate.x + 40, top: titleTop, width: plate.w - 80, fontSize: t.size, lineHeight: `${lineH}px`, fontWeight: 800, letterSpacing: '-0.05em' }}>
        {t.lines.map((l, i) => (
          <div key={i} style={{ whiteSpace: 'nowrap' }}>
            {l}
          </div>
        ))}
      </div>
    </AbsoluteFill>
  );
};

// 밥상 — 왼쪽에 흰 카드(머리말·제목), 오른쪽에 차려진 한 상: 이 편의 첫 한 상 장면의 그릇들(비슷한 크기 — 영상 표지와 같다).
const TablePoster = ({ story, kicker, title }: { story: StoryVideoProps['story']; kicker: string; title: string }) => {
  // 목록 카드는 가운데 840 폭(x 180~1020)만 보인다 — 카드와 쟁반을 그 안쪽에 조금 띄워 둔다.
  const card = { x: 196, y: 88, w: 456, h: 454 };
  const t = fitTitle(title, card.w - 88, [76, 66, 58, 50]);
  const lineH = Math.round(t.size * 1.16);
  const titleTop = card.y + 104 + Math.max(0, (card.h - 104 - 40 - t.lines.length * lineH) / 2);
  return (
    <AbsoluteFill style={{ backgroundColor: TABLE.bg, fontFamily: FONT, color: TABLE.ink, overflow: 'hidden' }}>
      <svg width={POSTER.w} height={POSTER.h} viewBox={`0 0 ${POSTER.w} ${POSTER.h}`} style={{ position: 'absolute', inset: 0 }}>
        {Array.from({ length: 16 }, (_, i) => (
          <path key={i} d={`M ${-400 + i * 120} ${POSTER.h} L ${230 + i * 120} 0`} stroke={TABLE.weave} strokeWidth={5} />
        ))}
        <TableSetting x={678} y={92} w={324} h={446} kinds={settingKinds(story)} cutlery={false} />
      </svg>
      <div style={{ position: 'absolute', left: card.x, top: card.y, width: card.w, height: card.h, backgroundColor: TABLE.card, borderRadius: 44, boxShadow: '0 12px 0 rgba(96,56,8,0.2)' }} />
      <div style={{ position: 'absolute', left: card.x + 44, top: card.y + 38, height: 54, display: 'flex', alignItems: 'center', gap: 12 }}>
        <svg width={40} height={40} viewBox="-20 -20 40 40">
          <circle r={19} fill={TABLE.ink} />
          <circle r={13.5} fill={TABLE.bg} />
        </svg>
        <span style={{ fontSize: 34, lineHeight: 1.2, fontWeight: 800, letterSpacing: '-0.02em', color: TABLE.accent, whiteSpace: 'nowrap' }}>{kicker}</span>
      </div>
      <div style={{ position: 'absolute', left: card.x + 44, top: titleTop, width: card.w - 88, fontSize: t.size, lineHeight: `${lineH}px`, fontWeight: 800, letterSpacing: '-0.05em' }}>
        {t.lines.map((l, i) => (
          <div key={i} style={{ whiteSpace: 'nowrap' }}>
            {l}
          </div>
        ))}
      </div>
    </AbsoluteFill>
  );
};

// 도트 블록 — 왼쪽에 계단 테두리의 글 상자(머리말·제목), 오른쪽에 블록이 들쭉날쭉 쌓인 판: 이 편의 첫 칸 채우기 장면의 항목 색
// (영상 표지와 같은 꾸밈 더미 — 값을 나타내지 않는다).
const PIXEL_HEAP = { cell: 25, gap: 5, rows: 10 } as const;
const PixelPoster = ({ story, kicker, title }: { story: StoryVideoProps['story']; kicker: string; title: string }) => {
  // 목록 카드는 가운데 840 폭(x 180~1020)만 보인다 — 글 상자와 판을 그 안쪽에 조금 띄워 둔다.
  // 글 상자의 테두리(8px)까지 x 184~670, 판의 테두리까지 x 682~1015.
  const card = { x: 192, y: 92, w: 470, h: 446 };
  const t = fitTitle(title, card.w - 80, [72, 64, 56, 50]);
  const lineH = Math.round(t.size * 1.16);
  const titleTop = card.y + 100 + Math.max(0, (card.h - 100 - 36 - t.lines.length * lineH) / 2);
  const side = BOARD_COLS * PIXEL_HEAP.cell + (BOARD_COLS - 1) * PIXEL_HEAP.gap;
  return (
    <PixelGround>
      <svg width={POSTER.w} height={POSTER.h} viewBox={`0 0 ${POSTER.w} ${POSTER.h}`} style={{ position: 'absolute', inset: 0 }}>
        <PixelHeap x={701} y={(POSTER.h - side) / 2} cell={PIXEL_HEAP.cell} gap={PIXEL_HEAP.gap} rows={PIXEL_HEAP.rows} blocks={heapBlocks(story, heapSpots(PIXEL_HEAP.rows).length)} />
      </svg>
      <div style={{ position: 'absolute', left: card.x, top: card.y, width: card.w, height: card.h, backgroundColor: PIXEL.panel, ...pixelFrame() }} />
      <div style={{ position: 'absolute', left: card.x + 40, top: card.y + 36, height: 52, display: 'flex', alignItems: 'center', gap: 14 }}>
        <svg width={36} height={36} viewBox="0 0 36 36">
          <Block x={0} y={0} size={36} color={PIXEL.yellow} />
        </svg>
        <span style={{ fontSize: 34, lineHeight: 1.2, fontWeight: 800, letterSpacing: '-0.02em', color: PIXEL.yellow, whiteSpace: 'nowrap' }}>{kicker}</span>
      </div>
      <div style={{ position: 'absolute', left: card.x + 40, top: titleTop, width: card.w - 80, fontSize: t.size, lineHeight: `${lineH}px`, fontWeight: 800, letterSpacing: '-0.05em', color: PIXEL.ink }}>
        {t.lines.map((l, i) => (
          <div key={i} style={{ whiteSpace: 'nowrap' }}>
            {l}
          </div>
        ))}
      </div>
    </PixelGround>
  );
};

// 바다 — 수면에서 바닥까지를 한 장에. 왼쪽에 제목, 오른쪽에 그 편의 음식 넷이 제 깊이(기준 대비 %)에 살고 기준선이 가로지른다.
// 물과 생물은 바다 화면(MealStorySea)과 같은 그림이다 — 물은 WebGL 셰이더라 못 쓰는 크롬이면 같은 물빛의 그러데이션이 보인다.
const SEA = { surface: 112, limitY: 470, x: [728, 908], scale: 0.9, at: 6.2 } as const;
const SeaPoster = ({ story, kicker, title }: { story: StoryVideoProps['story']; kicker: string; title: string }) => {
  const dive = story.scenes.find((s): s is Extract<StoryVideoProps['story']['scenes'][number], { type: 'dive' }> => s.type === 'dive') ?? null;
  // 머리말과 제목은 수면과 기준선 사이에 든다 — 세 줄이면 글씨가 더 작아진다.
  const room = SEA.limitY - SEA.surface - 62;
  const blockOf = (size: number, lines: number) => 58 + lines * Math.round(size * 1.06);
  const t = [120, 108, 96, 84, 72, 62, 54].map((size) => fitTitle(title, 420, [size])).find((it, i, all) => i === all.length - 1 || (it.lines.length <= 3 && blockOf(it.size, it.lines.length) <= room))!;
  const lineH = Math.round(t.size * 1.06);
  const top = SEA.surface + 36 + Math.max(0, (room - blockOf(t.size, t.lines.length)) / 2);
  const k = (SEA.limitY - SEA.surface) / LIMIT_DEPTH;
  const depths = Array.from({ length: 9 }, (_, i) => (i / 8) * ((POSTER.h - SEA.surface) / k));
  const water = useCallback(
    (canvas: HTMLCanvasElement | null) => {
      const sea = canvas ? createWater(canvas, true) : null;
      sea?.resize(POSTER.w, POSTER.h, 1);
      sea?.draw(SEA.at, { w: POSTER.w, h: POSTER.h, scroll: 0, k, surface: SEA.surface, lamp: 0 });
    },
    [k],
  );
  const life = useCallback(
    (canvas: HTMLCanvasElement | null) => {
      const c = canvas?.getContext('2d');
      if (!c || !dive) return;
      const b = createBrush(c);
      // 기준선 — 바다 화면처럼 번지는 빛 위의 물결치는 점선.
      c.fillStyle = b.lin(0, SEA.limitY - 46, 0, SEA.limitY + 46, [0, 'rgba(255,110,84,0)'], [0.5, 'rgba(255,110,84,.34)'], [1, 'rgba(255,110,84,0)']);
      c.fillRect(0, SEA.limitY - 46, POSTER.w, 92);
      c.beginPath();
      for (let x = 0; x <= POSTER.w; x += 10) c.lineTo(x, SEA.limitY + Math.sin(x * 0.02) * 3.4);
      c.strokeStyle = '#ff8d76';
      c.lineWidth = 4;
      c.setLineDash([18, 14]);
      c.stroke();
      c.setLineDash([]);
      posterFoods(dive.items.map((it) => it.percent)).forEach((index, i) => {
        const it = dive.items[index]!;
        c.save();
        c.translate(SEA.x[i % 2]!, SEA.surface + ((it.percent ?? 0) / 100) * (SEA.limitY - SEA.surface));
        c.scale(SEA.scale, SEA.scale);
        drawCreature(b, it.creature, { t: SEA.at, phase: i * 1.37, facing: -1, deep: it.over ? 1 : 0 });
        c.restore();
      });
    },
    [dive],
  );
  return (
    <AbsoluteFill
      style={{
        background: `linear-gradient(#bfe4ea 0px, #fff1d6 ${SEA.surface}px, ${depths.map((d) => `${waterColor(d)} ${Math.round(SEA.surface + d * k)}px`).join(', ')})`,
        fontFamily: FONT,
        color: '#ffffff',
        overflow: 'hidden',
      }}
    >
      <canvas ref={water} width={POSTER.w} height={POSTER.h} style={{ position: 'absolute', inset: 0 }} />
      <canvas ref={life} width={POSTER.w} height={POSTER.h} style={{ position: 'absolute', inset: 0 }} />
      <div style={{ position: 'absolute', left: 200, top, fontSize: 38, lineHeight: '46px', fontWeight: 800, letterSpacing: '-0.02em', whiteSpace: 'nowrap', textShadow: '0 2px 16px rgba(2,40,70,0.45)' }}>{kicker}</div>
      <div style={{ position: 'absolute', left: 196, top: top + 58, width: 480, fontSize: t.size, lineHeight: `${lineH}px`, fontWeight: 850, letterSpacing: '-0.05em', textShadow: '0 4px 28px rgba(2,40,70,0.45)' }}>
        {t.lines.map((l, i) => (
          <div key={i} style={{ whiteSpace: 'nowrap' }}>
            {l}
          </div>
        ))}
      </div>
      {dive && dive.limit.figure.value !== null ? (
        <div style={{ position: 'absolute', left: 202, top: SEA.limitY + 22, fontSize: 36, lineHeight: '44px', fontWeight: 800, letterSpacing: '-0.02em', color: '#ffb4a2', whiteSpace: 'nowrap' }}>
          {dive.limit.label} {formatAmount(dive.limit.figure.value, dive.limit.figure.unit)}
          {dive.limit.figure.unit}
        </div>
      ) : null}
    </AbsoluteFill>
  );
};

/** 그림 표지 한 장 — 그 편의 그림체로. 입력은 영상과 같은 JSON(export:meal-story). */
export const Poster = ({ story }: StoryVideoProps) => {
  const cover = story.scenes.find((s) => s.type === 'cover');
  const kicker = cover?.type === 'cover' ? cover.kicker : story.title;
  const title = cover?.type === 'cover' ? cover.title : story.title;
  if (story.look === 'chalk') return <ChalkPoster kicker={kicker} title={title} topic={story.topic?.nutrient ?? null} />;
  if (story.look === 'route') return <RoutePoster story={story} kicker={kicker} title={title} />;
  if (story.look === 'table') return <TablePoster story={story} kicker={kicker} title={title} />;
  if (story.look === 'pixel') return <PixelPoster story={story} kicker={kicker} title={title} />;
  if (story.look === 'sea') return <SeaPoster story={story} kicker={kicker} title={title} />;
  return <PaperPoster story={story} kicker={kicker} title={title} />;
};
