// 바다 생물을 그리는 붓 — 2D 캔버스에 자주 쓰는 모양(번지는 빛·그러데이션·눈과 입)과 음식 고명을 모았다. 생물은 seaCreatures, 바다의
// 나머지(물방울·멸치 떼·모래·잠수함)는 seaLife 가 이 붓으로 그린다. 그림은 모두 코드다(이미지 없음).

export const TAU = Math.PI * 2;

/** 번호 → 0~1 의 정해진 흩어짐(그릴 때마다 같은 값이 나와야 그림이 튀지 않는다). */
export const scatter = (n: number): number => {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
};

export type Stop = readonly [number, string];

export interface Brush {
  c: CanvasRenderingContext2D;
  /** 왼쪽 위 → 오른쪽 아래로 이어지는 색. */
  lin: (x0: number, y0: number, x1: number, y1: number, ...stops: Stop[]) => CanvasGradient;
  rad: (x: number, y: number, r0: number, r1: number, ...stops: Stop[]) => CanvasGradient;
  /** 타원 길만 낸다(칠하기는 부르는 쪽). */
  oval: (x: number, y: number, rx: number, ry: number, rot?: number, from?: number, to?: number) => void;
  /** 타원을 칠한다. */
  dot: (x: number, y: number, rx: number, ry: number, fill: string | CanvasGradient, rot?: number) => void;
  /** 모서리가 둥근 네모를 칠한다. */
  bar: (x: number, y: number, w: number, h: number, r: number, fill: string | CanvasGradient) => void;
  /** 번지는 빛 — rgb 는 '255,84,48'. */
  glow: (x: number, y: number, r: number, rgb: string, alpha: number) => void;
  /** 옮기고 돌린 자리에서 그린다. */
  at: (x: number, y: number, rot: number, draw: () => void) => void;
}

export const createBrush = (c: CanvasRenderingContext2D): Brush => {
  const fillStops = (g: CanvasGradient, stops: readonly Stop[]): CanvasGradient => {
    for (const [o, color] of stops) g.addColorStop(o, color);
    return g;
  };
  const oval: Brush['oval'] = (x, y, rx, ry, rot = 0, from = 0, to = TAU) => {
    c.beginPath();
    c.ellipse(x, y, Math.max(rx, 0.01), Math.max(ry, 0.01), rot, from, to);
  };
  return {
    c,
    lin: (x0, y0, x1, y1, ...stops) => fillStops(c.createLinearGradient(x0, y0, x1, y1), stops),
    rad: (x, y, r0, r1, ...stops) => fillStops(c.createRadialGradient(x, y, r0, x, y, r1), stops),
    oval,
    dot: (x, y, rx, ry, fill, rot = 0) => {
      oval(x, y, rx, ry, rot);
      c.fillStyle = fill;
      c.fill();
    },
    bar: (x, y, w, h, r, fill) => {
      c.beginPath();
      // 둥근 네모가 없는 오래된 브라우저는 모난 네모로.
      if (typeof c.roundRect === 'function') c.roundRect(x, y, w, h, r);
      else c.rect(x, y, w, h);
      c.fillStyle = fill;
      c.fill();
    },
    glow: (x, y, r, rgb, alpha) => {
      c.globalCompositeOperation = 'lighter';
      c.fillStyle = fillStops(c.createRadialGradient(x, y, 0, x, y, r), [
        [0, `rgba(${rgb},${alpha})`],
        [0.4, `rgba(${rgb},${alpha * 0.4})`],
        [1, `rgba(${rgb},0)`],
      ]);
      c.fillRect(x - r, y - r, r * 2, r * 2);
      c.globalCompositeOperation = 'source-over';
    },
    at: (x, y, rot, draw) => {
      c.save();
      c.translate(x, y);
      c.rotate(rot);
      draw();
      c.restore();
    },
  };
};

const INK = '#1b130e';
const BLUSH = 'rgba(255,120,104,.36)';

/** 가끔 깜박인다 — 1 이면 뜬 눈. */
const blink = (t: number, phase: number): number => ((t * 0.23 + scatter(phase + 3)) % 1 > 0.965 ? 0.14 : 1);

/** 점 눈 둘과 작은 입, 볼. */
export const face = (b: Brush, x: number, y: number, gap: number, r: number, t: number, phase: number): void => {
  const { c } = b;
  const open = blink(t, phase);
  for (const s of [-1, 1]) {
    b.dot(x + s * gap, y, r, r * open, INK);
    if (open > 0.5) b.dot(x + s * gap + r * 0.32, y - r * 0.36, r * 0.34, r * 0.34, 'rgba(255,255,255,.95)');
    b.dot(x + s * (gap + r * 1.75), y + r * 1.35, r * 1.15, r * 0.72, BLUSH);
  }
  c.strokeStyle = INK;
  c.lineWidth = r * 0.42;
  c.lineCap = 'round';
  c.beginPath();
  c.arc(x, y + r * 0.55, r * 0.95, 0.25 * Math.PI, 0.75 * Math.PI);
  c.stroke();
};

/** 옆에서 본 물고기의 눈 하나(흰자·눈동자·빛). */
export const fishEye = (b: Brush, x: number, y: number, r: number): void => {
  b.dot(x, y, r, r, '#fff');
  b.dot(x + r * 0.2, y + r * 0.06, r * 0.6, r * 0.6, INK);
  b.dot(x + r * 0.42, y - r * 0.22, r * 0.22, r * 0.22, '#fff');
};

/** 지느러미 — 뿌리(0,0)에서 오른쪽으로 뻗은 잎 모양 길. */
export const finPath = (b: Brush, len: number, wid: number): void => {
  const { c } = b;
  c.beginPath();
  c.moveTo(0, 0);
  c.bezierCurveTo(len * 0.25, -wid, len * 0.8, -wid * 0.9, len, -wid * 0.1);
  c.bezierCurveTo(len * 0.75, wid * 0.55, len * 0.3, wid * 0.6, 0, wid * 0.35);
  c.closePath();
};

// ── 고명 ── 모두 (x, y) 가 가운데, rot 만큼 돌려 그린다.

export const scallion = (b: Brush, x: number, y: number, r: number, rot: number): void =>
  b.at(x, y, rot, () => {
    const { c } = b;
    c.scale(1, 0.62);
    b.oval(0, 0, r, r);
    c.strokeStyle = '#4fae52';
    c.lineWidth = r * 0.62;
    c.stroke();
    b.oval(0, 0, r * 0.86, r * 0.86);
    c.strokeStyle = 'rgba(214,246,170,.85)';
    c.lineWidth = r * 0.2;
    c.stroke();
  });

export const eggHalf = (b: Brush, x: number, y: number, r: number, rot: number): void =>
  b.at(x, y, rot, () => {
    b.dot(0, 0, r * 1.18, r * 0.88, b.lin(0, -r, 0, r, [0, '#fff'], [1, '#e9e2d3']));
    b.dot(0, 0, r * 0.55, r * 0.5, b.rad(-r * 0.12, -r * 0.14, 0, r * 0.6, [0, '#ffd45e'], [1, '#f2901f']));
    b.dot(-r * 0.2, -r * 0.2, r * 0.13, r * 0.08, 'rgba(255,255,255,.7)', -0.5);
  });

export const shrimp = (b: Brush, x: number, y: number, r: number, rot: number): void =>
  b.at(x, y, rot, () => {
    const { c } = b;
    c.lineCap = 'round';
    for (let i = 0; i < 6; i += 1) {
      const a = -0.4 + i * 0.62;
      c.strokeStyle = i % 2 ? '#ff8a5c' : '#ffd9c4';
      c.lineWidth = r * (0.92 - i * 0.09);
      c.beginPath();
      c.arc(0, 0, r, a, a + 0.5);
      c.stroke();
    }
    c.fillStyle = '#ff7043';
    c.beginPath();
    c.moveTo(Math.cos(3.4) * r, Math.sin(3.4) * r);
    c.lineTo(Math.cos(3.4) * r * 1.9, Math.sin(3.4) * r * 1.15 - r * 0.5);
    c.lineTo(Math.cos(3.75) * r * 1.8, Math.sin(3.75) * r * 1.6);
    c.fill();
  });

export const mussel = (b: Brush, x: number, y: number, r: number, rot: number): void =>
  b.at(x, y, rot, () => {
    const { c } = b;
    c.beginPath();
    c.moveTo(-r * 1.3, 0);
    c.bezierCurveTo(-r * 0.6, -r * 1.1, r * 1.3, -r * 0.9, r * 1.2, 0);
    c.bezierCurveTo(r * 1.3, r * 0.9, -r * 0.6, r * 1.1, -r * 1.3, 0);
    c.fillStyle = b.lin(-r, 0, r, 0, [0, '#27324d'], [1, '#0d1220']);
    c.fill();
    b.dot(r * 0.12, 0, r * 0.74, r * 0.42, '#ff9d4d');
    b.dot(0, -r * 0.12, r * 0.34, r * 0.11, 'rgba(255,238,206,.6)');
  });

export const squidRing = (b: Brush, x: number, y: number, r: number, rot: number): void =>
  b.at(x, y, rot, () => {
    const { c } = b;
    c.scale(1, 0.7);
    b.oval(0, 0, r, r);
    c.strokeStyle = '#c98fa0';
    c.lineWidth = r * 0.62;
    c.stroke();
    c.strokeStyle = '#fff5ee';
    c.lineWidth = r * 0.44;
    c.stroke();
  });

/** 잎(고수·열무·시금치) — 가운데 잎맥 하나. */
export const herb = (b: Brush, x: number, y: number, r: number, rot: number, color = '#4fae52'): void =>
  b.at(x, y, rot, () => {
    const { c } = b;
    c.beginPath();
    c.moveTo(-r, 0);
    c.quadraticCurveTo(0, -r * 0.9, r, 0);
    c.quadraticCurveTo(0, r * 0.9, -r, 0);
    c.fillStyle = color;
    c.fill();
    c.strokeStyle = 'rgba(214,246,170,.8)';
    c.lineWidth = 1.2;
    c.beginPath();
    c.moveTo(-r * 0.8, 0);
    c.lineTo(r * 0.8, 0);
    c.stroke();
  });

export const kimchi = (b: Brush, x: number, y: number, r: number, rot: number, pale = false): void =>
  b.at(x, y, rot, () => {
    const { c } = b;
    c.beginPath();
    c.moveTo(-r, -r * 0.28);
    c.quadraticCurveTo(0, -r, r, -r * 0.36);
    c.quadraticCurveTo(r * 0.72, r * 0.64, -r * 0.82, r * 0.46);
    c.closePath();
    c.fillStyle = pale ? '#ffd9b8' : '#e2401f';
    c.fill();
  });

/** 채 썬 것(오이·당근·무) — 짧은 막대. */
export const strip = (b: Brush, x: number, y: number, w: number, h: number, rot: number, color: string): void => b.at(x, y, rot, () => b.bar(-w / 2, -h / 2, w, h, h / 2, color));

export const tofu = (b: Brush, x: number, y: number, s: number, rot: number): void =>
  b.at(x, y, rot, () => {
    b.bar(-s, -s * 0.62, s * 2, s * 1.1, 2.5, '#fffaf0');
    b.bar(-s, s * 0.22, s * 2, s * 0.5, 2.5, '#e4d8c2');
  });

/** 뼈에 붙은 고기. */
export const boneMeat = (b: Brush, x: number, y: number, l: number, rot: number): void =>
  b.at(x, y, rot, () => {
    b.dot(0, 0, l * 0.92, l * 0.42, '#8c4a2c');
    b.dot(-l * 0.1, -l * 0.1, l * 0.66, l * 0.24, '#a65f3a');
    b.bar(l * 0.5, -l * 0.15, l * 0.9, l * 0.3, 4, '#f6ecda');
    for (const s of [-1, 1]) b.dot(l * 1.42, s * l * 0.13, l * 0.17, l * 0.17, '#f6ecda');
  });

/** 순대 한 점 — 검은 껍질 안의 당면 결. */
export const sundae = (b: Brush, x: number, y: number, r: number, rot: number): void =>
  b.at(x, y, rot, () => {
    const { c } = b;
    b.dot(0, 0, r, r * 0.74, '#2c1718');
    b.dot(0, 0, r * 0.82, r * 0.58, b.rad(-r * 0.2, -r * 0.2, 0, r, [0, '#8a5550'], [1, '#54302f']));
    c.strokeStyle = 'rgba(244,222,206,.7)';
    c.lineWidth = 1.5;
    c.lineCap = 'round';
    for (let i = 0; i < 4; i += 1) {
      c.beginPath();
      c.arc((scatter(i + r) - 0.5) * r, (scatter(i + 8) - 0.5) * r * 0.7, r * 0.26, i, i + 2.4);
      c.stroke();
    }
  });
