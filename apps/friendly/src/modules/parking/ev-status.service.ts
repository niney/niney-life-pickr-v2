// 전기차 충전기 상태 폴러 — croner 로 EV_STATUS_CRON(기본 10분)마다 getChargerStatus(period=10 → 최근 10분 안에 상태가
// 바뀐 충전기, 실측 ~1.3만 행 = 9,999행 × 2콜)를 받아 EvCharger.stat 을 고치고, 바뀐 충전소의 사용 가능·충전 중 칸을
// 다시 센다. 개발계정 일 1,000건 — 10분 간격이면 하루 ~290콜. 충전소 마스터가 비어 있으면(미적재) 건너뛴다.
// 모르는 충전기(적재 뒤 새로 생긴 것)는 무시 — 다음 load:ev-chargers 에서 들어온다.

import { Cron } from 'croner';
import { Prisma, type PrismaClient } from '@prisma/client';
import { EV_STAT_AVAILABLE, EV_STAT_CHARGING } from '@repo/utils';
import { coerceStrOrNull, intOrNull } from '../../lib/narrow.js';
import { EV_PAGE_SIZE, fetchEvChargerStatusPage, type FetchLike } from './parking-api.adapter.js';

interface LoggerLike {
  info(obj: unknown, msg?: string): void;
  warn(obj: unknown, msg?: string): void;
  error(obj: unknown, msg?: string): void;
}

const PERIOD_MIN = 10;
const MAX_PAGES = 5;
const UPDATE_CHUNK = 400;
// 쓰기에 실패한 회차의 변경 — period=10 이라 다음 회차에 다시 오지 않는다(운영 2026-12: 하루 2~6번 'database is locked').
// 다음 회차 결과와 합쳐 다시 쓴다. 다시 써도 같은 값이라 안전하고, 충전소 칸도 함께 다시 센다. 실패가 길게 이어져도
// 메모리가 늘지 않게 상한을 넘으면 갱신이 오래된 것부터 버린다(1회 ~1.3만 행).
export const EV_CARRY_MAX_ROWS = 50_000;

export interface EvStatusRow {
  statId: string;
  chgerId: string;
  stat: number;
  statUpdDt: string | null;
  lastTedt: string | null;
  nowTsdt: string | null;
}

export const parseEvStatusRows = (items: Record<string, unknown>[]): EvStatusRow[] => {
  const out = new Map<string, EvStatusRow>();
  for (const r of items) {
    const statId = coerceStrOrNull(r['statId'])?.trim();
    const chgerId = coerceStrOrNull(r['chgerId'])?.trim();
    const stat = intOrNull(r['stat']);
    if (!statId || !chgerId || stat === null) continue;
    const row: EvStatusRow = {
      statId,
      chgerId,
      stat,
      statUpdDt: coerceStrOrNull(r['statUpdDt'])?.trim() || null,
      lastTedt: coerceStrOrNull(r['lastTedt'])?.trim() || null,
      nowTsdt: coerceStrOrNull(r['nowTsdt'])?.trim() || null,
    };
    // 같은 충전기가 여러 번이면 상태 갱신일시가 늦은 쪽.
    putLatest(out, row);
  }
  return [...out.values()];
};

const putLatest = (out: Map<string, EvStatusRow>, row: EvStatusRow): void => {
  const key = `${row.statId}|${row.chgerId}`;
  const prev = out.get(key);
  if (!prev || (row.statUpdDt ?? '') >= (prev.statUpdDt ?? '')) out.set(key, row);
};

// 지난 회차에서 못 쓴 행(older)과 이번 회차 행(newer)을 합친다 — 같은 충전기는 상태 갱신일시가 늦은 쪽(같으면 이번 것).
// 상한을 넘으면 갱신일시가 늦은 것부터 남긴다.
export const mergeEvStatusRows = (
  older: readonly EvStatusRow[],
  newer: readonly EvStatusRow[],
  maxRows: number = EV_CARRY_MAX_ROWS,
): EvStatusRow[] => {
  if (older.length === 0) return [...newer];
  const out = new Map<string, EvStatusRow>();
  for (const r of older) putLatest(out, r);
  for (const r of newer) putLatest(out, r);
  const rows = [...out.values()];
  if (rows.length <= maxRows) return rows;
  return rows.sort((a, b) => ((a.statUpdDt ?? '') < (b.statUpdDt ?? '') ? 1 : -1)).slice(0, maxRows);
};

// 쓰기 진행 — 실패하면 몇 번째 문장에서 얼마나 기다렸는지 남긴다(잠금 대기면 busy_timeout 30초에 닿는다).
export interface EvApplyProgress {
  step: number;
  steps: number;
  stepStartedAt: number;
}

// 충전기 상태 반영 + 충전소 칸 재계산. 바뀐 충전소 수를 돌려준다. SQLite UPDATE … FROM(3.33+).
export const applyEvStatus = async (
  prisma: PrismaClient,
  rows: EvStatusRow[],
  at: Date,
  progress?: EvApplyProgress,
): Promise<number> => {
  if (rows.length === 0) return 0;
  const statIds = new Set<string>();
  for (const r of rows) statIds.add(r.statId);
  const atMs = at.getTime();
  const steps = Math.ceil(rows.length / UPDATE_CHUNK) + Math.ceil(statIds.size / UPDATE_CHUNK);
  const begin = (step: number): void => {
    if (!progress) return;
    progress.step = step;
    progress.steps = steps;
    progress.stepStartedAt = Date.now();
  };
  let step = 0;
  for (let i = 0; i < rows.length; i += UPDATE_CHUNK) {
    const chunk = rows.slice(i, i + UPDATE_CHUNK);
    const values = Prisma.join(chunk.map((r) => Prisma.sql`(${r.statId}, ${r.chgerId}, ${r.stat}, ${r.statUpdDt}, ${r.lastTedt}, ${r.nowTsdt})`));
    begin((step += 1));
    await prisma.$executeRaw`
      UPDATE "ev_chargers" SET
        "stat" = v.column3,
        "statUpdDt" = v.column4,
        "lastTedt" = COALESCE(v.column5, "ev_chargers"."lastTedt"),
        "nowTsdt" = v.column6
      FROM (VALUES ${values}) AS v
      WHERE "ev_chargers"."statId" = v.column1 AND "ev_chargers"."chgerId" = v.column2`;
  }
  const ids = [...statIds];
  for (let i = 0; i < ids.length; i += UPDATE_CHUNK) {
    const chunk = ids.slice(i, i + UPDATE_CHUNK);
    begin((step += 1));
    await prisma.$executeRaw`
      UPDATE "ev_stations" SET
        "availableCount" = (SELECT COUNT(*) FROM "ev_chargers" c WHERE c."statId" = "ev_stations"."id" AND c."stat" = ${EV_STAT_AVAILABLE}),
        "chargingCount" = (SELECT COUNT(*) FROM "ev_chargers" c WHERE c."statId" = "ev_stations"."id" AND c."stat" = ${EV_STAT_CHARGING}),
        "statusAt" = ${atMs}
      WHERE "id" IN (${Prisma.join(chunk)})`;
  }
  return ids.length;
};

export interface EvStatusDeps {
  prisma: PrismaClient;
  log: LoggerLike;
  cron: string;
  serviceKey: string;
  timezone?: string;
  fetchImpl?: FetchLike;
  now?: () => Date;
  // 충전소 칸을 at 시각으로 고친 직후(바뀐 충전소가 있을 때만) — EvService 가 statusAt 메모를 바로 갱신한다.
  onApplied?: (at: Date) => void;
}

export class EvStatusPoller {
  private cronJob: Cron | null = null;
  private running = false;
  // 쓰기에 실패한 회차의 변경 — 다음 회차에 합쳐 다시 쓴다(EV_CARRY_MAX_ROWS).
  private carry: EvStatusRow[] = [];

  constructor(private readonly deps: EvStatusDeps) {}

  start(): void {
    if (!this.deps.cron || !this.deps.serviceKey) return;
    this.stop();
    this.cronJob = new Cron(
      this.deps.cron,
      { timezone: this.deps.timezone ?? 'Asia/Seoul', name: 'ev-status', unref: true, catch: true },
      () => {
        void this.pollOnce();
      },
    );
    this.deps.log.info({ cron: this.deps.cron, nextRun: this.cronJob.nextRun()?.toISOString() ?? null }, '[parking] 충전기 상태 폴러 등록');
  }

  stop(): void {
    this.cronJob?.stop();
    this.cronJob = null;
  }

  async pollOnce(): Promise<{ rows: number; stations: number } | null> {
    if (this.running) return null;
    this.running = true;
    const startedAt = Date.now();
    let phase: 'count' | 'fetch' | 'write' = 'count';
    let rows: EvStatusRow[] | null = null;
    let writeStartedAt = 0;
    const progress: EvApplyProgress = { step: 0, steps: 0, stepStartedAt: 0 };
    const carried = this.carry.length;
    try {
      const loaded = await this.deps.prisma.evStation.count();
      if (loaded === 0) return null;
      phase = 'fetch';
      const items: Record<string, unknown>[] = [];
      for (let page = 1; page <= MAX_PAGES; page += 1) {
        const res = await fetchEvChargerStatusPage(this.deps.serviceKey, page, PERIOD_MIN, { fetchImpl: this.deps.fetchImpl });
        items.push(...res.items);
        if (res.items.length < EV_PAGE_SIZE || items.length >= res.totalCount) break;
      }
      rows = mergeEvStatusRows(this.carry, parseEvStatusRows(items));
      const at = this.deps.now?.() ?? new Date();
      phase = 'write';
      writeStartedAt = Date.now();
      const stations = await applyEvStatus(this.deps.prisma, rows, at, progress);
      this.carry = [];
      if (carried > 0) {
        this.deps.log.info({ carried, rows: rows.length, stations }, '[parking] 충전기 상태 — 지난 회차에 못 쓴 변경을 함께 반영');
      }
      if (stations > 0) this.deps.onApplied?.(at);
      return { rows: rows.length, stations };
    } catch (e) {
      // 쓰기에서 실패했으면 이번 회차 변경을 다음 회차로 넘긴다(받기·세기 실패면 지난 이월분을 그대로 둔다).
      if (phase === 'write' && rows) this.carry = rows;
      const now = Date.now();
      const err = e as { code?: unknown; meta?: unknown };
      this.deps.log.warn(
        {
          err: e,
          phase,
          code: err.code ?? null,
          meta: err.meta ?? null,
          totalMs: now - startedAt,
          ...(phase === 'write'
            ? { step: progress.step, steps: progress.steps, stepMs: now - progress.stepStartedAt, writeMs: now - writeStartedAt }
            : {}),
          rows: rows?.length ?? null,
          carried,
          carryNext: this.carry.length,
        },
        '[parking] 충전기 상태 폴링 실패',
      );
      return null;
    } finally {
      this.running = false;
    }
  }
}
