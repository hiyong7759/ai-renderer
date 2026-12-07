import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'yaml';
import { z } from 'zod';

// 파라미터·어휘·프롬프트·모델 ID는 하드코딩하지 않고 config/에서 읽는다 (CLAUDE.md 원칙 11)

const Versioned = z.object({ version: z.string().min(1) });

export const ElementsSchema = Versioned.extend({
  acts: z.array(z.string()).min(1),
  primitives: z.array(z.string()).min(1),
  perception: z.array(z.string()).min(1),
  materials: z.array(z.string()).min(1),
  relations: z.array(z.string()).min(1),
  forbidden: z.array(z.string()),
});

export const PrinciplesSchema = Versioned.extend({
  model: z.object({
    expression_model: z.string(),
    judge_model: z.string(),
    temperature: z.literal(0), // 무작위 금지
    prompt_version: z.string(),
    max_retries: z.number().int().min(0),
  }),
  environment_axes: z.array(z.string()).min(1),
  competition: z.object({ capacity: z.record(z.number().positive()), min_scale: z.number().min(0).max(1) }),
  propagation: z.object({ decay: z.number().min(0).max(1), threshold: z.number().min(0), max_hops: z.number().int().min(0) }),
  inheritance: z.object({ w_env: z.number(), w_rel: z.number(), tie_break: z.array(z.string()).min(1) }),
  mutation: z.object({ threshold: z.number().min(0).max(1) }),
  forgetting: z.object({
    tau_hours: z.number().positive(),
    boost: z.number().min(0).max(1),
    extinct_threshold: z.number().min(0).max(1),
    extinct_after_hours: z.number().positive(),
  }),
  observation: z.object({ observe_debounce_ms: z.number().int().min(0), influence_threshold: z.number().min(0) }),
});

export const PersonasSchema = Versioned.extend({
  personas: z.array(z.object({ id: z.string(), desc: z.string() })).min(1),
});

export const BiomesSchema = Versioned.extend({
  biomes: z.record(z.record(z.union([z.number(), z.string()]))),
});

export interface Ideal {
  version: string;
  text: string;
}

export interface Config {
  elements: z.infer<typeof ElementsSchema>;
  principles: z.infer<typeof PrinciplesSchema>;
  personas: z.infer<typeof PersonasSchema>;
  biomes: z.infer<typeof BiomesSchema>;
  ideal: Ideal;
}

function readYaml<T>(dir: string, file: string, schema: z.ZodType<T>): T {
  const raw = parse(readFileSync(join(dir, file), 'utf8'));
  const r = schema.safeParse(raw);
  if (!r.success) throw new Error(`설정 오류 ${file}: ${r.error.issues.map((i) => `${i.path.join('.')} ${i.message}`).join('; ')}`);
  return r.data;
}

/** config/ideal.md: 맨 앞 --- version: ... --- 머리말 + 본문 */
export function parseIdeal(text: string): Ideal {
  const m = /^---\s*\n([\s\S]*?)\n---\s*\n?([\s\S]*)$/.exec(text);
  if (!m) throw new Error('설정 오류 ideal.md: 머리말(---) 없음');
  const head = parse(m[1]!) as { version?: unknown };
  if (typeof head?.version !== 'string' || !head.version) throw new Error('설정 오류 ideal.md: version 없음');
  return { version: head.version, text: m[2]!.trim() };
}

export function loadConfig(dir: string): Config {
  const elements = readYaml(dir, 'elements.yaml', ElementsSchema);
  const principles = readYaml(dir, 'principles.yaml', PrinciplesSchema);
  const personas = readYaml(dir, 'personas.yaml', PersonasSchema);
  const biomes = readYaml(dir, 'biomes.yaml', BiomesSchema);
  const ideal = parseIdeal(readFileSync(join(dir, 'ideal.md'), 'utf8'));
  // 기존 웹 UI 어휘가 원소 목록에 섞이면 안 된다 (CLAUDE.md 원칙 9)
  const vocab = [...elements.acts, ...elements.primitives, ...elements.perception, ...elements.materials, ...elements.relations];
  const leak = vocab.filter((v) => elements.forbidden.includes(v));
  if (leak.length) throw new Error(`설정 오류 elements.yaml: 금지 어휘가 원소에 있음 (${leak.join(', ')})`);
  return { elements, principles, personas, biomes, ideal };
}

/** 족보·원인에 남길 설정 버전 묶음 */
export function configVersions(c: Config) {
  return {
    ideal: c.ideal.version,
    elements: c.elements.version,
    principles: c.principles.version,
    personas: c.personas.version,
    biomes: c.biomes.version,
    model: c.principles.model.expression_model,
    prompt: c.principles.model.prompt_version,
  };
}
