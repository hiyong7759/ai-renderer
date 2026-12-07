import { describe, expect, it } from 'vitest';
import { appendCause, verifyChain, canonical, geneId, type Cause } from '../src/index.js';

function chain(n: number): Cause[] {
  const out: Cause[] = [];
  for (let i = 0; i < n; i++) {
    out.push(
      appendCause(out[i - 1] ?? null, {
        id: `c${i}`,
        world_id: 'w1',
        type: i === 0 ? 'genesis' : 'data_change',
        payload: { i, nested: { b: 1, a: 2 } },
        ts: i * 10,
      }),
    );
  }
  return out;
}

describe('원인 해시 체인', () => {
  it('이어 붙인 체인은 검증을 통과한다', () => {
    expect(verifyChain(chain(5))).toEqual({ ok: true, problems: [] });
  });

  it('빈 체인도 통과한다', () => {
    expect(verifyChain([]).ok).toBe(true);
  });

  it('payload 를 고치면 해시가 깨진다', () => {
    const c = chain(3);
    c[1] = { ...c[1]!, payload: { i: 99 } };
    const r = verifyChain(c);
    expect(r.ok).toBe(false);
    expect(r.problems.some((p) => p.seq === 1 && p.reason === 'hash')).toBe(true);
  });

  it('중간 원인을 지우면 prev_hash 와 seq 가 어긋난다', () => {
    const c = chain(4);
    const cut = [c[0]!, c[2]!, c[3]!];
    const r = verifyChain(cut);
    expect(r.ok).toBe(false);
    expect(r.problems.map((p) => p.reason)).toContain('prev_hash');
    expect(r.problems.map((p) => p.reason)).toContain('seq');
  });

  it('순서를 바꾸면 검증이 실패한다', () => {
    const c = chain(4);
    const swapped = [c[0]!, c[2]!, c[1]!, c[3]!];
    expect(verifyChain(swapped).ok).toBe(false);
  });

  it('논리 시각이 역행하면 추가를 거부한다', () => {
    const c = chain(2);
    expect(() =>
      appendCause(c[1]!, { id: 'x', world_id: 'w1', type: 'observe', payload: {}, ts: 0 }),
    ).toThrow();
  });

  it('첫 원인의 prev_hash 는 null, seq 는 0', () => {
    const c = chain(1)[0]!;
    expect(c.prev_hash).toBeNull();
    expect(c.seq).toBe(0);
  });
});

describe('정규화와 해시', () => {
  it('키 순서가 달라도 같은 정규화 문자열', () => {
    expect(canonical({ a: 1, b: [{ d: 2, c: 3 }] })).toBe(canonical({ b: [{ c: 3, d: 2 }], a: 1 }));
  });

  it('유전자 id 는 16자이고 내용이 같으면 같다', () => {
    const g1 = geneId({ x: 1, y: [2, 3] });
    const g2 = geneId({ y: [2, 3], x: 1 });
    expect(g1).toHaveLength(16);
    expect(g1).toBe(g2);
    expect(geneId({ x: 2 })).not.toBe(g1);
  });

  it('배열 순서는 보존한다', () => {
    expect(canonical([1, 2])).not.toBe(canonical([2, 1]));
  });
});
