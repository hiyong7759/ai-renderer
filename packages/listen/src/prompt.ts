/** 말 알아듣기에 쓰는 말. 규칙과 스키마는 전부 설정에서 읽는다(원칙 11). */
import type { GenesisConfig } from '@genesis/core';

export const LISTEN_TOOL = 'read_words';

export interface ListenRequest {
  /** 사람이 한 말. 그대로 넘긴다. */
  words: string;
  /** 지금 화면에 있는 개체들 (id 와 이름). */
  entities: { id: string; title?: string }[];
  /** 사람이 이미 고른 개체가 있으면. */
  selected?: string;
  /** 쓸 수 있는 데이터 경로. path 는 이 안에서만. */
  binds: string[];
}

export function buildListenSystem(cfg: GenesisConfig): string {
  return [
    '너는 사람이 한 말을 알아듣는 일만 한다.',
    '',
    cfg.askRules.body,
    '',
    `- 반드시 ${LISTEN_TOOL} 도구로만 답한다. 그 밖의 글은 쓰지 않는다.`,
    '',
    `버전: ask=${cfg.askRules.version} prompt=${cfg.principles.model.prompt_version}`,
  ].join('\n');
}

export function buildListenUser(req: ListenRequest): string {
  const payload: Record<string, unknown> = {
    words: req.words,
    entities: req.entities,
    binds: req.binds,
  };
  if (req.selected !== undefined) payload['selected'] = req.selected;
  return JSON.stringify(payload, null, 2);
}
