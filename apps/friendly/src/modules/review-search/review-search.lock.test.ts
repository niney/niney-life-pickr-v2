import { PrismaClient } from '@prisma/client';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { useSchemaDatabase } from '../../test-utils/schema-db.js';
import type { IsolatedDatabase } from '../../test-utils/temp-db.js';
import type { AiConfigService } from '../ai/ai.config.service.js';
import { ReviewSearchService } from './review-search.service.js';

// 운영(4코어)에서 DB 가 30초씩 통째로 멈추던 상황(2026-12-23). Prisma 엔진 스레드 수는 코어 수라, 그 수를 4로
// 맞춰야 코어가 많은 PC 에서도 재현된다 — 엔진이 처음 연결될 때 읽으므로 연결 전에 넣는다.
// enrich 가 한 건씩 따로 쓰면 여러 단계 트랜잭션(요약·군집 저장)과 겹칠 때 잠금 대기가 스레드를 모두 붙잡는다.
const previousThreads = process.env.TOKIO_WORKER_THREADS;
process.env.TOKIO_WORKER_THREADS = '4';

const REVIEWS = 144;
let db: IsolatedDatabase;
let prisma: PrismaClient;
let restaurantId = '';

beforeAll(async () => {
  db = useSchemaDatabase();
  prisma = new PrismaClient({ datasourceUrl: `${db.url}?socket_timeout=2&connection_limit=12`, log: [] });
  await prisma.$queryRawUnsafe('PRAGMA journal_mode = WAL');
  const canonical = await prisma.canonicalRestaurant.create({ data: { name: '잠금' } });
  const restaurant = await prisma.restaurant.create({
    data: { sourceId: 'lock-1', placeId: 'lock-1', canonicalId: canonical.id, name: '잠금', rawSourceUrl: 'https://x', snapshotJson: '{}' },
  });
  restaurantId = restaurant.id;
  await prisma.visitorReview.createMany({
    data: Array.from({ length: REVIEWS }, (_, i) => ({ id: `r${i}`, restaurantId, body: `국물이 진하고 양이 많아요 ${i}`, imageUrlsJson: '[]', contentHash: `h${i}` })),
  });
  await prisma.reviewSummary.createMany({ data: Array.from({ length: REVIEWS }, (_, i) => ({ id: `s${i}`, reviewId: `r${i}`, status: 'done' })) });
});

afterAll(async () => {
  await prisma?.$disconnect();
  db?.restore();
  if (previousThreads === undefined) delete process.env.TOKIO_WORKER_THREADS;
  else process.env.TOKIO_WORKER_THREADS = previousThreads;
});
afterEach(() => vi.unstubAllGlobals());

describe('enrich 저장과 여러 단계 트랜잭션이 겹칠 때', () => {
  it('엔진 스레드가 4개여도 잠금으로 실패하지 않고 모두 저장한다', async () => {
    vi.stubGlobal('fetch', async (input: string | URL | Request, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body ?? '{}')) as { input?: string[] };
      const reply = String(input instanceof Request ? input.url : input).endsWith('/api/embed')
        ? { embeddings: (body.input ?? []).map((_, i) => Array.from({ length: 1024 }, (__, k) => Math.sin(i * 13 + k))) }
        : { message: { content: '[]' } };
      return new Response(JSON.stringify(reply), { status: 200, headers: { 'content-type': 'application/json' } });
    });
    const aiConfig = {
      getResolved: async () => ({ provider: 'ollama-cloud', purpose: 'chat', baseUrl: 'http://llm.test', apiKey: 'k', defaultModel: 'm', timeoutMs: 5_000, maxConcurrent: 15, enabled: true, thinking: 'off' }),
    } as unknown as AiConfigService;
    const service = new ReviewSearchService(prisma, aiConfig);

    let running = true;
    let committed = 0;
    // 요약 저장과 같은 꼴 — 단계마다 JS 로 돌아온다.
    const summarize = async (offset: number): Promise<void> => {
      for (let i = offset; running; i += 1) {
        const id = `s${i % REVIEWS}`;
        await prisma.$transaction(async (tx) => {
          await tx.reviewSummary.update({ where: { id }, data: { text: '요약' } });
          await tx.menuMention.deleteMany({ where: { summaryId: id } });
          await tx.reviewTag.deleteMany({ where: { summaryId: id } });
        });
        committed += 1;
        await new Promise((r) => setTimeout(r, 5));
      }
    };
    const others = Promise.all([summarize(0), summarize(70)]);
    others.catch(() => undefined); // 실패는 아래 await 에서 본다
    try {
      await service.ensureEnriched(restaurantId);
    } finally {
      running = false;
    }
    await others;

    expect(committed).toBeGreaterThan(0);
    const rows = await prisma.reviewSummary.findMany({ select: { embeddingJson: true, enrichVersion: true, text: true } });
    expect(rows.filter((r) => r.embeddingJson !== null && r.enrichVersion !== null)).toHaveLength(REVIEWS);
  }, 60_000);
});
