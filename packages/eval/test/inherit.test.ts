import { describe, expect, it } from 'vitest';
import { loadConfig, type Expression } from '@genesis/core';
import type { ModelCaller } from '@genesis/express';
import { changedAxes, kept, parseInheritArgs, runInherit, treeEdges } from '../src/inherit.js';

const cfg = loadConfig();

function expr(form: Expression['form'], extra: Partial<Expression> = {}): Expression {
  return {
    act: 'gauge',
    form,
    perception: { size: 0.5 },
    bind: [{ primitive_id: form[0]!.id, path: 'items[].amount', channel: 'size' }],
    genes_used: [],
    ...extra,
  };
}

describe('상속 연속성 측정', () => {
  it('환경이 다른 축만 adapt_axes 로 고른다', () => {
    const axes = ['device', 'space_room', 'purpose', 'cycle_phase'];
    expect(changedAxes({ device: 0, space_room: 0.2, purpose: 'check', cycle_phase: 0.5 },
                       { device: 1, space_room: 0.2, purpose: 'analyze', cycle_phase: 0.5 }, axes))
      .toEqual(['device', 'purpose']);
  });

  it('포함 관계를 부모단위>자식단위 조각으로 편다', () => {
    const e = expr([
      { id: 'a', primitive: 'region' },
      { id: 'b', primitive: 'mark', parent: 'a' },
    ]);
    expect(treeEdges(e)).toEqual(['ROOT>region', 'region>mark']);
  });

  it('유지율은 부모 것 중 자식이 지킨 비율이고, 부모가 비면 잴 것이 없다', () => {
    expect(kept(['a', 'b'], ['a', 'b', 'c'])).toBe(1);
    expect(kept(['a', 'b'], ['a'])).toBe(0.5);
    expect(kept([], ['a'])).toBeNull();
  });

  it('부모를 그대로 이어받으면 유지율이 1 이고 통과한다', async () => {
    const same = expr([
      { id: 'a', primitive: 'region' },
      { id: 'b', primitive: 'mark', parent: 'a' },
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
    // 그대로 베끼면 이어받기는 만점이지만 적응은 0 이다. 유지율만 보면 안 되는 까닭.
    expect(report.metrics.perception_shift).toBe(0);
    expect(report.metrics.perception_moved_share).toBe(0);
    expect(pass).toBe(true);
    // 부모 기후대와 다른 축이 자식마다 실려 있어야 한다
    for (const r of report.records) expect(r.adapt_axes.length).toBeGreaterThan(0);
  });

  it('자식이 부모를 버리면 유지율이 떨어지고 미달 처리된다', async () => {
    let n = 0;
    const caller: ModelCaller = async () => {
      n++;
      return {
        // 앞 5건이 창세(부모), 그 뒤가 자식이다. 자식은 부모를 버린다.
        tool_input: n <= 5
          ? expr([{ id: 'a', primitive: 'region' }, { id: 'b', primitive: 'mark', parent: 'a' }])
          : expr([{ id: 'x', primitive: 'glyph' }], { act: 'find', bind: [{ primitive_id: 'x', path: 'month', channel: 'text' }] }),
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
