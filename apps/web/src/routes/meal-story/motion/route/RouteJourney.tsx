import type { MealStorySceneType } from '@repo/api-contract';
import { Easing, useVideoConfig } from 'remotion';
import { lerp, pop, prog, useClock } from '../anim';
import { clamp, fitSize, journeySays, wrapText } from '../layout';
import { TYPE, amountDecimals, formatAmount } from '../theme';
import { JOURNEY, journeyTiming } from '../timeline';
import type { ChapterContext } from '../types';
import { RouteGround, RouteHeader, RouteNote, RouteStation, RouteSvg, RouteTrain } from './kit';
import { JOURNEY_MAP, ROUTE, journeyLayout, routeHeading } from './routeLayout';

type JourneyScene = Extract<MealStorySceneType, { type: 'journey' }>;

const INOUT = Easing.inOut(Easing.cubic);
const { cardX, cardW, versusH, boardH, track } = JOURNEY_MAP;
// 카드 안쪽 너비(테두리·여백을 뺀 글 자리).
const CARD_INNER = cardW - 62;
// 기준 이름의 너비 — 길 왼쪽, 정류장 동그라미에 닿지 않게.
const LIMIT_W = JOURNEY_MAP.xA - 70;

/** 값의 글 — 단위대로 자리(g 은 10 미만이면 소수 한 자리). 달리는 동안의 값도 같은 자리로 끊는다. */
const amountText = (value: number, unit: string): string => {
  const scale = 10 ** amountDecimals(value, unit);
  return formatAmount(Math.round(value * scale) / scale, unit);
};

/**
 * 따라가기(노선도) — 끼니가 정류장이다. 열차가 출발해 정류장마다 서면 그 끼니의 카드가 뜨고, 달린 거리만큼 쌓인 값이 전광판에
 * 오른다. 길이 기준 금을 지나면 초록에서 빨강으로 바뀌고 옆길로 옮겨 타며, 그 아래 구역이 물든다. 끝에서 다 더한 말, 견줄 하루가
 * 있으면 그 하루가 닿았던 곳까지 점선이 이어진다. 한 줄 말은 서버가 준 값(기준 대비 %·처음 넘는 곳·약 N배)을 옮긴 것(journeySays).
 */
export const RouteJourney = ({ scene, ctx }: { scene: JourneyScene; ctx: ChapterContext }) => {
  const f = useClock();
  const { fps } = useVideoConfig();
  const head = routeHeading(scene.title);
  const L = journeyLayout(scene, head.bottom);
  const n = scene.stops.length;
  const t = journeyTiming(n, scene.crossAt === n - 1, scene.versus !== null);
  const says = journeySays(scene);
  const unit = scene.limit.figure.unit;

  // 열차 — pos = 지나온 구간 수(0~n). 구간 안에서는 거리와 값이 함께 고르게 늘어난다.
  const pos = scene.stops.reduce((sum, _, i) => sum + prog(f, t.depart(i), t.arrive(i), INOUT), 0);
  const idx = Math.min(n - 1, Math.floor(pos));
  const frac = pos - idx;
  const ys = [L.trackTop, ...L.stopsY];
  const y = lerp(ys[idx] ?? L.trackTop, ys[idx + 1] ?? L.trackTop, frac);
  // 전광판의 값 — 서 있을 때는 그 정류장까지 쌓인 값, 달리는 동안은 두 정류장 사이. 값을 모르는 정류장으로 가는 길부터는 비운다.
  const totals: (number | null)[] = [0, ...scene.stops.map((s) => s.total)];
  const fromTotal = totals[idx] ?? null;
  const toTotal = totals[idx + 1] ?? null;
  const running = fromTotal === null ? null : frac <= 0 ? fromTotal : toTotal === null ? null : frac >= 1 ? toTotal : lerp(fromTotal, toTotal, frac);
  const over = L.limit !== null && running !== null && running > L.limit;
  const onJog = L.yLimit !== null && y > L.yLimit && y < L.yLimit + JOURNEY_MAP.jog;
  const endY = L.stopsY[n - 1] ?? L.trackTop;

  const versusP = t.versusAt === null ? 0 : prog(f, t.versusAt, t.versusAt + JOURNEY.versusGrow);
  const versusCard = t.versusAt === null ? 0 : pop(f, t.versusAt + JOURNEY.versusGrow - 10, fps, { damping: 15 });
  // 기준을 넘은 구역 — 열차가 금을 지나거나, 견줄 하루의 끝이 금 아래에 있어 그쪽 길이 드러날 때 물든다.
  const zone =
    L.yLimit === null || L.limit === null
      ? 0
      : Math.max(over && running !== null ? Math.min(1, (running - L.limit) / (L.limit * 0.06)) : 0, L.versusY !== null && L.versusY > L.yLimit ? versusP : 0);

  // 전광판의 한 줄 말 — 정류장에 설 때마다 바뀌고, 끝에서는 다 더한 말(마지막 정류장의 말은 거기서 처음 넘을 때만 따로 한다).
  const lines: { at: number; text: string }[] = [];
  scene.stops.forEach((_, i) => {
    const text = says.stops[i];
    if (text && (i < n - 1 || scene.crossAt === n - 1)) lines.push({ at: t.arrive(i), text });
  });
  if (says.end) lines.push({ at: t.endAt, text: says.end });
  const now = lines.reduce((best, l, i) => (f >= l.at ? i : best), -1);

  // 기준 이름 — 금 바로 위, 길 왼쪽. 그 자리에 정류장이 있으면(금 바로 앞에서 선 끼니) 금 아래로 내린다(아래도 차 있으면 그대로 위).
  const limitLines = wrapText(scene.limit.label, 34, LIMIT_W);
  const limitBlockH = limitLines.length * 42 + 50;
  const yLimit = L.yLimit ?? 0;
  const stopIn = (from: number, to: number): boolean => L.stopsY.some((sy) => sy > from && sy < to);
  const limitBelow = stopIn(yLimit - limitBlockH - 50, yLimit + 30) && !stopIn(yLimit + 30, yLimit + limitBlockH + 64);
  const limitTop = limitBelow ? yLimit + 14 : yLimit - 12 - limitBlockH;
  // 길 옆의 쌓인 값 — 기준 이름 자리와 겹치거나, 바로 위의 글(출발·앞 정류장의 값)과 붙는 정류장에는 적지 않는다(전광판에 있다).
  const ticks: boolean[] = [];
  let lastTick = L.trackTop;
  L.stopsY.forEach((sy, i) => {
    const clear = L.yLimit === null || sy < limitTop - 28 || sy > limitTop + limitBlockH + 28;
    const show = scene.stops[i]?.total !== null && clear && sy - lastTick >= 50;
    ticks.push(show);
    if (show) lastTick = sy;
  });
  const intro = prog(f, 8, 20);
  const nameRow = L.card.h - L.card.pad * 2 - 96;

  return (
    <RouteGround>
      {L.yLimit !== null && zone > 0 ? (
        <RouteSvg>
          <rect x={0} y={L.yLimit} width={1080} height={Math.max(0, L.boardTop - 16 - L.yLimit)} fill={ROUTE.zone} opacity={zone} />
        </RouteSvg>
      ) : null}
      <RouteHeader ctx={ctx} title={scene.title} />
      {/* 누구의 하루인지 — 지어낸 예시임을 밝히는 이름표 */}
      <div style={{ position: 'absolute', left: 0, top: L.basisTop, width: 1080, display: 'flex', justifyContent: 'center', opacity: prog(f, 10, 22) }}>
        <span style={{ padding: '6px 28px 10px', borderRadius: 999, backgroundColor: ROUTE.ink, color: '#ffffff', fontSize: 36, lineHeight: 1.25, fontWeight: 700, whiteSpace: 'nowrap' }}>{scene.basis}</span>
      </div>

      <RouteSvg>
        {/* 기준 금 */}
        {L.yLimit !== null ? <path d={`M 40 ${L.yLimit.toFixed(1)} H 1040`} stroke={ROUTE.red} strokeWidth={5} strokeDasharray="6 16" strokeLinecap="round" opacity={intro} /> : null}
        {/* 견줄 하루가 닿았던 곳까지 — 이 하루의 끝에서 점선으로 이어진다 */}
        {L.versusY !== null && L.versusY > endY && versusP > 0 ? (
          <polyline points={L.path(endY, lerp(endY, L.versusY, versusP))} fill="none" stroke={ROUTE.ink} strokeOpacity={0.34} strokeWidth={12} strokeDasharray="2 24" strokeLinecap="round" strokeLinejoin="round" />
        ) : null}
        {/* 앞으로 갈 길, 지나온 길(기준 안은 초록 · 넘은 뒤는 빨강) */}
        <polyline points={L.path(L.trackTop, endY)} fill="none" stroke={ROUTE.track} strokeWidth={track} strokeLinecap="round" strokeLinejoin="round" />
        {y > L.trackTop ? (
          <polyline points={L.path(L.trackTop, L.yLimit === null ? y : Math.min(y, L.yLimit))} fill="none" stroke={ROUTE.green} strokeWidth={track} strokeLinecap="round" strokeLinejoin="round" />
        ) : null}
        {L.yLimit !== null && y > L.yLimit ? (
          <polyline points={L.path(L.yLimit, y)} fill="none" stroke={ROUTE.red} strokeWidth={track} strokeLinecap="round" strokeLinejoin="round" />
        ) : null}
        <circle cx={L.xAt(L.trackTop)} cy={L.trackTop} r={20} fill="#ffffff" stroke={ROUTE.ink} strokeWidth={8} />
        {/* 정류장과 카드를 잇는 선 — 카드가 밀려 있으면 꺾어 잇는다 */}
        {scene.stops.map((_, i) => {
          const sy = L.stopsY[i] ?? 0;
          const cy = L.cardY[i] ?? sy;
          const ay = clamp(sy, cy - L.card.h / 2 + 34, cy + L.card.h / 2 - 34);
          const p = prog(f, t.arrive(i) - 4, t.arrive(i) + 8);
          return p > 0 ? (
            <polyline
              key={`c${i}`}
              points={`${(L.xAt(sy) + 34).toFixed(1)},${sy.toFixed(1)} ${cardX - 30},${sy.toFixed(1)} ${cardX - 30},${ay.toFixed(1)} ${cardX},${ay.toFixed(1)}`}
              fill="none"
              stroke={ROUTE.ink}
              strokeWidth={6}
              strokeLinecap="round"
              strokeLinejoin="round"
              opacity={p}
            />
          ) : null;
        })}
        {scene.stops.map((_, i) => {
          const sy = L.stopsY[i] ?? 0;
          return <RouteStation key={`s${i}`} x={L.xAt(sy)} y={sy} r={30} p={pop(f, t.arrive(i) - 4, fps)} />;
        })}
        {L.versusY !== null && versusP > 0 ? (
          <>
            {L.versusCardY !== null ? (
              <polyline
                points={`${(L.xAt(L.versusY) + 30).toFixed(1)},${L.versusY.toFixed(1)} ${cardX + 30},${L.versusY.toFixed(1)} ${cardX + 30},${clamp(L.versusY, L.versusCardY - versusH / 2 + 28, L.versusCardY + versusH / 2 - 28).toFixed(1)} ${cardX + 60},${clamp(L.versusY, L.versusCardY - versusH / 2 + 28, L.versusCardY + versusH / 2 - 28).toFixed(1)}`}
                fill="none"
                stroke={ROUTE.ink}
                strokeOpacity={0.4}
                strokeWidth={5}
                strokeDasharray="10 12"
                strokeLinecap="round"
                strokeLinejoin="round"
                opacity={Math.min(1, versusCard)}
              />
            ) : null}
            <RouteStation x={L.xAt(L.versusY)} y={L.versusY} r={26} p={versusP >= 1 || L.versusY <= endY ? Math.min(1, versusCard + versusP) : 0} faint />
          </>
        ) : null}
        <RouteTrain x={L.xAt(y)} y={y} angle={onJog ? -45 : 0} />
      </RouteSvg>

      <div style={{ position: 'absolute', left: 0, top: L.trackTop - 22, width: JOURNEY_MAP.xA - 40, textAlign: 'right', fontSize: 34, lineHeight: '44px', fontWeight: 700, color: ROUTE.gray, opacity: intro }}>출발</div>
      {/* 기준 — 금 옆, 길 왼쪽 */}
      {L.yLimit !== null && L.limit !== null ? (
        <div style={{ position: 'absolute', left: 16, top: limitTop, width: LIMIT_W, textAlign: 'right', color: ROUTE.red, opacity: intro }}>
          {limitLines.map((l, i) => (
            <div key={i} style={{ fontSize: 34, lineHeight: '42px', fontWeight: 800, whiteSpace: 'nowrap' }}>
              {l}
            </div>
          ))}
          <div style={{ fontSize: 44, lineHeight: '50px', fontWeight: 800, letterSpacing: '-0.03em', fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>
            {formatAmount(L.limit, unit)}
            <span style={{ fontSize: 30, fontWeight: 700, letterSpacing: 0, marginLeft: 2 }}>{unit}</span>
          </div>
        </div>
      ) : null}

      {scene.stops.map((st, i) => {
        const p = pop(f, t.arrive(i) - 4, fps, { damping: 15 });
        const sy = L.stopsY[i] ?? 0;
        const cy = L.cardY[i] ?? sy;
        const hot = L.limit !== null && st.total !== null && st.total > L.limit;
        const color = st.figure.value === null ? ROUTE.gray : hot ? ROUTE.red : ROUTE.green;
        return (
          <div key={i}>
            {ticks[i] && st.total !== null ? (
              <div style={{ position: 'absolute', left: 0, top: sy - 22, width: L.xAt(sy) - 46, textAlign: 'right', fontSize: 34, lineHeight: '44px', fontWeight: 800, letterSpacing: '-0.03em', fontVariantNumeric: 'tabular-nums', color, whiteSpace: 'nowrap', opacity: Math.min(1, p * 1.5) }}>
                {formatAmount(st.total, unit)}
              </div>
            ) : null}
            <div
              style={{
                position: 'absolute',
                left: cardX,
                top: cy - L.card.h / 2,
                width: cardW,
                height: L.card.h,
                boxSizing: 'border-box',
                padding: `${L.card.pad - 5}px 26px 0`,
                backgroundColor: ROUTE.card,
                border: `5px solid ${ROUTE.ink}`,
                borderRadius: 30,
                boxShadow: '0 8px 0 rgba(20,23,26,0.12)',
                opacity: Math.min(1, p * 1.6),
                transform: `translateX(${((1 - p) * 40).toFixed(1)}px)`,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', height: 52 }}>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 14 }}>
                  {st.time ? (
                    <span style={{ padding: '0 12px 3px', borderRadius: 10, backgroundColor: ROUTE.ink, color: '#ffffff', fontSize: 34, lineHeight: '42px', fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>{st.time}</span>
                  ) : null}
                  <span style={{ fontSize: 38, fontWeight: 800, color: ROUTE.gray, whiteSpace: 'nowrap' }}>{st.label}</span>
                </span>
                {st.figure.value === null ? (
                  <span style={{ fontSize: 36, fontWeight: 800, color, whiteSpace: 'nowrap' }}>값 없음</span>
                ) : (
                  <span style={{ fontSize: 46, fontWeight: 800, letterSpacing: '-0.03em', fontVariantNumeric: 'tabular-nums', color, whiteSpace: 'nowrap' }}>
                    +{formatAmount(st.figure.value, st.figure.unit)}
                    <span style={{ fontSize: 30, fontWeight: 700, letterSpacing: 0, marginLeft: 3 }}>{st.figure.unit}</span>
                  </span>
                )}
              </div>
              <div style={{ height: nameRow, display: 'flex', alignItems: 'center', fontSize: fitSize(st.name, L.card.name, CARD_INNER, TYPE.body), fontWeight: 800, letterSpacing: '-0.04em', whiteSpace: 'nowrap' }}>{st.name}</div>
              {st.sub ? <div style={{ fontSize: fitSize(st.sub, 34, CARD_INNER, TYPE.foot), lineHeight: '44px', fontWeight: 600, color: ROUTE.gray, whiteSpace: 'nowrap' }}>{st.sub}</div> : null}
            </div>
          </div>
        );
      })}

      {/* 견줄 하루의 끝 — 흐린 이름표 */}
      {L.versus && L.versusCardY !== null ? (
        <div
          style={{
            position: 'absolute',
            left: cardX + 60,
            top: L.versusCardY - versusH / 2,
            width: cardW - 60,
            height: versusH,
            boxSizing: 'border-box',
            padding: '0 26px 6px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            backgroundColor: 'rgba(255,255,255,0.78)',
            border: '4px dashed rgba(20,23,26,0.45)',
            borderRadius: 26,
            opacity: Math.min(1, versusCard * 1.6),
            transform: `translateX(${((1 - versusCard) * 40).toFixed(1)}px)`,
          }}
        >
          <span style={{ fontSize: 38, fontWeight: 800, color: ROUTE.gray, whiteSpace: 'nowrap' }}>{L.versus.label}</span>
          <span style={{ fontSize: 52, fontWeight: 800, letterSpacing: '-0.03em', fontVariantNumeric: 'tabular-nums', color: L.limit !== null && L.versus.total > L.limit ? ROUTE.red : ROUTE.ink, whiteSpace: 'nowrap' }}>
            {formatAmount(L.versus.total, unit)}
            <span style={{ fontSize: 32, fontWeight: 700, letterSpacing: 0, marginLeft: 3 }}>{unit}</span>
          </span>
        </div>
      ) : null}

      {/* 전광판 — 여기까지 쌓인 값과 한 줄 말 */}
      <div style={{ position: 'absolute', left: 60, top: L.boardTop, width: 960, height: boardH, borderRadius: 34, backgroundColor: ROUTE.ink, overflow: 'hidden', opacity: prog(f, 4, 16) }}>
        <div style={{ position: 'absolute', left: 40, right: 40, top: 16, height: 96, display: 'flex', alignItems: 'baseline', gap: 22 }}>
          <span style={{ fontSize: 34, fontWeight: 700, color: 'rgba(255,255,255,0.68)', whiteSpace: 'nowrap' }}>여기까지</span>
          {running === null ? (
            <span style={{ fontSize: 52, lineHeight: '96px', fontWeight: 800, color: 'rgba(255,255,255,0.68)', whiteSpace: 'nowrap' }}>값 없음</span>
          ) : (
            <span style={{ fontSize: 84, lineHeight: '96px', fontWeight: 800, letterSpacing: '-0.04em', fontVariantNumeric: 'tabular-nums', color: over ? '#ff9484' : '#ffffff', whiteSpace: 'nowrap' }}>
              {amountText(running, unit)}
              <span style={{ fontSize: 40, fontWeight: 700, letterSpacing: 0, marginLeft: 4 }}>{unit}</span>
            </span>
          )}
        </div>
        <svg width={60} height={60} viewBox="0 0 60 60" style={{ position: 'absolute', left: 36, top: 114 }}>
          <path d="M 8 23 H 20 L 34 11 V 49 L 20 37 H 8 Z" fill={ROUTE.amber} />
          <path d="M 42 20 C 49 26, 49 34, 42 40" stroke={ROUTE.amber} strokeWidth={5} fill="none" strokeLinecap="round" />
        </svg>
        {lines.map((l, i) => {
          const p = prog(f, l.at, l.at + 10);
          return (
            <div
              key={i}
              style={{
                position: 'absolute',
                left: 108,
                right: 30,
                top: 114,
                height: 60,
                display: 'flex',
                alignItems: 'center',
                fontSize: fitSize(l.text, 46, 820, 36),
                fontWeight: 800,
                letterSpacing: '-0.02em',
                color: ROUTE.amber,
                whiteSpace: 'nowrap',
                opacity: now === i ? p : 0,
                transform: `translateY(${((1 - p) * 26).toFixed(1)}px)`,
              }}
            >
              {l.text}
            </div>
          );
        })}
      </div>
      <RouteNote layout={L.note} p={prog(f, 20, 36)} />
    </RouteGround>
  );
};
