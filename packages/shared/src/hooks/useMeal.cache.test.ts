import { describe, expect, it } from 'vitest';
import { QueryClient, type InfiniteData, type QueryKey } from '@tanstack/react-query';
import type { ListMealEntriesResultType, MealEntryType } from '@repo/api-contract';
import { applyMealEntryDelete, applyMealEntryUpdate, findMealEntryInLists } from './useMeal.js';

// 기록 수정·삭제 뒤 목록 캐시 — 2026-12 성능 검토. 쪽으로 받은 목록(무한 조회)은 다시 받으면 쌓인 쪽 수만큼 첫 쪽부터 순서대로
// 왕복한다. 그래서 고칠 수 있는 목록은 캐시를 바로 고치고 다시 받지 않는다:
//  - 수정: 먹은 시각이 그대로면 조건 없는 쪽 목록은 고치기만, 거르는 조건이 있는 목록·한 번에 받은 목록은 다시 받는다.
//  - 삭제: 쪽 목록은 빼기만(어느 조건에서도 맞다), 한 번에 받은 목록은 다시 받는다.
//  - 단, 받는 중인 목록·이미 무효화된 목록은 고치기만 하지 않고 다시 받는다(2026-12-26 검토 — 늦은 응답이 고친 값을 덮고,
//    고쳐 쓰기가 무효 표시를 지워 방금 저장한 기록이 목록에 안 나왔다). 바뀐 게 없는 목록은 건드리지 않는다.
// 상세는 목록에 이미 있는 기록으로 먼저 그릴 수 있다 — 사진 없이 받은 목록은 빼고.

const entry = (id: string, over: Partial<MealEntryType> = {}): MealEntryType =>
  ({
    id,
    eatenAt: '2026-12-20T03:00:00.000Z',
    eatenDate: '2026-12-20',
    slot: 'lunch',
    memo: null,
    items: [],
    photos: [{ token: `${id}-photo`, width: 10, height: 10, byteSize: 100, sortOrder: 0 }],
    recognition: null,
    ...over,
  }) as unknown as MealEntryType;

const ALL: QueryKey = ['meal', 'list', 'infinite', { limit: 30 }];
const SEARCH: QueryKey = ['meal', 'list', 'infinite', { limit: 30, q: '김치' }];
const TODAY: QueryKey = ['meal', 'list', { from: '2026-12-20', to: '2026-12-20', limit: 30 }];
const NO_PHOTOS: QueryKey = ['meal', 'list', { from: '2026-12-01', to: '2026-12-31', limit: 100, withPhotos: false }];

type Pages = InfiniteData<ListMealEntriesResultType, string | undefined>;

const setup = () => {
  const qc = new QueryClient();
  const e0 = entry('e0', { eatenAt: '2026-12-20T05:00:00.000Z' });
  const e1 = entry('e1');
  const e2 = entry('e2', { eatenAt: '2026-12-19T03:00:00.000Z', eatenDate: '2026-12-19' });
  qc.setQueryData<Pages>(ALL, {
    pages: [
      { items: [e0, e1], nextCursor: 'c1' },
      { items: [e2], nextCursor: null },
    ],
    pageParams: [undefined, 'c1'],
  });
  qc.setQueryData<Pages>(SEARCH, { pages: [{ items: [e1], nextCursor: null }], pageParams: [undefined] });
  qc.setQueryData<ListMealEntriesResultType>(TODAY, { items: [e0, e1], nextCursor: null });
  qc.setQueryData(['meal', 'one', 'e1'], e1);
  return { qc, e0, e1, e2 };
};

const invalidated = (qc: QueryClient, key: QueryKey) => qc.getQueryState(key)?.isInvalidated ?? false;
const pagesOf = (qc: QueryClient, key: QueryKey) => qc.getQueryData<Pages>(key)!.pages;

describe('기록 수정 뒤 목록 캐시', () => {
  it('먹은 시각이 그대로면 목록을 바로 고치고, 조건 없는 쪽 목록은 다시 받지 않는다', () => {
    const { qc, e0, e1, e2 } = setup();
    const updated = entry('e1', { memo: '팀 점심', recognition: { model: 'vision' } as MealEntryType['recognition'] });
    applyMealEntryUpdate(qc, updated);

    const [first, second] = pagesOf(qc, ALL);
    expect(first!.items[1]!.memo).toBe('팀 점심');
    // 목록은 인식 원본을 싣지 않는다 — 목록 모양 그대로.
    expect(first!.items[1]!.recognition).toBeNull();
    // 안 바뀐 기록·쪽은 같은 객체 그대로(화면이 다시 그리지 않게).
    expect(first!.items[0]).toBe(e0);
    expect(second!.items[0]).toBe(e2);
    expect(pagesOf(qc, SEARCH)[0]!.items[0]!.memo).toBe('팀 점심');
    expect(qc.getQueryData<ListMealEntriesResultType>(TODAY)!.items[1]!.memo).toBe('팀 점심');
    expect(qc.getQueryData(['meal', 'one', 'e1'])).toEqual(updated);

    expect(invalidated(qc, ALL)).toBe(false);
    expect(invalidated(qc, SEARCH)).toBe(true);
    expect(invalidated(qc, TODAY)).toBe(true);
    expect(e1.memo).toBeNull();
  });

  it('먹은 시각을 바꿨으면 순서가 바뀌니 쪽 목록도 다시 받는다', () => {
    const { qc } = setup();
    applyMealEntryUpdate(qc, entry('e1', { eatenAt: '2026-12-18T03:00:00.000Z', eatenDate: '2026-12-18' }));
    expect(invalidated(qc, ALL)).toBe(true);
  });

  it('고치기 전 값을 모르면(상세 캐시 없음) 예전처럼 다시 받는다', () => {
    const { qc } = setup();
    qc.removeQueries({ queryKey: ['meal', 'one', 'e1'] });
    applyMealEntryUpdate(qc, entry('e1', { memo: '팀 점심' }));
    expect(invalidated(qc, ALL)).toBe(true);
  });
});

describe('기록 삭제 뒤 목록 캐시', () => {
  it('모든 목록에서 빼고, 쪽 목록은 다시 받지 않는다', () => {
    const { qc, e0, e2 } = setup();
    applyMealEntryDelete(qc, 'e1');

    const [first, second] = pagesOf(qc, ALL);
    expect(first!.items).toEqual([e0]);
    expect(second).toBe(pagesOf(qc, ALL)[1]);
    expect(second!.items[0]).toBe(e2);
    expect(pagesOf(qc, SEARCH)[0]!.items).toEqual([]);
    expect(qc.getQueryData<ListMealEntriesResultType>(TODAY)!.items).toEqual([e0]);
    expect(qc.getQueryData(['meal', 'one', 'e1'])).toBeUndefined();

    expect(invalidated(qc, ALL)).toBe(false);
    expect(invalidated(qc, SEARCH)).toBe(false);
    expect(invalidated(qc, TODAY)).toBe(true);
  });
});

describe('상세를 먼저 그릴 목록 속 기록', () => {
  it('쪽 목록·한 번에 받은 목록에서 찾는다', () => {
    const { qc, e2 } = setup();
    expect(findMealEntryInLists(qc, 'e2')).toBe(e2);
    expect(findMealEntryInLists(qc, 'nope')).toBeUndefined();
  });

  it('사진 없이 받은 목록(withPhotos: false)의 기록은 쓰지 않는다 — 그 값으로 수정하면 사진이 지워진다', () => {
    const qc = new QueryClient();
    qc.setQueryData<ListMealEntriesResultType>(NO_PHOTOS, { items: [entry('e9', { photos: [] })], nextCursor: null });
    expect(findMealEntryInLists(qc, 'e9')).toBeUndefined();
  });
});

describe('받는 중이거나 이미 무효화된 목록 (2026-12-26 검토)', () => {
  const idsOf = (qc: QueryClient, key: QueryKey) => pagesOf(qc, key).flatMap((page) => page.items.map((item) => item.id));
  const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
  // 서버가 이 쓰기 전에 읽은 쪽 목록 — 응답을 붙잡아 두었다가 캐시 반영 뒤에 놓아 준다(화면이 다시 받는 중 저장이 끝난 경우).
  const holdRefetch = (qc: QueryClient, key: QueryKey, pages: ListMealEntriesResultType[]) => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    let at = 0;
    const done = qc.fetchInfiniteQuery({
      queryKey: key,
      initialPageParam: undefined as string | undefined,
      getNextPageParam: (last: ListMealEntriesResultType) => last.nextCursor ?? undefined,
      queryFn: async () => {
        await gate;
        return pages[at++]!;
      },
    });
    return { release, done };
  };

  it('삭제 — 받는 중이던 목록의 늦은 응답이 지운 기록을 되살리지 못하고, 그 목록은 다시 받는다', async () => {
    const { qc, e0, e1, e2 } = setup();
    const { release, done } = holdRefetch(qc, ALL, [
      { items: [e0, e1], nextCursor: 'c1' },
      { items: [e2], nextCursor: null },
    ]);
    applyMealEntryDelete(qc, 'e1');
    release();
    await done;
    await settle();
    expect(idsOf(qc, ALL)).toEqual(['e0', 'e2']);
    expect(invalidated(qc, ALL)).toBe(true);
  });

  it('수정 — 받는 중이던 목록의 늦은 응답이 고친 값을 되돌리지 못한다', async () => {
    const { qc, e0, e1, e2 } = setup();
    const { release, done } = holdRefetch(qc, ALL, [
      { items: [e0, e1], nextCursor: 'c1' },
      { items: [e2], nextCursor: null },
    ]);
    applyMealEntryUpdate(qc, entry('e1', { memo: '팀 점심' }));
    release();
    await done;
    await settle();
    expect(pagesOf(qc, ALL)[0]!.items[1]!.memo).toBe('팀 점심');
    expect(invalidated(qc, ALL)).toBe(true);
  });

  it('새 기록 저장으로 이미 무효화된 목록은 다른 기록을 고쳐도 무효 표시가 남는다 — 돌아오면 새 기록이 보이게', async () => {
    const { qc } = setup();
    // 목록 화면이 꺼진 채 새 기록을 저장 — 목록은 표시만 되고 아직 다시 받지 않았다.
    await qc.invalidateQueries({ queryKey: ['meal', 'list'] });
    applyMealEntryUpdate(qc, entry('e1', { memo: '팀 점심' }));
    expect(pagesOf(qc, ALL)[0]!.items[1]!.memo).toBe('팀 점심');
    expect(invalidated(qc, ALL)).toBe(true);

    applyMealEntryDelete(qc, 'e0');
    expect(idsOf(qc, ALL)).toEqual(['e1', 'e2']);
    expect(invalidated(qc, ALL)).toBe(true);
    expect(invalidated(qc, SEARCH)).toBe(true);
  });

  it('바뀐 게 없는 목록은 건드리지 않고, 고친 목록도 받은 시각은 그대로 둔다', () => {
    const { qc } = setup();
    const OTHER: QueryKey = ['meal', 'list', 'infinite', { limit: 30, q: '라면' }];
    qc.setQueryData<Pages>(OTHER, { pages: [{ items: [], nextCursor: null }], pageParams: [undefined] });
    qc.setQueryData<Pages>(ALL, qc.getQueryData<Pages>(ALL), { updatedAt: 1_000 });
    const otherBefore = qc.getQueryState(OTHER);

    applyMealEntryDelete(qc, 'e1');
    expect(qc.getQueryState(OTHER)).toBe(otherBefore);
    expect(idsOf(qc, ALL)).toEqual(['e0', 'e2']);
    expect(qc.getQueryState(ALL)!.dataUpdatedAt).toBe(1_000);
    expect(invalidated(qc, ALL)).toBe(false);
  });
});
