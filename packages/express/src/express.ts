import {
  canonical,
  sha256,
  validateExpression,
  type Expression,
  type GenesisConfig,
  type ValidationIssue,
} from '@genesis/core';
import { buildSystemPrompt, buildUserMessage, type ExpressRequest, type ParentForm } from './prompt.js';
import type { ModelCaller } from './client.js';

export interface Attempt {
  kind: 'model' | 'retry';
  raw: unknown;
  issues: ValidationIssue[];
  error?: string;
  usage: { input_tokens: number; output_tokens: number } | null;
}

export type ExpressSource = 'model' | 'retry' | 'fallback_parent' | 'none';

export interface ExpressOutcome {
  ok: boolean;
  expression: Expression | null;
  source: ExpressSource;
  attempts: Attempt[];
  /** 족보에 남길 환경 원인 */
  model_id: string;
  prompt_version: string;
  ideal_version: string;
  element_version: string;
  fallback: 'parent_form' | null;
}

function maxPrimitives(cfg: GenesisConfig): number {
  const form = (cfg.expressionSchema['properties'] as Record<string, any> | undefined)?.['form'];
  return typeof form?.maxItems === 'number' ? form.maxItems : 24;
}

function issueText(issues: ValidationIssue[]): string {
  return issues.map((i) => `- [${i.code}] ${i.message}`).join('\n');
}

/**
 * 부모가 들고 있던 관계·동작을 자식이 떨어뜨렸는지 본다.
 *
 * 형태는 그대로 이어받으면서 관계만 빠뜨리는 일이 잦다. 그러면 "무엇과 무엇이 어떤 사이인가"
 * 가 사라져 번역기가 흩어 놓을 수밖에 없다. 프롬프트로 달래는 대신 **엔진이 되돌린다**
 * (절대원칙 4). 자식 form 에 양쪽 id 가 다 있는 관계만 따진다 — 형태를 바꾸면서 없앤 관계는
 * 떨어뜨린 것이 아니라 바꾼 것이기 때문이다.
 */
function droppedIssues(req: ExpressRequest, child: Expression): ValidationIssue[] {
  if (req.parents.length === 0) return [];
  const ids = new Set(child.form.map((f) => f.id));
  const has = (k: string, a: string, b: string): boolean =>
    (child.relations ?? []).some((r) => r.kind === k && r.from === a && r.to === b);
  for (const parent of req.parents) {
    const v = validateParentSpec(parent);
    if (!v) continue;
    const owed = (v.relations ?? []).filter((r) => ids.has(r.from) && ids.has(r.to));
    const missing = owed.filter((r) => !has(r.kind, r.from, r.to));
    if (missing.length > 0) {
      return [
        {
          code: 'dropped_relations',
          message:
            `부모가 들고 있던 관계를 빠뜨렸다: ` +
            missing.map((r) => `${r.from}-${r.to}(${r.kind})`).join(', ') +
            `. 형태를 그대로 이어받았으면 관계도 그대로 이어받는다.`,
        },
      ];
    }
    const owedActs = (v.interactions ?? []).filter((x) => ids.has(x.primitive_id));
    const missingActs = owedActs.filter(
      (x) => !(child.interactions ?? []).some((y) => y.primitive_id === x.primitive_id),
    );
    if (missingActs.length > 0) {
      return [
        {
          code: 'dropped_interactions',
          message:
            `부모가 들고 있던 손 동작을 빠뜨렸다: ` +
            missingActs.map((x) => `${x.primitive_id}(${x.gesture})`).join(', ') +
            `. 쥘 자리가 그대로면 동작도 그대로 이어받는다.`,
        },
      ];
    }
  }
  return [];
}

/**
 * 환경이 달라졌는데 부모와 완전히 똑같이 낸 자식을 걸러낸다.
 *
 * adapt_axes 가 비어 있지 않다는 것은 엔진이 "이 축들이 이만큼 달라졌다" 고 알려준 것이다.
 * 그런데 구조도 지각도 그대로면 이어받은 것이 아니라 베낀 것이다. 양식 위반과 같은 급으로
 * 다루어 다시 부른다. 모델이 어떤 호출에서는 적응하고 어떤 호출에서는 안 하는 흔들림을
 * 엔진이 결정적으로 흡수한다 (절대원칙 4).
 */
function inertIssues(req: ExpressRequest, child: Expression): ValidationIssue[] {
  if (req.adapt_axes.length === 0 || req.parents.length === 0) return [];
  for (const parent of req.parents) {
    const v = validateParentSpec(parent);
    if (!v) continue;
    const sameCore = coreFingerprint(child) === coreFingerprint(v);
    const samePerception = canonical(child.perception) === canonical(v.perception);
    if (sameCore && samePerception) {
      const moved = req.adapt_axes.map((a) => `${a.axis} ${a.from}→${a.to}`).join(', ');
      return [
        {
          code: 'inert',
          message: `환경이 달라졌는데(${moved}) 부모와 똑같이 냈다. 달라진 축이 드러나도록 지각 값을 바꾼다.`,
        },
      ];
    }
  }
  return [];
}

/** 부모 유전자를 구성안으로 읽는다. 읽히지 않으면 비교하지 않는다. */
function validateParentSpec(parent: ParentForm): Expression | null {
  const spec = (parent.form_spec ?? {}) as Record<string, unknown>;
  const form = spec['form'];
  const perception = spec['perception'];
  if (!Array.isArray(form) || !perception || typeof perception !== 'object') return null;
  return {
    act: (spec['act'] as string | undefined) ?? parent.act,
    form: form as Expression['form'],
    perception: perception as Expression['perception'],
    bind: (Array.isArray(spec['bind']) ? spec['bind'] : []) as Expression['bind'],
    // 관계와 동작도 부모에게서 온다. 빠져 있으면 물려줄 수가 없다 (24-24).
    relations: (Array.isArray(spec['relations']) ? spec['relations'] : []) as Expression['relations'],
    interactions: (Array.isArray(spec['interactions'])
      ? spec['interactions']
      : []) as Expression['interactions'],
    genes_used: [],
  };
}

/** 부모 유전자 그대로 발현 (변이 없음). SPEC 5.3 */
function parentFallback(parent: ParentForm): unknown {
  const spec = (parent.form_spec ?? {}) as Record<string, unknown>;
  return { ...spec, act: spec['act'] ?? parent.act, genes_used: [parent.gene_id] };
}

export async function express(
  cfg: GenesisConfig,
  caller: ModelCaller,
  req: ExpressRequest,
): Promise<ExpressOutcome> {
  const ctx = { elements: cfg.elements, binds: req.binds, maxPrimitives: maxPrimitives(cfg) };
  const system = buildSystemPrompt(cfg);
  const base = buildUserMessage(req);
  const attempts: Attempt[] = [];
  const retries = cfg.principles.model.max_retries;

  for (let i = 0; i <= retries; i++) {
    const kind = i === 0 ? 'model' : 'retry';
    const content =
      i === 0
        ? base
        : `${base}\n\n이전 출력에서 아래가 어긋났다. 같은 조건으로 다시 낸다.\n${issueText(
            attempts[i - 1]!.issues,
          )}`;
    let raw: unknown = null;
    let usage: Attempt['usage'] = null;
    try {
      const res = await caller({ system, messages: [{ role: 'user', content }] });
      raw = res.tool_input;
      usage = res.usage;
    } catch (e) {
      attempts.push({ kind, raw: null, issues: [], error: String(e), usage: null });
      continue;
    }
    const v = validateExpression(raw, ctx);
    const issues = v.ok ? [...inertIssues(req, v.value), ...droppedIssues(req, v.value)] : v.issues;
    attempts.push({ kind, raw, issues, usage });
    if (v.ok && issues.length === 0) {
      return {
        ok: true,
        expression: v.value,
        source: kind,
        attempts,
        ...versions(cfg),
        fallback: null,
      };
    }
  }

  for (const parent of req.parents) {
    const v = validateExpression(parentFallback(parent), ctx);
    if (v.ok) {
      return {
        ok: true,
        expression: v.value,
        source: 'fallback_parent',
        attempts,
        ...versions(cfg),
        fallback: 'parent_form',
      };
    }
  }

  return { ok: false, expression: null, source: 'none', attempts, ...versions(cfg), fallback: null };
}

function versions(cfg: GenesisConfig) {
  return {
    model_id: cfg.principles.model.expression_model,
    prompt_version: cfg.principles.model.prompt_version,
    ideal_version: cfg.ideal.version,
    element_version: cfg.elements.version,
  };
}

/**
 * 핵심 구조 지문: 행위 + 프리미티브 중첩 구조 + 데이터 연결 + 인터랙션 종류.
 * id 이름, 지각 값, why 같은 표면 차이는 빼고 같은 뼈대인지만 본다.
 *
 * 데이터 연결을 "어느 종류의 형태에 / 어느 결로 / 어느 경로를" 로 적는다.
 * - 붙는 자리를 넣는다: 같은 경로라도 영역에 붙이는 것과 덩어리에 붙이는 것은 다른 구성안이다.
 *   id 이름(a, heap)은 모델이 임의로 짓는 것이라 쓰지 않고 그 항목의 프리미티브 종류를 쓴다.
 * - 중복은 센다고 달라질 것이 없으므로 걷어낸다: 같은 연결을 두 번 적었는지는 구조의 차이가 아니다.
 */
export interface FingerprintParts {
  act: string;
  tree: unknown[];
  binds: string[];
  interactions: string[];
}

/** bind 가 붙은 항목의 프리미티브 종류. 없는 id 를 가리키면 '?'. */
function targetPrimitive(expr: Expression, primitiveId: string): string {
  return expr.form.find((f) => f.id === primitiveId)?.primitive ?? '?';
}

/** 데이터 연결의 지문 조각. 중복을 걷어내고 정해진 순서로 둔다. */
export function bindKeys(expr: Expression): string[] {
  return [
    ...new Set(expr.bind.map((b) => `${targetPrimitive(expr, b.primitive_id)}:${b.channel}:${b.path}`)),
  ].sort();
}

/** 결을 뺀 경로만. 중복을 걷어낸다. */
export function bindPathKeys(expr: Expression): string[] {
  return [...new Set(expr.bind.map((b) => b.path))].sort();
}

export function fingerprintParts(expr: Expression): FingerprintParts {
  const children = (parent: string | undefined): unknown[] =>
    expr.form
      .filter((f) => f.parent === parent || (parent === undefined && f.parent === undefined))
      .map((f) => ({ p: f.primitive, c: children(f.id) }))
      .map((n) => canonical(n))
      .sort()
      .map((s) => JSON.parse(s) as unknown);

  return {
    act: expr.act,
    tree: children(undefined),
    binds: bindKeys(expr),
    interactions: [...new Set((expr.interactions ?? []).map((i) => `${i.gesture}:${i.effect.kind}`))].sort(),
  };
}

export function coreFingerprint(expr: Expression): string {
  return sha256(canonical(fingerprintParts(expr))).slice(0, 16);
}

/** 성분별 지문. 일치율이 어느 성분에서 깨지는지 가른다. */
export function partFingerprints(expr: Expression): Record<string, string> {
  const p = fingerprintParts(expr);
  const h = (v: unknown) => sha256(canonical(v)).slice(0, 16);
  return {
    act: h(p.act),
    tree: h(p.tree),
    binds: h(p.binds),
    interactions: h(p.interactions),
    // 데이터 경로만 (붙는 자리와 결은 뺀다)
    bind_paths: h(bindPathKeys(expr)),
    // 쓰인 그리기 단위의 모둠 (중첩 구조는 뺀다). 같은 단위를 몇 개 썼는지도 센다.
    primitive_bag: h([...expr.form.map((f) => f.primitive)].sort()),
    // 항목 수
    form_size: h(expr.form.length),
  };
}
