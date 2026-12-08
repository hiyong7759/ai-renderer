import { describe, expect, it } from 'vitest';
import type { Expression } from '@genesis/core';
import type { ModelCaller } from '@genesis/express';
import { runGen } from '../src/gen.js';

const args = { biomes: ['phone_quick'], repeat: 3, cases: ['01-spend'], concurrency: 2, out: 'out/eval' };

function shaped(binds: string[], extra: Partial<Expression> = {}): Expression {
  return {
    act: 'gauge',
    why: '쌓인 정도를 한눈에 가늠하기 위해',
    form: [
      { id: 'floor', primitive: 'region', slot: 'ground', material: 'ground' },
      { id: 'heap', primitive: 'mark', slot: 'sign', parent: 'floor', material: 'ground' },
    ],
    perception: { size: 0.6 },
    bind: [{ primitive_id: 'heap', path: binds[0]!, channel: 'size' }],
    relations: [],
    genes_used: [],
    ...extra,
  };
}

function callerFrom(fn: (binds: string[], n: number) => unknown): ModelCaller {
  let n = 0;
  return async (call) => {
    const payload = JSON.parse(call.messages[0]!.content.split('\n\n이전 출력')[0]!);
    return {
      tool_input: fn(payload.binds as string[], n++),
      stop_reason: 'tool_use',
      usage: { input_tokens: 100, output_tokens: 50 },
      model_id: 'stub',
    };
  };
}

describe('M1 평가 하네스', () => {
  it('고정 세트를 입력 수 × 반복 수만큼 돈다', async () => {
    const { report } = await runGen(callerFrom((b) => shaped(b)), args);
    expect(report.totals.units).toBe(5);
    expect(report.totals.runs).toBe(15);
  });

  it('같은 출력이면 유효율·일치율이 1', async () => {
    const { report, pass } = await runGen(callerFrom((b) => shaped(b)), args);
    expect(report.metrics.schema_valid_rate).toBe(1);
    expect(report.metrics.repeat_consistency).toBe(1);
    expect(report.metrics.forbidden_hits).toBe(0);
    expect(pass).toBe(true);
  });

  it('매번 뼈대가 달라져도 M1 을 떨어뜨리지 않는다 (진단 지표)', async () => {
    const { report, pass } = await runGen(
      callerFrom((b, n) =>
        shaped(b, {
          form: Array.from({ length: (n % 3) + 1 }, (_, i) => ({
            id: `m${i}`,
            primitive: 'mark', slot: 'sign' as const,
          })),
          bind: [{ primitive_id: 'm0', path: b[0]!, channel: 'size' }],
        }),
      ),
      args,
    );
    expect(report.metrics.repeat_consistency).toBeLessThan(0.8);
    expect(report.diagnostics.repeat_consistency).toBeLessThan(0.8);
    // 같은 입력에 모델을 다시 부르는 일은 설계상 없다. 안정성은 eval:inherit 이 맡는다.
    expect(report.gates).not.toHaveProperty('repeat_consistency');
    expect(pass).toBe(true);
  });

  it('일치율이 어느 성분에서 깨지는지 가른다', async () => {
    // 행위와 데이터 연결은 늘 같고 뼈대만 달라지는 모델을 흉내낸다.
    // concurrency 1 로 호출 순서를 고정해 결과가 흔들리지 않게 한다.
    const { report } = await runGen(
      callerFrom((b, n) =>
        shaped(b, {
          form: Array.from({ length: (n % 3) + 1 }, (_, i) => ({
            id: `m${i}`,
            primitive: 'mark', slot: 'sign' as const,
          })),
          bind: [{ primitive_id: 'm0', path: b[0]!, channel: 'size' }],
        }),
      ),
      { ...args, concurrency: 1 },
    );
    const byPart = report.consistency_breakdown.by_part;
    expect(byPart['act']).toBe(1);
    expect(byPart['binds']).toBe(1);
    expect(byPart['tree']).toBeLessThan(1);
    expect(byPart['form_size']).toBeLessThan(1);
    expect(report.consistency_breakdown.cumulative['act']).toBe(1);
    expect(report.consistency_breakdown.cumulative['all_four']).toBeLessThan(1);
  });

  it('양식이 틀린 실행끼리는 같은 답으로 세지 않는다', async () => {
    const { report, pass } = await runGen(callerFrom(() => ({ nope: true })), args);
    expect(report.metrics.schema_valid_rate).toBe(0);
    // 예전에는 틀린 답을 모두 'INVALID' 하나로 묶어 일치율이 1 로 부풀려졌다.
    expect(report.metrics.repeat_consistency).toBeLessThan(1);
    expect(report.metrics.repeat_consistency_valid_only).toBe(0);
    expect(pass).toBe(false);
  });

  it('유효 출력만 본 일치율은 틀린 실행에 흔들리지 않는다', async () => {
    const { report } = await runGen(
      callerFrom((b, n) => (n === 0 ? shaped(b) : { nope: true })),
      args,
    );
    // 3회 중 1회만 양식을 지켰다. 전체 일치율은 떨어지지만,
    expect(report.metrics.repeat_consistency).toBeLessThan(1);
    // 양식을 지킨 출력끼리는 어긋난 적이 없다.
    expect(report.metrics.repeat_consistency_valid_only).toBe(1);
  });

  it('금지 어휘가 나오면 세어서 미달 처리된다', async () => {
    const { report, pass } = await runGen(
      callerFrom((b) => shaped(b, { why: '지출을 카드로 묶어 보여준다' })),
      args,
    );
    expect(report.metrics.forbidden_hits).toBeGreaterThan(0);
    expect(pass).toBe(false);
  });

  it('첫 시도 유효율과 재시도 후 성공률을 따로 센다', async () => {
    const { report } = await runGen(
      async (call) => {
        const content = call.messages[0]!.content;
        const payload = JSON.parse(content.split('\n\n이전 출력')[0]!);
        const retry = content.includes('이전 출력');
        return {
          tool_input: retry ? shaped(payload.binds) : shaped(payload.binds, { act: 'render' }),
          stop_reason: 'tool_use',
          usage: null,
          model_id: 'stub',
        };
      },
      args,
    );
    expect(report.metrics.schema_valid_rate).toBeLessThan(1);
    expect(report.metrics.final_ok_rate).toBe(1);
    expect(report.issue_counts['act']).toBeGreaterThan(0);
  });

  it('없는 기후대를 부르면 멈춘다', async () => {
    await expect(
      runGen(callerFrom((b) => shaped(b)), { ...args, biomes: ['없는기후'] }),
    ).rejects.toThrow();
  });

  it('모델에 넘어가는 입력에 데이터 값이 없다', async () => {
    let seen = '';
    await runGen(
      async (call) => {
        seen += call.messages[0]!.content;
        const payload = JSON.parse(call.messages[0]!.content);
        return {
          tool_input: shaped(payload.binds),
          stop_reason: 'tool_use',
          usage: null,
          model_id: 'stub',
        };
      },
      { ...args, repeat: 1 },
    );
    expect(seen).not.toContain('식비');
    expect(seen).not.toContain('230000');
    expect(seen).toContain('items[].amount');
  });
});
