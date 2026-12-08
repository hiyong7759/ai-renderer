import { describe, expect, it } from 'vitest';
import { forbiddenHits, loadConfig, type Expression } from '@genesis/core';
import { buildSystemPrompt, buildUserMessage, toolInputSchema } from '../src/prompt.js';
import { coreFingerprint, express } from '../src/express.js';
import type { ModelCaller } from '../src/client.js';

const cfg = loadConfig();
const binds = ['total', 'items[].amount', 'items[].name'];

const good: Expression = {
  act: 'gauge',
  why: '무엇이 가장 크게 쌓였는지 한눈에 가늠하기 위해',
  form: [
    { id: 'floor', slot: 'ground', shape: 'soft' },
    { id: 'heap', slot: 'sign', parent: 'floor' },
    { id: 'label', slot: 'name', parent: 'heap' },
  ],
  perception: { size: 0.7 },
  bind: [
    { primitive_id: 'heap', path: 'items[].amount', channel: 'size' },
    { primitive_id: 'label', path: 'items[].name', channel: 'text' },
  ],
  relations: [],
  genes_used: [],
};

function callerOf(...outputs: unknown[]): ModelCaller {
  let i = 0;
  return async () => ({
    tool_input: outputs[Math.min(i++, outputs.length - 1)],
    stop_reason: 'tool_use',
    usage: { input_tokens: 10, output_tokens: 20 },
    model_id: 'stub',
  });
}

const req = {
  act_hint: 'gauge',
  data_shape: { root: 'object' as const, nodes: [], truncated: false },
  binds,
  environment: { device: 0, space_room: 0.2 },
  parents: [],
  adapt_axes: [],
};

describe('발현 흐름', () => {
  it('유효한 출력은 그대로 받는다', async () => {
    const out = await express(cfg, callerOf(good), req);
    expect(out.ok).toBe(true);
    expect(out.source).toBe('model');
    expect(out.attempts).toHaveLength(1);
  });

  it('처음 틀리면 오류를 붙여 한 번 다시 묻는다', async () => {
    const out = await express(cfg, callerOf({ ...good, act: 'render' }, good), req);
    expect(out.source).toBe('retry');
    expect(out.attempts).toHaveLength(2);
    expect(out.attempts[0]!.issues[0]!.code).toBe('act');
  });

  it('두 번 틀리고 부모가 있으면 부모 형태를 변이 없이 쓴다', async () => {
    const out = await express(cfg, callerOf({ nope: 1 }), {
      ...req,
      parents: [{ gene_id: 'g0000000000000001', act: 'gauge', form_spec: { ...good, genes_used: undefined } }],
    });
    expect(out.source).toBe('fallback_parent');
    expect(out.fallback).toBe('parent_form');
    expect(out.expression!.genes_used).toEqual(['g0000000000000001']);
  });

  it('부모도 없으면 실패를 숨기지 않는다', async () => {
    const out = await express(cfg, callerOf({ nope: 1 }), req);
    expect(out.ok).toBe(false);
    expect(out.source).toBe('none');
    expect(out.expression).toBeNull();
  });

  it('모델 호출 오류도 시도 기록에 남는다', async () => {
    const out = await express(cfg, async () => {
      throw new Error('보내기 실패');
    }, req);
    expect(out.ok).toBe(false);
    expect(out.attempts.every((a) => a.error)).toBe(true);
  });

  it('족보용 버전이 모두 실려 나온다', async () => {
    const out = await express(cfg, callerOf(good), req);
    expect(out.model_id).toBe(cfg.principles.model.expression_model);
    expect(out.prompt_version).toBe(cfg.principles.model.prompt_version);
    expect(out.ideal_version).toBe(cfg.ideal.version);
    expect(out.element_version).toBe(cfg.elements.version);
  });
});

describe('핵심 구조 지문', () => {
  it('id 이름과 지각 값이 달라도 같은 뼈대면 같다', () => {
    const renamed: Expression = {
      ...good,
      why: '다른 설명',
      perception: { size: 0.2 },
      form: [
        { id: 'a', slot: 'ground' },
        { id: 'b', slot: 'sign', parent: 'a' },
        { id: 'c', slot: 'name', parent: 'b' },
      ],
      bind: [
        { primitive_id: 'b', path: 'items[].amount', channel: 'size' },
        { primitive_id: 'c', path: 'items[].name', channel: 'text' },
      ],
    };
    expect(coreFingerprint(renamed)).toBe(coreFingerprint(good));
  });

  it('중첩 구조가 달라지면 달라진다', () => {
    const flat: Expression = {
      ...good,
      form: [
        { id: 'floor', slot: 'ground' },
        { id: 'heap', slot: 'sign' },
        { id: 'label', slot: 'name' },
      ],
    };
    expect(coreFingerprint(flat)).not.toBe(coreFingerprint(good));
  });

  it('데이터 연결이 달라지면 달라진다', () => {
    const other: Expression = {
      ...good,
      bind: [{ primitive_id: 'heap', path: 'total', channel: 'size' }],
    };
    expect(coreFingerprint(other)).not.toBe(coreFingerprint(good));
  });
});

describe('프롬프트', () => {
  it('이상향과 원소가 시스템 프롬프트에 들어간다', () => {
    const s = buildSystemPrompt(cfg);
    for (const a of cfg.elements.acts) expect(s).toContain(a);
    for (const p of cfg.elements.slots) expect(s).toContain(p);
    expect(s).toContain(cfg.ideal.version);
  });

  it('금지 어휘는 금지 목록 줄에서만 나온다', () => {
    const lines = buildSystemPrompt(cfg).split('\n');
    const guard = lines.filter((l) => !l.startsWith('- 다음 낱말은 쓰지 않는다'));
    for (const line of guard) {
      expect(forbiddenHits(line, cfg.elements.forbidden), line).toEqual([]);
    }
  });

  it('strict 로 보낼 때는 strict 가 받지 않는 제약을 떼어낸다', () => {
    const plain = JSON.stringify(toolInputSchema(cfg.expressionSchema));
    const strict = JSON.stringify(toolInputSchema(cfg.expressionSchema, { strict: true }));
    // 떼기 전에는 들어 있다 (떼어낼 것이 실제로 있는지 확인)
    expect(plain).toContain('"minimum"');
    expect(plain).toContain('"maxLength"');
    for (const key of ['minimum', 'maximum', 'maxLength', 'minItems', 'maxItems', 'pattern']) {
      expect(strict, key).not.toContain(`"${key}"`);
    }
    // 칸 이름과 설명은 남아 있어야 한다
    expect(strict).toContain('"additionalProperties":false');
    expect(strict).toContain('"description"');
    expect(JSON.parse(strict).properties.form.items.properties.slot.enum).toBeTruthy();
  });

  it('사용자 메시지는 SPEC 4.2 의 키를 담는다', () => {
    const msg = JSON.parse(buildUserMessage({ ...req, utterance: '어디에 제일 많이 썼어?' }));
    expect(Object.keys(msg).sort()).toEqual(
      ['act_hint', 'adapt_axes', 'binds', 'data_shape', 'environment', 'parents', 'utterance'].sort(),
    );
  });

  it('도구 입력 스키마에서 메타 키를 떼어낸다', () => {
    const s = toolInputSchema(cfg.expressionSchema);
    expect(s['$schema']).toBeUndefined();
    expect(s['$id']).toBeUndefined();
    expect(s['type']).toBe('object');
    expect(s['$defs']).toBeDefined();
  });
});

describe('지문의 데이터 연결 정의', () => {
  const base = {
    act: 'gauge',
    form: [
      { id: 'area', slot: 'ground' as const },
      { id: 'lump', slot: 'sign' as const, parent: 'area' },
    ],
    perception: { size: 0.5 },
    relations: [],
    genes_used: [],
  };

  it('같은 연결을 두 번 적어도 다른 구성안으로 세지 않는다', () => {
    const once = { ...base, bind: [{ primitive_id: 'lump', path: 'items[].amount', channel: 'size' as const }] };
    const twice = {
      ...base,
      bind: [
        { primitive_id: 'lump', path: 'items[].amount', channel: 'size' as const },
        { primitive_id: 'lump', path: 'items[].amount', channel: 'size' as const },
      ],
    };
    expect(coreFingerprint(twice)).toBe(coreFingerprint(once));
  });

  it('같은 데이터라도 붙는 자리가 다르면 다른 구성안이다', () => {
    const onLump = { ...base, bind: [{ primitive_id: 'lump', path: 'items[].amount', channel: 'size' as const }] };
    const onArea = { ...base, bind: [{ primitive_id: 'area', path: 'items[].amount', channel: 'size' as const }] };
    expect(coreFingerprint(onArea)).not.toBe(coreFingerprint(onLump));
  });

  it('id 이름만 바꾸는 것은 같은 구성안이다', () => {
    const a = { ...base, bind: [{ primitive_id: 'lump', path: 'items[].amount', channel: 'size' as const }] };
    const b = {
      ...base,
      form: [
        { id: 'x1', slot: 'ground' as const },
        { id: 'x2', slot: 'sign' as const, parent: 'x1' },
      ],
      bind: [{ primitive_id: 'x2', path: 'items[].amount', channel: 'size' as const }],
    };
    expect(coreFingerprint(b)).toBe(coreFingerprint(a));
  });
});

describe('적응하지 않은 자식은 엔진이 되돌린다', () => {
  const parentExpr = {
    act: 'gauge',
    form: [{ id: 'a', slot: 'ground' as const }],
    perception: { size: 0.5 },
    bind: [{ primitive_id: 'a', path: 'items[].amount', channel: 'size' as const }],
    relations: [],
    genes_used: [],
  };
  const parentReq = {
    act_hint: 'gauge',
    data_shape: req.data_shape,
    binds: req.binds,
    environment: req.environment,
    parents: [{ gene_id: 'g1', act: 'gauge', form_spec: parentExpr }],
    adapt_axes: [{ axis: 'space_room', from: 0.2, to: 0.9 }],
  };

  it('부모와 똑같이 내면 다시 부른다', async () => {
    let calls = 0;
    const caller: ModelCaller = async () => {
      calls++;
      // 1차는 부모를 그대로, 2차는 지각 값을 움직인다.
      const perception = calls === 1 ? { size: 0.5 } : { size: 0.9 };
      return {
        tool_input: { ...parentExpr, perception },
        stop_reason: 'tool_use',
        usage: { input_tokens: 1, output_tokens: 1 },
        model_id: 'stub',
      };
    };
    const out = await express(cfg, caller, parentReq);
    expect(calls).toBe(2);
    expect(out.ok).toBe(true);
    expect(out.source).toBe('retry');
    expect(out.attempts[0]!.issues.map((i) => i.code)).toEqual(['inert']);
    expect(out.expression!.perception.size).toBe(0.9);
  });

  it('지각 값 하나만 움직여도 그대로 받는다', async () => {
    const caller: ModelCaller = async () => ({
      tool_input: { ...parentExpr, perception: { size: 0.51 } },
      stop_reason: 'tool_use',
      usage: { input_tokens: 1, output_tokens: 1 },
      model_id: 'stub',
    });
    const out = await express(cfg, caller, parentReq);
    expect(out.ok).toBe(true);
    expect(out.source).toBe('model');
    expect(out.attempts).toHaveLength(1);
  });

  it('바꿀 축이 없으면(창세) 똑같아도 걸지 않는다', async () => {
    const caller: ModelCaller = async () => ({
      tool_input: parentExpr,
      stop_reason: 'tool_use',
      usage: { input_tokens: 1, output_tokens: 1 },
      model_id: 'stub',
    });
    const out = await express(cfg, caller, { ...parentReq, adapt_axes: [] });
    expect(out.ok).toBe(true);
    expect(out.attempts).toHaveLength(1);
  });
});

describe('막대 옆 숫자는 막대의 값이다 (DECISIONS 24-33)', () => {
  // 되돌리지 않고 **엔진이 고친다** — 규칙이지 취향이 아니다(원칙 4).
  it('어긋나면 숫자를 막대에 맞추고, 모델이 고른 것은 보조 글로 옮긴다', async () => {
    const out = await express(cfg, callerOf({
      act: 'compare',
      form: [
        { id: 'row', slot: 'ground' },
        { id: 'name', slot: 'name', parent: 'row' },
        { id: 'note', slot: 'note', parent: 'row' },
        { id: 'track', slot: 'track', parent: 'row' },
        { id: 'fill', slot: 'fill', parent: 'track' },
        { id: 'figure', slot: 'value', parent: 'row' },
      ],
      perception: { size: 0.5 },
      bind: [
        { primitive_id: 'name', path: '목록[].제목', channel: 'text' },
        { primitive_id: 'fill', path: '목록[].무게', channel: 'size' },
        { primitive_id: 'figure', path: '목록[].남은_날', channel: 'text' },
      ],
      relations: [{ from: 'row', to: 'row', kind: 'compare' }],
      genes_used: [],
    }), {
      ...req,
      act_hint: 'compare',
      binds: ['목록[].제목', '목록[].무게', '목록[].남은_날'],
    });
    const bind = out.expression!.bind;
    const figure = bind.find((b) => b.primitive_id === 'figure')!;
    // 숫자가 막대에 맞춰졌다
    expect(figure.path).toBe('목록[].무게');
    // 모델이 고른 것은 버려지지 않고 보조 글로 갔다
    expect(bind.find((b) => b.primitive_id === 'note')?.path).toBe('목록[].남은_날');
  });
});

describe('걸린 글은 반드시 보인다 (DECISIONS 24-34)', () => {
  it('글을 그리지 않는 자리에 글을 걸면 되돌린다', async () => {
    const bad = {
      act: 'find',
      form: [
        { id: 'shelf', slot: 'ground' },
        { id: 'here', slot: 'here', parent: 'shelf' },
      ],
      perception: { size: 0.5 },
      bind: [{ primitive_id: 'here', path: 'items[].name', channel: 'text' }],
      relations: [],
      genes_used: [],
    };
    const out = await express(cfg, callerOf(bad, bad), { ...req, act_hint: 'find' });
    // 두 번 다 같은 잘못을 내면 받지 않는다
    expect(out.attempts.some((a) => a.issues.some((i) => i.code === 'text_lost'))).toBe(true);
  });
});

describe('반드시 채울 자리는 "그려질 것" 이 있어야 한다 (DECISIONS 24-35)', () => {
  const seedForm = [
    { id: 'meter', slot: 'ground' },
    { id: 'name', slot: 'name', parent: 'meter', must: true },
    { id: 'track', slot: 'track', parent: 'meter' },
    { id: 'level', slot: 'fill', parent: 'track', must: true },
    { id: 'figure', slot: 'value', parent: 'meter' },
  ];
  const parent = {
    gene_id: 'gauge.meter',
    act: 'gauge',
    form_spec: { act: 'gauge', form: seedForm, perception: {}, bind: [], relations: [] },
  };
  const shaped = {
    root: 'object' as const,
    nodes: [
      { path: '곳', type: 'string' as const, count: 1 },
      // 숫자 하나뿐이고 폭이 없다 — 길이가 나올 수 없다
      { path: '지금_기온', type: 'number' as const, count: 1, min: 1, max: 1 },
      { path: '항목[].금액', type: 'number' as const, count: 4, min: 10, max: 90 },
    ],
    truncated: false,
  };
  const child = (path: string) => ({
    act: 'gauge',
    form: seedForm,
    perception: { size: 0.5 },
    bind: [
      { primitive_id: 'name', path: '곳', channel: 'text' },
      { primitive_id: 'level', path, channel: 'size' },
      { primitive_id: 'figure', path, channel: 'text' },
    ],
    relations: [],
    genes_used: ['gauge.meter'],
  });

  it('한도 없는 숫자 하나를 막대에 걸면 되돌린다 (경로는 적혀 있어도)', async () => {
    const out = await express(cfg, callerOf(child('지금_기온'), child('지금_기온')), {
      ...req,
      act_hint: 'gauge',
      data_shape: shaped,
      binds: ['곳', '지금_기온', '항목[].금액'],
      parents: [parent],
    });
    expect(out.attempts.some((a) => a.issues.some((i) => i.code === 'empty_must'))).toBe(true);
  });

  it('되풀이되는 숫자를 걸면 받는다', async () => {
    const out = await express(cfg, callerOf(child('항목[].금액')), {
      ...req,
      act_hint: 'gauge',
      data_shape: shaped,
      binds: ['곳', '지금_기온', '항목[].금액'],
      parents: [parent],
    });
    expect(out.source).toBe('model');
  });

  // 24-39: 길이만 있고 숫자가 없으면 "얼마" 를 못 읽는다(원칙 13 문턱).
  it('막대 곁에 값이 없으면 되돌린다', async () => {
    const bare = { ...child('항목[].금액'), form: seedForm.filter((f) => f.id !== 'figure') };
    bare.bind = bare.bind.filter((b) => b.primitive_id !== 'figure');
    const out = await express(cfg, callerOf(bare, bare), {
      ...req,
      act_hint: 'gauge',
      data_shape: shaped,
      binds: ['곳', '지금_기온', '항목[].금액'],
      parents: [parent],
    });
    expect(out.attempts.some((a) => a.issues.some((i) => i.code === 'bar_alone'))).toBe(true);
  });
});

describe('이름 자리에는 사람이 읽는 글 (DECISIONS 24-39)', () => {
  const form = [{ id: 'g', slot: 'ground' }, { id: 'n', slot: 'name', parent: 'g' }, { id: 'v', slot: 'value', parent: 'g' }];
  const shaped = {
    root: 'object' as const,
    nodes: [
      { path: '곳', type: 'string' as const, count: 1 },
      { path: '값', type: 'number' as const, count: 1, min: 1, max: 1 },
    ],
    truncated: false,
  };
  const make = (path: string) => ({
    act: 'hold', form, perception: { size: 0.5 },
    bind: [
      { primitive_id: 'n', path, channel: 'text' },
      { primitive_id: 'v', path: '값', channel: 'text' },
    ],
    relations: [], genes_used: [],
  });
  it('주글에 숫자만 걸면 되돌리고, 글을 걸면 받는다', async () => {
    const r = { ...req, act_hint: 'hold', data_shape: shaped, binds: ['곳', '값'] };
    const bad = await express(cfg, callerOf(make('값'), make('값')), r);
    expect(bad.attempts.some((a) => a.issues.some((i) => i.code === 'nameless'))).toBe(true);
    const good = await express(cfg, callerOf(make('곳')), r);
    expect(good.source).toBe('model');
  });
});

describe('빈 부모 표기는 엔진이 지운다 (DECISIONS 24-39)', () => {
  it('parent: "" 를 부모 없음으로 받고, 고친 것을 남긴다', async () => {
    const e = {
      act: 'hold', perception: { size: 0.5 }, relations: [], genes_used: [],
      form: [{ id: 'g', slot: 'ground', parent: '' }, { id: 'n', slot: 'name', parent: 'g' }],
      bind: [{ primitive_id: 'n', path: 'items[].name', channel: 'text' }],
    };
    const out = await express(cfg, callerOf(e), { ...req, act_hint: 'hold' });
    expect(out.source).toBe('model');
    expect(out.repairs.some((r) => r.includes('빈 부모'))).toBe(true);
  });
});

describe('식별자 글자는 엔진이 걷어낸다 (DECISIONS 24-39)', () => {
  it('되돌리지 않고 빼며, 뺀 것을 남긴다', async () => {
    const e = { ...good, bind: [...good.bind, { primitive_id: 'label', path: 'items[].id', channel: 'text' }] };
    const out = await express(cfg, callerOf(e), { ...req, binds: [...binds, 'items[].id'] });
    expect(out.source).toBe('model');
    expect(out.expression!.bind.some((b) => b.path === 'items[].id')).toBe(false);
    expect(out.repairs.some((r) => r.includes('식별자'))).toBe(true);
  });
});

describe('되풀이 숫자 줄에는 이름 (DECISIONS 24-39)', () => {
  const shaped = {
    root: 'object' as const,
    nodes: [
      { path: 'days[].date', type: 'string' as const, count: 3 },
      { path: 'days[].steps', type: 'number' as const, count: 3, min: 1, max: 9 },
    ],
    truncated: false,
  };
  const form = [{ id: 'g', slot: 'ground' }, { id: 'n', slot: 'name', parent: 'g' }, { id: 'v', slot: 'value', parent: 'g' }];
  const make = (bind: { primitive_id: string; path: string; channel: string }[]) => ({
    act: 'find', form, perception: { size: 0.5 }, bind, relations: [], genes_used: [],
  });
  it('숫자만 걸면 되돌리고, 그 줄의 이름을 같이 걸면 받는다', async () => {
    const r = { ...req, act_hint: 'find', data_shape: shaped, binds: ['days[].date', 'days[].steps'] };
    const only = make([{ primitive_id: 'v', path: 'days[].steps', channel: 'text' }]);
    const bad = await express(cfg, callerOf(only, only, only), r);
    expect(bad.attempts.flatMap((a) => a.issues.map((i) => i.code))).toContain('row_unnamed');
    const ok = make([
      { primitive_id: 'n', path: 'days[].date', channel: 'text' },
      { primitive_id: 'v', path: 'days[].steps', channel: 'text' },
    ]);
    expect((await express(cfg, callerOf(ok), r)).source).toBe('model');
  });
});

describe('빈 카드는 되돌린다 (DECISIONS 24-39)', () => {
  it('읽을 거리가 있는데 글 하나만 걸면 thin 으로 되돌린다', async () => {
    const one = {
      act: 'hold', perception: { size: 0.5 }, relations: [], genes_used: [],
      form: [{ id: 'g', slot: 'ground' }, { id: 'n', slot: 'name', parent: 'g' }],
      bind: [{ primitive_id: 'n', path: 'items[].name', channel: 'text' }],
    };
    const data_shape = {
      root: 'object' as const,
      nodes: [
        { path: 'items[].name', type: 'string' as const, count: 3 },
        { path: 'items[].amount', type: 'number' as const, count: 3, min: 1, max: 9 },
      ],
      truncated: false,
    };
    const out = await express(cfg, callerOf(one, one, one), { ...req, act_hint: 'hold', data_shape });
    expect(out.attempts.flatMap((a) => a.issues.map((i) => i.code))).toContain('thin');
  });
});

describe('빠뜨린 관계·손 동작은 엔진이 물려준다 (DECISIONS 24-37)', () => {
  // CLAUDE.md 작업 방식: 흔들림이 보이면 프롬프트를 조이기 전에 상속·엔진에서 흡수한다.
  it('되돌리지 않고 메우며, 메운 것을 남긴다', async () => {
    const form = [
      { id: 'shelf', slot: 'ground' },
      { id: 'item', slot: 'ground', parent: 'shelf' },
      { id: 'name', slot: 'name', parent: 'item' },
    ];
    const parent = {
      gene_id: 'find.shelf',
      act: 'find',
      form_spec: {
        act: 'find',
        form,
        perception: {},
        bind: [],
        relations: [{ from: 'item', to: 'item', kind: 'order' }],
        interactions: [{ primitive_id: 'item', gesture: 'push', effect: { kind: 'detail' } }],
      },
    };
    // 모델이 관계와 손 동작을 둘 다 빠뜨렸다
    const child = {
      act: 'find',
      form,
      perception: { size: 0.5 },
      bind: [{ primitive_id: 'name', path: 'items[].name', channel: 'text' }],
      relations: [],
      genes_used: ['find.shelf'],
    };
    const out = await express(cfg, callerOf(child), { ...req, act_hint: 'find', parents: [parent] });
    expect(out.source).toBe('model'); // 되돌리지 않았다
    expect(out.expression!.relations).toContainEqual({ from: 'item', to: 'item', kind: 'order' });
    expect(out.expression!.interactions?.[0]?.primitive_id).toBe('item');
    expect(out.repairs.length).toBe(2); // 메운 것을 남겼다
  });
});
