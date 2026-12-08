/**
 * M1 상속 연속성 평가.
 *
 * 같은 입력에 모델을 여러 번 부르는 일은 이 시스템에서 설계상 일어나지 않는다.
 * 한 번 나온 모습은 유전자로 남고 다음에는 그것을 물려받기 때문이다 (CLAUDE.md 3·4).
 * 그래서 재는 것은 "모델이 같은 답을 반복하는가"가 아니라
 * "부모를 물려받은 자식이 부모 곁에 머무는가" 이다 (ideal.md: 부모 형태가 주어지면
 * 그 해법을 이어받고 adapt_axes 에 있는 환경 차이에만 맞춰 바꾼다).
 *
 * 1) 창세: parents 없이 부모 기후대에서 한 번 발현한다.
 * 2) 상속: 그 결과를 parents 로 주고, 환경이 다른 기후대에서 다시 발현한다.
 *          adapt_axes 는 두 기후대에서 값이 다른 축이다 (엔진이 정한다, 모델이 아니라).
 * 3) 부모의 무엇이 자식에 남았는지 센다.
 */
import type { Expression, GenesisConfig, ValidationIssue } from '@genesis/core';
import { forbiddenHitsDeep, loadConfig } from '@genesis/core';
import {
  type AdaptAxis,
  bindPaths,
  coreFingerprint,
  describe as describeShape,
  express,
  type ExpressRequest,
  type ModelCaller,
} from '@genesis/express';
import { loadEnvironments, loadFixtures } from './fixtures.js';

export interface InheritArgs {
  cases: string[] | null;
  repeat: number;
  concurrency: number;
  out: string;
}

export function parseInheritArgs(argv: string[], cfg: GenesisConfig): InheritArgs {
  const get = (name: string): string | undefined => {
    const i = argv.indexOf(`--${name}`);
    return i >= 0 ? argv[i + 1] : undefined;
  };
  return {
    cases: get('cases')?.split(',').map((s) => s.trim()) ?? null,
    repeat: Number(get('repeat') ?? cfg.principles.inherit.repeat),
    concurrency: Number(get('concurrency') ?? 4),
    out: get('out') ?? 'out/eval',
  };
}

type Env = Record<string, number | string>;

/**
 * 두 환경에서 값이 다른 축과, 그 값이 무엇에서 무엇으로 갔는지.
 * 엔진이 결정적으로 정한다 (모델이 고르지 않는다).
 */
export function changedAxes(parent: Env, child: Env, axes: readonly string[]): AdaptAxis[] {
  return axes
    .filter((axis) => parent[axis] !== child[axis] && parent[axis] !== undefined && child[axis] !== undefined)
    .sort()
    .map((axis) => ({ axis, from: parent[axis]!, to: child[axis]! }));
}

/** 포함 관계를 "부모단위>자식단위" 조각으로 편다. 뿌리는 ROOT 로 둔다. */
export function treeEdges(expr: Expression): string[] {
  const byId = new Map(expr.form.map((f) => [f.id, f]));
  return expr.form
    .map((f) => {
      const up = f.parent === undefined ? 'ROOT' : byId.get(f.parent)?.primitive ?? '?';
      return `${up}>${f.primitive}`;
    })
    .sort();
}

/** 두 지각 값 묶음에서 같은 이름끼리의 평균 차이. 적응이 일어났는지 본다. */
export function perceptionShift(
  parent: Record<string, number | undefined>,
  child: Record<string, number | undefined>,
): number | null {
  const diffs: number[] = [];
  for (const key of Object.keys(parent).sort()) {
    const a = parent[key];
    const b = child[key];
    if (typeof a === 'number' && typeof b === 'number') diffs.push(Math.abs(a - b));
  }
  return diffs.length ? diffs.reduce((x, y) => x + y, 0) / diffs.length : null;
}

/** 부모의 것 가운데 자식이 지킨 비율. 부모가 가진 게 없으면 잴 것이 없다(null). */
export function kept(parent: readonly string[], child: readonly string[]): number | null {
  const p = new Set(parent);
  if (p.size === 0) return null;
  const c = new Set(child);
  let n = 0;
  for (const v of p) if (c.has(v)) n++;
  return n / p.size;
}

interface ChildRecord {
  key: string;
  fixture: string;
  request: string;
  child_biome: string;
  run: number;
  adapt_axes: AdaptAxis[];
  ok: boolean;
  issues: ValidationIssue[];
  act_kept: boolean | null;
  bind_path_kept: number | null;
  primitive_kept: number | null;
  tree_edge_kept: number | null;
  /** 부모와 핵심 구조가 완전히 같은지. 이어받기는 맞지만 적응은 없었다는 뜻. */
  unchanged: boolean | null;
  /** adapt_axes 를 받아 지각 값이 얼마나 움직였는지. 0 이면 전혀 안 움직였다. */
  perception_shift: number | null;
  /** 환경이 달라졌는데 구조도 지각도 전혀 안 바뀐 자식. 이어받은 게 아니라 베낀 것이다. */
  inert: boolean | null;
  parent_act: string | null;
  child_act: string | null;
  parent_form_size: number | null;
  child_form_size: number | null;
  input_tokens: number;
  output_tokens: number;
  error: string | null;
}

async function pool<T>(items: T[], size: number, fn: (item: T, i: number) => Promise<void>) {
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.max(1, Math.min(size, items.length)) }, async () => {
      for (;;) {
        const i = next++;
        if (i >= items.length) return;
        await fn(items[i]!, i);
      }
    }),
  );
}

const mean = (xs: number[]): number => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);

export async function runInherit(caller: ModelCaller, args: InheritArgs) {
  const cfg = loadConfig();
  const inh = cfg.principles.inherit;
  const fixtures = loadFixtures(cfg.root).filter((f) => !args.cases || args.cases.includes(f.id));
  const envs = loadEnvironments(cfg.root).environments;
  const parentEnv = envs[inh.parent_biome];
  if (!parentEnv) throw new Error(`부모 기후대 "${inh.parent_biome}" 가 environments.json 에 없다`);

  const shapeOpts = {
    maxPaths: cfg.principles.express.max_bind_paths,
    maxDepth: cfg.principles.express.max_shape_depth,
    scanArrayItems: cfg.principles.express.scan_array_items,
  };

  interface Seed {
    key: string;
    fixture: string;
    request: string;
    base: Omit<ExpressRequest, 'environment' | 'parents' | 'adapt_axes'>;
    dataKind: string;
  }

  const seeds: Seed[] = [];
  for (const f of fixtures) {
    const shape = describeShape(f.data, shapeOpts);
    const binds = bindPaths(shape);
    for (const r of f.requests) {
      seeds.push({
        key: `${f.id}/${r.id}`,
        fixture: f.id,
        request: r.id,
        dataKind: f.data_kind,
        base: { act_hint: r.act_hint, data_shape: shape, binds, utterance: r.utterance },
      });
    }
  }

  // 1) 창세 — 부모를 낳는다.
  const parents = new Array<{ expr: Expression | null; issues: ValidationIssue[]; error: string | null; input: number; output: number }>(seeds.length);
  process.stderr.write(`창세 ${seeds.length}건\n`);
  await pool(seeds, args.concurrency, async (s, i) => {
    const out = await express(cfg, caller, {
      ...s.base,
      environment: { ...parentEnv, data_kind: s.dataKind },
      parents: [],
      adapt_axes: [],
    });
    parents[i] = {
      expr: out.expression,
      issues: out.attempts[0]?.issues ?? [],
      error: out.attempts.find((a) => a.error)?.error ?? null,
      input: out.attempts.reduce((a, b) => a + (b.usage?.input_tokens ?? 0), 0),
      output: out.attempts.reduce((a, b) => a + (b.usage?.output_tokens ?? 0), 0),
    };
  });

  // 2) 상속 — 환경을 바꿔 자식을 낳는다.
  const jobs: { seed: Seed; seedIndex: number; biome: string; run: number }[] = [];
  for (const [i, s] of seeds.entries()) {
    if (!parents[i]!.expr) continue;
    for (const biome of inh.child_biomes) {
      for (let run = 0; run < args.repeat; run++) jobs.push({ seed: s, seedIndex: i, biome, run });
    }
  }

  const children = new Array<ChildRecord>(jobs.length);
  process.stderr.write(`상속 ${jobs.length}건\n`);
  await pool(jobs, args.concurrency, async (job, i) => {
    const parent = parents[job.seedIndex]!.expr!;
    const childEnv = envs[job.biome];
    if (!childEnv) throw new Error(`기후대 "${job.biome}" 가 environments.json 에 없다`);
    const pEnv = { ...parentEnv, data_kind: job.seed.dataKind };
    const cEnv = { ...childEnv, data_kind: job.seed.dataKind };
    const axes = changedAxes(pEnv, cEnv, cfg.principles.environment_axes);

    const out = await express(cfg, caller, {
      ...job.seed.base,
      environment: cEnv,
      parents: [
        {
          gene_id: `${job.seed.key}/parent`,
          act: parent.act,
          // 해법 전체를 물려준다. form 만 넘기면 자식은 부모가 무엇을 어디에
          // 이었는지 못 보고 데이터 연결을 맨손으로 다시 고르게 된다.
          // 관계와 동작도 넘긴다. 빠지면 자식이 물려받을 길이 없다 (24-24).
          form_spec: {
            form: parent.form,
            bind: parent.bind,
            perception: parent.perception,
            relations: parent.relations ?? [],
            interactions: parent.interactions ?? [],
          },
        },
      ],
      adapt_axes: axes,
    });
    const child = out.expression;
    const hits = new Set<string>();
    for (const a of out.attempts) {
      for (const h of forbiddenHitsDeep(a.raw, cfg.elements.forbidden)) hits.add(h);
    }
    children[i] = {
      key: `${job.seed.key}/${job.biome}`,
      fixture: job.seed.fixture,
      request: job.seed.request,
      child_biome: job.biome,
      run: job.run,
      adapt_axes: axes,
      ok: out.ok,
      issues: out.attempts[0]?.issues ?? [],
      act_kept: child ? child.act === parent.act : null,
      bind_path_kept: child ? kept(parent.bind.map((b) => b.path), child.bind.map((b) => b.path)) : null,
      primitive_kept: child ? kept(parent.form.map((f) => f.primitive), child.form.map((f) => f.primitive)) : null,
      tree_edge_kept: child ? kept(treeEdges(parent), treeEdges(child)) : null,
      unchanged: child ? coreFingerprint(child) === coreFingerprint(parent) : null,
      perception_shift: child ? perceptionShift(parent.perception, child.perception) : null,
      inert: child
        ? axes.length > 0 &&
          coreFingerprint(child) === coreFingerprint(parent) &&
          (perceptionShift(parent.perception, child.perception) ?? 0) === 0
        : null,
      parent_act: parent.act,
      child_act: child ? child.act : null,
      parent_form_size: parent.form.length,
      child_form_size: child ? child.form.length : null,
      input_tokens: out.attempts.reduce((a, b) => a + (b.usage?.input_tokens ?? 0), 0),
      output_tokens: out.attempts.reduce((a, b) => a + (b.usage?.output_tokens ?? 0), 0),
      error: out.attempts.find((a) => a.error)?.error ?? null,
    };
    if (hits.size) children[i]!.issues = [...children[i]!.issues];
  });

  const done = children.filter(Boolean);
  const valid = done.filter((c) => c.act_kept !== null);
  const nums = (pick: (c: ChildRecord) => number | null): number[] =>
    valid.map(pick).filter((n): n is number => n !== null);

  const metrics = {
    born: parents.filter((p) => p.expr).length,
    seeds: seeds.length,
    children: done.length,
    children_valid: valid.length,
    act_kept: valid.length ? valid.filter((c) => c.act_kept).length / valid.length : 0,
    bind_path_kept: mean(nums((c) => c.bind_path_kept)),
    primitive_kept: mean(nums((c) => c.primitive_kept)),
    tree_edge_kept: mean(nums((c) => c.tree_edge_kept)),
    unchanged_share: valid.length ? valid.filter((c) => c.unchanged).length / valid.length : 0,
    // 적응이 일어났는지. 지각 값이 전혀 안 움직이면 환경 차이를 반영하지 않은 것이다.
    perception_shift: mean(nums((c) => c.perception_shift)),
    perception_moved_share: valid.length
      ? valid.filter((c) => (c.perception_shift ?? 0) > 0).length / valid.length
      : 0,
    // 환경이 달라졌는데 아무것도 안 바꾼 비율. 값 하나라도 의미 있게 바뀌면 되고,
    // 아예 똑같은 것은 이어받은 게 아니라 베낀 것이다.
    inert_share: valid.length ? valid.filter((c) => c.inert).length / valid.length : 0,
    failed_children: done.filter((c) => !c.ok).length,
  };

  const g = inh.gates;
  const gates = {
    act_kept: { need: g.act_kept, got: metrics.act_kept },
    bind_path_kept: { need: g.bind_path_kept, got: metrics.bind_path_kept },
    primitive_kept: { need: g.primitive_kept, got: metrics.primitive_kept },
    tree_edge_kept: { need: g.tree_edge_kept, got: metrics.tree_edge_kept },
  };
  // 유지율만 보면 "부모를 그대로 베끼면 만점" 이 된다. 아무것도 안 한 자식에 상한을 둔다.
  const inertGate = { allow: inh.max_inert_share, got: metrics.inert_share };
  const pass =
    Object.values(gates).every((x) => x.got >= x.need) && inertGate.got <= inertGate.allow;

  // 유지율이 낮은 순. 어디가 끊기는지 본다.
  const worst = [...valid]
    .sort((a, b) => (a.tree_edge_kept ?? 1) - (b.tree_edge_kept ?? 1) || a.key.localeCompare(b.key))
    .slice(0, 10)
    .map((c) => ({
      key: c.key,
      run: c.run,
      adapt_axes: c.adapt_axes,
      act_kept: c.act_kept,
      bind_path_kept: c.bind_path_kept,
      primitive_kept: c.primitive_kept,
      tree_edge_kept: c.tree_edge_kept,
      perception_shift: c.perception_shift,
      form: `${c.parent_form_size}->${c.child_form_size}`,
    }));

  const report = {
    at: new Date().toISOString(),
    kind: 'inherit' as const,
    versions: {
      ideal: cfg.ideal.version,
      elements: cfg.elements.version,
      principles: cfg.principles.version,
      output_rules: cfg.outputRules.version,
      prompt: cfg.principles.model.prompt_version,
      model: cfg.principles.model.expression_model,
      effort: cfg.principles.model.effort,
    },
    args,
    setup: {
      parent_biome: inh.parent_biome,
      child_biomes: inh.child_biomes,
      repeat: args.repeat,
    },
    totals: {
      input_tokens:
        parents.reduce((a, p) => a + (p?.input ?? 0), 0) + done.reduce((a, c) => a + c.input_tokens, 0),
      output_tokens:
        parents.reduce((a, p) => a + (p?.output ?? 0), 0) + done.reduce((a, c) => a + c.output_tokens, 0),
    },
    metrics,
    gates,
    inert_gate: inertGate,
    worst_retention: worst,
    records: done,
  };

  return { report, pass };
}
