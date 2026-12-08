import { describe, expect, it } from 'vitest';
import { loadConfig, type Expression } from '@genesis/core';
import { baseCss, documentHtml, entityHtml, measure, measureAll, resolveBinds } from '../src/index.js';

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
    relations: [],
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
    // 재질의 결 class 가 뒤에 붙는다 (DECISIONS 21장 재질 라이브러리).
    expect(html).toContain(`<${r.primitive['glyph']!.tag} class="u ${r.primitive['glyph']!.cls} g-`);
  });

  it('손잡이는 집을 수 있는 자리로 표시된다', () => {
    const html = entityHtml(
      { id: 'e1', expression: expr({ form: [{ id: 'h', primitive: 'handle' }] }) },
      pos,
      { cfg: r },
    );
    expect(html).toContain(`class="u ${r.primitive['handle']!.cls} `);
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

describe('되돌린 것 — 글자 층·재질·관계·동작 (DECISIONS 21·22장)', () => {
  const E = (over: Record<string, unknown>) => expr(over as never);
  const pos = { x: 0, y: 0, w: 100, h: 80 };

  it('관계가 있으면 그 관계가 안쪽 축을 정한다 (격자로 흩지 않는다)', () => {
    const base = {
      form: [
        { id: 'a', primitive: 'mark' },
        { id: 'b', primitive: 'mark' },
      ],
    };
    const grid = entityHtml({ id: 'e', expression: E(base) }, pos, { cfg: r });
    const order = entityHtml(
      { id: 'e', expression: E({ ...base, relations: [{ from: 'a', to: 'b', kind: 'order' }] }) },
      pos,
      { cfg: r },
    );
    const compare = entityHtml(
      { id: 'e', expression: E({ ...base, relations: [{ from: 'a', to: 'b', kind: 'compare' }] }) },
      pos,
      { cfg: r },
    );
    expect(grid).not.toBe(order);
    expect(order).not.toBe(compare);
    expect(order).toContain('axis-order');
    expect(compare).toContain('axis-compare');
  });

  it('관계는 버리지 않고 실린다', () => {
    const html = entityHtml(
      {
        id: 'e',
        expression: E({
          form: [
            { id: 'a', primitive: 'mark' },
            { id: 'b', primitive: 'mark' },
          ],
          relations: [{ from: 'a', to: 'b', kind: 'cause' }],
        }),
      },
      pos,
      { cfg: r },
    );
    expect(html).toContain('data-rel="cause:a&gt;b"');
  });

  it('인터랙션은 버리지 않고 손잡이로 드러난다', () => {
    const html = entityHtml(
      {
        id: 'e',
        expression: E({
          form: [{ id: 'h', primitive: 'handle' }],
          interactions: [{ primitive_id: 'h', gesture: 'turn', effect: { kind: 'period' } }],
        }),
      },
      pos,
      { cfg: r },
    );
    expect(html).toContain('data-gesture="turn"');
    expect(html).toContain('data-effect="period"');
  });

  it('재질마다 다른 결 무늬가 붙는다 (색조만 쓰지 않는다)', () => {
    const g = entityHtml({ id: 'e', expression: E({ form: [{ id: 'a', primitive: 'region', material: 'ground' }] }) }, pos, { cfg: r });
    const w = entityHtml({ id: 'e', expression: E({ form: [{ id: 'a', primitive: 'region', material: 'water' }] }) }, pos, { cfg: r });
    expect(g).toContain('g-band');
    expect(w).toContain('g-wave');
    expect(g).not.toBe(w);
  });

  it('글자는 숨기지 않고 길면 줄여 보인다 (DECISIONS 21장)', () => {
    const css = baseCss(r);
    expect(css).not.toContain('display:none');
    expect(css).toContain('text-overflow:ellipsis');
    expect(css).toContain(`font-size:${r.ui.type.body}px`);
  });

  it('누르는 것은 손가락이 닿는 크기 아래로 내려가지 않는다 (보통 UI 수치)', () => {
    expect(baseCss(r)).toContain(`min-height:${r.ui.tap_min}px`);
  });

  it('행위가 묶음의 생김새를 정한다', () => {
    const find = entityHtml({ id: 'e', expression: E({ act: 'find', form: [{ id: 'a', primitive: 'mark' }] }) }, pos, { cfg: r });
    const warn = entityHtml({ id: 'e', expression: E({ act: 'warn', form: [{ id: 'a', primitive: 'mark' }] }) }, pos, { cfg: r });
    expect(find).toContain(`k-${r.act['find']!.kind}`);
    expect(warn).toContain(`k-${r.act['warn']!.kind}`);
    expect(find).not.toBe(warn);
  });
});

describe('데이터를 결로 푸는 규칙', () => {
  const data = { month: '2026-11', total: 6498000, items: [{ name: '식비', amount: 230000, fixed: false }, { name: '교통', amount: 197000, fixed: true }] };
  const shape = { nodes: [{ path: 'items[].amount', min: 100000, max: 300000 }] };
  const opts = { maxRepeat: 32, maxLabel: 12, units: [['억', 100000000], ['만', 10000], ['천', 1000]] as [string, number][], decimals: 1 };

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

  // DECISIONS 21장: "글자·숫자는 지도의 지명처럼 또렷한 글자 층으로 별도 유지
  // (정확한 값 읽기 보장)". 숫자를 찍지 않던 것은 위반이었고 되돌렸다 (24-11).
  it('숫자도 글자로 찍는다. 단위로 줄여 쓴다', () => {
    const b = bound('text', 'total');
    expect(b?.[0]!.channel).toBe('text');
    expect(b?.[0]!.labels).toEqual(['649.8만']); // 6498000
  });

  it('숫자를 글자로 찍어도 크기 값은 같이 들고 있다 (둘 다여야 한다)', () => {
    const b = bound('text', 'items[].amount');
    expect(b?.[0]!.channel).toBe('text');
    expect(b?.[0]!.labels).toEqual(['23만', '19.7만']);
    expect(b?.[0]!.levels).toHaveLength(2);
  });

  // 참·거짓은 21장이 말한 "글자·숫자" 가 아니다. true/false 자체는 사람에게 뜻이 없다.
  it('참·거짓만은 글자로 찍지 않고 0 과 1 로 본다', () => {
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
