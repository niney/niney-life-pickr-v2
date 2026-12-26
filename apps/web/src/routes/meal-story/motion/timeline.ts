import type { MealStorySceneType, MealStoryType } from '@repo/api-contract';
import { boardSays, journeySays, spreadTopText } from './layout';
import type { Span } from './saltPose';
import { TEMPO } from './theme';

// 스토리 타임라인 — 장면(원고 scenes)마다 길이를 정하고, 이웃 장면은 전환(TRANSITION_FRAMES)만큼 겹친다(@remotion/transitions
// TransitionSeries 와 같은 셈). 재생기의 진행 막대·장면 건너뛰기와 영상이 같은 표를 쓴다.
//
// 빠르기 — 장면 안의 시각표는 '설계 프레임'으로 적고(아래 상수, 장면 그림도 이것을 쓴다), 그림은 useClock()(실제 프레임 ÷
// TEMPO)으로 읽는다. 글 읽는 시간은 TEMPO 와 따로 실제 프레임으로 지킨다(공백 뺀 글자당 2.4프레임 = 초당 약 12.5자).
// 장면 길이 = max(움직임이 끝나는 때, 글이 다 보인 때 + 읽을 시간) + 잠깐 머묾.

export const TRANSITION_FRAMES = 12;
export const READ_FRAMES_PER_CHAR = 2.4;
const HOLD = 12;

/** 글 읽는 시간(실제 프레임) — 공백 뺀 글자 수 × 2.4. */
export const readFrames = (...texts: (string | null | undefined)[]): number =>
  Math.round(texts.reduce((n, t) => n + (t ? t.replace(/\s/g, '').length : 0), 0) * READ_FRAMES_PER_CHAR);

/** 설계 프레임 → 실제 프레임, 실제 → 설계. */
export const toReal = (design: number): number => design * TEMPO;
export const toDesign = (real: number): number => real / TEMPO;

const chapterLength = (motionEnd: number, textReady: number, read: number): number =>
  Math.round(Math.max(toReal(motionEnd), toReal(textReady) + read) + HOLD);

// ── 장면별 시각표(설계 프레임) — 장면 그림과 길이 셈이 함께 쓴다 ──

/** 표지 — 머리말, 제목(낱말마다), 부제, 소금통이 다 쏟고 빠지는 때. */
export const COVER = { kicker: 6, title: 12, sub: [44, 64] as Span, end: 136 } as const;

/** 숟가락 장면('하루 기준', 나트륨) — 기준 숟가락 A, 덧말(나이별 기준)은 A 바로 뒤, 내 숟가락 B, 도장. */
export const SPOON = {
  enterA: 16,
  shakerA: { drop: 28, tilt: [40, 54] as Span, pour: [52, 124] as Span },
  fillA: [58, 134] as Span,
  saltA: 136,
  detail: 142,
  note: [148, 166] as Span,
  shift: 152,
  enterB: 160,
  shakerB: { drop: 168, tilt: [178, 190] as Span, pour: [190, 246] as Span },
  fillB: [196, 254] as Span,
  stamp: 258,
  extraB: 266,
  end: 284,
} as const;
// 내 숟가락 아래 글(소금 환산·기준 대비·판정 도장)을 읽는 시간 — 로그인 여부와 무관하게 같은 길이(실제 프레임).
// 이 편에서 보는 사람 자신의 숫자가 나오는 유일한 순간이라 넉넉히(40 이던 때는 쪽지가 뜨고 1.1초 뒤 장면이 넘어갔다).
const SPOON_READ = 85;

/** 숫자 장면(숟가락이 아닐 때) — 숫자마다 차례로 솟고 굴러 오른 뒤 덧말. */
export const statTiming = (figures: number) => ({
  start: (i: number) => 30 + i * 75,
  noteAt: 40 + figures * 75,
  ready: 60 + figures * 75,
});

/** 막대 — 차례로 자라고, 마지막 막대가 자라기 시작하면 덧말, 다 자라면 도장. */
export const barsTiming = (bars: number) => {
  const growStart = (i: number) => 34 + i * 45;
  const last = growStart(bars - 1) + 44;
  return { growStart, grow: 44, last, stampAt: last + 8, noteAt: growStart(bars - 1) + 10, end: last + 28 };
};

/** 줄 세우기 — 줄마다 차례로 들어와 막대가 자라고, 다 자라면 비슷한 값의 점선, 마지막 줄이 자랄 때 덧말. */
export const lineupTiming = (rows: number) => {
  const growStart = (i: number) => 34 + i * 20;
  const last = growStart(rows - 1) + 30;
  return { growStart, grow: 30, last, bandAt: last + 4, noteAt: growStart(rows - 1) + 10, end: last + 26 };
};

/**
 * 따라가기 — 열차가 정류장마다 달려가(run) 서면 그 끼니의 카드와 한 줄 말이 뜨고, 읽을 동안 머문다(pause). 끝에서 다 더한 말
 * (마지막 정류장에서 처음 기준을 넘으면 그 말을 먼저 하고 한 번 더 머문 뒤). 견줄 하루가 있으면 그 하루의 끝이 드러난다.
 */
export const JOURNEY = { first: 34, run: 56, pause: 84, say: 14, versus: 40, versusGrow: 36 } as const;
export const journeyTiming = (stops: number, crossLast: boolean, versus: boolean) => {
  const depart = (i: number) => JOURNEY.first + i * (JOURNEY.run + JOURNEY.pause);
  const arrive = (i: number) => depart(i) + JOURNEY.run;
  const endAt = arrive(Math.max(0, stops - 1)) + (crossLast ? JOURNEY.pause : JOURNEY.say);
  const versusAt = versus ? endAt + JOURNEY.versus : null;
  return { depart, arrive, endAt, versusAt, end: versusAt === null ? endAt + 20 : versusAt + JOURNEY.versusGrow + 10 };
};

/**
 * 한 상 — 그릇이 차례로 상에 놓이고(stagger, 실제 상처럼 비슷한 크기), 잠깐 머문 뒤(look) 그릇이 값만큼 커지고 작아지며(morph)
 * 값 이름표와 합계가 오른다. 다 바뀌면 한 줄 말, 견줄 상이 있으면 그 합계.
 */
export const SPREAD = { first: 28, stagger: 12, look: 44, morph: 44, say: 8, versus: 28 } as const;
export const spreadTiming = (dishes: number, versus: boolean) => {
  const enter = (i: number) => SPREAD.first + i * SPREAD.stagger;
  const morphAt = enter(Math.max(0, dishes - 1)) + SPREAD.look;
  const sayAt = morphAt + SPREAD.morph + SPREAD.say;
  const versusAt = versus ? sayAt + SPREAD.versus : null;
  return { enter, morphAt, sayAt, versusAt, end: (versusAt ?? sayAt) + 24 };
};

/**
 * 칸 채우기 — 따로 세는 판은 작은 판들이 차례로 놓이며(tile) 블록이 찬다(fill). 쌓는 판은 항목마다 블록이 떨어져 쌓이고(drop)
 * 이름표를 읽을 동안 머문 뒤(pause) 다음 항목, 끝에서 다 더한 말.
 */
export const BOARD = { first: 30, tile: 16, fill: 34, drop: 30, pause: 56, say: 12 } as const;
export const boardTiming = (items: number, stack: boolean) => {
  const start = (i: number) => BOARD.first + i * (stack ? BOARD.drop + BOARD.pause : BOARD.tile);
  const landed = (i: number) => start(i) + (stack ? BOARD.drop : BOARD.fill);
  const endAt = landed(Math.max(0, items - 1)) + BOARD.say;
  return { start, landed, endAt, end: endAt + 20 };
};

/** 목록 — 항목마다 크게 들어와(beat) 작아지며 쌓이고(move), 다 쌓이면 덧말. */
export const LIST = { first: 50, beat: 60, move: 18 } as const;
// 다 쌓인 목록을 한 번 훑어보는 시간(실제 프레임).
const LIST_SCAN = 36;

/** 재료 — 줄마다 차례로(stagger), 그릇은 먼저. */
export const INGREDIENTS = { first: 40, stagger: 14, bowl: 20, count: 24 } as const;

/** 만드는 법 — 단계 글이 낱말마다 솟고, 글을 거의 다 읽었을 때(읽는 시간의 85%) 팁이 튀어나온다. */
export const STEP = { text: 24, stagger: 2, settle: 14 } as const;
export const stepTiming = (scene: { text: string; tip: string | null }) => {
  const words = scene.text.split(/\s+/).filter(Boolean).length;
  const textReady = STEP.text + words * STEP.stagger + STEP.settle;
  const tipAt = scene.tip ? toDesign(toReal(textReady) + readFrames(scene.text) * 0.85) : null;
  const frames =
    tipAt === null
      ? chapterLength(textReady, textReady, readFrames(scene.text))
      : chapterLength(tipAt + 20, tipAt + 10, readFrames(scene.tip));
  return { textReady, tipAt, frames };
};

/** 영양정보 — 라벨 테두리·굵은 줄, 줄마다 숫자, 주의 문구는 마지막 두 줄이 구를 때 들어온다. */
export const NUTRITION = { card: [14, 40] as Span, rule: [36, 52] as Span, first: 50, row: 16, count: 30 } as const;
export const nutritionTiming = (rows: number) => ({
  rowStart: (i: number) => NUTRITION.first + i * NUTRITION.row,
  tailAt: NUTRITION.first + Math.max(0, rows - 2) * NUTRITION.row,
  end: NUTRITION.first + Math.max(0, rows - 1) * NUTRITION.row + NUTRITION.count,
});

/** 마무리 — 제목 카드(fill)·제목·글, 소금통과 숟가락(ring). 영상이 여기서 멈추므로 손 흔들 시간은 둔다(실제 프레임 minReal). */
export const OUTRO = { fill: [0, 16] as Span, title: 12, text: [30, 48] as Span, ring: 40, minReal: 120 } as const;

/** 나트륨 이야기의 '하루 기준' 장면 — 숟가락에 소금이 쌓이는 장면으로 그린다. */
/** 장면 길이를 가르는 스토리 값 — 주제(나트륨의 숟가락 장면)와 그림체(칠판에는 숟가락 장면이 없다). */
export type StoryShape = Pick<MealStoryType, 'topic'> & Partial<Pick<MealStoryType, 'look'>>;

export const isSaltSpoonScene = (story: StoryShape, scene: MealStorySceneType): boolean =>
  // 숟가락 장면은 종이 오리기에만 있다(그림체를 안 적은 원고는 종이 오리기).
  (story.look ?? 'paper') === 'paper' &&
  story.topic?.nutrient === 'sodium' &&
  scene.type === 'stat' &&
  scene.figures.some((f) => !f.figure.my && f.figure.unit === 'mg' && f.figure.value !== null);

/** 막대 아래 작은 덧말(값마다 서버가 단 detail, 같은 것은 한 번) — 표시한 제품 수 같은 것. */
export const barsFootnotes = (scene: Extract<MealStorySceneType, { type: 'bars' }>): string[] => [
  ...new Set(scene.bars.map((b) => b.figure.detail).filter((d): d is string => !!d)),
];

/** 줄 세우기 아래 작은 덧말(값마다 서버가 단 detail, 같은 것은 한 번). */
export const lineupFootnotes = (scene: Extract<MealStorySceneType, { type: 'lineup' }>): string[] => [
  ...new Set(scene.rows.map((r) => r.figure.detail).filter((d): d is string => !!d)),
];

/**
 * 깊이 내려가기를 줄 세우기로 옮긴 것 — 얕은 것부터 깊은 것까지 고르게 일곱만 고른다. 바다 화면이 따로 있어 웹에서는 쓰지 않고, 이
 * 원고를 영상 도구로 그릴 때의 대신이다.
 */
export const diveLineup = (scene: Extract<MealStorySceneType, { type: 'dive' }>): Extract<MealStorySceneType, { type: 'lineup' }> => {
  const n = Math.min(7, scene.items.length);
  const picks = Array.from({ length: n }, (_, i) => scene.items[n === 1 ? 0 : Math.round((i * (scene.items.length - 1)) / (n - 1))]!);
  return {
    type: 'lineup',
    title: scene.title,
    basis: scene.basis,
    rows: picks.map((it) => ({ label: it.label, sub: null, figure: it.figure, icon: null, highlight: it.over })),
    note: null,
  };
};

/**
 * 바꿔 보기를 줄 세우기로 옮긴 것 — 레시피 그대로와 이름 붙인 조합의 한 그릇 열량. 냉장고 화면이 따로 있어 웹에서는 쓰지 않고, 이
 * 원고를 영상 도구로 그릴 때의 대신이다.
 */
export const swapLineup = (scene: Extract<MealStorySceneType, { type: 'swap' }>): Extract<MealStorySceneType, { type: 'lineup' }> => {
  const base = '0'.repeat(scene.slots.length);
  const picks = [{ name: '레시피 그대로', pick: base }, ...scene.courses.filter((c) => c.pick !== base)].slice(0, 7);
  return {
    type: 'lineup',
    title: scene.title,
    basis: scene.basis,
    rows: picks.map((c) => ({
      label: c.name,
      sub: null,
      figure: { value: scene.combos[c.pick]?.kcal ?? null, unit: 'kcal', basis: null, detail: null, sources: [], my: null, equivalent: null },
      icon: null,
      highlight: c.pick === base,
    })),
    note: null,
  };
};

/** 영상 도구는 맞춘 분량의 열량을 나란히 보인다. */
export const balanceLineup = (scene: Extract<MealStorySceneType, { type: 'balance' }>): Extract<MealStorySceneType, { type: 'lineup' }> => ({
  type: 'lineup', title: scene.title, basis: scene.basis, note: null,
  rows: scene.options.slice(0, 7).map((food) => ({
    label: food.short, sub: `${food.matchG}g`, icon: null, highlight: false,
    figure: { value: food.values[food.matchG]![1], unit: 'kcal', basis: null, detail: null, sources: [food.source], my: null, equivalent: null },
  })),
});

/** 장면 길이(실제 프레임, 30fps). */
export const chapterFrames = (story: StoryShape, scene: MealStorySceneType): number => {
  switch (scene.type) {
    case 'cover':
      return chapterLength(COVER.end, COVER.sub[1], readFrames(scene.subtitle) + Math.round(readFrames(scene.title) * 0.5));
    case 'stat': {
      if (isSaltSpoonScene(story, scene)) return chapterLength(SPOON.end, SPOON.extraB, SPOON_READ);
      const t = statTiming(scene.figures.length);
      return chapterLength(t.ready, t.ready, readFrames(scene.note) + 30);
    }
    case 'bars': {
      const t = barsTiming(scene.bars.length);
      const foot = barsFootnotes(scene).reduce((n, d) => n + readFrames(d), 0);
      return chapterLength(t.end, t.noteAt + 18, readFrames(scene.note) + Math.round(foot * 0.5));
    }
    case 'lineup': {
      const t = lineupTiming(scene.rows.length);
      const foot = lineupFootnotes(scene).reduce((n, d) => n + readFrames(d), 0);
      // 줄 이름은 훑어 읽는다(절반) — 덧말·잣대는 다 읽는다.
      const labels = readFrames(...scene.rows.map((r) => `${r.label}${r.sub ?? ''}`));
      return chapterLength(t.end, t.noteAt + 18, readFrames(scene.note, scene.basis) + Math.round((labels + foot) * 0.5));
    }
    case 'journey': {
      const t = journeyTiming(scene.stops.length, scene.crossAt === scene.stops.length - 1, scene.versus !== null);
      // 정류장 카드는 열차가 머무는 동안 읽는다(pause) — 끝에서는 다 더한 말과 덧말, 견줄 하루의 이름표를 읽는다.
      const read = readFrames(journeySays(scene).end, scene.note, scene.versus?.label) + (scene.versus ? 24 : 0);
      return chapterLength(t.end, (t.versusAt ?? t.endAt) + 10, read);
    }
    case 'spread': {
      const t = spreadTiming(scene.dishes.length, scene.versus !== null);
      // 그릇 이름은 놓이는 동안 훑어 읽는다(절반) — 끝에서는 한 줄 말과 덧말, 견줄 상의 이름표를 읽는다.
      const labels = readFrames(...scene.dishes.map((d) => d.label));
      const read = readFrames(spreadTopText(scene), scene.note, scene.versus?.label) + Math.round(labels * 0.5);
      return chapterLength(t.end, (t.versusAt ?? t.sayAt) + 10, read);
    }
    case 'board': {
      const t = boardTiming(scene.items.length, scene.stack);
      // 따로 세는 판은 판마다 이름·값을 읽는다. 쌓는 판은 항목이 머무는 동안 읽으니 끝에서는 다 더한 말과 덧말만.
      const labels = readFrames(...scene.items.map((it) => `${it.label}${it.sub ?? ''}`));
      const read = readFrames(boardSays(scene).end, scene.note) + (scene.stack ? 0 : labels);
      return chapterLength(t.end, t.endAt + 10, read);
    }
    case 'dive': {
      // 깊이 내려가기는 영상이 아니다(스크롤해 내려가는 화면) — 혹시 영상으로 그리게 되면 줄 세우기로 대신한다(StoryVideo).
      const t = lineupTiming(diveLineup(scene).rows.length);
      return chapterLength(t.end, t.noteAt + 18, readFrames(scene.basis));
    }
    case 'balance': {
      const t = lineupTiming(balanceLineup(scene).rows.length);
      return chapterLength(t.end, t.noteAt + 18, readFrames(scene.basis));
    }
    case 'swap': {
      // 바꿔 보기는 영상이 아니다(냉장고 화면) — 혹시 영상으로 그리게 되면 줄 세우기로 대신한다(StoryVideo).
      const t = lineupTiming(swapLineup(scene).rows.length);
      return chapterLength(t.end, t.noteAt + 18, readFrames(scene.basis));
    }
    case 'list': {
      const end = LIST.first + scene.items.length * LIST.beat;
      return chapterLength(end + (scene.note ? 18 : 0), end + (scene.note ? 18 : 0), readFrames(scene.note) + LIST_SCAN);
    }
    case 'ingredients': {
      const ready = INGREDIENTS.first + Math.max(0, scene.items.length - 1) * INGREDIENTS.stagger + INGREDIENTS.count;
      const read = Math.round(readFrames(...scene.items.map((i) => i.label)) * 0.5);
      return chapterLength(ready + 10, ready, read);
    }
    case 'step':
      return stepTiming(scene).frames;
    case 'nutrition': {
      const t = nutritionTiming(scene.rows.length);
      return chapterLength(t.end, t.tailAt + 20, readFrames(...scene.cautions, scene.note));
    }
    case 'outro':
      return Math.max(
        OUTRO.minReal,
        chapterLength(OUTRO.text[1], OUTRO.text[1], readFrames(scene.text) + Math.round(readFrames(scene.title) * 0.5)),
      );
  }
};

export interface TimelineChapter {
  index: number;
  scene: MealStorySceneType;
  /** 이 장면 시퀀스가 시작하는 프레임(앞 장면과 전환만큼 겹친다). */
  from: number;
  duration: number;
}

export interface Timeline {
  chapters: TimelineChapter[];
  total: number;
}

export const buildTimeline = (story: StoryShape & Pick<MealStoryType, 'scenes'>): Timeline => {
  const chapters: TimelineChapter[] = [];
  let from = 0;
  story.scenes.forEach((scene, index) => {
    const duration = chapterFrames(story, scene);
    chapters.push({ index, scene, from, duration });
    from += duration - TRANSITION_FRAMES;
  });
  const last = chapters[chapters.length - 1];
  return { chapters, total: last ? last.from + last.duration : 1 };
};

/** 지금 보이는 장면 — 전환의 절반을 넘으면 다음 장면으로 친다. */
export const chapterAt = (timeline: Timeline, frame: number): number => {
  let at = 0;
  for (const c of timeline.chapters) {
    if (frame >= c.from + (c.index === 0 ? 0 : TRANSITION_FRAMES / 2)) at = c.index;
  }
  return at;
};

/** 장면으로 건너뛸 때 서는 프레임 — 전환이 끝난 뒤. */
export const chapterSeekFrame = (timeline: Timeline, index: number): number => {
  const c = timeline.chapters[index];
  if (!c) return 0;
  return index === 0 ? 0 : c.from + TRANSITION_FRAMES;
};

/** 장면 안에서 얼마나 왔는지(0~1) — 진행 막대 칸 채우기. */
export const chapterProgress = (timeline: Timeline, index: number, frame: number): number => {
  const c = timeline.chapters[index];
  if (!c) return 0;
  const start = chapterSeekFrame(timeline, index);
  const end = c.from + c.duration;
  return Math.min(1, Math.max(0, (frame - start) / Math.max(1, end - start)));
};
