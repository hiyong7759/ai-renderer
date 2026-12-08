import { describe, expect, it } from 'vitest';
import { loadConfig, seedFormSpec, seedGene, seedsFor } from '../src/index.js';

const cfg = loadConfig();
const seeds = cfg.seeds.seeds;

describe('씨앗 — 1세대 조상 (DECISIONS 18장, 24-24)', () => {
  it('여덟 가지 행위를 모두 덮는다', () => {
    const covered = new Set(seeds.map((s) => s.act));
    for (const act of cfg.elements.acts) expect(covered.has(act)).toBe(true);
  });

  it('어휘는 원소 목록 것만 쓴다', () => {
    const prim = new Set(cfg.elements.primitives);
    const perc = new Set(cfg.elements.perception);
    const mat = new Set(cfg.elements.materials);
    const rel = new Set(cfg.elements.relations);
    for (const s of seeds) {
      const ids = new Set<string>();
      for (const raw of s.form) {
        const f = raw as Record<string, unknown>;
        ids.add(f['id'] as string);
        expect(prim.has(f['primitive'] as string)).toBe(true);
        if (f['material']) expect(mat.has(f['material'] as string)).toBe(true);
        for (const k of Object.keys((f['perception'] as object) ?? {})) expect(perc.has(k)).toBe(true);
      }
      for (const raw of s.relations ?? []) {
        const r = raw as Record<string, string>;
        expect(rel.has(r['kind']!)).toBe(true);
        expect(ids.has(r['from']!)).toBe(true);
        expect(ids.has(r['to']!)).toBe(true);
      }
    }
  });

  // 재는 곳은 **모델이 실제로 받는 속살**이다 (24-28).
  // `source`·`why` 는 어디서 가져온 해법인지 적은 출처 메모라 모델에게 가지 않는다.
  // 거기까지 금지하면 "머티리얼 목록에서 가져왔다" 라고 적을 수가 없고,
  // 그러면 원칙 9 의 "이름이 아니라 해법" 을 **확인할 길이 없어진다**.
  it('모델이 받는 속살에 금지 어휘가 없다 (원칙 9 — 이름이 아니라 해법을 가져온다)', () => {
    const text = JSON.stringify(seeds.map((s) => seedFormSpec(s)));
    for (const word of cfg.elements.forbidden) expect(text.includes(word)).toBe(false);
  });

  it('출처가 적혀 있다 (어느 기성 해법에서 왔는지 되짚을 수 있어야 한다)', () => {
    for (const s of seeds) expect(s.source.length).toBeGreaterThan(10);
  });

  // 관계가 없는 씨앗도 칸은 있어야 한다. 없으면 부모로 되돌아가는 길까지 막힌다(24-28).
  it('관계가 없는 씨앗도 relations 칸을 들고 있다', () => {
    for (const s of seeds) expect(Array.isArray(seedFormSpec(s)['relations'])).toBe(true);
  });

  it('데이터 값을 들고 있지 않다 (원칙 5 — bind 는 발현 때 붙는다)', () => {
    for (const s of seeds) expect(seedFormSpec(s)['bind']).toEqual([]);
  });

  it('부모 속살에 관계와 동작이 들어간다 (없으면 물려줄 수 없다)', () => {
    const withRel = seeds.find((s) => (s.relations ?? []).length > 0)!;
    expect(seedFormSpec(withRel)['relations']).toBeDefined();
    const withAct = seeds.find((s) => (s.interactions ?? []).length > 0)!;
    expect(seedFormSpec(withAct)['interactions']).toBeDefined();
  });

  it('같은 씨앗이면 유전자 id 가 늘 같다 (원칙 2 — 무작위 금지)', () => {
    for (const s of seeds) {
      expect(seedGene(s, 'w', 'now').id).toBe(seedGene(s, 'w', 'later').id);
    }
    const ids = new Set(seeds.map((s) => seedGene(s, 'w', 'now').id));
    expect(ids.size).toBe(seeds.length); // 서로 다르다
  });

  it('창세로 태어난다', () => {
    for (const s of seeds) expect(seedGene(s, 'w', 'now').origin).toBe('genesis');
  });

  it('환경에 맞는 것만 고른다 (원리 1 적응의 최소형)', () => {
    const tight = { device: 0, space_room: 0.05, view_distance: 0.9 };
    const roomy = { device: 1, space_room: 0.9, view_distance: 0.6 };
    const a = seedsFor(seeds, tight);
    const b = seedsFor(seeds, roomy);
    expect(a.length).toBeLessThan(b.length); // 좁으면 맞는 것이 적다
    expect(b.some((s) => s.act === 'compare')).toBe(true); // 넓으면 견줌이 산다
    expect(a.some((s) => s.act === 'compare')).toBe(false); // 좁으면 못 산다
  });

  it('고르는 차례가 늘 같다 (비용 낮은 것 먼저, 동점은 id 순)', () => {
    const env = { device: 0.5, space_room: 0.5, view_distance: 0.5 };
    expect(seedsFor(seeds, env).map((s) => s.id)).toEqual(seedsFor([...seeds].reverse(), env).map((s) => s.id));
  });
});
