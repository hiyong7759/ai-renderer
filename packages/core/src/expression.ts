import { z } from 'zod';
import type { Elements } from './config.js';

/** schema/expression.schema.json 의 zod 거울. 열거값이 어긋나면 테스트가 잡는다. */

const unit = z.number().min(0).max(1);

export const perceptionSchema = z
  .object({
    // **화면이 실제로 읽는 넷뿐이다**(24-37). 거리·움직임·질감·강조는 아무도 안 읽었는데
    // 모델은 매번 그 값을 냈고, "환경이 바뀌었는데 안 바꿨나" 검사가 그 변화를 "바꿨다" 로 셌다.
    size: unit.optional(),
    density: unit.optional(),
    warmth: unit.optional(),
    opening: unit.optional(),
  })
  .strict();

/**
 * 자리 — 조각이 묶음 안에서 맡은 구실. **생김새와 글자 층은 이것이 정한다**(24-28).
 * 기성 부품 84개를 세어 나온 자리들이다. elements.yaml `slots` 와 같은 순서.
 */
export const slotKinds = [
  'ground', 'edge', 'head', 'over', 'name', 'note', 'value', 'tag',
  'sign', 'face', 'count', 'here', 'track', 'fill', 'grip', 'rule',
] as const;
export const shapeKinds = ['round', 'soft', 'sharp', 'line', 'free'] as const;
export const anchorKinds = ['center', 'start', 'end', 'around'] as const;
export const bindChannels = ['text', 'size', 'warmth', 'density', 'opening'] as const;
export const gestureKinds = [
  'pull',
  'push',
  'turn',
  'tilt',
  'flip',
  'drag-along',
  'pinch-inside',
] as const;
export const effectKinds = [
  'open',
  'close',
  'filter',
  'period',
  'compare',
  'detail',
  'reorder',
  'set-value',
] as const;

export const formItemSchema = z
  .object({
    id: z.string(),
    // 생김새는 **자리가 정한다**(24-28). 그리기 단위(primitive)는 자리가 생긴 뒤로 겹치는 말이라 뺐다(24-37).
    slot: z.enum(slotKinds),
    /** 반드시 채워야 하는 자리인가. **씨앗에서 물려받는 것이고 모델이 새로 정하지 않는다.** */
    must: z.boolean().optional(),
    parent: z.string().optional(),
    shape: z.enum(shapeKinds).optional(),
    anchor: z.enum(anchorKinds).optional(),
    perception: perceptionSchema.optional(),
  })
  .strict();

export const expressionSchema = z
  .object({
    act: z.string(),
    why: z.string().max(120).optional(),
    form: z.array(formItemSchema).min(1).max(24),
    perception: perceptionSchema,
    bind: z.array(
      z
        .object({
          primitive_id: z.string(),
          path: z.string(),
          channel: z.enum(bindChannels),
        })
        .strict(),
    ),
    // 필수다. 칸이 없으면 모델이 통째로 빠뜨려 "무엇과 무엇이 어떤 사이인가" 가 사라진다.
    // 사이가 없으면 빈 배열을 적는다 (24-24).
    relations: z.array(
      z.object({ from: z.string(), to: z.string(), kind: z.string() }).strict(),
    ),
    genes_used: z.array(z.string()),
    interactions: z
      .array(
        z
          .object({
            primitive_id: z.string(),
            gesture: z.enum(gestureKinds),
            effect: z
              .object({
                kind: z.enum(effectKinds),
                bind: z.string().optional(),
                range: z.array(z.number()).optional(),
              })
              .strict(),
          })
          .strict(),
      )
      .optional(),
  })
  .strict();

export type Expression = z.infer<typeof expressionSchema>;

export interface ValidateContext {
  elements: Elements;
  /** 사용 가능한 데이터 경로 (bind 는 이 안에서만) */
  binds: string[];
  maxPrimitives?: number;
}

export interface ValidationIssue {
  code:
    | 'schema'
    | 'act'
    | 'primitive_count'
    | 'form_id'
    | 'parent'
    | 'bind_target'
    | 'bind_path'
    | 'relation'
    | 'interaction'
    | 'forbidden'
    | 'value_literal'
    | 'inert'
    | 'dropped_relations'
    | 'dropped_interactions'
    | 'empty_must'
    | 'flat_compare'
    | 'text_lost'
    | 'wrong_channel'
    | 'bar_alone'
    | 'nameless'
    | 'row_unnamed'
    | 'thin';
  message: string;
}

export type ValidationResult =
  | { ok: true; value: Expression; issues: [] }
  | { ok: false; value: null; issues: ValidationIssue[] };

/**
 * 금지 어휘 탐지.
 * 한글은 앞이 한글이면 다른 낱말로 보고(지표·목표), 뒤는 조사·용언 어간까지만 허용한다(표를·탭하면).
 */
const KO_SUFFIX = '를|을|는|은|이|가|의|에|로|와|과|도|만|부터|까지|처럼|보다|하|한|할|함|해|했|들|씩';

export function forbiddenHits(text: string, forbidden: readonly string[]): string[] {
  const hits: string[] = [];
  for (const term of forbidden) {
    const esc = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = /^[\x00-\x7F]+$/.test(term)
      ? new RegExp(`\\b${esc}\\b`, 'i')
      : new RegExp(`(?<![가-힣])${esc}(?=$|[^가-힣]|${KO_SUFFIX})`);
    if (re.test(text)) hits.push(term);
  }
  return hits;
}

/**
 * 출력 안의 모든 문자열 "값"을 모은다. 칸 이름(키)은 모으지 않는다.
 * 금지 어휘는 사람이 읽을 값에만 걸리는 규칙이므로, 집계와 검증이 같은 기준을 써야 한다.
 */
export function forbiddenHitsDeep(value: unknown, forbidden: readonly string[]): string[] {
  const strings: string[] = [];
  collectStrings(value, strings);
  const hits = new Set<string>();
  for (const s of strings) for (const h of forbiddenHits(s, forbidden)) hits.add(h);
  return [...hits].sort();
}

function collectStrings(value: unknown, out: string[]): void {
  if (typeof value === 'string') out.push(value);
  else if (Array.isArray(value)) for (const v of value) collectStrings(v, out);
  else if (value && typeof value === 'object') {
    for (const v of Object.values(value as Record<string, unknown>)) collectStrings(v, out);
  }
}

export function validateExpression(raw: unknown, ctx: ValidateContext): ValidationResult {
  const parsed = expressionSchema.safeParse(raw);
  if (!parsed.success) {
    return {
      ok: false,
      value: null,
      issues: parsed.error.issues.map((i) => ({
        code: 'schema' as const,
        message: `${i.path.join('.') || '(root)'}: ${i.message}`,
      })),
    };
  }
  const expr = parsed.data;
  const issues: ValidationIssue[] = [];
  const max = ctx.maxPrimitives ?? 24;

  if (!ctx.elements.acts.includes(expr.act)) {
    issues.push({ code: 'act', message: `act "${expr.act}" 는 원소 목록에 없다` });
  }
  if (expr.form.length > max) {
    issues.push({ code: 'primitive_count', message: `프리미티브 ${expr.form.length} > 상한 ${max}` });
  }

  const ids = new Set<string>();
  for (const item of expr.form) {
    if (ids.has(item.id)) issues.push({ code: 'form_id', message: `중복 id "${item.id}"` });
    ids.add(item.id);
  }
  for (const item of expr.form) {
    if (item.parent !== undefined) {
      if (!ids.has(item.parent)) {
        issues.push({ code: 'parent', message: `"${item.id}" 의 parent "${item.parent}" 없음` });
      } else if (item.parent === item.id) {
        issues.push({ code: 'parent', message: `"${item.id}" 가 자기 자신을 parent 로 가짐` });
      }
    }
  }
  // parent 순환
  for (const item of expr.form) {
    const seen = new Set<string>([item.id]);
    let cur = expr.form.find((f) => f.id === item.parent);
    while (cur) {
      if (seen.has(cur.id)) {
        issues.push({ code: 'parent', message: `parent 순환: "${item.id}"` });
        break;
      }
      seen.add(cur.id);
      cur = expr.form.find((f) => f.id === cur!.parent);
    }
  }

  const bindSet = new Set(ctx.binds);
  const checkPath = (path: string, where: string) => {
    if (!bindSet.has(path)) {
      issues.push({ code: 'bind_path', message: `${where}: 없는 데이터 경로 "${path}"` });
    }
  };
  for (const b of expr.bind) {
    if (!ids.has(b.primitive_id)) {
      issues.push({ code: 'bind_target', message: `bind 대상 "${b.primitive_id}" 없음` });
    }
    checkPath(b.path, 'bind');
  }
  for (const r of expr.relations ?? []) {
    if (!ids.has(r.from) || !ids.has(r.to)) {
      issues.push({ code: 'relation', message: `relation ${r.from}→${r.to} 대상 없음` });
    }
  }
  for (const it of expr.interactions ?? []) {
    if (!ids.has(it.primitive_id)) {
      issues.push({ code: 'interaction', message: `interaction 대상 "${it.primitive_id}" 없음` });
    }
    // 손 동작은 **묶음 전체**에도 닿는다("목록을 펼친다"). 그래서 잎 경로뿐 아니라
    // 잎을 품은 묶음 경로(items, items[])도 받는다. 그리는 bind 는 여전히 잎만(24-39).
    if (it.effect.bind) {
      const p = it.effect.bind.replace(/\[\]$/, '');
      const holds = ctx.binds.some((b) => b.startsWith(`${p}[]`) || b.startsWith(`${p}.`));
      if (!holds) checkPath(it.effect.bind, 'interaction.effect');
    }
  }

  // 값은 참조로만 (CLAUDE.md 5): 사람이 읽는 문구에 데이터 값을 적지 않는다.
  const prose = [expr.why]
    .filter((s): s is string => typeof s === 'string');
  for (const s of prose) {
    if (/\d{3,}|\d[.,]\d{3}|\d+\s*(원|%|달러|건|개|명)/.test(s)) {
      issues.push({ code: 'value_literal', message: `문구에 데이터 값으로 보이는 표기: "${s}"` });
    }
  }

  // 금칙어는 **되돌리지 않는다**(원칙 9, 24-37). 원칙 9가 forbidden 을 "금지 목록이 아니라
  // 모델 출력에서 검출하는 지표 + A/B 대상" 으로 바꿨는데 여기서는 계속 되돌리고 있었다.
  // 세는 것은 평가가 한다(`eval:gen` 의 금지 어휘 칸). 검사는 화면을 망가뜨리는 것만 막는다.

  return issues.length === 0
    ? { ok: true, value: expr, issues: [] }
    : { ok: false, value: null, issues };
}
