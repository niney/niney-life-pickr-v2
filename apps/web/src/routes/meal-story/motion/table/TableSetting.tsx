import type { MealStoryDishKindType } from '@repo/api-contract';
import { pop, prog } from '../anim';
import { Cutlery, Dish, Tray } from './kit';
import { evenSpots } from './tableLayout';

// 수저가 놓이는 자리(쟁반 오른쪽 안쪽)의 너비.
const CUTLERY_W = 130;

/**
 * 차려진 한 상(svg 안에서 쓴다) — 쟁반 위에 그릇을 비슷한 크기로 놓고 오른쪽에 수저. 표지·마무리·그림 표지의 그림.
 * kinds = 그릇의 모습들(tableLayout 의 settingKinds 가 그 편의 첫 한 상 장면에서 고른다).
 * f·start·fps 를 주면 start 부터 쟁반이 들어오고 그릇이 차례로 놓인다(안 주면 다 놓인 모습).
 */
export const TableSetting = ({
  x,
  y,
  w,
  h,
  kinds,
  f,
  start,
  fps = 30,
  cutlery: withCutlery = true,
}: {
  x: number;
  y: number;
  w: number;
  h: number;
  kinds: readonly (MealStoryDishKindType | null)[];
  f?: number;
  start?: number;
  fps?: number;
  /** 수저를 놓을지 — 좁은 쟁반(그림 표지)에서는 뺀다. */
  cutlery?: boolean;
}) => {
  const pad = Math.round(Math.min(w, h) * 0.07);
  const innerW = w - pad * 2 - (withCutlery ? CUTLERY_W : 0);
  const innerH = h - pad * 2;
  const spots = evenSpots(kinds.map(() => 0), innerW, innerH);
  const moving = f !== undefined && start !== undefined;
  const tray = moving ? prog(f, start, start + 14) : 1;
  const cutlery = moving ? prog(f, start + 10 + kinds.length * 8, start + 24 + kinds.length * 8) : 1;
  const cutleryH = Math.min(innerH * 0.78, 420);
  return (
    <g>
      <g opacity={tray} transform={`translate(0 ${((1 - tray) * 50).toFixed(1)})`}>
        <Tray x={x} y={y} w={w} h={h} />
      </g>
      {kinds.map((kind, i) => {
        const s = spots[i];
        const e = moving ? pop(f, start + 10 + i * 8, fps, { damping: 13 }) : 1;
        return s && e > 0 ? <Dish key={i} x={x + pad + s.x} y={y + pad + s.y} r={s.r * (0.55 + 0.45 * e)} kind={kind} seed={(i + 1) * 11} opacity={Math.min(1, e * 2)} /> : null;
      })}
      {withCutlery ? <Cutlery x={x + w - pad - CUTLERY_W / 2 + 6} y={y + (h - cutleryH) / 2} h={cutleryH} opacity={cutlery} /> : null}
    </g>
  );
};
