import { describe, expect, it } from 'vitest';
import { bindPaths, describe as describeShape } from '@genesis/express';
import { loadConfig, validateExpression } from '@genesis/core';
import { measure, measureAll } from '@genesis/render';
import { layout, fitCamera, overlaps } from '@genesis/core';
import { syntheticExpression } from '../src/render.js';

const cfg = loadConfig();

describe('관문 2 평가용 구성안', () => {
  it('같은 씨앗이면 늘 같은 구성안이다', () => {
    expect(syntheticExpression(7, cfg)).toEqual(syntheticExpression(7, cfg));
  });

  it('씨앗이 다르면 다른 구성안이 나온다', () => {
    expect(syntheticExpression(1, cfg)).not.toEqual(syntheticExpression(2, cfg));
  });

  it('진짜 스키마를 지킨다 (평가가 가짜 데이터로 통과하지 않게)', () => {
    const shape = describeShape({ items: [{ amount: 1 }] }, {
      maxPaths: cfg.principles.express.max_bind_paths,
      maxDepth: cfg.principles.express.max_shape_depth,
      scanArrayItems: cfg.principles.express.scan_array_items,
    });
    const ctx = { elements: cfg.elements, binds: bindPaths(shape), maxPrimitives: 24 };
    for (let seed = 0; seed < 40; seed++) {
      const v = validateExpression(syntheticExpression(seed, cfg), ctx);
      expect(v.issues, `seed=${seed}`).toEqual([]);
    }
  });

  it('행위는 원소 목록에서만 고른다', () => {
    for (let seed = 0; seed < 40; seed++) {
      expect(cfg.elements.acts).toContain(syntheticExpression(seed, cfg).act);
    }
  });
});
