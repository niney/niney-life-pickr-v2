import { createRequire } from 'node:module';
import type { PrismaClient } from '@prisma/client';
import type { ReviewEnrichStatusListType, ReviewEnrichStatusQueryType } from '@repo/api-contract';
import type { AiConfigService } from '../ai/ai.config.service.js';
import {
  listPublicPlaces,
  resolveCanonicalMembersByPlaceId,
  resolveCanonicalMembersByRestaurantId,
} from '../restaurant/canonical-members.js';
import { ASPECTS, Bm25, RRF_K, cosine, isJunk, type Aspect, type Polarity } from './retrieval.js';
import { cachedEnrichedCounts, countEnrichedByRestaurant, invalidateEnrichedCounts } from './enriched-counts.js';
import { fetchWithTimeout } from '../../lib/fetch-timeout.js';
import { adapterCache, type AdapterCache } from '../ai/adapter-cache.js';
import { ConcurrencyGate } from '../ai/concurrency-gate.js';

// ─────────────────────────────────────────────────────────────────────────────
// review-search — DB 영속 문맥검색/RAG. vector-lab 프로토타입에서 검증된
// (BM25⊕dense 하이브리드 → listwise LLM 리랭크 → HyDE → RAG ask) 파이프라인을
// 인메모리 캐시 대신 ReviewSummary(embeddingJson/aspectsJson/contextLine)에서
// 로드해 돌린다. 임베딩=로컬 Ollama(bge-m3), 생성/리랭크=ollama-cloud chat.
// ─────────────────────────────────────────────────────────────────────────────

const EMBED_BASE_URL = process.env.OLLAMA_EMBED_BASE_URL?.trim() || 'http://localhost:11434';
const EMBED_MODEL = process.env.OLLAMA_EMBED_MODEL?.trim() || 'bge-m3';
const EMBED_BATCH = 64;
const MAX_CHARS = 2000;
const ENRICH_VERSION = 1; // enrich 프롬프트/모델 변경 시 ↑ → 재enrich 트리거
const ENRICH_BATCH = 12; // enrich LLM 한 호출당 리뷰 수
const ENRICH_CONCURRENCY = 6;
const RERANK_POOL = Number(process.env.RS_RERANK_POOL) || 30; // 리랭크 후보 풀(env 로 A/B 튜닝)
const ASK_EVIDENCE = 6;
// 질문 코퍼스 캐시 — 바이트 상한 + 30분 미사용 만료. 개수(16) 기준이면 큰 가게가 몰릴 때 상한이
// 없고(1,000건급 16곳 ≈ 190MB), TTL 이 없어 한 번 물어본 가게 코퍼스가 재시작까지 상주했다.
const CORPUS_CACHE_MAX_BYTES = 48 * 1024 * 1024;
const CORPUS_CACHE_TTL_MS = 30 * 60_000;
// 코퍼스 1건 바이트 근사 — 벡터(Float32)는 실제 크기, 본문은 UTF-16 + BM25 문서(trigram Map)를
// 글자당 계수로, 항목·Map 고정 오버헤드는 상수로. 실측(1,032건 가게)으로 맞춘 값이다.
const CORPUS_BYTES_PER_CHAR = 40;
const CORPUS_ITEM_OVERHEAD_BYTES = 400;
// 공개 질문 답변 캐시 — (가게, 코퍼스 버전, 정규화 질문) 키. 예시 칩처럼 같은 질문이 반복되면
// 임베딩 1 + LLM 3콜을 건너뛴다. 코퍼스가 바뀌면(enrich) 키가 달라져 자연 무효.
const ASK_CACHE_TTL_MS = 20 * 60_000;
const ASK_CACHE_MAX = 500;
// 질문 경로(리랭크·답변·검증) LLM 동시 호출 상한 — 몰리는 공개 질문이 계정 슬롯을 다 차지해 요약·enrich 를
// 굶기지 않게 로컬에서 한 번 더 묶는다(enrich 는 자체 동시성 ENRICH_CONCURRENCY 로 따로 돈다).
const ASK_CHAT_CONCURRENCY = 4;
// LLM 은 다른 기능과 같은 어댑터(계정 게이트·429 재시도·사용량 텔레메트리)로 부른다. 질문 경로는 chat 설정을
// 그대로 쓰는 'chat:review-qa' 갈래라, 같은 chat 용도 대기열의 요약·enrich 뒤에 줄 서지 않고 계정 슬롯만 함께 다툰다.
// enrich 는 일괄 작업이라 chat 용도 대기열에 그대로 선다.
const ASK_LANE = 'review-qa';

export type SearchMode = 'dense' | 'hybrid' | 'rerank';

export interface SearchHit {
  reviewId: string;
  body: string;
  rating: number | null;
  score: number;
  keyword: boolean;
}
export interface AskResult {
  answer: string;
  confidence: 'high' | 'medium' | 'low' | 'none';
  hyde: string | null;
  citations: SearchHit[];
  // 검증 가드레일 결과. applied=검증 패스 실행됨, dropped=근거 부족으로 제거된 주장.
  verification: { applied: boolean; dropped: string[] } | null;
}
export interface EnrichResult {
  enriched: number; // 이번에 새로 enrich 한 건수
  total: number; // 식당의 enrich 완료(=검색가능) 건수
  ms: number;
}
// SSE 로 push 되는 enrich 진행률 이벤트.
export interface EnrichProgressEvent {
  restaurantId: string;
  processed: number;
  total: number;
  done: boolean;
}

interface CorpusItem {
  reviewId: string;
  body: string;
  rating: number | null;
  // Float32 — 임베딩(bge-m3)은 원래 float32 정밀도라 코사인 순위는 사실상 그대로(차이 ~1e-7),
  // 메모리는 number[](원소당 8B) 대비 절반.
  vec: Float32Array;
}

interface Corpus {
  items: CorpusItem[];
  bm25: Bm25;
}

// 공개 질문 결과 — denied 는 한도 거부 안내(같은 질문으로 합류한 다른 사용자는 자기 한도로 다시 시도).
interface AskOutcome {
  result: AskResult;
  denied: boolean;
}

export interface PublicAskOptions {
  verify?: boolean;
  // 실제 파이프라인(임베딩 + LLM)을 돌리기 직전에만 불린다 — 답변 캐시 적중·같은 질문 합류·
  // 준비 안 됨은 부르지 않는다(한도 소비 없음). AskResult 를 돌려주면 그 응답으로 대신한다.
  admit?: () => Promise<AskResult | null>;
}

interface LruCacheCompat<K, V> {
  get(key: K): V | undefined;
  set(key: K, value: V): unknown;
  delete(key: K): boolean;
  readonly size: number;
  readonly calculatedSize?: number;
}

interface LruCacheConstructor {
  new <K, V>(options: {
    max: number;
    maxSize?: number;
    sizeCalculation?: (value: V, key: K) => number;
    ttl?: number;
    updateAgeOnGet?: boolean;
  }): LruCacheCompat<K, V>;
}

const require = createRequire(import.meta.url);
const lruCacheModule = require('lru-cache') as unknown;
const LruCache = (
  typeof lruCacheModule === 'function'
    ? lruCacheModule
    : (lruCacheModule as { LRUCache?: unknown }).LRUCache
) as LruCacheConstructor;

// 코퍼스 바이트 근사(sizeCalculation). lru-cache 는 양의 정수를 요구한다.
export const estimateCorpusBytes = (corpus: { items: ReadonlyArray<CorpusItem> }): number => {
  let bytes = 0;
  for (const c of corpus.items) {
    bytes += c.vec.byteLength + c.body.length * CORPUS_BYTES_PER_CHAR + CORPUS_ITEM_OVERHEAD_BYTES;
  }
  return Math.max(1, Math.ceil(bytes));
};

// 답변 캐시 키의 질문 정규화 — 대소문자·공백·끝 문장부호 차이만 같은 질문으로 본다.
export const normalizeAskQuery = (q: string): string =>
  q
    .normalize('NFC')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(/[\s?!.~…？！。]+$/u, '');

export class ReviewSearchService {
  // restaurantId → 검색 코퍼스(DB enrich 결과 로드, BM25 포함). enrich 시 무효화.
  // 바이트 상한(maxSize) + 미사용 30분 만료 — 개수 백스톱(max)은 작은 가게가 많을 때만 닿는다.
  private corpusCache = new LruCache<string, Corpus>({
    max: 64,
    maxSize: CORPUS_CACHE_MAX_BYTES,
    sizeCalculation: (corpus) => estimateCorpusBytes(corpus),
    ttl: CORPUS_CACHE_TTL_MS,
    updateAgeOnGet: true,
  });
  // 대표 키 → enrich 세대. enrich 가 끝날 때마다 올려 답변 캐시 키를 바꾼다(재enrich 로 임베딩만
  // 바뀌어 검색가능 수가 같은 경우까지 덮는다). 프로세스 메모리라 재시작 시 캐시와 함께 초기화.
  private corpusGeneration = new Map<string, number>();
  private askCache = new LruCache<string, AskResult>({ max: ASK_CACHE_MAX, ttl: ASK_CACHE_TTL_MS });
  private askInflight = new Map<string, Promise<AskOutcome>>();
  private askChatGate = new ConcurrencyGate(ASK_CHAT_CONCURRENCY);
  // enrich 진행 중인 restaurantId → 진행률(processed/total). 상태 뷰 표시 + 중복 트리거 방지
  // + SSE 진행률. app 싱글톤이라 라우트·요약 훅이 같은 상태를 본다.
  private enriching = new Map<string, { processed: number; total: number }>();
  // SSE 구독자 — enrich 진행률 이벤트를 push. 라우트가 onEnrichProgress 로 등록.
  private enrichListeners = new Set<(e: EnrichProgressEvent) => void>();

  constructor(
    private readonly prisma: PrismaClient,
    private readonly aiConfig: AiConfigService,
    // 테스트가 격리된 어댑터 캐시(계정 게이트 레지스트리)를 넣는다. 기본은 앱 공용.
    private readonly deps: { cache?: AdapterCache } = {},
  ) {}

  // enrich 저장은 식당이 여럿이어도 한 번에 한 묶음만. 동시에 쓰면 SQLite 잠금을 기다리는 쓰기가 Prisma 엔진 스레드를
  // 모두 붙잡아, 요약·군집 저장이 커밋하지 못하고 DB 전체가 30초씩 멈춘다(plugins/prisma.ts ENGINE_THREADS 주석).
  // LLM·임베딩 호출은 그대로 동시에 돈다. 앞 묶음이 실패해도 뒤는 이어서 저장한다.
  private lastPersist: Promise<unknown> = Promise.resolve();
  private persistInOrder<T>(write: () => Promise<T>): Promise<T> {
    const current = this.lastPersist.then(write);
    this.lastPersist = current.catch(() => undefined);
    return current;
  }

  // 리뷰가 있는 식당 — 리뷰 많은 순. 드롭다운용.
  async listRestaurants(): Promise<Array<{ id: string; name: string; reviewCount: number }>> {
    const rows = await this.prisma.restaurant.findMany({
      where: { visitorReviews: { some: {} } },
      select: { id: true, name: true, _count: { select: { visitorReviews: true } } },
      orderBy: { visitorReviews: { _count: 'desc' } },
      take: 100,
    });
    return rows.map((r) => ({ id: r.id, name: r.name, reviewCount: r._count.visitorReviews }));
  }

  // ── enrich (관점+문맥+임베딩 생성·영속) ────────────────────────────────────

  // 식당 리뷰 중 enrich 안 된 것을 채운다(on-demand). ReviewSummary 행 기준 —
  // 요약된 리뷰만 검색 코퍼스에 든다(미요약/junk 제외).
  async ensureEnriched(
    restaurantId: string,
    onProgress?: (processed: number, total: number) => void,
  ): Promise<EnrichResult> {
    const start = Date.now();
    // 그 가게(canonical)의 공개 멤버 행 전체를 enrich — 공개 리뷰 탭이 보여주는
    // 통합 코퍼스와 일치(다이닝코드/테이블링 리뷰도 임베딩 생성).
    const members = await resolveCanonicalMembersByRestaurantId(this.prisma, restaurantId);
    const ids = members?.memberIds ?? [restaurantId];
    const key = members?.primaryId ?? restaurantId;
    const pending = await this.prisma.reviewSummary.findMany({
      where: {
        review: { restaurantId: { in: ids } },
        OR: [
          { embeddingJson: null },
          { enrichVersion: null },
          { enrichVersion: { lt: ENRICH_VERSION } },
        ],
      },
      select: { id: true, review: { select: { body: true } } },
    });
    const targets = pending
      .map((p) => ({ id: p.id, body: p.review.body.trim() }))
      .filter((p) => !isJunk(p.body));

    const batches: Array<typeof targets> = [];
    for (let i = 0; i < targets.length; i += ENRICH_BATCH)
      batches.push(targets.slice(i, i + ENRICH_BATCH));

    let enriched = 0;
    onProgress?.(0, targets.length);
    const runBatch = async (batch: typeof targets): Promise<void> => {
      // 1) 관점+문맥 LLM 1콜.
      const meta = await this.extractMeta(batch.map((b) => b.body));
      // 2) (문맥+본문) 임베딩.
      const texts = batch.map((b, j) => `${meta[j]?.context ?? ''} ${b.body}`.trim());
      const vecs = await this.embed(texts);
      // 3) persist — 묶음을 트랜잭션 하나로, 묶음끼리는 차례로.
      await this.persistInOrder(() => this.prisma.$transaction(
        batch.map((b, j) =>
          this.prisma.reviewSummary.update({
            where: { id: b.id },
            data: {
              embeddingJson: JSON.stringify(vecs[j] ?? []),
              aspectsJson: JSON.stringify(meta[j]?.aspects ?? {}),
              contextLine: meta[j]?.context ?? null,
              enrichVersion: ENRICH_VERSION,
            },
          }),
        ),
      ));
      enriched += batch.length;
      onProgress?.(enriched, targets.length); // 배치 완료마다 진행률 보고(SSE/상태용)
    };
    try {
      for (let i = 0; i < batches.length; i += ENRICH_CONCURRENCY) {
        await Promise.all(batches.slice(i, i + ENRICH_CONCURRENCY).map((b) => runBatch(b)));
      }
    } finally {
      // 임베딩을 하나라도 썼으면 상태 목록의 검색 가능 수 캐시를 비운다(중간에 실패해도 쓴 만큼은 반영).
      if (enriched > 0) invalidateEnrichedCounts();
    }

    this.corpusCache.delete(key); // 무효화(대표 키)
    // 임베딩이 실제로 바뀐 경우만 세대를 올려 그 가게의 답변 캐시를 무효화한다.
    if (enriched > 0) this.corpusGeneration.set(key, (this.corpusGeneration.get(key) ?? 0) + 1);
    const total = await this.prisma.reviewSummary.count({
      where: { review: { restaurantId: { in: ids } }, embeddingJson: { not: null } },
    });
    return { enriched, total, ms: Date.now() - start };
  }

  // placeId 기반 enrich — 요약 종료 훅(post-summary)에서 사용. naver placeId 로 식당 해석.
  // 식당 없음(비-naver 등) 이면 no-op. 추적(runTracked)으로 상태 뷰·SSE 에 자동 노출.
  async ensureEnrichedByPlaceId(placeId: string): Promise<void> {
    const members = await resolveCanonicalMembersByPlaceId(this.prisma, placeId);
    if (!members) return;
    await this.runTracked(members.primaryId);
  }

  // restaurantId(임의 소스 행) 기반 enrich — 요약 종료 훅용. 크롤 요약 키가 소스별로
  // 자유형(naver=placeId, diningcode='dc:..', tabling='tb:..')이라 placeId 로는 비-네이버
  // 가 해석 안 됨 → reviewId 에서 푼 restaurantId 로 canonical 을 해석해 모든 소스 커버.
  async ensureEnrichedByRestaurantId(restaurantId: string): Promise<void> {
    const members = await resolveCanonicalMembersByRestaurantId(this.prisma, restaurantId);
    if (!members) return;
    await this.runTracked(members.primaryId);
  }

  // ── enrich 상태 관리 (어드민) ───────────────────────────────────────────────

  // 가게별 enrich 상태(전체/검색가능 건수·진행중). canonical 단위 집계
  // (listPublicPlaces) — 부수 행 중복 없이 통합 코퍼스 기준.
  async enrichStatus(query: ReviewEnrichStatusQueryType): Promise<ReviewEnrichStatusListType> {
    const places = await listPublicPlaces(this.prisma);
    // 검색 가능 수는 30초 캐시(enriched-counts) — 요약 19.8만 건을 매번 다시 세던 것.
    const enrichedBy = await cachedEnrichedCounts(this.prisma);

    let rows = places.map((p) => {
      const enriched = p.memberIds.reduce((s, id) => s + (enrichedBy.get(id) ?? 0), 0);
      const prog = this.enriching.get(p.primaryId);
      return {
        restaurantId: p.primaryId,
        placeId: p.placeId,
        name: p.name,
        totalReviews: p.totalReviews,
        enrichedReviews: enriched,
        ready: enriched > 0,
        inProgress: prog !== undefined,
        progress: prog ? { processed: prog.processed, total: prog.total } : null,
      };
    });
    const totalRestaurants = rows.length;
    const readyCount = rows.filter((r) => r.ready).length;

    const q = query.q?.trim().toLowerCase();
    if (q) rows = rows.filter((r) => r.name.toLowerCase().includes(q));
    // 미완료(검색가능 0) 우선 → 리뷰 많은 순(작업 우선순위).
    rows.sort((a, b) => Number(a.ready) - Number(b.ready) || b.totalReviews - a.totalReviews);

    const total = rows.length;
    const start = (query.page - 1) * query.pageSize;
    return {
      items: rows.slice(start, start + query.pageSize),
      total,
      totalRestaurants,
      readyCount,
      page: query.page,
      pageSize: query.pageSize,
    };
  }

  // SSE 구독 — 라우트가 등록, 해제 함수 반환. enrich 진행률 이벤트를 받는다.
  onEnrichProgress(fn: (e: EnrichProgressEvent) => void): () => void {
    this.enrichListeners.add(fn);
    return () => this.enrichListeners.delete(fn);
  }

  // 단일 식당 백그라운드 enrich(즉시 반환 — HTTP 타임아웃 회피). 이미 진행 중이면 no-op.
  enrichInBackground(restaurantId: string): { started: boolean; inProgress: boolean } {
    const already = this.enriching.has(restaurantId);
    if (!already) void this.runTracked(restaurantId);
    return { started: !already, inProgress: true };
  }

  // 검색가능 0 인 가게 전체를 백그라운드에서 순차 enrich(Ollama 과부하 방지). queued 수 반환.
  // canonical 단위 — 통합 멤버 enrich 수가 0 인 가게의 primary 를 큐잉.
  async enrichAllPendingInBackground(): Promise<{ queued: number }> {
    const places = await listPublicPlaces(this.prisma);
    // 고를 때는 캐시가 아니라 지금 값으로.
    const enrichedBy = await countEnrichedByRestaurant(this.prisma, places.flatMap((p) => p.memberIds));
    const pending = places
      .filter((p) => p.memberIds.reduce((s, id) => s + (enrichedBy.get(id) ?? 0), 0) === 0)
      .map((p) => p.primaryId);
    if (pending.length === 0) return { queued: 0 };
    void (async () => {
      for (const id of pending) await this.runTracked(id); // 순차 — runTracked 가 중복 가드
    })();
    return { queued: pending.length };
  }

  // enrich 를 진행상태(Map)에 등록하고 배치마다 진행률을 emit(SSE)하며 실행. 중복 시 no-op.
  private async runTracked(restaurantId: string): Promise<void> {
    // 진행 상태·SSE 는 대표 키(primary)로 — 어드민 목록이 가게(canonical) 단위라
    // 부수 행으로 트리거돼도 같은 가게로 합쳐 추적된다.
    const members = await resolveCanonicalMembersByRestaurantId(this.prisma, restaurantId);
    const key = members?.primaryId ?? restaurantId;
    if (this.enriching.has(key)) return;
    this.enriching.set(key, { processed: 0, total: 0 });
    this.emitEnrich(key, 0, 0, false);
    let last = { processed: 0, total: 0 };
    try {
      await this.ensureEnriched(key, (processed, total) => {
        last = { processed, total };
        this.enriching.set(key, last);
        this.emitEnrich(key, processed, total, false);
      });
    } catch {
      /* 실패는 상태의 검색가능 수로 드러남 */
    } finally {
      this.enriching.delete(key);
      this.emitEnrich(key, last.processed, last.total, true);
    }
  }

  private emitEnrich(restaurantId: string, processed: number, total: number, done: boolean): void {
    const e: EnrichProgressEvent = { restaurantId, processed, total, done };
    for (const fn of this.enrichListeners) {
      try {
        fn(e);
      } catch {
        /* 리스너 오류 무시 — 다른 구독자 보호 */
      }
    }
  }

  // restaurantId → 검색가능(embeddingJson 채워진) 리뷰 수는 enriched-counts(리뷰 군집과 공용).

  // 배치 리뷰 → 각 {aspects, context} 추출(LLM 1콜).
  private async extractMeta(
    bodies: string[],
  ): Promise<Array<{ aspects: Partial<Record<Aspect, Polarity>>; context: string }>> {
    const list = bodies.map((b, i) => `${i + 1}. ${b.slice(0, 200)}`).join('\n');
    const prompt =
      `다음 ${bodies.length}개 식당 리뷰 각각에 대해 두 가지를 뽑아라.\n` +
      `1) aspects: 평가/언급된 관점만 극성과 함께. 관점(이것만): ${ASPECTS.join(', ')} / 극성: pos|neg|neu (없으면 {}).\n` +
      `2) context: 이 리뷰가 무엇에 대한 평인지 한국어 한 줄(검색용 문맥).\n` +
      `리뷰 순서대로 JSON 배열 [{"aspects":{"맛":"pos"},"context":"..."}, ...].\n\n${list}`;
    const arr =
      await this.chatJson<Array<{ aspects?: Record<string, string>; context?: string }>>(prompt);
    return bodies.map((_, j) => {
      const a = arr?.[j]?.aspects ?? {};
      const clean: Partial<Record<Aspect, Polarity>> = {};
      for (const asp of ASPECTS) {
        const v = a[asp];
        if (v === 'pos' || v === 'neg' || v === 'neu') clean[asp] = v;
      }
      return { aspects: clean, context: (arr?.[j]?.context ?? '').trim() };
    });
  }

  // ── 검색 ──────────────────────────────────────────────────────────────────

  async search(
    restaurantId: string,
    query: string,
    topK: number,
    mode: SearchMode = 'hybrid',
    denseQuery?: string,
  ): Promise<SearchHit[]> {
    const { items, bm25 } = await this.loadCorpus(restaurantId);
    const [qvec] = await this.embed([denseQuery ?? query]);
    if (!qvec) throw new Error('질의 임베딩 실패');

    const scoreMap = bm25.score(query);
    const scored = items.map((c) => ({
      hit: {
        reviewId: c.reviewId,
        body: c.body,
        rating: c.rating,
        score: cosine(qvec, c.vec),
        keyword: scoreMap.has(c.reviewId),
      } satisfies SearchHit,
    }));

    if (mode === 'dense') {
      return scored
        .sort((a, b) => b.hit.score - a.hit.score)
        .slice(0, topK)
        .map((s) => s.hit);
    }

    const denseRank = new Map<string, number>();
    [...scored]
      .sort((a, b) => b.hit.score - a.hit.score)
      .forEach((s, i) => denseRank.set(s.hit.reviewId, i));
    const lexRank = new Map<string, number>();
    [...scoreMap.entries()].sort((a, b) => b[1] - a[1]).forEach(([id], i) => lexRank.set(id, i));
    const hybridRanked = scored
      .map((s) => {
        const dr = denseRank.get(s.hit.reviewId) ?? 9999;
        const lr = lexRank.get(s.hit.reviewId);
        return { hit: s.hit, rrf: 1 / (RRF_K + dr) + (lr !== undefined ? 1 / (RRF_K + lr) : 0) };
      })
      .sort((a, b) => b.rrf - a.rrf)
      .map((s) => s.hit);

    if (mode === 'hybrid') return hybridRanked.slice(0, topK);
    return this.llmRerank(query, hybridRanked.slice(0, RERANK_POOL), topK); // mode==='rerank'
  }

  // ── RAG ─────────────────────────────────────────────────────────────────

  async ask(restaurantId: string, query: string, opts?: { verify?: boolean }): Promise<AskResult> {
    return (await this.askDetailed(restaurantId, query, opts)).result;
  }

  // ask 본문 + 캐시 가능 여부(LLM 일시 실패로 답변·검증이 빠졌으면 false).
  private async askDetailed(
    restaurantId: string,
    query: string,
    opts?: { verify?: boolean },
  ): Promise<{ result: AskResult; cacheable: boolean }> {
    await this.loadCorpus(restaurantId); // enrich 필요 시 에러
    // HyDE 미사용 — A/B(probe:hyde) 측정상 짧은 한국어 리뷰에선 가상 리뷰가 다관점으로
    // 신호를 희석해 dense recall 을 오히려 떨어뜨림(raw 65% vs HyDE 54%). 제거로 품질↑ + 1콜 절감.
    const evidence = await this.search(restaurantId, query, ASK_EVIDENCE, 'rerank');
    if (evidence.length === 0) {
      return {
        result: {
          answer: '관련 리뷰를 찾지 못했습니다.',
          confidence: 'none',
          hyde: null,
          citations: [],
          verification: null,
        },
        cacheable: true,
      };
    }
    const ctx = evidence.map((h, i) => `[${i + 1}] ${h.body.slice(0, 300)}`).join('\n');
    const prompt =
      `아래 리뷰들만 근거로 질문에 한국어로 간결히 답하라. 규칙:\n` +
      `- 리뷰에 없는 내용은 절대 지어내지 말 것. 근거 부족하면 confidence 를 "none"/"low".\n` +
      `- 리뷰에 없는 구체적 한정어(요일·시간대·수치 등, 예: "평일", "20분")를 덧붙이지 말 것. ` +
      `리뷰가 말하지 않은 개별 사실을 리뷰의 말처럼 단정하지 말 것.\n` +
      `- 단, 여러 리뷰의 전반적 경향을 요약·결론짓는 것은 허용(예: "대체로 양이 충분하다는 평이 많다"). ` +
      `근거가 서로 다르면 양쪽을 반영하고, 특정 근거가 반증하는 주장은 하지 말 것.\n` +
      `- 리뷰 문구를 따옴표("")로 인용하지 말고 직접 요약해 전달할 것 (없는 인용문 날조 금지).\n` +
      `- 각 주장 뒤에 근거 리뷰 번호를 [n] 으로 표기(그 번호 리뷰가 실제로 그 내용을 담아야 함).\n\n` +
      `질문: ${query}\n\n리뷰:\n${ctx}\n\n` +
      `JSON {"answer": "...[n]...", "confidence": "high"|"medium"|"low"|"none"}`;
    const parsed = await this.chatJson<{ answer?: string; confidence?: string }>(
      prompt,
      {
        type: 'object',
        properties: {
          answer: { type: 'string' },
          confidence: { enum: ['high', 'medium', 'low', 'none'] },
        },
        required: ['answer', 'confidence'],
      },
      this.askChatGate,
    );
    const c = parsed?.confidence;
    let answer = parsed?.answer?.trim() || '답변 생성 실패 — 근거 리뷰를 참고하세요.';
    let confidence: AskResult['confidence'] =
      c === 'high' || c === 'medium' || c === 'low' || c === 'none' ? c : 'low';

    // 검증 가드레일 — 생성한 답을 claim 단위로 근거 대조. 미지원 주장 제거 + confidence 강등.
    let verification: AskResult['verification'] = null;
    let verified = opts?.verify === false;
    if (opts?.verify !== false) {
      const v = await this.verifyAnswer(query, answer, evidence);
      if (v) {
        verified = true;
        verification = { applied: true, dropped: v.dropped };
        if (v.dropped.length > 0) {
          answer = v.answer || '근거 리뷰에서 확인된 내용이 없습니다.';
          confidence = v.answer ? downgradeConfidence(confidence) : 'none';
        }
      }
    }

    return {
      result: { answer, confidence, hyde: null, citations: evidence, verification },
      // 답변 생성·검증이 LLM 일시 실패로 빠진 결과는 캐시하지 않는다(다음 질문이 다시 시도).
      cacheable: parsed !== null && verified,
    };
  }

  // 검증 패스 — 답변을 사실 단위로 쪼개 각 주장이 근거 리뷰에 실제로 있는지 엄격 대조.
  // 미지원 주장 목록 + 지원되는 내용만 남긴 revisedAnswer 반환. 검증 불가(LLM 실패) 시 null.
  // public — ask() 내부 가드레일 + 평가 하니스(같은 생성에 on/off 격리)에서 사용.
  async verifyAnswer(
    query: string,
    answer: string,
    evidence: SearchHit[],
  ): Promise<{ answer: string; dropped: string[] } | null> {
    const ctx = evidence.map((h, i) => `[${i + 1}] ${h.body.slice(0, 300)}`).join('\n');
    const prompt =
      `질문, 답변, 근거 리뷰가 주어진다. 답변을 사실 단위(claim)로 나누고, 각 claim 을 근거 리뷰와 ` +
      `축자적으로 대조해 검증하라. 규칙(엄격):\n` +
      `- 각 claim 에 대해 뒷받침하는 근거 리뷰 번호(n)와 그 리뷰 속 실제 문구(span)를 찾아라.\n` +
      `- 그 문구가 claim 내용을 직접 담고 있어야 supported=true. 리뷰에 없는 내용을 리뷰가 "말했다/언급했다"고 ` +
      `돌리거나, 추론·과장·일반상식이면 supported=false.\n` +
      `- claim 이 어떤 근거 리뷰와 상충(반증)하면 supported=false.\n` +
      `- 직접적·축자적 근거가 없으면 보수적으로 false. span 을 지어내지 말 것(없으면 "" + false).\n` +
      `- revisedAnswer: 원문 답변에서 supported=false 인 부분만 삭제하고 나머지는 원문 표현 그대로 유지하라` +
      `(인용[n] 유지). 원문에 없는 새 표현·사실·한정어를 절대 추가하지 말 것 — 삭제 위주, 최소한으로만 매끄럽게 ` +
      `다듬기. 남길 게 없으면 빈 문자열.\n\n` +
      `질문: ${query}\n답변: ${answer}\n\n근거 리뷰:\n${ctx}\n\n` +
      `JSON {"claims":[{"text":"...","supported":true|false,"span":"근거 문구 또는 빈 문자열"}], "revisedAnswer":"..."}`;
    const parsed = await this.chatJson<{
      claims?: Array<{ text?: string; supported?: boolean; span?: string }>;
      revisedAnswer?: string;
    }>(
      prompt,
      {
        type: 'object',
        properties: {
          claims: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                text: { type: 'string' },
                supported: { type: 'boolean' },
                span: { type: 'string' },
              },
              required: ['text', 'supported', 'span'],
            },
          },
          revisedAnswer: { type: 'string' },
        },
        required: ['claims', 'revisedAnswer'],
      },
      this.askChatGate,
    );
    if (!parsed?.claims) return null;
    const dropped = parsed.claims
      .filter((cl) => cl.supported === false)
      .map((cl) => (cl.text ?? '').trim())
      .filter(Boolean);
    return { answer: (parsed.revisedAnswer ?? '').trim(), dropped };
  }

  // ── 공개 QA (placeId 기반) ──────────────────────────────────────────────────

  // 공개 상세는 placeId 로 식별. enrich 된 리뷰 수만 센다(LLM 호출 없음).
  // 식당 없음 → null(라우트에서 404). enrich 0건 → ready:false (질문 무의미).
  async qaReady(placeId: string): Promise<{ ready: boolean; count: number } | null> {
    const members = await resolveCanonicalMembersByPlaceId(this.prisma, placeId);
    if (!members) return null;
    const count = await this.prisma.reviewSummary.count({
      where: { review: { restaurantId: { in: members.memberIds } }, embeddingJson: { not: null } },
    });
    return { ready: count > 0, count };
  }

  // 공개 질문 — placeId → 식당 해석 후 ask. 자동 enrich 안 함(비용). 식당 없음 → null.
  // enrich 안 된 식당은 graceful 'none' 으로 안내(에러 대신).
  // 같은 가게·같은 질문은 코퍼스가 그대로인 동안 답변을 재사용하고(캐시), 동시에 들어온 같은
  // 질문은 진행 중 결과에 합류한다. 한도(opts.admit)는 실제로 파이프라인을 돌릴 때만 센다.
  async askByPlaceId(
    placeId: string,
    query: string,
    opts?: PublicAskOptions,
  ): Promise<AskResult | null> {
    const members = await resolveCanonicalMembersByPlaceId(this.prisma, placeId);
    if (!members) return null;
    const ready = await this.prisma.reviewSummary.count({
      where: { review: { restaurantId: { in: members.memberIds } }, embeddingJson: { not: null } },
    });
    if (ready === 0) {
      return {
        answer: '아직 이 식당의 리뷰 분석이 준비되지 않았어요.',
        confidence: 'none',
        hyde: null,
        citations: [],
        verification: null,
      };
    }
    const primaryId = members.primaryId;
    // 코퍼스 버전 = 검색가능 수 + enrich 세대 — 리뷰가 늘거나 재enrich 되면 키가 바뀐다.
    const key = [
      primaryId,
      ready,
      this.corpusGeneration.get(primaryId) ?? 0,
      opts?.verify === false ? 'nv' : 'v',
      normalizeAskQuery(query),
    ].join('\u0000');

    const cached = this.askCache.get(key);
    if (cached) return cached;
    // 진행 중인 같은 질문에 합류한다. 그 질문이 그 사람 한도로 거부됐을 뿐이면, 함께 기다리던 다른 사람이 이미 다시
    // 돌리기 시작했을 수 있어 진행 중을 다시 본다(끝난 run 은 대기자가 깨기 전에 지워져 같은 run 을 다시 보지 않는다).
    // 아무도 없으면 아래에서 내 한도로 직접 돈다.
    for (let joined = this.askInflight.get(key); joined; joined = this.askInflight.get(key)) {
      const outcome = await joined;
      if (!outcome.denied) return outcome.result;
      const after = this.askCache.get(key);
      if (after) return after;
    }

    const run = this.runPublicAsk(key, primaryId, query, opts).finally(() => {
      if (this.askInflight.get(key) === run) this.askInflight.delete(key);
    });
    this.askInflight.set(key, run);
    return (await run).result;
  }

  private async runPublicAsk(
    key: string,
    primaryId: string,
    query: string,
    opts?: PublicAskOptions,
  ): Promise<AskOutcome> {
    const denied = await opts?.admit?.();
    if (denied) return { result: denied, denied: true };
    const { result, cacheable } = await this.askDetailed(primaryId, query, opts);
    if (cacheable) this.askCache.set(key, result);
    return { result, denied: false };
  }

  // ── 내부: 코퍼스 로드 / LLM ────────────────────────────────────────────────

  // DB enrich 결과를 로드해 코퍼스+BM25 구축(캐시). junk 제외 + 본문 dedup.
  // 단일 행이 아니라 그 가게(canonical)의 공개 멤버 행 전체에서 로드 — 공개 리뷰
  // 탭이 보여주는 통합 코퍼스와 동일하게(다이닝코드/테이블링 리뷰 포함). 캐시·
  // 대표 키는 primaryId(placeId 보유 네이버 행).
  private async loadCorpus(restaurantId: string): Promise<Corpus> {
    const members = await resolveCanonicalMembersByRestaurantId(this.prisma, restaurantId);
    const ids = members?.memberIds ?? [restaurantId];
    const key = members?.primaryId ?? restaurantId;
    const cached = this.corpusCache.get(key);
    if (cached) return cached;

    const rows = await this.prisma.reviewSummary.findMany({
      where: { review: { restaurantId: { in: ids } }, embeddingJson: { not: null } },
      select: {
        reviewId: true,
        embeddingJson: true,
        review: { select: { body: true, rating: true } },
      },
    });
    const seen = new Set<string>();
    const items: CorpusItem[] = [];
    for (const r of rows) {
      const body = r.review.body.trim();
      if (isJunk(body) || seen.has(body)) continue;
      seen.add(body);
      items.push({
        reviewId: r.reviewId,
        body,
        rating: r.review.rating,
        vec: Float32Array.from(safeParse<number[]>(r.embeddingJson, [])),
      });
    }
    if (items.length === 0) throw new Error('먼저 리뷰 enrich 를 실행하세요 (ensureEnriched)');
    const entry: Corpus = { items, bm25: new Bm25(items.map((c) => ({ id: c.reviewId, text: c.body }))) };
    this.corpusCache.set(key, entry);
    return entry;
  }

  // 측정·테스트용 — 코퍼스 캐시 개수와 추정 바이트.
  corpusCacheStats(): { entries: number; bytes: number } {
    return { entries: this.corpusCache.size, bytes: this.corpusCache.calculatedSize ?? 0 };
  }

  // 임베딩 엔드포인트(로컬/사이드카 Ollama) 도달성·차원 확인. 배포 preflight·부팅 헬스체크용.
  async embedHealth(): Promise<{
    ok: boolean;
    baseUrl: string;
    model: string;
    dim?: number;
    error?: string;
  }> {
    try {
      const [v] = await this.embed(['헬스체크']);
      if (!v?.length)
        return { ok: false, baseUrl: EMBED_BASE_URL, model: EMBED_MODEL, error: '빈 벡터 응답' };
      return { ok: true, baseUrl: EMBED_BASE_URL, model: EMBED_MODEL, dim: v.length };
    } catch (e) {
      return {
        ok: false,
        baseUrl: EMBED_BASE_URL,
        model: EMBED_MODEL,
        error: e instanceof Error ? e.message : String(e),
      };
    }
  }

  private async embed(texts: string[]): Promise<number[][]> {
    const out: number[][] = [];
    for (let i = 0; i < texts.length; i += EMBED_BATCH) {
      const batch = texts.slice(i, i + EMBED_BATCH).map((t) => t.slice(0, MAX_CHARS) || ' ');
      let res: Response;
      try {
        res = await fetchWithTimeout(
          `${EMBED_BASE_URL}/api/embed`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ model: EMBED_MODEL, input: batch }),
          },
          30_000, // 임베딩 배치 타임아웃 30s — 무기한 매달림 방지.
        );
      } catch (e) {
        // 운영에서 가장 흔한 케이스 — 임베딩 엔드포인트(Ollama) 미실행/미도달.
        throw new Error(
          `임베딩 엔드포인트(${EMBED_BASE_URL})에 연결 실패 — Ollama 가 떠 있고 모델(${EMBED_MODEL})이 ` +
            `pull 되어 있으며 OLLAMA_EMBED_BASE_URL 이 그곳을 가리키는지 확인하세요.`,
          { cause: e },
        );
      }
      if (!res.ok) {
        throw new Error(
          `임베딩 실패 HTTP ${res.status} (${EMBED_BASE_URL}, model=${EMBED_MODEL}): ${(await res.text().catch(() => '')).slice(0, 200)}`,
        );
      }
      const json = (await res.json().catch(() => null)) as { embeddings?: number[][] } | null;
      if (!json?.embeddings || json.embeddings.length !== batch.length) {
        throw new Error('임베딩 응답 비정상');
      }
      out.push(...json.embeddings);
    }
    return out;
  }

  // ollama-cloud chat 호출 — JSON 본문만 견고 파싱(코드펜스 제거). 실패 시 null.
  // gate 를 주면 질문 경로다 — 그 동시성(ASK_CHAT_CONCURRENCY) 안에서 질문 갈래(ASK_LANE)로 부른다.
  private async chatJson<T>(
    prompt: string,
    schema?: Record<string, unknown>,
    gate?: ConcurrencyGate,
  ): Promise<T | null> {
    if (!gate) return this.chatJsonUngated<T>(prompt, schema);
    await gate.acquire();
    try {
      return await this.chatJsonUngated<T>(prompt, schema, ASK_LANE);
    } finally {
      gate.release();
    }
  }

  // 타임아웃은 어댑터 설정(OLLAMA_CLOUD_TIMEOUT_MS, 기본 60초 — 예전 직접 호출과 같다), 429 는 어댑터가 재시도한다.
  private async chatJsonUngated<T>(
    prompt: string,
    schema?: Record<string, unknown>,
    lane?: string,
  ): Promise<T | null> {
    const resolved = await this.aiConfig.getResolved('ollama-cloud', 'chat');
    if (!resolved?.defaultModel) return null;
    try {
      const provider = (this.deps.cache ?? adapterCache).get(resolved, lane ? { lane } : {});
      const result = await provider.complete({
        prompt,
        model: resolved.defaultModel,
        ...(schema ? { format: schema } : {}),
      });
      const content = result.text.replace(/```(?:json)?/gi, '').trim();
      const m = content.match(/[[{][\s\S]*[\]}]/);
      return JSON.parse(m ? m[0] : content) as T;
    } catch {
      return null;
    }
  }

  // listwise LLM 리랭크 — 후보들을 함께 보고 관련도 순 번호 반환. 실패 시 입력 순.
  private async llmRerank(query: string, hits: SearchHit[], topN: number): Promise<SearchHit[]> {
    if (hits.length === 0) return [];
    const list = hits.map((h, i) => `${i + 1}. ${h.body.slice(0, 160)}`).join('\n');
    const prompt =
      `질의: "${query}"\n\n아래 리뷰 중 질의 "의도"에 실제로 부합하는 것을 관련도 높은 순으로 ` +
      `최대 ${topN}개 번호만 골라라. 글자/주제가 아니라 의미로 판단(부정 질의면 칭찬 제외). 없으면 빈 배열.\n\n리뷰:\n${list}`;
    const parsed = await this.chatJson<{ ranking?: number[] } | number[]>(
      prompt,
      {
        type: 'object',
        properties: { ranking: { type: 'array', items: { type: 'number' } } },
        required: ['ranking'],
      },
      this.askChatGate,
    );
    const ranking = Array.isArray(parsed) ? parsed : (parsed?.ranking ?? []);
    const picked: SearchHit[] = [];
    const used = new Set<number>();
    for (const n of ranking) {
      const idx = n - 1;
      const h = hits[idx];
      if (h && !used.has(idx)) {
        used.add(idx);
        picked.push(h);
      }
      if (picked.length >= topN) break;
    }
    if (picked.length === 0) return hits.slice(0, topN);
    for (let i = 0; i < hits.length && picked.length < topN; i += 1) {
      if (!used.has(i)) picked.push(hits[i]!);
    }
    return picked.slice(0, topN);
  }

  // public — ask() 내부 + 평가 하니스(HyDE A/B)에서 사용.
  async hyde(query: string): Promise<string | null> {
    const r = await this.chatJson<{ review?: string }>(
      `식당 리뷰 검색을 돕기 위해, 다음 질문이 찾고자 하는 내용을 담은 가상의 한국어 리뷰를 ` +
        `한두 문장으로 지어내라(검색용). 질문: "${query}"\nJSON {"review": "..."}`,
      { type: 'object', properties: { review: { type: 'string' } }, required: ['review'] },
    );
    return r?.review?.trim() || null;
  }
}

// 검증에서 미지원 주장이 제거됐을 때 confidence 한 단계 강등.
const downgradeConfidence = (c: AskResult['confidence']): AskResult['confidence'] =>
  c === 'high' ? 'medium' : c === 'medium' ? 'low' : c === 'low' ? 'low' : 'none';

const safeParse = <T>(s: string | null, fallback: T): T => {
  if (!s) return fallback;
  try {
    return JSON.parse(s) as T;
  } catch {
    return fallback;
  }
};
