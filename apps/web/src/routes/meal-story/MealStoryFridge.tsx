import { useRef, useState, type KeyboardEvent } from 'react';
import { Link } from 'react-router-dom';
import { AlignLeft, ArrowLeft, ArrowLeftRight, Check, RotateCcw } from 'lucide-react';
import type { MealStorySceneType, MealStoryType } from '@repo/api-contract';
import { useAuthStore } from '@repo/shared';
import { cn } from '~/lib/utils';
import { MEAL_PATH, MEAL_STORY_PATH } from '../meal/mealPaths';
import { LogMealButton, RecordRecipeButton, ShareStoryButton } from './mealStoryActions';
import { focusOnMount, useLeaveStory, useStoryParams } from './mealStoryNav';
import { MealStorySceneView } from './MealStoryScenes';
import './mealStoryFridge.css';
import { FridgeArt } from './motion/fridge/FridgeArt';
import {
  SWAP_KEYS,
  SWAP_LABEL,
  SWAP_UNIT,
  baseKey,
  chosenOption,
  courseFor,
  keyWith,
  pickAt,
  swapDiff,
  swapDiffText,
  swapSays,
  swapTone,
  validKey,
  type SwapScene,
} from './motion/fridge/fridgeLayout';

// 냉장고로 보기(2026-12-25) — 영상을 재생하지 않고 장면을 차례로 내려 읽는 화면. 가운데에 문 열린 냉장고가 놓이고, 집에 없는 재료를
// 누르면 대신 넣을 것을 골라 아래 한 그릇 값(열량·단백질·나트륨)이 바로 바뀐다. 고른 조합은 주소(?k=)에 남아 로그인하고 돌아와도
// 그대로이고, [고른 대로 기록]이 그 조합의 값·이름으로 기록한다. 다른 장면(막대·줄 세우기·레시피)은 글로 보기의 장면을 카드로 놓는다.
// 이 파일은 나눠 받는다(MealStoryPlayer 의 lazy) — 영상 재생기(Remotion)는 쓰지 않는다. 값은 모두 서버가 낸 것(swap 장면의 combos).

type OutroScene = Extract<MealStorySceneType, { type: 'outro' }>;
type CoverScene = Extract<MealStorySceneType, { type: 'cover' }>;
type ShelfEntry = SwapScene['shelves'][number]['items'][number];

const num = (v: number): string => v.toLocaleString('ko-KR');

/** 냉장고 칸의 재료 하나 — 바꿀 수 있는 재료는 단추(누르면 고르는 창), 아니면 그림과 이름만. */
const ShelfItem = ({
  entry,
  scene,
  swapKey,
  onOpen,
  door = false,
}: {
  entry: ShelfEntry;
  scene: SwapScene;
  swapKey: string;
  onOpen: (slot: number, el: HTMLElement) => void;
  door?: boolean;
}) => {
  const slot = entry.slot;
  const pick = slot === null ? 0 : pickAt(swapKey, slot);
  const chosen = slot === null ? null : chosenOption(scene, swapKey, slot);
  const changed = pick > 0;
  const label = chosen?.label ?? entry.label;
  const amount = chosen?.amount ?? entry.amount;
  const item = chosen?.item ?? entry.item;
  const body = (
    <>
      <span key={pick} className={cn('msf-item-art', changed && 'is-pop')}>
        <FridgeArt item={item} label={label} size={door ? 48 : 60} />
      </span>
      <span className="msf-item-name">{label}</span>
      {amount && !door ? <span className="msf-item-amount">{amount}</span> : null}
      {changed ? <span className="msf-item-was">{entry.label} 대신</span> : null}
    </>
  );
  if (slot === null) return <div className={cn('msf-item', door && 'is-door')}>{body}</div>;
  return (
    <button
      type="button"
      className={cn('msf-item is-swap', door && 'is-door', changed && 'is-changed')}
      onClick={(e) => onOpen(slot, e.currentTarget)}
      aria-haspopup="dialog"
      aria-label={`${label}${amount ? ` ${amount}` : ''}${changed ? `, ${entry.label} 대신` : ''} — 눌러서 바꾸기`}
    >
      <span className="msf-item-tap" aria-hidden>
        {changed ? <RotateCcw /> : <ArrowLeftRight />}
      </span>
      {body}
    </button>
  );
};

/** 대신 넣을 것 고르기 — 지금 고른 조합에서 이것으로 바꾸면 한 그릇이 얼마나 달라지는지(두 조합의 값의 차). */
const SwapSheet = ({
  scene,
  swapKey,
  slot,
  onPick,
  onClose,
}: {
  scene: SwapScene;
  swapKey: string;
  slot: number;
  onPick: (key: string) => void;
  onClose: () => void;
}) => {
  const s = scene.slots[slot]!;
  const now = scene.combos[swapKey];
  const current = pickAt(swapKey, slot);
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'Escape') return;
    e.stopPropagation();
    onClose();
  };
  return (
    <div className="msf-sheet-box">
      <div className="msf-scrim" onClick={onClose} aria-hidden />
      <div className="msf-sheet" role="dialog" aria-modal="true" aria-labelledby="msf-sheet-title" onKeyDown={onKeyDown}>
        <div className="msf-grip" aria-hidden />
        <h2 id="msf-sheet-title">{s.missing}</h2>
        <p className="msf-sheet-sub">고르면 한 그릇이 이만큼 달라져요</p>
        <div className="msf-opts">
          {s.options.map((o, k) => {
            const next = scene.combos[keyWith(swapKey, slot, k)];
            const on = k === current;
            return (
              <button
                key={k}
                ref={on ? focusOnMount : undefined}
                type="button"
                className={cn('msf-opt', on && 'is-on')}
                aria-pressed={on}
                onClick={() => onPick(keyWith(swapKey, slot, k))}
              >
                <FridgeArt item={o.item} label={o.label} size={46} />
                <span className="msf-opt-text">
                  <span className="msf-opt-name">
                    {o.label}
                    {o.amount ? <small>{o.amount}</small> : null}
                    {k === 0 ? <em>레시피 재료</em> : null}
                  </span>
                  <span className="msf-opt-diff">
                    {on || !now || !next ? (
                      <span data-tone="same">지금 고른 것</span>
                    ) : (
                      SWAP_KEYS.map((key) => {
                        const d = swapDiff(now, next, key);
                        return (
                          <span key={key} data-tone={swapTone(key, d)}>
                            {swapDiffText(key, d)}
                          </span>
                        );
                      })
                    )}
                  </span>
                </span>
                <span className="msf-opt-check" aria-hidden>
                  {on ? <Check /> : null}
                </span>
              </button>
            );
          })}
        </div>
        <button type="button" className="msf-sheet-close" onClick={onClose}>
          닫기
        </button>
      </div>
    </div>
  );
};

/** 한 그릇 — 고른 조합의 열량·단백질·나트륨과 레시피 그대로와의 차이, 한 줄 말. 냉장고 장면 안에서 아래에 붙어 따라온다. */
const SwapResult = ({ scene, swapKey }: { scene: SwapScene; swapKey: string }) => {
  const base = scene.combos[baseKey(scene)];
  const now = scene.combos[swapKey];
  if (!base || !now) return null;
  const says = swapSays(scene, swapKey);
  return (
    <div className="msf-result">
      <div className="msf-tiles">
        {SWAP_KEYS.map((key) => {
          const v = now[key];
          const d = swapDiff(base, now, key);
          const wide = key === 'kcal';
          return (
            <div key={key} className={cn('msf-tile', wide && 'is-kcal', key === 'sodiumMg' && says.warn && 'is-hot')}>
              <b>{wide ? '한 그릇 열량' : SWAP_LABEL[key]}</b>
              <strong>
                {v === null ? '?' : num(v)}
                <i>{SWAP_UNIT[key]}</i>
              </strong>
              <em data-tone={swapTone(key, d)}>
                {d === null ? '' : d === 0 ? '레시피 그대로' : `${wide ? '레시피보다 ' : ''}${d > 0 ? '+' : '−'}${num(Math.abs(d))}${SWAP_UNIT[key]}`}
              </em>
            </div>
          );
        })}
      </div>
      <p className="msf-says" aria-live="polite">
        {says.text}
        {says.warn ? <span className="msf-warn"> {says.warn}</span> : null}
      </p>
    </div>
  );
};

const FridgeSwap = ({ scene, swapKey, onPick }: { scene: SwapScene; swapKey: string; onPick: (key: string) => void }) => {
  const [open, setOpen] = useState<number | null>(null);
  const trigger = useRef<HTMLElement | null>(null);
  const base = baseKey(scene);
  const course = courseFor(scene, swapKey);
  const hasBaseCourse = scene.courses.some((c) => c.pick === base);
  const courses = hasBaseCourse ? scene.courses : [{ name: '레시피 그대로', say: null, pick: base }, ...scene.courses];
  const openSlot = (slot: number, el: HTMLElement) => {
    trigger.current = el;
    setOpen(slot);
  };
  const close = () => {
    setOpen(null);
    trigger.current?.focus();
  };
  const pick = (key: string) => {
    setOpen(null);
    onPick(key);
    trigger.current?.focus();
  };
  const inside = scene.shelves.filter((sh) => sh.shelf !== 'door');
  const door = scene.shelves.filter((sh) => sh.shelf === 'door').flatMap((sh) => sh.items);
  const item = (entry: ShelfEntry, k: number, isDoor = false) => (
    <ShelfItem key={k} entry={entry} scene={scene} swapKey={swapKey} onOpen={openSlot} door={isDoor} />
  );
  return (
    <section className="msf-swap" aria-labelledby="msf-swap-title">
      <h2 id="msf-swap-title" className="msf-swap-title">
        {scene.title}
      </h2>
      {scene.basis ? <p className="msf-swap-basis">{scene.basis}</p> : null}
      <div className="msf-courses" role="group" aria-label="조합 고르기">
        {courses.map((c) => (
          <button key={c.pick} type="button" aria-pressed={c.pick === swapKey} onClick={() => onPick(c.pick)}>
            {c.name}
          </button>
        ))}
      </div>
      <p className="msf-course-say">{course?.say ?? (swapKey === base ? '바꿀 수 있는 재료에는 ⇄ 표시가 있어요' : '내가 고른 조합')}</p>
      <div className="msf-fridge">
        <div className="msf-inside">
          {inside.map((sh, k) =>
            sh.shelf === 'drawer' ? (
              <div key={k} className="msf-drawer">
                <span className="msf-drawer-label" aria-hidden>
                  채소칸
                </span>
                {sh.items.map((it, j) => item(it, j))}
              </div>
            ) : (
              <div key={k} className="msf-shelf">
                {sh.items.map((it, j) => item(it, j))}
              </div>
            ),
          )}
        </div>
        {door.length > 0 ? (
          <div className="msf-door">
            {door.map((it, k) => (
              <div key={k} className="msf-dshelf">
                {item(it, k, true)}
              </div>
            ))}
          </div>
        ) : null}
      </div>
      {scene.note ? <p className="msf-swap-note">{scene.note}</p> : null}
      <SwapResult scene={scene} swapKey={swapKey} />
      {open !== null ? <SwapSheet scene={scene} swapKey={swapKey} slot={open} onPick={pick} onClose={close} /> : null}
    </section>
  );
};

const FridgeCover = ({ scene, swap }: { scene: CoverScene; swap: SwapScene | null }) => {
  // 표지의 그림 — 냉장고 문에 붙은 자석처럼, 바꿀 수 있는 재료를 앞에서부터 넷.
  const magnets = (swap?.shelves.flatMap((sh) => sh.items) ?? []).filter((it) => it.slot !== null).slice(0, 4);
  return (
    <header className="msf-hero">
      {scene.image ? <img className="msf-hero-photo" src={scene.image} alt="" /> : null}
      <span className="msf-kick">{scene.kicker}</span>
      <h1>{scene.title}</h1>
      {scene.subtitle ? <p>{scene.subtitle}</p> : null}
      {magnets.length > 0 && !scene.image ? (
        <div className="msf-magnets" aria-hidden>
          {magnets.map((m, k) => (
            <span key={k} style={{ rotate: `${[-6, 4, -3, 7][k] ?? 0}deg` }}>
              <FridgeArt item={m.item} label={m.label} size={52} />
            </span>
          ))}
        </div>
      ) : null}
    </header>
  );
};

const FridgeOutro = ({
  scene,
  story,
  swap,
  swapKey,
  returnTo,
}: {
  scene: OutroScene;
  story: MealStoryType;
  swap: SwapScene | null;
  swapKey: string;
  returnTo: string;
}) => {
  const token = useAuthStore((s) => s.token);
  const swapped = !!swap && swapKey !== baseKey(swap);
  const combo = swap?.combos[swapKey];
  return (
    <section className="msf-card msf-outro" aria-label="마무리">
      <h2>{scene.title}</h2>
      {scene.text ? <p className="msf-outro-text">{scene.text}</p> : null}
      {swapped && combo ? (
        <p className="msf-chosen">
          고른 조합 <b>{combo.name}</b>
          {combo.kcal !== null ? ` · ${num(combo.kcal)}kcal` : ''}
        </p>
      ) : null}
      <div className="mss-actions">
        {scene.actions.includes('log') ? <LogMealButton returnTo={returnTo} /> : null}
        {scene.actions.includes('record') ? <RecordRecipeButton story={story} swap={swapped ? swapKey : undefined} returnTo={returnTo} /> : null}
        {scene.actions.includes('recipe') && story.recipe ? (
          <Link to={MEAL_STORY_PATH.recipe(story.slug)} className="mss-btn">
            레시피 전체 보기
          </Link>
        ) : null}
        {scene.actions.includes('stats') && token ? (
          <Link to={MEAL_PATH.stats} className="mss-btn">
            통계에서 보기
          </Link>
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
    </section>
  );
};

/** 냉장고 이야기 한 편 — 바꿔 보기 장면이 있는 편만(부르는 쪽이 고른다). index 가 있으면(돌아왔으면) 그 장면부터 보인다. */
const MealStoryFridge = ({ story, index }: { story: MealStoryType; index: number }) => {
  const { leave, label: backLabel } = useLeaveStory();
  const { params, update } = useStoryParams();
  const swap = (story.scenes.find((s) => s.type === 'swap') as SwapScene | undefined) ?? null;
  const swapKey = swap ? validKey(swap, params.get('k')) : '';
  const swapAt = story.scenes.findIndex((s) => s.type === 'swap');
  // 로그인하고 돌아올 곳 — 냉장고 장면(고른 조합은 주소의 ?k= 가 지킨다).
  const returnTo = `${MEAL_STORY_PATH.story(story.slug)}?s=${swapAt + 1}${swap && swapKey !== baseKey(swap) ? `&k=${swapKey}` : ''}`;
  // 돌아온 장면이 있으면 그 자리로(처음 붙을 때 한 번).
  const scrollTo = (el: HTMLElement | null) => el?.scrollIntoView?.({ block: 'start' });
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Escape') leave();
  };
  return (
    <div className="msp msf" role="region" aria-roledescription="스토리" aria-label={story.title} onKeyDown={onKeyDown}>
      <div className="msp-card">
        <div className="msf-top">
          <button type="button" className="msp-back" onClick={leave}>
            <ArrowLeft className="size-5" aria-hidden />
            {backLabel}
          </button>
          {story.status === 'draft' ? <span className="msp-draft">초안</span> : null}
          <button type="button" className="msm-view" onClick={() => update({ index: 0, view: 'text' })}>
            <AlignLeft className="size-4" aria-hidden />
            글로 보기
          </button>
        </div>
        <div ref={focusOnMount} className="msf-scroll" tabIndex={-1}>
          <div className="msf-page">
            {story.scenes.map((scene, i) => {
              const ref = i === index && i > 0 ? scrollTo : undefined;
              if (scene.type === 'cover') return <FridgeCover key={i} scene={scene} swap={swap} />;
              if (scene.type === 'swap') {
                return (
                  <div key={i} ref={ref}>
                    <FridgeSwap scene={scene} swapKey={swapKey} onPick={(k) => update({ swap: k })} />
                  </div>
                );
              }
              if (scene.type === 'outro') {
                return (
                  <div key={i} ref={ref}>
                    <FridgeOutro scene={scene} story={story} swap={swap} swapKey={swapKey} returnTo={returnTo} />
                  </div>
                );
              }
              return (
                <section key={i} ref={ref} className="msf-card" aria-label={`${i + 1}번째 장면`}>
                  <MealStorySceneView scene={scene} story={story} />
                </section>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};

export default MealStoryFridge;
