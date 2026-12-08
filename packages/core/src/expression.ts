import { z } from 'zod';
import type { Elements } from './config.js';

/** schema/expression.schema.json 의 zod 거울. 열거값이 어긋나면 테스트가 잡는다. */

const unit = z.number().min(0).max(1);

export const perceptionSchema = z
  .object({
    size: unit.optional(),
    distance: unit.optional(),
    density: unit.optional(),
    motion: unit.optional(),
    texture: unit.optional(),
    warmth: unit.optional(),
    emphasis: unit.optional(),
    opening: unit.optional(),
  })
  .strict();

export const primitiveKinds = ['region', 'mark', 'path', 'glyph', 'handle', 'flow'] as const;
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
export const bindChannels = [
  'text',
  'size',
  'warmth',
  'distance',
  'density',
  'opening',
  'motion',
] as const;
export const inputKinds = ['number', 'text', 'date', 'choice'] as const;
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
export const proposalKinds = ['act', 'primitive', 'perception', 'relation', 'principle'] as const;

export const formItemSchema = z
  .object({
    id: z.string(),
    primitive: z.enum(primitiveKinds),
    slot: z.enum(slotKinds),
    /** 반드시 채워야 하는 자리인가. **씨앗에서 물려받는 것이고 모델이 새로 정하지 않는다.** */
    must: z.boolean().optional(),
    parent: z.string().optional(),
    shape: z.enum(shapeKinds).optional(),
    anchor: z.enum(anchorKinds).optional(),
    material: z.string().optional(),
    input: z
      .object({
        kind: z.enum(inputKinds),
        bind: z.string(),
        options_path: z.string().optional(),
      })
      .strict()
      .optional(),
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
    proposal: z
      .object({
        kind: z.enum(proposalKinds).optional(),
        name: z.string().optional(),
        reason: z.string().max(200).optional(),
      })
      .strict()
      .optional(),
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
            speech: z.string().optional(),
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
    | 'material'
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
    | 'flat_compare';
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
    if (item.material !== undefined && !ctx.elements.materials.includes(item.material)) {
      // 새 재질 제안은 허용(DECISIONS 21). 금지 어휘만 아니면 경고 없이 통과시키되 기록은 남긴다.
      if (forbiddenHits(item.material, ctx.elements.forbidden).length > 0) {
        issues.push({ code: 'material', message: `금지 어휘 재질 "${item.material}"` });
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
  for (const item of expr.form) {
    if (item.input) {
      checkPath(item.input.bind, `form.${item.id}.input`);
      if (item.input.options_path) checkPath(item.input.options_path, `form.${item.id}.options_path`);
    }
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
    if (it.effect.bind) checkPath(it.effect.bind, 'interaction.effect');
  }

  // 값은 참조로만 (CLAUDE.md 5): 사람이 읽는 문구에 데이터 값을 적지 않는다.
  const prose = [expr.why, expr.proposal?.reason, ...(expr.interactions ?? []).map((i) => i.speech)]
    .filter((s): s is string => typeof s === 'string');
  for (const s of prose) {
    if (/\d{3,}|\d[.,]\d{3}|\d+\s*(원|%|달러|건|개|명)/.test(s)) {
      issues.push({ code: 'value_literal', message: `문구에 데이터 값으로 보이는 표기: "${s}"` });
    }
  }

  for (const h of forbiddenHitsDeep(expr, ctx.elements.forbidden)) {
    issues.push({ code: 'forbidden', message: `금지 어휘 "${h}"` });
  }

  return issues.length === 0
    ? { ok: true, value: expr, issues: [] }
    : { ok: false, value: null, issues };
}
