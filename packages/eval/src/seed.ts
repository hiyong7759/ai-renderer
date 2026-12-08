/**
 * 씨앗 평가: 1세대 조상에서 태어난 자식이 쓸 만한가 (DECISIONS 24-24).
 *
 * 씨앗은 데이터를 모른다. 그러므로 자식은 ① 형태 해법을 이어받고 ② 관계·동작을 떨어뜨리지 않고
 * ③ 데이터에 닿아야(bind) 한다. 셋 중 하나라도 빠지면 씨앗이 제 구실을 못 한 것이다.
 */
import { biomeOf, loadConfig, seedFormSpec, seedsFor, type Seed } from '@genesis/core';
import { bindPaths, describe as describeShape, express, type ModelCaller } from '@genesis/express';
import { loadFixtures } from './fixtures.js';

export interface SeedRow {
  biome: string;
  seed: string;
  act: string;
  form: number;
  relations: number;
  owed: number;
  kept: boolean;
  binds: number;
  source: string;
  /** 어긋난 까닭들 — 시도마다. **자가 왜 떨어졌는지 말해야 고칠 수 있다**(24-37). */
  issues: string[];
  /** 엔진이 손본 내역. */
  repairs: string[];
  /** 눈으로 보려고 구성안 원본을 같이 둔다 (DECISIONS 24-22 의 "저장해 두면 다시 분석할 수 있다"). */
  fixture: string;
  key: string;
  expression: unknown;
}

export interface SeedReport {
  version: string;
  rows: SeedRow[];
  gates: {
    relations_kept: { need: number; got: number };
    data_bound: { need: number; got: number };
    no_fallback: { need: number; got: number };
    acts_covered: { need: number; got: number };
  };
  pass: boolean;
}

export async function runSeed(caller: ModelCaller, biomes?: string[]): Promise<SeedReport> {
  const cfg = loadConfig();
  const fx = loadFixtures(cfg.root);
  const shapeOpts = {
    maxPaths: cfg.principles.express.max_bind_paths,
    maxDepth: cfg.principles.express.max_shape_depth,
    scanArrayItems: cfg.principles.express.scan_array_items,
  };
  const names = biomes ?? Object.keys(cfg.biomes.biomes).sort();
  const rows: SeedRow[] = [];
  let n = 0;

  for (const biome of names) {
    const env = biomeOf(cfg, biome);
    for (const seed of seedsFor(cfg.seeds.seeds, env)) {
      const fixture = fx[n % fx.length]!;
      const shape = describeShape(fixture.data, shapeOpts);
      const out = await express(cfg, caller, {
        act_hint: seed.act,
        data_shape: shape,
        binds: bindPaths(shape),
        environment: env,
        parents: [{ gene_id: seed.id, act: seed.act, form_spec: seedFormSpec(seed) }],
        adapt_axes: [],
      });
      n++;
      const e = out.expression;
      const ids = new Set((e?.form ?? []).map((f) => f.id));
      const owed = owedRelations(seed, ids);
      const kept = owed.every((r) =>
        (e?.relations ?? []).some((x) => x.from === r.from && x.to === r.to && x.kind === r.kind),
      );
      rows.push({
        biome,
        seed: seed.id,
        act: seed.act,
        form: e?.form.length ?? 0,
        relations: (e?.relations ?? []).length,
        owed: owed.length,
        kept,
        binds: (e?.bind ?? []).length,
        source: out.source,
        issues: out.attempts.flatMap((a) =>
          a.error ? [`오류: ${a.error.slice(0, 120)}`] : a.issues.map((i) => `${i.code}: ${i.message.slice(0, 160)}`),
        ),
        repairs: out.repairs,
        fixture: fixture.id,
        key: `${biome}/${seed.id}`,
        expression: e,
      });
    }
  }

  const keptCount = rows.filter((r) => r.kept).length;
  const boundCount = rows.filter((r) => r.binds > 0).length;
  const noFallback = rows.filter((r) => r.source !== 'fallback_parent').length;
  // 덮어야 할 행위는 "돌린 기후대에서 맞는 씨앗들의 행위" 다.
  // 기후대 하나만 돌리면 거기 안 맞는 행위까지 요구하는 것은 눈금자가 틀린 것이다.
  const want = new Set<string>();
  for (const biome of names) {
    const env = biomeOf(cfg, biome);
    for (const s2 of seedsFor(cfg.seeds.seeds, env)) want.add(s2.act);
  }
  const acts = new Set(rows.map((r) => r.act));
  const gates = {
    relations_kept: { need: rows.length, got: keptCount },
    data_bound: { need: rows.length, got: boundCount },
    no_fallback: { need: rows.length, got: noFallback },
    acts_covered: { need: want.size, got: acts.size },
  };
  return {
    version: cfg.seeds.version,
    rows,
    gates,
    pass:
      keptCount === rows.length &&
      boundCount === rows.length &&
      noFallback === rows.length &&
      acts.size === want.size,
  };
}

/** 자식 form 에 양쪽 id 가 다 남아 있는 관계만 물려줄 거리로 친다. */
function owedRelations(seed: Seed, ids: Set<string>): { from: string; to: string; kind: string }[] {
  return (seed.relations ?? [])
    .map((r) => r as { from: string; to: string; kind: string })
    .filter((r) => ids.has(r.from) && ids.has(r.to));
}
