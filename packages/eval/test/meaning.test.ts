import { describe, expect, it } from 'vitest';
import type { Expression } from '@genesis/core';
import { measureMeaning } from '../src/meaning.js';

// 4차 검증이 찌른 두 구멍을 고정한다(24-39): 빈 카드, 막대와 다른 말을 하는 숫자.
const base: Expression = {
  act: 'gauge',
  form: [
    { id: 'g', slot: 'ground' },
    { id: 'n', slot: 'name', parent: 'g' },
    { id: 't', slot: 'track', parent: 'g' },
    { id: 'f', slot: 'fill', parent: 't' },
    { id: 'v', slot: 'value', parent: 'g' },
  ],
  perception: {},
  bind: [
    { primitive_id: 'n', path: 'items[].name', channel: 'text' },
    { primitive_id: 'f', path: 'items[].amount', channel: 'size' },
    { primitive_id: 'v', path: 'items[].amount', channel: 'text' },
  ],
  relations: [],
  genes_used: [],
};
const html =
  '<div class="rw-line"><span class="rw-name" data-id="n">식비</span>' +
  '<span class="rw-meter" data-id="t"><i></i></span><span class="rw-value" data-id="v">23만</span></div>';

describe('의미 자', () => {
  it('막대와 곁 값이 같은 경로면 같은 말이다', () => {
    const r = measureMeaning('k', html, base, {}, ['items[].name', 'items[].amount']);
    expect(r.bars_mismatch).toEqual([]);
    expect(r.shown).toBe(2);
  });

  it('막대는 금액, 곁 숫자는 지난달이면 다른 말로 잡는다', () => {
    const e = { ...base, bind: base.bind.map((b) => (b.primitive_id === 'v' ? { ...b, path: 'items[].last' } : b)) };
    expect(measureMeaning('k', html, e, {}, []).bars_mismatch).toHaveLength(1);
  });

  it('글 하나만 선 묶음은 드러남이 하나뿐이다 (빈 카드)', () => {
    const one = '<div class="rw-line"><span class="rw-name" data-id="n">식비</span></div>';
    const e = { ...base, bind: [base.bind[0]!] };
    const r = measureMeaning('k', one, e, {}, ['items[].name', 'items[].amount', 'items[].last']);
    expect(r.shown).toBe(1);
    expect(r.readable).toBe(3);
  });

  it('묶음 머리글로 선 이름도 그려진 글로 센다', () => {
    const e = { ...base, bind: [{ primitive_id: 'g', path: 'items[].name', channel: 'text' as const }] };
    const h = '<section class="rw-group" data-id="g" data-nth="0"><h3 class="rw-head">노드-01</h3></section>';
    expect(measureMeaning('k', h, e, {}, ['items[].name']).shown).toBe(1);
  });
});
