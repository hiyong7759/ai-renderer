import type { Elements, GenesisConfig } from '@genesis/core';
import type { DataShape } from './shape.js';

/** 프롬프트 조립 (SPEC 5.2). 문구는 config/ideal.md + output_rules.md + elements.yaml 에서 온다. */

export interface ParentForm {
  gene_id: string;
  act: string;
  form_spec: unknown;
}

/**
 * 환경이 달라진 축 하나. 이름만으로는 어느 쪽으로 얼마나 움직였는지 알 수 없어
 * 모델이 바꿀 근거를 갖지 못한다. 엔진이 from/to 를 계산해 함께 넘긴다.
 */
export interface AdaptAxis {
  axis: string;
  from: number | string;
  to: number | string;
}

export interface ExpressRequest {
  act_hint?: string;
  data_shape: DataShape;
  binds: string[];
  environment: Record<string, number | string>;
  parents: ParentForm[];
  adapt_axes: AdaptAxis[];
  utterance?: string;
  selected?: string;
}

function list(label: string, items: readonly string[]): string {
  return `${label}: ${items.join(', ')}`;
}

function pick(node: unknown, key: string): unknown {
  return node && typeof node === 'object' ? (node as Record<string, unknown>)[key] : undefined;
}

function at(schema: unknown, path: readonly string[]): unknown {
  let node = schema;
  for (const key of path) node = pick(node, key);
  return node;
}

/** 스키마의 어떤 묶음에 들어갈 수 있는 칸 이름들. */
function keysAt(cfg: GenesisConfig, path: readonly string[], label: string): string[] {
  const node = at(cfg.expressionSchema, path);
  if (!node || typeof node !== 'object' || Array.isArray(node)) {
    throw new Error(`expression.schema.json: ${label} 을 찾지 못했다`);
  }
  const keys = Object.keys(node as Record<string, unknown>);
  if (keys.length === 0) throw new Error(`expression.schema.json: ${label} 이 비어 있다`);
  return keys;
}

/** 스키마에 적힌 문자열 목록 (enum, required 등). */
function listAt(cfg: GenesisConfig, path: readonly string[], label: string): string[] {
  const node = at(cfg.expressionSchema, path);
  if (!Array.isArray(node) || node.length === 0) {
    throw new Error(`expression.schema.json: ${label} 을 찾지 못했다`);
  }
  return node.map(String);
}

/**
 * 프롬프트에 넣을 어휘는 모두 스키마에서 뽑는다 (하드코딩 금지).
 * 스키마가 바뀌면 설명문도 따라 바뀐다.
 */
export function schemaVocab(cfg: GenesisConfig): Record<string, string> {
  const join = (xs: string[]) => xs.join(', ');
  return {
    root_keys: join(keysAt(cfg, ['properties'], '최상위 칸 목록')),
    required_keys: join(listAt(cfg, ['required'], '필수 칸 목록')),
    form_keys: join(keysAt(cfg, ['properties', 'form', 'items', 'properties'], 'form 항목 칸 목록')),
    bind_keys: join(keysAt(cfg, ['properties', 'bind', 'items', 'properties'], 'bind 항목 칸 목록')),
    bind_channels: join(
      listAt(cfg, ['properties', 'bind', 'items', 'properties', 'channel', 'enum'], 'channel 목록'),
    ),
    perception_keys: join(keysAt(cfg, ['$defs', 'perception', 'properties'], 'perception 칸 목록')),
  };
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
    fillTemplate(cfg.outputRules.body, schemaVocab(cfg)),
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

/**
 * strict 도구 입력이 받지 않는 제약 키워드.
 * API 가 "For 'number' type, properties maximum, minimum are not supported" 로 400 을 낸다.
 * 이 제약들은 로컬 검증(zod)이 그대로 들고 있으므로 보낼 때만 떼어낸다.
 */
const STRICT_UNSUPPORTED = [
  'minimum',
  'maximum',
  'exclusiveMinimum',
  'exclusiveMaximum',
  'multipleOf',
  'minLength',
  'maxLength',
  'pattern',
  'format',
  'minItems',
  'maxItems',
  'uniqueItems',
  'default',
] as const;

function stripUnsupported(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(stripUnsupported);
  if (!node || typeof node !== 'object') return node;
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(node as Record<string, unknown>)) {
    if ((STRICT_UNSUPPORTED as readonly string[]).includes(key)) continue;
    out[key] = stripUnsupported(value);
  }
  return out;
}

/**
 * Anthropic tool 의 input_schema 로 쓸 수 있게 메타 키를 떼어낸다.
 * strict 를 켤 때는 strict 가 받지 않는 제약 키워드도 함께 뗀다.
 * 스키마 파일 자체는 그대로 두어 로컬 검증과 문서 역할을 유지한다.
 */
export function toolInputSchema(
  schema: Record<string, unknown>,
  opts: { strict?: boolean } = {},
): Record<string, unknown> {
  const { $schema: _s, $id: _i, title: _t, ...rest } = schema as Record<string, unknown>;
  return opts.strict ? (stripUnsupported(rest) as Record<string, unknown>) : rest;
}

export const TOOL_NAME = 'emit_expression';
