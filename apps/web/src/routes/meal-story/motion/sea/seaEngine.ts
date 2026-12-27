import { createBrush } from './seaBrush';
import { drawCreature } from './seaCreatures';
import { LIMIT_DEPTH, SPARE, clamp, depthAt, depthY, filmHeight, filmTop, gaugeText, reachY, seaFrame, seaPlan, titleY, type Film, type SeaModel, type SeaPlan } from './seaLayout';
import { drawDrift, drawFloor, drawLimit, drawPin, drawRuler, drawSchools, drawShaker, drawSubmarine } from './seaLife';
import { createWater, waterColor, type Water } from './seaWater';

// 바다를 돌리는 부분 — 스크롤한 만큼의 깊이를 매 프레임 그린다(물은 WebGL, 생물은 2D 캔버스, 글은 DOM). React 는 글과 단추만 그리고,
// 자리는 여기서 정한다 — 요소는 data-sea 이름으로 찾는다(MealStorySea 의 짜임과 맞춘다).
// 스크롤은 브라우저가 한다: 글은 문서의 제자리에 놓고, 그림판(film — 두 캔버스)도 문서에 놓아 그려 둔 채로 함께 밀려 올라간다. 엔진은 뒤따라
// 그림판을 옮기며 그 자리의 바다를 다시 그릴 뿐이라, 한두 프레임 늦어도 그림과 글이 손가락에서 떨어지지 않는다. 그림판은 창보다 위아래로
// 넉넉해(SPARE) 그사이 드러나는 자리도 그려져 있다. 창에 붙여 두고(sticky) 스크롤한 만큼 옮겨 그리면 모두가 29ms(1~2프레임) 늦게, 그것도
// 들쭉날쭉 따라온다 — 아이폰은 120Hz 여도 웹의 그리기를 초당 60번(저전력 모드는 30번)만 부른다(2026-12-27).
// 바다는 화면이 붙을 때 한 번만 띄운다. 놓을 것(음식·내 평균·먹은 음식)은 show 로 받고, 로그인한 사람의 값이 늦게 오면 그것만 바꾼다 — 바다를
// 새로 띄우면 물이 다시 준비되느라 깜박이고, 헤엄치던 길이 도중에 끊긴다.

export interface SeaLimit {
  value: number;
  unit: string;
  label: string;
}

/** 바다에 놓을 것. */
export interface SeaScene {
  model: SeaModel;
  limit: SeaLimit;
  /** '동작 줄이기' — 스스로 움직이지 않고 스크롤한 만큼만 바뀐다. */
  still: boolean;
}

export type SeaTarget = number | 'surface' | 'floor';

export interface SeaEngine {
  /** 놓을 것을 받아 그린다 — 처음 한 번은 꼭, 값이 바뀌면 다시. 보던 깊이와 헤엄치던 길은 그대로다. */
  show: (scene: SeaScene) => void;
  /** 그 깊이(또는 수면·바닥)까지 헤엄쳐 간다. 가는 길에 손을 대면(스크롤·누르기) 멈춘다. */
  diveTo: (target: SeaTarget) => void;
  /** 초점을 바다로 — 누른 단추가 사라진 뒤에도 키보드로 이어서 오르내리게. */
  focus: () => void;
  stop: () => void;
}

interface Placed {
  el: HTMLElement;
  /** null 이면 x 는 CSS 가 정한다(가운데 정렬·가장자리). */
  x: number | null;
  y: number;
  h: number;
  /** 지금 보이는 정도(0~1) — null 이면 숨겼고, 없으면 아직 적지 않았다. 바뀔 때만 고쳐 적는다. */
  shown?: number | null;
}

/** 가만히 있은 지 이만큼 지나면 두 프레임에 한 번만 그린다(배터리). */
const IDLE_AFTER = 2500;
/** '동작 줄이기'에서 멈춰 있는 순간(초) — 생물이 모두 보기 좋게 펴진 때. */
const STILL_AT = 2.4;
/** 바닥으로 갈 때 모래를 이만큼(창 높이의 비율) 남긴다. */
const FLOOR_PEEK = 0.24;

export const startSea = (root: HTMLElement, start: 'surface' | 'floor'): SeaEngine => {
  const all = (name: string): HTMLElement[] => [...root.querySelectorAll<HTMLElement>(`[data-sea="${name}"]`)];
  const one = (name: string): HTMLElement => {
    const el = all(name)[0];
    if (!el) throw new Error(`바다 화면에 '${name}' 이 없다`);
    return el;
  };
  const scroller = one('scroller');
  const body = one('body');
  const stage = one('stage');
  const filmBox = one('film');
  const waterCanvas = one('water') as HTMLCanvasElement;
  const lifeCanvas = one('life') as HTMLCanvasElement;
  const gauge = { box: one('gauge'), main: one('gauge-main'), note: one('gauge-note'), ring: one('gauge-ring') };

  const c = lifeCanvas.getContext('2d');
  const brush = c ? createBrush(c) : null;
  /** 생물 캔버스의 촘촘함 — 그릴 때마다 다시 정한다(그래픽 기억을 잃었다 되살아난 캔버스는 배율이 1 로 돌아가 있다). */
  let ratio = 1;
  let water: Water | null = null;
  let scene: SeaScene | null = null;
  let plan: SeaPlan | null = null;
  let placed: Placed[] = [];
  let raf = 0;
  let swim = 0;
  const last = { scroll: -1, top: -1, moved: 0, shown: -1, behind: '', odd: false };

  /** 물 캔버스의 촘촘함 — 그림판이 창보다 커서 조금 성기게(물은 흐릿해 티가 나지 않는다). */
  const sizeWater = (p: SeaPlan) => water?.resize(p.frame.w, filmHeight(p), Math.min(window.devicePixelRatio || 1, 1.25));

  const openWater = () => {
    water = createWater(waterCanvas);
    waterCanvas.style.display = water ? '' : 'none';
    if (plan) sizeWater(plan);
    last.scroll = -1;
  };
  // 그래픽 기억을 잃으면(다른 탭·절전) 같은 물빛의 그러데이션으로 이어 가고, 되살아나면 물을 다시 준비한다.
  const onLost = (e: Event) => {
    e.preventDefault();
    water = null;
    waterCanvas.style.display = 'none';
    last.scroll = -1;
    last.top = -1;
  };
  openWater();
  const redraw = () => void (last.scroll = -1);
  waterCanvas.addEventListener('webglcontextlost', onLost);
  waterCanvas.addEventListener('webglcontextrestored', openWater);
  lifeCanvas.addEventListener('contextrestored', redraw);

  /** 창의 위 끝이 바다의 어디인지 — 바다의 끝에서는 바닥 이야기가 올라오니 거기서 멈춘다. */
  const pinned = (p: SeaPlan): number => clamp(scroller.scrollTop, 0, Math.max(0, p.height - p.frame.h));

  const scrollFor = (p: SeaPlan, target: SeaTarget): number =>
    clamp(
      target === 'surface' ? 0 : target === 'floor' ? p.height - p.frame.h * FLOOR_PEEK : reachY(p, target) - p.frame.h * 0.48,
      0,
      Math.max(0, scroller.scrollHeight - scroller.clientHeight),
    );

  /** WebGL 이 없을 때의 물 — 같은 물빛의 그러데이션. */
  const paintFallback = (p: SeaPlan, film: Film) => {
    const line = clamp(((p.frame.surface - film.top) / film.h) * 100, 0, 100);
    const depthIn = (ratio: number) => Math.max(0, (film.top + film.h * ratio - p.frame.surface) / p.frame.k);
    const sky = line > 0 ? `#bfe4ea 0%, #fff1d6 ${line}%, ` : '';
    filmBox.style.background = `linear-gradient(${sky}${waterColor(depthIn(line / 100))} ${line}%, ${waterColor(depthIn(0.6))} 60%, ${waterColor(depthIn(1))} 100%)`;
  };

  const draw = (now: number) => {
    if (!plan || !scene) return;
    const p = plan;
    const f = p.frame;
    const { model, limit, still } = scene;
    const t = still ? STILL_AT : now / 1000;
    const scroll = pinned(p);
    const depth = depthAt(f, scroll);
    const moved = last.scroll < 0 ? 0 : scroll - last.scroll;
    const film: Film = { top: filmTop(p, scroll, moved), h: filmHeight(p) };
    if (film.top !== last.top) filmBox.style.transform = `translate3d(0, ${film.top}px, 0)`;
    if (water) water.draw(t, { w: f.w, h: f.h, scroll, k: f.k, surface: f.surface, lamp: clamp((depth - 1700) / 700, 0, 1), above: scroll - film.top });
    else if (film.top !== last.top) paintFallback(p, film);
    // 아주 세게 튕겨 그림판보다 앞서 간 순간에 비치는 색 — 가는 쪽 가장자리의 물빛(깊이 50 마다 고쳐 적는다).
    const edge = (film.top + (moved < 0 ? 0 : film.h) - f.surface) / f.k;
    const behind = waterColor(Math.max(0, Math.round(edge / 50) * 50));
    if (behind !== last.behind) scroller.style.backgroundColor = behind;

    if (brush && c) {
      c.setTransform(ratio, 0, 0, ratio, 0, 0);
      c.clearRect(0, 0, f.w, film.h);
      drawRuler(brush, f, film);
      drawSchools(brush, f, t, film);
      drawDrift(brush, f, t, film, scroll, depth);
      if (model.salt) drawShaker(brush, f, t, film);
      drawLimit(brush, p, t, film);
      drawFloor(brush, p, t, film, model.salt);
      p.foods.forEach((spot, i) => {
        const y = spot.y - film.top;
        const food = model.foods[i];
        if (!food || y < -340 || y > film.h + 190) return;
        const phase = i * 1.37;
        c.save();
        // 좁은 화면은 가장자리까지 꽉 차 있어 좌우로는 조금만 흔들린다.
        c.translate(spot.x + Math.sin(t * 0.42 + phase) * (f.wide ? 9 : 3), y + Math.sin(t * 0.9 + phase) * 6);
        c.scale(spot.scale, spot.scale);
        drawCreature(brush, food.creature, { t, phase, facing: spot.side < 0 ? 1 : -1, deep: clamp((food.depth - 1400) / 1300, 0, 1) });
        c.restore();
      });
      drawSubmarine(brush, p, t, film);
      for (const pin of p.pins) {
        const y = pin.y - film.top;
        if (y > -160 && y < film.h + 160) drawPin(brush, f, y, pin.labelY - film.top, pin.side, t);
      }
    }

    // 글은 문서의 제자리에 있다 — 창에 가까운 것만 보이고, 아래에서 올라오며 나타난다(맨 위의 제목은 처음부터 보인다).
    for (const n of placed) {
      const top = n.y - scroll;
      const show = top + n.h < -SPARE || top > f.h + 20 ? null : scroll < 4 && n.y < f.h ? 1 : clamp((f.h - top) / 130, 0, 1);
      if (show === n.shown) continue;
      n.shown = show;
      n.el.style.visibility = show === null ? 'hidden' : 'visible';
      if (show === null) continue;
      n.el.style.opacity = `${show}`;
      n.el.style.transform = `translate3d(${n.x ?? 0}px, ${n.y + (1 - show) * 18}px, 0)`;
    }

    // 가장 깊은 음식 아래에는 값이 없다 — 깊이 표시는 그 음식의 값에 머문다.
    const value = (Math.min(depth, Math.max(0, ...model.foods.map((x) => x.depth))) * limit.value) / LIMIT_DEPTH;
    const shown = Math.round(value);
    if (shown !== last.shown) {
      const text = gaugeText(value, limit);
      gauge.main.textContent = text.main;
      gauge.note.textContent = text.note;
      gauge.ring.style.strokeDashoffset = `${100 - text.ratio * 100}`;
      gauge.box.toggleAttribute('data-over', text.over);
      last.shown = shown;
    }
    last.scroll = scroll;
    last.top = film.top;
    last.behind = behind;
  };

  const layout = () => {
    const [w, h] = [scroller.clientWidth, scroller.clientHeight];
    if (!scene || w === 0 || h === 0) return;
    const before = plan;
    // 창 크기가 바뀌어도 보던 깊이에 그대로 — 바닥 이야기를 읽던 중이면 바다의 끝에서 떨어진 만큼을 지킨다.
    const past = before ? scroller.scrollTop - (before.height - before.frame.h) : 0;
    const depth = before ? depthAt(before.frame, pinned(before)) : 0;
    const next = seaPlan(seaFrame(w, h), scene.model);
    plan = next;
    stage.style.height = `${h}px`;
    filmBox.style.height = `${filmHeight(next)}px`;
    body.style.height = `${next.height}px`;
    // 크기가 그대로면(값만 바뀌었으면) 캔버스도 스크롤도 그대로 둔다 — 관성으로 내려가는 중일 수 있다.
    if (!before || before.frame.w !== w || before.frame.h !== h) {
      ratio = Math.min(window.devicePixelRatio || 1, 2);
      lifeCanvas.width = Math.round(w * ratio);
      lifeCanvas.height = Math.round(filmHeight(next) * ratio);
      sizeWater(next);
      if (before) {
        if (past > 0) scroller.scrollTop = next.height - h + past;
        else if (depth > 0) scroller.scrollTop = depthY(next.frame, depth) - h * 0.5;
      } else if (start === 'floor') scroller.scrollTop = scrollFor(next, 'floor');
    }
    const at = (name: string, spots: readonly { x: number | null; y: number; h: number }[]): Placed[] =>
      all(name).flatMap((el, i) => {
        const s = spots[i];
        return s ? [{ el, ...s }] : [];
      });
    placed = [
      ...at('title', [{ x: null, y: titleY(next.frame), h: 220 }]),
      ...at('food', next.foods.map((s) => s.label)),
      ...at('zone', next.zones.map((y) => ({ x: null, y, h: 80 }))),
      ...at('limit', [{ x: null, y: next.limitTextY, h: 150 }]),
      ...at('mine', next.mine ? [next.mine.label] : []),
      ...at('pin', next.pins.map((p) => ({ x: null, y: p.labelY - 15, h: 30 }))),
      ...at('floor-text', [{ x: null, y: next.floorTextY, h: 130 }]),
    ];
    // 다음 프레임을 기다리지 않고 바로 그린다 — 크기를 바꾸면 캔버스가 비는데, 크기 알림은 그 프레임의 그리기가 끝난 뒤에 온다(기다리면
    // 창을 끄는 동안 내내 빈 화면이 보인다).
    last.scroll = -1;
    last.top = -1;
    last.shown = -1;
    draw(performance.now());
  };

  const loop = (now: number) => {
    raf = requestAnimationFrame(loop);
    if (!plan || !scene) return;
    const moved = pinned(plan) !== last.scroll;
    if (moved) last.moved = now;
    // 바다가 다 올라가 보이지 않으면 그리지 않는다(바닥 이야기를 읽는 중).
    if (scroller.scrollTop > plan.height + 8 && !moved) return;
    if (scene.still && !moved) return;
    last.odd = !last.odd;
    if (!moved && now - last.moved > IDLE_AFTER && last.odd) return;
    draw(now);
  };

  const stopSwim = () => {
    cancelAnimationFrame(swim);
    swim = 0;
  };
  const focus = () => scroller.focus({ preventScroll: true });
  const diveTo = (target: SeaTarget) => {
    if (!plan || !scene) return;
    stopSwim();
    focus();
    const from = scroller.scrollTop;
    const far = Math.abs(scrollFor(plan, target) - from);
    if (scene.still || far < 8) {
      scroller.scrollTop = scrollFor(plan, target);
      return;
    }
    const duration = clamp(500 + far * 0.2, 600, 2600);
    let started = 0;
    const step = (now: number) => {
      if (!plan) return;
      started ||= now;
      const u = Math.min(1, (now - started) / duration);
      const eased = u < 0.5 ? 4 * u ** 3 : 1 - (-2 * u + 2) ** 3 / 2;
      // 닿을 곳은 그때그때 다시 센다 — 가는 길에 창 크기나 놓인 것이 바뀔 수 있다.
      scroller.scrollTop = from + (scrollFor(plan, target) - from) * eased;
      swim = u < 1 ? requestAnimationFrame(step) : 0;
    };
    swim = requestAnimationFrame(step);
  };

  const interrupts = ['wheel', 'touchstart', 'keydown'] as const;
  for (const name of interrupts) scroller.addEventListener(name, stopSwim, { passive: true });
  const watcher = new ResizeObserver(layout);
  watcher.observe(scroller);
  raf = requestAnimationFrame(loop);

  return {
    show: (next) => {
      scene = next;
      layout();
    },
    diveTo,
    focus,
    stop: () => {
      cancelAnimationFrame(raf);
      stopSwim();
      watcher.disconnect();
      for (const name of interrupts) scroller.removeEventListener(name, stopSwim);
      waterCanvas.removeEventListener('webglcontextlost', onLost);
      waterCanvas.removeEventListener('webglcontextrestored', openWater);
      lifeCanvas.removeEventListener('contextrestored', redraw);
      water?.dispose();
      water = null;
      plan = null;
    },
  };
};
