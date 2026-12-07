import type { Elements, GenesisConfig } from '@genesis/core';
import type { DataShape } from './shape.js';

/** 프롬프트 조립 (SPEC 5.2). 문구는 config/ideal.md + elements.yaml 에서 온다. */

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
    '- 반드시 emit_expression 도구로만 답한다. 그 밖의 글은 쓰지 않는다.',
    '- act 는 행위 목록 중 하나를 고른다.',
    '- form 의 각 항목에 고유한 id 를 주고, 포함 관계는 parent 로 잇는다.',
    '- 데이터는 bind 의 path 로만 잇는다. 주어진 경로 밖의 경로를 지어내지 않는다.',
    '- 숫자·글자 값을 직접 쓰지 않는다. why 에도 쓰지 않는다.',
    '- perception 값은 0~1 이다.',
    '- parents 가 있으면 그 형태를 이어받고 adapt_axes 에 적힌 축만 바꾼다.',
    '- 기존 원소로 못 하겠으면 proposal 로 새 원소를 제안한다.',
    `- 다음 낱말은 쓰지 않는다: ${e.forbidden.join(', ')}`,
    '',
    `버전: ideal=${cfg.ideal.version} elements=${e.version} prompt=${cfg.principles.model.prompt_version}`,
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
