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
    attempts.push({ kind, raw, issues: v.issues, usage });
    if (v.ok) {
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
 * id 이름, 지각 값, why 같은 표면 차이는 빼고 같은 뼈대인지만 본다 (M1 반복 일치율용).
 */
export function coreFingerprint(expr: Expression): string {
  const children = (parent: string | undefined): unknown[] =>
    expr.form
      .filter((f) => f.parent === parent || (parent === undefined && f.parent === undefined))
      .map((f) => ({ p: f.primitive, c: children(f.id) }))
      .map((n) => canonical(n))
      .sort()
      .map((s) => JSON.parse(s) as unknown);

  return sha256(
    canonical({
      act: expr.act,
      tree: children(undefined),
      binds: expr.bind.map((b) => `${b.channel}:${b.path}`).sort(),
      interactions: (expr.interactions ?? [])
        .map((i) => `${i.gesture}:${i.effect.kind}`)
        .sort(),
    }),
  ).slice(0, 16);
}
