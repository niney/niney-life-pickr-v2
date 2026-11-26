import type { MealStorySceneType } from '@repo/api-contract';
import { useVideoConfig } from 'remotion';
import { lerp, pop, prog, useClock } from '../anim';
import { clamp, ownStandardText, wrapText } from '../layout';
import { TYPE, formatAmount } from '../theme';
import { statTiming } from '../timeline';
import type { ChapterContext } from '../types';
import { RouteGround, RouteHeader, RouteNote, RouteNumber } from './kit';
import { ROUTE, ROUTE_AREA, routeHeading, routeNoteLayout } from './routeLayout';

type StatScene = Extract<MealStorySceneType, { type: 'stat' }>;

const { left: X, width: W } = ROUTE_AREA;
const GAP = 26;
const PAD_X = 60;
const LABEL_H = 60;
const DETAIL_H = 56;
const DETAIL_SIZE = TYPE.body;

/**
 * 큰 숫자(노선도) — 숫자마다 안내판 한 장: 이름, 세어 오르는 큰 숫자, 그 아래 서버의 덧말(나이별 기준)과 다른 단위로 본 값
 * (나트륨 → 소금, 초록). 내 기록 값은 로그인했을 때만 — 내 기준 대비 %·소금 환산·직전 2주 대비 변화, 판정은 도장(넘으면 빨강).
 * 글자는 종이 오리기·칠판과 같은 규칙(ownStandardText)·같은 문구를 쓴다.
 */
export const RouteStat = ({ scene, ctx }: { scene: StatScene; ctx: ChapterContext }) => {
  const f = useClock();
  const { fps } = useVideoConfig();
  const n = Math.max(1, scene.figures.length);
  const timing = statTiming(scene.figures.length);
  const head = routeHeading(scene.title);
  const note = routeNoteLayout(scene.note);
  const standards = scene.figures.flatMap((x) => (!x.figure.my && x.figure.value !== null ? [x.figure.value] : []));
  const detailsOf = (fig: StatScene['figures'][number]): { text: string; color: string; bold: boolean }[] => {
    const eq = fig.figure.equivalent;
    const out: { text: string; color: string; bold: boolean }[] = [];
    if (!fig.figure.my) {
      if (eq && eq.value !== null) out.push({ text: `${eq.label} 약 ${formatAmount(eq.value, eq.unit)}${eq.unit}`, color: ROUTE.green, bold: true });
      if (fig.figure.detail) out.push({ text: fig.figure.detail, color: ROUTE.gray, bold: false });
    } else {
      const my = ctx.mine?.[fig.figure.my];
      if (!my) return [];
      if (my.percent !== null) {
        out.push({ text: ownStandardText(my.percent, my.standard, my.standard !== null ? `${formatAmount(my.standard, my.unit)}${my.unit}` : null, standards), color: ROUTE.ink, bold: true });
      }
      if (eq) out.push({ text: `${eq.label} 약 ${formatAmount(my.value / eq.per, eq.unit)}${eq.unit}`, color: ROUTE.green, bold: true });
      if (my.change) out.push({ text: my.change, color: ROUTE.gray, bold: false });
    }
    // 긴 덧말은 줄을 나눈다(보조 글 하한 아래로 줄이지 않는다).
    return out.flatMap((d) => wrapText(d.text, DETAIL_SIZE, W - PAD_X - 40).map((text) => ({ ...d, text })));
  };
  const details = scene.figures.map(detailsOf);
  const areaTop = head.bottom + 44;
  const areaBottom = note.h ? note.top - 34 : ROUTE_AREA.bottom;
  // 안내판 높이 — 자리를 숫자 수로 나누되, 내용보다 훨씬 크면 내용에 맞춰 줄이고 묶음을 가운데 쪽에 둔다(빈 판이 길게 남지 않게).
  const fullH = (areaBottom - areaTop + GAP) / n - GAP;
  const maxLines = Math.max(0, ...details.map((d) => d.length));
  const numSize = clamp(Math.round(Math.min(fullH - LABEL_H - maxLines * DETAIL_H - 76, fullH * 0.42)), 96, 210);
  const contentH = LABEL_H + numSize * 1.05 + maxLines * DETAIL_H;
  const cardH = Math.min(fullH, contentH + 130);
  const blockH = cardH + GAP;
  const stackTop = areaTop + clamp((areaBottom - areaTop - (n * blockH - GAP)) / 2, 0, 200);
  // 안내판마다 제 내용을 가운데에 — 숫자가 없는 판(로그인 안내)은 내용이 낮다.
  const padOf = (i: number, hasNumber: boolean): number =>
    Math.max(0, (cardH - (LABEL_H + (hasNumber ? numSize * 1.05 : 96) + (details[i]?.length ?? 0) * DETAIL_H)) / 2);
  return (
    <RouteGround>
      <RouteHeader ctx={ctx} title={scene.title} />
      {scene.figures.map((fig, i) => {
        const start = timing.start(i);
        const enter = pop(f, start - 6, fps, { damping: 16 });
        const count = prog(f, start + 6, start + 60);
        const my = fig.figure.my ? (ctx.mine?.[fig.figure.my] ?? null) : null;
        const value = fig.figure.my ? (my?.value ?? null) : fig.figure.value;
        const unit = fig.figure.my ? (my?.unit ?? '') : fig.figure.unit;
        // 내 기록이 아닌 숫자가 비었으면(서버가 값을 못 구했다) 로그인 안내가 아니라 '값 없음'.
        const missing = !fig.figure.my ? '값 없음' : !ctx.loggedIn ? '로그인하면 내 값도 보여요' : ctx.mine === null ? null : '기록이 더 필요해요';
        const stamp = my?.statusLabel ? pop(f, start + 62, fps, { damping: 9, stiffness: 200 }) : 0;
        const stampColor = my?.over ? ROUTE.red : ROUTE.green;
        return (
          <div
            key={i}
            style={{
              position: 'absolute',
              left: X,
              top: stackTop + i * blockH,
              width: W,
              height: cardH,
              boxSizing: 'border-box',
              backgroundColor: ROUTE.card,
              border: `5px solid ${ROUTE.ink}`,
              borderRadius: 40,
              boxShadow: '0 8px 0 rgba(20,23,26,0.12)',
              overflow: 'hidden',
              opacity: Math.min(1, enter * 1.6),
              transform: `translateY(${((1 - enter) * 40).toFixed(1)}px)`,
            }}
          >
            {/* 왼쪽 띠 — 기준 숫자는 초록, 내 값은 먹색 */}
            <div style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: 22, backgroundColor: fig.figure.my ? ROUTE.ink : ROUTE.green }} />
            <div style={{ position: 'absolute', left: PAD_X, right: 30, top: padOf(i, value !== null) }}>
              <div style={{ height: LABEL_H, fontSize: 44, lineHeight: `${LABEL_H}px`, fontWeight: 700, color: ROUTE.gray, whiteSpace: 'nowrap' }}>{fig.label}</div>
              <div style={{ position: 'relative', display: 'flex', alignItems: 'center', gap: 44, minHeight: value !== null ? Math.round(numSize * 1.05) : 96 }}>
                {value !== null ? (
                  <RouteNumber value={value} progress={count} unit={unit} size={numSize} unitEm={Math.max(0.4, TYPE.foot / numSize)} />
                ) : missing ? (
                  <span style={{ padding: '16px 30px', border: `4px dashed ${ROUTE.gray}`, borderRadius: 20, fontSize: 42, lineHeight: '54px', fontWeight: 700, color: ROUTE.gray, opacity: prog(f, start + 6, start + 20) }}>{missing}</span>
                ) : null}
                {/* 판정 도장 — 이름 줄의 오른쪽 끝에 찍는다(큰 숫자 옆에 두면 네 자리 숫자에서 안내판 밖으로 밀린다). */}
                {my?.statusLabel ? (
                  <span
                    style={{
                      position: 'absolute',
                      right: 14,
                      top: -LABEL_H + 4,
                      padding: '4px 28px 8px',
                      border: `7px solid ${stampColor}`,
                      borderRadius: 18,
                      color: stampColor,
                      fontSize: 62,
                      lineHeight: 1.2,
                      fontWeight: 800,
                      letterSpacing: '-0.04em',
                      whiteSpace: 'nowrap',
                      transform: `rotate(-7deg) scale(${lerp(2, 1, stamp).toFixed(3)})`,
                      opacity: Math.min(1, stamp * 3),
                    }}
                  >
                    {my.statusLabel}
                  </span>
                ) : null}
              </div>
              <div style={{ opacity: prog(f, start + 48, start + 62) }}>
                {details[i]!.map((d, k) => (
                  <div key={k} style={{ fontSize: DETAIL_SIZE, lineHeight: `${DETAIL_H}px`, fontWeight: d.bold ? 700 : 600, color: d.color, whiteSpace: 'nowrap' }}>
                    {d.text}
                  </div>
                ))}
              </div>
            </div>
          </div>
        );
      })}
      <RouteNote layout={note} p={prog(f, timing.noteAt, timing.ready)} />
    </RouteGround>
  );
};
