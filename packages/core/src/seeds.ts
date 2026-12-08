/**
 * 씨앗 = 1세대 조상 (DECISIONS 18장 "원시 개체", 24-16·24-24).
 *
 * 백지에서 짓지 않는다. 인류가 다듬은 해법을 우리 어휘로 옮긴 것이 씨앗이고,
 * 발현할 때 **부모 유전자**로 모델에게 건네진다. 모델은 그 해법을 이어받고
 * 환경 차이만큼만 바꾼다(이상향의 규칙, 원리 5 변이).
 *
 * 씨앗에는 bind 가 없다. 데이터는 발현할 때 붙는다(원칙 5).
 */
import { geneId } from './canonical.js';
import type { Gene } from './types.js';

/** 씨앗 하나. `config/seeds.yaml` 의 한 줄기. */
export interface Seed {
  id: string;
  act: string;
  why: string;
  /** 어디서 가져온 해법인가. 족보의 창세 원인에 적힌다. */
  source: string;
  /** 맞는 환경 범위 (9장). 원리 1(적응)이 읽는다. */
  fits: Record<string, [number, number]>;
  /** 자리와 관심을 얼마나 먹는가 (9장). 원리 2(경쟁)가 읽는다. */
  cost: { space: number; attention: number };
  perception: Record<string, number>;
  form: unknown[];
  relations?: unknown[];
  interactions?: unknown[];
}

export interface Seeds {
  version: string;
  seeds: Seed[];
}

/**
 * 모델에게 건넬 부모 유전자의 속살.
 * **관계와 동작도 들어간다** — 빠져 있으면 물려줄 수가 없다(24-24).
 */
export function seedFormSpec(seed: Seed): Record<string, unknown> {
  const spec: Record<string, unknown> = {
    act: seed.act,
    form: seed.form,
    perception: seed.perception,
    bind: [],
  };
  if (seed.relations && seed.relations.length > 0) spec['relations'] = seed.relations;
  if (seed.interactions && seed.interactions.length > 0) spec['interactions'] = seed.interactions;
  return spec;
}

/** 씨앗 -> 유전자. id 는 속살의 해시라 같은 씨앗이면 늘 같다(원칙 2). */
export function seedGene(seed: Seed, worldId: string, now: string): Gene {
  const spec = seedFormSpec(seed);
  const range: Record<string, [number, number]> = {};
  for (const [k, v] of Object.entries(seed.fits)) range[k] = v;
  return {
    id: geneId(spec),
    world_id: worldId,
    act: seed.act,
    form_spec: spec,
    env_range: range,
    // 비용 하나로 합칠 때는 자리와 관심을 같은 무게로 본다. 초기값이다.
    cost: Math.round(((seed.cost.space + seed.cost.attention) / 2) * 1000) / 1000,
    compat: [],
    held_count: 1,
    active: 1,
    last_expressed_at: null,
    status: 'active',
    origin: 'genesis',
  };
}

/** 지금 환경에 맞는 씨앗을 고른다 — 원리 1(적응)의 1막용 최소형. */
export function seedsFor(
  seeds: readonly Seed[],
  env: Record<string, number | string>,
  act?: string,
): Seed[] {
  const fitsEnv = (s: Seed): boolean =>
    Object.entries(s.fits).every(([axis, [lo, hi]]) => {
      const v = env[axis];
      return typeof v !== 'number' || (v >= lo - 1e-9 && v <= hi + 1e-9);
    });
  const picked = seeds.filter((s) => (act === undefined || s.act === act) && fitsEnv(s));
  // 고정 순서: 비용이 낮은 것 먼저, 동점은 id 사전순 (원칙 2 — 무작위 금지).
  return picked.sort(
    (a, b) =>
      a.cost.space + a.cost.attention - (b.cost.space + b.cost.attention) || a.id.localeCompare(b.id),
  );
}
