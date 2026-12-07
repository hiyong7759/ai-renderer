import { canonical, sha256 } from './canonical.js';
import type { Cause, CauseType } from './types.js';

/** hash = sha256(prev_hash + canonical(payload) + type + ts) (SPEC 3.6) */
export function causeHash(input: {
  prev_hash: string | null;
  payload: unknown;
  type: CauseType;
  ts: number;
}): string {
  return sha256(`${input.prev_hash ?? ''}${canonical(input.payload)}${input.type}${input.ts}`);
}

export interface CauseInput {
  id: string;
  world_id: string;
  type: CauseType;
  target?: string | null;
  payload: unknown;
  ts: number;
}

/** 추가 전용: 마지막 원인 뒤에 새 원인을 잇는다. 수정·삭제 경로는 두지 않는다. */
export function appendCause(head: Cause | null, input: CauseInput): Cause {
  const prev_hash = head ? head.hash : null;
  const seq = head ? head.seq + 1 : 0;
  if (head && input.ts < head.ts) {
    throw new Error(`논리 시각 역행: ${input.ts} < ${head.ts}`);
  }
  return {
    id: input.id,
    world_id: input.world_id,
    seq,
    prev_hash,
    hash: causeHash({ prev_hash, payload: input.payload, type: input.type, ts: input.ts }),
    type: input.type,
    target: input.target ?? null,
    payload: input.payload,
    ts: input.ts,
  };
}

export interface ChainProblem {
  seq: number;
  reason: 'seq' | 'prev_hash' | 'hash' | 'ts';
}

/** 체인 검증: 순번·이전 해시·자기 해시·논리 시각 단조성 */
export function verifyChain(chain: readonly Cause[]): { ok: boolean; problems: ChainProblem[] } {
  const problems: ChainProblem[] = [];
  chain.forEach((c, i) => {
    const prev = i === 0 ? null : chain[i - 1]!;
    if (c.seq !== (prev ? prev.seq + 1 : 0)) problems.push({ seq: c.seq, reason: 'seq' });
    if (c.prev_hash !== (prev ? prev.hash : null)) problems.push({ seq: c.seq, reason: 'prev_hash' });
    if (prev && c.ts < prev.ts) problems.push({ seq: c.seq, reason: 'ts' });
    const expected = causeHash({ prev_hash: c.prev_hash, payload: c.payload, type: c.type, ts: c.ts });
    if (c.hash !== expected) problems.push({ seq: c.seq, reason: 'hash' });
  });
  return { ok: problems.length === 0, problems };
}
