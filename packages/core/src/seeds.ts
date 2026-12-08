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

/** 자료 구조 요약에서 이 모듈이 쓰는 만큼. */
export interface ShapeNodeLike {
  path: string;
  type?: string;
  count?: number;
  distinct?: number;
  ordered?: boolean;
}

/** 씨앗 하나. `config/seeds.yaml` 의 한 줄기. */
export interface Seed {
  id: string;
  act: string;
  why: string;
  /** 어디서 가져온 해법인가. 족보의 창세 원인에 적힌다. */
  source: string;
  /**
   * 맞는 범위. 숫자 축(device·space_room·view_distance)은 환경이고,
   * `data` 는 **자료 생김새**다 — 자료가 맞지 않으면 뽑히지 않는다(24-28).
   * 한도가 없는 자료에 막대가 붙던 것을 이것이 막는다.
   */
  fits: Record<string, [number, number] | string[]>;
  /** 자리와 관심을 얼마나 먹는가 (9장). 원리 2(경쟁)가 읽는다. */
  cost: { space: number; attention: number };
  perception: Record<string, number>;
  /** 이 씨앗이 가질 수 있는 상태 (elements.yaml states). 어느 상태가 되는지는 데이터가 정한다. */
  states?: string[];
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
    // **관계는 빈 배열이라도 반드시 둔다.** 칸 자체가 없으면 구성안 양식에 어긋나서
    // 부모로 되돌아가는 길까지 막힌다 (24-28에서 grasp.plain 이 그랬다).
    relations: seed.relations ?? [],
  };
  if (seed.interactions && seed.interactions.length > 0) spec['interactions'] = seed.interactions;
  return spec;
}

/** 씨앗 -> 유전자. id 는 속살의 해시라 같은 씨앗이면 늘 같다(원칙 2). */
export function seedGene(seed: Seed, worldId: string, now: string): Gene {
  const spec = seedFormSpec(seed);
  const range: Record<string, [number, number]> = {};
  for (const [k, v] of Object.entries(seed.fits)) {
    // 자료 생김새(fits.data)는 환경 범위가 아니다. 유전자의 env_range 에 넣지 않는다.
    if (Array.isArray(v) && v.length === 2 && typeof v[0] === 'number' && typeof v[1] === 'number') {
      range[k] = v as [number, number];
    }
  }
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

/**
 * 자료가 어떤 생김새인지 센다 (elements.yaml data_shapes).
 * 씨앗의 `fits.data` 와 맞대어 **자료에 맞지 않는 해법을 미리 걸러낸다**.
 * 엔진이 센다 — 같은 자료면 늘 같은 답이 나와야 한다(원칙 4).
 */
export function dataShapes(shape: { nodes: readonly ShapeNodeLike[] } | undefined): string[] {
  const nodes = shape?.nodes ?? [];
  const out = new Set<string>();
  const nums = nodes.filter((n) => n.type === 'number');
  for (const n of nodes) {
    if (n.type === 'array' && (n.count ?? 0) > 1) out.add('repeats');
    if (n.type === 'number') out.add('quantity');
    if (n.ordered === true) out.add('time');
    if (n.type === 'string') out.add('text');
    // 갈래: 되풀이되는데 서로 다른 값이 몇 개 안 된다 = 상태다
    if (n.type === 'boolean') out.add('state');
    if (n.type === 'string' && (n.count ?? 0) > 1 && (n.distinct ?? 99) <= 5) out.add('state');
  }
  // 한도: 숫자가 둘 이상이면 하나가 다른 것의 한도가 될 수 있고,
  // 되풀이되는 숫자는 그 되풀이들끼리 서로 척도가 된다.
  if (nums.length >= 2 || nums.some((n) => (n.count ?? 0) > 1)) out.add('bounded');
  return [...out].sort();
}

/** 지금 환경과 **자료**에 맞는 씨앗을 고른다 — 원리 1(적응)의 1막용 최소형. */
export function seedsFor(
  seeds: readonly Seed[],
  env: Record<string, number | string>,
  act?: string,
  shapes?: readonly string[],
): Seed[] {
  const fitsEnv = (s: Seed): boolean =>
    Object.entries(s.fits).every(([axis, range]) => {
      if (axis === 'data') return true;
      if (!Array.isArray(range) || typeof range[0] !== 'number') return true;
      const [lo, hi] = range as [number, number];
      const v = env[axis];
      return typeof v !== 'number' || (v >= lo - 1e-9 && v <= hi + 1e-9);
    });
  // 자료 생김새: 씨앗이 요구하는 생김새가 자료에 다 있어야 한다.
  // shapes 를 주지 않으면 이 관문은 열어 둔다(옛 호출부 호환).
  const fitsData = (s: Seed): boolean => {
    if (shapes === undefined) return true;
    const want = s.fits['data'];
    if (!Array.isArray(want) || typeof want[0] !== 'string') return true;
    return (want as string[]).every((w) => shapes.includes(w));
  };
  const picked = seeds.filter(
    (s) => (act === undefined || s.act === act) && fitsEnv(s) && fitsData(s),
  );
  // 고정 순서: 비용이 낮은 것 먼저, 동점은 id 사전순 (원칙 2 — 무작위 금지).
  return picked.sort(
    (a, b) =>
      a.cost.space + a.cost.attention - (b.cost.space + b.cost.attention) || a.id.localeCompare(b.id),
  );
}
