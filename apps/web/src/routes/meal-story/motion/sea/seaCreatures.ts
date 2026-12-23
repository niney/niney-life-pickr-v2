import type { MealStoryCreatureType } from '@repo/api-contract';
import {
  boneMeat,
  eggHalf,
  face,
  finPath,
  fishEye,
  herb,
  kimchi,
  mussel,
  scallion,
  scatter,
  shrimp,
  squidRing,
  strip,
  sundae,
  tofu,
  type Brush,
  type Stop,
} from './seaBrush';

// 음식이 바다 생물로 — 면은 해파리(엎은 그릇이 갓, 면발이 촉수, 고명이 그 사이를 떠다닌다), 뚝배기는 거북이(등에 국물이 끓는다),
// 김밥·만두·고등어는 물고기, 피자는 가오리, 밥은 조개, 샐러드·비빔밥은 말미잘. 원고의 creature 이름마다 그림 하나.
// 좌표는 생물의 가운데가 (0, 0), 폭이 약 160 인 자기 자리이고 크기·놓는 곳은 부르는 쪽이 정한다. t 는 초 — 같은 t 면 같은 그림이다.

export interface Pose {
  t: number;
  /** 생물마다 다른 박자(0~). */
  phase: number;
  /** 바라보는 쪽(1 오른쪽 · -1 왼쪽) — 이름표를 바라본다. */
  facing: 1 | -1;
  /** 얼마나 깊은지(0~1) — 깊은 곳에서는 스스로 빛난다. */
  deep: number;
}

type Draw = (b: Brush, p: Pose) => void;

// ── 해파리(면) ──

/** 촉수 사이를 떠다니는 고명의 자리 — [x, y, 기울기]. */
type Drift = (x: number, y: number, k: number) => readonly [number, number, number];

interface JellySpec {
  /** 몸에서 번지는 빛 — 국물 색. */
  glow: string;
  bowl: readonly Stop[];
  foot: string;
  rim: string;
  /** 냄비 손잡이 색. */
  handles?: string;
  /** 그릇에 두른 띠. */
  band?: string;
  broth: readonly [string, string];
  /** 면발 — 앞·뒤·끝(끝은 투명해지며 사라진다). */
  noodle: readonly [string, string, string];
  count: number;
  width: number;
  length: number;
  /** 꼬불꼬불한 정도(라면). */
  curl?: number;
  tops: (b: Brush, drift: Drift) => void;
}

const HALF = 80;

const dome = (b: Brush): void => {
  const { c } = b;
  c.beginPath();
  c.moveTo(-HALF, 0);
  c.bezierCurveTo(-HALF, -46, -56, -82, -27, -89);
  c.lineTo(27, -89);
  c.bezierCurveTo(56, -82, HALF, -46, HALF, 0);
  c.ellipse(0, 0, HALF, 15, 0, 0, Math.PI, true);
  c.closePath();
};

const bell = (b: Brush, o: JellySpec, p: Pose, beat: number): void => {
  const { c } = b;
  c.save();
  c.scale(1 + beat * 0.05, 1 - beat * 0.06);
  // 그릇 굽(엎었으니 맨 위).
  c.beginPath();
  c.moveTo(-25, -86);
  c.lineTo(-21, -99);
  c.ellipse(0, -99, 21, 4.5, 0, Math.PI, 0);
  c.lineTo(25, -86);
  c.closePath();
  c.fillStyle = o.foot;
  c.fill();
  if (o.handles) {
    c.strokeStyle = o.handles;
    c.lineWidth = 7;
    c.lineCap = 'round';
    for (const s of [-1, 1]) {
      c.beginPath();
      c.moveTo(s * 72, -34);
      c.bezierCurveTo(s * 98, -44, s * 104, -14, s * 80, -12);
      c.stroke();
    }
  }
  // 아래에서 올려다본 그릇 안(국물)과 먼 쪽 테두리.
  b.dot(0, 0, HALF, 15, b.rad(0, -4, 4, HALF, [0, o.broth[0]], [1, o.broth[1]]));
  b.oval(0, 0, HALF - 1, 14.5);
  c.strokeStyle = o.rim;
  c.lineWidth = 4.5;
  c.stroke();
  dome(b);
  c.fillStyle = b.lin(-HALF, -80, HALF, 0, ...o.bowl);
  c.fill();
  c.save();
  dome(b);
  c.clip();
  if (o.band) {
    c.strokeStyle = o.band;
    for (const [y, h] of [
      [-1, 5],
      [-9, 1.6],
    ] as const) {
      b.oval(0, y, 86, 17, 0, Math.PI, Math.PI * 2);
      c.lineWidth = h;
      c.stroke();
    }
  }
  // 왼쪽 위에서 드는 빛과 오른쪽 그늘.
  c.fillStyle = b.lin(-HALF, 0, HALF, 0, [0, 'rgba(255,255,255,.34)'], [0.22, 'rgba(255,255,255,0)'], [0.68, 'rgba(6,16,40,0)'], [1, 'rgba(6,16,40,.34)']);
  c.fillRect(-HALF, -110, HALF * 2, 130);
  b.dot(-44, -56, 6, 19, 'rgba(255,255,255,.55)', 0.55);
  c.restore();
  // 가까운 쪽 테두리.
  b.oval(0, 0, HALF - 1, 15, 0, Math.PI, Math.PI * 2);
  c.strokeStyle = o.rim;
  c.lineWidth = 5;
  c.stroke();
  face(b, 0, -44, 17, 5.4, p.t, p.phase);
  c.restore();
};

const POINTS = 34;

const strands = (b: Brush, o: JellySpec, p: Pose, beat: number): void => {
  const { c } = b;
  const { t, phase } = p;
  const squeeze = 1 + beat * 0.05;
  const curl = o.curl ?? 0;
  c.lineCap = 'round';
  c.lineJoin = 'round';
  // 뒤 가닥을 먼저, 앞 가닥을 나중에.
  for (const front of [false, true]) {
    for (let i = front ? 1 : 0; i < o.count; i += 2) {
      const f = i / (o.count - 1);
      const x0 = -62 + 124 * f;
      const len = o.length * (0.72 + 0.38 * scatter(i * 3.1 + phase));
      c.beginPath();
      for (let j = 0; j <= POINTS; j += 1) {
        const u = j / POINTS;
        const sway = Math.sin(t * 1.1 - u * 3.3 + i * 0.42 + phase) * (3 + 13 * u + 22 * u * u);
        const wave = curl ? Math.sin(u * len * 0.23 + i * 1.9) * curl * (0.75 + 0.25 * Math.sin(t + i)) : 0;
        const x = x0 * squeeze * (1 - 0.34 * Math.sin(u * 2.5)) + sway + wave;
        const y = (1 - (Math.abs(f - 0.5) * 2) ** 2) * 5 + u * len * (1 + beat * 0.035);
        if (j === 0) c.moveTo(x, y);
        else c.lineTo(x, y);
      }
      const [near, far, tip] = o.noodle;
      const body = front ? near : far;
      c.strokeStyle = b.lin(0, 0, 0, len, [0, body], [0.62, body], [1, tip]);
      c.lineWidth = o.width * (front ? 1 : 0.86);
      c.stroke();
      if (front && o.width > 3) {
        c.strokeStyle = b.lin(0, 0, 0, len, [0, 'rgba(255,255,255,.5)'], [0.6, 'rgba(255,255,255,.26)'], [1, 'rgba(255,255,255,0)']);
        c.lineWidth = o.width * 0.26;
        c.stroke();
      }
    }
  }
};

const jelly =
  (o: JellySpec): Draw =>
  (b, p) => {
    const beat = Math.sin(p.t * 1.5 + p.phase);
    b.glow(0, 40, 205, o.glow, 0.3 + 0.3 * p.deep);
    bell(b, o, p, beat);
    strands(b, o, p, beat);
    o.tops(b, (x, y, k) => [x + Math.sin(p.t * 0.8 + k * 2.1) * 7, y + Math.cos(p.t * 0.65 + k * 1.7) * 6, Math.sin(p.t * 0.5 + k) * 0.5 + k]);
  };

/** 고명 여러 개 — 정해진 흩어짐으로 촉수 사이에. top·step 은 위 끝과 간격. */
const sprinkle = (n: number, seed: number, top: number, step: number, drift: Drift, draw: (x: number, y: number, rot: number, k: number) => void): void => {
  for (let k = 0; k < n; k += 1) {
    const [x, y, r] = drift(scatter(k + seed) * 116 - 58, top + k * step, k + seed);
    draw(x, y, r, k);
  }
};

const PORCELAIN: readonly Stop[] = [
  [0, '#ffffff'],
  [0.55, '#f1ede4'],
  [1, '#c9c6c4'],
];
const STEEL: readonly Stop[] = [
  [0, '#f7fbfd'],
  [0.35, '#b9c7cf'],
  [0.55, '#eef4f7'],
  [1, '#7d8d98'],
];
// 양은 냄비.
const POT: Pick<JellySpec, 'bowl' | 'foot' | 'rim' | 'handles'> = {
  bowl: [
    [0, '#fff0b0'],
    [0.35, '#efc650'],
    [0.6, '#fbe28d'],
    [1, '#ad7a1e'],
  ],
  foot: '#c08f2c',
  rim: '#ffeaa0',
  handles: '#d9a93a',
};
const CHINA: Pick<JellySpec, 'bowl' | 'foot' | 'rim'> = { bowl: PORCELAIN, foot: '#d8d3ca', rim: '#fffdf8' };

const ramen = jelly({
  ...POT,
  glow: '255,166,70',
  broth: ['#ff8a3d', '#c9491a'],
  noodle: ['#ffd97a', '#f0b64a', 'rgba(244,184,80,0)'],
  count: 13,
  width: 5.6,
  length: 158,
  curl: 6.2,
  tops: (b, drift) => {
    const [x, y] = drift(24, 62, 0);
    eggHalf(b, x, y, 15, 0.3);
    sprinkle(6, 1, 42, 17, drift, (sx, sy, r) => scallion(b, sx, sy, 5.6, r));
  },
});

const kimchiramen = jelly({
  ...POT,
  glow: '255,110,54',
  broth: ['#ff5a2b', '#a81c0c'],
  noodle: ['#ffbf5e', '#ee8f3c', 'rgba(240,140,60,0)'],
  count: 13,
  width: 5.6,
  length: 172,
  curl: 6.2,
  tops: (b, drift) => {
    sprinkle(8, 12, 22, 14, drift, (x, y, r, k) => kimchi(b, x, y, 11, r, k % 3 === 0));
    const [x, y] = drift(-24, 66, 0);
    eggHalf(b, x, y, 14, 0.2);
  },
});

const jajangmyeon = jelly({
  ...CHINA,
  glow: '196,140,92',
  band: '#c9372c',
  broth: ['#4a2a18', '#1e0f08'],
  noodle: ['#f3d9a0', '#d9b06c', 'rgba(226,186,120,0)'],
  count: 13,
  width: 6.6,
  length: 172,
  tops: (b, drift) => {
    for (let i = 0; i < 9; i += 1) {
      const [x, y, r] = drift(scatter(i + 9) * 118 - 59, 16 + scatter(i + 40) * 44, i);
      b.at(x, y, r, () => {
        b.bar(-8, -6, 16, 12, 5, i % 3 ? '#3b1f11' : '#6b3b1f');
        b.bar(-4, -4, 6, 2, 1, 'rgba(255,220,180,.35)');
      });
    }
    for (let k = 1; k < 7; k += 1) {
      const [x, y, r] = drift(k * 17 - 58, 58 + (k % 3) * 20, k);
      strip(b, x, y, 24, 4, r, '#7ccf5e');
    }
  },
});

const jjamppong = jelly({
  ...CHINA,
  glow: '255,84,48',
  band: '#2456a8',
  broth: ['#ff5a2b', '#a81c0c'],
  noodle: ['#ffc38a', '#ee8b4e', 'rgba(240,120,70,0)'],
  count: 13,
  width: 6.2,
  length: 186,
  tops: (b, drift) => {
    const put = (x: number, y: number, k: number, draw: (x: number, y: number, r: number) => void) => draw(...drift(x, y, k));
    put(-36, 52, 0, (x, y, r) => shrimp(b, x, y, 13, r));
    put(34, 44, 1, (x, y, r) => mussel(b, x, y, 13, r));
    put(4, 92, 2, (x, y, r) => squidRing(b, x, y, 12, r));
    put(-24, 118, 3, (x, y, r) => mussel(b, x, y, 11, r));
    put(42, 104, 4, (x, y, r) => shrimp(b, x, y, 11, r + 2));
    for (let k = 1; k < 5; k += 1) put(k * 26 - 66, 74 + (k % 2) * 40, k + 5, (x, y, r) => scallion(b, x, y, 5.2, r));
  },
});

const udon = jelly({
  ...CHINA,
  glow: '255,226,170',
  band: '#1f8a70',
  broth: ['#ffe9b8', '#d9ae62'],
  noodle: ['#fffaf0', '#e9dcc4', 'rgba(244,232,208,0)'],
  count: 10,
  width: 10,
  length: 196,
  tops: (b, drift) => {
    const put = (x: number, y: number, k: number, draw: (x: number, y: number, r: number) => void) => draw(...drift(x, y, k));
    put(-30, 54, 0, (x, y, r) => shrimp(b, x, y, 13, r));
    put(30, 72, 1, (x, y, r) => squidRing(b, x, y, 13, r));
    put(-8, 112, 2, (x, y, r) => shrimp(b, x, y, 11, r + 1.4));
    for (let k = 1; k < 6; k += 1) put(k * 22 - 66, 40 + (k % 3) * 34, k + 3, (x, y, r) => strip(b, x, y, 20, 6, r, k % 2 ? '#4fae52' : '#ff8d5c'));
  },
});

const kimchiudon = jelly({
  ...CHINA,
  glow: '255,128,72',
  band: '#d9502c',
  broth: ['#ff8a4a', '#c23a16'],
  noodle: ['#fff0dc', '#efc9a4', 'rgba(248,206,166,0)'],
  count: 10,
  width: 9.6,
  length: 184,
  tops: (b, drift) => {
    sprinkle(7, 21, 24, 17, drift, (x, y, r, k) => kimchi(b, x, y, 12, r, k % 4 === 0));
    // 유부.
    for (let k = 0; k < 2; k += 1) {
      const [x, y, r] = drift(k * 52 - 28, 58 + k * 30, k + 2);
      b.at(x, y, r, () => {
        b.bar(-13, -9, 26, 18, 4, '#d99a3e');
        b.bar(-10, -7, 20, 7, 3, 'rgba(255,232,176,.55)');
      });
    }
    sprinkle(4, 33, 52, 22, drift, (x, y, r) => scallion(b, x, y, 5, r));
  },
});

const pho = jelly({
  bowl: [
    [0, '#f3fbf4'],
    [0.5, '#cfe6d8'],
    [1, '#7fa796'],
  ],
  foot: '#9dc0b0',
  rim: '#f4fff8',
  glow: '226,236,190',
  broth: ['#f2e2b4', '#c79a55'],
  noodle: ['#ffffff', '#e2e6e0', 'rgba(240,246,240,0)'],
  count: 17,
  width: 4.4,
  length: 168,
  tops: (b, drift) => {
    for (let k = 0; k < 3; k += 1) {
      const [x, y, r] = drift(k * 40 - 40, 46 + (k % 2) * 34, k);
      b.at(x, y, r, () => {
        b.dot(0, 0, 15, 8, '#a4604a');
        b.dot(-3, -2, 8, 2.4, 'rgba(255,220,200,.5)', 0.2);
      });
    }
    sprinkle(5, 3, 34, 19, drift, (x, y, r) => herb(b, x, y, 9, r));
  },
});

const perillanoodle = jelly({
  bowl: [
    [0, '#fbf1de'],
    [0.5, '#e6d2ae'],
    [1, '#a88858'],
  ],
  foot: '#b99a68',
  rim: '#fff6e2',
  band: '#8a6a3e',
  glow: '240,222,180',
  broth: ['#f7ecd2', '#cdb380'],
  noodle: ['#fff6e0', '#e8d8b4', 'rgba(242,228,196,0)'],
  count: 11,
  width: 8,
  length: 160,
  tops: (b, drift) => {
    // 애호박 반달과 들깨.
    for (let k = 0; k < 4; k += 1) {
      const [x, y, r] = drift(k * 32 - 48, 42 + (k % 2) * 40, k + 1);
      b.at(x, y, r, () => {
        b.oval(0, 0, 12, 12, 0, 0, Math.PI);
        b.c.fillStyle = '#4d9a45';
        b.c.fill();
        b.oval(0, 0, 9.4, 9.4, 0, 0, Math.PI);
        b.c.fillStyle = '#eef6c8';
        b.c.fill();
      });
    }
    sprinkle(16, 50, 18, 7, drift, (x, y) => b.dot(x, y, 2, 2, '#6a5238'));
  },
});

const naengmyeon = jelly({
  bowl: STEEL,
  foot: '#93a2ac',
  rim: '#e9f1f5',
  glow: '150,220,235',
  broth: ['#e6f2ea', '#9fc3b8'],
  noodle: ['#b29a8a', '#8a7468', 'rgba(150,128,116,0)'],
  count: 21,
  width: 3.1,
  length: 172,
  tops: (b, drift) => {
    // 얼음, 열무 줄기, 달걀.
    for (let k = 0; k < 4; k += 1) {
      const [x, y, r] = drift(scatter(k + 60) * 100 - 50, 30 + k * 26, k + 4);
      b.at(x, y, r, () => {
        b.bar(-9, -9, 18, 18, 4, 'rgba(214,242,252,.5)');
        b.bar(-6, -6, 7, 5, 2, 'rgba(255,255,255,.75)');
      });
    }
    for (let k = 0; k < 5; k += 1) {
      const [x, y, r] = drift(k * 26 - 52, 48 + (k % 3) * 28, k);
      strip(b, x, y, 26, 4.4, r, '#a9d977');
      b.at(x, y, r, () => herb(b, 17, 0, 9, 0.2, '#3f8f3e'));
    }
    const [x, y] = drift(-22, 60, 0);
    eggHalf(b, x, y, 15, 0.2);
  },
});

// ── 거북이(뚝배기) ──

interface TurtleSpec {
  glow: string;
  soup: readonly [string, string];
  /** 그릇 위로 봉긋이 부푼 달걀찜. */
  puff?: boolean;
  tops: (b: Brush) => void;
}

const SKIN = ['#a9c8a0', '#5d8f78', '#33604f'] as const;

const flipper = (b: Brush, x: number, y: number, rot: number, len: number, wid: number, far: boolean): void =>
  b.at(x, y, rot, () => {
    finPath(b, len, wid);
    b.c.fillStyle = b.lin(0, -wid, len, wid, [0, far ? SKIN[1] : SKIN[0]], [1, far ? SKIN[2] : SKIN[1]]);
    b.c.fill();
    for (let i = 0; i < 4; i += 1) b.dot(len * (0.26 + i * 0.16), -wid * 0.22 + (i % 2) * 4, 4.4 - i * 0.5, 3.2, 'rgba(20,60,48,.22)');
  });

const turtleHead = (b: Brush, p: Pose, bob: number, lag: number): void =>
  b.at(82, 2 + bob * 2.4, -0.14 + lag * 0.05, () => {
    const { c } = b;
    c.beginPath();
    c.moveTo(-34, -8);
    c.bezierCurveTo(-14, -14, -8, -25, 14, -24);
    c.bezierCurveTo(36, -23, 42, -4, 34, 8);
    c.bezierCurveTo(24, 20, -6, 20, -34, 22);
    c.closePath();
    c.fillStyle = b.lin(0, -24, 0, 24, [0, SKIN[0]], [1, SKIN[1]]);
    c.fill();
    const open = (p.t * 0.23 + scatter(p.phase)) % 1 > 0.965 ? 0.14 : 1;
    b.dot(17, -7, 5, 5 * open, '#1b130e');
    if (open > 0.5) b.dot(18.8, -9, 1.8, 1.8, '#fff');
    c.strokeStyle = '#1f4a3c';
    c.lineWidth = 2.1;
    c.lineCap = 'round';
    c.beginPath();
    c.arc(25, 1, 8, 0.5, 1.7);
    c.stroke();
    b.dot(9, 5, 6, 4, 'rgba(255,120,104,.32)');
  });

const turtle =
  (o: TurtleSpec): Draw =>
  (b, p) => {
    const { c } = b;
    const { t, phase } = p;
    const paddle = Math.sin(t * 1.35 + phase);
    const lag = Math.sin(t * 1.35 + phase - 0.9);
    c.save();
    c.scale(p.facing, 1);
    b.glow(0, -10, 170, o.glow, 0.22 + 0.3 * p.deep);
    flipper(b, 34, 14, 0.5 + lag * 0.34, 62, 19, true);
    flipper(b, -42, 22, 2.35 + lag * 0.2, 44, 15, true);
    c.fillStyle = SKIN[2];
    c.beginPath();
    c.moveTo(-62, 18);
    c.lineTo(-92, 26 + paddle * 4);
    c.lineTo(-60, 34);
    c.fill();
    turtleHead(b, p, paddle, lag);
    // 뚝배기.
    c.beginPath();
    c.moveTo(-74, -30);
    c.bezierCurveTo(-74, 14, -52, 42, -34, 44);
    c.lineTo(34, 44);
    c.bezierCurveTo(52, 42, 74, 14, 74, -30);
    c.closePath();
    c.fillStyle = b.lin(-72, 0, 72, 0, [0, '#6a4c3b'], [0.28, '#3f2b21'], [0.75, '#241712'], [1, '#120b08']);
    c.fill();
    c.strokeStyle = 'rgba(255,220,190,.16)';
    c.lineWidth = 2;
    for (const y of [-8, 6]) {
      b.oval(0, y, 70 - (y + 8) * 0.5, 13, 0, 0.1, Math.PI - 0.1);
      c.stroke();
    }
    b.dot(-52, 2, 5, 20, 'rgba(255,236,218,.30)', 0.32);
    b.dot(0, -31, 77, 17, b.lin(-76, 0, 76, 0, [0, '#8a6650'], [0.5, '#4a3327'], [1, '#22150f']));
    // 국물(또는 부푼 달걀찜)과 건더기.
    const soup = b.rad(-14, -38, 4, 78, [0, o.soup[0]], [1, o.soup[1]]);
    if (o.puff) {
      c.beginPath();
      c.moveTo(-66, -32);
      c.bezierCurveTo(-62, -74, -28, -78, 0, -72 + paddle * 2);
      c.bezierCurveTo(34, -80, 64, -70, 66, -32);
      c.ellipse(0, -32, 66, 12, 0, 0, Math.PI);
      c.fillStyle = soup;
      c.fill();
      b.dot(-28, -62, 15, 5, 'rgba(255,255,255,.42)', -0.2);
    } else b.dot(0, -32, 67, 12.5, soup);
    o.tops(b);
    // 보글보글.
    for (let i = 0; i < 7; i += 1) {
      const u = (t * (0.24 + scatter(i) * 0.14) + scatter(i + 20)) % 1;
      const r = 2 + scatter(i + 7) * 5;
      b.oval((scatter(i + 3) - 0.5) * 96 + Math.sin(t * 2 + i) * 4, -44 - u * 78 - (o.puff ? 26 : 0), r, r);
      c.strokeStyle = `rgba(255,255,255,${0.55 * (1 - u)})`;
      c.lineWidth = 1.4;
      c.stroke();
    }
    flipper(b, 44, 26, 0.92 + paddle * 0.42, 74, 23, false);
    flipper(b, -34, 34, 2.2 + paddle * 0.26, 48, 17, false);
    c.restore();
  };

const steamedegg = turtle({
  glow: '255,220,110',
  soup: ['#ffe68a', '#eeb634'],
  puff: true,
  tops: (b) => {
    for (let i = 0; i < 6; i += 1) scallion(b, -34 + i * 14, -60 + (i % 2) * 7, 3.6, i);
  },
});

const galbitang = turtle({
  glow: '240,226,190',
  soup: ['#f7efd6', '#d9c594'],
  tops: (b) => {
    boneMeat(b, -20, -36, 27, -0.12);
    for (let i = 0; i < 6; i += 1) scallion(b, 8 + i * 9, -36 + (i % 3) * 5, 4, i);
  },
});

const sundaeguk = turtle({
  glow: '244,232,214',
  soup: ['#fffaf0', '#dccfb6'],
  tops: (b) => {
    sundae(b, -34, -37, 16, -0.1);
    sundae(b, 2, -32, 16, 0.16);
    sundae(b, 36, -38, 14, -0.06);
    for (let i = 0; i < 7; i += 1) strip(b, -48 + i * 16, -28 + (i % 2) * 4, 15, 2.8, i * 0.9, '#3f9a48');
  },
});

const kimchijjigae = turtle({
  glow: '255,96,52',
  soup: ['#ff7a3c', '#b32a10'],
  tops: (b) => {
    for (let i = 0; i < 4; i += 1) kimchi(b, -46 + i * 30, -30 + (i % 2) * 5, 9, i);
    tofu(b, -30, -36, 11, -0.1);
    tofu(b, -2, -30, 11, 0.15);
    tofu(b, 28, -37, 10, -0.05);
    for (let i = 0; i < 4; i += 1) scallion(b, -16 + i * 16, -39 + (i % 2) * 6, 3.6, i);
  },
});

const haejangguk = turtle({
  glow: '255,120,70',
  soup: ['#e8713a', '#8a2a12'],
  tops: (b) => {
    boneMeat(b, -26, -42, 31, -0.34);
    boneMeat(b, 16, -37, 28, 0.16);
    for (let i = 0; i < 5; i += 1) b.dot(-50 + i * 25, -29 + (i % 2) * 4, 9, 3.4, '#5d8a3c', i * 0.7);
  },
});

// ── 물고기·가오리·조개·말미잘 ──

const gimbap: Draw = (b, { t, phase, facing }) => {
  const { c } = b;
  const s = Math.sin(t * 2.6 + phase);
  b.glow(0, 0, 135, '190,230,200', 0.16);
  c.save();
  c.scale(facing, 1);
  c.rotate(Math.sin(t * 0.9 + phase) * 0.05);
  // 꼬리·등·배 지느러미 — 비치는 김.
  c.beginPath();
  c.moveTo(-46, -4);
  c.bezierCurveTo(-70, -22, -92, -48 + s * 8, -112, -44 + s * 12);
  c.bezierCurveTo(-98, -16, -98, 14, -112, 42 + s * 12);
  c.bezierCurveTo(-90, 46 + s * 6, -68, 22, -46, 8);
  c.fillStyle = b.lin(-110, 0, -40, 0, [0, 'rgba(60,120,86,.25)'], [1, 'rgba(24,62,44,.95)']);
  c.fill();
  c.strokeStyle = 'rgba(190,235,205,.35)';
  c.lineWidth = 1.6;
  for (let i = -2; i <= 2; i += 1) {
    c.beginPath();
    c.moveTo(-54, i * 3);
    c.quadraticCurveTo(-80, i * 9, -103, i * 16 + s * 11);
    c.stroke();
  }
  c.fillStyle = 'rgba(28,72,50,.88)';
  c.beginPath();
  c.moveTo(-28, -50);
  c.bezierCurveTo(-14, -84, 18, -86 + s * 3, 32, -48);
  c.fill();
  c.beginPath();
  c.moveTo(-18, 52);
  c.bezierCurveTo(-14, 78, 8, 80 - s * 3, 20, 50);
  c.fill();
  // 김, 밥, 속.
  b.dot(0, 0, 60, 60, b.rad(-16, -20, 6, 66, [0, '#2c4a38'], [0.8, '#122219'], [1, '#0a140f']));
  b.dot(0, 0, 53, 53, b.rad(-14, -18, 4, 56, [0, '#ffffff'], [1, '#ebe5d6']));
  for (let i = 0; i < 74; i += 1) {
    const a = scatter(i) * Math.PI * 2;
    const r = 31 + scatter(i + 99) * 19;
    b.dot(Math.cos(a) * r, Math.sin(a) * r, 3.7, 1.7, 'rgba(178,166,140,.38)', a + scatter(i + 5) * 3);
  }
  c.save();
  b.oval(0, 0, 30, 30);
  c.clip();
  c.fillStyle = '#3f8a3c';
  c.fillRect(-40, -40, 80, 80);
  c.lineWidth = 3;
  for (let i = 0; i < 22; i += 1) {
    c.strokeStyle = i % 2 ? '#2d6e30' : '#64ad4c';
    c.beginPath();
    c.arc(scatter(i) * 60 - 30, scatter(i + 8) * 60 - 30, 9, 0, 3);
    c.stroke();
  }
  b.bar(-23, -23, 20, 20, 3, '#ffd23c');
  b.bar(-20, -20, 6, 6, 1, 'rgba(255,255,255,.45)');
  b.bar(1, -22, 20, 17, 3, '#f58ea0');
  for (let i = 0; i < 5; i += 1) b.dot(-19 + i * 5.5, 6 + (i % 2) * 5, 4, 4, '#ff8a2b');
  b.bar(6, 0, 19, 13, 3, '#ffe07a');
  b.dot(-4, 20, 9, 4.6, '#7a4a2a', 0.2);
  b.dot(13, 19, 8, 4.4, '#7a4a2a', -0.3);
  c.restore();
  b.at(-14, 38, 0.5 + s * 0.28, () => {
    finPath(b, -30, 13);
    c.fillStyle = 'rgba(40,96,68,.9)';
    c.fill();
  });
  fishEye(b, 39, -13, 11.5);
  b.dot(55, 9 + s, 4.4, 6.4 + s, '#e8846f');
  b.dot(35, 6, 7, 4.6, 'rgba(255,120,104,.4)');
  c.restore();
};

const dumpling: Draw = (b, { t, phase, facing }) => {
  const { c } = b;
  const s = Math.sin(t * 2.2 + phase);
  const puff = 1 + Math.sin(t * 1.1 + phase) * 0.03;
  b.glow(0, 0, 130, '255,232,190', 0.18);
  c.save();
  c.scale(facing * puff, puff);
  c.rotate(Math.sin(t * 0.8 + phase) * 0.06);
  c.beginPath();
  c.moveTo(-60, 4);
  c.quadraticCurveTo(-92, -30 + s * 8, -112, -26 + s * 12);
  c.quadraticCurveTo(-98, 6, -112, 34 + s * 12);
  c.quadraticCurveTo(-88, 34, -60, 16);
  c.fillStyle = b.lin(-120, 0, -60, 0, [0, 'rgba(255,236,204,.25)'], [1, 'rgba(248,220,176,.95)']);
  c.fill();
  // 노릇하게 구운 배.
  c.beginPath();
  c.moveTo(-80, 22);
  c.bezierCurveTo(-74, -36, -36, -56, 2, -56);
  c.bezierCurveTo(42, -56, 76, -34, 82, 20);
  c.bezierCurveTo(84, 38, 60, 44, 0, 44);
  c.bezierCurveTo(-60, 44, -82, 40, -80, 22);
  c.fillStyle = b.lin(0, -62, 0, 46, [0, '#fff8ea'], [0.52, '#f8e2b8'], [0.8, '#dc9c4c'], [1, '#a55c1e']);
  c.fill();
  // 등의 주름.
  for (let i = 0; i < 9; i += 1) {
    const a = Math.PI * (1.08 + i * 0.105);
    const x = Math.cos(a) * 73;
    const y = 14 + Math.sin(a) * 67;
    b.dot(x, y, 13, 10, i % 2 ? '#fdf0d4' : '#f3dbad', a + 1.57);
    c.strokeStyle = 'rgba(170,112,52,.4)';
    c.lineWidth = 2;
    c.beginPath();
    c.moveTo(x * 0.97, y + 5);
    c.quadraticCurveTo(x * 0.84, y + 18, x * 0.8, y + 27);
    c.stroke();
  }
  b.dot(-26, -24, 20, 6, 'rgba(255,255,255,.55)', -0.35);
  for (let i = 0; i < 6; i += 1) b.dot(-50 + i * 20, 35 + (i % 2) * 3, 9, 3.4, 'rgba(120,60,20,.35)', 0.1);
  b.at(6, 18, 0.7 + s * 0.3, () => {
    finPath(b, -32, 14);
    c.fillStyle = 'rgba(247,214,164,.96)';
    c.fill();
  });
  fishEye(b, 48, -6, 11);
  c.strokeStyle = '#8a4a20';
  c.lineWidth = 2.4;
  c.lineCap = 'round';
  c.beginPath();
  c.arc(66, 10, 6, 0.8, 2.4);
  c.stroke();
  b.dot(44, 11, 7.5, 4.8, 'rgba(255,120,104,.4)');
  c.restore();
};

const grilledfish: Draw = (b, { t, phase, facing }) => {
  const { c } = b;
  const s = Math.sin(t * 3 + phase);
  b.glow(0, 0, 130, '190,236,240', 0.16);
  c.save();
  c.scale(facing, 1);
  c.rotate(Math.sin(t * 1.2 + phase) * 0.05);
  c.beginPath();
  c.moveTo(-70, 0);
  c.quadraticCurveTo(-94, -16, -118, -36 + s * 10);
  c.quadraticCurveTo(-102, 0, -118, 34 + s * 10);
  c.quadraticCurveTo(-94, 16, -70, 6);
  c.fillStyle = b.lin(-120, 0, -70, 0, [0, '#8fb6bd'], [1, '#4c7f8c']);
  c.fill();
  c.fillStyle = '#3f7280';
  c.beginPath();
  c.moveTo(-14, -28);
  c.quadraticCurveTo(6, -54, 30, -28);
  c.fill();
  c.beginPath();
  c.moveTo(-34, 24);
  c.quadraticCurveTo(-26, 42, -8, 28);
  c.fill();
  const body = () => {
    c.beginPath();
    c.moveTo(-78, 2);
    c.bezierCurveTo(-44, -38, 44, -44, 88, -4);
    c.bezierCurveTo(94, 4, 88, 12, 80, 14);
    c.bezierCurveTo(40, 40, -44, 34, -78, 2);
    c.closePath();
  };
  body();
  c.fillStyle = b.lin(0, -36, 0, 34, [0, '#1f5a6b'], [0.38, '#4d99a6'], [0.55, '#dff0ea'], [1, '#c5d6d0']);
  c.fill();
  c.save();
  body();
  c.clip();
  // 등의 물결무늬와 석쇠 자국.
  c.strokeStyle = 'rgba(10,46,60,.75)';
  c.lineWidth = 4.4;
  c.lineCap = 'round';
  for (let i = 0; i < 9; i += 1) {
    c.beginPath();
    c.moveTo(-56 + i * 14, -36);
    c.quadraticCurveTo(-48 + i * 14, -20, -58 + i * 14, -8);
    c.stroke();
  }
  c.strokeStyle = 'rgba(120,58,22,.72)';
  c.lineWidth = 6;
  for (let i = 0; i < 4; i += 1) {
    c.beginPath();
    c.moveTo(-46 + i * 26, 26);
    c.lineTo(-22 + i * 26, -18);
    c.stroke();
  }
  c.fillStyle = 'rgba(255,196,110,.20)';
  c.fillRect(-90, -40, 190, 90);
  b.dot(6, -20, 50, 4, 'rgba(255,255,255,.4)', -0.04);
  c.restore();
  c.strokeStyle = 'rgba(20,60,74,.45)';
  c.lineWidth = 2.4;
  c.beginPath();
  c.arc(50, -2, 22, 2.2, 4);
  c.stroke();
  b.at(26, 8, 0.5 + s * 0.22, () => {
    finPath(b, -32, 11);
    c.fillStyle = '#5e9aa5';
    c.fill();
  });
  fishEye(b, 66, -8, 8.6);
  c.restore();
};

const pizza: Draw = (b, { t, phase }) => {
  const { c } = b;
  // 날개짓 — 두 끝이 오르내리고 가운데는 조금 늦게 따라온다.
  const wing = Math.sin(t * 1.7 + phase) * 17;
  const mid = Math.sin(t * 1.7 + phase - 0.8) * 7;
  b.glow(0, 4, 150, '255,196,96', 0.22);
  c.save();
  c.rotate(-0.1 + Math.sin(t * 0.7 + phase) * 0.06);
  c.lineCap = 'round';
  // 늘어진 치즈가 꼬리.
  for (let i = 0; i < 3; i += 1) {
    c.beginPath();
    for (let j = 0; j <= 20; j += 1) {
      const u = j / 20;
      const x = (i - 1) * 4 + Math.sin(t * 1.9 - u * 4 + i) * 15 * u;
      const y = 80 + u * (78 + i * 11);
      if (j === 0) c.moveTo(x, y);
      else c.lineTo(x, y);
    }
    c.strokeStyle = b.lin(0, 80, 0, 170, [0, '#ffd15a'], [1, 'rgba(255,214,110,0)']);
    c.lineWidth = 6 - i * 1.5;
    c.stroke();
  }
  const body = () => {
    c.beginPath();
    c.moveTo(-84, -34 + wing);
    c.quadraticCurveTo(-46, -46 + mid, 0, -44);
    c.quadraticCurveTo(46, -46 + mid, 84, -34 + wing);
    c.quadraticCurveTo(42, 16 + mid, 6, 84);
    c.quadraticCurveTo(0, 92, -6, 84);
    c.quadraticCurveTo(-42, 16 + mid, -84, -34 + wing);
    c.closePath();
  };
  body();
  c.fillStyle = b.lin(-60, -50, 40, 80, [0, '#ffe28a'], [0.6, '#f9b93c'], [1, '#e8912a']);
  c.fill();
  c.save();
  body();
  c.clip();
  for (let i = 0; i < 9; i += 1) b.dot(scatter(i) * 130 - 65, scatter(i + 11) * 110 - 40, 11, 7, 'rgba(226,74,34,.55)', i);
  for (let i = 0; i < 8; i += 1) b.dot(scatter(i + 31) * 120 - 60, scatter(i + 43) * 100 - 36, 12, 6.5, 'rgba(255,240,180,.75)', i * 2);
  for (const [x, y, r] of [
    [-40, -13, 14],
    [2, 6, 15],
    [42, -14, 14],
    [-8, 47, 11.5],
    [-5, -26, 10],
  ] as const) {
    const yy = y + ((wing * Math.abs(x)) / 84) * 0.8;
    b.dot(x, yy, r, r * 0.88, b.rad(x - 3, yy - 4, 1, r, [0, '#e85a3a'], [1, '#a82318']));
    b.dot(x - r * 0.3, yy - r * 0.32, r * 0.3, r * 0.16, 'rgba(255,190,150,.55)', -0.4);
  }
  c.strokeStyle = '#3d7f3a';
  c.lineWidth = 3;
  for (let i = 0; i < 6; i += 1) {
    c.beginPath();
    c.arc(scatter(i + 60) * 90 - 45, scatter(i + 70) * 66 - 22, 6, i, i + 2.2);
    c.stroke();
  }
  c.restore();
  // 도우 테두리가 머리.
  c.beginPath();
  c.moveTo(-86, -37 + wing);
  c.quadraticCurveTo(-46, -58 + mid, 0, -55);
  c.quadraticCurveTo(46, -58 + mid, 86, -37 + wing);
  c.strokeStyle = '#a9622a';
  c.lineWidth = 27;
  c.stroke();
  c.strokeStyle = b.lin(0, -72, 0, -36, [0, '#f2c27c'], [1, '#c98540']);
  c.lineWidth = 22;
  c.stroke();
  c.strokeStyle = 'rgba(255,240,206,.55)';
  c.lineWidth = 4;
  c.beginPath();
  c.moveTo(-72, -47 + wing);
  c.quadraticCurveTo(-40, -64 + mid, -4, -62);
  c.stroke();
  face(b, 0, -55, 15, 5, t, phase);
  c.restore();
};

const rice: Draw = (b, { t, phase }) => {
  const { c } = b;
  const open = 0.3 + Math.sin(t + phase) * 0.1;
  b.glow(0, -6, 140, '255,255,240', 0.24);
  const shell = (flip: 1 | -1) => {
    c.beginPath();
    c.moveTo(-70, 0);
    c.bezierCurveTo(-66, 44 * flip, -30, 62 * flip, 0, 62 * flip);
    c.bezierCurveTo(30, 62 * flip, 66, 44 * flip, 70, 0);
    c.ellipse(0, 0, 70, 11, 0, 0, Math.PI, flip < 0);
    c.closePath();
  };
  const ribs = (tipX: number, tipY: number) => {
    for (let i = -5; i <= 5; i += 1) {
      c.beginPath();
      c.moveTo(i * 5, 6);
      c.quadraticCurveTo(i * 11, tipY * 0.45, i * tipX, tipY);
      c.stroke();
    }
  };
  // 위 껍데기 — 왼쪽을 축으로 여닫는다.
  b.at(-66, -4, -open, () => {
    c.translate(66, 0);
    shell(-1);
    c.fillStyle = b.lin(0, -62, 0, 6, [0, '#f7b8a8'], [0.6, '#fde0d2'], [1, '#fff7ef']);
    c.fill();
    c.save();
    shell(-1);
    c.clip();
    c.strokeStyle = 'rgba(226,120,104,.5)';
    c.lineWidth = 3;
    ribs(15, -66);
    c.restore();
    b.dot(0, 0, 66, 9, 'rgba(120,40,40,.28)');
  });
  // 밥 — 진주처럼.
  c.save();
  c.beginPath();
  c.moveTo(-60, 2);
  c.bezierCurveTo(-54, -40, -24, -52, 2, -52);
  c.bezierCurveTo(30, -52, 56, -38, 60, 2);
  c.closePath();
  c.fillStyle = b.lin(0, -52, 0, 6, [0, '#fff9ea'], [1, '#e2cda2']);
  c.fill();
  c.clip();
  for (let i = 0; i < 86; i += 1) {
    b.dot(scatter(i) * 120 - 60, -50 + scatter(i + 50) * 54, 5, 2.4, i % 3 ? 'rgba(255,253,244,.95)' : 'rgba(190,150,96,.5)', scatter(i + 9) * 3);
  }
  c.restore();
  face(b, 4, -20, 14, 4.8, t, phase);
  // 아래 껍데기가 밥공기.
  shell(1);
  c.fillStyle = b.lin(-70, 0, 70, 0, [0, '#ffffff'], [0.5, '#f4efe6'], [1, '#c8c2ba']);
  c.fill();
  c.save();
  shell(1);
  c.clip();
  c.strokeStyle = '#3f86c8';
  b.oval(0, 6, 72, 13, 0, 0, Math.PI);
  c.lineWidth = 5;
  c.stroke();
  b.oval(0, 14, 71, 13, 0, 0, Math.PI);
  c.lineWidth = 1.6;
  c.stroke();
  c.strokeStyle = 'rgba(120,140,160,.16)';
  c.lineWidth = 3;
  ribs(5, 66);
  c.restore();
};

/** 말미잘의 몸이 되는 그릇 — 앞모습에 얼굴. */
const anemoneBowl = (b: Brush, stops: readonly Stop[], rim: string, t: number, phase: number): void => {
  const { c } = b;
  c.beginPath();
  c.moveTo(-74, -2);
  c.bezierCurveTo(-68, 34, -34, 52, 0, 52);
  c.bezierCurveTo(34, 52, 68, 34, 74, -2);
  c.ellipse(0, -2, 74, 9, 0, 0, Math.PI);
  c.closePath();
  c.fillStyle = b.lin(-74, 0, 74, 0, ...stops);
  c.fill();
  b.dot(-52, 18, 4.5, 15, 'rgba(255,255,255,.5)', 0.5);
  b.oval(0, -2, 73, 9, 0, 0, Math.PI);
  c.strokeStyle = rim;
  c.lineWidth = 4;
  c.stroke();
  face(b, 0, 24, 15, 5, t, phase);
};

const LEAVES = [
  ['#2f8f3e', '#8fd95c'],
  ['#3aa04a', '#b9ec7a'],
  ['#6b2f5c', '#b2619a'],
] as const;

const salad: Draw = (b, { t, phase }) => {
  const { c } = b;
  b.glow(0, -20, 140, '170,240,150', 0.2);
  const leaf = (x: number, h: number, w: number, [root, tip]: readonly [string, string], i: number) =>
    b.at(x, 6, 0, () => {
      const sway = Math.sin(t * 1.1 + i * 0.8 + phase) * 13;
      const steps = 7;
      const edge = (u: number, j: number) => w * Math.sin(u * 2.75 + 0.24) * (1 + 0.2 * (j % 2 ? 1 : -1));
      c.beginPath();
      c.moveTo(0, 0);
      for (let j = 0; j <= steps; j += 1) c.lineTo(-edge(j / steps, j) + sway * (j / steps) ** 2, (-h * j) / steps);
      for (let j = steps; j >= 0; j -= 1) c.lineTo(edge(j / steps, j) + sway * (j / steps) ** 2, (-h * j) / steps);
      c.closePath();
      c.fillStyle = b.lin(0, 0, 0, -h, [0, root], [1, tip]);
      c.lineJoin = 'round';
      c.fill();
      c.strokeStyle = 'rgba(255,255,255,.36)';
      c.lineWidth = 2.4;
      c.beginPath();
      c.moveTo(0, 0);
      c.quadraticCurveTo(sway * 0.2, -h * 0.5, sway * 0.9, -h * 0.92);
      c.stroke();
    });
  (
    [
      [-50, 74, 17, 0],
      [-28, 96, 21, 1],
      [46, 78, 18, 0],
      [22, 102, 22, 1],
      [-6, 88, 19, 2],
      [60, 54, 14, 1],
      [-64, 52, 14, 1],
    ] as const
  ).forEach(([x, h, w, k], i) => leaf(x, h, w, LEAVES[k], i));
  for (const [x, y, r] of [
    [-34, -14, 13],
    [34, -18, 14],
    [6, -8, 12],
  ] as const) {
    const yy = y + Math.sin(t + x) * 2;
    b.dot(x, yy, r, r, b.rad(x - 4, yy - 5, 1, r, [0, '#ff8a70'], [1, '#d92f22']));
    b.dot(x - 4, yy - 5, 3.4, 2.2, 'rgba(255,255,255,.75)', -0.6);
  }
  anemoneBowl(
    b,
    [
      [0, '#ffffff'],
      [0.5, '#eef4f2'],
      [1, '#b9c7c8'],
    ],
    '#fff',
    t,
    phase,
  );
};

/** 비빔밥의 나물 — [색, 굵기, 끝에 달린 것(콩나물 머리·잎), 가닥 수]. 색깔끼리 모아 그릇에 돌려 담는다. */
const NAMUL = [
  { color: '#ff8a2b', width: 5, count: 4, tip: null },
  { color: '#fbf6e4', width: 4.4, count: 5, tip: '#ffd94d' },
  { color: '#7a4e2e', width: 5, count: 4, tip: null },
  { color: '#3f8f3e', width: 5.4, count: 5, tip: '#5bb04e' },
  { color: '#e8452a', width: 4.4, count: 4, tip: null },
  { color: '#eadfb8', width: 4.6, count: 4, tip: null },
] as const;

const bibimbap: Draw = (b, { t, phase }) => {
  const { c } = b;
  b.glow(0, -16, 145, '255,206,110', 0.22);
  c.lineCap = 'round';
  const total = NAMUL.reduce((n, k) => n + k.count, 0);
  let i = 0;
  for (const kind of NAMUL) {
    for (let k = 0; k < kind.count; k += 1, i += 1) {
      const f = i / (total - 1);
      const x0 = -62 + 124 * f;
      const h = 62 + 34 * Math.sin(f * Math.PI) + scatter(i + 3) * 14;
      const sway = Math.sin(t * 1.25 + i * 0.36 + phase) * 11 + (f - 0.5) * 26;
      const [tx, ty] = [x0 + sway, -h];
      c.beginPath();
      c.moveTo(x0, 4);
      c.bezierCurveTo(x0, -h * 0.4, x0 + sway * 0.2, -h * 0.7, tx, ty);
      c.strokeStyle = kind.color;
      c.lineWidth = kind.width;
      c.stroke();
      c.strokeStyle = 'rgba(255,255,255,.28)';
      c.lineWidth = kind.width * 0.26;
      c.stroke();
      if (kind.tip) b.dot(tx, ty, 5.4, 4.2, kind.tip, sway * 0.05);
    }
  }
  // 가운데에 달걀프라이.
  b.dot(0, -18, 33, 15, '#fffdf6', 0.03);
  b.dot(-22, -12, 13, 8, '#fffdf6');
  b.dot(3, -21, 14, 9.5, b.rad(-1, -25, 1, 15, [0, '#ffd95c'], [1, '#f49a1c']));
  b.dot(-2, -25, 4.4, 2.2, 'rgba(255,255,255,.75)', -0.4);
  // 놋그릇.
  anemoneBowl(
    b,
    [
      [0, '#fff0b4'],
      [0.3, '#e6bb4e'],
      [0.6, '#f6da84'],
      [1, '#a4741c'],
    ],
    '#ffeeb0',
    t,
    phase,
  );
};

const DRAW: Readonly<Record<MealStoryCreatureType, Draw>> = {
  rice,
  salad,
  grilledfish,
  steamedegg,
  gimbap,
  dumpling,
  pizza,
  bibimbap,
  perillanoodle,
  galbitang,
  sundaeguk,
  ramen,
  pho,
  kimchijjigae,
  jajangmyeon,
  kimchiramen,
  jjamppong,
  kimchiudon,
  haejangguk,
  naengmyeon,
  udon,
};

export const drawCreature = (b: Brush, creature: MealStoryCreatureType, pose: Pose): void => DRAW[creature](b, pose);
