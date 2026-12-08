/**
 * 사람 말을 알아듣는다 (AI 의 일 ③). **고치지는 않는다** — 고치는 것은 엔진이다.
 *
 * 원칙 8: 사람 말은 원문 그대로 남고, 해석은 그 아래 한 줄로 덧붙는다.
 * 틀리면 아랫줄만 다시 쓴다. 원문을 요약해 덮어쓰면 되돌릴 수 없다(원칙 10).
 */
import type { GenesisConfig } from '@genesis/core';
import type { ModelCaller } from '@genesis/express';
import { checkAsks, heardSchema, type Ask, type Said } from './ask.js';
import { buildListenSystem, buildListenUser, LISTEN_TOOL, type ListenRequest } from './prompt.js';

export interface ListenOutcome {
  ok: boolean;
  said: Said | null;
  /** 엔진이 떨어뜨린 요청과 그 까닭. 숨기지 않는다. */
  dropped: { ask: Ask; why: string }[];
  error: string | null;
}

export async function listen(
  cfg: GenesisConfig,
  caller: ModelCaller,
  req: ListenRequest,
  now: string,
): Promise<ListenOutcome> {
  let raw: unknown;
  try {
    raw = (
      await caller({
        system: buildListenSystem(cfg),
        messages: [{ role: 'user', content: buildListenUser(req) }],
      })
    ).tool_input;
  } catch (e) {
    return { ok: false, said: null, dropped: [], error: String(e) };
  }
  const parsed = heardSchema.safeParse(raw);
  if (!parsed.success) {
    return { ok: false, said: null, dropped: [], error: parsed.error.issues[0]?.message ?? '양식 어긋남' };
  }
  const heard = parsed.data;
  // 엔진이 고른다: 개체는 목록에 있는 것만, 경로는 자료에 있는 것만.
  const ids = new Set(req.entities.map((e) => e.id));
  const target =
    heard.target !== undefined && ids.has(heard.target)
      ? heard.target
      : req.selected !== undefined && ids.has(req.selected)
        ? req.selected
        : null;
  const checked = checkAsks(heard.asks, req.binds);
  // 해석은 **한 줄**이어야 한다. 길면 자른다 — 버리지 않는다.
  const cap = cfg.principles.say.read_max;
  const read = heard.read.length > cap ? `${heard.read.slice(0, cap - 1)}…` : heard.read;
  return {
    ok: true,
    said: { words: req.words, read, target, asks: checked.asks, at: now },
    dropped: checked.dropped,
    error: null,
  };
}

export const listenTool = (cfg: GenesisConfig) => ({
  name: LISTEN_TOOL,
  description: '사람이 한 말을 알아듣고 요청 갈래로 옮긴다.',
  schema: cfg.askSchema,
});
