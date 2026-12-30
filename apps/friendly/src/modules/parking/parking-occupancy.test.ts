import { PrismaClient, type Prisma } from '@prisma/client';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { useSchemaDatabase } from '../../test-utils/schema-db.js';
import type { IsolatedDatabase } from '../../test-utils/temp-db.js';
import { saveOccupancy } from './parking-live.service.js';

// 주차 혼잡 이력 저장 — 여러 곳을 한 문장으로 쌓는다(거래로 묶으면 충전기 상태 저장과 서로를 막는다).

let db: IsolatedDatabase;
let prisma: PrismaClient<Prisma.PrismaClientOptions, 'query'>;
const sent: string[] = [];
beforeAll(() => {
  db = useSchemaDatabase();
  prisma = new PrismaClient({ datasourceUrl: db.url, log: [{ emit: 'event', level: 'query' }] });
  prisma.$on('query', (e) => sent.push(e.query.trim().slice(0, 11)));
});
afterAll(async () => {
  await prisma?.$disconnect();
  db?.restore();
});
beforeEach(async () => {
  await prisma.parkingOccupancyStat.deleteMany();
});

// 한국 시각 목요일 09:00.
const AT = new Date('2026-12-31T00:00:00Z');
const later = (min: number) => new Date(AT.getTime() + min * 60_000);
const rows = () => prisma.parkingOccupancyStat.findMany({ orderBy: { key: 'asc' } });

describe('saveOccupancy', () => {
  it('곳마다 한 칸 — 점유율은 1.5 에서 자르고 만차(97% 이상)를 센다', async () => {
    await saveOccupancy(prisma, [{ key: 'a', rate: 0.5 }, { key: 'b', rate: 2 }, { key: 'c', rate: -1 }], AT);
    expect(await rows()).toMatchObject([
      { key: 'a', dow: 4, hour: 9, samples: 1, occSum: 0.5, fullCount: 0, updatedAt: AT },
      { key: 'b', samples: 1, occSum: 1.5, fullCount: 1 },
      { key: 'c', samples: 1, occSum: 0, fullCount: 0 },
    ]);
  });
  it('다음 회차는 같은 칸에 더하고, 4분 안에 다시 오면 더하지 않는다', async () => {
    await saveOccupancy(prisma, [{ key: 'a', rate: 0.5 }], AT);
    await saveOccupancy(prisma, [{ key: 'a', rate: 1 }, { key: 'b', rate: 0.25 }], later(1));
    expect(await rows()).toMatchObject([{ key: 'a', samples: 1, occSum: 0.5 }, { key: 'b', samples: 1 }]);
    await saveOccupancy(prisma, [{ key: 'a', rate: 1 }], later(5));
    expect((await rows())[0]).toMatchObject({ samples: 2, occSum: 1.5, fullCount: 1, updatedAt: later(5) });
  });
  it('여러 곳이어도 문장 하나이고 거래로 묶지 않는다', async () => {
    await saveOccupancy(prisma, [], AT);
    sent.length = 0;
    await saveOccupancy(prisma, Array.from({ length: 600 }, (_, i) => ({ key: `k${i}`, rate: 0.5 })), AT);
    expect(await prisma.parkingOccupancyStat.count()).toBe(600);
    // BEGIN·COMMIT 없이 INSERT 하나(뒤는 위 count).
    expect(sent.filter((q) => !q.startsWith('SELECT'))).toEqual(['INSERT INTO']);
  });
});
