import { describe, expect, it } from 'vitest';
import { loadConfig, type Expression } from '@genesis/core';
import { documentHtml, entityHtml, measure, measureAll, resolveBinds } from '../src/index.js';

const cfg = loadConfig();
const r = cfg.render;

function expr(extra: Partial<Expression> = {}): Expression {
  return {
    act: 'gauge',
    form: [
      { id: 'area', primitive: 'region', material: 'ground', shape: 'soft' },
      { id: 'lump', primitive: 'mark', parent: 'area', material: 'water', shape: 'round' },
    ],
    perception: { size: 0.5, density: 0.5 },
    bind: [{ primitive_id: 'lump', path: 'items[].amount', channel: 'size' }],
    genes_used: [],
    ...extra,
  };
}

describe('크기 재기', () => {
  it('같은 구성안이면 늘 같은 크기다', () => {
    expect(measure(expr(), r)).toEqual(measure(expr(), r));
  });

  it('지각 size 가 클수록 커지고, 상·하한을 넘지 않는다', () => {
    const small = measure(expr({ perception: { size: 0 } }), r);
    const big = measure(expr({ perception: { size: 1 } }), r);
    expect(big.w).toBeGreaterThan(small.w);
    for (const m of [small, big]) {
      for (const v of [m.w, m.h]) {
        expect(v).toBeGreaterThanOrEqual(r.box.min);
        expect(v).toBeLessThanOrEqual(r.box.max);
      }
    }
  });

  it('지각 값이 없어도 잰다', () => {
    const m = measure(expr({ perception: {} }), r);
    expect(Number.isFinite(m.w)).toBe(true);
    expect(Number.isFinite(m.h)).toBe(true);
  });

  it('형태 항목이 많을수록 커진다', () => {
    const many = expr({
      form: Array.from({ length: 10 }, (_, i) => ({ id: `m${i}`, primitive: 'mark' as const })),
    });
    expect(measure(many, r).w).toBeGreaterThanOrEqual(measure(expr(), r).w);
  });

  it('여러 개체를 배치용 네모 목록으로 바꾼다', () => {
    const boxes = measureAll([{ id: 'a', expression: expr() }, { id: 'b', expression: expr() }], r);
    expect(boxes.map((b) => b.id)).toEqual(['a', 'b']);
  });
});

describe('HTML 번역', () => {
  const pos = { x: 0, y: 0, w: 100, h: 80 };

  it('같은 구성안이면 늘 같은 HTML 이다', () => {
    const a = entityHtml({ id: 'e1', expression: expr() }, pos, { cfg: r });
    const b = entityHtml({ id: 'e1', expression: expr() }, pos, { cfg: r });
    expect(b).toBe(a);
  });

  it('형태 항목 순서가 달라도 같은 HTML 이다', () => {
    const forward = expr();
    const reversed = expr({ form: [...expr().form].reverse() });
    expect(entityHtml({ id: 'e1', expression: reversed }, pos, { cfg: r })).toBe(
      entityHtml({ id: 'e1', expression: forward }, pos, { cfg: r }),
    );
  });

  it('포함 관계가 요소 중첩으로 옮겨진다', () => {
    const html = entityHtml({ id: 'e1', expression: expr() }, pos, { cfg: r });
    const area = html.indexOf('data-id="area"');
    const lump = html.indexOf('data-id="lump"');
    expect(area).toBeGreaterThan(-1);
    expect(lump).toBeGreaterThan(area); // 자식이 부모 안에 있다
  });

  it('프리미티브는 번역표의 요소로 바뀐다', () => {
    const html = entityHtml(
      { id: 'e1', expression: expr({ form: [{ id: 'g', primitive: 'glyph' }] }) },
      pos,
      { cfg: r },
    );
    expect(html).toContain(`<${r.primitive['glyph']!.tag} class="u ${r.primitive['glyph']!.cls}"`);
  });

  it('손잡이는 집을 수 있는 자리로 표시된다', () => {
    const html = entityHtml(
      { id: 'e1', expression: expr({ form: [{ id: 'h', primitive: 'handle' }] }) },
      pos,
      { cfg: r },
    );
    expect(html).toContain('data-grip="1"');
  });

  it('데이터 값이 HTML 에 들어가지 않는다 (절대원칙 5)', () => {
    const html = entityHtml({ id: 'e1', expression: expr({ why: '쌓인 양을 가늠한다' }) }, pos, { cfg: r });
    expect(html).not.toContain('items[].amount'); // bind 경로도 그리지 않는다
    expect(html).not.toContain('쌓인 양');
  });

  it('값에 따옴표나 꺾쇠가 있어도 HTML 이 깨지지 않는다', () => {
    const html = entityHtml(
      { id: 'e"1', expression: expr({ form: [{ id: '<a>', primitive: 'mark' }] }) },
      pos,
      { cfg: r },
    );
    expect(html).not.toContain('data-entity="e"1"');
    expect(html).toContain('&lt;a&gt;');
  });

  it('한 판 전체도 같은 입력이면 같은 문자열이다', () => {
    const entities = [{ id: 'e1', expression: expr() }, { id: 'e2', expression: expr() }];
    const layout = {
      placed: [
        { id: 'e1', x: 0, y: 0, w: 100, h: 80 },
        { id: 'e2', x: 200, y: 0, w: 100, h: 80 },
      ],
      camera: { x: 100, y: 0, scale: 1 },
    };
    const view = { viewport: r.viewports['phone']!, camera: layout.camera };
    const a = documentHtml(entities, layout, view, { cfg: r });
    const b = documentHtml([...entities].reverse(), layout, view, { cfg: r });
    expect(b).toBe(a);
    expect(a).toContain('<!doctype html>');
  });
});

describe('데이터를 결로 푸는 규칙', () => {
  const data = { month: '2026-11', total: 6498000, items: [{ name: '식비', amount: 230000, fixed: false }, { name: '교통', amount: 197000, fixed: true }] };
  const shape = { nodes: [{ path: 'items[].amount', min: 100000, max: 300000 }] };
  const opts = { maxRepeat: 32, maxLabel: 12 };

  function bound(channel: string, path: string) {
    const e = expr({ form: [{ id: 'a', primitive: 'mark' }], bind: [{ primitive_id: 'a', path, channel: channel as 'size' }] });
    return resolveBinds(e, data, shape, opts).get('a');
  }

  it('배열 경로는 원소 수만큼 값이 나온다', () => {
    const b = bound('size', 'items[].amount');
    expect(b?.[0]!.levels).toHaveLength(2);
  });

  it('값은 구조 요약의 min/max 로 0~1 이 된다', () => {
    const b = bound('size', 'items[].amount');
    // 230000 과 197000 을 100000~300000 안에서 고른다
    expect(b?.[0]!.levels[0]).toBeCloseTo(0.65, 2);
    expect(b?.[0]!.levels[1]).toBeCloseTo(0.485, 2);
  });

  it('숫자를 글자 결에 걸면 크기로 돌린다 (숫자를 찍지 않는다)', () => {
    const b = bound('text', 'total');
    expect(b?.[0]!.channel).toBe('size');
    expect(b?.[0]!.labels).toEqual([]);
  });

  it('참·거짓도 글자로 찍지 않고 0 과 1 로 본다', () => {
    const b = bound('text', 'items[].fixed');
    expect(b?.[0]!.channel).toBe('size');
    expect(b?.[0]!.labels).toEqual([]);
    expect(b?.[0]!.levels).toEqual([0, 1]); // false, true
  });

  it('진짜 글자는 글자로 보여준다', () => {
    const b = bound('text', 'items[].name');
    expect(b?.[0]!.channel).toBe('text');
    expect(b?.[0]!.labels).toEqual(['식비', '교통']);
  });

  it('없는 경로는 아무 결도 걸지 않는다', () => {
    expect(bound('size', 'nope[].x')).toBeUndefined();
  });

  it('데이터가 없으면 결이 걸리지 않는다 (구성안만으로는 아무것도 드러나지 않는다)', () => {
    const e = expr({ bind: [{ primitive_id: 'lump', path: 'items[].amount', channel: 'size' }] });
    expect(resolveBinds(e, undefined, shape, opts).size).toBe(0);
  });
});
