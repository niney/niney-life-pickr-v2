import type { MealStorySceneType } from '@repo/api-contract';
import type { ChapterContext } from '../types';
import { PixelBoard } from './PixelBoard';
import { PixelCover } from './PixelCover';
import { PixelList } from './PixelList';
import { PixelOutro } from './PixelOutro';
import { PixelStat } from './PixelStat';

/** 도트 블록 그림체의 장면 하나 — 그리는 장면 목록은 pixelLayout 의 pixelDraws(못 그리는 장면은 null). */
export const PixelChapter = ({ scene, ctx }: { scene: MealStorySceneType; ctx: ChapterContext }) => {
  switch (scene.type) {
    case 'cover':
      return <PixelCover scene={scene} ctx={ctx} />;
    case 'stat':
      return <PixelStat scene={scene} ctx={ctx} />;
    case 'board':
      return <PixelBoard scene={scene} ctx={ctx} />;
    case 'list':
      return <PixelList scene={scene} ctx={ctx} />;
    case 'outro':
      return <PixelOutro scene={scene} ctx={ctx} />;
    default:
      return null;
  }
};
