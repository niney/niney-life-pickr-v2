import { useCallback, useMemo, useRef, useState, type FocusEvent, type KeyboardEvent, type PointerEvent, type RefObject } from 'react';
import { Link } from 'react-router-dom';
import { AlignLeft, ArrowLeft, ArrowUp, ChevronDown, X } from 'lucide-react';
import type { MealStorySceneType, MealStoryType } from '@repo/api-contract';
import { cn } from '~/lib/utils';
import { useMediaQuery } from '~/lib/useMediaQuery';
import { MEAL_PATH, MEAL_STORY_PATH } from '../meal/mealPaths';
import { LogMealButton, ShareStoryButton } from './mealStoryActions';
import { toMotionMine, useStoryEaten, useStoryMyStats } from './mealStoryMine';
import { focusOnMount, useLeaveStory, useStoryParams } from './mealStoryNav';
import './mealStorySea.css';
import { diveSays, diveSwapText, ownStandardText, shareText } from './motion/layout';
import { startSea, type SeaEngine, type SeaTarget } from './motion/sea/seaEngine';
import { LIMIT_DEPTH, settleEaten, toDepth, type DiveScene, type SeaModel } from './motion/sea/seaLayout';
import { formatAmount } from './motion/theme';

// 바다로 보기(2026-12-23) — 영상을 재생하지 않고 보는 사람이 스크롤해 내려가는 이야기. 내려간 만큼이 곧 값이다: 음식은 한 그릇에 든
// 나트륨만큼 깊은 곳에 바다 생물로 살고, 하루 기준선을 지나면 빛이 꺼진다. 로그인했으면 내 하루 평균이 잠수함으로, 내가 먹은 음식이
// 제 깊이에 뜬다. 바닥에서는 바꿔 보기(누르면 그 음식이 사는 깊이까지 올라간다)와 요령, 단추.
// React 는 글과 단추를 그리고, 그림과 글의 자리는 motion/sea/seaEngine 이 스크롤에 맞춰 매 프레임 정한다(data-sea 이름으로 잇는다).
// 이 파일은 나눠 받는다(MealStoryPlayer 의 lazy) — 영상 재생기(Remotion)는 쓰지 않는다.
// 바다 안의 글은 읽기 프로그램에 숨긴다(화면 밖의 이름표는 보이지 않는 채로 떠 있다) — 읽을 글은 '글로 보기'.

const sceneOf = <T extends MealStorySceneType['type']>(story: MealStoryType, type: T) =>
  story.scenes.find((s): s is Extract<MealStorySceneType, { type: T }> => s.type === type) ?? null;

/** 바다에 띄우는 '내가 먹은 음식'의 수. */
const EATEN_SHOWN = 3;
/** 수면 가까이(밝은 하늘·물) 놓이는 이름표는 짙은 글씨로. 내 평균은 노란 글씨라 물이 꽤 짙어진 뒤부터 읽힌다. */
const SHORE = 60;
const MINE_SHORE = 420;

/** '2026-12-21' → '12월 21일'. */
const dayText = (date: string): string => `${Number(date.slice(5, 7))}월 ${Number(date.slice(8, 10))}일`;

interface Jump {
  label: string;
  to: SeaTarget;
}

/** 위의 깊이 표시 — 지금 깊이와 기준 대비(글은 엔진이 바꾼다). 누르면 건너뛸 곳이 펼쳐진다: 바다가 길어 다시 볼 때 필요하다. */
const DepthGauge = ({
  buttonRef,
  open,
  onOpen,
  jumps,
  onJump,
}: {
  buttonRef: RefObject<HTMLButtonElement | null>;
  open: boolean;
  onOpen: (open: boolean) => void;
  jumps: readonly Jump[];
  onJump: (to: SeaTarget) => void;
}) => {
  // 키보드로 다른 곳에 초점을 옮기면 닫는다(밖을 누른 것은 화면이 안다 — 사파리는 단추를 눌러도 초점을 주지 않아 여기로 오지 않는다).
  const onBlur = (e: FocusEvent<HTMLDivElement>) => {
    if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) onOpen(false);
  };
  return (
    <div className="msd-gauge-box" onBlur={onBlur}>
      <button
        ref={buttonRef}
        type="button"
        className="msd-gauge"
        data-sea="gauge"
        aria-expanded={open}
        aria-label="깊이 건너뛰기"
        onClick={(e) => {
          // 사파리에서도 초점이 여기 있어야 Esc 가 온다.
          e.currentTarget.focus();
          onOpen(!open);
        }}
      >
        <svg viewBox="0 0 36 36" aria-hidden>
          <circle cx="18" cy="18" r="14.5" />
          <circle cx="18" cy="18" r="14.5" data-sea="gauge-ring" pathLength={100} strokeDasharray="100" strokeDashoffset="100" />
        </svg>
        <span className="msd-gauge-text" aria-hidden>
          <b data-sea="gauge-main">수면</b>
          <i data-sea="gauge-note">아래로 내려가 봐요</i>
        </span>
        <ChevronDown className="msd-gauge-more" aria-hidden />
      </button>
      {open ? (
        <ul className="msd-jumps">
          {jumps.map((j) => (
            <li key={j.label}>
              <button type="button" onClick={() => onJump(j.to)}>
                {j.label}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
};

const Sea = ({ story, dive, index }: { story: MealStoryType; dive: DiveScene; index: number }) => {
  const { leave, label: backLabel } = useLeaveStory();
  const { update } = useStoryParams();
  const { token, stats } = useStoryMyStats();
  const still = useMediaQuery('(prefers-reduced-motion: reduce)', false);
  const engine = useRef<SeaEngine | null>(null);
  const gauge = useRef<HTMLButtonElement | null>(null);
  // 마무리·목록에서 돌아왔으면(로그인·글로 보기) 바닥에서 시작한다.
  const [start] = useState<'surface' | 'floor'>(() => (story.scenes[index]?.type === 'list' || story.scenes[index]?.type === 'outro' ? 'floor' : 'surface'));
  const [jumping, setJumping] = useState(false);
  const [climbed, setClimbed] = useState<number | null>(null);

  const cover = sceneOf(story, 'cover');
  const outro = sceneOf(story, 'outro');
  const tips = story.scenes.filter((s) => s.type === 'list');
  const says = diveSays(dive);
  const { label: limitLabel, figure } = dive.limit;
  const { unit } = figure;
  const limitValue = figure.value ?? 1;
  const amount = (v: number): string => `${formatAmount(v, unit)}${unit}`;

  // 내 하루 평균 — 통계 영양소(최근 2주). 단위가 같을 때만 같은 바다에 띄운다. 직전 2주보다 달라진 정도는 글로 보기에만 있다.
  const statsData = stats.data;
  const mine = useMemo(() => {
    const own = dive.my && token && statsData ? toMotionMine(statsData)[dive.my] : undefined;
    return own && own.unit === unit && own.value > 0 ? own : null;
  }, [dive, token, statsData, unit]);
  const eatenAll = useStoryEaten(dive.my);
  const eaten = useMemo(() => {
    const top = eatenAll.slice(0, EATEN_SHOWN);
    const spots = settleEaten(
      dive.items.map((it) => toDepth(it.figure.value ?? 0, limitValue)),
      top.map((e) => toDepth(e.value, limitValue)),
    );
    return top.flatMap((e, i) => {
      const spot = spots[i];
      return spot ? [{ ...e, spot }] : [];
    });
  }, [eatenAll, dive, limitValue]);
  const pins = eaten.flatMap((e) => (e.spot.kind === 'pin' ? [{ ...e, pin: e.spot }] : []));

  const salt = dive.my === 'sodium' || story.topic?.nutrient === 'sodium';
  const model = useMemo<SeaModel>(
    () => ({
      foods: dive.items.map((it) => ({ depth: toDepth(it.figure.value ?? 0, limitValue), creature: it.creature })),
      zones: dive.zones.map((z) => z.before),
      mine: mine ? toDepth(mine.value, limitValue) : null,
      badges: eaten.flatMap((e) => (e.spot.kind === 'badge' ? [e.spot.food] : [])),
      pins: eaten.flatMap((e) => (e.spot.kind === 'pin' ? [{ depth: e.spot.depth, side: e.spot.side }] : [])),
      salt,
    }),
    [dive, limitValue, mine, eaten, salt],
  );
  // 화면이 붙으면 바다를 띄우고 떨어지면 거둔다(안쪽 요소의 ref). 놓을 것은 바깥 요소의 ref 가 넘긴다 — React 는 안쪽부터 붙이니 바다가 뜬
  // 다음이고, 값(내 평균·먹은 음식)이 늦게 오면 이 함수만 새로 불려 바다는 그대로 돌면서 놓인 것만 바뀐다.
  const attach = useCallback(
    (card: HTMLDivElement | null) => {
      if (!card) return;
      const running = startSea(card, start);
      engine.current = running;
      return () => {
        engine.current = null;
        running.stop();
      };
    },
    [start],
  );
  const feed = useCallback(
    (region: HTMLDivElement | null) => {
      if (region) engine.current?.show({ model, limit: { value: limitValue, unit, label: limitLabel }, still });
    },
    [model, limitValue, unit, limitLabel, still],
  );

  const go = (to: SeaTarget) => {
    setJumping(false);
    setClimbed(null);
    engine.current?.diveTo(to);
  };
  const dismiss = () => {
    setClimbed(null);
    engine.current?.focus();
  };
  /** 바꿔 보기 — 얕은 음식이 사는 깊이까지 올라간다. */
  const climb = (i: number) => {
    const to = dive.items[dive.swaps[i]?.to ?? -1];
    if (!to) return;
    engine.current?.diveTo(toDepth(to.figure.value ?? 0, limitValue));
    setClimbed(i);
  };
  const climbedText = climbed === null || !dive.swaps[climbed] ? null : diveSwapText(dive, dive.swaps[climbed]);

  // 건너뛸 곳 — 얕은 것부터.
  const marks = [
    ...(mine ? [{ label: `내 하루 평균 ${amount(mine.value)}`, to: toDepth(mine.value, limitValue) }] : []),
    ...(eaten[0] ? [{ label: `내가 먹은 ${eaten[0].name}`, to: toDepth(eaten[0].value, limitValue) }] : []),
    { label: `${limitLabel} ${amount(limitValue)}`, to: LIMIT_DEPTH },
  ].sort((a, b) => a.to - b.to);
  const jumps: Jump[] = [{ label: '수면으로', to: 'surface' }, ...marks, { label: '바닥으로', to: 'floor' }];

  // Esc — 건너뛸 곳이 펼쳐져 있으면 그것만 닫고(초점은 깊이 표시로), 아니면 이야기를 떠난다.
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'Escape') return;
    if (!jumping) return leave();
    setJumping(false);
    gauge.current?.focus();
  };
  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (jumping && !(e.target instanceof Element && e.target.closest('.msd-gauge-box'))) setJumping(false);
  };

  return (
    <div ref={feed} className="msp msd" role="region" aria-roledescription="스토리" aria-label={story.title} onKeyDown={onKeyDown} onPointerDown={onPointerDown}>
      <div ref={attach} className="msp-card">
        <div className="msd-top">
          <button type="button" className="msp-back" onClick={leave}>
            <ArrowLeft className="size-5" aria-hidden />
            {backLabel}
          </button>
          {story.status === 'draft' ? <span className="msp-draft">초안</span> : null}
          <DepthGauge buttonRef={gauge} open={jumping} onOpen={setJumping} jumps={jumps} onJump={go} />
          <button type="button" className="msm-view" onClick={() => update({ index: 0, view: 'text' })}>
            <AlignLeft className="size-4" aria-hidden />
            글로 보기
          </button>
        </div>
        <p className="sr-only">스크롤해 내려가며 보는 화면이에요. 음식마다의 값을 읽으려면 ‘글로 보기’를 눌러 주세요.</p>
        <div ref={focusOnMount} className="msd-scroll" data-sea="scroller" tabIndex={0} role="group" aria-label="아래로 스크롤해 내려가요">
          <div className="msd-body" data-sea="body">
            <div className="msd-stage" data-sea="stage">
              <canvas data-sea="water" aria-hidden />
              <canvas data-sea="life" aria-hidden />
              <div className="msd-words" aria-hidden>
                <div className="msd-title" data-sea="title">
                  {cover?.kicker ? <small>{cover.kicker}</small> : null}
                  <h1>{cover?.title ?? story.title}</h1>
                  {cover?.subtitle ? <p>{cover.subtitle}</p> : null}
                  <ChevronDown className="msd-down" />
                </div>
                {dive.items.map((it, i) => {
                  const badge = eaten.find((e) => e.spot.kind === 'badge' && e.spot.food === i);
                  const share = shareText(limitLabel, it.percent);
                  return (
                    <div key={i} data-sea="food" className={cn('msd-food', it.over && 'is-over', toDepth(it.figure.value ?? 0, limitValue) < SHORE && 'is-shore')}>
                      <b>{it.label}</b>
                      <strong>
                        {formatAmount(it.figure.value ?? 0, unit)}
                        <i>{unit}</i>
                      </strong>
                      {it.sub ? <span>{it.sub}</span> : null}
                      {share ? <span>{share}</span> : null}
                      {badge ? <em>{dayText(badge.date)}에 먹었어요</em> : null}
                    </div>
                  );
                })}
                {dive.zones.map((z, i) => (
                  <div key={i} data-sea="zone" className="msd-zone">
                    <b>{z.label}</b>
                    {z.text ? <span>{z.text}</span> : null}
                  </div>
                ))}
                <div data-sea="limit" className="msd-zone msd-limit">
                  <em>{limitLabel}</em>
                  <b>{amount(limitValue)}</b>
                  <span>{says.limit}</span>
                </div>
                {mine ? (
                  <div data-sea="mine" className={cn('msd-mine', toDepth(mine.value, limitValue) < MINE_SHORE && 'is-shore')}>
                    <b>내 하루 평균</b>
                    <strong>{amount(mine.value)}</strong>
                    {mine.percent !== null ? (
                      <span>
                        {ownStandardText(mine.percent, mine.standard, mine.standard === null ? null : amount(mine.standard), [limitValue])}
                        {mine.statusLabel ? ` · ${mine.statusLabel}` : ''}
                      </span>
                    ) : null}
                  </div>
                ) : null}
                {pins.map((e) => (
                  <div key={e.name} data-sea="pin" className={cn('msd-pin', e.pin.side < 0 ? 'is-left' : 'is-right')}>
                    <i>내가 먹은</i>
                    <b>{e.name}</b>
                    <span>{amount(e.value)}</span>
                  </div>
                ))}
                <div data-sea="floor-text" className="msd-zone">
                  <b>바닥에 닿았어요</b>
                  {says.census ? <span>{says.census}</span> : null}
                </div>
              </div>
              {climbedText ? (
                <div className="msd-climbed" role="status">
                  <p>
                    <b>{climbedText.title}</b>
                    {climbedText.gain}
                  </p>
                  <button type="button" onClick={() => go('floor')}>
                    바닥으로
                  </button>
                  <button type="button" className="msd-climbed-x" onClick={dismiss} aria-label="닫기">
                    <X className="size-4" aria-hidden />
                  </button>
                </div>
              ) : null}
            </div>
          </div>
          <section className="msd-floor" aria-label="바닥에서">
            {dive.swaps.length > 0 ? (
              <div className="msd-block">
                <h2>더 얕은 곳으로 올라가 볼까요</h2>
                <p>누르면 그 음식이 사는 깊이까지 올라가요</p>
                <ul className="msd-swaps">
                  {dive.swaps.map((swap, i) => {
                    const text = diveSwapText(dive, swap);
                    return (
                      <li key={i}>
                        <button type="button" onClick={() => climb(i)}>
                          <span>
                            {text.title}
                            <b>{text.gain}</b>
                          </span>
                          <ArrowUp className="size-5" aria-hidden />
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ) : null}
            {tips.map((list, k) =>
              list.type === 'list' ? (
                <div key={k} className="msd-block">
                  <h2>{list.title}</h2>
                  <ol className="msd-tips">
                    {list.items.map((it, i) => (
                      <li key={i}>
                        <b>{it.title}</b>
                        {it.text ? <span>{it.text}</span> : null}
                      </li>
                    ))}
                  </ol>
                  {list.note ? <p>{list.note}</p> : null}
                </div>
              ) : null,
            )}
            {outro ? (
              <div className="msd-block msd-outro">
                <h2>{outro.title}</h2>
                {outro.text ? <p>{outro.text}</p> : null}
                <div className="msd-actions">
                  {outro.actions.includes('log') ? <LogMealButton returnTo={`${MEAL_STORY_PATH.story(story.slug)}?s=${story.scenes.length}`} /> : null}
                  {outro.actions.includes('stats') && token ? (
                    <Link to={MEAL_PATH.stats} className="mss-btn" onClick={() => update({ index: story.scenes.length - 1 })}>
                      통계에서 보기
                    </Link>
                  ) : null}
                  {outro.actions.includes('share') ? <ShareStoryButton story={story} /> : null}
                </div>
              </div>
            ) : null}
            <div className="msd-block msd-foot">
              {dive.note ? <p>{dive.note}</p> : null}
              <details>
                <summary>출처{story.reviewedAt ? ` · 검수 ${story.reviewedAt}` : ' · 검수 전 초안'}</summary>
                <ul>
                  {story.sources.map((s) => (
                    <li key={s.id}>{s.label}</li>
                  ))}
                </ul>
              </details>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
};

/** 바다 이야기 한 편 — 깊이 내려가기 장면이 있는 편만(부르는 쪽이 고른다). */
const MealStorySea = ({ story, index }: { story: MealStoryType; index: number }) => {
  const dive = sceneOf(story, 'dive');
  return dive ? <Sea story={story} dive={dive} index={index} /> : null;
};

export default MealStorySea;
