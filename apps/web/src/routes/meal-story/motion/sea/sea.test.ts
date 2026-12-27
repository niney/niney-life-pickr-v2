import { describe, expect, it } from 'vitest';
import { MealStoryCreature, type MealStoryCreatureType } from '@repo/api-contract';
import { createBrush, type Brush } from './seaBrush';
import { drawCreature } from './seaCreatures';
import { drawDrift, drawFloor, drawLimit, drawPin, drawRuler, drawSchools, drawShaker, drawSubmarine } from './seaLife';
import {
  LABEL,
  LIMIT_DEPTH,
  MINE,
  SPARE,
  SUBMARINE,
  depthAt,
  depthY,
  filmHeight,
  filmTop,
  gaugeText,
  posterFoods,
  reachY,
  seaFrame,
  seaPlan,
  settleEaten,
  titleY,
  toDepth,
  type Box,
  type SeaModel,
  type SeaPlan,
} from './seaLayout';
import { waterRgb } from './seaWater';

// 바다 화면(look: sea)의 자리 계산과 그림 — 브라우저 없이. 자리는 실제 편(sodium-sea)의 음식 스물하나로 화면 크기마다 겹침·넘침을 보고,
// 그림은 부르는 일만 적는 가짜 캔버스에 그려 잘못된 수(NaN)와 짝이 안 맞는 save/restore 가 없는지 본다.

/** 열셋째 편의 음식 — 한 그릇의 나트륨(mg)과 모습. */
const FOODS: readonly (readonly [number, MealStoryCreatureType])[] = [
  [5, 'rice'],
  [118, 'salad'],
  [252, 'grilledfish'],
  [494, 'steamedegg'],
  [706, 'gimbap'],
  [847, 'dumpling'],
  [946, 'pizza'],
  [1044, 'bibimbap'],
  [1194, 'perillanoodle'],
  [1333, 'galbitang'],
  [1504, 'sundaeguk'],
  [1557, 'ramen'],
  [1650, 'pho'],
  [1964, 'kimchijjigae'],
  [2392, 'jajangmyeon'],
  [2529, 'kimchiramen'],
  [2691, 'jjamppong'],
  [2872, 'kimchiudon'],
  [3090, 'haejangguk'],
  [3152, 'naengmyeon'],
  [3400, 'udon'],
];
const model = (over: Partial<SeaModel> = {}): SeaModel => ({
  foods: FOODS.map(([depth, creature]) => ({ depth, creature })),
  zones: [3, 13],
  mine: null,
  badges: [],
  pins: [],
  salt: true,
  ...over,
});
/** 휴대폰 셋 · 아이패드 세로 · 식단 셸 안 · 넓은 화면 · 가로로 눕힌 휴대폰 둘(위 막대를 뺀 바다의 크기). */
const SCREENS = [
  [320, 510],
  [360, 580],
  [390, 780],
  [430, 860],
  [768, 960],
  [1000, 720],
  [1600, 840],
  [640, 246],
  [844, 336],
] as const;

const hit = (a: Box, b: Box): boolean => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

describe('바다의 자리 계산(seaLayout)', () => {
  it('깊이는 직선 눈금 — 두 배 짜면 두 배 깊고, 기준은 언제나 같은 깊이에 온다(다른 영양소여도)', () => {
    expect(toDepth(2300, 2300)).toBe(LIMIT_DEPTH);
    expect(toDepth(50, 50)).toBe(LIMIT_DEPTH);
    expect(toDepth(1400, 2300)).toBeCloseTo(toDepth(700, 2300) * 2);
    for (const [w, h] of SCREENS) {
      const f = seaFrame(w, h);
      expect(depthY(f, 2000) - depthY(f, 1000)).toBeCloseTo(depthY(f, 1000) - depthY(f, 0));
      // 깊이 표시는 창 가운데를 읽는다 — 그 깊이가 가운데에 오는 스크롤에서 그 값이 나온다.
      expect(depthAt(f, depthY(f, 706) - h / 2)).toBeCloseTo(706);
      // 수면보다 위(처음 화면)는 0.
      expect(depthAt(f, 0)).toBe(0);
    }
  });

  it.each(SCREENS)('%d×%d — 이름표는 화면 안에 서로 겹치지 않게, 생물은 좌우로 번갈아 이름표를 가리지 않게 놓인다', (w, h) => {
    const plan = seaPlan(seaFrame(w, h), model());
    expect(plan.foods).toHaveLength(FOODS.length);
    plan.foods.forEach((s, i) => {
      const [depth, creature] = FOODS[i]!;
      expect(s.y, creature).toBeCloseTo(depthY(plan.frame, depth));
      expect(s.side).toBe(i % 2 === 0 ? -1 : 1);
      // 이름표에서 글이 차지하는 너비(가장 긴 '식당 한 그릇 · 1,000g' 이 146px)는 화면 안에.
      expect(s.label.x, creature).toBeGreaterThanOrEqual(12);
      expect(s.label.x + 146, creature).toBeLessThanOrEqual(w);
      expect(s.scale, creature).toBeGreaterThan(0.55);
      // 생물의 가운데는 제 쪽에 있고, 이름표의 글을 덮지 않는다(가운데에서 이름표 쪽으로 몸의 절반).
      if (s.side < 0) expect(s.x, creature).toBeLessThan(s.label.x);
      else expect(s.x, creature).toBeGreaterThan(s.label.x + 146);
    });
    // 이웃한 이름표는 서로 반대쪽이라 값이 붙어 있어도(뼈다귀해장국·열무냉면) 겹치지 않는다. 같은 쪽끼리도 세로로 떨어진다.
    for (let i = 0; i < plan.foods.length; i += 1)
      for (let j = i + 1; j < plan.foods.length; j += 1) {
        const [a, b] = [plan.foods[i]!, plan.foods[j]!];
        if (a.side === b.side) expect(hit(a.label, b.label), `${FOODS[i]![1]}·${FOODS[j]![1]}`).toBe(false);
      }
    // 구간 이름(두 줄 — 64px)은 앞뒤 음식의 이름표 사이에.
    plan.zones.forEach((y, k) => {
      const before = [3, 13][k]!;
      expect(y).toBeGreaterThan(plan.foods[before - 1]!.label.y + LABEL.h);
      expect(y + 64).toBeLessThan(plan.foods[before]!.label.y);
    });
    // 바닥 — 가장 깊은 음식, 바닥에 닿았다는 말, 모래, 바다의 끝 차례.
    expect(plan.limitY).toBeCloseTo(depthY(plan.frame, LIMIT_DEPTH));
    expect(plan.floorTextY).toBeGreaterThan(plan.foods[plan.foods.length - 1]!.label.y + LABEL.h);
    expect(plan.sandY).toBeGreaterThan(plan.floorTextY + 130);
    expect(plan.height).toBeGreaterThan(plan.sandY);
  });

  it.each(SCREENS)('%d×%d — 첫 화면의 제목과 수면의 음식이 겹치지 않는다(낮은 창에서는 수면이 제목 아래로 내려간다)', (w, h) => {
    const plan = seaPlan(seaFrame(w, h), model());
    // 큰 글 50~87px(화면 너비의 14%) + 머리말 24 + 두 줄 설명과 화살표 104.
    const titleEnd = titleY(plan.frame) + 128 + Math.min(87, Math.max(50, w * 0.14));
    const rice = plan.foods[0]!;
    // 이름표는 제목 아래에서 시작하고, 생물(가운데에서 위로 78)은 화살표에 조금 걸치는 데까지만.
    expect(rice.label.y).toBeGreaterThanOrEqual(titleEnd - 4);
    expect(rice.y - 78 * rice.scale).toBeGreaterThanOrEqual(titleEnd - 30);
    if (h >= 580) expect(plan.frame.surface / h).toBeLessThan(0.72);
  });

  it('좁은 화면 — 앞뒤가 다른 생물(거북이·물고기)은 머리가 이름표에, 꼬리가 가장자리에 닿지 않게 줄인다', () => {
    // 가운데에서 [머리 끝, 꼬리 끝] — seaLayout 의 REACH 와 같은 값(그림을 고치면 함께 고친다).
    const reach: Partial<Record<MealStoryCreatureType, readonly [number, number]>> = { gimbap: [62, 112], dumpling: [84, 112], grilledfish: [92, 120], steamedegg: [126, 94], galbitang: [126, 94], sundaeguk: [126, 94], kimchijjigae: [126, 94], haejangguk: [126, 94] };
    for (const [w, h] of SCREENS.filter(([sw]) => sw < 720)) {
      seaPlan(seaFrame(w, h), model()).foods.forEach((s, i) => {
        const ends = reach[FOODS[i]![1]];
        if (!ends) return;
        const [front, back] = ends;
        const name = `${w} ${FOODS[i]![1]}`;
        // 이름표를 바라보고 있다 — 머리는 이름표 쪽, 꼬리는 바깥쪽.
        if (s.side < 0) {
          expect(s.x + front * s.scale, name).toBeLessThanOrEqual(s.label.x - 10);
          expect(s.x - back * s.scale, name).toBeGreaterThanOrEqual(3);
        } else {
          expect(s.x - front * s.scale, name).toBeGreaterThanOrEqual(s.label.x + 146 + 10);
          expect(s.x + back * s.scale, name).toBeLessThanOrEqual(w - 3);
        }
      });
    }
  });

  it('내 하루 평균 — 금은 정확한 깊이에, 글은 잠수함이 오가는 띠의 위나 아래에서 다른 글을 덮지 않는 자리에(사람마다 다른 값이라 어디에 와도)', () => {
    for (const [w, h] of SCREENS) {
      for (let mine = 300; mine <= 5100; mine += 30) {
        const plan = seaPlan(seaFrame(w, h), model({ mine }));
        const at = `${w} ${mine}mg`;
        const { y, label, sub } = plan.mine!;
        expect(y, at).toBeCloseTo(Math.min(depthY(plan.frame, mine), plan.sandY - 40));
        expect(label, at).toMatchObject({ w: MINE.w, h: MINE.h });
        expect(label.x, at).toBeGreaterThanOrEqual(0);
        expect(label.x + label.w, at).toBeLessThanOrEqual(w);
        // 잠수함은 화면 안에서 오가고, 제 글·기준선의 글·구간 이름 뒤로는 지나가지 않는다.
        expect(sub.x - sub.swing - SUBMARINE.half * sub.scale, at).toBeGreaterThanOrEqual(0);
        expect(sub.x + sub.swing + SUBMARINE.half * sub.scale, at).toBeLessThanOrEqual(w);
        const [top, bottom] = [y - SUBMARINE.up * sub.scale, y + SUBMARINE.down * sub.scale];
        const crosses = (from: number, height: number) => from < bottom && from + height > top;
        expect(crosses(label.y, label.h), `${at} 제 글`).toBe(false);
        expect(crosses(plan.limitTextY, 112), `${at} 기준선의 글`).toBe(false);
        plan.zones.forEach((z) => expect(crosses(z, 64), `${at} 구간`).toBe(false));
        // 그 띠의 가까이에 — 막히면 조금 더 떨어진다.
        expect(Math.min(Math.abs(label.y - bottom), Math.abs(label.y + label.h - top)), at).toBeLessThanOrEqual(42.01);
        // 글(상자 가운데 160px)이 음식 이름표나 기준선의 글과 조금 스치는 것은 봐준다 — 덮지는 않는다.
        const text: Box = { x: label.x + (label.w - 160) / 2, y: label.y, w: 160, h: label.h };
        const taken: Box[] = [...plan.foods.map((s) => ({ x: s.label.x, y: s.label.y, w: 146, h: 104 })), { x: w / 2 - 150, y: plan.limitTextY, w: 300, h: 112 }];
        for (const b of taken) {
          const over = Math.max(0, Math.min(text.x + text.w, b.x + b.w) - Math.max(text.x, b.x)) * Math.max(0, Math.min(text.y + text.h, b.y + b.h) - Math.max(text.y, b.y));
          expect(over / (text.w * text.h), at).toBeLessThan(0.3);
        }
      }
    }
  });

  it('기준선의 글은 금 아래에 — 내 잠수함이 거기를 지나면(기준을 조금 넘는 사람) 금과 잠수함의 위로 옮긴다', () => {
    const at = (mine: number | null) => seaPlan(seaFrame(390, 780), model({ mine }));
    for (const mine of [null, 1500, 2280, 2500, 3000]) expect(at(mine).limitTextY, `${mine}`).toBe(at(null).limitY + 24);
    for (const mine of [2300, 2315, 2330, 2345]) {
      const plan = at(mine);
      expect(plan.limitTextY + 112, `${mine}`).toBeLessThanOrEqual(plan.limitY - 24);
    }
  });

  it('이름표 뒤로 지나가는 잠수함은 옅어진다 — 뒤로 지나갈 글을 함께 알려 주고, 먹은 표시가 붙은 이름표는 한 줄 더 길게 비켜 준다', () => {
    const f = seaFrame(390, 780);
    const near = seaPlan(f, model({ mine: 1560 }));
    // 라면(열두째 — 이름표가 왼쪽) 하나만 같은 높이에 있다.
    const { label } = near.foods[11]!;
    expect(near.mine!.behind).toEqual([[label.x, label.x + 146]]);
    expect(seaPlan(f, model({ mine: 2150 })).mine!.behind).toEqual([]);
    const marked = seaPlan(f, model({ mine: 1560, badges: [11] }));
    expect(marked.foods[11]!.label.h).toBe(LABEL.h + LABEL.badge);
    const hits = (plan: SeaPlan) => hit({ ...plan.mine!.label, x: plan.mine!.label.x + 24, w: 160 }, { ...plan.foods[11]!.label, w: 146 });
    expect(hits(marked)).toBe(false);
  });

  it('바닥보다 깊은 값 — 내 평균과 먹은 음식은 모래 바로 위에(묻히거나 바다를 벗어나지 않는다), 여럿이면 차례로 쌓는다. 건너뛸 곳도 같다', () => {
    const deep = seaPlan(seaFrame(390, 780), model({ mine: 9000, pins: [{ depth: 7000, side: 1 }, { depth: 5200, side: 1 }, { depth: 3500, side: 1 }] }));
    expect(deep.mine!.y).toBe(deep.sandY - 40);
    expect(deep.mine!.label.y + MINE.h).toBeLessThan(deep.sandY - 24);
    expect(deep.pins.map((p) => Math.round(deep.sandY - p.y))).toEqual([40, 74, Math.round(deep.sandY - depthY(deep.frame, 3500))]);
    expect(reachY(deep, 9000)).toBe(deep.sandY - 40);
    expect(reachY(deep, 706)).toBe(depthY(deep.frame, 706));
  });

  it('내가 먹은 음식 — 같은 깊이에 사는 음식이 있으면 그 이름표에 붙고, 없으면 제 깊이에 따로 뜬다. 자리가 없으면 띄우지 않는다', () => {
    const depths = FOODS.map(([d]) => d);
    expect(settleEaten(depths, [1549, 2105, 1802])).toEqual([
      { kind: 'badge', food: 11 },
      // 김치찌개(열넷째 — 생물이 오른쪽)와 자장면 사이 — 바로 위 음식의 이름표 쪽.
      { kind: 'pin', depth: 2105, side: -1 },
      { kind: 'pin', depth: 1802, side: 1 },
    ]);
    // 이미 붙은 이름표, 앞서 띄운 것과 가까운 것은 띄우지 않는다(차례는 그대로).
    expect(settleEaten(depths, [1549, 1560, 2105, 2110])).toEqual([{ kind: 'badge', food: 11 }, null, { kind: 'pin', depth: 2105, side: -1 }, null]);
    expect(settleEaten(depths, [])).toEqual([]);
    expect(settleEaten([], [300])).toEqual([{ kind: 'pin', depth: 300, side: 1 }]);
  });

  it('따로 띄운 음식의 등불은 정확한 깊이에, 글은 기준선의 글을 피해 위나 아래로 비킨다', () => {
    const plan = seaPlan(seaFrame(390, 780), model({ pins: [{ depth: 2105, side: -1 }, { depth: 2296, side: 1 }, { depth: 2340, side: 1 }] }));
    const [far, above, below] = plan.pins;
    expect(far!.labelY).toBe(far!.y);
    expect(above!.y).toBeCloseTo(depthY(plan.frame, 2296));
    expect(above!.labelY).toBe(plan.limitY - 26);
    expect(below!.labelY).toBeGreaterThan(plan.limitTextY + 112);
    // 기준선의 글이 위로 옮겨 가면 그 위로 비킨다.
    const lifted = seaPlan(seaFrame(390, 780), model({ mine: 2330, pins: [{ depth: 2270, side: 1 }] }));
    expect(lifted.pins[0]!.labelY).toBeLessThan(lifted.limitTextY);
  });

  it('따로 띄운 음식이 여럿이어도 — 글끼리, 기준선·바닥의 글, 음식 이름표와 겹치지 않는다(어느 깊이에 몰려도)', () => {
    const depths = FOODS.map(([d]) => d);
    // 어긋난 것만 모아 한 번에 본다 — 자리마다 expect 를 부르면 수십만 번이라 바쁜 컴퓨터에서 시간을 넘긴다.
    const wrong: string[] = [];
    let seen = 0;
    for (const [w, h] of SCREENS)
      for (let first = 300; first <= 5200; first += 10)
        for (const gap of [25, 60]) {
          const eaten = [first + gap * 2, first + gap, first];
          const spots = settleEaten(depths, eaten);
          const pins = spots.flatMap((s) => (s?.kind === 'pin' ? [{ depth: s.depth, side: s.side }] : []));
          const badges = spots.flatMap((s) => (s?.kind === 'badge' ? [s.food] : []));
          const plan = seaPlan(seaFrame(w, h), model({ pins, badges }));
          plan.pins.forEach((p, i) => {
            seen += 1;
            const touches = (from: number, to: number) => p.labelY + 15 > from && p.labelY - 15 < to;
            const say = (what: string) => wrong.push(`${w} ${eaten.join('·')} ${what}`);
            if (plan.pins.slice(0, i).some((other) => Math.abs(other.labelY - p.labelY) < 33.9)) say('띠끼리');
            if (touches(plan.limitTextY, plan.limitTextY + 112)) say('기준선의 글');
            if (touches(plan.floorTextY, plan.floorTextY + 118)) say('바닥의 글');
            if (plan.foods.some((s) => touches(s.label.y, s.label.y + s.label.h))) say('이름표');
            if (p.labelY > plan.sandY - 40) say('모래');
            // 기준을 넘은 음식의 글은 선 아래에, 안 넘은 것은 위에.
            if (p.labelY > plan.limitY !== pins[i]!.depth > LIMIT_DEPTH) say('기준선의 어느 쪽');
          });
        }
    expect(wrong).toEqual([]);
    expect(seen).toBeGreaterThan(5000);
  });

  it('그림판 — 어디를 어떤 빠르기로 지나도 창을 덮고 바다를 벗어나지 않는다. 멈추면 위아래로 고르게, 움직이면 가는 쪽으로 더 나온다', () => {
    for (const [w, h] of SCREENS) {
      const plan = seaPlan(seaFrame(w, h), model());
      const size = filmHeight(plan);
      const end = plan.height - h;
      for (let i = 0; i <= 40; i += 1)
        for (const moved of [0, 12, -12, 95, -95, 4000, -4000]) {
          const view = (end * i) / 40;
          const top = filmTop(plan, view, moved);
          expect(top).toBeGreaterThanOrEqual(0);
          expect(top + size).toBeLessThanOrEqual(Math.ceil(plan.height));
          expect(top).toBeLessThanOrEqual(view + 0.5);
          expect(top + size).toBeGreaterThanOrEqual(view + h - 0.5);
        }
      const middle = end / 2;
      expect(middle - filmTop(plan, middle, 0)).toBeCloseTo(SPARE, -1);
      // 내려가는 중이면 아래가, 올라가는 중이면 위가 더 넉넉하다.
      expect(filmTop(plan, middle, 50)).toBeGreaterThan(filmTop(plan, middle, 0));
      expect(filmTop(plan, middle, -50)).toBeLessThan(filmTop(plan, middle, 0));
    }
  });

  it('위의 깊이 표시 — 물 위에서는 안내, 물속에서는 지금 깊이와 기준 대비 %. 고리는 기준에서 꽉 차고 넘으면 색이 바뀐다', () => {
    const limit = { value: 2300, unit: 'mg', label: '하루 기준' };
    expect(gaugeText(0, limit)).toEqual({ main: '수면', note: '아래로 내려가 봐요', ratio: 0, over: false });
    expect(gaugeText(3, limit)).toMatchObject({ main: '3mg', note: '하루 기준의 1% 미만' });
    expect(gaugeText(706.3, limit)).toMatchObject({ main: '706mg', note: '하루 기준의 31%', over: false });
    expect(gaugeText(2300, limit)).toMatchObject({ note: '하루 기준의 100%', ratio: 1, over: false });
    expect(gaugeText(3400, limit)).toEqual({ main: '3,400mg', note: '하루 기준의 148%', ratio: 1, over: true });
  });

  it('그림 표지의 음식 — 수면·얕은 곳·어스름한 곳·기준선 아래에서 하나씩, 값을 모르는 음식은 빼고 겹치면 하나만', () => {
    // 현미밥 · 김밥 · 순대국 · 김치우동.
    expect(posterFoods(FOODS.map(([d]) => Math.round((d / 2300) * 100)))).toEqual([0, 4, 10, 17]);
    expect(posterFoods([10, null, 20])).toEqual([0, 2]);
    expect(posterFoods([])).toEqual([]);
  });

  it('물빛 — 깊어질수록 어두워진다', () => {
    const light = (d: number) => waterRgb(d).reduce((s, v) => s + v, 0);
    for (let d = 0; d < 3500; d += 100) expect(light(d + 100), `${d}`).toBeLessThan(light(d));
    expect(waterRgb(9000)).toEqual(waterRgb(3500));
  });
});

/** 부르는 일만 적는 가짜 캔버스 — 받은 수가 모두 셀 수 있는 수인지 본다. */
const fakeCanvas = () => {
  const bad: string[] = [];
  const calls: string[] = [];
  let depth = 0;
  const gradient = { addColorStop: (o: number) => void (o >= 0 && o <= 1 ? undefined : bad.push(`addColorStop ${o}`)) };
  const ctx = new Proxy({} as Record<string, unknown>, {
    get: (own, name: string) => {
      if (name in own) return own[name];
      return (...args: unknown[]) => {
        calls.push(name);
        if (args.some((a) => typeof a === 'number' && !Number.isFinite(a))) bad.push(`${name}(${args.join(', ')})`);
        if (name === 'save') depth += 1;
        if (name === 'restore') depth -= 1;
        if (depth < 0) bad.push('restore 가 save 보다 많다');
        return name.startsWith('create') ? gradient : undefined;
      };
    },
    set: (own, name: string, value) => {
      if (typeof value === 'number' && !Number.isFinite(value)) bad.push(`${name} = ${value}`);
      own[name] = value;
      return true;
    },
  });
  return { brush: createBrush(ctx as unknown as CanvasRenderingContext2D), bad, calls, open: () => depth };
};

describe('바다의 그림(가짜 캔버스)', () => {
  it.each(MealStoryCreature.options)('%s — 계약의 이름마다 그림이 있고, 어느 순간·어느 깊이에서도 예외·NaN 이 없다', (creature) => {
    for (const t of [0, 0.7, 6.2, 1234.5])
      for (const facing of [1, -1] as const) {
        const c = fakeCanvas();
        drawCreature(c.brush, creature, { t, phase: t % 5, facing, deep: facing > 0 ? 0 : 1 });
        expect(c.bad).toEqual([]);
        expect(c.open()).toBe(0);
        // 빈 그림이 아니다.
        expect(c.calls.filter((n) => n === 'fill' || n === 'stroke').length).toBeGreaterThan(20);
      }
  });

  it('나머지(알갱이·멸치 떼·눈금·소금통·기준선·바닥·잠수함·등불) — 수면에서 바닥까지 어디서나', () => {
    for (const [w, h] of [SCREENS[1], SCREENS[6]]) {
      const plan: SeaPlan = seaPlan(seaFrame(w, h), model({ mine: 2140, pins: [{ depth: 2296, side: 1 }] }));
      const f = plan.frame;
      const drawn = new Map<string, number>();
      const end = plan.height - h;
      for (const view of [...Array.from({ length: Math.ceil(end / (h / 2)) }, (_, i) => (i * h) / 2), end]) {
        const depth = depthAt(f, view);
        const film = { top: filmTop(plan, view, 0), h: filmHeight(plan) };
        const parts: Record<string, (b: Brush) => void> = {
          알갱이: (b) => drawDrift(b, f, 3.3, film, view, depth),
          '멸치 떼': (b) => drawSchools(b, f, 3.3, film),
          눈금: (b) => drawRuler(b, f, film),
          소금통: (b) => drawShaker(b, f, 3.3, film),
          기준선: (b) => drawLimit(b, plan, 3.3, film),
          바닥: (b) => drawFloor(b, plan, 3.3, film, true),
          잠수함: (b) => drawSubmarine(b, plan, 3.3, film),
          등불: (b) => plan.pins.forEach((p) => drawPin(b, f, p.y - film.top, p.labelY - film.top, p.side, 3.3)),
        };
        for (const [name, draw] of Object.entries(parts)) {
          const c = fakeCanvas();
          draw(c.brush);
          expect(c.bad, `${name} ${view}`).toEqual([]);
          expect(c.open(), name).toBe(0);
          if (c.calls.length > 0) drawn.set(name, (drawn.get(name) ?? 0) + 1);
        }
      }
      // 저마다 제 깊이에서는 그려지고, 소금통·기준선·바닥·잠수함은 화면 밖이면 그리지 않는다.
      expect([...drawn.keys()].sort()).toEqual(['기준선', '눈금', '등불', '멸치 떼', '바닥', '소금통', '알갱이', '잠수함']);
      for (const name of ['소금통', '기준선', '바닥', '잠수함']) expect(drawn.get(name), name).toBeLessThan(8);
    }
  });

  it('알갱이는 창에서 센 자리에 뜬다 — 그림판이 어디에 놓여도 보이는 자리는 같다(그림판이 옮겨 갈 때 튀지 않는다)', () => {
    const plan = seaPlan(seaFrame(390, 780), model());
    const view = 4000;
    /** 창 안에 그려진 알갱이의 y(창의 위 끝에서). */
    const seen = (film: { top: number; h: number }): number[] => {
      const ys: number[] = [];
      const c = fakeCanvas();
      drawDrift({ ...c.brush, dot: (_x, y) => void ys.push(y + film.top - view) }, plan.frame, 5, film, view, 1200);
      return ys.filter((y) => y > 0 && y < 780).map((y) => Math.round(y * 100) / 100);
    };
    const h = filmHeight(plan);
    const still = seen({ top: filmTop(plan, view, 0), h });
    expect(still.length).toBeGreaterThan(60);
    expect(seen({ top: filmTop(plan, view, 60), h })).toEqual(still);
    expect(seen({ top: filmTop(plan, view, -60), h })).toEqual(still);
  });

  it('내 평균을 모르면 잠수함이 없고, 소금 이야기가 아니면 바닥에 소금 결정이 없다', () => {
    const plan = seaPlan(seaFrame(390, 780), model());
    const none = fakeCanvas();
    drawSubmarine(none.brush, plan, 1, { top: plan.limitY, h: 780 });
    expect(none.calls).toEqual([]);
    const count = (salt: boolean) => {
      const c = fakeCanvas();
      drawFloor(c.brush, plan, 1, { top: plan.sandY - 300, h: 780 }, salt);
      return c.calls.length;
    };
    expect(count(true)).toBeGreaterThan(count(false) * 1.5);
  });
});
