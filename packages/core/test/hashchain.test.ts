import { describe, expect, it } from 'vitest';
import { CauseChain, GENESIS_PREV, canonical, geneId, verifyChain, type Cause } from '../src/index.js';

const fill = () => {
  const ch = new CauseChain('w1');
  ch.append({ type: 'genesis', payload: { intent: '한 달 지출 기록' }, ts: 0 });
  ch.append({ type: 'data_change', target: 'r1', payload: { path: 'expenses.food', op: 'add' }, ts: 1 });
  ch.append({ type: 'interaction', target: 'e1', payload: { said: '점심 만원 썼어' }, ts: 2 });
  return ch;
};

describe('정규화 JSON', () => {
  it('키 순서가 달라도 같은 문자열', () => {
    expect(canonical({ b: 1, a: { d: [1, 2], c: 'x' } })).toBe(canonical({ a: { c: 'x', d: [1, 2] }, b: 1 }));
  });
  it('NaN·Infinity 거부', () => {
    expect(() => canonical({ a: NaN })).toThrow();
    expect(() => canonical([Infinity])).toThrow();
  });
  it('유전자 id는 내용이 같으면 같고 16자', () => {
    const a = geneId({ act: 'compare', form: [{ id: 'p', primitive: 'mark' }] });
    expect(a).toHaveLength(16);
    expect(a).toBe(geneId({ form: [{ primitive: 'mark', id: 'p' }], act: 'compare' }));
  });
});

describe('원인 해시 체인', () => {
  it('정상 체인은 검증 통과, 첫 고리는 GENESIS_PREV에 연결', () => {
    const ch = fill();
    const list = ch.list();
    expect(list[0]!.prevHash).toBe(GENESIS_PREV);
    expect(list[2]!.prevHash).toBe(list[1]!.hash);
    expect(verifyChain(list)).toEqual({ ok: true });
  });

  it('같은 입력이면 같은 해시(결정적)', () => {
    expect(fill().head).toBe(fill().head);
  });

  it('내용 변조를 잡아냄', () => {
    const list = fill().list().map((c) => ({ ...c })) as Cause[];
    list[1] = { ...list[1]!, payload: { path: 'expenses.food', op: 'remove' } };
    expect(verifyChain(list)).toMatchObject({ ok: false, at: 1, reason: 'hash 불일치(내용 변조)' });
  });

  it('중간 고리 삭제를 잡아냄', () => {
    const list = fill().list().slice();
    list.splice(1, 1);
    expect(verifyChain(list).ok).toBe(false);
  });

  it('추가 전용: 반환된 원인은 수정 불가, list()는 사본', () => {
    const ch = fill();
    const c = ch.list()[0]!;
    expect(() => {
      (c as { ts: number }).ts = 99;
    }).toThrow();
    (ch.list() as Cause[]).pop();
    expect(ch.length).toBe(3);
  });

  it('논리 시각 역행과 알 수 없는 타입 거부', () => {
    const ch = fill();
    expect(() => ch.append({ type: 'observe', payload: {}, ts: 1 })).toThrow();
    expect(() => ch.append({ type: 'random' as never, payload: {}, ts: 9 })).toThrow();
  });

  it('추가 후 원본 payload를 바꿔도 체인은 그대로', () => {
    const ch = new CauseChain('w2');
    const payload = { v: 1 };
    ch.append({ type: 'observe', payload, ts: 0 });
    payload.v = 2;
    expect(verifyChain(ch.list())).toEqual({ ok: true });
  });
});
