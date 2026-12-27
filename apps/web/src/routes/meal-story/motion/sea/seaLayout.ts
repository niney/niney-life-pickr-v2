import type { MealStoryCreatureType, MealStorySceneType } from '@repo/api-contract';
import { shareText } from '../layout';

// 바다 그림체(look: sea)의 자리 계산 — 그림도 화면도 모르는 순수 함수(테스트가 이것을 본다). 바다는 재생하는 영상이 아니라 스크롤한
// 만큼 내려가는 화면이다: 음식은 값(한 그릇의 나트륨)만큼 깊은 곳에 놓이고, 눈금은 직선이다(두 배 짜면 두 배 깊다).
// 깊이의 단위는 '기준(하루 기준)을 2,300 으로 본 값' — 나트륨이면 mg 그대로이고, 다른 영양소도 기준선이 같은 깊이에 온다. 물빛·
// 빛줄기·깊은 곳의 어둠이 모두 이 단위로 정해져 있다.

export type DiveScene = Extract<MealStorySceneType, { type: 'dive' }>;

export const LIMIT_DEPTH = 2300;

/** 값 → 깊이. limit = 기준 값(같은 단위). */
export const toDepth = (value: number, limit: number): number => (value / limit) * LIMIT_DEPTH;

export const clamp = (v: number, min: number, max: number): number => Math.min(max, Math.max(min, v));

/** 바다가 놓이는 틀 — 창(보이는 자리)의 크기에서 정한다. */
export interface SeaFrame {
  w: number;
  h: number;
  wide: boolean;
  /** 깊이 1 이 몇 px 인지. */
  k: number;
  /** 수면의 y(바다 맨 위에서). */
  surface: number;
  /** 가운데 x, 생물의 가운데가 거기서 좌우로 떨어진 거리, 생물의 배율. */
  cx: number;
  off: number;
  scale: number;
}

/** 제목의 위 끝 — 창 높이의 이만큼에서. */
const TITLE_AT = 0.27;
/** 제목(머리말·큰 글·두 줄 설명·화살표)의 높이 — 큰 글의 크기는 화면 너비를 따른다(mealStorySea.css 의 .msd-title). */
const titleHeight = (w: number): number => 128 + clamp(w * 0.14, 50, 87);

export const titleY = (f: Pick<SeaFrame, 'h'>): number => f.h * TITLE_AT;

export const seaFrame = (w: number, h: number): SeaFrame => {
  const wide = w >= 720;
  const scale = wide ? 1.36 : clamp(w / 390, 0.82, 1.15) * 0.94;
  return {
    w,
    h,
    wide,
    k: wide ? 3.9 : 3.1,
    // 수면은 창의 아래쪽에 — 아주 낮은 창(가로로 눕힌 휴대폰)에서는 수면의 음식이 제목과 겹치지 않게 그 아래로 내린다.
    surface: Math.max(h * 0.7, h * TITLE_AT + titleHeight(w) + 62 * scale),
    cx: w / 2,
    off: wide ? 176 : Math.min(98, w * 0.25),
    scale,
  };
};

export const depthY = (f: SeaFrame, depth: number): number => f.surface + depth * f.k;

/** 창 가운데의 깊이 — 위의 깊이 표시가 읽는 값. 물 위면 0. */
export const depthAt = (f: SeaFrame, scroll: number): number => Math.max(0, (scroll + f.h * 0.5 - f.surface) / f.k);

/** 그림판 — 바다에서 지금 그려 둔 부분: 위 끝의 y(바다 맨 위에서)와 높이. */
export interface Film {
  top: number;
  h: number;
}

/**
 * 그림판이 창의 위아래로 더 나온 만큼(px). 스크롤은 브라우저가 먼저 하고 그림은 한두 프레임 뒤에 따라오니, 그사이 드러나는 자리를 미리
 * 그려 둔다. 아이폰에서 세게 튕기면 약 140px 앞서 간다(움직이는 중에는 가는 쪽으로 몰아 340px 까지 — filmTop).
 */
export const SPARE = 180;

export const filmHeight = (plan: Pick<SeaPlan, 'frame' | 'height'>): number => Math.min(Math.ceil(plan.height), Math.round(plan.frame.h) + SPARE * 2);

/** 그림판의 위 끝 — view(창의 위 끝)에서 위아래로 고르게, 움직이는 중이면(moved = 지난 프레임에서 움직인 만큼) 가는 쪽으로 더. 창은 늘 덮는다. */
export const filmTop = (plan: Pick<SeaPlan, 'frame' | 'height'>, view: number, moved: number): number => {
  const lead = clamp(moved * 2, -SPARE * 0.9, SPARE * 0.9);
  return clamp(Math.round(view - SPARE + lead), 0, Math.max(0, Math.ceil(plan.height) - filmHeight(plan)));
};

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** 이름표의 크기 — 이름·값·옆 글·기준 대비 네 줄. 내가 먹은 표시(badge)가 붙으면 한 줄만큼 길어진다. */
export const LABEL = { w: 178, h: 112, badge: 22 } as const;
/** 구간 이름·기준선 글·바닥 글이 차지하는 높이(가운데 정렬 두세 줄)와 글이 실제로 차지하는 너비. */
const ZONE_H = 64;
const LIMIT_H = 112;
const FLOOR_TEXT_H = 118;
const CENTER_TEXT = 300;
/** 기준선에서 그 글까지. */
const LIMIT_GAP = 24;
/** 가장 깊은 음식에서 바닥(모래)까지 — 바닥에 닿았다는 말이 그 사이에 놓이고, 그 아래로 아주 깊은 내 평균과 그 글이 들어갈 자리가 남는다. */
const FLOOR_GAP = 700;
const FLOOR_TEXT = 350;
/** 모래가 시작한 뒤 바다가 끝날 때까지(그 아래는 바닥 이야기 — 글과 단추). */
const SAND = 130;
/** 바닥보다 깊은 값(내 평균·먹은 음식)이 놓이는 곳 — 모래에서 이만큼 위. */
const ABOVE_SAND = 40;

/**
 * 앞뒤가 다른 생물의 길이 — 가운데에서 [머리 끝, 꼬리 끝]까지(생물 자리의 단위). 좁은 화면에서는 머리가 이름표에 닿거나 꼬리가 가장자리에
 * 잘려, 이 길이가 들어가게 자리와 크기를 맞춘다. 나머지(해파리·조개·말미잘·가오리)는 좌우가 같아 제자리에 둔다.
 */
const TURTLE = [126, 94] as const;
const REACH: Partial<Record<MealStoryCreatureType, readonly [number, number]>> = {
  gimbap: [62, 112],
  dumpling: [84, 112],
  grilledfish: [92, 120],
  steamedegg: TURTLE,
  galbitang: TURTLE,
  sundaeguk: TURTLE,
  kimchijjigae: TURTLE,
  haejangguk: TURTLE,
};
/** 이름표에서 글이 실제로 차지하는 너비(가장 긴 값 '3,400mg'·'식당 한 그릇 · 1,000g') — 왼쪽 이름표의 오른쪽 빈자리를 생물이 쓴다. */
const LABEL_TEXT = 146;

export interface SeaFood {
  depth: number;
  creature: MealStoryCreatureType;
}

export interface SeaModel {
  foods: readonly SeaFood[];
  /** 구간 이름이 놓일 자리 — 그 음식의 바로 위. */
  zones: readonly number[];
  /** 내 하루 평균의 깊이. 없으면 null. */
  mine: number | null;
  /** 내가 먹은 음식(settleEaten 이 고른 것) — 이름표에 표시를 붙인 음식의 차례와, 따로 띄운 것. */
  badges: readonly number[];
  pins: readonly { depth: number; side: -1 | 1 }[];
  /** 소금 이야기(나트륨)면 소금통과 소금 결정을 그린다. */
  salt: boolean;
}

export interface FoodSpot {
  y: number;
  /** 생물이 있는 쪽(-1 왼쪽 · 1 오른쪽) — 이름표는 반대쪽. */
  side: -1 | 1;
  /** 생물의 가운데 x 와 배율. */
  x: number;
  scale: number;
  label: Box;
}

/** 내가 먹은 음식 — 같은 깊이에 사는 음식이 있으면 그 이름표에 붙이고(badge), 없으면 제 깊이에 따로 띄운다(pin). */
export type EatenSpot = { kind: 'badge'; food: number } | { kind: 'pin'; depth: number; side: -1 | 1 };

export interface MineSpot {
  /** 금의 y — 정확한 깊이(바닥보다 깊으면 모래 바로 위). */
  y: number;
  label: Box;
  /** 잠수함이 오가는 길의 가운데 x · 거기서 한쪽 끝까지 · 배율. */
  sub: { x: number; swing: number; scale: number };
  /** 잠수함이 뒤로 지나가는 글들의 [왼쪽, 오른쪽] — 그 뒤에서는 옅어진다(글이 읽히게). */
  behind: readonly (readonly [number, number])[];
}

export interface SeaPlan {
  frame: SeaFrame;
  foods: FoodSpot[];
  /** 구간 이름의 위 끝 y. */
  zones: number[];
  /** 기준선의 y 와 그 글의 위 끝 y — 글은 금 아래에, 내 잠수함이 거기를 지나면 금 위에. */
  limitY: number;
  limitTextY: number;
  mine: MineSpot | null;
  /** y 는 정확한 깊이(등불), labelY 는 글의 가운데 — 다른 글과 겹치면 가까운 빈자리로 비켜 놓는다. */
  pins: { y: number; labelY: number; side: -1 | 1 }[];
  /** 바닥에 닿았다는 말의 위 끝 y · 모래의 y · 바다의 전체 높이. */
  floorTextY: number;
  sandY: number;
  height: number;
}

const overlap = (a: Box, b: Box): number =>
  Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));

/** 음식은 왼쪽·오른쪽에 번갈아 — 생물이 있는 쪽. */
const sideOf = (i: number): -1 | 1 => (i % 2 === 0 ? -1 : 1);

const foodSpot = (f: SeaFrame, food: SeaFood, i: number, badge: boolean): FoodSpot => {
  const side = sideOf(i);
  const y = depthY(f, food.depth);
  // 이름표는 생물의 반대쪽 — 왼쪽에 놓일 때는 좁은 화면에서 왼쪽 끝에 바짝 붙는다.
  const labelX = Math.max(12, side < 0 ? f.cx + (f.wide ? 44 : 14) : f.cx - LABEL.w - (f.wide ? 44 : -12));
  const spot = { y, side, x: f.cx + side * f.off, scale: f.scale, label: { x: labelX, y: y - 58, w: LABEL.w, h: LABEL.h + (badge ? LABEL.badge : 0) } } as const;
  const reach = REACH[food.creature];
  if (f.wide || !reach) return spot;
  // 머리 끝은 이름표 글에서 11px, 꼬리 끝은 가장자리에서 4px — 그 사이에 들어가는 가장 큰 배율(본래 배율까지만).
  const [front, back] = reach;
  const head = side < 0 ? labelX - 11 : labelX + LABEL_TEXT + 11;
  const room = side < 0 ? head - 4 : f.w - 4 - head;
  const scale = Math.min(f.scale, room / (front + back));
  return { ...spot, scale, x: head + side * front * scale };
};

/** 이만큼(깊이) 안에 사는 음식이 있으면 그 이름표에 붙인다 — 좁은 화면에서 약 74px(이름표의 절반 + 띠의 절반). 따로 띄운 것끼리도 이만큼은 떨어진다. */
const EATEN_NEAR = 24;

/**
 * 내가 먹은 음식이 놓일 곳 — foods 는 바다에 사는 음식의 깊이(얕은 것부터), eaten 은 내가 먹은 음식의 깊이. 돌려주는 차례는 eaten 그대로이고,
 * 자리가 없으면(이미 붙은 이름표·이웃한 띠) null 이다. 깊이만 보고 정해 화면 크기와 무관하다.
 */
export const settleEaten = (foods: readonly number[], eaten: readonly number[]): (EatenSpot | null)[] => {
  const taken = new Set<number>();
  const pins: number[] = [];
  return eaten.map((depth): EatenSpot | null => {
    const near = foods.reduce((best, d, i) => (Math.abs(d - depth) < Math.abs((foods[best] ?? Infinity) - depth) ? i : best), 0);
    if (Math.abs((foods[near] ?? Infinity) - depth) < EATEN_NEAR) {
      if (taken.has(near)) return null;
      taken.add(near);
      return { kind: 'badge', food: near };
    }
    if (pins.some((p) => Math.abs(p - depth) < EATEN_NEAR)) return null;
    pins.push(depth);
    // 바로 위 음식의 이름표 쪽 — 생물 쪽에는 촉수가 늘어져 있다.
    const above = foods.filter((d) => d <= depth).length - 1;
    return { kind: 'pin', depth, side: above < 0 ? 1 : sideOf(above) < 0 ? 1 : -1 };
  });
};

/** 내 하루 평균의 글 크기. */
export const MINE = { w: 208, h: 74 } as const;

/** 그 글(가운데 정렬)이 실제로 차지하는 너비. */
const MINE_TEXT = 160;

/** 잠수함이 금에서 차지하는 높이(위는 잠망경, 아래는 배)와 너비의 절반(스크루까지) — seaLife 의 drawSubmarine 그림(배율 1)에서 잰 값. */
export const SUBMARINE = { up: 88, down: 48, half: 94 } as const;

/** 잠수함과 글 사이 — 가까운 것부터. 가까운 자리가 막혔을 때만 조금 더 떨어진다. */
const MINE_GAPS = [6, 24, 42] as const;

/**
 * 내 하루 평균의 글자리 — 금(정확한 깊이)은 그대로 두고, 글만 잠수함이 오가는 띠의 바로 아래나 위, 가운데·왼쪽·오른쪽 가운데 다른 글·생물과
 * 가장 덜 겹치는 곳에 놓는다. 어디에 놓일지 모르는 값이라(사람마다 다르다) 자리를 정해 둘 수 없다.
 */
const placeMine = (f: SeaFrame, top: number, bottom: number, texts: readonly Box[], soft: readonly Box[]): Box => {
  const xs = [f.cx - MINE.w / 2, 14, f.w - 14 - MINE.w];
  let best: { box: Box; cost: number } | null = null;
  for (const gap of MINE_GAPS) {
    for (const y of [bottom + gap, top - gap - MINE.h]) {
      for (const x of xs) {
        const box = { x, y, w: MINE.w, h: MINE.h };
        const text = { ...box, x: x + (MINE.w - MINE_TEXT) / 2, w: MINE_TEXT };
        // 멀어지는 값(1px 에 25) — 글이 조금 스치는 정도로는 잠수함에서 떨어지지 않는다.
        const cost = texts.reduce((n, b) => n + overlap(text, b), 0) + soft.reduce((n, b) => n + overlap(text, b), 0) * 0.35 + (gap - MINE_GAPS[0]) * 25;
        if (!best || cost < best.cost - 1) best = { box, cost };
      }
    }
  }
  return best!.box;
};

/** 세로 자리 [위, 아래] 에서 가로막힌 곳들을 뺀 가장 넓은 빈자리. */
const widestGap = (top: number, bottom: number, taken: readonly (readonly [number, number])[]): readonly [number, number] => {
  let best: readonly [number, number] = [top, top];
  let from = top;
  for (const [a, b] of [...taken].filter(([a, b]) => b > top && a < bottom).sort((x, y) => x[0] - y[0])) {
    if (a - from > best[1] - best[0]) best = [from, a];
    from = Math.max(from, b);
  }
  return bottom - from > best[1] - best[0] ? [from, bottom] : best;
};

/** 따로 띄운 먹은 음식(띠)의 절반 높이와 다른 글과의 사이. */
const PIN_HALF = 17;

/**
 * 띠의 가운데가 놓일 y — 막힌 곳([위, 아래])에 걸리지 않는 가장 가까운 자리. 기준선(limitY)을 넘은 음식의 글은 선 아래에, 안 넘은 것은 위에
 * 머문다(어느 쪽인지가 이 화면의 뜻이다). lowest 보다 아래로는 가지 않는다. 어디에도 자리가 없으면 제 깊이.
 */
const settlePin = (y: number, blocked: readonly (readonly [number, number])[], limitY: number, lowest: number): number => {
  const free = (at: number) => at <= lowest && blocked.every(([a, b]) => at <= a || at >= b);
  if (free(y)) return y;
  const away = (at: number) => Math.abs(at - y) + (at > limitY === y > limitY ? 0 : 1e6);
  return blocked.flat().filter(free).sort((p, q) => away(p) - away(q))[0] ?? y;
};

/** 그 깊이의 y — 바닥보다 깊은 값은 모래 바로 위(값은 글이 말한다). 놓는 자리와 건너뛰어 갈 곳이 같이 쓴다. */
export const reachY = (plan: Pick<SeaPlan, 'frame' | 'sandY'>, depth: number): number => Math.min(depthY(plan.frame, depth), plan.sandY - ABOVE_SAND);

export const seaPlan = (frame: SeaFrame, model: SeaModel): SeaPlan => {
  const foods = model.foods.map((food, i) => foodSpot(frame, food, i, model.badges.includes(i)));
  const limitY = depthY(frame, LIMIT_DEPTH);
  const deepest = Math.max(limitY, ...foods.map((s) => s.y));
  const floorTextY = deepest + FLOOR_TEXT;
  const sandY = deepest + FLOOR_GAP;

  // 내 평균 — 잠수함이 오가는 띠의 [위, 아래].
  const mineY = model.mine === null ? null : reachY({ frame, sandY }, model.mine);
  const scale = frame.wide ? 0.86 : 0.62;
  const band = mineY === null ? null : ([mineY - SUBMARINE.up * scale, mineY + SUBMARINE.down * scale] as const);
  // 기준선의 글은 금 아래에 — 내 잠수함이 거기를 지나면(기준을 조금 넘는 사람) 글 뒤로 오가게 되니 금과 잠수함의 위로 옮긴다.
  const below = limitY + LIMIT_GAP;
  const limitTextY = band === null || band[1] + 6 <= below || band[0] - 6 >= below + LIMIT_H ? below : Math.min(limitY - LIMIT_GAP, band[0] - 6) - LIMIT_H;

  // 먹은 음식의 띠는 기준선과 그 글, 바닥의 글, 음식 이름표, 앞서 놓은 띠에 걸리면 가장 가까운 빈자리로 비켜 놓는다 — 등불은 정확한 깊이에
  // 남는다. 바닥보다 깊은 것은 모래 위에 차례로 쌓는다.
  const lowest = sandY - ABOVE_SAND;
  const blocked: (readonly [number, number])[] = [
    [Math.min(limitY, limitTextY) - 26, Math.max(limitY, limitTextY + LIMIT_H) + 26],
    [floorTextY - PIN_HALF, floorTextY + FLOOR_TEXT_H + PIN_HALF],
    ...foods.map((s) => [s.label.y - PIN_HALF, s.label.y + s.label.h + PIN_HALF] as const),
  ];
  const pins: SeaPlan['pins'] = [];
  for (const p of model.pins) {
    const at = depthY(frame, p.depth);
    const labelY = settlePin(Math.min(at, lowest), blocked, limitY, lowest);
    blocked.push([labelY - PIN_HALF * 2, labelY + PIN_HALF * 2]);
    pins.push({ y: at > lowest ? labelY : at, side: p.side, labelY });
  }
  // 구간 이름은 앞 음식 이름표의 아래 끝과 그 음식 이름표의 위 끝 사이 — 내 잠수함과 그 글, 내가 먹은 음식이 걸리면 그것을 피한 가장 넓은
  // 곳의 한가운데(사람마다 다른 자리라 원고가 피해 놓을 수 없다).
  const marks = [
    ...pins.map((p) => [p.labelY - 22, p.labelY + 22] as const),
    ...(band === null ? [] : [[band[0], band[1] + MINE.h + 16] as const]),
  ];
  const zones = model.zones.map((before) => {
    const next = foods[before];
    const prev = foods[before - 1];
    const from = prev ? prev.label.y + prev.label.h : frame.surface;
    const [top, bottom] = widestGap(from, next ? next.label.y : from + ZONE_H * 2, marks);
    return (top + bottom - ZONE_H) / 2;
  });
  const centered = (y: number, h: number): Box => ({ x: frame.cx - CENTER_TEXT / 2, y, w: CENTER_TEXT, h });
  /** 바다에 놓인 글 — 음식 이름표·구간 이름·기준선·먹은 음식·바닥에 닿았다는 말. */
  const texts: Box[] = [
    ...foods.map((s) => ({ ...s.label, w: LABEL_TEXT })),
    ...zones.map((y) => centered(y, ZONE_H)),
    centered(limitTextY, LIMIT_H),
    ...pins.map((p) => ({ x: p.side < 0 ? 20 : frame.w - 250, y: p.labelY - 15, w: 230, h: 30 })),
    centered(floorTextY, FLOOR_TEXT_H),
  ];
  const mineSpot = (y: number, [top, bottom]: readonly [number, number]): MineSpot => ({
    y,
    label: placeMine(
      frame,
      top,
      bottom,
      // 기준선의 금과 모래도 글이 놓이면 읽기 어렵다.
      [...texts, { x: 0, y: limitY - 10, w: frame.w, h: 20 }, { x: 0, y: sandY - 24, w: frame.w, h: SAND }],
      foods.map((s) => ({ x: s.x - 80 * s.scale, y: s.y - 95 * s.scale, w: 160 * s.scale, h: 220 * s.scale })),
    ),
    sub: { x: frame.cx, swing: Math.min(frame.w / 2 - SUBMARINE.half * scale - 4, 320), scale },
    behind: texts.filter((t) => t.y < bottom && t.y + t.h > top).map((t) => [t.x, t.x + t.w] as const),
  });
  return {
    frame,
    foods,
    zones,
    limitY,
    limitTextY,
    mine: mineY === null || band === null ? null : mineSpot(mineY, band),
    pins,
    floorTextY,
    sandY,
    height: sandY + SAND,
  };
};

/** 그림 표지에 놓을 음식의 깊이(기준 대비 %) — 수면 · 얕은 곳 · 어스름한 곳 · 기준선 아래. */
const POSTER_AT = [0, 30, 65, 125] as const;

/** 그림 표지(목록 카드·공유 미리보기 — tools/meal-motion 의 Poster)에 그릴 음식의 차례. 깊이마다 가장 가까운 것 하나씩, 겹치면 하나만. */
export const posterFoods = (percents: readonly (number | null)[]): number[] => {
  const known = percents.flatMap((p, i) => (p === null ? [] : [{ p, i }]));
  const nearest = (at: number) => [...known].sort((a, b) => Math.abs(a.p - at) - Math.abs(b.p - at)).slice(0, 1);
  return [...new Set(POSTER_AT.flatMap(nearest).map((it) => it.i))];
};

/** 위의 깊이 표시 — 지금 깊이와 기준 대비. value 는 기준과 같은 단위. */
export const gaugeText = (value: number, limit: { value: number; unit: string; label: string }): { main: string; note: string; ratio: number; over: boolean } => {
  const shown = Math.round(value);
  if (shown <= 0) return { main: '수면', note: '아래로 내려가 봐요', ratio: 0, over: false };
  return {
    main: `${shown.toLocaleString('ko-KR')}${limit.unit}`,
    note: shareText(limit.label, Math.round((shown / limit.value) * 100)) ?? '',
    ratio: Math.min(1, value / limit.value),
    over: value > limit.value,
  };
};
