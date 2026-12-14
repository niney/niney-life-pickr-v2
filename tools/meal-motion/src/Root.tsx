import { Composition } from 'remotion';
import { StoryVideo, type StoryVideoProps } from '../../../apps/web/src/routes/meal-story/motion/StoryVideo';
import { variantChalkStory, variantMine, variantPixelStory, variantRouteStory, variantStory, variantTableStory } from '../../../apps/web/src/routes/meal-story/motion/storyFixture';
import { FPS, H, W } from '../../../apps/web/src/routes/meal-story/motion/theme';
import { buildTimeline } from '../../../apps/web/src/routes/meal-story/motion/timeline';
import { POSTER, Poster } from './Poster';
import { PropsSheet } from './PropsSheet';

// 영상 한 편 = 스토리 한 편. 입력은 --props 로 받는 JSON(pnpm --filter friendly export:meal-story 가 쓴다 — 서버가 계산한
// 숫자 그대로). 길이는 원고 장면으로 정한다(웹 재생기와 같은 시간표).
const placeholder: StoryVideoProps = {
  story: {
    slug: 'placeholder',
    status: 'draft',
    title: '건강식단 스토리',
    summary: '',
    topic: { nutrient: 'sodium', direction: 'reduce' },
    look: 'paper',
    publishedAt: null,
    reviewedAt: null,
    coverUrl: null,
    scenes: [
      { type: 'cover', kicker: '건강식단', title: '--props 로 스토리 JSON 을 주세요', subtitle: 'pnpm --filter friendly export:meal-story', image: null },
      { type: 'outro', title: '끝', text: null, actions: [] },
    ],
    recipe: null,
    sources: [],
  },
  mine: null,
  loggedIn: false,
  dark: false,
};

export const Root = () => (
  <>
    <Composition
      id="MealStory"
      component={StoryVideo}
      width={W}
      height={H}
      fps={FPS}
      durationInFrames={buildTimeline(placeholder.story).total}
      defaultProps={placeholder}
      calculateMetadata={({ props }) => ({ durationInFrames: buildTimeline(props.story).total })}
    />
    {/* 변형 점검 — 첫 편에 없는 모양(사진·값 없음·소품 없음·한도까지 찬 줄 수)을 모은 가짜 원고. 장면 틀을 고치면 이것도 본다.
        npx remotion render src/index.ts Variants out/frames-variants --sequence --every-nth-frame=6 --image-format=jpeg --scale=0.5 */}
    <Composition
      id="Variants"
      component={StoryVideo}
      width={W}
      height={H}
      fps={FPS}
      durationInFrames={buildTimeline(variantStory).total}
      defaultProps={{ story: variantStory, mine: variantMine, loggedIn: true, dark: false }}
    />
    {/* 칠판 메뉴판 그림체의 변형 점검 — 같은 가짜 원고에서 칠판이 그리는 장면만. */}
    <Composition
      id="VariantsChalk"
      component={StoryVideo}
      width={W}
      height={H}
      fps={FPS}
      durationInFrames={buildTimeline(variantChalkStory).total}
      defaultProps={{ story: variantChalkStory, mine: variantMine, loggedIn: true, dark: false }}
    />
    {/* 노선도 그림체의 변형 점검 — 노선도가 그리는 장면과 따라가기의 여러 모양(정류장 넷·견줄 하루·값 없음·둘뿐). */}
    <Composition
      id="VariantsRoute"
      component={StoryVideo}
      width={W}
      height={H}
      fps={FPS}
      durationInFrames={buildTimeline(variantRouteStory).total}
      defaultProps={{ story: variantRouteStory, mine: variantMine, loggedIn: true, dark: false }}
    />
    {/* 밥상 그림체의 변형 점검 — 밥상이 그리는 장면과 한 상의 여러 모양(그릇 여섯·견줄 상·값 없음·셋뿐). */}
    <Composition
      id="VariantsTable"
      component={StoryVideo}
      width={W}
      height={H}
      fps={FPS}
      durationInFrames={buildTimeline(variantTableStory).total}
      defaultProps={{ story: variantTableStory, mine: variantMine, loggedIn: true, dark: false }}
    />
    {/* 도트 블록 그림체의 변형 점검 — 도트 블록이 그리는 장면과 칸 채우기의 여러 모양(따로 세는 판 여섯·판을 넘는 항목·쌓는 판·백 칸·값 없음). */}
    <Composition
      id="VariantsPixel"
      component={StoryVideo}
      width={W}
      height={H}
      fps={FPS}
      durationInFrames={buildTimeline(variantPixelStory).total}
      defaultProps={{ story: variantPixelStory, mine: variantMine, loggedIn: true, dark: false }}
    />
    {/* 그림 표지(가로 한 장) — 사진 표지가 없는 편의 목록 카드·공유 미리보기. npm run poster -- out/<slug>.json */}
    <Composition id="Poster" component={Poster} width={POSTER.w} height={POSTER.h} fps={FPS} durationInFrames={1} defaultProps={placeholder} />
    {/* 소품 점검(한 장) */}
    <Composition id="Props" component={PropsSheet} width={W} height={H} fps={FPS} durationInFrames={1} />
  </>
);
