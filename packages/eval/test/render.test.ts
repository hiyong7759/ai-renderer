import { describe, expect, it } from 'vitest';
import { bindPaths, describe as describeShape } from '@genesis/express';
import { loadConfig, validateExpression } from '@genesis/core';
import { measure, measureAll } from '@genesis/render';
import { layout, fitCamera, overlaps } from '@genesis/core';
import { syntheticExpression } from '../src/render.js';

const cfg = loadConfig();

describe('M2 평가용 구성안', () => {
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

describe('M2 통과 기준 (브라우저 없이 확인되는 부분)', () => {
  const entities = Array.from({ length: 24 }, (_, i) => ({
    id: `e${String(i).padStart(3, '0')}`,
    expression: syntheticExpression(i, cfg),
  }));
  const boxes = measureAll(entities, cfg.render);
  const relations = entities.slice(1).map((e, i) => ({
    id: `r${String(i).padStart(3, '0')}`,
    world_id: 'm2',
    from: entities[i]!.id,
    to: e.id,
    kind: 'contain',
    strength: 1,
  }));

  it('배치에 겹침이 없다', () => {
    const out = layout(boxes, relations, cfg.render.layout);
    for (let i = 0; i < out.placed.length; i++) {
      for (let j = i + 1; j < out.placed.length; j++) {
        expect(overlaps(out.placed[i]!, out.placed[j]!, cfg.render.layout.gap)).toBe(false);
      }
    }
  });

  it('입력 순서가 달라도 좌표가 같다', () => {
    const a = layout(boxes, relations, cfg.render.layout);
    const b = layout([...boxes].reverse(), [...relations].reverse(), cfg.render.layout);
    expect(b.placed).toEqual(a.placed);
  });

  it('폰·데스크톱 두 창 모두 잘림이 없다', () => {
    const out = layout(boxes, relations, cfg.render.layout);
    const names = Object.keys(cfg.render.viewports);
    expect(names.length).toBeGreaterThanOrEqual(2);
    for (const name of names) {
      const vp = cfg.render.viewports[name]!;
      const cam = fitCamera(out.bounds, vp, {
        margin: cfg.render.camera.margin,
        precision: cfg.render.layout.precision,
      });
      for (const p of out.placed) {
        const sx = (p.x - cam.x) * cam.scale + vp.w / 2;
        const sy = (p.y - cam.y) * cam.scale + vp.h / 2;
        expect(sx - (p.w * cam.scale) / 2, `${name}/${p.id}`).toBeGreaterThanOrEqual(-0.001);
        expect(sx + (p.w * cam.scale) / 2, `${name}/${p.id}`).toBeLessThanOrEqual(vp.w + 0.001);
        expect(sy - (p.h * cam.scale) / 2, `${name}/${p.id}`).toBeGreaterThanOrEqual(-0.001);
        expect(sy + (p.h * cam.scale) / 2, `${name}/${p.id}`).toBeLessThanOrEqual(vp.h + 0.001);
      }
    }
  });

  it('잰 크기는 상·하한 안에 있다', () => {
    for (const e of entities) {
      const m = measure(e.expression, cfg.render);
      expect(m.w).toBeGreaterThanOrEqual(cfg.render.box.min);
      expect(m.w).toBeLessThanOrEqual(cfg.render.box.max);
      expect(m.h).toBeGreaterThanOrEqual(cfg.render.box.min);
      expect(m.h).toBeLessThanOrEqual(cfg.render.box.max);
    }
  });
});
