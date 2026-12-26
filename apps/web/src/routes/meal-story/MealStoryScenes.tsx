import { Fragment, type CSSProperties } from 'react';
import { Link } from 'react-router-dom';
import type { MealStorySceneType, MealStoryType } from '@repo/api-contract';
import { useAuthStore } from '@repo/shared';
import { cn } from '~/lib/utils';
import { MEAL_STORY_PATH } from '../meal/mealPaths';
import { AmountText, EquivalentText, FigureValue, PlainAmount } from './MealStoryFigure';
import { boardSays, boardScaleText, diveSays, diveSwapText, fractionText, journeySays, spreadTopText } from './motion/layout';
import { LogMealButton, RecordRecipeButton, ShareStoryButton, StoryStatsLink } from './mealStoryActions';
import { SWAP_KEYS, SWAP_LABEL, baseKey, keyWith, swapDiff, swapDiffText, swapTone, swapValueText } from './motion/fridge/fridgeLayout';

// 장면 틀 15종 — 표지 · 큰 숫자 · 막대 비교 · 줄 세우기 · 따라가기 · 한 상 · 칸 채우기 · 깊이 내려가기 · 바꿔 보기 · 저울 · 목록 · 재료 · 만드는 법 · 영양정보 · 마무리. 글·숫자는 서버가 준 그대로
// 그린다(숫자는 서버 계산). 떠오르는 차례는 --i(.msp-rise), 막대·숫자는 mealStory.css 의 애니메이션.

type Scene<T extends MealStorySceneType['type']> = Extract<MealStorySceneType, { type: T }>;
const order = (i: number): CSSProperties => ({ '--i': i }) as CSSProperties;

const Cover = ({ scene }: { scene: Scene<'cover'> }) => (
  <div className={cn('mss mss-cover', scene.image && 'has-photo')}>
    {scene.image ? (
      <div className="mss-photo">
        <img src={scene.image} alt="" />
      </div>
    ) : null}
    <div className="mss-cover-body">
      <p className="mss-kicker msp-rise">{scene.kicker}</p>
      <div className="mss-rule" aria-hidden />
      <h2 className="mss-cover-title msp-rise" style={order(1)}>
        {scene.title}
      </h2>
      {scene.subtitle ? (
        <p className="mss-cover-sub msp-rise" style={order(2)}>
          {scene.subtitle}
        </p>
      ) : null}
    </div>
  </div>
);

// 큰 숫자 — 그 장면의 기준 숫자들을 내 값에 넘겨 '기준 대비 %' 가 어느 기준인지 밝히게 한다(남·여 둘이면 '내 기준 …').
const Stat = ({ scene }: { scene: Scene<'stat'> }) => {
  const standards = scene.figures.flatMap((f) => (!f.figure.my && f.figure.value !== null ? [f.figure.value] : []));
  return (
    <div className="mss mss-stat">
      <h2 className="mss-title msp-rise">{scene.title}</h2>
      <ul className="mss-figures">
        {scene.figures.map((f, i) => (
          <li key={i} className="mss-figure msp-rise" style={order(i + 1)}>
            <p className="mss-figure-label">{f.label}</p>
            <FigureValue figure={f.figure} size="xl" standards={standards} />
            {/* 다른 단위로 본 값(나트륨 → 소금) — 서버가 환산했다. 내 기록은 FigureValue 안에서. */}
            {f.figure.equivalent && f.figure.equivalent.value !== null && !f.figure.my ? (
              <p className="mss-figure-eq">
                <EquivalentText label={f.figure.equivalent.label} value={f.figure.equivalent.value} unit={f.figure.equivalent.unit} />
              </p>
            ) : null}
            {f.figure.basis && !f.figure.my && f.figure.basis !== f.label ? (
              <p className="mss-figure-basis">{f.figure.basis}</p>
            ) : null}
            {f.figure.detail ? <p className="mss-figure-detail">{f.figure.detail}</p> : null}
          </li>
        ))}
      </ul>
      {scene.note ? (
        <p className="mss-note msp-rise" style={order(scene.figures.length + 1)}>
          {scene.note}
        </p>
      ) : null}
    </div>
  );
};

const Bars = ({ scene }: { scene: Scene<'bars'> }) => {
  const max = Math.max(1, ...scene.bars.map((b) => b.figure.value ?? 0));
  // 값마다 서버가 단 덧말(예: 식이섬유는 표시한 제품 몇 개의 중앙값) — 같은 것은 한 번만, 막대 목록 아래에 작게.
  const footnotes = [...new Set(scene.bars.map((b) => b.figure.detail).filter((d): d is string => !!d))];
  return (
    <div className="mss mss-bars">
      <h2 className="mss-title msp-rise">{scene.title}</h2>
      <ul className="mss-barlist">
        {scene.bars.map((b, i) => (
          <li key={i} className={cn('mss-bar msp-rise', b.highlight && 'is-highlight')} style={order(i + 1)}>
            <div className="mss-bar-head">
              <span className="mss-bar-label">{b.label}</span>
              <FigureValue figure={b.figure} size="md" />
            </div>
            <div className="mss-bar-track" aria-hidden>
              <span
                className="mss-bar-fill"
                style={{ width: `${((b.figure.value ?? 0) / max) * 100}%`, '--i': i } as CSSProperties}
              />
            </div>
            {b.aside ? (
              <p className="mss-bar-aside">
                {b.aside.label} <AmountText figure={b.aside.figure} />
              </p>
            ) : null}
            {scene.fraction?.bar === i ? <p className="mss-bar-frac">{fractionText(scene.fraction)}</p> : null}
          </li>
        ))}
      </ul>
      {footnotes.length > 0 ? (
        <ul className="mss-bar-foot msp-rise" style={order(scene.bars.length + 1)}>
          {footnotes.map((d) => (
            <li key={d}>※ {d}</li>
          ))}
        </ul>
      ) : null}
      {scene.note ? (
        <p className="mss-note msp-rise" style={order(scene.bars.length + 1)}>
          {scene.note}
        </p>
      ) : null}
    </div>
  );
};

// 줄 세우기 — 여러 가지를 같은 잣대로 한 줄씩(이름 · 값 · 가는 막대). 막대 비교보다 촘촘하다.
const Lineup = ({ scene }: { scene: Scene<'lineup'> }) => {
  const max = Math.max(1, ...scene.rows.map((r) => r.figure.value ?? 0));
  const footnotes = [...new Set(scene.rows.map((r) => r.figure.detail).filter((d): d is string => !!d))];
  return (
    <div className="mss mss-lineup">
      <h2 className="mss-title msp-rise">{scene.title}</h2>
      {scene.basis ? (
        <p className="mss-sub msp-rise" style={order(1)}>
          {scene.basis} 기준
        </p>
      ) : null}
      <ul className="mss-linelist">
        {scene.rows.map((r, i) => (
          <li key={i} className={cn('mss-line msp-rise', r.highlight && 'is-highlight')} style={order(i + 2)}>
            <div className="mss-line-head">
              <span className="mss-line-label">
                {r.label}
                {r.sub ? <span className="mss-line-sub">{r.sub}</span> : null}
              </span>
              <FigureValue figure={r.figure} size="sm" />
            </div>
            <div className="mss-bar-track mss-line-track" aria-hidden>
              <span className="mss-bar-fill" style={{ width: `${((r.figure.value ?? 0) / max) * 100}%`, '--i': i } as CSSProperties} />
            </div>
          </li>
        ))}
      </ul>
      {footnotes.length > 0 ? (
        <ul className="mss-bar-foot msp-rise" style={order(scene.rows.length + 2)}>
          {footnotes.map((d) => (
            <li key={d}>※ {d}</li>
          ))}
        </ul>
      ) : null}
      {scene.note ? (
        <p className="mss-note msp-rise" style={order(scene.rows.length + 2)}>
          {scene.note}
        </p>
      ) : null}
    </div>
  );
};

// 따라가기 — 끼니(정류장)를 차례로 더해 간다. 정류장마다 그 끼니의 값, 여기까지 쌓인 값의 막대(기준 자리에 금 — 넘은 만큼은
// '많음' 색)와 한 줄 말. 쌓인 값·기준 대비 %·처음 넘는 곳·약 N배는 서버가 준 값이고, 말은 영상과 같은 규칙(journeySays)이다.
const Journey = ({ scene }: { scene: Scene<'journey'> }) => {
  const says = journeySays(scene);
  const unit = scene.limit.figure.unit;
  const limit = scene.limit.figure.my ? null : scene.limit.figure.value;
  const end = scene.stops[scene.stops.length - 1]?.total ?? null;
  // 막대의 잣대 — 이 하루의 끝·견줄 하루의 끝·기준 가운데 가장 큰 값이 막대 끝.
  const max = Math.max(1, end ?? 0, scene.versus?.total ?? 0, limit ?? 0);
  const pct = (value: number): string => `${Math.min(100, (value / max) * 100)}%`;
  const track = (total: number, i: number) => (
    <div className="mss-bar-track mss-line-track mss-stop-track" aria-hidden>
      <span className="mss-bar-fill" style={{ width: pct(limit === null ? total : Math.min(total, limit)), '--i': i } as CSSProperties} />
      {limit !== null && total > limit ? (
        <span className="mss-bar-fill mss-stop-over" style={{ left: pct(limit), width: pct(total - limit), '--i': i } as CSSProperties} />
      ) : null}
      {limit !== null ? <i className="mss-stop-mark" style={{ left: pct(limit) }} /> : null}
    </div>
  );
  return (
    <div className="mss mss-journey">
      <h2 className="mss-title msp-rise">{scene.title}</h2>
      {/* 누구의 하루인지(예시)와 기준 — 한 줄에, 좁으면 두 줄로 */}
      <div className="mss-journey-head msp-rise" style={order(1)}>
        <p className="mss-sub">{scene.basis}</p>
        {limit !== null ? (
          <p className="mss-journey-limit">
            <i aria-hidden />
            {scene.limit.label} <PlainAmount value={limit} unit={unit} />
          </p>
        ) : null}
      </div>
      <ol className="mss-stops">
        {scene.stops.map((st, i) => (
          <li key={i} className={cn('mss-stop msp-rise', limit !== null && st.total !== null && st.total > limit && 'is-over')} style={order(i + 2)}>
            <div className="mss-line-head">
              <span className="mss-stop-when">
                {st.time ? <span className="mss-stop-time">{st.time}</span> : null}
                {st.label}
              </span>
              <span className="mss-stop-add">
                {st.figure.value === null ? null : '+'}
                <AmountText figure={st.figure} />
              </span>
            </div>
            <p className="mss-stop-name">
              {st.name}
              {st.sub ? <span className="mss-line-sub">{st.sub}</span> : null}
            </p>
            {st.total !== null ? (
              <>
                {track(st.total, i)}
                <p className="mss-stop-total">
                  {says.stops[i] ? `${says.stops[i]} · ` : null}
                  <PlainAmount value={st.total} unit={unit} />
                </p>
              </>
            ) : null}
          </li>
        ))}
      </ol>
      {says.end ? (
        <p className="mss-journey-end msp-rise" style={order(scene.stops.length + 2)}>
          {says.end}
        </p>
      ) : null}
      {/* 견줄 하루 — 같은 잣대의 막대 하나로 */}
      {scene.versus ? (
        <div className="mss-stop mss-stop-versus msp-rise" style={order(scene.stops.length + 3)}>
          <div className="mss-line-head">
            <span className="mss-stop-when">{scene.versus.label}</span>
            <span className="mss-stop-add">
              <PlainAmount value={scene.versus.total} unit={unit} />
            </span>
          </div>
          {track(scene.versus.total, scene.stops.length)}
        </div>
      ) : null}
      {scene.note ? (
        <p className="mss-note msp-rise" style={order(scene.stops.length + 3)}>
          {scene.note}
        </p>
      ) : null}
    </div>
  );
};

// 한 상 — 한 끼 상차림의 그릇들이 합계에서 차지하는 몫. 그릇마다 그 값과 몫의 막대(%), 아래에 합계와 한 줄 말.
// 합계·몫·가장 큰 몫은 서버가 준 값이고, 말은 영상과 같은 규칙(spreadTopText)이다.
const Spread = ({ scene }: { scene: Scene<'spread'> }) => {
  const top = spreadTopText(scene);
  return (
    <div className="mss mss-spread">
      <h2 className="mss-title msp-rise">{scene.title}</h2>
      <p className="mss-sub msp-rise" style={order(1)}>
        {scene.basis}
      </p>
      <ul className="mss-linelist">
        {scene.dishes.map((d, i) => (
          <li key={i} className={cn('mss-line msp-rise', d.highlight && 'is-highlight')} style={order(i + 2)}>
            <div className="mss-line-head">
              <span className="mss-line-label">
                {d.label}
                {d.sub ? <span className="mss-line-sub">{d.sub}</span> : null}
              </span>
              <span className="mss-dish-amount">
                <AmountText figure={d.figure} />
                {d.share !== null ? <span className="mss-dish-share">{d.share}%</span> : null}
              </span>
            </div>
            {d.share !== null ? (
              <div className="mss-bar-track mss-line-track" aria-hidden>
                <span className="mss-bar-fill" style={{ width: `${d.share}%`, '--i': i } as CSSProperties} />
              </div>
            ) : null}
          </li>
        ))}
      </ul>
      {scene.total !== null ? (
        <p className="mss-journey-end msp-rise" style={order(scene.dishes.length + 2)}>
          한 상 모두 <PlainAmount value={scene.total} unit={scene.unit} />
          {top ? <span className="mss-spread-top">{top}</span> : null}
        </p>
      ) : null}
      {scene.versus ? (
        <p className="mss-spread-versus msp-rise" style={order(scene.dishes.length + 3)}>
          {scene.versus.label} <PlainAmount value={scene.versus.total} unit={scene.unit} />
        </p>
      ) : null}
      {scene.note ? (
        <p className="mss-note msp-rise" style={order(scene.dishes.length + 3)}>
          {scene.note}
        </p>
      ) : null}
    </div>
  );
};

// 칸 채우기 — 기준을 칸으로 나눈 판에 항목이 몇 칸을 채우는지. 항목마다 칸 줄 하나: 따로 세는 판은 그 항목의 칸, 쌓는 판은
// 여기까지 쌓인 칸(앞 항목의 칸은 옅게, 이 항목의 칸은 먹색)이고 판을 넘은 칸은 '많음' 색으로 기준의 금 뒤에 붙는다.
// 칸 수·기준 대비 %·처음 넘는 항목·약 N배는 서버가 준 값이고, 말은 영상과 같은 규칙(boardSays·boardScaleText)이다.
const Board = ({ scene }: { scene: Scene<'board'> }) => {
  const says = boardSays(scene);
  const scale = boardScaleText(scene);
  // 줄마다 채운 칸의 범위 — [앞 항목까지의 칸, 이 항목까지의 칸]. 칸 수를 모르는 항목부터는 그리지 않는다(쌓는 판).
  const spans: ([number, number] | null)[] = [];
  let upto: number | null = 0;
  for (const it of scene.items) {
    if (it.cells === null) {
      if (scene.stack) upto = null;
      spans.push(null);
    } else if (!scene.stack) spans.push([0, it.cells]);
    else if (upto === null) spans.push(null);
    else {
      spans.push([upto, upto + it.cells]);
      upto += it.cells;
    }
  }
  // 칸 줄의 길이 — 판의 칸 수, 넘친 줄이 있으면 가장 많이 넘친 만큼 더.
  const extent = Math.max(scene.cells, ...spans.map((s) => s?.[1] ?? 0));
  const last = scene.items[scene.items.length - 1];
  return (
    <div className="mss mss-board">
      <h2 className="mss-title msp-rise">{scene.title}</h2>
      <div className="mss-journey-head msp-rise" style={order(1)}>
        <p className="mss-sub">{scene.basis}</p>
        {scale ? <p className="mss-board-scale">{scale}</p> : null}
      </div>
      <ul className="mss-linelist">
        {scene.items.map((it, i) => {
          const span = spans[i] ?? null;
          const over = span !== null && span[1] > scene.cells;
          return (
            <li key={i} className={cn('mss-line msp-rise', over && 'is-over')} style={order(i + 2)}>
              <div className="mss-line-head">
                <span className="mss-line-label">
                  {it.label}
                  {it.sub ? <span className="mss-line-sub">{it.sub}</span> : null}
                </span>
                <span className="mss-stop-add">
                  {scene.stack && it.figure.value !== null ? '+' : null}
                  <AmountText figure={it.figure} />
                </span>
              </div>
              {span ? (
                <div className="mss-cells" aria-hidden>
                  {Array.from({ length: extent }, (_, k) => (
                    <i key={k} className={cn(k < span[1] && (k >= scene.cells ? 'is-over' : k >= span[0] ? 'is-on' : 'is-before'), k === scene.cells && 'is-limit')} />
                  ))}
                </div>
              ) : null}
              {says.items[i] ? (
                <p className="mss-stop-total">
                  {says.items[i]}
                  {it.cells !== null ? ` · ${it.cells.toLocaleString('ko-KR')}칸` : null}
                </p>
              ) : null}
            </li>
          );
        })}
      </ul>
      {says.end && last && last.total !== null ? (
        <p className="mss-journey-end msp-rise" style={order(scene.items.length + 2)}>
          {says.end} · <PlainAmount value={last.total} unit={scene.limit.figure.unit} />
        </p>
      ) : null}
      {scene.note ? (
        <p className="mss-note msp-rise" style={order(scene.items.length + 3)}>
          {scene.note}
        </p>
      ) : null}
    </div>
  );
};

/** 줄이 많은 장면은 앞의 몇 줄만 차례로 떠오르고 나머지는 함께 — 스물 넘는 줄을 하나씩 기다리지 않게. */
const LATE = 8;

// 깊이 내려가기 — 바다 화면(MealStorySea)의 글 판. 얕은 것부터 한 줄씩(값 · 기준 대비 % · 막대에 기준의 금), 기준을 처음 넘는 자리에
// 선을 긋는다. 이어서 내 하루 평균, 바꿔 보기, 센 수. 말은 바다 화면과 같은 규칙(diveSays·diveSwapText)이다.
const Dive = ({ scene }: { scene: Scene<'dive'> }) => {
  const says = diveSays(scene);
  const { unit } = scene.limit.figure;
  const limit = scene.limit.figure.my ? null : scene.limit.figure.value;
  const max = Math.max(1, limit ?? 0, ...scene.items.map((it) => it.figure.value ?? 0));
  const pct = (value: number): string => `${Math.min(100, (value / max) * 100)}%`;
  return (
    <div className="mss mss-dive">
      <h2 className="mss-title msp-rise">{scene.title}</h2>
      <div className="mss-journey-head msp-rise" style={order(1)}>
        <p className="mss-sub">{scene.basis}</p>
        {limit !== null ? (
          <p className="mss-journey-limit">
            <i aria-hidden />
            {scene.limit.label} <PlainAmount value={limit} unit={unit} />
          </p>
        ) : null}
      </div>
      <ol className="mss-linelist">
        {scene.items.map((it, i) => {
          const value = it.figure.value ?? 0;
          return (
            <Fragment key={i}>
              {i === scene.crossAt ? (
                <li className="mss-dive-limit msp-rise" style={order(Math.min(i, LATE) + 2)}>
                  {says.limit}
                </li>
              ) : null}
              <li className={cn('mss-line msp-rise', it.over && 'is-over')} style={order(Math.min(i, LATE) + 2)}>
                <div className="mss-line-head">
                  <span className="mss-line-label">
                    {it.label}
                    {it.sub ? <span className="mss-line-sub">{it.sub}</span> : null}
                  </span>
                  <span className="mss-dish-amount">
                    <AmountText figure={it.figure} />
                    {it.percent !== null ? <span className="mss-dish-share">{it.percent === 0 ? '1% 미만' : `${it.percent}%`}</span> : null}
                  </span>
                </div>
                <div className="mss-bar-track mss-line-track mss-stop-track" aria-hidden>
                  <span className="mss-bar-fill" style={{ width: pct(limit === null ? value : Math.min(value, limit)), '--i': Math.min(i, LATE) } as CSSProperties} />
                  {limit !== null && value > limit ? (
                    <span className="mss-bar-fill mss-stop-over" style={{ left: pct(limit), width: pct(value - limit), '--i': Math.min(i, LATE) } as CSSProperties} />
                  ) : null}
                  {limit !== null ? <i className="mss-stop-mark" style={{ left: pct(limit) }} /> : null}
                </div>
              </li>
            </Fragment>
          );
        })}
      </ol>
      {scene.my ? (
        <div className="mss-dive-mine">
          <p className="mss-figure-label">내 최근 2주 하루 평균</p>
          <FigureValue
            figure={{ value: null, unit: '', basis: null, detail: null, sources: [], my: scene.my, equivalent: null }}
            size="lg"
            standards={limit === null ? [] : [limit]}
          />
        </div>
      ) : null}
      {scene.swaps.length > 0 ? (
        <ul className="mss-dive-swaps">
          {scene.swaps.map((swap, i) => {
            const text = diveSwapText(scene, swap);
            return (
              <li key={i}>
                <span>{text.title}</span>
                <b>{text.gain}</b>
              </li>
            );
          })}
        </ul>
      ) : null}
      {says.census ? <p className="mss-dive-census">{says.census}</p> : null}
      {scene.note ? <p className="mss-note">{scene.note}</p> : null}
    </div>
  );
};

/**
 * 바꿔 보기(글로 보기) — 레시피 그대로의 한 그릇, 재료 하나씩 바꿨을 때의 차이, 이름 붙인 조합. 누르며 고르는 것은 냉장고로 보기에서.
 * 값은 서버가 조합마다 낸 것이고 차이는 두 조합의 값을 뺀 것이다.
 */
const Swap = ({ scene }: { scene: Scene<'swap'> }) => {
  const base = scene.combos[baseKey(scene)];
  const totals = (key: string) => {
    const t = scene.combos[key];
    return t ? SWAP_KEYS.map((k) => `${k === 'kcal' ? '' : `${SWAP_LABEL[k]} `}${swapValueText(t, k)}`).join(' · ') : '';
  };
  return (
    <div className="mss mss-swap">
      <h2 className="mss-title msp-rise">{scene.title}</h2>
      {scene.basis ? (
        <p className="mss-sub msp-rise" style={order(1)}>
          {scene.basis}
        </p>
      ) : null}
      {base ? (
        <p className="mss-swap-base msp-rise" style={order(2)}>
          <b>레시피 그대로</b> {totals(baseKey(scene))}
        </p>
      ) : null}
      <ul className="mss-rows">
        {scene.slots.map((sl, i) => (
          <li key={i} className="mss-swap-slot msp-rise" style={order(i + 3)}>
            <p className="mss-swap-missing">{sl.missing}</p>
            <ul>
              {sl.options.slice(1).map((o, k) => {
                const t = scene.combos[keyWith(baseKey(scene), i, k + 1)];
                return (
                  <li key={k} className="mss-swap-opt">
                    <span className="mss-row-label">
                      {o.label}
                      {o.amount ? <span className="mss-row-note"> {o.amount}</span> : null}
                    </span>
                    <span className="mss-swap-diff">
                      {base && t
                        ? SWAP_KEYS.map((key) => {
                            const d = swapDiff(base, t, key);
                            return (
                              <span key={key} data-tone={swapTone(key, d)}>
                                {swapDiffText(key, d)}
                              </span>
                            );
                          })
                        : null}
                    </span>
                  </li>
                );
              })}
            </ul>
          </li>
        ))}
      </ul>
      {scene.courses.some((c) => c.pick !== baseKey(scene)) ? (
        <div className="mss-swap-courses msp-rise" style={order(scene.slots.length + 3)}>
          <p className="mss-swap-missing">이름 붙인 조합</p>
          <ul>
            {scene.courses
              .filter((c) => c.pick !== baseKey(scene))
              .map((c) => (
                <li key={c.pick}>
                  <b>{c.name}</b> {totals(c.pick)}
                  {c.say ? <span className="mss-row-note"> — {c.say}</span> : null}
                </li>
              ))}
          </ul>
        </div>
      ) : null}
      {scene.note ? <p className="mss-note">{scene.note}</p> : null}
      <p className="mss-note">재료를 눌러 바꿔 보려면 위의 ‘냉장고로 보기’를 눌러 주세요.</p>
    </div>
  );
};

const List = ({ scene }: { scene: Scene<'list'> }) => (
  <div className="mss mss-list-scene">
    <h2 className="mss-title msp-rise">{scene.title}</h2>
    <ol className="mss-list">
      {scene.items.map((it, i) => (
        <li key={i} className="mss-list-item msp-rise" style={order(i + 1)}>
          <span className="mss-list-num" aria-hidden>
            {String(i + 1).padStart(2, '0')}
          </span>
          <div>
            <p className="mss-list-title">{it.title}</p>
            {it.text ? <p className="mss-list-text">{it.text}</p> : null}
          </div>
        </li>
      ))}
    </ol>
    {scene.note ? (
      <p className="mss-note msp-rise" style={order(scene.items.length + 1)}>
        {scene.note}
      </p>
    ) : null}
  </div>
);

const Ingredients = ({ scene }: { scene: Scene<'ingredients'> }) => (
  <div className="mss mss-ingredients">
    <h2 className="mss-title msp-rise">{scene.title}</h2>
    <p className="mss-sub msp-rise" style={order(1)}>
      {scene.servings}인분
    </p>
    <ul className="mss-rows">
      {scene.items.map((it, i) => (
        <li key={i} className="mss-row msp-rise" style={order(i + 2)}>
          <span className="mss-row-main">
            <span className="mss-row-label">{it.label}</span>
            {it.note ? <span className="mss-row-note"> · {it.note}</span> : null}
          </span>
          <span className="mss-row-amt">{it.grams.toLocaleString('ko-KR')}g</span>
        </li>
      ))}
    </ul>
  </div>
);

const Step = ({ scene }: { scene: Scene<'step'> }) => (
  <div className="mss mss-step">
    {scene.image ? (
      <div className="mss-step-photo">
        <img src={scene.image} alt={`만드는 법 ${scene.number}단계 사진`} />
      </div>
    ) : (
      <p className="mss-step-big msp-rise" aria-hidden>
        {scene.number}
      </p>
    )}
    <p className="mss-step-count msp-rise" style={order(1)}>
      만드는 법 {scene.number} / {scene.total}
    </p>
    <p className="mss-step-text msp-rise" style={order(2)}>
      {scene.text}
    </p>
    {scene.tip ? (
      <p className="mss-tip msp-rise" style={order(3)}>
        <strong>팁</strong>
        {scene.tip}
      </p>
    ) : null}
  </div>
);

const Nutrition = ({ scene }: { scene: Scene<'nutrition'> }) => {
  const partial = scene.rows.some((r) => r.figure.detail);
  return (
    <div className="mss mss-nutrition">
      <div className="mss-label msp-rise">
        <h2 className="mss-label-title">{scene.title}</h2>
        <p className="mss-label-sub">{scene.servings}인분 기준</p>
        <ul>
          {scene.rows.map((r, i) => (
            <li key={r.key} className="mss-label-row msp-rise" style={order(i + 1)}>
              <span>{r.label}</span>
              <FigureValue figure={r.figure} size="sm" />
            </li>
          ))}
        </ul>
      </div>
      {partial ? <p className="mss-note">일부 재료는 값을 몰라 빼고 셌어요.</p> : null}
      {scene.cautions.map((c, i) => (
        <p key={i} className="mss-caution msp-rise" style={order(scene.rows.length + 1)}>
          {c}
        </p>
      ))}
      {scene.note ? (
        <p className="mss-note msp-rise" style={order(scene.rows.length + 2)}>
          {scene.note}
        </p>
      ) : null}
    </div>
  );
};

const Outro = ({ scene, story }: { scene: Scene<'outro'>; story: MealStoryType }) => {
  const token = useAuthStore((s) => s.token);
  return (
    <div className="mss mss-outro">
      <h2 className="mss-outro-title msp-rise">{scene.title}</h2>
      {scene.text ? (
        <p className="mss-outro-text msp-rise" style={order(1)}>
          {scene.text}
        </p>
      ) : null}
      <div className="mss-actions msp-rise" style={order(2)}>
        {scene.actions.includes('log') ? <LogMealButton /> : null}
        {scene.actions.includes('record') ? <RecordRecipeButton story={story} /> : null}
        {scene.actions.includes('recipe') && story.recipe ? (
          <Link to={MEAL_STORY_PATH.recipe(story.slug)} className="mss-btn">
            레시피 전체 보기
          </Link>
        ) : null}
        {scene.actions.includes('stats') && token ? (
          <StoryStatsLink />
        ) : null}
        {scene.actions.includes('share') ? <ShareStoryButton story={story} /> : null}
      </div>
      <details className="mss-sources">
        <summary>출처{story.reviewedAt ? ` · 검수 ${story.reviewedAt}` : ' · 검수 전 초안'}</summary>
        <ul>
          {story.sources.map((s) => (
            <li key={s.id}>{s.label}</li>
          ))}
        </ul>
      </details>
    </div>
  );
};

export const MealStorySceneView = ({ scene, story }: { scene: MealStorySceneType; story: MealStoryType }) => {
  switch (scene.type) {
    case 'cover':
      return <Cover scene={scene} />;
    case 'stat':
      return <Stat scene={scene} />;
    case 'bars':
      return <Bars scene={scene} />;
    case 'lineup':
      return <Lineup scene={scene} />;
    case 'journey':
      return <Journey scene={scene} />;
    case 'spread':
      return <Spread scene={scene} />;
    case 'board':
      return <Board scene={scene} />;
    case 'dive':
      return <Dive scene={scene} />;
    case 'swap':
      return <Swap scene={scene} />;
    case 'balance':
      return (
        <div className="mss">
          <h2 className="mss-title">{scene.title}</h2>
          <p className="mss-note">{scene.basis} 기준</p>
          <table className="my-4 w-full text-left text-sm tabular-nums">
            <thead><tr><th>음식</th><th>분량</th><th>단백질</th><th>열량</th></tr></thead>
            <tbody>
              {[scene.reference, ...scene.options].map((f) => {
                if (!f) return null;
                const [protein, kcal] = f.values[f.matchG]!;
                return <tr key={f.id} className="border-b border-border"><th className="py-2 font-medium">{f.label}</th><td>{f.matchG}g</td><td>{protein}g</td><td>{kcal}kcal</td></tr>;
              })}
            </tbody>
          </table>
          <p className="mss-note">{scene.note}</p>
        </div>
      );
    case 'list':
      return <List scene={scene} />;
    case 'ingredients':
      return <Ingredients scene={scene} />;
    case 'step':
      return <Step scene={scene} />;
    case 'nutrition':
      return <Nutrition scene={scene} />;
    case 'outro':
      return <Outro scene={scene} story={story} />;
  }
};
