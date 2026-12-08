/**
 * 걸음 — 되돌리기 (관문 4).
 *
 * **개체마다 따로 쌓는다.** 판 전체를 되감으면 말하지 않은 개체까지 돌아가 버린다.
 * 관문 4가 재는 것이 "해당 개체만 바뀌는가" 이므로 되돌리기도 그 개체만이어야 한다.
 *
 * 쌓기만 하고 고치지 않는다(원칙 10). 넘치면 **가장 오래된 것부터** 버린다 —
 * 지운 것이 아니라 더는 못 거슬러 가는 것이다.
 */
export class Past<T> {
  private readonly steps = new Map<string, T[]>();

  constructor(private readonly keep: number) {}

  /** 한 걸음 쌓는다. */
  push(id: string, v: T): void {
    const list = this.steps.get(id) ?? [];
    list.push(v);
    while (list.length > this.keep) list.shift();
    this.steps.set(id, list);
  }

  /** 한 걸음 뒤로. 거슬러 갈 데가 없으면 null — 지금 것을 그대로 둔다. */
  back(id: string): T | null {
    const list = this.steps.get(id);
    if (!list || list.length < 2) return null;
    list.pop();
    return list[list.length - 1] ?? null;
  }

  /** 지금 걸음. */
  now(id: string): T | null {
    const list = this.steps.get(id);
    return list && list.length > 0 ? list[list.length - 1]! : null;
  }

  /** 몇 걸음 거슬러 갈 수 있나. */
  depth(id: string): number {
    return Math.max(0, (this.steps.get(id)?.length ?? 0) - 1);
  }
}
