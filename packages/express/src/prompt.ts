import type { Elements, GenesisConfig } from '@genesis/core';
import type { DataShape } from './shape.js';

/** 프롬프트 조립 (SPEC 5.2). 문구는 config/ideal.md + output_rules.md + elements.yaml 에서 온다. */

export interface ParentForm {
  gene_id: string;
  act: string;
  form_spec: unknown;
}

export interface ExpressRequest {
  act_hint?: string;
  data_shape: DataShape;
  binds: string[];
  environment: Record<string, number | string>;
  parents: ParentForm[];
  adapt_axes: string[];
  utterance?: string;
  selected?: string;
}

function list(label: string, items: readonly string[]): string {
  return `${label}: ${items.join(', ')}`;
}

function pick(node: unknown, key: string): unknown {
  return node && typeof node === 'object' ? (node as Record<string, unknown>)[key] : undefined;
}

/** bind 의 channel 목록은 스키마가 유일한 출처다 (하드코딩 금지). */
export function bindChannels(cfg: GenesisConfig): string[] {
  let node: unknown = cfg.expressionSchema;
  for (const key of ['properties', 'bind', 'items', 'properties', 'channel', 'enum']) {
    node = pick(node, key);
  }
  if (!Array.isArray(node) || node.length === 0) {
    throw new Error('expression.schema.json: bind.channel 목록을 찾지 못했다');
  }
  return node.map(String);
}

/** output_rules.md 의 {{자리표시}} 를 채운다. 모르는 자리표시는 오류로 드러낸다. */
function fillTemplate(body: string, vars: Record<string, string>): string {
  return body.replace(/\{\{(\w+)\}\}/g, (_m, key: string) => {
    const value = vars[key];
    if (value === undefined) throw new Error(`output_rules.md: 모르는 자리표시 {{${key}}}`);
    return value;
  });
}

export function buildSystemPrompt(cfg: GenesisConfig): string {
  const e: Elements = cfg.elements;
  return [
    cfg.ideal.body,
    '',
    '## 원소',
    list('행위(act)', e.acts),
    list('그리기 단위(primitive)', e.primitives),
    list('지각 단위(perception)', e.perception),
    list('재질(material)', e.materials),
    list('관계(relation)', e.relations),
    '',
    '## 출력 규칙',
    fillTemplate(cfg.outputRules.body, { bind_channels: bindChannels(cfg).join(', ') }),
    `- 다음 낱말은 쓰지 않는다: ${e.forbidden.join(', ')}`,
    '',
    `버전: ideal=${cfg.ideal.version} elements=${e.version} output=${cfg.outputRules.version} prompt=${cfg.principles.model.prompt_version}`,
  ].join('\n');
}

export function buildUserMessage(req: ExpressRequest): string {
  const payload: Record<string, unknown> = {
    act_hint: req.act_hint,
    data_shape: req.data_shape,
    binds: req.binds,
    environment: req.environment,
    parents: req.parents.map((p) => ({ gene_id: p.gene_id, act: p.act, form_spec: p.form_spec })),
    adapt_axes: req.adapt_axes,
  };
  if (req.utterance !== undefined) payload['utterance'] = req.utterance;
  if (req.selected !== undefined) payload['selected'] = req.selected;
  return JSON.stringify(payload, null, 2);
}

/** Anthropic tool 의 input_schema 로 쓸 수 있게 메타 키를 떼어낸다. */
export function toolInputSchema(schema: Record<string, unknown>): Record<string, unknown> {
  const { $schema: _s, $id: _i, title: _t, ...rest } = schema as Record<string, unknown>;
  return rest;
}

export const TOOL_NAME = 'emit_expression';
