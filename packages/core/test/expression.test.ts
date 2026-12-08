import { describe, expect, it } from 'vitest';
import { forbiddenHits, loadConfig, validateExpression, type Expression, forbiddenHitsDeep } from '../src/index.js';

const cfg = loadConfig();
const ctx = { elements: cfg.elements, binds: ['spend.items[].amount', 'spend.total'], maxPrimitives: 24 };

const good: Expression = {
  act: 'gauge',
  why: '어디에 가장 많이 흘렀는지 한눈에 가늠하기 위해',
  form: [
    { id: 'ground', slot: 'ground', shape: 'soft' },
    { id: 'heap', slot: 'sign', parent: 'ground', shape: 'round' },
    { id: 'name', slot: 'name', parent: 'heap', anchor: 'start' },
  ],
  perception: { size: 0.8, density: 0.4 },
  bind: [
    { primitive_id: 'heap', path: 'spend.items[].amount', channel: 'size' },
    { primitive_id: 'name', path: 'spend.total', channel: 'text' },
  ],
  relations: [],
  genes_used: [],
};

describe('구성안 검증', () => {
  it('schema 파일과 zod 의 열거값이 같다', () => {
    const schema = cfg.expressionSchema as any;
    expect(schema.properties.form.items.properties.slot.enum).toEqual(cfg.elements.slots);
    expect(Object.keys(schema.$defs.perception.properties)).toEqual(cfg.elements.perception);
    expect(schema.properties.form.maxItems).toBe(24);
  });

  it('올바른 구성안은 통과한다', () => {
    const r = validateExpression(good, ctx);
    expect(r.issues).toEqual([]);
    expect(r.ok).toBe(true);
  });

  it('원소에 없는 act 는 거부한다', () => {
    const r = validateExpression({ ...good, act: 'render' }, ctx);
    expect(r.ok).toBe(false);
    expect(r.issues[0]!.code).toBe('act');
  });

  // 24-39: 손 동작은 묶음 전체("목록을 펼친다")에도 닿는다.
  it('손 동작은 잎을 품은 묶음 경로도 받는다. 없는 묶음은 거부한다', () => {
    const on = (bind: string) =>
      validateExpression(
        { ...good, interactions: [{ primitive_id: 'heap', gesture: 'push', effect: { kind: 'detail', bind } }] },
        ctx,
      ).issues.filter((i) => i.code === 'bind_path');
    expect(on('spend.items')).toEqual([]);
    expect(on('spend.items[]')).toEqual([]);
    expect(on('spend')).toEqual([]);
    expect(on('spend.nope')).toHaveLength(1);
  });

  it('없는 데이터 경로는 거부한다', () => {
    const r = validateExpression(
      { ...good, bind: [{ primitive_id: 'heap', path: 'spend.nope', channel: 'size' }] },
      ctx,
    );
    expect(r.issues.some((i) => i.code === 'bind_path')).toBe(true);
  });

  it('없는 프리미티브를 가리키는 bind 를 거부한다', () => {
    const r = validateExpression(
      { ...good, bind: [{ primitive_id: 'ghost', path: 'spend.total', channel: 'text' }] },
      ctx,
    );
    expect(r.issues.some((i) => i.code === 'bind_target')).toBe(true);
  });

  it('parent 순환을 거부한다', () => {
    const r = validateExpression(
      {
        ...good,
        form: [
          { id: 'a', slot: 'ground', parent: 'b' },
          { id: 'b', slot: 'ground', parent: 'a' },
        ],
        bind: [],
      },
      ctx,
    );
    expect(r.issues.some((i) => i.code === 'parent')).toBe(true);
  });

  it('스키마에 없는 키를 거부한다', () => {
    const r = validateExpression({ ...good, html: '<div/>' }, ctx);
    expect(r.issues[0]!.code).toBe('schema');
  });

  it('프리미티브 상한을 넘기면 거부한다', () => {
    const form = Array.from({ length: 25 }, (_, i) => ({ id: `p${i}`, slot: 'sign' as const }));
    const r = validateExpression({ ...good, form, bind: [] }, ctx);
    expect(r.ok).toBe(false);
  });

  // 원칙 9: forbidden 은 금지 목록이 아니라 **검출 지표**다. 세되 되돌리지 않는다(24-37).
  it('금지 어휘는 세지만 되돌리지 않는다', () => {
    const out = { ...good, why: '지출 카드 묶음을 보여준다' };
    const r = validateExpression(out, ctx);
    expect(r.issues.some((i) => i.code === 'forbidden')).toBe(false);
    expect(forbiddenHitsDeep(out, cfg.elements.forbidden)).toContain('카드');
  });

  it('문구 속 데이터 값을 거부한다', () => {
    const r = validateExpression({ ...good, why: '식비로 320000원을 썼다' }, ctx);
    expect(r.issues.some((i) => i.code === 'value_literal')).toBe(true);
  });
});

describe('금지 어휘 탐지', () => {
  it('영어는 낱말 경계로만 잡는다', () => {
    expect(forbiddenHits('a card here', cfg.elements.forbidden)).toContain('card');
    expect(forbiddenHits('cardigan discard', cfg.elements.forbidden)).toEqual([]);
  });

  it('한글은 다른 낱말의 일부면 잡지 않는다', () => {
    expect(forbiddenHits('표를 그린다', cfg.elements.forbidden)).toContain('표');
    expect(forbiddenHits('표현과 지표, 목표', cfg.elements.forbidden)).toEqual([]);
    expect(forbiddenHits('탭하면 열린다', cfg.elements.forbidden)).toContain('탭');
  });
});

describe('금지 어휘 검사 기준', () => {
  it('값만 본다. 데이터 경로에 섞인 칸 이름은 걸지 않는다', () => {
    const forbidden = ['list', 'table', '표'];
    // 값에 있으면 잡는다
    expect(forbiddenHitsDeep({ why: 'a list of things' }, forbidden)).toEqual(['list']);
    // 칸 이름(키)에만 있으면 잡지 않는다. 사용자 데이터 경로가 그런 이름일 수 있다.
    expect(forbiddenHitsDeep({ list: 1, table: { 표: 2 } }, forbidden)).toEqual([]);
    // 중첩된 값도 본다
    expect(forbiddenHitsDeep({ a: [{ b: ['table'] }] }, forbidden)).toEqual(['table']);
  });
});
