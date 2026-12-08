import { describe, expect, it } from 'vitest';
import { loadConfig, type Expression } from '@genesis/core';
import type { ModelCaller } from '@genesis/express';
import { changedAxes, kept, parseInheritArgs, runInherit, treeEdges } from '../src/inherit.js';

const cfg = loadConfig();

function expr(form: Expression['form'], extra: Partial<Expression> = {}): Expression {
  return {
    act: 'wait', // 하네스를 재는 시험이다. 글 하나가 전부인 행위로 두어 빈 카드 검사(24-39)에 걸리지 않게 한다
    form,
    perception: { size: 0.5 },
    bind: [{ primitive_id: form[0]!.id, path: 'items[].amount', channel: 'size' }],
    relations: [],
    genes_used: [],
    ...extra,
  };
}

describe('상속 연속성 측정', () => {
  it('환경이 다른 축만, 무엇에서 무엇으로 갔는지까지 싣는다', () => {
    const axes = ['device', 'space_room', 'purpose', 'cycle_phase'];
    // 이름만 주면 모델은 어느 쪽으로 얼마나 움직였는지 몰라 바꿀 근거가 없다.
    expect(changedAxes({ device: 0, space_room: 0.2, purpose: 'check', cycle_phase: 0.5 },
                       { device: 1, space_room: 0.2, purpose: 'analyze', cycle_phase: 0.5 }, axes))
      .toEqual([
        { axis: 'device', from: 0, to: 1 },
        { axis: 'purpose', from: 'check', to: 'analyze' },
      ]);
  });

  it('포함 관계를 부모단위>자식단위 조각으로 편다', () => {
    const e = expr([
      { id: 'a', slot: 'ground' },
      { id: 'b', slot: 'sign', parent: 'a' },
    ]);
    expect(treeEdges(e)).toEqual(['ROOT>ground', 'ground>sign']);
  });

  it('유지율은 부모 것 중 자식이 지킨 비율이고, 부모가 비면 잴 것이 없다', () => {
    expect(kept(['a', 'b'], ['a', 'b', 'c'])).toBe(1);
    expect(kept(['a', 'b'], ['a'])).toBe(0.5);
    expect(kept([], ['a'])).toBeNull();
  });

  it('부모를 글자 그대로 베끼면 유지율은 만점이지만 떨어진다', async () => {
    const same = expr([
      { id: 'a', slot: 'ground' },
      { id: 'b', slot: 'sign', parent: 'a' },
    ]);
    const caller: ModelCaller = async () => ({
      tool_input: same,
      stop_reason: 'tool_use',
      usage: { input_tokens: 10, output_tokens: 5 },
      model_id: 'stub',
    });
    const { report, pass } = await runInherit(caller, {
      cases: ['01-spend'], repeat: 1, concurrency: 2, out: 'out/eval',
    });
    expect(report.metrics.act_kept).toBe(1);
    expect(report.metrics.bind_path_kept).toBe(1);
    expect(report.metrics.tree_edge_kept).toBe(1);
    expect(report.metrics.unchanged_share).toBe(1);
    // 유지율 네 개는 만점이다.
    for (const g of Object.values(report.gates)) expect(g.got).toBeGreaterThanOrEqual(g.need);
    // 그런데 적응이 0 이다. 환경이 달라졌는데 아무것도 안 바꿨으므로 떨어져야 한다.
    expect(report.metrics.perception_shift).toBe(0);
    expect(report.metrics.inert_share).toBe(1);
    expect(pass).toBe(false);
    // 부모 기후대와 다른 축이 무엇에서 무엇으로 갔는지까지 자식마다 실려 있어야 한다
    for (const r of report.records) {
      expect(r.adapt_axes.length).toBeGreaterThan(0);
      for (const a of r.adapt_axes) expect(a.from).not.toBe(a.to);
    }
  });

  it('지각 값 하나라도 의미 있게 바꾸면 아무것도 안 한 것으로 세지 않는다', async () => {
    const form = [
      { id: 'a', slot: 'ground' as const },
      { id: 'b', slot: 'sign' as const, parent: 'a' },
    ];
    let n = 0;
    const caller: ModelCaller = async () => {
      // 창세 5건은 부모, 그 뒤 자식은 지각 값만 움직인다.
      const child = n++ >= 5;
      return {
        tool_input: expr(form, { perception: { size: child ? 0.8 : 0.5 } }),
        stop_reason: 'tool_use',
        usage: { input_tokens: 10, output_tokens: 5 },
        model_id: 'stub',
      };
    };
    const { report, pass } = await runInherit(caller, {
      cases: ['01-spend'], repeat: 1, concurrency: 1, out: 'out/eval',
    });
    expect(report.metrics.unchanged_share).toBe(1);   // 뼈대는 그대로여도
    expect(report.metrics.inert_share).toBe(0);       // 바꾼 값이 있으니 통과
    expect(report.metrics.perception_moved_share).toBe(1);
    expect(pass).toBe(true);
  });

  it('자식이 부모를 버리면 유지율이 떨어지고 미달 처리된다', async () => {
    let n = 0;
    const caller: ModelCaller = async () => {
      n++;
      return {
        // 앞 5건이 창세(부모), 그 뒤가 자식이다. 자식은 부모를 버린다.
        tool_input: n <= 5
          ? expr([{ id: 'a', slot: 'ground' }, { id: 'b', slot: 'sign', parent: 'a' }])
          : expr([{ id: 'x', slot: 'name' }, { id: 'y', slot: 'note' }], {
              act: 'find',
              bind: [
                { primitive_id: 'x', path: 'month', channel: 'text' },
                { primitive_id: 'y', path: 'items[].name', channel: 'text' },
              ],
            }),
        stop_reason: 'tool_use',
        usage: { input_tokens: 10, output_tokens: 5 },
        model_id: 'stub',
      };
    };
    const { report, pass } = await runInherit(caller, {
      cases: ['01-spend'], repeat: 1, concurrency: 1, out: 'out/eval',
    });
    expect(report.metrics.act_kept).toBeLessThan(1);
    expect(report.metrics.tree_edge_kept).toBeLessThan(1);
    expect(report.metrics.unchanged_share).toBeLessThan(1);
    expect(pass).toBe(false);
  });
});

describe('적응 측정', () => {
  it('지각 값이 움직이면 이동폭으로 잡힌다', async () => {
    const { perceptionShift } = await import('../src/inherit.js');
    expect(perceptionShift({ size: 0.5 }, { size: 0.5 })).toBe(0);
    expect(perceptionShift({ size: 0.2, density: 0.4 }, { size: 0.6, density: 0.4 })).toBeCloseTo(0.2);
    // 부모에 없는 이름은 세지 않는다
    expect(perceptionShift({}, { size: 0.9 })).toBeNull();
  });
});
