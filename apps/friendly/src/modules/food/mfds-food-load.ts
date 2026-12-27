import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { Prisma, type PrismaClient } from '@prisma/client';
import { createShadowTable, dropShadowTable, swapShadowTable } from '../../lib/shadow-table.js';
import { toMfdsFoodRow, type MfdsFoodRow } from './mfds-food.js';

// 받은 쪽 파일(fetch:mfds-foods) → mfds_foods 전량 교체(load:mfds-foods). 상가·집값 통계와 같은 섀도 표 교체라 서버가
// 켜져 있어도 쓰기 잠금은 묶음마다 짧게 + 바꿔 끼우는 몇 초만 잡는다. 중간에 실패하면 이전 적재본이 그대로다.

const TABLE = 'mfds_foods';
const INSERT_ROWS = 500;
const COLUMNS = [
  'foodCd',
  'name',
  'nameNorm',
  'baseNorm',
  'dbClass',
  'repName',
  'category',
  'maker',
  'basisUnit',
  'kcal',
  'carbG',
  'proteinG',
  'fatG',
  'sugarG',
  'sodiumMg',
  'packAmount',
  'refAmount',
  'refText',
  'reportNo',
  'updatedOn',
  'loadRun',
] as const;

export interface MfdsSnapshotMeta {
  totalCount: number;
  pages: number;
  complete: boolean;
}

export interface MfdsSnapshot {
  meta: MfdsSnapshotMeta;
  /** 받은 행 수(중복 FOOD_CD 포함)·그룹별 수. */
  received: number;
  groups: Record<string, number>;
  /** 적재할 가공식품 행(FOOD_CD 하나에 한 행). */
  rows: MfdsFoodRow[];
  /** 기준량이 100g·100mL 가 아니거나 열량이 없어 뺀 가공식품 행. */
  skipped: number;
}

interface PageFile {
  fields: string[];
  rows: (string | null)[][];
}

/** 다 받은 묶음 폴더 중 가장 최근(YYYYMMDD 이름). 없으면 null. */
export const latestCompleteSnapshot = (root: string): string | null => {
  if (!existsSync(root)) return null;
  const dirs = readdirSync(root)
    .filter((n) => /^\d{8}$/.test(n))
    .sort()
    .reverse();
  for (const d of dirs) {
    const meta = readSnapshotMeta(join(root, d));
    if (meta?.complete) return join(root, d);
  }
  return null;
};

export const readSnapshotMeta = (dir: string): MfdsSnapshotMeta | null => {
  const file = join(dir, 'meta.json');
  return existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as MfdsSnapshotMeta) : null;
};

/** 묶음 폴더의 쪽 파일을 모두 읽는다. 가공식품 행만 남기고 같은 FOOD_CD 는 뒤의 것으로. */
export const readMfdsSnapshot = (dir: string): MfdsSnapshot => {
  const meta = readSnapshotMeta(dir);
  if (!meta) throw new Error(`meta.json 이 없다: ${dir}`);
  const files = readdirSync(dir)
    .filter((n) => /^p\d{4}\.json\.gz$/.test(n))
    .sort();
  const byCode = new Map<string, MfdsFoodRow>();
  const groups: Record<string, number> = {};
  let received = 0;
  let skipped = 0;
  for (const f of files) {
    const page = JSON.parse(gunzipSync(readFileSync(join(dir, f))).toString('utf8')) as PageFile;
    for (const values of page.rows) {
      received += 1;
      const item: Record<string, unknown> = {};
      page.fields.forEach((field, i) => {
        item[field] = values[i];
      });
      const group = String(item['DB_GRP_NM'] ?? '(없음)');
      groups[group] = (groups[group] ?? 0) + 1;
      const row = toMfdsFoodRow(item);
      if (row) byCode.set(row.foodCd, row);
      else if (group === '가공식품') skipped += 1;
    }
  }
  return { meta, received, groups, rows: [...byCode.values()], skipped };
};

/** 표를 통째로 바꾼다. 반환: 넣은 행 수. */
export const replaceMfdsFoods = async (
  prisma: PrismaClient,
  rows: readonly MfdsFoodRow[],
  loadRun: string,
  onProgress?: (inserted: number) => void,
): Promise<number> => {
  const shadow = await createShadowTable(prisma, TABLE);
  const next = Prisma.raw(`"${shadow.name}"`);
  const columns = Prisma.raw(COLUMNS.map((c) => `"${c}"`).join(', '));
  let inserted = 0;
  try {
    for (let i = 0; i < rows.length; i += INSERT_ROWS * 10) {
      const stmts: Prisma.PrismaPromise<number>[] = [];
      const block = rows.slice(i, i + INSERT_ROWS * 10);
      for (let j = 0; j < block.length; j += INSERT_ROWS) {
        const values = block
          .slice(j, j + INSERT_ROWS)
          .map((r) => Prisma.sql`(${Prisma.join(COLUMNS.map((c) => (c === 'loadRun' ? loadRun : r[c])))})`);
        stmts.push(prisma.$executeRaw`INSERT INTO ${next} (${columns}) VALUES ${Prisma.join(values)}`);
      }
      await prisma.$transaction(stmts);
      inserted += block.length;
      onProgress?.(inserted);
    }
    await swapShadowTable(prisma, TABLE, shadow);
  } catch (e) {
    await dropShadowTable(prisma, shadow);
    throw e;
  }
  return inserted;
};
