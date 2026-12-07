import { describe, expect, it } from 'vitest';
import { bindPaths, describe as describeShape } from '../src/shape.js';
import { readFileSync } from 'node:fs';
import { loadConfig } from '@genesis/core';

const cfg = loadConfig();
const opts = {
  maxPaths: cfg.principles.express.max_bind_paths,
  maxDepth: cfg.principles.express.max_shape_depth,
  scanArrayItems: cfg.principles.express.scan_array_items,
};
const spend = JSON.parse(readFileSync(`${cfg.root}/fixtures/01-spend/data.json`, 'utf8'));

describe('구조 요약', () => {
  it('배열은 경로 하나로 접고 개수를 센다', () => {
    const s = describeShape(spend, opts);
    const amount = s.nodes.find((n) => n.path === 'items[].amount');
    expect(amount).toBeDefined();
    expect(amount!.count).toBe(spend.items.length);
    expect(amount!.type).toBe('number');
  });

  it('개별 값은 넘기지 않는다', () => {
    const s = describeShape(spend, opts);
    const text = JSON.stringify(s);
    expect(text).not.toContain('식비');
    expect(text).not.toContain('"c01"');
    for (const item of spend.items) expect(text).not.toContain(`"name":"${item.name}"`);
  });

  it('최소·최대·평균·분포 모양만 담는다', () => {
    const s = describeShape(spend, opts);
    const amount = s.nodes.find((n) => n.path === 'items[].amount')!;
    expect(amount.min).toBe(Math.min(...spend.items.map((i: any) => i.amount)));
    expect(amount.max).toBe(Math.max(...spend.items.map((i: any) => i.amount)));
    expect(amount.spread).toBeTruthy();
  });

  it('bind 경로는 잎만 준다', () => {
    const paths = bindPaths(describeShape(spend, opts));
    expect(paths).toContain('items[].amount');
    expect(paths).toContain('total');
    expect(paths).not.toContain('items');
    expect(paths).not.toContain('items[]');
  });

  it('같은 입력이면 같은 결과 (무작위 없음)', () => {
    expect(JSON.stringify(describeShape(spend, opts))).toBe(
      JSON.stringify(describeShape(JSON.parse(JSON.stringify(spend)), opts)),
    );
  });

  it('날짜 문자열의 순서를 알아본다', () => {
    const steps = JSON.parse(readFileSync(`${cfg.root}/fixtures/02-steps/data.json`, 'utf8'));
    const date = describeShape(steps, opts).nodes.find((n) => n.path === 'days[].date')!;
    expect(date.ordered).toBe(true);
  });

  it('경로 상한을 넘기면 잘라내고 표시한다', () => {
    const s = describeShape(spend, { ...opts, maxPaths: 3 });
    expect(s.nodes.length).toBe(3);
    expect(s.truncated).toBe(true);
  });
});
