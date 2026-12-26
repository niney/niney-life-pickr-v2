import { useEffect, useRef, useState } from 'react';
import { AlignLeft, ArrowLeft, ArrowRight, ChevronDown, NotebookPen } from 'lucide-react';
import { toast } from 'sonner';
import type { MealStoryScaleFoodType as Food, MealStoryType } from '@repo/api-contract';
import {
  isLpEmbedded,
  mealStoryQuickItem,
  postLpEmbedMessage,
  readLpEmbedInit,
  useAuthStore,
  useFrequentMealItems,
  useMealStoryFood,
} from '@repo/shared';
import { useMediaQuery } from '~/lib/useMediaQuery';
import { useNavigateMealEntry } from '../meal/mealEntryStart';
import { MealStorySceneView } from './MealStoryScenes';
import { focusOnMount, useGoLogin, useLeaveStory, useStoryParams } from './mealStoryNav';
import { ScaleArt, ScaleFoodArt } from './motion/scale/ScaleArt';
import { isLevel, nextWeighing, readWeighing, scaleAngle, type BalanceScene, type Weighing } from './motion/scale/scaleLayout';
import './mealStoryScale.css';

// 기울기가 달라져도 두 접시는 수평으로 잡는다. 손으로 빠르게 옮기면 직전 속도에서 이어서 흔들린다.
const useBeam = (goal: number) => {
  const reduced = useMediaQuery('(prefers-reduced-motion: reduce)', false);
  const [angle, setAngle] = useState(goal);
  const motion = useRef({ angle: goal, velocity: 0 });
  useEffect(() => {
    const state = motion.current;
    let frame = 0;
    let previous = performance.now();
    const tick = (now: number) => {
      const dt = Math.max(0, Math.min(0.032, (now - previous) / 1000));
      previous = now;
      state.velocity += (200 * (goal - state.angle) - 17 * state.velocity) * dt;
      state.angle += state.velocity * dt;
      if (reduced || (Math.abs(state.angle - goal) < 0.012 && Math.abs(state.velocity) < 0.11)) {
        state.angle = goal;
        state.velocity = 0;
      } else frame = requestAnimationFrame(tick);
      setAngle(state.angle);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [goal, reduced]);
  return reduced ? goal : angle;
};

const Beam = ({ left, right, goal, level }: { left: Food; right: Weighing; goal: number; level: boolean }) => (
  <ScaleArt left={{ food: left, grams: left.matchG }} right={right} angle={useBeam(goal)} balanced={level} />
);

const FoodChoice = ({ food, selected, pick }: { food: Food; selected: boolean; pick: () => void }) => (
  <button type="button" aria-pressed={selected} onClick={pick} aria-label={food.label}>
    <svg aria-hidden="true" viewBox="-74 -74 148 94">
      <ScaleFoodArt icon={food.icon} grams={food.matchG} />
    </svg>
    {food.short}
  </button>
);

// 최근 90일에 같은 이름으로 2번 이상 적은 것만. 다른 조리법이나 유사한 이름에서 섭취량을 가져오지 않는다.
const FrequentPicks = ({ options, pick }: { options: Food[]; pick: (f: Food) => void }) => {
  const token = useAuthStore((s) => s.token);
  const { data } = useFrequentMealItems(null, !!token);
  if (!token || !data) return null;
  const frequent = options.filter((f) =>
    data.items.some(
      (it) => it.from === 'history' && it.count >= 2 && [f.label, f.short, `${f.label} ${f.servingG}g`].includes(it.name),
    ),
  );
  if (!frequent.length) return null;
  return (
    <div className="pb-frequent">
      자주 기록한 음식
      {frequent.map((f) => (
        <button key={f.id} type="button" onClick={() => pick(f)}>
          {f.short} 올리기
        </button>
      ))}
    </div>
  );
};

const Readout = ({ food, grams, energy }: { food: Food; grams: number; energy: boolean }) => {
  const [protein, kcal] = food.values[grams]!;
  return (
    <div className="pb-place">
      <span>
        {food.label} {grams}g
      </span>
      <b>
        {energy ? kcal : protein.toFixed(1)}
        <small>{energy ? 'kcal' : 'g'}</small>
      </b>
    </div>
  );
};

const ComparisonRow = ({
  label,
  a,
  b,
  unit,
  active,
}: {
  label: string;
  a: number;
  b: number;
  unit: 'g' | 'kcal';
  active: boolean;
}) => (
  <tr data-active={active}>
    <th>{label}</th>
    {[a, b].map((value, i) => (
      <td key={i}>
        {unit === 'g' ? value.toFixed(1) : value}
        {unit}
        <span className="pb-track" aria-hidden>
          <i style={{ width: `${(value * 100) / Math.max(a, b, 1)}%` }} />
        </span>
      </td>
    ))}
  </tr>
);

const Shop = ({
  title,
  scene,
  reference,
  state,
  set,
  onDrag,
}: {
  title: string;
  scene: BalanceScene;
  reference: Food;
  state: Weighing;
  set: (next: Weighing) => void;
  onDrag: (next: Weighing) => void;
}) => {
  const { options } = scene;
  const { food, grams, mode } = state;
  const primary = options[0]!;
  const compare = mode !== 'weigh';
  const energy = mode === 'energy';
  const left = compare ? primary : reference;
  const [p1, k1] = left.values[left.matchG]!;
  const [p2, k2] = food.values[grams]!;
  const level = energy ? k1 === k2 : isLevel(food, grams);
  const goal = scaleAngle(energy ? k1 : p1, energy ? k2 : p2, level);
  const limit = food.values.length - 1;
  // 손을 떼는 순간에만 주소를 쓴다. 눈금마다 replaceState를 부르면 긴 드래그에서 브라우저 한도를 넘긴다.
  const dragging = useRef(false);
  const change = (n: number) => set({ ...state, grams: n });
  const pick = (f: Food) => set({ food: f, mode: 'weigh', grams: Math.min(grams, f.values.length - 1) });
  const next = nextWeighing(options, state);
  const heading = compare
    ? energy && !level
      ? '단백질 양은 비슷해도 열량은 달라요'
      : '두 음식 모두 달걀 한 알과 비슷해요'
    : !level
      ? `${food.short} 몇 g이면 달걀 한 알과 비슷할까요?`
      : food === primary
        ? '달걀 한 알과 단백질 양이 비슷해요'
        : `${food.short}도 비슷해요. 열량은 어떨까요?`;
  const action = compare
    ? energy
      ? '단백질로 다시 재기'
      : '열량으로 다시 재기'
    : !level
      ? '단백질 양 맞추기'
      : food === primary
        ? `같은 양의 ${next.food.short} 올리기`
        : `${primary.short}과 열량 비교하기`;
  const answer = level
    ? '거의 같아요'
    : energy
      ? `${Math.abs(k2 - k1)}kcal 차이`
      : grams < food.matchG
        ? '더 담아요'
        : '덜어내요';
  const primaryButton = useRef<HTMLButtonElement>(null);

  return (
    <section className="pb-shop" aria-label={title}>
      <div className="pb-awning" aria-hidden>
        {Array.from({ length: 15 }, (_, i) => (
          <span key={i} />
        ))}
      </div>
      <div className="pb-scene">
        <h1>
          <svg className="pb-ornament" viewBox="0 0 36 25" aria-hidden>
            <path
              id="pb-orn"
              d="M3 15L22 14M10 5L23 9M15 23L25 19"
              stroke="currentColor"
              strokeLinecap="round"
              strokeWidth="3.5"
            />
          </svg>
          {title}
          <svg className="pb-ornament" viewBox="0 0 36 25" aria-hidden>
            <use href="#pb-orn" />
          </svg>
        </h1>
        <p className="pb-ask">{heading}</p>
        <Beam left={left} right={state} goal={goal} level={level} />
      </div>
      <div className="pb-read" aria-live="polite" aria-atomic="true">
        <Readout food={left} grams={left.matchG} energy={energy} />
        <div className="pb-reading">
          <strong>{energy ? '열량' : '단백질'}</strong>
          <span>{answer}</span>
        </div>
        <Readout food={food} grams={grams} energy={energy} />
      </div>
      <div className="pb-tools">
        {compare ? (
          <table className="pb-ticket">
            <thead>
              <tr>
                <th>비교한 분량</th>
                <th>
                  {left.short} {left.matchG}g
                </th>
                <th>
                  {food.short} {grams}g
                </th>
              </tr>
            </thead>
            <tbody>
              <ComparisonRow label="단백질" unit="g" a={p1} b={p2} active={!energy} />
              <ComparisonRow label="열량" unit="kcal" a={k1} b={k2} active={energy} />
            </tbody>
          </table>
        ) : (
          <>
            <div className="pb-options" role="group" aria-label="오른쪽 접시에 올릴 음식">
              {options.map((it) => (
                <FoodChoice key={it.id} food={it} selected={food === it} pick={() => pick(it)} />
              ))}
            </div>
            <div className="pb-qty">
              <label htmlFor="pb-mass">
                담은 양<output>{grams}g</output>
              </label>
              <button type="button" aria-label="1그램 덜기" onClick={() => change(grams - 1)} disabled={grams === 0}>
                −
              </button>
              <input
                id="pb-mass"
                aria-label={food.label + ' 담은 양'}
                type="range"
                min={0}
                max={limit}
                value={grams}
                aria-valuetext={grams + '그램'}
                onPointerDown={(e) => {
                  e.currentTarget.setPointerCapture(e.pointerId);
                  dragging.current = true;
                }}
                onLostPointerCapture={(e) => {
                  dragging.current = false;
                  change(e.currentTarget.valueAsNumber);
                }}
                onChange={(e) => (dragging.current ? onDrag : set)({ ...state, grams: e.target.valueAsNumber })}
              />
              <button type="button" aria-label="1그램 더하기" onClick={() => change(grams + 1)} disabled={grams === limit}>
                +
              </button>
            </div>
          </>
        )}
        <div className="pb-act">
          <button ref={primaryButton} type="button" className="pb-auto" onClick={() => set(next)}>
            {action}
            <ArrowRight size={18} aria-hidden />
          </button>
          {compare && (
            <button
              type="button"
              className="pb-switch"
              onClick={() => {
                set({ ...state, mode: 'weigh' });
                primaryButton.current?.focus({ preventScroll: true });
              }}
            >
              달걀로 돌아가기
            </button>
          )}
        </div>
        <p className="pb-caption">{food.detail ?? `${scene.basis} ${reference.matchG}g 기준`} · 비교용 분량</p>
        <FrequentPicks options={options} pick={pick} />
      </div>
    </section>
  );
};

const RecordAmount = ({ story, options, selected }: { story: MealStoryType; options: Food[]; selected: Weighing }) => {
  const [choice, setChoice] = useState<{ food: Food; amount: string } | null>(null);
  const food = choice?.food ?? selected.food;
  const amount = choice?.amount ?? String(selected.grams);
  const grams = Number(amount);
  const min = Math.ceil(food.servingG / 4);
  const max = food.servingG * 10;
  const valid = Number.isInteger(grams) && grams >= min && grams <= max;
  const record = useMealStoryFood();
  const token = useAuthStore((s) => s.token);
  const start = useNavigateMealEntry();
  const login = useGoLogin();
  // 이전 앱은 g을 버리고 늘 1인분을 넣는다. 그 앱에서는 마무리의 일반 기록 입구만 쓴다.
  if (isLpEmbedded() && !readLpEmbedInit()?.mealStoryGrams) return null;
  const submit = () => {
    if (!valid || record.isPending) return;
    if (!token) return login();
    record.mutate(
      { slug: story.slug, balance: food.id },
      {
        onSuccess: (result) => {
          if (result.servingG !== food.servingG) {
            toast.error('기준 분량이 바뀌었어요. 새로고침하고 다시 확인해 주세요.');
            return;
          }
          const target = { slug: story.slug, grams, food: result };
          if (postLpEmbedMessage({ type: 'meal-record', story: target })) return;
          start({ quick: mealStoryQuickItem(result, grams) });
        },
        onError: () => toast.error('기록을 준비하지 못했어요. 잠시 뒤 다시 해 주세요.'),
      },
    );
  };
  return (
    <details
      className="pb-card pb-record"
      onToggle={(e) => {
        // 창을 연 동안에는 직접 적은 분량을 지키고, 다시 열면 그때 저울에 올린 음식을 쓴다.
        if (!e.currentTarget.open) setChoice(null);
      }}
    >
      <summary>
        <NotebookPen size={19} aria-hidden />
        저울에서 고른 음식 기록하기
        <ChevronDown size={18} aria-hidden />
      </summary>
      <p>실제로 먹은 분량을 확인하세요. 새 기록에서 한 번 더 확인하고 저장할 수 있어요.</p>
      {token ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <div>
            <select
              aria-label="먹은 음식"
              value={food.id}
              disabled={record.isPending}
              onChange={(e) => {
                const f = options.find((it) => it.id === e.target.value)!;
                setChoice({ food: f, amount: String(f === selected.food ? selected.grams : f.matchG) });
              }}
            >
              {options.map((f) => (
                <option value={f.id} key={f.id}>
                  {f.label}
                </option>
              ))}
            </select>
            <input
              aria-label="실제로 먹은 양"
              type="number"
              min={min}
              max={max}
              step={1}
              required
              value={amount}
              inputMode="numeric"
              disabled={record.isPending}
              onChange={(e) => setChoice({ food, amount: e.target.value })}
            />
            g
          </div>
          <p>
            {valid
              ? `기록 기준 1인분 ${food.servingG}g · ${grams / food.servingG}인분`
              : `${min}~${max}g 사이의 정수로 입력해 주세요.`}
          </p>
          <button type="submit" disabled={!valid || record.isPending}>
            {record.isPending ? '준비 중…' : '새 기록에 넣기'}
          </button>
        </form>
      ) : (
        <button type="button" onClick={login}>
          로그인하고 분량 확인하기
        </button>
      )}
    </details>
  );
};

const ScalePage = ({
  story,
  scene,
  reference,
  index,
}: {
  story: MealStoryType;
  scene: BalanceScene;
  reference: Food;
  index: number;
}) => {
  const { params, update } = useStoryParams();
  // 주소 전환을 기다리면 빠르게 연달아 누를 때 한 박자 전의 분량이 보인다.
  const [selection, setSelection] = useState(params.get('weigh'));
  const state = readWeighing(scene.options, selection);
  const { leave, label } = useLeaveStory();
  const top = useRef<HTMLDivElement>(null);
  const target = useRef<HTMLElement>(null);
  useEffect(() => {
    target.current?.scrollIntoView?.({ block: 'start' });
  }, [index]);
  const set = (next: Weighing, dragging = false) => {
    const balance = `${next.food.id}.${next.grams}.${next.mode}`;
    setSelection(balance);
    if (!dragging) update({ balance });
  };
  return (
    <div
      className="msp msb"
      role="region"
      aria-roledescription="스토리"
      aria-label={story.title}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && e.target instanceof Element && !e.target.closest('select')) leave();
      }}
    >
      <div className="msp-card">
        <div className="pb-top">
          <button type="button" className="msp-back" onClick={leave}>
            <ArrowLeft className="size-5" aria-hidden />
            {label}
          </button>
          {story.status === 'draft' && <span className="msp-draft">초안</span>}
          <button
            type="button"
            className="msm-view"
            onClick={() => update({ index: story.scenes.indexOf(scene), view: 'text' })}
          >
            <AlignLeft className="size-4" aria-hidden />
            글로 보기
          </button>
        </div>
        <div className="pb-scroll" tabIndex={-1} ref={focusOnMount}>
          <div className="pb-page">
            <div className="pb-stand" ref={top}>
              <Shop
                title={story.title}
                scene={scene}
                reference={reference}
                state={state}
                set={set}
                onDrag={(next) => set(next, true)}
              />
              <RecordAmount story={story} options={[reference, ...scene.options]} selected={state} />
            </div>
            <div className="pb-extra">
              {story.scenes.map((sc, i) => {
                if (sc.type === 'cover' || sc.type === 'balance') return null;
                return (
                  <section key={i} ref={i === index ? target : undefined} className="pb-card">
                    <MealStorySceneView scene={sc} story={story} />
                  </section>
                );
              })}
              <button type="button" className="pb-return" onClick={() => top.current?.scrollIntoView?.({ block: 'start' })}>
                다시 저울로
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

const MealStoryScale = ({ story, index }: { story: MealStoryType; index: number }) => {
  const scene = story.scenes.find((sc) => sc.type === 'balance');
  if (!scene?.reference || scene.options.length < 2) return <Unavailable />;
  return <ScalePage story={story} scene={scene} reference={scene.reference} index={index} />;
};

const Unavailable = () => {
  const { leave, label } = useLeaveStory();
  return (
    <div className="msp">
      <p>비교할 영양 정보가 모자라요.</p>
      <button type="button" className="msp-back" onClick={leave}>
        {label}
      </button>
    </div>
  );
};

export default MealStoryScale;
