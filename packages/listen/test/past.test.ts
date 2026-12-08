import { describe, expect, it } from 'vitest';
import { Past } from '../src/past.js';

describe('걸음 — 되돌리기', () => {
  it('되돌리기는 그 개체의 걸음만 되감는다', () => {
    const p = new Past<string>(10);
    p.push('a', 'a1');
    p.push('b', 'b1');
    p.push('a', 'a2');
    expect(p.back('a')).toBe('a1');
    // b 는 손대지 않았으므로 그대로다 — 관문 4의 "해당 개체만"
    expect(p.now('b')).toBe('b1');
  });

  it('거슬러 갈 데가 없으면 null 을 준다 (지금 것을 그대로 둔다)', () => {
    const p = new Past<string>(10);
    p.push('a', 'a1');
    expect(p.back('a')).toBeNull();
    expect(p.now('a')).toBe('a1');
  });

  it('넘치면 가장 오래된 것부터 더는 못 거슬러 간다', () => {
    const p = new Past<number>(3);
    for (const n of [1, 2, 3, 4, 5]) p.push('a', n);
    expect(p.depth('a')).toBe(2);
    expect(p.back('a')).toBe(4);
    expect(p.back('a')).toBe(3);
    expect(p.back('a')).toBeNull();
  });
});
