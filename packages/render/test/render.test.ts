import { describe, expect, it } from 'vitest';
import { loadConfig, type Expression } from '@genesis/core';
import { baseCss, documentHtml, entityHtml, measure, measureAll, resolveBinds } from '../src/index.js';

const cfg = loadConfig();
const r = cfg.render;

/** 폭이 있는 자료. 한도가 없으면 막대를 그리지 않는 것이 맞는 동작이다(24-32). */
const DATA = { items: [{ amount: 1 }, { amount: 5 }, { amount: 9 }], t: '글' };

function expr(extra: Partial<Expression> = {}): Expression {
  return {
    act: 'gauge',
    form: [
      { id: 'area', primitive: 'region', slot: 'ground', material: 'ground', shape: 'soft' },
      { id: 'lump', primitive: 'mark', slot: 'track', parent: 'area', material: 'water', shape: 'round' },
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
      form: Array.from({ length: 10 }, (_, i) => ({ id: `m${i}`, primitive: 'mark', slot: 'sign' as const })),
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
    const html = entityHtml({ id: 'e1', data: DATA, expression: expr() }, pos, { cfg: r });
    const area = html.indexOf('data-id="area"');
    const lump = html.indexOf('data-id="lump"');
    expect(area).toBeGreaterThan(-1);
    expect(lump).toBeGreaterThan(area); // 자식이 부모 안에 있다
  });

  // 생김새를 정하는 것은 그리기 단위가 아니라 **자리**다 (DECISIONS 24-28).
  it('자리가 번역표의 부품을 정한다', () => {
    const html = entityHtml(
      {
        id: 'e1',
        data: DATA,
        expression: expr({
          form: [{ id: 'g', primitive: 'mark', slot: 'track' }],
          bind: [{ primitive_id: 'g', path: 'items[].amount', channel: 'size' }],
        }),
      },
      pos,
      { cfg: r },
    );
    expect(html).toContain(`class="${r.slot['track']!.cls}`);
  });

  // 24-28: 가짜 진행률을 꾸며내지 않는다. 걸린 양이 없으면 끝을 모르는 기다림이다.
  // 24-32: 찰 것이 없는 길은 둘 중 하나다 — 기다림이면 길 위를 오가고, 그 밖에는 안 그린다.
  // 한도를 모르는 양에 막대를 두면 사람이 없는 눈금을 읽는다 (원칙 13 문턱).
  it('양이 걸리지 않은 길은, 기다림이면 끝 모르는 기다림이 되고 그 밖에는 그려지지 않는다', () => {
    const one = (act: string) =>
      entityHtml(
        { id: 'e1', expression: expr({ act, form: [{ id: 'g', primitive: 'mark', slot: 'track' }], bind: [] }) },
        pos,
        { cfg: r },
      );
    expect(one('wait')).toContain('waiting');
    expect(one('gauge')).not.toContain('rw-meter');
  });

  it('한도를 모르는 숫자 하나에는 막대를 두지 않는다 (절반 찬 막대 금지)', () => {
    const html = entityHtml(
      {
        id: 'e1',
        data: { 쓴_돈: 2600000 },
        expression: expr({
          form: [{ id: 'g', primitive: 'mark', slot: 'track' }],
          bind: [{ primitive_id: 'g', path: '쓴_돈', channel: 'size' }],
        }),
      },
      pos,
      { cfg: r },
    );
    expect(html).not.toContain('--fill:0.5');
    expect(html).not.toContain('rw-meter');
  });

  it('같은 글자라도 자리에 따라 다르게 생긴다', () => {
    const one = (slot: 'name' | 'note' | 'value') =>
      entityHtml(
        {
          id: 'e1',
          data: { t: '같은 글' },
          expression: expr({
            form: [{ id: 'g', primitive: 'glyph', slot }],
            bind: [{ primitive_id: 'g', path: 't', channel: 'text' }],
          }),
        },
        pos,
        { cfg: r },
      );
    expect(one('name')).toContain(r.slot['name']!.cls);
    expect(one('note')).toContain(r.slot['note']!.cls);
    expect(one('value')).toContain(r.slot['value']!.cls);
    expect(one('name')).not.toBe(one('note'));
  });

  it('손잡이는 집을 수 있는 자리로 표시된다', () => {
    const html = entityHtml(
      { id: 'e1', expression: expr({ form: [{ id: 'h', primitive: 'handle', slot: 'grip' }] }) },
      pos,
      { cfg: r },
    );
    expect(html).toContain(`class="${r.slot['grip']!.cls}"`);
  });

  it('데이터 값이 HTML 에 들어가지 않는다 (절대원칙 5)', () => {
    const html = entityHtml({ id: 'e1', expression: expr({ why: '쌓인 양을 가늠한다' }) }, pos, { cfg: r });
    expect(html).not.toContain('items[].amount'); // bind 경로도 그리지 않는다
    expect(html).not.toContain('쌓인 양');
  });

  it('값에 따옴표나 꺾쇠가 있어도 HTML 이 깨지지 않는다', () => {
    const html = entityHtml(
      {
        id: 'e"1',
        data: DATA,
        expression: expr({
          form: [{ id: '<a>', primitive: 'glyph', slot: 'name' }],
          bind: [{ primitive_id: '<a>', path: 't', channel: 'text' }],
        }),
      },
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
    const a = documentHtml(entities, view, { cfg: r });
    const b = documentHtml([...entities].reverse(), view, { cfg: r });
    expect(b).toBe(a);
    expect(a).toContain('<!doctype html>');
  });
});

describe('되돌린 것 — 글자 층·재질·관계·동작 (DECISIONS 21·22장)', () => {
  const E = (over: Record<string, unknown>) => expr(over as never);
  const pos = { x: 0, y: 0, w: 100, h: 80 };

  // 24-28: 관계는 **줄 안의 차례**를 정하고, 견줌은 줄 자체를 나눈다.
  it('차례 관계가 줄 안의 앞뒤를 정한다', () => {
    const base = {
      form: [
        { id: 'a', primitive: 'glyph', slot: 'name' },
        { id: 'b', primitive: 'glyph', slot: 'note' },
      ],
      bind: [
        { primitive_id: 'a', path: 't', channel: 'text' },
        { primitive_id: 'b', path: 't', channel: 'text' },
      ],
    };
    const ab = entityHtml(
      { id: 'e', data: DATA, expression: E({ ...base, relations: [{ from: 'a', to: 'b', kind: 'order' }] }) },
      pos,
      { cfg: r },
    );
    const ba = entityHtml(
      { id: 'e', data: DATA, expression: E({ ...base, relations: [{ from: 'b', to: 'a', kind: 'order' }] }) },
      pos,
      { cfg: r },
    );
    expect(ab).not.toBe(ba);
    expect(ab.indexOf('data-id="a"')).toBeLessThan(ab.indexOf('data-id="b"'));
    expect(ba.indexOf('data-id="b"')).toBeLessThan(ba.indexOf('data-id="a"'));
  });

  it('견줌 관계는 줄을 나눠 같은 자로 세운다', () => {
    const compare = entityHtml(
      {
        id: 'e',
        data: DATA,
        expression: E({
          form: [
            { id: 'a', primitive: 'mark', slot: 'track' },
            { id: 'b', primitive: 'mark', slot: 'track' },
          ],
          bind: [
            { primitive_id: 'a', path: 'items[].amount', channel: 'size' },
            { primitive_id: 'b', path: 'items[].amount', channel: 'size' },
          ],
          relations: [{ from: 'a', to: 'b', kind: 'compare' }],
        }),
      },
      pos,
      { cfg: r },
    );
    expect(compare).toContain(r.axis['compare']!);
  });

  it('관계는 버리지 않고 실린다', () => {
    const html = entityHtml(
      {
        id: 'e',
        expression: E({
          form: [
            { id: 'a', primitive: 'mark', slot: 'sign' },
            { id: 'b', primitive: 'mark', slot: 'sign' },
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
          form: [{ id: 'h', primitive: 'handle', slot: 'grip' }],
          interactions: [{ primitive_id: 'h', gesture: 'turn', effect: { kind: 'period' } }],
        }),
      },
      pos,
      { cfg: r },
    );
    expect(html).toContain('data-gesture="turn"');
    expect(html).toContain('data-effect="period"');
  });

  it('색과 부품이 디자인 시스템에서 온다 (수치를 짓지 않는다)', () => {
    // 재질은 이제 디자인 시스템의 색 갈래로만 드러난다 — 번역기가 무늬를 짓지 않는다.
    const css = baseCss(r, cfg.design);
    expect(css).toContain('--ground:');
    expect(css).toContain('--sky:');
    expect(css).toContain('.rw-meter');
  });

  it('글자는 숨기지 않고 길면 줄여 보인다 (DECISIONS 21장)', () => {
    const css = baseCss(r, cfg.design);
    expect(css).not.toContain('display:none');
    expect(css).toContain('text-overflow:ellipsis');
  });

  it('누르는 것은 디자인 시스템의 터치 크기를 쓴다 (짓지 않는다)', () => {
    const css = baseCss(r, cfg.design);
    expect(css).toContain('min-height:var(--size-touch)');
    expect(css).toContain('--size-touch:');
  });

  it('행위가 묶음의 생김새를 정한다', () => {
    const find = entityHtml({ id: 'e', expression: E({ act: 'find', form: [{ id: 'a', primitive: 'mark', slot: 'sign' }] }) }, pos, { cfg: r });
    const warn = entityHtml({ id: 'e', expression: E({ act: 'warn', form: [{ id: 'a', primitive: 'mark', slot: 'sign' }] }) }, pos, { cfg: r });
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
    const e = expr({ form: [{ id: 'a', primitive: 'mark', slot: 'sign' }], bind: [{ primitive_id: 'a', path, channel: channel as 'size' }] });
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

describe('자리 — 기성 해법에서 가져온 것 (DECISIONS 24-28)', () => {
  const r2 = cfg.render;
  const pos2 = { x: 0, y: 0, w: 390, h: 400 };

  // 지금여기는 "여럿 중 지금 것" 이다. 줄마다 서면 아무것도 가리키지 못한다.
  it('지금여기는 개체 하나에 하나만 그려진다', () => {
    const html = entityHtml(
      {
        id: 'e',
        data: { items: [{ n: 'ㄱ' }, { n: 'ㄴ' }, { n: 'ㄷ' }] },
        expression: {
          act: 'find',
          form: [
            { id: 'shelf', primitive: 'region', slot: 'ground' },
            { id: 'here', primitive: 'mark', slot: 'here', parent: 'shelf' },
            { id: 'name', primitive: 'glyph', slot: 'name', parent: 'shelf' },
          ],
          perception: {},
          bind: [
            { primitive_id: 'here', path: 'items[].n', channel: 'text' },
            { primitive_id: 'name', path: 'items[].n', channel: 'text' },
          ],
          relations: [],
          genes_used: [],
        },
      },
      pos2,
      { cfg: r2 },
    );
    expect((html.match(/rw-here/g) ?? []).length).toBe(1);
  });

  // 아무 뜻 없는 점이 줄마다 서면 읽는 것을 방해한다.
  it('뜻 없는 표식은 그리지 않는다', () => {
    const one = (warmth?: number) =>
      entityHtml(
        {
          id: 'e',
          expression: {
            act: 'warn',
            form: [
              {
                id: 's',
                primitive: 'mark',
                slot: 'sign',
                ...(warmth === undefined ? {} : { perception: { warmth } }),
              },
            ],
            perception: {},
            bind: [],
            relations: [],
            genes_used: [],
          },
        },
        pos2,
        { cfg: r2 },
      );
    expect(one()).not.toContain('rw-sign');
    expect(one(0.95)).toContain('rw-sign');
  });
});

describe('상태 — 데이터가 켠다 (DECISIONS 24-32)', () => {
  const r3 = cfg.render;
  const pos3 = { x: 0, y: 0, w: 390, h: 400 };
  const one = (warmth: number) =>
    entityHtml(
      {
        id: 'e',
        data: { 이름: '서버', 상태: warmth },
        expression: {
          act: 'warn',
          form: [
            { id: 'n', primitive: 'glyph', slot: 'name' },
            { id: 's', primitive: 'mark', slot: 'sign' },
          ],
          perception: {},
          bind: [
            { primitive_id: 'n', path: '이름', channel: 'text' },
            { primitive_id: 's', path: '상태', channel: 'warmth' },
          ],
          relations: [],
          genes_used: [],
        },
      },
      pos3,
      { cfg: r3 },
    );

  it('온도가 주의 문턱을 넘으면 그 줄이 오류 상태가 된다', () => {
    // 값 하나뿐이라 폭이 없다 -> levelsOf 가 빈 배열을 준다. 그래서 두 값으로 잰다.
    const hot = entityHtml(
      {
        id: 'e',
        data: { 목록: [{ 이름: '가', 상태: 0 }, { 이름: '나', 상태: 1 }] },
        expression: {
          act: 'warn',
          form: [
            { id: 'n', primitive: 'glyph', slot: 'name' },
            { id: 's', primitive: 'mark', slot: 'sign' },
          ],
          perception: {},
          bind: [
            { primitive_id: 'n', path: '목록[].이름', channel: 'text' },
            { primitive_id: 's', path: '목록[].상태', channel: 'warmth' },
          ],
          relations: [],
          genes_used: [],
        },
      },
      pos3,
      { cfg: r3 },
    );
    // 두 줄 중 뜨거운 줄만 오류다
    expect((hot.match(/rw-line[^"]*\bbad\b/g) ?? []).length).toBe(1);
    expect(one(0)).not.toContain('bad');
  });
});

describe('크기·빽빽함 — 말이 화면에 닿는가 (DECISIONS 24-33)', () => {
  const r4 = cfg.render;
  const pos4 = { x: 0, y: 0, w: 390, h: 400 };
  const draw = (perception: Record<string, number>) =>
    entityHtml(
      {
        id: 'e',
        data: { 이름: '아침 정리' },
        expression: {
          act: 'find',
          form: [{ id: 'n', primitive: 'glyph', slot: 'name' }],
          perception,
          bind: [{ primitive_id: 'n', path: '이름', channel: 'text' }],
          relations: [],
          genes_used: [],
        },
      },
      pos4,
      { cfg: r4 },
    );

  // 검증 세션이 찾은 것: "크게" 를 네 번 해도 HTML 이 한 글자도 안 바뀌었다.
  it('"크게" 가 화면을 바꾼다', () => {
    expect(draw({ size: 0.5 })).not.toBe(draw({ size: 1 }));
    expect(draw({ size: 1 })).toContain('data-size="4"');
    expect(draw({ size: 0 })).toContain('data-size="0"');
  });

  it('"빽빽하게"·"성기게" 가 화면을 바꾼다', () => {
    expect(draw({ density: 0.5 })).not.toBe(draw({ density: 1 }));
    expect(draw({ density: 1 })).toContain('data-density="3"');
    expect(draw({ density: 0 })).toContain('data-density="0"');
  });

  it('기본 칸이면 칸을 적지 않는다 (기본은 부품 CSS 가 안다)', () => {
    const mid = draw({ size: 0.5, density: 0.5 });
    expect(mid).not.toContain('data-size');
    expect(mid).not.toContain('data-density');
  });

  it('한 칸 움직이는 것으로는 사다리가 넘어가지 않을 수도 있다 — 하지만 끝까지 가면 반드시 바뀐다', () => {
    const steps = [0, 0.25, 0.5, 0.75, 1].map((v) => draw({ size: v }));
    expect(new Set(steps).size).toBe(5);
  });
});

describe('되풀이되는 묶음 안의 고정 글 (DECISIONS 24-36)', () => {
  it('되풀이하지 않는 글은 줄마다 되풀이되지 않는다', () => {
    const html = entityHtml(
      {
        id: 'e',
        data: { 다음: '14:00 주간 점검', 목록: [{ 이름: '가' }, { 이름: '나' }, { 이름: '다' }] },
        expression: {
          act: 'find',
          form: [
            { id: 'shelf', primitive: 'region', slot: 'ground' },
            { id: 'item', primitive: 'region', slot: 'ground', parent: 'shelf' },
            { id: 'over', primitive: 'glyph', slot: 'over', parent: 'item' },
            { id: 'name', primitive: 'glyph', slot: 'name', parent: 'item' },
          ],
          perception: {},
          bind: [
            { primitive_id: 'item', path: '목록[].이름', channel: 'text' },
            { primitive_id: 'over', path: '다음', channel: 'text' },
            { primitive_id: 'name', path: '목록[].이름', channel: 'text' },
          ],
          relations: [],
          genes_used: [],
        },
      },
      { x: 0, y: 0, w: 390, h: 400 },
      { cfg: cfg.render },
    );
    expect((html.match(/14:00 주간 점검/g) ?? []).length).toBe(1);
    expect((html.match(/rw-name/g) ?? []).length).toBe(3);
  });
});
