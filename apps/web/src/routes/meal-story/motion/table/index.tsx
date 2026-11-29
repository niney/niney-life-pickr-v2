import type { MealStorySceneType } from '@repo/api-contract';
import type { ChapterContext } from '../types';
import { TableCover } from './TableCover';
import { TableList } from './TableList';
import { TableOutro } from './TableOutro';
import { TableSpread } from './TableSpread';
import { TableStat } from './TableStat';

/** 밥상 그림체의 장면 하나 — 그리는 장면 목록은 tableLayout 의 tableDraws(못 그리는 장면은 null). */
export const TableChapter = ({ scene, ctx }: { scene: MealStorySceneType; ctx: ChapterContext }) => {
  switch (scene.type) {
    case 'cover':
      return <TableCover scene={scene} ctx={ctx} />;
    case 'stat':
      return <TableStat scene={scene} ctx={ctx} />;
    case 'spread':
      return <TableSpread scene={scene} ctx={ctx} />;
    case 'list':
      return <TableList scene={scene} ctx={ctx} />;
    case 'outro':
      return <TableOutro scene={scene} ctx={ctx} />;
    default:
      return null;
  }
};
