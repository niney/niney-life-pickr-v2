import { Fragment } from 'react';
import type { MealStorySceneType, MealStoryType } from '@repo/api-contract';
import { AbsoluteFill } from 'remotion';
import { TransitionSeries, linearTiming } from '@remotion/transitions';
import { slide } from '@remotion/transitions/slide';
import { wipe } from '@remotion/transitions/wipe';
import { ChalkChapter } from './chalk';
import { CHALK, chalkDraws } from './chalk/chalkLayout';
import { ChapterBars } from './ChapterBars';
import { ChapterCover } from './ChapterCover';
import { ChapterIngredients } from './ChapterIngredients';
import { ChapterLineup } from './ChapterLineup';
import { ChapterList } from './ChapterList';
import { ChapterNutrition } from './ChapterNutrition';
import { ChapterOutro } from './ChapterOutro';
import { ChapterStat } from './ChapterStat';
import { ChapterStep } from './ChapterStep';
import { Grain } from './paper/kit';
import { PaperShadow } from './paper/shadow';
import { paperPalette } from './paper/palette';
import { PixelChapter } from './pixel';
import { PIXEL, pixelDraws } from './pixel/pixelLayout';
import { RouteChapter } from './route';
import { ROUTE, routeDraws } from './route/routeLayout';
import { TableChapter } from './table';
import { TABLE, tableDraws } from './table/tableLayout';
import { TRANSITION_FRAMES, balanceLineup, buildTimeline, diveLineup, isSaltSpoonScene, swapLineup } from './timeline';
import { FONT } from './theme';
import type { ChapterContext, MotionMine } from './types';

// 스토리 한 편 = 영상 한 편. 장면(원고 scenes)마다 장면 틀 하나를 그려 이어 붙이고, 사이는 종이 한 장이 밀려 들어오는 전환.
// 그림체는 종이 오리기(motion/paper — 찢긴 색종이·테이프·손글씨 제목·얼굴 있는 소품)가 기본이고, 원고가 look: "chalk" 를 고르면
// 칠판 메뉴판(motion/chalk), "route" 를 고르면 노선도(motion/route), "table" 을 고르면 밥상(motion/table), "pixel" 을 고르면
// 도트 블록(motion/pixel). 장면 시각표(timeline.ts)는 같이 쓴다.
// 웹 재생기(@remotion/player)와 MP4 렌더 도구(tools/meal-motion)가 같은 컴포넌트를 쓴다 — 숫자는 모두 서버 응답.
// type 별칭이어야 Remotion 컴포지션 props(Record<string, unknown>)에 맞는다.
export type StoryVideoProps = {
  story: MealStoryType;
  mine: MotionMine | null;
  loggedIn: boolean;
  dark: boolean;
};

// 전환 — 새 종이가 오른쪽·아래에서 번갈아 밀려 들어온다. 칠판은 지우개가 지나가듯 왼쪽에서 닦인다(같은 칠판 위라 글만 지워진다).
// 노선도는 다음 역으로 가듯 늘 오른쪽에서, 밥상은 다음 상이 차려지듯 늘 아래에서 밀려 들어온다. 도트 블록은 블록이 떨어지듯
// 다음 장면이 위에서 내려온다.
const transitionAt = (i: number, look: MealStoryType['look']) => {
  const timing = linearTiming({ durationInFrames: TRANSITION_FRAMES });
  if (look === 'chalk') return <TransitionSeries.Transition presentation={wipe({ direction: 'from-left' })} timing={timing} />;
  if (look === 'pixel') return <TransitionSeries.Transition presentation={slide({ direction: 'from-top' })} timing={timing} />;
  const fromRight = look === 'route' || (look === 'paper' && i % 2 === 0);
  return <TransitionSeries.Transition presentation={slide({ direction: fromRight ? 'from-right' : 'from-bottom' })} timing={timing} />;
};

/** 장면 하나 — 원고 장면 종류에 맞는 장면 틀(장면 그림 테스트도 이것으로 그린다). */
export const Chapter = (props: { scene: MealStorySceneType; ctx: ChapterContext; saltSpoon: boolean }) => (
  <PaperShadow.Provider value={props.ctx.pal.shadow}>
    <ChapterBody {...props} />
  </PaperShadow.Provider>
);

const ChapterBody = ({ scene, ctx, saltSpoon }: { scene: MealStorySceneType; ctx: ChapterContext; saltSpoon: boolean }) => {
  // 칠판 메뉴판·노선도 그림체 — 그릴 수 있는 장면만(레시피 장면이 섞여 오면 그 장면은 종이 오리기로).
  if (ctx.story.look === 'chalk' && chalkDraws(scene)) return <ChalkChapter scene={scene} ctx={ctx} />;
  if (ctx.story.look === 'route' && routeDraws(scene)) return <RouteChapter scene={scene} ctx={ctx} />;
  if (ctx.story.look === 'table' && tableDraws(scene)) return <TableChapter scene={scene} ctx={ctx} />;
  if (ctx.story.look === 'pixel' && pixelDraws(scene)) return <PixelChapter scene={scene} ctx={ctx} />;
  switch (scene.type) {
    // 따라가기는 노선도에만, 한 상은 밥상에만, 칸 채우기는 도트 블록에만 틀이 있다 — 다른 그림체의 원고에 섞여 와도(점검이 막는다)
    // 그 그림체로 그린다.
    case 'journey':
      return <RouteChapter scene={scene} ctx={ctx} />;
    case 'spread':
      return <TableChapter scene={scene} ctx={ctx} />;
    case 'board':
      return <PixelChapter scene={scene} ctx={ctx} />;
    // 깊이 내려가기는 영상이 아니라 스크롤해 내려가는 바다 화면이다(MealStorySea) — 영상 도구로 그리면 줄 세우기로 대신한다.
    case 'dive':
      return <ChapterLineup scene={diveLineup(scene)} ctx={ctx} />;
    // 바꿔 보기도 영상이 아니라 재료를 눌러 고르는 냉장고 화면이다(MealStoryFridge) — 영상 도구로 그리면 조합의 열량을 줄 세운다.
    case 'swap':
      return <ChapterLineup scene={swapLineup(scene)} ctx={ctx} />;
    case 'balance':
      return <ChapterLineup scene={balanceLineup(scene)} ctx={ctx} />;
    case 'cover':
      return <ChapterCover scene={scene} ctx={ctx} />;
    case 'stat':
      return <ChapterStat scene={scene} ctx={ctx} saltSpoon={saltSpoon} />;
    case 'bars':
      return <ChapterBars scene={scene} ctx={ctx} />;
    case 'lineup':
      return <ChapterLineup scene={scene} ctx={ctx} />;
    case 'list':
      return <ChapterList scene={scene} ctx={ctx} />;
    case 'ingredients':
      return <ChapterIngredients scene={scene} ctx={ctx} />;
    case 'step':
      return <ChapterStep scene={scene} ctx={ctx} />;
    case 'nutrition':
      return <ChapterNutrition scene={scene} ctx={ctx} />;
    case 'outro':
      return <ChapterOutro scene={scene} ctx={ctx} />;
  }
};

export const StoryVideo = ({ story, mine, loggedIn, dark }: StoryVideoProps) => {
  const timeline = buildTimeline(story);
  const topic = story.topic?.nutrient ?? null;
  const pal = paperPalette(topic, dark);
  const look = story.look;
  const bg = look === 'chalk' ? CHALK.wood : look === 'route' ? ROUTE.bg : look === 'table' ? TABLE.bg : look === 'pixel' ? PIXEL.bg : pal.bg;
  const kicker = story.scenes.find((s) => s.type === 'cover')?.kicker ?? story.title;
  return (
    // 글 기본값을 여기서 고정 — 웹 재생기는 페이지 CSS(줄 높이·낱말 끊기)를 물려받고 MP4 렌더는 브라우저 기본값이라, 정하지
    // 않으면 둘의 줄 높이가 달라 머리말 상자가 제목을 덮었다.
    <AbsoluteFill
      style={{
        backgroundColor: bg,
        color: pal.onBg,
        fontFamily: FONT,
        fontWeight: 400,
        lineHeight: 1.25,
        letterSpacing: 'normal',
        textAlign: 'left',
        wordBreak: 'keep-all',
        overflowWrap: 'anywhere',
      }}
    >
      <TransitionSeries>
        {timeline.chapters.map((ch) => (
          <Fragment key={ch.index}>
            {ch.index > 0 ? transitionAt(ch.index - 1, look) : null}
            <TransitionSeries.Sequence durationInFrames={ch.duration}>
              <AbsoluteFill style={{ backgroundColor: bg }}>
                <Chapter
                  scene={ch.scene}
                  ctx={{ story, pal, kicker, mine, loggedIn, id: `c${ch.index}` }}
                  saltSpoon={isSaltSpoonScene(story, ch.scene)}
                />
              </AbsoluteFill>
            </TransitionSeries.Sequence>
          </Fragment>
        ))}
      </TransitionSeries>
      {/* 종이 결은 종이 오리기에만 — 칠판에는 분필 결이 따로 있고 노선도는 평평하다. */}
      {look === 'paper' ? <Grain /> : null}
    </AbsoluteFill>
  );
};
