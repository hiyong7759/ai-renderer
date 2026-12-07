import { describe, expect, it } from 'vitest';
import { angleOf, fitCamera, layout, overlaps, type LayoutBox } from '../src/layout.js';
import type { Relation } from '../src/types.js';

const opts = { gap: 8, probes: 512, ring: 120, precision: 3 };

function boxes(n: number): LayoutBox[] {
  // 크기를 id 에서 결정적으로 만든다. 시안의 모양을 옮기지 않기 위해 수치만 쓴다.
  return Array.from({ length: n }, (_, i) => ({
    id: `e${String(i).padStart(2, '0')}`,
    w: 40 + ((i * 17) % 60),
    h: 30 + ((i * 11) % 40),
  }));
}

function rel(id: string, from: string, to: string): Relation {
  return { id, world_id: 'w', from, to, kind: 'contain', strength: 1 };
}

function anyOverlap(placed: ReturnType<typeof layout>['placed'], gap: number): boolean {
  for (let i = 0; i < placed.length; i++) {
    for (let j = i + 1; j < placed.length; j++) {
      if (overlaps(placed[i]!, placed[j]!, gap)) return true;
    }
  }
  return false;
}

describe('배치', () => {
  it('같은 입력이면 좌표가 100% 같다', () => {
    const b = boxes(24);
    const r = [rel('r1', 'e00', 'e01'), rel('r2', 'e01', 'e02'), rel('r3', 'e00', 'e03')];
    const a1 = layout(b, r, opts);
    const a2 = layout(b, r, opts);
    expect(a2.placed).toEqual(a1.placed);
    expect(a2.bounds).toEqual(a1.bounds);
  });

  it('입력 순서가 달라도 같은 좌표가 나온다', () => {
    const b = boxes(16);
    const r = [rel('r1', 'e00', 'e01'), rel('r2', 'e02', 'e03')];
    const straight = layout(b, r, opts);
    const shuffled = layout([...b].reverse(), [...r].reverse(), opts);
    expect(shuffled.placed).toEqual(straight.placed);
  });

  it('겹침이 남지 않는다', () => {
    for (const n of [2, 5, 12, 24, 40]) {
      const b = boxes(n);
      const r = b.slice(1).map((x, i) => rel(`r${i}`, b[i]!.id, x.id));
      const out = layout(b, r, opts);
      expect(anyOverlap(out.placed, opts.gap), `n=${n}`).toBe(false);
    }
  });

  it('같은 자리에서 시작해도 떼어 놓는다', () => {
    // 크기가 같고 관계가 없으면 초기 각도만으로 갈린다. 그래도 겹침이 없어야 한다.
    const same: LayoutBox[] = Array.from({ length: 8 }, (_, i) => ({ id: `s${i}`, w: 50, h: 50 }));
    const out = layout(same, [], opts);
    expect(anyOverlap(out.placed, opts.gap)).toBe(false);
  });

  it('관계가 고리를 이루어도 끝난다', () => {
    const b = boxes(4);
    const r = [rel('r1', 'e00', 'e01'), rel('r2', 'e01', 'e02'), rel('r3', 'e02', 'e00')];
    const out = layout(b, r, opts);
    expect(out.placed).toHaveLength(4);
    expect(anyOverlap(out.placed, opts.gap)).toBe(false);
  });

  it('id 각도는 해시에서 나오고 늘 같다', () => {
    expect(angleOf('e00')).toBe(angleOf('e00'));
    expect(angleOf('e00')).not.toBe(angleOf('e01'));
    for (const id of ['a', 'b', 'zz']) {
      const a = angleOf(id);
      expect(a).toBeGreaterThanOrEqual(0);
      expect(a).toBeLessThanOrEqual(Math.PI * 2);
    }
  });

  it('카메라를 맞추면 잘리는 것이 없다 (폰·데스크톱)', () => {
    const b = boxes(30);
    const r = b.slice(1).map((x, i) => rel(`r${i}`, b[i]!.id, x.id));
    const out = layout(b, r, opts);
    for (const vp of [{ w: 390, h: 844 }, { w: 1440, h: 900 }]) {
      const cam = fitCamera(out.bounds, vp, { margin: 16, precision: 3 });
      for (const p of out.placed) {
        const sx = (p.x - cam.x) * cam.scale + vp.w / 2;
        const sy = (p.y - cam.y) * cam.scale + vp.h / 2;
        const hw = (p.w * cam.scale) / 2;
        const hh = (p.h * cam.scale) / 2;
        expect(sx - hw, `${p.id} 왼쪽`).toBeGreaterThanOrEqual(-0.001);
        expect(sx + hw, `${p.id} 오른쪽`).toBeLessThanOrEqual(vp.w + 0.001);
        expect(sy - hh, `${p.id} 위`).toBeGreaterThanOrEqual(-0.001);
        expect(sy + hh, `${p.id} 아래`).toBeLessThanOrEqual(vp.h + 0.001);
      }
    }
  });
});
