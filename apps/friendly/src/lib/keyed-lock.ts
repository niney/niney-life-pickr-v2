// 키(가게 placeId 등)별로 한 번에 하나씩 — 같은 행을 읽고 고쳐 쓰는 일이 겹쳐 서로의 결과를 지우지 않게 줄 세운다.
// 앞 일이 실패해도 다음 일은 그대로 돈다. 다른 키끼리는 기다리지 않는다. 단일 인스턴스 전제(CLAUDE.md) — 프로세스 메모리.
// 같은 키의 run 안에서 다시 run 을 부르면 영영 기다린다 — 부르지 않는다.
export class KeyedLock {
  private readonly tails = new Map<string, Promise<unknown>>();

  async run<T>(key: string, task: () => Promise<T>): Promise<T> {
    const previous = this.tails.get(key) ?? Promise.resolve();
    const current = previous.then(task, task);
    const tail = current.catch(() => undefined);
    this.tails.set(key, tail);
    try {
      return await current;
    } finally {
      if (this.tails.get(key) === tail) this.tails.delete(key);
    }
  }

  /** 줄이 남은 키 수(테스트용). */
  get size(): number {
    return this.tails.size;
  }
}
