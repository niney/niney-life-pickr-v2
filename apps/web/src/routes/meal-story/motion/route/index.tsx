import type { MealStorySceneType } from '@repo/api-contract';
import type { ChapterContext } from '../types';
import { RouteCover } from './RouteCover';
import { RouteJourney } from './RouteJourney';
import { RouteList } from './RouteList';
import { RouteOutro } from './RouteOutro';
import { RouteStat } from './RouteStat';

/** 노선도 그림체의 장면 하나 — 그리는 장면 목록은 routeLayout 의 routeDraws(못 그리는 장면은 null). */
export const RouteChapter = ({ scene, ctx }: { scene: MealStorySceneType; ctx: ChapterContext }) => {
  switch (scene.type) {
    case 'cover':
      return <RouteCover scene={scene} ctx={ctx} />;
    case 'stat':
      return <RouteStat scene={scene} ctx={ctx} />;
    case 'journey':
      return <RouteJourney scene={scene} ctx={ctx} />;
    case 'list':
      return <RouteList scene={scene} ctx={ctx} />;
    case 'outro':
      return <RouteOutro scene={scene} ctx={ctx} />;
    default:
      return null;
  }
};
