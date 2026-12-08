import type { GenesisConfig } from '@genesis/core';
import { TOOL_NAME, toolInputSchema } from './prompt.js';

/** 모델 호출 경계. eval·테스트는 이 인터페이스에 다른 구현을 끼워 넣는다. */
export interface ModelCall {
  system: string;
  messages: { role: 'user' | 'assistant'; content: string }[];
}

export interface ModelResult {
  tool_input: unknown;
  stop_reason: string | null;
  usage: { input_tokens: number; output_tokens: number } | null;
  model_id: string;
}

export interface ModelCaller {
  (call: ModelCall): Promise<ModelResult>;
}

export class ModelError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = 'ModelError';
  }
}

/**
 * 모델 ID·상한·effort 는 모두 config 에서 읽는다 (하드코딩 금지).
 * 샘플링 파라미터(temperature/top_p/top_k)는 싣지 않는다 — 이 모델은 기본값 외의 값을 거부한다.
 * strict 는 도구 입력이 스키마를 정확히 지키도록 API 가 강제하게 한다.
 */
/**
 * 열쇠를 씻는다. 복사해 붙일 때 눈에 보이지 않는 문자(폭 없는 공백 등)가 섞여 들어오면
 * 머리글에 실을 수 없어 호출이 통째로 실패하고, 원인이 열쇠라는 것도 드러나지 않는다.
 * 보이는 글자만 남긴다.
 */
export function cleanKey(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  const cleaned = [...raw].filter((c) => {
    const n = c.codePointAt(0) ?? 0;
    return n > 32 && n < 127;
  }).join('');
  return cleaned || undefined;
}

/** 어떤 도구로 부를지. 주지 않으면 구성안 도구로 부른다. */
export interface ToolSpec {
  name: string;
  description: string;
  schema: Record<string, unknown>;
}

export function anthropicCaller(
  cfg: GenesisConfig,
  opts: { apiKey?: string; baseUrl?: string; tool?: ToolSpec } = {},
): ModelCaller {
  const apiKey = cleanKey(opts.apiKey ?? process.env['ANTHROPIC_API_KEY']);
  const baseUrl = (opts.baseUrl ?? process.env['ANTHROPIC_BASE_URL'] ?? 'https://api.anthropic.com').replace(/\/$/, '');
  const model = cfg.principles.model.expression_model;
  const strict = cfg.principles.model.strict_tool_input;
  const toolName = opts.tool?.name ?? TOOL_NAME;
  const toolDesc = opts.tool?.description ?? '행위에 맞는 형태의 구성안을 낸다.';
  const schema = toolInputSchema(opts.tool?.schema ?? cfg.expressionSchema, { strict });

  return async (call) => {
    if (!apiKey) throw new ModelError('ANTHROPIC_API_KEY 가 없다');
    const res = await fetch(`${baseUrl}/v1/messages`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model,
        max_tokens: cfg.principles.model.max_output_tokens,
        system: call.system,
        messages: call.messages,
        output_config: { effort: cfg.principles.model.effort },
        tools: [
          {
            name: toolName,
            description: toolDesc,
            input_schema: schema,
            strict,
          },
        ],
        tool_choice: { type: 'tool', name: toolName },
      }),
    });
    if (!res.ok) {
      throw new ModelError(`모델 호출 실패 ${res.status}: ${(await res.text()).slice(0, 400)}`, res.status);
    }
    const body = (await res.json()) as {
      content: { type: string; name?: string; input?: unknown }[];
      stop_reason: string | null;
      usage?: { input_tokens: number; output_tokens: number };
      model: string;
    };
    const block = body.content.find((c) => c.type === 'tool_use' && c.name === toolName);
    if (!block) throw new ModelError(`${toolName} 출력이 없다 (stop_reason=${body.stop_reason})`);
    return {
      tool_input: block.input,
      stop_reason: body.stop_reason,
      usage: body.usage ?? null,
      model_id: body.model,
    };
  };
}
