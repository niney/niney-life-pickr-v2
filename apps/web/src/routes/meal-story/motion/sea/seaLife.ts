import { face, scatter, type Brush } from './seaBrush';
import { LIMIT_DEPTH, SPARE, SUBMARINE, clamp, depthY, titleY, type Film, type SeaFrame, type SeaPlan } from './seaLayout';

// 바다의 나머지 — 떠다니는 알갱이와 물방울, 멀리 지나가는 멸치 떼, 기준선, 눈금, 수면 위의 소금통, 소금이 쌓인 바닥, 내 잠수함.
// 모두 (붓, 자리, 시간, 그리는 부분)만 받는 함수 — 같은 값이면 같은 그림이다. 그림판은 창보다 크고 스크롤을 따라 옮겨 다닌다(seaEngine).

const SNOW = Array.from({ length: 320 }, (_, i) => ({ x: scatter(i), y: scatter(i + 200), z: 0.35 + scatter(i + 400) * 0.9, r: 0.6 + scatter(i + 600) * 1.7 }));
/** 창 하나에 떠 있는 알갱이의 수. */
const SNOW_IN_VIEW = 100;

/**
 * 물속 알갱이 — 가까운 것은 빨리, 먼 것은 천천히 지나가 내려가는 느낌을 준다. 얕은 곳에는 물방울이 오른다. 알갱이는 물과 다른 빠르기로
 * 지나가니 자리를 창에서 센다(view = 창의 위 끝) — 그림판의 자리로 세면 그림판이 옮겨 갈 때마다 튄다.
 */
export const drawDrift = (b: Brush, f: SeaFrame, t: number, film: Film, view: number, depth: number): void => {
  const { c } = b;
  const alpha = 0.16 + 0.34 * clamp(depth / 2600, 0, 1);
  // 그림판이 닿을 수 있는 가장 먼 곳까지 뿌려 두고, 그림판에 드는 것만 그린다.
  const span = f.h + SPARE * 4;
  const count = Math.min(SNOW.length, Math.round((SNOW_IN_VIEW * span) / f.h));
  for (let i = 0; i < count; i += 1) {
    const p = SNOW[i]!;
    const seen = ((((p.y * span - view * p.z * 0.55 + t * 7 * p.z) % span) + span) % span) - SPARE * 2;
    const y = view + seen - film.top;
    if (y < -4 || y > film.h + 4 || y + film.top < f.surface + 24) continue;
    b.dot((p.x * f.w + Math.sin(t * 0.3 + p.y * 9) * 16 + f.w) % f.w, y, p.r * p.z, p.r * p.z, `rgba(222,246,255,${alpha * (0.35 + p.z * 0.5)})`);
  }
  if (depth > 900) return;
  c.lineWidth = 1.3;
  for (let i = 0; i < 16; i += 1) {
    const u = (t * (0.05 + scatter(i) * 0.05) + scatter(i + 9)) % 1;
    const y = f.surface + 640 * (1 - u) - film.top;
    if (y < -20 || y > film.h + 20) continue;
    const r = 2 + scatter(i + 4) * 6;
    const x = scatter(i + 30) * f.w + Math.sin(t * 1.4 + i) * 9;
    b.oval(x, y, r, r);
    c.strokeStyle = `rgba(255,255,255,${0.5 * Math.min(1, u * 6) * (1 - u * 0.4)})`;
    c.stroke();
    b.dot(x - r * 0.35, y - r * 0.4, r * 0.2, r * 0.2, 'rgba(255,255,255,.55)');
  }
};

/** 멸치 떼가 사는 깊이 — 빛이 드는 곳까지만. */
const SCHOOLS = [230, 610, 1040, 1450, 1860] as const;

export const drawSchools = (b: Brush, f: SeaFrame, t: number, film: Film): void => {
  const { c } = b;
  SCHOOLS.forEach((depth, g) => {
    const y0 = depthY(f, depth) - film.top;
    if (y0 < -140 || y0 > film.h + 140) return;
    const dir = g % 2 ? 1 : -1;
    const x0 = ((t * (15 + g * 3) + g * 311) % (f.w + 420)) - 210;
    for (let i = 0; i < 17; i += 1) {
      const x = (dir > 0 ? x0 : f.w - x0) + (scatter(i + g * 40) - 0.5) * 190;
      const y = y0 + (scatter(i + g * 60) - 0.5) * 74 + Math.sin(t * 1.3 + i) * 4;
      const l = 6 + scatter(i + g * 80) * 5;
      const wag = Math.sin(t * 9 + i * 2) * 1.8;
      c.beginPath();
      c.moveTo(x + dir * l, y);
      c.quadraticCurveTo(x, y - l * 0.42, x - dir * l * 0.8, y);
      c.lineTo(x - dir * l * 1.4, y - l * 0.36 + wag);
      c.lineTo(x - dir * l * 1.4, y + l * 0.36 + wag);
      c.lineTo(x - dir * l * 0.8, y);
      c.quadraticCurveTo(x, y + l * 0.42, x + dir * l, y);
      c.fillStyle = `rgba(226,248,255,${0.13 + scatter(i) * 0.15})`;
      c.fill();
    }
  });
};

/** 물결치는 가로금 하나 — 기준선과 내 평균이 같이 쓴다. */
const wavyLine = (b: Brush, f: SeaFrame, y: number, t: number, amp: number): void => {
  const { c } = b;
  c.beginPath();
  for (let x = -10; x <= f.w + 10; x += 10) {
    const yy = y + Math.sin(x * 0.02 + t * 1.2) * amp;
    if (x < 0) c.moveTo(x, yy);
    else c.lineTo(x, yy);
  }
  c.stroke();
};

/** 기준선 — 여기부터 어두워진다. */
export const drawLimit = (b: Brush, plan: SeaPlan, t: number, film: Film): void => {
  const { c } = b;
  const f = plan.frame;
  const y = plan.limitY - film.top;
  if (y < -80 || y > film.h + 80) return;
  c.globalCompositeOperation = 'lighter';
  c.fillStyle = b.lin(0, y - 60, 0, y + 60, [0, 'rgba(255,110,84,0)'], [0.5, 'rgba(255,110,84,.26)'], [1, 'rgba(255,110,84,0)']);
  c.fillRect(0, y - 60, f.w, 120);
  c.globalCompositeOperation = 'source-over';
  c.strokeStyle = '#ff8d76';
  c.lineWidth = 2.5;
  c.setLineDash([12, 10]);
  c.lineDashOffset = -t * 16;
  wavyLine(b, f, y, t, 3.4);
  c.setLineDash([]);
};

/** 왼쪽 가장자리의 눈금 — 기준의 23분의 1(나트륨 100mg)마다 짧게, 그 다섯마다 길게. 숫자는 위의 깊이 표시가 말한다. */
export const drawRuler = (b: Brush, f: SeaFrame, film: Film): void => {
  const { c } = b;
  const step = LIMIT_DEPTH / 46;
  for (let i = Math.max(0, Math.floor((film.top - f.surface) / f.k / step)); ; i += 1) {
    const y = depthY(f, i * step) - film.top;
    if (y > film.h + 10) break;
    if (y < -10) continue;
    const long = i % 10 === 0;
    c.fillStyle = `rgba(255,255,255,${long ? 0.6 : i % 2 ? 0.14 : 0.28})`;
    c.fillRect(0, y - 0.75, long ? 18 : i % 2 ? 5 : 10, 1.5);
  }
};

/** 수면 위에서 소금통이 바다에 소금을 뿌린다. */
export const drawShaker = (b: Brush, f: SeaFrame, t: number, film: Film): void => {
  const { c } = b;
  // 제목의 위 — 낮은 창에서는 제목 끝 글자에 닿지 않게 조금 더 올린다.
  const top = Math.min(f.surface * 0.245, titleY(f) - 40);
  const y = top - film.top;
  if (f.surface - film.top < -40) return;
  const k = Math.min(1, f.w / 520) * 0.9 + 0.12;
  c.save();
  c.translate(f.cx + Math.min(f.w * 0.3, 190), y);
  c.scale(k, k);
  for (let i = 0; i < 34; i += 1) {
    const u = (t * 0.42 + scatter(i)) % 1;
    const r = 1.7 + scatter(i + 8) * 1.7;
    b.at(-52 - u * 34 + (scatter(i + 5) - 0.5) * (26 + u * 46), 48 + u * ((f.surface - top) / k - 40), i + u * 5, () => {
      c.fillStyle = `rgba(255,255,255,${0.95 - u * 0.2})`;
      c.fillRect(-r, -r, r * 2, r * 2);
    });
  }
  c.rotate(-2.42 + Math.sin(t * 5) * 0.035);
  c.beginPath();
  c.moveTo(-20, -30);
  c.lineTo(20, -30);
  c.lineTo(27, 44);
  c.quadraticCurveTo(0, 52, -27, 44);
  c.closePath();
  c.fillStyle = b.lin(-24, 0, 24, 0, [0, 'rgba(255,255,255,.85)'], [0.5, 'rgba(216,240,246,.6)'], [1, 'rgba(150,196,210,.75)']);
  c.fill();
  c.beginPath();
  c.moveTo(-21, -24);
  c.lineTo(21, -20);
  c.lineTo(25, 22);
  c.lineTo(-24, 10);
  c.closePath();
  c.fillStyle = '#fff';
  c.fill();
  c.beginPath();
  c.moveTo(-22, -28);
  c.lineTo(-20, -44);
  c.quadraticCurveTo(0, -60, 20, -44);
  c.lineTo(22, -28);
  c.closePath();
  c.fillStyle = b.lin(-22, 0, 22, 0, [0, '#e4ebee'], [0.4, '#9fb0b8'], [1, '#62747d']);
  c.fill();
  for (const [x, dy] of [
    [-8, -46],
    [0, -50],
    [8, -46],
    [-4, -41],
    [5, -41],
  ] as const)
    b.dot(x, dy, 2, 1.5, '#40525b');
  c.restore();
};

/** 소금 결정 하나 — 세 면의 밝기가 다른 정육면체. */
const crystal = (b: Brush, x: number, y: number, r: number, rot: number): void =>
  b.at(x, y, rot, () => {
    const { c } = b;
    const q = r * 0.58;
    const side = (points: readonly (readonly [number, number])[], color: string) => {
      c.beginPath();
      points.forEach(([px, py], i) => (i === 0 ? c.moveTo(px, py) : c.lineTo(px, py)));
      c.closePath();
      c.fillStyle = color;
      c.fill();
    };
    side([[0, -r], [r * 0.87, -q * 0.85], [0, 0], [-r * 0.87, -q * 0.85]], 'rgb(240 252 255)');
    side([[-r * 0.87, -q * 0.85], [0, 0], [0, r], [-r * 0.87, q * 0.85]], 'rgb(150 206 228)');
    side([[r * 0.87, -q * 0.85], [0, 0], [0, r], [r * 0.87, q * 0.85]], 'rgb(86 146 186)');
  });

/** 모래의 색 — 아래 바닥 이야기(글과 단추)의 바탕이 이 색에서 이어진다. */
export const SAND = ['#26546f', '#386f8f', '#4d86a6'] as const;

export const drawFloor = (b: Brush, plan: SeaPlan, t: number, film: Film, salt: boolean): void => {
  const { c } = b;
  const f = plan.frame;
  const y0 = plan.sandY - film.top;
  if (y0 > film.h + 80) return;
  const wave = (x: number, l: number) => Math.sin(x * 0.011 + l * 2.2) * 16 + Math.sin(x * 0.031 + l) * 6;
  SAND.forEach((color, l) => {
    const y = y0 + l * 36 - 30;
    c.beginPath();
    c.moveTo(0, film.h + 400);
    for (let x = 0; x <= f.w + 12; x += 12) c.lineTo(x, y + wave(x, l));
    c.lineTo(f.w + 12, film.h + 400);
    c.closePath();
    c.fillStyle = color;
    c.fill();
  });
  b.glow(f.cx, y0 + 40, Math.max(f.w * 0.5, 260), '150,220,255', 0.3);
  // 아래 끝은 모래 색 그대로로 — 이어지는 바닥 이야기(글과 단추)의 바탕과 이음매가 보이지 않게.
  const end = plan.height - film.top;
  c.fillStyle = b.lin(0, end - 80, 0, end - 4, [0, 'rgba(77,134,166,0)'], [1, SAND[2]]);
  c.fillRect(0, end - 80, f.w, 400);
  if (!salt) return;
  const n = Math.round(f.w / 15);
  for (let i = 0; i < n; i += 1) {
    const x = ((i + 0.5) / n) * f.w + (scatter(i) - 0.5) * 22;
    const r = 7 + scatter(i + 70) * 17;
    const y = y0 + 34 + Math.sin(x * 0.011 + 4.4) * 16 - r * 0.4 + scatter(i + 90) * 44;
    crystal(b, x, y, r, (scatter(i + 33) - 0.5) * 0.9);
    const twinkle = Math.max(0, Math.sin(t * 1.6 + i * 2.7)) ** 14;
    if (twinkle > 0.05) b.glow(x, y - r * 0.5, r * 1.5, '255,255,255', twinkle * 0.9);
  }
};

/** 내 잠수함 — 내 하루 평균의 깊이에 그은 금 위를 천천히 오간다. 글 뒤로 지나갈 때는 옅어진다. */
export const drawSubmarine = (b: Brush, plan: SeaPlan, t: number, film: Film): void => {
  if (!plan.mine) return;
  const { c } = b;
  const f = plan.frame;
  const y = plan.mine.y - film.top;
  if (y < -160 || y > film.h + 160) return;
  c.strokeStyle = 'rgba(255,214,102,.72)';
  c.lineWidth = 2;
  c.setLineDash([3, 9]);
  c.lineCap = 'round';
  wavyLine(b, f, y, t, 2);
  c.setLineDash([]);
  const going = Math.cos(t * 0.13) >= 0 ? 1 : -1;
  const { sub, behind } = plan.mine;
  const x = sub.x + Math.sin(t * 0.13) * sub.swing;
  const half = SUBMARINE.half * sub.scale;
  const covered = Math.max(0, ...behind.map(([l, r]) => (Math.min(x + half, r) - Math.max(x - half, l)) / (half * 2)));
  c.save();
  c.globalAlpha = 1 - 0.74 * Math.min(1, covered * 2.5);
  c.translate(x, y + Math.sin(t * 1.1) * 2);
  c.scale(going * sub.scale, sub.scale);
  c.rotate(0.05 + Math.sin(t * 0.8) * 0.03);
  // 앞을 비추는 불빛.
  c.globalCompositeOperation = 'lighter';
  c.beginPath();
  c.moveTo(74, -4);
  c.lineTo(330, 34);
  c.lineTo(262, 210);
  c.lineTo(70, 12);
  c.closePath();
  c.fillStyle = b.rad(74, 4, 0, 250, [0, 'rgba(255,240,176,.44)'], [0.55, 'rgba(255,240,176,.14)'], [1, 'rgba(255,240,176,0)']);
  c.fill();
  c.globalCompositeOperation = 'source-over';
  // 스크루·꼬리·탑·잠망경.
  for (const s of [-1, 1]) b.dot(-88, 4 + s * Math.abs(Math.sin(t * 9)) * 17, 5, 13, '#e39a1c');
  c.fillStyle = '#d98a14';
  c.beginPath();
  c.moveTo(-60, -12);
  c.lineTo(-88, -28);
  c.lineTo(-88, 34);
  c.lineTo(-60, 20);
  c.fill();
  b.bar(-22, -62, 46, 34, 10, '#e6a021');
  c.strokeStyle = '#e6a021';
  c.lineWidth = 7;
  c.beginPath();
  c.moveTo(10, -60);
  c.lineTo(10, -84);
  c.lineTo(24, -84);
  c.stroke();
  b.bar(-74, -42, 152, 88, 44, b.lin(0, -44, 0, 48, [0, '#ffe07a'], [0.5, '#ffc02e'], [1, '#d98a14']));
  b.bar(-46, -33, 74, 9, 5, 'rgba(255,255,255,.6)');
  for (const [x, r] of [
    [34, 22],
    [-18, 14],
  ] as const) {
    b.dot(x, 0, r + 5, r + 5, '#b9720e');
    b.dot(x, 0, r, r, b.rad(x - 6, -7, 1, r, [0, '#dffbff'], [1, '#3fa9c9']));
  }
  face(b, 34, -1, 7, 3.2, t, 5);
  c.restore();
};

/** 따로 띄운 '내가 먹은 음식'의 등불 — 정확한 깊이의 가장자리에. 글이 비켜 놓였으면(labelY) 가는 금으로 잇는다. */
export const drawPin = (b: Brush, f: SeaFrame, y: number, labelY: number, side: -1 | 1, t: number): void => {
  const { c } = b;
  const x = side < 0 ? 12 : f.w - 12;
  if (Math.abs(labelY - y) > 2) {
    c.strokeStyle = 'rgba(255,214,102,.6)';
    c.lineWidth = 1.5;
    c.beginPath();
    c.moveTo(x, y);
    c.lineTo(x, labelY);
    c.stroke();
  }
  b.glow(x, y, 26, '255,214,102', 0.5 + 0.3 * (0.5 + 0.5 * Math.sin(t * 2.2)));
  b.dot(x, y, 4.5, 4.5, '#ffd666');
};
