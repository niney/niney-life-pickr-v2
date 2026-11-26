import type { MealStorySceneType } from '@repo/api-contract';
import { titleLines, wrapText } from '../layout';

// 노선도 그림체의 색·자리 계산(컴포넌트 없음 — 빠른 새로고침이 컴포넌트 파일만 다시 그리게). 그림은 kit.tsx 와 장면 파일.

export const ROUTE = {
  bg: '#f6f5ef',
  grid: '#e9e7de',
  ink: '#14171a',
  /** 보조 글 — 바탕 위 대비 5.5:1 안팎. */
  gray: '#5f646c',
  card: '#ffffff',
  /** 기준 안 — 지나온 길·표식. */
  green: '#0b9a69',
  /** 기준을 넘은 뒤 — 지나온 길·값. */
  red: '#e2463f',
  /** 아직 가지 않은 길. */
  track: '#dcdbd1',
  /** 전광판의 글. */
  amber: '#ffc247',
  /** 기준을 넘은 구역의 바탕. */
  zone: 'rgba(226,70,63,0.08)',
} as const;

/** 글·그림을 놓는 자리 — 왼쪽 끝·너비, 머리 역명판의 위 끝, 아래 덧말의 아래 끝. */
export const ROUTE_AREA = { left: 60, width: 960, top: 64, bottom: 1880 } as const;

// 노선도 그림체가 그리는 장면 — 표지·큰 숫자·따라가기·목록·마무리. 레시피 장면(재료·만드는 법·영양정보)과 견주기(막대·줄 세우기)는
// 없다: 원고가 노선도를 고르고 그 장면을 쓰면 서버 점검이 막는다(friendly meal-story.defs 의 MEAL_STORY_LOOK_SCENES — 같은 목록).
// 혹시 들어오면 그 장면만 종이 오리기로 그린다(StoryVideo).
const DRAWS: readonly MealStorySceneType['type'][] = ['cover', 'stat', 'journey', 'list', 'outro'];

export const routeDraws = (scene: MealStorySceneType): boolean => DRAWS.includes(scene.type);

// 역명판의 동그라미 표식 — 주제의 짧은 이름(나트륨 Na).
const MARKS: Readonly<Record<string, string>> = { sodium: 'Na', potassium: 'K', calcium: 'Ca', vitaminC: 'C', fiber: '섬유', kcal: '열량', sugar: '당' };

export const routeMark = (topic: string | null): string => (topic ? MARKS[topic] : undefined) ?? '식단';

/** 머리 역명판 — 위 띠(표식 + 머리말)의 높이, 그 아래 제목의 위아래 여백. */
export const ROUTE_HEAD = { band: 96, padTop: 30, padBottom: 34 } as const;

/** 장면 머리 제목의 글씨·줄 — 두 줄까지는 기본 크기, 길면 줄인다(원고 한도 32자까지 세 줄 안). */
export const routeHeading = (title: string) => {
  let size = 84;
  let lines = titleLines(title, size, 860);
  if (lines.length > 2) {
    size = 72;
    lines = titleLines(title, size, 860);
  }
  if (lines.length > 3) {
    size = 62;
    lines = titleLines(title, size, 860);
  }
  const lineH = Math.round(size * 1.16);
  const h = ROUTE_HEAD.band + ROUTE_HEAD.padTop + lines.length * lineH + ROUTE_HEAD.padBottom;
  return { size, lineH, lines: lines.map((l) => l.join(' ')), h, bottom: ROUTE_AREA.top + h };
};

/** 표지·마무리 역명판의 큰 제목 — 세 줄까지는 가장 큰 글씨, 넘으면 줄인다. */
export const routeTitle = (title: string, width: number, sizes: readonly number[]) => {
  let size = sizes[0] ?? 100;
  let lines = titleLines(title, size, width);
  for (const s of sizes) {
    size = s;
    lines = titleLines(title, s, width);
    if (lines.length <= 3) break;
  }
  return { size, lineH: Math.round(size * 1.18), lines: lines.map((l) => l.join(' ')) };
};

export const ROUTE_NOTE = { size: 34, lineH: 46 } as const;

/** 글을 같은 줄 수로 고르게 나눈다 — 마지막 줄에 낱말 하나만 떨어지지 않게, 줄 수가 늘지 않는 가장 좁은 너비로 다시 나눈다. */
const balancedLines = (text: string, size: number, maxWidth: number): string[] => {
  const lines = wrapText(text, size, maxWidth);
  for (let width = Math.round(maxWidth * 0.5); width < maxWidth; width += 20) {
    const narrow = wrapText(text, size, width);
    if (narrow.length === lines.length) return narrow;
  }
  return lines;
};

/** 아래 덧말의 줄과 자리 — 바닥에서부터 쌓는다. */
export const routeNoteLayout = (note: string | null) => {
  const lines = note ? balancedLines(`※ ${note}`, ROUTE_NOTE.size, 920) : [];
  const h = lines.length * ROUTE_NOTE.lineH;
  return { lines, h, top: ROUTE_AREA.bottom - h };
};
export type RouteNoteLayout = ReturnType<typeof routeNoteLayout>;

type JourneyScene = Extract<MealStorySceneType, { type: 'journey' }>;

/**
 * 따라가기의 자리 — 길은 왼쪽에서 아래로 내려가고(기준을 넘으면 jog 만큼 비스듬히 오른쪽 길 xB 로 옮겨 탄다), 정류장 카드는 오른쪽,
 * 기준 이름은 길 왼쪽, 전광판(쌓인 값과 한 줄 말)은 아래.
 */
export const JOURNEY_MAP = { xA: 250, xB: 340, jog: 90, cardX: 420, cardW: 600, gap: 14, versusH: 112, boardH: 190, track: 30 } as const;

// 정류장 카드 — 자리가 넉넉하면 큰 것, 정류장이 많거나 제목·덧말이 길어 길이 짧으면 낮은 것.
const CARD_PRESETS = [
  { h: 204, pad: 20, name: 58 },
  { h: 184, pad: 10, name: 58 },
  { h: 172, pad: 10, name: 48 },
] as const;

/**
 * 따라가기 장면의 자리 계산. 길 위의 거리가 곧 쌓인 값이다 — 가장 먼 곳(이 하루의 끝·견줄 하루의 끝·기준)이 길의 아래 끝에 온다.
 * 값을 하나라도 모르면(쌓인 값이 빈다) 정류장을 고르게 놓고 기준 금은 긋지 않는다.
 * 카드는 정류장 높이에 놓되 서로 겹치면 아래로 밀고, 바닥을 넘으면 위로 당긴다(작은 끼니가 이어져 정류장이 붙을 때).
 */
export const journeyLayout = (scene: JourneyScene, headBottom: number) => {
  const { xA, xB, jog, gap, versusH, boardH } = JOURNEY_MAP;
  const note = routeNoteLayout(scene.note);
  const boardTop = (note.h ? note.top - 18 : ROUTE_AREA.bottom) - boardH;
  const top = headBottom + 110;
  const bottom = boardTop - 34;
  const n = scene.stops.length;
  const limit = scene.limit.figure.my ? null : scene.limit.figure.value;
  const end = scene.stops[n - 1]?.total ?? null;
  const known = limit !== null && limit > 0 && end !== null && scene.stops.every((s) => s.total !== null);
  const versus = known ? scene.versus : null;
  const span = known ? Math.max(end ?? 0, versus?.total ?? 0, (limit ?? 0) * 1.06) : 1;
  const trackTop = top + 26;
  const trackBottom = bottom - 36;
  const yOf = (value: number): number => trackTop + (value / span) * (trackBottom - trackTop);
  const yLimit = known ? yOf(limit ?? 0) : null;
  const stopsY = scene.stops.map((s, i) => (known ? yOf(s.total ?? 0) : trackTop + ((i + 1) / n) * (trackBottom - trackTop)));
  const versusY = versus ? yOf(versus.total) : null;
  const xAt = (y: number): number => (yLimit === null || y <= yLimit ? xA : y >= yLimit + jog ? xB : xA + (y - yLimit));
  /** 길의 한 구간(y 에서 y 까지)을 꺾이는 곳까지 넣은 점 목록으로 — polyline 의 points. */
  const path = (fromY: number, toY: number): string => {
    const bends = yLimit === null ? [] : [yLimit, yLimit + jog].filter((y) => y > fromY && y < toY);
    return [fromY, ...bends, toY].map((y) => `${xAt(y).toFixed(1)},${y.toFixed(1)}`).join(' ');
  };

  const need = (h: number) => n * h + (n - 1) * gap + (versusY === null ? 0 : versusH + gap);
  const preset = CARD_PRESETS.find((p) => need(p.h) <= bottom - top) ?? CARD_PRESETS[CARD_PRESETS.length - 1]!;
  const items = [...stopsY.map((y) => ({ y, h: preset.h as number })), ...(versusY === null ? [] : [{ y: versusY, h: versusH as number }])];
  const order = items.map((_, i) => i).sort((a, b) => items[a]!.y - items[b]!.y);
  const centers = items.map((it) => it.y);
  let edge = top - gap;
  for (const i of order) {
    const it = items[i]!;
    centers[i] = Math.max(it.y, edge + gap + it.h / 2);
    edge = centers[i]! + it.h / 2;
  }
  edge = bottom + gap;
  for (const i of [...order].reverse()) {
    const it = items[i]!;
    centers[i] = Math.min(centers[i]!, edge - gap - it.h / 2);
    edge = centers[i]! - it.h / 2;
  }

  return {
    note,
    boardTop,
    basisTop: headBottom + 22,
    top,
    bottom,
    trackTop,
    known,
    limit: known ? limit : null,
    yLimit,
    stopsY,
    versus,
    versusY,
    xAt,
    path,
    card: preset,
    /** 정류장 카드의 가운데 높이(정류장 차례대로). */
    cardY: centers.slice(0, n),
    versusCardY: versusY === null ? null : (centers[n] ?? null),
  };
};
export type JourneyLayout = ReturnType<typeof journeyLayout>;
