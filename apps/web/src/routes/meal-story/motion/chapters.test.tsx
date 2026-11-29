import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import type { MealStoryIconType, MealStorySceneType, MealStoryType } from '@repo/api-contract';
import { FONT_STYLESHEETS } from './fonts';
import {
  BARS,
  LINEUP,
  STAGE_BOTTOM,
  barsLayout,
  cardHeight,
  clipLines,
  fitSize,
  fractionText,
  headingBottom,
  headingSize,
  journeySays,
  lineupBand,
  lineupLayout,
  lineupUnitScale,
  objectParticle,
  ownStandardText,
  spreadTopText,
  textWidth,
} from './layout';
import { Icon } from './paper/Icon';
import { PROP_FOR } from './paper/icons';
import { paperPalette } from './paper/palette';
import { JOURNEY_MAP, journeyLayout, routeHeading } from './route/routeLayout';
import { Chapter } from './StoryVideo';
import { variantChalkStory, variantMine, variantMineChanged, variantMineFiber, variantMineSenior, variantRouteStory, variantStory, variantTableStory } from './storyFixture';
import { SPREAD_MAP, settingKinds, spreadLayout, spreadScale } from './table/tableLayout';
import { coverIcons, dishIcon, ingredientIcons } from './storyProps';
import { TYPE } from './theme';
import { buildTimeline, chapterFrames, isSaltSpoonScene } from './timeline';
import type { MotionMine } from './types';
import { WANTED_SANS_CSS } from '../../meal/mealFont';

// 장면 그림 — 재생기 없이 장면 틀을 프레임마다 그려 본다(Remotion 의 프레임·영상 설정만 가짜로). 웹 테스트의 가짜 재생기는
// 장면을 그리지 않으므로, 여기서 변형 원고(storyFixture — 사진·값 없음·소품 없음·한도까지 찬 줄 수)를 모두 그려
// 예외·잘못된 숫자(NaN)·너무 작은 글씨가 없는지 본다. 눈으로 보는 검수는 MP4 도구의 Variants 컴포지션.

const clock = vi.hoisted(() => ({ frame: 0 }));

vi.mock('remotion', async (original) => {
  const actual = await original<Record<string, unknown>>();
  const React = await import('react');
  return {
    ...actual,
    useCurrentFrame: () => clock.frame,
    useVideoConfig: () => ({ fps: 30, width: 1080, height: 1920, durationInFrames: 3000, id: 'test' }),
    Img: (props: Record<string, unknown>) => React.createElement('img', props),
  };
});

interface Viewer {
  name: string;
  mine: MotionMine | null;
  loggedIn: boolean;
  dark?: boolean;
}

const VIEWERS: Viewer[] = [
  { name: '로그인 전', mine: null, loggedIn: false },
  { name: '내 값 받는 중', mine: null, loggedIn: true },
  { name: '내 값 있음', mine: variantMine, loggedIn: true },
  { name: '기록 부족', mine: {}, loggedIn: true },
  { name: '다크', mine: variantMine, loggedIn: true, dark: true },
  { name: '직전보다 달라짐', mine: variantMineChanged, loggedIn: true },
];

const draw = (scene: MealStorySceneType, viewer: Viewer, frame: number, id = 'c0', story: MealStoryType = variantStory): string => {
  clock.frame = frame;
  const pal = paperPalette(story.topic?.nutrient ?? null, viewer.dark ?? false);
  return renderToStaticMarkup(
    <Chapter
      scene={scene}
      ctx={{ story, pal, kicker: '변형 점검', mine: viewer.mine, loggedIn: viewer.loggedIn, id }}
      saltSpoon={isSaltSpoonScene(story, scene)}
    />,
  );
};

/** 같은 장면들을 식이섬유 주제로 — 무대 색·마무리 짝이 주제를 따른다. */
const fiberStory: MealStoryType = { ...variantStory, topic: { nutrient: 'fiber', direction: 'increase' } };

const sceneName = (scene: MealStorySceneType, i: number): string =>
  `${i + 1} ${scene.type}${'title' in scene ? ` '${scene.title}'` : scene.type === 'step' ? ` ${scene.number}` : ''}`;

/** 읽으라고 놓은 글의 크기(px) — 소품 안 꾸밈 글자(data-deco)는 빼고, em 은 가까운 조상의 px 로 푼다. */
const textSizes = (markup: string): { size: number; text: string }[] => {
  const doc = new DOMParser().parseFromString(`<div id="root">${markup}</div>`, 'text/html');
  const px = (el: Element): number | null => {
    const attr = el.getAttribute('font-size');
    if (attr && /^[\d.]+$/.test(attr)) return Number(attr);
    const style = (el as HTMLElement).style?.fontSize ?? '';
    if (style.endsWith('px')) return Number.parseFloat(style);
    if (style.endsWith('em')) {
      for (let up = el.parentElement; up; up = up.parentElement) {
        const base = px(up);
        if (base !== null) return base * Number.parseFloat(style);
      }
    }
    return null;
  };
  const out: { size: number; text: string }[] = [];
  for (const el of doc.querySelectorAll('#root *')) {
    if (el.closest('[data-deco]')) continue;
    const size = px(el);
    const text = (el.textContent ?? '').trim();
    if (size !== null && text) out.push({ size, text: text.slice(0, 24) });
  }
  return out;
};

describe('장면 그림 — 변형 원고', () => {
  const scenes = variantStory.scenes;

  it.each(scenes.map((scene, i) => [sceneName(scene, i), scene] as const))('%s — 어느 프레임·어느 사람에게도 예외·NaN 없이 그려진다', (_, scene) => {
    const end = chapterFrames(variantStory, scene);
    for (const viewer of VIEWERS) {
      for (const frame of [0, 9, 31, 78, 140, Math.round(end / 2), end - 13, end - 1]) {
        const markup = draw(scene, viewer, frame);
        expect(markup.length).toBeGreaterThan(200);
        expect(markup, `${viewer.name} · 프레임 ${frame}`).not.toMatch(/NaN|undefined|Infinity/);
      }
    }
  });

  it('읽는 글은 각주 하한(30px)보다 작지 않다 — 줄 수가 한도까지 차도(재료는 권장 9개까지)', () => {
    for (const [i, raw] of scenes.entries()) {
      const scene = raw.type === 'ingredients' ? { ...raw, items: raw.items.slice(0, 9) } : raw;
      const markup = draw(scene, VIEWERS[2]!, chapterFrames(variantStory, scene) - 1);
      const small = textSizes(markup).filter((t) => t.size < TYPE.foot - 0.01);
      expect(small, sceneName(scene, i)).toEqual([]);
    }
  });

  it('값을 못 구한 숫자는 0 으로 그리지 않고 값 없음 — 막대·옆 값·영양 줄·일반 숫자', () => {
    const at = (type: MealStorySceneType['type'], nth = 0) => scenes.filter((s) => s.type === type)[nth]!;
    const last = (scene: MealStorySceneType) => draw(scene, VIEWERS[0]!, chapterFrames(variantStory, scene) - 1);
    // 막대 넷 장면 — 셋째 막대와 그 옆 값(열량)이 비었다.
    expect(last(at('bars', 1)).match(/값 없음/g)).toHaveLength(2);
    expect(last(at('nutrition')).match(/값 없음/g)).toHaveLength(1);
    // 일반 숫자 장면 — 내 기록이 아닌 빈 숫자는 로그인 안내가 아니라 값 없음, 내 기록 숫자는 로그인 안내.
    const stat = last(at('stat', 1));
    expect(stat.match(/값 없음/g)).toHaveLength(1);
    expect(stat.match(/로그인하면 내 값도 보여요/g)).toHaveLength(1);
  });

  it('줄 세우기 — 잣대 쪽지, 값 없는 줄은 값 없음, 값이 서로 비슷할 때만 가장 짧은·긴 막대 끝에 점선 둘', () => {
    const [close, far] = scenes.filter((s) => s.type === 'lineup') as [MealStorySceneType, MealStorySceneType];
    const last = (scene: MealStorySceneType) => draw(scene, VIEWERS[0]!, chapterFrames(variantStory, scene) - 1);
    const a = last(close);
    expect(a).toContain('잣대가 한도까지 긴 글 삶은 면 100g 기준');
    // 이름과 옆 글이 한 줄에 들면 옆 글을 보이고, 한도까지 길어 값 자리로 넘어가면 옆 글을 뺀다(겹치지 않게).
    expect(a).toContain('마른 면 100g');
    expect(a).not.toContain('옆 글도 한도까지 길다 50g');
    expect(a.match(/값 없음/g)).toHaveLength(1);
    expect(a).toContain('※ 소면 값은 표시한 제품 4개의 중앙값이에요');
    // 114~132kcal — 가장 큰 값이 가장 작은 값의 1.3배 안이라 점선 둘.
    expect(a.match(/stroke-dasharray="12 10"/g)).toHaveLength(2);
    // 4~1,274mg — 크게 다르면 점선이 없고, 잣대가 없으면 '기준' 쪽지도 없다.
    const b = last(far);
    expect(b).not.toContain('stroke-dasharray="12 10"');
    expect(b).not.toContain('기준');
    expect(lineupBand([132, 131, 114])).toEqual({ min: 114, max: 132 });
    expect(lineupBand([370, 170, 14])).toBeNull();
    // 둘뿐이면 '비슷한 무리'라고 하지 않는다. 0 이 끼어도(배수를 못 낸다) 하지 않는다.
    expect(lineupBand([126, 114])).toBeNull();
    expect(lineupBand([0, 0, 0])).toBeNull();
  });

  it('소금 환산·약 N분의 1 은 서버가 준 값만 — 화면이 비율을 지어내지 않는다', () => {
    const spoon = scenes.find((s) => s.type === 'stat')!;
    const last = (scene: MealStorySceneType, viewer: Viewer) => draw(scene, viewer, chapterFrames(variantStory, scene) - 1);
    // 기준 숫자는 서버가 환산한 5.8g, 내 값은 서버가 준 식(÷ 400)으로 3,120 → 7.8g.
    const mine = last(spoon, VIEWERS[2]!);
    expect(mine).toContain('소금 약 5.8g');
    expect(mine).toContain('소금 약 7.8g');
    expect(mine).toContain('기준의 136%');
    // 환산이 없는 원고면 소금 쪽지도 없다.
    const bare = { ...spoon, figures: spoon.type === 'stat' ? spoon.figures.map((f) => ({ ...f, figure: { ...f.figure, equivalent: null } })) : [] } as MealStorySceneType;
    expect(last(bare, VIEWERS[2]!)).not.toContain('소금 약');
    // 막대 — 서버가 준 '약 10분의 1'만, 비우면 말하지 않는다.
    const two = scenes.filter((s) => s.type === 'bars')[0]!;
    expect(last(two, VIEWERS[0]!)).toContain('약 10분의 1');
    expect(last({ ...two, fraction: null } as MealStorySceneType, VIEWERS[0]!)).not.toContain('분의 1');
    // 강조한 막대가 큰 쪽이면 서버가 '약 N배'로 준다 — 그 막대에 그 글자로.
    const times = last({ ...two, fraction: { bar: 0, denominator: 2, multiple: true } } as MealStorySceneType, VIEWERS[0]!);
    expect(times).toContain('약 2배');
    expect(times).not.toContain('분의 1');
    expect(fractionText({ denominator: 10, multiple: false })).toBe('약 10분의 1');
    expect(fractionText({ denominator: 2, multiple: true })).toBe('약 2배');
  });

  it('내 기준이 원고의 성인 기준과 다르면(65세 이상) 숟가락·% ·도장이 내 기준을 따르고 어느 기준인지 밝힌다', () => {
    const spoon = scenes.find((s) => s.type === 'stat')!;
    const senior: Viewer = { name: '65세 이상', mine: variantMineSenior, loggedIn: true };
    const markup = draw(spoon, senior, chapterFrames(variantStory, spoon) - 1);
    // 2,200mg 은 성인 기준(2,300) 안이지만 내 기준(2,100)으로는 105% — 쪽지가 내 기준을 밝히고 도장은 '많음'.
    expect(markup).toContain('내 기준 2,100mg의 105%');
    expect(markup).toContain('많음');
    expect(markup).toContain('소금 약 5.5g');
    // 성인 기준인 사람에게는 그냥 '기준의 N%'.
    expect(draw(spoon, VIEWERS[2]!, chapterFrames(variantStory, spoon) - 1)).not.toContain('내 기준');
  });

  it('일반 숫자 장면 — 내 값 아래에 내 기준 대비 % 와 판정을 밝힌다(기준이 남·여 둘로 나뉜 주제에서 내가 어느 쪽인지)', () => {
    const plain = scenes.filter((s) => s.type === 'stat')[1]!;
    const last = (viewer: Viewer) => draw(plain, viewer, chapterFrames(variantStory, plain) - 1);
    const fiber = last({ name: '식이섬유 값 있음', mine: variantMineFiber, loggedIn: true });
    expect(fiber).toContain('내 기준 20g의 82% · 조금 부족');
    // 내 값이 없거나(나트륨만 있는 사람) 로그인 전이면 쪽지도 없다 — 기준 숫자의 덧말은 그대로.
    expect(last(VIEWERS[2]!)).not.toContain('내 기준');
    expect(last(VIEWERS[0]!)).not.toContain('내 기준');
    expect(last(VIEWERS[0]!)).toContain('여성 20g · 남성 25~30g');
    // 기준 대비 % 를 모르면(통계가 못 줬다) 말하지 않는다.
    const noPercent: MotionMine = { fiber: { ...variantMineFiber.fiber!, percent: null } };
    expect(last({ name: '% 없음', mine: noPercent, loggedIn: true })).not.toContain('내 기준');
  });

  it('직전 2주보다 달라졌으면 내 값 칸에 변화 쪽지가 하나 더 — 웹이 준 글 그대로, 없으면 붙이지 않는다', () => {
    const [spoon, plain] = scenes.filter((s) => s.type === 'stat') as [MealStorySceneType, MealStorySceneType];
    const last = (scene: MealStorySceneType, viewer: Viewer) => draw(scene, viewer, chapterFrames(variantStory, scene) - 1);
    const changed = VIEWERS[5]!;
    // 숟가락 장면 — 소금·기준 대비 % 아래 셋째 쪽지.
    const s = last(spoon, changed);
    expect(s).toContain('기준의 120%');
    expect(s).toContain('직전 2주보다 12% 줄었어요');
    expect(last(spoon, VIEWERS[2]!)).not.toContain('직전 2주보다');
    // 내 쪽 칸이 길어져도 겹치지 않게, 기준 숫자의 덧말(나이별 기준)은 기준 쪽 칸 아래에 줄을 나눠 붙는다.
    expect(s).not.toContain('65~74세 2,100mg · 75세 이상 1,700mg');
    expect(s).toContain('65~74세 2,100mg');
    expect(s).toContain('75세 이상 1,700mg');
    // 일반 숫자 장면 — 기준 대비 % 아래 둘째 줄.
    const p = last(plain, changed);
    expect(p).toContain('내 기준 20g의 82% · 조금 부족');
    expect(p).toContain('직전 2주보다 20% 늘었어요');
    // 읽는 글 하한은 그대로.
    for (const markup of [s, p]) expect(textSizes(markup).filter((t) => t.size < TYPE.foot - 0.01)).toEqual([]);
  });

  it('주제가 바뀌면 무대 색과 마무리의 짝이 바뀐다 — 나트륨은 소금통·숟가락, 식이섬유는 밥공기·버섯', () => {
    expect(paperPalette('fiber', false).stage).not.toBe(paperPalette('sodium', false).stage);
    // 다크 모드의 짙은 줄무늬도 주제색(빠지면 undefined 가 그림에 박힌다), 모르는 주제는 기본(나트륨) 색.
    expect(paperPalette('fiber', true).stageDeep).not.toBe(paperPalette('sodium', true).stageDeep);
    expect(new Set(['sodium', 'fiber', 'calcium', 'vitaminC', 'kcal'].map((t) => paperPalette(t, false).stage)).size).toBe(5);
    expect(new Set(['sodium', 'fiber', 'calcium', 'vitaminC', 'kcal'].map((t) => paperPalette(t, true).stageDeep)).size).toBe(5);
    expect(paperPalette('vitaminD', false).stage).toBe(paperPalette('sodium', false).stage);
    expect(paperPalette(null, true).stageDeep).toBe(paperPalette('sodium', true).stageDeep);
    const outro = scenes.find((s) => s.type === 'outro')!;
    const end = chapterFrames(variantStory, outro) - 1;
    // 소금통에는 '소금' 이름표가 있다.
    expect(draw(outro, VIEWERS[0]!, end)).toContain('소금');
    const fiber = draw(outro, VIEWERS[0]!, end, 'c0', fiberStory);
    expect(fiber).not.toContain('소금');
    expect(fiber).not.toMatch(/NaN|undefined|Infinity/);
    // 칼슘의 짝은 우유곽·멸치 — 우유곽은 얼굴이라 '우유' 이름표가 없고, 소금통도 없다.
    const calciumStory: MealStoryType = { ...variantStory, topic: { nutrient: 'calcium', direction: 'increase' } };
    const calcium = draw(outro, VIEWERS[0]!, end, 'c0', calciumStory);
    expect(calcium).not.toContain('소금');
    expect(calcium).not.toBe(fiber);
    // 비타민 C 의 짝은 파프리카·귤.
    const vitaminCStory: MealStoryType = { ...variantStory, topic: { nutrient: 'vitaminC', direction: 'increase' } };
    const vitaminC = draw(outro, VIEWERS[0]!, end, 'c0', vitaminCStory);
    expect(vitaminC).not.toContain('소금');
    // 열량(면 편)의 짝은 소면·곤약면 타래.
    const kcalStory: MealStoryType = { ...variantStory, topic: { nutrient: 'kcal', direction: 'reduce' } };
    const kcal = draw(outro, VIEWERS[0]!, end, 'c0', kcalStory);
    expect(kcal).not.toContain('소금');
    expect(new Set([fiber, calcium, vitaminC, kcal]).size).toBe(4);
    for (const story of [fiberStory, calciumStory, vitaminCStory, kcalStory]) {
      for (const scene of scenes) {
        for (const dark of [false, true]) {
          const markup = draw(scene, { name: '주제 바꿈', mine: variantMineFiber, loggedIn: true, dark }, chapterFrames(story, scene) - 1, 'c0', story);
          expect(markup, sceneName(scene, 0)).not.toMatch(/NaN|undefined|Infinity/);
        }
      }
    }
  });

  it('틀은 그 편의 소품을 원고에서 고른다 — 완성 그릇은 마지막 만드는 법 단계, 재료는 나온 차례(같은 그림은 한 번)', () => {
    expect(dishIcon(variantStory)).toBe('pan');
    const icons = ingredientIcons(variantStory);
    expect(icons.slice(0, 2)).toEqual(['noodle', 'tomato']);
    expect(new Set(icons).size).toBe(icons.length);
    // 소품을 달지 않은 원고는 비운다(틀이 다른 편의 그림을 대신 놓지 않는다).
    const bare: MealStoryType = { ...variantStory, scenes: variantStory.scenes.filter((s) => s.type !== 'ingredients' && s.type !== 'step') };
    expect(dishIcon(bare)).toBeNull();
    expect(ingredientIcons(bare)).toEqual([]);
    // 표지 식탁 — 레시피가 있으면 [둘째 재료, 완성 그릇, 첫째 재료].
    expect(coverIcons(variantStory)).toEqual(['tomato', 'pan', 'noodle']);
    // 레시피가 없는 편(외식 메뉴를 줄 세우는 편)은 줄 세우기·목록에 나온 소품 앞의 셋 — 가장 먼저 나온 것이 가운데.
    expect(coverIcons(bare)).toEqual(['udon', 'ricenoodle', 'somen']);
    // 소품이 하나도 없으면 비운다.
    expect(coverIcons({ scenes: bare.scenes.filter((s) => s.type !== 'lineup' && s.type !== 'list') })).toEqual([null, null, null]);
    const cover = scenes.find((s) => s.type === 'cover')!;
    expect(draw(cover, VIEWERS[0]!, 60, 'c0', bare)).not.toMatch(/NaN|undefined|Infinity/);
  });

  it('소품은 모두 예외·NaN 없이 그려진다(계약의 이름마다 그림이 있다)', () => {
    const pal = paperPalette('fiber', false);
    for (const icon of Object.keys(PROP_FOR) as MealStoryIconType[]) {
      const markup = renderToStaticMarkup(
        <svg>
          <Icon icon={icon} fallback="" pal={pal} f={30} v={1} />
        </svg>,
      );
      expect(markup.length, icon).toBeGreaterThan(80);
      expect(markup, icon).not.toMatch(/NaN|undefined|Infinity/);
    }
  });

  it('시간표 — 장면마다 길이가 있고 전체가 이어진다', () => {
    const timeline = buildTimeline(variantStory);
    expect(timeline.chapters).toHaveLength(scenes.length);
    for (const c of timeline.chapters) expect(c.duration).toBeGreaterThan(60);
    expect(Number.isFinite(timeline.total)).toBe(true);
  });
});

describe('칠판 메뉴판 그림체(look: chalk)', () => {
  const scenes = variantChalkStory.scenes;
  const last = (scene: MealStorySceneType, viewer: Viewer = VIEWERS[0]!) => draw(scene, viewer, chapterFrames(variantChalkStory, scene) - 1, 'c0', variantChalkStory);

  it('칠판이 그리는 여섯 장면은 모두 칠판으로 — 어느 프레임·어느 사람에게도 예외·NaN 없이', () => {
    expect(scenes.map((s) => s.type)).toEqual(['cover', 'stat', 'stat', 'bars', 'bars', 'lineup', 'lineup', 'list', 'outro']);
    for (const scene of scenes) {
      const end = chapterFrames(variantChalkStory, scene);
      for (const viewer of VIEWERS) {
        for (const frame of [0, 9, 31, 78, 140, Math.round(end / 2), end - 13, end - 1]) {
          const markup = draw(scene, viewer, frame, 'c0', variantChalkStory);
          expect(markup, `${scene.type} · ${viewer.name} · ${frame}`).toContain('data-look="chalk"');
          expect(markup, `${scene.type} · ${viewer.name} · ${frame}`).not.toMatch(/NaN|undefined|Infinity/);
        }
      }
    }
  });

  it('읽는 글은 각주 하한(30px)보다 작지 않다 — 줄 수가 한도까지 차도, 내 값 쪽지가 다 붙어도', () => {
    for (const viewer of [VIEWERS[0]!, VIEWERS[5]!]) {
      for (const scene of scenes) {
        const small = textSizes(last(scene, viewer)).filter((t) => t.size < TYPE.foot - 0.01);
        expect(small, `${scene.type} · ${viewer.name}`).toEqual([]);
      }
    }
  });

  it('나트륨 주제여도 숟가락 장면이 아니다 — 서버가 준 소금 환산, 내 값에는 내 기준 대비 %·소금·판정 도장(종이 오리기와 같은 글자)', () => {
    const stat = scenes.find((s) => s.type === 'stat')!;
    expect(isSaltSpoonScene(variantChalkStory, stat)).toBe(false);
    expect(isSaltSpoonScene(variantStory, stat)).toBe(true);
    const mine = last(stat, VIEWERS[2]!);
    expect(mine).toContain('소금 약 5.8g');
    expect(mine).toContain('소금 약 7.8g');
    expect(mine).toContain('기준의 136%');
    expect(mine).toContain('많음');
    expect(mine).toContain('65~74세 2,100mg · 75세 이상 1,700mg');
    expect(last(stat, VIEWERS[0]!)).toContain('로그인하면 내 값도 보여요');
    expect(last(stat, VIEWERS[0]!)).not.toContain('많음');
    expect(last(stat, VIEWERS[3]!)).toContain('기록이 더 필요해요');
    expect(last(stat, { name: '65세 이상', mine: variantMineSenior, loggedIn: true })).toContain('내 기준 2,100mg의 105%');
    expect(last(stat, VIEWERS[5]!)).toContain('직전 2주보다 12% 줄었어요');
    // 서버가 값을 못 구한 숫자는 로그인 안내가 아니라 값 없음.
    const plain = scenes.filter((s) => s.type === 'stat')[1]!;
    expect(last(plain).match(/값 없음/g)).toHaveLength(1);
  });

  it('줄 세우기 — 잣대, 값 없는 줄은 값 없음, 비슷한 값이면 점선 둘, 한 줄에 안 드는 옆 글은 뺀다, 강조한 줄에만 동그라미', () => {
    const [close, far] = scenes.filter((s) => s.type === 'lineup') as [MealStorySceneType, MealStorySceneType];
    const a = last(close);
    expect(a).toContain('잣대가 한도까지 긴 글 삶은 면 100g 기준');
    expect(a).toContain('마른 면 100g');
    expect(a).not.toContain('옆 글도 한도까지 길다 50g');
    expect(a.match(/값 없음/g)).toHaveLength(1);
    expect(a).toContain('※ 소면 값은 표시한 제품 4개의 중앙값이에요');
    expect(a.match(/stroke-dasharray="12 10"/g)).toHaveLength(2);
    expect(a.match(/data-loop/g)).toHaveLength(1);
    const b = last(far);
    expect(b).not.toContain('stroke-dasharray="12 10"');
    expect(b.match(/data-loop/g)).toHaveLength(3);
  });

  it('막대 — 서버가 준 어림만 노란 동그라미에, 값 없는 막대와 옆 값은 값 없음', () => {
    const [two, four] = scenes.filter((s) => s.type === 'bars') as [MealStorySceneType, MealStorySceneType];
    expect(last(two)).toContain('약 10분의 1');
    expect(last({ ...two, fraction: null } as MealStorySceneType)).not.toContain('분의 1');
    expect(last(four).match(/값 없음/g)).toHaveLength(2);
  });

  it('표지 — 사진이 있으면 그릇 그림 대신 사진을 붙인다', () => {
    const cover = scenes[0]!;
    expect(last(cover)).toContain('<img');
    expect(last({ ...cover, image: null } as MealStorySceneType)).not.toContain('<img');
  });

  it('표지·마무리의 선 그림은 주제에 맞춘다 — 당류(음료 편)는 컵과 각설탕, 그 밖은 김 나는 그릇', () => {
    const sugar = { ...variantChalkStory, topic: { nutrient: 'sugar', direction: 'reduce' } } as typeof variantChalkStory;
    const cover = { ...scenes[0]!, image: null } as MealStorySceneType;
    const end = chapterFrames(sugar, cover) - 1;
    expect(draw(cover, VIEWERS[0]!, end, 'c0', sugar)).toContain('data-art="cup"');
    expect(draw(cover, VIEWERS[0]!, end, 'c0', variantChalkStory)).not.toContain('data-art="cup"');
    // 컵 안의 방울이 움직여도 어느 프레임에서나 숫자가 깨지지 않는다(표지·마무리).
    for (const scene of [cover, scenes[scenes.length - 1]!]) {
      for (const frame of [0, 31, 78, 140, chapterFrames(sugar, scene) - 1]) {
        expect(draw(scene, VIEWERS[0]!, frame, 'c0', sugar), `${scene.type} · ${frame}`).not.toMatch(/NaN|undefined|Infinity/);
      }
    }
  });

  it('칠판이 못 그리는 장면(레시피)이 섞여 오면 그 장면만 종이 오리기로 그린다', () => {
    const step = variantStory.scenes.find((s) => s.type === 'step')!;
    const markup = draw(step, VIEWERS[0]!, 60, 'c0', variantChalkStory);
    expect(markup).not.toContain('data-look="chalk"');
    expect(markup).not.toMatch(/NaN|undefined|Infinity/);
  });

  it('시간표 — 장면마다 길이가 있고 전체가 이어진다', () => {
    const timeline = buildTimeline(variantChalkStory);
    expect(timeline.chapters).toHaveLength(scenes.length);
    for (const c of timeline.chapters) expect(c.duration).toBeGreaterThan(60);
  });
});

describe('노선도 그림체(look: route)', () => {
  type JourneyScene = Extract<MealStorySceneType, { type: 'journey' }>;
  const scenes = variantRouteStory.scenes;
  const last = (scene: MealStorySceneType, viewer: Viewer = VIEWERS[0]!) => draw(scene, viewer, chapterFrames(variantRouteStory, scene) - 1, 'c0', variantRouteStory);
  const [usual, dense, unknown, two] = scenes.filter((s): s is JourneyScene => s.type === 'journey') as [JourneyScene, JourneyScene, JourneyScene, JourneyScene];

  it('노선도가 그리는 다섯 장면은 모두 노선도로 — 어느 프레임·어느 사람에게도 예외·NaN 없이', () => {
    expect(scenes.map((s) => s.type)).toEqual(['cover', 'stat', 'stat', 'journey', 'journey', 'journey', 'journey', 'list', 'outro']);
    for (const scene of scenes) {
      const end = chapterFrames(variantRouteStory, scene);
      for (const viewer of VIEWERS) {
        for (const frame of [0, 9, 31, 78, 140, Math.round(end / 2), end - 13, end - 1]) {
          const markup = draw(scene, viewer, frame, 'c0', variantRouteStory);
          expect(markup, `${scene.type} · ${viewer.name} · ${frame}`).toContain('data-look="route"');
          expect(markup, `${scene.type} · ${viewer.name} · ${frame}`).not.toMatch(/NaN|undefined|Infinity/);
        }
      }
      // 따라가기는 열차가 달리는 내내(구간마다·기준 금을 지나는 순간) 그려 본다.
      if (scene.type === 'journey') {
        for (let frame = 0; frame < end; frame += 7) {
          expect(draw(scene, VIEWERS[0]!, frame, 'c0', variantRouteStory), `${scene.title} · ${frame}`).not.toMatch(/NaN|undefined|Infinity/);
        }
      }
    }
  });

  it('읽는 글은 각주 하한(30px)보다 작지 않다 — 정류장이 넷이고 제목·덧말이 한도까지 차도, 내 값 쪽지가 다 붙어도', () => {
    for (const viewer of [VIEWERS[0]!, VIEWERS[5]!]) {
      for (const scene of scenes) {
        const small = textSizes(last(scene, viewer)).filter((t) => t.size < TYPE.foot - 0.01);
        expect(small, `${scene.type} · ${viewer.name}`).toEqual([]);
      }
    }
  });

  it('따라가기의 한 줄 말 — 서버가 준 값(기준 대비 %·처음 넘는 곳·약 N배)을 옮길 뿐 비율을 지어내지 않는다. 글로 보기와 같은 말', () => {
    expect(journeySays(usual)).toEqual({
      stops: ['아침까지 하루 기준의 49%', '점심에 하루 기준을 넘었어요', '저녁까지 하루 기준의 209%'],
      end: '모두 더하면 하루 기준의 약 2배',
    });
    const a = last(usual);
    expect(a).toContain('아침까지 하루 기준의 49%');
    expect(a).toContain('점심에 하루 기준을 넘었어요');
    expect(a).toContain('모두 더하면 하루 기준의 약 2배');
    // 마지막 정류장에서는 다 더한 말로 바로 간다 — 거기서 처음 넘을 때만 그 말을 먼저 한다.
    expect(a).not.toContain('저녁까지 하루 기준의 209%');
    const d = last(dense);
    expect(d).toContain('저녁에 기준이름 여덟자를 넘었어요');
    expect(d).toContain('모두 더하면 기준이름 여덟자의 171%');
    // 서버가 배수를 비우면 %로, 끝까지 안 넘으면 '더해도'. 쌓인 값을 모르면 말하지 않는다.
    expect(journeySays({ ...usual, multiple: null }).end).toBe('모두 더하면 하루 기준의 209%');
    expect(journeySays({ ...usual, crossAt: null, multiple: null }).end).toBe('모두 더해도 하루 기준의 209%');
    expect(journeySays(unknown)).toEqual({ stops: ['아침까지 넣은 당 기준의 19%', null, null], end: null });
    expect(objectParticle('하루 기준')).toBe('을');
    expect(objectParticle('넣은 당 한도')).toBe('를');
    expect(objectParticle('KDRI')).toBe('을');
  });

  it('따라가기 — 끝에서는 서버가 더한 값 그대로(전광판), 기준 금은 하나, 정류장 카드마다 그 끼니의 값', () => {
    const a = last(usual);
    expect(a.match(/stroke-dasharray="6 16"/g)).toHaveLength(1);
    for (const text of ['어느 직장인의 하루 · 예시', '08:10', '김밥 한 줄', '편의점 · 250g', '+1,119', '+1,964', '+1,720', '4,803', '2,300', '출발', '여기까지']) expect(a, text).toContain(text);
    // 달리는 중에는 전광판의 값이 그 사이 어딘가 — 정류장에 서 있는 동안은 서버 값.
    const atLunch = draw(usual, VIEWERS[0]!, 150, 'c0', variantRouteStory);
    expect(atLunch).toContain('3,083');
    // 소수점 값(g)도 끝에서는 서버 값 그대로.
    expect(last(two)).toContain('141');
    expect(last(two)).toContain('+9.4');
    expect(last(two)).toContain('모두 더하면 넣은 당 기준의 약 3배');
  });

  it('값을 모르는 끼니가 끼면 — 그 카드와 전광판은 값 없음, 기준 금·다 더한 말은 없다(반쪽 합을 보이지 않는다)', () => {
    const u = last(unknown);
    expect(u.match(/값 없음/g)).toHaveLength(2);
    expect(u).not.toContain('stroke-dasharray="6 16"');
    expect(u).not.toContain('모두 더');
    expect(u).toContain('+9.6');
  });

  it('견줄 하루 — 끝에서 그 하루의 이름표와 합계가 뜬다(이 하루보다 짧은 하루여도)', () => {
    expect(last(dense)).toContain('견줄 하루의 이름');
    expect(last(dense)).toContain('4,803');
    expect(last(two)).toContain('어제');
    expect(last(usual)).not.toContain('stroke-dasharray="10 12"');
    expect(last(dense)).toContain('stroke-dasharray="10 12"');
  });

  it('큰 숫자 — 종이 오리기·칠판과 같은 글자: 서버가 준 소금 환산, 내 값에는 내 기준 대비 %·소금·판정 도장', () => {
    const stat = scenes.find((s) => s.type === 'stat')!;
    expect(isSaltSpoonScene(variantRouteStory, stat)).toBe(false);
    const mine = last(stat, VIEWERS[2]!);
    for (const text of ['소금 약 5.8g', '소금 약 7.8g', '기준의 136%', '많음', '65~74세 2,100mg · 75세 이상 1,700mg']) expect(mine, text).toContain(text);
    expect(last(stat, VIEWERS[0]!)).toContain('로그인하면 내 값도 보여요');
    expect(last(stat, VIEWERS[0]!)).not.toContain('많음');
    expect(last(stat, VIEWERS[3]!)).toContain('기록이 더 필요해요');
    expect(last(stat, { name: '65세 이상', mine: variantMineSenior, loggedIn: true })).toContain('내 기준 2,100mg의 105%');
    expect(last(stat, VIEWERS[5]!)).toContain('직전 2주보다 12% 줄었어요');
    const plain = scenes.filter((s) => s.type === 'stat')[1]!;
    expect(last(plain).match(/값 없음/g)).toHaveLength(1);
  });

  it('표지 — 첫 따라가기의 끼니 이름을 역명판 아래 줄과 작은 노선에, 사진이 있으면 노선 대신 사진', () => {
    const cover = scenes[0]!;
    expect(last(cover)).toContain('<img');
    const drawn = last({ ...cover, image: null } as MealStorySceneType);
    expect(drawn).not.toContain('<img');
    expect(drawn).toContain('◀ 아침');
    expect(drawn).toContain('저녁 ▶');
    // 따라가기가 없는 편은 꾸밈 노선만(끼니 이름 없이).
    const bare: MealStoryType = { ...variantRouteStory, scenes: scenes.filter((s) => s.type !== 'journey') };
    const plain = draw({ ...cover, image: null } as MealStorySceneType, VIEWERS[0]!, 120, 'c0', bare);
    expect(plain).not.toContain('◀');
    expect(plain).not.toMatch(/NaN|undefined|Infinity/);
  });

  it('따라가기는 다른 그림체의 원고에 섞여 와도 노선도로, 노선도가 못 그리는 장면(막대)은 종이 오리기로 그린다', () => {
    expect(draw(usual, VIEWERS[0]!, 60, 'c0', variantStory)).toContain('data-look="route"');
    expect(draw(usual, VIEWERS[0]!, 60, 'c0', variantChalkStory)).toContain('data-look="route"');
    const bars = variantStory.scenes.find((s) => s.type === 'bars')!;
    const markup = draw(bars, VIEWERS[0]!, 60, 'c0', variantRouteStory);
    expect(markup).not.toContain('data-look="route"');
    expect(markup).not.toMatch(/NaN|undefined|Infinity/);
  });

  it('시간표 — 장면마다 길이가 있고, 따라가기는 정류장이 많을수록·견줄 하루가 있을수록 길다', () => {
    const timeline = buildTimeline(variantRouteStory);
    expect(timeline.chapters).toHaveLength(scenes.length);
    for (const c of timeline.chapters) expect(c.duration).toBeGreaterThan(60);
    const bare = { ...usual, note: null };
    expect(chapterFrames(variantRouteStory, { ...bare, versus: { label: '어제', total: 5000 } })).toBeGreaterThan(chapterFrames(variantRouteStory, bare));
    expect(chapterFrames(variantRouteStory, bare)).toBeGreaterThan(chapterFrames(variantRouteStory, { ...bare, stops: bare.stops.slice(0, 2), crossAt: null, multiple: null }));
  });

  it('자리 — 카드는 서로 겹치지 않고 길의 자리 안에 든다(작은 끼니가 이어져 정류장이 붙어도, 세 줄 제목·긴 덧말·견줄 하루가 다 있어도)', () => {
    for (const scene of [usual, dense, unknown, two]) {
      const L = journeyLayout(scene, routeHeading(scene.title).bottom);
      const boxes = [
        ...L.cardY.map((y) => [y - L.card.h / 2, y + L.card.h / 2] as const),
        ...(L.versusCardY === null ? [] : [[L.versusCardY - JOURNEY_MAP.versusH / 2, L.versusCardY + JOURNEY_MAP.versusH / 2] as const]),
      ].sort((a, b) => a[0] - b[0]);
      boxes.forEach(([from, to], i) => {
        expect(from, scene.title).toBeGreaterThanOrEqual(L.top - 0.5);
        expect(to, scene.title).toBeLessThanOrEqual(L.bottom + 0.5);
        if (i > 0) expect(from, scene.title).toBeGreaterThanOrEqual(boxes[i - 1]![1] + JOURNEY_MAP.gap - 0.5);
      });
      // 길 아래 전광판, 그 아래 덧말 — 화면 안에서 끝난다.
      expect(L.bottom).toBeLessThan(L.boardTop);
      expect(L.boardTop + JOURNEY_MAP.boardH).toBeLessThanOrEqual(L.note.h ? L.note.top : 1880);
      // 정류장은 차례대로 아래로.
      L.stopsY.forEach((y, i) => expect(y).toBeGreaterThan(i === 0 ? L.trackTop : L.stopsY[i - 1]!));
    }
    // 길 위의 거리가 곧 쌓인 값 — 기준 금은 그 값만큼 내려간 자리.
    const a = journeyLayout(usual, routeHeading(usual.title).bottom);
    expect(((a.yLimit ?? 0) - a.trackTop) / ((a.stopsY[2] ?? 0) - a.trackTop)).toBeCloseTo(2300 / 4803, 5);
    expect(((a.stopsY[0] ?? 0) - a.trackTop) / ((a.stopsY[2] ?? 0) - a.trackTop)).toBeCloseTo(1119 / 4803, 5);
    // 견줄 하루가 더 길면 그 하루의 끝이 길의 아래 끝 — 같은 잣대라 이 하루는 중간에서 끝난다.
    const d = journeyLayout(dense, routeHeading(dense.title).bottom);
    expect(((d.stopsY[3] ?? 0) - d.trackTop) / ((d.versusY ?? 0) - d.trackTop)).toBeCloseTo(3934 / 4803, 5);
    // 값을 모르면 정류장을 고르게 놓고 기준 금은 없다. 정류장이 붙으면 낮은 카드를 고른다.
    const u = journeyLayout(unknown, routeHeading(unknown.title).bottom);
    expect(u.yLimit).toBeNull();
    expect(u.known).toBe(false);
    expect(d.card.h).toBeLessThanOrEqual(a.card.h);
  });
});

describe('밥상 그림체(look: table)', () => {
  type SpreadScene = Extract<MealStorySceneType, { type: 'spread' }>;
  const scenes = variantTableStory.scenes;
  const last = (scene: MealStorySceneType, viewer: Viewer = VIEWERS[0]!) => draw(scene, viewer, chapterFrames(variantTableStory, scene) - 1, 'c0', variantTableStory);
  const [usual, dense, unknown, three] = scenes.filter((s): s is SpreadScene => s.type === 'spread') as [SpreadScene, SpreadScene, SpreadScene, SpreadScene];
  const scale = spreadScale(variantTableStory, 'g');

  it('밥상이 그리는 다섯 장면은 모두 밥상으로 — 어느 프레임·어느 사람에게도 예외·NaN 없이', () => {
    expect(scenes.map((s) => s.type)).toEqual(['cover', 'stat', 'stat', 'spread', 'spread', 'spread', 'spread', 'list', 'outro']);
    for (const scene of scenes) {
      const end = chapterFrames(variantTableStory, scene);
      for (const viewer of VIEWERS) {
        for (const frame of [0, 9, 31, 78, 140, Math.round(end / 2), end - 13, end - 1]) {
          const markup = draw(scene, viewer, frame, 'c0', variantTableStory);
          expect(markup, `${scene.type} · ${viewer.name} · ${frame}`).toContain('data-look="table"');
          expect(markup, `${scene.type} · ${viewer.name} · ${frame}`).not.toMatch(/NaN|undefined|Infinity/);
        }
      }
      // 한 상은 그릇이 놓이고 값만큼 바뀌는 내내 그려 본다.
      if (scene.type === 'spread') {
        for (let frame = 0; frame < end; frame += 5) {
          expect(draw(scene, VIEWERS[0]!, frame, 'c0', variantTableStory), `${scene.title} · ${frame}`).not.toMatch(/NaN|undefined|Infinity/);
        }
      }
    }
  });

  it('읽는 글은 각주 하한(30px)보다 작지 않다 — 그릇이 여섯이고 제목·덧말이 한도까지 차도, 내 값 쪽지가 다 붙어도', () => {
    for (const viewer of [VIEWERS[0]!, VIEWERS[5]!]) {
      for (const scene of scenes) {
        const small = textSizes(last(scene, viewer)).filter((t) => t.size < TYPE.foot - 0.01);
        expect(small, `${scene.type} · ${viewer.name}`).toEqual([]);
      }
    }
  });

  it('한 상 — 그릇마다 이름과 값, 합계·한 줄 말은 서버가 준 값 그대로(화면이 몫을 지어내지 않는다). 견줄 상의 합계', () => {
    expect(spreadTopText(usual)).toBe('가장 큰 몫은 소불고기 — 한 상의 67%');
    const a = last(usual);
    for (const text of ['집밥 한 상 · 예시', '흰쌀밥', '소불고기', '5.6g', '0.8g', '33g', '49', '한 상 모두', '가장 큰 몫은 소불고기 — 한 상의 67%', '처음 한 상 16g', '67%', '그릇이 클수록 많이 들어 있어요']) {
      expect(a, text).toContain(text);
    }
    // 몫 띠의 글자는 서버가 준 몫 — 좁은 칸(김치 2%)에는 적지 않는다.
    expect(a).not.toContain('>2%<');
    // 서버가 가장 큰 몫을 비우면 말하지 않는다.
    expect(spreadTopText({ ...usual, top: null })).toBeNull();
    expect(last({ ...usual, top: null })).not.toContain('가장 큰 몫');
    expect(last({ ...usual, versus: null })).not.toContain('처음 한 상');
  });

  it('값을 모르는 그릇이 끼면 — 그 그릇은 값 없음, 합계도 값 없음이고 몫 띠·한 줄 말은 없다(반쪽 합을 보이지 않는다)', () => {
    const u = last(unknown);
    expect(u.match(/값 없음/g)).toHaveLength(2);
    expect(u).not.toContain('가장 큰 몫');
    expect(u).not.toContain('%<');
    expect(u).toContain('5.6g');
    expect(spreadTopText(unknown)).toBeNull();
  });

  it('큰 숫자 — 다른 그림체와 같은 글자: 서버가 준 환산, 내 값에는 내 기준 대비 %·판정 도장', () => {
    const stat = scenes.find((s) => s.type === 'stat')!;
    expect(isSaltSpoonScene(variantTableStory, stat)).toBe(false);
    const mine = last(stat, VIEWERS[2]!);
    for (const text of ['소금 약 5.8g', '소금 약 7.8g', '기준의 136%', '많음', '65~74세 2,100mg · 75세 이상 1,700mg']) expect(mine, text).toContain(text);
    expect(last(stat, VIEWERS[0]!)).toContain('로그인하면 내 값도 보여요');
    expect(last(stat, VIEWERS[3]!)).toContain('기록이 더 필요해요');
    expect(last(stat, { name: '65세 이상', mine: variantMineSenior, loggedIn: true })).toContain('내 기준 2,100mg의 105%');
    const plain = scenes.filter((s) => s.type === 'stat')[1]!;
    expect(last(plain).match(/값 없음/g)).toHaveLength(1);
  });

  it('표지 — 사진이 있으면 상 대신 사진, 없으면 첫 한 상의 그릇으로 상을 차린다(한 상이 없는 편은 꾸밈 상차림)', () => {
    const cover = scenes[0]!;
    expect(last(cover)).toContain('<img');
    expect(last({ ...cover, image: null } as MealStorySceneType)).not.toContain('<img');
    expect(settingKinds(variantTableStory)).toEqual(['rice', 'stew', 'kimchi', 'side', 'meat']);
    expect(settingKinds({ scenes: scenes.filter((s) => s.type !== 'spread') })).toEqual(['rice', 'soup', 'kimchi', 'side']);
  });

  it('한 상은 다른 그림체의 원고에 섞여 와도 밥상으로, 밥상이 못 그리는 장면(막대)은 종이 오리기로 그린다', () => {
    expect(draw(usual, VIEWERS[0]!, 60, 'c0', variantStory)).toContain('data-look="table"');
    expect(draw(usual, VIEWERS[0]!, 60, 'c0', variantRouteStory)).toContain('data-look="table"');
    const bars = variantStory.scenes.find((s) => s.type === 'bars')!;
    const markup = draw(bars, VIEWERS[0]!, 60, 'c0', variantTableStory);
    expect(markup).not.toContain('data-look="table"');
    expect(markup).not.toMatch(/NaN|undefined|Infinity/);
  });

  it('시간표 — 장면마다 길이가 있고, 한 상은 그릇이 많을수록·견줄 상이 있을수록 길다', () => {
    const timeline = buildTimeline(variantTableStory);
    expect(timeline.chapters).toHaveLength(scenes.length);
    for (const c of timeline.chapters) expect(c.duration).toBeGreaterThan(60);
    const bare = { ...usual, note: null };
    expect(chapterFrames(variantTableStory, bare)).toBeGreaterThan(chapterFrames(variantTableStory, { ...bare, versus: null }));
    expect(chapterFrames(variantTableStory, { ...bare, versus: null })).toBeGreaterThan(chapterFrames(variantTableStory, { ...bare, versus: null, dishes: bare.dishes.slice(0, 3) }));
  });

  it('자리 — 그릇은 서로 겹치지 않고 쟁반 안에 놓인다(여섯 그릇에 아주 큰 값과 작은 값이 섞여도), 그릇의 넓이는 값에 비례한다', () => {
    for (const scene of [usual, dense, unknown, three]) {
      const L = spreadLayout(scene, scale);
      for (const spots of [L.even, L.sized]) {
        expect(spots).toHaveLength(scene.dishes.length);
        spots.forEach((a, i) => {
          expect(a.x - a.r, scene.title).toBeGreaterThanOrEqual(-0.5);
          expect(a.x + a.r, scene.title).toBeLessThanOrEqual(L.inner.w + 0.5);
          expect(a.y - a.r, scene.title).toBeGreaterThanOrEqual(-0.5);
          expect(a.y + a.r, scene.title).toBeLessThanOrEqual(L.inner.h + 0.5);
          for (const b of spots.slice(i + 1)) expect(Math.hypot(b.x - a.x, b.y - a.y), scene.title).toBeGreaterThanOrEqual(a.r + b.r);
        });
      }
      // 쟁반 아래에 합계 묶음, 그 아래 덧말 — 화면 안에서 끝난다.
      expect(L.tray.y + L.tray.h).toBeLessThan(L.blockTop);
      expect(L.blockTop + SPREAD_MAP.blockH).toBeLessThanOrEqual(L.note.h ? L.note.top : 1880);
    }
    // 넓이가 값에 비례 — 가장 작은 크기(rMin)에 걸리지 않은 두 그릇의 반지름 비는 값의 제곱근 비.
    const d = spreadLayout(dense, scale);
    expect((d.sized[5]!.r / d.sized[3]!.r) ** 2).toBeCloseTo(66 / 46.8, 5);
    // 아주 작은 값(나물 0.4g)과 값을 모르는 그릇은 가장 작은 크기.
    expect(d.sized[2]!.r).toBe(SPREAD_MAP.rMin);
    const u = spreadLayout(unknown, scale);
    expect(u.sized[1]!.r).toBe(SPREAD_MAP.rMin);
    // 그릇 크기의 잣대는 편 전체가 같이 쓴다(가장 큰 그릇이 잣대) — 장면이 달라도 값이 같으면 그릇이 같고, 값이 절반이면 넓이가 절반.
    expect(scale.max).toBe(66);
    expect(d.sized[5]!.r).toBeCloseTo(scale.rMax, 5);
    const a = spreadLayout(usual, scale);
    expect((a.sized[4]!.r / d.sized[5]!.r) ** 2).toBeCloseTo(33 / 66, 5);
    expect(a.sized[0]!.r).toBeCloseTo(u.sized[0]!.r, 5);
    // 값을 아는 그릇이 없으면 잣대도 없다(모두 가장 작은 크기).
    expect(spreadScale({ scenes: [] }, 'g')).toEqual({ max: 0, rMax: 0 });
    // 처음 모습은 실제 상처럼 — 그릇이 모두 같은 크기.
    expect(new Set(a.even.map((s) => Math.round(s.r))).size).toBe(1);
  });
});

describe('자리 계산', () => {
  it('막대 — 넷이고 덧말·각주가 길어도 마지막 줄이 아래 쪽지 위에서 끝나고, 쪽지는 무대 안에서 끝난다', () => {
    for (const bars of [2, 3, 4]) {
      for (const [noteLines, footLines] of [[0, 0], [2, 0], [2, 1], [4, 2]] as const) {
        const L = barsLayout(bars, noteLines, footLines);
        const lastRowEnd = BARS.TOP + (bars - 1) * L.rowH + L.barTop + L.barH + 56; // 띠 + 옆 값 한 줄
        if (noteLines || footLines) expect(lastRowEnd, `막대 ${bars} · 덧말 ${noteLines} · 각주 ${footLines}`).toBeLessThanOrEqual(L.noteTop);
        const end = footLines ? L.footTop + cardHeight(footLines, TYPE.foot) : L.noteTop + (noteLines ? cardHeight(noteLines, BARS.NOTE_SIZE) : 0);
        expect(end).toBeLessThanOrEqual(STAGE_BOTTOM + 0.5);
        // 줄 사이 — 다음 줄의 값 쪽지(오른쪽)는 앞 줄의 띠 아래에서 시작하고, 앞 줄의 옆 값 글(왼쪽)은 다음 줄 이름표 위에서 끝난다.
        expect(L.rowH + L.barTop - 8 - L.paperH).toBeGreaterThanOrEqual(L.barTop + L.barH + 8);
        expect(L.rowH).toBeGreaterThanOrEqual(L.barTop + L.barH + 50);
      }
    }
    // 막대가 둘이면 띠·숫자를 키운다.
    expect(barsLayout(2, 2, 0).numSize).toBeGreaterThan(barsLayout(3, 2, 0).numSize);
  });

  it('줄 세우기 — 일곱 줄에 잣대·덧말·각주가 다 있어도 마지막 줄이 아래 쪽지 위에서 끝나고, 이름·값·단위 글씨가 하한을 지킨다', () => {
    for (const rows of [4, 5, 6, 7]) {
      for (const basis of [false, true]) {
        for (const [noteLines, footLines] of [[0, 0], [2, 0], [3, 0], [2, 2], [4, 2]] as const) {
          const L = lineupLayout(rows, basis, noteLines, footLines);
          const where = `줄 ${rows} · 잣대 ${basis} · 덧말 ${noteLines} · 각주 ${footLines}`;
          const lastEnd = L.top + (rows - 1) * L.rowH + L.cardH;
          expect(lastEnd, where).toBeLessThanOrEqual(noteLines || footLines ? L.noteTop : STAGE_BOTTOM);
          const end = footLines ? L.footTop + cardHeight(footLines, TYPE.foot) : L.noteTop + (noteLines ? cardHeight(noteLines, LINEUP.NOTE_SIZE) : 0);
          expect(end, where).toBeLessThanOrEqual(STAGE_BOTTOM + 0.5);
          expect(L.labelSize, where).toBeGreaterThanOrEqual(TYPE.sub);
          expect(L.numSize, where).toBeGreaterThanOrEqual(TYPE.body);
          expect(L.numSize * lineupUnitScale(L.numSize), where).toBeGreaterThanOrEqual(TYPE.foot - 0.01);
          // 이름 한 줄 + 틈 + 막대가 종이 띠 안에 든다.
          expect(L.padY * 2 + L.labelSize * 1.2 + L.gap + L.barH, where).toBeLessThanOrEqual(L.cardH + 0.5);
        }
      }
    }
    // 줄이 적으면 띠와 숫자를 키운다.
    expect(lineupLayout(4, true, 2, 0).numSize).toBeGreaterThan(lineupLayout(7, true, 2, 0).numSize);
  });

  it('제목 — 두 줄까지는 기본 크기, 한도(32자)까지 길어도 제목 띠가 무대(600) 위에서 끝난다', () => {
    expect(headingSize('하루 나트륨, 이보다 적게')).toBe(108);
    const long = '가나다라 마바사 아자차카 타파하 가나다라 마바사 아자차카';
    expect(long.length).toBeGreaterThanOrEqual(30);
    expect(long.length).toBeLessThanOrEqual(32);
    expect(headingSize(long)).toBeLessThan(108);
    expect(headingBottom(long)).toBeLessThan(600);
  });

  it('글 맞추기 — 너비에 들 때까지 줄이되 하한 아래로는 안 줄이고, 줄 수를 넘으면 말줄임표', () => {
    expect(fitSize('짧은 이름', 44, 600, 30)).toBe(44);
    const size = fitSize('이름이 아주 긴 재료 한 줄에 다 들어가는지 보는 이름', 44, 600, 30);
    expect(size).toBeLessThan(44);
    expect(size).toBeGreaterThanOrEqual(30);
    expect(textWidth('가나다', 40)).toBeCloseTo(114);
    expect(clipLines(['한 줄', '두 줄.', '세 줄'], 2)).toEqual(['한 줄', '두 줄…']);
    expect(clipLines(['한 줄'], 2)).toEqual(['한 줄']);
  });
});

describe('기준 대비 % 글', () => {
  it('기준 숫자가 하나이고 내 기준과 같으면 기준의 N%, 다르거나 여럿이면(남·여) 내 기준을 밝힌다 — 글로 보기와 영상이 같이 쓴다', () => {
    expect(ownStandardText(136, 2300, '2,300mg', [2300])).toBe('기준의 136%');
    expect(ownStandardText(105, 2100, '2,100mg', [2300])).toBe('내 기준 2,100mg의 105%');
    expect(ownStandardText(35, 30, '30g', [30, 20])).toBe('내 기준 30g의 35%');
    // 내 기준을 모르면(통계가 주지 않았다) 지어내지 않는다.
    expect(ownStandardText(80, null, null, [30, 20])).toBe('기준의 80%');
    // 장면에 기준 숫자가 없으면 무엇의 % 인지 알 수 없으니 내 기준을 밝힌다.
    expect(ownStandardText(80, 25, '25g', [])).toBe('내 기준 25g의 80%');
  });
});

describe('글꼴 주소', () => {
  it('영상이 미리 받는 원티드 산스 주소는 식단 화면이 붙이는 주소와 같다(다르면 같은 글꼴을 두 번 받는다)', () => {
    expect(FONT_STYLESHEETS.wanted).toBe(WANTED_SANS_CSS);
  });
});
