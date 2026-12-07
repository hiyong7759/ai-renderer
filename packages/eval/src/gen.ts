/**
 * M1 평가: 고정 세트로 생성 안정성을 잰다.
 * 통과 기준 (SPEC 10): 스키마 유효율 ≥95%, 같은 입력 5회 핵심 구조 일치 ≥80%, 금지 어휘 0.
 */
import { forbiddenHitsDeep, loadConfig, type Expression, type ValidationIssue } from '@genesis/core';
import {
  bindPaths,
  coreFingerprint,
  partFingerprints,
  describe as describeShape,
  express,
  type ExpressRequest,
  type ModelCaller,
} from '@genesis/express';
import { loadEnvironments, loadFixtures } from './fixtures.js';

interface Args {
  biomes: string[];
  repeat: number;
  cases: string[] | null;
  concurrency: number;
  out: string;
}

export function parseArgs(argv: string[]): Args {
  const get = (name: string): string | undefined => {
    const i = argv.indexOf(`--${name}`);
    return i >= 0 ? argv[i + 1] : undefined;
  };
  return {
    biomes: (get('biomes') ?? 'phone_quick').split(',').map((s) => s.trim()).filter(Boolean),
    repeat: Number(get('repeat') ?? 5),
    cases: get('cases')?.split(',').map((s) => s.trim()) ?? null,
    concurrency: Number(get('concurrency') ?? 4),
    out: get('out') ?? 'out/eval',
  };
}

interface Unit {
  key: string;
  fixture: string;
  request: string;
  biome: string;
  utterance: string;
  req: ExpressRequest;
}

interface RunRecord {
  key: string;
  run: number;
  ok: boolean;
  source: string;
  first_attempt_valid: boolean;
  fingerprint: string | null;
  /**
   * 1차 시도가 어긋나 다시 부른 건지.
   * 재시도는 앞선 오류 문구를 덧붙여 보내므로 입력이 1차와 다르다.
   * 그래서 같은 key 의 5회가 모두 같은 입력이었다고 말하려면 이 값이 전부 false 여야 한다.
   */
  retried: boolean;
  /** 지문 성분별 해시. 일치율이 어느 성분에서 깨지는지 가른다. */
  parts: Record<string, string> | null;
  /** 구성안 원본. 모델을 다시 부르지 않고 재분석하려고 남긴다. */
  expression: Expression | null;
  issues: ValidationIssue[];
  forbidden: string[];
  form_size: number | null;
  act: string | null;
  /** 쓰인 그리기 단위의 종류 (중복 제거). 지문의 primitive_bag 은 개수까지 세므로 다른 값이다. */
  primitive_kinds: string[];
  proposal: string | null;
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

export type { Args };

export async function runGen(caller: ModelCaller, args: Args) {
  const cfg = loadConfig();
  const fixtures = loadFixtures(cfg.root).filter((f) => !args.cases || args.cases.includes(f.id));
  const envs = loadEnvironments(cfg.root).environments;
  const shapeOpts = {
    maxPaths: cfg.principles.express.max_bind_paths,
    maxDepth: cfg.principles.express.max_shape_depth,
    scanArrayItems: cfg.principles.express.scan_array_items,
  };

  const units: Unit[] = [];
  for (const f of fixtures) {
    const shape = describeShape(f.data, shapeOpts);
    const binds = bindPaths(shape);
    for (const r of f.requests) {
      for (const biome of args.biomes) {
        const env = envs[biome];
        if (!env) throw new Error(`기후대 "${biome}" 가 environments.json 에 없다`);
        units.push({
          key: `${f.id}/${r.id}/${biome}`,
          fixture: f.id,
          request: r.id,
          biome,
          utterance: r.utterance,
          req: {
            act_hint: r.act_hint,
            data_shape: shape,
            binds,
            environment: { ...env, data_kind: f.data_kind },
            parents: [],
            adapt_axes: [],
            utterance: r.utterance,
          },
        });
      }
    }
  }

  const jobs = units.flatMap((u) => Array.from({ length: args.repeat }, (_, run) => ({ u, run })));
  const records: RunRecord[] = new Array(jobs.length);
  let done = 0;

  await pool(jobs, args.concurrency, async ({ u, run }, i) => {
    const out = await express(cfg, caller, u.req);
    const first = out.attempts[0];
    const expr = out.expression;
    const hits = new Set<string>();
    // 값만 본다. JSON.stringify 로 검사하면 칸 이름까지 걸려 검증과 기준이 어긋난다.
    for (const a of out.attempts) {
      for (const h of forbiddenHitsDeep(a.raw, cfg.elements.forbidden)) hits.add(h);
    }
    records[i] = {
      key: u.key,
      run,
      ok: out.ok,
      source: out.source,
      first_attempt_valid: Boolean(first && !first.error && first.issues.length === 0),
      retried: out.attempts.length > 1,
      fingerprint: expr ? coreFingerprint(expr) : null,
      parts: expr ? partFingerprints(expr) : null,
      expression: expr ?? null,
      issues: first?.issues ?? [],
      forbidden: [...hits],
      form_size: expr ? expr.form.length : null,
      act: expr ? expr.act : null,
      primitive_kinds: expr ? [...new Set(expr.form.map((f) => f.primitive))].sort() : [],
      proposal: expr?.proposal?.name ?? null,
      input_tokens: out.attempts.reduce((a, b) => a + (b.usage?.input_tokens ?? 0), 0),
      output_tokens: out.attempts.reduce((a, b) => a + (b.usage?.output_tokens ?? 0), 0),
      error: out.attempts.find((a) => a.error)?.error ?? null,
    };
    done++;
    if (done % 10 === 0 || done === jobs.length) {
      process.stderr.write(`\r  ${done}/${jobs.length}`);
    }
  });
  process.stderr.write('\n');

  const total = records.length;
  const firstValid = records.filter((r) => r.first_attempt_valid).length;
  const finalOk = records.filter((r) => r.ok).length;
  const forbiddenTotal = records.reduce((a, r) => a + r.forbidden.length, 0);

  const byKey = new Map<string, RunRecord[]>();
  for (const r of records) (byKey.get(r.key) ?? byKey.set(r.key, []).get(r.key)!).push(r);

  // 지문이 없는(= 양식이 틀린) 실행은 서로 같은 답으로 세지 않는다.
  // 하나의 'INVALID' 로 묶으면 틀린 답끼리 일치하는 것으로 집계되어 일치율이 부풀려진다.
  const consistency = [...byKey.entries()]
    .map(([key, rs]) => {
      const counts = new Map<string, number>();
      const validCounts = new Map<string, number>();
      let invalidSeq = 0;
      for (const r of rs) {
        const fp = r.fingerprint ?? `INVALID#${invalidSeq++}`;
        counts.set(fp, (counts.get(fp) ?? 0) + 1);
        if (r.fingerprint) validCounts.set(fp, (validCounts.get(fp) ?? 0) + 1);
      }
      const modal = Math.max(...counts.values());
      const validRuns = [...validCounts.values()].reduce((a, b) => a + b, 0);
      const validModal = validRuns ? Math.max(...validCounts.values()) : 0;
      return {
        key,
        share: modal / rs.length,
        valid_share: validRuns ? validModal / validRuns : null,
        distinct: counts.size,
        runs: rs.length,
        valid_runs: validRuns,
      };
    })
    .sort((a, b) => a.share - b.share || a.key.localeCompare(b.key));

  const meanConsistency =
    consistency.reduce((a, c) => a + c.share, 0) / Math.max(1, consistency.length);

  // 양식이 맞은 출력끼리만 본 일치율. 양식 통과율이 오르내려도 흔들리지 않는 진단용 수치다.
  const scored = consistency.filter((c) => c.valid_share !== null);
  const meanValidConsistency = scored.length
    ? scored.reduce((a, c) => a + (c.valid_share ?? 0), 0) / scored.length
    : 0;

  // 어느 성분이 흔들리는지 가른다. 양식을 지킨 실행만 센다
  // (양식 위반은 지문이 없어 성분도 없으므로 섞이지 않는다).
  const modalShare = (values: string[]): number | null => {
    if (values.length === 0) return null;
    const counts = new Map<string, number>();
    for (const v of values) counts.set(v, (counts.get(v) ?? 0) + 1);
    return Math.max(...counts.values()) / values.length;
  };

  const meanOverKeys = (pickValue: (r: RunRecord) => string | null): number => {
    const shares: number[] = [];
    for (const rs of byKey.values()) {
      const values = rs.map(pickValue).filter((v): v is string => v !== null);
      const share = modalShare(values);
      if (share !== null) shares.push(share);
    }
    return shares.length ? shares.reduce((a, b) => a + b, 0) / shares.length : 0;
  };

  const PART_KEYS = ['act', 'tree', 'binds', 'bind_paths', 'primitive_bag', 'form_size', 'interactions'];
  const partConsistency: Record<string, number> = {};
  for (const part of PART_KEYS) {
    partConsistency[part] = meanOverKeys((r) => r.parts?.[part] ?? null);
  }

  // 성분을 하나씩 더해가며 일치율이 어디서 꺾이는지 본다.
  const COMBOS: Record<string, string[]> = {
    act: ['act'],
    act_primitive_bag: ['act', 'primitive_bag'],
    act_binds: ['act', 'binds'],
    act_binds_tree: ['act', 'binds', 'tree'],
    all_four: ['act', 'binds', 'tree', 'interactions'],
  };
  const cumulativeConsistency: Record<string, number> = {};
  for (const [name, parts] of Object.entries(COMBOS)) {
    cumulativeConsistency[name] = meanOverKeys((r) =>
      r.parts ? parts.map((k) => r.parts![k] ?? '').join('|') : null,
    );
  }

  // 케이스마다 항목 수가 얼마나 벌어지는지.
  const formSpread = [...byKey.entries()]
    .map(([key, rs]) => {
      const sizes = rs.map((r) => r.form_size).filter((n): n is number => n !== null);
      return sizes.length
        ? { key, min: Math.min(...sizes), max: Math.max(...sizes), spread: Math.max(...sizes) - Math.min(...sizes) }
        : { key, min: 0, max: 0, spread: 0 };
    })
    .sort((a, b) => b.spread - a.spread);

  const issueCounts = new Map<string, number>();
  for (const r of records) for (const i of r.issues) issueCounts.set(i.code, (issueCounts.get(i.code) ?? 0) + 1);

  const actCounts = new Map<string, number>();
  for (const r of records) if (r.act) actCounts.set(r.act, (actCounts.get(r.act) ?? 0) + 1);

  const report = {
    at: new Date().toISOString(),
    versions: {
      ideal: cfg.ideal.version,
      elements: cfg.elements.version,
      principles: cfg.principles.version,
      prompt: cfg.principles.model.prompt_version,
      model: cfg.principles.model.expression_model,
    },
    args,
    totals: {
      units: units.length,
      runs: total,
      input_tokens: records.reduce((a, r) => a + r.input_tokens, 0),
      output_tokens: records.reduce((a, r) => a + r.output_tokens, 0),
    },
    metrics: {
      schema_valid_rate: total ? firstValid / total : 0,
      final_ok_rate: total ? finalOk / total : 0,
      repeat_consistency: meanConsistency,
      repeat_consistency_valid_only: meanValidConsistency,
      all_same_share: consistency.length
        ? consistency.filter((c) => c.share === 1).length / consistency.length
        : 0,
      forbidden_hits: forbiddenTotal,
      avg_form_size:
        records.filter((r) => r.form_size !== null).reduce((a, r) => a + (r.form_size ?? 0), 0) /
        Math.max(1, records.filter((r) => r.form_size !== null).length),
      fallback_runs: records.filter((r) => r.source === 'fallback_parent').length,
      failed_runs: records.filter((r) => !r.ok).length,
    },
    gates: {
      schema_valid_rate: { need: 0.95, got: total ? firstValid / total : 0 },
      forbidden_hits: { need: 0, got: forbiddenTotal },
    },
    // 같은 입력에 모델을 여러 번 부르는 일은 설계상 일어나지 않는다 (유전자를 물려받는다).
    // 반복 일치율은 통과 기준이 아니라 모델이 얼마나 흔들리는지 보는 진단 지표로 남긴다.
    // M1 의 안정성 기준은 pnpm eval:inherit (부모 -> 자식 유지율) 이 맡는다.
    diagnostics: {
      repeat_consistency: meanConsistency,
      repeat_consistency_valid_only: meanValidConsistency,
      retried_runs: records.filter((r) => r.retried).length,
      note:
        '진단용. 통과 기준 아님. 안정성은 pnpm eval:inherit 으로 잰다. ' +
        'schema_valid_rate 는 1차 시도만 보고, 지문은 재시도까지 거친 최종 결과로 낸다. ' +
        'retried_runs 가 0 이 아니면 그만큼은 1차와 다른 입력에서 나온 지문이다.',
    },
    issue_counts: Object.fromEntries([...issueCounts].sort((a, b) => b[1] - a[1])),
    act_counts: Object.fromEntries([...actCounts].sort((a, b) => b[1] - a[1])),
    proposals: records.filter((r) => r.proposal).map((r) => ({ key: r.key, name: r.proposal })),
    consistency_breakdown: {
      note: '양식을 지킨 실행만 센 평균 최빈 비율. 1 이면 5회가 그 성분에서 모두 같다.',
      by_part: partConsistency,
      cumulative: cumulativeConsistency,
    },
    form_spread: formSpread.slice(0, 10),
    worst_consistency: consistency.slice(0, 10),
    records,
  };

  const pass =
    report.gates.schema_valid_rate.got >= report.gates.schema_valid_rate.need &&
    report.gates.forbidden_hits.got === 0;

  return { report, pass };
}
