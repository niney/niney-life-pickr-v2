import type { CSSProperties } from 'react';
import type { MealStorySceneType, MealStoryType } from '@repo/api-contract';
import { Easing } from 'remotion';
import { balancedLines, clamp, titleLines } from '../layout';

// 도트 블록 그림체의 색·자리 계산(컴포넌트 없음 — 빠른 새로고침이 컴포넌트 파일만 다시 그리게). 그림은 kit.tsx 와 장면 파일.

export const PIXEL = {
  bg: '#221f4d',
  /** 바탕의 모눈. */
  grid: 'rgba(255,255,255,0.055)',
  /** 글 상자의 바탕. */
  panel: '#14123a',
  frame: '#ffffff',
  ink: '#ffffff',
  /** 보조 글 — 바탕·글 상자 위 대비 9:1 안팎. */
  soft: 'rgba(255,255,255,0.76)',
  yellow: '#ffd23f',
  /** 넘친 칸·'많음' 도장. */
  red: '#ff5263',
  ok: '#9be564',
  /** 빈 칸. */
  empty: 'rgba(255,255,255,0.11)',
} as const;

/** 계단 모양 테두리 — 네 변에만 띠를 둘러 모서리가 한 칸 비어 보인다(도트 그림의 테두리). 글 상자(div)에 쓴다. */
export const pixelFrame = (color: string = PIXEL.frame, width = 8): CSSProperties => ({
  boxShadow: `0 -${width}px 0 ${color}, 0 ${width}px 0 ${color}, -${width}px 0 0 ${color}, ${width}px 0 0 ${color}`,
});

/** 떨어지는 블록의 빠르기 — 점점 빨라진다. */
export const FALL = Easing.in(Easing.quad);

/** 항목마다의 블록 색 — 원고의 항목 차례대로 돌려 쓴다(넘침의 빨강과 헷갈리지 않게 분홍·주황은 뒤쪽). */
const BLOCK_COLORS = ['#4dd6e8', '#ffd23f', '#9be564', '#b79bff', '#ff8fb8', '#ff9a3c'] as const;
export const blockColor = (i: number): string => BLOCK_COLORS[((i % BLOCK_COLORS.length) + BLOCK_COLORS.length) % BLOCK_COLORS.length]!;

/** 글·그림을 놓는 자리 — 왼쪽 끝·너비, 머리 글 상자의 위 끝, 아래 덧말의 아래 끝. */
export const PIXEL_AREA = { left: 68, width: 944, top: 72, bottom: 1880 } as const;

// 도트 블록 그림체가 그리는 장면 — 표지·큰 숫자·칸 채우기·목록·마무리. 레시피 장면과 견주기(막대·줄 세우기)·따라가기·한 상은 없다:
// 원고가 도트 블록을 고르고 그 장면을 쓰면 서버 점검이 막는다(friendly meal-story.defs 의 MEAL_STORY_LOOK_SCENES — 같은 목록).
// 혹시 들어오면 그 장면만 다른 그림체로 그린다(StoryVideo).
const DRAWS: readonly MealStorySceneType['type'][] = ['cover', 'stat', 'board', 'list', 'outro'];

export const pixelDraws = (scene: MealStorySceneType): boolean => DRAWS.includes(scene.type);

/** 머리 글 상자 — 머리말 줄의 높이, 위아래 여백. */
export const PIXEL_HEAD = { padTop: 22, kicker: 58, padBottom: 30 } as const;

/** 장면 머리 제목의 글씨·줄 — 두 줄까지는 기본 크기, 길면 줄인다(원고 한도 32자까지 세 줄 안). */
export const pixelHeading = (title: string) => {
  let size = 80;
  let lines = titleLines(title, size, 850);
  if (lines.length > 2) {
    size = 70;
    lines = titleLines(title, size, 850);
  }
  if (lines.length > 3) {
    size = 60;
    lines = titleLines(title, size, 850);
  }
  const lineH = Math.round(size * 1.16);
  const h = PIXEL_HEAD.padTop + PIXEL_HEAD.kicker + lines.length * lineH + PIXEL_HEAD.padBottom;
  return { size, lineH, lines: lines.map((l) => l.join(' ')), h, bottom: PIXEL_AREA.top + h };
};

export const PIXEL_NOTE = { size: 34, lineH: 46 } as const;

/** 아래 덧말의 줄과 자리 — 바닥에서부터 쌓는다. */
export const pixelNoteLayout = (note: string | null) => {
  const lines = note ? balancedLines(`※ ${note}`, PIXEL_NOTE.size, 920) : [];
  const h = lines.length * PIXEL_NOTE.lineH;
  return { lines, h, top: PIXEL_AREA.bottom - h };
};
export type PixelNoteLayout = ReturnType<typeof pixelNoteLayout>;

type BoardScene = Extract<MealStorySceneType, { type: 'board' }>;

/** 판은 한 줄에 열 칸 — n 번째 블록(0부터)의 자리. 줄은 아래에서부터 센다(0 = 맨 아래 줄). */
export const BOARD_COLS = 10;
export const cellAt = (n: number): { col: number; row: number } => ({ col: n % BOARD_COLS, row: Math.floor(n / BOARD_COLS) });

/** 칸 채우기 장면의 머리 아래 — 잣대 이름표(어떤 값인지)와 판의 잣대 한 줄('한 칸 = 1g …'), 그 아래부터 판. 머리 글 상자의 아래 끝에서 잰다. */
export const BOARD_HEAD = { basisDy: 30, scaleDy: 100, scaleH: 46, bodyDy: 166 } as const;

/** 쌓는 판 — 판 위 끝과 넘친 블록 사이의 띠(기준 이름표가 놓인다), 넘친 블록을 그리는 줄 수(더 넘치면 '+N칸' — 그 글의 높이), 합계 상자의 높이. */
export const STACK = { band: 86, overRows: 3, moreH: 56, panelH: 150 } as const;

/** 쌓는 판의 블록 — 항목 차례대로 칸을 채운다(블록마다 어느 항목인지). 칸 수를 모르는 항목은 건너뛴다. */
export const stackBlocks = (scene: BoardScene): number[] => scene.items.flatMap((it, i) => Array.from({ length: Math.max(0, it.cells ?? 0) }, () => i));

/**
 * 쌓는 판(큰 판 하나)의 자리 — 아래에서부터 덧말, 합계 상자, 항목 이름표(한 줄씩), 판, 판 위의 띠(기준 이름표), 그 위가 넘친 블록이
 * 쌓이는 자리. 칸의 크기는 판의 줄 수와 넘친 줄 수가 자리에 들도록 정한다.
 */
export const boardStackLayout = (scene: BoardScene, headBottom: number) => {
  const note = pixelNoteLayout(scene.note);
  const rows = Math.max(1, Math.ceil(scene.cells / BOARD_COLS));
  const panelTop = (note.h ? note.top - 34 : PIXEL_AREA.bottom) - 8 - STACK.panelH;
  // 항목 이름표 한 줄(이름·값, 그 아래 한 줄 말) — 항목이 넷을 넘으면 조금 촘촘하게.
  const legendRowH = scene.items.length > 4 ? 88 : 104;
  const legendH = scene.items.length * legendRowH;
  const top = headBottom + BOARD_HEAD.bodyDy;
  const blocks = stackBlocks(scene);
  const over = Math.max(0, blocks.length - scene.cells);
  const overRows = Math.min(STACK.overRows, Math.ceil(over / BOARD_COLS));
  /** 그리는 블록 수 — 판의 칸과 넘친 줄(셋까지). 그보다 더 넘친 블록은 '+N칸'으로 적는다(그 글 한 줄의 자리를 위에 둔다). */
  const drawn = Math.min(blocks.length, scene.cells + STACK.overRows * BOARD_COLS);
  const hidden = blocks.length - drawn;
  const moreH = hidden > 0 ? STACK.moreH : 0;
  // 칸의 크기 — 판과 넘친 줄이 머리 아래 자리(이름표·합계 상자를 뺀)에 들도록.
  const room = panelTop - 34 - legendH - 44 - top - STACK.band - moreH;
  const pitch = Math.floor(room / (rows + overRows));
  const gap = pitch >= 56 ? 8 : 4;
  const cell = clamp(pitch - gap, 16, 84);
  const w = BOARD_COLS * cell + (BOARD_COLS - 1) * gap;
  const h = rows * cell + (rows - 1) * gap;
  const x = Math.round((1080 - w) / 2);
  // 칸이 가장 큰 크기에 걸려 자리가 남으면 판·이름표·합계 상자를 한 묶음으로 올려 가운데 쪽에 둔다.
  const lift = clamp((room - (rows + overRows) * (cell + gap)) / 2, 0, 150);
  const boardBottom = panelTop - 34 - legendH - 44 - lift;
  const y = boardBottom - h;
  return {
    note,
    panelTop: panelTop - lift,
    legendTop: boardBottom + 44,
    legendRowH,
    board: { x, y, w, h, cell, gap, rows },
    blocks,
    drawn,
    hidden,
    /** 넘친 블록이 쌓인 자리의 위 끝(넘친 것이 없으면 띠의 위 끝). */
    overTop: y - STACK.band - overRows * (cell + gap),
    /** n 번째 블록의 왼쪽 위(줄은 아래에서부터 — 판을 넘으면 띠를 건너 판 위로 올라간다). */
    spot: (n: number) => {
      const { col, row } = cellAt(n);
      return { x: x + col * (cell + gap), y: boardBottom - cell - row * (cell + gap) - (row >= rows ? STACK.band : 0) };
    },
  };
};
export type BoardStackLayout = ReturnType<typeof boardStackLayout>;

/** 따로 세는 판의 타일 안 — 안쪽 여백, 이름 줄·옆 글 줄·한 줄 말의 높이. */
export const TILE = { pad: 22, name: 56, sub: 44, says: 48, value: 84 } as const;

/**
 * 따로 세는 판(작은 판 여럿)의 자리 — 다섯부터는 두 칸씩 놓는 타일(이름과 값, 옆 글, 작은 판, 한 줄 말을 위에서 아래로), 셋까지는
 * 한 줄에 하나(왼쪽에 글, 오른쪽에 판), 넷은 자리가 되면 한 줄에 하나. 칸의 크기는 타일 너비와 남는 높이에 맞춘다.
 */
export const boardTilesLayout = (scene: BoardScene, headBottom: number) => {
  const note = pixelNoteLayout(scene.note);
  const n = scene.items.length;
  const top = headBottom + BOARD_HEAD.bodyDy;
  const bottom = (note.h ? note.top - 34 : PIXEL_AREA.bottom) - 8;
  const colGap = 40;
  const rowGap = 40;
  const sideH = TILE.name + TILE.sub + TILE.value + TILE.says;
  // 넷은 한 줄에 하나씩 놓을 자리가 되면 그렇게(판이 더 크다), 모자라면 두 칸씩.
  const cols = n <= 3 || (n === 4 && (bottom - top - 3 * rowGap) / 4 >= TILE.pad * 2 + sideH) ? 1 : 2;
  const tileRows = Math.ceil(n / cols);
  const tileW = (PIXEL_AREA.width - (cols - 1) * colGap) / cols;
  const rows = Math.max(1, Math.ceil(scene.cells / BOARD_COLS));
  const availH = (bottom - top - (tileRows - 1) * rowGap) / tileRows;
  const gap = 4;
  // 두 칸 타일은 글(이름·옆 글·한 줄 말)이 판의 위아래에, 한 칸 타일은 글이 판의 왼쪽에 놓인다.
  const textH = cols === 2 ? TILE.name + TILE.sub + 10 + 12 + TILE.says : 0;
  const textW = cols === 1 ? 390 : 0;
  const byWidth = (tileW - TILE.pad * 2 - textW - (BOARD_COLS - 1) * gap) / BOARD_COLS;
  const byHeight = (availH - TILE.pad * 2 - textH - (rows - 1) * gap) / rows;
  const cell = clamp(Math.floor(Math.min(byWidth, byHeight)), 12, cols === 1 ? 44 : 40);
  const boardW = BOARD_COLS * cell + (BOARD_COLS - 1) * gap;
  const boardH = rows * cell + (rows - 1) * gap;
  const tileH = Math.min(availH, TILE.pad * 2 + (cols === 2 ? textH + boardH : Math.max(boardH, sideH)));
  const stackH = tileRows * tileH + (tileRows - 1) * rowGap;
  const stackTop = top + clamp((bottom - top - stackH) / 2, 0, 170);
  return {
    note,
    cols,
    tileW,
    tileH,
    board: { w: boardW, h: boardH, cell, gap, rows },
    /** i 번째 타일의 왼쪽 위 — 홀로 남은 마지막 타일은 가운데에 놓는다. */
    tile: (i: number) => {
      const alone = cols === 2 && n % 2 === 1 && i === n - 1;
      return { x: alone ? (1080 - tileW) / 2 : PIXEL_AREA.left + (i % cols) * (tileW + colGap), y: stackTop + Math.floor(i / cols) * (tileH + rowGap) };
    },
  };
};
export type BoardTilesLayout = ReturnType<typeof boardTilesLayout>;

/**
 * 큰 숫자 장면에 곁들이는 빈 판 — 그 장면의 기준 숫자가 하나이고 이 편의 칸 채우기 판이 바로 그 숫자를 판으로 놓은 것이면
 * (값·단위가 같다) 숫자 아래에 그 판을 빈 칸으로 그린다. 아니면 null.
 */
export const statBoard = (story: Pick<MealStoryType, 'scenes'>, scene: Extract<MealStorySceneType, { type: 'stat' }>): BoardScene | null => {
  if (scene.figures.length !== 1) return null;
  const fig = scene.figures[0]!.figure;
  if (fig.my || fig.value === null) return null;
  const board = story.scenes.find((s) => s.type === 'board' && s.limit.figure.value === fig.value && s.limit.figure.unit === fig.unit);
  return board?.type === 'board' ? board : null;
};

// 표지·마무리·그림 표지의 블록 더미 — 칸마다 쌓인 높이가 다른 들쭉날쭉한 더미(줄 수에 대한 비율).
const SKYLINE = [0.6, 1, 0.8, 1, 0.4, 0.8, 0.6, 1, 0.8, 0.6] as const;

/** 더미의 블록 자리 — rows 줄짜리 판 안에 아래 줄부터 쌓는다(칸마다 SKYLINE 높이까지). */
export const heapSpots = (rows: number): { col: number; row: number }[] => {
  const heights = SKYLINE.map((s) => Math.max(1, Math.round(rows * s)));
  const out: { col: number; row: number }[] = [];
  for (let row = 0; row < rows; row++) for (let col = 0; col < BOARD_COLS; col++) if ((heights[col] ?? 0) > row) out.push({ col, row });
  return out;
};

/**
 * 더미의 블록 색(블록마다 어느 항목인지) — 그 편의 첫 칸 채우기 장면의 항목들이 칸 수의 비율대로 띠를 이룬다. 칸 채우기가 없는
 * 편(또는 칸 수를 모르는 편)은 세 가지 색을 고르게 쌓은 꾸밈 더미.
 */
export const heapBlocks = (story: Pick<MealStoryType, 'scenes'>, count: number): number[] => {
  const board = story.scenes.find((s) => s.type === 'board');
  const cells = board?.type === 'board' ? board.items.map((it) => Math.max(0, it.cells ?? 0)) : [];
  const weights = cells.some((c) => c > 0) ? cells : [1, 1, 1];
  const sum = weights.reduce((s, w) => s + w, 0);
  return Array.from({ length: count }, (_, k) => {
    const at = ((k + 0.5) / count) * sum;
    let acc = 0;
    for (let i = 0; i < weights.length; i++) {
      acc += weights[i]!;
      if (at < acc) return i;
    }
    return weights.length - 1;
  });
};
