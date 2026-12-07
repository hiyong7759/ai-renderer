import { canonical, sha256 } from './canonical.js';
import { CAUSE_TYPES, type Cause, type CauseType } from './types.js';

/** 체인의 첫 고리 앞에 오는 해시 */
export const GENESIS_PREV = '0'.repeat(64);

/** hash = sha256(prevHash + canonical(payload) + type + ts) — SPEC 3.6 */
export function causeHash(prevHash: string, type: CauseType, payload: unknown, ts: number): string {
  return sha256(prevHash + canonical(payload) + type + String(ts));
}

export interface NewCause {
  type: CauseType;
  target?: string | null;
  payload: unknown;
  ts: number;
}

/**
 * 추가 전용 원인 체인. 수정·삭제 메서드는 두지 않는다.
 * 논리 시각(ts)은 줄어들 수 없다(재생 순서 보장).
 */
export class CauseChain {
  private readonly items: Cause[] = [];
  constructor(readonly worldId: string) {}

  get head(): string {
    return this.items.length ? this.items[this.items.length - 1]!.hash : GENESIS_PREV;
  }

  get length(): number {
    return this.items.length;
  }

  append(c: NewCause): Cause {
    if (!CAUSE_TYPES.includes(c.type)) throw new Error(`알 수 없는 원인 타입: ${c.type}`);
    const last = this.items[this.items.length - 1];
    if (last && c.ts < last.ts) throw new Error('논리 시각은 거꾸로 갈 수 없음');
    const seq = this.items.length;
    const prevHash = this.head;
    const hash = causeHash(prevHash, c.type, c.payload, c.ts);
    const cause: Cause = Object.freeze({
      id: `${this.worldId}:${seq}`,
      worldId: this.worldId,
      seq,
      type: c.type,
      target: c.target ?? null,
      payload: structuredClone(c.payload),
      ts: c.ts,
      prevHash,
      hash,
    });
    this.items.push(cause);
    return cause;
  }

  /** 읽기 전용 사본 */
  list(): readonly Cause[] {
    return this.items.slice();
  }
}

export type VerifyResult = { ok: true } | { ok: false; at: number; reason: string };

/** 체인 전체를 처음부터 다시 계산해 위변조·순서 오류를 찾는다 */
export function verifyChain(causes: readonly Cause[]): VerifyResult {
  let prev = GENESIS_PREV;
  let lastTs = -Infinity;
  for (let i = 0; i < causes.length; i++) {
    const c = causes[i]!;
    if (c.seq !== i) return { ok: false, at: i, reason: 'seq 불일치' };
    if (c.prevHash !== prev) return { ok: false, at: i, reason: 'prevHash 불일치' };
    if (c.ts < lastTs) return { ok: false, at: i, reason: '논리 시각 역행' };
    const expect = causeHash(c.prevHash, c.type, c.payload, c.ts);
    if (c.hash !== expect) return { ok: false, at: i, reason: 'hash 불일치(내용 변조)' };
    prev = c.hash;
    lastTs = c.ts;
  }
  return { ok: true };
}
