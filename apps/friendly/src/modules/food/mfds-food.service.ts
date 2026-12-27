import type { PrismaClient } from '@prisma/client';
import { LRUCache } from 'lru-cache';
import { normalizeTerm } from '../../lib/text.js';
import type { MealServingNutrition } from './food-serving.js';
import {
  makerMatches,
  MFDS_PRODUCT_CLASS,
  productNutrition,
  splitMakerPrefix,
  type MfdsProductRow,
} from './mfds-food.js';

// 식단 이름 → 식약처 가공식품 DB 의 그 제품 값(mfds_foods). 판정은 mfds-food.ts(흔한 음식 이름은 제품으로 보지 않는다).
// 이름마다 결과를 10분 기억한다(없음도) — 식단 저장마다 항목 수만큼 부른다. 적재 뒤 바뀐 값은 그만큼 늦게 보인다.

const CACHE_TTL_MS = 10 * 60_000;
// 같은 이름이 이보다 많으면 흔한 이름이다(판정에도 이만큼이면 충분하다).
const MAX_ROWS = 400;
// 제품군은 서로 다른 제품 이름이 이만큼은 있어야 한다 — 흔한 음식 이름이 한 업체의 가정간편식 두 가지에 걸리지 않게
// ('곤드레 비빔밥' ← 곤드레비빔밥 간장소스맛·소이소스맛).
const MIN_FAMILY_NAMES = 3;

const SELECT = {
  name: true,
  nameNorm: true,
  maker: true,
  basisUnit: true,
  kcal: true,
  proteinG: true,
  sodiumMg: true,
  packAmount: true,
  refAmount: true,
} as const;

export interface MfdsFoodServiceOptions {
  logger?: { warn: (obj: object, msg: string) => void };
}

export class MfdsFoodService {
  private readonly cache = new LRUCache<string, { value: MealServingNutrition | null }>({
    max: 5000,
    ttl: CACHE_TTL_MS,
  });

  constructor(
    private readonly prisma: PrismaClient,
    private readonly opts: MfdsFoodServiceOptions = {},
  ) {}

  /**
   * 그 제품의 한 번 먹는 양 영양(근거 direct). 제품 이름이 아니거나 표가 비었으면 null.
   * 찾다가 오류가 나면(표가 아직 없는 DB 등) null — 식단 저장은 제품 값 없이 예전처럼 된다. 오류는 기억하지 않는다.
   */
  async lookup(name: string): Promise<MealServingNutrition | null> {
    const norm = normalizeTerm(name);
    if (norm.length < 2) return null;
    const hit = this.cache.get(norm);
    if (hit) return hit.value;
    try {
      const value = await this.find(name, norm);
      this.cache.set(norm, { value });
      return value;
    } catch (err) {
      this.opts.logger?.warn({ err, name }, '가공식품 제품 값 찾기 실패 — 건너뛴다');
      return null;
    }
  }

  private async find(name: string, norm: string): Promise<MealServingNutrition | null> {
    const display = name.trim();
    const found =
      this.judge(await this.rows(norm), norm, {}) ?? productNutrition(await this.family(norm), norm, { displayName: display });
    if (found) return found;
    // '농심 신라면' — 앞말이 업체 이름이면 그 업체의 제품 중에서.
    const split = splitMakerPrefix(name);
    if (!split) return null;
    const ofMaker = <T extends MfdsProductRow>(rows: T[]): T[] => rows.filter((r) => makerMatches(r.maker, split.makerNorm));
    const opts = { makerGiven: true, displayName: display };
    return (
      this.judge(ofMaker(await this.rows(split.restNorm)), split.restNorm, opts) ??
      productNutrition(ofMaker(await this.family(split.restNorm)), split.restNorm, opts)
    );
  }

  // 이름이 똑같은 행의 값('바나나맛우유' — 괄호만 다른 '바나나맛우유(Light)'를 섞지 않는다). 제품인지는 괄호를 지운 이름이
  // 같은 행까지 보고 판정한다(같은 이름의 행이 하나뿐이어도 같은 업체가 괄호 변형을 여럿 냈으면 그 제품). 똑같은 행이
  // 없으면 괄호를 지운 이름이 같은 행들('진라면' ← 진라면(매운맛)·진라면(순한맛)).
  private judge(
    rows: (MfdsProductRow & { nameNorm: string })[],
    norm: string,
    opts: { makerGiven?: boolean; displayName?: string },
  ): MealServingNutrition | null {
    const exact = rows.filter((r) => r.nameNorm === norm);
    return (
      (exact.length > 0 ? productNutrition(exact, norm, { ...opts, evidence: rows }) : null) ??
      (exact.length < rows.length ? productNutrition(rows, norm, opts) : null)
    );
  }

  // 그 이름으로 시작하는 제품군('꼬북칩' ← 꼬북칩 콘스프맛·꼬북칩 초코츄러스맛). 한 업체 몫이어야 제품으로 본다
  // (판정은 productNutrition — '우유'로 시작하는 우유식빵·우유크림빵은 여러 업체라 아니다). 너무 많으면 흔한 말이다.
  private async family(norm: string): Promise<MfdsProductRow[]> {
    if (norm.length < 2) return [];
    const rows = await this.prisma.mfdsFood.findMany({
      where: { dbClass: MFDS_PRODUCT_CLASS, nameNorm: { gte: norm, lt: `${norm}\uffff` } },
      select: SELECT,
      take: MAX_ROWS,
    });
    if (rows.length >= MAX_ROWS || new Set(rows.map((r) => r.nameNorm)).size < MIN_FAMILY_NAMES) return [];
    return rows.map((r) => ({ ...r, basisUnit: r.basisUnit === 'ml' ? 'ml' : 'g' }));
  }

  private async rows(norm: string): Promise<(MfdsProductRow & { nameNorm: string })[]> {
    const rows = await this.prisma.mfdsFood.findMany({
      where: { dbClass: MFDS_PRODUCT_CLASS, OR: [{ nameNorm: norm }, { baseNorm: norm }] },
      select: SELECT,
      take: MAX_ROWS,
    });
    return rows.map((r) => ({ ...r, basisUnit: r.basisUnit === 'ml' ? 'ml' : 'g' }));
  }
}
