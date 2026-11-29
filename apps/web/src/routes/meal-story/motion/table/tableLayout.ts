import type { MealStoryDishKindType, MealStorySceneType, MealStoryType } from '@repo/api-contract';
import { balancedLines, clamp, textWidth, titleLines } from '../layout';
import { formatAmount } from '../theme';

// 밥상 그림체의 색·자리 계산(컴포넌트 없음 — 빠른 새로고침이 컴포넌트 파일만 다시 그리게). 그림은 kit.tsx 와 장면 파일.

export const TABLE = {
  /** 식탁보. */
  bg: '#f0b94e',
  weave: 'rgba(120,70,0,0.08)',
  ink: '#2a1d12',
  /** 보조 글(식탁보 위) — 대비 6:1 안팎. */
  soft: 'rgba(42,29,18,0.76)',
  card: '#ffffff',
  /** 보조 글(흰 카드 위). */
  gray: '#6b5f55',
  /** 쟁반(상). */
  tray: '#5a3a26',
  trayRim: '#3f2616',
  /** 강조 — 새로 올린 그릇, 값 이름표. */
  accent: '#d6452a',
  ceramic: '#fffdf8',
  ok: '#1c7a52',
} as const;

/** 글·그림을 놓는 자리 — 왼쪽 끝·너비, 머리 카드의 위 끝, 아래 덧말의 아래 끝. */
export const TABLE_AREA = { left: 60, width: 960, top: 64, bottom: 1880 } as const;

// 밥상 그림체가 그리는 장면 — 표지·큰 숫자·한 상·목록·마무리. 레시피 장면과 견주기(막대·줄 세우기)·따라가기는 없다: 원고가 밥상을
// 고르고 그 장면을 쓰면 서버 점검이 막는다(friendly meal-story.defs 의 MEAL_STORY_LOOK_SCENES — 같은 목록). 혹시 들어오면 그
// 장면만 다른 그림체로 그린다(StoryVideo).
const DRAWS: readonly MealStorySceneType['type'][] = ['cover', 'stat', 'spread', 'list', 'outro'];

export const tableDraws = (scene: MealStorySceneType): boolean => DRAWS.includes(scene.type);

/** 그릇에 담긴 것의 바탕색 — 몫 띠의 칸 색으로도 쓴다. */
export const DISH_COLOR: Readonly<Record<MealStoryDishKindType | 'none', string>> = {
  rice: '#f6f0e1',
  soup: '#e3cf98',
  stew: '#c9682f',
  kimchi: '#d8432d',
  greens: '#4f9a52',
  egg: '#f4cf4d',
  meat: '#8b4a2b',
  fish: '#8597ab',
  tofu: '#efe6cf',
  side: '#d3ad76',
  none: '#e6e0d2',
};

// 한 상 장면이 없는 편의 상차림(꾸밈) — 밥·국·반찬 둘.
const PLAIN_SETTING: readonly MealStoryDishKindType[] = ['rice', 'soup', 'kimchi', 'side'];

/** 그 편의 첫 한 상 장면에 놓인 그릇의 모습들 — 표지·마무리·그림 표지의 상차림에 쓴다. 한 상이 없으면 꾸밈 상차림. */
export const settingKinds = (story: Pick<MealStoryType, 'scenes'>): (MealStoryDishKindType | null)[] => {
  const spread = story.scenes.find((s) => s.type === 'spread');
  return spread?.type === 'spread' ? spread.dishes.map((d) => d.kind) : [...PLAIN_SETTING];
};

/** 머리 카드 — 머리말 줄의 높이, 제목 아래 여백. */
export const TABLE_HEAD = { padTop: 26, kicker: 62, padBottom: 34 } as const;

/** 장면 머리 제목의 글씨·줄 — 두 줄까지는 기본 크기, 길면 줄인다(원고 한도 32자까지 세 줄 안). */
export const tableHeading = (title: string) => {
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
  const h = TABLE_HEAD.padTop + TABLE_HEAD.kicker + lines.length * lineH + TABLE_HEAD.padBottom;
  return { size, lineH, lines: lines.map((l) => l.join(' ')), h, bottom: TABLE_AREA.top + h };
};

export const TABLE_NOTE = { size: 34, lineH: 46 } as const;

/** 아래 덧말의 줄과 자리 — 바닥에서부터 쌓는다. */
export const tableNoteLayout = (note: string | null) => {
  const lines = note ? balancedLines(`※ ${note}`, TABLE_NOTE.size, 920) : [];
  const h = lines.length * TABLE_NOTE.lineH;
  return { lines, h, top: TABLE_AREA.bottom - h };
};
export type TableNoteLayout = ReturnType<typeof tableNoteLayout>;

type SpreadScene = Extract<MealStorySceneType, { type: 'spread' }>;

/** 한 상의 자리 — 쟁반의 왼쪽 끝·너비·안쪽 여백, 그릇의 가장 작은 반지름, 그릇 사이 틈, 이름표 글씨, 아래 묶음(합계·몫 띠·한 줄 말)의 높이. */
export const SPREAD_MAP = { trayX: 60, trayW: 960, pad: 40, hint: 26, rMin: 58, gap: 16, tagSize: 34, tagH: 54, blockH: 316 } as const;

/**
 * 이름표 가운데가 그릇 가운데에서 떨어진 거리 — 큰 그릇은 가장자리에 걸치고(절반쯤 안쪽), 작은 그릇은 바깥으로 내보낸다
 * (작은 그릇에 이름표 둘이 걸치면 그릇이 가려진다). 이름은 아래쪽, 값은 위쪽에 같은 거리로 붙는다.
 */
export const tagOffset = (r: number): number => r - 8 + Math.max(0, 92 - r) * 0.5;

// 이름표가 그릇 밖으로 나가는 가장 큰 길이(가장 작은 그릇일 때) — 쟁반 가장자리에서 그만큼 띄운다.
const TAG_OVERHANG = tagOffset(SPREAD_MAP.rMin) + SPREAD_MAP.tagH / 2 - SPREAD_MAP.rMin;

/** 담긴 것의 색이 짙어 그 위의 글을 흰색으로 써야 하는 무리(몫 띠의 칸 글씨). */
export const DISH_DARK: ReadonlySet<string> = new Set(['stew', 'kimchi', 'greens', 'meat', 'fish']);

/** 그릇의 값 글('5.6g') — 값을 모르면 '값 없음'. */
export const dishAmount = (value: number | null, unit: string): string => (value === null ? '값 없음' : `${formatAmount(value, unit)}${unit}`);

// 상차림의 자리(쟁반 안쪽을 0~1 로) — 첫 그릇이 왼쪽 아래(밥), 둘째가 오른쪽 아래(국), 나머지는 위쪽과 가운데(반찬). 원고의 그릇 차례다.
const SLOTS: Readonly<Record<number, readonly (readonly [number, number])[]>> = {
  3: [
    [0.27, 0.7],
    [0.73, 0.7],
    [0.5, 0.27],
  ],
  4: [
    [0.27, 0.72],
    [0.73, 0.72],
    [0.27, 0.27],
    [0.73, 0.27],
  ],
  5: [
    [0.22, 0.76],
    [0.78, 0.76],
    [0.2, 0.24],
    [0.8, 0.24],
    [0.5, 0.48],
  ],
  6: [
    [0.2, 0.78],
    [0.8, 0.78],
    [0.16, 0.3],
    [0.84, 0.3],
    [0.5, 0.58],
    [0.5, 0.18],
  ],
};

export interface DishSpot {
  /** 그릇 가운데(쟁반 안쪽 왼쪽 위에서). */
  x: number;
  y: number;
  r: number;
}

/**
 * 그릇을 상 위에 놓는다 — 상차림 자리에서 시작해 겹치는 그릇끼리 밀어내고(작은 그릇이 더 밀린다) 제자리로 조금씩 당긴다.
 * foot = 이름표까지 친 그릇의 너비 반(이름표가 그릇보다 넓으면 그만큼). 같은 입력이면 늘 같은 자리. 끝내 겹치면 ok false.
 */
const place = (radii: readonly number[], foot: readonly number[], w: number, h: number, tags = true): { spots: DishSpot[]; ok: boolean } => {
  const n = radii.length;
  const slots = SLOTS[clamp(n, 3, 6)] ?? [];
  // 이름표가 붙는 그릇은 쟁반 가장자리와 서로에게서 이름표가 걸치는 만큼 더 띄운다(이름표 없는 상차림은 바짝).
  const overhang = tags ? TAG_OVERHANG : 6;
  const pts = radii.map((r, i) => ({ x: (slots[i]?.[0] ?? 0.5) * w, y: (slots[i]?.[1] ?? 0.5) * h, r, R: Math.max(r + (tags ? 14 : 2), foot[i] ?? r) }));
  const anchors = pts.map((p) => ({ x: p.x, y: p.y }));
  const settle = () =>
    pts.forEach((p) => {
      p.x = p.R * 2 >= w ? w / 2 : clamp(p.x, p.R, w - p.R);
      p.y = (p.r + overhang) * 2 >= h ? h / 2 : clamp(p.y, p.r + overhang, h - p.r - overhang);
    });
  for (let it = 0; it < 280; it += 1) {
    for (let i = 0; i < n; i += 1) {
      for (let j = i + 1; j < n; j += 1) {
        const a = pts[i]!;
        const b = pts[j]!;
        let dx = b.x - a.x;
        let dy = b.y - a.y;
        let d = Math.hypot(dx, dy);
        if (d < 0.01) {
          // 같은 자리에 놓였으면 정해진 쪽으로 가른다.
          dx = 1;
          dy = 0.4;
          d = Math.hypot(dx, dy);
        }
        const min = a.R + b.R + SPREAD_MAP.gap;
        if (d >= min) continue;
        const push = min - d;
        const wa = b.R / (a.R + b.R);
        a.x -= (dx / d) * push * wa;
        a.y -= (dy / d) * push * wa;
        b.x += (dx / d) * push * (1 - wa);
        b.y += (dy / d) * push * (1 - wa);
      }
    }
    pts.forEach((p, i) => {
      p.x += (anchors[i]!.x - p.x) * 0.02;
      p.y += (anchors[i]!.y - p.y) * 0.02;
    });
    settle();
  }
  let ok = true;
  for (let i = 0; i < n; i += 1) {
    for (let j = i + 1; j < n; j += 1) {
      const a = pts[i]!;
      const b = pts[j]!;
      if (Math.hypot(b.x - a.x, b.y - a.y) < a.R + b.R + SPREAD_MAP.gap * 0.4) ok = false;
    }
  }
  return { spots: pts.map(({ x, y, r }) => ({ x, y, r })), ok };
};

/** 겹치지 않을 때까지 조금씩 줄여 가며 놓는다(끝내 안 되면 가장 작게 놓은 것). radiiAt(s) = 배율 s 일 때의 반지름들. */
const fit = (radiiAt: (s: number) => number[], footAt: (radii: number[]) => number[], w: number, h: number, tags: boolean): DishSpot[] => {
  let last: DishSpot[] = [];
  for (let s = 1; s > 0.42; s -= 0.05) {
    const radii = radiiAt(s);
    const placed = place(radii, footAt(radii), w, h, tags);
    last = placed.spots;
    if (placed.ok) break;
  }
  return last;
};

/** 실제 상처럼 — 그릇을 비슷한 크기로 놓은 자리(표지·마무리의 상차림, 한 상 장면의 처음 모습). labelW = 그릇마다 이름표 너비(없으면 0). */
export const evenSpots = (labelW: readonly number[], w: number, h: number): DishSpot[] => {
  const n = labelW.length;
  const r0 = clamp(Math.min(w, h) / (n <= 4 ? 4.4 : 5.4), 70, 150);
  return fit(
    (s) => labelW.map(() => r0 * s),
    (radii) => radii.map((r, i) => Math.max(r, (labelW[i] ?? 0) * 0.46)),
    w,
    h,
    labelW.some((x) => x > 0),
  );
};

/** 한 상 장면의 틀 — 머리 카드 아래에 쟁반, 그 아래에 합계·몫 띠·한 줄 말, 맨 아래 덧말. 그릇을 놓기 전의 자리와 이름표 너비. */
const spreadBox = (scene: SpreadScene) => {
  const { trayX, trayW, pad, tagSize, blockH } = SPREAD_MAP;
  const headBottom = tableHeading(scene.title).bottom;
  const note = tableNoteLayout(scene.note);
  const blockTop = (note.h ? note.top - 22 : TABLE_AREA.bottom) - blockH;
  const top = headBottom + 100;
  const bottom = blockTop - 30;
  const trayH = Math.min(bottom - top, 900);
  const trayY = top + (bottom - top - trayH) / 2;
  const nameW = scene.dishes.map((d) => textWidth(d.label, tagSize) + 44);
  const valueW = scene.dishes.map((d) => textWidth(dishAmount(d.figure.value, d.figure.unit), tagSize) + 40);
  return {
    note,
    blockTop,
    basisTop: headBottom + 24,
    tray: { x: trayX, y: trayY, w: trayW, h: trayH },
    /** 그릇 자리의 원점(쟁반 안쪽 왼쪽 위) — 쟁반 위쪽 턱에는 '그릇이 클수록 …' 한 줄을 적으니 그만큼 아래에서 시작한다. */
    origin: { x: trayX + pad, y: trayY + pad + SPREAD_MAP.hint },
    inner: { w: trayW - pad * 2, h: trayH - pad * 2 - SPREAD_MAP.hint },
    nameW,
    valueW,
    /** 이름표까지 친 그릇의 너비 반. */
    foot: (radii: readonly number[]) => radii.map((r, i) => Math.max(r, Math.max(nameW[i] ?? 0, valueW[i] ?? 0) * 0.46)),
  };
};

/** 그릇 크기의 잣대 — 값이 max 인 그릇의 반지름이 rMax(넓이가 값에 비례). 값을 아는 그릇이 없으면 둘 다 0. */
export interface SpreadScale {
  max: number;
  rMax: number;
}

/** 잣대대로 낸 반지름 — 값을 모르는 그릇과 아주 작은 값은 가장 작은 크기(rMin). */
const sizedRadii = (scene: SpreadScene, scale: SpreadScale): number[] =>
  scene.dishes.map((d) =>
    d.figure.value === null || !(scale.max > 0) ? SPREAD_MAP.rMin : Math.max(SPREAD_MAP.rMin, scale.rMax * Math.sqrt(Math.max(0, d.figure.value) / scale.max)),
  );

/**
 * 이 편의 한 상 장면들이 같이 쓰는 그릇 잣대 — 가장 큰 그릇의 값과, 모든 장면에서 그릇이 겹치지 않고 놓이는 가장 큰 반지름.
 * 잣대를 편 전체에 같게 둬야 앞 상의 밥그릇과 뒤 상의 밥그릇이 같은 크기다(그릇을 올리면 상이 차는 것이 보인다).
 */
export const spreadScale = (story: Pick<MealStoryType, 'scenes'>, unit: string): SpreadScale => {
  const scenes = story.scenes.filter((s): s is SpreadScene => s.type === 'spread' && s.unit === unit);
  const max = Math.max(0, ...scenes.flatMap((s) => s.dishes.map((d) => d.figure.value ?? 0)));
  if (!(max > 0)) return { max: 0, rMax: 0 };
  const boxes = scenes.map(spreadBox);
  const base = Math.min(...boxes.map((b) => Math.min(b.inner.w, b.inner.h) * 0.37));
  for (let s = 1; s > 0.42; s -= 0.05) {
    const scale = { max, rMax: base * s };
    const fits = scenes.every((scene, i) => {
      const radii = sizedRadii(scene, scale);
      return place(radii, boxes[i]!.foot(radii), boxes[i]!.inner.w, boxes[i]!.inner.h).ok;
    });
    if (fits) return scale;
  }
  return { max, rMax: base * 0.42 };
};

/**
 * 한 상 장면의 자리 계산. 그릇은 두 모습으로 놓는다 — even(실제 상처럼 비슷한 크기)과 sized(그릇의 넓이가 값에 비례 — 잣대는
 * 그 편의 한 상 장면들이 같이 쓰는 spreadScale). 영상이 그 사이를 잇는다.
 */
export const spreadLayout = (scene: SpreadScene, scale: SpreadScale) => {
  const { foot, ...box } = spreadBox(scene);
  const radii = sizedRadii(scene, scale);
  return {
    ...box,
    even: evenSpots(box.nameW, box.inner.w, box.inner.h),
    sized: place(radii, foot(radii), box.inner.w, box.inner.h).spots,
  };
};
export type SpreadLayout = ReturnType<typeof spreadLayout>;
